// AI tasks: translate explanations to English, grade a listening summary.
'use strict';
const { askJson } = require('./claude');

const stripTags = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();

async function translateExplanations(questions, opts) {
  const items = questions.filter((q) => q.explanationVi).map((q) => ({ qid: q.qid, answer: q.answer, text: stripTags(q.explanationVi) }));
  if (!items.length) return {};
  const prompt = [
    'Translate each IELTS listening answer explanation below from Vietnamese into clear, natural English.',
    'Keep quoted English audio text exactly as it is. Keep "=>" conclusions. Plain text only, no markdown.',
    'Return ONLY a JSON object mapping qid to the English explanation, e.g. {"310244": "..."}.',
    '',
    JSON.stringify(items, null, 1),
  ].join('\n');
  const out = await askJson(prompt, opts);
  const result = {};
  for (const it of items) if (typeof out[it.qid] === 'string') result[it.qid] = out[it.qid].trim();
  return result;
}

async function gradeSummary(section, summary, opts) {
  const prompt = [
    'You are an IELTS teacher. A student listened to the recording below and wrote a summary in English to practise comprehension.',
    'Grade the summary on:',
    '- content: are the main ideas and key details of the recording covered? (0-10)',
    '- accuracy: is everything stated actually true to the recording? (0-10)',
    '- language: grammar, vocabulary and clarity of the English (0-10)',
    'The overall score is the average of the three, one decimal place.',
    'Return ONLY JSON with this shape:',
    '{"score": 7.3, "content": 8, "accuracy": 7, "language": 7,',
    ' "missing": ["main idea or key detail that is missing"],',
    ' "inaccurate": ["statement in the summary that contradicts the recording, and the correct version"],',
    ' "language_fixes": [{"original": "...", "better": "...", "why": "..."}],',
    ' "comment": "two or three sentences of overall feedback"}',
    'Write all feedback in English.',
    '',
    `RECORDING TRANSCRIPT (${section.title}):`,
    section.transcriptText,
    '',
    'STUDENT SUMMARY:',
    summary,
  ].join('\n');
  return askJson(prompt, opts);
}

module.exports = { translateExplanations, gradeSummary };
