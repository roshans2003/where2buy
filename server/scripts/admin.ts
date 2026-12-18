import { z } from 'zod';
import { password } from '../../shared/contracts.js';
import { defaultPreferences } from '../src/auth.js';
import { config, production } from '../src/config.js';
import { collections, connect, disconnect, ObjectId, transaction } from '../src/db.js';
import { encryptPassword, sealMfa } from '../src/security.js';

const mode = process.argv[2];
const email = z.email().trim().toLowerCase().safeParse(process.env.ADMIN_EMAIL);
const initial = password.safeParse(process.env.ADMIN_BOOTSTRAP_PASSWORD);
const mfa = z.string().regex(/^[A-Z2-7]{32,128}$/).safeParse(process.env.ADMIN_TOTP_SECRET);
if (!email.success || !initial.success) throw new Error('Set ADMIN_EMAIL and ADMIN_BOOTSTRAP_PASSWORD in the operator environment.');
if (mode === 'seed') {
  if (production || !config.DEMO_MODE) throw new Error('Development seeding requires local demo mode.');
} else if (mode === 'provision') {
  if (!production || !mfa.success || email.data.endsWith('.local') || !z.string().min(24).safeParse(initial.data).success) {
    throw new Error('Production provisioning requires an authenticator secret, a non-local address and a unique temporary passphrase of 24+ characters.');
  }
} else {
  throw new Error('Select seed or provision.');
}
await connect();
try {
  const c = collections();
  const result = await transaction(async session => {
    const existing = await c.users.findOne({ email: email.data },{ session });
    if (existing?.role === 'admin') return 'Admin already exists. Credentials were preserved.';
    if (existing) throw new Error('An existing shopper account uses this address.');
    const target = new ObjectId();
    const now = new Date();
    await c.users.insertOne({
      _id: target, email: email.data, name: 'Administrator', role: 'admin', status: 'active',
      passwordHash: await encryptPassword(initial.data), verifiedAt: now, lastActiveAt: now,
      createdAt: now, updatedAt: now, preferences: defaultPreferences, mustChangePassword: production,
      ...(mfa.success && { adminMfa: sealMfa(mfa.data) })
    },{ session });
    await c.audit.insertOne({ actor: target, target, action: 'admin.provisioned', reason: production ? 'Privileged operator provisioning' : 'Development seed', createdAt: now },{ session });
    return 'Admin created. Use the shared login.';
  });
  console.log(result);
} finally { await disconnect(); }
