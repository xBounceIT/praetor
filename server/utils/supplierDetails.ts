import { isValidIBAN } from 'ibantools';
import { z } from 'zod';

export const supplierDetailFields = ['pec', 'iban', 'website'] as const;
type Field = (typeof supplierDetailFields)[number];

const pec = z.email().max(255);
const website = z
  .string()
  .max(2048)
  .regex(/^https?:\/\/[^/\s\\][^\s\\]*$/i)
  .refine((value) => !/\p{Cc}/u.test(value))
  .pipe(z.httpUrl())
  .pipe(
    z.string().refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password;
    }),
  );
const iban = z
  .string()
  .regex(/^[A-Za-z0-9 ]+$/)
  .transform((value) => value.replaceAll(' ', '').toUpperCase())
  .refine((value) => value.length <= 34 && isValidIBAN(value));
const schemas = { pec, iban, website };

export function parseSupplierDetails(input: Partial<Record<Field, unknown>>) {
  const values: Partial<Record<Field, string | null>> = {};
  const invalid: Field[] = [];
  for (const field of supplierDetailFields) {
    const raw = input[field];
    if (raw === undefined) continue;
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (value === null || value === '') {
      values[field] = null;
      continue;
    }
    const result = schemas[field].safeParse(value);
    if (result.success) values[field] = result.data;
    else invalid.push(field);
  }
  return { values, invalid };
}
