// Translates every answer explanation into English up front with Claude Code (`claude -p`).
// Optional: the app also does this per section the first time you open Review.
// Usage: node scripts/translate-explanations.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const content = require('../lib/content');
const dbLib = require('../lib/db');
const ai = require('../lib/ai');

const ROOT = path.join(__dirname, '..');
let cfg = { dataDir: './data', claudeCommand: 'claude', claudeModel: 'sonnet' };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')) }; } catch { /* defaults */ }
const dataDir = path.resolve(ROOT, cfg.dataDir.replace(/^~(?=$|\/)/, process.env.HOME || '~'));

(async () => {
  const C = content.load();
  const db = dbLib.open(dataDir);
  const have = new Set(db.prepare('SELECT qid FROM explanations_en').all().map((r) => r.qid));
  const ins = db.prepare('INSERT OR REPLACE INTO explanations_en (qid, text, created_at) VALUES (?, ?, ?)');
  for (const s of Object.values(C.sections)) {
    const missing = s.groups.flatMap((g) => g.questions).filter((q) => q.explanationVi && !have.has(q.qid));
    if (!missing.length) { console.log(`${s.title}: done already`); continue; }
    process.stdout.write(`${s.title}: translating ${missing.length}… `);
    try {
      const out = await ai.translateExplanations(missing, { command: cfg.claudeCommand, model: cfg.claudeModel });
      for (const [qid, text] of Object.entries(out)) ins.run(qid, text, new Date().toISOString());
      console.log(`ok (${Object.keys(out).length})`);
    } catch (e) {
      console.log(`failed: ${e.message}`);
    }
  }
  db.close();
})();
