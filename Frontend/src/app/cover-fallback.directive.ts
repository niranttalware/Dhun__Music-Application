import { Directive, HostListener } from '@angular/core';
import { COVER_FALLBACK } from './utils';

/** Put on any <img>: shows a neutral music-note tile when the image fails to load. */
@Directive({ selector: 'img[appCover]', standalone: false })
export class CoverFallbackDirective {
  @HostListener('error', ['$event'])
  onError(event: Event) {
    const img = event.target as HTMLImageElement;
    if (img.src !== COVER_FALLBACK) img.src = COVER_FALLBACK;
  }
}
