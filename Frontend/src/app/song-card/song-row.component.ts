import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { MusicPlayerService } from '../Services/music-player.service';
import { songKey } from '../utils';

/** Compact list row (cover · title · artist · ⋮) used for search results and filtered lists. */
@Component({
  selector: 'app-song-row',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (player.status$ | async; as st) {
      <div class="srow" [class.active]="isCurrent(st)" tabindex="0" role="button"
        [attr.aria-label]="'Play ' + song.name" (click)="play(st)" (keydown.enter)="play(st)">
        <span class="srow-art">
          <img appCover [src]="song.imageUrl" alt="" loading="lazy">
          @if (isCurrent(st)) {
            <span class="srow-eq"><span class="eq" [class.paused]="!st.playing"><i></i><i></i><i></i></span></span>
          }
        </span>
        <span class="srow-text">
          <b>{{ song.name }}</b>
          <small>@if (tag) {
            <span class="src-tag">{{ tag }}</span>
          }{{ song.artist || 'Unknown artist' }}</small>
        </span>
        <button type="button" class="icon-btn srow-more" [matMenuTriggerFor]="menu" (click)="$event.stopPropagation()"
          (keydown.enter)="$event.stopPropagation()" aria-label="More options">
          <mat-icon>more_vert</mat-icon>
        </button>
      </div>
    }
    <mat-menu #menu="matMenu" class="app-menu">
      <button mat-menu-item (click)="player.playNext(song)"><mat-icon>playlist_play</mat-icon><span>Play next</span></button>
      <button mat-menu-item (click)="player.addToQueue(song)"><mat-icon>queue_music</mat-icon><span>Add to queue</span></button>
      @if (player.canLike(song)) {
        <button mat-menu-item (click)="player.toggleLike(song)">
          <mat-icon>{{ player.isLiked(song) ? 'heart_broken' : 'favorite_border' }}</mat-icon>
          <span>{{ player.isLiked(song) ? 'Remove from Liked Songs' : 'Save to Liked Songs' }}</span>
        </button>
      }
    </mat-menu>
    `,
})
export class SongRowComponent {
  @Input({ required: true }) song: any;
  @Input() queue: any[] = [];
  /** Where this list comes from, shown as "Playing from …". */
  @Input() context = '';
  /** Small label before the artist, e.g. "Audius". */
  @Input() tag = '';

  constructor(public player: MusicPlayerService) {}

  isCurrent(st: { song: any | null }): boolean {
    return !!st.song && songKey(st.song) === songKey(this.song);
  }

  play(st: { song: any | null }) {
    if (this.isCurrent(st)) this.player.togglePlayPause();
    else this.player.playSong(this.song, this.queue.length ? this.queue : [this.song], this.context);
  }
}
