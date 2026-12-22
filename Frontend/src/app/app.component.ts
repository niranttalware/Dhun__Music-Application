import { Component, HostListener, NgZone, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filter, map } from 'rxjs';
import { LIKED_NAME, RECENTS_NAME, PlaylistMeta } from './playlists';
import { MusicService } from './Services/music.service';
import { MusicPlayerService } from './Services/music-player.service';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {
  title = 'Music_Application';
  playlists: PlaylistMeta[] = [];
  likedName = LIKED_NAME;
  recentsName = RECENTS_NAME;
  onPlayer = false;
  canInstall = false;
  readonly hasSong$;
  private installEvent: any = null;

  constructor(
    private player: MusicPlayerService,
    private music: MusicService,
    private router: Router,
    private snack: MatSnackBar,
    private zone: NgZone,
    private sw: SwUpdate,
  ) {
    this.hasSong$ = this.player.currentSong$.pipe(map((s) => !!s));
    this.music.getPlaylists().subscribe({ next: (p) => (this.playlists = p), error: () => (this.playlists = []) });
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.onPlayer = (e as NavigationEnd).urlAfterRedirects.startsWith('/player');
    });
  }

  ngOnInit(): void {
    if (typeof window === 'undefined') return;

    // "Install app" button (Chrome / Edge / Android). iOS uses Share → Add to Home Screen.
    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.zone.run(() => { this.installEvent = e; this.canInstall = true; });
    });
    window.addEventListener('appinstalled', () => this.zone.run(() => { this.canInstall = false; this.installEvent = null; }));

    // A new version was deployed: offer a reload instead of silently serving the old one.
    if (this.sw.isEnabled) {
      this.sw.versionUpdates.pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY')).subscribe(() => {
        this.snack.open('A new version of the app is available.', 'Reload', { panelClass: 'app-toast' })
          .onAction().subscribe(() => document.location.reload());
      });
    }
  }

  /** The rail opens on hover; after choosing an item it folds back until the mouse leaves it. */
  railClosed = false;
  closeRail(e: MouseEvent) {
    const item = (e.target as HTMLElement).closest('a, button');
    if (!item) return;
    this.railClosed = true;
    // a mouse click leaves focus on the link, which would keep the rail open
    if (e.detail > 0) (item as HTMLElement).blur();
  }

  /** The Dhun logo / name: from any page it goes home (routerLink); already on home, it resets to the home feed. */
  goHome() {
    const t = this.router.parseUrl(this.router.url);
    const onHome = (t.root.children['primary']?.segments.length ?? 0) === 0;
    if (onHome && !t.queryParams['search']) window.dispatchEvent(new Event('dhunhome'));
  }

  async install() {
    if (!this.installEvent) return;
    this.installEvent.prompt();
    await this.installEvent.userChoice.catch(() => null);
    this.installEvent = null;
    this.canInstall = false;
  }

  /**
   * Keyboard shortcuts (like Spotify / YouTube Music):
   *   Space / K = play-pause · Shift+→ / Shift+N = next · Shift+← / Shift+P = previous
   *   → / ← = seek 5 s · ↑ / ↓ = volume · M = mute · S = shuffle · R = repeat · L = like
   */
  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement;
    if (el.closest('input, textarea, select, [contenteditable]')) return;
    const onControl = !!el.closest('button, a, [role="button"], [role="menuitem"]');
    const p = this.player;
    const song = p.currentSong;
    const k = e.key.toLowerCase();

    let handled = true;
    if ((e.code === 'Space' && !onControl) || k === 'k') p.togglePlayPause();
    else if (e.shiftKey && (e.key === 'ArrowRight' || k === 'n')) p.next();
    else if (e.shiftKey && (e.key === 'ArrowLeft' || k === 'p')) p.previous();
    else if (e.key === 'ArrowRight' && song) p.seekBy(5);
    else if (e.key === 'ArrowLeft' && song) p.seekBy(-5);
    else if (e.key === 'ArrowUp' && song && !onControl) p.setVolume(p.currentVolume + 0.1);
    else if (e.key === 'ArrowDown' && song && !onControl) p.setVolume(p.currentVolume - 0.1);
    else if (k === 'm') p.toggleMute();
    else if (k === 's' && !e.shiftKey) p.toggleShuffle();
    else if (k === 'r' && !e.shiftKey) p.toggleRepeat();
    else if (k === 'l' && song) p.toggleLike(song);
    else handled = false;
    if (handled) e.preventDefault();
  }

}
