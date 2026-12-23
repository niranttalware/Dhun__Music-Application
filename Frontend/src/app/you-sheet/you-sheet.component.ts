import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { MusicPlayerService } from '../Services/music-player.service';
import { InstallService } from '../Services/install.service';
import { YouSheetService } from '../Services/you-sheet.service';
import { LIKED_NAME, RECENTS_NAME } from '../playlists';
import { APP_VERSION } from '../app-version';

/**
 * "Your Dhun": the listener's profile panel (no sign-in yet: a guest profile kept on this device).
 * Phones: a bottom sheet (swipe down to close). Web: a panel next to the sidebar.
 */
@Component({
  selector: 'app-you-sheet',
  standalone: false,
  templateUrl: './you-sheet.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class YouSheetComponent implements OnInit, OnDestroy {
  open = false;
  confirmClear = false;
  likedCount = 0;
  recent: any[] = [];
  readonly likedName = LIKED_NAME;
  readonly recentsName = RECENTS_NAME;
  readonly version = APP_VERSION;
  private clearTimer: any;
  private sub = new Subscription();

  /** Drag the sheet down to close it (finger follows; past ~110px or a quick flick closes). */
  sheetDy = 0;
  sheetFade = 1;
  sheetDragging = false;
  private touchY0 = 0;
  private touchT0 = 0;

  constructor(
    private sheet: YouSheetService,
    private player: MusicPlayerService,
    private installer: InstallService,
    private snack: MatSnackBar,
  ) {}

  ngOnInit() {
    this.sub.add(this.sheet.open$.subscribe((o) => {
      this.open = o;
      this.confirmClear = false; this.sheetDy = 0; this.sheetFade = 1; this.sheetDragging = false;
      // focus the panel itself (not a button), so screen readers land inside it without a focus ring on the close button
      if (o) setTimeout(() => (document.querySelector('.you-sheet') as HTMLElement | null)?.focus({ preventScroll: true }), 50);
    }));
    this.sub.add(this.player.liked$.subscribe((ids) => (this.likedCount = ids.size)));
    this.sub.add(this.player.recent$.subscribe((r) => (this.recent = r)));
  }
  ngOnDestroy() { this.sub.unsubscribe(); clearTimeout(this.clearTimer); }

  close() { this.sheet.close(); }

  @HostListener('document:keydown.escape')
  onEscape() { if (this.open) this.close(); }

  sheetTouchStart(e: TouchEvent) { this.touchY0 = e.touches[0].clientY; this.touchT0 = Date.now(); this.sheetDragging = true; }
  sheetTouchMove(e: TouchEvent) {
    if (!this.sheetDragging) return;
    this.sheetDy = Math.max(0, e.touches[0].clientY - this.touchY0);
    this.sheetFade = Math.max(0.2, 1 - this.sheetDy / 400);
  }
  sheetTouchEnd() {
    if (!this.sheetDragging) return;
    this.sheetDragging = false;
    const quick = Date.now() - this.touchT0 < 250 && this.sheetDy > 40;
    if (this.sheetDy > 110 || quick) this.close();
    else { this.sheetDy = 0; this.sheetFade = 1; }
  }

  /** The artist heard most often in this device's history (credits like "A, B & C" count for each). */
  get topArtist(): string {
    const count = new Map<string, { name: string; n: number }>();
    for (const s of this.recent) {
      for (const raw of String(s.artist ?? '').split(/\s*(?:,|&| x | feat\.? | ft\.? )\s*/i)) {
        const name = raw.trim();
        if (name.length < 2 || /^unknown artist$/i.test(name)) continue;
        const k = name.toLowerCase();
        const c = count.get(k) ?? { name, n: 0 };
        c.n++;
        count.set(k, c);
      }
    }
    let best = '', n = 0;
    for (const c of count.values()) if (c.n > n) { best = c.name; n = c.n; }
    return best;
  }

  get canInstall(): boolean { return this.installer.canInstall; }
  install() { this.installer.install(); }

  async shareApp() {
    const url = location.origin;
    const text = 'Listen to music for every moment of the day on Dhun';
    try {
      if (navigator.share) { await navigator.share({ title: 'Dhun', text, url }); return; }
      await navigator.clipboard.writeText(`${text}: ${url}`);
      this.snack.open('Link copied. Paste it to a friend.', undefined, { duration: 2500, panelClass: 'app-toast' });
    } catch { /* the share sheet was closed */ }
  }

  /** Two taps: the first asks, the second clears (so it is never cleared by accident). */
  clearHistory() {
    clearTimeout(this.clearTimer);
    if (!this.confirmClear) {
      this.confirmClear = true;
      this.clearTimer = setTimeout(() => (this.confirmClear = false), 4000);
      return;
    }
    this.confirmClear = false;
    this.player.clearRecent();
    this.snack.open('Listening history cleared', undefined, { duration: 2500, panelClass: 'app-toast' });
  }
}
