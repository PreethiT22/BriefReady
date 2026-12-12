import { useEffect, useRef, useState } from 'react';
import Brand from './Brand.jsx';
import { EXAMPLES } from '../examples/index.js';
import { previewVague } from '../lib/vague.js';

const SAMPLE = 'Build a modern website for my coffee shop. It should be simple and look professional. I need it as soon as possible. Customers should be able to see the menu and place orders.';
const MIN = 20;
const MAX = 8000;

const STEPS = [
  ['Paste the request', 'Drop in the message exactly as the client sent it.'],
  ['Every quote is checked', 'Code confirms each quoted phrase appears in the request, word for word. Anything it cannot find is set aside.'],
  ['Read the margin notes', 'Each point is marked confirmed, unclear or missing, next to the words it came from.'],
  ['Ask, then merge the answers', 'Send the questions. When the client replies, paste it in and the brief updates, with a record of what changed.'],
];

function counts(s) {
  return [['confirmed', s.confirmed], ['unclear', s.unclear], ['missing', s.missing], ['needs your review', s.needs_review]].filter(([, n]) => n > 0);
}

export default function Landing({ onAnalyze, onOpenExample, error, initialText, focusSignal }) {
  const [text, setText] = useState(initialText || '');
  const ref = useRef(null);
  const vague = previewVague(text);
  const len = text.trim().length;
  const ok = len >= MIN && text.length <= MAX;

  useEffect(() => { if (focusSignal > 0 && ref.current) ref.current.focus(); }, [focusSignal]);

  function submit(e) {
    e.preventDefault();
    if (ok) onAnalyze(text.trim());
  }

  return (
    <div className="landing">
      <header className="band">
        <nav className="topbar" aria-label="Main">
          <Brand light />
          <div className="topnav">
            <a href="#examples">Examples</a>
            <a href="#how">How it works</a>
          </div>
        </nav>
        <div className="hero">
          <div className="hero-copy">
            <h1>Know what the client actually said.</h1>
            <p className="lede">
              Paste a project request. BriefReady marks what is confirmed, what is unclear and what nobody has decided yet,
              and ties every point to the client’s own words.
            </p>
            <ul className="assurances">
              <li>Every quote is checked against the request, word for word</li>
              <li>Nothing goes into the brief that the client did not write</li>
              <li>You can edit and copy everything</li>
            </ul>
          </div>

          <form className="pad" onSubmit={submit} aria-labelledby="pad-label">
            <div className="pad-head">
              <label id="pad-label" htmlFor="request">Paste the client’s request</label>
              <button type="button" className="linkish" onClick={() => setText(SAMPLE)}>Fill in a sample</button>
            </div>
            <div className="pad-paper">
              <textarea
                id="request"
                ref={ref}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="“Build a modern website quickly…”"
                spellCheck="false"
                rows={9}
                maxLength={MAX + 500}
              />
            </div>
            <div className="spotted" aria-live="polite">
              {vague.length > 0 ? (
                <>
                  <span className="spotted-label">Vague wording spotted</span>
                  {vague.map((w) => <mark key={w} className="chip-vague">{w}</mark>)}
                </>
              ) : (
                <span className="muted">Words like “modern” or “ASAP” get marked here as you type.</span>
              )}
            </div>
            <div className="pad-foot">
              <span className={'count' + (text.length > MAX ? ' over' : '')}>{text.length.toLocaleString()} of {MAX.toLocaleString()} characters</span>
              <button className="btn-primary" type="submit" disabled={!ok}>Review this request</button>
            </div>
            {len > 0 && len < MIN && <p className="hint">Add a little more. A request needs at least {MIN} characters.</p>}
            {error && <p role="alert" className="error">{error}</p>}
          </form>
        </div>
      </header>

      <main className="desk">
        <section id="examples" className="examples" aria-labelledby="examples-title">
          <h2 id="examples-title">Three requests, three kinds of gaps</h2>
          <p className="section-sub">These are saved examples, not live runs. Open one to see the full review.</p>
          <div className="example-row">
            {EXAMPLES.map((ex) => (
              <article className="example" key={ex.id}>
                <p className="example-kind">{ex.kind}</p>
                <h3>{ex.title}</h3>
                <p className="excerpt">“{ex.excerpt}”</p>
                <ul className="counts" aria-label="First read of this request">
                  {counts(ex.beforeSummary || ex.result.summary).map(([label, n]) => (
                    <li key={label} className={'count-' + label.split(' ')[0]}>{n} {label}</li>
                  ))}
                </ul>
                <p className="example-note">{ex.note}</p>
                <button className="btn-secondary" onClick={() => onOpenExample(ex)}>Open this example</button>
              </article>
            ))}
          </div>
        </section>

        <section id="how" className="how" aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol className="steps">
            {STEPS.map(([title, body], i) => (
              <li key={title}>
                <span className="step-n" aria-hidden="true">{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="foot">
        <p>BriefReady drafts a brief for you to review. It never decides for the client.</p>
        <p>The text you paste is sent to an AI service for analysis, so please avoid confidential client details while this is a demo.</p>
      </footer>
    </div>
  );
}
