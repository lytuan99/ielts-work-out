// IELTS WorkOut: local server. Run with `node server.js`, then open http://localhost:<port>.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const content = require('./lib/content');
const dbLib = require('./lib/db');
const ai = require('./lib/ai');

const ROOT = __dirname;
const CONFIG_FILE = path.join(ROOT, 'config.json');
const DEFAULT_CONFIG = { port: 4300, dataDir: './data', passThreshold: 100, claudeCommand: 'claude', claudeModel: 'sonnet' };
const STEPS = ['test', 'review', 'listen', 'dictation', 'summary', 'retest', 'done'];

function loadConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { /* first run */ }
  cfg = { ...DEFAULT_CONFIG, ...cfg };
  if (!fs.existsSync(CONFIG_FILE)) fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n');
  return cfg;
}
let config = loadConfig();
const resolveDataDir = (d) => path.resolve(ROOT, d.replace(/^~(?=$|\/)/, process.env.HOME || '~'));
let dataDir = resolveDataDir(config.dataDir);
let db = dbLib.open(dataDir);
const C = content.load();
const now = () => new Date().toISOString();
const claudeOpts = () => ({ command: config.claudeCommand, model: config.claudeModel });

// ---------- helpers ----------
function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const all = (sql, ...a) => db.prepare(sql).all(...a);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

function getProgress(key) {
  return get('SELECT * FROM progress WHERE section_key = ?', key) || { section_key: key, step: 'test', passed: 0, passed_at: null };
}
function setStep(key, step, extra = {}) {
  const p = getProgress(key);
  const passed = extra.passed ?? p.passed;
  const passedAt = extra.passed ? now() : p.passed_at;
  run(`INSERT INTO progress (section_key, step, passed, passed_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(section_key) DO UPDATE SET step = excluded.step, passed = excluded.passed, passed_at = excluded.passed_at`,
  key, step, passed ? 1 : 0, passedAt);
}

function sectionPayload(s, withAnswers) {
  const tr = withAnswers ? Object.fromEntries(all('SELECT qid, text FROM explanations_en').map((r) => [r.qid, r.text])) : {};
  return {
    key: s.key, title: s.title, number: s.number, testNumber: s.testNumber,
    audio: `/audio/${s.audio.file}`,
    dictationAudio: s.dictationAudio ? `/audio/${s.dictationAudio.file}` : null,
    sentences: s.sentences,
    timed: s.timed,
    videos: withAnswers ? s.videos : [],
    collection: s.collection,
    transcriptHtml: withAnswers ? s.transcriptHtml : null,
    groups: s.groups.map((g) => ({
      instructionsHtml: g.instructionsHtml, type: g.type,
      questions: g.questions.map((q) => {
        const base = { qid: q.qid, number: q.number, text: q.text, inputType: q.inputType, options: q.options, type: q.type };
        if (!withAnswers) return base;
        return { ...base, answer: q.answer, excerpt: q.excerpt, keywords: q.keywords, explanation: tr[q.qid] || null, hasExplanation: !!q.explanationVi, video: q.video };
      }),
    })),
  };
}

function attemptWithAnswers(id) {
  const a = get('SELECT * FROM attempts WHERE id = ?', id);
  if (!a) return null;
  a.answers = all('SELECT * FROM answers WHERE attempt_id = ? ORDER BY number', id);
  return a;
}

function words(s) {
  return String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').split(/\s+/).filter(Boolean);
}
// Longest common subsequence: which reference words the typed text got.
function matchWords(ref, typed) {
  const n = ref.length; const m = typed.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = ref[i] === typed[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const hit = new Array(n).fill(false);
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (ref[i] === typed[j]) { hit[i] = true; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return hit;
}

function overview() {
  const firsts = {}; const lasts = {};
  for (const a of all('SELECT * FROM attempts ORDER BY id')) {
    if (a.kind === 'test' && !firsts[a.section_key]) firsts[a.section_key] = a;
    lasts[a.section_key] = a;
  }
  return C.tests.map((t) => ({
    id: t.id, number: t.number, collection: t.collection, title: t.title,
    sections: t.sections.map((s) => {
      const p = getProgress(s.key);
      const f = firsts[s.key]; const l = lasts[s.key];
      return { key: s.key, number: s.number, step: p.step, passed: !!p.passed,
        first: f ? { correct: f.correct, total: f.total } : null,
        last: l ? { correct: l.correct, total: l.total, kind: l.kind } : null };
    }),
  }));
}

function dashboard() {
  const attempts = all('SELECT * FROM attempts ORDER BY id');
  const bySection = {};
  for (const s of Object.values(C.sections)) bySection[s.key] = { key: s.key, title: s.title, attempts: [], dictation: [], summaries: [], passed: !!getProgress(s.key).passed };
  for (const a of attempts) bySection[a.section_key]?.attempts.push({ kind: a.kind, correct: a.correct, total: a.total, at: a.submitted_at });
  for (const r of all('SELECT * FROM dictation_runs ORDER BY id')) bySection[r.section_key]?.dictation.push({ pct: r.words_total ? Math.round((100 * r.words_correct) / r.words_total) : 0, at: r.created_at });
  for (const r of all('SELECT section_key, version, score, created_at FROM summaries ORDER BY id')) bySection[r.section_key]?.summaries.push({ version: r.version, score: r.score, at: r.created_at });

  // Accuracy by question type and wrong-answer reasons: first attempt of each section only.
  const firstIds = new Set();
  const seen = new Set();
  for (const a of attempts) if (a.kind === 'test' && !seen.has(a.section_key)) { seen.add(a.section_key); firstIds.add(a.id); }
  const types = {}; const reasons = {};
  for (const r of all('SELECT * FROM answers')) {
    const q = C.questions[r.qid];
    if (!q) continue;
    if (firstIds.has(r.attempt_id)) {
      const t = (types[q.type] ||= { type: q.type, correct: 0, total: 0 });
      t.total++; if (r.is_correct) t.correct++;
    }
    if (!r.is_correct && r.reason) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
  }
  return {
    sections: Object.values(bySection).filter((s) => s.attempts.length || s.dictation.length || s.summaries.length),
    types: Object.values(types).sort((a, b) => a.correct / a.total - b.correct / b.total),
    reasons: Object.entries(reasons).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

// ---------- API ----------
async function api(req, res, parts, url) {
  const m = req.method;
  const [, , a, b, c] = parts; // /api/a/b/c

  if (a === 'overview' && m === 'GET') return send(res, 200, overview());
  if (a === 'dashboard' && m === 'GET') return send(res, 200, dashboard());

  if (a === 'settings') {
    if (m === 'GET') return send(res, 200, { ...config, dataDirResolved: dataDir });
    if (m === 'PUT') {
      const body = await readBody(req);
      const next = { ...config };
      if (body.dataDir !== undefined) next.dataDir = String(body.dataDir).trim() || DEFAULT_CONFIG.dataDir;
      if (body.passThreshold !== undefined) next.passThreshold = Math.min(100, Math.max(1, Number(body.passThreshold) || 100));
      if (body.claudeModel !== undefined) next.claudeModel = String(body.claudeModel).trim();
      if (body.claudeCommand !== undefined) next.claudeCommand = String(body.claudeCommand).trim() || 'claude';
      const newDir = resolveDataDir(next.dataDir);
      if (newDir !== dataDir) {
        const newDb = dbLib.open(newDir);
        db.close(); db = newDb; dataDir = newDir;
      }
      config = next;
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + '\n');
      return send(res, 200, { ...config, dataDirResolved: dataDir });
    }
  }

  if (a === 'sections' && b) {
    const s = C.sections[b];
    if (!s) return send(res, 404, { error: 'Unknown section' });

    if (!c && m === 'GET') return send(res, 200, sectionPayload(s, url.searchParams.get('answers') === '1'));

    if (c === 'state' && m === 'GET') {
      const attempts = all('SELECT * FROM attempts WHERE section_key = ? ORDER BY id', b);
      const lastId = attempts.length ? attempts[attempts.length - 1].id : null;
      const lastTestId = [...attempts].reverse().find((x) => x.kind === 'test')?.id;
      return send(res, 200, {
        progress: getProgress(b), passThreshold: config.passThreshold, steps: STEPS,
        attempts,
        lastAttempt: lastId ? attemptWithAnswers(lastId) : null,
        lastTest: lastTestId ? attemptWithAnswers(lastTestId) : null,
        dictationRuns: all('SELECT * FROM dictation_runs WHERE section_key = ? ORDER BY id', b),
        summaries: all('SELECT * FROM summaries WHERE section_key = ? ORDER BY version', b).map((x) => ({ ...x, feedback: x.feedback ? JSON.parse(x.feedback) : null })),
        notes: get('SELECT content, updated_at FROM notes WHERE section_key = ?', b) || null,
      });
    }

    if (c === 'attempts' && m === 'POST') {
      const body = await readBody(req);
      const kind = body.kind === 'retest' ? 'retest' : 'test';
      const answers = body.answers || {};
      const result = content.grade(s, answers);
      const qs = s.groups.flatMap((g) => g.questions);
      const correct = qs.filter((q) => result[q.qid]).length;
      const info = run('INSERT INTO attempts (section_key, kind, submitted_at, duration_sec, correct, total) VALUES (?, ?, ?, ?, ?, ?)',
        b, kind, now(), Math.round(Number(body.durationSec) || 0), correct, qs.length);
      const id = Number(info.lastInsertRowid);
      const ins = db.prepare('INSERT INTO answers (attempt_id, qid, number, given, is_correct) VALUES (?, ?, ?, ?, ?)');
      for (const q of qs) ins.run(id, q.qid, q.number, answers[q.qid] == null ? '' : String(answers[q.qid]), result[q.qid] ? 1 : 0);
      let passed = null;
      if (kind === 'test') {
        if (getProgress(b).step === 'test') setStep(b, 'review');
      } else {
        passed = (100 * correct) / qs.length >= config.passThreshold;
        setStep(b, passed ? 'done' : 'dictation', passed ? { passed: true } : {});
      }
      return send(res, 200, { attempt: attemptWithAnswers(id), passed, passThreshold: config.passThreshold });
    }

    if (c === 'step' && m === 'POST') {
      const body = await readBody(req);
      if (!STEPS.includes(body.step)) return send(res, 400, { error: 'Bad step' });
      setStep(b, body.step);
      return send(res, 200, getProgress(b));
    }

    if (c === 'dictation' && m === 'POST') {
      const body = await readBody(req);
      const lines = Array.isArray(body.lines) ? body.lines : [];
      let total = 0; let hit = 0;
      const results = s.sentences.map((sen, i) => {
        const ref = words(sen.text);
        const typed = words(lines[i]);
        const flags = typed.length ? matchWords(ref, typed) : ref.map(() => false);
        if (typed.length) { total += ref.length; hit += flags.filter(Boolean).length; }
        return { idx: i, flags, attempted: typed.length > 0 };
      });
      const info = run('INSERT INTO dictation_runs (section_key, created_at, words_total, words_correct) VALUES (?, ?, ?, ?)', b, now(), total, hit);
      const id = Number(info.lastInsertRowid);
      const ins = db.prepare('INSERT INTO dictation_lines (run_id, idx, typed) VALUES (?, ?, ?)');
      lines.forEach((t, i) => { if (t) ins.run(id, i, String(t)); });
      return send(res, 200, { runId: id, total, correct: hit, results });
    }

    if (c === 'summaries' && m === 'POST') {
      const body = await readBody(req);
      const text = String(body.content || '').trim();
      if (!text) return send(res, 400, { error: 'Summary is empty' });
      const v = (get('SELECT MAX(version) AS v FROM summaries WHERE section_key = ?', b).v || 0) + 1;
      const info = run('INSERT INTO summaries (section_key, version, content, created_at) VALUES (?, ?, ?, ?)', b, v, text, now());
      return send(res, 200, get('SELECT * FROM summaries WHERE id = ?', Number(info.lastInsertRowid)));
    }

    if (c === 'notes' && m === 'PUT') {
      const body = await readBody(req);
      run(`INSERT INTO notes (section_key, content, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(section_key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`, b, String(body.content || ''), now());
      return send(res, 200, { ok: true });
    }

    if (c === 'translate' && m === 'POST') {
      const have = new Set(all('SELECT qid FROM explanations_en').map((r) => r.qid));
      const missing = s.groups.flatMap((g) => g.questions).filter((q) => q.explanationVi && !have.has(q.qid));
      if (missing.length) {
        const out = await ai.translateExplanations(missing, claudeOpts());
        const ins = db.prepare('INSERT OR REPLACE INTO explanations_en (qid, text, created_at) VALUES (?, ?, ?)');
        for (const [qid, text] of Object.entries(out)) ins.run(qid, text, now());
      }
      return send(res, 200, { translated: missing.length });
    }
  }

  if (a === 'attempts' && b && m === 'GET') {
    const at = attemptWithAnswers(Number(b));
    return at ? send(res, 200, at) : send(res, 404, { error: 'Unknown attempt' });
  }

  if (a === 'answers' && m === 'PATCH') {
    const body = await readBody(req);
    run('UPDATE answers SET reason = ?, note = ? WHERE attempt_id = ? AND qid = ?', body.reason || null, body.note || null, Number(body.attemptId), String(body.qid));
    return send(res, 200, { ok: true });
  }

  if (a === 'summaries' && b && c === 'grade' && m === 'POST') {
    const row = get('SELECT * FROM summaries WHERE id = ?', Number(b));
    if (!row) return send(res, 404, { error: 'Unknown summary' });
    const fb = await ai.gradeSummary(C.sections[row.section_key], row.content, claudeOpts());
    const score = Number(fb.score);
    run('UPDATE summaries SET score = ?, feedback = ? WHERE id = ?', Number.isFinite(score) ? score : null, JSON.stringify(fb), row.id);
    return send(res, 200, { ...row, score, feedback: fb });
  }

  return send(res, 404, { error: 'Not found' });
}

// ---------- static + audio ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', 'text/plain');
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && type === 'audio/mpeg') {
      const [s0, e0] = range.replace('bytes=', '').split('-');
      const start = Number(s0); const end = e0 ? Number(e0) : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  });
}

function serveAudio(req, res, name) {
  const safe = path.basename(name);
  const local = path.join(dataDir, 'audio', safe);
  if (fs.existsSync(local)) return serveFile(req, res, local);
  const s = Object.values(C.sections).find((x) => x.audio.file === safe || x.dictationAudio?.file === safe);
  if (!s) return send(res, 404, 'Not found', 'text/plain');
  const remote = s.audio.file === safe ? s.audio.remote : s.dictationAudio.remote;
  res.writeHead(302, { Location: remote });
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/');
  try {
    if (parts[1] === 'api') return await api(req, res, parts, url);
    if (parts[1] === 'audio') return serveAudio(req, res, decodeURIComponent(parts[2] || ''));
    const rel = url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    const file = path.join(ROOT, 'public', rel);
    if (!file.startsWith(path.join(ROOT, 'public'))) return send(res, 403, 'Forbidden', 'text/plain');
    return serveFile(req, res, file);
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: e.message });
  }
});

server.listen(config.port, '127.0.0.1', () => {
  console.log(`IELTS WorkOut running at http://localhost:${config.port}`);
  console.log(`Learning data: ${dataDir}`);
});
