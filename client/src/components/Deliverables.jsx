import { useState } from 'react';
import { copyText } from '../lib/copy.js';

const TABS = [
  { key: 'brief', label: 'Brief', hint: 'Only confirmed points are stated as fact. Everything else says “To be confirmed”.' },
  { key: 'checklist', label: 'Checklist', hint: 'Deliverables the client confirmed, then what still needs an answer.' },
  { key: 'questions', label: 'Message to the client', hint: 'Ready to paste into an email or chat.' },
];

export default function Deliverables({ outputs, drafts, setDrafts }) {
  const [tab, setTab] = useState('brief');
  const [copied, setCopied] = useState('');
  const current = TABS.find((t) => t.key === tab);
  const edited = drafts[tab] !== outputs[tab];

  async function copy() {
    if (await copyText(drafts[tab])) { setCopied(tab); setTimeout(() => setCopied(''), 1800); }
  }

  return (
    <section className="sheet deliverables" aria-labelledby="d-title">
      <h2 id="d-title" className="sheet-title">Your documents</h2>
      <div className="tabs" role="tablist" aria-label="Documents">
        {TABS.map((t) => (
          <button key={t.key} role="tab" id={'tab-' + t.key} aria-selected={tab === t.key} aria-controls="d-panel"
            className={'tab' + (tab === t.key ? ' is-on' : '')} onClick={() => setTab(t.key)}>
            {t.label}{drafts[t.key] !== outputs[t.key] ? ' (edited)' : ''}
          </button>
        ))}
      </div>
      <div id="d-panel" role="tabpanel" aria-labelledby={'tab-' + tab}>
        <p className="section-sub">{current.hint} You can edit the text below.</p>
        <textarea
          className="editor"
          value={drafts[tab]}
          onChange={(e) => setDrafts({ ...drafts, [tab]: e.target.value })}
          spellCheck="false"
          aria-label={current.label}
          rows={Math.min(22, Math.max(9, drafts[tab].split('\n').length + 1))}
        />
        <div className="editor-actions">
          <button className="btn-primary" onClick={copy}>{copied === tab ? 'Copied' : 'Copy ' + current.label.toLowerCase()}</button>
          {edited && <button className="linkish" onClick={() => setDrafts({ ...drafts, [tab]: outputs[tab] })}>Undo my edits</button>}
        </div>
      </div>
    </section>
  );
}
