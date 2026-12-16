/* Art Wall: WebGL (PixiJS) wall of NGA paintings.
 *
 * Changes in this version:
 *   1. WebGL wall zoom now goes both ways: zoom OUT to 0.5x (more film strips
 *      come into view) and IN to 4x, with eased (animated) zoom, on-screen
 *      + / - / fit controls, pinch that zooms about the fingers, pan with
 *      inertia, and sharper textures swapped in when zoomed in close.
 *   2. Opening a painting: the tapped tile flies into the card (shared-element
 *      transition) while the wall's tiles are pushed out of the way on springs,
 *      in a wave from the center; nearby tiles keep a gentle drift while open.
 *   3. The similar works around the card burst out from behind it, keep a slow
 *      floating motion, lean away from the pointer (parallax), and fly into the
 *      card when tapped.
 *
 *   4. The ring is laid out on a rectangle around the card, so no thumbnail
 *      ever sits under the card; on short screens the card shrinks to make room.
 *   5. A view toggle switches the wall between film strips and a WebGL spiral
 *      modelled on INRA's "Highlights" site: one ribbon of densely stacked cards
 *      in date order. Tapping a card flies in to it (card forward on the right,
 *      later works stacked behind, date/title/year on the left, up/down to step);
 *      "Details & similar works" opens the full card.
 *
 * URL options (same as the app, plus):
 *   ?view=helix   start in the helix view
 *   ?demo=1   force generated stand-in images (used automatically when NGA's
 *             image server can't be reached, e.g. in a sandboxed preview)
 */
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const num = (key, fallback) => {
    const v = parseFloat(params.get(key));
    return Number.isFinite(v) ? v : fallback;
  };
  const SPEED = num('speed', 28);
  const FORCE_COLS = num('cols', 0);
  const IDLE_SECONDS = num('idle', 120);
  const KIOSK = params.get('kiosk') === '1';
  const GAP = 10;
  const TILE_PX = 480;
  const HI_PX = 1000;         // sharper texture for the spiral's front card
  // Wall tiles load the smallest of these IIIF sizes that is sharp at the tile's
  // on-screen size, and step up as you zoom in. (Kept distinct from the sizes the
  // card and the spiral load, so releasing a wall texture never affects them.)
  const WALL_PX = [64, 128, 256, 512, 1024];
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const FOCUS_PX = 1400;
  const DRAG_THRESHOLD = 8;
  const MAX_SIMILAR = 20;
  const MAX_STRIPS = Math.max(2, Math.round(num('maxstrips', 75))); // film strips visible at the widest zoom
  const WALL_MAX_ZOOM = 4;
  let WALL_MIN_ZOOM = 0.5;   // set in buildWall so that MAX_STRIPS fill the screen
  const TILE_BG = 0x1d1b19;
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NARROW = matchMedia('(max-width: 860px), (orientation: portrait)');

  // Mini gallery-location maps: cropped from the National Gallery's own public
  // floorplans (nga.gov), one per level. `rooms` gives each labeled room's
  // center as a fraction of the image, read off by eye -- close enough for a
  // "you are here"-style dot, not pixel-exact. build-data.mjs resolves each
  // artwork's on-view room code (locations.csv) to [floorKey, roomLabel]; a
  // label that isn't in the room map here still shows the right floor, just
  // without a dot.
  const FLOORPLANS = {
    'west-ground': { title: 'West Building · Ground Floor', src: 'img/floorplans/west-ground.jpg', rooms: {
      G14: [.140, .194], G10: [.200, .194], G9: [.264, .194],
      G13A: [.179, .269], G12: [.2025, .269], G11A: [.235, .269], G8: [.264, .269],
      G15: [.140, .297], G7: [.264, .376], G3: [.330, .376], G2: [.390, .376], G1: [.4085, .376],
      G16: [.099, .359], G17: [.0915, .410], G18: [.1115, .410], G19: [.140, .425],
      G21: [.239, .447], G6: [.264, .455], G5: [.2875, .455], G4: [.325, .455], G22: [.170, .471],
      G36: [.1125, .568], G37: [.1415, .568], G38: [.170, .528],
      G39: [.2025, .549], G40: [.239, .549], G41: [.264, .549], G42: [.3375, .549], G43: [.4175, .549], G44: [.430, .549],
      G34: [.161, .641], G23: [.1415, .659], G33: [.175, .726], G32: [.200, .726], G31: [.2315, .726],
      G30: [.239, .641], G29: [.264, .641], G28: [.264, .726], G24: [.1415, .726],
      G25: [.1415, .807], G26: [.200, .807], G27: [.264, .807],
    } },
    'west-main': { title: 'West Building · Main Floor', src: 'img/floorplans/west-main.jpg', rooms: {
      19: [.1415, .2355], 18: [.1735, .2355], 17: [.205, .2355],
      20: [.1475, .3095], 21: [.1725, .3095], 12: [.205, .3095], 13: [.236, .3095],
      24: [.08, .4039], 23: [.111, .4039], 22: [.1725, .4039], 11: [.205, .4039], 10: [.236, .4039], 9: [.2685, .4039],
      6: [.307, .3732], 5: [.3395, .3732], 3: [.3715, .3732], 2: [.4035, .3732],
      8: [.2685, .478], 7: [.307, .478], 4: [.3715, .478], 1: [.4035, .478],
      25: [.08, .478], 26: [.0975, .4755], 27: [.12, .4755], 28: [.1475, .4755],
      103: [.1475, .5688], 105: [.2775, .5688],
      31: [.08, .6576], 29: [.1475, .6576], 45: [.2775, .6576], 46: [.307, .6576], 48: [.344, .6576], 51: [.379, .6576],
      32: [.08, .7315], 30: [.111, .7315], 33: [.08, .8077], 37: [.111, .8077], 38: [.1475, .7565],
      43: [.2475, .7315], 44: [.2775, .7315], 47: [.307, .7315], 49: [.3395, .7315], 50: [.3715, .7315],
      '50A': [.400, .748], '50B': [.400, .727], '50C': [.400, .706],
      34: [.08, .8817], 36: [.111, .8817], 39: [.1475, .8817], 42: [.2775, .8817],
      35: [.14, .9499], '35A': [.1725, .9499], 40: [.205, .9499], 41: [.236, .9499], '41A': [.2685, .9499],
      91: [.574, .4039], 92: [.574, .478], 93: [.574, .5097],
      90: [.62, .3732], 87: [.65, .3527], 88: [.65, .3925], 86: [.675, .3732],
      83: [.7275, .4039], 84: [.71, .4892], 85: [.675, .4892], 89: [.6325, .4892],
      80: [.7265, .2355], 81: [.71, .3186], 82: [.7275, .3186],
      79: [.78, .2355], 78: [.8225, .2355], 75: [.78, .3186], 76: [.8075, .3186], 77: [.8325, .3186],
      74: [.78, .3925], 73: [.8225, .3925], 72: [.8225, .478],
      135: [.71, .5688], 137: [.8425, .5688],
      52: [.586, .6576], 56: [.625, .6576], 57: [.6675, .6576], 58: [.6925, .6576],
      53: [.586, .7315], 54: [.625, .7315], 55: [.65, .7315], 59: [.72, .7395],
      61: [.71, .8077], 63: [.7425, .8077], '60A': [.775, .785], 60: [.775, .7315],
      65: [.8, .8077], 66: [.8225, .8077], 67: [.8, .7315], 62: [.725, .8817], '60B': [.775, .8817], 64: [.8225, .8817],
      68: [.85, .8077], 69: [.87, .8077], 71: [.8275, .6576], 70: [.86, .6576], '69A': [.895, .6576],
    } },
    'east-ground': { title: 'East Building · Ground Level', src: 'img/floorplans/east-ground.jpg', rooms: {
      103: [.1726, .225], 106: [.648, .473], 100: [.498, .496], 101: [.253, .409], 105: [.2722, .2365], 107: [.2071, .6228],
    } },
    'east-concourse': { title: 'East Building · Concourse', src: 'img/floorplans/east-concourse.jpg', rooms: {
      28: [.5534, .365], 29: [.5534, .365], 1: [.2727, .4015], 3: [.4387, .4136], 5: [.332, .6387], 8: [.2529, .2129],
    } },
    'east-mezzanine': { title: 'East Building · Mezzanine', src: 'img/floorplans/east-mezzanine.jpg', rooms: {
      214: [.1483, .1678], 203: [.3045, .3915], 217: [.6636, .4116],
      201: [.2576, .2349], 202: [.31, .39], 204: [.1483, .5928], 213: [.2576, .2238], 216: [.5699, .4474],
    } },
    'east-upper': { title: 'East Building · Upper Level', src: 'img/floorplans/east-upper.jpg', rooms: {
      406: [.2123, .2021], 407: [.4403, .366], 404: [.1572, .5254], 405: [.2516, .4677], 403: [.1533, .7425],
      415: [.6997, .4815], 416: [.5503, .6063], 401: [.1258, .1097], 408: [.5739, .4215], 414: [.6289, .4215],
    } },
    'east-tower': { title: 'East Building · Tower Level', src: 'img/floorplans/east-tower.jpg', rooms: {
      606: [.1441, .1736], 608: [.1811, .2685], 616: [.377, .3125], 614: [.4694, .4051], 615: [.5913, .3993],
      501: [.0739, .7234], 502: [.1478, .6366],
    } },
  };
  // A room label not found as-is (e.g. a sub-room like "G1A" or "73B" that
  // shares one drawn space with its base room) falls back to its base number.
  function floorplanDot(floorKey, label) {
    const fp = FLOORPLANS[floorKey];
    if (!fp) return null;
    if (fp.rooms[label]) return fp.rooms[label];
    const base = String(label).replace(/[A-Z]+$/, '');
    return fp.rooms[base] || null;
  }

  const el = (id) => document.getElementById(id);
  const hint = el('hint');
  const statusEl = el('status');
  const modal = el('modal');
  const cardEl = modal.querySelector('.card');
  const stageEl = el('stage');

  let data = null;
  let items = [];
  let deck = [];
  const broken = new Set();
  let DEMO = params.get('demo') === '1';

  PIXI.Assets.setPreferences({ preferWorkers: false, preferCreateImageBitmap: false, crossOrigin: 'anonymous' });

  /* ================= data helpers ================= */

  // Works NGA hasn't marked open access ("o": 0 in the data) are only ever requested
  // at up to RESTRICTED_PX on the long side, whatever size the caller asks for.
  const RESTRICTED_PX = 880;
  const capPx = (item, px) => (item.o === 0 ? Math.min(px, RESTRICTED_PX) : px);
  const imageUrl = (item, px) => { const p = capPx(item, px); return `${data.iiifBase}${item.u}/full/!${p},${p}/0/default.jpg`; };

  // "On view" filter: when on, the wall, the spiral and the similar works only use
  // works NGA's open data lists in a public gallery (locations.csv, publicaccess=1).
  let onViewOnly = params.get('onview') === '1';
  let onViewIdx = [];
  const inPool = (i) => !onViewOnly || !!(items[i] && items[i].v);
  const pageUrl = (item) => data.pageUrl.replace('{id}', item.id);
  const altText = (item) => (item.a ? `${item.t}, ${item.a}` : item.t);

  function nextIndex() {
    for (let guard = 0; guard < items.length * 2; guard++) {
      if (!deck.length) {
        deck = onViewOnly ? onViewIdx.slice() : items.map((_, i) => i);
        for (let i = deck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [deck[i], deck[j]] = [deck[j], deck[i]];
        }
      }
      const idx = deck.pop();
      if (!broken.has(idx)) return idx;
    }
    return 0;
  }

  /* ---------- stand-in images (DEMO): painterly gradients, one per artwork ---------- */

  const phCache = new Map();
  function rng(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return () => ((s = (s ^ (s << 13)) >>> 0, s = (s ^ (s >>> 17)) >>> 0, s = (s ^ (s << 5)) >>> 0) % 100000) / 100000;
  }
  function phCanvas(idx) {
    let c = phCache.get(idx);
    if (c) return c;
    const item = items[idx];
    const aspect = item.h / item.w;
    const w = Math.max(8, Math.round(aspect > 1 ? 240 / aspect : 240)), h = Math.max(8, Math.round(w * aspect));
    c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const r = rng(idx + 7);
    const hue = Math.floor(r() * 360), hue2 = (hue + 30 + r() * 80) % 360;
    const bg = g.createLinearGradient(0, 0, w * r(), h);
    bg.addColorStop(0, `hsl(${hue} ${25 + r() * 30}% ${18 + r() * 22}%)`);
    bg.addColorStop(1, `hsl(${hue2} ${20 + r() * 30}% ${10 + r() * 20}%)`);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) {
      const x = r() * w, y = r() * h, rad = (0.2 + r() * 0.5) * Math.max(w, h);
      const rg = g.createRadialGradient(x, y, 0, x, y, rad);
      const hh = (hue + r() * 120 - 60 + 360) % 360;
      rg.addColorStop(0, `hsla(${hh} ${35 + r() * 40}% ${40 + r() * 35}% / ${0.35 + r() * 0.4})`);
      rg.addColorStop(1, `hsla(${hh} 40% 50% / 0)`);
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }
    g.strokeStyle = 'rgba(201,168,106,.55)'; g.lineWidth = 3;
    g.strokeRect(6, 6, w - 12, h - 12);
    phCache.set(idx, c);
    return c;
  }
  const phTex = new Map();
  const phUrl = new Map();
  function standInTexture(idx) {
    if (!phTex.has(idx)) phTex.set(idx, PIXI.Texture.from(phCanvas(idx)));
    return phTex.get(idx);
  }
  function standInUrl(idx) {
    if (!phUrl.has(idx)) phUrl.set(idx, phCanvas(idx).toDataURL('image/jpeg', 0.85));
    return phUrl.get(idx);
  }
  const loadTex = (idx, px) => (DEMO ? Promise.resolve(standInTexture(idx)) : PIXI.Assets.load(imageUrl(items[idx], px)));
  const imgSrc = (idx, px) => (DEMO ? standInUrl(idx) : imageUrl(items[idx], px));

  /* ---------- similar works: the committed data file carries no similarity lists,
     so the app falls back to same-artist, then nearest-date works ---------- */

  let byArtist = null, byYear = null, usedFallback = false;
  const yearOf = (it) => { const m = /(\d{4})/.exec(it.d || ''); return m ? +m[1] : null; };
  function similarFor(idx) {
    const item = items[idx];
    if (item.s && item.s.length) {
      usedFallback = false;
      return item.s.filter((i) => items[i] && !broken.has(i) && inPool(i)).slice(0, MAX_SIMILAR);
    }
    usedFallback = true;
    if (!byArtist) {
      byArtist = new Map();
      items.forEach((it, i) => { if (it.a) { if (!byArtist.has(it.a)) byArtist.set(it.a, []); byArtist.get(it.a).push(i); } });
      byYear = items.map((it, i) => [yearOf(it), i]).filter((p) => p[0] != null).sort((a, b) => a[0] - b[0]);
    }
    const out = [];
    const add = (i) => { if (i !== idx && !broken.has(i) && inPool(i) && !out.includes(i)) out.push(i); };
    (byArtist.get(item.a) || []).slice(0, 8).forEach(add);
    const y = yearOf(item);
    if (y != null) {
      let lo = 0, hi = byYear.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (byYear[m][0] < y) lo = m + 1; else hi = m; }
      for (let k = 0; out.length < MAX_SIMILAR && k < 200; k++) {
        const a = byYear[lo + k], b = byYear[lo - k - 1];
        if (a) add(a[1]);
        if (b && out.length < MAX_SIMILAR) add(b[1]);
      }
    }
    for (let g = 0; out.length < MAX_SIMILAR && g < 200; g++) add(nextIndex());
    return out.slice(0, MAX_SIMILAR);
  }

  /* ================= wall: PixiJS wall of film-strip columns ================= */

  const wallApp = new PIXI.Application({
    resizeTo: window,
    backgroundColor: 0x0e0d0c,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  });
  el('wallHost').appendChild(wallApp.view);

  const world = new PIXI.Container();
  // wallLayer holds the film-strip world so the two views can cross-fade
  const wallLayer = new PIXI.Container();
  wallApp.stage.addChild(wallLayer);
  wallLayer.addChild(world);
  wallApp.stage.eventMode = 'static';
  wallApp.stage.hitArea = wallApp.screen;

  let columns = [];
  let wallPaused = false;
  // World-space area the wall covers: the screen, grown so that at the minimum
  // zoom the whole screen is still filled with film strips.
  let ext = { x0: 0, x1: 0, y0: 0, y1: 0 };

  function columnCount() {
    if (FORCE_COLS >= 1) return Math.round(FORCE_COLS);
    return Math.max(2, Math.min(12, Math.round(window.innerWidth / 250)));
  }

  function buildWall() {
    for (const col of columns) clearColumn(col);
    world.removeChildren().forEach((c) => c.destroy({ children: true }));
    const n = columnCount();
    const W = window.innerWidth, H = window.innerHeight;
    const colW = (W - GAP * (n - 1)) / n;
    const pitch = colW + GAP;
    // Columns for MAX_STRIPS strips, centered on the screen; zooming all the way
    // out shows exactly that many. Tiles are only made for columns on screen.
    const total = Math.max(n, MAX_STRIPS);
    const left = Math.floor((total - n) / 2);
    WALL_MIN_ZOOM = Math.min(1, W / (total * pitch - GAP));
    const padY = (H / WALL_MIN_ZOOM - H) / 2;
    ext = { x0: -left * pitch, x1: (n + total - n - left) * pitch - GAP, y0: -padY, y1: H + padY };
    columns = [];
    for (let i = -left; i < n + (total - n - left); i++) {
      const root = new PIXI.Container();
      root.x = i * pitch;
      const bg = new PIXI.Graphics();
      bg.beginFill(0x000000, 0.001).drawRect(0, ext.y0 - H, colW, ext.y1 - ext.y0 + 2 * H).endFill();
      bg.eventMode = 'static';
      root.addChild(bg);
      const track = new PIXI.Container();
      root.addChild(track);
      world.addChild(root);
      const col = {
        root, track, bg, colW, x: root.x,
        tiles: [],
        offset: 0,
        dir: i % 2 === 0 ? -1 : 1,
        speed: SPEED * (0.85 + 0.3 * Math.random()),
        v: 0,
        dragging: false,
      };
      col.v = col.dir * col.speed;
      bg.col = col;
      columns.push(col);
    }
    const vis = visibleWorld();
    for (const col of columns) fill(col, vis);
    updateZoomUI();
  }

  // the part of the wall's world on screen right now
  function visibleWorld() {
    const s = world.scale.x, W = window.innerWidth, H = window.innerHeight;
    return { x0: -world.position.x / s, x1: (W - world.position.x) / s, y0: -world.position.y / s, y1: (H - world.position.y) / s };
  }

  function makeTile(col, idx) {
    const item = items[idx];
    // Width is the column width; height follows the painting. Only extremely tall
    // works (over 3x the column width) are capped, and they get narrower instead
    // of being squashed.
    const aspect = item.h / item.w;
    const MAX_H = col.colW * 3;
    let h = col.colW * aspect, w = col.colW;
    if (h > MAX_H) { h = MAX_H; w = h / aspect; }
    h = Math.round(h);
    const sprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    sprite.anchor.set(0.5);
    sprite.tint = TILE_BG;
    sprite.eventMode = 'static';
    sprite.cursor = 'pointer';
    sprite.cullable = true;
    const t = {
      sprite, idx, top: 0, h, w, col,
      state: 0,                 // 0 nothing loaded, 1 loading, 2 loaded (texPx wide), 3 loading a sharper one
      texPx: 0, failPx: 0, url: null,
      px: 0, py: 0, vx: 0, vy: 0, sc: 1, vs: 0, // push spring (screen px) and scale spring
      alpha: 1, hidden: false,
      phase: Math.random() * Math.PI * 2,
    };
    sprite.col = col;
    sprite.tileRef = t;
    col.track.addChild(sprite);
    return t;
  }

  // Wall textures are counted per URL and released when no tile shows them, so a
  // long-running kiosk that zooms far out doesn't keep thousands of images.
  const texRefs = new Map();
  function retainTex(url) { texRefs.set(url, (texRefs.get(url) || 0) + 1); }
  function releaseTex(url) {
    if (!url) return;
    const n = (texRefs.get(url) || 0) - 1;
    if (n > 0) { texRefs.set(url, n); return; }
    texRefs.delete(url);
    PIXI.Assets.unload(url).catch(() => {});
  }
  function dropTile(t) {
    if (t === openTile) return false;
    releaseTex(t.url); t.url = null;
    t.sprite.destroy();
    return true;
  }
  function clearColumn(col) {
    col.tiles = col.tiles.filter((t) => !dropTile(t));
  }

  // nextState 2: first load (fades in); 4: a sharper texture for a loaded tile
  function loadTile(t, px, nextState) {
    const idx = t.idx;
    t.state = nextState - 1;
    loadTex(idx, px).then((tex) => {
      if (t.idx !== idx || t.sprite.destroyed) return;
      if (!t.helix && !DEMO) {
        const url = imageUrl(items[idx], px);
        retainTex(url); releaseTex(t.url); t.url = url;
      }
      t.sprite.texture = tex;
      t.sprite.tint = 0xffffff;
      t.settled = false;
      if (nextState === 2) t.alpha = 0;   // fade in on first load
      t.texPx = px;
      t.state = nextState === 4 && !t.helix ? 2 : nextState;  // wall tiles can step up again
    }).catch(() => {
      if (t.idx !== idx || t.sprite.destroyed) return;
      if (nextState === 4) { t.state = 2; t.failPx = px; return; }  // keep the texture it has
      broken.add(idx);
      setTimeout(() => swapTile(t), 300);
    });
  }

  function swapTile(t) {
    if (t.sprite.destroyed || broken.size >= items.length) return;
    releaseTex(t.url); t.url = null;
    t.idx = nextIndex();
    t.sprite.texture = PIXI.Texture.WHITE;
    t.sprite.tint = TILE_BG;
    t.state = 0; t.texPx = 0; t.failPx = 0; t.settled = false;
  }

  // Keep each on-screen column covered over the visible area (plus a margin);
  // columns off screen hold no tiles at all.
  function fill(col, vis) {
    const pitch = col.colW + GAP;
    if (col.x + col.colW < vis.x0 - pitch || col.x > vis.x1 + pitch) {
      if (col.tiles.length) clearColumn(col);
      return;
    }
    const margin = 160 + 0.15 * (vis.y1 - vis.y0);
    const top = vis.y0 - margin, bottom = vis.y1 + margin;
    const tiles = col.tiles;
    if (!tiles.length) {
      const t = makeTile(col, nextIndex());
      t.top = top - col.offset - margin * Math.random();
      tiles.push(t);
    }
    while (tiles[tiles.length - 1].top + tiles[tiles.length - 1].h + col.offset < bottom) {
      const last = tiles[tiles.length - 1];
      const t = makeTile(col, nextIndex());
      t.top = last.top + last.h + GAP;
      tiles.push(t);
    }
    while (tiles[0].top + col.offset > top) {
      const first = tiles[0];
      const t = makeTile(col, nextIndex());
      t.top = first.top - GAP - t.h;
      tiles.unshift(t);
    }
    while (tiles.length > 1 && tiles[0].top + tiles[0].h + col.offset < top - margin) {
      if (!dropTile(tiles[0])) break;
      tiles.shift();
    }
    while (tiles.length > 1 && tiles[tiles.length - 1].top + col.offset > bottom + margin) {
      if (!dropTile(tiles[tiles.length - 1])) break;
      tiles.pop();
    }
    if (Math.abs(col.offset) > 50000) {
      for (const t of tiles) t.top += col.offset;
      col.offset = 0;
    }
  }

  // screen-space rectangle of a tile's resting (un-pushed) position
  function tileRect(t) {
    const s = world.scale.x;
    const x = world.position.x + s * (t.col.x + (t.col.colW - t.w) / 2);
    const y = world.position.y + s * (t.col.offset + t.top);
    return { x, y, w: s * t.w, h: s * t.h };
  }

  function rectOf(t) {
    if (!t.helix) return tileRect(t);
    const b = t.sprite.getBounds();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }

  /* ---------- the push: wall tiles spring out of the way of the open card ---------- */

  // zone = half-extents (screen px) of the area kept clear around the screen
  // center: the card plus the ring of similar works around it.
  const push = { on: false, t0: 0, cx: 0, cy: 0, hw: 0, hh: 0 };
  const K = 170, C = 15;      // spring stiffness / damping (slightly bouncy)

  function pushTargetFor(t, r, now) {
    const sx = r.x + r.w / 2, sy = r.y + r.h / 2;
    const dx = sx - push.cx, dy = sy - push.cy;
    const d = Math.hypot(dx, dy) || 1;
    const elapsed = now - push.t0;
    const pushed = push.on ? elapsed >= d * 0.45 : elapsed < d * 0.18;
    if (!pushed) return null;
    const ux = dx / d, uy = dy / d;
    const tw = r.w / 2 * 0.8, th = r.h / 2 * 0.8;
    const need = Math.min(
      Math.abs(ux) > 1e-4 ? (push.hw + tw) / Math.abs(ux) : Infinity,
      Math.abs(uy) > 1e-4 ? (push.hh + th) / Math.abs(uy) : Infinity,
    );
    let amt, sc;
    if (d < need) { amt = need - d + 14; sc = 0.8; }
    else { const f = Math.exp(-(d - need) / 220); amt = 80 * f; sc = 1 - 0.12 * f; }
    // a slow drift keeps the displaced tiles alive while the card is open
    const wob = push.on ? Math.min(1, (elapsed - d * 0.45) / 900) : 0;
    const wx = Math.cos(now * 0.0011 + t.phase) * 4 * wob;
    const wy = Math.sin(now * 0.0014 + t.phase) * 5 * wob;
    return [ux * amt + wx, uy * amt + wy, sc];
  }

  // Size a sprite to show its texture uncropped and undistorted inside a w x h box.
  // (The slot comes from the catalogue's dimensions; the image itself may differ
  // by a few pixels, so the image's own proportions win.)
  function fitTexture(sp, w, h, loaded) {
    const o = sp.texture && sp.texture.orig;
    if (!loaded || !o || !o.width || !o.height) return [w, h];
    const ta = o.height / o.width;
    return ta > h / w ? [h / ta, h] : [w, w * ta];
  }

  // A tile at rest (no push, no fade, nothing new to show) doesn't need updating:
  // its sprite already sits in its slot. Skipping those keeps a zoomed-out wall of
  // thousands of tiles cheap. Anything that changes a tile clears t.settled.
  function stepTile(t, dt, now, s, pushLive) {
    if (t.settled && !pushLive) return;
    const r = tileRect(t);
    const tgt = pushLive ? pushTargetFor(t, r, now) : null;
    const tx = tgt ? tgt[0] : 0, ty = tgt ? tgt[1] : 0, ts = tgt ? tgt[2] : 1;
    if (RM) { t.px = tx; t.py = ty; t.sc = ts; }
    else if (tx || ty || t.px || t.py || t.vx || t.vy || ts !== 1 || t.sc !== 1) {
      const steps = Math.ceil(dt / (1 / 120));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        t.vx += (K * (tx - t.px) - C * t.vx) * h; t.px += t.vx * h;
        t.vy += (K * (ty - t.py) - C * t.vy) * h; t.py += t.vy * h;
        t.vs += (K * (ts - t.sc) - C * t.vs) * h; t.sc += t.vs * h;
      }
      if (!tgt && Math.abs(t.px) < 0.05 && Math.abs(t.py) < 0.05 && Math.abs(t.vx) < 0.05 && Math.abs(t.vy) < 0.05 && Math.abs(t.sc - 1) < 0.001 && Math.abs(t.vs) < 0.001) {
        t.px = t.py = t.vx = t.vy = t.vs = 0; t.sc = 1;
      }
    }
    const sp = t.sprite;
    sp.x = t.col.colW / 2 + t.px / s;
    sp.y = t.top + t.h / 2 + t.py / s;
    const [fw, fh] = fitTexture(sp, t.w, t.h, t.state >= 2);
    sp.width = fw * t.sc;
    sp.height = fh * t.sc;
    const aTarget = t.hidden ? 0 : 1;
    t.alpha += (aTarget - t.alpha) * (t.hidden ? 1 : Math.min(1, dt * 6));
    if (Math.abs(aTarget - t.alpha) < 0.003) t.alpha = aTarget;
    sp.alpha = t.alpha;
    t.settled = !pushLive && t.alpha === aTarget && t.px === 0 && t.py === 0 && t.sc === 1 && t.vx === 0 && t.vy === 0 && t.vs === 0;
  }

  /* ---------- zoom: eased toward a goal; pinch is direct ---------- */

  let zoomGoal = null;  // { s, ax, ay } (zoom about a screen point) or { s, x, y } (to a transform)
  let panV = null;      // pan inertia when zoomed in

  const clampWallZoom = (s) => Math.max(WALL_MIN_ZOOM, Math.min(WALL_MAX_ZOOM, s));

  function clampWallPosition() {
    const s = world.scale.x, W = window.innerWidth, H = window.innerHeight;
    let minX = W - ext.x1 * s, maxX = -ext.x0 * s;
    let minY = H - ext.y1 * s, maxY = -ext.y0 * s;
    if (minX > maxX) minX = maxX = (minX + maxX) / 2;
    if (minY > maxY) minY = maxY = (minY + maxY) / 2;
    world.position.x = Math.max(minX, Math.min(maxX, world.position.x));
    world.position.y = Math.max(minY, Math.min(maxY, world.position.y));
  }

  function applyZoomAt(ns, sx, sy) {
    const s = world.scale.x;
    const wx = (sx - world.position.x) / s, wy = (sy - world.position.y) / s;
    world.scale.set(ns);
    world.position.set(sx - wx * ns, sy - wy * ns);
    clampWallPosition();
    updateZoomUI();
  }

  function zoomWallAt(ns, sx, sy) {
    ns = clampWallZoom(ns);
    panV = null;
    if (RM) { applyZoomAt(ns, sx, sy); zoomGoal = null; return; }
    zoomGoal = { s: ns, ax: sx, ay: sy };
  }

  function resetWallZoom(animate = true) {
    panV = null;
    if (!animate || RM) { world.scale.set(1); world.position.set(0, 0); zoomGoal = null; updateZoomUI(); return; }
    zoomGoal = { s: 1, x: 0, y: 0 };
  }

  const zoomedIn = () => world.scale.x > 1.02;
  const HX_MIN_ZOOM = 0.6, HX_MAX_ZOOM = 2.2;
  function curZoom() {
    if (mode === 'helix') return HX.zoomGoal != null ? HX.zoomGoal : HX.zoom;
    return zoomGoal ? zoomGoal.s : world.scale.x;
  }
  function updateZoomUI() {
    const s = curZoom();
    const lo = mode === 'helix' ? HX_MIN_ZOOM : WALL_MIN_ZOOM, hi = mode === 'helix' ? HX_MAX_ZOOM : WALL_MAX_ZOOM;
    el('z-out').disabled = s <= lo + 1e-3;
    el('z-in').disabled = s >= hi - 1e-3;
  }
  const center = () => [window.innerWidth / 2, window.innerHeight / 2];
  function zoomBy(f) {
    hideHint();
    if (mode === 'helix') HX.zoomGoal = Math.max(HX_MIN_ZOOM, Math.min(HX_MAX_ZOOM, curZoom() * f));
    else zoomWallAt(curZoom() * f, ...center());
    updateZoomUI();
  }
  function zoomReset() {
    if (mode === 'helix') HX.zoomGoal = 1; else resetWallZoom();
    updateZoomUI();
  }
  el('z-in').addEventListener('click', () => zoomBy(1.5));
  el('z-out').addEventListener('click', () => zoomBy(1 / 1.5));

  /* ---------- frame loop ---------- */

  let frame = 0;
  let wallFade = 1;   // eased world opacity, used when the On view filter swaps the wall
  wallApp.ticker.add(() => {
    if (!columns.length || !wallLayer.visible) return;
    world.alpha += (wallFade - world.alpha) * Math.min(1, (wallApp.ticker.deltaMS / 1000) * 9);
    const dt = Math.min(0.05, wallApp.ticker.deltaMS / 1000);
    const now = performance.now();
    frame++;

    if (zoomGoal) {
      const s = world.scale.x, k = 1 - Math.exp(-dt * 11);
      let ns = Math.exp(Math.log(s) + (Math.log(zoomGoal.s) - Math.log(s)) * k);
      const done = Math.abs(ns - zoomGoal.s) / zoomGoal.s < 0.002;
      if (done) ns = zoomGoal.s;
      if (zoomGoal.ax != null) applyZoomAt(ns, zoomGoal.ax, zoomGoal.ay);
      else {
        world.scale.set(ns);
        world.position.x += (zoomGoal.x - world.position.x) * (done ? 1 : k);
        world.position.y += (zoomGoal.y - world.position.y) * (done ? 1 : k);
        clampWallPosition();
      }
      if (done) zoomGoal = null;
      updateZoomUI();
    }
    if (panV) {
      world.position.x += panV.x * dt; world.position.y += panV.y * dt;
      clampWallPosition();
      const f = Math.exp(-dt * 4); panV.x *= f; panV.y *= f;
      if (Math.hypot(panV.x, panV.y) < 8) panV = null;
    }

    const s = world.scale.x;
    const vis = visibleWorld();
    const pushLive = push.on || now - push.t0 < 2500;
    for (const col of columns) {
      if (!col.dragging) {
        const target = wallPaused ? 0 : col.dir * col.speed;
        col.v += (target - col.v) * (1 - Math.exp(-dt * (wallPaused ? 5 : 1.6)));
        col.offset += col.v * dt;
        col.track.y = col.offset;
      }
      fill(col, vis);
      for (const t of col.tiles) stepTile(t, dt, now, s, pushLive);
    }

    // load textures lazily for tiles near the screen, sized to how big they are
    // on screen, nearest the middle of the screen first; step up to sharper ones
    // as tiles grow
    if (frame % 6 === 0) {
      const W = window.innerWidth, H = window.innerHeight, cx = W / 2, cy = H / 2;
      const budget = DEMO ? 400 : s < 0.4 ? 90 : 24;
      const wantPx = (w) => WALL_PX.find((p) => p >= w * DPR * 1.1) || WALL_PX[WALL_PX.length - 1];
      const jobs = [];
      for (const col of columns) {
        for (const t of col.tiles) {
          if (t.state !== 0 && t.state !== 2) continue;
          const r = tileRect(t);
          if (r.x + r.w < -300 || r.x > W + 300 || r.y + r.h < -300 || r.y > H + 300) continue;
          const want = DEMO ? TILE_PX : (items[t.idx].o === 0 ? Math.min(864, wantPx(r.w)) : wantPx(r.w));
          const onScreen = r.x + r.w > 0 && r.x < W && r.y + r.h > 0 && r.y < H;
          if (t.state === 0 || (!DEMO && want > t.texPx && want !== t.failPx && onScreen)) {
            const dx = r.x + r.w / 2 - cx, dy = r.y + r.h / 2 - cy;
            // first loads before sharper ones, then by distance from the center
            jobs.push([(t.state === 0 ? 0 : 1e9) + dx * dx + dy * dy, t, want]);
          }
        }
      }
      if (jobs.length > budget) jobs.sort((a, b) => a[0] - b[0]);
      for (let n = 0; n < Math.min(budget, jobs.length); n++) {
        const [, t, want] = jobs[n];
        loadTile(t, want, t.state === 0 ? 2 : 4);
      }
    }
  });

  /* ---------- gestures (both views) ---------- */

  const pointers = new Map();
  let pinch = null;
  let drag = null;

  wallApp.stage.on('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.global.x, y: e.global.y });
    hideHint();
    zoomGoal = null; panV = null; HX.zoomGoal = null;
    if (pointers.size === 2) {
      if (drag && drag.col) drag.col.dragging = false;
      drag = null; HX.drag = false;
      const [a, b] = [...pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startScale: world.scale.x,
        startZoom: HX.zoom,
        wx: (mid.x - world.position.x) / world.scale.x,
        wy: (mid.y - world.position.y) / world.scale.x,
      };
    } else if (pointers.size === 1 && !pinch) {
      const target = e.target;
      const helix = mode === 'helix';
      const tile = helix ? hxPick(e.global.x, e.global.y)
        : (target && target.tileRef && !target.tileRef.helix ? target.tileRef : null);
      drag = {
        id: e.pointerId, startX: e.global.x, startY: e.global.y,
        lastX: e.global.x, lastY: e.global.y, lastT: e.timeStamp,
        moved: false, vx: 0, vy: 0, helix,
        col: helix ? null : target && target.col,
        tile,
      };
    }
  });

  wallApp.stage.on('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.global.x, y: e.global.y });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      if (mode === 'helix') {
        if (HX.focus != null) return;
        HX.zoom = Math.max(HX_MIN_ZOOM, Math.min(HX_MAX_ZOOM, pinch.startZoom * (dist / pinch.startDist)));
      } else {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ns = clampWallZoom(pinch.startScale * (dist / pinch.startDist));
        world.scale.set(ns);
        world.position.set(mid.x - pinch.wx * ns, mid.y - pinch.wy * ns);
        clampWallPosition();
      }
      updateZoomUI();
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.global.x - drag.lastX, dy = e.global.y - drag.lastY;
    const dtp = Math.max(1, e.timeStamp - drag.lastT) / 1000;
    if (!drag.moved && Math.hypot(e.global.x - drag.startX, e.global.y - drag.startY) > DRAG_THRESHOLD) {
      drag.moved = true;
      if (drag.helix) HX.drag = true;
      else if (drag.col && !zoomedIn()) drag.col.dragging = true;
    }
    if (drag.moved) {
      if (drag.helix) {
        if (HX.focus == null) {
          HX.s -= dy / hxDims().P;
          HX.spin += dx * 0.004;
        }
      } else if (zoomedIn()) {
        world.position.x += dx; world.position.y += dy;
        clampWallPosition();
      } else if (drag.col) {
        drag.col.offset += dy / world.scale.x;
        drag.col.track.y = drag.col.offset;
        fill(drag.col, visibleWorld());
      }
      drag.vx = 0.7 * (dx / dtp) + 0.3 * drag.vx;
      drag.vy = 0.7 * (dy / dtp) + 0.3 * drag.vy;
    }
    drag.lastX = e.global.x; drag.lastY = e.global.y; drag.lastT = e.timeStamp;
  });

  let lastTap = 0;
  let wheelAcc = 0, wheelT = 0;
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pinch && pointers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      const d = drag; drag = null;
      if (d.col) d.col.dragging = false;
      if (d.helix) HX.drag = false;
      if (d.moved) {
        const stale = e.timeStamp - d.lastT > 80;
        if (d.helix && HX.focus != null) {
          const tx = d.lastX - d.startX, ty = d.lastY - d.startY;
          if (Math.abs(ty) > 40 || Math.abs(tx) > 40) stepFocus((Math.abs(ty) > Math.abs(tx) ? -ty : -tx) > 0 ? 1 : -1);
        } else if (d.helix) {
          HX.vs = stale ? 0 : Math.max(-240, Math.min(240, -d.vy / hxDims().P));
          HX.vspin = stale ? 0 : Math.max(-4, Math.min(4, d.vx * 0.004));
        } else if (zoomedIn()) { if (!stale && !RM) panV = { x: d.vx, y: d.vy }; }
        else if (d.col) d.col.v = stale ? 0 : Math.max(-4000, Math.min(4000, d.vy / world.scale.x));
      } else if (d.helix) {
        if (HX.focus == null) { if (d.tile) enterFocus(d.tile); }
        else if (d.tile && d.tile.j === HX.focus) openModal(d.tile);
        else if (d.tile && d.tile.j > HX.focus - 2 && d.tile.j < HX.focus + 18) { HX.focus = d.tile.j; focusText(d.tile.j); upgradeFocus(); }
      } else if (d.tile && d.tile.state >= 2) {
        openModal(d.tile);
      } else if (!d.tile) {
        const now = e.timeStamp;
        if (now - lastTap < 350) zoomReset();
        lastTap = now;
      }
    }
  }
  wallApp.stage.on('pointerup', endPointer);
  wallApp.stage.on('pointerupoutside', endPointer);

  wallApp.view.addEventListener('wheel', (e) => {
    e.preventDefault();
    hideHint();
    if (mode === 'helix' && HX.focus != null) {
      wheelAcc += e.deltaY + e.deltaX;
      const now = performance.now();
      if (Math.abs(wheelAcc) > 60 && now - wheelT > 260) { stepFocus(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; wheelT = now; }
      return;
    }
    if (mode === 'helix') {
      if (e.ctrlKey) { HX.zoomGoal = Math.max(HX_MIN_ZOOM, Math.min(HX_MAX_ZOOM, curZoom() * Math.exp(-e.deltaY * 0.01))); }
      else { HX.s += e.deltaY / hxDims().P * 0.5; HX.spin -= e.deltaX * 0.004; }
      updateZoomUI();
      return;
    }
    const rect = wallApp.view.getBoundingClientRect();
    const factor = Math.exp(-e.deltaY * 0.0022);
    zoomWallAt(curZoom() * factor, e.clientX - rect.left, e.clientY - rect.top);
    updateZoomUI();
  }, { passive: false });

  /* ================= helix view (after INRA "Highlights"): one ribbon of densely
     stacked cards winding up a vertical spiral, in date order. Each card stands
     radially, so it is seen edge-on at the front and broadside at the sides.
     Tapping a card flies the camera in: the card comes forward on the right with
     the next works stacked behind it, its date, title and year on the left. ====== */

  const helixLayer = new PIXI.Container();
  helixLayer.sortableChildren = true;
  helixLayer.visible = false;
  helixLayer.alpha = 0;
  wallApp.stage.addChild(helixLayer);
  const helixLines = new PIXI.Graphics();
  helixLines.zIndex = -1e7;
  helixLayer.addChild(helixLines);

  // soft gold glow behind the spiral, and slow gold dust
  function softDot(size, stops) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => rg.addColorStop(o, col));
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
    return PIXI.Texture.from(c);
  }
  const glow = new PIXI.Sprite(softDot(256, [[0, 'rgba(201,168,106,0.35)'], [0.5, 'rgba(201,168,106,0.08)'], [1, 'rgba(201,168,106,0)']]));
  glow.anchor.set(0.5); glow.zIndex = -1e8;
  helixLayer.addChild(glow);
  const dustTex = softDot(32, [[0, 'rgba(255,214,140,0.9)'], [0.4, 'rgba(255,200,110,0.25)'], [1, 'rgba(255,200,110,0)']]);
  const dust = Array.from({ length: 70 }, () => {
    const sp = new PIXI.Sprite(dustTex);
    sp.anchor.set(0.5);
    sp.zIndex = -9e6;
    helixLayer.addChild(sp);
    return { sp, x: Math.random(), y: Math.random(), r: 0.2 + Math.random() * 0.9, v: 0.004 + Math.random() * 0.012, ph: Math.random() * 6.28 };
  });

  const HX = {
    s: 0,              // scroll position along the ribbon, in cards
    spin: 0,           // extra rotation about the vertical axis (radians)
    vs: 0, vspin: 0,
    zoom: 1, zoomGoal: null,
    open: 0,           // 0..1: dims the scene while the full card (modal) is open
    drag: false,
    cards: new Map(),  // slot j -> card
    focus: null,       // slot the fly-in view is centered on (integer target)
    fpos: 0,           // eased slot position of the fly-in view
    fv: 0,             // 0 spiral .. 1 fly-in view
  };
  const PER_TURN = 64;                  // cards per full turn
  const HX_STEP = (Math.PI * 2) / PER_TURN;
  const HX_SPEED = 3.2;                 // auto-advance, cards per second
  const TILT = 0.26;                    // camera looks down on the spiral a little
  const HX_PX = 320;                    // IIIF size for spiral cards
  let mode = 'wall', modeV = 0;         // modeV eases 0 (film strips) -> 1 (helix)

  // slots run through the collection in date order (undated works at the end)
  let hxOrder = null;
  function slotItem(j) {
    if (!hxOrder) {
      const dated = items.map((it, i) => [yearOf(it), i]).filter((p) => p[0] != null && inPool(p[1])).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
      const undated = items.map((_, i) => i).filter((i) => yearOf(items[i]) == null && inPool(i));
      hxOrder = dated.concat(undated).filter((i) => !broken.has(i));
      HX.s = Math.floor(hxOrder.length * 0.35); // open somewhere in the middle of the collection
    }
    const n = hxOrder.length;
    return hxOrder[((j % n) + n) % n];
  }

  function hxDims() {
    const W = window.innerWidth, H = window.innerHeight, z = HX.zoom;
    const R = Math.min(W * 0.27, H * 0.5, 520) * z;
    const turnH = H * 0.36 * z;          // vertical rise per turn
    return { W, H, R, P: turnH / PER_TURN, ch: turnH * 0.34, f: 1600 };
  }

  function hxCard(j) {
    let t = HX.cards.get(j);
    if (t) return t;
    const sprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    sprite.anchor.set(0.5);
    sprite.tint = TILE_BG;
    sprite.eventMode = 'none';            // picked by nearest-center instead (edge-on cards are thin)
    t = { sprite, j, idx: slotItem(j), state: 0, hidden: false, alpha: 0, helix: true, x: 0, y: 0 };
    sprite.tileRef = t;
    helixLayer.addChild(sprite);
    HX.cards.set(j, t);
    return t;
  }

  // spiral placement of slot j (u may be fractional for the ribbon edges)
  function hxPos(u, d, R, twirl) {
    const th = u * HX_STEP + HX.spin + twirl;
    const c = Math.cos(th), sn = Math.sin(th);
    const z = R * c;
    const p = d.f / (d.f - z);
    return { x: d.W / 2 + R * sn * p, y: d.H / 2 + ((u - HX.s) * d.P + c * R * TILT) * p, z, p, c, sn };
  }

  // fly-in ("deck") placement, relative to the focused slot; o = j - fpos
  function deckPos(o, aspect, d) {
    const Hf = Math.min(d.H * 0.64, d.W * 0.36 * aspect);
    const Wf = Hf / aspect;
    const cx = d.W * 0.69, cy = d.H * 0.5;
    if (o < 0) {                          // passed: rushes past the viewer, to the right
      const k = Math.min(1, -o);
      return { x: cx + k * d.W * 0.45, y: cy + k * 40, w: Wf * (1 + k * 0.6), h: Hf * (1 + k * 0.6), a: Math.max(0, 1 - k * 1.2), z: 1e6 - o };
    }
    const k = Math.min(1, o), p = 1 / (1 + 0.09 * o);
    const xs = cx - (Wf * 0.52 + 26 + (Math.max(o, 1) - 1) * 34) * p;
    return {
      x: cx + (xs - cx) * k,
      y: cy - o * 5 * p,
      w: Wf * p * (1 + (0.16 - 1) * k),   // later works stand as narrow slices behind
      h: Hf * p * (1 + (0.9 - 1) * k),
      a: Math.max(0, 1 - o / 16) * (o < 1 ? 1 : 0.7),
      z: 1e6 - o,
    };
  }

  const gray = (v) => { const g = Math.max(0, Math.min(255, Math.round(v * 255))); return (g << 16) | (g << 8) | g; };
  // back of the spiral sinks toward a warm brown, the front is true color
  const warm = (v) => {
    v = Math.max(0, Math.min(1, v));
    const r = Math.round(70 + 185 * v), g = Math.round(56 + 199 * v), b = Math.round(34 + 221 * v);
    return (r << 16) | (g << 8) | b;
  };
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  function hxStep(dt, now) {
    const k = 1 - Math.exp(-dt * 9);
    if (HX.zoomGoal != null) {
      HX.zoom = Math.exp(Math.log(HX.zoom) + (Math.log(HX.zoomGoal) - Math.log(HX.zoom)) * k);
      if (Math.abs(HX.zoom - HX.zoomGoal) / HX.zoomGoal < 0.002) { HX.zoom = HX.zoomGoal; HX.zoomGoal = null; }
      updateZoomUI();
    }
    const still = wallPaused || HX.focus != null;
    if (!HX.drag) {
      const target = still ? 0 : HX_SPEED;
      HX.vs += (target - HX.vs) * (1 - Math.exp(-dt * (still ? 5 : 1.2)));
      HX.s += HX.vs * dt;
      HX.vspin *= Math.exp(-dt * 1.8);
      HX.spin += HX.vspin * dt;
    }
    const openTarget = push.on && mode === 'helix' ? 1 : 0;
    HX.open = RM ? openTarget : HX.open + (openTarget - HX.open) * (1 - Math.exp(-dt * 5));
    const fTarget = HX.focus != null ? 1 : 0;
    HX.fv = RM ? fTarget : HX.fv + (fTarget - HX.fv) * (1 - Math.exp(-dt * 3.2));
    if (Math.abs(HX.fv - fTarget) < 0.002) HX.fv = fTarget;
    if (HX.focus != null) HX.fpos = RM ? HX.focus : HX.fpos + (HX.focus - HX.fpos) * (1 - Math.exp(-dt * 6));

    const d = hxDims();
    const twirl = (1 - modeV) * 3.4;
    const R = d.R * (0.3 + 0.7 * modeV);
    const span = (d.H / 2 + R * TILT + d.ch) / d.P + 8;
    const j0 = Math.floor(HX.s - span), j1 = Math.ceil(HX.s + span);
    const deck0 = HX.fv > 0 ? Math.floor(HX.fpos) - 2 : 0, deck1 = HX.fv > 0 ? Math.ceil(HX.fpos) + 17 : -1;
    const keep = (j) => (j >= j0 && j <= j1) || (j >= deck0 && j <= deck1);

    for (const [j, t] of HX.cards) {
      if (!keep(j) && t !== openTile) { t.sprite.destroy(); HX.cards.delete(j); }
    }

    const dim = 1 - 0.55 * HX.open;
    const spiralA = 1 - HX.fv;

    // atmosphere
    glow.position.set(d.W / 2, d.H / 2);
    glow.width = R * 3.4; glow.height = d.H * 1.3;
    glow.alpha = 0.9 * spiralA + 0.25;
    for (const m of dust) {
      m.y -= m.v * dt; if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
      m.sp.position.set((m.x + Math.sin(now * 0.0003 + m.ph) * 0.01) * d.W, m.y * d.H);
      m.sp.scale.set(m.r * 0.5);
      m.sp.alpha = (0.25 + 0.35 * Math.sin(now * 0.001 + m.ph) ** 2) * dim;
    }

    // ribbon edges: two faint gold lines along the top and bottom of the cards
    helixLines.clear();
    if (spiralA > 0.01) {
      for (const side of [-1, 1]) {
        let prev = null;
        for (let u = j0; u <= j1; u += 2) {
          const q = hxPos(u, d, R, twirl);
          const pt = { x: q.x, y: q.y + side * d.ch * 0.5 * q.p, c: q.c };
          if (prev) {
            helixLines.lineStyle(1.2 * q.p, 0xc9a86a, (0.05 + 0.25 * (q.c + 1) / 2) * spiralA * dim);
            helixLines.moveTo(prev.x, prev.y).lineTo(pt.x, pt.y);
          }
          prev = pt;
        }
      }
    }

    const visit = (j) => {
      const t = hxCard(j), sp = t.sprite;
      if (t.state === 0) loadTile(t, HX_PX, 2);
      const item = items[t.idx];
      const aspect = item.h / item.w;
      // spiral pose: the card's face lies along the radius, so its on-screen
      // width follows |sin| of its angle (edge-on in front, broadside at the sides)
      const q = hxPos(j, d, R, twirl);
      // card box is d.ch tall and up to 1.8 x d.ch deep; the painting fits inside it
      const depth = Math.min(1.8 * d.ch, d.ch / aspect);
      const cardH = depth * aspect;
      let x = q.x, y = q.y;
      let w = Math.max(1.5 * q.p, depth * Math.abs(q.sn) * q.p), h = cardH * q.p;
      let a = spiralA * (j >= j0 && j <= j1 ? 1 : 0);
      let z = q.z;
      let light = (0.3 + 0.7 * (q.c + 1) / 2) * dim;
      // fly-in pose, blended per card with a slight stagger
      if (HX.fv > 0 && j >= deck0 && j <= deck1) {
        const o = j - HX.fpos;
        const dp = deckPos(o, aspect, d);
        const f = ease(HX.fv * 1.35 - Math.min(Math.abs(o), 12) * 0.025);
        x += (dp.x - x) * f; y += (dp.y - y) * f; w += (dp.w - w) * f; h += (dp.h - h) * f;
        a = a * (1 - f) + dp.a * f;
        z = z * (1 - f) + dp.z * f;
        light = light * (1 - f) + (o > 0.5 ? 0.62 : 1) * dim * f;
      }
      sp.position.set(x, y);
      sp.width = w; sp.height = h;
      sp.zIndex = z;
      sp.tint = t.state >= 2 ? (HX.fv > 0.5 ? gray(light) : warm(light)) : TILE_BG;
      const aT = t.hidden ? 0 : 1;
      t.alpha += (aT - t.alpha) * (t.hidden ? 1 : Math.min(1, dt * 5));
      sp.alpha = t.alpha * a;
      sp.visible = sp.alpha > 0.01;
      t.x = x; t.y = y; t.w = w; t.h = h;
    };
    for (let j = j0; j <= j1; j++) visit(j);
    for (let j = deck0; j <= deck1; j++) if (j < j0 || j > j1) visit(j);
  }

  // pick the card under a point: the front-most card whose (padded) box holds it,
  // else the nearest card center within 40px
  function hxPick(x, y) {
    let best = null, bestZ = -Infinity, near = null, nearD = 40;
    for (const t of HX.cards.values()) {
      const sp = t.sprite;
      if (!sp.visible || sp.alpha < 0.3 || t.state < 2) continue;
      const hw = Math.max(t.w, 14) / 2, hh = t.h / 2;
      if (Math.abs(x - t.x) <= hw && Math.abs(y - t.y) <= hh && sp.zIndex > bestZ) { best = t; bestZ = sp.zIndex; }
      const dd = Math.hypot(x - t.x, y - t.y);
      if (dd < nearD) { nearD = dd; near = t; }
    }
    return best || near;
  }

  /* ---------- fly-in view: text panel, stepping, details ---------- */

  const focusEl = el('focus');
  function focusText(j) {
    const item = items[slotItem(j)];
    const y = yearOf(item);
    el('f-year').textContent = y != null ? String(y) : '';
    el('f-date').textContent = item.d || 'Date not recorded';
    el('f-title').textContent = item.t;
    el('f-artist').textContent = item.a || 'Artist unknown';
    if (!RM) focusEl.querySelector('.f-text').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'ease-out' });
  }
  function enterFocus(t) {
    HX.focus = t.j;
    HX.fpos = HX.fv > 0 ? HX.fpos : t.j;
    focusText(t.j);
    focusEl.hidden = false;
    document.body.classList.add('focusing');
    hideHint();
    upgradeFocus();
    resetIdle();
  }
  function exitFocus() {
    if (HX.focus == null) return;
    HX.focus = null;
    focusEl.hidden = true;
    document.body.classList.remove('focusing');
  }
  function stepFocus(dir) {
    if (HX.focus == null) return;
    HX.focus += dir;
    focusText(HX.focus);
    upgradeFocus();
    resetIdle();
  }
  // sharper image for the card in front
  function upgradeFocus() {
    if (DEMO) return;
    const t = HX.cards.get(HX.focus);
    if (t && t.state === 2) loadTile(t, HI_PX, 4);
    else setTimeout(() => { const u = HX.cards.get(HX.focus); if (u && u.state === 2) loadTile(u, HI_PX, 4); }, 400);
  }
  el('f-next').addEventListener('click', () => stepFocus(1));
  el('f-prev').addEventListener('click', () => stepFocus(-1));
  el('f-back').addEventListener('click', exitFocus);
  el('f-open').addEventListener('click', () => {
    const t = HX.cards.get(HX.focus);
    if (t && t.state >= 2) openModal(t);
  });
  document.addEventListener('keydown', (e) => {
    if (HX.focus == null || !modal.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') stepFocus(1);
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') stepFocus(-1);
    if (e.key === 'Escape') exitFocus();
  });

  wallApp.ticker.add(() => {
    const dt = Math.min(0.05, wallApp.ticker.deltaMS / 1000);
    const target = mode === 'helix' ? 1 : 0;
    modeV = RM ? target : modeV + (target - modeV) * (1 - Math.exp(-dt * 3.4));
    if (Math.abs(modeV - target) < 0.002) modeV = target;
    const W = window.innerWidth, H = window.innerHeight;
    wallLayer.pivot.set(W / 2, H / 2);
    wallLayer.position.set(W / 2, H / 2);
    wallLayer.scale.set(1 + 0.25 * modeV);              // film strips rush past the viewer as they fade
    wallLayer.alpha = 1 - modeV;
    wallLayer.visible = modeV < 1;
    helixLayer.alpha = modeV;
    helixLayer.visible = modeV > 0;
    if (helixLayer.visible) hxStep(dt, performance.now());
  });

  const modeBtns = [...document.querySelectorAll('#modeCtl button')];
  function setMode(m, instant = false) {
    if (m === mode || !modal.hidden) return;
    exitFocus();
    mode = m;
    pointers.clear(); pinch = null; drag = null; HX.drag = false;
    zoomGoal = null; panV = null;
    if (instant) modeV = m === 'helix' ? 1 : 0;
    modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    hint.textContent = m === 'helix'
      ? 'Drag to travel through time · touch any painting'
      : 'Touch any painting · pinch or use + / − to zoom';
    updateZoomUI();
  }
  modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  document.addEventListener('keydown', (e) => { if ((e.key === 'v' || e.key === 'V') && modal.hidden) setMode(mode === 'helix' ? 'wall' : 'helix'); });

  function hideHint() { hint.classList.add('off'); }

  /* ================= modal ================= */

  let paintApp = null, paintSprite = null;

  function initPaintViewer() {
    if (paintApp) return;
    paintApp = new PIXI.Application({
      resizeTo: stageEl, backgroundAlpha: 0, antialias: true, autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    stageEl.appendChild(paintApp.view);
    paintSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    paintSprite.anchor.set(0.5);
    paintApp.stage.addChild(paintSprite);
  }

  function fitPaint() {
    if (!paintApp || current == null) return;
    paintApp.resize();
    const item = items[current];
    const W = paintApp.screen.width, H = paintApp.screen.height;
    if (!W || !H) return;
    const s = Math.min(W / item.w, H / item.h);
    paintSprite.width = item.w * s;
    paintSprite.height = item.h * s;
    paintSprite.x = W / 2;
    paintSprite.y = H / 2;
  }

  // where, on screen, the painting will sit inside the stage once the card is open
  function paintedRect(idx) {
    const r = stageEl.getBoundingClientRect();
    const item = items[idx];
    const s = Math.min(r.width / item.w, r.height / item.h);
    const w = item.w * s, h = item.h * s;
    return { x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h };
  }

  /* ---------- shared-element flight: a DOM copy of the painting flies between
     a wall tile (or ring cell) and the card's stage ---------- */

  function fly(idx, from, to, { duration = 560, radiusFrom = 0, radiusTo = 12 } = {}) {
    if (RM || !from || !to) return Promise.resolve();
    const g = document.createElement('img');
    g.className = 'ghost';
    g.alt = '';
    g.src = imgSrc(idx, TILE_PX);
    Object.assign(g.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.w}px`, height: `${to.h}px` });
    document.body.appendChild(g);
    const sx = from.w / to.w, sy = from.h / to.h;
    const anim = g.animate([
      { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${sx}, ${sy})`, borderRadius: `${radiusFrom / sx}px`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
      { offset: 0.55, boxShadow: '0 40px 90px rgba(0,0,0,.65)' },
      { transform: 'none', borderRadius: `${radiusTo}px`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
    ], { duration, easing: 'cubic-bezier(.2,.85,.25,1.04)', fill: 'forwards' });
    return anim.finished.catch(() => {}).then(() => g);
  }

  /* ---------- ring of similar works ---------- */

  const ringEl = el('ring');
  const simGrid = el('m-grid');
  const ringCells = [];
  const simCells = [];
  let lastSimilarCount = 0;

  function makeCell(container, arr, isRing) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    const f = document.createElement('span');
    f.className = 'f';
    const im = new Image();
    f.appendChild(im);
    b.appendChild(isRing ? f : im);
    if (isRing) {
      // each cell gets its own slow drift
      b.style.setProperty('--fx', `${(Math.random() * 2 - 1) * 5}px`);
      b.style.setProperty('--fy', `${(Math.random() * 2 - 1) * 6}px`);
      b.style.setProperty('--fr', `${(Math.random() * 2 - 1) * 2.2}deg`);
      b.style.setProperty('--fd', `${4.5 + Math.random() * 3}s`);
      b.style.setProperty('--fl', `${-Math.random() * 6}s`);
    }
    b.addEventListener('click', () => {
      if (b._idx == null || busy) return;
      history.push(current);
      const r = (isRing ? b : im).getBoundingClientRect();
      goTo(b._idx, { x: r.left, y: r.top, w: r.width, h: r.height }, b);
    });
    container.appendChild(b);
    arr.push(b);
    return b;
  }

  function populate(arr, container, similar, token, isRing) {
    while (arr.length < similar.length) makeCell(container, arr, isRing);
    arr.forEach((b, n) => {
      const simIdx = similar[n];
      b.classList.remove('in', 'loaded');
      b.style.visibility = '';
      if (simIdx == null) { b.hidden = true; b._idx = null; return; }
      const sim = items[simIdx];
      const im = b.querySelector('img');
      b.hidden = false;
      b._idx = simIdx;
      b.setAttribute('aria-label', `Similar painting: ${altText(sim)}`);
      im.alt = '';
      im.onload = () => { if (token === showToken) { b.classList.add('loaded'); if (!isRing) setTimeout(() => b.classList.add('in'), 30 * n); } };
      im.onerror = () => { if (token === showToken) { b.hidden = true; b._idx = null; } };
      im.src = imgSrc(simIdx, TILE_PX);
    });
  }

  // Same placement as the app: clockwise from 12 o'clock, each cell on a ray from
  // the center at the distance where it clears the card, clamped on-screen.
  // Uses the card's layout size (offsetWidth/Height), so it is unaffected by the
  // card's own entrance animation.
  // The ring sits on a rectangle around the card: every cell's center is at least
  // GAP + half a cell outside the card's edge, so no thumbnail is ever under the
  // card. If the screen is too short for that, the painting box (and so the card)
  // shrinks first; then cells shrink, down to MIN_T.
  const RING_GAP = 24, EDGE = 14, MIN_T = 72;
  let ringBox = null;   // { a, b, T } half-extents of the ring's path and cell size
  function ringFits() {
    const W = window.innerWidth, H = window.innerHeight;
    return Math.min((W - cardEl.offsetWidth) / 2, (H - cardEl.offsetHeight) / 2) - RING_GAP - EDGE;
  }
  function layoutRing(n) {
    if (NARROW.matches) { cardEl.style.removeProperty('--stage'); ringBox = null; return; }
    const W = window.innerWidth, H = window.innerHeight;
    cardEl.style.removeProperty('--stage');
    let avail = ringFits();
    if (avail < MIN_T) {
      const stage = stageEl.offsetWidth;
      cardEl.style.setProperty('--stage', `${Math.max(220, stage - 2 * (MIN_T - avail))}px`);
      avail = ringFits();
    }
    const want = Math.min(176, Math.max(100, W * 0.09));
    let T = Math.max(56, Math.min(want, avail));
    const cw = cardEl.offsetWidth, ch = cardEl.offsetHeight;
    let a = cw / 2 + RING_GAP + T / 2, b = ch / 2 + RING_GAP + T / 2;
    // cells must not crowd each other either
    if (n) {
      const spacing = (4 * (a + b)) / n;
      if (spacing < T + 8) {
        T = Math.max(48, spacing - 8);
        a = cw / 2 + RING_GAP + T / 2; b = ch / 2 + RING_GAP + T / 2;
      }
    }
    ringBox = { a, b, T };
    if (!n) return;
    const cx = W / 2, cy = H / 2, per = 4 * (a + b);
    // walk the rectangle clockwise from 12 o'clock
    const pathPoint = (dist) => {
      let d = ((dist % per) + per) % per;
      // top-center -> right along the top, down the right side, along the bottom, up the left, back to top-center
      let x = 0, y = -b;
      const legs = [[a, 1, 0], [2 * b, 0, 1], [2 * a, -1, 0], [2 * b, 0, -1], [a, 1, 0]];
      for (const [len, dx, dy] of legs) {
        if (d <= len) { x += dx * d; y += dy * d; break; }
        x += dx * len; y += dy * len; d -= len;
      }
      return [x, y];
    };
    for (let i = 0; i < n; i++) {
      const [x, y] = pathPoint((i / n) * per);
      const cell = ringCells[i];
      cell.style.width = `${T}px`;
      cell.style.left = `${cx + x}px`;
      cell.style.top = `${cy + y}px`;
      cell._dx = -x; cell._dy = -y;
    }
  }

  // cells burst out from behind the card, one after another clockwise
  function ringOut(n) {
    if (RM || NARROW.matches) return;
    for (let i = 0; i < n; i++) {
      const b = ringCells[i];
      b.getAnimations().forEach((a) => a.cancel());
      b.animate([
        { transform: `translate(-50%, -50%) translate(${b._dx}px, ${b._dy}px) scale(.25) rotate(${(i % 2 ? 1 : -1) * 18}deg)`, opacity: 0 },
        { opacity: 1, offset: 0.35 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      ], { duration: 720, delay: 120 + i * 32, easing: 'cubic-bezier(.34,1.5,.6,1)', fill: 'backwards' });
    }
  }
  // ...and are pulled back in behind it
  function ringIn(except) {
    const live = ringCells.filter((b) => !b.hidden && b._idx != null);
    if (RM || NARROW.matches || !live.length) return Promise.resolve();
    const anims = live.map((b, i) => {
      if (b === except) { b.style.visibility = 'hidden'; return null; }
      b.getAnimations().forEach((a) => a.cancel());
      return b.animate([
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { transform: `translate(-50%, -50%) translate(${b._dx}px, ${b._dy}px) scale(.25)`, opacity: 0 },
      ], { duration: 300, delay: (live.length - i) * 8, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).finished.catch(() => {});
    });
    return Promise.all(anims);
  }

  // parallax: the ring leans gently away from the pointer
  modal.addEventListener('pointermove', (e) => {
    if (RM) return;
    const mx = (e.clientX / window.innerWidth - 0.5), my = (e.clientY / window.innerHeight - 0.5);
    ringEl.style.setProperty('--px', `${-mx * 10}px`);
    ringEl.style.setProperty('--py', `${-my * 8}px`);
  });

  /* ---------- open / navigate / close ---------- */

  let current = null;
  let history = [];
  let idleTimer = 0;
  let showToken = 0;
  let openTile = null;
  let busy = false;

  function setPushZone() {
    const W = window.innerWidth, H = window.innerHeight;
    push.cx = W / 2; push.cy = H / 2;
    if (NARROW.matches || !ringBox) { push.hw = W * 0.42; push.hh = H * 0.42; return; }
    push.hw = Math.min(W / 2, ringBox.a + ringBox.T / 2 + 12);
    push.hh = Math.min(H / 2, ringBox.b + ringBox.T / 2 + 12);
  }

  function openModal(tile) {
    if (!modal.hidden) return;
    history = [];
    wallPaused = true;
    zoomGoal = null; panV = null;
    openTile = tile;
    document.body.classList.add('modal-open');
    const from = rectOf(tile);
    modal.hidden = false;
    void modal.offsetWidth;
    modal.classList.add('open');
    initPaintViewer();
    [el('info'), stageEl].forEach((n) => n.getAnimations().forEach((a) => a.cancel()));
    stageEl.classList.add('waiting');
    showArtwork(tile.idx, { ring: true });

    setPushZone();
    push.on = true; push.t0 = performance.now();

    // the card rises from the tile's direction; the tile itself flies into the stage
    const dx = from.x + from.w / 2 - window.innerWidth / 2, dy = from.y + from.h / 2 - window.innerHeight / 2;
    if (!RM) {
      cardEl.getAnimations().forEach((a) => a.cancel());
      const base = NARROW.matches ? '' : 'translate(-50%, -50%) ';
      cardEl.animate([
        { transform: `${base}translate(${dx * 0.3}px, ${dy * 0.3}px) scale(.82)`, opacity: 0 },
        { transform: `${base}scale(1)`, opacity: 1 },
      ], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1.06)' });
    }
    tile.hidden = true; tile.settled = false;
    fly(tile.idx, from, paintedRect(tile.idx)).then((g) => {
      stageEl.classList.remove('waiting');
      if (g) requestAnimationFrame(() => g.remove());
    });
    el('m-close').focus({ preventScroll: true });
  }

  // Cross-fade helpers. The fade-out holds its end state (fill: forwards), so the
  // fade-in must cancel it first -- otherwise, once the fade-in ends, the held
  // fade-out takes over again and the element stays invisible.
  function fadeOut(node, extra = {}) {
    if (RM) return;
    node.getAnimations().forEach((a) => a.cancel());
    node.animate([{ opacity: 1 }, { opacity: 0, ...extra }], { duration: 170, fill: 'forwards' });
  }
  function fadeIn(node, from = {}) {
    node.getAnimations().forEach((a) => a.cancel());
    if (RM) return;
    node.animate([{ opacity: 0, ...from }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
  }

  async function goTo(idx, fromRect, fromCell) {
    busy = true;
    stageEl.classList.add('waiting');
    const flight = fly(idx, fromRect, paintedRect(idx), { duration: 520, radiusFrom: 10 });
    fadeOut(el('info'), { transform: 'translateY(6px)' });
    await ringIn(fromCell);
    showArtwork(idx, { ring: true });
    fitPaint();
    fadeIn(el('info'), { transform: 'translateY(-6px)' });
    const g = await flight;
    stageEl.classList.remove('waiting');
    if (g) requestAnimationFrame(() => g.remove());
    busy = false;
  }

  async function goBack() {
    if (!history.length || busy) return;
    busy = true;
    fadeOut(el('info'));
    fadeOut(stageEl);
    await ringIn();
    showArtwork(history.pop(), { ring: true });
    fadeIn(el('info'));
    fadeIn(stageEl);
    busy = false;
  }

  async function closeModal() {
    if (modal.hidden || modal.classList.contains('closing')) return;
    clearTimeout(idleTimer);
    closeMap(true);
    modal.classList.add('closing');
    document.body.classList.remove('modal-open');
    const idx = current;
    const tile = openTile && !openTile.sprite.destroyed ? openTile : null;
    const from = paintedRect(idx);
    stageEl.classList.add('waiting');
    ringIn();
    // let the wall flow back in as the card goes
    push.on = false; push.t0 = performance.now();
    wallPaused = false;
    let to = tile ? rectOf(tile) : null;
    if (to && (to.x + to.w < 0 || to.x > window.innerWidth || to.y + to.h < 0 || to.y > window.innerHeight)) to = null;
    if (!RM) {
      const base = NARROW.matches ? '' : 'translate(-50%, -50%) ';
      cardEl.getAnimations().forEach((a) => a.cancel());
      cardEl.animate([
        { transform: `${base}scale(1)`, opacity: 1 },
        { transform: `${base}scale(.88)`, opacity: 0 },
      ], { duration: 320, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
    }
    modal.classList.remove('open');
    const g = to ? await fly(idx, from, to, { duration: 480, radiusTo: 0 }).then((gg) => gg) : null;
    // the ghost was laid out at the destination; flight ran in reverse via swapped args
    if (tile) { tile.hidden = false; tile.settled = false; }
    if (g) g.remove();
    if (!to) await new Promise((r) => setTimeout(r, RM ? 0 : 320));
    modal.hidden = true;
    modal.classList.remove('closing');
    cardEl.getAnimations().forEach((a) => a.cancel());
    stageEl.classList.remove('waiting');
    current = null;
    openTile = null;
  }

  /* ---------- floor plan: tap to enlarge, tap again to shrink back ---------- */

  const mapBox = el('m-locmap');
  const mapFrame = mapBox.querySelector('.locmap-frame');
  const mz = el('mapzoom');
  const mzFrame = mz.querySelector('.mz-frame');
  const mzScrim = mz.querySelector('.mz-scrim');
  const mzExtras = [el('mz-cap'), el('mz-close')];
  let mapOpen = false, mapBusy = false;

  // the enlarged map: as big as fits (at most 1.6x the image's own size, so it
  // stays sharp), centered a little above the middle to leave room for its caption
  function mapTarget() {
    const img = el('m-locmap-img');
    const nw = img.naturalWidth || 900, nh = img.naturalHeight || 600;
    const sc = Math.min(Math.min(window.innerWidth * 0.9, nw * 1.6) / nw, (window.innerHeight * 0.76) / nh);
    const w = nw * sc, h = nh * sc;
    return { x: (window.innerWidth - w) / 2, y: (window.innerHeight - h) / 2 - 22, w, h };
  }
  const settle = (node) => node.getAnimations().forEach((a) => a.cancel());

  function openMap() {
    if (mapOpen || mapBusy || mapBox.hidden) return;
    mapOpen = true; mapBusy = true;
    resetIdle();
    el('mz-img').src = el('m-locmap-img').src;
    const dot = el('m-locmap-dot'), zdot = el('mz-dot');
    zdot.hidden = dot.hidden;
    zdot.style.left = dot.style.left; zdot.style.top = dot.style.top;
    el('mz-cap').textContent = el('m-locmap-cap').textContent;
    const from = mapFrame.getBoundingClientRect();
    const to = mapTarget();
    Object.assign(mzFrame.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.w}px`, height: `${to.h}px` });
    el('mz-cap').style.top = `${to.y + to.h + 16}px`;
    [mzFrame, mzScrim, ...mzExtras, zdot].forEach(settle);
    mz.hidden = false;
    mapFrame.style.visibility = 'hidden';   // the map itself lifts off the card
    if (RM) { mapBusy = false; el('mz-close').focus({ preventScroll: true }); return; }
    const sx = from.width / to.w, sy = from.height / to.h;
    mzScrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    mzExtras.forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
      { duration: 360, delay: 380 + i * 60, easing: 'ease-out', fill: 'backwards' }));
    mzFrame.animate([
      { transform: `translate(${from.left - to.x}px, ${from.top - to.y}px) scale(${sx}, ${sy})`, borderRadius: `${8 / sx}px`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
      { transform: 'none', borderRadius: '14px', boxShadow: '0 30px 90px rgba(0,0,0,.65)' },
    ], { duration: 640, easing: 'cubic-bezier(.2,.9,.25,1.05)' }).finished.catch(() => {}).then(() => {
      mapBusy = false;
      if (!zdot.hidden) zdot.animate([{ scale: 0.2 }, { scale: 1.9 }, { scale: 1 }], { duration: 560, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      el('mz-close').focus({ preventScroll: true });
    });
  }

  function closeMap(instant = false) {
    if (!mapOpen) return;
    const done = () => {
      [mzFrame, mzScrim, ...mzExtras, el('mz-dot')].forEach(settle);
      mz.hidden = true;
      mapFrame.style.visibility = '';
      mapOpen = false; mapBusy = false;
    };
    if (instant || RM) { done(); return; }
    mapBusy = true;
    const to = mapFrame.getBoundingClientRect();     // still laid out while hidden
    const cur = mzFrame.getBoundingClientRect();
    const sx = to.width / cur.width, sy = to.height / cur.height;
    mzExtras.forEach((n) => n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }));
    mzScrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 440, easing: 'ease-in', fill: 'forwards' });
    mzFrame.animate([
      { transform: 'none', borderRadius: '14px' },
      { transform: `translate(${to.left - cur.left}px, ${to.top - cur.top}px) scale(${sx}, ${sy})`, borderRadius: `${8 / sx}px`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
    ], { duration: 460, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' }).finished.catch(() => {}).then(done);
  }

  mapFrame.addEventListener('click', openMap);
  mapFrame.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMap(); } });
  mz.addEventListener('click', () => { if (!mapBusy) closeMap(); });
  document.addEventListener('keydown', (e) => {
    if (mapOpen && e.key === 'Escape') { e.stopImmediatePropagation(); closeMap(); }
  }, true);

  function renderLocationMap(item) {
    const box = el('m-locmap');
    const [floorKey, label] = item.p || [];
    const dot = floorKey ? floorplanDot(floorKey, label) : null;
    if (!floorKey || !FLOORPLANS[floorKey]) { box.hidden = true; return; }
    const fp = FLOORPLANS[floorKey];
    const img = el('m-locmap-img');
    if (img.getAttribute('data-src') !== fp.src) {
      img.src = fp.src;
      img.setAttribute('data-src', fp.src);
    }
    el('m-locmap-cap').textContent = fp.title;
    const marker = el('m-locmap-dot');
    if (dot) {
      marker.hidden = false;
      marker.style.left = (dot[0] * 100).toFixed(2) + '%';
      marker.style.top = (dot[1] * 100).toFixed(2) + '%';
    } else {
      marker.hidden = true;
    }
    box.hidden = false;
  }

  function showArtwork(idx, { ring = false } = {}) {
    const item = items[idx];
    const token = ++showToken;
    closeMap(true);
    current = idx;
    resetIdle();

    el('m-kicker').textContent = item.c ? item.c : 'National Gallery of Art';
    el('m-artist').textContent = item.a || 'Artist unknown';
    el('m-title').textContent = item.t;
    el('m-date').textContent = item.d || 'Not recorded';
    el('m-location').textContent = item.v || 'Not currently on view';
    renderLocationMap(item);
    el('m-credit').textContent = item.c || 'Not recorded';
    el('m-rights-row').hidden = item.o !== 0;
    const urlCell = el('m-url');
    urlCell.textContent = '';
    const url = pageUrl(item);
    const shown = url.replace(/^https?:\/\/(www\.)?/, '');
    if (KIOSK) urlCell.textContent = shown;
    else {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = shown;
      urlCell.appendChild(a);
    }
    el('m-back').hidden = history.length === 0;

    loadTex(idx, TILE_PX).then((tex) => {
      if (token !== showToken) return;
      paintSprite.texture = tex;
      requestAnimationFrame(fitPaint);
    }).catch(() => {});
    if (!DEMO) {
      loadTex(idx, FOCUS_PX).then((tex) => {
        if (token !== showToken) return;
        paintSprite.texture = tex;
        fitPaint();
      }).catch(() => {});
    }

    const similar = similarFor(idx);
    lastSimilarCount = similar.length;
    populate(ringCells, ringEl, similar, token, true);
    populate(simCells, simGrid, similar, token, false);
    layoutRing(similar.length);
    if (ring) ringOut(similar.length);
    el('similarBox').querySelector('h3').textContent = similar.length
      ? (usedFallback ? 'More works (stand-in for similarity)' : 'Similar in color and composition')
      : 'No similar works found';
    el('ring-note').hidden = !usedFallback;
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    if (IDLE_SECONDS > 0 && !modal.hidden) idleTimer = setTimeout(closeModal, IDLE_SECONDS * 1000);
  }

  el('m-close').addEventListener('click', closeModal);
  el('m-back').addEventListener('click', goBack);
  modal.addEventListener('pointerdown', resetIdle);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (modal.hidden && (e.key === '+' || e.key === '=')) el('z-in').click();
    if (modal.hidden && (e.key === '-' || e.key === '_')) el('z-out').click();
    if (modal.hidden && e.key === '0') zoomReset();
  });

  /* ================= On view filter ================= */

  const onViewBtn = el('onview');
  const toastEl = el('toast');
  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }
  function setOnView(on, quiet = false) {
    if (on && !onViewIdx.length) return;
    onViewOnly = on;
    onViewBtn.setAttribute('aria-pressed', String(on));
    onViewBtn.setAttribute('aria-label', on ? 'Show all works' : 'Show only works on view');
    deck = [];
    exitFocus();
    const swap = () => {
      buildWall();
      for (const t of HX.cards.values()) t.sprite.destroy();
      HX.cards.clear();
      hxOrder = null;
      slotItem(0);
      wallFade = 1;
    };
    if (quiet || RM || !columns.length) swap();
    else { wallFade = 0; setTimeout(swap, 260); }
    if (!quiet) toast(on ? `Showing the ${onViewIdx.length.toLocaleString()} works on view now` : `Showing all ${items.length.toLocaleString()} works`);
  }
  onViewBtn.addEventListener('click', () => { hideHint(); if (modal.hidden) setOnView(!onViewOnly); });

  /* ================= housekeeping ================= */

  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('dragstart', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  let resizeTimer = 0;
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!items.length) return;
      if (window.innerWidth !== lastWidth && modal.hidden) { lastWidth = window.innerWidth; resetWallZoom(false); buildWall(); }
      if (paintApp) fitPaint();
      if (!modal.hidden) { layoutRing(lastSimilarCount); setPushZone(); }
    }, 250);
  });

  if (params.get('debug') === '1') {
    window.__wall = {
      world, get columns() { return columns; }, resetWallZoom, zoomWallAt, openModal, closeModal,
      get demo() { return DEMO; }, setMode, get mode() { return mode; }, HX,
      ringOverlap() {
        const c = cardEl.getBoundingClientRect();
        return ringCells.filter((b) => !b.hidden && b._idx != null).map((b) => b.getBoundingClientRect())
          .filter((r) => r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom).length;
      },
      helixTile() {
        let best = null;
        for (const t of HX.cards.values()) {
          if (t.state >= 2 && t.sprite.visible && t.w > 40 && Math.abs(t.y - innerHeight / 2) < innerHeight * 0.3 && (!best || t.w > best.w)) best = t;
        }
        return best && { x: best.x, y: best.y, j: best.j };
      },
      get focus() { return HX.focus; },
      visibleTile() {
        const W = innerWidth, H = innerHeight;
        for (const c of columns) for (const t of c.tiles) {
          const r = tileRect(t);
          if (t.state >= 2 && r.x > W * 0.15 && r.x + r.w < W * 0.6 && r.y > H * 0.15 && r.y + r.h < H * 0.85) return t;
        }
        return null;
      },
    };
  }

  // Can this browser reach NGA's image server? If not (a sandboxed preview, or
  // offline), use generated stand-ins so the wall can still be tried.
  function probeImages() {
    if (DEMO) return Promise.resolve();
    const tries = [0, 1, 2].map((n) => items[Math.floor(Math.random() * items.length)]);
    const one = (it) => new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      const timer = setTimeout(() => rej(new Error('timeout')), 7000);
      im.onload = () => { clearTimeout(timer); res(); };
      im.onerror = () => { clearTimeout(timer); rej(new Error('error')); };
      im.src = imageUrl(it, 64);
    });
    return Promise.any(tries.map(one)).catch(() => { DEMO = true; });
  }

  async function start() {
    statusEl.textContent = 'Loading paintings…';
    try {
      if (window.ARTWORKS) data = window.ARTWORKS;
      else {
        const res = await fetch('data/artworks.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      }
      items = (data.items || []).filter((it) => it && it.u && it.w && it.h);
      if (!items.length) throw new Error('no artworks in data file');
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'The artwork list could not be loaded. Check the connection and reload.';
      return;
    }
    await probeImages();
    el('demo-note').hidden = !DEMO;
    statusEl.textContent = '';
    onViewIdx = items.map((it, i) => (it.v ? i : -1)).filter((i) => i >= 0);
    if (!onViewIdx.length) {
      onViewOnly = false;
      onViewBtn.disabled = true;
      onViewBtn.title = 'This data file has no gallery locations (run the data build)';
    }
    onViewBtn.setAttribute('aria-pressed', String(onViewOnly));
    buildWall();
    slotItem(0);
    if (params.get('view') === 'helix') setMode('helix', true);
    updateZoomUI();
    setTimeout(hideHint, 12000);
  }

  start();
})();
