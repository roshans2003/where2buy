import { z } from 'zod';

export const types = ['retail','wholesale','both','unknown'] as const;
export const radii = [2,5,10,25,50] as const;
export const credentials = z.object({ email: z.email().trim().toLowerCase().max(254), password: z.string().min(1).max(128) });
export const password = z.string().min(12).max(128);
export const signup = credentials.extend({ name: z.string().trim().min(2).max(80), password, confirm: password }).strict()
  .refine(value => value.password === value.confirm, { message: 'Passwords must match.' });
export const coords = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict();
export const placeId = z.string().regex(/^[\w-]{1,220}$/);
export const location = z.union([z.object({ placeId }).strict(), coords]);
export const filters = z.object({
  storeTypes: z.array(z.enum(types)).max(4).optional(),
  priced: z.boolean().optional(),
  strength: z.enum(['strong','partial','unverified']).optional(),
  sort: z.enum(['relevance','distance','price']).optional(),
  minPrice: z.number().nonnegative().optional(),
  maxPrice: z.number().nonnegative().optional(),
  unit: z.string().trim().min(1).max(40).optional()
}).strict().refine(value => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice);
export const searchInput = z.object({
  product: z.string().trim().min(2).max(120),
  location,
  radiusKm: z.literal(radii).default(10),
  filters: filters.default({}),
  page: z.number().int().min(1).max(100).default(1)
}).strict();
export type SearchInput = z.infer<typeof searchInput>;
export type StoreType = typeof types[number];
export type Coordinates = z.infer<typeof coords>;
export type PlaceOption = { placeId: string; label: string };
export type Evidence = { id: string; title: string; sourceUrl?: string; observedAt: string; scope: 'branch'|'chain'; note: string };
export type Price = { status: 'listed'|'range'; amount: number; maximum?: number; currency: string; unit: string; moq?: number; tax?: boolean; observedAt: string; evidenceId: string };
export type Store = {
  id: string; mode: 'demo'|'live'; name: string; address: string; location?: Coordinates;
  providerId: string; category: string; phone?: string; website?: string; directions?: string; hours?: string[];
  rating?: number; ratingCount?: number;
};
export type Result = Store & {
  distanceKm: number; type: StoreType; match: 'exact'|'related'|'potential'; strength: 'strong'|'partial'|'unverified';
  explanation: string; price?: Price; stock: 'in'|'out'|'unknown'; stockEvidenceId?: string; evidence: Evidence[];
  observedAt: string;
};
export type SearchResponse = {
  searchId: string; status: 'completed'|'partial'|'no_results'; summary: string; warnings: string[];
  results: Result[]; pagination: { page: number; pageSize: number; total: number }; generatedAt: string;
  mode: 'demo'|'live'; area: string;
};
export const contributionText = z.string().trim().min(10).max(1000).refine(value => !/[<>]|https?:\/\/|javascript:/i.test(value), 'Enter plain text without links.');
export const reportTypes = ['incorrect_price','wrong_type','closed','duplicate','abuse','other'] as const;
export const timeZone = z.string().max(80).refine(value => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
});
export const levels = [
  { name: 'Explorer', xp: 0 }, { name: 'Scout', xp: 100 }, { name: 'Smart Shopper', xp: 250 },
  { name: 'Local Expert', xp: 500 }, { name: 'Shopping Legend', xp: 1000 }
];
