import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { MusicService } from '../Services/music.service';
import { MusicPlayerService } from '../Services/music-player.service';
import { LIKED_NAME, LIKED_COLOR, RECENTS_NAME, RECENTS_COLOR, PlaylistMeta } from '../playlists';
import { formatYear, songKey } from '../utils';

export type SortKey = 'default' | 'title' | 'artist' | 'newest';

const yearOf = (s: any) => { const m = String(s.year ?? '').match(/\d{4}/); return m ? +m[0] : 0; };

@Component({
  selector: 'app-playlist',
  standalone: false,
  templateUrl: './playlist.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./playlist.component.css'],
})
export class PlaylistComponent implements OnInit, OnDestroy {
  name = '';
  color = '#333';
  imageUrl = '';
  isLiked = false;           // the special "Liked Songs" playlist
  isRecents = false;         // the special "Recents" list (songs played lately, newest first)
  allSongs: any[] = [];
  loading = true;

  /** All songs of this playlist (unfiltered, default order). */
  base: any[] = [];
  /** What the list shows: `base` after find + sort. Play buttons use this order. */
  songs: any[] = [];
  /** "Arijit Singh, Pritam and more" */
  artistLine = '';

  filter = '';
  findOpen = false;
  sort: SortKey = 'default';
  readonly sortLabels: Record<SortKey, string> = { default: 'Custom order', title: 'Title', artist: 'Artist', newest: 'Newest first' };
  readonly sortKeys: SortKey[] = ['default', 'title', 'artist', 'newest'];

  /** The hero has scrolled away: show the compact sticky header. */
  scrolled = false;

  get status$() { return this.player.status$; }
  year = formatYear;
  private sub = new Subscription();
  private metas: PlaylistMeta[] = [];
  private likedIds = new Set<string>();
  private recentRaw: any[] = [];
  private scroller: HTMLElement | null = null;
  private onScroll = () => {
    const s = (this.scroller?.scrollTop ?? 0) > 260;
    if (s !== this.scrolled) this.zone.run(() => (this.scrolled = s));
  };

  @ViewChild('findBox') findBox?: ElementRef<HTMLInputElement>;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private location: Location,
    private music: MusicService,
    private zone: NgZone,
    public player: MusicPlayerService
  ) {}

  ngOnInit(): void {
    this.sub.add(this.player.liked$.subscribe((ids) => { this.likedIds = ids; this.recompute(); }));
    this.sub.add(this.player.recent$.subscribe((r) => { this.recentRaw = r; this.recompute(); }));
    // paramMap (not snapshot): moving between playlists reuses this component.
    this.sub.add(this.route.paramMap.subscribe((p) => {
      this.filter = ''; this.findOpen = false; this.sort = 'default';
      this.setPlaylist(p.get('name') ?? '');
      this.scroller?.scrollTo({ top: 0 });
    }));
    this.music.getPlaylists().subscribe({
      next: (list) => { this.metas = list; this.setPlaylist(this.name); },
      error: () => {},
    });
    this.music.getSongs().subscribe({
      next: (songs) => { this.allSongs = songs; this.loading = false; this.recompute(); },
      error: () => { this.loading = false; this.recompute(); }, // keep the saved copy if the server is slow or down
    });
    this.scroller = typeof document !== 'undefined' ? document.querySelector('.main') : null;
    this.zone.runOutsideAngular(() => this.scroller?.addEventListener('scroll', this.onScroll, { passive: true }));
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
    this.scroller?.removeEventListener('scroll', this.onScroll);
  }

  private setPlaylist(name: string) {
    this.isLiked = name === LIKED_NAME;
    this.isRecents = name === RECENTS_NAME;
    const meta = this.metas.find((p) => p.name === name);
    this.name = this.isLiked ? LIKED_NAME : this.isRecents ? RECENTS_NAME : meta?.name ?? name;
    this.color = this.isLiked ? LIKED_COLOR : this.isRecents ? RECENTS_COLOR : meta?.color ?? '#333';
    this.imageUrl = meta?.imageUrl ?? '';
    this.recompute();
  }

  /** Worked out only when something changes (not on every change detection). */
  recompute() {
    if (this.isRecents) {
      // Newest first. Library songs are swapped for their fresh copy (new stream links); songs that were deleted are dropped.
      const byKey = new Map(this.allSongs.map((s) => [songKey(s), s]));
      this.base = this.recentRaw
        .map((s) => (s.source === 'library' ? byKey.get(songKey(s)) ?? (this.loading ? s : undefined) : s))
        .filter((s): s is any => !!s);
    } else {
      this.base = this.isLiked
        ? this.allSongs.filter((s) => this.likedIds.has(String(s.id)))
        : this.allSongs.filter((s) => s.playlist === this.name);
    }

    const q = this.filter.trim().toLowerCase();
    let list = q ? this.base.filter((s) => `${s.name} ${s.artist}`.toLowerCase().includes(q)) : this.base.slice();
    const by = (f: (s: any) => string) => (a: any, b: any) => f(a).localeCompare(f(b), undefined, { sensitivity: 'base' });
    if (this.sort === 'title') list.sort(by((s) => s.name ?? ''));
    else if (this.sort === 'artist') list.sort(by((s) => s.artist ?? ''));
    else if (this.sort === 'newest') list.sort((a, b) => yearOf(b) - yearOf(a));
    this.songs = list;

    // Top artists of the playlist for the description line.
    const count = new Map<string, number>();
    for (const s of this.base) {
      for (const a of String(s.artist ?? '').split(/\s*(?:,|&)\s*/)) {
        const n = a.trim();
        if (n && !/^unknown artist$/i.test(n)) count.set(n, (count.get(n) ?? 0) + 1);
      }
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);
    this.artistLine = top.length ? top.join(', ') + (count.size > 3 ? ' and more' : '') : '';
  }

  setSort(k: SortKey) { this.sort = k; this.recompute(); }

  toggleFind() {
    this.findOpen = !this.findOpen;
    if (this.findOpen) setTimeout(() => this.findBox?.nativeElement.focus(), 0);
    else if (this.filter) { this.filter = ''; this.recompute(); }
  }

  back() {
    window.history.length > 1 ? this.location.back() : this.router.navigate(['/']);
  }

  isCurrent(st: { song: any | null }, song: any): boolean {
    return !!st.song && songKey(st.song) === songKey(song);
  }

  /** Is the song that is playing right now part of this playlist? */
  playingHere(st: { song: any | null }): boolean {
    return !!st.song && this.base.some((s) => songKey(s) === songKey(st.song));
  }

  play(song: any) { this.player.playSong(song, this.songs, this.name); }

  playAll(st: { song: any | null }) {
    if (!this.songs.length) return;
    if (this.playingHere(st)) this.player.togglePlayPause();
    else this.player.playList(this.songs, undefined, this.name);
  }

  shuffleAll() {
    if (!this.songs.length) return;
    this.player.playList(this.songs, true, this.name);
  }

  trackById = (_: number, s: any) => songKey(s);
}
