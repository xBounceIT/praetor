export const expectedCodeTemplateSchema = {
  type: 'object',
  description: 'Original values. Only changes are applied. Conflicting edits return 409.',
  properties: {
    prefix: { type: 'string' },
    template: { type: 'string' },
    sequencePadding: { type: 'integer' },
  },
  required: ['prefix', 'template', 'sequencePadding'],
  additionalProperties: false,
} as const;
