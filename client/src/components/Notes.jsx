const GROUPS = [
  { key: 'confirmed', title: 'Confirmed', sub: 'The client wrote it, and the quote is checked against the request.' },
  { key: 'unclear', title: 'Unclear', sub: 'Mentioned, but open to more than one reading.' },
  { key: 'missing', title: 'Missing', sub: 'Decisions the request does not make.' },
  { key: 'needs_review', title: 'Needs your review', sub: 'Kept out of the brief: either the client’s words could not be found, or the double-check found the quote does not state something to build.' },
];

function Note({ r, i, text, selected, onSelect }) {
  const sel = selected === 'r' + i;
  const closest = r.status === 'needs_review' && r.relatedSpan ? text.slice(r.relatedSpan.start, r.relatedSpan.end) : null;
  return (
    <article
      id={'note-r' + i}
      className={'note note-' + r.status + (sel ? ' is-selected' : '')}
      onClick={() => onSelect('r' + i)}
    >
      <h4>{r.name}</h4>
      {r.source === 'client_reply' && (
        <p className="by-reply">
          {r.answerKind === 'option' ? 'Confirmed by the client’s answer (picked from the suggestions)' : r.answerKind === 'typed' ? 'Confirmed by the client’s answer' : 'Confirmed by the client’s reply'}
          {r.replyRound > 1 ? ' (round ' + r.replyRound + ')' : ''}
        </p>
      )}
      {r.evidence && <blockquote className={r.source === 'client_reply' ? 'quote quote-reply' : 'quote'}>{r.evidence}</blockquote>}
      {r.supersedes && r.supersedes.evidence && <p className="was">Before the reply, the request said “{r.supersedes.evidence}”.</p>}
      {r.status === 'needs_review' && (
        <>
          {r.claimedEvidence && <p className="claimed">The AI quoted “{r.claimedEvidence}”, which is not in the request.</p>}
          {closest && <p className="closest">Closest wording in the request: “{closest}”</p>}
        </>
      )}
      {r.supportCheck && (
        <p className="held">{r.status === 'needs_review' ? 'Held back by the double-check: ' : 'Moved to Unclear by the double-check: '}{r.supportCheck.reason}</p>
      )}
      {(r.status === 'unclear' || r.status === 'missing') && r.reason && <p className="reason">{r.reason}</p>}
    </article>
  );
}

export default function Notes({ result, text, selected, onSelect }) {
  const open = (result.openItems || []).filter((o) => o.source === 'gap');
  return (
    <div className="notes">
      {GROUPS.map((g) => {
        const items = result.requirements.map((r, i) => ({ r, i })).filter(({ r }) => r.status === g.key);
        const gaps = g.key === 'missing' ? open : [];
        if (items.length === 0 && gaps.length === 0) return null;
        return (
          <section key={g.key} id={'group-' + g.key} className={'note-group group-' + g.key} aria-labelledby={'gh-' + g.key}>
            <h3 id={'gh-' + g.key}>{g.title} <span className="group-n">{items.length}</span></h3>
            <p className="group-sub">{g.sub}</p>
            {items.map(({ r, i }) => <Note key={i} r={r} i={i} text={text} selected={selected} onSelect={onSelect} />)}
            {gaps.length > 0 && (
              <div className="not-mentioned">
                <p>Topics the request never mentions. This does not mean the client ruled them out.</p>
                <ul>{gaps.map((o) => <li key={o.topic}>{o.label}</li>)}</ul>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
