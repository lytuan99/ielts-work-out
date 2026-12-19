// Packs the app for another computer: code + lesson content only.
// Left out: practice history, audio, .env. Usage: npm run pack   (needs the `zip` command: macOS / Linux)
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const dbLib = require('../lib/db');

const ROOT = path.join(__dirname, '..');
const NAME = 'IeltsWorkOut';
// Only what is listed here goes into the zip, so new private files are never packed by accident.
const INCLUDE = ['server.js', 'package.json', 'README.md', 'HUONG-DAN-CAI-DAT.md', 'lib', 'public', 'scripts', 'data/source'];

let cfg = { dataDir: './data' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')) }; } catch { /* defaults */ }
const dataDir = path.resolve(ROOT, cfg.dataDir.replace(/^~(?=$|\/)/, os.homedir()));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ieltsworkout-pack-'));
try {
  const stage = path.join(tmp, NAME);
  for (const item of INCLUDE) {
    fs.cpSync(path.join(ROOT, item), path.join(stage, item), {
      recursive: true,
      filter: (src) => src === path.join(ROOT, item) || !path.basename(src).startsWith('.'),
    });
  }
  // The new computer keeps its data inside its own folder.
  const config = { ...cfg, dataDir: './data', claudeCommand: 'claude' };
  fs.writeFileSync(path.join(stage, 'config.json'), JSON.stringify(config, null, 2) + '\n');

  // English explanations are lesson content but live in the practice DB: copy that one table into a new, empty DB.
  let translated = 0;
  const srcDb = path.join(dataDir, 'ieltsworkout.db');
  if (fs.existsSync(srcDb)) {
    const src = new DatabaseSync(srcDb, { readOnly: true });
    const rows = src.prepare('SELECT qid, text, created_at FROM explanations_en').all();
    src.close();
    const out = dbLib.open(path.join(stage, 'data'));
    const ins = out.prepare('INSERT INTO explanations_en (qid, text, created_at) VALUES (?, ?, ?)');
    for (const r of rows) ins.run(r.qid, r.text, r.created_at);
    out.exec('PRAGMA journal_mode = DELETE'); // one self-contained file, no -wal / -shm
    out.close();
    translated = rows.length;
  }

  const dist = path.join(ROOT, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const zip = path.join(dist, `${NAME}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-rqX', zip, NAME], { cwd: tmp, stdio: 'inherit' });
  console.log(`Created ${zip} (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB), including ${translated} translated explanations.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
