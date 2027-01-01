const NAMES = {
  email: ['email', 'emails'],
  link: ['link', 'links'],
  phone: ['phone number', 'phone numbers'],
  address: ['address', 'addresses'],
  name: ['name', 'names'],
};

// { email: 1, name: 2 } -> "1 email, 2 names"
export function describeCounts(counts = {}) {
  return Object.keys(NAMES)
    .filter((k) => counts[k] > 0)
    .map((k) => counts[k] + ' ' + NAMES[k][counts[k] === 1 ? 0 : 1])
    .join(', ');
}

// Add the reply's hidden details to the request's.
export function sumPrivacy(a, b) {
  if (!a && !b) return undefined;
  const x = a || { masked: false, counts: {}, total: 0 };
  const y = b || { masked: false, counts: {}, total: 0 };
  const counts = {};
  for (const k of Object.keys(NAMES)) counts[k] = (x.counts[k] || 0) + (y.counts[k] || 0);
  return { masked: x.masked || y.masked, counts, total: (x.total || 0) + (y.total || 0) };
}
