import 'dotenv/config';
import { createApp } from './app.js';
import { createMemoryStore, createMongoStore } from './store.js';

const retentionDays = Number(process.env.RETENTION_DAYS) || 30;
let store;
if (process.env.MONGODB_URI) {
  try {
    store = await createMongoStore({ uri: process.env.MONGODB_URI, retentionDays });
    console.log('Saved briefs: MongoDB (auto-delete after ' + retentionDays + ' days)');
  } catch (e) {
    console.error('Could not connect to MongoDB: ' + e.message);
    process.exit(1);
  }
} else {
  store = createMemoryStore({ retentionDays });
  console.log('Saved briefs: in memory (lost on restart). Set MONGODB_URI to keep them.');
}

const port = process.env.PORT || 5000;
createApp({ store }).listen(port, () => console.log('BriefReady server listening on ' + port));
