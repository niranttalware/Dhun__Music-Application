// Loads your local songs (Frontend/src/assets/music) into PostgreSQL. Safe to re-run:
// existing songs (matched by url) are updated, missing ones are inserted.
require("dotenv").config();
const { pool, init } = require("./db");

const N = "New & Trending", P = "POP Hits", B = "Indian & Bollywood", C = "Chill Vibes";
// [name, artist, year, file, image, playlist]
const songs = [
  ["Millionaire", "Yo Yo Honey Singh", "Song•2024", "Millionaire.mp3", "newtrending5.jpg", N],
  ["Blinding Lights", "The Weeknd", "Song•2019", "Blinding Lights.mp3", "newtrending1.jpg", N],
  ["Levitating", "Dua Lipa DaBaby", "Song•2020", "Levitating.mp3", "newtrending2.jpg", N],
  ["Let Me Love You (feat. Justin Bieber)", "DJ Snake Justin Bieber", "Song•2016", "Let Me Love You.mp3", "newtrending3.jpg", N],
  ["Starboy (feat. Daft Punk)", "The Weeknd", "Song•2016", "Starboy.mp3", "newtrending4.jpg", N],
  ["Shape of You", "Ed Sheeran", "Song•2017", "Shape of You.mp3", "pophits1.jpg", P],
  ["Uptown Funk", "Mark Ronson ft. Bruno Mars", "Song•2015", "Uptown Funk.mp3", "pophits2.jpg", P],
  ["Rolling in the Deep", "Adele", "Song•2010", "Rolling in the Deep.mp3", "pophits3.jpg", P],
  ['Apna Bana Le (From "Bhediya")', "Arijit Singh", "Song•2022", "Apna Bana Le.mp3", "bollywood1.jpg", B],
  ['Tu Hain Toh (From "Mr. And Mrs. Mahi")', "Hunny Bunny", "Song•2024", "Tu Hain Toh.mp3", "bollywood2.jpg", B],
  ["Soulmate", "Badshah X Arijit Singh", "Song•2024", "Soulmate.mp3", "bollywood3.jpg", B],
  ["Ranjhan", "Parampara Tandon", "Song•2024", "Raanjhan.mp3", "bollywood4.jpg", B],
  ["Sunflower", "Post Malone/Swae Lee", "Song•2018", "Sunflower.mp3", "chillvibes1.jpg", C],
  ["Stay", "The Kid LAROI Justin Bieber", "Song•2021", "STAY.mp3", "chillvibes2.jpg", C],
  ["Dandelions", "Ruth B.", "Song•2017", "Dandelions.mp3", "chillvibes3.jpg", C],
];

(async () => {
  await init();
  let added = 0, updated = 0;
  for (const [name, artist, year, file, img, playlist] of songs) {
    const url = `assets/music/${file}`;
    const imageUrl = `assets/images/${img}`;
    const r = await pool.query(
      "UPDATE songs SET name=$1, artist=$2, year=$3, image_url=$4, playlist=$5 WHERE url=$6",
      [name, artist, year, imageUrl, playlist, url]
    );
    if (r.rowCount) { updated++; continue; }
    await pool.query(
      "INSERT INTO songs (name, artist, year, url, image_url, playlist) VALUES ($1,$2,$3,$4,$5,$6)",
      [name, artist, year, url, imageUrl, playlist]
    );
    added++;
  }
  console.log(`Seed done: ${added} added, ${updated} updated`);
  await pool.end();
})().catch((e) => { console.error("Seed failed:", e.message); process.exit(1); });
