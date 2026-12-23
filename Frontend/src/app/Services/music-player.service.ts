import { Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, combineLatest, take } from 'rxjs';
import { MusicService } from './music.service';
import { songKey } from '../utils';

export type RepeatMode = 'off' | 'all' | 'one';

const LIKED_KEY = 'likedSongIds';
const VOLUME_KEY = 'playerVolume';
const SESSION_KEY = 'playerSession';
const MAX_SAVED_QUEUE = 300;
const RECENT_KEY = 'recentlyPlayed';
/** Context name while autoplay adds similar songs after the list ran out. */
export const AUTOPLAY_CONTEXT = 'Autoplay · similar songs';
const MAX_RECENT = 50;

function readRecent(): any[] {
  try {
    const v = typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') : [];
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

/**
 * One audio element for the whole app. Components only read the streams below and call
 * the methods; the bottom bar, playlist pages and the Now Playing page all stay in sync.
 *
 * Queue model (same as Spotify / YouTube Music):
 *  - `queue` is the list you started playing from, in its original order.
 *  - `order` is the play order: indexes into `queue` (shuffled when shuffle is on).
 *  - `pos` is where we are in `order`.
 * So Previous always goes back to the song you actually heard, shuffle never repeats a song
 * until the whole list has played, and turning shuffle off continues in the original order.
 */
@Injectable({ providedIn: 'root' })
export class MusicPlayerService {
  private audio: HTMLAudioElement | null = typeof Audio !== 'undefined' ? new Audio() : null;
  private queue: any[] = [];
  private order: number[] = [];
  private pos = -1;
  /** Most recent first; shown as "Recently played" on the home page. */
  private recent = new BehaviorSubject<any[]>(readRecent());
  readonly recent$ = this.recent.asObservable();
  /** Set after a refresh: the song is shown but not loaded until you press play. */
  private pendingStart: number | null = null;
  private retried = new Set<string>();
  private failures = 0;
  private lastSaved = 0;

  private song = new BehaviorSubject<any | null>(null);
  private playing = new BehaviorSubject<boolean>(false);
  private buffering = new BehaviorSubject<boolean>(false);
  private time = new BehaviorSubject<number>(0);
  private duration = new BehaviorSubject<number>(0);
  private muted = new BehaviorSubject<boolean>(false);
  private volume = new BehaviorSubject<number>(1);
  private repeat = new BehaviorSubject<RepeatMode>('off');
  private shuffle = new BehaviorSubject<boolean>(false);
  private liked = new BehaviorSubject<Set<string>>(new Set());
  private upcoming = new BehaviorSubject<any[]>([]);
  /** How many songs right after the current one were put there by the user (Play next / Add to queue). They play before the rest of the playlist. */
  private userCount = 0;
  /** Where the current list came from, shown as "Playing from …" (a playlist, Liked Songs, Recents, a mix, search…). */
  private context = new BehaviorSubject<string>('');
  /** How many of the upcoming songs are the user's own queue (Now Playing shows them as "Next in queue"). */
  private userUp = new BehaviorSubject<number>(0);

  readonly currentSong$ = this.song.asObservable();
  readonly isPlaying$ = this.playing.asObservable();
  readonly liked$ = this.liked.asObservable();
  readonly upNext$ = this.upcoming.asObservable();
  readonly context$ = this.context.asObservable();
  readonly userUp$ = this.userUp.asObservable();
  /** Cheap stream for list items: only changes when the song or play state changes. */
  readonly status$ = combineLatest({ song: this.song, playing: this.playing });
  /** Everything the player bar / Now Playing page needs. */
  readonly vm$ = combineLatest({
    song: this.song,
    playing: this.playing,
    buffering: this.buffering,
    time: this.time,
    duration: this.duration,
    muted: this.muted,
    volume: this.volume,
    repeat: this.repeat,
    shuffle: this.shuffle,
    liked: this.liked,
  });

  constructor(private snack: MatSnackBar, private music: MusicService) {
    this.restoreSettings();
    const a = this.audio;
    if (!a) return;
    a.preload = 'auto';

    a.addEventListener('timeupdate', () => { this.time.next(a.currentTime); this.saveSessionThrottled(); });
    a.addEventListener('durationchange', () => { this.duration.next(isFinite(a.duration) ? a.duration : 0); this.updatePosition(); });
    a.addEventListener('play', () => { this.playing.next(true); this.updatePlaybackState(); });
    a.addEventListener('pause', () => { this.playing.next(false); this.updatePlaybackState(); this.saveSession(); });
    a.addEventListener('waiting', () => this.buffering.next(true));
    a.addEventListener('loadstart', () => this.buffering.next(true));
    a.addEventListener('canplay', () => this.buffering.next(false));
    a.addEventListener('playing', () => { this.buffering.next(false); this.retried.clear(); this.failures = 0; this.updatePosition(); });
    a.addEventListener('seeked', () => this.updatePosition());
    a.addEventListener('ended', () => this.onEnded());
    a.addEventListener('error', () => this.onError());

    // Hardware media keys, headphones, lock screen and notification controls.
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      const on = (action: MediaSessionAction, fn: MediaSessionActionHandler) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported */ } };
      on('play', () => this.play());
      on('pause', () => this.pause());
      on('stop', () => this.pause());
      on('previoustrack', () => this.previous());
      on('nexttrack', () => this.next());
      on('seekbackward', (d) => this.seekBy(-(d.seekOffset || 10)));
      on('seekforward', (d) => this.seekBy(d.seekOffset || 10));
      on('seekto', (d) => d.seekTime != null && this.seekTo(d.seekTime));
    }
    if (typeof window !== 'undefined') window.addEventListener('pagehide', () => this.saveSession());
  }

  /* ---------------- reading state ---------------- */

  get currentSong(): any | null { return this.song.value; }
  get isPlaying(): boolean { return this.playing.value; }
  get currentVolume(): number { return this.muted.value ? 0 : this.volume.value; }
  get hasNext(): boolean { return this.pos < this.order.length - 1 || this.repeat.value === 'all'; }

  /** The next few songs in play order (for the Now Playing page). */
  upNext(limit = 5): any[] { return this.upcoming.value.slice(0, limit); }

  isCurrent(song: any): boolean {
    return !!this.song.value && songKey(this.song.value) === songKey(song);
  }

  /* ---------------- playback ---------------- */

  /**
   * Play `song`. Pass `list` to make it the queue (Next/Previous stay inside that list) and
   * `context` to name where it came from ("Playing from …"). Like Spotify, songs you added
   * with Play next / Add to queue are kept and still play first.
   */
  playSong(song: any, list?: any[], context?: string) {
    if (!song) return;
    const key = songKey(song);
    if (this.isCurrent(song) && (!list?.length || this.sameQueue(list))) { this.togglePlayPause(); return; } // same song: pause / resume

    const mineIdx = this.order.slice(this.pos + 1, this.pos + 1 + this.userCount);
    const mine = mineIdx.map((n) => this.queue[n]);
    let replaced = true;
    if (list?.length) { this.queue = [...list]; this.context.next(context ?? ''); }
    else if (!this.queue.some((s) => songKey(s) === key)) { this.queue = [song]; this.context.next(context ?? ''); }
    else replaced = false; // a song from the current queue: keep the queue (and the user's songs where they are)

    let i = this.queue.findIndex((s) => songKey(s) === key);
    if (i < 0) { this.queue = [song]; i = 0; replaced = true; }
    const keep = replaced
      ? this.appendUserSongs(mine.filter((s) => songKey(s) !== key))
      : mineIdx.filter((n) => n !== i);
    this.buildOrder(i, keep);
    this.load(this.queue[i]);
  }

  /** Play a whole list from the top (or a random song when shuffle is on). */
  playList(list: any[], shuffle?: boolean, context?: string) {
    if (!list?.length) return;
    if (shuffle != null) this.shuffle.next(shuffle);
    const start = this.shuffle.value ? Math.floor(Math.random() * list.length) : 0;
    const mine = this.pendingUserSongs();
    this.queue = [...list];
    this.context.next(context ?? '');
    this.buildOrder(start, this.appendUserSongs(mine));
    this.load(this.queue[start]);
  }

  /** The user's own queued songs that have not played yet. */
  private pendingUserSongs(): any[] {
    return this.order.slice(this.pos + 1, this.pos + 1 + this.userCount).map((i) => this.queue[i]);
  }

  /** Put songs at the end of `queue` and return their indexes (they are placed right after the current song by buildOrder). */
  private appendUserSongs(songs: any[]): number[] {
    return songs.map((s) => { this.queue.push(s); return this.queue.length - 1; });
  }

  /** Insert a song right after the current one. */
  playNext(song: any) {
    if (!this.song.value) { this.playSong(song, [song]); return; }
    this.queue.push(song);
    this.order.splice(this.pos + 1, 0, this.queue.length - 1); // front of the user queue
    this.userCount++;
    this.queueChanged();
    this.toast(`“${song.name}” will play next`);
  }

  /** Add a song to the end of the queue. */
  addToQueue(song: any) {
    if (!this.song.value) { this.playSong(song, [song]); return; }
    this.queue.push(song);
    // Spotify: queued songs play before the rest of the playlist, in the order they were added.
    this.order.splice(this.pos + 1 + this.userCount, 0, this.queue.length - 1);
    this.userCount++;
    this.queueChanged();
    this.toast(`Added “${song.name}” to queue`);
  }

  /** Jump to a song that is already coming up in the queue (Now Playing → "Next in queue"). */
  jumpTo(song: any) {
    const key = songKey(song);
    let p = this.order.findIndex((i, n) => n > this.pos && songKey(this.queue[i]) === key);
    if (p < 0) p = this.order.findIndex((i) => songKey(this.queue[i]) === key); // wrapped (repeat all)
    if (p < 0) { this.playSong(song); return; }
    this.userCount = Math.max(0, this.userCount - (p - this.pos));
    this.pos = p;
    this.load(this.queue[this.order[p]]);
  }

  play() {
    const a = this.audio;
    if (!a || !this.song.value) return;
    if (this.pendingStart != null || !a.getAttribute('src')) { this.load(this.song.value, this.pendingStart ?? 0); return; }
    a.play().catch(() => {});
  }

  pause() { this.audio?.pause(); }

  togglePlayPause() {
    const a = this.audio;
    if (!a || !this.song.value) return;
    a.paused ? this.play() : a.pause();
  }

  next() { this.advance(false); }

  /** `restart: false` always goes to the previous song (used by swiping the mini player). */
  previous(restart = true) {
    const a = this.audio;
    if (!a || !this.order.length) return;
    // Like Spotify: after 3 s the first press restarts the song.
    if ((restart && this.time.value > 3) || (this.pos <= 0 && this.repeat.value !== 'all')) { this.seekTo(0); this.play(); return; }
    this.userCount = 0;
    this.pos = this.pos <= 0 ? this.order.length - 1 : this.pos - 1;
    this.load(this.queue[this.order[this.pos]]);
  }

  seekTo(seconds: number) {
    const a = this.audio;
    if (!a) return;
    const max = this.duration.value || seconds;
    const t = Math.max(0, Math.min(seconds, max));
    if (this.pendingStart != null) this.pendingStart = t;
    else a.currentTime = t;
    this.time.next(t);
  }

  seekBy(delta: number) { this.seekTo(this.time.value + delta); }

  setVolume(v: number) {
    if (!this.audio) return;
    const vol = Math.min(1, Math.max(0, v));
    this.audio.volume = vol;
    this.volume.next(vol);
    if (vol > 0 && this.muted.value) { this.audio.muted = false; this.muted.next(false); }
    this.save(VOLUME_KEY, String(vol));
  }

  toggleMute() {
    if (!this.audio) return;
    const m = !this.muted.value;
    this.audio.muted = m;
    this.muted.next(m);
  }

  toggleShuffle() { this.setShuffle(!this.shuffle.value); }

  setShuffle(on: boolean) {
    if (on === this.shuffle.value) return;
    this.shuffle.next(on);
    // Keep the current song playing and re-plan everything after it (the user's own queue stays next).
    const cur = this.pos >= 0 ? this.order[this.pos] : 0;
    const mine = this.order.slice(this.pos + 1, this.pos + 1 + this.userCount);
    if (this.queue.length) this.buildOrder(cur, mine);
    this.saveSession();
  }

  toggleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    this.repeat.next(order[(order.indexOf(this.repeat.value) + 1) % order.length]);
    this.queueChanged();
  }

  /* ---------------- liked songs (library songs only, saved in this browser) ---------------- */

  canLike(song: any): boolean { return song?.source === 'library'; }
  isLiked(song: any): boolean { return this.liked.value.has(String(song?.id)); }

  toggleLike(song: any) {
    if (!this.canLike(song)) return;
    const next = new Set(this.liked.value);
    const id = String(song.id);
    const added = !next.has(id);
    added ? next.add(id) : next.delete(id);
    this.liked.next(next);
    this.save(LIKED_KEY, JSON.stringify([...next]));
    this.toast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
  }

  /* ---------------- internals ---------------- */

  /**
   * Play order starting at queue index `start`; shuffled (Fisher-Yates) when shuffle is on.
   * `mine` = queue indexes of the user's own queued songs: they always come right after the current song.
   */
  private buildOrder(start: number, mine: number[] = []) {
    const skip = new Set([start, ...mine]);
    const rest = this.queue.map((_, i) => i).filter((i) => !skip.has(i));
    if (this.shuffle.value) {
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      this.order = [start, ...mine, ...rest];
      this.pos = 0;
    } else {
      const inOrder = this.queue.map((_, i) => i).filter((i) => !mine.includes(i));
      const at = inOrder.indexOf(start);
      this.order = [...inOrder.slice(0, at + 1), ...mine, ...inOrder.slice(at + 1)];
      this.pos = at;
    }
    this.userCount = mine.length;
    this.queueChanged();
  }

  private sameQueue(list: any[]): boolean {
    return list.length === this.queue.length && list.every((s, i) => songKey(s) === songKey(this.queue[i]));
  }

  private queueChanged() {
    let next = this.order.slice(this.pos + 1).map((i) => this.queue[i]);
    if (this.repeat.value === 'all' && next.length < 20) next = next.concat(this.order.slice(0, this.pos).map((i) => this.queue[i]));
    this.upcoming.next(next.slice(0, 50));
    this.userUp.next(Math.min(this.userCount, next.length));
  }

  private load(song: any, startAt = 0) {
    const a = this.audio;
    if (!a) return;
    this.pendingStart = null;
    this.song.next(song);
    this.time.next(startAt);
    this.duration.next(0);
    this.buffering.next(true);
    a.src = song.url;
    if (startAt > 0) a.addEventListener('loadedmetadata', () => { a.currentTime = startAt; }, { once: true });
    a.play().catch(() => {}); // real failures arrive through the 'error' event
    this.updateMediaSession(song);
    this.queueChanged();
    this.saveSession();
    this.rememberRecent(song);
  }

  /** "Your Dhun" → Clear listening history: empties Recents / Recently played on this device. */
  clearRecent() {
    this.recent.next([]);
    this.save(RECENT_KEY, '[]');
  }

  private rememberRecent(song: any) {
    const key = songKey(song);
    if (!key) return;
    const { id, name, artist, year, imageUrl, url, source, playlist } = song;
    const list = [{ id, name, artist, year, imageUrl, url, source, playlist },
      ...this.recent.value.filter((s) => songKey(s) !== key)].slice(0, MAX_RECENT);
    this.recent.next(list);
    this.save(RECENT_KEY, JSON.stringify(list));
  }

  private onEnded() {
    if (this.repeat.value === 'one' && this.audio) {
      this.audio.currentTime = 0;
      this.audio.play().catch(() => {});
      return;
    }
    this.advance(true);
  }

  private advance(auto: boolean) {
    if (!this.order.length || !this.audio) return;
    let p = this.pos + 1;
    if (p >= this.order.length) {
      if (this.repeat.value !== 'all') {
        // End of the queue: like Spotify's autoplay, carry on with similar songs from the library.
        this.startAutoplay(auto);
        return;
      }
      if (this.shuffle.value) this.buildOrder(this.order[Math.floor(Math.random() * this.order.length)]);
      p = 0;
    }
    this.pos = p;
    if (this.userCount > 0) this.userCount--;
    this.load(this.queue[this.order[p]]);
  }

  private autoplaying = false;

  /** The queue ran out: queue ~10 library songs that fit the last one (same artist / playlist / era) and keep playing. */
  private startAutoplay(auto: boolean) {
    if (this.autoplaying) return;
    const last = this.song.value;
    this.autoplaying = true;
    const stop = () => { this.autoplaying = false; this.endQueue(auto); };
    if (!last) return stop();
    this.music.getSongs().pipe(take(1)).subscribe({
      next: (list) => {
        this.autoplaying = false;
        const have = new Set(this.queue.map(songKey));
        const people = (x: any) => String(x?.artist ?? '').toLowerCase().split(/\s*(?:,|&| x | feat\.? | ft\.? )\s*/).filter((n) => n.length > 1 && n !== 'unknown artist');
        const lastPeople = new Set(people(last));
        const lastYear = parseInt(last.year, 10) || 0;
        const picks = list
          .filter((c) => c.url && !have.has(songKey(c)))
          .map((c) => {
            let score = Math.random() * 1.5; // a little shuffle so it is not the same every time
            if (people(c).some((n) => lastPeople.has(n))) score += 3;
            if (last.playlist && c.playlist === last.playlist) score += 2;
            const y = parseInt(c.year, 10) || 0;
            if (lastYear && y && Math.abs(y - lastYear) <= 3) score += 1;
            return { c, score };
          })
          .sort((x, y) => y.score - x.score)
          .slice(0, 10)
          .map((x) => x.c);
        if (!picks.length) return this.endQueue(auto);
        this.context.next(AUTOPLAY_CONTEXT);
        const p = this.order.length;
        for (const c of picks) { this.queue.push(c); this.order.push(this.queue.length - 1); }
        this.userCount = 0;
        this.pos = p;
        this.load(this.queue[this.order[p]]);
      },
      error: stop,
    });
  }

  /** Nothing more to play: show the first song again, paused (Spotify behaviour). */
  private endQueue(auto: boolean) {
    this.pos = 0;
    this.userCount = 0;
    const first = this.queue[this.order[0]];
    if (first && (auto || this.order.length > 1)) this.cue(first);
  }

  /** Show a song in the player, paused at 0:00, without loading the audio yet. */
  private cue(song: any, at = 0) {
    this.audio?.pause();
    this.audio?.removeAttribute('src');
    this.audio?.load();
    this.pendingStart = at;
    this.song.next(song);
    this.time.next(at);
    this.duration.next(song.duration || 0);
    this.playing.next(false);
    this.buffering.next(false);
    this.updateMediaSession(song);
    this.queueChanged();
    this.saveSession();
  }

  private onError() {
    const song = this.song.value;
    if (!song || !this.audio?.getAttribute('src')) return;
    this.buffering.next(false);
    const key = songKey(song);
    // A library link may simply have expired (B2 links are temporary): fetch fresh ones once.
    if (song.source === 'library' && !this.retried.has(key)) {
      this.retried.add(key);
      const at = this.time.value;
      this.music.getSongs(true).subscribe({
        next: (list) => {
          const fresh = list.find((s) => String(s.id) === String(song.id));
          if (!fresh) return this.fail(song);
          this.queue = this.queue.map((s) => (songKey(s) === key ? fresh : s));
          this.load(fresh, at);
        },
        error: () => this.fail(song),
      });
      return;
    }
    this.fail(song);
  }

  private fail(song: any) {
    this.playing.next(false);
    // Is it the monthly listening cap? Ask the backend so we can say so (and not skip through everything).
    this.music.getStatus().subscribe({
      next: (st) => {
        if (st.listening?.blocked) {
          this.toast(`Monthly listening limit reached. Playback resumes on ${st.listening.resetsOn ?? 'the 1st of next month'}.`, 7000);
        } else this.skipBroken(song);
      },
      error: () => this.skipBroken(song),
    });
  }

  /** Like a real player: say what failed and move on to the next song. */
  private skipBroken(song: any) {
    this.failures++;
    if (this.order.length > 1 && this.failures < Math.min(this.order.length, 5)) {
      this.toast(`Couldn't play “${song.name}”. Skipping to the next song.`, 4000);
      this.advance(true);
    } else {
      this.toast(`Couldn't play “${song.name}”. The file may be missing or unavailable.`, 7000);
    }
  }

  private toast(msg: string, duration = 2500) {
    this.snack.open(msg, duration > 3000 ? 'Close' : undefined, { duration, panelClass: 'app-toast' });
  }

  /* ---------------- media session (lock screen / notification) ---------------- */

  private updateMediaSession(song: any) {
    if (typeof document !== 'undefined') document.title = `${song.name} · ${song.artist || 'Dhun'}`;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    let art: MediaImage[] = [];
    try {
      if (song.imageUrl && !song.imageUrl.startsWith('data:')) {
        const src = new URL(song.imageUrl, document.baseURI).href;
        art = ['96x96', '256x256', '512x512'].map((sizes) => ({ src, sizes }));
      }
    } catch { /* ignore */ }
    navigator.mediaSession.metadata = new MediaMetadata({ title: song.name, artist: song.artist, album: song.playlist || 'Dhun', artwork: art });
  }

  private updatePlaybackState() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = this.playing.value ? 'playing' : 'paused';
  }

  private updatePosition() {
    const a = this.audio;
    if (!a || typeof navigator === 'undefined' || !('mediaSession' in navigator) || !isFinite(a.duration) || !a.duration) return;
    try { navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate || 1 }); } catch { /* ignore */ }
  }

  /* ---------------- persistence (resume where you left off after a refresh) ---------------- */

  private saveSessionThrottled() {
    const now = Date.now();
    if (now - this.lastSaved > 5000) this.saveSession();
  }

  private saveSession() {
    this.lastSaved = Date.now();
    const song = this.song.value;
    if (!song) return;
    // Keep a window of the queue around the current song so huge libraries stay small in storage.
    const startPos = Math.max(0, this.pos - 50);
    const orderWin = this.order.slice(startPos, startPos + MAX_SAVED_QUEUE);
    const queue = orderWin.map((i) => this.queue[i]);
    this.save(SESSION_KEY, JSON.stringify({
      queue, pos: this.pos - startPos, time: this.time.value, context: this.context.value, user: this.userCount,
      shuffle: this.shuffle.value, repeat: this.repeat.value, muted: this.muted.value,
    }));
  }

  private restoreSettings() {
    try {
      const ids = JSON.parse(localStorage.getItem(LIKED_KEY) || '[]');
      if (Array.isArray(ids)) this.liked.next(new Set(ids.map(String)));
      const vol = parseFloat(localStorage.getItem(VOLUME_KEY) ?? '');
      if (!isNaN(vol)) { this.volume.next(vol); if (this.audio) this.audio.volume = vol; }

      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (s && Array.isArray(s.queue) && s.queue.length) {
        // The saved queue is already in play order.
        this.queue = s.queue;
        this.order = s.queue.map((_: any, i: number) => i);
        this.pos = Math.min(Math.max(0, s.pos | 0), s.queue.length - 1);
        if (typeof s.context === 'string') this.context.next(s.context);
        this.userCount = Math.max(0, Math.min(s.user | 0, s.queue.length - 1 - this.pos));
        if (s.shuffle) this.shuffle.next(true);
        if (['off', 'all', 'one'].includes(s.repeat)) this.repeat.next(s.repeat);
        if (s.muted && this.audio) { this.audio.muted = true; this.muted.next(true); }
        const song = this.queue[this.order[this.pos]];
        this.pendingStart = Math.max(0, +s.time || 0);
        this.song.next(song);
        this.time.next(this.pendingStart);
        this.queueChanged();
        this.refreshSavedSongs();
      }
    } catch { /* storage unavailable */ }
  }

  /**
   * The resumed queue was saved in this browser, so its titles / artists / covers / links may be
   * out of date (edited in the admin page since). Swap in the current versions from the server
   * and drop library songs that were deleted.
   */
  private refreshSavedSongs() {
    if (!this.queue.some((s) => s?.source === 'library')) return;
    this.music.getSongs(true).subscribe({
      next: (list) => {
        const byId = new Map(list.map((s) => [String(s.id), s]));
        const cur = this.song.value;
        const keep: any[] = [];
        for (const s of this.queue) {
          if (s?.source !== 'library') keep.push(s);
          else if (byId.has(String(s.id))) keep.push(byId.get(String(s.id)));
        }
        const curFresh = cur?.source === 'library' ? byId.get(String(cur.id)) : cur;
        if (!curFresh) { this.queue = []; this.order = []; this.pos = -1; this.pendingStart = null; this.song.next(null); this.upcoming.next([]); return; }
        this.queue = keep;
        this.order = keep.map((_, i) => i);
        this.pos = Math.max(0, keep.findIndex((s) => songKey(s) === songKey(curFresh)));
        if (this.pendingStart != null) this.song.next(curFresh);
        this.queueChanged();
      },
      error: () => {},
    });
  }

  private save(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  }
}
