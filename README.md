# Dhun (धुन)

**Your own music, in a player that feels like home.**

Dhun is a full-stack music streaming web app. It plays a personal library of songs, organizes them into playlists and
mixes, and suggests what to listen to depending on the time of day and the festival season. It installs on a phone like
an app, and a private admin page is used to add songs, covers and playlists.

## Features

**Listening**
- **Home that feels curated.** Shelves such as "Picked for you today" (a fresh mix every day), "Latest releases",
  "Throwback classics", one shelf per playlist, "Your top artists" and "Recently played", instead of one long list.
- **Time and festival mixes.** The home page greets you in Hinglish (*Shubh prabhat*, *Namaste*, *Shubh sandhya*,
  *Shubh ratri*) and offers a mix for the moment: **Subah ki Dhun**, **Dopahar ki Dhun**, **Shaam ki Dhun**,
  **Raat ki Dhun**. During festivals (Diwali, Holi, Ganeshotsav, Navratri, Mahashivratri and more) a festival mix
  appears too.
- **Search.** Search your own library, plus online results from Audius (and Jamendo when a key is set).
- **Playlists, Liked Songs and Recents.** Each playlist has a hero header, find-in-playlist, and sort (custom order,
  title, artist, newest). Liked Songs and Recents are saved on the device.
- **A proper queue.** Playing from a playlist queues that list. Next and Back follow Spotify's rules (Back restarts a
  song after 3 seconds). "Play next" and "Add to queue" play before the rest of the list. When the queue ends,
  **autoplay** continues with similar songs from the library (same artist, playlist or era).
- **Now Playing.** Full-screen player with the queue, shuffle, repeat, sharing, and a mini player that you **swipe left
  or right** to change song.
- **Works like an app.** Installable (PWA), lock-screen and media-key controls, and it remembers where you stopped.
- **Mobile first.** Designed for phones, with tablet and desktop layouts.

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
| Frontend | Render **Static Site** | Root directory `Frontend`. Build `node scripts/set-api.js && npm install && npm run build -- --configuration production`. Publish directory `www`. Add a rewrite from `/*` to `/index.html`. |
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
| `CORS_ORIGIN` | Address of the frontend allowed to call the API (no trailing slash) |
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
- [Node.js](https://nodejs.org/) 20 or newer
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
| `CORS_ORIGIN` | backend | allow all | Website allowed to call the API |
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
│   ├── netlify.toml           # Optional Netlify settings
│   ├── public/                # Icons, favicon and web manifest
│   └── src/app/
│       ├── home/              # Home: shelves, moments, search
│       ├── playlist/          # Playlist, Liked Songs and Recents pages
│       ├── player/            # Now Playing screen
│       ├── player-bar/        # Bottom player and swipeable mini player
│       ├── song-card/         # Song cards and rows
│       ├── Services/          # Music API client and the player (queue, autoplay)
│       └── moments.ts         # Time-of-day and festival logic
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
