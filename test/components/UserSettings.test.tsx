import { beforeEach, describe, expect, mock } from 'bun:test';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { UserSettingsProps } from '../../components/UserSettings';
import type { PersonalAccessToken, Settings, SettingsUpdate } from '../../services/api';
import { ApiError } from '../../services/api/client';
import type { UserAuthMethod } from '../../types';
import { applyTheme, THEME_STORAGE_KEY } from '../../utils/theme';
import { installI18nMock } from '../helpers/i18n';
import { settleComponentTasks, reactTest as test } from '../helpers/reactTest';
import { renderWithActions } from '../helpers/render';
const render = renderWithActions(
  'access.personal.renew',
  'access.mcp.issue',
  'access.mcp.write',
  'access.mcp.view',
);

installI18nMock();

const UserSettingsDialog = (await import('../../components/UserSettings')).default;
const UserSettings = (props: UserSettingsProps) => (
  <UserSettingsDialog {...props} open onOpenChange={() => {}} />
);

const settings: Settings = {
  fullName: 'Alice',
  email: 'alice@example.com',
  language: 'en',
};

const tokenMetadata = {
  tokenPrefix: 'praetor_pat_abc12345',
  createdAt: '2026-05-11T08:00:00.000Z',
  updatedAt: '2026-05-11T09:00:00.000Z',
  lastUsedAt: null,
};

const onUpdate = mock((_updates: Partial<Settings>) => Promise.resolve());
const onUpdatePassword = mock((_currentPassword: string, _newPassword: string) =>
  Promise.resolve(),
);
const onListMcpTokens = mock(() =>
  Promise.resolve([
    {
      id: 'mcp-token-1',
      roleId: 'top_manager',
      roleName: 'Delivery Lead',
      name: 'Agent',
      tokenPrefix: 'praetor_mcp_abcd',
      scope: 'full' as const,
      createdAt: 1000,
      lastUsedAt: null,
    },
  ]),
);
const onCreateMcpToken = mock((_name: string, _scope: 'read_only' | 'full' = 'full') =>
  Promise.resolve({
    token: {
      id: 'mcp-token-2',
      roleId: 'top_manager',
      roleName: 'Delivery Lead',
      name: 'External Agent',
      tokenPrefix: 'praetor_mcp_efgh',
      scope: _scope,
      createdAt: 2000,
      lastUsedAt: null,
    },
    rawToken: 'praetor_mcp_raw_secret',
  }),
);
const onRevokeMcpToken = mock((_id: string) => Promise.resolve());
const onGetPersonalAccessToken = mock(() =>
  Promise.resolve({ ...tokenMetadata, token: 'praetor_pat_abc12345-secret' }),
);
const onRenewPersonalAccessToken = mock(() =>
  Promise.resolve({ ...tokenMetadata, token: 'praetor_pat_new-secret' }),
);

const renderSettings = (
  overrides: {
    grants?: Parameters<typeof renderWithActions>;
    rilTransferOptions?: string[];
    authMethod?: UserAuthMethod;
    authProviderName?: string | null;
    onUpdate?: (updates: Partial<Settings>) => Promise<void>;
    onGetPersonalAccessToken?: () => Promise<PersonalAccessToken>;
    onRenewPersonalAccessToken?: () => Promise<PersonalAccessToken>;
  } = {},
) =>
  (overrides.grants ? renderWithActions(...overrides.grants) : render)(
    <UserSettings
      settings={settings}
      rilTransferOptions={overrides.rilTransferOptions}
      authMethod={overrides.authMethod}
      authProviderName={overrides.authProviderName}
      onUpdate={overrides.onUpdate ?? onUpdate}
      onUpdatePassword={onUpdatePassword}
      onListMcpTokens={onListMcpTokens}
      onCreateMcpToken={onCreateMcpToken}
      onRevokeMcpToken={onRevokeMcpToken}
      onGetPersonalAccessToken={overrides.onGetPersonalAccessToken ?? onGetPersonalAccessToken}
      onRenewPersonalAccessToken={
        overrides.onRenewPersonalAccessToken ?? onRenewPersonalAccessToken
      }
    />,
  );

describe('<UserSettings /> profile form', () => {
  const profileProps = {
    onUpdate,
    onUpdatePassword,
    onListMcpTokens,
    onCreateMcpToken,
    onRevokeMcpToken,
    onGetPersonalAccessToken,
    onRenewPersonalAccessToken,
  };

  beforeEach(() => {
    onUpdate.mockClear();
  });

  test('saves only the edited name and clears trailing whitespace after saving', async () => {
    const { rerender } = renderSettings();
    const input = screen.getByDisplayValue('Alice');
    fireEvent.change(input, { target: { value: 'Alice Smith ' } });
    fireEvent.click(screen.getByRole('button', { name: 'general.saveChanges' }));
    rerender(
      <UserSettings {...profileProps} settings={{ ...settings, fullName: 'Alice Smith' }} />,
    );
    const saved = await screen.findByRole('button', { name: 'general.changesSaved' });
    expect(input).toHaveValue('Alice Smith');
    expect(saved).toBeDisabled();
    expect(onUpdate).toHaveBeenCalledWith({
      fullName: 'Alice Smith',
      expectedProfile: { fullName: 'Alice' },
    });
  });

  test('a late profile response updates only untouched fields in the reopened dialog', () => {
    const dialog = (open: boolean, fullName: string) => (
      <UserSettingsDialog
        {...profileProps}
        open={open}
        onOpenChange={() => {}}
        settings={{ ...settings, fullName }}
      />
    );
    const { rerender } = render(dialog(true, 'Alice'));
    rerender(dialog(false, 'Alice'));
    rerender(dialog(true, 'Alice'));
    rerender(dialog(true, 'Alice Smith'));
    expect(screen.getByLabelText(/userProfile.fullName/)).toHaveValue('Alice Smith');
    expect(screen.getByRole('button', { name: 'general.saveChanges' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/userProfile.fullName/), { target: { value: 'Draft' } });
    rerender(dialog(true, 'Another save'));
    expect(screen.getByLabelText(/userProfile.fullName/)).toHaveValue('Draft');
  });

  test('ignores a trailing space when the name is otherwise unchanged', () => {
    renderSettings();
    fireEvent.change(screen.getByDisplayValue('Alice'), { target: { value: 'Alice ' } });
    expect(screen.getByRole('button', { name: 'general.saveChanges' })).toBeDisabled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  test('editing only email omits stale name and language', async () => {
    render(<UserSettings {...profileProps} settings={{ ...settings, fullName: 'Alice ' }} />);
    fireEvent.change(screen.getByDisplayValue(settings.email), {
      target: { value: 'new@example.com' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'general.saveChanges' }));
    });
    expect(onUpdate).toHaveBeenCalledWith({
      email: 'new@example.com',
      expectedProfile: { email: settings.email },
    });
  });

  test('keeps the draft after a same-field conflict', async () => {
    const save = mock(async () => {
      throw new ApiError('Profile changed', 409, false);
    });
    renderSettings({ onUpdate: save });
    const input = screen.getByDisplayValue('Alice');
    fireEvent.change(input, { target: { value: 'Alice Smith' } });
    const button = screen.getByRole('button', { name: 'general.saveChanges' });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(save).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('Alice Smith');
    expect(screen.queryByText('general.changesSaved')).toBeNull();
  });

  test('names and describes the settings dialog', () => {
    renderSettings();
    expect(screen.getByRole('dialog', { name: 'title', description: 'subtitle' })).toBeVisible();
  });

  test('filters sections, preserves the selected panel and restores search focus on clear', () => {
    renderSettings();
    const search = screen.getByRole('searchbox', { name: 'dialog.search' });
    search.focus();
    fireEvent.change(search, { target: { value: 'preferences' } });
    expect(screen.getByRole('button', { name: 'preferences.title' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'appearance.title' })).toBeNull();
    expect(screen.getByRole('textbox', { name: /userProfile.fullName/ })).toBeVisible();
    expect(search).toHaveFocus();

    fireEvent.change(search, { target: { value: 'ril' } });
    expect(screen.getByRole('status')).toHaveTextContent('dialog.noResults');
    fireEvent.click(screen.getByRole('button', { name: 'dialog.clearSearch' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(screen.getByRole('button', { name: 'appearance.title' })).toBeVisible();
  });

  test('initializes the profile form from the loaded account settings', () => {
    const props = { ...profileProps, authMethod: 'local' as const };
    const { rerender } = render(
      <UserSettings {...props} settings={{ fullName: '', email: '' }} isLoading />,
    );
    expect(screen.queryByRole('textbox', { name: 'userProfile.fullName' })).not.toBeInTheDocument();
    rerender(<UserSettings {...props} settings={settings} />);
    expect(screen.getByDisplayValue('Alice')).toBeInTheDocument();
    expect(screen.getByDisplayValue('alice@example.com')).toBeInTheDocument();
  });

  test('two rapid submits while save is in flight only call onUpdate once', async () => {
    let resolveSave!: () => void;
    const slowUpdate = mock(
      (_updates: Partial<Settings>) =>
        new Promise<void>((resolve) => {
          resolveSave = () => resolve();
        }),
    );

    render(
      <UserSettings
        settings={settings}
        onUpdate={slowUpdate}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />,
    );

    // Dirty the form so the submit button is enabled (hasChanges).
    const fullNameInput = screen.getByDisplayValue('Alice') as HTMLInputElement;
    fireEvent.change(fullNameInput, { target: { value: 'Alice Edited' } });

    const form = screen.getByRole('dialog').querySelector('form');
    expect(form).not.toBeNull();
    // Fire the submit event twice back-to-back: the disabled-button guard would
    // miss programmatic submits, so the in-component `if (isSaving) return;`
    // is what enforces this.
    fireEvent.submit(form as HTMLFormElement);
    fireEvent.submit(form as HTMLFormElement);

    // Only one onUpdate call should be issued for the rapid double-submit.
    expect(slowUpdate).toHaveBeenCalledTimes(1);
    // Resolve the in-flight save so the test cleans up.
    await act(async () => {
      resolveSave();
      await Promise.resolve();
    });
  });

  test('preserves in-progress edits when the parent re-renders with a new settings reference', () => {
    const { rerender } = render(
      <UserSettings
        settings={settings}
        onUpdate={onUpdate}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />,
    );

    const fullNameInput = screen.getByDisplayValue('Alice') as HTMLInputElement;
    fireEvent.change(fullNameInput, { target: { value: 'Alice (editing)' } });
    expect(fullNameInput.value).toBe('Alice (editing)');

    // Parent re-renders with a NEW object reference but identical values - the
    // user's in-progress edit must not be wiped.
    rerender(
      <UserSettings
        settings={{ ...settings }}
        onUpdate={onUpdate}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />,
    );

    expect((screen.getByDisplayValue('Alice (editing)') as HTMLInputElement).value).toBe(
      'Alice (editing)',
    );
  });
});

test('shows the active settings directly under accessible headings without nested cards', async () => {
  renderSettings({ rilTransferOptions: ['Office'] });
  const dialog = screen.getByRole('dialog');

  for (const section of [
    'userProfile',
    'appearance',
    'language',
    'preferences',
    'security',
    'mcp',
    'ril',
  ]) {
    const button = screen.getByRole('button', { name: `${section}.title` });
    await act(async () => fireEvent.click(button));
    expect(button).toHaveAttribute('aria-current', 'true');
    const headings =
      section === 'security'
        ? ['password.title', 'security.personalAccessToken.title']
        : [`${section}.title`];
    for (const name of headings) {
      expect(screen.getByRole('heading', { level: 3, name })).toBeVisible();
    }
    expect(dialog.querySelector('[data-slot="card"]')).toBeNull();
  }
});

test('opening settings after another tab changed the theme reflects the applied choice', () => {
  const previous = localStorage.getItem(THEME_STORAGE_KEY);
  const scope = document.createElement('div');
  scope.dataset.shadcnThemeScope = '';
  document.body.append(scope);
  try {
    applyTheme('light');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'appearance.title' }));
    expect(
      screen.getByRole('button', { name: /appearance.dark.name/, pressed: true }),
    ).toBeVisible();
    expect(scope.dataset.shadcnTheme).toBe('dark');
  } finally {
    scope.remove();
    act(() => applyTheme('auto', { persist: false }));
    if (previous === null) localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, previous);
  }
});

test('theme and language choices are native buttons that expose the selected option', () => {
  renderSettings();
  fireEvent.click(screen.getByRole('button', { name: 'appearance.title' }));
  expect(screen.getByRole('button', { pressed: true }).tagName).toBe('BUTTON');

  fireEvent.click(screen.getByRole('button', { name: 'language.title' }));
  const english = screen.getByRole('button', { name: /language.english/, pressed: true });
  expect(english.tagName).toBe('BUTTON');
  expect(screen.getByRole('button', { name: /language.italian/, pressed: false })).toBeVisible();
});

test('an SSO user can save the default rows per page from Preferences', async () => {
  renderSettings({ authMethod: 'oidc' });
  fireEvent.click(screen.getByRole('button', { name: 'preferences.title' }));
  const selection = screen.getByRole('combobox', { name: 'preferences.defaultRowsPerPage' });
  expect(selection).toHaveTextContent('preferences.useTableDefault');
  fireEvent.click(selection);
  fireEvent.click(screen.getByRole('option', { name: '20' }));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ defaultTableRowsPerPage: 20 }));
});

describe('<UserSettings /> Security tab', () => {
  beforeEach(() => {
    for (const m of [
      onUpdate,
      onUpdatePassword,
      onListMcpTokens,
      onCreateMcpToken,
      onRevokeMcpToken,
      onGetPersonalAccessToken,
      onRenewPersonalAccessToken,
    ]) {
      m.mockClear();
    }
  });

  test('renames the password tab to Security and loads the one-time PAT', async () => {
    const getToken = mock(() =>
      Promise.resolve({ ...tokenMetadata, token: 'praetor_pat_abc12345-secret' }),
    );
    renderSettings({ onGetPersonalAccessToken: getToken });

    fireEvent.click(screen.getByText('security.title'));

    expect(await screen.findByDisplayValue('praetor_pat_abc12345-secret')).toBeInTheDocument();
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(screen.getByText('security.personalAccessToken.visibleOnce')).toBeInTheDocument();
  });

  test('renew replaces the displayed token', async () => {
    const renewToken = mock(() =>
      Promise.resolve({ ...tokenMetadata, token: 'praetor_pat_new-secret' }),
    );
    renderSettings({ onRenewPersonalAccessToken: renewToken });

    fireEvent.click(screen.getByText('security.title'));
    await screen.findByDisplayValue('praetor_pat_abc12345-secret');

    fireEvent.click(screen.getByRole('button', { name: /security.personalAccessToken.renew/ }));

    await waitFor(() => {
      expect(renewToken).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByDisplayValue('praetor_pat_new-secret')).toBeInTheDocument();
  });

  test('copy PAT button flips its label to the copied state, then reverts', async () => {
    const originalClipboard = navigator.clipboard;
    const writeText = mock((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    try {
      renderSettings();
      fireEvent.click(screen.getByText('security.title'));
      await screen.findByDisplayValue('praetor_pat_abc12345-secret');

      const copyButton = screen.getByRole('button', {
        name: /security.personalAccessToken.copy/,
      });
      await act(async () => {
        fireEvent.click(copyButton);
        await settleComponentTasks();
      });

      expect(writeText).toHaveBeenCalledWith('praetor_pat_abc12345-secret');
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: /security.personalAccessToken.copied/ }),
        ).toBeInTheDocument(),
      );
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  test('announces the translated error for an incorrect current password', async () => {
    onUpdatePassword.mockRejectedValueOnce(
      new ApiError('Invalid password', 400, false, 'INVALID_PASSWORD'),
    );
    renderSettings();
    fireEvent.click(screen.getByText('security.title'));
    for (const name of ['currentPassword', 'newPassword', 'confirmNewPassword']) {
      fireEvent.change(screen.getByLabelText(`password.${name}`, { exact: false }), {
        target: { value: name === 'currentPassword' ? 'old' : 'replacement' },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: /password.updatePassword/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('password.incorrectPassword');
  });

  test('accepts a short new password and rejects whitespace and oversized values', async () => {
    renderSettings();
    fireEvent.click(screen.getByText('security.title'));
    const fill = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(`password.${name}`, { exact: false }), {
        target: { value },
      });
    fill('currentPassword', 'old');
    for (const value of ['   ', 'x'.repeat(129), 'x']) {
      fill('newPassword', value);
      fill('confirmNewPassword', value);
      fireEvent.click(screen.getByRole('button', { name: /password.updatePassword/ }));
    }
    await waitFor(() => expect(onUpdatePassword).toHaveBeenCalledTimes(1));
    expect(onUpdatePassword).toHaveBeenCalledWith('old', 'x');
  });

  test('rejects a new password identical to the current password without calling the API', async () => {
    renderSettings();
    fireEvent.click(screen.getByText('security.title'));

    const samePassword = 'same-pw-1234';
    fireEvent.change(screen.getByLabelText('password.currentPassword', { exact: false }), {
      target: { value: samePassword },
    });
    fireEvent.change(screen.getByLabelText('password.newPassword', { exact: false }), {
      target: { value: samePassword },
    });
    fireEvent.change(screen.getByLabelText('password.confirmNewPassword', { exact: false }), {
      target: { value: samePassword },
    });

    fireEvent.click(screen.getByRole('button', { name: /password.updatePassword/ }));

    expect(await screen.findByText('password.sameAsCurrent')).toBeInTheDocument();
    expect(onUpdatePassword).not.toHaveBeenCalled();
  });

  test('finishes token load when the user leaves and returns to Security before it resolves', async () => {
    let resolveToken!: (value: typeof tokenMetadata & { token: string }) => void;
    const onGetPersonalAccessToken = mock(
      () =>
        new Promise<typeof tokenMetadata & { token: string }>((resolve) => {
          resolveToken = resolve;
        }),
    );
    renderSettings({ onGetPersonalAccessToken });

    fireEvent.click(screen.getByText('security.title'));
    expect(screen.getByDisplayValue('security.personalAccessToken.loading')).toBeInTheDocument();

    fireEvent.click(screen.getByText('userProfile.title'));
    fireEvent.click(screen.getByText('security.title'));
    resolveToken({ ...tokenMetadata, token: 'praetor_pat_abc12345-secret' });

    await waitFor(() => {
      expect(screen.getByDisplayValue('praetor_pat_abc12345-secret')).toBeInTheDocument();
    });
    expect(onGetPersonalAccessToken).toHaveBeenCalledTimes(1);
  });
});

describe('<UserSettings /> MCP tokens', () => {
  beforeEach(() => {
    for (const m of [
      onUpdate,
      onUpdatePassword,
      onListMcpTokens,
      onCreateMcpToken,
      onRevokeMcpToken,
      onGetPersonalAccessToken,
      onRenewPersonalAccessToken,
    ]) {
      m.mockClear();
    }
  });

  test('existing tokens remain revocable without permission to issue another', async () => {
    renderSettings({ grants: ['access.mcp.view'] });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /mcp.title/ })));
    expect(await screen.findByText('Agent')).toBeInTheDocument();
    expect(screen.getByLabelText('mcp.urlLabel')).toBeInTheDocument();
    expect(screen.queryAllByPlaceholderText('mcp.namePlaceholder')).toHaveLength(0);
  });

  test('loads MCP tokens when the MCP tab opens', async () => {
    renderSettings();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /mcp.title/ })));

    await waitFor(() => expect(onListMcpTokens).toHaveBeenCalled());
    expect(await screen.findByText('Agent')).toBeInTheDocument();
    const tokenRole = screen.getByText(/Delivery Lead/);
    expect(tokenRole).toBeInTheDocument();
    expect(tokenRole.closest('p')).toHaveTextContent(/mcp\.lastUsed.*mcp\.role: Delivery Lead/);
    expect(screen.getByText(/praetor_mcp_abcd/)).toBeInTheDocument();
  });

  test('shows the MCP endpoint URL and agent setup prompt', async () => {
    renderSettings();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /mcp.title/ })));

    const endpointUrl = screen.getByLabelText('mcp.urlLabel') as HTMLInputElement;
    expect(endpointUrl.value).toContain('/api/mcp');

    const setupPrompt = screen.getByLabelText('mcp.promptLabel') as HTMLTextAreaElement;
    expect(setupPrompt.value).toContain('Configure Praetor as a remote MCP server');
    expect(setupPrompt.value).toContain('MCP server URL:');
    expect(setupPrompt.value).toContain('<paste your Praetor MCP token here>');
    expect(setupPrompt.value).toContain('Do not send it in chat messages');
  });

  test('shows the scope description in a tooltip and gives the token name more room', async () => {
    renderSettings();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /mcp.title/ })));

    const nameInput = await screen.findByPlaceholderText('mcp.namePlaceholder');
    expect(nameInput.closest('form')).toHaveClass(
      'md:grid-cols-[minmax(0,2fr)_minmax(10rem,1fr)_auto]',
    );
    expect(screen.queryByText('mcp.scopeFullDescription')).not.toBeInTheDocument();

    const scopeHelp = screen.getByRole('button', { name: 'mcp.scopeFullDescription' });
    expect(scopeHelp).toBeInTheDocument();

    fireEvent.click(document.getElementById('mcp-token-scope') as HTMLButtonElement);
    fireEvent.click(screen.getByRole('option', { name: 'mcp.scopeReadOnly' }));
    expect(screen.queryByText('mcp.scopeReadOnlyDescription')).not.toBeInTheDocument();

    const readOnlyScopeHelp = screen.getByRole('button', {
      name: 'mcp.scopeReadOnlyDescription',
    });
    fireEvent.focus(readOnlyScopeHelp);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('mcp.scopeReadOnlyDescription');
  });

  test('opens the scope description when activated from touch input', async () => {
    renderSettings();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /mcp.title/ })));

    const scopeHelp = await screen.findByRole('button', { name: 'mcp.scopeFullDescription' });
    fireEvent.pointerDown(scopeHelp, { pointerType: 'touch' });
    fireEvent.click(scopeHelp);

    await waitFor(() =>
      expect(document.querySelector('[data-slot="popover-content"]')).toHaveTextContent(
        'mcp.scopeFullDescription',
      ),
    );
  });

  test('creates a token and displays the raw token once', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: /mcp.title/ }));

    fireEvent.change(await screen.findByPlaceholderText('mcp.namePlaceholder'), {
      target: { value: 'External Agent' },
    });
    fireEvent.click(screen.getByRole('button', { name: /mcp.create/ }));

    await waitFor(() => expect(onCreateMcpToken).toHaveBeenCalledWith('External Agent', 'full'));
    expect(await screen.findByText('praetor_mcp_raw_secret')).toBeInTheDocument();
    expect(await screen.findByText('External Agent')).toBeInTheDocument();
    expect((screen.getByLabelText('mcp.promptLabel') as HTMLTextAreaElement).value).toContain(
      'praetor_mcp_raw_secret',
    );
  });

  test('copies MCP values when navigator.clipboard is unavailable', async () => {
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
    const execCommand = mock(() => true);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });

    try {
      renderSettings();
      fireEvent.click(screen.getByRole('button', { name: /mcp.title/ }));
      const copyButton = await screen.findByRole('button', { name: /mcp.copyUrl/ });
      await act(async () => {
        fireEvent.click(copyButton);
        await settleComponentTasks();
      });

      expect(execCommand).toHaveBeenCalledWith('copy');
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
      if (originalExecCommand) {
        Object.defineProperty(document, 'execCommand', originalExecCommand);
      } else {
        Reflect.deleteProperty(document, 'execCommand');
      }
    }
  });

  test('requires confirmation before revoking a token from the list', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: /mcp.title/ }));

    expect(await screen.findByText('Agent')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /mcp.revoke/ }));

    expect(onRevokeMcpToken).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('mcp.revokeDialogTitle')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /mcp.revokeConfirm/ }));

    await waitFor(() => expect(onRevokeMcpToken).toHaveBeenCalledWith('mcp-token-1'));
    await waitFor(() => expect(screen.queryByText('Agent')).not.toBeInTheDocument());
  });
});

describe('reopened preferences', () => {
  const start = (selectedTab: 'language' | 'ril' | 'preferences') => {
    let saved = settings;
    const pending: Array<ReturnType<typeof Promise.withResolvers<void>>> = [];
    const update = mock(async (fields: SettingsUpdate) => {
      const request = Promise.withResolvers<void>();
      pending.push(request);
      await request.promise;
      saved = {
        ...saved,
        ...(fields.density
          ? { density: fields.density }
          : 'defaultTableRowsPerPage' in fields
            ? { defaultTableRowsPerPage: fields.defaultTableRowsPerPage }
            : fields.language
              ? { language: fields.language }
              : { rilWeekdayTransferDefaults: fields.rilWeekdayTransferDefaults }),
      };
    });
    const dialog = (open: boolean) => (
      <UserSettingsDialog
        open={open}
        onOpenChange={() => {}}
        selectedTab={selectedTab}
        settings={saved}
        rilTransferOptions={['In office', 'Remote working']}
        onUpdate={update}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />
    );
    const { rerender } = render(dialog(true));
    return {
      update,
      reopen(tab = selectedTab) {
        selectedTab = tab;
        rerender(dialog(false));
        expect(screen.queryByRole('dialog')).toBeNull();
        rerender(dialog(true));
      },
      async settle(success = true, index = 0) {
        const [request] = pending.splice(index, 1);
        if (!request) throw new Error('No pending save');
        await act(async () => {
          if (success) request.resolve();
          else request.reject(new Error('save failed'));
        });
        rerender(dialog(true));
        return saved;
      },
    };
  };

  const selectDay = (day: string, value: string) => {
    fireEvent.click(document.getElementById('ril-transfer-' + day) as HTMLButtonElement);
    fireEvent.click(screen.getByRole('option', { name: value }));
  };

  test('serializes density changes across reopenings and rolls back a failed save', async () => {
    const { update, reopen, settle } = start('preferences');
    const selection = () => screen.getByRole('combobox', { name: 'preferences.density' });
    const choose = (name: string) => {
      fireEvent.click(selection());
      fireEvent.click(screen.getByRole('option', { name }));
    };
    expect(selection()).toHaveTextContent('preferences.auto');
    choose('preferences.compact');
    expect(update.mock.calls[0][0]).toEqual({ density: 'compact' });
    reopen();
    expect(selection()).toHaveTextContent('preferences.compact');
    choose('preferences.standard');
    expect(update).toHaveBeenCalledTimes(1);
    await settle();
    expect(update.mock.calls[1][0]).toEqual({ density: 'standard' });
    await settle(false);
    expect(selection()).toHaveTextContent('preferences.compact');
    choose('preferences.standard');
    expect((await settle()).density).toBe('standard');
    choose('preferences.auto');
    expect(update.mock.calls.at(-1)?.[0]).toEqual({ density: 'auto' });
    expect((await settle()).density).toBe('auto');
  });

  test('serializes page size changes across reopenings including reset and rollback', async () => {
    const { update, reopen, settle } = start('preferences');
    const selection = () =>
      screen.getByRole('combobox', { name: 'preferences.defaultRowsPerPage' });
    const choose = (name: string) => {
      fireEvent.click(selection());
      fireEvent.click(screen.getByRole('option', { name }));
    };
    choose('20');
    reopen();
    expect(selection()).toHaveTextContent('20');
    choose('50');
    expect(update).toHaveBeenCalledTimes(1);
    await settle();
    expect(update.mock.calls[1][0]).toEqual({ defaultTableRowsPerPage: 50 });
    expect((await settle()).defaultTableRowsPerPage).toBe(50);
    choose('preferences.useTableDefault');
    reopen();
    expect(selection()).toHaveTextContent('preferences.useTableDefault');
    await settle(false);
    expect(selection()).toHaveTextContent('50');
  });

  test('keeps the previous weekday in the next save after reopening', async () => {
    const { update, reopen, settle } = start('ril');
    selectDay('monday', 'Remote working');
    reopen();
    selectDay('tuesday', 'In office');
    expect(update).toHaveBeenCalledTimes(1);
    await settle();
    const expected = { monday: 'Remote working', tuesday: 'In office' };
    expect(update.mock.calls[1][0]).toEqual({
      rilWeekdayTransferDefaults: expected,
      expectedRilWeekdayTransferDefaults: { monday: 'Remote working' },
    });
    expect((await settle()).rilWeekdayTransferDefaults).toEqual(expected);
    reopen();
    expect(document.getElementById('ril-transfer-monday')).toHaveTextContent('Remote working');
  });

  test('keeps independent saves when language finishes before an earlier RIL edit', async () => {
    const { reopen, settle } = start('ril');
    selectDay('monday', 'In office');
    reopen('language');
    fireEvent.click(screen.getByText('language.italian'));
    await settle(true, 1);
    reopen('ril');
    expect(document.getElementById('ril-transfer-monday')).toHaveTextContent('In office');
    expect(await settle()).toEqual({
      ...settings,
      language: 'it',
      rilWeekdayTransferDefaults: { monday: 'In office' },
    });
  });

  test('rebases repeated edits to the same weekday after failure', async () => {
    const { update, reopen, settle } = start('ril');
    selectDay('monday', 'Remote working');
    reopen();
    selectDay('monday', 'In office');
    selectDay('tuesday', 'Remote working');
    expect(update).toHaveBeenCalledTimes(1);
    await settle(false);
    expect(update.mock.calls[1][0]).toEqual({
      expectedRilWeekdayTransferDefaults: {},
      rilWeekdayTransferDefaults: { monday: 'In office' },
    });
    expect(document.getElementById('ril-transfer-monday')).toHaveTextContent('In office');
    await settle(false);
    expect(update.mock.calls[2][0]).toEqual({
      expectedRilWeekdayTransferDefaults: {},
      rilWeekdayTransferDefaults: { tuesday: 'Remote working' },
    });
    expect((await settle()).rilWeekdayTransferDefaults).toEqual({ tuesday: 'Remote working' });
  });

  test('restores the confirmed language after a rejected second choice and allows retry', async () => {
    const { update, reopen, settle } = start('language');
    fireEvent.click(screen.getByText('language.italian'));
    reopen();
    fireEvent.click(screen.getByText('language.english'));
    await settle();
    await settle(false);
    expect(screen.getByRole('button', { name: /language.italian/, pressed: true })).toBeVisible();
    expect(localStorage.getItem('i18nextLng')).toBe('it');
    fireEvent.click(screen.getByText('language.english'));
    expect(update).toHaveBeenCalledTimes(3);
    expect((await settle()).language).toBe('en');
  });

  test('accepts a return to English while Italian is saving', async () => {
    const { update, reopen, settle } = start('language');
    fireEvent.click(screen.getByText('language.italian'));
    reopen();
    expect(screen.getByRole('button', { name: /language.italian/, pressed: true })).toBeVisible();
    fireEvent.click(screen.getByText('language.english'));
    expect(update).toHaveBeenCalledTimes(1);
    await settle();
    expect(update.mock.calls[1][0]).toEqual({ language: 'en' });
    expect((await settle()).language).toBe('en');
    expect(screen.getByRole('button', { name: /language.english/, pressed: true })).toBeVisible();
  });
});

describe('<UserSettings /> RIL preferences tab', () => {
  const rilTransferOptions = ['In office', 'Remote working'];

  // renderSettings() deliberately omits rilTransferOptions, so render directly here. A per-test
  // `settings` override lets each case seed (or not seed) the stored weekday defaults.
  const renderRilSettings = (
    rilSettings: Settings = settings,
    options: string[] = rilTransferOptions,
    update: (updates: Partial<Settings>) => Promise<void> = onUpdate,
  ) =>
    render(
      <UserSettings
        settings={rilSettings}
        rilTransferOptions={options}
        onUpdate={update}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />,
    );

  beforeEach(() => {
    for (const m of [
      onUpdate,
      onUpdatePassword,
      onListMcpTokens,
      onCreateMcpToken,
      onRevokeMcpToken,
      onGetPersonalAccessToken,
      onRenewPersonalAccessToken,
    ]) {
      m.mockClear();
    }
  });

  test('hides the RIL tab when no transfer options are configured', () => {
    // renderSettings defaults rilTransferOptions to [], so the tab must not appear.
    renderSettings();
    expect(screen.queryByRole('button', { name: /ril.title/ })).not.toBeInTheDocument();
  });

  test('shows the RIL tab when transfer options are configured', () => {
    renderRilSettings();
    expect(screen.getByRole('button', { name: /ril.title/ })).toBeInTheDocument();
  });

  test('opens the controlled RIL tab directly for notification navigation', () => {
    const onSelectedTabChange = mock(() => {});
    render(
      <UserSettings
        settings={settings}
        rilTransferOptions={rilTransferOptions}
        selectedTab="ril"
        onSelectedTabChange={onSelectedTabChange}
        onUpdate={onUpdate}
        onUpdatePassword={onUpdatePassword}
        onListMcpTokens={onListMcpTokens}
        onCreateMcpToken={onCreateMcpToken}
        onRevokeMcpToken={onRevokeMcpToken}
        onGetPersonalAccessToken={onGetPersonalAccessToken}
        onRenewPersonalAccessToken={onRenewPersonalAccessToken}
      />,
    );

    expect(document.getElementById('ril-transfer-monday')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /userProfile.title/ }));
    expect(onSelectedTabChange).toHaveBeenCalledWith('profile');
  });

  test('opening the RIL tab reveals a select for each Monday..Friday weekday', () => {
    renderRilSettings();
    fireEvent.click(screen.getByRole('button', { name: /ril.title/ }));

    // The selects are keyed by id ril-transfer-monday..friday; the i18n mock does not localize
    // the Intl weekday labels, so target the controls by their stable ids.
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']) {
      const trigger = document.getElementById(`ril-transfer-${day}`);
      expect(trigger).not.toBeNull();
      expect(trigger?.tagName).toBe('BUTTON');
    }
    expect(Array.from(document.querySelectorAll('[id^="ril-transfer-"]'))).toHaveLength(5);
  });

  test('pre-populates a weekday select from settings.rilWeekdayTransferDefaults', () => {
    renderRilSettings({ ...settings, rilWeekdayTransferDefaults: { friday: 'Remote working' } });
    fireEvent.click(screen.getByRole('button', { name: /ril.title/ }));

    // Controlled Radix Select renders the selected option's text inside the trigger button.
    expect(document.getElementById('ril-transfer-friday')).toHaveTextContent('Remote working');
    // An unset weekday falls back to the "no default" sentinel label.
    expect(document.getElementById('ril-transfer-monday')).toHaveTextContent('ril.noDefault');
  });

  test('selecting a transfer option for Monday pushes it through onUpdate', async () => {
    renderRilSettings({ ...settings, rilWeekdayTransferDefaults: { monday: 'In office' } });
    fireEvent.click(screen.getByRole('button', { name: /ril.title/ }));

    const mondayTrigger = document.getElementById('ril-transfer-monday') as HTMLButtonElement;
    // Seeded value is reflected before the change.
    expect(mondayTrigger).toHaveTextContent('In office');

    fireEvent.click(mondayTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'Remote working' }));

    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith({
        expectedRilWeekdayTransferDefaults: { monday: 'In office' },
        rilWeekdayTransferDefaults: { monday: 'Remote working' },
      }),
    );
  });

  test('choosing "No default" drops the weekday key from the persisted defaults', async () => {
    renderRilSettings({ ...settings, rilWeekdayTransferDefaults: { monday: 'In office' } });
    fireEvent.click(screen.getByRole('button', { name: /ril.title/ }));

    const mondayTrigger = document.getElementById('ril-transfer-monday') as HTMLButtonElement;
    fireEvent.click(mondayTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'ril.noDefault' }));

    // The sentinel maps to "remove the key", so the resulting object has no monday entry.
    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith({
        rilWeekdayTransferDefaults: {},
        expectedRilWeekdayTransferDefaults: { monday: 'In office' },
      }),
    );
  });

  test('serializes weekday saves and rolls back only the failed day', async () => {
    // Each save is deferred so we control ordering: serialization must hold Tuesday's PUT until
    // Monday's settles, and a failed Monday save must roll back only Monday — keeping Tuesday.
    const deferreds: Array<{ resolve: () => void; reject: (reason?: unknown) => void }> = [];
    let calls = 0;
    const update = mock((_updates: Partial<Settings>): Promise<void> => {
      calls += 1;
      return new Promise<void>((resolve, reject) => {
        deferreds.push({ resolve: () => resolve(), reject });
      });
    });

    renderRilSettings(settings, rilTransferOptions, update);
    fireEvent.click(screen.getByRole('button', { name: /ril.title/ }));

    const mondayTrigger = document.getElementById('ril-transfer-monday') as HTMLButtonElement;
    fireEvent.click(mondayTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'Remote working' }));
    await waitFor(() => expect(calls).toBe(1));

    // Change Tuesday while Monday's PUT is still in flight: its save must be queued, not fired.
    const tuesdayTrigger = document.getElementById('ril-transfer-tuesday') as HTMLButtonElement;
    fireEvent.click(tuesdayTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'In office' }));
    await waitFor(() => expect(tuesdayTrigger).toHaveTextContent('In office')); // optimistic
    expect(calls).toBe(1); // serialized: Tuesday's PUT waits for Monday's

    // Fail Monday's PUT. Its day rolls back; Tuesday stays, and its queued PUT now fires.
    deferreds[0].reject(new Error('save failed'));
    await waitFor(() =>
      expect(document.getElementById('ril-transfer-monday')).toHaveTextContent('ril.noDefault'),
    );
    expect(tuesdayTrigger).toHaveTextContent('In office');
    await waitFor(() => expect(calls).toBe(2));
    // The queued save is recomputed from the live map at send time: it carries Tuesday's edit
    // through (last write wins) but drops Monday, whose save failed and was rolled back.
    const secondPayload = (update.mock.calls[1][0] as Partial<Settings>).rilWeekdayTransferDefaults;
    expect(secondPayload?.tuesday).toBe('In office');
    expect(secondPayload?.monday).toBeUndefined();
    deferreds[1].resolve();
  });
});

describe('<UserSettings /> non-local auth', () => {
  beforeEach(() => {
    for (const m of [
      onUpdate,
      onUpdatePassword,
      onListMcpTokens,
      onCreateMcpToken,
      onRevokeMcpToken,
      onGetPersonalAccessToken,
      onRenewPersonalAccessToken,
    ]) {
      m.mockClear();
    }
  });

  test('Profile tab: shows lock banner and disables identity inputs for OIDC users', () => {
    renderSettings({ authMethod: 'oidc', authProviderName: null });

    expect(screen.getByText('userProfile.lockedBanner')).toBeInTheDocument();

    const fullNameInput = screen.getByDisplayValue('Alice') as HTMLInputElement;
    const emailInput = screen.getByDisplayValue('alice@example.com') as HTMLInputElement;

    expect(fullNameInput.disabled).toBe(true);
    expect(fullNameInput.readOnly).toBe(true);
    expect(emailInput.disabled).toBe(true);
    expect(emailInput.readOnly).toBe(true);

    expect(screen.queryByRole('button', { name: /general.saveChanges/ })).not.toBeInTheDocument();
  });

  test('Profile tab: submitting the form is a no-op for non-local users', async () => {
    renderSettings({ authMethod: 'oidc', authProviderName: 'Acme SSO' });

    const form = screen.getByRole('dialog').querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    await act(async () => {
      await Promise.resolve();
    });
    expect(onUpdate).not.toHaveBeenCalled();
  });

  test('Security tab: shows the lock banner instead of password fields and keeps the PAT available', async () => {
    renderSettings({ authMethod: 'saml', authProviderName: 'Corporate SSO' });

    fireEvent.click(screen.getByText('security.title'));

    expect(await screen.findByText('password.lockedBanner')).toBeInTheDocument();

    expect(
      screen.queryByLabelText('password.currentPassword', { exact: false }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('password.newPassword', { exact: false }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('password.confirmNewPassword', { exact: false }),
    ).not.toBeInTheDocument();

    await waitFor(() => expect(onGetPersonalAccessToken).toHaveBeenCalled());
    expect(screen.getByText('security.personalAccessToken.title')).toBeInTheDocument();
  });

  test('Language change for non-local users only sends the language field', async () => {
    renderSettings({ authMethod: 'oidc' });

    fireEvent.click(screen.getByRole('button', { name: /language.title/ }));
    fireEvent.click(screen.getByText('language.italian'));

    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate).toHaveBeenCalledWith({ language: 'it' });
  });
});

const submitPasswordChange = () => {
  for (const field of ['currentPassword', 'newPassword', 'confirmNewPassword']) {
    fireEvent.change(screen.getByLabelText('password.' + field, { exact: false }), {
      target: { value: field === 'currentPassword' ? 'old' : 'new' },
    });
  }
  fireEvent.click(screen.getByRole('button', { name: /password.updatePassword/ }));
};

test('password rotation removes the renewed PAT and allows explicit replacement', async () => {
  renderSettings();
  fireEvent.click(screen.getByText('security.title'));
  await screen.findByDisplayValue('praetor_pat_abc12345-secret');
  const renew = screen.getByRole('button', { name: /security.personalAccessToken.renew/ });
  fireEvent.click(renew);
  await screen.findByDisplayValue('praetor_pat_new-secret');
  submitPasswordChange();
  await screen.findByText('security.personalAccessToken.revoked');
  expect(screen.queryByDisplayValue('praetor_pat_new-secret')).toBeNull();
  expect(screen.queryByRole('button', { name: /security.personalAccessToken.copy/ })).toBeNull();
  fireEvent.click(renew);
  await screen.findByDisplayValue('praetor_pat_new-secret');
  expect(screen.queryByText('security.personalAccessToken.revoked')).toBeNull();
});

test('a late PAT response cannot restore a secret after a password change', async () => {
  const pending = Promise.withResolvers<PersonalAccessToken>();
  renderSettings({ onGetPersonalAccessToken: () => pending.promise });
  fireEvent.click(screen.getByText('security.title'));
  submitPasswordChange();
  await screen.findByText('security.personalAccessToken.revoked');
  await act(async () => pending.resolve({ ...tokenMetadata, token: 'stale-secret' }));
  expect(screen.queryByDisplayValue('stale-secret')).toBeNull();
  expect(screen.getByText('security.personalAccessToken.revoked')).toBeInTheDocument();
});
