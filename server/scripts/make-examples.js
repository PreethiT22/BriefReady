// Generates the three saved examples used by the landing page.
//   node scripts/make-examples.js --scripted   uses scripted model replies (works offline, no key)
//   node scripts/make-examples.js              uses YOUR real model from .env (recommended before you submit)
// Everything after the model call (verification, vague words, gaps, questions, brief) is the real pipeline.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { analyze } from '../src/services/analyze.js';
import { merge } from '../src/services/merge.js';

const scripted = process.argv.includes('--scripted');
const outDir = path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) || '../client/src/examples');
fs.mkdirSync(outDir, { recursive: true });

const reply = (obj) => async () => JSON.stringify(obj);
const req = (name, status, evidence, reason = 'r', category = 'general') => ({ name, status, evidence, reason, category });

const EXAMPLES = [
  {
    id: 'online-shop',
    text: 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.',
    analysis: { projectType: 'ecommerce', requirements: [
      req('E-commerce website', 'confirmed', 'e-commerce website', 'The client states the type of site.'),
      req('Product browsing', 'confirmed', 'Users should be able to browse products'),
      req('Purchase capability', 'confirmed', 'purchase them'),
      req('Design expectations', 'unclear', 'modern', "'Modern' has no agreed meaning."),
      req('Delivery deadline', 'unclear', 'quickly', 'No date or duration is given.'),
      req('Payment method', 'missing', null, 'No payment method is mentioned.'),
    ] },
    reply: 'Please deliver by 20 January 2027. Use our green and white brand colours. Payments through Stripe and UPI.',
    mergeAnswers: { answers: [
      { topic: 'timeline', outcome: 'answered', evidence: 'by 20 January 2027', summary: 'Date given.' },
      { topic: 'design', outcome: 'answered', evidence: 'green and white brand colours', summary: 'Brand colours given.' },
      { topic: 'payments', outcome: 'answered', evidence: 'Stripe and UPI', summary: 'Payment methods given.' },
    ], additions: [] },
  },
  {
    id: 'bakery',
    text: 'We need a simple website for our bakery with Home, Menu and Contact pages. The menu should list our cakes with prices. Please finish by 15 January 2027. We will send the photos and logo.',
    analysis: { projectType: 'website', requirements: [
      req('Pages', 'confirmed', 'Home, Menu and Contact pages'),
      req('Menu with prices', 'confirmed', 'The menu should list our cakes with prices'),
      req('Delivery date', 'confirmed', 'by 15 January 2027'),
      req('Photos and logo from the client', 'confirmed', 'We will send the photos and logo'),
      req('Overall style', 'unclear', 'simple', "'Simple' can mean few pages or a plain design."),
      req('Hosting and domain', 'missing', null, 'Not mentioned.'),
      req('Budget', 'missing', null, 'Not mentioned.'),
    ] },
  },
  {
    id: 'gym-app',
    text: 'Create a mobile app for our gym members, ASAP. It should be user-friendly and have class booking. Members should get reminders before their class.',
    analysis: { projectType: 'mobile_app', requirements: [
      req('Mobile app for gym members', 'confirmed', 'mobile app for our gym members'),
      req('Class booking', 'confirmed', 'class booking'),
      req('Class reminders', 'confirmed', 'Members should get reminders before their class'),
      req('Delivery deadline', 'unclear', 'ASAP', 'No date is given.'),
      req('Ease of use', 'unclear', 'user-friendly', 'No measure of what counts as friendly.'),
      req('Membership payments', 'confirmed', 'pay for memberships in the app', 'Suggested by the AI.'),
      req('Target platforms', 'missing', null, 'Android, iOS or both is not stated.'),
    ] },
  },
];

for (const ex of EXAMPLES) {
  const analysisLlm = scripted ? reply(ex.analysis) : undefined;
  const analysis = await analyze(ex.text, analysisLlm ? { llm: analysisLlm } : {});
  let result = analysis;
  let replies = [];
  let changelog = [];
  if (ex.reply) {
    const mergeLlm = scripted ? reply(ex.mergeAnswers) : undefined;
    const merged = await merge(
      { text: ex.text, projectType: analysis.projectType, requirements: analysis.requirements, replies: [], reply: ex.reply },
      mergeLlm ? { llm: mergeLlm } : {}
    );
    result = { ...analysis, ...merged, vagueTerms: analysis.vagueTerms };
    replies = [ex.reply];
    changelog = merged.changelog;
  }
  const file = path.join(outDir, ex.id + '.json');
  fs.writeFileSync(file, JSON.stringify({ id: ex.id, text: ex.text, beforeSummary: analysis.summary, result, replies, changelog, scripted }, null, 2));
  console.log('wrote ' + file + '  (' + JSON.stringify(result.summary) + ')');
}
