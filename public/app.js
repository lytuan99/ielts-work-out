'use strict';
// IELTS WorkOut front end: plain JS, hash routing.

const $app = document.getElementById('app');
const STEP_TABS = [
  ['test', 'Test'], ['review', 'Review'], ['listen', 'Listen'], ['dictation', 'Dictation'],
  ['summary', 'Summary'], ['retest', 'Retest'], ['history', 'History'],
];
const REASONS = ['Missed it', 'Paraphrase trap', 'Spelling', 'Unknown word', 'Numbers / dates', 'Too slow reading', 'Plural / grammar', 'Other'];

// ---------- utils ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content; };
const fmtTime = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
const pct = (c, t) => (t ? Math.round((100 * c) / t) : 0);

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  del: (k) => localStorage.removeItem(k),
};

// Plays one segment of an <audio> element, optionally looping it.
function segmentPlayer(audio) {
  let end = null; let start = 0; let loop = false; let onStop = null;
  audio.addEventListener('timeupdate', () => {
    if (end != null && audio.currentTime >= end) {
      if (loop) { audio.currentTime = start; } else { audio.pause(); end = null; onStop && onStop(); }
    }
  });
  return {
    play(s, e, cb) { start = s; end = e; onStop = cb; audio.currentTime = s; audio.play(); },
    setLoop(v) { loop = v; },
    stop() { end = null; audio.pause(); },
  };
}
function segmentBounds(sentences, i, audio) {
  const s = sentences[i].timeMs / 1000;
  const next = sentences[i + 1];
  const e = next ? next.timeMs / 1000 : (audio.duration || s + 8);
  return [Math.max(0, s - 0.15), e];
}
function speedSelect(audio) {
  const sel = h(`<select title="Playback speed">${[0.75, 0.85, 1, 1.1, 1.25].map((r) => `<option value="${r}" ${r === 1 ? 'selected' : ''}>${r}x</option>`).join('')}</select>`).firstChild;
  sel.onchange = () => { audio.playbackRate = Number(sel.value); };
  return sel;
}

// ---------- router ----------
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (parts[0] === 's' ? 'home' : parts[0] || 'home')));
  $app.innerHTML = '<p class="muted">Loading…</p>';
  try {
    if (!parts.length) return await renderHome();
    if (parts[0] === 'progress') return await renderProgress();
    if (parts[0] === 'settings') return await renderSettings();
    if (parts[0] === 's') return await renderSection(parts[1], parts[2]);
    $app.innerHTML = '<p>Page not found.</p>';
  } catch (e) {
    $app.innerHTML = `<div class="notice bad">${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', route);

// ---------- home ----------
const STEP_LABEL = { test: 'Test', review: 'Review', listen: 'Listen', dictation: 'Dictation', summary: 'Summary', retest: 'Retest', done: 'Done' };
const STATUS = { done: 'Completed', doing: 'In progress', todo: 'Not started' };
const sectionStatus = (s) => (s.passed ? 'done' : (s.last || s.step !== 'test' ? 'doing' : 'todo'));
async function renderHome() {
  const tests = await api('/overview');
  const cols = [...new Set(tests.map((t) => t.collection))];
  const all = tests.flatMap((t) => t.sections.map((s) => ({ ...s, collection: t.collection, st: sectionStatus(s) })));
  const count = (list) => ({ done: list.filter((x) => x.st === 'done').length, doing: list.filter((x) => x.st === 'doing').length, todo: list.filter((x) => x.st === 'todo').length, total: list.length });
  const f = store.get('home:filter', { col: 'all', st: 'all' });
  if (f.col !== 'all' && !cols.includes(f.col)) f.col = 'all';

  const bar = (c) => `<div class="pbar" title="${c.done} completed, ${c.doing} in progress, ${c.todo} not started">
      <span class="done" style="width:${(100 * c.done) / c.total}%"></span><span class="doing" style="width:${(100 * c.doing) / c.total}%"></span></div>`;
  const cell = (s) => {
    const st = sectionStatus(s);
    const score = s.last ? `${s.last.correct}/${s.last.total}` : '';
    const label = st === 'done' ? 'Completed' : st === 'doing' ? `Step: ${STEP_LABEL[s.step]}` : 'Not started';
    return `<td class="cell st-${st}" data-key="${s.key}" data-st="${st}">
      <div class="cellbox"><span class="dotst"></span><span class="lbl">${label}</span><span class="spacer"></span>${score ? `<span class="score">${score}</span>` : ''}</div>
      ${s.first && s.last && (s.first.correct !== s.last.correct) ? `<div class="sub">First ${s.first.correct}/${s.first.total}</div>` : ''}</td>`;
  };
  const tot = count(all);
  $app.innerHTML = `
    <div class="home-head">
      <div><h1>Tests</h1><p class="muted" style="margin:0">Pick a section to study. Each section keeps its test, review, dictation, summary and scores together.</p></div>
      <div class="totals">
        <span class="chip st-done"><span class="dotst"></span>${tot.done} completed</span>
        <span class="chip st-doing"><span class="dotst"></span>${tot.doing} in progress</span>
        <span class="chip st-todo"><span class="dotst"></span>${tot.todo} not started</span>
      </div>
    </div>
    <div class="filters">
      <div class="seg" id="colSeg">
        <button data-col="all">All collections</button>
        ${cols.map((c) => { const k = count(all.filter((x) => x.collection === c)); return `<button data-col="${c}">Collection ${c} <span class="cnt">${k.done}/${k.total}</span></button>`; }).join('')}
      </div>
      <div class="seg" id="stSeg">
        <button data-st="all">Any status</button>
        ${Object.entries(STATUS).map(([k, v]) => `<button data-st="${k}"><span class="dotst st-${k}"></span>${v}</button>`).join('')}
      </div>
    </div>
    <div id="cols">${cols.map((c) => {
    const k = count(all.filter((x) => x.collection === c));
    return `<section class="colcard" data-col="${c}">
      <div class="colhead"><h2>Collection ${c}</h2><span class="muted small">${k.done} of ${k.total} sections completed${k.doing ? ` · ${k.doing} in progress` : ''}</span><span class="spacer"></span>${bar(k)}</div>
      <table class="grid">
        <thead><tr><th style="width:160px">Test</th><th>Section 1</th><th>Section 2</th><th>Section 3</th><th>Section 4</th></tr></thead>
        <tbody>${tests.filter((t) => t.collection === c).map((t) => `<tr><th class="tname">Listening Test ${t.number}</th>${t.sections.map(cell).join('')}</tr>`).join('')}</tbody>
      </table></section>`;
  }).join('')}</div>
    <p class="muted small" id="emptyMsg" hidden>No sections match this filter.</p>`;

  const apply = () => {
    store.set('home:filter', f);
    $app.querySelectorAll('#colSeg button').forEach((b) => b.classList.toggle('on', String(f.col) === b.dataset.col));
    $app.querySelectorAll('#stSeg button').forEach((b) => b.classList.toggle('on', f.st === b.dataset.st));
    let shown = 0;
    $app.querySelectorAll('.colcard').forEach((card) => {
      const colOk = f.col === 'all' || String(f.col) === card.dataset.col;
      let rows = 0;
      card.querySelectorAll('tbody tr').forEach((tr) => {
        let any = false;
        tr.querySelectorAll('td.cell').forEach((td) => { const m = f.st === 'all' || td.dataset.st === f.st; td.classList.toggle('dim', !m); any ||= m; });
        tr.hidden = !any; if (any) rows++;
      });
      card.hidden = !colOk || !rows; if (!card.hidden) shown++;
    });
    $app.querySelector('#emptyMsg').hidden = shown > 0;
  };
  $app.querySelectorAll('#colSeg button').forEach((b) => { b.onclick = () => { f.col = b.dataset.col === 'all' ? 'all' : Number(b.dataset.col); apply(); }; });
  $app.querySelectorAll('#stSeg button').forEach((b) => { b.onclick = () => { f.st = b.dataset.st; apply(); }; });
  $app.querySelectorAll('td.cell').forEach((td) => { td.onclick = () => { location.hash = `#/s/${td.dataset.key}`; }; });
  apply();
}

// ---------- section ----------
async function renderSection(key, tab) {
  tab = tab ? tab.split('?')[0] : tab;
  const [section, state] = await Promise.all([api(`/sections/${key}?answers=1`), api(`/sections/${key}/state`)]);
  const step = state.progress.step;
  if (!tab) { location.replace(`#/s/${key}/${step === 'done' ? 'history' : step}`); return; }
  const stepIdx = STEP_TABS.findIndex(([k]) => k === step);
  $app.innerHTML = `
    <div class="section-head">
      <h1>${esc(section.title)}</h1>
      ${state.progress.passed ? '<span class="pill done">Passed</span>' : `<span class="muted small">Current step: ${STEP_LABEL[step]}</span>`}
      <span class="spacer"></span>
      <a href="#/" class="small">All tests</a>
    </div>
    <div class="layout">
      <nav class="steps">${STEP_TABS.map(([k, label], i) => `<a href="#/s/${key}/${k}" class="${k === tab ? 'active' : ''} ${i < stepIdx || step === 'done' ? 'past' : ''}"><span class="n">${k === 'history' ? '' : i + 1}</span>${label}${k === step ? '<span class="dot" title="Current step"></span>' : ''}</a>`).join('')}</nav>
      <div id="tab" class="content"></div>
    </div>`;
  const el = document.getElementById('tab');
  const ctx = { key, section, state, el };
  const views = { test: (c) => viewTest(c, 'test'), retest: (c) => viewTest(c, 'retest'), review: viewReview, listen: viewListen, dictation: viewDictation, summary: viewSummary, history: viewHistory };
  await (views[tab] || viewHistory)(ctx);
}

function nextStepButton(ctx, from, to, label) {
  const btn = h(`<button class="primary">${label}</button>`).firstChild;
  btn.onclick = async () => {
    const cur = ctx.state.progress.step;
    const order = ['test', 'review', 'listen', 'dictation', 'summary', 'retest', 'done'];
    if (order.indexOf(cur) <= order.indexOf(from)) await api(`/sections/${ctx.key}/step`, { method: 'POST', body: { step: to } });
    location.hash = `#/s/${ctx.key}/${to}`;
  };
  return btn;
}

// ----- Test / Retest -----
function viewTest(ctx, kind) {
  const { key, section, state, el } = ctx;
  const draftKey = `draft:${key}:${kind}`;
  const draft = store.get(draftKey, { answers: {}, startedAt: null });
  const intro = kind === 'retest'
    ? `<div class="notice">Retest: no transcript, no answers. You pass at ${state.passThreshold}% correct. If you do not pass, you go back to Dictation.</div>`
    : (state.lastTest ? `<div class="notice">Your last test: <b>${state.lastTest.correct}/${state.lastTest.total}</b> on ${fmtDate(state.lastTest.submitted_at)}. You can take it again; every attempt is saved.</div>` : '');

  el.innerHTML = `${intro}
    <div class="player"><audio controls preload="metadata" src="${section.audio}"></audio><span id="speed"></span><span class="small muted" id="timer"></span></div>
    <form id="qform">${section.groups.map((g) => `
      <div class="group ${g.questions.every((q) => q.inputType === 'radio') ? 'single' : ''}">
        <div class="instructions">${g.instructionsHtml}</div>
        <div class="answers">${g.questions.map((q) => (q.inputType === 'radio' ? `
          <div class="q"><div class="qnum">${q.number}</div><div class="mcq">
            ${q.text ? `<div class="qtext">${esc(q.text)}</div>` : ''}
            ${q.options.map((o) => `<label><input type="radio" name="${q.qid}" value="${esc(o.value)}" ${draft.answers[q.qid] === o.value ? 'checked' : ''}> ${esc(o.label)}</label>`).join('')}
          </div></div>` : `
          <div class="q"><div class="qnum">${q.number}</div><div class="mcq">${q.text ? `<div class="qtext">${esc(q.text)}</div>` : ''}<input type="text" name="${q.qid}" autocomplete="off" spellcheck="false" value="${esc(draft.answers[q.qid] || '')}"></div></div>`)).join('')}
        </div>
      </div>`).join('')}
      <div class="submitbar"><span class="muted small" id="answered"></span><button type="submit" class="primary">Submit</button></div>
    </form>`;
  const audio = el.querySelector('audio');
  el.querySelector('#speed').append(speedSelect(audio));
  const form = el.querySelector('#qform');
  const qs = section.groups.flatMap((g) => g.questions);
  const collect = () => Object.fromEntries(qs.map((q) => {
    if (q.inputType === 'radio') return [q.qid, form.querySelector(`input[name="${q.qid}"]:checked`)?.value || ''];
    return [q.qid, form.querySelector(`input[name="${q.qid}"]`).value.trim()];
  }));
  const updateCount = () => {
    const a = collect();
    el.querySelector('#answered').textContent = `${Object.values(a).filter(Boolean).length}/${qs.length} answered`;
  };
  if (!draft.startedAt) { draft.startedAt = Date.now(); store.set(draftKey, draft); }
  form.addEventListener('input', () => { draft.answers = collect(); store.set(draftKey, draft); updateCount(); });
  updateCount();
  const timerEl = el.querySelector('#timer');
  const tick = setInterval(() => { timerEl.textContent = fmtTime(Date.now() - draft.startedAt); }, 1000);
  cleanup = () => { clearInterval(tick); audio.pause(); };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const answers = collect();
    const blank = Object.values(answers).filter((v) => !v).length;
    if (!confirm(blank ? `Submit with ${blank} blank answer(s)?` : 'Submit your answers?')) return;
    const r = await api(`/sections/${key}/attempts`, { method: 'POST', body: { kind, answers, durationSec: (Date.now() - draft.startedAt) / 1000 } });
    store.del(draftKey);
    audio.pause();
    const a = r.attempt;
    if (kind === 'test') {
      el.innerHTML = `<div class="notice ok"><b>Score: ${a.correct}/${a.total}</b> (${pct(a.correct, a.total)}%). Saved. Now review your answers.</div>`;
      el.append(nextStepButton(ctx, 'test', 'review', 'Go to Review'));
      ctx.state.progress.step = 'review';
    } else if (r.passed) {
      el.innerHTML = `<div class="notice ok"><b>Passed: ${a.correct}/${a.total}</b>. This section is done. Well done.</div><a href="#/">Back to all tests</a>`;
    } else {
      const wrong = a.answers.filter((x) => !x.is_correct).map((x) => x.number).join(', ');
      el.innerHTML = `<div class="notice bad"><b>Not passed: ${a.correct}/${a.total}</b> (need ${r.passThreshold}%). Wrong: questions ${wrong}. Go back to Dictation and listen again carefully.</div>`;
      const b = h('<button class="primary">Go to Dictation</button>').firstChild;
      b.onclick = () => { location.hash = `#/s/${key}/dictation`; };
      el.append(b);
    }
  };
}

// ----- Review -----
function findSentenceFor(excerpt, sentences) {
  if (!excerpt || !sentences.length || sentences[0].timeMs == null) return -1;
  const firstLine = excerpt.replace(/<[^>]+>/g, '').split('\n').map((x) => x.trim()).find(Boolean) || '';
  const words = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  const target = new Set(words(firstLine));
  let best = -1; let bestScore = 0;
  sentences.forEach((s, i) => {
    const ws = words(s.text);
    const score = ws.filter((w) => target.has(w)).length / Math.max(1, Math.min(ws.length, target.size));
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return bestScore >= 0.5 ? best : -1;
}

async function viewReview(ctx) {
  const { key, section, state, el } = ctx;
  const wanted = Number(new URLSearchParams(location.hash.split('?')[1] || '').get('a'));
  const attempt = wanted ? await api(`/attempts/${wanted}`) : (state.lastTest || state.lastAttempt);
  const byQ = attempt ? Object.fromEntries(attempt.answers.map((a) => [a.qid, a])) : {};
  const qs = section.groups.flatMap((g) => g.questions);
  const needsTranslation = qs.some((q) => q.hasExplanation && !q.explanation);

  el.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <span>${attempt ? `Reviewing ${attempt.kind === 'retest' ? 'retest' : 'test'} from ${fmtDate(attempt.submitted_at)}: <b>${attempt.correct}/${attempt.total}</b>` : '<span class="muted">No attempt yet. Showing answers and explanations only.</span>'}</span>
      <span class="spacer"></span>
      ${attempt ? '<label class="small"><input type="checkbox" id="onlyWrong"> Wrong answers only</label>' : ''}
      <button id="keyBtn">Show answer key</button>
    </div>
    <div class="card" id="answerKey" hidden>
      <div class="akey">${qs.map((q) => {
    const a = byQ[q.qid];
    const label = q.inputType === 'radio' ? (q.options.find((x) => x.value === q.answer)?.label || q.answer) : q.answer;
    return `<div><span class="qnum">${q.number}</span><b>${esc(label)}</b>${a ? ` <span class="small ${a.is_correct ? 'ok' : 'bad'}">${a.is_correct ? '✓' : `✗ ${esc(a.given || 'blank')}`}</span>` : ''}</div>`;
  }).join('')}</div>
    </div>
    ${section.videos.length ? `<div class="card videos">
      <div class="row"><b>Video explanations</b>${section.videos.map((v, i) => `<button data-vid="${i}">${esc(v.title.replace(/^Collection \d+ Test \d+ /, ''))}</button>`).join('')}</div>
      <div id="vplayer"></div>
    </div>` : ''}
    ${needsTranslation ? '<div class="notice" id="trNotice">Explanations are being prepared in English by Claude (first time only, about a minute)…</div>' : ''}
    <audio id="daudio" preload="metadata" src="${section.dictationAudio || section.audio}"></audio>
    <div id="list"></div>
    <div class="row" style="margin-top:16px" id="next"></div>`;
  const audio = el.querySelector('#daudio');
  const seg = segmentPlayer(audio);
  cleanup = () => audio.pause();

  const render = () => {
    const onlyWrong = !!el.querySelector('#onlyWrong')?.checked;
    el.querySelector('#list').innerHTML = qs.filter((q) => !onlyWrong || !byQ[q.qid]?.is_correct).map((q) => {
      const a = byQ[q.qid] || {};
      const sIdx = findSentenceFor(q.excerpt, section.sentences);
      const yours = a.given ? esc(a.given) : '<span class="muted">(blank)</span>';
      const opt = q.inputType === 'radio' ? (o) => (q.options.find((x) => x.value === o)?.label || o) : (o) => o;
      return `<div class="rq ${!attempt ? '' : a.is_correct ? 'right' : 'wrong'}" data-qid="${q.qid}">
        <div class="head">
          <div class="qnum">${q.number}</div>
          ${attempt ? `<span class="${a.is_correct ? 'ok' : 'bad'}">${a.is_correct ? 'Correct' : 'Wrong'}</span>
          <span>Your answer: <b>${a.given ? esc(opt(a.given)) : yours}</b></span>` : ''}
          <span>Correct: <b>${esc(opt(q.answer))}</b></span>
          <span class="muted small">${esc(q.type)}</span>
          <span class="spacer"></span>
          ${!attempt || a.is_correct ? '' : `<select data-reason><option value="">Why wrong?</option>${REASONS.map((r) => `<option ${a.reason === r ? 'selected' : ''}>${r}</option>`).join('')}</select>`}
        </div>
        ${q.text ? `<div style="margin-top:8px">${esc(q.text)}</div>` : ''}
        ${q.excerpt ? `<div class="label">Answer in the recording ${sIdx >= 0 ? `<button class="small" data-play="${sIdx}">Play this part</button>` : ''}</div><div class="excerpt">${q.excerpt}</div>` : ''}
        ${q.keywords ? `<div class="label">Keywords</div><div>${q.keywords}</div>` : ''}
        ${q.explanation ? `<div class="label">Explanation</div><div style="white-space:pre-line">${esc(q.explanation)}</div>` : ''}
        ${!attempt || a.is_correct ? '' : `<div class="label">My note</div><input type="text" data-note style="width:100%" value="${esc(a.note || '')}" placeholder="What tricked me?">`}
      </div>`;
    }).join('');
    el.querySelectorAll('[data-play]').forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.play);
        const [s] = segmentBounds(section.sentences, i, audio);
        const [, e] = segmentBounds(section.sentences, Math.min(i + 1, section.sentences.length - 1), audio);
        seg.play(s, e);
      };
    });
    el.querySelectorAll('.rq').forEach((card) => {
      const save = () => api('/answers', { method: 'PATCH', body: { attemptId: attempt.id, qid: card.dataset.qid, reason: card.querySelector('[data-reason]')?.value, note: card.querySelector('[data-note]')?.value } })
        .then(() => { const a = byQ[card.dataset.qid]; a.reason = card.querySelector('[data-reason]')?.value; a.note = card.querySelector('[data-note]')?.value; });
      card.querySelector('[data-reason]')?.addEventListener('change', save);
      card.querySelector('[data-note]')?.addEventListener('change', save);
    });
  };
  if (attempt) el.querySelector('#onlyWrong').onchange = render;
  el.querySelectorAll('[data-vid]').forEach((b) => {
    b.onclick = () => {
      const v = section.videos[Number(b.dataset.vid)];
      const on = b.classList.contains('primary');
      el.querySelectorAll('[data-vid]').forEach((x) => x.classList.remove('primary'));
      el.querySelector('#vplayer').innerHTML = on ? '' : `<div class="video"><iframe src="https://www.youtube.com/embed/${v.youtubeId}?autoplay=1" allow="autoplay; fullscreen" allowfullscreen></iframe></div>`;
      if (!on) b.classList.add('primary');
    };
  });
  el.querySelector('#keyBtn').onclick = (e) => {
    const k = el.querySelector('#answerKey'); k.hidden = !k.hidden;
    e.target.textContent = k.hidden ? 'Show answer key' : 'Hide answer key';
  };
  render();
  el.querySelector('#next').append(nextStepButton(ctx, 'review', 'listen', 'Next: Listen carefully'));

  if (needsTranslation) {
    try {
      await api(`/sections/${key}/translate`, { method: 'POST' });
      const fresh = await api(`/sections/${key}?answers=1`);
      const map = Object.fromEntries(fresh.groups.flatMap((g) => g.questions).map((q) => [q.qid, q.explanation]));
      qs.forEach((q) => { q.explanation = map[q.qid]; });
      el.querySelector('#trNotice')?.remove();
      render();
    } catch (e) {
      const n = el.querySelector('#trNotice');
      if (n) { n.className = 'notice bad'; n.textContent = `Could not get English explanations from Claude: ${e.message}. Check the Claude command in Settings.`; }
    }
  }
}

// ----- Listen carefully -----
async function viewListen(ctx) {
  const { key, section, state, el } = ctx;
  const hasSentences = section.sentences.length > 0;
  const timed = section.timed;
  el.innerHTML = `
    <div class="player"><audio controls preload="metadata" src="${section.dictationAudio || section.audio}"></audio><span id="speed"></span>
      ${timed ? '<label class="small"><input type="checkbox" id="loop"> Repeat sentence</label>' : ''}</div>
    <div class="row" style="margin-bottom:10px">
      <span class="muted small">${timed ? 'Click a sentence to play it. Use the speed control and Repeat to drill hard parts.' : 'This recording has no sentence timings. Use the player to pause and rewind while you read along.'}</span>
      <span class="spacer"></span>
      <label class="small"><input type="checkbox" id="plain" ${store.get('listen:plain', false) ? 'checked' : ''}> Plain text (hide times)</label>
      <button id="copy">Copy full script</button><span id="copied" class="small ok"></span>
    </div>
    <div class="group" style="grid-template-columns: 1fr 340px">
      <div class="card sentences ${timed ? '' : 'untimed'}">${hasSentences
    ? section.sentences.map((s, i) => `<div class="s" data-i="${i}"><span class="t">${timed ? fmtTime(s.timeMs) : i + 1}</span><span>${esc(s.text)}</span></div>`).join('')
    : section.transcriptHtml}</div>
      <div><h3 style="margin-top:0">My notes</h3><textarea id="notes" rows="16" placeholder="Words, phrases, anything worth remembering from this recording.">${esc(state.notes?.content || '')}</textarea>
      <div class="small muted" id="savedNote"></div></div>
    </div>
    <div class="row" id="next"></div>`;
  const audio = el.querySelector('audio');
  el.querySelector('#speed').append(speedSelect(audio));
  const seg = segmentPlayer(audio);
  el.querySelector('#loop')?.addEventListener('change', (e) => seg.setLoop(e.target.checked));
  cleanup = () => audio.pause();
  const box = el.querySelector('.sentences');
  const applyPlain = (on) => { box.classList.toggle('plain', on); store.set('listen:plain', on); };
  el.querySelector('#plain').onchange = (e) => applyPlain(e.target.checked);
  applyPlain(el.querySelector('#plain').checked);
  el.querySelector('#copy').onclick = async () => {
    const text = hasSentences ? section.sentences.map((x) => x.text).join('\n') : box.innerText;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    const c = el.querySelector('#copied'); c.textContent = 'Copied'; setTimeout(() => { c.textContent = ''; }, 1500);
  };
  if (timed) el.querySelectorAll('.s').forEach((row) => {
    row.onclick = () => {
      el.querySelectorAll('.s.playing').forEach((x) => x.classList.remove('playing'));
      row.classList.add('playing');
      const [s, e] = segmentBounds(section.sentences, Number(row.dataset.i), audio);
      seg.play(s, e, () => row.classList.remove('playing'));
    };
  });
  const notes = el.querySelector('#notes');
  let t;
  notes.oninput = () => { clearTimeout(t); t = setTimeout(async () => { await api(`/sections/${key}/notes`, { method: 'PUT', body: { content: notes.value } }); el.querySelector('#savedNote').textContent = 'Saved'; }, 600); };
  el.querySelector('#next').append(nextStepButton(ctx, 'listen', 'dictation', 'Next: Dictation'));
}

// ----- Dictation -----
function viewDictation(ctx) {
  const { key, section, state, el } = ctx;
  if (!section.sentences.length) { el.innerHTML = '<p>No dictation data for this section.</p>'; return; }
  const timed = section.timed;
  const draftKey = `dict:${key}`;
  const lines = store.get(draftKey, []);
  const last = state.dictationRuns[state.dictationRuns.length - 1];
  el.innerHTML = `
    ${state.progress.step === 'dictation' && state.attempts.some((a) => a.kind === 'retest') ? '<div class="notice bad">Your last retest did not pass. Listen to the whole recording again carefully, then try the retest.</div>' : ''}
    <div class="player"><audio controls preload="metadata" src="${section.dictationAudio || section.audio}"></audio><span id="speed"></span>
      ${timed ? `<label class="small"><input type="checkbox" id="loop"> Repeat sentence</label>
      <span class="small muted">Type what you hear. <span class="kbd">Ctrl</span>+<span class="kbd">Space</span> replays, <span class="kbd">Enter</span> goes to the next sentence.</span>`
    : `<button id="back3" title="Back 3 seconds">−3s</button>
      <span class="small muted">No sentence timings for this recording: play the whole audio and type each sentence. <span class="kbd">Ctrl</span>+<span class="kbd">Space</span> plays / pauses (it steps back 2s when you resume), <span class="kbd">Ctrl</span>+<span class="kbd">,</span> goes back 3s, <span class="kbd">Enter</span> goes to the next sentence.</span>`}</div>
    ${last ? `<p class="muted small">Last check: ${pct(last.words_correct, last.words_total)}% of words on ${fmtDate(last.created_at)}.</p>` : ''}
    <div id="lines">${section.sentences.map((s, i) => `
      <div class="dline" data-i="${i}">
        <div>${timed ? `<button title="Play" data-play="${i}">▶</button>` : `<span class="qnum">${i + 1}</span>`}</div>
        <div><textarea rows="1" data-i="${i}" spellcheck="false" placeholder="Sentence ${i + 1}">${esc(lines[i] || '')}</textarea><div class="ref" hidden></div></div>
      </div>`).join('')}</div>
    <div class="submitbar"><span id="score" class="muted"></span><button id="clear">Clear</button><button id="check" class="primary">Check</button></div>
    <div class="row" id="next" style="margin-top:12px"></div>`;
  const audio = el.querySelector('audio');
  el.querySelector('#speed').append(speedSelect(audio));
  const seg = segmentPlayer(audio);
  el.querySelector('#loop')?.addEventListener('change', (e) => seg.setLoop(e.target.checked));
  cleanup = () => audio.pause();
  const back = (sec) => { audio.currentTime = Math.max(0, audio.currentTime - sec); };
  el.querySelector('#back3')?.addEventListener('click', () => back(3));
  const play = (i) => {
    el.querySelectorAll('.dline.current').forEach((x) => x.classList.remove('current'));
    el.querySelector(`.dline[data-i="${i}"]`).classList.add('current');
    if (!timed) return;
    const [s, e] = segmentBounds(section.sentences, i, audio);
    seg.play(s, e);
  };
  const togglePlay = () => { if (audio.paused) { back(2); audio.play(); } else audio.pause(); };
  el.querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => { play(Number(b.dataset.play)); el.querySelector(`textarea[data-i="${b.dataset.play}"]`).focus(); }; });
  const areas = [...el.querySelectorAll('textarea[data-i]')];
  areas.forEach((ta, i) => {
    ta.onfocus = () => { el.querySelectorAll('.dline.current').forEach((x) => x.classList.remove('current')); ta.closest('.dline').classList.add('current'); };
    ta.oninput = () => { lines[i] = ta.value; store.set(draftKey, lines); };
    ta.onkeydown = (e) => {
      if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); if (timed) play(i); else togglePlay(); }
      if (e.key === ',' && e.ctrlKey && !timed) { e.preventDefault(); back(3); }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (areas[i + 1]) { areas[i + 1].focus(); play(i + 1); } }
    };
  });
  el.querySelector('#clear').onclick = () => { if (confirm('Clear everything you typed?')) { store.del(draftKey); route(); } };
  el.querySelector('#check').onclick = async () => {
    const r = await api(`/sections/${key}/dictation`, { method: 'POST', body: { lines: areas.map((a) => a.value) } });
    const done = r.results.filter((x) => x.attempted).length;
    el.querySelector('#score').innerHTML = `<b>${pct(r.correct, r.total)}%</b> of words correct (${r.correct}/${r.total}) in ${done}/${r.results.length} sentences. Saved.`;
    r.results.forEach((res) => {
      if (!res.attempted) { el.querySelector(`.dline[data-i="${res.idx}"] .ref`).hidden = true; return; }
      const ref = el.querySelector(`.dline[data-i="${res.idx}"] .ref`);
      const words = section.sentences[res.idx].text.split(/\s+/);
      let k = 0;
      ref.innerHTML = words.map((w) => {
        const hasWord = /[a-z0-9]/i.test(w);
        const hit = hasWord ? res.flags[k++] : true;
        return hit ? esc(w) : `<span class="miss">${esc(w)}</span>`;
      }).join(' ');
      ref.hidden = false;
    });
  };
  el.querySelector('#next').append(nextStepButton(ctx, 'dictation', state.attempts.some((a) => a.kind === 'retest') ? 'retest' : 'summary',
    state.attempts.some((a) => a.kind === 'retest') ? 'Next: Retest' : 'Next: Summary'));
}

// ----- Summary -----
function feedbackHtml(fb) {
  if (!fb) return '';
  const list = (arr) => (arr && arr.length ? `<ul>${arr.map((x) => `<li>${esc(typeof x === 'string' ? x : `"${x.original}" → "${x.better}"${x.why ? ` (${x.why})` : ''}`)}</li>`).join('')}</ul>` : '<p class="muted small">None.</p>');
  return `<div class="feedback">
    <p><b>Score ${esc(fb.score)}/10</b> · Content ${esc(fb.content)} · Accuracy ${esc(fb.accuracy)} · Language ${esc(fb.language)}</p>
    <p>${esc(fb.comment || '')}</p>
    <h3>Missing points</h3>${list(fb.missing)}
    <h3>Inaccurate statements</h3>${list(fb.inaccurate)}
    <h3>Language fixes</h3>${list(fb.language_fixes)}
  </div>`;
}
function viewSummary(ctx) {
  const { key, state, el } = ctx;
  const draftKey = `sum:${key}`;
  const latest = state.summaries[state.summaries.length - 1];
  const draft = store.get(draftKey, null) ?? latest?.content ?? '';
  el.innerHTML = `
    <p class="muted">Write in English what the recording is about: who is talking, the situation, the main points and key details. Save a version, then ask Claude to grade it.</p>
    <textarea id="text" rows="12" placeholder="This recording is a conversation between…">${esc(draft)}</textarea>
    <div class="submitbar"><span class="muted small" id="wc"></span><button id="save" class="primary">Save version</button></div>
    <h2>Versions</h2>
    <div id="versions">${state.summaries.length ? '' : '<p class="muted">No saved version yet.</p>'}</div>
    <div class="row" id="next" style="margin-top:12px"></div>`;
  const ta = el.querySelector('#text');
  const wc = () => { el.querySelector('#wc').textContent = `${ta.value.trim().split(/\s+/).filter(Boolean).length} words`; };
  ta.oninput = () => { store.set(draftKey, ta.value); wc(); };
  wc();
  const versions = el.querySelector('#versions');
  [...state.summaries].reverse().forEach((s) => {
    const card = h(`<div class="card">
      <div class="row"><b>Version ${s.version}</b><span class="muted small">${fmtDate(s.created_at)}</span><span class="spacer"></span>
        ${s.score != null ? `<span><b>${s.score}/10</b></span>` : ''}<button data-grade>${s.score != null ? 'Grade again' : 'Grade with AI'}</button></div>
      <p style="white-space:pre-line">${esc(s.content)}</p><div data-fb>${feedbackHtml(s.feedback)}</div></div>`).firstChild;
    card.querySelector('[data-grade]').onclick = async (e) => {
      const b = e.target; b.disabled = true; b.textContent = 'Claude is grading…';
      try {
        const r = await api(`/summaries/${s.id}/grade`, { method: 'POST' });
        card.querySelector('[data-fb]').innerHTML = feedbackHtml(r.feedback);
        b.textContent = 'Grade again';
      } catch (err) { card.querySelector('[data-fb]').innerHTML = `<div class="notice bad">${esc(err.message)}</div>`; b.textContent = 'Grade with AI'; }
      b.disabled = false;
    };
    versions.append(card);
  });
  el.querySelector('#save').onclick = async () => {
    if (!ta.value.trim()) return;
    await api(`/sections/${key}/summaries`, { method: 'POST', body: { content: ta.value } });
    store.del(draftKey);
    route();
  };
  el.querySelector('#next').append(nextStepButton(ctx, 'summary', 'retest', 'Next: Retest'));
}

// ----- History -----
function viewHistory(ctx) {
  const { state, el } = ctx;
  const rows = state.attempts.map((a) => `<tr><td>${fmtDate(a.submitted_at)}</td><td>${a.kind === 'retest' ? 'Retest' : 'Test'}</td><td><b>${a.correct}/${a.total}</b></td><td>${pct(a.correct, a.total)}%</td><td>${a.duration_sec ? fmtTime(a.duration_sec * 1000) : ''}</td><td><a href="#/s/${ctx.key}/review?a=${a.id}">Review</a></td></tr>`).join('');
  el.innerHTML = `
    ${state.progress.passed ? `<div class="notice ok">Passed on ${fmtDate(state.progress.passed_at)}.</div>` : ''}
    <h2>Tests and retests</h2>
    ${rows ? `<table><thead><tr><th>Date</th><th>Type</th><th>Score</th><th>%</th><th>Time</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">No attempts yet.</p>'}
    <h2>Dictation</h2>
    ${state.dictationRuns.length ? `<table><thead><tr><th>Date</th><th>Words correct</th></tr></thead><tbody>${state.dictationRuns.map((r) => `<tr><td>${fmtDate(r.created_at)}</td><td>${pct(r.words_correct, r.words_total)}% (${r.words_correct}/${r.words_total})</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No dictation checks yet.</p>'}
    <h2>Summaries</h2>
    ${state.summaries.length ? `<table><thead><tr><th>Version</th><th>Date</th><th>AI score</th></tr></thead><tbody>${state.summaries.map((s) => `<tr><td>${s.version}</td><td>${fmtDate(s.created_at)}</td><td>${s.score != null ? `${s.score}/10` : '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No summaries yet.</p>'}`;
}

// ---------- progress dashboard ----------
async function renderProgress() {
  const d = await api('/dashboard');
  const series = (arr, f) => arr.map(f).join(' → ') || '–';
  $app.innerHTML = `
    <h1>Progress</h1>
    <h2>By section</h2>
    ${d.sections.length ? `<table><thead><tr><th>Section</th><th>Scores (test → retests)</th><th>Dictation</th><th>Summary scores</th><th></th></tr></thead><tbody>
      ${d.sections.map((s) => `<tr><td><a href="#/s/${s.key}">${esc(s.title)}</a></td>
        <td>${series(s.attempts, (a) => `${a.correct}/${a.total}`)}</td>
        <td>${series(s.dictation, (x) => `${x.pct}%`)}</td>
        <td>${series(s.summaries.filter((x) => x.score != null), (x) => x.score)}</td>
        <td>${s.passed ? '<span class="pill done">Passed</span>' : ''}</td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">Nothing yet. Take a test to start.</p>'}
    <h2>Accuracy by question type <span class="muted small">(first attempt of each section)</span></h2>
    ${d.types.length ? `<table><thead><tr><th>Type</th><th>Correct</th><th style="width:40%"></th></tr></thead><tbody>
      ${d.types.map((t) => `<tr><td>${esc(t.type)}</td><td>${t.correct}/${t.total} (${pct(t.correct, t.total)}%)</td><td><div class="bar"><div style="width:${pct(t.correct, t.total)}%"></div></div></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">No data yet.</p>'}
    <h2>Why I get answers wrong</h2>
    ${d.reasons.length ? `<table><thead><tr><th>Reason</th><th>Count</th><th style="width:40%"></th></tr></thead><tbody>
      ${d.reasons.map((r) => `<tr><td>${esc(r.reason)}</td><td>${r.count}</td><td><div class="bar"><div style="width:${pct(r.count, d.reasons[0].count)}%"></div></div></td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">Tag wrong answers in Review to see this.</p>'}`;
}

// ---------- settings ----------
async function renderSettings() {
  const s = await api('/settings');
  $app.innerHTML = `
    <h1>Settings</h1>
    <div class="card" style="max-width:680px">
      <p><label>Data folder<br><input type="text" id="dataDir" style="width:100%" value="${esc(s.dataDir)}"></label></p>
      <p class="small muted">All learning data (SQLite database and downloaded audio) is stored here. Now: ${esc(s.dataDirResolved)}. Relative paths are relative to the app folder; ~ means your home folder. Changing it starts a fresh database in the new folder; copy the old <code>ieltsworkout.db</code> over first if you want to keep your history.</p>
      <p><label>Pass threshold for a retest (%)<br><input type="number" id="pass" min="1" max="100" value="${esc(s.passThreshold)}"></label></p>
      <p><label>Claude command<br><input type="text" id="claude" value="${esc(s.claudeCommand)}"></label></p>
      <p><label>Claude model<br><select id="model">${['sonnet', 'opus', 'haiku', ''].map((m) => `<option value="${m}" ${s.claudeModel === m ? 'selected' : ''}>${m || 'Claude Code default'}</option>`).join('')}</select></label></p>
      <p class="small muted">Used for English explanations and summary grading. It runs <code>${esc(s.claudeCommand)} -p${s.claudeModel ? ` --model ${esc(s.claudeModel)}` : ''}</code> on this laptop.</p>
      <div class="row"><button class="primary" id="save">Save</button><span id="msg" class="small"></span></div>
    </div>`;
  document.getElementById('save').onclick = async () => {
    try {
      const r = await api('/settings', { method: 'PUT', body: { dataDir: document.getElementById('dataDir').value, passThreshold: document.getElementById('pass').value, claudeCommand: document.getElementById('claude').value, claudeModel: document.getElementById('model').value } });
      document.getElementById('msg').innerHTML = `<span class="ok">Saved. Data folder: ${esc(r.dataDirResolved)}</span>`;
    } catch (e) { document.getElementById('msg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
  };
}
