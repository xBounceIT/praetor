import { ChevronDown, FileSpreadsheet, Rows3 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import HeaderAddButton from '@/components/shared/HeaderAddButton';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { parseSupplierDetails, supplierDetailFields } from '../../server/utils/supplierDetails';
import type {
  BulkSupplierCreateInput,
  BulkSupplierCreateResponse,
  Supplier,
  SupplierContact,
} from '../../types';
import { formatInsertDate } from '../../utils/date';
import { formatDecimal } from '../../utils/numbers';
import { hasPermission, hasScopedActionPermission } from '../../utils/permissions';
import { toastError } from '../../utils/toast';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import Modal from '../shared/Modal';
import {
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '../shared/ModalLayout';
import { optionalTextColumn } from '../shared/optionalTextColumn';
import StandardTable, { type Column } from '../shared/StandardTable';
import StatusBadge from '../shared/StatusBadge';
import { TableActionTooltip } from '../shared/TableActionTooltip';
import {
  SupplierBulkCreateDialog,
  SupplierWorkbookImportDialog,
} from './SupplierBulkCreateDialogs';
import SupplierContactsSection, { type SupplierContactRow } from './SupplierContactsSection';

export interface SuppliersViewProps {
  suppliers: Supplier[];
  loadSentTotals: (signal: AbortSignal) => Promise<{ supplierId: string; total: number }[]>;
  currency: string;
  onAddSupplier: (supplierData: Partial<Supplier>) => Promise<Supplier>;
  onAddSuppliersBulk: (suppliers: BulkSupplierCreateInput[]) => Promise<BulkSupplierCreateResponse>;
  onUpdateSupplier: (id: string, updates: Partial<Supplier>) => Promise<Supplier>;
  onDeleteSupplier: (id: string) => Promise<void>;
  permissions: string[];
}

const EMPTY_CONTACT: SupplierContact = {
  fullName: '',
  role: '',
  email: '',
  phone: '',
};

const normalizeContact = (contact?: SupplierContact | null): SupplierContact => ({
  fullName: contact?.fullName?.trim() || '',
  role: contact?.role?.trim() || '',
  email: contact?.email?.trim() || '',
  phone: contact?.phone?.trim() || '',
});

const normalizeContacts = (contacts?: SupplierContact[]) =>
  (contacts ?? []).map((contact) => normalizeContact(contact));

const buildLegacyPrimaryContact = (
  supplier: Pick<Supplier, 'contactName' | 'email' | 'phone'>,
): SupplierContact | null => {
  const fullName = supplier.contactName?.trim() || '';
  if (!fullName) return null;
  return {
    fullName,
    role: '',
    email: supplier.email?.trim() || '',
    phone: supplier.phone?.trim() || '',
  };
};

const hydrateContactsForEdit = (
  supplier: Pick<Supplier, 'contactName' | 'email' | 'phone'>,
  contacts: SupplierContact[],
): SupplierContact[] => {
  const legacyPrimary = buildLegacyPrimaryContact(supplier);
  if (!legacyPrimary) return contacts;
  if (contacts.length === 0) return [legacyPrimary];
  const [firstContact, ...otherContacts] = contacts;
  if (!firstContact) return [legacyPrimary];
  return [
    {
      ...firstContact,
      fullName: firstContact.fullName || legacyPrimary.fullName,
      email: firstContact.email || legacyPrimary.email,
      phone: firstContact.phone || legacyPrimary.phone,
    },
    ...otherContacts,
  ];
};

const createEmptySupplierForm = (): Partial<Supplier> => ({
  name: '',
  supplierCode: '',
  contacts: [],
  pec: '',
  iban: '',
  website: '',
  address: '',
  vatNumber: '',
  taxCode: '',
  paymentTerms: '',
  notes: '',
});

const createSupplierForm = (supplier: Supplier): Partial<Supplier> => ({
  name: supplier.name || '',
  supplierCode: supplier.supplierCode || '',
  contacts: hydrateContactsForEdit(supplier, normalizeContacts(supplier.contacts)),
  pec: supplier.pec || '',
  iban: supplier.iban || '',
  website: supplier.website || '',
  address: supplier.address || '',
  vatNumber: supplier.vatNumber || '',
  taxCode: supplier.taxCode || '',
  paymentTerms: supplier.paymentTerms || '',
  notes: supplier.notes || '',
});

type SuppliersViewState = {
  isModalOpen: boolean;
  editingSupplier: Supplier | null;
  contactsExpanded: boolean;
  contactDraft: SupplierContact | null;
  editingContactIndex: number | null;
  contactDraftError: string | null;
  isDeleteConfirmOpen: boolean;
  isBulkCreateModalOpen: boolean;
  isWorkbookImportModalOpen: boolean;
  supplierToDelete: Supplier | null;
  errors: Record<string, string>;
  formData: Partial<Supplier>;
};

type SuppliersViewAction =
  | { type: 'openAdd' }
  | { type: 'openEdit'; supplier: Supplier }
  | { type: 'closeModal' }
  | { type: 'patchForm'; patch: Partial<Supplier> }
  | { type: 'toggleContactsExpanded' }
  | { type: 'addContact' }
  | { type: 'editContact'; contact: SupplierContact; index: number }
  | { type: 'patchContactDraft'; field: keyof SupplierContact; value: string }
  | { type: 'cancelContactDraft' }
  | { type: 'setContactDraftError'; error: string | null }
  | { type: 'setContacts'; contacts: SupplierContact[]; editingIndex?: number }
  | { type: 'restoreContactDraft'; original: SuppliersViewState; submitted: SuppliersViewState }
  | { type: 'removeContact'; index: number }
  | { type: 'clearError'; field: string }
  | { type: 'setErrors'; errors: Record<string, string> }
  | {
      type: 'submitSuccess';
      saved: Supplier;
      submitted: SuppliersViewState;
      expected?: Record<string, unknown>;
    }
  | { type: 'confirmDelete'; supplier: Supplier }
  | { type: 'deleteSuccess' }
  | { type: 'setBulkCreateModalOpen'; value: boolean }
  | { type: 'setWorkbookImportModalOpen'; value: boolean };

const createSuppliersViewState = (): SuppliersViewState => ({
  isModalOpen: false,
  editingSupplier: null,
  contactsExpanded: false,
  contactDraft: null,
  editingContactIndex: null,
  contactDraftError: null,
  isDeleteConfirmOpen: false,
  isBulkCreateModalOpen: false,
  isWorkbookImportModalOpen: false,
  supplierToDelete: null,
  errors: {},
  formData: createEmptySupplierForm(),
});

const suppliersViewReducer = (
  state: SuppliersViewState,
  action: SuppliersViewAction,
): SuppliersViewState => {
  switch (action.type) {
    case 'openAdd':
      return {
        ...state,
        isModalOpen: true,
        editingSupplier: null,
        contactsExpanded: false,
        contactDraft: null,
        editingContactIndex: null,
        contactDraftError: null,
        errors: {},
        formData: createEmptySupplierForm(),
      };
    case 'openEdit': {
      const formData = createSupplierForm(action.supplier);
      return {
        ...state,
        isModalOpen: true,
        editingSupplier: action.supplier,
        contactsExpanded: normalizeContacts(formData.contacts).length > 1,
        contactDraft: null,
        editingContactIndex: null,
        contactDraftError: null,
        errors: {},
        formData,
      };
    }
    case 'closeModal':
      return {
        ...state,
        isModalOpen: false,
        contactsExpanded: false,
        contactDraft: null,
        editingContactIndex: null,
        contactDraftError: null,
        errors: {},
      };
    case 'patchForm':
      return { ...state, formData: { ...state.formData, ...action.patch } };
    case 'toggleContactsExpanded':
      return { ...state, contactsExpanded: !state.contactsExpanded };
    case 'addContact':
      return {
        ...state,
        contactDraft: { ...EMPTY_CONTACT },
        editingContactIndex: null,
        contactDraftError: null,
        contactsExpanded: true,
      };
    case 'editContact':
      return {
        ...state,
        contactDraft: { ...action.contact },
        editingContactIndex: action.index,
        contactDraftError: null,
        contactsExpanded: true,
      };
    case 'patchContactDraft':
      return {
        ...state,
        contactDraft: {
          ...(state.contactDraft ?? { ...EMPTY_CONTACT }),
          [action.field]: action.value,
        },
      };
    case 'cancelContactDraft':
      return {
        ...state,
        contactDraft: null,
        editingContactIndex: null,
        contactDraftError: null,
      };
    case 'setContactDraftError':
      return { ...state, contactDraftError: action.error };
    case 'setContacts':
      return {
        ...state,
        formData: { ...state.formData, contacts: action.contacts },
        editingContactIndex: action.editingIndex ?? state.editingContactIndex,
      };
    case 'restoreContactDraft':
      // Only undo the staging if the user is still editing that draft.
      if (
        !state.contactDraft ||
        state.editingContactIndex !== action.submitted.editingContactIndex ||
        state.formData.contacts !== action.submitted.formData.contacts
      )
        return state;
      return {
        ...state,
        formData: { ...state.formData, contacts: action.original.formData.contacts },
        editingContactIndex: action.original.editingContactIndex,
      };
    case 'removeContact': {
      const next = {
        ...state,
        formData: {
          ...state.formData,
          contacts: normalizeContacts(state.formData.contacts).filter(
            (_, index) => index !== action.index,
          ),
        },
      };
      if (next.editingContactIndex === action.index) {
        next.contactDraft = null;
        next.editingContactIndex = null;
        next.contactDraftError = null;
      } else if (next.editingContactIndex !== null && next.editingContactIndex > action.index) {
        next.editingContactIndex -= 1;
      }
      return next;
    }
    case 'clearError':
      if (!state.errors[action.field]) return state;
      return { ...state, errors: { ...state.errors, [action.field]: '' } };
    case 'setErrors':
      return { ...state, errors: action.errors };
    case 'submitSuccess': {
      const { submitted, saved, expected } = action;
      const changed = (Object.keys(state.formData) as (keyof Supplier)[]).filter(
        (field) => state.formData[field] !== submitted.formData[field],
      );
      const draftChanged =
        state.contactDraft !== null && state.contactDraft !== submitted.contactDraft;
      if (!changed.length && !draftChanged) return { ...state, isModalOpen: false };

      // Keep edits made after submit. For fields first edited while waiting,
      // compare against what the user saw, even if the response has newer data.
      if (
        draftChanged &&
        expected &&
        !Object.hasOwn(expected, 'contacts') &&
        !changed.includes('contacts')
      ) {
        changed.push('contacts');
      }
      const preserve = changed.filter((field) => expected && !Object.hasOwn(expected, field));
      if (preserve.includes('contacts')) preserve.push('contactName', 'email', 'phone');
      return {
        ...state,
        editingSupplier: {
          ...saved,
          ...Object.fromEntries(
            preserve.map((field) => [field, submitted.editingSupplier?.[field]]),
          ),
        },
        formData: {
          ...createSupplierForm(saved),
          ...Object.fromEntries(changed.map((field) => [field, state.formData[field]])),
        },
        contactDraft: draftChanged ? state.contactDraft : null,
        editingContactIndex: draftChanged ? state.editingContactIndex : null,
        errors: {},
      };
    }
    case 'confirmDelete':
      return { ...state, supplierToDelete: action.supplier, isDeleteConfirmOpen: true };
    case 'deleteSuccess':
      return { ...state, isDeleteConfirmOpen: false, supplierToDelete: null };
    case 'setBulkCreateModalOpen':
      return { ...state, isBulkCreateModalOpen: action.value };
    case 'setWorkbookImportModalOpen':
      return { ...state, isWorkbookImportModalOpen: action.value };
    default:
      return state;
  }
};

type SupplierFormModalProps = {
  modalState: Pick<
    SuppliersViewState,
    | 'isModalOpen'
    | 'editingSupplier'
    | 'errors'
    | 'formData'
    | 'contactsExpanded'
    | 'contactDraft'
    | 'editingContactIndex'
    | 'contactDraftError'
  >;
  canSubmit: boolean;
  saving: boolean;
  onSubmit: (event: React.FormEvent) => void;
  onClose: () => void;
  dispatch: React.Dispatch<SuppliersViewAction>;
};

type SupplierIdentitySectionProps = {
  formData: Partial<Supplier>;
  errors: Record<string, string>;
  dispatch: React.Dispatch<SuppliersViewAction>;
};

const SupplierIdentitySection: React.FC<SupplierIdentitySectionProps> = ({
  formData,
  errors,
  dispatch,
}) => {
  const { t } = useTranslation(['crm', 'common']);

  return (
    <div className="space-y-4">
      <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
        <span className="size-1.5 rounded-full bg-primary"></span>
        {t('crm:suppliers.identifyingData')}
      </h4>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field data-invalid={Boolean(errors.supplierCode)}>
          <FieldLabel htmlFor="supplier-code" required>
            {t('crm:suppliers.code')}
          </FieldLabel>
          <Input
            id="supplier-code"
            type="text"
            value={formData.supplierCode}
            onChange={(event) => {
              dispatch({ type: 'patchForm', patch: { supplierCode: event.target.value } });
              dispatch({ type: 'clearError', field: 'supplierCode' });
            }}
            placeholder={t('crm:suppliers.codePlaceholder')}
            aria-invalid={Boolean(errors.supplierCode)}
          />
          <FieldError className="text-xs">{errors.supplierCode}</FieldError>
        </Field>
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor="supplier-name" required>
            {t('crm:suppliers.name')}
          </FieldLabel>
          <Input
            id="supplier-name"
            type="text"
            value={formData.name}
            onChange={(event) => {
              dispatch({ type: 'patchForm', patch: { name: event.target.value } });
              dispatch({ type: 'clearError', field: 'name' });
            }}
            placeholder={t('crm:suppliers.namePlaceholder')}
            aria-invalid={Boolean(errors.name)}
          />
          <FieldError className="text-xs">{errors.name}</FieldError>
        </Field>
      </div>
    </div>
  );
};

const SupplierFormModal: React.FC<SupplierFormModalProps> = ({
  modalState,
  canSubmit,
  saving,
  onSubmit,
  onClose,
  dispatch,
}) => {
  const { t } = useTranslation(['crm', 'common']);
  const {
    isModalOpen,
    editingSupplier,
    errors,
    formData,
    contactsExpanded,
    contactDraft,
    editingContactIndex,
    contactDraftError,
  } = modalState;

  const updateContactDraft = useCallback(
    (field: keyof SupplierContact, value: string) => {
      dispatch({ type: 'patchContactDraft', field, value });
      if (contactDraftError) dispatch({ type: 'setContactDraftError', error: null });
    },
    [contactDraftError, dispatch],
  );

  const saveContactDraft = useCallback(() => {
    if (!contactDraft) return;
    const normalizedDraft = normalizeContact(contactDraft);
    if (!normalizedDraft.fullName) {
      dispatch({
        type: 'setContactDraftError',
        error: t('common:validation.required'),
      });
      return;
    }

    const contacts = normalizeContacts(formData.contacts);
    const nextContacts =
      editingContactIndex === null
        ? [...contacts, normalizedDraft]
        : contacts.map((contact, index) =>
            index === editingContactIndex ? normalizedDraft : contact,
          );
    dispatch({ type: 'setContacts', contacts: nextContacts });
    dispatch({ type: 'cancelContactDraft' });
  }, [contactDraft, dispatch, editingContactIndex, formData.contacts, t]);

  const editContact = useCallback(
    (index: number) => {
      const contact = normalizeContacts(formData.contacts)[index];
      if (contact) dispatch({ type: 'editContact', contact, index });
    },
    [dispatch, formData.contacts],
  );

  const removeContact = useCallback(
    (index: number) => dispatch({ type: 'removeContact', index }),
    [dispatch],
  );

  const contactRows = normalizeContacts(formData.contacts).map((contact, contactIndex) => ({
    ...contact,
    contactIndex,
  }));

  const contactColumns = useMemo<Column<SupplierContactRow>[]>(
    () => [
      {
        header: t('crm:suppliers.fullName'),
        accessorKey: 'fullName',
        disableFiltering: true,
        cell: ({ row }) => (
          <span className="font-semibold text-foreground">{row.fullName || '-'}</span>
        ),
      },
      {
        header: t('crm:suppliers.role'),
        accessorKey: 'role',
        disableFiltering: true,
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.role || '-'}</span>,
      },
      {
        header: t('crm:suppliers.email'),
        accessorKey: 'email',
        disableFiltering: true,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">{row.email || '-'}</span>
        ),
      },
      {
        header: t('crm:suppliers.phone'),
        accessorKey: 'phone',
        disableFiltering: true,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">{row.phone || '-'}</span>
        ),
      },
      {
        header: t('common:labels.actions'),
        id: 'actions',
        disableSorting: true,
        disableFiltering: true,
        sticky: 'right',
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(event) => {
                    event.stopPropagation();
                    editContact(row.contactIndex);
                  }}
                  aria-label={t('common:buttons.edit')}
                  className="text-muted-foreground hover:text-primary"
                >
                  <i className="fa-solid fa-pen" aria-hidden="true"></i>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('common:buttons.edit')}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={(event) => {
                    event.stopPropagation();
                    removeContact(row.contactIndex);
                  }}
                  aria-label={t('common:buttons.delete')}
                  className="text-destructive hover:text-destructive"
                >
                  <i className="fa-solid fa-trash" aria-hidden="true"></i>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('common:buttons.delete')}</TooltipContent>
            </Tooltip>
          </div>
        ),
      },
    ],
    [editContact, removeContact, t],
  );

  return (
    <Modal isOpen={isModalOpen} onClose={onClose}>
      <ModalContent size="2xl" className="max-h-[90vh]">
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <ModalHeader>
            <ModalTitle className="gap-3">
              <span className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <i
                  className={`fa-solid ${editingSupplier ? 'fa-pen-to-square' : 'fa-plus'}`}
                  aria-hidden="true"
                ></i>
              </span>
              {editingSupplier ? t('crm:suppliers.editSupplier') : t('crm:suppliers.addSupplier')}
            </ModalTitle>
            <ModalCloseButton onClick={onClose} />
          </ModalHeader>

          <ModalBody className="flex-1 space-y-8">
            <SupplierIdentitySection formData={formData} errors={errors} dispatch={dispatch} />

            <SupplierContactsSection
              address={formData.address}
              contactsExpanded={contactsExpanded}
              contactDraft={contactDraft}
              editingContactIndex={editingContactIndex}
              contactDraftError={contactDraftError}
              contactRows={contactRows}
              contactColumns={contactColumns}
              onAddressChange={(address) => dispatch({ type: 'patchForm', patch: { address } })}
              onToggleContacts={() => dispatch({ type: 'toggleContactsExpanded' })}
              onAddContact={() => dispatch({ type: 'addContact' })}
              onUpdateContactDraft={updateContactDraft}
              onCancelContactDraft={() => dispatch({ type: 'cancelContactDraft' })}
              onSaveContactDraft={saveContactDraft}
            />

            <div className="space-y-4">
              <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
                <span className="size-1.5 rounded-full bg-primary"></span>
                {t('crm:suppliers.adminFiscal')}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {supplierDetailFields.map((field) => (
                  <Field
                    key={field}
                    className={field === 'website' ? 'md:col-span-2' : undefined}
                    data-invalid={Boolean(errors[field])}
                  >
                    <FieldLabel htmlFor={`supplier-${field}`}>
                      {t(`crm:suppliers.${field}`)}
                    </FieldLabel>
                    <Input
                      id={`supplier-${field}`}
                      type={field === 'pec' ? 'email' : field === 'website' ? 'url' : 'text'}
                      value={formData[field]}
                      aria-invalid={Boolean(errors[field])}
                      onChange={(e) => {
                        dispatch({ type: 'patchForm', patch: { [field]: e.target.value } });
                        dispatch({ type: 'clearError', field });
                      }}
                    />
                    <FieldError className="text-xs">{errors[field]}</FieldError>
                  </Field>
                ))}
                <Field data-invalid={Boolean(errors.vatNumber)}>
                  <FieldLabel htmlFor="supplier-vat-number" required={!editingSupplier}>
                    {t('crm:suppliers.vatNumber')}
                  </FieldLabel>
                  <Input
                    id="supplier-vat-number"
                    type="text"
                    value={formData.vatNumber}
                    onChange={(e) => {
                      dispatch({ type: 'patchForm', patch: { vatNumber: e.target.value } });
                      dispatch({ type: 'clearError', field: 'vatNumber' });
                    }}
                    placeholder={t('crm:suppliers.vatPlaceholder')}
                    aria-invalid={Boolean(errors.vatNumber)}
                  />
                  <FieldError className="text-xs">{errors.vatNumber}</FieldError>
                </Field>
                <Field>
                  <FieldLabel htmlFor="supplier-tax-code">{t('crm:suppliers.taxCode')}</FieldLabel>
                  <Input
                    id="supplier-tax-code"
                    type="text"
                    value={formData.taxCode}
                    onChange={(e) =>
                      dispatch({ type: 'patchForm', patch: { taxCode: e.target.value } })
                    }
                    placeholder={t('crm:suppliers.taxCodePlaceholder')}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="supplier-payment-terms">
                    {t('crm:suppliers.paymentTerms')}
                  </FieldLabel>
                  <Input
                    id="supplier-payment-terms"
                    type="text"
                    value={formData.paymentTerms}
                    onChange={(e) =>
                      dispatch({ type: 'patchForm', patch: { paymentTerms: e.target.value } })
                    }
                    placeholder={t('crm:suppliers.paymentTermsPlaceholder')}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="supplier-notes">{t('crm:suppliers.notes')}</FieldLabel>
                  <Input
                    id="supplier-notes"
                    type="text"
                    value={formData.notes}
                    onChange={(e) =>
                      dispatch({ type: 'patchForm', patch: { notes: e.target.value } })
                    }
                    placeholder={t('crm:suppliers.notesPlaceholder')}
                  />
                </Field>
              </div>
            </div>

            {errors.general && (
              <div className="flex items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-destructive">
                <i className="fa-solid fa-circle-exclamation text-lg" aria-hidden="true"></i>
                <p className="text-sm font-bold">{errors.general}</p>
              </div>
            )}
          </ModalBody>

          <ModalFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:buttons.cancel')}
            </Button>
            <Button type="submit" disabled={!canSubmit || saving}>
              {saving
                ? t('common:buttons.saving')
                : editingSupplier
                  ? t('common:buttons.update')
                  : t('common:buttons.save')}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
};

type SupplierRow = Supplier & { totalOrders?: number };
type SuppliersTableProps = {
  suppliers: SupplierRow[];
  currency: string;
  canViewSupplierDetails: boolean;
  canUpdateSuppliers: boolean;
  canDeleteSuppliers: boolean;
  onEditSupplier: (supplier: Supplier) => void;
  onConfirmDelete: (supplier: Supplier) => void;
  onStatusUpdate: (id: string, updates: Partial<Supplier>) => Promise<void>;
};

const SuppliersTable: React.FC<SuppliersTableProps> = ({
  suppliers,
  currency,
  canViewSupplierDetails,
  canUpdateSuppliers,
  canDeleteSuppliers,
  onEditSupplier,
  onConfirmDelete,
  onStatusUpdate,
}) => {
  const { t, i18n } = useTranslation(['crm', 'common']);
  const columns = useMemo<Column<SupplierRow>[]>(
    () => [
      {
        header: t('crm:suppliers.tableHeaders.name'),
        accessorKey: 'name',
        cell: ({ row }) => (
          <span
            className={`font-semibold whitespace-nowrap ${row.isDisabled ? 'line-through text-zinc-400' : 'text-zinc-800'}`}
          >
            {row.name}
          </span>
        ),
      },
      {
        header: t('crm:suppliers.tableHeaders.code'),
        accessorKey: 'supplierCode',
        cell: ({ row }) =>
          row.supplierCode ? (
            <span className="text-[10px] font-black bg-zinc-100 text-zinc-500 px-2 py-0.5 rounded uppercase">
              {row.supplierCode}
            </span>
          ) : null,
      },
      {
        header: t('crm:suppliers.tableHeaders.insertDate'),
        id: 'createdAt',
        accessorFn: (row) => row.createdAt ?? 0,
        cell: ({ row }) =>
          row.createdAt ? (
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {formatInsertDate(row.createdAt, i18n.language)}
            </span>
          ) : (
            <span className="text-xs text-zinc-400">-</span>
          ),
        filterFormat: (value) => {
          const timestamp = typeof value === 'number' ? value : Number(value);
          return Number.isFinite(timestamp) && timestamp > 0
            ? formatInsertDate(timestamp, i18n.language)
            : '-';
        },
      },
      {
        header: t('crm:suppliers.tableHeaders.contactName'),
        accessorKey: 'contactName',
        cell: ({ row }) => <span className="text-xs text-zinc-600">{row.contactName || '-'}</span>,
      },
      {
        header: t('crm:suppliers.tableHeaders.email'),
        accessorKey: 'email',
        cell: ({ row }) => <span className="text-xs text-zinc-600">{row.email || '-'}</span>,
      },
      {
        header: t('crm:suppliers.tableHeaders.phone'),
        accessorKey: 'phone',
        cell: ({ row }) => <span className="text-xs text-zinc-600">{row.phone || '-'}</span>,
      },
      {
        header: t('crm:suppliers.tableHeaders.vat'),
        accessorKey: 'vatNumber',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-zinc-400">{row.vatNumber || '-'}</span>
        ),
      },
      {
        header: t('crm:suppliers.tableHeaders.taxCode'),
        accessorKey: 'taxCode',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-zinc-400">{row.taxCode || '-'}</span>
        ),
      },
      ...(canViewSupplierDetails
        ? [
            ...supplierDetailFields.map((field) => ({
              ...optionalTextColumn<Supplier>(t(`crm:suppliers.${field}`), field),
              minWidth: 250,
            })),
            optionalTextColumn<Supplier>(t('crm:suppliers.address'), 'address'),
            optionalTextColumn<Supplier>(t('crm:suppliers.paymentTerms'), 'paymentTerms'),
            optionalTextColumn<Supplier>(t('crm:suppliers.notes'), 'notes'),
          ]
        : []),
      {
        header: t('crm:suppliers.tableHeaders.totalOrders'),
        id: 'totalOrders',
        accessorKey: 'totalOrders',
        align: 'right',
        cell: (info) => {
          if (typeof info.value !== 'number') return '—';
          const totalValue = info.value;
          return (
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                totalValue > 0 ? 'text-emerald-700' : 'text-zinc-400'
              }`}
            >
              {formatDecimal(totalValue)} {currency}
            </span>
          );
        },
        filterFormat: (value: unknown) => formatDecimal(value as number),
      },
      {
        header: t('crm:suppliers.tableHeaders.status'),
        id: 'status',
        accessorFn: (row) =>
          row.isDisabled ? t('common:common.disabled') : t('common:common.active'),
        cell: ({ row }) => (
          <StatusBadge
            type={row.isDisabled ? 'disabled' : 'active'}
            label={row.isDisabled ? t('common:common.disabled') : t('common:common.active')}
          />
        ),
      },
      {
        header: t('common:labels.actions'),
        id: 'actions',
        align: 'right',
        disableSorting: true,
        disableFiltering: true,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!canUpdateSuppliers) return;
                      void onStatusUpdate(row.id, { isDisabled: !row.isDisabled });
                    }}
                    disabled={!canUpdateSuppliers}
                    aria-label={
                      row.isDisabled ? t('common:buttons.enable') : t('crm:suppliers.disable')
                    }
                    className={`p-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      row.isDisabled
                        ? 'text-praetor hover:bg-zinc-100'
                        : 'text-amber-700 hover:text-amber-600 hover:bg-amber-50'
                    }`}
                  >
                    <i className={`fa-solid ${row.isDisabled ? 'fa-rotate-left' : 'fa-ban'}`}></i>
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {row.isDisabled ? t('common:buttons.enable') : t('crm:suppliers.disable')}
              </TooltipContent>
            </Tooltip>
            {canDeleteSuppliers && (
              <TableActionTooltip label={t('common:buttons.delete')}>
                {() => (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onConfirmDelete(row);
                    }}
                    aria-label={t('common:buttons.delete')}
                    className="p-2 text-red-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <i className="fa-solid fa-trash-can"></i>
                  </button>
                )}
              </TableActionTooltip>
            )}
          </div>
        ),
      },
    ],
    [
      t,
      canViewSupplierDetails,
      canUpdateSuppliers,
      canDeleteSuppliers,
      onStatusUpdate,
      onConfirmDelete,
      currency,
      i18n.language,
    ],
  );

  return (
    <StandardTable<SupplierRow>
      title={t('crm:suppliers.suppliersDirectory')}
      viewKey="suppliers.directory"
      data={suppliers}
      columns={columns}
      defaultRowsPerPage={10}
      onRowClick={canUpdateSuppliers ? onEditSupplier : undefined}
      rowClassName={(row) => (row.isDisabled ? 'opacity-70 grayscale hover:grayscale-0' : '')}
    />
  );
};

const SuppliersView: React.FC<SuppliersViewProps> = ({
  suppliers,
  loadSentTotals,
  currency,
  onAddSupplier,
  onAddSuppliersBulk,
  onUpdateSupplier,
  onDeleteSupplier,
  permissions,
}) => {
  const { t } = useTranslation(['crm', 'common']);
  const canViewOrders = hasPermission(permissions, 'accounting.supplier_orders.view');
  const [totals, setTotals] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!canViewOrders) {
      setTotals(null);
      return;
    }
    const controller = new AbortController();
    void loadSentTotals(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted)
          setTotals(new Map(rows.map((row) => [row.supplierId, row.total])));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setTotals(null);
        toastError(t('common:messages.errorOccurred'));
      });
    return () => controller.abort();
  }, [canViewOrders, loadSentTotals, t]);
  const rows = useMemo(
    () =>
      canViewOrders && totals
        ? suppliers.map((supplier) => ({ ...supplier, totalOrders: totals.get(supplier.id) ?? 0 }))
        : suppliers,
    [suppliers, canViewOrders, totals],
  );
  const canCreateSuppliers = hasScopedActionPermission(permissions, 'crm.suppliers', 'create');
  const canUpdateSuppliers = hasPermission(permissions, 'crm.suppliers_all.update');
  const canDeleteSuppliers = hasPermission(permissions, 'crm.suppliers_all.delete');
  const [state, dispatch] = useReducer(suppliersViewReducer, undefined, createSuppliersViewState);
  const {
    isModalOpen,
    editingSupplier,
    contactsExpanded,
    contactDraft,
    editingContactIndex,
    contactDraftError,
    isDeleteConfirmOpen,
    isBulkCreateModalOpen,
    isWorkbookImportModalOpen,
    supplierToDelete,
    errors,
    formData,
  } = state;

  const pendingSave = useRef<SuppliersViewState | null>(null);
  const [saving, setSaving] = useState(false);

  const closeModal = () => {
    pendingSave.current = null;
    setSaving(false);
    dispatch({ type: 'closeModal' });
  };

  const openAddModal = () => {
    if (!canCreateSuppliers) return;
    dispatch({ type: 'openAdd' });
  };

  const openEditModal = (supplier: Supplier) => {
    if (!canUpdateSuppliers) return;
    dispatch({ type: 'openEdit', supplier });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (pendingSave.current) return;
    if (editingSupplier && !canUpdateSuppliers) return;
    if (!editingSupplier && !canCreateSuppliers) return;

    const normalizedDraft = contactDraft ? normalizeContact(contactDraft) : null;
    const hasDraftValues = normalizedDraft
      ? Boolean(
          normalizedDraft.fullName ||
          normalizedDraft.role ||
          normalizedDraft.email ||
          normalizedDraft.phone,
        )
      : false;
    let contactsForSubmit = normalizeContacts(formData.contacts);

    if (normalizedDraft && (editingContactIndex !== null || hasDraftValues)) {
      if (!normalizedDraft.fullName) {
        dispatch({
          type: 'setContactDraftError',
          error: t('common:validation.required'),
        });
        return;
      }
      contactsForSubmit =
        editingContactIndex === null
          ? [...contactsForSubmit, normalizedDraft]
          : contactsForSubmit.map((contact, index) =>
              index === editingContactIndex ? normalizedDraft : contact,
            );
    }

    const normalizedContacts = contactsForSubmit.filter((contact) => contact.fullName.length > 0);
    // Validation
    const trimmedName = formData.name?.trim() || '';
    const trimmedSupplierCode = formData.supplierCode?.trim() || '';
    const trimmedVatNumber = formData.vatNumber?.trim() || '';
    const newErrors: Record<string, string> = {};

    if (!trimmedName) {
      newErrors.name = t('common:validation.nameRequired');
    }
    const original = editingSupplier
      ? createSupplierForm(editingSupplier)
      : createEmptySupplierForm();
    if (!editingSupplier || formData.supplierCode !== original.supplierCode) {
      if (!trimmedSupplierCode) {
        newErrors.supplierCode = t('crm:suppliers.codeRequired');
      } else if (!/^[a-zA-Z0-9_-]+$/.test(trimmedSupplierCode)) {
        newErrors.supplierCode = t('crm:suppliers.codeInvalid');
      } else {
        const isDuplicate = suppliers.some(
          (s) =>
            (s.supplierCode || '').toLowerCase() === trimmedSupplierCode.toLowerCase() &&
            (!editingSupplier || s.id !== editingSupplier.id),
        );
        if (isDuplicate) {
          newErrors.supplierCode = t('crm:suppliers.codeUnique');
        }
      }
    }

    if (!editingSupplier && !trimmedVatNumber) {
      newErrors.vatNumber = t('crm:suppliers.vatRequired');
    }

    const details = parseSupplierDetails(formData);
    for (const field of details.invalid) newErrors[field] = t(`crm:suppliers.${field}Invalid`);

    if (Object.keys(newErrors).length > 0) {
      dispatch({ type: 'setErrors', errors: newErrors });
      return;
    }

    const payload: Partial<Supplier> & { expected?: Record<string, unknown> } = {
      ...formData,
      name: trimmedName,
      supplierCode: trimmedSupplierCode,
      vatNumber: trimmedVatNumber,
    };
    delete payload.contacts;
    if (JSON.stringify(normalizedContacts) !== JSON.stringify(original.contacts)) {
      const primaryContact = normalizedContacts[0];
      payload.contacts = normalizedContacts;
      payload.contactName = primaryContact?.fullName || '';
      payload.email = primaryContact?.email || '';
      payload.phone = primaryContact?.phone || '';
    }

    if (editingSupplier) {
      for (const field of Object.keys(original) as (keyof Supplier)[]) {
        if (field !== 'contacts' && formData[field] === original[field]) delete payload[field];
      }
      for (const field of supplierDetailFields) {
        if ((editingSupplier[field] ?? null) === details.values[field]) delete payload[field];
      }
      const fields = Object.keys(payload) as (keyof Supplier)[];
      if (!fields.length) {
        closeModal();
        return;
      }
      payload.expected = Object.fromEntries(
        fields.map((field) => [
          field,
          editingSupplier[field] ?? (field === 'contacts' ? [] : null),
        ]),
      );
    }
    // Apply the submitted draft to the working list before the user can
    // switch contacts. Further typing edits the same row, even on an insert.
    let submitted = state;
    if (normalizedDraft?.fullName && payload.contacts) {
      const stage = {
        type: 'setContacts' as const,
        contacts: normalizedContacts,
        editingIndex: editingContactIndex ?? normalizedContacts.length - 1,
      };
      submitted = suppliersViewReducer(state, stage);
      dispatch(stage);
    }
    pendingSave.current = submitted;
    setSaving(true);
    try {
      const saved = editingSupplier
        ? await onUpdateSupplier(editingSupplier.id, payload)
        : await onAddSupplier(payload);
      if (pendingSave.current !== submitted) return;
      dispatch({ type: 'submitSuccess', saved, submitted, expected: payload.expected });
    } catch (err) {
      if (pendingSave.current !== submitted) return;
      if (submitted !== state)
        dispatch({ type: 'restoreContactDraft', original: state, submitted });
      const message =
        (err as { errorCode?: string }).errorCode === 'supplier_fields_changed'
          ? t('crm:suppliers.staleEdit')
          : (err as Error).message;
      const fallback = t('crm:suppliers.failedToSave');
      if (message.toLowerCase().includes('supplier code')) {
        dispatch({
          type: 'setErrors',
          errors: { ...newErrors, supplierCode: t('crm:suppliers.codeUnique') },
        });
      } else {
        dispatch({
          type: 'setErrors',
          errors: { ...newErrors, general: message || fallback },
        });
      }
      toastError(message || fallback);
    } finally {
      if (pendingSave.current === submitted) {
        pendingSave.current = null;
        setSaving(false);
      }
    }
  };

  const confirmDelete = useCallback((supplier: Supplier) => {
    dispatch({ type: 'confirmDelete', supplier });
  }, []);

  const handleDelete = async () => {
    if (!supplierToDelete) return;
    try {
      await onDeleteSupplier(supplierToDelete.id);
      dispatch({ type: 'deleteSuccess' });
    } catch (err) {
      toastError((err as Error).message || t('crm:suppliers.failedToDelete'));
    }
  };

  const handleStatusUpdate = useCallback(
    async (id: string, updates: Partial<Supplier>) => {
      try {
        await onUpdateSupplier(id, updates);
      } catch (err) {
        toastError((err as Error).message || t('crm:suppliers.failedToUpdateStatus'));
      }
    },
    [onUpdateSupplier, t],
  );

  const canSubmit = editingSupplier ? canUpdateSuppliers : canCreateSuppliers;

  return (
    <div className="space-y-8">
      <SupplierFormModal
        modalState={{
          isModalOpen,
          editingSupplier,
          errors,
          formData,
          contactsExpanded,
          contactDraft,
          editingContactIndex,
          contactDraftError,
        }}
        canSubmit={canSubmit}
        saving={saving}
        onSubmit={handleSubmit}
        onClose={closeModal}
        dispatch={dispatch}
      />

      {isBulkCreateModalOpen && (
        <SupplierBulkCreateDialog
          onCreateBulk={onAddSuppliersBulk}
          onClose={() => dispatch({ type: 'setBulkCreateModalOpen', value: false })}
        />
      )}
      {isWorkbookImportModalOpen && (
        <SupplierWorkbookImportDialog
          onCreateBulk={onAddSuppliersBulk}
          onClose={() => dispatch({ type: 'setWorkbookImportModalOpen', value: false })}
        />
      )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={isDeleteConfirmOpen}
        onClose={() => dispatch({ type: 'deleteSuccess' })}
        onConfirm={handleDelete}
        title={t('crm:suppliers.deleteSupplier')}
        description={`${t('common:messages.deleteConfirmNamed', {
          name: supplierToDelete?.name,
        })}${t('crm:suppliers.deleteConfirm')}`}
      />

      <PageHeader
        title={t('crm:suppliers.title')}
        primaryAction={
          canCreateSuppliers && (
            <ButtonGroup>
              <HeaderAddButton onClick={openAddModal}>
                {t('crm:suppliers.addSupplier')}
              </HeaderAddButton>
              {hasPermission(permissions, 'crm.suppliers.import') && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon"
                      aria-label={t('crm:suppliers.bulk.addOptions')}
                      className="h-auto rounded-lg px-3 py-2.5"
                    >
                      <ChevronDown aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-64">
                    <DropdownMenuItem
                      onSelect={() => dispatch({ type: 'setBulkCreateModalOpen', value: true })}
                    >
                      <Rows3 aria-hidden="true" />
                      {t('crm:suppliers.bulk.addMultiple')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => dispatch({ type: 'setWorkbookImportModalOpen', value: true })}
                    >
                      <FileSpreadsheet aria-hidden="true" />
                      {t('crm:suppliers.bulk.importExcel')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </ButtonGroup>
          )
        }
      />

      <SuppliersTable
        suppliers={rows}
        currency={currency}
        canViewSupplierDetails={hasPermission(permissions, 'crm.suppliers_all.view')}
        canUpdateSuppliers={canUpdateSuppliers}
        canDeleteSuppliers={canDeleteSuppliers}
        onEditSupplier={openEditModal}
        onConfirmDelete={confirmDelete}
        onStatusUpdate={handleStatusUpdate}
      />
    </div>
  );
};

export default SuppliersView;
