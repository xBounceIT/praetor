import { COST_UNITS } from '../utils/cost-unit.ts';

export const productCostFields = {
  productCost: {
    type: 'number',
    description:
      'Unconverted base cost. For time-based catalog lines the server snapshots the original product rate. Never resubmit a converted rate as the base.',
  },
  unitCostOverride: {
    type: ['number', 'null'],
    minimum: 0,
    maximum: 9_999_999_999_999.99,
    description:
      'Manual line cost in the selected unit. Clear on unit change. Does not change the catalog base.',
  },
} as const;

export const productCostResponseFields = {
  ...productCostFields,
  productCostUnit: {
    type: 'string',
    enum: COST_UNITS,
    readOnly: true,
    description:
      'Original catalog unit. Hours to days multiplies cost by 8, days to hours divides by 8. The converted cost rounds to two decimals (half up) before quantity and duration. Absent for historical or supplier lines, which keep their previous pricing rules.',
  },
} as const;
