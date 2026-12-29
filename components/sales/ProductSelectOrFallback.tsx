import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAction } from '@/contexts/actionContext';
import type { Product } from '@/types';
import { formatInsertDate } from '@/utils/date';
import {
  calcProductSalePrice,
  catalogDisplayMargin,
  formatDecimal,
  formatMolPercentage,
} from '@/utils/numbers';
import SelectControl, { type Option } from '../shared/SelectControl';

type CatalogDetails = Pick<
  Product,
  | 'name'
  | 'productCode'
  | 'description'
  | 'type'
  | 'category'
  | 'subcategory'
  | 'costUnit'
  | 'isDisabled'
  | 'costo'
  | 'molPercentage'
  | 'createdAt'
  | 'supplierName'
>;

interface ProductSelectOrFallbackProps {
  item: {
    packageGroup?: { name: string } | null;
    productId?: string | null;
    productName?: string | null;
    supplierQuoteItemId?: string | null;
  };
  currency: string;
  catalog?: ReadonlyMap<string, CatalogDetails>;
  index: number;
  options: Option[];
  isProductMissing: boolean;
  isReadOnly: boolean;
  ariaLabel: string;
  placeholder: string;
  className?: string;
  buttonClassName?: string;
  onProductChange: (index: number, productId: string) => void;
}

const ProductDetails = ({ product, currency }: { product: CatalogDetails; currency: string }) => {
  const { t, i18n } = useTranslation();
  const canViewSuppliers = useAction('crm.suppliers_all.view');
  const price = calcProductSalePrice(product.costo, product.molPercentage);
  const money = (value: number) => `${formatDecimal(value)} ${currency}`;
  const unit =
    product.costUnit === 'hours'
      ? t('crm:internalListing.hour')
      : product.costUnit === 'days'
        ? t('crm:internalListing.days')
        : t('crm:internalListing.unit');
  const fields = [
    [t('crm:internalListing.productCode'), product.productCode],
    [t('crm:internalListing.type'), product.type.charAt(0).toUpperCase() + product.type.slice(1)],
    [t('crm:internalListing.category'), product.category],
    [t('crm:internalListing.subcategory'), product.subcategory],
    [t('crm:internalListing.measurement'), unit],
    [t('crm:internalListing.supplier'), canViewSuppliers ? product.supplierName : undefined],
    [t('crm:internalListing.insertDate'), formatInsertDate(product.createdAt, i18n.language)],
    [t('crm:internalListing.cost'), money(product.costo)],
    [t('crm:internalListing.mol'), formatMolPercentage(product.molPercentage)],
    [t('crm:internalListing.salePrice'), money(price)],
    [t('crm:internalListing.margin'), money(catalogDisplayMargin(price, product.costo))],
  ];
  return (
    <>
      <p className="text-xs font-medium text-muted-foreground">
        {t('sales:productTooltip.catalog')} ·{' '}
        {product.isDisabled ? t('crm:internalListing.disabled') : t('crm:internalListing.active')}
      </p>
      <p className="font-semibold">{product.name}</p>
      <dl className="my-3 grid grid-cols-2 gap-x-5 gap-y-1.5 border-y py-2 text-xs">
        {fields.map(
          ([label, value]) =>
            value && (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ),
        )}
      </dl>
      {product.description && <p className="whitespace-pre-wrap">{product.description}</p>}
    </>
  );
};

const ProductSelectOrFallback = ({
  item,
  catalog: products,
  currency,
  index,
  options,
  isProductMissing,
  isReadOnly,
  ariaLabel,
  placeholder,
  className,
  buttonClassName,
  onProductChange,
}: ProductSelectOrFallbackProps) => {
  const { t } = useTranslation();
  const content = useRef<HTMLDivElement>(null);
  const catalog = useAction('catalog.internal_listing.view') ? products : undefined;
  const product = item.productId ? catalog?.get(item.productId) : undefined;
  const disabled = isReadOnly || Boolean(item.supplierQuoteItemId);
  const focusWrapper = disabled && !isProductMissing;
  const available = catalog
    ? product && !product.isDisabled
    : options.some((option) => option.id === item.productId);
  const storedProductName =
    item.packageGroup || !available ? item.productName || undefined : undefined;
  const hasDetails = Boolean(item.productName || product);
  const buttonTrigger = !disabled && !isProductMissing;
  const control = isProductMissing ? (
    <Input
      type="text"
      readOnly
      value={item.productName || ''}
      aria-label={ariaLabel}
      className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground"
    />
  ) : (
    <SelectControl
      options={options}
      value={item.productId || ''}
      displayValue={storedProductName}
      displayValueIsPlaceholder={Boolean(storedProductName) && !item.packageGroup}
      onChange={(val) => onProductChange(index, val as string)}
      placeholder={placeholder}
      searchable
      hideTriggerTooltip={hasDetails}
      asTooltipTrigger={hasDetails && buttonTrigger}
      disabled={disabled}
      buttonClassName={buttonClassName}
    />
  );
  if (!hasDetails) return <div className={className}>{control}</div>;
  const field = (
    <div
      className={className}
      role={focusWrapper ? 'group' : undefined}
      aria-label={focusWrapper ? item.productName || product?.name : undefined}
      tabIndex={focusWrapper ? 0 : undefined}
      onKeyDown={(event) => {
        const panel = content.current;
        if (
          !panel ||
          panel.scrollHeight <= panel.clientHeight ||
          !['PageUp', 'PageDown'].includes(event.key)
        )
          return;
        event.preventDefault();
        panel.scrollTop += (event.key === 'PageDown' ? 1 : -1) * panel.clientHeight;
      }}
    >
      {control}
    </div>
  );
  return (
    <TooltipProvider>
      <Tooltip>
        {buttonTrigger ? field : <TooltipTrigger asChild>{field}</TooltipTrigger>}
        <TooltipContent
          side="right"
          sideOffset={5}
          collisionPadding={12}
          className="w-[28rem] max-w-[var(--radix-tooltip-content-available-width)] border bg-popover p-0 [&_svg]:bg-popover [&_svg]:fill-popover text-left text-sm text-wrap text-popover-foreground shadow-lg [overflow-wrap:anywhere]"
        >
          <div
            ref={content}
            // Keep native wheel scrolling in this portal before the modal lock handles it on document.
            onWheel={(event) => event.stopPropagation()}
            className="max-h-[min(32rem,var(--radix-tooltip-content-available-height))] overflow-y-auto overscroll-contain p-4"
          >
            {item.productName && item.productName !== product?.name && (
              <>
                <p className="text-xs font-medium text-muted-foreground">
                  {t('sales:productTooltip.line')}
                </p>
                <p className="mb-2 font-semibold">{item.productName}</p>
              </>
            )}
            {item.packageGroup && (
              <p className="mb-2 text-xs">
                {t('sales:productTooltip.package')} · {item.packageGroup.name}
              </p>
            )}
            {product ? (
              <ProductDetails product={product} currency={currency} />
            ) : (
              catalog && item.productId && <p>{t('sales:productTooltip.unavailable')}</p>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
export default ProductSelectOrFallback;
