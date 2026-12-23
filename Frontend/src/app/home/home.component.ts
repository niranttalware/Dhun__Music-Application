import { AfterViewChecked, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { COVER_FALLBACK, songKey } from '../utils';
import { ActivatedRoute } from '@angular/router';
import { Subject, Subscription, catchError, debounceTime, distinctUntilChanged, forkJoin, of, switchMap } from 'rxjs';
import { MusicService } from '../Services/music.service';
import { MusicPlayerService } from '../Services/music-player.service';
import { YouSheetService } from '../Services/you-sheet.service';
import { LIKED_NAME, LIKED_COLOR, RECENTS_NAME, RECENTS_COLOR, PlaylistMeta } from '../playlists';
import { Moment, festivalMoments, momentMix, songText, timeMoment } from '../moments';

/** `queue` = what plays from this shelf: for a playlist shelf, the shown songs first and then the rest of that playlist (Spotify plays the whole playlist). */
interface Shelf { title: string; sub?: string; songs: any[]; link?: string; queue?: any[]; }
interface Artist { name: string; count: number; imageUrl: string; }
interface MomentMix { m: Moment; songs: any[]; covers: string[]; }

const SHELF_SIZE = 16;
const PAGE = 40;

/** Small seeded random generator: same "random" picks all day, new picks tomorrow. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: T[], rand: () => number): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Songs with a real cover first: shelves look much better that way. */
const hasCover = (s: any) => !!s.imageUrl && s.imageUrl !== COVER_FALLBACK;
const coverFirst = (list: any[]) => [...list.filter(hasCover), ...list.filter((s) => !hasCover(s))];
const yearOf = (s: any) => { const m = String(s.year ?? '').match(/\d{4}/); return m ? +m[0] : 0; };
const hasArtist = (s: any) => !!s.artist && !/^unknown artist$/i.test(s.artist.trim());

@Component({
  selector: 'app-home',
  standalone: false,
  templateUrl: './home.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./home.component.css'],
})
export class HomeComponent implements OnInit, OnDestroy, AfterViewChecked {
  playlists: PlaylistMeta[] = [];
  likedName = LIKED_NAME;
  recentsName = RECENTS_NAME;
  recentsColor = RECENTS_COLOR;
  likedColor = LIKED_COLOR;

  songs: any[] = [];          // your library (PostgreSQL + B2)
  onlineSongs: any[] = [];    // Jamendo search results (only when a key is set)
  audiusSongs: any[] = [];    // Audius search results

  shelves: Shelf[] = [];
  artists: Artist[] = [];
  recent: any[] = [];
  /** Festival + time-of-day mixes shown as big cards at the top of home. */
  moments: MomentMix[] = [];
  /** "Now" for the moments. `?on=2026-09-15T08:00` overrides it (handy to preview a festival). */
  private now = new Date();
  private clock?: ReturnType<typeof setInterval>;
  recentRaw: any[] = [];

  searchTerm = '';
  /** Search box visible on phones (desktop always shows it). */
  searchOpen = false;
  activeChip = 'All';
  loading = true;
  error = false;
  skeletons = Array.from({ length: 6 });
  /** How many rows are rendered in list views (more load as you scroll). */
  shown = PAGE;

  private search$ = new Subject<string>();
  private sub = new Subscription();
  private observer?: IntersectionObserver;
  private observed?: Element;

  @ViewChild('moreSentinel') sentinel?: ElementRef<HTMLElement>;
  @ViewChild('searchBox') searchBox?: ElementRef<HTMLInputElement>;

  constructor(
    private music: MusicService,
    public player: MusicPlayerService,
    private route: ActivatedRoute,
    private zone: NgZone,
    private youSheet: YouSheetService,
  ) {}

  /** Phone header: the round button opens the shared "Your Dhun" profile panel. */
  openSheet() { this.youSheet.open(); }

  ngOnInit(): void {
    this.loadLibrary();
    // Sidebar / bottom-bar "Search" opens home with ?search=1: show + focus the box.
    this.sub.add(this.route.queryParamMap.subscribe((q) => {
      const on = q.get('on');
      const at = on ? new Date(on) : new Date();
      this.now = isNaN(+at) ? new Date() : at;
      if (this.songs.length) this.buildShelves();
      this.searchOpen = !!q.get('search');
      if (this.searchOpen) setTimeout(() => this.searchBox?.nativeElement.focus(), 0);
      else if (this.searchTerm) { this.searchTerm = ''; this.onSearch(); } // Home tab: back to the home feed
    }));
    this.sub.add(this.player.recent$.subscribe((r) => { this.recentRaw = r; this.buildRecent(); }));
    // Morning turns into afternoon while the app is open: refresh the moment every 10 minutes.
    this.clock = setInterval(() => {
      if (this.route.snapshot.queryParamMap.get('on')) return;
      const before = timeMoment(this.now).key;
      this.now = new Date();
      if (timeMoment(this.now).key !== before) this.zone.run(() => this.buildShelves());
    }, 10 * 60 * 1000);
    // Online catalogues: debounced, and only the latest search wins.
    this.sub.add(
      this.search$
        .pipe(
          debounceTime(350),
          distinctUntilChanged(),
          switchMap((term) =>
            !term ? of({ online: [] as any[], audius: [] as any[] }) : forkJoin({
              online: this.music.searchOnline(term).pipe(catchError(() => of([]))),
              audius: this.music.searchAudius(term).pipe(catchError(() => of([]))),
            })
          )
        )
        .subscribe(({ online, audius }) => {
          this.onlineSongs = online;
          this.audiusSongs = audius;
        })
    );
  }

  ngOnDestroy(): void { this.sub.unsubscribe(); this.observer?.disconnect(); clearInterval(this.clock); }

  /** Infinite scroll for list views. */
  ngAfterViewChecked(): void {
    const el = this.sentinel?.nativeElement;
    if (el === this.observed || typeof IntersectionObserver === 'undefined') return;
    this.observer?.disconnect();
    this.observed = el;
    if (!el) return;
    this.observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) this.zone.run(() => this.showMore());
    }, { rootMargin: '600px' });
    this.observer.observe(el);
  }

  showMore() { this.shown += PAGE; }
  /** The Dhun logo was clicked while already on home: back to the main feed, at the top. */
  @HostListener('window:dhunhome')
  backToFeed() {
    if (this.searchTerm) { this.searchTerm = ''; this.onSearch(); }
    this.setChip('All');
  }

  setChip(name: string) {
    this.activeChip = name;
    this.shown = PAGE;
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }
  trackSong = (_: number, s: any) => songKey(s);
  trackShelf = (_: number, s: Shelf) => s.title;

  loadLibrary() {
    this.loading = true;
    this.error = false;
    this.music.getPlaylists().subscribe({
      next: (p) => { this.playlists = p; this.buildShelves(); },
      error: () => (this.playlists = []),
    });
    this.music.getSongs().subscribe({
      next: (songs) => { this.songs = songs; this.loading = false; this.buildShelves(); this.buildRecent(); },
      error: () => { if (!this.songs.length) this.error = true; this.loading = false; }, // keep the saved copy on screen if the server is slow or down
    });
  }

  /** Home sections, worked out once per load (not on every change detection). */
  private buildShelves() {
    const songs = this.songs;
    if (!songs.length) { this.shelves = []; this.artists = []; this.moments = []; return; }
    const d = this.now;
    const rand = seeded(d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate());
    const shelves: Shelf[] = [];

    shelves.push({ title: 'Picked for you today', sub: 'Fresh mix from your library, new every day',
      songs: coverFirst(shuffled(songs, rand)).slice(0, SHELF_SIZE) });

    for (const p of this.playlists) {
      const list = songs.filter((s) => s.playlist === p.name);
      if (!list.length) continue;
      const shown = coverFirst(shuffled(list, rand)).slice(0, SHELF_SIZE);
      const onShelf = new Set(shown);
      shelves.push({ title: p.name, songs: shown, link: p.name, queue: [...shown, ...list.filter((s) => !onShelf.has(s))] });
    }

    const latest = songs.filter((s) => yearOf(s) && hasCover(s)).sort((a, b) => yearOf(b) - yearOf(a)).slice(0, SHELF_SIZE);
    if (latest.length >= 6) shelves.splice(1, 0, { title: 'Latest releases', sub: 'The newest songs in your library', songs: latest });

    const old = songs.filter((s) => yearOf(s) && yearOf(s) < 2010);
    if (old.length >= 6) shelves.push({ title: 'Throwback classics', sub: 'Before 2010', songs: coverFirst(shuffled(old, rand)).slice(0, SHELF_SIZE) });

    this.shelves = shelves;

    // Moments: festivals first (only when the library has songs for them), then the time of day.
    const mixes: MomentMix[] = [];
    for (const m of festivalMoments(d)) {
      const list = songs.filter((s) => m.match.test(songText(s)));
      if (list.length >= 4) mixes.push(this.mix(m, list, rand));
    }
    // Time of day: the same mix the rail's day dial plays.
    const tm = timeMoment(d);
    const tmSongs = momentMix(tm, songs, d, COVER_FALLBACK);
    mixes.push({ m: tm, songs: tmSongs, covers: tmSongs.filter(hasCover).slice(0, 4).map((s) => s.imageUrl) });
    this.moments = mixes;

    // Top artists: count each credited artist ("A, B & C" counts for all three).
    const map = new Map<string, Artist>();
    for (const s of songs) {
      if (!hasArtist(s)) continue;
      for (const raw of s.artist.split(/\s*(?:,|&| x | feat\.? | ft\.? )\s*/i)) {
        const name = raw.trim();
        if (name.length < 2) continue;
        const k = name.toLowerCase();
        const a = map.get(k) ?? { name, count: 0, imageUrl: '' };
        a.count++;
        if (!a.imageUrl && hasCover(s)) a.imageUrl = s.imageUrl;
        map.set(k, a);
      }
    }
    this.artists = [...map.values()].filter((a) => a.count >= 2 && a.imageUrl).sort((a, b) => b.count - a.count).slice(0, 14);
  }

  private mix(m: Moment, list: any[], rand: () => number): MomentMix {
    const picked = coverFirst(shuffled(list, rand)).slice(0, 50);
    return { m, songs: picked, covers: picked.filter(hasCover).slice(0, 4).map((s) => s.imageUrl) };
  }

  /** Recently played, with fresh stream URLs from the library when we have them. */
  private buildRecent() {
    const byKey = new Map(this.songs.map((s) => [songKey(s), s]));
    this.recent = this.recentRaw
      .map((s) => (s.source === 'library' ? byKey.get(songKey(s)) : s))
      .filter(Boolean)
      .slice(0, SHELF_SIZE);
  }

  /** "Shubh prabhat", "Namaste", "Shubh sandhya", "Shubh ratri" */
  get greeting(): string { return timeMoment(this.now).kicker; }

  get searching(): boolean { return this.searchTerm.trim().length > 0; }
  get quickPlaylists(): PlaylistMeta[] { return this.playlists.slice(0, 7); }

  /** Songs of the selected chip (list view). */
  get chipSongs(): any[] {
    return this.activeChip === 'All' ? [] : this.songs.filter((s) => s.playlist === this.activeChip);
  }

  /** Library songs matching the search box. */
  get searchResults(): any[] {
    const q = this.searchTerm.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    return this.songs.filter((s) => {
      const text = `${s.name} ${s.artist} ${s.playlist ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }

  get noResults(): boolean {
    return this.searching && !this.searchResults.length && !this.onlineSongs.length && !this.audiusSongs.length;
  }

  /** Stable colour per playlist name for the "Browse all" tiles. */
  tileColor(name: string): string {
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h}, 55%, 38%)`;
  }

  playAll(list: any[], shuffle = false, context = '') { if (list.length) this.player.playList(list, shuffle, context); }

  /** Desktop ‹ › buttons: scroll a shelf by most of its visible width. */
  scrollShelf(el: HTMLElement, dir: 1 | -1) { el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' }); }

  openArtist(a: Artist) {
    this.searchTerm = a.name;
    this.searchOpen = true;
    this.shown = PAGE;
    this.onSearch();
    document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onSearch() { this.shown = PAGE; this.search$.next(this.searchTerm.trim()); }

  clearSearch() { this.searchTerm = ''; this.onSearch(); this.searchBox?.nativeElement.focus(); }
}
