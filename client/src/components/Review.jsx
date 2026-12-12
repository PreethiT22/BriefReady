import { useEffect, useMemo, useState } from 'react';
import Brand from './Brand.jsx';
import Sheet from './Sheet.jsx';
import Notes from './Notes.jsx';
import Questions from './Questions.jsx';
import Deliverables from './Deliverables.jsx';
import ReplyPanel from './ReplyPanel.jsx';
import { rangesFromResult } from '../lib/highlight.js';
import { mergeReply } from '../api.js';

const PILLS = [
  ['confirmed', 'confirmed'],
  ['unclear', 'unclear'],
  ['missing', 'missing'],
  ['needs_review', 'to review'],
];

export default function Review({ session, onChange, onNew }) {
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
    const hasEdits = Object.keys(drafts).some((k) => drafts[k] !== result.outputs[k]);
    if (hasEdits && !window.confirm('Updating the brief regenerates your documents and replaces your edits. Continue?')) return false;
    setMerging(true);
    setMergeError('');
    try {
      const merged = await mergeReply({ text, projectType: result.projectType, requirements: result.requirements, replies, reply });
      onChange({
        ...session,
        replies: [...replies, reply],
        changelog: [...session.changelog, ...merged.changelog],
        result: { ...result, ...merged, vagueTerms: result.vagueTerms },
      });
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
        <Deliverables outputs={result.outputs} drafts={drafts} setDrafts={setDrafts} />
        <ReplyPanel session={session} onApply={apply} merging={merging} error={mergeError} />
      </div>

      <footer className="foot foot-review">
        <p>This is a draft for you to review. Anything marked “To be confirmed” has not been agreed with the client.</p>
      </footer>
    </div>
  );
}
