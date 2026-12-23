import type { PackageGroup } from '@/server/utils/packageGroup';
import type { Product, ProductPackage } from '@/types';
import { createBrowserUuid } from './browserUuid';
import { createTemporaryLineItemId } from './lineItemIndex';
import {
  calcProductSalePriceForItem,
  getDiscountedLineTotal,
  type PricingItem,
  roundCurrency,
} from './numbers';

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
  for (const { productId, quantity } of entry.items) {
    const product = products.get(productId);
    if (!product || product.isDisabled) return null;
    const fields = { unitType: product.costUnit, pricingSemanticsVersion };
    result.push({
      ...fields,
      id: createTemporaryLineItemId(),
      packageGroup: group,
      productId,
      productName: product.name,
      quantity,
      // Customer sale prices persist at scale 2. Snapshot that price once, before
      // quantity, duration, discounts and VAT, so reopening never changes a draft total.
      unitPrice: roundCurrency(
        calcProductSalePriceForItem(fields, product.costo, product.molPercentage),
      ),
      productCost: product.costo,
      productMolPercentage: product.molPercentage,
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
  for (const item of items) {
    const group = item.packageGroup;
    if (!group) continue;
    const row = groups.get(group.instanceId) ?? {
      ...group,
      index: groups.size + 1,
      amount: 0,
      count: 0,
    };
    row.amount += getDiscountedLineTotal(item);
    row.count++;
    groups.set(group.instanceId, row);
  }
  return groups;
}

// Explicit customer-facing allowlist. Never spread a commercial line into printable output.
// Keep VAT bases by rate, even when the customer sees a single package row.
export function customerRows(items: PackageLine[]) {
  const groups = packageSummary(items);
  const seen = new Set<string>();
  let taxTotal = 0;
  const taxes = new Map<number, { rate: number; base: number; tax: number }>();
  const rows = [];
  for (const item of items) {
    const amount = getDiscountedLineTotal(item);
    if (item.taxRate != null) {
      const rate = item.taxRate;
      const tax = taxes.get(rate) ?? { rate, base: 0, tax: 0 };
      tax.base += amount;
      const lineTax = (amount * rate) / 100;
      tax.tax += lineTax;
      taxTotal += lineTax;
      taxes.set(rate, tax);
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
        amount: roundCurrency(amount),
        isPackage: false,
      });
    }
  }
  return { rows, taxes: [...taxes.values()], taxTotal: roundCurrency(taxTotal) };
}

// Acknowledge only groups that were visible when this editor opened and whose
// final member the user removed. Never acknowledge unseen concurrent additions.
export function packageRemovalPatch(previous: PackageLine[], next: PackageLine[]) {
  const removed = new Set<string>();
  for (const item of previous) if (item.packageGroup) removed.add(item.packageGroup.instanceId);
  for (const item of next) if (item.packageGroup) removed.delete(item.packageGroup.instanceId);
  return removed.size ? { removedPackageGroupIds: [...removed] } : {};
}
