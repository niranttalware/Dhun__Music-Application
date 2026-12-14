import { Injectable, isDevMode } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { COVER_FALLBACK } from '../utils';
import { PlaylistMeta } from '../playlists';
import { API_URL } from '../api-base';

// Local development talks to your own backend; the deployed app uses API_URL (see api-base.ts).
const API_BASE = isDevMode() ? 'http://localhost:3000' : API_URL;

@Injectable({
  providedIn: 'root',
})
export class MusicService {
  constructor(private http: HttpClient) {}

  /** Songs from your own library (MongoDB metadata). */
  getSongs(): Observable<any[]> {
    return this.http
      .get<any[]>(`${API_BASE}/api/songs`)
      .pipe(map((list) => list.map((s) => ({ ...s, imageUrl: s.imageUrl || COVER_FALLBACK }))));
  }

  /** Playlists managed from the admin page. */
  getPlaylists(): Observable<PlaylistMeta[]> {
    return this.http
      .get<PlaylistMeta[]>(`${API_BASE}/api/playlists`)
      .pipe(map((list) => list.map((p) => ({ ...p, imageUrl: p.imageUrl || COVER_FALLBACK }))));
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
