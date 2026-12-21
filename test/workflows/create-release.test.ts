import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = await Bun.file(
  new URL('../../.github/workflows/create-release.yml', import.meta.url),
).text();
const metadataStepMarker = '      - name: Resolve image metadata';
const metadataStepIndex = workflow.indexOf(metadataStepMarker);
if (metadataStepIndex < 0) throw new Error('Resolve image metadata step not found');
const nextStepIndex = workflow.indexOf(
  '\n      - name:',
  metadataStepIndex + metadataStepMarker.length,
);
const metadataStep = workflow.slice(
  metadataStepIndex,
  nextStepIndex < 0 ? undefined : nextStepIndex,
);
const metadataScript = metadataStep.split('        run: |')[1];
if (!metadataScript) throw new Error('Resolve image metadata script not found');

describe('release workflow image metadata', () => {
  test('passes the dispatch version through the environment before Bash parses it', () => {
    expect(metadataStep).toContain(`DISPATCH_VERSION: \${{ inputs.version }}`);
    expect(metadataScript).not.toContain(`\${{ inputs.version }}`);
    expect(metadataScript).toContain(`VERSION="\${DISPATCH_VERSION}"`);
  });

  test('rejects versions outside the supported release-tag format', () => {
    expect(metadataScript).toContain(`(( \${#VERSION} > 128 ))`);
    expect(metadataScript).toContain(
      `[[ ! "\${VERSION}" =~ ^v[0-9]+\\.[0-9]+\\.[0-9]+(-[A-Za-z0-9.-]+)?$ ]]`,
    );
    expect(metadataScript).not.toContain(`echo "Invalid version '\${VERSION}'`);
    expect(metadataScript).toContain('exit 1');
  });

  test('validates the version before privileged release and registry steps', () => {
    expect(metadataStepIndex).toBeLessThan(workflow.indexOf('      - name: Create Release'));
    expect(metadataStepIndex).toBeLessThan(workflow.indexOf('      - name: Login to GHCR'));
  });
});

describe('release image app version', () => {
  test('passes the validated tag into the Docker build', () => {
    expect(workflow).toContain('RELEASE_TAG=${{ steps.meta.outputs.version }}');
  });

  test.each([
    ['push', 'v1.2.3', '', '1.2.3'],
    ['push', 'v1.2.3-rc.1', '', '1.2.3-rc.1'],
    ['workflow_dispatch', 'main', 'v2.0.1-beta.2', '2.0.1-beta.2'],
    ['local', '', '', '0.1.0'],
  ])('%s (ref=%s, input=%s) packages version %s', async (event, ref, input, expected) => {
    const dir = mkdtempSync(join(tmpdir(), 'praetor-release-'));
    try {
      const frontend = Bun.file(join(dir, 'package.json'));
      const backend = Bun.file(join(dir, 'server/package.json'));
      const openapi = Bun.file(join(dir, 'docs/api/openapi.json'));
      await Bun.write(frontend, '{"name":"app","version":"0.1.0"}');
      await Bun.write(backend, '{"name":"server","version":"0.1.0"}');
      await Bun.write(openapi, '{"info":{"title":"API","version":"0.1.0"}}');

      let tag = '';
      if (event !== 'local') {
        const output = join(dir, 'output');
        const result = Bun.spawnSync(['bash', '-e', '-c', metadataScript], {
          cwd: dir,
          env: {
            GITHUB_EVENT_NAME: event,
            GITHUB_REF_NAME: ref,
            GITHUB_REPOSITORY_OWNER: 'Test',
            DISPATCH_VERSION: input,
            GITHUB_OUTPUT: output,
          },
        });
        expect(result.exitCode, result.stderr.toString()).toBe(0);
        tag = (await Bun.file(output).text()).match(/^version=(.+)$/m)?.[1] ?? '';
        expect(tag).toBe(input || ref);
      }

      const result = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, '../../scripts/stamp-release-version.mjs')],
        { cwd: dir, env: { RELEASE_TAG: tag } },
      );
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      expect(await frontend.json()).toEqual({ name: 'app', version: expected });
      expect(await backend.json()).toEqual({ name: 'server', version: expected });
      expect(await openapi.json()).toEqual({ info: { title: 'API', version: expected } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
