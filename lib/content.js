// Loads the crawled test content (read-only) and exposes helpers.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SOURCE_DIR = path.join(__dirname, '..', 'data', 'source');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function questionType(instructionsHtml) {
  const t = instructionsHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').toLowerCase().replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1');
  if (/label the (map|plan|diagram)/.test(t)) return 'Map / Diagram labelling';
  if (/choose (two|three) letters/.test(t)) return 'Multiple choice (multi-answer)';
  if (/choose the correct letter, a, b,? (or|and) c/.test(t)) return 'Multiple choice';
  if (/complete the (table)/.test(t)) return 'Table completion';
  if (/complete the (notes|form)/.test(t)) return 'Note / Form completion';
  if (/complete the sentences/.test(t)) return 'Sentence completion';
  if (/write one word|no more than/.test(t)) return 'Note / Form completion';
  return 'Matching';
}

// Split the explanation HTML into its three labelled parts.
function splitExplanation(html) {
  const parts = {};
  const re = /<div><strong>([^<]+)<\/strong>([\s\S]*?)<\/div>(?=<div><strong>|$)/g;
  let m;
  while ((m = re.exec(html))) {
    const label = m[1].replace(/:\s*$/, '').trim();
    const body = m[2].replace(/^<p>|<\/p>$/g, '').trim();
    if (/^Trích đoạn/i.test(label)) parts.excerpt = body;
    else if (/^Keywords/i.test(label)) parts.keywords = body;
    else if (/^Giải thích/i.test(label)) parts.explanationVi = body;
  }
  return parts;
}

function youtubeId(url) {
  const m = /youtu\.be\/([\w-]+)|[?&]v=([\w-]+)/.exec(url || '');
  return m ? (m[1] || m[2]) : null;
}

// Cloudflare hides e-mail addresses in the crawled HTML; decode them back.
function cfDecode(hex) {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}
function fixEmailsHtml(html, found) {
  if (!html) return html;
  return html.replace(/<a[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/a>/gi, (_, hex) => { const e = cfDecode(hex); if (found) found.push(e); return e; })
    .replace(/<span[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/span>/gi, (_, hex) => { const e = cfDecode(hex); if (found) found.push(e); return e; });
}
function fixEmailsText(text, emails) {
  let i = 0;
  return text.replace(/\[email(?:\s|&nbsp;)protected\]/g, (m) => (i < emails.length ? emails[i++] : m));
}

// No dictation timings: split the transcript into sentences (one speaker turn = one <p>).
function htmlText(h) {
  return h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
function untimedSentences(html) {
  const paras = (html || '').split(/<\/p>/i).map(htmlText).filter(Boolean);
  const out = [];
  for (const p of paras) {
    // split after . ? ! when the next word starts with a capital letter or a digit; keep short bits together
    const parts = p.split(/(?<=[.?!])\s+(?=["'A-Z0-9])/);
    let buf = '';
    for (const x of parts) {
      buf = buf ? buf + ' ' + x : x;
      if (buf.split(' ').length >= 4) { out.push(buf); buf = ''; }
    }
    if (buf) { if (out.length && buf.split(' ').length < 4 && out[out.length - 1].length < 200 && parts.length > 1) out[out.length - 1] += ' ' + buf; else out.push(buf); }
  }
  return out.map((text) => ({ timeMs: null, text }));
}

function load() {
  // Every JSON file in data/source may hold `tests`, `explanations`, or both.
  const raw = { tests: [] };
  const exp = {};
  const files = fs.existsSync(SOURCE_DIR) ? fs.readdirSync(SOURCE_DIR).filter((f) => f.endsWith('.json')).sort() : [];
  for (const f of files) {
    const j = readJson(path.join(SOURCE_DIR, f), {});
    if (Array.isArray(j.tests)) raw.tests.push(...j.tests);
    if (j.explanations) Object.assign(exp, j.explanations);
  }
  const seenTests = new Set();
  raw.tests = raw.tests.filter((t) => !seenTests.has(t.testId) && seenTests.add(t.testId))
    .sort((a, b) => a.collection - b.collection || a.testNumber - b.testNumber);

  const tests = [];
  const sections = {};   // key -> section
  const questions = {};  // qid -> question

  for (const t of raw.tests) {
    const test = { id: t.testId, collection: t.collection, number: t.testNumber, title: t.title, sections: [] };
    for (const s of t.sections) {
      const key = `c${t.collection}t${t.testNumber}s${s.section}`;
      const groups = s.questionGroups.map((g) => {
        const type = questionType(g.instructionsHtml);
        return {
          instructionsHtml: fixEmailsHtml(g.instructionsHtml),
          type,
          questions: g.questions.map((q) => {
            const seen = new Set();
            const options = (q.options || []).filter((o) => o.value && !seen.has(o.value) && seen.add(o.value))
              .map((o) => ({ value: o.value, label: o.label }));
            const parts = splitExplanation(fixEmailsHtml(exp[q.qid] || ''));
            const video = (s.videoLessons || []).find((v) => q.number >= v.questions[0] && q.number <= v.questions[1]);
            const question = {
              qid: q.qid, number: q.number, text: q.text, inputType: q.inputType, options,
              answer: q.answer, type, sectionKey: key,
              excerpt: parts.excerpt || null, keywords: parts.keywords || null,
              explanationVi: parts.explanationVi || null,
              video: video ? { title: video.title, youtubeId: youtubeId(video.youtube) } : null,
            };
            questions[q.qid] = question;
            return question;
          }),
        };
      });
      const audioFile = path.basename(new URL(s.audioUrl).pathname);
      const dict = s.dictation || {};
      const dictFile = dict.audioUrl ? path.basename(new URL(dict.audioUrl).pathname) : null;
      const emails = [];
      const transcriptHtml = fixEmailsHtml(s.transcriptHtml, emails);
      const section = {
        key, testId: t.testId, testNumber: t.testNumber, collection: t.collection, number: s.section,
        name: s.name, title: `Collection ${t.collection} · Listening Test ${t.testNumber} · Section ${s.section}`,
        videos: (s.videoLessons || []).map((v) => ({ title: v.title, youtubeId: youtubeId(v.youtube), questions: v.questions })).filter((v) => v.youtubeId),
        audio: { file: audioFile, remote: s.audioUrl },
        dictationAudio: dictFile ? { file: dictFile, remote: dict.audioUrl } : null,
        transcriptHtml, transcriptText: fixEmailsText(s.transcriptText || '', emails),
        sentences: (() => {
          let k = 0;
          if (dict.sentences && dict.sentences.length) {
            return dict.sentences.map((x) => ({ timeMs: x.timeMs, text: x.text.replace(/\[email(?:\s|&nbsp;)protected\]/g, (m) => emails[k++] || m) }));
          }
          return untimedSentences(transcriptHtml);
        })(),
        timed: !!(dict.sentences && dict.sentences.length),
        groups,
      };
      sections[key] = section;
      test.sections.push(section);
    }
    tests.push(test);
  }
  return { tests, sections, questions };
}

// ---- Answer checking -------------------------------------------------------

function norm(s) {
  return String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, '');
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function variantRe(v) {
  // "monkey(s)" -> monkey(?:s)?
  // hyphens may be typed as a hyphen, a space or nothing ("twenty-five", "per cent")
  const lit = (x) => escapeRe(x).replace(/\\?-/g, '[-\\s]?');
  return v.split(/(\([^)]*\))/).map((p) => (/^\(.*\)$/.test(p) ? `(?:${lit(p.slice(1, -1))})?` : lit(p))).join('');
}
function tokenRe(tok) {
  // a whole token in parentheses is optional, e.g. "(pm/p.m.)"
  if (/^\(.*\)$/.test(tok) && !/^\([^)]*\)\S/.test(tok)) {
    return `(?:\\s*(?:${tok.slice(1, -1).split('/').map(variantRe).join('|')}))?`;
  }
  return `\\s*(?:${tok.split('/').map(variantRe).join('|')})`;
}
function answerRegex(alt) {
  const toks = norm(alt).match(/(?:\([^)]*\)|[^\s(])+/g) || [];
  return new RegExp('^' + toks.map(tokenRe).join('') + '$');
}

const isLetterSet = (a) => /^[A-Z](\/[A-Z])+$/.test(String(a).trim());

// answers: { qid: given } for a whole section. Returns { qid: boolean }.
function grade(section, answers) {
  const result = {};
  for (const g of section.groups) {
    const usedInSet = {}; // letter sets are shared only inside one question group
    for (const q of g.questions) {
      const given = answers[q.qid] == null ? '' : String(answers[q.qid]);
      if (q.inputType === 'radio') { result[q.qid] = given.trim().toUpperCase() === String(q.answer).trim().toUpperCase(); continue; }
      if (isLetterSet(q.answer)) {
        const set = q.answer.split('/');
        const letter = given.trim().toUpperCase();
        const used = (usedInSet[q.answer] ||= new Set());
        const ok = set.includes(letter) && !used.has(letter);
        if (ok) used.add(letter);
        result[q.qid] = ok;
        continue;
      }
      const g2 = norm(given);
      result[q.qid] = g2 !== '' && q.answer.split(/\s*\[OR\]\s*/i).some((alt) => answerRegex(alt).test(g2));
    }
  }
  return result;
}

module.exports = { load, grade, SOURCE_DIR };
