/**
 * WallyPad avatar generator.
 *
 * Writes the fixed set of profile avatars to src/assets/avatars/ as static
 * SVG files, so the app ships them offline with no runtime dependency.
 *
 * Artwork: "Notionists" by Zoish, remixed by DiceBear (https://www.dicebear.com/styles/notionists),
 * licensed CC0 1.0. Generated with @dicebear/core + @dicebear/notionists (MIT).
 *
 * Changing a seed changes that avatar for everyone who picked it, so only
 * append new entries; never edit or reorder existing ones.
 *
 *   npm run avatars
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAvatar } from '@dicebear/core';
import * as notionists from '@dicebear/notionists';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'src', 'assets', 'avatars');

// Brand block colours (see --lime, --sun, --coral, --sky, --cyan, violet-light in styles.css).
const AVATARS = [
  { id: 'np-01', seed: 'Kavindu', background: 'c8db7b' },
  { id: 'np-02', seed: 'Nimal', background: 'ffc94d' },
  { id: 'np-03', seed: 'Amaya', background: 'a9d4ff' },
  { id: 'np-04', seed: 'Sahan', background: 'f9b9b3' },
  { id: 'np-05', seed: 'Dilini', background: '9fd9f2' },
  { id: 'np-06', seed: 'Ruwan', background: 'd9d3fb' },
  { id: 'np-07', seed: 'Tharushi', background: 'e3eeb8' },
  { id: 'np-08', seed: 'Chamath', background: 'ffe7a8' },
  { id: 'np-09', seed: 'Ishara', background: 'd3e8ff' },
  { id: 'np-10', seed: 'Pasindu', background: 'ee5a4e' },
  { id: 'np-11', seed: 'Hiruni', background: 'c8db7b' },
  { id: 'np-12', seed: 'Nadeesha', background: 'a9d4ff' },
];

mkdirSync(outDir, { recursive: true });
for (const { id, seed, background } of AVATARS) {
  const svg = createAvatar(notionists, {
    seed,
    backgroundColor: [background],
    radius: 50,
    size: 96,
  }).toString();
  writeFileSync(join(outDir, `${id}.svg`), svg);
}
console.log(`Wrote ${AVATARS.length} avatars to ${outDir}`);
