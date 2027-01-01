// Optional persistence for saved briefs. Nothing is stored unless the user clicks Save.
// Memory store: default, lost on restart. Mongo store: used when MONGODB_URI is set (auto-expires).
import crypto from 'node:crypto';

const newId = () => crypto.randomBytes(9).toString('base64url');
export const isValidId = (id) => /^[A-Za-z0-9_-]{8,40}$/.test(id);
const MAX_HISTORY = 20;

export function createMemoryStore({ retentionDays = 30, now = () => Date.now() } = {}) {
  const docs = new Map();
  const links = new Map(); // client answer links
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

    // ----- client answer links -----
    async createLink(doc) { links.set(doc.id, doc); return doc; },
    async getLink(id) {
      const d = links.get(id);
      if (!d) return null;
      if (now() >= d.purgeAt) { links.delete(id); return null; }
      return d;
    },
    async saveAnswers(id, answers, at) {
      const d = await this.getLink(id);
      if (!d) return null;
      d.answers = answers; d.submittedAt = at; d.submissions = (d.submissions || 0) + 1;
      return d;
    },
    async removeLink(id) { return links.delete(id); },
  };
}

export async function createMongoStore({ uri, dbName = 'briefready', retentionDays = 30 }) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const col = client.db(dbName).collection('briefs');
  await col.createIndex({ createdAt: 1 }, { expireAfterSeconds: retentionDays * 86400 });
  const linkCol = client.db(dbName).collection('links');
  await linkCol.createIndex({ purgeAtDate: 1 }, { expireAfterSeconds: 0 }); // documents disappear at purgeAtDate
  const linkOut = (d) => (d ? { ...d, id: d._id } : null);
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

    // ----- client answer links -----
    async createLink(doc) {
      const { id, ...rest } = doc;
      await linkCol.insertOne({ _id: id, ...rest, purgeAtDate: new Date(doc.purgeAt) });
      return doc;
    },
    async getLink(id) { return linkOut(await linkCol.findOne({ _id: id })); },
    async saveAnswers(id, answers, at) {
      const r = await linkCol.findOneAndUpdate({ _id: id }, { $set: { answers, submittedAt: at }, $inc: { submissions: 1 } }, { returnDocument: 'after' });
      return linkOut(r && (r.value !== undefined ? r.value : r));
    },
    async removeLink(id) { return (await linkCol.deleteOne({ _id: id })).deletedCount > 0; },
    async close() { await client.close(); },
  };
}
