import { Router, type Request } from 'express';
import { z } from 'zod';
import { contributionText, filters, levels, reportTypes, searchInput, timeZone, type Result, type SearchResponse } from '../../shared/contracts.js';
import { digestIp, publicUser } from './auth.js';
import { config, emailAvailable } from './config.js';
import { collections, ObjectId, transaction, type Id, type Transaction, type User } from './db.js';
import { applyOffer, categoryFor, discover, freshStore, loadCatalog, normalize, ranked, suggest } from './discovery.js';
import { HttpError, clearSession, duplicate, guestOwner, id, identity, invalid, missing, pageNumber, quota, read, requireUser, safeUrl } from './http.js';
import { matchesPassword } from './security.js';

const dayMs = 86400000;
const mode = () => config.DEMO_MODE ? 'demo' as const : 'live' as const;
const router = Router();
const catalog = loadCatalog();
const limit = 6;
export const localDay = (zone: string, date = new Date()) => new Intl.DateTimeFormat('en-CA',{ timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const expiry = (days: number) => new Date(Date.now() + dayMs * days);
const listMeta = (page: number,total: number,pageSize = 20) => ({ page,total,pageSize });

export async function award(user: Pick<User,'_id'|'preferences'>, type: string, key: string, points: number,
  extra: { locationId?: string; storeId?: Id; priced?: boolean; wholesale?: boolean }, session: Transaction) {
  const c = collections();
  await c.xp.updateOne({ key: user._id + ':' + key },{ $setOnInsert: {
    userId: user._id, type, points, key: user._id + ':' + key, day: localDay(user.preferences.timeZone), createdAt: new Date(), ...extra
  } },{ upsert: true, session });
}

async function storeRecord(value: unknown) {
  const row = await collections().stores.findOne({ _id: id(value), provider: mode() });
  if (!row) missing();
  return row;
}
const storeDetails = async (row: Awaited<ReturnType<typeof storeRecord>>) => ({
  ...(row.demo ?? await freshStore(row.providerId)), id: String(row._id)
});
function ownerQuery(runId: Id, user: User|null, req: Request) {
  const owner = guestOwner(req);
  return { _id: runId, mode: mode(), expiresAt: { $gt: new Date() },
    ...(user ? { userId: user._id } : { owner: owner ?? 'anonymous-unmatched' }) };
}
function response(data: Omit<SearchResponse,'results'|'pagination'>, all: Result[], page: number): SearchResponse {
  return { ...data, results: all.slice((page-1)*limit,page*limit), pagination: listMeta(page,all.length,limit) };
}
router.get('/config',(_req,res) => res.json({ mode: mode(), mapKey: config.DEMO_MODE ? undefined : config.MAP_PUBLIC_KEY, emailAvailable }));
router.get('/locations/suggest',async (req,res) => {
  await quota('suggest:' + digestIp(req),100,60000);
  const query = read(z.string().trim().min(2).max(100),req.query.q);
  res.json({ items: await suggest(query) });
});
router.post('/searches',async (req,res) => {
  const input = read(searchInput,req.body);
  const user = await identity(req);
  const owner = guestOwner(req);
  await quota('search:ip:' + digestIp(req),config.SEARCH_DAILY_LIMIT * 3,dayMs);
  if (user) await quota('search:user:' + user._id,config.SEARCH_DAILY_LIMIT,dayMs);
  else if (owner) await quota('search:guest:' + owner,Math.min(config.SEARCH_DAILY_LIMIT,12),dayMs);
  const c = collections();
  const started = Date.now();
  const runId = new ObjectId();
  const locationId = 'placeId' in input.location ? input.location.placeId : undefined;
  let found: Awaited<ReturnType<typeof discover>>;
  try { found = await discover(input,await catalog); } catch (error) {
    if (!(error instanceof HttpError) || error.status >= 500) await c.runs.insertOne({
      _id: runId, count: 0, failure: true, category: categoryFor(input.product), area: 'Unavailable', mode: mode(),
      radius: input.radiusKm, latency: Date.now()-started, createdAt: new Date(), expiresAt: expiry(30)
    });
    throw error;
  }
  const exact = found.results.filter(item => item.match === 'exact').length;
  const data: Omit<SearchResponse,'results'|'pagination'> = {
    searchId: String(runId), area: found.area.label, mode: mode(), generatedAt: found.at, warnings: found.warnings,
    status: !found.results.length ? 'no_results' : found.warnings.length ? 'partial' : 'completed',
    summary: found.results.length ?
      `${exact ? exact + ' product listings and ' : ''}${found.results.length - exact} potential or related sellers in the search area. Confirm branch stock before visiting.`
      : 'Try checking the spelling, expanding the radius, or searching for a broader product category.'
  };
  const available = ranked(found.results,input.filters,input.radiusKm,found.highlights);
  await transaction(async session => {
    await c.runs.insertOne({ _id: runId, userId: user?._id, owner: !user ? owner : undefined,
      product: user ? input.product : undefined, locationId: user ? locationId : undefined,
      area: data.mode === 'demo' ? found.area.label : (locationId ? 'Selected area' : 'Current location'),
      radius: input.radiusKm, category: found.category, mode: mode(), count: found.results.length, latency: Date.now()-started,
      wholesale: found.results.some(item => item.type === 'wholesale' || item.type === 'both'),
      retail: found.results.some(item => item.type === 'retail' || item.type === 'both'),
      createdAt: new Date(), expiresAt: expiry(user ? 90 : 30) },{ session, ignoreUndefined: true });
    if (config.DEMO_MODE) {
      const expiresAt = expiry(1);
      await c.summaries.insertOne({ runId, data, expiresAt },{ session });
      if (found.results.length) await c.results.insertMany(found.results.map(result => ({ runId,result,expiresAt })),{ session,ignoreUndefined:true });
    }
    if (user && found.results.length) {
      const updated = await c.users.updateOne({ _id: user._id,status: 'active' },{ $set: { lastActiveAt: new Date() } },{ session });
      if (!updated.matchedCount) throw new HttpError(401,'AUTH_REQUIRED','Sign in to continue.');
      await award(user,'search','search-day:'+localDay(user.preferences.timeZone),10,{},session);
      if (locationId) await award(user,'location','location:'+locationId,0,{ locationId },session);
      for (const result of found.results.filter(item => item.type === 'both' || item.type === 'wholesale')) {
        const storeId = id(result.id);
        await award(user,'discovery','discovery:'+storeId,0,{ storeId, wholesale: true },session);
      }
    }
  });
  res.json(response(data,available,input.page));
});
router.get('/searches/:id',async (req,res) => {
  const user = await identity(req);
  const c = collections();
  const run = await c.runs.findOne(ownerQuery(id(req.params.id),user,req));
  if (!run) missing();
  if (run.mode !== 'demo') {
    if (!user || !run.product || !run.locationId) throw new HttpError(410,'REFRESH_SEARCH','Run this search again to fetch fresh live business data.');
    await quota('search:user:' + user._id,config.SEARCH_DAILY_LIMIT,dayMs);
    const input = read(searchInput,{ product: run.product,location: { placeId: run.locationId },radiusKm: run.radius });
    const fresh = await discover(input,await catalog);
    return res.json(response({ searchId: String(run._id),mode: 'live',area: fresh.area.label,
      generatedAt: fresh.at,warnings: fresh.warnings,status: !fresh.results.length ? 'no_results' : fresh.warnings.length ? 'partial' : 'completed',
      summary: fresh.results.length + ' nearby matches. Confirm current price and stock with the seller.'
    },ranked(fresh.results,{},run.radius,fresh.highlights),pageNumber(req.query.page)));
  }
  const record = await c.summaries.findOne({ runId: run._id, expiresAt: { $gt: new Date() } });
  if (!record) throw new HttpError(410,'REFRESH_SEARCH','Run this search again for fresh results.');
  const page = pageNumber(req.query.page);
  let filter: unknown = {};
  if (typeof req.query.filters === 'string') {
    try { filter = JSON.parse(req.query.filters); } catch { invalid('Invalid search filters.'); }
  }
  const all = await c.results.find({ runId: run._id }).toArray();
  res.json(response(record.data,ranked(all.map(row => row.result),read(filters,filter),run.radius),page));
});
router.get('/stores/:id',async (req,res) => {
  const row = await storeRecord(req.params.id);
  const store = await storeDetails(row);
  const product = read(z.string().trim().max(120).optional(),req.query.product);
  const c = collections();
  if (typeof req.query.search === 'string' && row.demo) {
    const run = await c.runs.findOne(ownerQuery(id(req.query.search),await identity(req),req));
    if (run) {
      const found = await c.results.findOne({ runId: run._id, 'result.id': store.id, expiresAt: { $gt: new Date() } });
      if (found) { res.json({ store, product, result: found.result }); return; }
    }
  }
  let result;
  if (product && store.mode === 'live') {
    const observedAt = new Date().toISOString();
    const catalogEntry = (await catalog).find(item => item.providerId === row.providerId && normalize(item.product) === normalize(product));
    result = applyOffer({ ...store, distanceKm: 0, type: 'unknown', match: 'potential', strength: 'unverified', stock: 'unknown',
      evidence: [], explanation: 'Call this business to confirm whether it sells the requested product.', observedAt },catalogEntry,new Date());
  }
  res.json({ store, product, result });
});
router.get('/stores/:id/reviews',async (req,res) => {
  const store = await storeRecord(req.params.id);
  const page = pageNumber(req.query.page);
  const selector = { storeId: store._id, status: 'approved' as const };
  const c = collections();
  const [items,total] = await Promise.all([c.reviews.find(selector,{ projection: { _id: 1,text: 1,rating: 1,visitDate: 1,createdAt: 1,evidenceUrl: 1 } })
    .sort({ createdAt: -1 }).skip((page-1)*20).limit(20).toArray(),c.reviews.countDocuments(selector)]);
  res.json({ items,pagination: listMeta(page,total) });
});
router.post('/stores/:id/:kind',async (req,res) => {
  if (req.params.kind !== 'reviews' && req.params.kind !== 'reports') missing();
  const user = requireUser(await identity(req));
  if (!user.verifiedAt) throw new HttpError(403,'EMAIL_UNVERIFIED','Verify your email before submitting.');
  await quota('contribute:' + user._id,10,dayMs);
  const store = await storeRecord(req.params.id);
  const evidenceUrl = z.string().max(600).refine(url => Boolean(safeUrl(url)),'Enter a valid HTTPS link.').optional();
  const input = req.params.kind === 'reviews' ?
    read(z.object({ text: contributionText, rating: z.number().int().min(1).max(5), visitDate: z.iso.date().optional(), evidenceUrl }).strict(),req.body) :
    read(z.object({ text: contributionText, issue: z.enum(reportTypes), evidenceUrl }).strict(),req.body);
  if ('visitDate' in input && input.visitDate && input.visitDate > new Date().toISOString().slice(0,10)) invalid('Enter a visit date in the past.');
  const now = new Date();
  const kind = req.params.kind;
  const c = collections();
  try {
    await transaction(async session => {
      const active = await c.users.updateOne({ _id: user._id,status: 'active',verifiedAt: { $exists: true } },
        { $set: { lastActiveAt: now } },{ session });
      if (!active.matchedCount) throw new HttpError(403,'CONTRIBUTION_DENIED','Your account cannot submit contributions right now.');
      const select = { userId: user._id,storeId: store._id,...('issue' in input && { issue: input.issue }) };
      const corrected = await c[kind].updateOne({ ...select,status: 'correction' },{ $set: {
        ...input,evidenceUrl: safeUrl(input.evidenceUrl),status: 'pending',updatedAt: now
      },$unset: { reason: '',moderator: '' } },{ session });
      if (!corrected.matchedCount) await c[kind].insertOne({ ...input,evidenceUrl: safeUrl(input.evidenceUrl),_id: new ObjectId(),
        ...select,status: 'pending',createdAt: now,updatedAt: now },{ session });
    });
  } catch (error) {
    if (duplicate(error)) throw new HttpError(409,'ALREADY_SUBMITTED','You’ve already submitted this contribution for this store.');
    throw error;
  }
  res.status(201).json({ status: 'pending' });
});

router.use('/me',async (req,res,next) => { res.locals.user = requireUser(await identity(req)); next(); });
router.get('/me/favourites',async (req,res) => {
  const user = res.locals.user as User;
  const c = collections();
  const page = pageNumber(req.query.page);
  const [items,total] = await Promise.all([
    c.favourites.find({ userId: user._id }).sort({ createdAt: -1 }).skip((page-1)*20).limit(20).toArray(),
    c.favourites.countDocuments({ userId: user._id })
  ]);
  const stores = await Promise.all(items.map(async item => {
    const row = await c.stores.findOne({ _id: item.storeId });
    if (!row || row.provider !== mode()) return null;
    try { return await storeDetails(row); }
    catch { return { id: String(row._id), mode: row.provider, name: 'Saved store', address: 'Business details are temporarily unavailable.', category: 'Local business', providerId: row.providerId }; }
  }));
  res.json({ items: stores.filter(Boolean), pagination: listMeta(page,total) });
});
router.get('/me/favourite-ids',async (_req,res) => {
  const user = res.locals.user as User;
  const items = await collections().favourites.find({ userId: user._id },{ projection: { storeId: 1 } }).toArray();
  res.json({ items: items.map(item => String(item.storeId)) });
});
router.post('/me/favourites',async (req,res) => {
  const user = res.locals.user as User;
  const input = read(z.object({ storeId: z.string(), searchId: z.string().optional() }).strict(),req.body);
  const row = await storeRecord(input.storeId);
  const c = collections();
  const run = input.searchId ? await c.runs.findOne(ownerQuery(id(input.searchId),user,req)) : null;
  const result = run ? await c.results.findOne({ runId: run._id, 'result.id': input.storeId, expiresAt: { $gt: new Date() } }) : null;
  const hasPrice = Boolean(result?.result.price || (run?.product && (await catalog).some(item => item.providerId === row.providerId &&
    normalize(item.product) === normalize(run.product!) && item.amount !== undefined && +new Date(item.observedAt) <= Date.now() &&
    Date.now() - +new Date(item.observedAt) < 7 * dayMs)));
  await transaction(async session => {
    const now = new Date();
    const updated = await c.users.updateOne({ _id: user._id,status: 'active' },{ $set: { lastActiveAt: now } },{ session });
    if (!updated.matchedCount) throw new HttpError(401,'AUTH_REQUIRED','Sign in to continue.');
    await c.favourites.updateOne({ userId: user._id, storeId: row._id },
      { $setOnInsert: { userId: user._id, storeId: row._id, createdAt: now } },{ session, upsert: true });
    const previous = await c.xp.countDocuments({ userId: user._id,type: 'save',points: { $gt: 0 },day: localDay(user.preferences.timeZone,now) },{ session });
    await award(user,'save','save:'+row._id,previous < 3 ? 5 : 0,{ storeId: row._id, priced: hasPrice },session);
  });
  res.sendStatus(204);
});
router.delete('/me/favourites/:id',async (req,res) => {
  const user = res.locals.user as User;
  await collections().favourites.deleteOne({ userId: user._id, storeId: id(req.params.id) });
  res.sendStatus(204);
});
router.get('/me/history',async (req,res) => {
  const user = res.locals.user as User;
  const page = pageNumber(req.query.page);
  const c = collections();
  const selector = { userId: user._id, mode: mode(), expiresAt: { $gt: new Date() } };
  const [items,total] = await Promise.all([c.runs.find(selector).sort({ createdAt: -1 }).skip((page-1)*20).limit(20).toArray(),c.runs.countDocuments(selector)]);
  res.json({ items,pagination: listMeta(page,total) });
});
router.delete(['/me/history','/me/history/:id'],async (req,res) => {
  const user = res.locals.user as User;
  const c = collections();
  const select = { userId: user._id, ...(req.params.id && { _id: id(req.params.id) }) };
  await transaction(async session => {
    const runs = await c.runs.find(select,{ session, projection: { _id: 1 } }).toArray();
    const runId = { $in: runs.map(item => item._id) };
    await c.results.deleteMany({ runId },{ session });
    await c.summaries.deleteMany({ runId },{ session });
    await c.runs.deleteMany(select,{ session });
  });
  res.sendStatus(204);
});
router.get('/me/gamification',async (_req,res) => {
  const user = res.locals.user as User;
  const events = await collections().xp.find({ userId: user._id }).toArray();
  const xp = events.reduce((sum,event) => sum + event.points,0);
  const level = levels.findLast(item => item.xp <= xp) ?? levels[0];
  const next = levels.find(item => item.xp > xp);
  const badges = [
    ['First Find',events.some(event => event.type === 'search')],
    ['Local Explorer',events.filter(event => event.type === 'location').length >= 5],
    ['Deal Detective',events.filter(event => event.type === 'save' && event.priced).length >= 5],
    ['Community Helper',events.filter(event => event.type === 'review' || event.type === 'report').length -
      events.filter(event => event.type === 'review-reversal' || event.type === 'report-reversal').length >= 3],
    ['Wholesale Hunter',events.filter(event => event.type === 'discovery').length >= 5]
  ].filter(([, earned]) => earned).map(([name]) => name);
  res.json({ xp,level,next,badges });
});
router.get('/me/contributions',async (req,res) => {
  const user = res.locals.user as User;
  const page = pageNumber(req.query.page);
  const c = collections();
  const select = { userId: user._id };
  const [reviews,reports,reviewCount,reportCount] = await Promise.all([
    c.reviews.find(select).sort({ createdAt: -1 }).skip((page-1)*20).limit(20).toArray(),
    c.reports.find(select).sort({ createdAt: -1 }).skip((page-1)*20).limit(20).toArray(),
    c.reviews.countDocuments(select),c.reports.countDocuments(select)
  ]);
  res.json({ reviews,reports,pagination: listMeta(page,Math.max(reviewCount,reportCount)) });
});
router.patch('/me/profile',async (req,res) => {
  const user = res.locals.user as User;
  const input = read(z.object({ name: z.string().trim().min(2).max(80), preferences: z.object({
    city: z.string().trim().max(100), units: z.enum(['km','mi']), currency: z.string().regex(/^[A-Z]{3}$/),
    theme: z.enum(['light','dark']), notifications: z.boolean(), timeZone
  }).strict() }).strict(),req.body);
  const c = collections();
  const updated = await transaction(async session => {
    const account = await c.users.findOneAndUpdate({ _id: user._id,status: 'active' },
      { $set: { ...input, updatedAt: new Date(), lastActiveAt: new Date() } },{ session, returnDocument: 'after' });
    if (!account) missing();
    if (input.preferences.city) await award(account,'profile','profile',10,{},session);
    return account;
  });
  res.json(publicUser(updated));
});
router.get('/me/export',async (_req,res) => {
  const user = res.locals.user as User;
  const c = collections();
  const select = { userId: user._id };
  const [history,favourites,reviews,reports,xp] = await Promise.all([
    c.runs.find(select).toArray(),c.favourites.find(select).toArray(),c.reviews.find(select).toArray(),
    c.reports.find(select).toArray(),c.xp.find(select).toArray()
  ]);
  res.attachment('where2buy-account.json').json({ account: publicUser(user),history,favourites,reviews,reports,xp });
});
router.delete('/me/account',async (req,res) => {
  const user = res.locals.user as User;
  if (user.role === 'admin') throw new HttpError(403,'FORBIDDEN','Admin account removal requires an operator.');
  const input = read(z.object({ password: z.string().min(1).max(128) }).strict(),req.body);
  await quota('delete:' + user._id,6,3600000);
  if (!await matchesPassword(input.password,user.passwordHash)) invalid('Check your password.');
  const c = collections();
  await transaction(async session => {
    const select = { userId: user._id };
    const removed = await c.users.deleteOne({ _id: user._id, passwordHash: user.passwordHash },{ session });
    if (!removed.deletedCount) invalid('Your account changed. Sign in again.');
    const runs = await c.runs.find(select,{ session, projection: { _id: 1 } }).toArray();
    const runId = { $in: runs.map(item => item._id) };
    await c.results.deleteMany({ runId },{ session });
    await c.summaries.deleteMany({ runId },{ session });
    for (const collection of [c.runs,c.favourites,c.reviews,c.reports,c.sessions,c.tokens,c.xp] as const) await collection.deleteMany(select,{ session });
  });
  clearSession(res);
  res.sendStatus(204);
});
export default router;
