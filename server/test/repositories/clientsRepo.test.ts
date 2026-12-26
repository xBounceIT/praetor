import { beforeEach, describe, expect, test } from 'bun:test';
import type { DbExecutor } from '../../db/drizzle.ts';
import * as clientsRepo from '../../repositories/clientsRepo.ts';
import { makeDbError } from '../helpers/dbErrors.ts';
import { type FakeExecutor, makeRow, setupTestDb } from '../helpers/fakeExecutor.ts';

let exec: FakeExecutor;
let testDb: DbExecutor;

beforeEach(() => {
  ({ exec, testDb } = setupTestDb());
});

const baseRow = {
  id: 'c-1',
  name: 'Acme',
  description: 'desc',
  is_disabled: false,
  type: 'company',
  is_own_company: false,
  contacts: [{ fullName: 'Alice', email: 'a@x.com', phone: '555', role: 'CEO' }],
  contact_name: null,
  client_code: 'AC-1',
  email: null,
  phone: null,
  address: null,
  address_country: 'IT',
  address_state: null,
  address_cap: '00100',
  address_province: 'RM',
  address_civic_number: '10',
  address_line: 'Via Roma',
  ateco_code: '12.34',
  website: 'https://acme.test',
  sector: 'tech',
  number_of_employees: '10-50',
  revenue: '1M-5M',
  fiscal_code: 'IT12345',
  vat_number: 'IT01234567890',
  tax_code: 'RSSMRO80A01H501Z',
  office_count_range: '1',
  total_sent_quotes: '500',
  total_accepted_orders: '1500.5',
  created_at: '2026-01-15T00:00:00Z',
};

// INSERT returns the schema columns and the resolved classification name.
//
// id, name, classification_id, is_disabled, is_own_company, created_at, type, contact_name, client_code, email, phone,
// address, description, ateco_code, website, sector, number_of_employees, revenue,
// fiscal_code, vat_number, tax_code, office_count_range, contacts, address_country,
// address_state, address_cap, address_province, address_civic_number, address_line
const POSITIONAL_CLIENT_ROW: readonly unknown[] = [
  'c-1',
  'Acme',
  'lead',
  false,
  false, // is_own_company
  new Date('2026-01-15T00:00:00Z'),
  'company',
  null, // contact_name
  'AC-1',
  null, // email
  null, // phone
  null, // address
  'desc',
  '12.34',
  'https://acme.test',
  'tech',
  '10-50',
  '1M-5M',
  'IT12345',
  'IT01234567890', // vat_number
  'RSSMRO80A01H501Z', // tax_code
  '1',
  [{ fullName: 'Alice', email: 'a@x.com', phone: '555', role: 'CEO' }],
  'IT',
  null, // address_state
  '00100',
  'RM',
  '10',
  'Via Roma',
  'Lead',
];

describe('mapClientRow', () => {
  test('parses contacts JSONB and falls back to primary contact for primary fields', () => {
    const result = clientsRepo.mapClientRow(baseRow);
    expect(result.contacts).toEqual([
      { fullName: 'Alice', role: 'CEO', email: 'a@x.com', phone: '555' },
    ]);
    expect(result.contactName).toBe('Alice');
    expect(result.email).toBe('a@x.com');
    expect(result.isOwnCompany).toBe(false);
    expect(clientsRepo.mapClientRow({ ...baseRow, is_own_company: true }).isOwnCompany).toBe(true);
    expect(result.phone).toBe('555');
  });

  test('uses explicit contact_name/email/phone when set, ignoring primary contact', () => {
    const result = clientsRepo.mapClientRow({
      ...baseRow,
      contact_name: 'Bob',
      email: 'b@x.com',
      phone: '999',
    });
    expect(result.contactName).toBe('Bob');
    expect(result.email).toBe('b@x.com');
    expect(result.phone).toBe('999');
  });

  test('computes formatted address when no explicit address provided', () => {
    const result = clientsRepo.mapClientRow(baseRow);
    expect(result.address).toContain('Via Roma');
    expect(result.address).toContain('00100');
    expect(result.address).toContain('IT');
  });

  test('parses numeric totals from string DB output', () => {
    const result = clientsRepo.mapClientRow(baseRow);
    expect(result.totalSentQuotes).toBe(500);
    expect(result.totalAcceptedOrders).toBe(1500.5);
  });

  test('returns undefined totals when fields are NULL', () => {
    const result = clientsRepo.mapClientRow({
      ...baseRow,
      total_sent_quotes: null,
      total_accepted_orders: null,
    });
    expect(result.totalSentQuotes).toBeUndefined();
    expect(result.totalAcceptedOrders).toBeUndefined();
  });

  test('sources vatNumber and taxCode from their own columns, not from fiscal_code', () => {
    const result = clientsRepo.mapClientRow(baseRow);
    expect(result.fiscalCode).toBe('IT12345');
    expect(result.vatNumber).toBe('IT01234567890');
    expect(result.taxCode).toBe('RSSMRO80A01H501Z');
  });

  test('returns null vatNumber/taxCode when their columns are NULL (no fallback to fiscal_code)', () => {
    const result = clientsRepo.mapClientRow({
      ...baseRow,
      vat_number: null,
      tax_code: null,
    });
    expect(result.fiscalCode).toBe('IT12345');
    expect(result.vatNumber).toBeNull();
    expect(result.taxCode).toBeNull();
  });

  test('coerces missing string columns to null (no "undefined" leakage)', () => {
    // Row has *no* address_* columns at all; legacy `as string` casts would surface them as
    // the string `"undefined"`. Guarded mapping must produce nulls instead.
    const minimalRow = {
      id: 'c-2',
      name: 'Minimal',
      is_disabled: false,
      type: 'company',
      contacts: null,
    };
    const result = clientsRepo.mapClientRow(minimalRow);
    expect(result.description).toBeNull();
    expect(result.clientCode).toBeNull();
    expect(result.email).toBeNull();
    expect(result.phone).toBeNull();
    expect(result.address).toBeNull();
    expect(result.addressCountry).toBeNull();
    expect(result.addressState).toBeNull();
    expect(result.addressCap).toBeNull();
    expect(result.addressProvince).toBeNull();
    expect(result.addressCivicNumber).toBeNull();
    expect(result.addressLine).toBeNull();
    expect(result.atecoCode).toBeNull();
    expect(result.website).toBeNull();
    expect(result.sector).toBeNull();
    expect(result.numberOfEmployees).toBeNull();
    expect(result.revenue).toBeNull();
    expect(result.fiscalCode).toBeNull();
    expect(result.officeCountRange).toBeNull();
    // None of these should ever be the literal string "undefined".
    for (const value of Object.values(result)) {
      expect(value).not.toBe('undefined');
    }
  });

  test('coerces non-string column values to null instead of casting through', () => {
    // Numeric column where a string is expected - shouldn't crash, just becomes null.
    const result = clientsRepo.mapClientRow({
      ...baseRow,
      description: 12345,
      website: { url: 'x' },
    });
    expect(result.description).toBeNull();
    expect(result.website).toBeNull();
  });
});

describe('ensureOwnCompanyClient', () => {
  test('reuses the marked company client when its name is already current', async () => {
    exec.enqueue({ rows: [['c-own', 'Praetor S.r.l.']] });

    const result = await clientsRepo.ensureOwnCompanyClient('Praetor S.r.l.', testDb);

    expect(result).toEqual({ id: 'c-own', name: 'Praetor S.r.l.' });
    expect(exec.calls).toHaveLength(1);
  });

  test('renames the marked company client when branding changes', async () => {
    exec.enqueue({ rows: [['c-own', 'Old Name']] });
    exec.enqueue({ rows: [['c-own', 'New Name']] });

    const result = await clientsRepo.ensureOwnCompanyClient('  New Name  ', testDb);

    expect(result).toEqual({ id: 'c-own', name: 'New Name' });
    expect(exec.calls[1].sql).toContain('update "clients"');
    expect(exec.calls[1].params).toContain('New Name');
  });

  test('creates the reserved company client with the Praetor fallback', async () => {
    exec.enqueue({ rows: [] });
    exec.enqueue({ rows: [['praetor-own-company', 'PRAETOR']] });

    const result = await clientsRepo.ensureOwnCompanyClient(null, testDb);

    expect(result).toEqual({ id: 'praetor-own-company', name: 'PRAETOR' });
    expect(exec.calls[1].sql).toContain('insert into "clients"');
  });
});

describe('list', () => {
  test('runs the privileged query with no params when canViewAllClients=true', async () => {
    exec.enqueue({ rows: [baseRow] });
    const result = await clientsRepo.list({ canViewAllClients: true }, testDb);
    expect(exec.calls[0].sql).toContain('LEFT JOIN');
    expect(exec.calls[0].sql).toContain('total_sent_quotes');
    expect(exec.calls[0].params).toEqual([]);
    expect(result[0].id).toBe('c-1');
  });

  test('runs the restricted query with userId param when canViewAllClients=false', async () => {
    exec.enqueue({ rows: [{ ...baseRow, total_sent_quotes: null, total_accepted_orders: null }] });
    const result = await clientsRepo.list({ canViewAllClients: false, userId: 'u-1' }, testDb);
    expect(exec.calls[0].sql).toContain('INNER JOIN user_clients');
    expect(exec.calls[0].sql).toContain('uc.user_id =');
    expect(exec.calls[0].params).toContain('u-1');
    expect(result[0].totalSentQuotes).toBeUndefined();
  });

  test('scoped list selects vat_number and tax_code (no null regression for non-admin users)', async () => {
    // Regression: the scoped branch of list() enumerates columns explicitly (not SELECT c.*),
    // so adding vat_number/tax_code to the schema also requires adding them to this SELECT.
    // Without them, mapClientRow would always read `undefined` and return null for both
    // identifiers in /api/clients responses for non-admin users.
    exec.enqueue({ rows: [{ ...baseRow, total_sent_quotes: null, total_accepted_orders: null }] });
    const result = await clientsRepo.list({ canViewAllClients: false, userId: 'u-1' }, testDb);
    expect(exec.calls[0].sql).toContain('c.is_own_company');
    expect(result[0].isOwnCompany).toBe(false);
    expect(exec.calls[0].sql).toContain('c.vat_number');
    expect(exec.calls[0].sql).toContain('c.tax_code');
    expect(result[0].vatNumber).toBe('IT01234567890');
    expect(result[0].taxCode).toBe('RSSMRO80A01H501Z');
  });
});

describe('listByIds', () => {
  test('returns a Map keyed by id for the provided ids without aggregate totals', async () => {
    exec.enqueue({ rows: [{ ...baseRow, total_sent_quotes: null, total_accepted_orders: null }] });

    const result = await clientsRepo.listByIds(['c-1'], testDb);

    expect(exec.calls[0].sql).toContain('WHERE c.id = ANY');
    expect(exec.calls[0].params).toEqual([['c-1']]);
    expect(result.get('c-1')?.id).toBe('c-1');
    expect(result.get('c-1')?.totalSentQuotes).toBeUndefined();
  });

  test('returns an empty Map without querying for empty ids', async () => {
    const result = await clientsRepo.listByIds([], testDb);
    expect(result).toBeInstanceOf(Map);
    expect(result.size).toBe(0);
    expect(exec.calls).toHaveLength(0);
  });

  // Regression test for issue #568: callers must be able to detect missing ids.
  test('omits ids with no matching row from the returned Map', async () => {
    exec.enqueue({ rows: [{ ...baseRow, total_sent_quotes: null, total_accepted_orders: null }] });

    const result = await clientsRepo.listByIds(['c-1', 'c-missing'], testDb);

    expect(result.size).toBe(1);
    expect(result.has('c-1')).toBe(true);
    expect(result.has('c-missing')).toBe(false);
  });
});

describe('findContactsForUpdate', () => {
  test('returns parsed contacts when client exists', async () => {
    exec.enqueue({ rows: [[[{ fullName: 'A' }]]] });
    const result = await clientsRepo.findContactsForUpdate('c-1', testDb);
    expect(result).toEqual({ contacts: [{ fullName: 'A' }] });
  });

  test('returns null when client not found', async () => {
    exec.enqueue({ rows: [] });
    const result = await clientsRepo.findContactsForUpdate('c-x', testDb);
    expect(result).toBeNull();
  });
});

describe('existsById', () => {
  test('returns true when a client row exists', async () => {
    exec.enqueue({ rows: [['c-1']] });
    expect(await clientsRepo.existsById('c-1', testDb)).toBe(true);
    expect(exec.calls[0].params).toContain('c-1');
  });

  test('returns false when a client row is missing', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientsRepo.existsById('c-x', testDb)).toBe(false);
  });
});

describe('findByFiscalCode', () => {
  test('queries with LOWER for case-insensitive match without exclude', async () => {
    exec.enqueue({ rows: [['c-1']] });
    const result = await clientsRepo.findByFiscalCode('IT123', null, testDb);
    expect(exec.calls[0].sql.toLowerCase()).toContain('lower(');
    expect(exec.calls[0].sql).not.toMatch(/"id"\s*<>/);
    expect(exec.calls[0].params).toContain('IT123');
    expect(result).toBe(true);
  });

  test('adds id <> clause when excludeId provided', async () => {
    exec.enqueue({ rows: [] });
    await clientsRepo.findByFiscalCode('IT123', 'c-1', testDb);
    expect(exec.calls[0].sql).toMatch(/"id"\s*<>/);
    expect(exec.calls[0].params).toContain('IT123');
    expect(exec.calls[0].params).toContain('c-1');
  });
});

describe('findByClientCode', () => {
  test('matches case-insensitively and respects excludeId', async () => {
    exec.enqueue({ rows: [] });
    await clientsRepo.findByClientCode('AC-1', 'c-1', testDb);
    const sql = exec.calls[0].sql.toLowerCase();
    expect(sql).toContain('"client_code"');
    expect(sql).toContain('lower(');
    expect(sql).toMatch(/"id"\s*<>/);
    expect(exec.calls[0].params).toContain('ac-1');
    expect(exec.calls[0].params).toContain('c-1');
  });
});

describe('findExistingIdentifiers', () => {
  test('normalizes both identifiers', async () => {
    exec.enqueue({
      rows: [{ client_code: 'CLI-ONE', fiscal_code: 'It001' }],
    });

    const result = await clientsRepo.findExistingIdentifiers(
      ['CLI-ONE', 'cli-one'],
      ['IT001'],
      testDb,
    );

    expect(result.clientCodes).toEqual(new Set(['cli-one']));
    expect(result.fiscalCodes).toEqual(new Set(['it001']));
    expect(exec.calls[0].sql.toLowerCase()).toContain('lower(client_code collate "c") = any');
    expect(exec.calls[0].sql.toLowerCase()).toContain('lower(fiscal_code)');
    expect(exec.calls[0].params).toContainEqual(['cli-one']);
    expect(exec.calls[0].params).toContainEqual(['it001']);
  });

  test('does not query when both identifier lists are empty', async () => {
    expect(await clientsRepo.findExistingIdentifiers([], [], testDb)).toEqual({
      clientCodes: new Set(),
      fiscalCodes: new Set(),
    });
    expect(exec.calls).toHaveLength(0);
  });
});

describe('create', () => {
  test('inserts client and returns the mapped row', async () => {
    exec.enqueueEmptyN(2);
    exec.enqueue({ rows: [makeRow(POSITIONAL_CLIENT_ROW)] });
    const result = await clientsRepo.create(
      {
        id: 'c-1',
        name: 'Acme',
        type: 'company',
        contacts: [{ fullName: 'Alice' }],
        contactName: 'Alice',
        clientCode: 'AC-1',
        email: 'a@x.com',
        phone: null,
        address: null,
        addressCountry: 'IT',
        addressState: null,
        addressCap: null,
        addressProvince: null,
        addressCivicNumber: null,
        addressLine: null,
        description: null,
        atecoCode: null,
        website: null,
        sector: null,
        numberOfEmployees: null,
        revenue: null,
        fiscalCode: 'IT12345',
        vatNumber: 'IT01234567890',
        taxCode: 'RSSMRO80A01H501Z',
        officeCountRange: null,
      },
      testDb,
    );
    expect(exec.calls[0].sql).toContain('pg_advisory_xact_lock');
    expect(exec.calls[0].params).toContain('ac-1');
    const insert = exec.calls[exec.calls.length - 1];
    expect(insert.sql.toLowerCase()).toContain('insert into "clients"');
    expect(insert.params).toContain('c-1');
    expect(insert.params).toContain(false);
    expect(insert.params).toContain('IT12345');
    expect(insert.params).toContain('IT01234567890');
    expect(insert.params).toContain('RSSMRO80A01H501Z');
    // Drizzle's jsonb encoder serializes JS arrays to JSON strings before passing to pg.
    expect(insert.params).toContain('[{"fullName":"Alice"}]');
    expect(result.id).toBe('c-1');
    expect(result.vatNumber).toBe('IT01234567890');
    expect(result.taxCode).toBe('RSSMRO80A01H501Z');
  });
});

describe('update', () => {
  test('passes provided fields with CASE WHEN flags', async () => {
    exec.enqueue({ rows: [baseRow] });
    await clientsRepo.update(
      'c-1',
      {
        name: 'New',
        isDisabled: null,
        type: null,
        contacts: null,
        clientCode: null,
        address: null,
        addressCountry: null,
        addressState: null,
        addressCap: null,
        addressProvince: null,
        addressCivicNumber: null,
        addressLine: null,
        description: null,
        atecoCode: null,
        website: null,
        fiscalCode: null,
        vatNumber: 'IT99999',
        vatNumberProvided: true,
        taxCode: null,
        taxCodeProvided: false,
        contactName: 'X',
        contactNameProvided: true,
        email: null,
        emailProvided: false,
        phone: null,
        phoneProvided: false,
        sector: 'tech',
        sectorProvided: true,
        numberOfEmployees: null,
        numberOfEmployeesProvided: false,
        revenue: null,
        revenueProvided: false,
        officeCountRange: null,
        officeCountRangeProvided: false,
      },
      testDb,
    );
    expect(exec.calls[0].sql).toContain('CASE WHEN');
    expect(exec.calls[0].sql).toContain('COALESCE');
    expect(exec.calls[0].sql).toContain('vat_number');
    expect(exec.calls[0].sql).toContain('tax_code');
    expect(exec.calls[0].params).toContain('New'); // name
    expect(exec.calls[0].params).toContain('c-1'); // where id
    expect(exec.calls[0].params).toContain('X'); // contactName
    expect(exec.calls[0].params).toContain('IT99999'); // vatNumber
    expect(exec.calls[0].params).toContain(true); // contactNameProvided / sectorProvided / vatNumberProvided
    expect(exec.calls[0].params).toContain('tech');
  });

  test('JSON-stringifies contacts when present, passes null otherwise', async () => {
    exec.enqueue({ rows: [baseRow] });
    const baseUpdate: clientsRepo.ClientUpdate = {
      name: null,
      isDisabled: null,
      type: null,
      contacts: [{ fullName: 'A' }],
      clientCode: null,
      address: null,
      addressCountry: null,
      addressState: null,
      addressCap: null,
      addressProvince: null,
      addressCivicNumber: null,
      addressLine: null,
      description: null,
      atecoCode: null,
      website: null,
      fiscalCode: null,
      vatNumber: null,
      vatNumberProvided: false,
      taxCode: null,
      taxCodeProvided: false,
      contactName: null,
      contactNameProvided: false,
      email: null,
      emailProvided: false,
      phone: null,
      phoneProvided: false,
      sector: null,
      sectorProvided: false,
      numberOfEmployees: null,
      numberOfEmployeesProvided: false,
      revenue: null,
      revenueProvided: false,
      officeCountRange: null,
      officeCountRangeProvided: false,
    };
    await clientsRepo.update('c-1', baseUpdate, testDb);
    expect(exec.calls[0].params).toContain('[{"fullName":"A"}]');
  });

  test('returns null when no row was updated', async () => {
    exec.enqueue({ rows: [] });
    const result = await clientsRepo.update(
      'c-x',
      {
        name: null,
        isDisabled: null,
        type: null,
        contacts: null,
        clientCode: null,
        address: null,
        addressCountry: null,
        addressState: null,
        addressCap: null,
        addressProvince: null,
        addressCivicNumber: null,
        addressLine: null,
        description: null,
        atecoCode: null,
        website: null,
        fiscalCode: null,
        vatNumber: null,
        vatNumberProvided: false,
        taxCode: null,
        taxCodeProvided: false,
        contactName: null,
        contactNameProvided: false,
        email: null,
        emailProvided: false,
        phone: null,
        phoneProvided: false,
        sector: null,
        sectorProvided: false,
        numberOfEmployees: null,
        numberOfEmployeesProvided: false,
        revenue: null,
        revenueProvided: false,
        officeCountRange: null,
        officeCountRangeProvided: false,
      },
      testDb,
    );
    expect(result).toBeNull();
  });
});

describe('deleteById', () => {
  test('returns id, name, clientCode when row deleted', async () => {
    exec.enqueue({ rows: [['c-1', 'Acme', 'AC-1']] });
    expect(await clientsRepo.deleteById('c-1', testDb)).toEqual({
      id: 'c-1',
      name: 'Acme',
      clientCode: 'AC-1',
    });
  });

  test('returns null when no row deleted', async () => {
    exec.enqueue({ rows: [] });
    expect(await clientsRepo.deleteById('c-x', testDb)).toBeNull();
  });
});

describe('classifyUniqueViolation', () => {
  test('returns "fiscal_code" for idx_clients_fiscal_code_unique', () => {
    expect(
      clientsRepo.classifyUniqueViolation(makeDbError('23505', 'idx_clients_fiscal_code_unique')),
    ).toBe('fiscal_code');
  });

  test('returns "client_code" for idx_clients_client_code_unique', () => {
    expect(
      clientsRepo.classifyUniqueViolation(makeDbError('23505', 'idx_clients_client_code_unique')),
    ).toBe('client_code');
  });

  test('falls back to detail-text match when constraint name is missing', () => {
    const err = makeDbError('23505');
    err.detail = 'Key (client_code)=(AC-1) already exists.';
    expect(clientsRepo.classifyUniqueViolation(err)).toBe('client_code');
  });

  test('catches all other 23505 violations as "fiscal_code" (legacy fallback)', () => {
    expect(clientsRepo.classifyUniqueViolation(makeDbError('23505', 'some_other_unique'))).toBe(
      'fiscal_code',
    );
  });

  test('returns null when the error is not a unique violation', () => {
    expect(clientsRepo.classifyUniqueViolation(makeDbError('23503'))).toBeNull();
    expect(clientsRepo.classifyUniqueViolation(new Error('boom'))).toBeNull();
    expect(clientsRepo.classifyUniqueViolation(null)).toBeNull();
    expect(clientsRepo.classifyUniqueViolation(undefined)).toBeNull();
  });
});
