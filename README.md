# Loop Finder

Finds running loops by distance, terrain (flat, rolling, hilly), surface (road, gravel & trail) and how far from home you are willing to start.

## Use it

1. Open `dist/loop-finder.html` in a browser.
2. Create a free account at https://account.heigit.org and copy your key.
3. Set your home, choose what you want, press **Find loops**, and paste the key when asked.

The key, your home and your last results are kept in that browser only. A search sends start points to openrouteservice, and your home location to a place-search service (Photon, or Nominatim if that fails) and to OpenStreetMap's Overpass service.

On a phone, use the GitHub Pages address of this repository: phones only preview a downloaded file, and previews block the map. `index.html` is the page that is served; `node build.js` rebuilds it.

## How it searches

1. Collects possible starts inside your radius: parks, reserves, trailheads, picnic areas, tracks and villages, plus evenly spread points.
2. Uses public terrain heights to favour starts where the ground suits your wish.
3. Asks openrouteservice for several loops from each start, then more from the starts that did best.
4. Redraws the most promising ones with the length corrected.
5. Scores, removes near-copies and shows up to ten.

Flat is up to 8 m of climb per km, rolling 8 to 20, hilly 20 to 45. Change these in `CLIMB` in `src/finder.js`.

## Start point and Garmin

Each loop begins at its closest point to home; **Suggested start** switches to the place the search used. The map, height chart, GPX and directions follow the choice.

**Send to Garmin** opens the phone's share sheet with the GPX. On iPhone, save it to Files and share it from there to Connect, or import it at connect.garmin.com. Garmin's Courses API, which could send it without that step, is only open to approved companies.

## Limits

- Distance from home is a straight line, to the start point only.
- Climb is estimated from height data with about 30 to 90 m detail.
- Where the map has no surface tag, surface is guessed from the path type; each loop shows how much was guessed.
- Searches are held to 38 route requests a minute to stay inside the free plan.

## Develop

`src/finder.js` is the search logic, `src/app.js` the page. `node --test` runs the tests, `node build.js` rebuilds the single file. Leaflet 1.9.4 is included in `vendor/`.
