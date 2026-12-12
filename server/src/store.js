// Optional persistence for saved briefs. Nothing is stored unless the user clicks Save.
// Memory store: default, lost on restart. Mongo store: used when MONGODB_URI is set (auto-expires).
import crypto from 'node:crypto';

const newId = () => crypto.randomBytes(9).toString('base64url');
export const isValidId = (id) => /^[A-Za-z0-9_-]{8,40}$/.test(id);
const MAX_HISTORY = 20;

export function createMemoryStore({ retentionDays = 30, now = () => Date.now() } = {}) {
  const docs = new Map();
  const expired = (d) => now() - d.createdAt > retentionDays * 86400000;
  return {
    kind: 'memory',
    async create({ title, text, state }) {
      const id = newId();
      const t = now();
      docs.set(id, { id, title: title || '', text, state, version: 1, history: [], createdAt: t, updatedAt: t });
      return { id, createdAt: t };
    },
    async get(id) {
      const d = docs.get(id);
      if (!d) return null;
      if (expired(d)) { docs.delete(id); return null; }
      return d;
    },
    async update(id, state) {
      const d = await this.get(id);
      if (!d) return null;
      d.history = [...d.history, { version: d.version, savedAt: d.updatedAt, state: d.state }].slice(-MAX_HISTORY);
      d.state = state; d.version += 1; d.updatedAt = now();
      return d;
    },
    async remove(id) { return docs.delete(id); },
  };
}

export async function createMongoStore({ uri, dbName = 'briefready', retentionDays = 30 }) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const col = client.db(dbName).collection('briefs');
  await col.createIndex({ createdAt: 1 }, { expireAfterSeconds: retentionDays * 86400 });
  const strip = (d) => (d ? { id: d._id, title: d.title, text: d.text, state: d.state, version: d.version, history: d.history, createdAt: d.createdAt.getTime(), updatedAt: d.updatedAt.getTime() } : null);
  return {
    kind: 'mongo',
    async create({ title, text, state }) {
      const id = newId();
      const createdAt = new Date();
      await col.insertOne({ _id: id, title: title || '', text, state, version: 1, history: [], createdAt, updatedAt: createdAt });
      return { id, createdAt: createdAt.getTime() };
    },
    async get(id) { return strip(await col.findOne({ _id: id })); },
    async update(id, state) {
      const cur = await col.findOne({ _id: id });
      if (!cur) return null;
      await col.updateOne({ _id: id }, {
        $set: { state, updatedAt: new Date(), version: cur.version + 1 },
        $push: { history: { $each: [{ version: cur.version, savedAt: cur.updatedAt.getTime(), state: cur.state }], $slice: -MAX_HISTORY } },
      });
      return strip(await col.findOne({ _id: id }));
    },
    async remove(id) { return (await col.deleteOne({ _id: id })).deletedCount > 0; },
    async close() { await client.close(); },
  };
}
