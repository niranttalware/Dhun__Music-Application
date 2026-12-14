// Finds missing song details (artist, year, cover) in Apple's free iTunes Search API.
// No key needed. Apple allows roughly 20 searches a minute, so lookups are spaced out.

const NOISE = new Set([
  "official", "video", "audio", "lyrics", "lyrical", "full", "song", "songs", "hd", "hq", "mp3", "new", "latest",
  "version", "from", "movie", "film", "feat", "ft", "featuring", "remastered", "download", "free",
  "latest", "famous", "tik", "tok", "hit", "hits", "romantic", "lyric", "bollywood", "hindi", "music", "label", "status", "whatsapp", "ringtone", "dj", "mix", "remix", "reprise", "slowed", "reverb", "lofi", "unplugged", "acoustic", "inf", "com", "www", "pagalworld", "mp3khan",
]);

/** "Aaj Ro Len De (From "1920 London") - Full Song" -> ["aaj","ro","len","de","1920","london"] */
function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((t) => t && !NOISE.has(t));
}

/** How well does the catalogue title match ours? 0..1 */
function titleScore(ours, theirs) {
  const a = new Set(tokens(ours));
  const b = new Set(tokens(theirs));
  if (!a.size || !b.size) return 0;
  const inter = [...a].filter((t) => b.has(t)).length;
  if (!inter) return 0;
  if (a.size === 1 || b.size === 1) return inter === a.size && inter === b.size ? 0.7 : 0; // one-word titles are ambiguous
  const jaccard = inter / (a.size + b.size - inter);
  const contained = inter === b.size || inter === a.size; // one title is fully inside the other
  return Math.max(jaccard, contained ? 0.85 : 0);
}

const artistWords = (s) => new Set(tokens(s));

// Space calls out so we stay under Apple's limit.
let chain = Promise.resolve();
let last = 0;
function throttled(fn, gap = 2800) {
  const run = chain.then(async () => {
    const wait = last + gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try { return await fn(); } finally { last = Date.now(); }
  });
  chain = run.catch(() => {});
  return run;
}

/** Title is fully inside ours, and the rest of our name is explained by the album / singer. */
function contextScore(ours, r) {
  const a = new Set(tokens(ours));
  const t = new Set(tokens(r.trackName));
  if (!a.size || !t.size || ![...t].every((x) => a.has(x))) return 0;
  const ctx = new Set([...t, ...tokens(r.collectionName), ...tokens(r.artistName)]);
  const cov = [...a].filter((x) => ctx.has(x)).length / a.size;
  if (cov >= 0.85) return t.size >= 2 ? 0.88 : 0.8;
  if (cov >= 0.6) return 0.75;
  return 0;
}

/** Search phrases to try, best first: the cleaned name, then each " - " / "," separated part. */
function queriesFor(name) {
  const out = [];
  const add = (t) => { const q = tokens(t).slice(0, 6).join(" "); if (q && !out.includes(q)) out.push(q); };
  add(name);
  const parts = String(name).split(/\s[-\u2013|]\s|\s-|-\s|[|,]/).map((x) => x.trim()).filter((x) => tokens(x).length);
  if (parts.length > 1) parts.sort((x, y) => tokens(y).length - tokens(x).length).slice(0, 2).forEach(add);
  // the first two words often are the whole title ("Baarish Half Girlfriend" -> "Baarish")
  if (out.length < 3 && tokens(name).length > 2) add(tokens(name).slice(0, 2).join(" "));
  return out.slice(0, 3);
}

async function search(term, knownArtist) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term: knownArtist ? `${term} ${knownArtist}` : term, entity: "song", country: "IN", limit: "10",
  })}`;
  // Apple allows about 20 searches a minute. If we are told to slow down, wait it out and try again.
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await throttled(() => fetch(url, { signal: AbortSignal.timeout(15000) }));
    if (res.status !== 403 && res.status !== 429) break;
    if (attempt === 3) { const e = new Error("rate limited"); e.rateLimited = true; throw e; }
    await new Promise((r) => setTimeout(r, 65000));
  }
  if (!res.ok) throw new Error(`iTunes answered ${res.status}`);
  return (await res.json()).results || [];
}

/** Best catalogue match for a song, or null. Throws {rateLimited:true} when Apple says slow down. */
async function lookup(song) {
  const knownArtist = song.artist && !/^unknown artist$/i.test(song.artist.trim()) ? song.artist : "";
  const queries = queriesFor(song.name);
  if (!queries.length) return null;

  const seen = new Set();
  const scored = [];
  for (const q of queries) {
    const results = await search(q, knownArtist);
    for (const r of results) {
      if (r.kind !== "song" || !r.trackName || seen.has(r.trackId)) continue;
      seen.add(r.trackId);
      let score = Math.max(titleScore(song.name, r.trackName), contextScore(song.name, r));
      if (!score) continue;
      if (/chill|hits|best of|top \d|playlist|workout|mashup|jukebox/i.test(r.collectionName || "") && !/mashup/i.test(song.name)) score -= 0.03; // prefer the original album
      if (knownArtist) {
        const mine = artistWords(knownArtist);
        if ([...artistWords(r.artistName)].some((w) => mine.has(w))) score = Math.min(1, score + 0.1);
      }
      scored.push({ r, score });
    }
    if (scored.some((x) => x.score >= 0.85)) break; // good enough, save the remaining searches
  }
  if (!scored.length) return null;
  const top = Math.max(...scored.map((x) => x.score));
  if (top < 0.7) return null;
  // Several releases of the same title (covers, remakes, compilations): the earliest is usually the original.
  const close = scored.filter((x) => x.score >= top - 0.03);
  close.sort((a, b) => String(a.r.releaseDate).localeCompare(String(b.r.releaseDate)));
  const pick = close[0];
  const r = pick.r;
  const artists = new Set(close.map((x) => String(x.r.artistName).toLowerCase()));
  return {
    score: Math.round(pick.score * 100) / 100,
    ambiguous: artists.size > 1 && !knownArtist, // same title by different artists: please check
    title: r.trackName,
    artist: r.artistName || "",
    album: r.collectionName || "",
    year: (r.releaseDate || "").slice(0, 4),
    coverUrl: r.artworkUrl100 ? r.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, "/600x600bb.jpg") : "",
  };
}

module.exports = { lookup, titleScore };
