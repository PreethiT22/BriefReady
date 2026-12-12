import { useEffect, useState } from 'react';
import Brand from './Brand.jsx';

const STEPS = [
  'Reading the request',
  'Checking every quote against the client’s own words',
  'Looking for decisions nobody has made yet',
  'Preparing the brief and the questions',
];

export default function Loading() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, STEPS.length - 1)), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="loading" role="status" aria-live="polite">
      <Brand light />
      <div className="loading-sheet">
        <span className="loading-bar" aria-hidden="true" />
        <p className="loading-line">{STEPS[i]}</p>
        <p className="loading-sub">This usually takes a few seconds.</p>
      </div>
    </div>
  );
}
