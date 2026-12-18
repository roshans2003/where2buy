import { Router } from 'express';
import { z } from 'zod';
import { collections, ObjectId, transaction, type User } from './db.js';
import { HttpError, id, identity, missing, pageNumber, read, requireAdmin } from './http.js';
import { award } from './shop.js';

const router = Router();
const activeSince = () => new Date(Date.now()-7*86400000);
const pageSize = 20;
const paginator = (page: number,total: number) => ({ page,total,pageSize });
const reason = z.string().trim().min(5).max(500);
const statuses = z.enum(['pending','approved','rejected','hidden','correction']);
const mask = (email: string) => email.slice(0,1) + '•••@' + email.split('@')[1];
router.use(async (req,res,next) => {
  res.locals.admin = requireAdmin(await identity(req));
  next();
});
router.get('/overview',async (_req,res) => {
  const c = collections();
  const since = activeSince();
  const [users,active,newUsers,runs,stores,reviews,reports,providerFailures] = await Promise.all([
    c.users.countDocuments({ role: 'user' }),c.users.countDocuments({ role: 'user',status: 'active',lastActiveAt: { $gte: since } }),
    c.users.countDocuments({ role: 'user',createdAt: { $gte: since } }),c.runs.find({ createdAt: { $gte: since } }).toArray(),
    c.favourites.countDocuments(),c.reviews.countDocuments({ status: 'pending' }),c.reports.countDocuments({ status: 'pending' }),
    c.health.countDocuments({ ok: false,createdAt: { $gte: since } })
  ]);
  const searches = runs.filter(run => !run.failure);
  const hits = searches.filter(run => run.count > 0).length;
  res.json({ users,active,newUsers,searches: searches.length, failedSearches: runs.length-searches.length, saved: stores,
    reviews,reports,providerFailures,hits,noResults: searches.length-hits, windowDays: 7 });
});
router.get('/users',async (req,res) => {
  const c = collections();
  const page = pageNumber(req.query.page);
  const term = read(z.string().trim().max(80).optional(),req.query.q);
  const status = read(z.enum(['active','suspended']).optional(),req.query.status);
  const literal = term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i') : undefined;
  const selector = { role: 'user' as const, ...(status && { status }), ...(literal && { $or: [{ name: literal },{ email: literal }] }) };
  const [items,total] = await Promise.all([
    c.users.find(selector,{ projection: { _id: 1,name: 1,email: 1,createdAt: 1,status: 1,lastActiveAt: 1 } }).sort({ createdAt: -1 }).skip((page-1)*pageSize).limit(pageSize).toArray(),
    c.users.countDocuments(selector)
  ]);
  const totals = await c.xp.aggregate<{ _id: User['_id']; xp: number }>([
    { $match: { userId: { $in: items.map(item => item._id) } } },{ $group: { _id: '$userId', xp: { $sum: '$points' } } }
  ]).toArray();
  res.json({ items: items.map(item => ({ ...item,email: mask(item.email),xp: totals.find(entry => entry._id.equals(item._id))?.xp ?? 0 })),pagination: paginator(page,total) });
});
router.get('/users/:id',async (req,res) => {
  const user = await collections().users.findOne({ _id: id(req.params.id), role: 'user' });
  if (!user) missing();
  res.json({ id: user._id,name: user.name,email: mask(user.email),verified: Boolean(user.verifiedAt),status: user.status,joined: user.createdAt,lastActive: user.lastActiveAt });
});
router.post('/users/:id/reveal-email',async (req,res) => {
  const admin = res.locals.admin as User;
  const input = read(z.object({ reason }).strict(),req.body);
  const c = collections();
  const user = await c.users.findOne({ _id: id(req.params.id),role: 'user' });
  if (!user) missing();
  await c.audit.insertOne({ actor: admin._id,target: user._id,action: 'user.email_revealed',reason: input.reason,createdAt: new Date() });
  res.json({ email: user.email });
});
router.patch('/users/:id/status',async (req,res) => {
  const admin = res.locals.admin as User;
  const input = read(z.object({ status: z.enum(['active','suspended']), reason }).strict(),req.body);
  const c = collections();
  const target = id(req.params.id);
  await transaction(async session => {
    const user = await c.users.findOne({ _id: target, role: 'user' },{ session });
    if (!user) missing();
    if (user.status === input.status) return;
    const now = new Date();
    await c.users.updateOne({ _id: target },{ $set: { status: input.status,updatedAt: now } },{ session });
    if (input.status === 'suspended') await c.sessions.deleteMany({ userId: target },{ session });
    await c.audit.insertOne({ actor: admin._id,target,action: 'user.'+input.status,reason: input.reason,createdAt: now },{ session });
  });
  res.sendStatus(204);
});
for (const kind of ['reviews','reports'] as const) {
  router.get('/'+kind,async (req,res) => {
    const page = pageNumber(req.query.page);
    const status = read(statuses.optional(),req.query.status);
    const collection = collections()[kind];
    const selector = status ? { status } : {};
    const [items,total] = await Promise.all([collection.find(selector).sort({ createdAt: -1 }).skip((page-1)*pageSize).limit(pageSize).toArray(),collection.countDocuments(selector)]);
    res.json({ items,pagination: paginator(page,total) });
  });
  router.patch('/'+kind+'/:id',async (req,res) => {
    const admin = res.locals.admin as User;
    const input = read(z.object({ status: statuses.exclude(['pending']),reason }).strict(),req.body);
    const target = id(req.params.id);
    const c = collections();
    await transaction(async session => {
      const item = await c[kind].findOne({ _id: target },{ session });
      if (!item) missing();
      if (item.status === input.status) return;
      const now = new Date();
      const event = new ObjectId();
      await c[kind].updateOne({ _id: target },{ $set: { ...input, moderator: admin._id,updatedAt: now } },{ session });
      await c.audit.insertOne({ _id: event,actor: admin._id,target,action: kind+'.'+input.status,reason: input.reason,createdAt: now },{ session });
      if (item.userId && (item.status === 'approved' || input.status === 'approved')) {
        const user = await c.users.findOne({ _id: item.userId },{ session });
        if (!user) throw new HttpError(409,'CONTRIBUTOR_MISSING','This account was removed.');
        const type = kind === 'reviews' ? 'review' : 'report';
        const points = type === 'review' ? 25 : 20;
        const approved = input.status === 'approved';
        await award(user,approved ? type : type+'-reversal','moderation:'+event,approved ? points : -points,{ storeId: item.storeId },session);
      }
    });
    res.sendStatus(204);
  });
}
router.get('/analytics/searches',async (_req,res) => {
  const c = collections();
  const categories = await c.runs.aggregate([
    { $match: { createdAt: { $gte: activeSince() } } },
    { $group: { _id: { category: '$category', mode: '$mode' }, total: { $sum: 1 },
      noResults: { $sum: { $cond: [{ $and: [{ $ne: ['$failure',true] },{ $eq: ['$count',0] }] },1,0] } },
      wholesale: { $sum: { $cond: ['$wholesale',1,0] } }, retail: { $sum: { $cond: ['$retail',1,0] } },
      failures: { $sum: { $cond: ['$failure',1,0] } }, latencyMs: { $avg: '$latency' } } },
    { $sort: { total: -1 } }
  ]).toArray();
  res.json({ items: categories, windowDays: 7 });
});
router.get('/system',async (_req,res) => {
  const c = collections();
  const providers = await c.health.aggregate([
    { $match: { createdAt: { $gte: activeSince() } } },{ $sort: { createdAt: -1 } },
    { $group: { _id: '$provider', requests: { $sum: 1 }, failures: { $sum: { $cond: ['$ok',0,1] } },
      limited: { $sum: { $cond: ['$limited',1,0] } },tokens: { $sum: '$tokens' },lastOk: { $first: '$ok' } } }
  ]).toArray();
  res.json({ providers,windowDays: 7 });
});
router.get('/audit',async (req,res) => {
  const page = pageNumber(req.query.page);
  const audit = collections().audit;
  const [items,total] = await Promise.all([audit.find().sort({ createdAt: -1 }).skip((page-1)*pageSize).limit(pageSize).toArray(),audit.countDocuments()]);
  res.json({ items,pagination: paginator(page,total) });
});
export default router;
