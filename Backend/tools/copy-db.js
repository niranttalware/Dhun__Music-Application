// Copies your local PostgreSQL data (songs, playlists, listening usage) into a hosted database such as Neon.
//
//   node tools/copy-db.js "<NEON connection string>"
//
// The source is the DATABASE_URL in your local .env. The target must be EMPTY (re-run with --force to replace it).
// Nothing is changed in your local database.
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const args = process.argv.slice(2);
const force = args.includes("--force");
const target = args.find((a) => /^postgres(ql)?:\/\//.test(a));
if (!target) {
  console.error('Usage: node tools/copy-db.js "postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require" [--force]');
  process.exit(1);
}

let source = process.env.SOURCE_DATABASE_URL;
if (!source) {
  try {
    const env = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
    source = (/^DATABASE_URL=(.*)$/m.exec(env) || [])[1]?.trim();
  } catch { /* no .env */ }
}
source = source || "postgresql://postgres:postgres@localhost:5432/music_data";
if (source === target) { console.error("Source and target are the same database."); process.exit(1); }

// db.js reads DATABASE_URL when it loads: point it at the target so init() builds the tables there.
process.env.DATABASE_URL = target;
process.env.DATABASE_SSL = /@(localhost|127\.0\.0\.1)[:/]/.test(target) ? "false" : "true";
const { pool: dst, init } = require("../db");
const src = new Pool({ connectionString: source });

const TABLES = [
  { name: "songs", id: true },
  { name: "playlists", id: true },
  { name: "stream_usage", id: false },
];

(async () => {
  await init();
  const have = (await dst.query("SELECT count(*)::int AS n FROM songs")).rows[0].n;
  if (have > 0 && !force) {
    console.error(`The target already has ${have} songs. Nothing copied. Use --force to replace them.`);
    process.exit(1);
  }
  const client = await dst.connect();
  try {
    await client.query("BEGIN");
    await client.query("TRUNCATE songs, playlists, stream_usage RESTART IDENTITY");
    for (const t of TABLES) {
      const { rows } = await src.query(`SELECT * FROM ${t.name}`);
      if (rows.length) {
        const cols = Object.keys(rows[0]);
        const q = `INSERT INTO ${t.name} (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`;
        for (const r of rows) await client.query(q, cols.map((c) => r[c]));
      }
      if (t.id) await client.query(`SELECT setval(pg_get_serial_sequence('${t.name}','id'), COALESCE((SELECT MAX(id) FROM ${t.name}), 1), (SELECT count(*) > 0 FROM ${t.name}))`);
      const n = (await client.query(`SELECT count(*)::int AS n FROM ${t.name}`)).rows[0].n;
      console.log(`${t.name}: copied ${rows.length}, now ${n} in the target`);
    }
    await client.query("COMMIT");
    console.log("Done.");
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("Copy failed, target left unchanged:", e.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await src.end(); await dst.end();
  }
})();
