// SQLite storage for all learning data (built-in node:sqlite, Node 22.13+).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section_key TEXT NOT NULL,
  kind TEXT NOT NULL,              -- 'test' | 'retest'
  submitted_at TEXT NOT NULL,
  duration_sec INTEGER,
  correct INTEGER NOT NULL,
  total INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS answers (
  attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  qid TEXT NOT NULL,
  number INTEGER NOT NULL,
  given TEXT,
  is_correct INTEGER NOT NULL,
  reason TEXT,
  note TEXT,
  PRIMARY KEY (attempt_id, qid)
);
CREATE TABLE IF NOT EXISTS dictation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  words_total INTEGER NOT NULL,
  words_correct INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dictation_lines (
  run_id INTEGER NOT NULL REFERENCES dictation_runs(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  typed TEXT,
  PRIMARY KEY (run_id, idx)
);
CREATE TABLE IF NOT EXISTS summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  section_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  score REAL,
  feedback TEXT                    -- JSON from the AI grader
);
CREATE TABLE IF NOT EXISTS progress (
  section_key TEXT PRIMARY KEY,
  step TEXT NOT NULL,
  passed INTEGER NOT NULL DEFAULT 0,
  passed_at TEXT
);
CREATE TABLE IF NOT EXISTS explanations_en (
  qid TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notes (
  section_key TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

function open(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'ieltsworkout.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

module.exports = { open };
