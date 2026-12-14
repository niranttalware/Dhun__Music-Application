// Free-tier guards.
//   1. STORAGE cap   - refuse uploads that would take the bucket past the free storage.
//   2. LISTENING cap - stop NEW plays once this month's estimated listening data reaches the
//                      free download allowance. (Backblaze: free downloads = 3x stored data.)
// Both leave a safety margin so you stay inside the free tier. Backblaze's own "Caps & Alerts"
// is still the real hard stop - see the README note in the admin page.
const { pool } = require("./db");
const b2 = require("./b2");

const FREE_GB = Number(process.env.B2_FREE_GB) || 10;
const FREE_STORAGE_BYTES = FREE_GB * 1e9;               // Backblaze counts 1 GB = 1,000,000,000 bytes
const STORAGE_HARD_LIMIT = Math.floor(FREE_STORAGE_BYTES * 0.98);
const DOWNLOAD_SAFETY = 0.9;                            // use at most 90% of the free download allowance

/* ---------------- storage ---------------- */
let cache = null; // { at, usage }
async function storageUsage(force = false) {
  if (!b2.enabled) return null;
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.usage;
  const usage = await b2.usage();
  cache = { at: Date.now(), usage };
  return usage;
}
const invalidateStorage = () => { cache = null; };

/** Would uploading `incoming` more bytes stay inside the free storage? */
async function canStore(incoming) {
  const u = await storageUsage(true); // always fresh: uploads are rare and this must be right
  if (!u) return { ok: true };
  return { ok: u.usedBytes + incoming <= STORAGE_HARD_LIMIT, used: u.usedBytes, limit: STORAGE_HARD_LIMIT };
}

/* ---------------- listening (this month) ---------------- */
const monthKey = () => new Date().toISOString().slice(0, 7);
function resetsOn() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/**
 * Monthly listening budget in bytes.
 *   STREAM_LIMIT_GB unset -> automatic: 3 x stored data x 90%
 *   STREAM_LIMIT_GB=0     -> no listening cap
 *   STREAM_LIMIT_GB=5     -> exactly 5 GB per month
 */
async function listeningLimit() {
  const env = process.env.STREAM_LIMIT_GB;
  if (env !== undefined && env !== "") {
    const gb = Number(env);
    if (gb === 0) return { bytes: Infinity, auto: false, unlimited: true };
    if (gb > 0) return { bytes: gb * 1e9, auto: false, unlimited: false };
  }
  const u = await storageUsage();
  // 3x stored data is tiny for a small library (2 songs ~ 4 plays), so never go below a floor.
  // Going slightly over the free allowance costs about $0.01 per GB at Backblaze.
  const floor = (Number(process.env.STREAM_MIN_GB) > 0 ? Number(process.env.STREAM_MIN_GB) : 1) * 1e9;
  const fromStored = u ? Math.floor(u.usedBytes * 3 * DOWNLOAD_SAFETY) : 0;
  return { bytes: Math.max(fromStored, floor), auto: true, unlimited: false };
}

async function streamedBytes() {
  const { rows } = await pool.query("SELECT bytes FROM stream_usage WHERE month=$1", [monthKey()]);
  return rows[0] ? Number(rows[0].bytes) : 0;
}

async function addStreamed(bytes) {
  const { rows } = await pool.query(
    `INSERT INTO stream_usage (month, bytes) VALUES ($1, $2)
     ON CONFLICT (month) DO UPDATE SET bytes = stream_usage.bytes + EXCLUDED.bytes RETURNING bytes`,
    [monthKey(), bytes]
  );
  return Number(rows[0].bytes);
}

async function listeningStatus() {
  const [limit, used] = await Promise.all([listeningLimit(), streamedBytes()]);
  return { usedBytes: used, limitBytes: limit.unlimited ? null : limit.bytes, auto: limit.auto, unlimited: limit.unlimited,
           blocked: !limit.unlimited && used >= limit.bytes, resetsOn: resetsOn() };
}

module.exports = { FREE_STORAGE_BYTES, STORAGE_HARD_LIMIT, storageUsage, invalidateStorage, canStore,
                   listeningLimit, streamedBytes, addStreamed, listeningStatus, resetsOn };
