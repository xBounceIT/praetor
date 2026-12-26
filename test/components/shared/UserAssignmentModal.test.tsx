import { describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import UserAssignmentModal from '../../../components/shared/UserAssignmentModal';
import type { Role, User } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();

const users: User[] = [
  {
    id: 'u1',
    name: 'Marco Bianchi',
    username: 'mbianchi',
    role: 'manager',
    avatarInitials: 'MB',
  },
  {
    id: 'u2',
    name: 'Elena Rossi',
    username: 'erossi',
    role: 'designer',
    avatarInitials: 'ER',
  },
];

const roles: Role[] = [
  { id: 'manager', name: 'Manager', permissions: [], isAdmin: false, isSystem: true },
  { id: 'designer', name: 'Designer', permissions: [], isAdmin: false, isSystem: false },
];

const renderModal = () =>
  render(
    <UserAssignmentModal
      isOpen
      onClose={mock(() => {})}
      users={users}
      roles={roles}
      loadAssignedUserIds={mock(async () => [])}
      saveAssignedUserIds={mock(async () => {})}
      entityLabel="Progetto"
      entityName="Website Redesign"
    />,
  );

test('exposes selection on both sides and clears it after transfer', async () => {
  renderModal();
  const person = () => screen.getByRole('button', { name: /Marco Bianchi/ });
  await screen.findByText('Marco Bianchi');
  expect(person().getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(person());
  expect(person().getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByText('assignment.assignSelected'));
  expect(person().getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(person());
  expect(person().getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(person());
  expect(person().getAttribute('aria-pressed')).toBe('false');
});

describe('<UserAssignmentModal /> dark-mode contrast', () => {
  test('renders role chips through the shared StatusBadge', async () => {
    renderModal();
    await screen.findByText('Marco Bianchi');

    const badges = screen.getAllByText(/^(Manager|Designer)$/);
    expect(badges.length).toBe(2);
    for (const badge of badges) {
      const chip = badge.closest('[data-status-badge]');
      expect(chip).not.toBeNull();
      // StatusBadge supplies dark-mode variants so chips stay legible on dark surfaces.
      expect(chip?.className ?? '').toContain('dark:');
    }
  });

  test('uses theme tokens instead of bridge-fragile hardcoded colors', async () => {
    renderModal();
    await screen.findByText('Marco Bianchi');

    const dialog = screen.getByRole('dialog');
    const markup = dialog.innerHTML;

    // The removed hardcoded classes are invisible / wrong on the dark theme.
    expect(markup).not.toContain('border-zinc-200/60');
    expect(markup).not.toContain('bg-praetor/5');
    expect(markup).not.toContain('hover:bg-zinc-50');
    expect(markup).not.toContain('border-zinc-300');

    // Token-based replacements that adapt to the active theme.
    expect(markup).toContain('bg-card');
    expect(markup).toContain('border-border');
  });

  test('reuses the assignment intent on response loss with its original membership', async () => {
    const close = mock(() => {});
    const save = mock(
      async (_ids: string[], _expected: string[], _key: string) => {},
    ).mockRejectedValueOnce(new Error('response lost'));
    render(
      <UserAssignmentModal
        isOpen
        onClose={close}
        users={users}
        roles={roles}
        loadAssignedUserIds={async () => ['u2']}
        saveAssignedUserIds={save}
        entityLabel="Job"
        entityName="Project"
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Marco Bianchi/ }));
    fireEvent.click(screen.getByText('assignment.assignSelected'));
    const submit = screen.getByRole('button', { name: 'buttons.save' });
    await act(async () => {
      fireEvent.click(submit);
    });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(submit);
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]).toEqual([
      expect.arrayContaining(['u1', 'u2']),
      ['u2'],
      expect.any(String),
    ]);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  });

  test('guards save while an assignment update is pending', async () => {
    let resolveSave: (() => void) | undefined;
    const saveAssignedUserIds = mock(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const onClose = mock(() => {});

    render(
      <UserAssignmentModal
        isOpen
        onClose={onClose}
        users={users}
        roles={roles}
        loadAssignedUserIds={mock(async () => [])}
        saveAssignedUserIds={saveAssignedUserIds}
        entityLabel="Progetto"
        entityName="Website Redesign"
      />,
    );
    await screen.findByText('Marco Bianchi');

    const saveButton = screen.getByRole('button', { name: 'buttons.save' }) as HTMLButtonElement;
    fireEvent.click(saveButton);

    await waitFor(() => expect(saveButton.disabled).toBe(true));
    fireEvent.click(saveButton);

    expect(saveAssignedUserIds).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'buttons.cancel' })).toBeDisabled();

    await act(async () => {
      resolveSave?.();
    });

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
