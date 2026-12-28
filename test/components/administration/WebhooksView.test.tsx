import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Webhook, WebhookPayload } from '../../../types';
import { resolveAuthFieldsForType, resolveSecretForPayload } from '../../../utils/webhookPayload';
import { installI18nMock } from '../../helpers/i18n';
import { LineDeleteConfirmStub } from '../../helpers/lineItemDeleteConfirm';
import { clearSpyStateAfterAll } from '../../helpers/mockCleanup.ts';
import { render } from '../../helpers/render';
import { toastMock } from '../../helpers/toastMock';

installI18nMock();

const SAMPLE: Webhook = {
  id: 'webhook-1',
  name: 'Slack hook',
  description: '',
  url: 'https://hooks.slack.com/x',
  httpMethod: 'POST',
  authType: 'bearer',
  authUsername: '',
  authHeaderName: '',
  authSecret: '********',
  customHeaders: [],
  enabled: true,
};

const listMock = mock(async (): Promise<Webhook[]> => []);
const createMock = mock(async (_payload: WebhookPayload): Promise<Webhook> => SAMPLE);
const updateMock = mock(
  async (_id: string, _payload: Partial<WebhookPayload>): Promise<Webhook> => SAMPLE,
);
const deleteMock = mock(async (_id: string): Promise<void> => {});

mock.module('../../../services/api/webhooks', () => ({
  webhooksApi: {
    list: listMock,
    create: createMock,
    update: updateMock,
    delete: deleteMock,
  },
}));

mock.module('../../../components/shared/DeleteConfirmModal', () => ({
  default: LineDeleteConfirmStub,
}));

const toastSuccessMock = mock(() => {});
const toastErrorMock = mock(() => {});
mock.module('../../../utils/toast', () =>
  toastMock({
    toastSuccess: toastSuccessMock,
    toastError: toastErrorMock,
  }),
);

clearSpyStateAfterAll();

const WebhooksView = (await import('../../../components/administration/WebhooksView')).default;

const FULL_PERMS = [
  'administration.webhooks.view',
  'administration.webhooks.create',
  'administration.webhooks.update',
  'administration.webhooks.delete',
];

beforeEach(() => {
  for (const m of [
    listMock,
    createMock,
    updateMock,
    deleteMock,
    toastSuccessMock,
    toastErrorMock,
  ]) {
    m.mockReset();
  }
  listMock.mockResolvedValue([]);
  createMock.mockResolvedValue(SAMPLE);
  updateMock.mockResolvedValue(SAMPLE);
  deleteMock.mockResolvedValue(undefined);
});

describe('<WebhooksView />', () => {
  test('uses the module spinner on entry and the local loading state on retry', async () => {
    listMock.mockRejectedValueOnce(new Error('unavailable'));
    render(<WebhooksView permissions={FULL_PERMS} />);
    expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeInTheDocument();
    const retry = await screen.findByText('administration:webhooks.actions.retry');
    fireEvent.click(retry);
    expect(screen.getByText('administration:webhooks.loading')).toBeInTheDocument();
    expect(document.querySelector('.fa-circle-notch.fa-spin')).toBeNull();
    expect(await screen.findByText('administration:webhooks.empty.title')).toBeInTheDocument();
  });

  test('renders fetched webhooks in the table', async () => {
    listMock.mockResolvedValue([SAMPLE]);
    render(<WebhooksView permissions={FULL_PERMS} />);

    expect(await screen.findByText('Slack hook')).toBeDefined();
    expect(screen.getByText('https://hooks.slack.com/x')).toBeDefined();
  });

  test('offers the description as a column without listing credential fields', async () => {
    listMock.mockResolvedValue([{ ...SAMPLE, description: 'Synthetic notifications' }]);
    render(<WebhooksView permissions={FULL_PERMS} />);
    await screen.findByText('Slack hook');

    expect(screen.queryByRole('columnheader', { name: /webhooks.fields.description/ })).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'table.columnSettings' }));
    expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(6);
    await user.click(
      screen.getByRole('menuitemcheckbox', {
        name: 'administration:webhooks.fields.description',
      }),
    );
    await user.keyboard('{Escape}');
    expect(screen.getByRole('columnheader', { name: /webhooks.fields.description/ })).toBeVisible();
  });

  test('shows the empty state when there are no webhooks', async () => {
    listMock.mockResolvedValue([]);
    render(<WebhooksView permissions={FULL_PERMS} />);

    expect(await screen.findByText('administration:webhooks.empty.title')).toBeDefined();
  });

  test('creates a webhook from the form', async () => {
    listMock.mockResolvedValue([]);
    render(<WebhooksView permissions={FULL_PERMS} />);
    await screen.findByText('administration:webhooks.empty.title');

    fireEvent.click(screen.getByText('administration:webhooks.createWebhook'));

    const nameInput = await screen.findByPlaceholderText(
      'administration:webhooks.placeholders.name',
    );
    fireEvent.change(nameInput, { target: { value: 'My Hook' } });
    fireEvent.change(screen.getByPlaceholderText('administration:webhooks.placeholders.url'), {
      target: { value: 'https://example.com/hook' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));

    await waitFor(() => expect(createMock).toHaveBeenCalled());
    expect(createMock.mock.calls[0][0]).toMatchObject({
      name: 'My Hook',
      url: 'https://example.com/hook',
      authType: 'none',
    });
  });

  test('rejects non-HTTPS URLs and embedded credentials in the form', async () => {
    render(<WebhooksView permissions={FULL_PERMS} />);
    await screen.findByText('administration:webhooks.empty.title');
    fireEvent.click(screen.getByText('administration:webhooks.createWebhook'));

    fireEvent.change(
      await screen.findByPlaceholderText('administration:webhooks.placeholders.name'),
      { target: { value: 'Unsafe Hook' } },
    );
    const urlInput = screen.getByPlaceholderText('administration:webhooks.placeholders.url');
    fireEvent.change(urlInput, { target: { value: 'http://example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));

    expect(await screen.findByText('administration:webhooks.errors.urlInvalid')).toBeDefined();
    expect(createMock).not.toHaveBeenCalled();

    fireEvent.change(urlInput, { target: { value: 'https://user:secret@example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(createMock).not.toHaveBeenCalled();
  });

  test('hides unavailable actions and requires confirmation before deleting a webhook', async () => {
    listMock.mockResolvedValue([SAMPLE]);
    const { rerender } = render(<WebhooksView permissions={['administration.webhooks.view']} />);
    await screen.findByText('Slack hook');

    expect(screen.queryByText('administration:webhooks.createWebhook')).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:buttons.delete' })).toBeNull();

    rerender(<WebhooksView permissions={FULL_PERMS} />);
    expect(screen.getByRole('button', { name: 'common:buttons.edit' })).toBeVisible();
    const deleteButton = screen.getByRole('button', { name: 'common:buttons.delete' });
    expect(deleteButton).toBeVisible();
    fireEvent.click(deleteButton);
    expect(
      within(await screen.findByTestId('line-delete-confirm')).getByText(
        'administration:webhooks.deleteWebhook',
      ),
    ).toBeVisible();
    expect(deleteMock).not.toHaveBeenCalled();
  });

  test('keeps a masked custom header without exposing or echoing its value', async () => {
    listMock.mockResolvedValue([
      {
        ...SAMPLE,
        customHeaders: [{ key: 'Authorization', value: '********' }],
      },
    ]);
    render(<WebhooksView permissions={FULL_PERMS} />);
    await screen.findByText('Slack hook');

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.edit' }));
    await screen.findByDisplayValue('Authorization');

    expect(screen.queryByLabelText('administration:webhooks.fields.headerValue')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.update' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalled());

    expect(updateMock.mock.calls[0][1].customHeaders).toEqual([{ key: 'Authorization' }]);
    expect(JSON.stringify(updateMock.mock.calls[0][1])).not.toContain('********');
  });
});

describe('resolveSecretForPayload', () => {
  test('authType none always clears the secret', () => {
    expect(
      resolveSecretForPayload({
        authType: 'none',
        isEditing: true,
        isReplacingSecret: false,
        authSecret: 'x',
      }),
    ).toBe('');
  });

  test('sends the typed secret when creating', () => {
    expect(
      resolveSecretForPayload({
        authType: 'bearer',
        isEditing: false,
        isReplacingSecret: false,
        authSecret: 'tok',
      }),
    ).toBe('tok');
  });

  test('sends an empty secret when creating with a blank field', () => {
    expect(
      resolveSecretForPayload({
        authType: 'bearer',
        isEditing: false,
        isReplacingSecret: false,
        authSecret: '',
      }),
    ).toBe('');
  });

  test('omits the secret for an untouched stored field so the stored value is preserved', () => {
    // Regression: editing then saving with an empty, NON-replacing secret field (after toggling the
    // auth type back and forth, or leaving the stored badge untouched) must NOT wipe the credential.
    expect(
      resolveSecretForPayload({
        authType: 'bearer',
        isEditing: true,
        isReplacingSecret: false,
        authSecret: '',
      }),
    ).toBeUndefined();
  });

  test('clears the secret when explicitly replacing with a blank field', () => {
    // The admin clicked "Replace" and saved an empty value: this explicit clear must reach the server
    // as '' (not be omitted), otherwise the documented authSecret:'' clear is unreachable from the UI.
    expect(
      resolveSecretForPayload({
        authType: 'bearer',
        isEditing: true,
        isReplacingSecret: true,
        authSecret: '',
      }),
    ).toBe('');
  });

  test('sends the new secret when explicitly replacing with a value', () => {
    expect(
      resolveSecretForPayload({
        authType: 'bearer',
        isEditing: true,
        isReplacingSecret: true,
        authSecret: 'new',
      }),
    ).toBe('new');
  });
});

describe('resolveAuthFieldsForType', () => {
  const basicOriginal = {
    authType: 'basic' as const,
    authUsername: 'svc-user',
    authHeaderName: '',
    authSecret: '********',
  };

  test('restores the credentials when returning to the original auth type', () => {
    // Regression (Codex PR review): toggling the auth type away and back to basic must not drop the
    // stored username/secret and then silently send authUsername:''.
    expect(resolveAuthFieldsForType('basic', basicOriginal)).toEqual({
      authUsername: 'svc-user',
      authHeaderName: '',
      secretStored: true,
    });
  });

  test('restores the api_key header when returning to the original api_key type', () => {
    expect(
      resolveAuthFieldsForType('api_key', {
        authType: 'api_key',
        authUsername: '',
        authHeaderName: 'X-API-Key',
        authSecret: '********',
      }),
    ).toEqual({ authUsername: '', authHeaderName: 'X-API-Key', secretStored: true });
  });

  test('clears credentials when switching to a different scheme', () => {
    expect(resolveAuthFieldsForType('bearer', basicOriginal)).toEqual({
      authUsername: '',
      authHeaderName: '',
      secretStored: false,
    });
  });

  test('clears credentials when creating (no original)', () => {
    expect(resolveAuthFieldsForType('basic', null)).toEqual({
      authUsername: '',
      authHeaderName: '',
      secretStored: false,
    });
  });

  test('never marks none as having a stored secret', () => {
    expect(
      resolveAuthFieldsForType('none', {
        authType: 'none',
        authUsername: '',
        authHeaderName: '',
        authSecret: '',
      }),
    ).toEqual({ authUsername: '', authHeaderName: '', secretStored: false });
  });
});
