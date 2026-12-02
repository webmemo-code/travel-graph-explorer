// Pack every article thumbnail into one small texture so the dome loads in a
// single request. Reads .cache/thumbs/{site}/ (scripts/fetch_thumbs.py) and
// writes public/atlas/articles-{hash}.jpg plus an index (articles.json) that
// names that file. The viewer fetches the index, then the image it names, so a
// cached JPEG from an older build can never be paired with a newer index. The
// image the previous index named is kept for clients still holding that index.
// Cells are 64 px on purpose: tiles are small on screen, and a soft blur when
// zooming in is part of the look.
//
//   node scripts/build-atlas.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const CELL = 64;
const graph = JSON.parse(await fs.readFile(path.join(ROOT, 'public', 'graph.json'), 'utf8'));

const entries = [];
for (const site of ['travelmemo', 'reisememo']) {
  const dir = path.join(ROOT, '.cache', 'thumbs', site);
  let manifest = {};
  try {
    manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    console.warn(`no manifest for ${site}; run scripts/fetch_thumbs.py --site ${site}`);
  }
  for (const p of graph.posts.filter((p) => p.site === site)) {
    const m = manifest[String(p.id)];
    if (m) entries.push({ key: `post:${site}:${p.id}`, file: path.join(dir, m.file), src: m.src });
  }
}

// Cell 0 stays white: tiles without a photo sample it, so their vertex colour shows unchanged.
const cols = Math.ceil(Math.sqrt(entries.length + 1));
const size = cols * CELL;
const composites = [{ input: await sharp({ create: { width: CELL, height: CELL, channels: 3, background: '#ffffff' } }).png().toBuffer(), left: 0, top: 0 }];
const index = {};
const src = {};
let i = 1;
for (const e of entries) {
  try {
    const input = await sharp(e.file).resize(CELL, CELL, { fit: 'cover' }).toBuffer();
    composites.push({ input, left: (i % cols) * CELL, top: Math.floor(i / cols) * CELL });
    index[e.key] = i++;
    src[e.key] = e.src;
  } catch (err) {
    console.warn(`skip ${e.key}: ${err.message}`);
  }
}

const dir = path.join(ROOT, 'public', 'atlas');
await fs.mkdir(dir, { recursive: true });
// The image the current (soon previous) index names: an index without `image` predates versioning and uses articles.jpg.
let previous = null;
try {
  previous = JSON.parse(await fs.readFile(path.join(dir, 'articles.json'), 'utf8')).image ?? 'articles.jpg';
} catch {
  // first build
}
const jpeg = await sharp({ create: { width: size, height: size, channels: 3, background: '#000000' } })
  .composite(composites)
  .jpeg({ quality: 72, mozjpeg: true })
  .toBuffer();
const image = `articles-${createHash('sha256').update(jpeg).digest('hex').slice(0, 12)}.jpg`;
await fs.writeFile(path.join(dir, image), jpeg);
await fs.writeFile(path.join(dir, 'articles.json'), JSON.stringify({ cell: CELL, cols, size, image, index, src }));
// Keep the new image and the previous one; older atlas images have no index left that names them.
for (const f of await fs.readdir(dir)) {
  if (/^articles(-[0-9a-f]+)?.jpg$/.test(f) && f !== image && f !== previous) await fs.unlink(path.join(dir, f));
}
console.log(`${i - 1} thumbnails, ${size}x${size}px, ${Math.round(jpeg.length / 1024)} KB -> ${image} (kept previous: ${previous ?? 'none'})`);
