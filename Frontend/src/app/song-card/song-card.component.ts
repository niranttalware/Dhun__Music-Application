import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { MusicPlayerService } from '../Services/music-player.service';
import { songKey } from '../utils';

/** Record-sleeve cover card (a vinyl peeks out behind the cover). Clicking plays / pauses the song inside `queue`. */
@Component({
  selector: 'app-song-card',
  standalone: false,
  templateUrl: './song-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './song-card.component.css',
})
export class SongCardComponent {
  @Input({ required: true }) song: any;
  /** The list this card belongs to, so Next / Previous stay inside it. */
  @Input() queue: any[] = [];
  /** Where this list comes from, shown as "Playing from …". */
  @Input() context = '';

  get status$() { return this.player.status$; }

  constructor(public player: MusicPlayerService) {}

  isCurrent(st: { song: any | null }): boolean {
    return !!st.song && songKey(st.song) === songKey(this.song);
  }

  play() {
    this.player.playSong(this.song, this.queue.length ? this.queue : [this.song], this.context);
  }
}
