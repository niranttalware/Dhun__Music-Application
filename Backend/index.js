require("dotenv").config();
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");
const { pool, init } = require("./db");
const b2 = require("./b2");
const limits = require("./limits");
const enrich = require("./enrich");

const app = express();
const port = process.env.PORT || 3000;
const JAMENDO_CLIENT_ID = process.env.JAMENDO_CLIENT_ID;

app.set("trust proxy", 1); // so req.ip / req.protocol are right behind a host's proxy
// CORS_ORIGIN = the website address(es) allowed to call this API. Several are separated by commas,
// e.g. "http://localhost:4200,http://192.168.1.5:4200" to also test from a phone. Empty = anyone.
const corsOrigins = (process.env.CORS_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
app.use(cors({ origin: corsOrigins.length === 0 ? true : corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins }));
app.use(express.json());

init()
  .then(async () => {
    console.log("Connected to PostgreSQL");
    // Sign every cover once at start-up, so the first visitor does not wait for it.
    try {
      const { rows } = await pool.query("SELECT image_url FROM songs WHERE image_url <> ''");
      await Promise.all(rows.map((r) => b2.resolveUrl(r.image_url)));
      console.log(`Warmed ${rows.length} cover links`);
    } catch (err) { console.error("Warm-up skipped:", err.message); }
  })
  .catch((err) => console.error("PostgreSQL connection error:", err.message));

// Shape every song the same way for the frontend (always has a string `id`).
const fromDb = async (r, req) => ({
  id: String(r.id),
  name: r.name,
  artist: r.artist,
  year: r.year,
  // Songs stored in B2 are played through /api/stream/:id so the listening cap can apply.
  url: b2.isB2Ref(r.url) ? `${req.protocol}://${req.get("host")}/api/stream/${r.id}` : r.url,
  imageUrl: await b2.resolveUrl(r.image_url),
  playlist: r.playlist,
  source: "library",
});

// Your own library (metadata only; `url` can point to a CDN / object storage).
// The library is edited at runtime from the admin page, so never let a
// browser, proxy or CDN keep an old copy of the song list or the status.
app.use(["/api/songs", "/api/status"], (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.get("/api/songs", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM songs ORDER BY id");
    res.json(await Promise.all(rows.map((r) => fromDb(r, req))));
  } catch (err) {
    console.error("Error fetching songs:", err);
    res.status(500).json({ message: "Error fetching songs", error: err.message });
  }
});

// Online catalogue: Jamendo (free, legally streamable full-length tracks).
// GET /api/online/songs?search=love&limit=20&offset=0
app.get("/api/online/songs", async (req, res) => {
  if (!JAMENDO_CLIENT_ID) {
    return res.json([]); // Jamendo is optional: no key means no Jamendo section
  }
  const { search = "", limit = 20, offset = 0 } = req.query;
  const params = new URLSearchParams({
    client_id: JAMENDO_CLIENT_ID,
    format: "json",
    limit: String(Math.min(Number(limit) || 20, 50)),
    offset: String(Number(offset) || 0),
    audioformat: "mp32",
    imagesize: "300",
    include: "musicinfo",
  });
  if (search) params.set("search", String(search));
  else params.set("order", "popularity_week");

  try {
    const r = await fetch(`https://api.jamendo.com/v3.0/tracks/?${params}`);
    if (!r.ok) throw new Error(`Jamendo responded ${r.status}`);
    const data = await r.json();
    res.json(
      (data.results || []).map((t) => ({
        id: `jamendo-${t.id}`,
        name: t.name,
        artist: t.artist_name,
        year: (t.releasedate || "").slice(0, 4),
        url: t.audio,
        imageUrl: t.image,
        source: "jamendo",
      }))
    );
  } catch (err) {
    console.error("Jamendo error:", err);
    res.status(502).json({ message: "Online catalogue unavailable", error: err.message });
  }
});

// Online catalogue #2: Audius (free, no key needed; independent artists).
// GET /api/audius/songs?search=love&limit=20
const AUDIUS_API = "https://api.audius.co/v1";
const AUDIUS_APP = process.env.AUDIUS_APP_NAME || "music-application";
app.get("/api/audius/songs", async (req, res) => {
  const { search = "", limit = 20 } = req.query;
  const params = new URLSearchParams({
    app_name: AUDIUS_APP,
    limit: String(Math.min(Number(limit) || 20, 50)),
  });
  let path = "/tracks/trending";
  // Optional trending filters: ?time=week|month|year|allTime  &genre=Pop
  if (["week", "month", "year", "allTime"].includes(String(req.query.time))) params.set("time", String(req.query.time));
  if (req.query.genre) params.set("genre", String(req.query.genre).slice(0, 40));
  if (search) {
    path = "/tracks/search";
    params.set("query", String(search));
  }
  try {
    const r = await fetch(`${AUDIUS_API}${path}?${params}`);
    if (!r.ok) throw new Error(`Audius responded ${r.status}`);
    const { data = [] } = await r.json();
    res.json(
      data
        .filter((t) => t.is_streamable !== false)
        .map((t) => ({
          id: `audius-${t.id}`,
          name: t.title,
          artist: t.user?.name || "Unknown",
          year: (t.release_date || t.created_at || "").slice(0, 4),
          // The stream endpoint redirects to the audio file, so it works directly in <audio src>.
          url: `${AUDIUS_API}/tracks/${t.id}/stream?app_name=${AUDIUS_APP}`,
          imageUrl: t.artwork?.["480x480"] || t.artwork?.["150x150"] || "",
          source: "audius",
        }))
    );
  } catch (err) {
    console.error("Audius error:", err);
    res.status(502).json({ message: "Audius unavailable", error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Streaming a song stored in B2.  <audio src=".../api/stream/12"> -> check the monthly
// listening cap -> 302 to a link on Backblaze. A play is counted once per listener+song per
// 30 minutes (seeking / buffering sends several requests for the same play).
// ---------------------------------------------------------------------------
const recentPlays = new Map(); // "ip|songId" -> timestamp
const SAME_PLAY_MS = 30 * 60 * 1000;

app.get("/api/stream/:id", async (req, res) => {
  try {
    if (!b2.enabled) return res.status(503).json({ message: "B2 is not configured" });
    const { rows } = await pool.query("SELECT url FROM songs WHERE id=$1", [req.params.id]);
    if (!rows.length || !b2.isB2Ref(rows[0].url)) return res.status(404).json({ message: "Song not found" });
    const ref = rows[0].url;

    const now = Date.now();
    for (const [k, t] of recentPlays) if (now - t > SAME_PLAY_MS) recentPlays.delete(k);
    const key = `${req.ip}|${req.params.id}`;

    if (!recentPlays.has(key)) {
      const size = await b2.sizeOf(ref);
      const [limit, used] = await Promise.all([limits.listeningLimit(), limits.streamedBytes()]);
      if (!limit.unlimited && used + size > limit.bytes) {
        return res.status(429).json({
          message: `Monthly listening limit reached. Playback resumes on ${limits.resetsOn()}.`,
          resetsOn: limits.resetsOn(),
        });
      }
      await limits.addStreamed(size);
    }
    recentPlays.set(key, now);
    res.set("Cache-Control", "no-store");
    res.redirect(302, await b2.resolveUrl(ref));
  } catch (err) {
    console.error("Stream error:", err.message);
    res.status(500).json({ message: "Could not start playback" });
  }
});

// Public: lets the app explain WHY a song did not start.
app.get("/api/status", async (req, res) => {
  try {
    const l = await limits.listeningStatus();
    res.json({ listening: { blocked: l.blocked, resetsOn: l.resetsOn } });
  } catch {
    res.json({ listening: { blocked: false } });
  }
});

// ---------------------------------------------------------------------------
// Admin: add / edit / delete songs. Protected by the ADMIN_TOKEN from .env
// (send it in the `x-admin-token` header; the /admin page does this for you).
// ---------------------------------------------------------------------------
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

// Brute-force guard: after 8 wrong tokens from one address, block that address for 15 minutes.
const adminFails = new Map(); // ip -> { n, until }
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;

function requireAdmin(req, res, next) {
  if (!ADMIN_TOKEN) return res.status(503).json({ message: "ADMIN_TOKEN is not set in .env" });
  const rec = adminFails.get(req.ip);
  if (rec && rec.until > Date.now()) {
    res.set("Retry-After", String(Math.ceil((rec.until - Date.now()) / 1000)));
    return res.status(429).json({ message: "Too many wrong attempts. Try again in a few minutes." });
  }
  const a = Buffer.from(String(req.get("x-admin-token") || ""));
  const b = Buffer.from(ADMIN_TOKEN);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    const expired = rec && rec.until && rec.until <= Date.now(); // an old lock that has run out starts a fresh count
    const n = (expired ? 0 : rec?.n ?? 0) + 1;
    adminFails.set(req.ip, { n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    return res.status(401).json({ message: "Wrong or missing admin token" });
  }
  adminFails.delete(req.ip);
  next();
}
setInterval(() => { const t = Date.now(); for (const [k, v] of adminFails) if (v.until && v.until < t) adminFails.delete(k); }, 10 * 60 * 1000).unref();

const clean = (v) => (typeof v === "string" ? v.trim() : "");
function readSong(body) {
  const song = {
    name: clean(body.name),
    artist: clean(body.artist),
    year: clean(body.year),
    url: clean(body.url),
    imageUrl: clean(body.imageUrl),
    playlist: clean(body.playlist),
  };
  const missing = ["name", "artist", "url"].filter((k) => !song[k]);
  return { song, missing };
}

// The admin page: never indexed, never cached, never shown inside another site's frame.
app.get("/admin", (req, res) => {
  res.set({
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(path.join(__dirname, "admin.html"));
});
app.get("/robots.txt", (req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /admin\nDisallow: /api/\n"));
// Lets the host (Render) check the server is alive without touching the database.
app.get("/healthz", (req, res) => res.json({ ok: true }));

// Raw rows (url shows as stored, e.g. "b2:Song.mp3").
app.get("/api/admin/songs", requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM songs ORDER BY id");
  res.json(rows.map((r) => ({ ...r, imageUrl: r.image_url })));
});

// GET /api/admin/storage -> storage + listening usage for the admin dashboard.
// ---------- Playlists ----------
const playlistOut = async (r) => ({
  id: r.id,
  name: r.name,
  color: r.color,
  imageUrl: await b2.resolveUrl(r.image_url || r.first_cover || ""),
  image: r.image_url, // raw reference (what the admin page edits)
  songCount: r.song_count ?? 0,
});
const listPlaylists = async () => {
  const { rows } = await pool.query(
    `SELECT p.*, (SELECT count(*)::int FROM songs s WHERE s.playlist = p.name) AS song_count,
            (SELECT s.image_url FROM songs s WHERE s.playlist = p.name AND s.image_url <> '' ORDER BY s.id LIMIT 1) AS first_cover
       FROM playlists p ORDER BY p.position, p.id`
  );
  return Promise.all(rows.map(playlistOut));
};
const readPlaylist = (body = {}) => {
  const name = String(body.name ?? "").trim().slice(0, 80);
  const color = /^#[0-9a-f]{6}$/i.test(body.color || "") ? body.color : "#4a35c9";
  return { name, color, image: String(body.image ?? "").trim() };
};

app.use("/api/playlists", (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
app.get("/api/playlists", async (req, res) => {
  try {
    // The app only shows playlists that have songs; admin still lists the empty ones.
    res.json((await listPlaylists()).filter((p) => p.songCount > 0).map(({ image, ...pub }) => pub));
  } catch (err) {
    res.status(500).json({ message: "Error fetching playlists", error: err.message });
  }
});

app.get("/api/admin/playlists", requireAdmin, async (req, res) => {
  try { res.json(await listPlaylists()); }
  catch (err) { res.status(500).json({ message: err.message }); }
});

app.post("/api/admin/playlists", requireAdmin, async (req, res) => {
  const p = readPlaylist(req.body);
  if (!p.name) return res.status(400).json({ message: "Playlist name is required" });
  try {
    const { rows } = await pool.query(
      `INSERT INTO playlists (name, image_url, color, position)
       VALUES ($1,$2,$3,(SELECT COALESCE(MAX(position),0)+1 FROM playlists)) RETURNING *`,
      [p.name, p.image, p.color]
    );
    res.status(201).json(await playlistOut(rows[0]));
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ message: "A playlist with that name already exists" });
    res.status(500).json({ message: err.message });
  }
});

// Renaming also renames it on every song that is in it.
app.put("/api/admin/playlists/:id", requireAdmin, async (req, res) => {
  const p = readPlaylist(req.body);
  if (!p.name) return res.status(400).json({ message: "Playlist name is required" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const old = await client.query("SELECT * FROM playlists WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (!old.rows.length) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Playlist not found" }); }
    const { rows } = await client.query(
      "UPDATE playlists SET name=$1, image_url=$2, color=$3 WHERE id=$4 RETURNING *",
      [p.name, p.image, p.color, req.params.id]
    );
    if (old.rows[0].name !== p.name) {
      await client.query("UPDATE songs SET playlist=$1 WHERE playlist=$2", [p.name, old.rows[0].name]);
    }
    await client.query("COMMIT");
    res.json(await playlistOut(rows[0]));
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err.code === "23505") return res.status(409).json({ message: "A playlist with that name already exists" });
    res.status(500).json({ message: err.message });
  } finally { client.release(); }
});

// Deleting a playlist keeps its songs in the library (they just leave the playlist),
// unless ?deleteSongs=true, which deletes them as well.
app.delete("/api/admin/playlists/:id", requireAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query("DELETE FROM playlists WHERE id=$1 RETURNING *", [req.params.id]);
    if (!rows.length) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Playlist not found" }); }
    let removed = [];
    if (req.query.deleteSongs === "true") {
      removed = (await client.query("DELETE FROM songs WHERE playlist=$1 RETURNING *", [rows[0].name])).rows;
    } else {
      await client.query("UPDATE songs SET playlist='' WHERE playlist=$1", [rows[0].name]);
    }
    await client.query("COMMIT");
    if (req.query.deleteFiles === "true") {
      for (const ref of removed.flatMap((s) => [s.url, s.image_url]).filter(b2.isB2Ref)) {
        const used = await pool.query("SELECT 1 FROM songs WHERE url=$1 OR image_url=$1 LIMIT 1", [ref]);
        if (!used.rowCount) await b2.deleteFile(ref).catch((e) => console.error("B2 delete failed:", e.message));
      }
      if (removed.length) limits.invalidateStorage();
    }
    res.json({ message: "Playlist deleted", songsDeleted: removed.length });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    res.status(500).json({ message: err.message });
  } finally { client.release(); }
});

app.get("/api/admin/storage", requireAdmin, async (req, res) => {
  if (!b2.enabled) return res.json({ enabled: false });
  try {
    const u = await limits.storageUsage(true);
    const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM songs WHERE url LIKE 'b2:%'");
    const songCount = rows[0].n;
    const avgSongBytes = songCount ? Math.round(u.usedBytes / songCount) : 0;
    const remaining = Math.max(0, limits.STORAGE_HARD_LIMIT - u.usedBytes);
    res.json({
      enabled: true,
      ...u,
      limitBytes: limits.FREE_STORAGE_BYTES,
      hardLimitBytes: limits.STORAGE_HARD_LIMIT,
      songCount,
      avgSongBytes,
      moreSongs: avgSongBytes ? Math.floor(remaining / avgSongBytes) : null,
      listening: await limits.listeningStatus(),
    });
  } catch (err) {
    console.error("Storage usage failed:", err.message);
    res.status(502).json({ message: `Could not read B2 usage: ${err.message}` });
  }
});

// Upload a file straight into the B2 bucket.
// POST /api/admin/upload?type=audio|image&filename=Song.mp3   (body = the raw file)
const UPLOAD_RULES = {
  audio: { exts: [".mp3", ".m4a", ".aac", ".wav", ".ogg", ".flac"], max: 100 * 1024 * 1024 },
  image: { exts: [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"], max: 10 * 1024 * 1024 },
};
const MIME = {
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
  ".ogg": "audio/ogg", ".flac": "audio/flac", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".png": "image/png", ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif",
};

app.post("/api/admin/upload", requireAdmin, async (req, res) => {
  if (!b2.enabled) return res.status(503).json({ message: "B2 is not configured in .env" });
  const rules = UPLOAD_RULES[req.query.type === "image" ? "image" : "audio"];
  const name = path
    .basename(String(req.query.filename || ""))
    .replace(/[^\p{L}\p{N} ._()-]/gu, "_")
    .replace(/^\.+/, "");
  const ext = path.extname(name).toLowerCase();
  if (!name || !rules.exts.includes(ext)) {
    return res.status(400).json({ message: `File type not allowed. Use: ${rules.exts.join(", ")}` });
  }
  const size = Number(req.get("content-length"));
  if (!size) return res.status(411).json({ message: "Empty file or unknown size" });
  if (size > rules.max) {
    return res.status(413).json({ message: `File too large (max ${rules.max / 1024 / 1024} MB)` });
  }
  try {
    // Free-storage cap: never let uploads push the bucket past the free tier.
    const room = await limits.canStore(size);
    if (!room.ok) {
      const mb = (n) => (n / 1e6).toFixed(1);
      return res.status(507).json({
        message: `Not enough free storage: ${mb(room.used)} MB used, this file needs ${mb(size)} MB, limit is ${mb(room.limit)} MB. Delete songs first.`,
      });
    }
    // B2 keeps old versions, so a silent overwrite would use extra storage. Make it explicit.
    if (req.query.overwrite !== "true" && (await b2.exists(name))) {
      const existingBytes = await b2.sizeOf(`b2:${name}`).catch(() => null);
      return res.status(409).json({ message: `"${name}" already exists in the bucket. Rename the file or tick overwrite.`, ref: `b2:${name}`, bytes: existingBytes });
    }
    let received = 0;
    req.on("data", (c) => {
      received += c.length;
      if (received > rules.max) req.destroy(new Error("File too large"));
    });
    await b2.uploadStream(name, req, req.get("content-type") || MIME[ext] || "application/octet-stream");
    limits.invalidateStorage();
    b2.forgetSize(`b2:${name}`);
    res.status(201).json({ ref: `b2:${name}`, name, bytes: received });
  } catch (err) {
    console.error("Upload failed:", err.message);
    if (!res.headersSent) res.status(500).json({ message: `Upload failed: ${err.message}` });
  }
});

app.post("/api/admin/songs", requireAdmin, async (req, res) => {
  const { song, missing } = readSong(req.body);
  if (missing.length) return res.status(400).json({ message: `Missing: ${missing.join(", ")}` });
  try {
    const { rows } = await pool.query(
      "INSERT INTO songs (name, artist, year, url, image_url, playlist) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
      [song.name, song.artist, song.year, song.url, song.imageUrl, song.playlist]
    );
    res.status(201).json(await fromDb(rows[0], req));
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error saving song" });
  }
});

// PUT /api/admin/songs/:id?deleteOldFiles=true -> also removes replaced B2 files (audio/cover)
app.put("/api/admin/songs/:id", requireAdmin, async (req, res) => {
  const { song, missing } = readSong(req.body);
  if (missing.length) return res.status(400).json({ message: `Missing: ${missing.join(", ")}` });
  try {
    const old = await pool.query("SELECT * FROM songs WHERE id=$1", [req.params.id]);
    if (!old.rowCount) return res.status(404).json({ message: "Song not found" });
    const { rows } = await pool.query(
      "UPDATE songs SET name=$1, artist=$2, year=$3, url=$4, image_url=$5, playlist=$6 WHERE id=$7 RETURNING *",
      [song.name, song.artist, song.year, song.url, song.imageUrl, song.playlist, req.params.id]
    );
    const out = await fromDb(rows[0], req);
    out.filesRemoved = [];
    if (req.query.deleteOldFiles === "true") {
      const before = [old.rows[0].url, old.rows[0].image_url].filter(b2.isB2Ref);
      for (const ref of before) {
        if (ref === song.url || ref === song.imageUrl) continue; // still in use by this song
        const used = await pool.query("SELECT 1 FROM songs WHERE url=$1 OR image_url=$1 LIMIT 1", [ref]);
        if (used.rowCount) continue; // another song uses it
        try {
          await b2.deleteFile(ref);
          limits.invalidateStorage();
          out.filesRemoved.push(ref);
        } catch (err) {
          console.error("B2 delete failed:", err.message);
          out.fileError = `Song updated, but old B2 file not deleted: ${err.message}`;
        }
      }
    }
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error updating song" });
  }
});

// DELETE /api/admin/songs/:id?deleteFiles=true  -> also removes the files from the B2 bucket
// ---------- Auto-fill missing details (artist / year / cover) from the iTunes catalogue ----------
// POST /api/admin/enrich/lookup {id} -> best catalogue match (suggestion only, nothing is saved)
app.post("/api/admin/enrich/lookup", requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT name, artist FROM songs WHERE id=$1", [req.body?.id]);
    if (!rows.length) return res.status(404).json({ message: "Song not found" });
    res.json({ match: await enrich.lookup(rows[0]) });
  } catch (err) {
    if (err.rateLimited) return res.status(429).json({ message: "The catalogue asked us to slow down. Wait a minute and run again." });
    console.error("Lookup failed:", err.message);
    res.status(502).json({ message: `Catalogue lookup failed: ${err.message}` });
  }
});

// POST /api/admin/enrich/apply {id, artist, year, coverUrl}
// Fills ONLY the blank fields (artist "Unknown artist"/empty, year empty, cover empty). Never overwrites your edits.
// The cover is copied into your bucket, so the app does not depend on the catalogue afterwards.
app.post("/api/admin/enrich/apply", requireAdmin, async (req, res) => {
  try {
    const { id, artist = "", year = "", coverUrl = "" } = req.body || {};
    const old = await pool.query("SELECT * FROM songs WHERE id=$1", [id]);
    if (!old.rowCount) return res.status(404).json({ message: "Song not found" });
    const cur = old.rows[0];
    const next = { artist: cur.artist, year: cur.year, image_url: cur.image_url };
    const changed = [];

    if ((!cur.artist || /^unknown artist$/i.test(cur.artist.trim())) && clean(artist)) { next.artist = clean(artist).slice(0, 200); changed.push("artist"); }
    if (!clean(cur.year) && /^\d{4}$/.test(clean(year))) { next.year = clean(year); changed.push("year"); }

    if (!cur.image_url && coverUrl) {
      if (!b2.enabled) return res.status(503).json({ message: "B2 is not configured in .env" });
      const u = new URL(coverUrl);
      if (u.protocol !== "https:" || !/(^|\.)mzstatic\.com$/.test(u.hostname)) return res.status(400).json({ message: "Cover must come from the catalogue" });
      // Same album art = same file, so songs from one album share a single cover in the bucket.
      const key = `cover-${crypto.createHash("sha1").update(u.pathname).digest("hex").slice(0, 16)}.jpg`;
      if (!(await b2.exists(key))) {
        const img = await fetch(coverUrl, { signal: AbortSignal.timeout(20000) });
        if (!img.ok || !String(img.headers.get("content-type") || "").startsWith("image/")) throw new Error("Could not download the cover");
        const buf = Buffer.from(await img.arrayBuffer());
        if (!buf.length || buf.length > 3 * 1024 * 1024) throw new Error("Cover image has an unexpected size");
        const room = await limits.canStore(buf.length);
        if (!room.ok) return res.status(507).json({ message: "Not enough free storage for the cover." });
        await b2.uploadStream(key, buf, "image/jpeg");
        limits.invalidateStorage();
        b2.forgetSize(`b2:${key}`);
      }
      next.image_url = `b2:${key}`;
      changed.push("cover");
    }

    if (!changed.length) return res.json({ changed });
    const { rows } = await pool.query("UPDATE songs SET artist=$1, year=$2, image_url=$3 WHERE id=$4 RETURNING *", [next.artist, next.year, next.image_url, id]);
    res.json({ changed, song: await fromDb(rows[0], req) });
  } catch (err) {
    console.error("Apply failed:", err.message);
    res.status(500).json({ message: `Could not apply: ${err.message}` });
  }
});

// DELETE /api/admin/files?ref=b2:name.mp3 -> removes an uploaded file that no song or playlist uses.
// (The admin page calls this to undo an upload when saving a song fails afterwards.)
app.delete("/api/admin/files", requireAdmin, async (req, res) => {
  const ref = String(req.query.ref || "");
  if (!b2.isB2Ref(ref)) return res.status(400).json({ message: "Not a B2 file reference" });
  try {
    const used =
      (await pool.query("SELECT 1 FROM songs WHERE url=$1 OR image_url=$1 LIMIT 1", [ref])).rowCount ||
      (await pool.query("SELECT 1 FROM playlists WHERE image_url=$1 LIMIT 1", [ref])).rowCount;
    if (used) return res.status(409).json({ message: "That file is still used by a song or playlist" });
    await b2.deleteFile(ref);
    limits.invalidateStorage();
    res.json({ deleted: ref });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.delete("/api/admin/songs/:id", requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query("DELETE FROM songs WHERE id=$1 RETURNING *", [req.params.id]);
    if (!rows.length) return res.status(404).json({ message: "Song not found" });
    const song = rows[0];
    const result = { deleted: song.name, filesRemoved: [] };

    if (req.query.deleteFiles === "true") {
      for (const ref of [song.url, song.image_url].filter(b2.isB2Ref)) {
        // Keep the file if another song still uses it.
        const used = await pool.query("SELECT 1 FROM songs WHERE url=$1 OR image_url=$1 LIMIT 1", [ref]);
        if (used.rowCount) continue;
        try {
          await b2.deleteFile(ref);
          limits.invalidateStorage();
          result.filesRemoved.push(ref);
        } catch (err) {
          console.error("B2 delete failed:", err.message);
          result.fileError = `Song removed, but B2 file not deleted: ${err.message}`;
        }
      }
    }
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error deleting song" });
  }
});

app.listen(port, () => console.log(`Server is listening on port ${port}`));
