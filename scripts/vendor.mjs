#!/usr/bin/env node
// Copies PixiJS's built browser bundle into public/vendor/, so the kiosk serves it
// from its own origin instead of a CDN. Plain filesystem paths only — newer PixiJS
// releases restrict their package "exports" map, so require.resolve('pixi.js/dist/...')
// throws ERR_PACKAGE_PATH_NOT_EXPORTED even though the file is right there on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'node_modules', 'pixi.js', 'dist', 'pixi.min.js');
const DEST = path.join(ROOT, 'public', 'vendor', 'pixi.min.js');

if (!fs.existsSync(SRC)) {
  console.error(`[vendor] ${path.relative(ROOT, SRC)} not found — did npm install pixi.js?`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(DEST), { recursive: true });
fs.copyFileSync(SRC, DEST);
console.log(`[vendor] copied ${path.relative(ROOT, SRC)} -> ${path.relative(ROOT, DEST)}`);
