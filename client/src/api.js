const BASE = import.meta.env.VITE_API_BASE || '/api';

async function request(method, path, body, headers = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Something went wrong (' + res.status + '). Please try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export const analyzeRequest = (text, { mask = true, check = true } = {}) => request('POST', '/analyze', { text, mask, check });
export const previewMask = (text) => request('POST', '/mask-preview', { text });
export const mergeReply = (payload) => request('POST', '/merge', payload);

// client answer links
export const createLink = (payload) => request('POST', '/links', payload);
export const getPublicLink = (id) => request('GET', '/links/' + encodeURIComponent(id) + '/public');
export const submitAnswers = (id, answers) => request('POST', '/links/' + encodeURIComponent(id) + '/answers', { answers });
export const getLinkAnswers = (id, ownerKey) => request('GET', '/links/' + encodeURIComponent(id) + '/answers', null, { 'x-owner-key': ownerKey });
export const applyLinkAnswers = (id, ownerKey, payload) => request('POST', '/links/' + encodeURIComponent(id) + '/apply', payload, { 'x-owner-key': ownerKey });
export const revokeLink = (id, ownerKey) => request('DELETE', '/links/' + encodeURIComponent(id), null, { 'x-owner-key': ownerKey });
