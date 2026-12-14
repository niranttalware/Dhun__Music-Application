const { Pool } = require("pg");

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/music_data",
  // Hosted databases (Neon, Supabase, Render) require SSL: set DATABASE_SSL=true
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
});

// Creates the table if it does not exist yet.
async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS songs (
      id          SERIAL PRIMARY KEY,
      name        TEXT NOT NULL,
      artist      TEXT NOT NULL,
      year        TEXT NOT NULL,
      url         TEXT NOT NULL,
      image_url   TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await pool.query("ALTER TABLE songs ADD COLUMN IF NOT EXISTS playlist TEXT NOT NULL DEFAULT ''");
  // Playlists are managed from the admin page. songs.playlist holds the playlist NAME.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS playlists (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      image_url  TEXT NOT NULL DEFAULT '',
      color      TEXT NOT NULL DEFAULT '#4a35c9',
      position   INTEGER NOT NULL DEFAULT 0
    )`);
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM playlists");
  if (rows[0].n === 0) {
    const defaults = [
      ["New & Trending", "", "#b3263f"],
      ["POP Hits", "", "#7d4ea6"],
      ["Indian & Bollywood", "", "#b5601a"],
      ["Chill Vibes", "", "#25669a"],
    ];
    for (const [i, [name, img, color]] of defaults.entries()) {
      await pool.query("INSERT INTO playlists (name, image_url, color, position) VALUES ($1,$2,$3,$4)", [name, img, color, i]);
    }
    // Also adopt any playlist name already used by songs.
    await pool.query(`INSERT INTO playlists (name, position)
      SELECT DISTINCT playlist, 100 FROM songs WHERE playlist <> '' ON CONFLICT (name) DO NOTHING`);
  }
  // Estimated listening data per month (used for the listening cap).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stream_usage (
      month  TEXT PRIMARY KEY,
      bytes  BIGINT NOT NULL DEFAULT 0
    )`);
}

module.exports = { pool, init };
