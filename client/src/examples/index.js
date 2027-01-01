import shop from './online-shop.json';
import bakery from './bakery.json';
import gym from './gym-app.json';

// Saved example runs. Regenerate them with your own model: see server/scripts/make-examples.js
export const EXAMPLES = [
  {
    ...shop,
    kind: 'A vague online shop',
    title: 'The client wants it modern and quick',
    excerpt: 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.',
    note: 'Open it to see a client reply turn “quickly” into a date and move three items to Confirmed.',
  },
  {
    ...bakery,
    kind: 'A clear website request',
    title: 'The client knows what they want',
    excerpt: 'We need a simple website for our bakery with Home, Menu and Contact pages…',
    note: 'Most details are already confirmed, so the questions focus on what is left: budget, hosting and design.',
  },
  {
    ...gym,
    kind: 'A rushed app request',
    title: 'The client wants an app, urgently',
    excerpt: 'Create a mobile app for our gym members, ASAP. It should be user-friendly and have class booking…',
    note: 'One AI suggestion was set aside because the client never wrote it, so it stays out of the brief.',
  },
];
