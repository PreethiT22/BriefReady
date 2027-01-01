// Usage: npm run eval            (reads eval/samples.json)
//        node eval/run.js path/to/samples.json
// Use a REAL model (not MOCK_LLM) and your OWN labelled requests. Report only what this prints.
import 'dotenv/config';
import fs from 'node:fs';
import { analyze } from '../src/services/analyze.js';
import { scoreSample, aggregate, toMarkdown } from '../src/eval/score.js';

const file = process.argv[2] || 'eval/samples.json';
if (!fs.existsSync(file)) {
  console.error('Missing ' + file + '.\nCopy eval/samples.example.json to eval/samples.json, then replace the examples with 15 to 20 of YOUR OWN requests and YOUR OWN labels.');
  process.exit(1);
}
if (process.env.MOCK_LLM === 'true') console.warn('WARNING: MOCK_LLM is true. Mock results are meaningless for evaluation.\n');

const check = process.env.EVAL_CHECK !== 'off'; // EVAL_CHECK=off gives the baseline without the double-check
const { samples } = JSON.parse(fs.readFileSync(file, 'utf8'));
const delay = Number(process.env.EVAL_DELAY_MS) || 2500; // stay under free-tier rate limits
const rows = [];
for (const s of samples) {
  try {
    const result = await analyze(s.text, { check });
    rows.push(scoreSample(s, result));
    console.log('ok   ' + s.id);
  } catch (e) {
    console.error('FAIL ' + s.id + ': ' + e.message);
  }
  await new Promise((r) => setTimeout(r, delay));
}
const agg = aggregate(rows);
const meta = { model: process.env.LLM_MODEL || process.env.GEMINI_MODEL || 'unknown', date: new Date().toISOString().slice(0, 10), check };
const md = toMarkdown(rows, agg, meta);
fs.writeFileSync('eval/report.md', md);
fs.writeFileSync('eval/report-' + (check ? 'with-check' : 'baseline') + '.md', md);
console.log('\n' + md + '\n\nSaved eval/report.md');
