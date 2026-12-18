import { eq, sql } from 'drizzle-orm';
import { provisionAuthUser } from '../auth/betterAuth.ts';
import {
  allowsLocalBootstrapPassword,
  isValidLoginEmail,
  isValidPassword,
  MAX_PASSWORD_LENGTH,
  normalizeLoginEmail,
} from '../auth/config.ts';
import * as settingsRepo from '../repositories/settingsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { LOCAL_BOOTSTRAP_ADMIN_PASSWORD } from '../utils/runtimeConfig.ts';
import { withDbTransaction } from './drizzle.ts';
import { authBootstrap } from './schema/betterAuth.ts';
import { users } from './schema/users.ts';

const BOOTSTRAP_KEY = 'initial-admin';
const BOOTSTRAP_ADMIN_ID = 'u1';

const passwordHint =
  'For a fresh database, run openssl rand -base64 24 privately and set BOOTSTRAP_ADMIN_PASSWORD in .env to the result.';

export const readBootstrapConfig = (env: NodeJS.ProcessEnv) => {
  const email = normalizeLoginEmail(env.BOOTSTRAP_ADMIN_EMAIL ?? '');
  const password = env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
  if (!email && !password) return null;
  if (!isValidLoginEmail(email)) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL must be a valid email address');
  }
  if (password === LOCAL_BOOTSTRAP_ADMIN_PASSWORD) {
    if (!allowsLocalBootstrapPassword(env)) {
      throw new Error(
        `The sample BOOTSTRAP_ADMIN_PASSWORD requires development with both the bind address and BETTER_AUTH_URL on loopback. ${passwordHint} If the admin already exists, change the sample password in Praetor on loopback and clear both bootstrap variables before switching hosts.`,
      );
    }
  } else if (!isValidPassword(password)) {
    throw new Error(
      `BOOTSTRAP_ADMIN_PASSWORD must be nonblank, at most ${MAX_PASSWORD_LENGTH} characters and not a published default. ${passwordHint}`,
    );
  }
  return { email, password };
};

export const ensureBootstrapAdmin = async (env: NodeJS.ProcessEnv = process.env) => {
  const credentials = readBootstrapConfig(env);
  return withDbTransaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(1347567941, 1)`);
    const [completed] = await tx
      .select({ id: authBootstrap.id })
      .from(authBootstrap)
      .where(eq(authBootstrap.id, BOOTSTRAP_KEY))
      .limit(1);
    if (completed) return false;
    if (!credentials) {
      throw new Error(
        `BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required for an uninitialized database. ${passwordHint}`,
      );
    }
    const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
    if (existing) throw new Error('Bootstrap requires a database with no application users');

    const user = {
      id: BOOTSTRAP_ADMIN_ID,
      name: 'Admin User',
      username: 'admin',
      role: 'admin',
      avatarInitials: 'AD',
    };
    try {
      await usersRepo.createUser(user, tx);
      await provisionAuthUser({ id: user.id, name: user.name, ...credentials }, tx);
      await usersRepo.addUserRole(user.id, user.role, tx);
      await settingsRepo.upsertForUser(
        user.id,
        {
          fullName: user.name,
          email: credentials.email,
          language: null,
        },
        tx,
      );
      await tx.insert(authBootstrap).values({ id: BOOTSTRAP_KEY });
    } catch {
      throw new Error('Unable to persist the bootstrap administrator');
    }
    return true;
  });
};
