import { COST_UNITS } from '../utils/cost-unit.ts';

export const productCostFields = {
  saleBasis: {
    type: ['object', 'null'],
    description:
      'For hourly/daily catalog items preserve this basis when switching units. mol is a target percentage on the converted cost. price is the exact negotiated sale price in the original catalog unit, including fractional cents from custom net revenue. A changed unitPrice takes precedence over a stale basis. A new line without a basis uses the catalog MOL only if it matches the exact submitted price. On retained lines changing only unitType also converts the previous unitPrice.',
    required: ['kind', 'value'],
    properties: {
      kind: { type: 'string', enum: ['mol', 'price'] },
      value: { type: 'number', minimum: -999.99, maximum: 80_000_000_000_000 },
    },
    additionalProperties: false,
  },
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
