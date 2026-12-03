/* Art Wall: WebGL (PixiJS) wall of NGA paintings as scrolling film-strip columns,
 * with pinch/wheel zoom and pan on the wall itself, and a small Detail-Doors-styled
 * modal card (NGA blue, Newsreader/Barlow) showing up to 12 visually similar works
 * plus a separately zoomable enlargement of the tapped painting.
 *
 * URL options:
 *   ?speed=28   auto-scroll speed in pixels per second (default 28)
 *   ?cols=6     force a number of columns (default: based on screen width)
 *   ?idle=120   seconds without touch before the detail view closes (0 = never)
 *   ?kiosk=1    show the NGA.gov address as text instead of a link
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
  const TILE_PX = 480;        // IIIF size requested for wall tiles and similar-work thumbnails
  const FOCUS_PX = 1400;      // IIIF size requested for the modal's enlarged painting
  const FOCUS_HI_PX = 2600;   // higher-res swap once the painting is zoomed in past HI_ZOOM_AT
  const HI_ZOOM_AT = 1.8;
  const DRAG_THRESHOLD = 8;   // px of movement before a touch counts as a drag, not a tap
  const WALL_MIN_ZOOM = 1, WALL_MAX_ZOOM = 4;
  const PAINT_MIN_ZOOM = 1, PAINT_MAX_ZOOM = 8;
  const TILE_BG = 0x1d1b19;

  const el = (id) => document.getElementById(id);
  const hint = el('hint');
  const statusEl = el('status');
  const modal = el('modal');

  let data = null;
  let items = [];
  let deck = [];
  const broken = new Set();

  /* ================= data helpers ================= */

  const imageUrl = (item, px) => `${data.iiifBase}${item.u}/full/!${px},${px}/0/default.jpg`;
  const pageUrl = (item) => data.pageUrl.replace('{id}', item.id);
  const altText = (item) => (item.a ? `${item.t}, ${item.a}` : item.t);

  function nextIndex() {
    for (let guard = 0; guard < items.length * 2; guard++) {
      if (!deck.length) {
        deck = items.map((_, i) => i);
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
  wallApp.stage.addChild(world);
  wallApp.stage.eventMode = 'static';
  wallApp.stage.hitArea = wallApp.screen;

  let columns = [];
  let wallPaused = false;

  function columnCount() {
    if (FORCE_COLS >= 1) return Math.round(FORCE_COLS);
    return Math.max(2, Math.min(12, Math.round(window.innerWidth / 250)));
  }

  function buildWall() {
    world.removeChildren().forEach((c) => c.destroy({ children: true }));
    const n = columnCount();
    const W = window.innerWidth, H = window.innerHeight;
    const colW = (W - GAP * (n - 1)) / n;
    columns = [];
    for (let i = 0; i < n; i++) {
      const x = i * (colW + GAP);
      const clip = new PIXI.Container();
      clip.x = x; clip.y = 0;
      const mask = new PIXI.Graphics();
      mask.beginFill(0xffffff).drawRect(0, 0, colW, H).endFill();
      clip.addChild(mask);
      clip.mask = mask;

      const track = new PIXI.Container();
      clip.addChild(track);

      // full-height hit target so a drag/tap always lands on this column, even between tiles
      const bg = new PIXI.Graphics();
      bg.beginFill(0x000000, 0.001).drawRect(0, 0, colW, H).endFill();
      bg.eventMode = 'static';
      track.addChild(bg);

      world.addChild(clip);
      const col = {
        clip, track, bg, colW,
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
    for (const col of columns) fill(col);
  }

  function makeTile(col, idx) {
    const item = items[idx];
    const aspect = Math.max(0.55, Math.min(1.9, item.h / item.w));
    const h = Math.round(col.colW * aspect);
    const sprite = new PIXI.Sprite(PIXI.Texture.WHITE);
    sprite.tint = TILE_BG;
    sprite.width = col.colW;
    sprite.height = h;
    sprite.eventMode = 'static';
    sprite.cursor = 'pointer';
    const t = { sprite, idx, top: 0, h, col };
    sprite.col = col;
    sprite.tileRef = t;
    col.track.addChild(sprite);

    PIXI.Assets.load(imageUrl(item, TILE_PX)).then((tex) => {
      if (t.idx !== idx || !sprite.parent) return;
      sprite.texture = tex;
      sprite.tint = 0xffffff;
    }).catch(() => { broken.add(idx); swapTile(col, t); });
    return t;
  }

  function swapTile(col, t) {
    if (!col.tiles.includes(t) || broken.size >= items.length) return;
    const idx = nextIndex();
    t.idx = idx;
    const item = items[idx];
    t.sprite.texture = PIXI.Texture.WHITE;
    t.sprite.tint = TILE_BG;
    PIXI.Assets.load(imageUrl(item, TILE_PX)).then((tex) => {
      if (t.idx !== idx || !t.sprite.parent) return;
      t.sprite.texture = tex;
      t.sprite.tint = 0xffffff;
    }).catch(() => { broken.add(idx); setTimeout(() => swapTile(col, t), 400); });
  }

  function placeTile(t) {
    t.sprite.x = 0;
    t.sprite.y = t.top;
  }

  // Keep each column covered from one screen-margin above to one below.
  function fill(col) {
    const H = window.innerHeight;
    const margin = Math.max(300, H * 0.35);
    const tiles = col.tiles;

    if (!tiles.length) {
      const t = makeTile(col, nextIndex());
      t.top = -margin * Math.random();
      placeTile(t);
      tiles.push(t);
    }
    while (tiles[tiles.length - 1].top + tiles[tiles.length - 1].h + col.offset < H + margin) {
      const last = tiles[tiles.length - 1];
      const t = makeTile(col, nextIndex());
      t.top = last.top + last.h + GAP;
      placeTile(t);
      tiles.push(t);
    }
    while (tiles[0].top + col.offset > -margin) {
      const first = tiles[0];
      const t = makeTile(col, nextIndex());
      t.top = first.top - GAP - t.h;
      placeTile(t);
      tiles.unshift(t);
    }
    while (tiles.length > 1 && tiles[0].top + tiles[0].h + col.offset < -margin * 1.5) {
      tiles.shift().sprite.destroy();
    }
    while (tiles.length > 1 && tiles[tiles.length - 1].top + col.offset > H + margin * 1.5) {
      tiles.pop().sprite.destroy();
    }
    if (Math.abs(col.offset) > 50000) {
      for (const t of tiles) { t.top += col.offset; placeTile(t); }
      col.offset = 0;
    }
  }

  wallApp.ticker.add(() => {
    if (!columns.length) return;
    const dt = Math.min(0.05, wallApp.ticker.deltaMS / 1000);
    for (const col of columns) {
      if (!col.dragging && !wallPaused) {
        const target = col.dir * col.speed;
        col.v += (target - col.v) * (1 - Math.exp(-dt * 1.6));
        col.offset += col.v * dt;
        col.track.y = col.offset;
        fill(col);
      }
    }
  });

  /* ---------- wall gestures: one-finger column drag, two-finger pinch-zoom/pan ---------- */

  const pointers = new Map(); // id -> {x,y}
  let pinch = null;           // {startDist, startMid, startScale, startPos}
  let drag = null;            // single-pointer column drag or wall pan

  function worldZoomed() { return world.scale.x > WALL_MIN_ZOOM * 1.02; }

  function clampWallZoom(s) { return Math.max(WALL_MIN_ZOOM, Math.min(WALL_MAX_ZOOM, s)); }

  function zoomWallAt(newScale, sx, sy) {
    newScale = clampWallZoom(newScale);
    const wx = (sx - world.position.x) / world.scale.x;
    const wy = (sy - world.position.y) / world.scale.x;
    world.scale.set(newScale);
    world.position.set(sx - wx * newScale, sy - wy * newScale);
    clampWallPosition();
  }

  function clampWallPosition() {
    const s = world.scale.x;
    const W = window.innerWidth * s, H = window.innerHeight * s;
    const minX = Math.min(0, window.innerWidth - W);
    const minY = Math.min(0, window.innerHeight - H);
    world.position.x = Math.max(minX, Math.min(0, world.position.x));
    world.position.y = Math.max(minY, Math.min(0, world.position.y));
  }

  function resetWallZoom() {
    world.scale.set(1);
    world.position.set(0, 0);
  }

  wallApp.stage.on('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.global.x, y: e.global.y });
    hideHint();
    if (pointers.size === 2) {
      drag = null;
      const [a, b] = [...pointers.values()];
      pinch = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        startScale: world.scale.x,
        startPos: { x: world.position.x, y: world.position.y },
      };
    } else if (pointers.size === 1 && !pinch) {
      const target = e.target;
      const col = target && (target.col || (target.parent && target.parent.col));
      drag = {
        id: e.pointerId, startX: e.global.x, startY: e.global.y,
        lastX: e.global.x, lastY: e.global.y, lastT: e.timeStamp,
        moved: false, vx: 0, vy: 0, col,
        tile: target && target.tileRef,
      };
    }
  });

  wallApp.stage.on('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.global.x, y: e.global.y });

    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = clampWallZoom(pinch.startScale * (dist / pinch.startDist));
      world.scale.set(scale);
      world.position.set(
        pinch.startPos.x + (mid.x - pinch.startMid.x),
        pinch.startPos.y + (mid.y - pinch.startMid.y),
      );
      clampWallPosition();
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.global.x - drag.lastX, dy = e.global.y - drag.lastY;
    const dtp = Math.max(1, e.timeStamp - drag.lastT) / 1000;
    if (!drag.moved && Math.hypot(e.global.x - drag.startX, e.global.y - drag.startY) > DRAG_THRESHOLD) {
      drag.moved = true;
      if (drag.col) drag.col.dragging = true;
    }
    if (drag.moved) {
      if (worldZoomed()) {
        world.position.x += dx;
        world.position.y += dy;
        clampWallPosition();
      } else if (drag.col) {
        drag.col.offset += dy / world.scale.x;
        drag.col.track.y = drag.col.offset;
        fill(drag.col);
      }
      drag.vx = 0.7 * (dx / dtp) + 0.3 * drag.vx;
      drag.vy = 0.7 * (dy / dtp) + 0.3 * drag.vy;
    }
    drag.lastX = e.global.x; drag.lastY = e.global.y; drag.lastT = e.timeStamp;
  });

  let lastTap = 0;
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pinch && pointers.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      const d = drag; drag = null;
      if (d.col) d.col.dragging = false;
      if (d.moved) {
        const stale = e.timeStamp - d.lastT > 80;
        if (!worldZoomed() && d.col) {
          d.col.v = stale ? 0 : Math.max(-4000, Math.min(4000, d.vy));
        }
      } else if (!worldZoomed() && d.tile) {
        openModal(d.tile.idx);
      } else if (!worldZoomed() && !d.tile) {
        const now = e.timeStamp;
        if (now - lastTap < 350) resetWallZoom();
        lastTap = now;
      }
    }
  }
  wallApp.stage.on('pointerup', endPointer);
  wallApp.stage.on('pointerupoutside', endPointer);

  // mouse wheel / trackpad pinch zoom on the wall (desktop testing & trackpad kiosks)
  wallApp.view.addEventListener('wheel', (e) => {
    e.preventDefault();
    hideHint();
    const rect = wallApp.view.getBoundingClientRect();
    const factor = Math.exp(-e.deltaY * 0.0022);
    zoomWallAt(world.scale.x * factor, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  function hideHint() { hint.classList.add('off'); }

  /* ================= modal ================= */

  // The painting enlargement gets its own small PixiJS viewer (independent zoom/pan).
  let paintApp = null, paintSprite = null, paintTex = { px: 0, hi: false };
  let pzoom = 1, ppanX = 0, ppanY = 0, pbaseW = 0, pbaseH = 0;

  function initPaintViewer() {
    if (paintApp) return;
    const stageEl = el('stage');
    paintApp = new PIXI.Application({
      resizeTo: stageEl, backgroundAlpha: 0, antialias: true, autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    stageEl.appendChild(paintApp.view);
    paintSprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    paintSprite.anchor.set(0.5);
    paintApp.stage.addChild(paintSprite);
    paintApp.stage.eventMode = 'static';
    paintApp.stage.hitArea = paintApp.screen;
    wirePaintGestures();
  }

  function fitPaint() {
    if (!paintApp || current == null) return; // `current` is an index: 0 (the first artwork) is valid
    const item = items[current];
    const W = paintApp.screen.width, H = paintApp.screen.height;
    if (!W || !H) return;
    const s = Math.min(W / item.w, H / item.h);
    pbaseW = item.w * s; pbaseH = item.h * s;
    pzoom = 1; ppanX = W / 2; ppanY = H / 2;
    layoutPaint();
  }

  function layoutPaint() {
    paintSprite.width = pbaseW * pzoom;
    paintSprite.height = pbaseH * pzoom;
    paintSprite.x = ppanX;
    paintSprite.y = ppanY;
  }

  function clampPaintZoom(z) { return Math.max(PAINT_MIN_ZOOM, Math.min(PAINT_MAX_ZOOM, z)); }

  function zoomPaintAt(newZoom, sx, sy) {
    newZoom = clampPaintZoom(newZoom);
    const wx = (sx - ppanX) / pzoom, wy = (sy - ppanY) / pzoom;
    pzoom = newZoom;
    ppanX = sx - wx * pzoom; ppanY = sy - wy * pzoom;
    layoutPaint();
    maybeUpgradeTexture();
  }

  function maybeUpgradeTexture() {
    if (!current || paintTex.hi || pzoom < HI_ZOOM_AT) return;
    const item = items[current];
    const token = current;
    const px = Math.min(FOCUS_HI_PX, Math.max(item.w, item.h));
    paintTex.hi = true;
    PIXI.Assets.load(imageUrl(item, px)).then((tex) => {
      if (token !== current) return;
      paintSprite.texture = tex;
    }).catch(() => { paintTex.hi = false; });
  }

  function wirePaintGestures() {
    const pps = new Map();
    let ppinch = null, pdrag = null, pLastTap = 0;
    const view = el('stage');

    paintApp.stage.on('pointerdown', (e) => {
      pps.set(e.pointerId, { x: e.global.x, y: e.global.y });
      resetIdle();
      if (pps.size === 2) {
        pdrag = null;
        const [a, b] = [...pps.values()];
        ppinch = {
          startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          startZoom: pzoom, startPan: { x: ppanX, y: ppanY },
        };
      } else if (pps.size === 1) {
        pdrag = { id: e.pointerId, startX: e.global.x, startY: e.global.y, moved: false };
      }
    });
    paintApp.stage.on('pointermove', (e) => {
      if (!pps.has(e.pointerId)) return;
      pps.set(e.pointerId, { x: e.global.x, y: e.global.y });
      if (ppinch && pps.size === 2) {
        const [a, b] = [...pps.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        pzoom = clampPaintZoom(ppinch.startZoom * (dist / ppinch.startDist));
        ppanX = ppinch.startPan.x + (mid.x - ppinch.startMid.x);
        ppanY = ppinch.startPan.y + (mid.y - ppinch.startMid.y);
        layoutPaint();
        maybeUpgradeTexture();
        return;
      }
      if (!pdrag || pdrag.id !== e.pointerId) return;
      if (!pdrag.moved && Math.hypot(e.global.x - pdrag.startX, e.global.y - pdrag.startY) > DRAG_THRESHOLD) pdrag.moved = true;
      if (pdrag.moved) {
        ppanX += e.global.x - pdrag.lastX || 0;
        ppanY += e.global.y - pdrag.lastY || 0;
      }
      pdrag.lastX = e.global.x; pdrag.lastY = e.global.y;
      if (pdrag.moved) layoutPaint();
    });
    const end = (e) => {
      pps.delete(e.pointerId);
      if (ppinch && pps.size < 2) ppinch = null;
      if (pdrag && pdrag.id === e.pointerId) {
        const wasTap = !pdrag.moved;
        pdrag = null;
        if (wasTap) {
          const now = e.timeStamp;
          if (now - pLastTap < 350) fitPaint();
          pLastTap = now;
        }
      }
    };
    paintApp.stage.on('pointerup', end);
    paintApp.stage.on('pointerupoutside', end);
    view.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      resetIdle();
      const rect = view.getBoundingClientRect();
      const factor = Math.exp(-ev.deltaY * 0.0022);
      zoomPaintAt(pzoom * factor, ev.clientX - rect.left, ev.clientY - rect.top);
    }, { passive: false });
  }

  /* ---------- similar works: plain DOM thumbnails (so all 12 stay legible), placed
     clockwise around the card (#ring) on kiosk-sized screens, or in a plain grid
     under the card (#m-grid) on narrow/portrait screens -- see the matching media
     query in style.css, which hides whichever of the two isn't in use. ---------- */

  const ringEl = el('ring');
  const simGrid = el('m-grid');
  const ringCells = [];
  const simCells = [];
  let lastSimilarCount = 0;

  function ensureCells(arr, container, nMax) {
    while (arr.length < nMax) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cell';
      b.appendChild(new Image());
      b.addEventListener('click', () => {
        if (b._idx != null) { history.push(current); showArtwork(b._idx); }
      });
      container.appendChild(b);
      arr.push(b);
    }
  }

  function populateCells(arr, container, similar, token) {
    ensureCells(arr, container, similar.length);
    arr.forEach((b, n) => {
      const simIdx = similar[n];
      b.classList.remove('in');
      if (simIdx == null) { b.hidden = true; b._idx = null; return; }
      const sim = items[simIdx];
      const im = b.firstChild;
      b.hidden = false;
      b._idx = simIdx;
      b.setAttribute('aria-label', `Similar painting: ${altText(sim)}`);
      im.alt = '';
      im.onload = () => { if (token === showToken) setTimeout(() => b.classList.add('in'), 30 * n); };
      im.onerror = () => { if (token === showToken) { b.hidden = true; b._idx = null; } };
      im.src = imageUrl(sim, TILE_PX);
    });
    for (let n = similar.length; n < arr.length; n++) { arr[n].hidden = true; arr[n]._idx = null; }
  }

  // Positions the first `n` ring cells clockwise around the card, starting at 12
  // o'clock. Each cell sits on a ray from the viewport center, placed at the
  // distance where that ray just clears the card's (padded) bounding box -- not
  // a fixed ellipse, which (for a wide/short card) can cut back in near the
  // corners and let a cell overlap the card. Also clamped to stay on-screen.
  function layoutRing(n) {
    if (!n) return;
    const cardEl = modal.querySelector('.card');
    const rect = cardEl.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const cx = W / 2, cy = H / 2;
    const first = ringCells[0]?.getBoundingClientRect();
    const thumbHalf = (first && first.width ? first.width : 90) / 2;
    const pad = 18;
    const boxX = rect.width / 2 + thumbHalf + pad;   // card half-extent, expanded to clear a thumbnail
    const boxY = rect.height / 2 + thumbHalf + pad;
    const maxX = W / 2 - thumbHalf - pad;             // viewport half-extent, so cells stay fully on-screen
    const maxY = H / 2 - thumbHalf - pad;
    for (let i = 0; i < n; i++) {
      const theta = -Math.PI / 2 + (i / n) * Math.PI * 2; // 0 = 12 o'clock, increasing = clockwise
      const c = Math.cos(theta), s = Math.sin(theta);
      // distance along this ray to the near edge of the card's box, then clamped
      // to the near edge of the viewport, along that same ray
      let r = Math.min(Math.abs(c) > 1e-6 ? boxX / Math.abs(c) : Infinity,
                        Math.abs(s) > 1e-6 ? boxY / Math.abs(s) : Infinity);
      const rMax = Math.min(Math.abs(c) > 1e-6 ? maxX / Math.abs(c) : Infinity,
                             Math.abs(s) > 1e-6 ? maxY / Math.abs(s) : Infinity);
      r = Math.min(r, rMax);
      ringCells[i].style.left = `${cx + c * r}px`;
      ringCells[i].style.top = `${cy + s * r}px`;
    }
  }

  let current = null;
  let history = [];
  let idleTimer = 0;
  let showToken = 0;

  function openModal(idx) {
    history = [];
    wallPaused = true;
    modal.hidden = false;
    void modal.offsetWidth;
    modal.classList.add('open');
    initPaintViewer();
    showArtwork(idx);
    el('m-close').focus({ preventScroll: true });
  }

  function closeModal() {
    if (modal.hidden) return;
    clearTimeout(idleTimer);
    modal.classList.remove('open');
    wallPaused = false;
    current = null;
    setTimeout(() => { if (!modal.classList.contains('open')) modal.hidden = true; }, 300);
  }

  function showArtwork(idx) {
    const item = items[idx];
    const token = ++showToken;
    current = idx;
    resetIdle();

    el('m-kicker').textContent = item.c ? item.c : 'National Gallery of Art';
    el('m-artist').textContent = item.a || 'Artist unknown';
    el('m-title').textContent = item.t;
    el('m-date').textContent = item.d || 'Not recorded';
    el('m-location').textContent = item.v || 'Not currently on view';
    el('m-credit').textContent = item.c || 'Not recorded';
    const urlCell = el('m-url');
    urlCell.textContent = '';
    const url = pageUrl(item);
    const shown = url.replace(/^https?:\/\/(www\.)?/, '');
    if (KIOSK) {
      urlCell.textContent = shown;
    } else {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = shown;
      urlCell.appendChild(a);
    }
    el('m-back').hidden = history.length === 0;

    paintTex = { px: 0, hi: false };
    const small = imageUrl(item, TILE_PX);
    const large = imageUrl(item, FOCUS_PX);
    PIXI.Assets.load(small).then((tex) => {
      if (token !== showToken) return;
      paintSprite.texture = tex;
      requestAnimationFrame(fitPaint);
    }).catch(() => {});
    PIXI.Assets.load(large).then((tex) => {
      if (token !== showToken) return;
      paintSprite.texture = tex;
      fitPaint();
    }).catch(() => {});

    const similar = (item.s || []).filter((i) => items[i] && !broken.has(i)).slice(0, 12);
    lastSimilarCount = similar.length;
    populateCells(ringCells, ringEl, similar, token);
    populateCells(simCells, simGrid, similar, token);
    requestAnimationFrame(() => layoutRing(similar.length));
    el('similarBox').querySelector('h3').textContent = similar.length
      ? 'Similar in color and composition'
      : 'No similar works found';
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    if (IDLE_SECONDS > 0 && !modal.hidden) idleTimer = setTimeout(closeModal, IDLE_SECONDS * 1000);
  }

  el('m-close').addEventListener('click', closeModal);
  el('m-back').addEventListener('click', () => { if (history.length) showArtwork(history.pop()); });
  modal.addEventListener('pointerdown', resetIdle);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  /* ================= housekeeping ================= */

  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('dragstart', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {});

  let resizeTimer = 0;
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!items.length) return;
      if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; resetWallZoom(); buildWall(); }
      if (paintApp) fitPaint();
      if (!modal.hidden) layoutRing(lastSimilarCount);
    }, 250);
  });

  if (params.get('debug') === '1') {
    window.__wall = { world, get columns() { return columns; }, resetWallZoom, zoomWallAt };
  }

  async function start() {
    statusEl.textContent = 'Loading paintings…';
    try {
      const res = await fetch('data/artworks.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
      items = (data.items || []).filter((it) => it && it.u && it.w && it.h);
      if (!items.length) throw new Error('no artworks in data file');
    } catch (err) {
      console.error(err);
      statusEl.textContent = 'The artwork list could not be loaded. Check the connection and reload.';
      return;
    }
    statusEl.textContent = '';
    buildWall();
    setTimeout(hideHint, 12000);
  }

  start();
})();
