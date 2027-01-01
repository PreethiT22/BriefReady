import { useEffect, useState } from 'react';
import Brand from './Brand.jsx';
import { getPublicLink, submitAnswers } from '../api.js';
import { formatDay } from '../lib/session.js';

const NEEDS_TEXT = /\(please/i;

// The only page a client ever sees: the questions, nothing else.
export default function AnswerPage({ id }) {
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [picks, setPicks] = useState({});   // questionId -> chosen option
  const [typed, setTyped] = useState({});   // questionId -> own words
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    document.title = 'Questions for you';
    let live = true;
    getPublicLink(id)
      .then((d) => {
        if (!live) return;
        setData(d);
        const p = {}; const t = {};
        for (const [qid, v] of Object.entries(d.previous || {})) { if (v.option) p[qid] = v.option; if (v.text) t[qid] = v.text; }
        setPicks(p); setTyped(t);
      })
      .catch((e) => live && setProblem(e.status === 410 ? 'This link has expired. Please ask for a new one.' : e.status === 404 ? 'This link was not found. It may have been stopped, or the address is incomplete.' : e.message));
    return () => { live = false; };
  }, [id]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    const answers = [];
    for (const q of data.questions) {
      const option = picks[q.id];
      const text = (typed[q.id] || '').trim();
      if (!option && !text) continue;
      if (option && NEEDS_TEXT.test(option) && !text) { setError('Please describe your answer where you chose “' + option + '”.'); return; }
      answers.push({ questionId: q.id, ...(option ? { option } : {}), ...(text ? { text } : {}) });
    }
    if (answers.length === 0) { setError('Please answer at least one question.'); return; }
    setSending(true);
    try { await submitAnswers(id, answers); setDone(true); } catch (err) { setError(err.message); }
    setSending(false);
  }

  return (
    <div className="answer-page">
      <header className="slim"><Brand light /></header>
      <main className="answer-wrap">
        {problem && (
          <section className="sheet" role="alert">
            <h1 className="sheet-title">This link is not available</h1>
            <p>{problem}</p>
          </section>
        )}

        {!problem && !data && <p className="muted" role="status">Loading the questions…</p>}

        {data && done && (
          <section className="sheet answer-done" role="status">
            <h1 className="sheet-title">Thank you</h1>
            <p>Your answers were sent. You do not need to do anything else.</p>
            <p className="muted">If you want to change something, you can open this link again until {formatDay(data.expiresAt)}.</p>
            <button className="btn-secondary" onClick={() => setDone(false)}>Change my answers</button>
          </section>
        )}

        {data && !done && (
          <form onSubmit={submit}>
            <h1 className="answer-title">A few questions{data.title ? ' about ' + data.title : ' about your project'}</h1>
            <p className="section-sub">
              Answer what you can. Pick one of the suggestions or write your own answer, and skip anything you are not sure about. Your answers go only to the person who sent you this link.
            </p>

            {data.questions.map((q, i) => (
              <fieldset key={q.id} className="sheet answer-q">
                <legend className="answer-legend"><span className="answer-n">{i + 1}.</span> {q.text}</legend>
                {q.options.length > 0 && (
                  <div className="answer-options" role="radiogroup" aria-label={'Suggestions for question ' + (i + 1)}>
                    {q.options.map((o) => (
                      <label key={o} className={'answer-opt' + (picks[q.id] === o ? ' is-on' : '')}>
                        <input type="radio" name={q.id} value={o} checked={picks[q.id] === o} onChange={() => setPicks({ ...picks, [q.id]: o })} />
                        <span>{o}</span>
                      </label>
                    ))}
                    {picks[q.id] && <button type="button" className="linkish" onClick={() => setPicks({ ...picks, [q.id]: undefined })}>Clear my choice</button>}
                  </div>
                )}
                <label htmlFor={'t-' + q.id} className="field-label">
                  {picks[q.id] && NEEDS_TEXT.test(picks[q.id]) ? 'Please describe your answer' : q.options.length > 0 ? 'Or write your own answer' : 'Your answer'}
                </label>
                <textarea id={'t-' + q.id} className="answer-text" rows={2} maxLength={400} value={typed[q.id] || ''} onChange={(e) => setTyped({ ...typed, [q.id]: e.target.value })} />
              </fieldset>
            ))}

            {error && <p role="alert" className="error">{error}</p>}
            <div className="editor-actions">
              <button className="btn-primary" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send my answers'}</button>
              <span className="muted small">You can answer until {formatDay(data.expiresAt)}.</span>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
