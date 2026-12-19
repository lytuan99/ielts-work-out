// Downloads all section and dictation audio into <dataDir>/audio so the app plays local files only.
// Usage: npm run audio   (safe to run again: files you already have are skipped)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const content = require('../lib/content');

const ROOT = path.join(__dirname, '..');
let cfg = { dataDir: './data' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')) }; } catch { /* defaults */ }
const dataDir = path.resolve(ROOT, cfg.dataDir.replace(/^~(?=$|\/)/, process.env.HOME || '~'));
const outDir = path.join(dataDir, 'audio');
fs.mkdirSync(outDir, { recursive: true });

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Referer: 'https://study4.com/',
  Accept: 'audio/*,*/*;q=0.8',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      const type = res.headers.get('content-type') || '';
      if (res.ok && !/text\/html/.test(type)) return Buffer.from(await res.arrayBuffer());
      last = `HTTP ${res.status} ${type}`;
      if (res.status === 404) break;
    } catch (e) { last = e.message; }
    await sleep(2000 * (i + 1));
  }
  throw new Error(last);
}

(async () => {
  const C = content.load();
  const seen = new Set();
  const files = Object.values(C.sections).flatMap((s) => [s.audio, s.dictationAudio].filter(Boolean))
    .filter((f) => !seen.has(f.file) && seen.add(f.file));
  const failed = [];
  let saved = 0;
  for (const [i, f] of files.entries()) {
    const tag = `[${i + 1}/${files.length}]`;
    const dest = path.join(outDir, f.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 10000) { console.log(`${tag} have ${f.file}`); continue; }
    try {
      const buf = await get(f.remote);
      fs.writeFileSync(dest + '.part', buf);
      fs.renameSync(dest + '.part', dest);
      saved++;
      console.log(`${tag} saved ${f.file} (${(buf.length / 1048576).toFixed(1)} MB)`);
      await sleep(400);
    } catch (e) {
      failed.push(`${f.file}  ${f.remote}  (${e.message})`);
      console.error(`${tag} FAILED ${f.file}: ${e.message}`);
    }
  }
  console.log(`\nDone. Saved ${saved} new file(s). ${files.length - failed.length}/${files.length} files are now in ${outDir}`);
  if (failed.length) { console.log(`\n${failed.length} failed (run "npm run audio" again later):\n` + failed.join('\n')); process.exitCode = 1; }
})();
