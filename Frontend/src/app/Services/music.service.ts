import { Injectable, isDevMode } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { COVER_FALLBACK } from '../utils';
import { PlaylistMeta } from '../playlists';
import { API_URL } from '../api-base';

// Local development talks to your own backend; the deployed app uses API_URL (see api-base.ts).
// In development the backend is on port 3000 of whichever computer serves the app. Using the page's own
// host (not a fixed "localhost") lets a phone on the same Wi-Fi open http://<PC address>:4200 and still reach it.
const DEV_API = typeof location !== 'undefined' ? `${location.protocol}//${location.hostname}:3000` : 'http://localhost:3000';
const API_BASE = isDevMode() ? DEV_API : API_URL;

@Injectable({
  providedIn: 'root',
})
export class MusicService {
  constructor(private http: HttpClient) {}

  /*
   * The library does not change while someone is browsing, so it is kept instead of being downloaded again
   * on every page:
   *  - fresh copy in memory (under 2 minutes old): used straight away, no request;
   *  - otherwise a copy saved in the browser from an earlier visit is shown at once while the server is asked
   *    for the latest (so the app opens instantly even when the free server is still waking up);
   *  - `force` always asks the server and waits (used when a song link may have expired).
   * The saved copy is only trusted for 2 days: the cover links inside it are valid for 3.
   */
  private memory = new Map<string, { at: number; value: any }>();
  private static readonly FRESH_MS = 2 * 60 * 1000;
  private static readonly SAVED_MS = 2 * 24 * 60 * 60 * 1000;

  private cached<T>(key: string, url: string, shape: (list: any[]) => T[], force: boolean): Observable<T[]> {
    return new Observable<T[]>((sub) => {
      const mem = this.memory.get(key);
      if (!force && mem && Date.now() - mem.at < MusicService.FRESH_MS) {
        sub.next(mem.value); sub.complete();
        return;
      }
      if (!force) {
        const saved = this.readSaved<T>(key);
        if (saved) sub.next(saved);
      }
      const req = this.http.get<any[]>(url).pipe(map(shape), tap((v) => this.keep(key, v))).subscribe({
        next: (v) => sub.next(v),
        error: (e) => sub.error(e),
        complete: () => sub.complete(),
      });
      return () => req.unsubscribe();
    });
  }

  private keep(key: string, value: any) {
    this.memory.set(key, { at: Date.now(), value });
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(`dhun.${key}`, JSON.stringify({ at: Date.now(), value })); } catch { /* storage full or blocked */ }
  }

  private readSaved<T>(key: string): T[] | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = JSON.parse(localStorage.getItem(`dhun.${key}`) || 'null');
      return raw && Array.isArray(raw.value) && raw.value.length && Date.now() - raw.at < MusicService.SAVED_MS ? raw.value : null;
    } catch { return null; }
  }

  /** Songs from your own library. May answer twice: the saved copy first, then the latest from the server. */
  getSongs(force = false): Observable<any[]> {
    return this.cached('songs', `${API_BASE}/api/songs`, (list) => list.map((s) => ({ ...s, imageUrl: s.imageUrl || COVER_FALLBACK })), force);
  }

  /** Playlists managed from the admin page (same saved-copy behaviour as the songs). */
  getPlaylists(force = false): Observable<PlaylistMeta[]> {
    return this.cached<PlaylistMeta>('playlists', `${API_BASE}/api/playlists`, (list) => list.map((p) => ({ ...p, imageUrl: p.imageUrl || COVER_FALLBACK })), force);
  }

  /** Songs from the online catalogue (Jamendo, proxied by the backend). */
  searchOnline(search = '', limit = 20, offset = 0): Observable<any[]> {
    return this.http.get<any[]>(`${API_BASE}/api/online/songs`, {
      params: { search, limit, offset },
    });
  }

  /** Is listening currently blocked by the monthly free-tier cap? */
  getStatus(): Observable<{ listening: { blocked: boolean; resetsOn?: string } }> {
    return this.http.get<{ listening: { blocked: boolean; resetsOn?: string } }>(`${API_BASE}/api/status`);
  }

  /** Trending tracks on Audius, optionally for one genre / time window. */
  getTrending(opts: { genre?: string; time?: string; limit?: number } = {}): Observable<any[]> {
    const params: Record<string, string> = { limit: String(opts.limit ?? 20) };
    if (opts.genre) params['genre'] = opts.genre;
    if (opts.time) params['time'] = opts.time;
    return this.http.get<any[]>(`${API_BASE}/api/audius/songs`, { params });
  }

  /** Songs from Audius (proxied by the backend). */
  searchAudius(search = '', limit = 20): Observable<any[]> {
    return this.http.get<any[]>(`${API_BASE}/api/audius/songs`, {
      params: { search, limit },
    });
  }
}
