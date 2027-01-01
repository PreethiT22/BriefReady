import { useState } from 'react';
import { copyText } from '../lib/copy.js';

const WHEN = { 1: 'Ask first', 2: 'Ask next', 3: 'Can wait' };

export default function Questions({ questions, moreQuestions, text }) {
  const [copied, setCopied] = useState(false);
  async function copyAll() {
    if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
  }
  return (
    <section className="sheet questions" aria-labelledby="q-title">
      <div className="sheet-head">
        <div>
          <h2 id="q-title" className="sheet-title">Questions for the client</h2>
          <p className="section-sub">Most important first. Each one is tied to something the request left open.</p>
        </div>
        <button className="btn-secondary" onClick={copyAll}>{copied ? 'Copied' : 'Copy all questions'}</button>
      </div>
      {questions.length === 0 ? (
        <p className="muted">Nothing is left open. Every point is confirmed.</p>
      ) : (
        <ol className="q-list">
          {questions.map((q) => (
            <li key={q.id} className={'q q-p' + q.priority}>
              <span className="q-when">{WHEN[q.priority] || 'Ask next'}</span>
              <p className="q-text">{q.text}</p>
              {q.options && q.options.length > 0 && (
                <ul className="q-options" aria-label="Suggested answers">
                  {q.options.map((o) => <li key={o}>{o}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
      {moreQuestions > 0 && <p className="muted">{moreQuestions} lower-priority {moreQuestions === 1 ? 'question is' : 'questions are'} held back to keep this list short.</p>}
    </section>
  );
}
