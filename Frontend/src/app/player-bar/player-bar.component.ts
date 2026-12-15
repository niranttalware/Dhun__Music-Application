import { Component, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { MusicPlayerService, RepeatMode } from '../Services/music-player.service';
import { formatTime } from '../utils';

/** The fixed bar at the bottom of the app: now playing, transport controls, seek, volume. */
@Component({
  selector: 'app-player-bar',
  standalone: false,
  templateUrl: './player-bar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './player-bar.component.css',
})
export class PlayerBarComponent {
  get vm$() { return this.player.vm$; }
  fmt = formatTime;
  /** Seek position while the user is dragging (the audio only jumps when they let go). */
  dragValue: number | null = null;

  constructor(public player: MusicPlayerService, private router: Router) {}

  pct(value: number, max: number): number {
    return max > 0 ? Math.min(100, (value / max) * 100) : 0;
  }

  repeatLabel(r: RepeatMode): string {
    return r === 'off' ? 'Enable repeat' : r === 'all' ? 'Enable repeat one' : 'Disable repeat';
  }

  onSeekInput(e: Event) { this.dragValue = (e.target as HTMLInputElement).valueAsNumber; }
  onSeekCommit(e: Event) {
    this.player.seekTo((e.target as HTMLInputElement).valueAsNumber);
    this.dragValue = null;
  }
  onVolume(e: Event) { this.player.setVolume((e.target as HTMLInputElement).valueAsNumber); }

  expand() { this.router.navigate(['/player']); }

  /* ---- phones: swipe the mini player left (next) or right (previous), like Spotify ---- */
  dx = 0;
  settling = false;
  private startX = 0;
  private startY = 0;
  private axis: 'h' | 'v' | null = null;
  private swiped = false;
  private busy = false;

  onTouchStart(e: TouchEvent) {
    if (this.busy || e.touches.length !== 1 || !this.isPhone()) return;
    this.startX = e.touches[0].clientX; this.startY = e.touches[0].clientY;
    this.axis = null; this.swiped = false; this.settling = false;
  }

  onTouchMove(e: TouchEvent) {
    if (this.busy || e.touches.length !== 1 || !this.isPhone()) return;
    const mx = e.touches[0].clientX - this.startX, my = e.touches[0].clientY - this.startY;
    if (!this.axis && (Math.abs(mx) > 8 || Math.abs(my) > 8)) this.axis = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
    if (this.axis === 'h') this.dx = mx;
  }

  onTouchEnd() {
    if (this.axis !== 'h' || this.busy) { this.dx = 0; return; }
    this.swiped = true;                      // swallow the tap that follows a swipe
    const dir = this.dx < 0 ? -1 : 1;        // -1: swiped left -> next song, 1: swiped right -> previous
    if (Math.abs(this.dx) < 70) { this.settling = true; this.dx = 0; return; }
    this.busy = true; this.settling = true;
    this.dx = dir * window.innerWidth * 0.6; // slide the old song out
    setTimeout(() => {
      dir < 0 ? this.player.next() : this.player.previous(false);
      this.settling = false; this.dx = -dir * window.innerWidth * 0.6; // new song starts off-screen on the other side
      setTimeout(() => { this.settling = true; this.dx = 0; setTimeout(() => (this.busy = false), 200); }, 30);
    }, 160);
  }

  private isPhone(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
  }

  /** On phones the mini player behaves like Spotify's: tapping it opens Now Playing. */
  expandOnMobile() {
    if (this.swiped) { this.swiped = false; return; }
    if (this.isPhone()) this.expand();
  }
}
