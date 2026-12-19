# IELTS WorkOut

Personal IELTS Listening practice, organised by test section. Every section keeps its
test, review (answers, explanations, video), careful listening, dictation, summary,
retest and score history in one place.

## Requirements

- Node.js 22.13 or newer (uses the built-in `node:sqlite`, no `npm install` needed)
- Claude Code signed in on this laptop (`claude` in your PATH) for English explanations
  and summary grading

## Start

```bash
cd ~/my-data/IeltsWorkOut
npm start            # or: node server.js
```

Open http://localhost:4300

Optional, once:

```bash
npm run audio        # download all 40 mp3 files so the app works offline
npm run translate    # prepare English explanations for all 200 questions up front
```

Without `npm run audio`, audio streams from study4. Without `npm run translate`,
explanations are translated per section the first time you open Review.

## Study flow per section

Test → Review → Listen → Dictation → Summary → Retest.
A retest passes at the threshold in Settings (default 100%). If it does not pass,
the section goes back to Dictation; repeat until it passes.

## Where data lives

- `config.json`: port, `dataDir`, `passThreshold`, `claudeCommand` (also editable in Settings)
- `<dataDir>/ieltsworkout.db`: all your attempts, answers, reasons, dictation, summaries
- `<dataDir>/audio/`: downloaded audio
- `data/source/`: crawled test content and explanations (read only)

Back up by copying the `dataDir` folder.
