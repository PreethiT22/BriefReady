// Checks that saved briefs and client answer links really work against YOUR database.
//   npm run check:mongo            uses MONGODB_URI from .env
//   node scripts/check-mongo.js --memory   runs the same checks on the in-memory store (to see the script itself works)
import 'dotenv/config';
import { createMemoryStore, createMongoStore } from '../src/store.js';
import { buildLinkDoc, normalizeAnswers } from '../src/services/links.js';

const useMemory = process.argv.includes('--memory');
if (!useMemory && !process.env.MONGODB_URI) { console.error('MONGODB_URI is not set. Add it to .env, or run with --memory.'); process.exit(1); }

const store = useMemory ? createMemoryStore() : await createMongoStore({ uri: process.env.MONGODB_URI, dbName: 'briefready_check' });
const ok = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };

try {
  console.log('Store: ' + store.kind);
  const { doc } = buildLinkDoc({ title: 'Check', questions: [{ topic: 'timeline', text: 'When?', options: ['Within 1 week'] }] });
  await store.createLink(doc);
  const got = await store.getLink(doc.id);
  ok('link can be created and read', !!got && got.title === 'Check' && got.questions.length === 1);
  const answers = normalizeAnswers(got, [{ questionId: 'q1', option: 'Within 1 week' }]);
  const saved = await store.saveAnswers(doc.id, answers, Date.now());
  ok('answers can be saved', !!saved && saved.answers.length === 1);
  const again = await store.getLink(doc.id);
  ok('answers are read back', again.answers[0].value === 'Within 1 week' && again.submissions === 1);
  ok('link can be removed', (await store.removeLink(doc.id)) === true && (await store.getLink(doc.id)) === null);

  const b = await store.create({ title: 't', text: 'x'.repeat(30), state: { n: 1 } });
  await store.update(b.id, { n: 2 });
  const brief = await store.get(b.id);
  ok('saved brief keeps versions', brief.version === 2 && brief.history.length === 1);
  await store.remove(b.id);
  ok('saved brief can be removed', (await store.get(b.id)) === null);
  console.log(process.exitCode ? '\nSomething failed. Read the FAIL lines above.' : '\nAll checks passed.');
} finally {
  if (store.close) await store.close();
}
