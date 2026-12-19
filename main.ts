// main.ts — hand-in program for the Dawn Patrol entry.
// Copies game/ and screenshots/ into the output directory (MAKEFUN_OUTPUT_DIR
// outside the grader, /output inside it) and writes dossier.json with the
// kit's buildDossier. Files are read as bytes and written fresh: the grader
// mounts the repository read-only, so copying modes would poison the output.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTreeFresh(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  const entries = readdirSync(fromDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(fromDir, entry.name);
    const to = join(toDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeFresh(from, to);
    } else if (entry.isFile()) {
      writeFileSync(to, readFileSync(from));
    }
  }
}

mkdirSync(outputDir, { recursive: true });
copyTreeFresh(join(repoRoot, 'game'), join(outputDir, 'game'));
copyTreeFresh(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

// A short receipt for whoever ran us by hand.
const gameFiles = readdirSync(join(outputDir, 'game'), { recursive: true })
  .filter((p) => statSync(join(outputDir, 'game', String(p))).isFile()).length;
console.log(`Dawn Patrol handed in: ${gameFiles} game files, dossier ${dossier.length} bytes -> ${relative(process.cwd(), outputDir) || outputDir}`);
