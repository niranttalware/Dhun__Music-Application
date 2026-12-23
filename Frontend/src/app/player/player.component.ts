import { Component, ElementRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Location } from '@angular/common';
import { Router } from '@angular/router';
import { MusicPlayerService } from '../Services/music-player.service';
import { formatTime, formatYear } from '../utils';

/** Full-screen "Now Playing" view. */
@Component({
  selector: 'app-player',
  standalone: false,
  templateUrl: './player.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./player.component.css'],
})
export class PlayerComponent {
  get vm$() { return this.player.vm$; }
  get upNext$() { return this.player.upNext$; }
  /** Where the queue came from ("Playing from …") and how many upcoming songs the user queued. */
  get context$() { return this.player.context$; }
  get userUp$() { return this.player.userUp$; }
  fmt = formatTime;
  year = formatYear;
  dragValue: number | null = null;

  constructor(public player: MusicPlayerService, private router: Router, private location: Location, private snack: MatSnackBar) {}

  /** Always open at the top (the record), not at the scroll position of the previous page. */
  ngOnInit() { if (typeof document !== 'undefined') document.querySelector('.main')?.scrollTo({ top: 0 }); }

  pct(value: number, max: number): number { return max > 0 ? Math.min(100, (value / max) * 100) : 0; }
  onSeekInput(e: Event) { this.dragValue = (e.target as HTMLInputElement).valueAsNumber; }
  onSeekCommit(e: Event) { this.player.seekTo((e.target as HTMLInputElement).valueAsNumber); this.dragValue = null; }
  onVolume(e: Event) { this.player.setVolume((e.target as HTMLInputElement).valueAsNumber); }

  back() {
    // history.length > 1 when we arrived from another page of the app
    window.history.length > 1 ? this.location.back() : this.router.navigate(['/']);
  }

  playUpNext(song: any) { this.player.jumpTo(song); }

  /** Phones/tablets use hardware volume, so the slider is hidden there. */
  readonly touch = typeof matchMedia !== 'undefined' && matchMedia('(hover: none)').matches;

  @ViewChild('queue', { read: ElementRef }) queueEl?: ElementRef<HTMLElement>;

  showQueue() { this.queueEl?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  openPlaylist(song: any) { if (song.playlist) this.router.navigate(['/playlist', song.playlist]); }

  async share(song: any) {
    const text = `${song.name}${song.artist ? ' · ' + song.artist : ''} on Dhun`;
    const url = location.origin;
    try {
      if (navigator.share) { await navigator.share({ title: song.name, text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      this.snack.open('Link copied', undefined, { duration: 2000, panelClass: 'app-toast' });
    } catch { /* user closed the share sheet */ }
  }
}
