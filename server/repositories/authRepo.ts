import { and, eq, gt, ne, sql } from 'drizzle-orm';
import { type DbExecutor, db } from '../db/drizzle.ts';
import { authSession, authTwoFactor, authUser } from '../db/schema/betterAuth.ts';
import { type UserAuthMethod, users } from '../db/schema/users.ts';

export const findSsoUser = async (
  protocol: UserAuthMethod,
  providerId: string,
  issuer: string,
  subject: string,
  exec: DbExecutor = db,
) => {
  const [user] = await exec
    .select({ id: users.id })
    .from(users)
    .innerJoin(authUser, eq(users.id, authUser.id))
    .where(
      and(
        eq(users.authMethod, protocol),
        eq(users.authProviderId, providerId),
        eq(users.authSubject, subject),
        eq(users.authIssuer, issuer),
        eq(users.employeeType, 'app_user'),
        sql`COALESCE(${users.isDisabled}, false) = false`,
      ),
    )
    .limit(1);
  return user ?? null;
};

export const getTwoFactorEnabled = async (id: string, exec: DbExecutor = db) => {
  const [row] = await exec
    .select({ enabled: authUser.twoFactorEnabled })
    .from(authUser)
    .where(eq(authUser.id, id))
    .limit(1);
  return row?.enabled ?? false;
};

export const clearTwoFactorEnrollment = async (id: string, exec: DbExecutor) => {
  await exec.update(authUser).set({ twoFactorEnabled: false }).where(eq(authUser.id, id));
  await exec.delete(authTwoFactor).where(eq(authTwoFactor.userId, id));
};

export const revokeSessionsForUser = async (
  userId: string,
  exec: DbExecutor = db,
  exceptSessionId?: string,
) => {
  await exec
    .delete(authSession)
    .where(
      and(
        eq(authSession.userId, userId),
        exceptSessionId ? ne(authSession.id, exceptSessionId) : undefined,
      ),
    );
};

export const getPortalActivity = async (
  sessionId: string,
  oldestActivity: Date,
  passive: boolean,
  exec: DbExecutor = db,
) => {
  const active = and(
    eq(authSession.id, sessionId),
    gt(authSession.lastActivityAt, oldestActivity),
    gt(authSession.expiresAt, sql`now()`),
  );
  const activity = {
    lastActivityAt: authSession.lastActivityAt,
    expiresAt: authSession.expiresAt,
  };
  const [session] = passive
    ? await exec.select(activity).from(authSession).where(active)
    : await exec
        .update(authSession)
        .set({ lastActivityAt: sql`now()` })
        .where(active)
        .returning(activity);
  return session;
};

export const setActiveRole = async (sessionId: string, roleId: string, exec: DbExecutor = db) => {
  const [session] = await exec
    .update(authSession)
    .set({ activeRole: roleId })
    .where(eq(authSession.id, sessionId))
    .returning({ id: authSession.id });
  return Boolean(session);
};

export const updateLoginEmail = async (id: string, email: string, exec: DbExecutor) => {
  await exec
    .update(authUser)
    .set({ email, emailVerified: false, updatedAt: new Date() })
    .where(and(eq(authUser.id, id), ne(authUser.email, email)));
};

export const getLoginEmail = async (id: string, exec: DbExecutor = db) => {
  const [user] = await exec
    .select({ email: authUser.email })
    .from(authUser)
    .where(eq(authUser.id, id))
    .limit(1);
  return user?.email;
};

export const getUserIdByLoginEmail = async (email: string, exec: DbExecutor = db) => {
  const [user] = await exec
    .select({ id: authUser.id })
    .from(authUser)
    .where(eq(authUser.email, email))
    .limit(1);
  return user?.id;
};
