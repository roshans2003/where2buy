import type { Request, Response } from 'express';
import { isIP } from 'node:net';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { collections, ObjectId, type User } from './db.js';
import { config, production, renderOrigin } from './config.js';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function invalid(message: string): never { throw new HttpError(400,'VALIDATION',message); }
export function missing(): never { throw new HttpError(404,'NOT_FOUND','This item could not be found.'); }
export const read = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalid(parsed.error.issues[0]?.message ?? 'Check the information you entered.');
  return parsed.data;
};
export function id(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) missing();
  return new ObjectId(value);
}
export const token = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = config.SESSION_SECRET || token();
export const digest = (value: string) => createHmac('sha256',secret).update(value).digest('base64url');
export const equal = (a: string, b: string) => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function cookie(req: Request, key: string): string {
  return (req.headers.cookie ?? '').split(';').map(value => value.trim()).find(value => value.startsWith(key + '='))?.slice(key.length + 1) ?? '';
}
const sessionCookie = production ? '__Host-w2b_session' : 'w2b_session';
const visitorCookie = production ? '__Host-w2b_visitor' : 'w2b_visitor';
const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: production, path: '/' };
export const sessionValue = (req: Request) => cookie(req,sessionCookie);
export const setSession = (res: Response, value: string, maxAge: number) => res.cookie(sessionCookie,value,{ ...cookieOptions, maxAge });
export const clearSession = (res: Response) => res.clearCookie(sessionCookie,cookieOptions);
export function visitor(req: Request, res: Response) {
  const current = cookie(req,visitorCookie);
  if (/^[\w-]{43}$/.test(current)) return current;
  const value = token();
  res.cookie(visitorCookie,value,{ ...cookieOptions, maxAge: 86400000 * 7 });
  return value;
}
export const guestOwner = (req: Request) => cookie(req,visitorCookie) ? hash(cookie(req,visitorCookie)) : undefined;
export const csrf = (req: Request, res: Response) => digest('csrf:' + (sessionValue(req) || visitor(req,res)));
export function csrfGuard(req: Request, res: Response) {
  const origin = req.get('Origin');
  const trustedOrigin = origin && (origin === config.CLIENT_ORIGIN || origin === renderOrigin);
  if (!trustedOrigin || !equal(req.get('X-CSRF-Token') ?? '', csrf(req,res))) {
    throw new HttpError(403,'CSRF','Refresh the page and try again.');
  }
}
export async function identity(req: Request) {
  const raw = sessionValue(req);
  if (!raw) return null;
  const c = collections();
  const session = await c.sessions.findOne({ hash: hash(raw), expiresAt: { $gt: new Date() } });
  return session ? c.users.findOne({ _id: session.userId, status: 'active' }) : null;
}
export function requireUser(user: User | null) {
  if (!user) throw new HttpError(401,'AUTH_REQUIRED','Sign in to continue.');
  if (user.mustChangePassword) throw new HttpError(403,'PASSWORD_CHANGE_REQUIRED','Update your password to continue.');
  return user;
}
export function requireAdmin(user: User | null) {
  const current = requireUser(user);
  if (current.role !== 'admin' || (production && !current.adminMfa)) throw new HttpError(403,'FORBIDDEN','Access denied.');
  return current;
}
export function safeUrl(raw?: string) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/,'');
    if (url.protocol === 'https:' && host.includes('.') && !isIP(host) &&
      !/\.(?:local|localhost|internal|lan)$/.test(host) && !url.username && !url.password) return url.href;
  } catch { return undefined; }
}
export const duplicate = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
export async function quota(key: string, cap: number, windowMs: number, throwOnLimit = true) {
  const limits = collections().limits;
  const bucket = Math.floor(Date.now() / windowMs);
  const selector = { key: key + ':' + bucket };
  const data = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowMs + 60000) } };
  const hit = await limits.findOneAndUpdate(selector,data,{ upsert: true, returnDocument: 'after' })
    .catch(error => { if (!duplicate(error)) throw error; return limits.findOneAndUpdate(selector,data,{ returnDocument: 'after' }); });
  const allowed = Boolean(hit && hit.count <= cap);
  if (!allowed && throwOnLimit) throw new HttpError(429,'RATE_LIMIT','You’ve reached the limit for now. Try again later.');
  return allowed;
}
export const pageNumber = (value: unknown) => read(z.coerce.number().int().min(1).max(1000).default(1),value);
