// Turns spans into marked-up segments of the client's text.
const RANK = { confirmed: 5, resolved: 4, unclear: 3, vague: 2, related: 1 };

export function rangesFromResult(text, result) {
  const ranges = [];
  result.requirements.forEach((r, i) => {
    if (r.source === 'client_reply') {
      // the original wording this reply settled (for example "quickly") stays visible as resolved
      const old = r.supersedes && r.supersedes.evidence;
      const at = old ? text.indexOf(old) : -1;
      if (at >= 0) ranges.push({ id: 'r' + i, type: 'resolved', start: at, end: at + old.length });
      return;
    }
    if ((r.status === 'confirmed' || r.status === 'unclear') && r.span) ranges.push({ id: 'r' + i, type: r.status, start: r.span.start, end: r.span.end });
    else if (r.status === 'needs_review' && (r.span || r.relatedSpan)) { const sp = r.span || r.relatedSpan; ranges.push({ id: 'r' + i, type: 'related', start: sp.start, end: sp.end }); }
  });
  (result.vagueTerms || []).forEach((v, i) => ranges.push({ id: 'v' + i, type: 'vague', start: v.span.start, end: v.span.end }));
  return ranges;
}

export function rangesFromReply(replyText, result, round) {
  const ranges = [];
  result.requirements.forEach((r, i) => {
    if (r.source === 'client_reply' && r.replyRound === round && r.span && (r.status === 'confirmed' || r.status === 'unclear')) {
      ranges.push({ id: 'r' + i, type: r.status, start: r.span.start, end: r.span.end });
    }
  });
  return ranges;
}

export function buildSegments(text, ranges) {
  const cuts = new Set([0, text.length]);
  for (const r of ranges) { cuts.add(Math.max(0, r.start)); cuts.add(Math.min(text.length, r.end)); }
  const pts = [...cuts].sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a === b) continue;
    let best = null;
    for (const r of ranges) if (r.start <= a && r.end >= b && (!best || RANK[r.type] > RANK[best.type])) best = r;
    const seg = { text: text.slice(a, b), type: best ? best.type : null, id: best ? best.id : null };
    const prev = segs[segs.length - 1];
    if (prev && prev.type === seg.type && prev.id === seg.id) prev.text += seg.text; else segs.push(seg);
  }
  return segs;
}
