import { computeDurationAmount } from '../../server/utils/billing';

type RevenueLike = {
  revenue?: number | string | null;
  duration?: number | string | null;
  totalRevenue?: number | string | null;
};

export const taskRevenue = (task: RevenueLike): number => {
  if (task.totalRevenue != null) return Number(task.totalRevenue);
  const duration = task.duration === '' ? 1 : Number(task.duration ?? 1);
  return computeDurationAmount(duration, Number(task.revenue ?? 0));
};

export const sumActivityRevenue = (tasks: readonly RevenueLike[]): number =>
  tasks.reduce((sum, task) => {
    const total = taskRevenue(task);
    return Number.isFinite(total) ? sum + Math.round(total * 100) : sum;
  }, 0) / 100;

export type RevenueSource = 'activities' | 'manual';

export const getProjectRevenue = (activitiesSum: number, manualInput: string) => {
  const revenueSource: RevenueSource = activitiesSum > 0 ? 'activities' : 'manual';
  const manualRevenue = manualInput ? parseFloat(manualInput) : undefined;
  return {
    revenueSource,
    displayedRevenue: revenueSource === 'activities' ? activitiesSum : (manualRevenue ?? 0),
    persistedRevenue: revenueSource === 'manual' ? manualRevenue : undefined,
  };
};
