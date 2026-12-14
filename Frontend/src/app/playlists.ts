// Playlist cards (name + cover + accent colour) come from the backend (/api/playlists),
// managed in the admin page. Songs of each playlist come from songs.playlist.
export interface PlaylistMeta {
  name: string;
  imageUrl: string;
  color: string;
  songCount?: number;
}

/** Special playlist built from the songs the user liked (stored in the browser). */
export const LIKED_NAME = 'Liked Songs';
export const LIKED_COLOR = '#4a35c9';

/** Special playlist built from the songs played recently (stored in the browser, newest first). */
export const RECENTS_NAME = 'Recents';
export const RECENTS_COLOR = '#c2410c';
