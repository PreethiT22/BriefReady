import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMasker, toOriginal, restoreResult } from '../src/services/mask.js';

const mask = (t) => { const m = createMasker(); return { m, r: m.mask(t) }; };

test('emails, links and phone numbers are hidden', () => {
  const t = 'Mail me at priya.sharma@example.com or call +91 98765 43210. Our old site is https://old-shop.example.org/home.';
  const { r } = mask(t);
  assert.ok(!r.masked.includes('priya.sharma@example.com'));
  assert.ok(!r.masked.includes('98765'));
  assert.ok(!r.masked.includes('old-shop.example.org'));
  assert.match(r.masked, /\[EMAIL_1\]/);
  assert.match(r.masked, /\[PHONE_1\]/);
  assert.match(r.masked, /\[LINK_1\]\./); // trailing full stop is not part of the link
  assert.deepEqual(r.counts, { email: 1, link: 1, phone: 1, address: 0, name: 0 });
});

test('money, dates and ordinary numbers are NOT mistaken for phone numbers', () => {
  const t = 'Budget is 50000 rupees. Deliver by 15 January 2027 or 2027-01-15. We need 12 pages and 200 products. Invoice 1234567.';
  const { r } = mask(t);
  assert.equal(r.total, 0);
  assert.equal(r.masked, t);
});

test('street addresses with a street word are hidden', () => {
  const { r } = mask('Our shop is at 12 Gandhi Road, Hyderabad. Another is 7B Green Park Colony.');
  assert.ok(!r.masked.includes('Gandhi Road'));
  assert.ok(!r.masked.includes('Green Park Colony'));
  assert.equal(r.counts.address, 2);
});

test('names in greetings, "my name is" and signatures are hidden', () => {
  const t = 'Hi Priya,\nMy name is Rahul Verma and I need a website.\nThanks,\nRahul Verma';
  const { r } = mask(t);
  assert.ok(!r.masked.includes('Priya'));
  assert.ok(!r.masked.includes('Verma'));
  assert.equal(r.counts.name, 3);
  assert.match(r.masked, /I need a website/);
});

test('generic greetings are left alone and the same value always gets the same placeholder', () => {
  const { r } = mask('Hi team,\nWrite to a@b.com. Also a@b.com again.');
  assert.match(r.masked, /Hi team,/);
  assert.equal(r.masked.match(/\[EMAIL_1\]/g).length, 2);
  assert.ok(!r.masked.includes('[EMAIL_2]'));
});

test('unmask restores the original text exactly', () => {
  const t = 'Hi Priya,\nCall 98765 43210 or mail priya@example.com. Visit www.shop.example.com now.\nRegards,\nPriya Rao';
  const { m, r } = mask(t);
  assert.equal(m.unmask(r.masked), t);
});

test('positions in masked text map back to the original text', () => {
  const t = 'Contact priya@example.com about the gallery page. Phone 98765 43210 is for urgent things.';
  const { r } = mask(t);
  const at = (s) => r.masked.indexOf(s);
  const g = { start: at('gallery page'), end: at('gallery page') + 'gallery page'.length };
  const o = { start: toOriginal(r.tokens, g.start, false), end: toOriginal(r.tokens, g.end, true) };
  assert.equal(t.slice(o.start, o.end), 'gallery page');
  // a span covering a placeholder maps to the whole original value
  const e = { start: at('[EMAIL_1]'), end: at('[EMAIL_1]') + '[EMAIL_1]'.length };
  const oe = { start: toOriginal(r.tokens, e.start, false), end: toOriginal(r.tokens, e.end, true) };
  assert.equal(t.slice(oe.start, oe.end), 'priya@example.com');
  // a position in the middle of a placeholder snaps to the original value's edges
  const inside = at('[EMAIL_1]') + 3;
  assert.equal(toOriginal(r.tokens, inside, false), t.indexOf('priya@example.com'));
  assert.equal(toOriginal(r.tokens, inside, true), t.indexOf('priya@example.com') + 'priya@example.com'.length);
});

test('restoreResult unmasks strings and remaps spans', () => {
  const t = 'Mail priya@example.com: we need a gallery page.';
  const { m, r } = mask(t);
  const start = r.masked.indexOf('[EMAIL_1]');
  const result = { requirements: [{ evidence: 'Mail [EMAIL_1]', span: { start: 0, end: start + 9 } }], outputs: { brief: 'quote: [EMAIL_1]' } };
  const out = restoreResult(result, r.tokens, m.unmask);
  assert.equal(out.requirements[0].evidence, 'Mail priya@example.com');
  assert.equal(t.slice(out.requirements[0].span.start, out.requirements[0].span.end), 'Mail priya@example.com');
  assert.equal(out.outputs.brief, 'quote: priya@example.com');
});

test('applyKnown hides already-seen values inside a snippet', () => {
  const m = createMasker();
  m.mask('Reach me at priya@example.com please.');
  assert.equal(m.applyKnown('You wrote "reach priya@example.com".'), 'You wrote "reach [EMAIL_1]".');
});

test('text with no personal details is returned unchanged', () => {
  const t = 'Build a modern e-commerce website quickly. Users should be able to browse products.';
  const { r } = mask(t);
  assert.equal(r.masked, t);
  assert.equal(r.total, 0);
});
