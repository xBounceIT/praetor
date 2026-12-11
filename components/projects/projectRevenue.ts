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
