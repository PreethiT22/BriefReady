import { useEffect, useRef, useState } from 'react';
import Landing from './components/Landing.jsx';
import Loading from './components/Loading.jsx';
import Review from './components/Review.jsx';
import { analyzeRequest } from './api.js';

// How long after the results appear before the "try a new request" popup slides in.
// Long enough for the highlighter animation to finish first.
const POPUP_DELAY_MS = 2500;

// Styles for the popup and the cancel button live here so this is the only file you need to change.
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
@media (max-width: 560px) {
  .next-popup { right: 0.75rem; left: 0.75rem; bottom: 0.75rem; width: auto; }
}
`;

function NextRequestPopup({ onNew, onDismiss }) {
  // Escape closes it. It never takes focus away from the results the person is reading.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onDismiss(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  return (
    <div className="next-popup" role="dialog" aria-modal="false" aria-labelledby="next-popup-title">
      <h2 id="next-popup-title">Reviewing another request?</h2>
      <p>Start fresh whenever you like. This review is not saved, so it will be cleared.</p>
      <div className="next-popup-actions">
        <button className="btn-primary" onClick={onNew}>Try a new request</button>
        <button className="btn-secondary" onClick={onDismiss}>Keep reviewing</button>
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState('landing');
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [focusSignal, setFocusSignal] = useState(0);
  const [popupVisible, setPopupVisible] = useState(false);
  const requestId = useRef(0);       // lets us ignore the answer to a request that was cancelled
  const dismissedFor = useRef(-1);   // the request the popup was already dismissed for

  async function start(text) {
    const id = ++requestId.current;
    setDraft(text);
    setError('');
    setPopupVisible(false);
    setView('loading');
    try {
      const result = await analyzeRequest(text);
      if (id !== requestId.current) return; // cancelled while waiting
      setSession({ text, result, replies: [], changelog: [], example: null, requestId: id });
      setView('review');
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e.message);
      setView('landing');
    }
    window.scrollTo(0, 0);
  }

  // Go back from the loading screen. The server may still finish the request, but we ignore its answer.
  function cancelLoading() {
    requestId.current += 1;
    setView('landing');
    setFocusSignal((n) => n + 1);
  }

  function openExample(ex) {
    setPopupVisible(false);
    setSession({ text: ex.text, result: ex.result, replies: ex.replies || [], changelog: ex.changelog || [], example: ex.title, requestId: null });
    setView('review');
    window.scrollTo(0, 0);
  }

  function backToStart({ clear = false } = {}) {
    setPopupVisible(false);
    if (clear) setDraft('');
    setView('landing');
    setFocusSignal((n) => n + 1);
    window.scrollTo(0, 0);
  }

  function dismissPopup() {
    if (session) dismissedFor.current = session.requestId;
    setPopupVisible(false);
  }

  // Show the popup once per live result, after a short pause. Saved examples already have their own banner.
  useEffect(() => {
    if (view !== 'review' || !session || session.example || dismissedFor.current === session.requestId) return undefined;
    const t = setTimeout(() => setPopupVisible(true), POPUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [view, session && session.requestId]); // eslint-disable-line react-hooks/exhaustive-deps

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
        <Review session={session} onChange={setSession} onNew={() => backToStart()} />
        {popupVisible && <NextRequestPopup onNew={() => backToStart({ clear: true })} onDismiss={dismissPopup} />}
      </>
    );
  } else {
    screen = <Landing onAnalyze={start} onOpenExample={openExample} error={error} initialText={draft} focusSignal={focusSignal} />;
  }

  return (
    <>
      <style>{CSS}</style>
      {screen}
    </>
  );
}