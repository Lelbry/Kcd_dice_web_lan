#!/usr/bin/env node
// npm run dice-art — check docs/DICE_ART_MANIFEST.json and rebuild public/js/dice-art.js.
import { writeFileSync } from 'node:fs';
import { compileDiceArt, readManifest, renderModule, OUTPUT_PATH } from './dice-art-core.js';

const { art, errors, drafts } = compileDiceArt(readManifest());
if (errors.length) {
  console.error(`Манифест не собран, ошибок: ${errors.length}`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
writeFileSync(OUTPUT_PATH, renderModule(art));
console.log(`public/js/dice-art.js: готово костей — ${Object.keys(art).length}, черновиков — ${drafts.length}`);
