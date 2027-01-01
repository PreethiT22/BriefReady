import { useCallback, useEffect, useState } from 'react';
import { createLink, getLinkAnswers, applyLinkAnswers, revokeLink } from '../api.js';
import { copyText } from '../lib/copy.js';
import { applyMerged, formatDay, formatWhen } from '../lib/session.js';

// Send the open questions to the client as a private link, then add their answers to the brief in one click.
export default function SendLink({ session, onChange, hasEdits }) {
  const { result, link } = session;
  const questions = result.questions || [];
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState(null);
  const [copied, setCopied] = useState(false);
  const url = link ? window.location.origin + '/answer/' + link.id : '';

  const check = useCallback(async (quiet = false) => {
    if (!link) return;
    if (!quiet) { setBusy('check'); setError(''); }
    try {
      setStatus(await getLinkAnswers(link.id, link.ownerKey));
    } catch (e) {
      if (!quiet) setError(e.status === 404 ? 'This link no longer works. The server may have restarted, or it was stopped.' : e.message);
    }
    if (!quiet) setBusy('');
  }, [link && link.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // look for answers when the panel opens, and every 30 seconds while it stays open
  useEffect(() => {
    if (!link) { setStatus(null); return undefined; }
    check(true);
    const t = setInterval(() => check(true), 30000);
    return () => clearInterval(t);
  }, [link && link.id, check]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    setBusy('create');
    setError('');
    try {
      const payload = {
        title: title.trim() || undefined,
        questions: questions.slice(0, 12).map((q) => ({
          topic: q.topic,
          text: q.text.slice(0, 400),
          options: (q.options || []).slice(0, 6).map((o) => o.slice(0, 120)),
          label: (q.about || '').slice(0, 120),
        })),
      };
      const made = await createLink(payload);
      onChange({ ...session, link: { id: made.id, ownerKey: made.ownerKey, expiresAt: made.expiresAt, durable: made.durable, createdAt: Date.now(), questionCount: made.questionCount, appliedSubmittedAt: null } });
    } catch (e) { setError(e.message); }
    setBusy('');
  }

  async function copy() {
    if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
  }

  async function apply() {
    if (hasEdits && !window.confirm('Adding the answers regenerates your documents and replaces your edits. Continue?')) return;
    setBusy('apply');
    setError('');
    try {
      const merged = await applyLinkAnswers(link.id, link.ownerKey, { text: session.text, projectType: result.projectType, requirements: result.requirements, replies: session.replies });
      const next = applyMerged(session, merged, merged.replyText);
      onChange({ ...next, link: { ...link, appliedSubmittedAt: status ? status.submittedAt : null } });
    } catch (e) { setError(e.message); }
    setBusy('');
  }

  async function stop() {
    if (!window.confirm('Stop sharing this link? The client will no longer be able to answer, and any answers not yet added are lost.')) return;
    setBusy('revoke');
    setError('');
    try { await revokeLink(link.id, link.ownerKey); } catch (e) { if (e.status !== 404) { setError(e.message); setBusy(''); return; } }
    onChange({ ...session, link: null });
    setStatus(null);
    setBusy('');
  }

  const answered = status && status.status === 'answered';
  const applied = answered && link && link.appliedSubmittedAt === status.submittedAt;

  return (
    <section className="sheet send" aria-labelledby="send-title">
      <h2 id="send-title" className="sheet-title">Ask the client without copying and pasting</h2>
      <p className="section-sub">
        Send them a private link. They see only the questions below, pick or type their answers, and you add the answers to the brief in one click. They never see your brief.
      </p>

      {!link && (
        <>
          {questions.length === 0 ? (
            <p className="muted">Nothing is left open, so there is nothing to send.</p>
          ) : (
            <>
              <label htmlFor="link-title" className="field-label">Project name shown to the client (optional)</label>
              <input id="link-title" className="text-input" type="text" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Bakery website" />
              <div className="editor-actions">
                <button className="btn-primary" onClick={create} disabled={busy === 'create'}>{busy === 'create' ? 'Creating the link…' : 'Create a link for the client'}</button>
                <span className="muted">{Math.min(questions.length, 12)} {questions.length === 1 ? 'question' : 'questions'} will be shared.</span>
              </div>
            </>
          )}
        </>
      )}

      {link && (
        <>
          <label htmlFor="link-url" className="field-label">Send this link to the client</label>
          <div className="link-row">
            <input id="link-url" className="text-input" readOnly value={url} onFocus={(e) => e.target.select()} />
            <button className="btn-primary" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="muted small">The client can answer until {formatDay(link.expiresAt)}. Anyone with the link can answer, so send it only to the client.</p>
          {!link.durable && (
            <p className="warn-box">
              This server keeps links in memory only. If it restarts or goes to sleep, the link stops working. Connect a MongoDB database (MONGODB_URI) so links last.
            </p>
          )}

          <div className="link-status" aria-live="polite">
            {!status && <p className="muted">Checking for answers…</p>}
            {status && !answered && <p><strong>Waiting for the client.</strong> Nothing has been answered yet. This page checks again every 30 seconds.</p>}
            {answered && (
              <>
                <p><strong>The client answered {status.answeredCount} of {status.totalQuestions} questions</strong> on {formatWhen(status.submittedAt)}.</p>
                <ul className="answer-preview">
                  {status.answers.map((a) => (
                    <li key={a.questionId}>
                      <span className="ap-q">{a.question}</span>
                      <span className="ap-a">{a.value}</span>
                      <span className="ap-kind">{a.kind === 'option' ? 'picked from the suggestions' : 'typed by the client'}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="editor-actions">
            <button className="btn-primary" onClick={apply} disabled={!answered || applied || busy === 'apply'}>
              {busy === 'apply' ? 'Adding…' : applied ? 'Answers already added' : 'Add the answers to the brief'}
            </button>
            <button className="btn-secondary" onClick={() => check(false)} disabled={busy === 'check'}>{busy === 'check' ? 'Checking…' : 'Check again'}</button>
            <button className="linkish" onClick={stop} disabled={busy === 'revoke'}>Stop sharing this link</button>
          </div>
          {answered && !applied && <p className="muted small">Specific answers move items to Confirmed in the client’s own words. Vague or very short answers stay open.</p>}
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
