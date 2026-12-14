/** Small helpers shared by components. */

export const COVER_FALLBACK =
  'data:image/svg+xml,' +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#2a2550'/><stop offset='1' stop-color='#16132e'/></linearGradient></defs>" +
      "<rect width='48' height='48' fill='url(#g)'/>" +
      "<path fill='#ff9f1c' fill-opacity='.75' transform='translate(12 11)' d='M12 3v10.55A4 4 0 1 0 14 17V7h4V3z'/></svg>"
  );

/** "Song•2024" -> "2024" */
export function formatYear(year: string | undefined | null): string {
  return (year ?? '').replace(/^Song•/, '');
}

/** 83.4 -> "1:23" */
export function formatTime(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Same identity rule everywhere: id when we have one, otherwise the url. */
export function songKey(song: any): string {
  return String(song?.id ?? song?.url ?? '');
}
