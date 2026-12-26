import { expect, test } from 'bun:test';
import { customerActions, type CustomerIntent } from '../../services/api/customerIntent';
test('double submission and uncertain retries retain the original intent only for that draft', async () => {
  const submit = customerActions(),
    draft = {},
    attempts: CustomerIntent[] = [];
  const save = async (intent: CustomerIntent) => {
    attempts.push(intent);
    if (attempts.length === 1) throw new Error('response lost');
  };
  const retry = () => submit(draft, 'save', 'version', save);
  const first = retry();
  expect(retry()).toBe(first);
  await expect(first).rejects.toThrow('response lost');
  await retry();
  expect(attempts[1]).toEqual(attempts[0]);
  await retry();
  expect(attempts[2].key).not.toBe(attempts[0].key);
  await submit({}, 'save', 'version', save);
  expect(attempts[3].key).not.toBe(attempts[2].key);
});
