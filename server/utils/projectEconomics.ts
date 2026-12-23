import { canReadEconomics } from './actionCatalog.ts';

// Use the same projection on list, single record, write responses, reports and direct MCP tools.
// Keep fields absent (including computed amounts), so hidden values cannot be mistaken for zero.
export function projectAmounts<T extends object>(row: T, permissions?: readonly string[]) {
  if (canReadEconomics(permissions)) return row;
  const safe = { ...row };
  for (const key of [
    'revenue',
    'totalRevenue',
    'cost',
    'hourlyCost',
    'profit',
    'margin',
    'budgetUsedPct',
    'periodCost',
    'costToDate',
  ]) {
    Reflect.deleteProperty(safe, key);
  }
  return safe;
}
