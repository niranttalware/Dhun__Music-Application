# Deploying Dhun

| Part | Host | Notes |
|---|---|---|
| Database | Neon (PostgreSQL) | free |
| Backend + admin page | Render web service | Starter ($7) for always-on; free sleeps after 15 min |
| Frontend | Netlify | free |
| Songs and covers | Backblaze B2 | already set up |

The admin page is **part of the backend**: it lives at `https://<your-backend>.onrender.com/admin`.
It is not on Netlify. It calls the API on its own address, so it needs no CORS setting.

Do the steps in this order (each one needs the address from the previous one).

## 1. Database (Neon)
1. Create a Neon project and copy its connection string (it ends with `?sslmode=require`).
2. Copy your local data into it. From the `Backend` folder:
   ```
   node tools/copy-db.js "postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require"
   ```
   It refuses to run if the target already has songs (add `--force` to replace). Your local database is never changed.

## 2. Backend (Render)
1. Push the repo to GitHub (never commit `Backend/.env`; it is git-ignored).
2. Render -> New -> Blueprint -> pick the repo. `render.yaml` creates the `dhun-api` web service
   (or create a Web Service by hand: root directory `Backend`, build `npm install`, start `node index.js`, health check `/healthz`).
3. Fill in the environment variables:
   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the Neon connection string |
   | `DATABASE_SSL` | `true` |
   | `ADMIN_TOKEN` | a NEW long random value (40+ characters). Do not reuse your local one |
   | `CORS_ORIGIN` | your Netlify address, exactly, no trailing slash (set after step 3) |
   | `B2_KEY_ID`, `B2_APPLICATION_KEY`, `B2_BUCKET`, `B2_ENDPOINT` | same as your local `.env` |
   | `B2_FREE_GB` | `10` |
   | `STREAM_LIMIT_GB` | optional monthly listening cap (leave empty for automatic) |
4. Open `https://<service>.onrender.com/healthz`. It should answer `{"ok":true}`.

## 3. Frontend (Netlify)
1. New site -> import the repo -> **Base directory: `Frontend`** (the rest comes from `netlify.toml`).
2. Environment variable: `API_URL` = `https://<service>.onrender.com` (no trailing slash).
   The build stops with an error if it is missing, so the app can never go live pointing at a placeholder.
3. Deploy, then copy the Netlify address into `CORS_ORIGIN` on Render (it redeploys by itself).

## 4. Admin page
- Address: `https://<service>.onrender.com/admin`. Sign in with the **Render** `ADMIN_TOKEN`.
- Protection built in: 8 wrong tokens from one address lock it for 15 minutes; the page is
  `noindex`, never cached, and cannot be shown inside another site's frame.
- On the free Render plan the first admin load after idle takes about a minute (the server is waking up).
- Large bulk uploads go through the server. Keep the browser tab open until they finish.
- Rotate `ADMIN_TOKEN` in Render if you ever shared it; the change takes effect after the automatic redeploy.

## 5. Backblaze
- Caps & Alerts: set a daily download cap and a Class B/C transaction cap (a few cents a day is a sensible safety net).
- Keep the bucket **private**. Songs and covers are served through short-lived signed links.

## 6. Check it works
- [ ] The home page loads songs and covers on your phone.
- [ ] A song plays; Next, Back, swipe on the mini player and Recents work.
- [ ] Refreshing `/playlist/Chill%20Vibes` does not give a 404.
- [ ] `/admin` signs in and shows your songs; a wrong token five times in a row still shows the normal error.
- [ ] Add one test song in the admin page and see it on the home page.

## Later
- A custom domain (Netlify and Render both support one); update `CORS_ORIGIN` when you add it.
- Cloudflare in front of Backblaze only pays off once many people listen, and it needs your own domain.
