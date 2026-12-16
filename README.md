# Art Wall

A touchscreen wall of paintings from the National Gallery of Art (NGA). Columns of
paintings — film-strip-style — fill the screen and scroll vertically, alternating up
and down. Pinch, scroll or drag to zoom into the wall and pan around it. Touch a
painting to open a card with a large, fixed-size view of it, its artist, title, date
created, whether and where it's currently on view (with a small map, for paintings on
view in a gallery one of NGA's own floorplans covers), credit line and NGA.gov
address.

Up to 20 visually similar paintings surround the card, placed clockwise starting at
12 o'clock. Touch one to move to it. On a screen too narrow (or too tall and narrow)
for a ring to fit around the card without running off-screen, they appear instead as
a plain grid underneath it — see the portrait/narrow media query in `style.css`.

Static site, no framework. Data comes from the
[NGA open data program](https://github.com/NationalGalleryOfArt/opendata); images are
loaded live from NGA's IIIF image server. The wall and the card's painting viewer are
rendered with [PixiJS](https://pixijs.com) (WebGL) for smooth animation; the wall
itself is pinch/wheel-zoomable and pannable, but the card's enlarged painting is a
plain, fixed-size view with no zoom of its own. The card's black-and-gold palette
matches the original Art Wall; its fonts (Newsreader, Barlow Semi Condensed) are
carried over from NGA Labs' [Detail Doors](https://mcfnga.github.io/detail-doors/),
which this card's ring-of-similar-works layout otherwise takes its visual cue from.
Detail Doors' own CLIP-based matching and "step through a piece into a whole other
work" concept are not part of this app; this app keeps its own color-and-composition
similarity (below) and the wall-of-columns layout.

## Zoom, motion and the spiral view

- **Wall zoom:** pinch, wheel, or the + / − buttons (keys + −; double-tap empty space
  or press 0 to reset). Zoom in to
  400%, or out until 75 film strips fill the screen (`?maxstrips=` changes the
  number). Zoom eases and pans keep gliding. Tiles are only made for the strips on
  screen. Each loads an image sized to how big it appears (64 to 1024 px), nearest
  the center first, and steps up to sharper images as you zoom in. Images whose
  tiles have gone are released.
- **Tile proportions:** every tile is the column's width, and its height comes from
  the painting. Works over 3x taller than wide are drawn narrower rather than
  stretched.
- **Opening a painting:** the tapped tile flies into the card while the wall's tiles
  spring out of the way in a wave and keep a slow drift. The similar works burst out
  from behind the card and float. They sit on a rectangle around the card, so none
  is ever under it; on short screens the painting box shrinks first. A tapped
  similar work flies into the card.
- **View toggle** (top right, the V key, or `?view=helix`): switches between the
  film strips and a spiral modelled on INRA's "Highlights" site, in the wall's black
  and gold. The spiral is one ribbon of densely stacked cards in date order. Drag
  up or down to travel through time and sideways to turn it.
  - Tap a card to fly in: the painting comes forward with later works stacked behind
    it, and its date, title, artist and a large year sit on the left.
  - Step with the arrows, keys, swipe or wheel.
  - "Details & similar works" opens the card. "Back to the spiral" or Esc returns.
- **On view** (the button between − and +, or `?onview=1`): limits the wall, the spiral
  and the similar works to paintings NGA's open data lists in a public gallery
  (`locations.csv`, `publicaccess = 1` with a room): 1,337 of 4,073 when this was
  built. A short message says how many works are showing. The button is disabled if
  the data file has no gallery locations.
- **Floor plan:** tap the map in the card to enlarge it. It grows out of the card,
  the gallery marker pings, and a tap anywhere (or Close map, or Esc) shrinks it
  back into place.
- If NGA's image server can't be reached, the wall shows generated placeholders and
  says so (`?demo=1` forces them). If `artworks.json` has no similarity lists, the
  ring shows works by the same artist and from nearby dates, with a note.
- All of this motion is turned off under `prefers-reduced-motion`.

## Deploy (GitHub + Netlify)

1. Push this folder to a GitHub repository.
2. In Netlify: **Add new site → Import an existing project →** pick the repository.
   `netlify.toml` already sets the build command (`npm run build`) and the publish
   folder (`public`).
3. Deploy.

On each deploy Netlify runs `scripts/build-data.mjs`, which downloads the NGA open
data tables, downloads a small thumbnail of each painting, computes visual similarity
and writes `public/data/artworks.json`.

If the build cannot reach NGA's image server, the deploy still succeeds using the
committed data file: the wall and the detail view work, but no similar paintings are
shown. Check the Netlify deploy log for `[build-data] WARNING`.

### Faster, more predictable deploys (optional)

Compute the data once on your own machine and commit it. Netlify then skips the work.

```
npm install
npm run build:data
git add public/data/artworks.json
git commit -m "Add similarity data"
git push
```

Re-run `npm run build:data` whenever you want to pick up changes to NGA's data.

## Run locally

```
npm install
npm run build:data   # optional, adds the similar paintings
npm start            # http://localhost:8080
```

## What is and is not verified

- **Tested:** the wall, its pinch/wheel zoom and pan, dragging a column, tapping a
  painting, the card's layout (including the portrait/narrow layout, and both a
  portrait- and a landscape-aspect painting in the fixed-size stage), the ring of up
  to 20 similar works around the card (placement, no overlap with the card, re-layout
  on resize, cell size) and its portrait/narrow fallback grid, navigating between
  similar works via both, the "On view" field and its gallery-floorplan mini-map (one
  room per floor spot-checked against the rendered dot), in headless Chrome at
  1920×1080, 1600×1000, 1680×1000 and 500×900, against a stand-in image server with
  synthetic images and synthetic similarity/location data. Also tested: the card with
  no similarity data at all (the state the site is in before Netlify's first
  successful build) — it shows "No similar works found" rather than breaking.
- **Not tested:** anything against NGA's real image server (`api.nga.gov`), which was
  not reachable from the environment this was built in. That covers the thumbnail
  downloads in the build script, the wall's images, and the card's enlarged painting.
  Real photographs will also reveal whether `TILE_PX`/`FOCUS_PX` in `app.js` are the
  right resolutions to request — the synthetic test images can't tell you that.
- **Not tested:** the NGA.gov address pattern
  `https://www.nga.gov/collection/art-object-page.{id}.html`. Search results show NGA
  pages at this pattern, but NGA's current pages use `/artworks/{id}-{title-slug}`.
  Open a few from the app to confirm they resolve. The pattern is one line, `pageUrl`
  in `scripts/build-data.mjs`.
- **Not done:** real multi-touch pinch gestures on the wall, which only a touchscreen
  can produce. The wall handles true multi-pointer pinch events (standard Pointer
  Events, the same mechanism as a touchscreen), and wheel-zoom was tested as a
  stand-in, but confirm pinch itself on the actual kiosk hardware. The card's enlarged
  painting has no zoom/pan of its own, so there's nothing to confirm there.
- **Not measured precisely:** the gallery-floorplan mini-map's room dot positions.
  They're read off NGA's own public floorplan images by eye (the original CAD source
  supplied for this didn't render — see `public/img/floorplans/` and the "Where a
  painting is on view" section below), not measured pixel-for-pixel, so a dot can be
  off by a room-width or two.

## Which paintings

Objects classified `Painting` in `objects.csv` that have a primary image in
`published_images.csv`: 4,073 paintings when this was built (December 2026), of which
2,925 are marked `openaccess = 1` and 1,148 are not.

Images not marked open access are included for research use. They carry `"o": 0` in
the data, the app never requests them larger than 880 px on the long side (NGA's own
`maxpixels` for most of them is 900), and their card says "Not open access. Shown at
reduced size for research." `OPEN_ACCESS_ONLY=1` leaves them out entirely.

## How "visually similar" works

Color and composition only. Each thumbnail is squashed to 32×32 pixels, converted to
CIELAB color, and described by:

- a color histogram (which colors, and how much of each), and
- a 4×4 grid of average colors (where light, dark and color sit in the frame).

The 20 paintings with the closest descriptions are stored for each painting. This
finds paintings with a similar look and tone. It does not understand subject matter:
a dark portrait may be matched with a dark still life. The two weights `W_HIST` and
`W_GRID` in `scripts/build-data.mjs` shift the balance between palette and layout.

## Where a painting is on view

`locations.csv` in the NGA open data maps each painting's `locationid` to a gallery.
A `publicaccess='1'` row with a real room code is a real, visitable gallery; a blank
room (locationid 39, generic "NGA", or off-site storage) is where un-displayed objects
get parked, so that's treated as "not currently on view" rather than a location. The
gallery's own `description` (e.g. "West Ground Floor Gallery 2") is used as-is. This
is a point-in-time snapshot of NGA's published open data, not a live feed — a painting
can move galleries, or go off view, between data builds.

When the room code resolves to one of the seven floors cropped from NGA's own public
floorplans (West Building Ground/Main, East Building Concourse/Ground/Mezzanine/Upper/
Tower — see `public/img/floorplans/`), the card also shows a small "you are here"-style
map with a dot on the matching gallery. `scripts/build-data.mjs`'s `roomToFloorplan()`
parses the room code (e.g. `M-035-A` → West Main Floor, room "35A"); `FLOORPLANS` in
`public/js/app.js` holds each floor's room-label coordinates, read off the floorplan
images by eye rather than measured from the original CAD source, so a dot can be off
by a room-width or two. A room with no coordinate on file still gets the right floor
image, just without a dot. Sculpture Garden quadrants, lawns, terraces, the Study
Center and the Concourse connector tunnel have no floorplan of their own here, so they
only ever show the "On view" text.

## Options

Build (environment variables, set in Netlify under *Site configuration → Environment variables*):

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAX_ARTWORKS` | `6000` | Upper limit; a fixed random sample is taken if more match |
| `CLASSIFICATIONS` | `Painting` | Comma separated, e.g. `Painting,Drawing` |
| `OPEN_ACCESS_ONLY` | `0` | `1` keeps only images marked open access |
| `NEIGHBORS` | `20` | Similar paintings stored per painting |
| `CONCURRENCY` | `6` | Parallel thumbnail downloads |
| `SKIP_SIMILARITY` | unset | `1` writes details only |
| `FORCE` | unset | `1` rebuilds even if similarity data exists |

Display (add to the page address, e.g. `/?kiosk=1&idle=90`):

| Option | Default | Meaning |
| --- | --- | --- |
| `kiosk=1` | off | Shows the NGA.gov address as text, not a link, so visitors cannot leave the wall |
| `idle` | `120` | Seconds without touch before the detail card closes; `0` never |
| `speed` | `28` | Scroll speed in pixels per second |
| `cols` | by width | Force a number of columns |
| `debug=1` | off | Exposes `window.__wall` (world container, columns, zoom helpers) for testing |

Wall zoom is clamped 1×–4× (`WALL_MAX_ZOOM` in `app.js`); the card's enlarged painting
has no zoom of its own — it's a fixed-size view, sized by `.stage` in `style.css`.

## Files

```
public/index.html         page
public/css/style.css      styles (wall theme + black/gold card)
public/js/app.js          PixiJS wall, gestures, card, enlarged-painting viewer
public/vendor/pixi.min.js PixiJS, vendored (no CDN at runtime — see below)
public/data/artworks.json generated data
scripts/build-data.mjs    data + similarity build
netlify.toml              Netlify settings
```

## Why PixiJS is vendored, not loaded from a CDN

This is an unattended kiosk display, so it shouldn't depend on a third-party CDN being
up at the moment someone walks past it. `npm install` fetches PixiJS from the npm
registry as usual; a `postinstall` script (`npm run vendor`) then copies its built
browser bundle into `public/vendor/pixi.min.js`, which is committed like any other
file and served from the same origin as the rest of the site. After editing
`package.json`'s pinned PixiJS version, run `npm install` again (or `npm run vendor`
directly) and commit the updated `public/vendor/pixi.min.js`.
