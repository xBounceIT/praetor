import { eq, sql } from 'drizzle-orm';
import { provisionAuthUser } from '../auth/betterAuth.ts';
import {
  allowsLocalBootstrapPassword,
  isValidLoginEmail,
  isValidPassword,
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

const readBootstrapConfig = (env: NodeJS.ProcessEnv) => {
  const email = normalizeLoginEmail(env.BOOTSTRAP_ADMIN_EMAIL ?? '');
  const password = env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
  if (!email && !password) return null;
  if (password === LOCAL_BOOTSTRAP_ADMIN_PASSWORD && !allowsLocalBootstrapPassword(env)) {
    throw new Error(
      'The sample BOOTSTRAP_ADMIN_PASSWORD requires loopback development for the bind address and auth origin',
    );
  }
  if (
    !isValidLoginEmail(email) ||
    (password !== LOCAL_BOOTSTRAP_ADMIN_PASSWORD && !isValidPassword(password))
  ) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must both be valid');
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
        'BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required for an uninitialized database',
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
