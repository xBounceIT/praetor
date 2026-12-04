import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthSettingsProps } from '../../../components/administration/AuthSettings';
import { installI18nMock } from '../../helpers/i18n';

installI18nMock();

const AuthSettings = (await import('../../../components/administration/AuthSettings')).default;

const renderAuthSettings = (overrides: Partial<AuthSettingsProps> = {}) => {
  const props: AuthSettingsProps = {
    roles: [],
    users: [
      { id: 'u2', name: 'Bob User', username: 'bob', avatarInitials: 'BU', isDisabled: false },
    ],
    providers: [],
    enableTotp: true,
    enforceTotp: false,
    enforcedRoleIds: [],
    exemptRoleIds: [],
    exemptUserIds: [],
    sessionIdleTimeoutMinutes: 30,
    canManageMfa: true,
    canManageSession: true,
    onSetEnableTotp: () => {},
    onSetEnforceTotp: () => {},
    onSetEnforcedRoleIds: () => {},
    onSetExemptRoleIds: () => {},
    onSetExemptUserIds: () => {},
    onSetSessionIdleTimeoutMinutes: () => {},
    ...overrides,
  };
  return { ...render(<AuthSettings {...props} />), props };
};

describe('Authentication settings', () => {
  test('shows the operator-configured provider without credential controls', () => {
    renderAuthSettings({ providers: [{ id: 'fixture', name: 'Example SSO', protocol: 'oidc' }] });
    expect(screen.getByText('Example SSO')).toBeInTheDocument();
    expect(screen.getByText('OIDC')).toBeInTheDocument();
  });

  describe('MFA policy', () => {
    test('reflects enforceTotp=true on the Enforce switch', () => {
      renderAuthSettings({ enforceTotp: true });

      const enforceSwitch = document.getElementById('enforce-totp') as HTMLInputElement;
      expect(enforceSwitch.getAttribute('aria-checked')).toBe('true');
    });

    test('toggling the Enable switch calls onSetEnableTotp(false)', () => {
      const onSetEnableTotp = mock((_value: boolean) => {});
      renderAuthSettings({ enableTotp: true, onSetEnableTotp });

      const enableSwitch = document.getElementById('enable-totp') as HTMLInputElement;
      fireEvent.click(enableSwitch);

      expect(onSetEnableTotp).toHaveBeenCalledTimes(1);
      expect(onSetEnableTotp).toHaveBeenCalledWith(false);
    });

    test('toggling the Enforce switch calls onSetEnforceTotp(true)', () => {
      const onSetEnforceTotp = mock((_value: boolean) => {});
      renderAuthSettings({ enableTotp: true, enforceTotp: false, onSetEnforceTotp });

      const enforceSwitch = document.getElementById('enforce-totp') as HTMLInputElement;
      fireEvent.click(enforceSwitch);

      expect(onSetEnforceTotp).toHaveBeenCalledTimes(1);
      expect(onSetEnforceTotp).toHaveBeenCalledWith(true);
    });

    test('disables the Enforce switch while the feature kill-switch is off', () => {
      renderAuthSettings({ enableTotp: false });

      const enforceSwitch = document.getElementById('enforce-totp') as HTMLInputElement;
      const exemptUsersSelect = document.getElementById('totp-exempt-users') as HTMLButtonElement;
      expect(enforceSwitch).toBeDisabled();
      expect(exemptUsersSelect).toBeDisabled();
    });

    test('disables the exempt users select while enforcement is off', () => {
      renderAuthSettings({ enableTotp: true, enforceTotp: false });

      const exemptUsersSelect = document.getElementById('totp-exempt-users') as HTMLButtonElement;
      expect(exemptUsersSelect).toBeDisabled();
    });

    test('selecting an exempt user calls onSetExemptUserIds with active user ids only', () => {
      const onSetExemptUserIds = mock((_value: string[]) => {});
      renderAuthSettings({ enforceTotp: true, onSetExemptUserIds });

      const exemptUsersSelect = document.getElementById('totp-exempt-users') as HTMLButtonElement;
      fireEvent.click(exemptUsersSelect);
      expect(screen.queryByText('Disabled User (disabled)')).not.toBeInTheDocument();

      fireEvent.click(screen.getByText('Bob User (bob)'));
      expect(onSetExemptUserIds).toHaveBeenCalledTimes(1);
      expect(onSetExemptUserIds).toHaveBeenCalledWith(['u2']);
    });
    test('shows usernames for duplicate exempt user display names', () => {
      renderAuthSettings({
        enforceTotp: true,
        users: [
          {
            id: 'u1',
            name: 'Shared Name',
            avatarInitials: 'SN',
            username: 'shared.one',
            isDisabled: false,
          },
          {
            id: 'u2',
            name: 'Shared Name',
            avatarInitials: 'SN',
            username: 'shared.two',
            isDisabled: false,
          },
        ],
      });

      const exemptUsersSelect = document.getElementById('totp-exempt-users') as HTMLButtonElement;
      fireEvent.click(exemptUsersSelect);

      expect(screen.getByText('Shared Name (shared.one)')).toBeInTheDocument();
      expect(screen.getByText('Shared Name (shared.two)')).toBeInTheDocument();
    });

    test('hides the MFA tab when the user lacks general-settings update permission', () => {
      // The policy persists via the general-settings endpoint; a user who can view auth settings
      // but not update general settings must not see controls that would 403 on save.
      renderAuthSettings({ canManageMfa: false });

      expect(screen.queryByRole('button', { name: 'admin.tabs.mfa' })).not.toBeInTheDocument();
      expect(document.getElementById('enable-totp')).toBeNull();
      expect(document.getElementById('enforce-totp')).toBeNull();
    });
  });

  describe('session policy', () => {
    test('shows the Session tab for admins who can update general settings', () => {
      renderAuthSettings();

      const input = screen.getByLabelText('sessionPolicy.timeoutLabel') as HTMLInputElement;
      expect(input.value).toBe('30');
      expect(screen.getByText('sessionPolicy.timeoutDescription')).toBeInTheDocument();
    });

    test('saves a valid inactivity timeout in minutes', async () => {
      const onSetSessionIdleTimeoutMinutes = mock(async (_value: number) => {});
      renderAuthSettings({ onSetSessionIdleTimeoutMinutes });

      fireEvent.change(screen.getByLabelText('sessionPolicy.timeoutLabel'), {
        target: { value: '45' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'sessionPolicy.save' }));

      await waitFor(() => {
        expect(onSetSessionIdleTimeoutMinutes).toHaveBeenCalledWith(45);
      });
    });

    test('keeps the saved state when the parent applies the returned timeout', async () => {
      const onSetSessionIdleTimeoutMinutes = mock(async (_value: number) => {});
      const view = renderAuthSettings({ onSetSessionIdleTimeoutMinutes });

      fireEvent.change(screen.getByLabelText('sessionPolicy.timeoutLabel'), {
        target: { value: '45' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'sessionPolicy.save' }));

      await waitFor(() => {
        expect(onSetSessionIdleTimeoutMinutes).toHaveBeenCalledWith(45);
      });

      view.rerender(<AuthSettings {...view.props} sessionIdleTimeoutMinutes={45} />);

      expect(screen.getByText('sessionPolicy.saved')).toBeInTheDocument();
      expect((screen.getByLabelText('sessionPolicy.timeoutLabel') as HTMLInputElement).value).toBe(
        '45',
      );
    });
    test('does not show saved state when session timeout save fails', async () => {
      const onSetSessionIdleTimeoutMinutes = mock(async (_value: number) => {
        throw new Error('save failed');
      });
      renderAuthSettings({ onSetSessionIdleTimeoutMinutes });

      fireEvent.change(screen.getByLabelText('sessionPolicy.timeoutLabel'), {
        target: { value: '45' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'sessionPolicy.save' }));

      await waitFor(() => {
        expect(onSetSessionIdleTimeoutMinutes).toHaveBeenCalledWith(45);
      });
      await waitFor(() => {
        expect(screen.queryByText('sessionPolicy.saved')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'sessionPolicy.save' })).not.toBeDisabled();
    });
    test('validates the allowed timeout range before saving', () => {
      const onSetSessionIdleTimeoutMinutes = mock((_value: number) => {});
      renderAuthSettings({ onSetSessionIdleTimeoutMinutes });

      fireEvent.change(screen.getByLabelText('sessionPolicy.timeoutLabel'), {
        target: { value: '4' },
      });

      expect(screen.getByText('sessionPolicy.validation')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'sessionPolicy.save' })).toBeDisabled();
      expect(onSetSessionIdleTimeoutMinutes).not.toHaveBeenCalled();
    });

    test('hides the Session tab when the user lacks general-settings update permission', () => {
      renderAuthSettings({ canManageSession: false });

      expect(screen.queryByLabelText('sessionPolicy.timeoutLabel')).not.toBeInTheDocument();
    });
  });
});
