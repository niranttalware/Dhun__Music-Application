import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/**
 * "Install app" (Chrome / Edge / Android). The browser offers the install prompt once;
 * this service keeps it so both the sidebar / tab bar and the "Your Dhun" sheet can use it.
 * iOS has no prompt: users add the app with Share → Add to Home Screen.
 */
@Injectable({ providedIn: 'root' })
export class InstallService {
  private event: any = null;
  private can = new BehaviorSubject<boolean>(false);
  readonly canInstall$ = this.can.asObservable();
  get canInstall(): boolean { return this.can.value; }

  constructor(zone: NgZone) {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      zone.run(() => { this.event = e; this.can.next(true); });
    });
    window.addEventListener('appinstalled', () => zone.run(() => { this.event = null; this.can.next(false); }));
  }

  async install() {
    if (!this.event) return;
    this.event.prompt();
    await this.event.userChoice.catch(() => null);
    this.event = null;
    this.can.next(false);
  }
}
