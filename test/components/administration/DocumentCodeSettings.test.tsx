import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DocumentCodeSettings from '../../../components/administration/DocumentCodeSettings';

const listMock = mock();
const updateMock = mock();
const revisionGetMock = mock();
const revisionUpdateMock = mock();

const t = (key: string, options?: Record<string, unknown>) => {
  if (typeof options?.defaultValue === 'string') return options.defaultValue;
  if (typeof options?.placeholder === 'string') return `${key} ${options.placeholder}`;
  return key;
};

mock.module('react-i18next', () => ({
  useTranslation: () => ({ t }),
}));

mock.module('../../../services/api', () => ({
  default: {
    documentCodeTemplates: {
      list: listMock,
      update: updateMock,
    },
    revisionCodeTemplate: {
      get: revisionGetMock,
      update: revisionUpdateMock,
    },
  },
}));

const TEMPLATES = [
  {
    moduleId: 'client_quote',
    label: 'Client quotes',
    prefix: 'PREV',
    template: '{PREFIX}_{YY}_{SEQ}',
    sequencePadding: 4,
    preview: 'PREV_26_0001',
  },
  {
    moduleId: 'client_invoice',
    label: 'Client invoices',
    prefix: 'INV',
    template: '{PREFIX}-{YYYY}-{SEQ}',
    sequencePadding: 4,
    preview: 'INV-2026-0001',
  },
];

describe('DocumentCodeSettings', () => {
  beforeEach(() => {
    listMock.mockReset();
    updateMock.mockReset();
    revisionGetMock.mockReset();
    revisionUpdateMock.mockReset();
    listMock.mockResolvedValue(TEMPLATES);
    revisionGetMock.mockResolvedValue({
      prefix: 'REV',
      template: '{PREFIX}{SEQ}',
      sequencePadding: 1,
      preview: 'REV1',
    });
    revisionUpdateMock.mockImplementation(async (template) => template);
    updateMock.mockImplementation(async (templates) =>
      templates.map((template: (typeof TEMPLATES)[number]) => ({
        ...template,
        label: template.moduleId === 'client_quote' ? 'Client quotes' : 'Client invoices',
        preview:
          template.moduleId === 'client_quote'
            ? `${template.prefix}_26_0001`
            : `${template.prefix}-2026-0001`,
      })),
    );
  });

  for (const [label, original, index] of [
    ['document', 'PREV', 0],
    ['revision', 'REV', 1],
  ] as const) {
    test(`keeps a newer ${label} draft and a concurrent padding change`, async () => {
      const request = Promise.withResolvers<unknown>();
      const save = index === 0 ? updateMock : revisionUpdateMock;
      save.mockReturnValueOnce(request.promise);
      render(<DocumentCodeSettings />);
      const input = await screen.findByDisplayValue(original);
      await screen.findByDisplayValue('REV');
      fireEvent.change(input, { target: { value: 'FIRST' } });
      fireEvent.click(screen.getAllByRole('button', { name: /saveConfiguration/ })[index]);
      fireEvent.change(input, { target: { value: 'SECOND' } });
      const result = { prefix: 'FIRST', sequencePadding: 6, preview: 'FIRST000001' };
      request.resolve(
        index === 0
          ? [{ ...TEMPLATES[0], ...result }, TEMPLATES[1]]
          : { ...result, template: '{PREFIX}{SEQ}' },
      );
      await screen.findByDisplayValue('6');
      expect(input).toHaveValue('SECOND');
      fireEvent.click(screen.getAllByRole('button', { name: /saveConfiguration/ })[index]);
      expect(save).toHaveBeenCalledTimes(2);
      const submitted = save.mock.calls[1][0];
      expect(index === 0 ? submitted[0] : submitted).toMatchObject({
        prefix: 'SECOND',
        sequencePadding: 6,
        expected: expect.objectContaining({ prefix: 'FIRST', sequencePadding: 6 }),
      });
    });

    test(`sends original ${label} fields for a stale tab and keeps the draft on conflict`, async () => {
      const save = index === 0 ? updateMock : revisionUpdateMock;
      save.mockRejectedValueOnce(new Error('Template changed'));
      render(<DocumentCodeSettings />);
      const input = await screen.findByDisplayValue(original);
      await screen.findByDisplayValue('REV');
      fireEvent.change(input, { target: { value: 'EDIT' } });
      fireEvent.click(screen.getAllByRole('button', { name: /saveConfiguration/ })[index]);
      await screen.findByText('Template changed');
      expect(input).toHaveValue('EDIT');
      const submitted = save.mock.calls[0][0];
      if (index === 0) expect(submitted).toHaveLength(1);
      expect(index === 0 ? submitted[0] : submitted).toMatchObject({
        prefix: 'EDIT',
        expected: expect.objectContaining({ prefix: original }),
      });
    });
  }
  test('shows validation, live preview, and saves normalized templates', async () => {
    render(<DocumentCodeSettings />);

    const prefixInput = await screen.findByDisplayValue('PREV');
    fireEvent.change(prefixInput, { target: { value: 'QTE' } });

    expect(screen.getByText('QTE_26_0001')).toBeInTheDocument();

    const templateInput = screen.getByDisplayValue('{PREFIX}_{YY}_{SEQ}');
    fireEvent.change(templateInput, { target: { value: '{PREFIX}_{BAD}_{SEQ}' } });

    expect(screen.getByText(/unknownPlaceholder/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /saveConfiguration/ })[0]).toBeDisabled();

    fireEvent.change(templateInput, { target: { value: '{PREFIX}/{YYYY}/{SEQ}' } });
    expect(screen.getByText(/templateTextPattern/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /saveConfiguration/ })[0]).toBeDisabled();

    fireEvent.change(templateInput, { target: { value: '{PREFIX}_{SEQ}' } });
    expect(screen.getByText(/yearRequired/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /saveConfiguration/ })[0]).toBeDisabled();

    fireEvent.change(templateInput, { target: { value: ' {PREFIX}_{YYYY}_{SEQ} ' } });
    fireEvent.click(screen.getAllByRole('button', { name: /saveConfiguration/ })[0]);

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(updateMock).toHaveBeenCalledWith(
      expect.arrayContaining([
        {
          moduleId: 'client_quote',
          prefix: 'QTE',
          expected: { prefix: 'PREV', template: '{PREFIX}_{YY}_{SEQ}', sequencePadding: 4 },
          template: '{PREFIX}_{YYYY}_{SEQ}',
          sequencePadding: 4,
        },
      ]),
    );
  });
});
