import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { ClientsOrder, OrderVersion, OrderVersionRow } from '../../types';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { render } from '../helpers/render';

// Stable `t` and `i18n` references so components that put `t` in useCallback dep arrays
// (e.g. OrderVersionsPanel.reload) don't infinite-loop in tests. The shared installI18nMock
// helper creates a fresh `t` per useTranslation call, which is fine for components that
// use t inline but breaks ones that depend on its identity.
const t = (key: string) => key;
const i18n = { language: 'en', changeLanguage: () => {} };
mock.module('react-i18next', () => ({
  useTranslation: () => ({ t, i18n }),
  Trans: ({ children }: { children: ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const listVersionsMock = mock<(id: string) => Promise<OrderVersionRow[]>>(() =>
  Promise.resolve([]),
);
const getVersionMock = mock<(id: string, versionId: string) => Promise<OrderVersion>>(() =>
  Promise.reject(new Error('not configured')),
);
const restoreVersionMock = mock<(id: string, versionId: string) => Promise<ClientsOrder>>(() =>
  Promise.reject(new Error('not configured')),
);

mock.module('../../services/api/clientsOrders', () => ({
  clientsOrdersApi: {
    listVersions: (id: string) => listVersionsMock(id),
    getVersion: (id: string, vid: string) => getVersionMock(id, vid),
    restoreVersion: (id: string, vid: string) => restoreVersionMock(id, vid),
  },
}));

// Stable rendering for createdAt; the panel passes (timestamp, language). Spread the real
// module so unrelated date helpers stay available if the panel grows new imports.
const realDate = await import('../../utils/date');
mock.module('../../utils/date', () => ({
  ...realDate,
  formatInsertDateTime: (ts: number) => `formatted-${ts}`,
}));

// DeleteConfirmModal uses createPortal under the hood (via shared/Modal). Portal targets in
// happy-dom + React 19 don't reliably surface in screen queries, so swap in a flat
// passthrough that renders the confirm/cancel buttons inline when isOpen.
mock.module('../../components/shared/DeleteConfirmModal', () => ({
  default: ({
    isOpen,
    onConfirm,
    restoreLabel,
    onClose,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    restoreLabel?: string;
    onClose: () => void;
  }) =>
    isOpen ? (
      <div data-testid="confirm-modal">
        <button type="button" onClick={onClose}>
          confirm-cancel
        </button>
        <button type="button" onClick={onConfirm}>
          {restoreLabel ?? 'buttons.yesDelete'}
        </button>
      </div>
    ) : null,
}));

clearSpyStateAfterAll();

const OrderVersionsPanel = (await import('../../components/accounting/OrderVersionsPanel')).default;

const VERSION_ROW_UPDATE = {
  id: 'orv-1',
  orderId: 'co-1',
  reason: 'update' as const,
  createdByUserId: 'u-1',
  createdAt: 1_700_000_000_000,
};

const VERSION_ROW_RESTORE = {
  id: 'orv-2',
  orderId: 'co-1',
  reason: 'restore' as const,
  createdByUserId: 'u-1',
  createdAt: 1_700_000_001_000,
};

const FULL_VERSION = {
  ...VERSION_ROW_UPDATE,
  snapshot: {
    schemaVersion: 1 as const,
    order: {
      id: 'co-1',
      clientId: 'c-1',
      clientName: 'Acme',
      paymentTerms: 'immediate' as const,
      discount: 0,
      discountType: 'percentage' as const,
      status: 'draft' as const,
      notes: undefined,
      createdAt: 0,
      updatedAt: 0,
    },
    items: [],
  },
};

const RESTORED_ORDER = {
  id: 'co-1',
  clientId: 'c-1',
  clientName: 'Acme',
  paymentTerms: 'immediate' as const,
  discount: 0,
  discountType: 'percentage' as const,
  status: 'draft' as const,
  notes: undefined,
  createdAt: 0,
  updatedAt: 1_700_000_002_000,
  items: [],
};

const baseProps = {
  orderId: 'co-1',
  selectedVersionId: null,
  onPreview: () => {},
  onClearPreview: () => {},
  onRestored: () => {},
};

beforeEach(() => {
  listVersionsMock.mockReset();
  getVersionMock.mockReset();
  restoreVersionMock.mockReset();
  listVersionsMock.mockImplementation(() => Promise.resolve([]));
});

afterEach(() => {
  // Modal's useEffect leaves body.style.overflow='hidden' when it mounts and only resets
  // it on unmount; testing-library's cleanup unmounts the panel which doesn't always run
  // the Modal's cleanup if the confirm modal was open. Reset it explicitly.
  document.body.style.overflow = '';
});

describe('<OrderVersionsPanel />', () => {
  test('renders empty-state copy when no versions exist', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([]));
    render(<OrderVersionsPanel {...baseProps} />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.empty')).toBeInTheDocument(),
    );
    expect(listVersionsMock).toHaveBeenCalledWith('co-1');
  });

  test('renders one row per version with reason badge for "Save" vs "Restored"', async () => {
    listVersionsMock.mockImplementation(() =>
      Promise.resolve([VERSION_ROW_RESTORE, VERSION_ROW_UPDATE]),
    );
    render(<OrderVersionsPanel {...baseProps} />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.reasonRestore')).toBeInTheDocument(),
    );
    expect(screen.getByText('clientsOrders.versionHistory.reasonUpdate')).toBeInTheDocument();
    expect(screen.getByText('formatted-1700000001000')).toBeInTheDocument();
    expect(screen.getByText('formatted-1700000000000')).toBeInTheDocument();
  });

  test('shows error when listVersions rejects', async () => {
    listVersionsMock.mockImplementation(() => Promise.reject(new Error('boom')));
    render(<OrderVersionsPanel {...baseProps} />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.loadFailed')).toBeInTheDocument(),
    );
  });

  test('the only saved snapshot is selectable separately from the live order', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    getVersionMock.mockImplementation(() => Promise.resolve(FULL_VERSION));
    const onPreview = mock(() => {});
    render(<OrderVersionsPanel {...baseProps} onPreview={onPreview} />);
    const snapshot = await screen.findByRole('radio', { name: 'formatted-1700000000000' });
    expect(snapshot).not.toBeChecked();
    expect(
      screen.getByRole('radio', { name: 'clientsOrders.versionHistory.currentBadge' }),
    ).toBeChecked();
    fireEvent.click(snapshot);
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith(FULL_VERSION));
  });

  test('clicking a historical row fetches the full version and calls onPreview', async () => {
    listVersionsMock.mockImplementation(() =>
      Promise.resolve([VERSION_ROW_RESTORE, VERSION_ROW_UPDATE]),
    );
    getVersionMock.mockImplementation(() => Promise.resolve(FULL_VERSION));
    const onPreview = mock(() => {});
    render(<OrderVersionsPanel {...baseProps} onPreview={onPreview} />);
    await waitFor(() => expect(screen.getByText('formatted-1700000000000')).toBeInTheDocument());

    fireEvent.click(screen.getByText('formatted-1700000000000'));
    await waitFor(() => expect(getVersionMock).toHaveBeenCalledWith('co-1', 'orv-1'));
    expect(onPreview).toHaveBeenCalledWith(FULL_VERSION);
  });

  test('a late response cannot reopen history after returning to the draft', async () => {
    listVersionsMock.mockResolvedValue([VERSION_ROW_RESTORE, VERSION_ROW_UPDATE]);
    let resolve!: (value: OrderVersion) => void;
    const pending = new Promise<OrderVersion>((done) => {
      resolve = done;
    });
    getVersionMock.mockReturnValue(pending);
    const onPreview = mock(() => {});
    const onClearPreview = mock(() => {});
    render(
      <OrderVersionsPanel
        {...baseProps}
        selectedVersionId="orv-2"
        onPreview={onPreview}
        onClearPreview={onClearPreview}
      />,
    );
    fireEvent.click(await screen.findByText('formatted-1700000000000'));
    expect(getVersionMock).toHaveBeenCalled();
    fireEvent.click(screen.getByText('clientsOrders.versionHistory.backToCurrent'));
    expect(onClearPreview).toHaveBeenCalled();
    resolve(FULL_VERSION);
    await pending;
    expect(onPreview).not.toHaveBeenCalled();
  });

  test('re-clicking the already-selected version is a no-op (no extra fetch)', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    render(<OrderVersionsPanel {...baseProps} selectedVersionId="orv-1" />);
    await waitFor(() => expect(screen.getByText('formatted-1700000000000')).toBeInTheDocument());
    fireEvent.click(screen.getByText('formatted-1700000000000'));
    expect(getVersionMock).not.toHaveBeenCalled();
  });

  test('"Back to current" button calls onClearPreview', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    const onClearPreview = mock(() => {});
    render(
      <OrderVersionsPanel
        {...baseProps}
        selectedVersionId="orv-1"
        onClearPreview={onClearPreview}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.backToCurrent')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText('clientsOrders.versionHistory.backToCurrent'));
    expect(onClearPreview).toHaveBeenCalled();
  });

  test('Restore button is disabled when `disabled` prop is true', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    render(<OrderVersionsPanel {...baseProps} selectedVersionId="orv-1" disabled />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.restoreButton')).toBeInTheDocument(),
    );
    const restoreBtn = screen
      .getByText('clientsOrders.versionHistory.restoreButton')
      .closest('button') as HTMLButtonElement;
    expect(restoreBtn.disabled).toBe(true);
  });

  test('Restore flow: confirm → restoreVersion called → onRestored called → list reloaded', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    restoreVersionMock.mockImplementation(() => Promise.resolve(RESTORED_ORDER));
    const onRestored = mock(() => {});
    render(<OrderVersionsPanel {...baseProps} selectedVersionId="orv-1" onRestored={onRestored} />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.restoreButton')).toBeInTheDocument(),
    );

    // Open confirm modal
    fireEvent.click(screen.getByText('clientsOrders.versionHistory.restoreButton'));
    const confirm = within(await screen.findByTestId('confirm-modal')).getByText(
      'clientsOrders.versionHistory.restoreButton',
    );

    // Confirm
    listVersionsMock.mockClear();
    fireEvent.click(confirm);

    await waitFor(() => expect(restoreVersionMock).toHaveBeenCalledWith('co-1', 'orv-1'));
    expect(onRestored).toHaveBeenCalledWith(RESTORED_ORDER);
    // After success, the panel reloads the list.
    await waitFor(() => expect(listVersionsMock).toHaveBeenCalled());
  });

  test('Restore error surfaces the server message verbatim', async () => {
    listVersionsMock.mockImplementation(() => Promise.resolve([VERSION_ROW_UPDATE]));
    restoreVersionMock.mockImplementation(() =>
      Promise.reject(new Error('Version restore is only available for draft orders')),
    );
    render(<OrderVersionsPanel {...baseProps} selectedVersionId="orv-1" />);
    await waitFor(() =>
      expect(screen.getByText('clientsOrders.versionHistory.restoreButton')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('clientsOrders.versionHistory.restoreButton'));
    const confirm = within(await screen.findByTestId('confirm-modal')).getByText(
      'clientsOrders.versionHistory.restoreButton',
    );
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(
        screen.getByText('Version restore is only available for draft orders'),
      ).toBeInTheDocument(),
    );
  });
});
