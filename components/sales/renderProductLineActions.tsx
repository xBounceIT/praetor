import { Button } from '@/components/ui/button';
import type { Translate } from '@/i18n';
import QuickViewLinkButton from '../shared/QuickViewLinkButton';

// Keep the individual links and buttons visible to StandardTable's row menu.
export const renderProductLineActions = (
  {
    t,
    canViewSupplierQuotes,
    canViewInternalListing,
    isReadOnly,
  }: {
    t: Translate;
    canViewSupplierQuotes: boolean;
    canViewInternalListing: boolean;
    isReadOnly: boolean;
  },
  line: { supplierQuoteHref: string | null; productHref: string | null },
  onDelete: () => void,
) => (
  <>
    {canViewSupplierQuotes && (
      <QuickViewLinkButton
        href={line.supplierQuoteHref}
        label={t('sales:clientQuotes.openSupplierQuoteInNewTab')}
        disabledLabel={t('sales:clientQuotes.supplierQuoteShortcutUnavailable')}
      />
    )}
    {canViewInternalListing && (
      <QuickViewLinkButton
        href={line.productHref}
        label={t('sales:clientQuotes.openProductInNewTab')}
        disabledLabel={t('sales:clientQuotes.productShortcutUnavailable')}
      />
    )}
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={onDelete}
      disabled={isReadOnly}
      className="text-muted-foreground hover:text-destructive"
    >
      <i className="fa-solid fa-trash-can" aria-hidden="true"></i>
      <span className="sr-only">{t('common:buttons.delete')}</span>
    </Button>
  </>
);
