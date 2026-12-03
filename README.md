# Art Wall

A touchscreen wall of paintings from the National Gallery of Art (NGA). Columns of
paintings — film-strip-style — fill the screen and scroll vertically, alternating up
and down. Pinch, scroll or drag to zoom into the wall and pan around it. Touch a
painting to open a card with a large view of it, its artist, title, date created,
whether and where it's currently on view, credit line and NGA.gov address. The
enlarged painting can itself be pinch/scroll-zoomed and panned, to see brushwork up
close.

Up to 20 visually similar paintings surround the card, placed clockwise starting at
12 o'clock. Touch one to move to it. On a screen too narrow (or too tall and narrow)
for a ring to fit around the card without running off-screen, they appear instead as
a plain grid underneath it — see the portrait/narrow media query in `style.css`.

Static site, no framework. Data comes from the
[NGA open data program](https://github.com/NationalGalleryOfArt/opendata); images are
loaded live from NGA's IIIF image server. The wall and the card's painting viewer are
rendered with [PixiJS](https://pixijs.com) (WebGL) for smooth animation and zoom; the
card's own layout and palette (NGA blue, Newsreader/Barlow Semi Condensed) are taken
from NGA Labs' [Detail Doors](https://mcfnga.github.io/detail-doors/). Detail Doors'
own CLIP-based matching and "step through a piece into a whole other work" concept are
not part of this app — only its visual language and zoom-transition feel; this app
keeps its own color-and-composition similarity (below) and the wall-of-columns layout.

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
  painting, the card's layout (including the portrait/narrow layout), the ring of
  similar works around the card (placement, no overlap with the card, re-layout on
  resize) and its portrait/narrow fallback grid, navigating between similar works via
  both, the "On view" field, and the card's own painting zoom/pan/double-tap-to-reset,
  in headless Chrome at 1920×1080, 1600×1000, 1600×1000-with-a-landscape-aspect-card
  and 500×900, against a stand-in image server with synthetic images and synthetic
  similarity/location data. Also tested: the card with no similarity data at all
  (the state the site is in before Netlify's first successful build) — it shows "No
  similar works found" rather than breaking.
- **Not tested:** anything against NGA's real image server (`api.nga.gov`), which was
  not reachable from the environment this was built in. That covers the thumbnail
  downloads in the build script, the wall's images, and the card's painting viewer.
  Real photographs will also reveal whether `TILE_PX`/`FOCUS_PX`/`FOCUS_HI_PX` in
  `app.js` are the right resolutions to request — the synthetic test images can't tell
  you that.
- **Not tested:** the NGA.gov address pattern
  `https://www.nga.gov/collection/art-object-page.{id}.html`. Search results show NGA
  pages at this pattern, but NGA's current pages use `/artworks/{id}-{title-slug}`.
  Open a few from the app to confirm they resolve. The pattern is one line, `pageUrl`
  in `scripts/build-data.mjs`.
- **Not done:** real multi-touch pinch gestures, which only a touchscreen can produce.
  The wall and the card's painting viewer both handle true multi-pointer pinch events
  (standard Pointer Events, the same mechanism as a touchscreen), and wheel-zoom was
  tested as a stand-in, but confirm pinch itself on the actual kiosk hardware.

## Which paintings

Objects classified `Painting` in `objects.csv` that have a primary image marked
`openaccess = 1` in `published_images.csv`: 2,916 paintings when this was built
(November 2026). About 1,170 more paintings have images that NGA has not marked open
access; they are left out. `OPEN_ACCESS_ONLY=0` includes them, but check the rights
position before doing that.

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
| `MAX_ARTWORKS` | `4000` | Upper limit; a fixed random sample is taken if more match |
| `CLASSIFICATIONS` | `Painting` | Comma separated, e.g. `Painting,Drawing` |
| `OPEN_ACCESS_ONLY` | `1` | `0` also includes images not marked open access |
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

Wall zoom is clamped 1×–4×; the card's painting zoom is clamped 1×–8× and swaps in a
higher-resolution image past 1.8× (`WALL_MAX_ZOOM`, `PAINT_MAX_ZOOM`, `HI_ZOOM_AT` in
`app.js`).

## Files

```
public/index.html         page
public/css/style.css      styles (wall theme + Detail-Doors-styled card)
public/js/app.js          PixiJS wall, gestures, card, painting zoom/pan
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
