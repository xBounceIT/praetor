// Keep the previous numeric(15, 2) integer range while allowing fractional cents.
export const clientUnitPriceSchema = {
  type: 'number',
  maximum: 9_999_999_999_999.99,
  description:
    'Unit sale price before discounts. Preserve fractional cents when copying a line. Round monetary totals only after applying quantity, duration and discounts.',
} as const;
