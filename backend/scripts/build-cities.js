/*
 * Builds data/cities.json: every city from `country-state-city`, reduced to
 * what the Location search shows - name, state, country - and pre-sorted by
 * name, so the server can binary-search it as loaded.
 *
 * The package's own city data carries coordinates and codes for ~148,000
 * cities and costs ~80 MB of heap; this file holds three small fields per city
 * and the API never loads the package at all.
 *
 * Runs after `npm install` (postinstall) and is gitignored: the data is
 * GPL-3.0 (via the package), so it is generated where it is used rather than
 * committed and redistributed. The API also builds it on first use if it is
 * missing, so a blocked install script cannot break search.
 *
 *   npm run build:cities
 *
 * Format (indices keep repeated state and country names out of each row):
 *   { version, countries: [[code, name], ...], states: [name, ...],
 *     cities: [[name, stateIndex, countryIndex], ...] }   // sorted by lowercase name
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CITY_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'cities.json');
export const CITY_FILE_VERSION = 1;

/** Same ordering the search's binary search assumes: plain `<` on lowercase. */
export const compareKeys = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export async function buildCityFile(file = CITY_FILE) {
  const { Country, State, City } = await import('country-state-city');

  const countryList = Country.getAllCountries().map((c) => [c.isoCode, c.name]);
  const countryIndex = new Map(countryList.map(([code], i) => [code, i]));

  const stateNames = [''];
  const stateIndexByName = new Map([['', 0]]);
  const stateNameByCode = new Map(State.getAllStates().map((s) => [`${s.countryCode}-${s.isoCode}`, s.name]));

  const cities = City.getAllCities().map((c) => {
    const state = stateNameByCode.get(`${c.countryCode}-${c.stateCode}`) ?? '';
    if (!stateIndexByName.has(state)) {
      stateIndexByName.set(state, stateNames.length);
      stateNames.push(state);
    }
    return [c.name, stateIndexByName.get(state), countryIndex.get(c.countryCode) ?? -1];
  });
  cities.sort((a, b) => compareKeys(a[0].toLowerCase(), b[0].toLowerCase()));

  mkdirSync(dirname(file), { recursive: true });
  // Write then rename, so a reader never sees a half-written file.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: CITY_FILE_VERSION, countries: countryList, states: stateNames, cities }));
  renameSync(tmp, file);
  return cities.length;
}

// CLI: `node scripts/build-cities.js`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const started = Date.now();
  try {
    const count = await buildCityFile();
    console.log(`data/cities.json: ${count} cities (${Date.now() - started} ms)`);
  } catch (err) {
    // Never fail an install over this: the API rebuilds the file on first use.
    console.warn(`Could not build data/cities.json (${err?.message ?? err}); it will be built on first search.`);
  }
}
