import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/** Opens / closes the "Your Dhun" profile panel from anywhere (phone header, web sidebar). */
@Injectable({ providedIn: 'root' })
export class YouSheetService {
  private state = new BehaviorSubject<boolean>(false);
  readonly open$ = this.state.asObservable();
  get isOpen(): boolean { return this.state.value; }
  open() { this.state.next(true); }
  close() { this.state.next(false); }
}
