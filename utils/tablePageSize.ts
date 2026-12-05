export const TABLE_PAGE_SIZES = [5, 10, 20, 50] as const;
export type TablePageSize = (typeof TABLE_PAGE_SIZES)[number];

export const isTablePageSize = (value: unknown): value is TablePageSize =>
  TABLE_PAGE_SIZES.some((size) => size === value);
