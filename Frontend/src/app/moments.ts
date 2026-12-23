/**
 * Dhun "moments": the home page changes with the time of day and with Indian festivals.
 *
 *  - Time of day: Subah (morning) -> bhakti, Dopahar -> upbeat, Shaam -> soft/romantic, Raat -> lofi/slow.
 *  - Festivals: on (and around) a festival the matching songs are featured at the top.
 *
 * Songs are matched by words in the song name, artist and playlist name, so it works with
 * whatever you upload. Festival dates for lunar festivals change every year: add next
 * year's dates to FESTIVALS below (month is 1-12).
 */

export interface Moment {
  key: string;
  /** Big title, e.g. "Shaam ki Dhun" */
  title: string;
  /** Small line above the title, e.g. "Shubh sandhya" or "Ganpati Bappa Morya!" */
  kicker: string;
  /** One-line description under the title */
  sub: string;
  /** CSS gradient for the hero card */
  gradient: string;
  /** Material icon */
  icon: string;
  /** Matches a song (name + artist + playlist, lower-cased) */
  match: RegExp;
  festival?: boolean;
}

// ---------------------------------------------------------------- time of day
const DEVOTIONAL = /\b(aarti|arti|bhajan|bhakti|devotional|mahadev|shiv|shiva|shivay|shivaay|shankar|shankara|bhole|bholenath|bholey|har har|ganpati|ganesh|ganesha|gajanan|gajanana|ganaraya|ganadhisha|vakratund|vakratunday|bappa|morya|hanuman|bajrang|bajarang|ram|shri ram|krishna|kanha|shyam|radhe|sai|mata|durga|ambe|devi|jai|om|namah|namo|mantra|vitthal|vithal|pandurang|malhar|malhari|khandoba)\b/;
const UPBEAT = /\b(party|dance|dj|remix|mix|punjabi|bhangra|honey singh|badshah|guru randhawa|diljit|jass manak|harrdy|hardy sandhu|neha kakkar|garba|dandiya|zingat|desi|gabru|munde|swag|club|beat|beats)\b/;
const SOFT = /\b(love|pyar|pyaar|ishq|mohabbat|dil|romantic|arijit|atif|armaan|shreya|jubin|zubin|darshan raval|acoustic|unplugged|reprise|tum|tera|teri|tujhe|saiyaan|sanam|chill)\b/;
const NIGHT = /\b(lofi|lo-fi|slowed|reverb|sad|bewafa|judai|dard|tanha|alone|night|raat|chill|mashup|flip|soulmate|yaad|broken)\b/;

export function timeMoment(d: Date): Moment {
  const h = d.getHours();
  if (h >= 4 && h < 11) return {
    key: 'subah', kicker: 'Shubh prabhat', title: 'Subah ki Dhun', sub: 'Start the day with bhakti and aartis',
    gradient: 'linear-gradient(135deg, #ffb547 0%, #ff7e5f 55%, #c94b7c 100%)', icon: 'wb_twilight', match: DEVOTIONAL,
  };
  if (h >= 11 && h < 16) return {
    key: 'dopahar', kicker: 'Namaste', title: 'Dopahar ki Dhun', sub: 'Upbeat hits to keep the day moving',
    gradient: 'linear-gradient(135deg, #ffcf3f 0%, #ff8a1c 50%, #e8456b 100%)', icon: 'wb_sunny', match: UPBEAT,
  };
  if (h >= 16 && h < 20) return {
    key: 'shaam', kicker: 'Shubh sandhya', title: 'Shaam ki Dhun', sub: 'Soft, romantic songs for a golden evening',
    gradient: 'linear-gradient(135deg, #ff9f1c 0%, #e2537a 50%, #6a3fb5 100%)', icon: 'wb_twilight', match: SOFT,
  };
  return {
    key: 'raat', kicker: 'Shubh ratri', title: 'Raat ki Dhun', sub: 'Lofi and slow songs for late nights',
    gradient: 'linear-gradient(135deg, #4b3bb5 0%, #2a1f6e 55%, #120f33 100%)', icon: 'nights_stay', match: NIGHT,
  };
}

// ---------------------------------------------------------------- festivals
interface Festival {
  key: string;
  kicker: string;
  title: string;
  sub: string;
  gradient: string;
  icon: string;
  match: RegExp;
  /** [year, month(1-12), day, days it lasts] - lunar festivals need one entry per year */
  dates: [number, number, number, number][];
  /** Same date every year: [month, day, days it lasts] */
  yearly?: [number, number, number];
  /** Also show this many days before it starts */
  lead?: number;
}

const FESTIVALS: Festival[] = [
  {
    key: 'ganesh', kicker: 'Ganpati Bappa Morya!', title: 'Ganeshotsav Special', sub: 'Aartis and Ganpati songs for the ten days of Bappa',
    gradient: 'linear-gradient(135deg, #ff9f1c 0%, #e8452c 60%, #8e1f3d 100%)', icon: 'temple_hindu',
    match: /\b(ganpati|ganesh|ganesha|gajanan|gajanana|ganaraya|ganadhisha|vakratund|vakratunday|bappa|morya|ekadant|ekadantaya|sukhkarta|lambodar|siddhivinayak|visarjan)\b/,
    dates: [[2026, 9, 14, 11], [2027, 9, 4, 11], [2028, 8, 23, 11]], lead: 1,
  },
  {
    key: 'shivratri', kicker: 'Har Har Mahadev', title: 'Mahashivratri Special', sub: 'Bholenath bhajans and Mahadev songs',
    gradient: 'linear-gradient(135deg, #4b6cb7 0%, #2b2f77 55%, #141e30 100%)', icon: 'self_improvement',
    match: /\b(mahadev|shiv|shiva|shivay|shivaay|shankar|shankara|bhole|bholenath|bholey|har har|kedarnath|namah shivaya|mahakal|nilkanth|neelkanth|damru|kailash|shambhu|gange)\b/,
    dates: [[2026, 2, 15, 1], [2027, 3, 6, 1], [2028, 2, 23, 1]], lead: 2,
  },
  {
    key: 'shravan', kicker: 'Shravan maas', title: 'Shravan Somvar', sub: 'Mahadev songs for the holy month of Shravan',
    gradient: 'linear-gradient(135deg, #3a7bd5 0%, #2b2f77 60%, #141e30 100%)', icon: 'water_drop',
    match: /\b(mahadev|shiv|shiva|shivay|shankar|shankara|bhole|bholenath|bholey|har har|kedarnath|mahakal|shambhu)\b/,
    dates: [[2026, 7, 30, 30], [2027, 7, 19, 30]],
  },
  {
    key: 'shivjayanti', kicker: 'Jai Bhavani, Jai Shivaji', title: 'Shiv Jayanti', sub: 'Songs for Chhatrapati Shivaji Maharaj',
    gradient: 'linear-gradient(135deg, #ff9f1c 0%, #d35400 55%, #6e2c00 100%)', icon: 'flag',
    match: /\b(shivba|shivaji|shivray|shivraya|shoorveer|raje|maharaj|chhatrapati|sambhaji|malhari|farzand|tanhaji|jai bhavani)\b|छत्रपति|शिवबा/,
    dates: [], yearly: [2, 19, 1], lead: 1,
  },
  {
    key: 'navratri', kicker: 'Navratri', title: 'Garba Nights', sub: 'Garba, dandiya and Mata songs for nine nights',
    gradient: 'linear-gradient(135deg, #ff4e8a 0%, #ff9f1c 55%, #ffd23f 100%)', icon: 'celebration',
    match: /\b(garba|dandiya|navratri|mata|ambe|durga|chogada|dholida|nagada|falguni|rangilo|odhni|kesariya)\b/,
    dates: [[2026, 10, 11, 10], [2027, 9, 30, 10], [2028, 9, 19, 10]], lead: 1,
  },
  {
    key: 'diwali', kicker: 'Shubh Deepavali', title: 'Diwali Dhun', sub: 'Festive songs for the festival of lights',
    gradient: 'linear-gradient(135deg, #ffd23f 0%, #ff9f1c 45%, #b8336a 100%)', icon: 'auto_awesome',
    match: /\b(diwali|deepavali|diya|diye|lakshmi|laxmi|aarti|shubh|ram|party|dance|celebration)\b/,
    dates: [[2026, 11, 6, 5], [2027, 10, 27, 5], [2028, 10, 15, 5]],
  },
  {
    key: 'holi', kicker: 'Bura na mano, Holi hai!', title: 'Holi Special', sub: 'Colourful songs to play with rang',
    gradient: 'linear-gradient(135deg, #ff4e8a 0%, #8f5bff 40%, #27c2ff 75%, #ffd23f 100%)', icon: 'palette',
    match: /\b(holi|rang|rangeela|rangilo|gulal|balam pichkari|pichkari|party|dance|dj|desi)\b/,
    dates: [[2026, 3, 3, 2], [2027, 3, 21, 2], [2028, 3, 10, 2]], lead: 1,
  },
  {
    key: 'janmashtami', kicker: 'Govinda aala re!', title: 'Janmashtami Special', sub: 'Krishna bhajans and dahi handi songs',
    gradient: 'linear-gradient(135deg, #2193b0 0%, #4b3bb5 60%, #ffb547 100%)', icon: 'music_note',
    match: /\b(krishna|kanha|shyam|radhe|radha|govinda|gopal|murli|nandlal|yashoda|dahi handi|mohan)\b/,
    dates: [[2026, 9, 4, 2], [2027, 8, 25, 2], [2028, 8, 13, 2]],
  },
  {
    key: 'rakhi', kicker: 'Raksha Bandhan', title: 'Rakhi Special', sub: 'Songs for brothers and sisters',
    gradient: 'linear-gradient(135deg, #ff9f1c 0%, #ff5e7e 60%, #8f5bff 100%)', icon: 'favorite',
    match: /\b(rakhi|raksha|bandhan|behna|bhaiya|veera|dhaagon)\b/,
    dates: [[2026, 8, 28, 1], [2027, 8, 17, 1], [2028, 8, 5, 1]], lead: 1,
  },
  {
    key: 'valentine', kicker: 'Happy Valentine’s Day', title: 'Pyaar ki Dhun', sub: 'Your most romantic songs, all in one place',
    gradient: 'linear-gradient(135deg, #ff5e7e 0%, #c9184a 55%, #590d22 100%)', icon: 'favorite',
    match: /\b(love|pyar|pyaar|ishq|mohabbat|romantic|valentine|dil|sanam|jaan|tum hi ho|soulmate)\b/,
    dates: [], yearly: [2, 14, 1],
  },
  {
    key: 'newyear', kicker: 'Happy New Year!', title: 'New Year Party', sub: 'Party anthems to welcome the new year',
    gradient: 'linear-gradient(135deg, #8f5bff 0%, #ff4e8a 50%, #ffd23f 100%)', icon: 'celebration',
    match: UPBEAT,
    dates: [], yearly: [12, 31, 2],
  },
  {
    key: 'desh', kicker: 'Jai Hind', title: 'Desh ki Dhun', sub: 'Patriotic songs for the nation',
    gradient: 'linear-gradient(135deg, #ff9933 0%, #ffffff 50%, #138808 100%)', icon: 'flag',
    match: /\b(desh|vande|mataram|jai hind|hindustan|bharat|india|tiranga|watan|maa tujhe salaam|teri mitti|kesari|sandese|lakshya)\b/,
    dates: [], yearly: [8, 15, 1],
  },
  {
    key: 'republic', kicker: 'Happy Republic Day', title: 'Desh ki Dhun', sub: 'Patriotic songs for the nation',
    gradient: 'linear-gradient(135deg, #ff9933 0%, #ffffff 50%, #138808 100%)', icon: 'flag',
    match: /\b(desh|vande|mataram|jai hind|hindustan|bharat|india|tiranga|watan|maa tujhe salaam|teri mitti|kesari|sandese|lakshya)\b/,
    dates: [], yearly: [1, 26, 1],
  },
];

const dayNumber = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000;

/** Festivals happening on this date (most specific first). */
export function festivalMoments(d: Date): Moment[] {
  const today = dayNumber(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const out: Moment[] = [];
  for (const f of FESTIVALS) {
    const ranges = f.dates.map(([y, m, day, len]) => [dayNumber(y, m, day), len]);
    if (f.yearly) {
      const [m, day, len] = f.yearly;
      ranges.push([dayNumber(d.getFullYear(), m, day), len], [dayNumber(d.getFullYear() - 1, m, day), len]);
    }
    const lead = f.lead ?? 0;
    if (ranges.some(([start, len]) => today >= start - lead && today < start + len)) {
      out.push({ key: f.key, kicker: f.kicker, title: f.title, sub: f.sub, gradient: f.gradient, icon: f.icon, match: f.match, festival: true });
    }
  }
  return out;
}

/** Lower-cased text used to match a song against a moment. */
export function songText(s: any): string {
  return `${s.name ?? ''} ${s.artist ?? ''} ${s.playlist ?? ''}`.toLowerCase().replace(/[_\-–|.,()[\]]+/g, ' ');
}

/* ---------------------------------------------------------------- the mix of a moment */
function seededRand(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The songs of a time-of-day mix, the same on the home card and on the rail's day dial:
 * matching songs (topped up to 12), shuffled once per day, songs with a cover first, at most 50.
 */
export function momentMix(m: Moment, songs: any[], d: Date, fallbackCover = ''): any[] {
  let key = 0;
  for (const c of m.key) key = (key * 31 + c.charCodeAt(0)) | 0;
  const rand = seededRand(d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() + key);
  const shuffle = (list: any[]) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  let list = songs.filter((s) => m.match.test(songText(s)));
  if (list.length < 12) {
    const have = new Set(list);
    list = [...list, ...shuffle(songs.filter((s) => !have.has(s))).slice(0, 12 - list.length)];
  }
  const hasCover = (s: any) => !!s.imageUrl && s.imageUrl !== fallbackCover;
  const mixed = shuffle(list);
  return [...mixed.filter(hasCover), ...mixed.filter((s) => !hasCover(s))].slice(0, 50);
}
