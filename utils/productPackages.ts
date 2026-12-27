import { computeInvoiceTotals } from '@/server/utils/invoice-math';
import type { PackageGroup } from '@/server/utils/packageGroup';
import type { DiscountType, Product, ProductPackage } from '@/types';
import { createBrowserUuid } from './browserUuid';
import { createTemporaryLineItemId } from './lineItemIndex';
import {
  calculatePricingTotals,
  getDiscountedLineTotal,
  type PricingItem,
  roundCurrency,
  sumAmounts,
} from './numbers';

import { catalogProductPricing } from './pricingHandlers';

export type PackageLine = PricingItem & {
  id: string;
  packageGroup?: PackageGroup | null;
  productName?: string;
  description?: string;
  taxRate?: number;
};

export function expandPackage(
  entry: ProductPackage,
  products: Map<string, Product>,
  pricingSemanticsVersion?: PricingItem['pricingSemanticsVersion'],
) {
  const group = { instanceId: createBrowserUuid(), name: entry.name, collapsed: false };
  const result = [];
  for (const { productId } of entry.items) {
    const product = products.get(productId);
    if (!product || product.isDisabled) return null;
    result.push({
      ...catalogProductPricing(product, { unitType: product.costUnit, pricingSemanticsVersion }),
      pricingSemanticsVersion,
      id: createTemporaryLineItemId(),
      packageGroup: group,
      productId,
      productName: product.name,
      quantity: 1,
      discount: 0,
      durationUnit: 'months' as const,
      durationMonths: 1,
    });
  }
  return result;
}

export function duplicatePackageGroups<T extends PackageLine>(items: T[]): T[] {
  const ids = new Map<string, string>();
  return items.map((item) => {
    const group = item.packageGroup;
    if (!group) return item;
    const instanceId = ids.get(group.instanceId) ?? createBrowserUuid();
    ids.set(group.instanceId, instanceId);
    return { ...item, packageGroup: { ...group, instanceId } };
  });
}

export function togglePackage<T extends PackageLine>(items: T[], id: string, collapsed: boolean) {
  return items.map((item) =>
    item.packageGroup?.instanceId === id
      ? { ...item, packageGroup: { ...item.packageGroup, collapsed } }
      : item,
  );
}

export function packageSummary(items: PackageLine[]) {
  const groups = new Map<string, PackageGroup & { index: number; amount: number; count: number }>();
  const salesGroups = new Map<string, PackageLine[]>();
  const invoiceGroups = new Map<string, PackageLine[]>();
  for (const item of items) {
    const group = item.packageGroup;
    if (!group) continue;
    const row = groups.get(group.instanceId) ?? {
      ...group,
      index: groups.size + 1,
      amount: 0,
      count: 0,
    };
    const lineGroups = item.taxRate == null ? salesGroups : invoiceGroups;
    const lines = lineGroups.get(group.instanceId) ?? [];
    lines.push(item);
    lineGroups.set(group.instanceId, lines);
    row.count++;
    groups.set(group.instanceId, row);
  }
  for (const [id, lines] of salesGroups) {
    const group = groups.get(id);
    if (group) group.amount = sumAmounts(lines, getDiscountedLineTotal);
  }
  for (const [id, lines] of invoiceGroups) {
    const group = groups.get(id);
    if (group) group.amount += computeInvoiceTotals(lines).subtotal;
  }
  return groups;
}

// Explicit customer-facing allowlist. Never spread a commercial line into printable output.
// Keep VAT bases by rate, even when the customer sees a single package row.
export function customerRows(
  items: PackageLine[],
  discount = 0,
  discountType?: DiscountType,
  invoiceTotals?: { taxTotal: number; total: number },
) {
  const groups = packageSummary(items);
  const seen = new Set<string>();
  const taxes = new Map<number, PackageLine[]>();
  const rows = [];
  for (const item of items) {
    if (item.taxRate != null) {
      const rate = roundCurrency(item.taxRate);
      const lines = taxes.get(rate) ?? [];
      lines.push(item);
      taxes.set(rate, lines);
    }
    const group = item.packageGroup && groups.get(item.packageGroup.instanceId);
    if (group?.collapsed) {
      if (seen.has(group.instanceId)) continue;
      seen.add(group.instanceId);
      rows.push({
        id: item.id,
        name: group.name,
        quantity: 1,
        amount: roundCurrency(group.amount),
        isPackage: true,
      });
    } else {
      rows.push({
        id: item.id,
        name: item.productName ?? item.description ?? '',
        quantity: item.quantity,
        amount:
          item.taxRate == null
            ? roundCurrency(getDiscountedLineTotal(item))
            : computeInvoiceTotals([item]).subtotal,
        isPackage: false,
      });
    }
  }
  const invoice = invoiceTotals ?? (taxes.size ? computeInvoiceTotals(items) : undefined);
  const { total, discountAmount } = invoice
    ? { total: invoice.total, discountAmount: 0 }
    : calculatePricingTotals(items, discount, discountType);
  const taxTotal = invoice?.taxTotal ?? 0;
  // Reconcile exactly what the customer sees, in cents. Keep negotiated prices and VAT bases intact.
  const taxRows = [...taxes].map(([rate, lines]) => {
    const amounts = computeInvoiceTotals(lines);
    return { rate, base: amounts.subtotal, tax: taxes.size === 1 ? taxTotal : amounts.taxTotal };
  });
  const displayedCents =
    rows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) -
    Math.round(discountAmount * 100) +
    taxRows.reduce((sum, row) => sum + Math.round(roundCurrency(row.tax) * 100), 0);
  const rounding = (Math.round(total * 100) - displayedCents) / 100;
  return {
    rows,
    taxes: taxRows,
    taxTotal,
    discountAmount,
    rounding,
    total,
  };
}

// Acknowledge only groups that were visible when this editor opened and whose
// final member the user removed. Never acknowledge unseen concurrent additions.
export function packageRemovalPatch(previous: PackageLine[], next: PackageLine[]) {
  const removed = new Set<string>();
  for (const item of previous) if (item.packageGroup) removed.add(item.packageGroup.instanceId);
  for (const item of next) if (item.packageGroup) removed.delete(item.packageGroup.instanceId);
  return removed.size ? { removedPackageGroupIds: [...removed] } : {};
}
