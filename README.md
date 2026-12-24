# Dhun (धुन)

**Your own music, in a player that feels like home.**

Dhun is a full-stack music streaming web app. It plays a personal library of songs, organizes them into playlists and
mixes, and suggests what to listen to depending on the time of day and the festival season. It has its own look
(record sleeves, spinning vinyl and a warm "dusk" palette), installs on a phone like an app, and a private admin page is
used to add songs, covers and playlists.

## Features

**Listening**
- **Home that feels curated.** A mix for the moment (**Subah ki Dhun**, **Dopahar ki Dhun**, **Shaam ki Dhun**,
  **Raat ki Dhun**), quick round shortcuts, and shelves such as "Picked for you today" (a fresh mix every day),
  "Latest releases", "Throwback classics", one shelf per playlist, "Your top artists" and "Recently played".
- **Festival mixes.** During festivals (Diwali, Holi, Ganeshotsav, Navratri, Mahashivratri and more) a festival mix
  appears on the home page.
- **Search.** Search your own library, plus online results from Audius (and Jamendo when a key is set).
- **Library.** Liked Songs and Recents pinned at the top, then every playlist. Filter chips (All, Liked, Recents,
  Playlists) show liked or recent songs right on the page, with play and shuffle.
- **Playlists.** Each playlist has a sleeve-and-record header, find-in-playlist, and sort (custom order, title,
  artist, newest). Liked Songs and Recents are saved on the device.
- **A proper queue.** Playing from a playlist plays that playlist (a home shelf plays its whole playlist, not only the
  cards on screen). Back restarts a song after 3 seconds. "Play next" and "Add to queue" songs play before the rest and
  are kept when you shuffle or start another playlist. Now Playing shows **"Playing from …"** and splits the queue into
  "Next in queue" and "Next from …". When the list ends, **autoplay** continues with similar songs from the library
  (same artist, playlist or era).
- **Now Playing.** A spinning record with a tonearm that lifts when you pause, the queue, shuffle, repeat and sharing.
  On phones, a mini player that you **swipe left or right** to change song.
- **"Your Dhun" profile.** Liked, played and top-artist stats, Install app, Share Dhun, Clear listening history and
  About. There is no sign-in yet: it is a guest profile kept on the device, ready for real accounts later.
- **Works like an app.** Installable (PWA), lock-screen and media-key controls, and it remembers where you stopped.

**Look and feel**
- **Its own design.** Song cards are record sleeves with a vinyl peeking out; playlists in the sidebar form a
  "record crate"; the player floats as a dock; headings use Baloo 2 and text uses Plus Jakarta Sans.
- **Web:** a slim sidebar that opens on hover (Home, Search, Library, then Liked Songs, Recents and your playlists,
  with "You" at the bottom). **Phones:** Home · Search · Library tabs, with the profile at the top right.
- **Fast on phones and laptops.** Effects are chosen to stay light: still glows instead of pulsing ones, a GPU-scaled
  progress line, near-solid panels instead of live blur, and off-screen sections are skipped while the song plays.
  Measured with the CPU slowed 4x, idle CPU use is about 1-2%.

**Admin page** (separate, protected)
- **Overview, Songs and Playlists** as separate sections, each loading only what it needs.
- **Add, edit and delete songs**, upload audio and cover images straight to cloud storage, or **bulk-upload a whole
  folder**.
- **Auto-fill.** Looks up missing artist, release year and cover art from the iTunes catalogue and only fills blanks,
  never overwriting your edits.
- **Playlist manager** with names, colors and cover images.
- **Free-tier guards.** Uploads stop before storage runs out, and a monthly listening cap protects the download
  allowance. The overview shows storage and listening usage.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Angular 22, Angular Material, RxJS, PWA service worker |
| Backend | Node.js, Express, `pg`, AWS SDK (S3 API for Backblaze B2) |
| Database | PostgreSQL (Neon in production) |
| File storage | Backblaze B2, private bucket with short-lived signed links |
| Metadata | iTunes Search API (auto-fill), Audius and Jamendo APIs (online search) |
| Hosting | Render (backend and frontend), Neon (database) |

## Architecture

```
  Browser / installed app
          │
          ▼
 ┌────────────────────┐   REST API    ┌──────────────────────────┐   SQL    ┌──────────────┐
 │  Frontend          │ ────────────► │  Backend                 │ ───────► │  PostgreSQL  │
 │  Static site       │               │  Express (Node.js)       │          │  (Neon)      │
 │  Angular           │               │  + /admin page           │          └──────────────┘
 └────────────────────┘               └────────────┬─────────────┘
          ▲                                        │ signed links / uploads
          │         songs and covers               ▼
          └──────────────────────────────  ┌──────────────────┐
                                           │  Backblaze B2    │
                                           │  (private bucket)│
                                           └──────────────────┘
```

A song is played through `/api/stream/:id`. The backend checks the monthly listening cap and then redirects to a
temporary signed link on Backblaze, so the bucket itself never has to be public.

## Deployment

| Part | Where | Notes |
|---|---|---|
| Backend and admin | Render **Web Service** | Root directory `Backend`. Build `npm install`, start `node index.js`, health check `/healthz`. |
| Frontend | Render **Static Site** | Root directory `Frontend`. Build `node scripts/set-api.js && npm install && npm run build -- --configuration production`. Publish directory `www`. The build also writes `404.html` so refreshing a deep link (for example `/playlist/...`) still opens the app. |
| Database | **Neon** PostgreSQL | Connected with `DATABASE_URL`. |
| Songs and covers | **Backblaze B2** | Private bucket. |

The full step-by-step guide is in [DEPLOY.md](DEPLOY.md). `render.yaml` describes the backend service, and
`netlify.toml` is included if you prefer Netlify for the frontend.

Configuration is done with environment variables in the host's dashboard (never committed):

**Backend (Web Service)**

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `DATABASE_SSL` | `true` for hosted databases such as Neon |
| `ADMIN_TOKEN` | Password for the admin page. Use a long random value (40+ characters). |
| `CORS_ORIGIN` | Address(es) of the frontend allowed to call the API, comma-separated, no trailing slash |
| `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET`, `B2_ENDPOINT` | Backblaze B2 access (use a key limited to the one bucket) |
| `B2_FREE_GB` | Free storage in GB, used for the upload guard (default `10`) |
| `STREAM_LIMIT_GB` | Monthly listening cap in GB. Empty means automatic, `0` means no cap. |

**Frontend (Static Site)**

| Variable | Purpose |
|---|---|
| `API_URL` | Address of the backend (no trailing slash). It is written into the app at build time. |
| `NODE_VERSION` | Node version used for the build (`22`; Angular 22 needs Node 22 or newer) |

The backend exposes `GET /healthz` for health checks. On Render's free plan the backend sleeps when idle, so the first
request after a quiet period can take about a minute.

## Run it locally

### Prerequisites
- [Node.js](https://nodejs.org/) 22 or newer (Angular 22 needs Node 22.22+ or 24.15+)
- [PostgreSQL](https://www.postgresql.org/download/) 14 or newer
- A Backblaze B2 bucket and an application key (for songs and covers)

### 1. Database
Create an empty PostgreSQL database named `music_data`. The tables are created automatically on first start.

### 2. Backend
```bash
cd Backend
npm install
```
Copy `.env.example` to `.env` and fill in your database, Backblaze keys and a long `ADMIN_TOKEN`, then start the server:
```bash
npm run dev      # restarts on changes; use "npm start" for a plain run
```
The API runs at `http://localhost:3000`.

### 3. Frontend
```bash
cd Frontend
npm install
npm start
```
The app runs at `http://localhost:4200` and talks to the backend on port 3000.

### 4. Add songs
Open `http://localhost:3000/admin`, sign in with your `ADMIN_TOKEN`, and upload songs from the **Songs** section
(single files or a whole folder). Then use **Auto-fill** to complete artist, year and cover.

### Test on your phone (same Wi-Fi)
1. Find your computer's address: run `ipconfig` (Windows) and note the **IPv4 Address**, for example `192.168.1.5`.
2. In `Backend/.env`, allow that address too:
   `CORS_ORIGIN=http://localhost:4200,http://192.168.1.5:4200`
3. Start the backend (`npm start` in `Backend`) and the frontend so other devices can reach it:
   ```bash
   cd Frontend
   npx ng serve --host 0.0.0.0
   ```
4. On the phone, open `http://192.168.1.5:4200`.

If the page doesn't open, allow Node.js through Windows Firewall or set the Wi-Fi network to **Private**. "Install app"
needs HTTPS, so test installing on the deployed site.

### Copy your local data to a hosted database (optional)
```bash
cd Backend
node tools/copy-db.js "postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require"
```
It copies songs, playlists and usage into an empty database and never changes your local one.

## Configuration reference

| Variable | Where | Default | Description |
|---|---|---|---|
| `PORT` | backend | `3000` | Port the API listens on |
| `DATABASE_URL` | backend | local `music_data` | PostgreSQL connection string |
| `DATABASE_SSL` | backend | `false` | Set `true` for hosted databases |
| `CORS_ORIGIN` | backend | allow all | Website(s) allowed to call the API, comma-separated |
| `ADMIN_TOKEN` | backend | none | Admin page password. Admin features stay off without it. |
| `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET`, `B2_ENDPOINT` | backend | none | Backblaze B2 access |
| `B2_FREE_GB` | backend | `10` | Free storage allowance in GB |
| `STREAM_LIMIT_GB`, `STREAM_MIN_GB` | backend | automatic | Monthly listening cap and its minimum |
| `JAMENDO_CLIENT_ID` | backend | none | Optional key for Jamendo search results |
| `AUDIUS_APP_NAME` | backend | `music-application` | Name sent to Audius for search |
| `API_URL` | frontend build | none | Backend address used by the deployed app |

## Project structure

```
Dhun/
├── Backend/
│   ├── index.js               # Express app: songs, streaming, admin API, uploads, auto-fill
│   ├── db.js                  # PostgreSQL connection and table setup
│   ├── b2.js                  # Backblaze B2 access (signed links, uploads, deletes)
│   ├── limits.js              # Free-tier guards (storage and monthly listening cap)
│   ├── enrich.js              # Artist / year / cover lookup (iTunes catalogue)
│   ├── admin.html             # The admin page (Overview, Songs, Playlists)
│   └── tools/copy-db.js       # Copy local data to a hosted database
│
├── Frontend/
│   ├── scripts/set-api.js     # Writes the backend address before a production build
│   ├── scripts/spa-fallback.js # Copies index.html to 404.html after the build (deep-link refresh)
│   ├── netlify.toml           # Optional Netlify settings
│   ├── public/                # Icons, favicon and web manifest
│   └── src/app/
│       ├── home/              # Home: shelves, moments, search
│       ├── library/           # Library page (filter chips, pinned Liked Songs and Recents)
│       ├── playlist/          # Playlist, Liked Songs and Recents pages
│       ├── player/            # Now Playing screen
│       ├── player-bar/        # Player dock and swipeable mini player
│       ├── song-card/         # Song cards and rows
│       ├── you-sheet/         # "Your Dhun" profile panel
│       ├── Services/          # Music API client, the player (queue, context, autoplay), install, profile panel
│       ├── moments.ts         # Time-of-day and festival logic (and the shared mix of the moment)
│       └── app-version.ts     # Version shown in "Your Dhun" → About
│
├── render.yaml                # Render blueprint for the backend
└── DEPLOY.md                  # Step-by-step deployment guide
```

## Security notes

- The storage bucket is **private**. Songs and covers are served through temporary signed links.
- The admin API is checked on the server for every request with a constant-time token comparison, not just hidden in
  the interface. Eight wrong tokens from one address lock it for 15 minutes.
- The admin page is hidden from search engines, never cached, and cannot be shown inside another site's frame.
- Set `CORS_ORIGIN` in production so only your own frontend can call the API.
- Never commit `.env` files, keys or connection strings.

## Responsible use

Only upload music you own or have the rights to share. Dhun is a player for your own library and does not download or
rip songs from other services.
