import { expect, test } from 'bun:test';
import { viewCreation } from '../../services/api/viewCreation';
import type { CreateViewBody, SavedViewDto } from '../../services/api/views';

test('view save shares the pending result, retries a lost response and releases a completed intent', async () => {
  const keys: string[] = [];
  const dto = { id: 'first' } as SavedViewDto;
  const save = viewCreation('me', async (_, intent) => {
    expect(intent?.owner).toBe('me');
    if (!intent) throw new Error('Missing intent');
    keys.push(intent.key);
    if (keys.length === 1) throw new Error('lost response');
    return dto;
  });
  const body: CreateViewBody = {
    kind: 'table',
    scopeKey: 'demo',
    name: 'A',
    config: { hiddenColIds: [] },
  };
  const first = save(body);
  expect(save({ ...body })).toBe(first);
  await expect(first).rejects.toThrow('lost response');
  expect(await save(body)).toBe(dto);
  await save(body);
  expect(keys).toHaveLength(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});
