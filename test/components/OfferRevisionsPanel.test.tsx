import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { ClientOffer, OfferRevision, RevisionRow, RevisionTitleUpdate } from '../../types';
import { clearSpyStateAfterAll } from '../helpers/mockCleanup.ts';
import { render } from '../helpers/render';

const t = (key: string) => key;
const i18n = { language: 'it', changeLanguage: () => {} };
mock.module('react-i18next', () => ({
  useTranslation: () => ({ t, i18n }),
  Trans: ({ children }: { children: ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const listRevisionsMock = mock<(id: string) => Promise<RevisionRow[]>>(() => Promise.resolve([]));
const getRevisionMock = mock<(id: string, revisionId: string) => Promise<OfferRevision>>(() =>
  Promise.reject(new Error('not configured')),
);
const updateRevisionTitleMock = mock<
  (id: string, revisionId: string, title: string | null) => Promise<RevisionTitleUpdate>
>(() => Promise.reject(new Error('not configured')));
const restoreRevisionMock = mock<(id: string, revisionId: string) => Promise<ClientOffer>>(() =>
  Promise.reject(new Error('not configured')),
);

const realDate = await import('../../utils/date');
mock.module('../../utils/date', () => ({
  ...realDate,
  formatInsertDateTime: (timestamp: number) => `formatted-${timestamp}`,
}));

mock.module('../../components/shared/DeleteConfirmModal', () => ({
  default: ({
    isOpen,
    onConfirm,
    onClose,
    restoreLabel,
    zIndex,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onClose: () => void;
    restoreLabel?: string;
    zIndex?: number;
  }) =>
    isOpen ? (
      <>
        <button type="button" onClick={onClose}>
          cancel-restore
        </button>
        <button
          type="button"
          data-testid="confirm-restore"
          data-z-index={zIndex}
          onClick={onConfirm}
        >
          {restoreLabel ?? 'buttons.yesDelete'}
        </button>
      </>
    ) : null,
}));

clearSpyStateAfterAll();

const { OfferRevisionsPanel } = await import('../../components/sales/OfferRevisionsPanel');
const { getHistoryPreviewIds } = await import('../../utils/historyPreview');

const REVISION_ROW: RevisionRow = {
  id: 'or-2',
  revisionNumber: 2,
  revisionCode: 'REV2',
  title: 'Q3 renewal',
  createdByUserId: 'u-1',
  createdByUserName: 'Ada Lovelace',
  createdAt: 1_700_000_000_000,
};

const OLDER_REVISION_ROW: RevisionRow = {
  id: 'or-1',
  revisionNumber: 1,
  revisionCode: 'REV1',
  title: null,
  createdByUserId: 'u-0',
  createdByUserName: 'Grace Hopper',
  createdAt: 1_600_000_000_000,
};

const FULL_REVISION: OfferRevision = {
  ...REVISION_ROW,
  snapshot: {
    schemaVersion: 1,
    offer: {
      id: 'OFF_26_001',
      linkedQuoteId: 'PRE_26_001',
      clientId: 'client-1',
      clientName: 'Acme',
      paymentTerms: 'immediate',
      discount: 0,
      discountType: 'percentage',
      status: 'sent',
      deliveryDate: null,
      expirationDate: '2026-12-31',
      createdAt: 1,
      updatedAt: 2,
    },
    items: [],
  },
};

const RESTORED_OFFER: ClientOffer = {
  ...FULL_REVISION.snapshot.offer,
  revisionNumber: 2,
  revisionCode: 'REV2',
  status: 'draft',
  items: [],
};

const baseProps = {
  offerId: 'OFF_26_001',
  selectedRevisionId: null,
  onPreview: () => {},
  onClearPreview: () => {},
  onRestored: () => {},
  canEditTitle: true,
  revisionApi: {
    listRevisions: (id: string) => listRevisionsMock(id),
    getRevision: (id: string, revisionId: string) => getRevisionMock(id, revisionId),
    updateRevisionTitle: (id: string, revisionId: string, title: string | null) =>
      updateRevisionTitleMock(id, revisionId, title),
    restoreRevision: (id: string, revisionId: string) => restoreRevisionMock(id, revisionId),
  },
};

beforeEach(() => {
  listRevisionsMock.mockReset();
  getRevisionMock.mockReset();
  updateRevisionTitleMock.mockReset();
  restoreRevisionMock.mockReset();
  listRevisionsMock.mockImplementation(() => Promise.resolve([REVISION_ROW, OLDER_REVISION_ROW]));
});

describe('<OfferRevisionsPanel />', () => {
  test('assigns an active preview to exactly one history section', () => {
    expect(getHistoryPreviewIds({ id: 'or-2', revisionCode: 'REV2' })).toEqual({
      revisionId: 'or-2',
      versionId: null,
    });
    expect(getHistoryPreviewIds({ id: 'ov-4' })).toEqual({
      revisionId: null,
      versionId: 'ov-4',
    });
    expect(getHistoryPreviewIds(null)).toEqual({ revisionId: null, versionId: null });
  });

  test('shows immutable code, date and author and loads the selected snapshot', async () => {
    getRevisionMock.mockImplementation(() => Promise.resolve(FULL_REVISION));
    const onPreview = mock(() => {});
    render(<OfferRevisionsPanel {...baseProps} onPreview={onPreview} />);

    await waitFor(() => expect(screen.getByText('REV2')).toBeInTheDocument());
    expect(screen.getByText('REV1')).toBeInTheDocument();
    expect(screen.getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect(screen.getByText('formatted-1700000000000')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'REV1' }));
    await waitFor(() => expect(getRevisionMock).toHaveBeenCalledWith('OFF_26_001', 'or-1'));
    expect(onPreview).toHaveBeenCalledWith(FULL_REVISION);
  });

  test('opens the latest sent revision separately from the current offer', async () => {
    getRevisionMock.mockResolvedValue(FULL_REVISION);
    const onPreview = mock(() => {});
    render(<OfferRevisionsPanel {...baseProps} onPreview={onPreview} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'REV2' }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith(FULL_REVISION));
    expect(getRevisionMock).toHaveBeenCalledWith('OFF_26_001', 'or-2');
  });

  test('shows the revision title instead of the generic snapshot label and searches it', async () => {
    render(<OfferRevisionsPanel {...baseProps} />);

    await waitFor(() => expect(screen.getByText(/Q3 renewal/)).toBeInTheDocument());
    expect(screen.getAllByText(/clientOffers\.revisionHistory\.snapshot/)).toHaveLength(1);

    fireEvent.click(screen.getByTestId('version-history-search-toggle'));
    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'clientOffers.revisionHistory.searchAriaLabel',
      }),
      { target: { value: 'renewal' } },
    );

    expect(screen.getByText('REV2')).toBeInTheDocument();
    expect(screen.queryByText('REV1')).not.toBeInTheDocument();
  });

  test('hides title editing when the user lacks update permission', async () => {
    render(<OfferRevisionsPanel {...baseProps} canEditTitle={false} />);

    await waitFor(() => expect(screen.getByText(/Q3 renewal/)).toBeInTheDocument());
    expect(
      screen.queryByRole('button', {
        name: 'revisionTitleDialog.editAction: REV2',
      }),
    ).not.toBeInTheDocument();
    expect(updateRevisionTitleMock).not.toHaveBeenCalled();
  });

  test('edits a revision title from the pencil action and refreshes the searchable row', async () => {
    updateRevisionTitleMock.mockImplementation(() =>
      Promise.resolve({ id: 'or-2', title: 'Final Q3 proposal' }),
    );
    render(<OfferRevisionsPanel {...baseProps} />);

    await waitFor(() => expect(screen.getByText(/Q3 renewal/)).toBeInTheDocument());
    fireEvent.click(
      screen.getByRole('button', {
        name: 'revisionTitleDialog.editAction: REV2',
      }),
    );
    const input = screen.getByRole('textbox', {
      name: 'revisionTitleDialog.fieldLabel',
    });
    expect(input).toHaveValue('Q3 renewal');
    fireEvent.change(input, { target: { value: 'Final Q3 proposal' } });
    fireEvent.click(screen.getByRole('button', { name: 'revisionTitleDialog.confirm' }));

    await waitFor(() =>
      expect(updateRevisionTitleMock).toHaveBeenCalledWith(
        'OFF_26_001',
        'or-2',
        'Final Q3 proposal',
      ),
    );
    expect(await screen.findByText(/Final Q3 proposal/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('clears a revision title to restore the generic snapshot label', async () => {
    updateRevisionTitleMock.mockImplementation(() => Promise.resolve({ id: 'or-2', title: null }));
    render(<OfferRevisionsPanel {...baseProps} />);

    await waitFor(() => expect(screen.getByText(/Q3 renewal/)).toBeInTheDocument());
    fireEvent.click(
      screen.getByRole('button', {
        name: 'revisionTitleDialog.editAction: REV2',
      }),
    );
    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'revisionTitleDialog.fieldLabel',
      }),
      { target: { value: '   ' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'revisionTitleDialog.confirm' }));

    await waitFor(() =>
      expect(updateRevisionTitleMock).toHaveBeenCalledWith('OFF_26_001', 'or-2', null),
    );
    expect(await screen.findAllByText(/clientOffers\.revisionHistory\.snapshot/)).toHaveLength(2);
  });

  test('only previews the latest choice when responses arrive out of order', async () => {
    const slow = Promise.withResolvers<OfferRevision>();
    getRevisionMock.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(FULL_REVISION);
    const onPreview = mock(() => {});
    render(<OfferRevisionsPanel {...baseProps} onPreview={onPreview} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'REV1' }));
    fireEvent.click(screen.getByRole('radio', { name: 'REV2' }));
    await waitFor(() => expect(onPreview).toHaveBeenCalledWith(FULL_REVISION));
    await act(async () => slow.resolve({ ...FULL_REVISION, ...OLDER_REVISION_ROW }));
    expect(onPreview).toHaveBeenCalledTimes(1);
  });

  test('opening confirmation invalidates pending previews even after cancellation', async () => {
    const pending = Promise.withResolvers<OfferRevision>();
    getRevisionMock.mockReturnValueOnce(pending.promise);
    const onPreview = mock(() => {});
    render(<OfferRevisionsPanel {...baseProps} selectedRevisionId="or-2" onPreview={onPreview} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'REV1' }));
    expect(getRevisionMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('clientOffers.revisionHistory.restoreButton'));
    fireEvent.click(screen.getByText('cancel-restore'));
    await act(async () => pending.resolve({ ...FULL_REVISION, ...OLDER_REVISION_ROW }));
    expect(onPreview).not.toHaveBeenCalled();
    expect(restoreRevisionMock).not.toHaveBeenCalled();
  });

  test('confirmation retains its revision and original offer version across rerenders', async () => {
    const restoreRevision = mock(async () => RESTORED_OFFER);
    const props = { ...baseProps, revisionApi: { ...baseProps.revisionApi, restoreRevision } };
    const view = render(
      <OfferRevisionsPanel {...props} selectedRevisionId="or-2" expectedUpdatedAt={2} />,
    );
    await screen.findByRole('radio', { name: 'REV2' });
    fireEvent.click(screen.getByText('clientOffers.revisionHistory.restoreButton'));
    view.rerender(
      <OfferRevisionsPanel {...props} selectedRevisionId="or-1" expectedUpdatedAt={3} />,
    );
    fireEvent.click(screen.getByTestId('confirm-restore'));
    await waitFor(() => expect(listRevisionsMock).toHaveBeenCalledTimes(2));
    expect(restoreRevision).toHaveBeenCalledWith(
      'OFF_26_001',
      'or-2',
      expect.objectContaining({ expectedUpdatedAt: 2 }),
    );
  });

  test('returning to current suppresses a late preview error', async () => {
    const pending = Promise.withResolvers<OfferRevision>();
    getRevisionMock.mockReturnValueOnce(pending.promise);
    const onClearPreview = mock(() => {});
    render(
      <OfferRevisionsPanel
        {...baseProps}
        selectedRevisionId="or-2"
        onClearPreview={onClearPreview}
      />,
    );
    fireEvent.click(await screen.findByRole('radio', { name: 'REV1' }));
    fireEvent.click(screen.getByText('clientOffers.revisionHistory.backToCurrent'));
    await act(async () => pending.reject(new Error('late')));
    expect(onClearPreview).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('clientOffers.revisionHistory.loadFailed')).toBeNull();
  });

  test('a completed restore cannot replace a different offer after navigation', async () => {
    const pending = Promise.withResolvers<ClientOffer>();
    restoreRevisionMock.mockReturnValueOnce(pending.promise);
    const onRestored = mock(() => {});
    const view = render(
      <OfferRevisionsPanel {...baseProps} selectedRevisionId="or-2" onRestored={onRestored} />,
    );
    fireEvent.click(await screen.findByText('clientOffers.revisionHistory.restoreButton'));
    fireEvent.click(screen.getByTestId('confirm-restore'));
    fireEvent.click(screen.getByTestId('confirm-restore'));
    expect(restoreRevisionMock).toHaveBeenCalledTimes(1);
    view.rerender(
      <OfferRevisionsPanel {...baseProps} offerId="OFF_26_002" onRestored={onRestored} />,
    );
    await act(async () => pending.resolve(RESTORED_OFFER));
    expect(onRestored).not.toHaveBeenCalled();
    expect(listRevisionsMock).toHaveBeenCalledTimes(2);
  });

  test('opening full history supersedes the pending revision preview', async () => {
    const pending = Promise.withResolvers<OfferRevision>();
    getRevisionMock.mockReturnValueOnce(pending.promise);
    const onPreview = mock(() => {});
    const onClick = mock(() => {});
    render(
      <OfferRevisionsPanel
        {...baseProps}
        onPreview={onPreview}
        secondaryAction={{ label: 'History', onClick }}
      />,
    );
    fireEvent.click(await screen.findByRole('radio', { name: 'REV1' }));
    fireEvent.click(screen.getByText('History'));
    await act(async () => pending.resolve({ ...FULL_REVISION, ...OLDER_REVISION_ROW }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onPreview).not.toHaveBeenCalled();
  });

  test('retrying the same confirmation reuses its key after an uncertain result', async () => {
    const restoreRevision = mock(
      async (_id: string, _revisionId: string, _intent?: { key: string }) => RESTORED_OFFER,
    );
    restoreRevision.mockRejectedValueOnce(new Error('response lost'));
    const onRestored = mock(() => {});
    render(
      <OfferRevisionsPanel
        {...baseProps}
        selectedRevisionId="or-2"
        onRestored={onRestored}
        revisionApi={{ ...baseProps.revisionApi, restoreRevision }}
      />,
    );
    fireEvent.click(await screen.findByText('clientOffers.revisionHistory.restoreButton'));
    fireEvent.click(screen.getByTestId('confirm-restore'));
    await screen.findByText('response lost');
    expect(onRestored).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-restore'));
    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
    expect(restoreRevision.mock.calls[0][2]?.key).toBeTruthy();
    expect(restoreRevision.mock.calls[1]).toEqual(restoreRevision.mock.calls[0]);
  });

  test('restores the selected revision after confirmation and reloads the rail', async () => {
    restoreRevisionMock.mockImplementation(() => Promise.resolve(RESTORED_OFFER));
    const onRestored = mock(() => {});
    render(
      <OfferRevisionsPanel {...baseProps} selectedRevisionId="or-2" onRestored={onRestored} />,
    );

    await waitFor(() =>
      expect(screen.getByText('clientOffers.revisionHistory.restoreButton')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText('clientOffers.revisionHistory.restoreButton'));
    fireEvent.click(await screen.findByText('cancel-restore'));
    expect(screen.queryByTestId('confirm-restore')).not.toBeInTheDocument();
    expect(restoreRevisionMock).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('clientOffers.revisionHistory.restoreButton'));
    const confirmButton = await screen.findByTestId('confirm-restore');
    expect(confirmButton).toHaveTextContent('clientOffers.revisionHistory.restoreButton');
    expect(confirmButton).toHaveAttribute('data-z-index', '70');
    fireEvent.click(confirmButton);

    await waitFor(() => expect(restoreRevisionMock).toHaveBeenCalledWith('OFF_26_001', 'or-2'));
    expect(onRestored).toHaveBeenCalledWith(RESTORED_OFFER);
    await waitFor(() => expect(listRevisionsMock).toHaveBeenCalledTimes(2));
  });
});
