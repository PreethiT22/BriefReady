import { useEffect, useMemo, useState } from 'react';
import Brand from './Brand.jsx';
import Sheet from './Sheet.jsx';
import Notes from './Notes.jsx';
import Questions from './Questions.jsx';
import Deliverables from './Deliverables.jsx';
import ReplyPanel from './ReplyPanel.jsx';
import SendLink from './SendLink.jsx';
import { rangesFromResult } from '../lib/highlight.js';
import { mergeReply } from '../api.js';
import { describeCounts } from '../lib/privacy.js';
import { applyMerged } from '../lib/session.js';

const PILLS = [
  ['confirmed', 'confirmed'],
  ['unclear', 'unclear'],
  ['missing', 'missing'],
  ['needs_review', 'to review'],
];

function PrivacyLine({ privacy }) {
  if (!privacy) return null; // saved examples were not run through the shield
  let text;
  if (!privacy.masked) text = 'The privacy shield was off, so the AI saw this text exactly as pasted.';
  else if (privacy.total === 0) text = 'Privacy shield: no emails, phone numbers, links, street addresses or names in greetings and signatures were found to hide.';
  else text = 'Privacy shield: ' + privacy.total + (privacy.total === 1 ? ' detail was' : ' details were') + ' hidden before the AI saw this text (' + describeCounts(privacy.counts) + '). They are shown in full here because this page runs in your browser.';
  return <p className={'privacy-line' + (privacy.masked ? '' : ' privacy-off')}>{text}</p>;
}

function SupportLine({ check }) {
  if (!check || check.reason === 'off') return null; // saved examples, or the double-check was switched off
  let text;
  if (!check.ran) text = 'The double-check could not run this time, so Confirmed items were not re-read. They are still checked against the client’s words.';
  else if (check.checked === 0) return null;
  else if (check.held === 0) text = 'Double-check: all ' + check.checked + ' Confirmed ' + (check.checked === 1 ? 'item was' : 'items were') + ' re-read and kept.';
  else text = 'Double-check: ' + check.held + ' of ' + check.checked + ' Confirmed ' + (check.checked === 1 ? 'item was' : 'items were') + ' held back or softened. The reason is shown on each note.';
  return <p className={'privacy-line' + (check.ran ? '' : ' privacy-off')}>{text}</p>;
}

export default function Review({ session, onChange, onNew, restored, onDismissRestored }) {
  const { text, result, replies } = session;
  const [selected, setSelected] = useState(null);
  const [drafts, setDrafts] = useState(result.outputs);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState('');
  const [animate, setAnimate] = useState(true);

  const ranges = useMemo(() => rangesFromResult(text, result), [text, result]);

  // regenerated documents replace the drafts
  useEffect(() => { setDrafts(result.outputs); }, [result.outputs]);
  useEffect(() => { const t = setTimeout(() => setAnimate(false), 2500); return () => clearTimeout(t); }, []);

  const hasEdits = Object.keys(drafts).some((k) => drafts[k] !== result.outputs[k]);

  function select(id) {
    setSelected(id);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const opts = { block: 'nearest', behavior: reduce ? 'auto' : 'smooth' };
    const note = document.getElementById('note-' + id);
    const mark = document.querySelector('[data-mark="' + id + '"]');
    if (note) note.scrollIntoView(opts);
    if (mark) mark.scrollIntoView(opts);
  }

  async function apply(reply) {
    if (hasEdits && !window.confirm('Updating the brief regenerates your documents and replaces your edits. Continue?')) return false;
    setMerging(true);
    setMergeError('');
    try {
      const merged = await mergeReply({ text, projectType: result.projectType, requirements: result.requirements, replies, reply, mask: session.mask !== false });
      onChange(applyMerged({ ...session, replies: [...replies, reply] }, { ...merged, changelog: merged.changelog || [] }, null));
      return true;
    } catch (e) {
      setMergeError(e.message);
      return false;
    } finally {
      setMerging(false);
    }
  }

  const jump = (key) => { const el = document.getElementById('group-' + key); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  return (
    <div className="review">
      <header className="slim">
        <Brand light />
        <button className="btn-ghost" onClick={onNew}>Try your own request</button>
      </header>

      {restored && !session.example && (
        <p className="example-banner">
          Welcome back. Your last review was restored from this browser. <button className="linkish" onClick={onDismissRestored}>Dismiss</button>
        </p>
      )}

      {session.example && (
        <p className="example-banner">
          You are looking at a saved example: “{session.example}”. It is not a live run. You can still use the reply box below if the server is running.
        </p>
      )}

      <div className="review-head">
        <h1 className="review-title">What the client actually said</h1>
        <ul className="pills" aria-label="Summary">
          {PILLS.map(([key, label]) => (
            <li key={key}>
              <button className={'pill pill-' + key} onClick={() => jump(key)} disabled={!result.summary[key]}>
                {result.summary[key]} {label}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <PrivacyLine privacy={result.privacy} />
      <SupportLine check={result.supportCheck} />

      <div className="review-grid">
        <div className="col-sheet">
          <Sheet title="The client’s request" text={text} ranges={ranges} selected={selected} onSelect={select} animate={animate} />
        </div>
        <div className="col-notes">
          <Notes result={result} text={text} selected={selected} onSelect={select} />
        </div>
      </div>

      <div className="review-stack">
        <Questions questions={result.questions} moreQuestions={result.moreQuestions} text={result.outputs.questions} />
        {!session.example && <SendLink session={session} onChange={onChange} hasEdits={hasEdits} />}
        <Deliverables outputs={result.outputs} drafts={drafts} setDrafts={setDrafts} />
        <ReplyPanel session={session} onApply={apply} merging={merging} error={mergeError} />
      </div>

      <footer className="foot foot-review">
        <p>This is a draft for you to review. Anything marked “To be confirmed” has not been agreed with the client.</p>
      </footer>
    </div>
  );
}
