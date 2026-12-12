const BASE = import.meta.env.VITE_API_BASE || '/api';

async function post(path, body) {
  let res;
  try {
    res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new Error((data && data.error) || 'Something went wrong (' + res.status + '). Please try again.');
  return data;
}

export const analyzeRequest = (text) => post('/analyze', { text });
export const mergeReply = (payload) => post('/merge', payload);
