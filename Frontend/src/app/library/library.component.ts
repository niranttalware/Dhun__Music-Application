import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService } from '../Services/music.service';
import { MusicPlayerService } from '../Services/music-player.service';
import { LIKED_COLOR, LIKED_NAME, PlaylistMeta, RECENTS_COLOR, RECENTS_NAME } from '../playlists';
import { songKey } from '../utils';

interface LibItem { name: string; sub: string; imageUrl?: string; icon?: string; color: string; pinned?: boolean; }
export type LibFilter = 'all' | 'liked' | 'recents' | 'playlists';

/** "Your Library": Liked Songs and Recents pinned first, then every playlist (the phone's Library tab; also on web). */
@Component({
  selector: 'app-library',
  standalone: false,
  templateUrl: './library.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class LibraryComponent implements OnInit, OnDestroy {
  playlists: PlaylistMeta[] = [];
  likedCount = 0;
  recentCount = 0;
  loading = true;
  private likedIds = new Set<string>();
  private songIds = new Set<string>();
  private songs: any[] = [];
  private recentRaw: any[] = [];

  /** Filter chips: All · Liked · Recents · Playlists. Liked / Recents show their songs right here. */
  filter: LibFilter = 'all';
  readonly filters: { key: LibFilter; label: string; icon: string }[] = [
    { key: 'all', label: 'All', icon: 'apps' },
    { key: 'liked', label: 'Liked', icon: 'favorite' },
    { key: 'recents', label: 'Recents', icon: 'history' },
    { key: 'playlists', label: 'Playlists', icon: 'queue_music' },
  ];
  readonly likedName = LIKED_NAME;
  readonly recentsName = RECENTS_NAME;
  likedSongs: any[] = [];
  recentSongs: any[] = [];
  private sub = new Subscription();

  get status$() { return this.player.status$; }
  get context$() { return this.player.context$; }

  constructor(private music: MusicService, private player: MusicPlayerService) {}

  ngOnInit() {
    if (typeof document !== 'undefined') document.querySelector('.main')?.scrollTo({ top: 0 });
    this.sub.add(this.music.getPlaylists().subscribe({ next: (p) => { this.playlists = p; this.loading = false; }, error: () => (this.loading = false) }));
    // Liked count = liked songs that still exist in the library (same as the Liked Songs page).
    this.sub.add(this.music.getSongs().subscribe({ next: (s) => { this.songs = s; this.songIds = new Set(s.map((x) => String(x.id))); this.countLiked(); this.buildRecent(); }, error: () => {} }));
    this.sub.add(this.player.liked$.subscribe((ids) => { this.likedIds = ids; this.countLiked(); }));
    this.sub.add(this.player.recent$.subscribe((r) => { this.recentRaw = r; this.recentCount = r.length; this.buildRecent(); }));
  }
  ngOnDestroy() { this.sub.unsubscribe(); }

  private countLiked() {
    this.likedCount = this.songIds.size ? [...this.likedIds].filter((id) => this.songIds.has(id)).length : this.likedIds.size;
    // same list as the Liked Songs page
    this.likedSongs = this.songs.filter((s) => this.likedIds.has(String(s.id)));
  }

  /** Same list as the Recents page: newest first, library songs swapped for their fresh copy, deleted ones dropped. */
  private buildRecent() {
    const byKey = new Map(this.songs.map((s) => [songKey(s), s]));
    this.recentSongs = this.recentRaw
      .map((s) => (s.source === 'library' ? byKey.get(songKey(s)) ?? (this.songs.length ? undefined : s) : s))
      .filter((s): s is any => !!s);
  }

  setFilter(f: LibFilter) { this.filter = f; if (typeof document !== 'undefined') document.querySelector('.main')?.scrollTo({ top: 0 }); }

  /** Liked / Recents filter: play the list (or shuffle it), named so "Playing from" shows it. */
  playList(list: any[], name: string, shuffle = false) { if (list.length) this.player.playList(list, shuffle, name); }

  get items(): LibItem[] {
    const n = (c: number) => `${c} ${c === 1 ? 'song' : 'songs'}`;
    if (this.filter === 'playlists') {
      return this.playlists.map((p) => ({ name: p.name, sub: `Playlist · ${n(p.songCount ?? 0)}`, imageUrl: p.imageUrl, color: p.color || '#ff9f1c' }));
    }
    return [
      { name: LIKED_NAME, sub: `Your favourites · ${n(this.likedCount)}`, icon: 'favorite', color: LIKED_COLOR, pinned: true },
      { name: RECENTS_NAME, sub: `Your history · ${n(this.recentCount)}`, icon: 'history', color: RECENTS_COLOR, pinned: true },
      ...this.playlists.map((p) => ({ name: p.name, sub: `Playlist · ${n(p.songCount ?? 0)}`, imageUrl: p.imageUrl, color: p.color || '#ff9f1c' })),
    ];
  }

  trackName = (_: number, i: LibItem) => i.name;
}
