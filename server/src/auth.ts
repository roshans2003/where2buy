import { Router, type Request, type Response } from 'express';
import { mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { credentials, password, signup } from '../../shared/contracts.js';
import { config, emailAvailable, production } from './config.js';
import { collections, ObjectId, transaction, type User } from './db.js';
import { HttpError, clearSession, csrf, digest, duplicate, hash, identity, invalid, quota, read, sessionValue, setSession, token } from './http.js';
import { encryptPassword, matchesPassword, openMfa, totpStep } from './security.js';

const router = Router();
export const defaultPreferences = {
  city: '', units: 'km', currency: 'INR', theme: 'light', timeZone: 'Asia/Kolkata', notifications: false
} as const;
export const publicUser = (user: User) => ({
  id: String(user._id), name: user.name, email: user.email, role: user.role,
  verified: Boolean(user.verifiedAt), preferences: user.preferences, mustChangePassword: Boolean(user.mustChangePassword)
});
const authFailure = () => new HttpError(401,'INVALID_LOGIN','Check your credentials and try again.');
const day = 86400000;
const codeSchema = z.string().regex(/^[\w-]{43}$/);

async function startSession(req: Request, res: Response, user: User) {
  const c = collections();
  const raw = token();
  const now = new Date();
  const maxAge = day * 7;
  await transaction(async session => {
    if (sessionValue(req)) await c.sessions.deleteOne({ hash: hash(sessionValue(req)) },{ session });
    const active = await c.users.updateOne({ _id: user._id, status: 'active', passwordHash: user.passwordHash },{ $set: { lastActiveAt: now } },{ session });
    if (!active.matchedCount) throw authFailure();
    await c.sessions.insertOne({ userId: user._id, hash: hash(raw), createdAt: now, expiresAt: new Date(+now + maxAge) },{ session });
  });
  setSession(res,raw,maxAge);
}
function requireEmail() {
  if (!emailAvailable) throw new HttpError(503,'EMAIL_UNAVAILABLE','Email delivery is currently unavailable.');
}
async function sendToken(user: Pick<User,'_id'|'email'>, purpose: 'verify'|'reset') {
  const c = collections();
  const code = token();
  await c.tokens.insertOne({ userId: user._id, hash: hash(code), purpose, expiresAt: new Date(Date.now() + (purpose === 'verify' ? day : 1800000)) });
  const url = new URL(purpose === 'verify' ? '/verify-email' : '/reset-password',config.CLIENT_ORIGIN);
  url.hash = new URLSearchParams({ token: code }).toString();
  const subject = purpose === 'verify' ? 'Verify your where2buy email' : 'Reset your where2buy password';
  try {
    if (config.EMAIL_API_KEY && config.EMAIL_FROM) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.EMAIL_API_KEY },
        body: JSON.stringify({ from: config.EMAIL_FROM, to: [user.email], subject, text: url.href })
      });
      if (!response.ok) throw new Error('Email dispatch failed');
    } else if (!production) {
      await mkdir('.local/mail',{ recursive: true, mode: 0o700 });
      await writeFile('.local/mail/' + token() + '.json',JSON.stringify({ to: user.email, subject, url: url.href }),{ mode: 0o600 });
    }
  } catch {
    console.warn(JSON.stringify({ event: 'email_delivery_failed', purpose }));
  }
}

router.get('/csrf',(req,res) => res.json({ token: csrf(req,res) }));
router.get('/me',async (req,res) => {
  const user = await identity(req);
  if (!user) throw new HttpError(401,'AUTH_REQUIRED','Sign in to continue.');
  res.json(publicUser(user));
});
router.post('/signup',async (req,res) => {
  await quota('signup:' + digestIp(req),12,3600000);
  const input = read(signup,req.body);
  const c = collections();
  const now = new Date();
  const user: User = {
    _id: new ObjectId(), email: input.email, name: input.name, passwordHash: await encryptPassword(input.password),
    role: 'user', status: 'active', createdAt: now, updatedAt: now, lastActiveAt: now, preferences: defaultPreferences
  };
  try { await c.users.insertOne(user); } catch (error) {
    if (duplicate(error)) throw new HttpError(409,'SIGNUP_UNAVAILABLE','Unable to create this account. Try signing in or recovering access.');
    throw error;
  }
  await startSession(req,res,user);
  if (emailAvailable) await sendToken(user,'verify');
  res.status(201).json(publicUser(user));
});
router.post('/login',async (req,res) => {
  const input = read(credentials.extend({ otp: z.string().max(12).optional() }).strict(),req.body);
  await quota('login:ip:' + digestIp(req),25,900000);
  await quota('login:account:' + hash(input.email),10,900000);
  const c = collections();
  const user = await c.users.findOne({ email: input.email });
  if (!await matchesPassword(input.password,user?.passwordHash) || user?.status !== 'active') throw authFailure();
  if (user.role === 'admin' && (user.adminMfa || production)) {
    if (!user.adminMfa) throw authFailure();
    if (!input.otp) throw new HttpError(401,'MFA_REQUIRED','Enter your authenticator code.');
    const step = totpStep(openMfa(user.adminMfa),input.otp);
    if (step === undefined) throw authFailure();
    const claim = await c.users.updateOne({ _id: user._id, $or: [{ lastOtpStep: { $exists: false } },{ lastOtpStep: { $lt: step } }] },{ $set: { lastOtpStep: step } });
    if (!claim.modifiedCount) throw authFailure();
  }
  await startSession(req,res,user);
  res.json(publicUser(user));
});
router.post('/logout',async (req,res) => {
  if (sessionValue(req)) await collections().sessions.deleteOne({ hash: hash(sessionValue(req)) });
  clearSession(res);
  res.sendStatus(204);
});
router.post('/forgot-password',async (req,res) => {
  requireEmail();
  const { email } = read(credentials.pick({ email: true }).strict(),req.body);
  await quota('forgot:ip:' + digestIp(req),12,3600000);
  const allowed = await quota('forgot:email:' + hash(email),3,3600000,false);
  const user = await collections().users.findOne({ email, status: 'active', role: 'user' });
  if (allowed && user) void sendToken(user,'reset').catch(() => console.warn('Password recovery dispatch failed.'));
  res.json({ message: 'If the account can be recovered, an email will arrive shortly.' });
});
router.post('/resend-verification',async (req,res) => {
  const user = await identity(req);
  if (!user) throw new HttpError(401,'AUTH_REQUIRED','Sign in to continue.');
  requireEmail();
  await quota('resend:' + user._id,3,3600000);
  if (!user.verifiedAt) await sendToken(user,'verify');
  res.sendStatus(204);
});
router.post('/reset-password',async (req,res) => {
  await quota('reset:' + digestIp(req),12,3600000);
  const input = read(z.object({ token: codeSchema, password }).strict(),req.body);
  const passwordHash = await encryptPassword(input.password);
  const c = collections();
  await transaction(async session => {
    const claim = await c.tokens.findOneAndDelete({ hash: hash(input.token),purpose: 'reset',expiresAt: { $gt: new Date() } },{ session });
    if (!claim) invalid('This recovery link is invalid or expired.');
    const updated = await c.users.updateOne({ _id: claim.userId, role: 'user', status: 'active' },
      { $set: { passwordHash, updatedAt: new Date() } },{ session });
    if (!updated.matchedCount) invalid('This recovery link is invalid or expired.');
    await c.tokens.deleteMany({ userId: claim.userId, purpose: 'reset' },{ session });
    await c.sessions.deleteMany({ userId: claim.userId },{ session });
  });
  clearSession(res);
  res.sendStatus(204);
});
router.post('/verify-email',async (req,res) => {
  await quota('verify:' + digestIp(req),24,3600000);
  const input = read(z.object({ token: codeSchema }).strict(),req.body);
  const c = collections();
  await transaction(async session => {
    const claim = await c.tokens.findOneAndDelete({ hash: hash(input.token),purpose: 'verify',expiresAt: { $gt: new Date() } },{ session });
    if (!claim) invalid('This verification link is invalid or expired.');
    await c.users.updateOne({ _id: claim.userId },{ $set: { verifiedAt: new Date() } },{ session });
    await c.tokens.deleteMany({ userId: claim.userId, purpose: 'verify' },{ session });
  });
  res.sendStatus(204);
});
router.post('/change-password',async (req,res) => {
  const user = await identity(req);
  if (!user) throw authFailure();
  await quota('password:' + user._id,8,3600000);
  const input = read(z.object({ current: z.string().min(1).max(128), password }).strict(),req.body);
  if (input.current === input.password) invalid('Choose a different password.');
  if (!await matchesPassword(input.current,user.passwordHash)) throw authFailure();
  const passwordHash = await encryptPassword(input.password);
  const c = collections();
  await transaction(async session => {
    const changed = await c.users.updateOne({ _id: user._id, passwordHash: user.passwordHash, status: 'active' },
      { $set: { passwordHash, updatedAt: new Date(), mustChangePassword: false } },{ session });
    if (!changed.modifiedCount) throw authFailure();
    await c.sessions.deleteMany({ userId: user._id },{ session });
    await c.tokens.deleteMany({ userId: user._id, purpose: 'reset' },{ session });
    if (user.role === 'admin') await c.audit.insertOne({ actor: user._id, target: user._id, action: 'admin.password_changed', reason: 'Credential rotation', createdAt: new Date() },{ session });
  });
  clearSession(res);
  res.sendStatus(204);
});
export function digestIp(req: Request) { return digest('ip:' + (req.ip ?? 'unknown')); }
export default router;
