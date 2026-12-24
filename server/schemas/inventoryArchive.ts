import { z } from 'zod';

const unknownDate = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'))
  .nullish();
export const archiveImport = z.strictObject({
  rows: z
    .array(
      z.strictObject({
        code: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .regex(/^[^\p{Cc}]+$/u),
        employee: z
          .string()
          .trim()
          .max(255)
          .regex(/^[^\p{Cc}]*$/u)
          .nullish(),
        effectiveOn: unknownDate,
        returnedOn: unknownDate,
      }),
    )
    .min(1)
    .max(200),
});
export type ArchiveImport = z.infer<typeof archiveImport>;
