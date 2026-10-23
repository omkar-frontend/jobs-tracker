/**
 * City search, for the Location field.
 *
 * Searches data/cities.json - ~148,000 cities reduced to name, state and
 * country, pre-sorted by name (built by scripts/build-cities.js from the
 * `country-state-city` package). The API never loads that package itself: its
 * full city data costs ~80 MB of heap, this file a fraction of it. Labels
 * ("Pune, Maharashtra, India") are built only for the results returned.
 *
 * None of this reaches the browser bundle: the data is GPL-3.0 (via the
 * package), and the browser only ever receives the ten matches for what was
 * typed. Loaded on the first search, then kept.
 */
import { existsSync, readFileSync } from 'node:fs';
import { CITY_FILE, CITY_FILE_VERSION, buildCityFile } from '../../scripts/build-cities.js';

/*
 * The data has no population figures, so every "London" ties and London,
 * Arkansas would sort before London, England. These are the cities a job
 * search most often names - large job markets and tech hubs - and they win
 * ties. "Name|country code", exactly as the dataset spells them.
 */
const MAJOR_CITIES = new Set([
  // India
  'Bengaluru|IN', 'Mumbai|IN', 'Pune|IN', 'Hyderabad|IN', 'Chennai|IN', 'New Delhi|IN', 'Delhi|IN',
  'Gurgaon|IN', 'Noida|IN', 'Kolkata|IN', 'Ahmedabad|IN', 'Jaipur|IN', 'Cochin|IN', 'Coimbatore|IN',
  'Indore|IN', 'Chandigarh|IN', 'Thiruvananthapuram|IN', 'Nagpur|IN', 'Lucknow|IN', 'Bhubaneshwar|IN',
  'Navi Mumbai|IN', 'Thane|IN', 'Mysuru|IN', 'Visakhapatnam|IN', 'Vadodara|IN', 'Surat|IN',
  // Americas
  'New York City|US', 'San Francisco|US', 'Los Angeles|US', 'Seattle|US', 'Austin|US', 'Boston|US',
  'Chicago|US', 'San Jose|US', 'Denver|US', 'Atlanta|US', 'Dallas|US', 'Houston|US', 'Miami|US',
  'Washington, D.C.|US', 'San Diego|US', 'Portland|US', 'Toronto|CA', 'Vancouver|CA', 'Montréal|CA',
  'Ciudad de México|MX', 'São Paulo|BR', 'Buenos Aires|AR',
  // Europe
  'London|GB', 'Manchester|GB', 'Edinburgh|GB', 'Cambridge|GB', 'Bristol|GB', 'Dublin|IE', 'Paris|FR',
  'Berlin|DE', 'Munich|DE', 'Hamburg|DE', 'Frankfurt am Main|DE', 'Amsterdam|NL', 'Zürich|CH',
  'Stockholm|SE', 'Copenhagen|DK', 'Oslo|NO', 'Helsinki|FI', 'Lisbon|PT', 'Madrid|ES', 'Barcelona|ES',
  'Milan|IT', 'Warsaw|PL', 'Kraków|PL', 'Prague|CZ', 'Vienna|AT', 'Brussels|BE', 'Tallinn|EE',
  // Middle East, Africa, Asia-Pacific
  'Dubai|AE', 'Abu Dhabi Municipality|AE', 'Riyadh|SA', 'Doha|QA', 'Tel Aviv|IL', 'Cape Town|ZA', 'Johannesburg|ZA',
  'Nairobi|KE', 'Lagos|NG', 'Cairo|EG', 'Singapore|SG', 'Tokyo|JP', 'Seoul|KR', 'Shanghai|CN',
  'Beijing|CN', 'Shenzhen|CN', 'Taipei|TW', 'Bangkok|TH', 'Kuala Lumpur|MY',
  'Jakarta|ID', 'Manila|PH', 'Ho Chi Minh City|VN', 'Sydney|AU', 'Melbourne|AU', 'Brisbane|AU',
  'Auckland|NZ', 'Colombo|LK', 'Dhaka|BD', 'Karachi|PK', 'Lahore|PK', 'Kathmandu|NP',
]);

let indexPromise = null;

/**
 * The file, held as parallel arrays rather than one object per city: a plain
 * string per name plus two small integer arrays keeps the heap small.
 */
async function loadIndex() {
  // The file starts with {"version":N - enough to tell an old format apart.
  const stale = () =>
    !existsSync(CITY_FILE)
    || Number(/"version":(\d+)/.exec(readFileSync(CITY_FILE, 'utf8').slice(0, 32))?.[1]) !== CITY_FILE_VERSION;
  // Normally built by postinstall; build it here if that was skipped or is out of date.
  if (stale()) await buildCityFile();

  const file = JSON.parse(readFileSync(CITY_FILE, 'utf8'));
  const count = file.cities.length;
  const names = new Array(count);
  const stateOf = new Uint16Array(count);
  const countryOf = new Int16Array(count);
  const major = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const [name, state, country] = file.cities[i];
    names[i] = name;
    stateOf[i] = state;
    countryOf[i] = country;
    major[i] = MAJOR_CITIES.has(`${name}|${file.countries[country]?.[0]}`) ? 1 : 0;
  }
  return {
    names,
    stateOf,
    countryOf,
    major,
    states: file.states,
    countryCodes: file.countries.map(([code]) => code),
    countryNames: file.countries.map(([, name]) => name),
  };
}

const getIndex = () => (indexPromise ??= loadIndex().catch((err) => {
  indexPromise = null; // let the next request retry
  throw err;
}));

/** First city whose lowercase name is >= prefix (the file is sorted that way). */
function lowerBound(names, prefix) {
  let lo = 0;
  let hi = names.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (names[mid].toLowerCase() < prefix) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Up to `limit` cities for `query`, best first.
 *
 * Names starting with the query (binary search) are the main source; if that
 * is thin, names with a later word starting with it ("york" -> "New York")
 * fill in. Ranking, since the data has no population figures to go on:
 *   exact name > starts with > word starts with;
 *   the person's own country (`near`) first, major cities ahead of the rest;
 *   then shorter names.
 */
export async function searchLocations(query, { near = '', limit = 10 } = {}) {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const idx = await getIndex();
  const nearCode = near.toUpperCase();

  // city index -> match type (0 exact, 1 prefix, 2 word)
  const found = new Map();
  // No cap: "san" has thousands of prefix matches and San Francisco sorts late
  // among them. Scoring them all still takes about a millisecond.
  for (let i = lowerBound(idx.names, q); i < idx.names.length; i++) {
    const key = idx.names[i].toLowerCase();
    if (!key.startsWith(q)) break;
    found.set(i, key === q ? 0 : 1);
  }
  if (found.size < limit) {
    for (let i = 0; i < idx.names.length && found.size < 200; i++) {
      if (found.has(i)) continue;
      const key = idx.names[i].toLowerCase();
      if (key.includes(` ${q}`) || key.includes(`-${q}`)) found.set(i, 2);
    }
  }

  const label = (i) => {
    const name = idx.names[i];
    const state = idx.states[idx.stateOf[i]];
    const country = idx.countryNames[idx.countryOf[i]] ?? '';
    // "Pune, Maharashtra, India"; skip the state when it repeats the city ("Singapore, Singapore").
    const detail = [state && state !== name ? state : null, country].filter(Boolean).join(', ');
    return { name, detail, label: detail ? `${name}, ${detail}` : name };
  };

  return [...found]
    .map(([i, match]) => ({
      i,
      // Match type is a tie-breaker on the same scale as the other signals, so
      // "san" near the US is San Francisco, not the village of San in Mali.
      score: match * 10 + (nearCode && idx.countryCodes[idx.countryOf[i]] === nearCode ? 0 : 10)
        - (idx.major[i] ? 5 : 0) + idx.names[i].length / 100,
    }))
    .sort((a, b) => a.score - b.score || idx.names[a.i].localeCompare(idx.names[b.i]))
    .slice(0, limit)
    .map(({ i }) => {
      const { name, detail, label: full } = label(i);
      const at = name.toLowerCase().indexOf(q);
      return {
        label: full,
        name,
        detail,
        kind: 'city',
        countryCode: idx.countryCodes[idx.countryOf[i]] ?? '',
        match: { start: Math.max(0, at), end: Math.max(0, at) + q.length },
      };
    });
}
