import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dir, '../..');
const outputDir = mkdtempSync(path.join(tmpdir(), 'praetor-production-build-'));

const run = async (command: string[], cwd = repoRoot) => {
  const process = Bun.spawn(command, {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}\n${stderr}`.trim() };
};

afterAll(() => {
  const relativeToTemp = path.relative(tmpdir(), outputDir);
  if (relativeToTemp.startsWith('..') || path.isAbsolute(relativeToTemp)) {
    throw new Error(`Refusing to remove non-temporary build directory: ${outputDir}`);
  }
  rmSync(outputDir, { recursive: true, force: true });
});

describe('production bundle', () => {
  test('boots far enough to render the login form', async () => {
    const build = await run([
      process.execPath,
      'x',
      'vite',
      'build',
      '--outDir',
      outputDir,
      '--emptyOutDir',
    ]);
    expect(build.exitCode, build.output).toBe(0);

    const smoke = await run([process.execPath, 'scripts/verify-production-build.mjs', outputDir]);
    expect(smoke.exitCode, smoke.output).toBe(0);
    expect(smoke.output).toContain('login form rendered');
  }, 180_000);

  test('links both guides and FAQ pagination to the shared API page', async () => {
    const site = path.join(repoRoot, 'docs-site');
    // Astro moves assets with rename, so build on the same filesystem as the site.
    const docs = mkdtempSync(path.join(site, '.test-build-'));
    try {
      const build = await run([process.execPath, 'x', 'astro', 'build', '--outDir', docs], site);
      expect(build.exitCode, build.output).toBe(0);

      for (const locale of ['', 'en']) {
        const pages = new Bun.Glob('*.md').scanSync({
          cwd: path.join(site, 'src/content/docs', locale),
        });
        for (const page of pages) {
          if (page === '404.md' || page === 'index.md') continue;
          const file = path.join(docs, locale, path.basename(page, '.md'), 'index.html');
          const html = readFileSync(file, 'utf8');
          const links: string[] = html.match(/href="\/docs\/(?:en\/)?api\/"/g) ?? [];
          expect(links, file).toEqual(Array(page === 'faq.md' ? 2 : 1).fill('href="/docs/api/"'));
        }
      }
    } finally {
      rmSync(docs, { recursive: true, force: true });
    }
  }, 180_000);
});
