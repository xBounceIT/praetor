import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { defineUserAssignmentTable } from './_userAssignmentTable.ts';

// Stored shape of a contact in the `contacts` JSONB column. Looser than the domain
// `ClientContact` type because legacy rows may have varying field presence; the repo's
// `parseContactsFromDb` helper sanitizes on read.
export type StoredContact = {
  fullName?: string;
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
};

export const DEFAULT_CLASSIFICATION_ID = 'lead';

export const clientClassifications = pgTable(
  'client_classifications',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
  },
  (table) => [
    check('chk_client_classifications_name', sql`length(trim(${table.name})) > 0`),
    // Decompose accented letters before lower() even on UTF-8 databases with LC_CTYPE=C.
    uniqueIndex('idx_client_classifications_name').on(
      sql`lower(normalize(trim(${table.name}), NFD))`,
    ),
  ],
);

export const clients = pgTable(
  'clients',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    classificationId: varchar('classification_id', { length: 50 })
      .notNull()
      .default(DEFAULT_CLASSIFICATION_ID)
      .references(() => clientClassifications.id, { onDelete: 'restrict' }),
    isDisabled: boolean('is_disabled').default(false),
    isOwnCompany: boolean('is_own_company').notNull().default(false),
    createdAt: timestamp('created_at').default(sql`CURRENT_TIMESTAMP`),
    type: varchar('type', { length: 20 }).default('company'),
    contactName: varchar('contact_name', { length: 255 }),
    clientCode: varchar('client_code', { length: 50 }),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 50 }),
    address: text('address'),
    description: text('description'),
    atecoCode: varchar('ateco_code', { length: 50 }),
    website: varchar('website', { length: 255 }),
    sector: varchar('sector', { length: 120 }),
    numberOfEmployees: varchar('number_of_employees', { length: 120 }),
    revenue: varchar('revenue', { length: 120 }),
    fiscalCode: varchar('fiscal_code', { length: 50 }),
    // Italian tax identifiers — semantically distinct, must not be conflated.
    // vatNumber = Partita IVA (P.IVA, businesses); taxCode = Codice Fiscale (individuals).
    // `fiscal_code` above is the legacy combined-field used as a fallback by old callers.
    vatNumber: varchar('vat_number', { length: 50 }),
    taxCode: varchar('tax_code', { length: 50 }),
    officeCountRange: varchar('office_count_range', { length: 120 }),
    contacts: jsonb('contacts')
      .$type<StoredContact[]>()
      .default(sql`'[]'::jsonb`),
    addressCountry: varchar('address_country', { length: 100 }),
    addressState: varchar('address_state', { length: 100 }),
    addressCap: varchar('address_cap', { length: 20 }),
    addressProvince: varchar('address_province', { length: 100 }),
    addressCivicNumber: varchar('address_civic_number', { length: 30 }),
    addressLine: text('address_line'),
  },
  (table) => ({
    classification: index('idx_clients_classification').on(table.classificationId),
    fiscalCodeUnique: uniqueIndex('idx_clients_fiscal_code_unique')
      .on(sql`LOWER(${table.fiscalCode})`)
      .where(sql`${table.fiscalCode} IS NOT NULL AND ${table.fiscalCode} <> ''`),
    vatNumberUnique: uniqueIndex('idx_clients_vat_number_unique')
      .on(sql`LOWER(${table.vatNumber})`)
      .where(sql`${table.vatNumber} IS NOT NULL AND ${table.vatNumber} <> ''`),
    taxCodeUnique: uniqueIndex('idx_clients_tax_code_unique')
      .on(sql`LOWER(${table.taxCode})`)
      .where(sql`${table.taxCode} IS NOT NULL AND ${table.taxCode} <> ''`),
    clientCodeUnique: uniqueIndex('idx_clients_client_code_unique')
      .on(table.clientCode)
      .where(sql`${table.clientCode} IS NOT NULL AND ${table.clientCode} <> ''`),
    oneOwnCompany: uniqueIndex('idx_clients_one_own_company')
      .on(table.isOwnCompany)
      .where(sql`${table.isOwnCompany} = TRUE`),
  }),
);

export const userClients = defineUserAssignmentTable({
  tableName: 'user_clients',
  fkColumnKey: 'clientId',
  fkTarget: () => clients.id,
});
