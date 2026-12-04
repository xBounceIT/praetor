import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthSettingsProps } from '../../../components/administration/AuthSettings';
import { installI18nMock } from '../../helpers/i18n';

installI18nMock();

const AuthSettings = (await import('../../../components/administration/AuthSettings')).default;

const renderAuthSettings = (overrides: Partial<AuthSettingsProps> = {}) => {
  const props: AuthSettingsProps = {
    providers: [],
    sessionIdleTimeoutMinutes: 30,
    canManageSession: true,
    onSetSessionIdleTimeoutMinutes: () => {},
    ...overrides,
  };
  return { ...render(<AuthSettings {...props} />), props };
};

describe('Authentication settings', () => {
  test('renders the page title as the main heading', () => {
    renderAuthSettings();
    expect(screen.getByRole('heading', { level: 1, name: 'admin.title' })).toBeInTheDocument();
  });

  test('shows the operator-configured provider without credential controls', () => {
    renderAuthSettings({ providers: [{ id: 'fixture', name: 'Example SSO', protocol: 'oidc' }] });
    expect(screen.getByText('Example SSO')).toBeInTheDocument();
    expect(screen.getByText('OIDC')).toBeInTheDocument();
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
