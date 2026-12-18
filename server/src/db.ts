import mongoose from 'mongoose';
import type { Result, SearchResponse, Store } from '../../shared/contracts.js';
import { config } from './config.js';

export const { ObjectId } = mongoose.mongo;
export type Id = InstanceType<typeof ObjectId>;
export type Transaction = Awaited<ReturnType<typeof mongoose.startSession>>;
export type Preferences = { city: string; units: 'km' | 'mi'; currency: string; theme: 'light' | 'dark'; notifications: boolean; timeZone: string };
export type User = {
  _id: Id; name: string; email: string; passwordHash: string; role: 'user' | 'admin';
  status: 'active' | 'suspended'; verifiedAt?: Date; createdAt: Date; updatedAt: Date; lastActiveAt: Date;
  preferences: Preferences; adminMfa?: string; lastOtpStep?: number; mustChangePassword?: boolean;
};
export type Run = {
  _id: Id; userId?: Id; owner?: string; product?: string; locationId?: string; area: string; radius: number;
  category: string; mode: 'demo'|'live'; count: number; latency: number; failure?: boolean;
  wholesale?: boolean; retail?: boolean; createdAt: Date; expiresAt: Date;
};
export type Contribution = {
  _id: Id; userId?: Id; storeId: Id; text: string; rating?: number; issue?: string; visitDate?: string; evidenceUrl?: string;
  status: 'pending'|'approved'|'rejected'|'hidden'|'correction'; createdAt: Date; updatedAt: Date; reason?: string; moderator?: Id;
};
export type Event = { userId: Id; key: string; type: string; points: number; day: string; createdAt: Date; locationId?: string; storeId?: Id; priced?: boolean; wholesale?: boolean };
const db = () => mongoose.connection.getClient().db(mongoose.connection.name);
export const collections = () => ({
  users: db().collection<User>('users'),
  sessions: db().collection<{ userId: Id; hash: string; createdAt: Date; expiresAt: Date }>('sessions'),
  tokens: db().collection<{ userId: Id; hash: string; purpose: 'verify'|'reset'; expiresAt: Date }>('authTokens'),
  stores: db().collection<{ provider: 'demo'|'live'; providerId: string; demo?: Store; geo?: { type: 'Point'; coordinates: number[] }; createdAt: Date }>('stores'),
  runs: db().collection<Run>('searchRuns'),
  results: db().collection<{ runId: Id; result: Result; expiresAt: Date }>('searchResults'),
  summaries: db().collection<{ runId: Id; data: Omit<SearchResponse,'results'|'pagination'>; expiresAt: Date }>('searchSummaries'),
  favourites: db().collection<{ userId: Id; storeId: Id; createdAt: Date }>('favourites'),
  reviews: db().collection<Contribution>('reviews'),
  reports: db().collection<Contribution>('reports'),
  xp: db().collection<Event>('xpEvents'),
  audit: db().collection<{ actor: Id; action: string; target: Id; reason: string; createdAt: Date }>('auditLogs'),
  limits: db().collection<{ key: string; count: number; expiresAt: Date }>('rateBuckets'),
  health: db().collection<{ provider: string; ok: boolean; createdAt: Date; expiresAt: Date; tokens?: number; limited?: boolean }>('providerHealth')
});
export async function connect() {
  await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const c = collections();
  const ttl = { expireAfterSeconds: 0 };
  await Promise.all([
    c.users.createIndex({ email: 1 }, { unique: true }),
    c.sessions.createIndex({ hash: 1 }, { unique: true }), c.sessions.createIndex({ userId: 1 }),
    c.sessions.createIndex({ expiresAt: 1 }, ttl),
    c.tokens.createIndex({ hash: 1 }, { unique: true }), c.tokens.createIndex({ userId: 1 }),
    c.tokens.createIndex({ expiresAt: 1 }, ttl),
    c.stores.createIndex({ provider: 1, providerId: 1 }, { unique: true }), c.stores.createIndex({ geo: '2dsphere' }),
    c.runs.createIndex({ userId: 1, createdAt: -1 }), c.runs.createIndex({ createdAt: -1 }), c.runs.createIndex({ expiresAt: 1 }, ttl),
    c.results.createIndex({ runId: 1, 'result.id': 1 }, { unique: true }), c.results.createIndex({ expiresAt: 1 }, ttl),
    c.summaries.createIndex({ runId: 1 }, { unique: true }), c.summaries.createIndex({ expiresAt: 1 }, ttl),
    c.favourites.createIndex({ userId: 1, storeId: 1 }, { unique: true }),
    c.reviews.createIndex({ userId: 1, storeId: 1 }, { unique: true, partialFilterExpression: { userId: { $exists: true } } }),
    c.reviews.createIndex({ storeId: 1, status: 1, createdAt: -1 }),
    c.reports.createIndex({ userId: 1, storeId: 1, issue: 1 }, { unique: true, partialFilterExpression: { userId: { $exists: true } } }),
    c.xp.createIndex({ key: 1 }, { unique: true }), c.xp.createIndex({ userId: 1, day: 1 }),
    c.audit.createIndex({ createdAt: -1 }),
    c.limits.createIndex({ key: 1 }, { unique: true }), c.limits.createIndex({ expiresAt: 1 }, ttl),
    c.health.createIndex({ expiresAt: 1 }, ttl)
  ]);
}
export const disconnect = () => mongoose.disconnect();
export const databaseReady = () => mongoose.connection.readyState === 1;
export async function transaction<T>(work: (session: Transaction) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => work(session)); }
  finally { await session.endSession(); }
}
