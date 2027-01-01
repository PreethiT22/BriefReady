import { useMemo } from 'react';
import { buildSegments } from '../lib/highlight.js';

// The client's own words, marked up like a proofread page.
export default function Sheet({ title, text, ranges, selected, onSelect, animate = false, legend = true }) {
  const segs = useMemo(() => buildSegments(text, ranges), [text, ranges]);
  let n = 0;
  return (
    <section className={'sheet' + (animate ? ' sheet-animate' : '')} aria-label={title}>
      <h2 className="sheet-title">{title}</h2>
      <p className="sheet-text">
        {segs.map((s, k) => {
          if (!s.type) return <span key={k}>{s.text}</span>;
          const linked = s.id && s.id.startsWith('r') && onSelect;
          const props = {
            className: 'mark mark-' + s.type + (selected === s.id ? ' is-selected' : ''),
            'data-mark': s.id,
            style: animate ? { '--i': n++ } : undefined,
          };
          if (linked) {
            props.role = 'button';
            props.tabIndex = 0;
            props.onClick = () => onSelect(s.id);
            props.onKeyDown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(s.id); } };
          }
          return <mark key={k} {...props}>{s.text}</mark>;
        })}
      </p>
      {legend && (
        <ul className="legend" aria-label="Key to the marks">
          <li><mark className="mark mark-confirmed">Confirmed</mark></li>
          <li><mark className="mark mark-unclear">Unclear</mark></li>
          <li><mark className="mark mark-resolved">Settled by a reply</mark></li>
          <li><mark className="mark mark-vague">Vague wording</mark></li>
        </ul>
      )}
    </section>
  );
}
