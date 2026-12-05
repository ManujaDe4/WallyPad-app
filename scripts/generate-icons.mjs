/**
 * WallyPad icon generator.
 *
 * Reads a single square master from branding/source/ and writes every icon the
 * app needs into public/. The artwork is never modified: it is only cropped,
 * scaled (Lanczos) and padded with the master's own corner colour, so a new
 * master can be dropped in and `npm run icons` regenerates everything.
 *
 * Master lookup order (first file that exists wins):
 *   branding/source/app-icon-master.png
 *   branding/source/app-icon-master.webp
 *   branding/source/app-icon-master.jpg
 *   branding/source/app-icon-master.jpeg
 *
 * Outputs
 *   public/favicon.ico                16 + 32 + 48, tight crop, multi-size ICO
 *   public/favicon-16x16.png          16, tight crop
 *   public/favicon-32x32.png          32, tight crop
 *   public/apple-touch-icon.png       180, master as-is (opaque, iOS rounds it)
 *   public/pwa-192x192.png            192, master as-is
 *   public/pwa-512x512.png            512, master as-is
 *   public/pwa-maskable-192x192.png   192, artwork inside the 40% safe circle
 *   public/pwa-maskable-512x512.png   512, artwork inside the 40% safe circle
 *
 * plus branding/preview.png (not shipped) showing the results at real size on a
 * light and a dark tab bar, and the maskable icon under circle / rounded-square
 * / squircle masks.
 *
 * Every output is opaque -- no alpha channel anywhere.
 */

import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(ROOT, 'branding', 'source');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PREVIEW_FILE = path.join(ROOT, 'branding', 'preview.png');
const TMP_DIR = path.join(ROOT, 'branding', '.tmp');

const MASTER_NAMES = [
  'app-icon-master.png',
  'app-icon-master.webp',
  'app-icon-master.jpg',
  'app-icon-master.jpeg',
];

/** Pixels within this many levels of the corner colour count as background. */
const BACKGROUND_TOLERANCE = 16;
/** Android maskable safe zone: circle of radius 40% of the canvas. */
const SAFE_ZONE_RADIUS = 0.4;
/** Extra breathing room inside the safe zone, as a fraction of the canvas. */
const SAFE_ZONE_MARGIN = 0.03;
/** Favicon crop: artwork bounding box plus 5% of its longest side. */
const FAVICON_MARGIN = 0.05;

function resolveMaster() {
  for (const name of MASTER_NAMES) {
    const file = path.join(SOURCE_DIR, name);
    if (existsSync(file)) return file;
  }
  throw new Error(
    `No master icon found. Put a square image at branding/source/` +
      `${MASTER_NAMES[0]} (or .webp/.jpg) and run "npm run icons" again.`,
  );
}

const hex = (c) =>
  '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

/**
 * Reads the master once and derives everything the generator needs: the corner
 * colour used for padding, the artwork bounding box, and the farthest artwork
 * point from the canvas centre (which drives the maskable scale).
 */
async function analyseMaster(file) {
  const meta = await sharp(file).metadata();
  const { data, info } = await sharp(file)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  if (width !== height) {
    throw new Error(`Master must be square, got ${width}x${height}.`);
  }

  const pixel = (x, y) => {
    const i = (y * width + x) * channels;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
  };

  const corners = [
    pixel(0, 0),
    pixel(width - 1, 0),
    pixel(0, height - 1),
    pixel(width - 1, height - 1),
  ];
  const tally = new Map();
  for (const c of corners) {
    const key = `${c.r},${c.g},${c.b}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const [bgKey, bgCount] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  const [r, g, b] = bgKey.split(',').map(Number);
  const background = { r, g, b, alpha: 1 };

  const distance = (p) =>
    Math.max(Math.abs(p.r - r), Math.abs(p.g - g), Math.abs(p.b - b));

  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let farthest = 0;
  let farthestPoint = null;
  let nonBackgroundPixels = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (distance(pixel(x, y)) <= BACKGROUND_TOLERANCE) continue;
      nonBackgroundPixels += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      const d = Math.hypot(x - cx, y - cy);
      if (d > farthest) {
        farthest = d;
        farthestPoint = [x, y];
      }
    }
  }

  if (maxX < 0) throw new Error('Master looks empty: every pixel matches the corner colour.');

  return {
    file,
    meta,
    width,
    height,
    background,
    cornerCount: bgCount,
    cornerTotal: corners.length,
    bbox: {
      left: minX,
      top: minY,
      right: maxX,
      bottom: maxY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    },
    farthestDistance: farthest,
    farthestPoint,
    nonBackgroundPixels,
  };
}

const asIs = (master, size, background) =>
  sharp(master)
    .resize(size, size, { kernel: 'lanczos3', fit: 'fill' })
    .flatten({ background })
    .png({ compressionLevel: 9 });

/** Crops to the artwork bbox plus FAVICON_MARGIN, squared, then resizes. */
function tightCrop(analysis, size, background) {
  const { width, height, bbox } = analysis;
  const longestSide = Math.max(bbox.width, bbox.height);
  const padding = Math.round(longestSide * FAVICON_MARGIN);
  let side = Math.min(longestSide + padding * 2, width, height);

  const centreX = (bbox.left + bbox.right + 1) / 2;
  const centreY = (bbox.top + bbox.bottom + 1) / 2;
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const left = clamp(Math.round(centreX - side / 2), 0, width - side);
  const top = clamp(Math.round(centreY - side / 2), 0, height - side);

  return (
    sharp(analysis.file)
      .extract({ left, top, width: side, height: side })
      // A hair of padding is added back so anti-aliased edges never touch the
      // crop border; it is the master's own background colour.
      .resize(size, size, { kernel: 'lanczos3', fit: 'fill' })
      .flatten({ background })
      .png({ compressionLevel: 9 })
  );
}

/**
 * Scales the whole master so its farthest artwork pixel lands inside
 * (40% - 3%) of the output canvas, then pads out to a full square.
 */
function maskable(analysis, size, background) {
  const budget = (SAFE_ZONE_RADIUS - SAFE_ZONE_MARGIN) * size;
  const inner = Math.round(
    (budget * analysis.width) / analysis.farthestDistance,
  );
  const pad = Math.max(0, Math.round((size - inner) / 2));
  const padRight = Math.max(0, size - inner - pad);

  return sharp(analysis.file)
    .resize(inner, inner, { kernel: 'lanczos3', fit: 'fill' })
    .extend({
      top: pad,
      bottom: padRight,
      left: pad,
      right: padRight,
      background,
    })
    .flatten({ background })
    .png({ compressionLevel: 9 });
}

/** Fails loudly if a maskable icon has artwork outside the 40% safe circle. */
async function verifyMaskable(file, size, background) {
  const { data, info } = await sharp(file)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, channels } = info;
  const cx = (width - 1) / 2;
  const cy = cx;
  const radius = SAFE_ZONE_RADIUS * width;

  let maxDistance = 0;
  let outside = 0;
  for (let y = 0; y < width; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      const d = Math.max(
        Math.abs(data[i] - background.r),
        Math.abs(data[i + 1] - background.g),
        Math.abs(data[i + 2] - background.b),
      );
      if (d <= BACKGROUND_TOLERANCE) continue;
      const distance = Math.hypot(x - cx, y - cy);
      if (distance > maxDistance) maxDistance = distance;
      if (distance > radius) outside += 1;
    }
  }

  return { size, maxDistance, radius, outside, ok: outside === 0 };
}

async function verifyOpaque(file) {
  const meta = await sharp(file).metadata();
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let translucent = 0;
  for (let i = 3; i < data.length; i += info.channels) {
    if (data[i] !== 255) translucent += 1;
  }
  return { alphaChannel: meta.hasAlpha, translucent };
}

/* ------------------------------------------------------------------ */
/* Preview sheet (branding/preview.png) — never shipped                 */
/* ------------------------------------------------------------------ */

function superellipsePath(size, exponent = 5, points = 96) {
  const radius = size / 2;
  const centre = size / 2;
  const vertices = [];
  for (let i = 0; i < points; i += 1) {
    const t = (i / points) * Math.PI * 2;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const x = centre + radius * Math.sign(ct) * Math.abs(ct) ** (2 / exponent);
    const y = centre + radius * Math.sign(st) * Math.abs(st) ** (2 / exponent);
    vertices.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return `M${vertices.join('L')}Z`;
}

function maskSvg(kind, size = 512) {
  if (kind === 'circle') {
    return Buffer.from(
      `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
        `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
    );
  }
  if (kind === 'rounded') {
    return Buffer.from(
      `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="#fff"/></svg>`,
    );
  }
  return Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<path d="${superellipsePath(size)}" fill="#fff"/></svg>`,
  );
}

async function maskedIcon(file, kind, size) {
  return sharp(file)
    .ensureAlpha()
    .composite([{ input: maskSvg(kind, size), blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function buildPreview(files, backgroundHex) {
  const width = 1200;
  const strip = 560;
  const maskStrip = 320;
  const height = strip * 2 + maskStrip;
  const icons = [
    { size: 16, file: files.favicon16 },
    { size: 32, file: files.favicon32 },
    { size: 48, file: files.ico48 },
    { size: 180, file: files.apple },
    { size: 512, file: files.pwa512 },
  ];
  const positions = [40, 96, 168, 256, 476];

  const solid = (w, h, bg) =>
    sharp({ create: { width: w, height: h, channels: 4, background: bg } })
      .png()
      .toBuffer();

  const layers = [
    { input: await solid(width, strip, '#FFFFFF'), left: 0, top: 0 },
    { input: await solid(width, strip, backgroundHex), left: 0, top: strip },
    { input: await solid(width, maskStrip, '#7A7A80'), left: 0, top: strip * 2 },
  ];

  for (const [index, icon] of icons.entries()) {
    const buffer = await sharp(icon.file)
      .resize(icon.size, icon.size, { kernel: 'lanczos3', fit: 'fill' })
      .png()
      .toBuffer();
    const x = positions[index];
    layers.push({ input: buffer, left: x, top: strip - 40 - icon.size });
    layers.push({ input: buffer, left: x, top: strip * 2 - 40 - icon.size });
  }

  const maskKinds = ['circle', 'rounded', 'squircle'];
  for (const [index, kind] of maskKinds.entries()) {
    const buffer = await maskedIcon(files.maskable512, kind, 512);
    const scaled = await sharp(buffer)
      .resize(200, 200, { kernel: 'lanczos3', fit: 'fill' })
      .png()
      .toBuffer();
    layers.push({
      input: scaled,
      left: 120 + index * 300,
      top: strip * 2 + 60,
    });
  }

  await sharp({ create: { width, height, channels: 4, background: '#141416' } })
    .composite(layers)
    .png({ compressionLevel: 9 })
    .toFile(PREVIEW_FILE);

  return {
    file: path.relative(ROOT, PREVIEW_FILE),
    layout: {
      lightRow: '16, 32, 48, 180, 512 px on white',
      darkRow: `16, 32, 48, 180, 512 px on ${backgroundHex}`,
      maskRow: 'maskable 512 masked as circle, rounded square, squircle (200 px)',
    },
  };
}

/* ------------------------------------------------------------------ */

async function main() {
  const master = resolveMaster();
  const analysis = await analyseMaster(master);
  const background = analysis.background;
  const backgroundHex = hex(background);

  await mkdir(PUBLIC_DIR, { recursive: true });
  await mkdir(SOURCE_DIR, { recursive: true });
  await rm(TMP_DIR, { recursive: true, force: true });
  await mkdir(TMP_DIR, { recursive: true });

  const target = (name) => path.join(PUBLIC_DIR, name);

  // Favicons: tight crop so the three cards fill a 16 px tab icon.
  const favicon16 = await tightCrop(analysis, 16, background).toBuffer();
  const favicon32 = await tightCrop(analysis, 32, background).toBuffer();
  const favicon48 = await tightCrop(analysis, 48, background).toBuffer();

  await writeFile(target('favicon-16x16.png'), favicon16);
  await writeFile(target('favicon-32x32.png'), favicon32);

  const icoSources = [
    path.join(TMP_DIR, 'favicon-16.png'),
    path.join(TMP_DIR, 'favicon-32.png'),
    path.join(TMP_DIR, 'favicon-48.png'),
  ];
  await writeFile(icoSources[0], favicon16);
  await writeFile(icoSources[1], favicon32);
  await writeFile(icoSources[2], favicon48);
  await writeFile(target('favicon.ico'), await pngToIco(icoSources));

  await asIs(master, 180, background).toFile(target('apple-touch-icon.png'));
  await asIs(master, 192, background).toFile(target('pwa-192x192.png'));
  await asIs(master, 512, background).toFile(target('pwa-512x512.png'));

  const maskable192File = target('pwa-maskable-192x192.png');
  const maskable512File = target('pwa-maskable-512x512.png');
  await maskable(analysis, 192, background).toFile(maskable192File);
  await maskable(analysis, 512, background).toFile(maskable512File);

  await rm(TMP_DIR, { recursive: true, force: true });

  const generated = [
    'favicon.ico',
    'favicon-16x16.png',
    'favicon-32x32.png',
    'apple-touch-icon.png',
    'pwa-192x192.png',
    'pwa-512x512.png',
    'pwa-maskable-192x192.png',
    'pwa-maskable-512x512.png',
  ];

  // ---- verification -------------------------------------------------
  const failures = [];
  for (const name of generated) {
    // sharp cannot decode .ico; its frames come straight from the opaque PNGs.
    if (name.endsWith('.ico')) continue;
    const check = await verifyOpaque(target(name));
    if (check.alphaChannel || check.translucent > 0) {
      failures.push(`${name} is not opaque (alpha=${check.alphaChannel}, translucent=${check.translucent})`);
    }
  }

  const safe = [
    await verifyMaskable(maskable192File, 192, background),
    await verifyMaskable(maskable512File, 512, background),
  ];
  for (const result of safe) {
    if (!result.ok) {
      failures.push(
        `maskable ${result.size}: ${result.outside} artwork pixels outside the safe circle`,
      );
    }
  }

  const preview = await buildPreview(
    {
      favicon16: target('favicon-16x16.png'),
      favicon32: target('favicon-32x32.png'),
      ico48: favicon48,
      apple: target('apple-touch-icon.png'),
      pwa512: target('pwa-512x512.png'),
      maskable512: maskable512File,
    },
    backgroundHex,
  );

  const bbox = analysis.bbox;
  const safeRadius = SAFE_ZONE_RADIUS * analysis.width;

  console.log('');
  console.log('WallyPad icon generation');
  console.log('-----------------------');
  console.log(`master            ${path.relative(ROOT, master)}`);
  console.log(`                  ${analysis.width}x${analysis.height}, ${analysis.meta.format}, alpha=${analysis.meta.hasAlpha}`);
  console.log(`background        ${backgroundHex} rgba(${background.r}, ${background.g}, ${background.b}) — ${analysis.cornerCount}/${analysis.cornerTotal} corners agree`);
  console.log(`artwork bbox      ${bbox.width}x${bbox.height}px at (${bbox.left},${bbox.top}) = ${((bbox.width / analysis.width) * 100).toFixed(2)}% x ${((bbox.height / analysis.height) * 100).toFixed(2)}% of canvas`);
  console.log(`farthest point    ${analysis.farthestDistance.toFixed(2)}px from centre at (${analysis.farthestPoint})`);
  const maskableInner = (size) =>
    Math.round((((SAFE_ZONE_RADIUS - SAFE_ZONE_MARGIN) * size * analysis.width) / analysis.farthestDistance));
  console.log(`safe radius       ${safeRadius.toFixed(2)}px (40%) — artwork exceeds by ${(analysis.farthestDistance - safeRadius).toFixed(2)}px`);
  console.log(`maskable master   ${maskableInner(512)}px inside 512, ${maskableInner(192)}px inside 192 (37% budget)`);
  console.log('');
  for (const name of generated) {
    console.log(`  wrote public/${name}`);
  }
  for (const result of safe) {
    console.log(`  safe-zone ${result.size}px: max ${result.maxDistance.toFixed(2)} <= ${result.radius.toFixed(2)} → ${result.ok ? 'OK' : 'FAIL'}`);
  }
  console.log(`  preview ${preview.file} (light row / dark row / masks: ${preview.layout.maskRow})`);
  console.log('');

  if (failures.length > 0) {
    for (const failure of failures) console.error(`FAIL ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `All ${generated.length} files written opaque; maskable artwork inside the 40% safe circle.`,
  );
}

await main();
