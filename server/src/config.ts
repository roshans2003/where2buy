import 'dotenv/config';
import { z } from 'zod';

const optional = z.string().optional().transform(value => value || undefined);
const env = z.object({
  NODE_ENV: z.enum(['development','test','production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_ORIGIN: z.url().default('http://localhost:5173'),
  RENDER_EXTERNAL_URL: optional,
  MONGODB_URI: z.string().startsWith('mongodb').default('mongodb://localhost:27017/where2buy?replicaSet=rs0'),
  SESSION_SECRET: optional,
  DEMO_MODE: z.enum(['true','false']).default('false').transform(value => value === 'true'),
  SEARCH_DAILY_LIMIT: z.coerce.number().int().positive().default(30),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(4).default(0),
  PLACES_API_KEY: optional, AI_API_KEY: optional, AI_MODEL: optional, CATALOG_PATH: optional,
  SEARCH_API_KEY: optional, MAP_PUBLIC_KEY: optional,
  WEB_SEARCH_DAILY_LIMIT: z.coerce.number().int().positive().default(150),
  EMAIL_API_KEY: optional, EMAIL_FROM: optional
}).safeParse(process.env);
if (!env.success) throw new Error('Invalid environment configuration: ' + env.error.issues.map(issue => issue.path.join('.')).join(', '));
export const config = env.data;
export const production = config.NODE_ENV === 'production';
const renderUrl = URL.parse(config.RENDER_EXTERNAL_URL ?? '');
export const renderOrigin = renderUrl?.protocol === 'https:' && renderUrl.hostname.endsWith('.onrender.com')
  ? renderUrl.origin : undefined;
export const emailAvailable = !production || Boolean(config.EMAIL_API_KEY && config.EMAIL_FROM);
if (new URL(config.CLIENT_ORIGIN).origin !== config.CLIENT_ORIGIN) throw new Error('CLIENT_ORIGIN must be an exact origin.');
if (production && (config.DEMO_MODE || !config.CLIENT_ORIGIN.startsWith('https://') || (config.SESSION_SECRET?.length ?? 0) < 32)) {
  throw new Error('Production requires an HTTPS CLIENT_ORIGIN, a SESSION_SECRET of at least 32 characters, and DEMO_MODE=false.');
}
