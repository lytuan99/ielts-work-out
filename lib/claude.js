// Calls the local Claude Code CLI in print mode (`claude -p`). No API key needed:
// it uses whatever account Claude Code is signed in with on this laptop.
'use strict';
const { spawn } = require('node:child_process');

function runClaude(prompt, { command = 'claude', model = '', timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['-p', '--output-format', 'json', ...(model ? ['--model', model] : [])], { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Claude timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start "${command}": ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let wrapper = null;
      try { wrapper = JSON.parse(out); } catch { /* not JSON */ }
      if (code !== 0 || wrapper?.is_error) {
        const why = wrapper?.result || wrapper?.terminal_reason || err || out;
        return reject(new Error(`Claude failed (exit ${code}): ${String(why).slice(0, 300)}`));
      }
      resolve(wrapper ? String(wrapper.result ?? '') : out);
    });
    child.stdin.end(prompt);
  });
}

// Pull the first JSON object/array out of a model reply.
function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in Claude reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

async function askJson(prompt, opts) {
  const text = await runClaude(prompt, opts);
  return extractJson(text);
}

module.exports = { runClaude, askJson };
