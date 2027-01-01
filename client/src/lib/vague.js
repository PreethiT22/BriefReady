// A small preview of the vague-word detector so the paste box can react instantly.
// The real detection (with positions and suggested answers) happens on the server.
const RE = /\b(?:as soon as possible|asap|modern|simple|clean|minimal|professional|beautiful|attractive|stunning|premium|high[- ]quality|quickly|quick|fast|soon|urgent(?:ly)?|immediately|user[- ]friendly|intuitive|easy to use|scalable|robust|secure|reliable|flexible|and so on|and more|something like|similar to|etc\.?)(?![\p{L}\p{N}])/giu;

export function previewVague(text) {
  const seen = new Set();
  const out = [];
  for (const m of text.matchAll(RE)) {
    const w = m[0].toLowerCase();
    if (!seen.has(w)) { seen.add(w); out.push(m[0]); }
  }
  return out;
}
