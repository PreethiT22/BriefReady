import { useState } from 'react';
import Sheet from './Sheet.jsx';
import { rangesFromReply } from '../lib/highlight.js';

function describe(c) {
  switch (c.type) {
    case 'resolved': {
      const was = { unclear: 'Unclear', missing: 'Missing', absent: 'Not mentioned' }[c.before] || 'Open';
      return { head: c.label, tag: was + ' to Confirmed', tone: 'ok', body: (c.via === 'link' ? 'Client answered: “' : 'Client replied: “') + c.evidence + '”' };
    }
    case 'partial_answer': return { head: c.label, tag: 'Still open', tone: 'warn', body: 'The client said “' + c.evidence + '”, which is not specific enough to confirm.' };
    case 'unverified_answer': return { head: c.label, tag: 'Not used', tone: 'bad', body: 'The AI quoted words that are not in the reply, so nothing changed.' };
    case 'added': return { head: c.label, tag: c.after === 'confirmed' ? 'New and confirmed' : 'New and unclear', tone: 'ok', body: 'Client replied: “' + c.evidence + '”' };
    case 'unverified_addition': return { head: c.label, tag: 'Not added', tone: 'bad', body: 'The AI quoted words that are not in the reply, so it was left out.' };
    default: return { head: c.label || 'Change', tag: c.type, tone: 'warn', body: '' };
  }
}

export default function ReplyPanel({ session, onApply, merging, error }) {
  const [reply, setReply] = useState('');
  const { replies, changelog, result } = session;
  const nextRound = replies.length + 1;
  const canApply = reply.trim().length >= 3 && !merging && replies.length < 9;
  const noneOpen = !result.openItems || result.openItems.length === 0;

  async function submit(e) {
    e.preventDefault();
    if (!canApply) return;
    const ok = await onApply(reply.trim());
    if (ok) setReply('');
  }

  return (
    <section className="sheet reply" aria-labelledby="r-title">
      <h2 id="r-title" className="sheet-title">When the client replies</h2>
      <p className="section-sub">
        Paste their answer. Each point they settle moves to Confirmed, with their reply kept as separate evidence. Vague answers stay open.
      </p>

      {noneOpen ? (
        <p className="muted">Nothing is left open, so there is nothing to settle.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="reply" className="sr-only">Client’s reply, round {nextRound}</label>
          <textarea id="reply" className="editor reply-box" rows={5} value={reply} maxLength={4000}
            onChange={(e) => setReply(e.target.value)} placeholder="Paste the client’s reply here" />
          <div className="editor-actions">
            <button className="btn-primary" type="submit" disabled={!canApply}>{merging ? 'Reading the reply…' : 'Update the brief'}</button>
            <span className="muted">Round {nextRound}</span>
          </div>
          {error && <p role="alert" className="error">{error}</p>}
        </form>
      )}

      {changelog.length > 0 && (
        <div className="changes">
          <h3>What changed</h3>
          <ol className="timeline">
            {[...changelog].reverse().map((c, k) => {
              const d = describe(c);
              return (
                <li key={k} className={'change change-' + d.tone}>
                  <div className="change-head"><strong>{d.head}</strong><span className="change-tag">{d.tag}</span></div>
                  {d.body && <p>{d.body}</p>}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {replies.length > 0 && (
        <div className="reply-log">
          <h3>Replies received</h3>
          {replies.map((t, k) => (
            <Sheet key={k} title={'Reply ' + (k + 1)} text={t} ranges={rangesFromReply(t, result, k + 1)} legend={false} />
          ))}
        </div>
      )}
    </section>
  );
}
