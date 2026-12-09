import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultDirectory = fileURLToPath(new URL('../.development-secrets/', import.meta.url));
const secrets = new Map<string, string>();

export const readDevelopmentSecret = (
  name: 'BETTER_AUTH_SECRET' | 'ENCRYPTION_KEY',
  env: NodeJS.ProcessEnv,
): string => {
  const directory = resolve(env.PRAETOR_DEVELOPMENT_SECRETS_DIR?.trim() || defaultDirectory);
  const path = join(directory, name);
  const cached = secrets.get(path);
  if (cached) return cached;

  let secret: string;
  try {
    secret = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;

    mkdirSync(directory, { mode: 0o700, recursive: true });
    const pending = mkdtempSync(join(directory, '.pending-'));
    try {
      const tempPath = join(pending, 'secret');
      writeFileSync(tempPath, randomBytes(48).toString('base64url'), { mode: 0o600, flag: 'wx' });
      // A concurrent startup can publish its file first. Read the winner's complete value.
      try {
        linkSync(tempPath, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      secret = readFileSync(path, 'utf8');
    } finally {
      rmSync(pending, { recursive: true, force: true });
    }
  }

  if (!/^[\w-]{64}$/.test(secret)) {
    throw new Error(`Invalid generated development secret for ${name} in ${directory}`);
  }
  secrets.set(path, secret);
  return secret;
};
