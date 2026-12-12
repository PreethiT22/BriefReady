import { useState } from 'react';
import Landing from './components/Landing.jsx';
import Loading from './components/Loading.jsx';
import Review from './components/Review.jsx';
import { analyzeRequest } from './api.js';

export default function App() {
  const [view, setView] = useState('landing');
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [focusSignal, setFocusSignal] = useState(0);

  async function start(text) {
    setDraft(text);
    setError('');
    setView('loading');
    try {
      const result = await analyzeRequest(text);
      setSession({ text, result, replies: [], changelog: [], example: null });
      setView('review');
    } catch (e) {
      setError(e.message);
      setView('landing');
    }
    window.scrollTo(0, 0);
  }

  function openExample(ex) {
    setSession({ text: ex.text, result: ex.result, replies: ex.replies || [], changelog: ex.changelog || [], example: ex.title });
    setView('review');
    window.scrollTo(0, 0);
  }

  function backToStart() {
    setView('landing');
    setFocusSignal((n) => n + 1);
    window.scrollTo(0, 0);
  }

  if (view === 'loading') return <Loading />;
  if (view === 'review' && session) {
    return <Review session={session} onChange={setSession} onNew={backToStart} />;
  }
  return <Landing onAnalyze={start} onOpenExample={openExample} error={error} initialText={draft} focusSignal={focusSignal} />;
}
