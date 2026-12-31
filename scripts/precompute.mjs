import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import adapter from '../server/server.js';

const { generateTryOn, localPhoto } = adapter;
const root = new URL('../', import.meta.url);
const resultsDir = new URL('data/results/', root);
const manifest = new URL('data/results.json', root);

async function readJson(relative) {
  return JSON.parse(await readFile(new URL(relative, root), 'utf8'));
}

async function main() {
  const key = process.env.CLOTHSY_API_KEY;
  if (!key) throw new Error('Set CLOTHSY_API_KEY before running precompute.');

  const [pairs, listings, models, results] = await Promise.all([
    readJson('scripts/pairs.json'), readJson('data/listings.json'),
    readJson('data/models.json'), readJson('data/results.json')
  ]);
  await mkdir(resultsDir, { recursive: true });

  let failures = 0;
  for (const { modelId, listingId } of pairs) {
    const pair = modelId + '|' + listingId;
    try {
      const model = models.find(entry => entry.id === modelId);
      const listing = listings.find(entry => entry.id === listingId);
      if (!model || !listing || !/^m\d+$/.test(modelId) || !/^g\d+$/.test(listingId)) {
        throw new Error('Unknown model or listing.');
      }
      const url = await generateTryOn({
        key, title: listing.title,
        person: await localPhoto('models', modelId),
        listingId
      });
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error('Download returned HTTP ' + response.status);
      const image = Buffer.from(await response.arrayBuffer());
      const jpeg = image.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
      const png = image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      if (!jpeg && !png) throw new Error('Result is neither JPEG nor PNG.');
      const filename = modelId + '__' + listingId + '.jpg';
      // Preserve the vendor image bytes. Browsers also decode PNG files at these demo paths.
      const target = new URL(filename, resultsDir);
      const staged = new URL(filename + '.tmp', resultsDir);
      await writeFile(staged, image);
      await rename(staged, target);
      results[pair] = 'data/results/' + filename;
      const stagedManifest = new URL(manifest.href + '.tmp');
      await writeFile(stagedManifest, JSON.stringify(results, null, 2) + '\n');
      await rename(stagedManifest, manifest);
      console.log('Saved ' + pair + ' to ' + fileURLToPath(target));
    } catch (error) {
      failures++;
      console.error(pair + ' — ' + error.message);
    }
  }
  if (failures) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
