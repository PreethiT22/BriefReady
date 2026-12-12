// Context-aware gap detection. A checklist is an ANALYSIS AID, not a list of requirements.
// "absent" means the request never touches the topic. It does NOT mean the client excluded it.
// "mentioned" is a keyword check only: the topic appears, but details may still be missing.

const item = (id, label, priority, question, re) => ({ id, label, priority, question, re });

const COMMON = [
  item('timeline', 'Deadline or delivery date', 1, 'What is the deadline, and are there any milestones before it?',
    /deadline|due date|\bby\s+(?:the\s+)?\d|\bwithin\s+\d|\b\d+\s*(?:days?|weeks?|months?)\b|launch date|go[- ]?live|delivery date/i),
  item('budget', 'Budget', 1, 'What is the budget for this project?',
    /budget|\bcost|\bprice|pricing|\bfee\b|[$\u20b9\u20ac\u00a3]\s?\d|\b(?:usd|inr|eur|rs\.?)\s?\d|\bpay(?:ment)? terms/i),
  item('design', 'Design references and style', 2, 'Do you have design references, brand colours or a logo I should follow?',
    /reference|mock-?up|figma|wireframe|brand|colou?rs?|\blogo\b|\btheme\b|style guide|\blayout\b/i),
  item('content', 'Content and asset ownership', 2, 'Who will provide the text, images and logo, and by when?',
    /\bcontent\b|\bcopy\b|\bimages?\b|\bphotos?\b|\bassets?\b|\bwording\b|\btext\b/i),
  item('hosting', 'Hosting and domain', 2, 'Who arranges hosting and the domain name?',
    /hosting|\bdomain\b|\bdeploy|\bserver\b|\bvps\b/i),
  item('done', 'Definition of done', 2, 'How will we agree that the work is finished (acceptance criteria)?',
    /acceptance|sign[- ]?off|definition of done|\bapproved?\b|\btesting\b|\bqa\b/i),
  item('revisions', 'Revision rounds', 3, 'How many rounds of revisions are included?', /revisions?|\brounds?\b|\bchanges after\b/i),
  item('maintenance', 'Support after launch', 3, 'Is support or maintenance expected after launch?', /maintenance|\bsupport\b|after launch|\bupdates?\b/i),
  item('tech', 'Technology preferences', 3, 'Are there technology or platform preferences (for example WordPress, Shopify, React)?',
    /wordpress|shopify|\breact\b|\bnode\b|\bangular\b|\bvue\b|\bstack\b|framework|\bplatform\b|\bcms\b|laravel|django|flutter/i),
];

const BY_TYPE = {
  website: [
    item('pages', 'Pages and sections', 1, 'Which pages are needed (for example Home, About, Contact)?', /\bpages?\b|\bhome\b|\babout\b|\bcontact\b|\bsections?\b|\bblog\b|\bgallery\b/i),
    item('responsive', 'Device and browser support', 3, 'Which devices and browsers must it support?', /mobile|responsive|\bdevices?\b|\bbrowsers?\b|\btablet\b/i),
    item('cms', 'Content editing', 3, 'Do you need to edit the content yourself (an admin panel)?', /\bcms\b|admin|edit(?:able)?\b|\bmanage\b/i),
  ],
  ecommerce: [
    item('catalogue', 'Product catalogue', 1, 'How many products are there, and what details does each product have?', /products?|catalog(?:ue)?|\bitems?\b|\bshop\b|\bstore\b/i),
    item('checkout', 'Cart and checkout', 2, 'What should the cart and checkout process include?', /checkout|\bcart\b|\bbasket\b|purchase|\bbuy\b|\border(?:s|ing)?\b/i),
    item('payments', 'Payment methods', 1, 'Which payment methods should be supported?', /payments?|stripe|razorpay|paypal|\bupi\b|credit card|debit card|\bcod\b|cash on delivery/i),
    item('shipping', 'Shipping and delivery', 2, 'How will shipping and delivery work (regions, charges)?', /shipping|courier|\bdelivery\b|\bpostage\b|fulfil/i),
    item('inventory', 'Inventory and order management', 2, 'Do you need stock tracking and an admin area to manage orders?', /inventory|\bstock\b|admin|manage orders|dashboard/i),
    item('accounts', 'Customer accounts', 2, 'Do customers need accounts, or can they check out as guests?', /log\s?in|sign\s?(?:in|up)|accounts?|register|\bguest\b|registered users/i),
    item('returns', 'Taxes, returns and refunds', 3, 'What are the tax, returns and refund rules?', /\btax(?:es)?\b|\bgst\b|\bvat\b|returns?\b|refunds?/i),
  ],
  mobile_app: [
    item('platforms', 'Target platforms', 1, 'Which platforms: Android, iOS or both?', /\bios\b|android|iphone|cross[- ]?platform|flutter|react native/i),
    item('accounts', 'User accounts and login', 2, 'Do users need to sign in? If so, how?', /log\s?in|sign\s?(?:in|up)|accounts?|register|authenticat/i),
    item('backend', 'Backend and APIs', 1, 'Is there an existing backend or API, or should one be built?', /\bapi\b|backend|\bserver\b|database/i),
    item('notifications', 'Notifications and offline use', 3, 'Are push notifications or offline use needed?', /notifications?|offline|\bpush\b/i),
    item('stores', 'Store publishing', 2, 'Who publishes the app to the Play Store or App Store?', /play store|app store|\bpublish|\bstore listing\b/i),
  ],
  web_app: [
    item('roles', 'Users and roles', 1, 'Who are the users, and do you need different roles (for example admin and user)?', /\broles?\b|admin|\busers?\b|customers?|\bstaff\b|\bteam\b/i),
    item('auth', 'Authentication', 2, 'How should users sign in?', /log\s?in|sign\s?(?:in|up)|authenticat|\bsso\b|password|\boauth\b/i),
    item('integrations', 'Integrations', 2, 'Which other systems or APIs must it connect to?', /integrat|\bapi\b|\bwebhooks?\b|\bthird[- ]party\b|\bstripe\b|\bslack\b/i),
    item('reporting', 'Dashboards and reports', 3, 'Do you need dashboards or reports?', /dashboard|reports?\b|analytics|charts?\b|\bexport\b/i),
  ],
  other: [],
};

export function normalizeProjectType(t) {
  const key = String(t || '').toLowerCase().replace(/[^a-z_]/g, '');
  return Object.prototype.hasOwnProperty.call(BY_TYPE, key) ? key : 'other';
}

export function checklistFor(projectType) {
  const specific = BY_TYPE[normalizeProjectType(projectType)] || [];
  const seen = new Set();
  return [...specific, ...COMMON].filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

const stem = (w) => (w.length > 3 ? w.replace(/s$/, '') : w);
const GENERIC = new Set(['and', 'the', 'for', 'details', 'info', 'information', 'requirements', 'requirement', 'other']);
const tokens = (s) => new Set(String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !GENERIC.has(w)).map(stem));

// Heuristic: which checklist topic does an AI-written item name belong to? (best token overlap)
export function topicFor(name, checklist) {
  const n = tokens(name);
  let best = null;
  let bestScore = 0;
  for (const c of checklist) {
    const lt = tokens(c.label);
    let score = 0;
    for (const w of n) if (lt.has(w)) score++;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best ? best.id : null;
}

function sentenceAround(text, index) {
  const re = /[^.!?\n]+[.!?]*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (index >= m.index && index < m.index + m[0].length) return { start: m.index, end: m.index + m[0].length };
  }
  return { start: 0, end: text.length };
}

export function detectGaps(projectType, text, requirements, vague) {
  const checklist = checklistFor(projectType);
  const unclearSpans = requirements.filter((r) => r.status === 'unclear' && r.span).map((r) => r.span);
  return checklist.map((c) => {
    const m = c.re.exec(text);
    if (!m) return { id: c.id, label: c.label, priority: c.priority, question: c.question, status: 'absent', span: null };
    const span = { start: m.index, end: m.index + m[0].length };
    const sentence = sentenceAround(text, m.index);
    const vagueNearby = vague.some((v) => v.span.start >= sentence.start && v.span.end <= sentence.end);
    const unclearOverlap = unclearSpans.some((u) => span.start < u.end && u.start < span.end);
    return { id: c.id, label: c.label, priority: c.priority, question: c.question, status: vagueNearby || unclearOverlap ? 'partial' : 'mentioned', span };
  });
}
