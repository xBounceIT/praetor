import { expect, mock, test } from 'bun:test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();
const RecurringTaskEditModal = (
  await import('../../../components/timesheet/RecurringTaskEditModal')
).default;

test('checks the unrounded limit and submits localized recurring hours at database precision', async () => {
  const onSave = mock(async () => {});
  render(
    <RecurringTaskEditModal
      isOpen
      task={{
        id: 't1',
        projectId: 'p1',
        name: 'QA',
        recurrencePattern: 'daily',
        recurrenceStart: '2026-03-29',
      }}
      onClose={() => {}}
      onSave={onSave}
    />,
  );
  const hours = await screen.findByPlaceholderText('0,0');
  const save = screen.getByText('common:buttons.update').closest('button');
  fireEvent.change(hours, { target: { value: '24,001' } });
  expect(save).toBeDisabled();
  fireEvent.change(hours, { target: { value: '1,235' } });
  fireEvent.click(screen.getByText('common:buttons.update'));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith('daily', '2026-03-29', undefined, 1.24));
});

test('locks the schedule while its update is pending', async () => {
  const save = Promise.withResolvers<void>();
  const onSave = mock(() => save.promise);
  render(
    <RecurringTaskEditModal
      isOpen
      task={{
        id: 't1',
        projectId: 'p1',
        name: 'QA',
        recurrencePattern: 'daily',
        recurrenceStart: '2026-03-29',
      }}
      onClose={() => {}}
      onSave={onSave}
    />,
  );
  const hours = await screen.findByPlaceholderText('0,0');
  fireEvent.change(hours, { target: { value: '1,125' } });
  const update = screen.getByText('common:buttons.update');
  fireEvent.click(update);
  fireEvent.click(update);
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(hours).toBeDisabled();
  for (const selector of screen.getAllByRole('combobox')) expect(selector).toBeDisabled();
  save.resolve();
  await waitFor(() => expect(hours).toBeEnabled());
});
