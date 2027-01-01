// Scoring for the evaluation set. YOU write the samples and the labels (expected phrases).
// "False Confirmed" = a Confirmed item whose evidence does not overlap any phrase you labelled
// as an explicit requirement. This is a human-labelled measure, not a claim of general accuracy.

const overlap = (a, b) => !!a && !!b && a.start < b.end && b.start < a.end;

export function locate(text, phrase) {
  const i = text.indexOf(phrase);
  if (i === -1) throw new Error('Labelled phrase not found in the request text: "' + phrase + '"');
  return { start: i, end: i + phrase.length, phrase };
}

export function scoreSample(sample, result) {
  const expC = (sample.expected.confirmed || []).map((p) => locate(sample.text, p));
  const expU = (sample.expected.unclear || []).map((p) => locate(sample.text, p));
  const confirmed = result.requirements.filter((r) => r.status === 'confirmed');
  const unclear = result.requirements.filter((r) => r.status === 'unclear');
  const falseConfirmed = confirmed.filter((r) => !expC.some((e) => overlap(r.span, e)));
  const confirmedHit = expC.filter((e) => confirmed.some((r) => overlap(r.span, e)));
  const unclearHit = expU.filter((e) => unclear.some((r) => overlap(r.span, e)) || (result.vagueTerms || []).some((v) => overlap(v.span, e)));
  return {
    id: sample.id,
    confirmed: confirmed.length,
    falseConfirmed: falseConfirmed.map((r) => r.evidence),
    expectedConfirmed: expC.length,
    confirmedHit: confirmedHit.length,
    missedConfirmed: expC.filter((e) => !confirmedHit.includes(e)).map((e) => e.phrase),
    expectedUnclear: expU.length,
    unclearHit: unclearHit.length,
    missedUnclear: expU.filter((e) => !unclearHit.includes(e)).map((e) => e.phrase),
    unverifiedClaimsCaught: result.requirements.filter((r) => r.status === 'needs_review' && !(r.flags || []).includes('support_check')).length,
    heldBySupportCheck: result.requirements.filter((r) => (r.flags || []).includes('support_check')).length,
    questions: result.questions.length,
    quotesVerbatim: confirmed.every((r) => sample.text.slice(r.span.start, r.span.end) === r.evidence),
  };
}

export function aggregate(rows) {
  const sum = (k) => rows.reduce((a, r) => a + (Array.isArray(r[k]) ? r[k].length : r[k]), 0);
  const ratio = (a, b) => (b === 0 ? null : Number((a / b).toFixed(3)));
  return {
    samples: rows.length,
    confirmedItems: sum('confirmed'),
    falseConfirmed: sum('falseConfirmed'),
    falseConfirmedRate: ratio(sum('falseConfirmed'), sum('confirmed')),
    confirmedRecall: ratio(sum('confirmedHit'), sum('expectedConfirmed')),
    unclearRecall: ratio(sum('unclearHit'), sum('expectedUnclear')),
    unverifiedClaimsCaught: sum('unverifiedClaimsCaught'),
    heldBySupportCheck: sum('heldBySupportCheck'),
    avgQuestions: rows.length ? Number((sum('questions') / rows.length).toFixed(1)) : 0,
    allQuotesVerbatim: rows.every((r) => r.quotesVerbatim),
  };
}

export function toMarkdown(rows, agg, meta) {
  const pct = (x) => (x === null ? 'n/a' : (x * 100).toFixed(1) + '%');
  const L = ['# BriefReady evaluation report', '', 'Model: ' + meta.model + ' | Samples: ' + agg.samples + ' | Run: ' + meta.date + ' | Double-check: ' + (meta.check === false ? 'off (baseline)' : 'on'), '',
    '| Metric | Result |', '|---|---|',
    '| Confirmed items produced | ' + agg.confirmedItems + ' |',
    '| False Confirmed (not matching your labels) | ' + agg.falseConfirmed + ' (' + pct(agg.falseConfirmedRate) + ') |',
    '| Confirmed recall (your labelled requirements found) | ' + pct(agg.confirmedRecall) + ' |',
    '| Unclear recall (your labelled vague phrases found) | ' + pct(agg.unclearRecall) + ' |',
    '| AI claims the validator could not verify | ' + agg.unverifiedClaimsCaught + ' |',
    '| Items held back or softened by the double-check | ' + agg.heldBySupportCheck + ' |',
    '| Average questions per request | ' + agg.avgQuestions + ' |',
    '| Every Confirmed quote is verbatim from the request | ' + (agg.allQuotesVerbatim ? 'yes' : 'NO') + ' |', '', '## Per sample', ''];
  for (const r of rows) {
    L.push('- **' + r.id + '**: confirmed ' + r.confirmedHit + '/' + r.expectedConfirmed + ', unclear ' + r.unclearHit + '/' + r.expectedUnclear +
      (r.falseConfirmed.length ? ', FALSE CONFIRMED: ' + r.falseConfirmed.map((x) => '"' + x + '"').join(', ') : '') +
      (r.missedConfirmed.length ? ', missed confirmed: ' + r.missedConfirmed.map((x) => '"' + x + '"').join(', ') : '') +
      (r.missedUnclear.length ? ', missed unclear: ' + r.missedUnclear.map((x) => '"' + x + '"').join(', ') : ''));
  }
  return L.join('\n');
}
