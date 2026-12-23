import type { SSOOIDCUserResolutionInput, SSOUserResolutionContext } from '@better-auth/sso';
import { isValidLoginEmail, normalizeLoginEmail } from './config.ts';

// The users table requires a unique, non-null subject for every SSO user.
// Reserve a per-user value that cannot be supplied as a real OIDC subject.
const pendingPrefix = 'urn:praetor:pending-oidc:';
export const pendingOidcSubject = (id: string) => pendingPrefix + id;
export const isPendingOidcSubject = (subject: string) => subject.startsWith(pendingPrefix);

export const bindPendingOidcUser = async (
  {
    providerId,
    accountKey,
    verifiedIdTokenClaims: claims,
  }: Pick<SSOOIDCUserResolutionInput, 'providerId' | 'accountKey' | 'verifiedIdTokenClaims'>,
  database: Pick<SSOUserResolutionContext['database'], 'findOne' | 'updateMany'>,
) => {
  const { email, preferred_username: username, sub } = claims;
  if (
    claims.iss !== accountKey.issuer ||
    sub !== accountKey.accountId ||
    !sub.trim() ||
    sub.length > 255 ||
    isPendingOidcSubject(sub) ||
    claims.email_verified !== true ||
    typeof email !== 'string' ||
    !isValidLoginEmail(email) ||
    typeof username !== 'string' ||
    !username.trim() ||
    normalizeLoginEmail(username) === normalizeLoginEmail(email)
  )
    return null;

  const candidate = await database.findOne<{ id: string }>({
    model: 'user',
    where: [{ field: 'email', value: normalizeLoginEmail(email) }],
    select: ['id'],
  });
  if (!candidate) return null;

  // Use the resolver's transaction. Only the first matching login can replace
  // this reservation, and a failed account link/session rolls the change back.
  const changed = await database.updateMany({
    model: 'praetorUser',
    where: [
      { field: 'id', value: candidate.id },
      { field: 'username', value: username },
      { field: 'employeeType', value: 'app_user' },
      { field: 'isDisabled', value: false },
      { field: 'authMethod', value: 'oidc' },
      { field: 'authProviderId', value: providerId },
      { field: 'authIssuer', value: accountKey.issuer },
      { field: 'authSubject', value: pendingOidcSubject(candidate.id) },
    ],
    update: { authSubject: sub },
  });
  return changed === 1 ? candidate : null;
};
