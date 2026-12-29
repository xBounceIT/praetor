import { expect, mock } from 'bun:test';
import { screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installI18nMock } from '../helpers/i18n';
import { reactTest as test } from '../helpers/reactTest';
import { renderWithActions } from '../helpers/render';

installI18nMock();
const render = renderWithActions('catalog.internal_listing.view');
const ProductSelectOrFallback = (await import('../../components/sales/ProductSelectOrFallback'))
  .default;
const product = {
  id: 'p',
  name: 'Current name',
  productCode: 'CODE-1',
  description: 'First line\n' + 'x'.repeat(2000),
  type: 'Training',
  category: 'Software',
  subcategory: 'Design',
  costUnit: 'hours' as const,
  costo: 80,
  createdAt: Date.UTC(2026, 5, 12, 12),
  molPercentage: 20,
  supplierName: 'Private supplier',
};
const props = {
  item: { productName: 'Saved name', productId: 'p', packageGroup: { name: 'Bundle' } },
  currency: '€',
  index: 0,
  options: [{ id: 'p', name: product.name }],
  isProductMissing: false,
  isReadOnly: false,
  ariaLabel: 'Product',
  placeholder: 'Choose',
  onProductChange: mock(() => {}),
  catalog: new Map([[product.id, product]]),
};

test('focus distinguishes package line and current catalog, including the complete description', async () => {
  render(<ProductSelectOrFallback {...props} />);
  fireEvent.focus(screen.getByRole('button'));
  const tip = await screen.findByRole('tooltip');
  for (const field of [
    'Saved name',
    'Bundle',
    product.name,
    product.productCode,
    product.description,
    product.type,
    product.category,
    product.subcategory,
    'crm:internalListing.hour',
  ])
    expect(tip.textContent).toContain(field);
  expect(tip.textContent).not.toContain(product.supplierName);
  for (const field of [
    '80,00 €',
    '20,00%',
    '100,00 €',
    '20,00 €',
    '2026',
    'crm:internalListing.active',
  ])
    expect(tip.textContent).toContain(field);
  expect(props.onProductChange).not.toHaveBeenCalled();
});

test('shows the same rounded catalog margin in the product details', async () => {
  const catalog = new Map([[product.id, { ...product, costo: 25.02 }]]);
  render(<ProductSelectOrFallback {...props} catalog={catalog} />);
  fireEvent.focus(screen.getByRole('button'));
  const tip = await screen.findByRole('tooltip');
  expect(tip.textContent).toContain('31,28 €');
  expect(tip.textContent).toContain('6,26 €');
});

test('without catalog access the read-only line exposes only its snapshot', async () => {
  renderWithActions(
    'sales.client_quotes.view',
    'crm.suppliers_all.view',
  )(<ProductSelectOrFallback {...props} isReadOnly />);
  const trigger = screen.getByRole('group', { name: 'Saved name' });
  fireEvent.focus(trigger);
  const tip = await screen.findByRole('tooltip');
  expect(tip.textContent).toContain('Saved name');
  expect(tip.textContent).not.toMatch(
    /Current name|CODE-1|First line|unavailable|80,00|20,00|100,00|Private supplier|2026/,
  );
});

test('missing linked and standalone products keep their own names', async () => {
  const { rerender } = render(
    <ProductSelectOrFallback
      {...props}
      isProductMissing
      item={{ productId: 'gone', productName: 'Removed' }}
    />,
  );
  fireEvent.focus(screen.getByRole('textbox'));
  const tip = await screen.findByRole('tooltip');
  expect(tip.textContent).toContain('Removed');
  expect(tip.textContent).toContain('sales:productTooltip.unavailable');
  rerender(
    <ProductSelectOrFallback {...props} isProductMissing item={{ productName: 'Standalone' }} />,
  );
  expect(tip.textContent).toContain('Standalone');
  expect(tip.textContent).not.toMatch(/unavailable|Removed|CODE-1/);
});

test('inactive products keep their document label and identify the disabled entry', async () => {
  render(
    <ProductSelectOrFallback
      {...props}
      options={[]}
      item={{ productId: 'p', productName: 'Original' }}
      catalog={new Map([['p', { ...product, isDisabled: true }]])}
    />,
  );
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent('Original');
  fireEvent.focus(button);
  const tip = await screen.findByRole('tooltip');
  expect(tip.textContent).toContain('crm:internalListing.disabled');
  expect(tip.textContent).toContain(product.productCode);
});

test('supplier name requires both catalog and supplier access', async () => {
  renderWithActions(
    'catalog.internal_listing.view',
    'crm.suppliers_all.view',
  )(<ProductSelectOrFallback {...props} />);
  fireEvent.focus(screen.getByRole('button'));
  expect((await screen.findByRole('tooltip')).textContent).toContain(product.supplierName);
});

test('a document-level modal scroll lock cannot cancel scrolling inside product details', async () => {
  render(<ProductSelectOrFallback {...props} />);
  fireEvent.focus(screen.getByRole('button'));
  await screen.findByRole('tooltip');
  const lock = (event: WheelEvent) => event.preventDefault();
  document.addEventListener('wheel', lock, { passive: false });
  try {
    expect(fireEvent.wheel(screen.getByText(/First line/), { deltaY: 100, cancelable: true })).toBe(
      true,
    );
    expect(fireEvent.wheel(document.body, { deltaY: 100, cancelable: true })).toBe(false);
  } finally {
    document.removeEventListener('wheel', lock);
  }
});

test('shows product details beside the field on focus', async () => {
  render(<ProductSelectOrFallback {...props} />);
  const button = screen.getByRole('button');
  fireEvent.focus(button);
  const tip = await screen.findByRole('tooltip');
  expect(button).toHaveAttribute('aria-describedby', tip.id);
  expect(tip.closest('[data-slot="tooltip-content"]')?.getAttribute('data-side')).toMatch(
    /^(left|right)$/,
  );
});

test('moving through product options keeps the current line preview closed', async () => {
  const user = userEvent.setup();
  const onProductChange = mock(() => {});
  const other = { ...product, id: 'next', name: 'Another product' };
  const selectProps = {
    ...props,
    catalog: new Map([
      [product.id, product],
      [other.id, other],
    ]),
    options: [...props.options, { id: other.id, name: other.name }],
    onProductChange,
  };
  const { rerender } = render(<ProductSelectOrFallback {...selectProps} />);
  await user.click(screen.getByRole('button'));
  const next = await screen.findByRole('option', { name: 'Another product' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  await user.hover(next);
  expect(screen.queryByRole('tooltip')).toBeNull();
  await user.click(next);
  expect(onProductChange).toHaveBeenCalledTimes(1);
  expect(onProductChange).toHaveBeenCalledWith(props.index, 'next');

  rerender(<ProductSelectOrFallback {...selectProps} item={{ productId: other.id }} />);
  await user.hover(screen.getByRole('button', { name: other.name }));
  expect(await screen.findByRole('tooltip')).toHaveTextContent(other.name);
});
