import { useEffect, useRef, useState } from 'react';
import Landing from './components/Landing.jsx';
import Loading from './components/Loading.jsx';
import Review from './components/Review.jsx';
import AnswerPage from './components/AnswerPage.jsx';
import { analyzeRequest } from './api.js';
import { loadSession, saveSession } from './lib/session.js';

// How long after the results appear before the "try a new request" popup slides in.
const POPUP_DELAY_MS = 2500;
const ANSWER_ROUTE = /^\/answer\/([A-Za-z0-9_-]{8,40})\/?$/;

const CSS = `
.next-popup {
  position: fixed; right: 1.25rem; bottom: 1.25rem; z-index: 60;
  width: min(22rem, calc(100vw - 2.5rem));
  background: var(--sheet, #fff); color: var(--ink, #16213a);
  border: 1px solid var(--line, #d3dae5); border-top: 6px solid var(--hl, #ffd84d); border-radius: 3px;
  padding: 1.1rem 1.2rem 1.15rem;
  box-shadow: 0 22px 44px -18px rgba(6, 12, 28, 0.55), 0 2px 0 var(--line, #d3dae5);
  animation: next-popup-in 0.35s ease-out both;
}
.next-popup h2 { font-family: var(--display, Georgia, serif); font-weight: 400; font-size: 1.3rem; line-height: 1.2; margin: 0; }
.next-popup p { color: var(--muted, #586179); font-size: 0.95rem; margin: 0.45rem 0 0; }
.next-popup-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-top: 0.95rem; }
@keyframes next-popup-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.cancel-float { position: fixed; top: 1.3rem; right: 1.5rem; z-index: 60; }
@media (max-width: 560px) { .next-popup { right: 0.75rem; left: 0.75rem; bottom: 0.75rem; width: auto; } }
`;

function NextRequestPopup({ onNew, onDismiss }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onDismiss(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  return (
    <div className="next-popup" role="dialog" aria-modal="false" aria-labelledby="next-popup-title">
      <h2 id="next-popup-title">Reviewing another request?</h2>
      <p>Start fresh whenever you like. This review is kept in this browser only, and a new request replaces it.</p>
      <div className="next-popup-actions">
        <button className="btn-primary" onClick={onNew}>Try a new request</button>
        <button className="btn-secondary" onClick={onDismiss}>Keep reviewing</button>
      </div>
    </div>
  );
}

function Workspace() {
  const saved = useRef(loadSession()).current;
  const [view, setView] = useState(saved ? 'review' : 'landing');
  const [session, setSession] = useState(saved);
  const [restored, setRestored] = useState(!!saved);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [focusSignal, setFocusSignal] = useState(0);
  const [maskPref, setMaskPref] = useState(saved ? saved.mask !== false : true);
  const [checkPref, setCheckPref] = useState(saved ? saved.check !== false : true);
  const [popupVisible, setPopupVisible] = useState(false);
  const requestId = useRef(0);
  const dismissedFor = useRef(-1);

  // keep the real review in this browser (examples are never stored)
  useEffect(() => { if (session === null || (session && !session.example)) saveSession(session); }, [session]);

  async function start(text, opts = {}) {
    const mask = opts.mask !== false;
    const check = opts.check !== false;
    const id = ++requestId.current;
    setMaskPref(mask);
    setCheckPref(check);
    setDraft(text);
    setError('');
    setPopupVisible(false);
    setRestored(false);
    setView('loading');
    try {
      const result = await analyzeRequest(text, { mask, check });
      if (id !== requestId.current) return; // cancelled while waiting
      setSession({ text, result, replies: [], changelog: [], example: null, requestId: id, mask, check, link: null });
      setView('review');
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e.message);
      setView('landing');
    }
    window.scrollTo(0, 0);
  }

  function cancelLoading() {
    requestId.current += 1;
    setView('landing');
    setFocusSignal((n) => n + 1);
  }

  function openExample(ex) {
    setPopupVisible(false);
    setRestored(false);
    setSession({ text: ex.text, result: ex.result, replies: ex.replies || [], changelog: ex.changelog || [], example: ex.title, requestId: null });
    setView('review');
    window.scrollTo(0, 0);
  }

  function backToStart({ clear = false } = {}) {
    if (session && session.link && !window.confirm('You sent questions to the client. Starting a new request replaces this review, so you could not add their answers to it. Continue?')) return;
    setPopupVisible(false);
    setRestored(false);
    setSession(null); // also clears the copy kept in this browser
    if (clear) setDraft('');
    setView('landing');
    setFocusSignal((n) => n + 1);
    window.scrollTo(0, 0);
  }

  function dismissPopup() {
    if (session) dismissedFor.current = session.requestId;
    setPopupVisible(false);
  }

  useEffect(() => {
    if (view !== 'review' || !session || session.example || restored || dismissedFor.current === session.requestId) return undefined;
    const t = setTimeout(() => setPopupVisible(true), POPUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [view, session && session.requestId, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  let screen;
  if (view === 'loading') {
    screen = (
      <>
        <Loading />
        <button className="btn-ghost cancel-float" onClick={cancelLoading}>Cancel and go back</button>
      </>
    );
  } else if (view === 'review' && session) {
    screen = (
      <>
        <Review session={session} onChange={setSession} onNew={() => backToStart()} restored={restored} onDismissRestored={() => setRestored(false)} />
        {popupVisible && <NextRequestPopup onNew={() => backToStart({ clear: true })} onDismiss={dismissPopup} />}
      </>
    );
  } else {
    screen = <Landing onAnalyze={start} onOpenExample={openExample} error={error} initialText={draft} focusSignal={focusSignal} initialMask={maskPref} initialCheck={checkPref} />;
  }

  return (
    <>
      <style>{CSS}</style>
      {screen}
    </>
  );
}

export default function App() {
  // the page a client opens from the link: only their questions, nothing else
  const m = ANSWER_ROUTE.exec(window.location.pathname);
  return m ? <AnswerPage id={m[1]} /> : <Workspace />;
}
