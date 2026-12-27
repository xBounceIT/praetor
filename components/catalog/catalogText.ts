// Native maxlength counts UTF-16 units. The API counts Unicode code points.
export function exceedsCatalogLimit(text: string | null | undefined, max: number) {
  if (!text || text.length <= max) return false;
  return text.length > 2 * max || Array.from(text).length > max;
}
