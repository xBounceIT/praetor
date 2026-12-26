import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  inventoryApi,
  placements,
  terms,
  type Asset,
  type AssetScope,
  type CatalogOption,
  type Subscription,
  type AssetDirectory,
  type InventoryPage,
} from '@/services/api/inventory';
import { RESALE_BILLING_FREQUENCIES } from '@/types';
import { getLocalDateString } from '@/utils/date';
import { saveError } from '@/utils/inventory';
import { toastSuccess } from '@/utils/toast';
import DateField from '../shared/DateField';
import SelectControl from '../shared/SelectControl';
import ValidatedNumberInput from '../shared/ValidatedNumberInput';
import { Button } from '../ui/button';
import { Field, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { Textarea } from '../ui/textarea';
import { InventoryDialog } from './InventoryDialogs';
import { useInventoryIntent } from './useInventoryIntent';

type Item = Asset | Subscription;
export default function InventoryEditor({
  initial,
  view,
  directory,
  currency,
  readOnly,
  close,
  refresh,
}: {
  initial: Item;
  view: InventoryPage;
  directory: AssetDirectory;
  currency: string;
  readOnly: boolean;
  close: () => void;
  refresh: () => void;
}) {
  const { t } = useTranslation('inventory');
  const [draft, setDraft] = useState(initial);
  const dateChosen = useRef(false);

  const [amount, setAmount] = useState(initial.amount?.toString() ?? '');
  const [error, setError] = useState('');
  const intent = useInventoryIntent();
  const [busy, setBusy] = useState(false);
  const register =
    'code' in draft ? (draft.placement === 'personal' ? 'personal' : 'internal') : null;
  const [destinationTypes, setDestinationTypes] = useState<CatalogOption[] | null>();
  const moving = register !== null && view !== 'inventory/' + register;
  useEffect(() => {
    if (!moving || !register || destinationTypes !== undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load(scope: AssetScope) {
      const types: CatalogOption[] = [];
      try {
        while (!signal.aborted) {
          const { items, total } = await inventoryApi.types(scope, 50, types.length, signal);
          if (signal.aborted) return;
          types.push(...items);
          if (!items.length || types.length >= total) {
            setDestinationTypes(types);
            return;
          }
        }
      } catch {
        if (!signal.aborted) setDestinationTypes(null);
      }
    }
    void load(register);
    return () => controller.abort();
  }, [moving, register, destinationTypes]);
  const disabled = readOnly || busy;
  const waitingForTypes = moving && !destinationTypes;
  const title =
    'code' in draft
      ? draft.id
        ? 'editAsset'
        : 'newAsset'
      : draft.id
        ? 'editSubscription'
        : 'newSubscription';
  const choices = (keys: readonly string[]) => keys.map((id) => ({ id, name: t(id) }));
  const select = (
    label: string,
    value: string,
    options: { id: string; name: string; disabled?: boolean }[],
    onChange: (value: string) => void,
    required = false,
    searchable = false,
  ) => (
    <SelectControl
      id={'edit-' + label}
      label={t(label)}
      options={options}
      value={value}
      required={required}
      searchable={searchable}
      placeholder={t('select')}
      onChange={(v) => onChange(String(v))}
      disabled={disabled}
    />
  );
  function updatePlacement(next: Asset) {
    if (dateChosen.current || !('code' in initial)) {
      setDraft(next);
      return;
    }
    // Transfers use the recipient ID. The server preserves its historical label.
    const unchanged =
      next.placement === initial.placement &&
      next.userId === initial.userId &&
      next.recipientId === initial.recipientId &&
      (next.placement !== 'internal' || (next.destination?.trim() || null) === initial.destination);
    setDraft({ ...next, effectiveOn: unchanged ? initial.effectiveOn : getLocalDateString() });
  }

  function input(
    key:
      | 'brand'
      | 'model'
      | 'serial'
      | 'equipment'
      | 'code'
      | 'product'
      | 'supplier'
      | 'invoiceNumber'
      | 'destination',
    value: string | null,
    required = false,
    maxLength = 255,
  ) {
    return (
      <Field>
        <FieldLabel htmlFor={'edit-' + key} required={required}>
          {t(key)}
        </FieldLabel>
        <Input
          id={'edit-' + key}
          value={value ?? ''}
          maxLength={maxLength}
          required={required}
          disabled={disabled}
          onChange={(e) => {
            const value = e.target.value;
            if (key === 'destination' && 'code' in draft)
              updatePlacement({ ...draft, destination: value });
            else setDraft({ ...draft, [key]: value });
          }}
        />
      </Field>
    );
  }
  function date(
    key: 'warrantyUntil' | 'effectiveOn' | 'purchasedOn' | 'expiresOn',
    value: string | null,
    required = false,
  ) {
    return (
      <Field>
        <FieldLabel htmlFor={'edit-' + key} required={required}>
          {t(key)}
        </FieldLabel>
        <DateField
          id={'edit-' + key}
          value={value}
          onChange={(v) => {
            if (key === 'effectiveOn') dateChosen.current = true;
            setDraft({ ...draft, [key]: v || null });
          }}
          required={required}
          aria-label={t(key)}
          disabled={disabled}
        />
      </Field>
    );
  }
  async function submit() {
    const value = amount === '' ? null : Number(amount);
    if (
      (value !== null &&
        (!Number.isFinite(value) ||
          value < 0 ||
          value >= 1e13 ||
          Number(value.toFixed(2)) !== value)) ||
      ('code' in draft
        ? !draft.code.trim() ||
          !draft.type ||
          !draft.effectiveOn ||
          (draft.placement === 'transferred' && !draft.recipientId)
        : !draft.product.trim() ||
          !draft.supplier.trim() ||
          (draft.type === 'term' && !draft.expiresOn) ||
          (draft.purchasedOn && draft.expiresOn && draft.purchasedOn > draft.expiresOn))
    ) {
      setError('invalid');
      return;
    }
    setBusy(true);
    try {
      const key = intent.key([draft, value]);
      let message = t('saved');
      if ('code' in draft) {
        await inventoryApi.saveAsset({ ...draft, amount: value }, key);
        const page = draft.placement === 'personal' ? 'personal' : 'internal';
        if (view !== 'inventory/' + page) message = t('moved', { view: t(page) });
      } else await inventoryApi.saveSubscription({ ...draft, amount: value }, key);
      toastSuccess(message);
      close();
      refresh();
    } catch (err) {
      setError(saveError(err));
      setBusy(false);
    }
  }
  const activeOptions = (kind: 'recipient' | 'type', current: string | null) =>
    (kind === 'type' && moving ? (destinationTypes ?? []) : directory.catalog)
      .filter(
        (o) =>
          o.kind === kind &&
          (kind !== 'type' || o.scope === register) &&
          (o.active || o.id === current),
      )
      .map((o) => {
        const name =
          kind === 'recipient' && 'code' in initial && initial.recipientId === o.id
            ? (initial.destination ?? o.name)
            : o.name;
        return {
          id: o.id,
          name: o.active ? name : name + ' · ' + t('inactiveOption'),
          disabled: !o.active,
        };
      });
  const grid = 'grid grid-cols-1 gap-4 sm:grid-cols-2';
  return (
    <InventoryDialog
      title={readOnly ? t('details') : t(title)}
      error={error}
      busy={busy}
      close={close}
      footer={
        <>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t(readOnly ? 'close' : 'cancel')}
          </Button>
          {!readOnly && (
            <Button type="submit" form="inventory-edit" disabled={busy || waitingForTypes}>
              {t('save')}
            </Button>
          )}
        </>
      }
    >
      <form
        id="inventory-edit"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && !waitingForTypes) void submit();
        }}
      >
        {'code' in draft ? (
          <>
            {moving &&
              !draft.type &&
              (destinationTypes === null ? (
                <div role="alert">
                  {t('loadError')}{' '}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDestinationTypes(undefined)}
                  >
                    {t('retry')}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t(destinationTypes ? 'chooseDestinationType' : 'common:states.loading')}
                </p>
              ))}
            <div className={grid}>
              {input('code', draft.code, true, 100)}
              {select(
                'type',
                draft.type,
                activeOptions('type', draft.type),
                (type) => setDraft({ ...draft, type }),
                true,
                true,
              )}
              {input('brand', draft.brand, false, 100)}
              {input('model', draft.model)}
              {input('serial', draft.serial)}
              {date('warrantyUntil', draft.warrantyUntil)}
            </div>
            <div className="space-y-3 border-y py-4">
              <h3 className="font-semibold text-sm">{t('access')}</h3>
              <div className={grid}>
                {select(
                  'placement',
                  draft.placement,
                  placements.map((id) => ({
                    id,
                    name: t(
                      id === 'personal'
                        ? 'personalUse'
                        : id === 'internal'
                          ? 'internalUse'
                          : 'transferred',
                    ),
                  })),
                  (v) => {
                    if (v !== draft.placement) {
                      const switchRegister =
                        (v === 'personal') !== (draft.placement === 'personal');
                      setError('');
                      updatePlacement({
                        ...draft,
                        placement: v as Asset['placement'],
                        type: switchRegister
                          ? moving && 'code' in initial
                            ? initial.type
                            : ''
                          : draft.type,
                        userId: null,
                        recipientId: null,
                        destination: null,
                      });
                    }
                  },
                  true,
                )}
                {draft.placement === 'personal' &&
                  select(
                    'assignee',
                    draft.userId ?? '',
                    [
                      { id: '', name: t('available') },
                      ...directory.people.map((p) => ({
                        id: p.id,
                        name: p.name,
                        disabled: !p.enabled,
                      })),
                    ],
                    (v) => updatePlacement({ ...draft, userId: v || null }),
                    false,
                    true,
                  )}
                {draft.placement === 'internal' && input('destination', draft.destination)}
                {draft.placement === 'transferred' &&
                  select(
                    'recipient',
                    draft.recipientId ?? '',
                    activeOptions('recipient', draft.recipientId),
                    (v) => updatePlacement({ ...draft, recipientId: v || null }),
                    true,
                    true,
                  )}
                {date('effectiveOn', draft.effectiveOn, true)}
                {input('equipment', draft.equipment, false, 2000)}
                {(['hasOsLicense', 'hasOfficeLicense'] as const).map((key) => (
                  <div key={key}>
                    {select(
                      key,
                      draft[key] === null ? 'unknown' : draft[key] ? 'yes' : 'no',
                      choices(['unknown', 'yes', 'no']),
                      (v) => setDraft({ ...draft, [key]: v === 'unknown' ? null : v === 'yes' }),
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className={grid}>
            {input('product', draft.product, true)}
            {input('supplier', draft.supplier, true)}
            {select(
              'type',
              draft.type,
              choices(terms),
              (v) =>
                setDraft({
                  ...draft,
                  type: v as Subscription['type'],
                  ...(v === 'perpetual'
                    ? { expiresOn: null, billingFrequency: 'one_time' as const }
                    : v === 'ongoing' && draft.billingFrequency === 'one_time'
                      ? { billingFrequency: 'monthly' as const }
                      : {}),
                }),
              true,
            )}
            {draft.type !== 'perpetual' &&
              select(
                'billingFrequency',
                draft.billingFrequency,
                choices(
                  RESALE_BILLING_FREQUENCIES.filter(
                    (f) => draft.type !== 'ongoing' || f !== 'one_time',
                  ),
                ),
                (v) =>
                  setDraft({ ...draft, billingFrequency: v as Subscription['billingFrequency'] }),
                true,
              )}
            {draft.type !== 'perpetual' &&
              date('expiresOn', draft.expiresOn, draft.type === 'term')}
            <Field className="flex-row items-center">
              <Switch
                id="edit-active"
                checked={draft.active}
                disabled={disabled}
                onCheckedChange={(active) => setDraft({ ...draft, active })}
              />
              <FieldLabel htmlFor="edit-active">{t('active')}</FieldLabel>
            </Field>
          </div>
        )}
        <div className={grid}>
          {'code' in draft && input('supplier', draft.supplier)}
          {date('purchasedOn', draft.purchasedOn)}
          {input('invoiceNumber', draft.invoiceNumber, false, 100)}
          <Field>
            <FieldLabel htmlFor="edit-amount">
              {t('amount')} ({currency})
            </FieldLabel>
            <ValidatedNumberInput
              id="edit-amount"
              value={amount}
              formatDecimals={2}
              onValueChange={setAmount}
              disabled={disabled}
              min={0}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="edit-notes">{t('notes')}</FieldLabel>
          <Textarea
            id="edit-notes"
            value={draft.notes ?? ''}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            maxLength={4000}
            disabled={disabled}
          />
          <span className="text-xs text-muted-foreground">{t('noKeys')}</span>
        </Field>
      </form>
    </InventoryDialog>
  );
}
