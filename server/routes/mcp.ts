import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { type CallToolResult, McpServer, type ServerContext } from '@modelcontextprotocol/server';
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  LightMyRequestResponse,
} from 'fastify';
import { z } from 'zod';
import {
  authenticateMcpToken,
  type McpAuthenticatedUser,
  type McpAuthInfoExtra,
} from '../middleware/mcpAuth.ts';
import * as clientsRepo from '../repositories/clientsRepo.ts';
import type { TimeEntry } from '../repositories/entriesRepo.ts';
import * as notificationsRepo from '../repositories/notificationsRepo.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as suppliersRepo from '../repositories/suppliersRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userHourlyCostPeriodsRepo from '../repositories/userHourlyCostPeriodsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import * as workUnitsRepo from '../repositories/workUnitsRepo.ts';
import { mutationKeyPattern } from '../services/mutation.ts';
import {
  createTimeEntry,
  deleteTimeEntry,
  listTimeEntries,
  MAX_DURATION_HOURS,
  MAX_NOTES_LENGTH,
  sanitizeTimeEntryCosts,
  TimeEntryServiceError,
  updateTimeEntry,
} from '../services/timeEntries.ts';
import {
  canViewAllUsersWithPermissions,
  canViewUserEmailWithPermissions,
  HR_VIEW_PERMISSION_BY_EMPLOYEE_TYPE,
  maskUserResponse,
} from '../services/userVisibility.ts';
import { canReadCosts } from '../utils/actionCatalog.ts';
import { APP_VERSION } from '../utils/app-version.ts';
import { mapWithConcurrency } from '../utils/concurrency.ts';
import { todayLocalDateOnly } from '../utils/date.ts';
import { ATTACHMENT_MAX_BYTES, BRANDING_LOGO_MAX_BYTES } from '../utils/fileStorage.ts';
import { createChildLogger, serializeError } from '../utils/logger.ts';
import { allowsMcpOperation } from '../utils/mcpOperations.ts';
import { encodePathSegment } from '../utils/path-segments.ts';
import { canViewProjectDetails, equivalentPermissionsFor } from '../utils/permissions.ts';
import { projectAmounts } from '../utils/projectEconomics.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { registerInventoryTools } from './inventory-mcp.ts';
import { csvSafe, PERIOD_PRESETS, REPORT_FIELDS, REPORT_GROUPS } from './time-reports.ts';

const mcpLogger = createChildLogger({ module: 'mcp' });

const hasPermission = (user: McpAuthenticatedUser, permission: string) =>
  user.permissions.includes(permission);

const hasAnyPermission = (user: McpAuthenticatedUser, permissions: readonly string[]) =>
  permissions.some((permission) => hasPermission(user, permission));

const CLIENT_LIST_PERMISSIONS = [
  'crm.clients.view',
  'crm.clients_all.view',
  'timesheets.tracker.view',
  'timesheets.tracker_all.view',
  'timesheets.recurring.view',
  'projects.manage.view',
  'projects.manage_all.view',
  'projects.tasks.view',
  'projects.tasks_all.view',
  'sales.client_quotes.view',
  'sales.client_offers.view',
  'accounting.clients_orders.view',
  'accounting.clients_invoices.view',
  'catalog.internal_listing.view',
  'sales.supplier_quotes.view',
] as const;

const SUPPLIER_LIST_PERMISSIONS = [
  'crm.suppliers.view',
  'crm.suppliers_all.view',
  'sales.supplier_quotes.view',
  'accounting.supplier_orders.view',
  'accounting.supplier_invoices.view',
] as const;

const PROJECT_LIST_PERMISSIONS = [
  ...equivalentPermissionsFor('projects.manage', 'view'),
  ...equivalentPermissionsFor('projects.tasks', 'view'),
  ...equivalentPermissionsFor('timesheets.tracker', 'view'),
  'timesheets.ril.view',
  'timesheets.recurring.view',
] as const;

const TASK_LIST_PERMISSIONS = [
  ...equivalentPermissionsFor('projects.tasks', 'view'),
  ...equivalentPermissionsFor('projects.manage', 'view'),
  ...equivalentPermissionsFor('timesheets.tracker', 'view'),
  'timesheets.recurring.view',
] as const;

const USER_HIERARCHY_PERMISSIONS = [
  'administration.user_management.view',
  'administration.user_management_all.view',
  'hr.internal.view',
  'hr.external.view',
  ...equivalentPermissionsFor('timesheets.tracker', 'view'),
  'timesheets.ril.view',
  'timesheets.recurring.view',
  ...equivalentPermissionsFor('projects.manage', 'view'),
  ...equivalentPermissionsFor('projects.tasks', 'view'),
  ...equivalentPermissionsFor('hr.work_units', 'view'),
] as const;

const base64Length = (bytes: number) => 4 * Math.ceil(bytes / 3);
// Largest permitted attachment, plus room for the JSON-RPC envelope and file metadata.
const MCP_BODY_LIMIT = base64Length(ATTACHMENT_MAX_BYTES) + 16 * 1024;

const fileInput = (maxBytes: number) =>
  z.object({
    fileName: z
      .string()
      .min(1)
      .max(255)
      .regex(/^[^/\\\r\n]+$/),
    mimeType: z.string().min(1).max(127).default('application/octet-stream'),
    data: z
      .string()
      .min(1)
      .max(base64Length(maxBytes))
      .describe('File bytes in standard padded base64.'),
  });

const MAX_BULK_TIME_ENTRY_ITEMS = 100;
const MAX_BULK_API_REQUESTS = 25;
const MAX_BULK_CONCURRENCY = 5;
const MAX_API_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_BULK_API_RESPONSE_BYTES = 4 * 1024 * 1024;
const API_RESPONSE_HEADERS = [
  'content-disposition',
  'content-type',
  'etag',
  'last-modified',
  'location',
  'retry-after',
] as const;

const queryPrimitiveSchema = z.union([z.string(), z.number(), z.boolean()]);
const querySchema = z
  .record(
    z.string().min(1).max(128),
    z.union([queryPrimitiveSchema, z.array(queryPrimitiveSchema).max(100)]),
  )
  .optional();

const decodeApiPath = (path: string): string | null => {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
};

const isSafeApiPath = (path: string): boolean => {
  const decoded = decodeApiPath(path);
  if (!decoded?.startsWith('/api/') || /[?#\\]/.test(decoded)) return false;
  if (/%(?:2f|5c)/i.test(path) || /%(?:2f|5c)/i.test(decoded)) return false;
  if (decoded.split('/').some((segment) => segment === '.' || segment === '..')) return false;
  return !/^\/api\/(?:auth|mcp)(?:\/|$)/i.test(decoded);
};

const apiPathSchema = z
  .string()
  .trim()
  .min(6)
  .max(2_048)
  .refine((path) => path.startsWith('/api/'), 'Path must start with /api/')
  .refine((path) => !/[?#\\]/.test(path), 'Put query parameters in the query object')
  .refine(
    isSafeApiPath,
    'Encoded separators, path traversal, authentication endpoints, and MCP endpoints are not allowed',
  );

// Document numbers are opaque business IDs and can contain e.g. a fiscal-year slash.
// Accept a raw ID only in the document slot of these UI routes. The path itself still
// passes the gateway's ordinary validation, including its ban on encoded separators.
const documentRoute =
  /^\/api\/(?:sales\/(?:client-quotes|supplier-quotes|client-offers)|clients-orders|invoices|accounting\/(?:supplier-orders|supplier-invoices))\/\{id\}(?:\/|$)/;
// Zod 4.6 counts Unicode code points for maxLength, matching PostgreSQL varchar(100).
const documentIdSchema = z.string().min(1).max(100);
const requestFields = {
  requestId: z.string().min(1).max(128).optional(),
  path: apiPathSchema,
  documentId: documentIdSchema
    .optional()
    .describe(
      'Raw commercial document ID for the {id} slot in a quote, offer, order or invoice path.',
    ),
  query: querySchema,
};
const validDocumentRoute = ({ path, documentId }: { path: string; documentId?: string }) =>
  documentId === undefined || documentRoute.test(path);
const documentRouteMessage = 'documentId requires a commercial document path with an {id} slot';
const retrieveRequestSchema = z
  .object(requestFields)
  .refine(validDocumentRoute, documentRouteMessage);
const idempotencyKey = z
  .string()
  .regex(new RegExp(mutationKeyPattern))
  .describe('Retry UUID v4. Effective only on operations documenting Idempotency-Key.')
  .optional();
const mutationRequestSchema = z
  .object({
    ...requestFields,
    idempotencyKey,
    method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
    body: z.unknown().optional(),
  })
  .refine(validDocumentRoute, documentRouteMessage);

type RetrieveRequest = z.infer<typeof retrieveRequestSchema>;
type MutationRequest = z.infer<typeof mutationRequestSchema>;
type ApiGatewayRequest = RetrieveRequest & {
  idempotencyKey?: string;
  method: 'GET' | MutationRequest['method'];
  body?: unknown;
};

type ApiGatewayResponse = {
  ok: boolean;
  status: number;
  headers: Record<string, string | string[]>;
  body: unknown;
  encoding?: 'base64';
  bodyTruncated?: true;
  originalBodyBytes?: number;
};

const deleteEntryInput = z.object({
  id: z.string(),
  version: z.number().int().positive().optional(),
  idempotencyKey,
});
const createTimeEntryInputSchema = z.object({
  idempotencyKey,
  date: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  task: z.string(),
  taskId: z
    .string()
    .min(1)
    .nullish()
    .describe('Exact task ID matching projectId and task. Omit for legacy name matching.'),
  notes: z.string().max(MAX_NOTES_LENGTH).optional(),
  duration: z.number().nonnegative().max(MAX_DURATION_HOURS).optional(),
  isPlaceholder: z.boolean().optional(),
  userId: z.string().optional(),
  location: z.string().optional(),
});

const updateTimeEntryInputSchema = z.object({
  idempotencyKey,
  id: z.string(),
  version: z.number().int().positive(),
  duration: z.number().nonnegative().max(MAX_DURATION_HOURS).optional(),
  notes: z.string().max(MAX_NOTES_LENGTH).nullable().optional(),
  isPlaceholder: z.boolean().optional(),
  location: z.string().optional(),
});

const bulkItemsSchema = <T extends z.ZodType>(schema: T) =>
  z.array(schema).min(1).max(MAX_BULK_TIME_ENTRY_ITEMS);

const enforceAny = (
  user: McpAuthenticatedUser,
  permissions: readonly string[],
): CallToolResult | null =>
  hasAnyPermission(user, permissions) ? null : toolError('Insufficient permissions');

const textResult = (text: string, structuredContent?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text }],
  ...(structuredContent ? { structuredContent } : {}),
});

const jsonResult = (structuredContent: Record<string, unknown>): CallToolResult =>
  textResult(JSON.stringify(structuredContent, null, 2), structuredContent);

const toolError = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: message }],
});

const requireUser = (ctx: ServerContext): McpAuthenticatedUser => {
  const user = (ctx.http?.authInfo?.extra as { user?: McpAuthenticatedUser } | undefined)?.user;
  if (!user) throw new Error('MCP authentication context is missing');
  return user;
};

const enforce = (user: McpAuthenticatedUser, permission: string): CallToolResult | null =>
  hasPermission(user, permission) ? null : toolError('Insufficient permissions');

const canViewAllWorkUnits = (user: McpAuthenticatedUser) =>
  hasPermission(user, 'hr.work_units_all.view');

// Cost visibility per row — the two scopes are strictly independent:
//   - own row    → hr.costs.view       (personal-scope)
//   - other row  → hr.costs_all.view   (others-scope, intentionally does NOT subsume own)
// A role wanting to see every user's cost must hold BOTH grants.
const canViewCostFor = (user: McpAuthenticatedUser, targetUserId: string | null | undefined) => {
  if (!targetUserId) return false;
  if (targetUserId === user.id) return hasPermission(user, 'hr.costs.view');
  return hasPermission(user, 'hr.costs_all.view');
};

const sanitizeTimeEntryForUser = (user: McpAuthenticatedUser, entry: TimeEntry) =>
  sanitizeTimeEntryCosts(entry, canReadCosts(user.permissions));

const isEntryError = (err: unknown): err is Error =>
  err instanceof TimeEntryServiceError ||
  (err instanceof Error && 'statusCode' in err && err.statusCode === 409);

const runTimeEntryTool = async (
  operation: () => Promise<Record<string, unknown>>,
): Promise<CallToolResult> => {
  try {
    return jsonResult(await operation());
  } catch (err) {
    if (isEntryError(err)) return toolError(err.message);
    throw err;
  }
};

const runBulkTimeEntryTool = async <T>(
  items: T[],
  operation: (item: T) => Promise<Record<string, unknown>>,
): Promise<CallToolResult> => {
  const results = await mapWithConcurrency(
    items,
    MAX_BULK_CONCURRENCY,
    async (item, index): Promise<Record<string, unknown>> => {
      try {
        return { index, success: true, ...(await operation(item)) };
      } catch (err) {
        if (isEntryError(err)) {
          return { index, success: false, error: err.message };
        }
        mcpLogger.error(
          { err: serializeError(err), index },
          'Unexpected failure in MCP bulk time-entry operation',
        );
        return { index, success: false, error: 'Unexpected internal error' };
      }
    },
  );
  const succeeded = results.filter((result) => result.success).length;

  return jsonResult({
    summary: {
      requested: items.length,
      succeeded,
      failed: items.length - succeeded,
    },
    results,
  });
};

const requireMcpAuth = (
  ctx: ServerContext,
): {
  clientIp: string;
  rawToken: string;
  tokenScope: McpAuthInfoExtra['tokenScope'];
} => {
  const authInfo = ctx.http?.authInfo;
  const extra = authInfo?.extra as McpAuthInfoExtra | undefined;
  if (!authInfo?.token || !extra?.clientIp || !extra.tokenScope) {
    throw new Error('MCP authentication context is missing');
  }
  return { clientIp: extra.clientIp, rawToken: authInfo.token, tokenScope: extra.tokenScope };
};

const buildApiUrl = ({ path, query, documentId }: RetrieveRequest): string => {
  const resolvedPath =
    documentId === undefined ? path : path.replace('{id}', encodePathSegment(documentId));
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) params.append(key, String(item));
  }
  const queryString = params.toString();
  return queryString ? `${resolvedPath}?${queryString}` : resolvedPath;
};

const injectApi = (
  fastify: FastifyInstance,
  rawToken: string,
  clientIp: string,
  method: ApiGatewayRequest['method'],
  url: string,
  content?: { contentType: string; payload: string | Buffer },
  key?: string,
) =>
  fastify.inject({
    method,
    url,
    remoteAddress: clientIp,
    headers: {
      authorization: `Bearer ${rawToken}`,
      accept: 'application/json, text/plain, */*',
      ...(key && { 'idempotency-key': key }),
      ...(content && { 'content-type': content.contentType }),
    },
    ...(content && { payload: content.payload }),
  });

const formatApiResponse = (
  response: LightMyRequestResponse,
): { response: ApiGatewayResponse; bodyBytes: number } => {
  const headers = Object.fromEntries(
    API_RESPONSE_HEADERS.flatMap((name) => {
      const value = response.headers[name];
      return value === undefined ? [] : [[name, value] as const];
    }),
  );
  const ok = response.statusCode >= 200 && response.statusCode < 300;

  if (response.rawPayload.byteLength > MAX_API_RESPONSE_BYTES) {
    const body = {
      warning: `API response body omitted because it exceeds the ${MAX_API_RESPONSE_BYTES}-byte MCP limit; narrow retrievals with route filters or pagination`,
      targetRequestSucceeded: ok,
    };
    return {
      response: {
        ok,
        status: response.statusCode,
        headers,
        body,
        bodyTruncated: true,
        originalBodyBytes: response.rawPayload.byteLength,
      },
      bodyBytes: Buffer.byteLength(JSON.stringify(body)),
    };
  }

  const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
  let body: unknown;
  let encoding: ApiGatewayResponse['encoding'];

  if (response.rawPayload.byteLength === 0) {
    body = null;
  } else if (contentType.includes('json')) {
    try {
      body = response.body ? JSON.parse(response.body) : null;
    } catch {
      body = response.body;
    }
  } else if (contentType.startsWith('text/') || contentType.includes('xml')) {
    body = response.body;
  } else {
    body = response.rawPayload.toString('base64');
    encoding = 'base64';
  }

  return {
    response: {
      ok,
      status: response.statusCode,
      headers,
      body,
      ...(encoding ? { encoding } : {}),
    },
    bodyBytes: Buffer.byteLength(typeof body === 'string' ? body : (JSON.stringify(body) ?? '')),
  };
};

const runApiRequest = async (
  fastify: FastifyInstance,
  rawToken: string,
  clientIp: string,
  request: ApiGatewayRequest,
) =>
  formatApiResponse(
    await injectApi(
      fastify,
      rawToken,
      clientIp,
      request.method,
      buildApiUrl(request),
      request.body === undefined
        ? undefined
        : { contentType: 'application/json', payload: JSON.stringify(request.body) },
      request.idempotencyKey,
    ),
  );

const domainResult = (response: ApiGatewayResponse): CallToolResult => ({
  ...jsonResult(response),
  ...(!response.ok && { isError: true }),
});

// Keep the original notification tool result while using the browser route's ownership and audit checks.
const updateNotification = async (
  fastify: FastifyInstance,
  ctx: ServerContext,
  id: string,
  method: 'PUT' | 'DELETE',
  key?: string,
) => {
  const { rawToken, clientIp } = requireMcpAuth(ctx);
  const path = `/api/notifications/${encodePathSegment(id)}${method === 'PUT' ? '/read' : ''}`;
  const response = await injectApi(fastify, rawToken, clientIp, method, path, undefined, key);
  if (response.statusCode >= 400) {
    const body = response.json<{ error?: string; message?: string }>();
    return toolError(body.error ?? body.message ?? response.statusMessage);
  }
  return jsonResult({ success: true });
};

const uploadFile = async (
  fastify: FastifyInstance,
  ctx: ServerContext,
  path: string,
  file: { fileName: string; mimeType: string; data: string },
  maxBytes: number,
  key?: string,
) => {
  const { rawToken, clientIp, tokenScope } = requireMcpAuth(ctx);
  if (tokenScope === 'read_only') return toolError('MCP token is read-only');
  const bytes = Buffer.from(file.data, 'base64');
  if (bytes.length > maxBytes || bytes.toString('base64') !== file.data)
    return toolError('Invalid base64 or file exceeds the upload limit');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: file.mimeType }), file.fileName);
  const multipart = new Response(form);
  const contentType = multipart.headers.get('content-type');
  if (!contentType) return toolError('Could not encode the file as multipart form data');
  const response = await injectApi(
    fastify,
    rawToken,
    clientIp,
    'POST',
    path,
    {
      contentType,
      payload: Buffer.from(await multipart.arrayBuffer()),
    },
    key,
  );
  return domainResult(formatApiResponse(response).response);
};

const runBulkApiRequests = async (
  fastify: FastifyInstance,
  rawToken: string,
  clientIp: string,
  requests: ApiGatewayRequest[],
): Promise<CallToolResult> => {
  const executed = await mapWithConcurrency(
    requests,
    MAX_BULK_CONCURRENCY,
    async (request, index) => ({
      index,
      request,
      ...(await runApiRequest(fastify, rawToken, clientIp, request)),
    }),
  );
  let retainedBodyBytes = 0;
  const results = executed.map(({ index, request, response, bodyBytes }) => {
    const exceedsBulkLimit =
      !response.bodyTruncated && retainedBodyBytes + bodyBytes > MAX_BULK_API_RESPONSE_BYTES;
    if (!exceedsBulkLimit) retainedBodyBytes += bodyBytes;

    const boundedResponse: ApiGatewayResponse = exceedsBulkLimit
      ? {
          ok: response.ok,
          status: response.status,
          headers: response.headers,
          body: {
            warning: `API response body omitted because the batch exceeds the ${MAX_BULK_API_RESPONSE_BYTES}-byte aggregate MCP limit; split the batch or narrow retrievals`,
            targetRequestSucceeded: response.ok,
          },
          bodyTruncated: true,
          originalBodyBytes: bodyBytes,
        }
      : response;

    return {
      index,
      ...(request.requestId ? { requestId: request.requestId } : {}),
      ...boundedResponse,
    };
  });
  const succeeded = results.filter((result) => result.ok).length;
  return jsonResult({
    summary: {
      requested: requests.length,
      succeeded,
      failed: requests.length - succeeded,
    },
    results,
  });
};

type OpenApiOperation = {
  description?: string;
  operationId?: string;
  summary?: string;
  tags?: string[];
};

type OpenApiDocument = {
  paths?: Record<string, Partial<Record<string, OpenApiOperation>>>;
};

const listApiOperations = (
  fastify: FastifyInstance,
  options: { limit: number; offset: number; search?: string },
) => {
  if (typeof fastify.swagger !== 'function') throw new Error('OpenAPI catalog is unavailable');

  const search = options.search?.trim().toLowerCase();
  const spec = fastify.swagger() as unknown as OpenApiDocument;
  const operations = Object.entries(spec.paths ?? {}).flatMap(([path, pathItem]) => {
    return Object.entries(pathItem as Partial<Record<string, OpenApiOperation>>).flatMap(
      ([method, operation]) => {
        if (!allowsMcpOperation(method, path) || !operation) return [];
        const item = {
          method: method.toUpperCase(),
          path,
          ...(operation.operationId ? { operationId: operation.operationId } : {}),
          ...(operation.summary ? { summary: operation.summary } : {}),
          ...(operation.description ? { description: operation.description } : {}),
          ...(operation.tags ? { tags: operation.tags } : {}),
        };
        if (search && !JSON.stringify(item).toLowerCase().includes(search)) return [];
        return [item];
      },
    );
  });

  return {
    total: operations.length,
    offset: options.offset,
    limit: options.limit,
    operations: operations.slice(options.offset, options.offset + options.limit),
  };
};

const selection = z.strictObject({
  resource: z.enum([
    'clients',
    'suppliers',
    'projects',
    'tasks',
    'products',
    'v2/product-packages',
    'sales/client-quotes',
    'sales/supplier-quotes',
    'sales/client-offers',
    'clients-orders',
    'accounting/supplier-orders',
    'invoices',
    'accounting/supplier-invoices',
    'work-units',
    'projects/resales',
    'inventory/subscriptions',
    'inventory/assets',
    'inventory/me/assets',
    'inventory/archive',
  ]),
  id: z.string().min(1).max(100).optional(),
  search: z.string().trim().min(1).max(255).optional(),
  query: querySchema,
  limit: z.number().int().min(1).max(500).default(50),
  offset: z.number().int().nonnegative().default(0),
});
const crm = z.enum(['clients', 'suppliers']);
const crmRecord = z.record(z.string(), z.unknown());
const crmId = z.string().trim().min(1).max(100);
const documents = [
  {
    name: 'quotes',
    title: 'Quotes',
    sources: [
      ['sales.client_quotes.view', 'sales/client-quotes', 'clientQuotes', 'includesClientQuotes'],
      [
        'sales.supplier_quotes.view',
        'sales/supplier-quotes',
        'supplierQuotes',
        'includesSupplierQuotes',
      ],
    ],
  },
  {
    name: 'offers',
    title: 'Offers',
    sources: [['sales.client_offers.view', 'sales/client-offers', 'offers', null]],
  },
  {
    name: 'orders',
    title: 'Orders',
    sources: [
      ['accounting.clients_orders.view', 'clients-orders', 'clientOrders', 'includesClientOrders'],
      [
        'accounting.supplier_orders.view',
        'accounting/supplier-orders',
        'supplierOrders',
        'includesSupplierOrders',
      ],
    ],
  },
  {
    name: 'invoices',
    title: 'Invoices',
    sources: [
      ['accounting.clients_invoices.view', 'invoices', 'clientInvoices', 'includesClientInvoices'],
      [
        'accounting.supplier_invoices.view',
        'accounting/supplier-invoices',
        'supplierInvoices',
        'includesSupplierInvoices',
      ],
    ],
  },
] as const;

const operationTool = (method: string, path: string) => {
  if (method === 'GET') return 'praetor_retrieve';
  if (method === 'POST') {
    if (path.startsWith('/api/reports/time-report/')) return 'praetor_time_report';
    if (path === '/api/branding/logo') return 'praetor_upload_branding_logo';
    if (path.endsWith('/attachments')) return 'praetor_upload_supplier_quote_attachment';
  }
  return 'praetor_mutate';
};

const buildServer = (fastify: FastifyInstance) => {
  const server = new McpServer(
    { name: 'praetor', version: APP_VERSION },
    {
      instructions:
        'Use Praetor tools to inspect and update ERP data. Tool results are scoped to the authenticated MCP token user and their current Praetor role permissions. Use dedicated file tools for supplier quote attachments and the company logo, and praetor_time_report for time reports. Use praetor_search_records for scoped searches, praetor_list_api_operations and praetor_describe_operation for REST contracts, praetor_retrieve for GET operations, and praetor_mutate only for explicitly requested writes.',
    },
  );

  const callApi = async (ctx: ServerContext, request: ApiGatewayRequest) => {
    const { rawToken, clientIp, tokenScope } = requireMcpAuth(ctx);
    if (request.method !== 'GET' && tokenScope === 'read_only')
      return toolError('MCP token is read-only');
    return domainResult((await runApiRequest(fastify, rawToken, clientIp, request)).response);
  };
  server.registerTool(
    'praetor_describe_operation',
    {
      description:
        'Look up the exact OpenAPI path template and method from praetor_list_api_operations. Returns parameters, JSON or multipart body and response contracts. Permissions and row scope still apply.',
      annotations: { readOnlyHint: true },
      inputSchema: z.strictObject({
        path: apiPathSchema,
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      }),
    },
    async ({ path, method }) => {
      if (!allowsMcpOperation(method, path)) return toolError('Unknown business operation');
      const spec = fastify.swagger() as unknown as OpenApiDocument;
      const operation =
        spec.paths?.[path]?.[method.toLowerCase()] ??
        spec.paths?.[path + '/']?.[method.toLowerCase()];
      if (!operation) return toolError('Unknown business operation');
      const tool = operationTool(method, path);
      return jsonResult({
        ...operation,
        path,
        method,
        scope: method === 'GET' || tool === 'praetor_time_report' ? 'read_only' : 'full',
        tool,
      });
    },
  );
  const selectRecords = async (
    ctx: ServerContext,
    { resource, id, search, query, limit, offset }: z.infer<typeof selection>,
    csv: boolean,
  ) => {
    if (csv && !hasPermission(requireUser(ctx), 'access.tables.export'))
      return toolError('Insufficient permissions');
    const archive = resource === 'inventory/archive';
    const paged = archive || resource === 'inventory/me/assets';
    if (paged && limit > 50) return toolError('Inventory pages accept up to 50 records');
    if (archive && (id !== undefined || query !== undefined))
      return toolError('Use search, limit and offset for archive records');
    if (
      paged &&
      query &&
      ['search', 'id', 'limit', 'offset'].some((key) => Object.hasOwn(query, key))
    )
      return toolError('Pass search, id, limit and offset outside query');
    const { rawToken, clientIp } = requireMcpAuth(ctx);
    const { response } = await runApiRequest(fastify, rawToken, clientIp, {
      method: 'GET',
      path: '/api/' + resource,
      query: paged
        ? { ...query, ...(id && { id }), ...(search && { search }), limit, offset }
        : query,
    });
    if (!response.ok || response.bodyTruncated) return domainResult(response);
    // Archive and assignment APIs already filter and page before serialization.
    // Only export the records, never the sibling flags, people or catalogs.
    const body = response.body as { items?: unknown; assets?: unknown; nextOffset: number | null };
    const records = archive
      ? body?.items
      : resource.endsWith('/assets')
        ? body?.assets
        : response.body;
    if (!Array.isArray(records)) return toolError('Expected a list response');
    const rows = records as Record<string, unknown>[];
    const term = search?.toLowerCase();
    const matches = paged
      ? rows
      : rows.filter(
          (row) =>
            (id === undefined || row.id === id) &&
            (!term ||
              Object.values(row).some(
                (value) =>
                  value !== null &&
                  typeof value !== 'object' &&
                  String(value).toLowerCase().includes(term),
              )),
        );
    const items = paged ? matches : matches.slice(offset, offset + limit);
    const page = {
      ...(paged ? {} : { total: matches.length }),
      offset,
      limit,
      nextOffset: paged ? body.nextOffset : offset + limit < matches.length ? offset + limit : null,
    };
    if (!csv) return jsonResult({ ...page, items });
    const columns = [...new Set(items.flatMap((item) => Object.keys(item)))];
    const lines = columns.length ? [columns.map(csvSafe).join(',')] : [];
    for (const item of items)
      lines.push(
        columns
          .map((key) => {
            const value = item[key];
            return csvSafe(value && typeof value === 'object' ? JSON.stringify(value) : value);
          })
          .join(','),
      );
    const output = lines.join('\r\n');
    if (Buffer.byteLength(output) > MAX_API_RESPONSE_BYTES)
      return toolError('CSV too large. Reduce limit.');
    return jsonResult({ ...page, csv: output });
  };
  server.registerTool(
    'praetor_search_records',
    {
      description:
        'Search visible top-level fields case-insensitively or select by exact id. Use inventory/archive with search only, or inventory/me/assets for assigned items (both max 50, no total). API query filters apply first. Follow nextOffset for more results. The source response must fit 2 MiB.',
      inputSchema: selection,
      annotations: { readOnlyHint: true },
    },
    async (args, ctx) => selectRecords(ctx, args, false),
  );
  server.registerTool(
    'praetor_export_records',
    {
      description:
        'Export one page of praetor_search_records as quoted CSV with a header. Requires access.tables.export and list access. Nested values are JSON. Inventory archive and personal assignment pages allow at most 50. Follow nextOffset.',
      inputSchema: selection,
      annotations: { readOnlyHint: true },
    },
    async (args, ctx) => selectRecords(ctx, args, true),
  );
  server.registerTool(
    'praetor_save_crm_record',
    {
      description:
        'Create a CRM record or update by id. Pass the API fields in record. Check praetor_describe_operation for the POST or PUT contract.',
      inputSchema: z.strictObject({ resource: crm, id: crmId.optional(), record: crmRecord }),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async ({ resource, id, record }, ctx) =>
      callApi(ctx, {
        method: id ? 'PUT' : 'POST',
        path: '/api/' + resource + (id ? '/' + encodePathSegment(id) : ''),
        body: record,
      }),
  );
  server.registerTool(
    'praetor_delete_crm_record',
    {
      description:
        'Delete a client or supplier by exact ID after confirmation. The API checks references and scope.',
      inputSchema: z.strictObject({ resource: crm, id: crmId }),
      annotations: { destructiveHint: true },
    },
    async ({ resource, id }, ctx) =>
      callApi(ctx, { method: 'DELETE', path: '/api/' + resource + '/' + encodePathSegment(id) }),
  );
  server.registerTool(
    'praetor_import_crm',
    {
      description:
        'Submit 1–500 parsed client or supplier rows to the bulk API with create and import permissions. Inspect individual row results even on HTTP success.',
      inputSchema: z.strictObject({ resource: crm, rows: z.array(crmRecord).min(1).max(500) }),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async ({ resource, rows }, ctx) =>
      callApi(ctx, {
        method: 'POST',
        path: '/api/' + resource + '/bulk',
        body: { [resource]: rows },
      }),
  );
  server.registerTool(
    'praetor_my_inventory',
    {
      description:
        'Read my current assignments and selected flags even if I can also view the whole register. Requires inventory.own_assets.view.',
      inputSchema: z.strictObject({
        search: z.string().max(255).optional(),
        id: z.string().min(1).max(50).optional(),
        type: z.string().min(1).max(50).optional(),
        expiry: z.enum(['expired', 'soon', 'later', 'none']).optional(),
        limit: z.number().int().min(1).max(50).default(25),
        offset: z.number().int().min(0).max(2147483647).default(0),
      }),
      annotations: { readOnlyHint: true },
    },
    async (query, ctx) => callApi(ctx, { method: 'GET', path: '/api/inventory/me/assets', query }),
  );
  server.registerTool(
    'praetor_mark_all_notifications_read',
    {
      description:
        'Mark all notifications in my own inbox as read. Reuse idempotencyKey on retries within 24 hours.',
      inputSchema: z.object({ idempotencyKey }),
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async (args, ctx) =>
      callApi(ctx, { ...args, method: 'PUT', path: '/api/notifications/read-all' }),
  );

  registerInventoryTools(server, {
    readOnly: (ctx) => requireMcpAuth(ctx).tokenScope === 'read_only',
    requireUser,
    jsonResult,
    toolError,
    mutate: (ctx, method, path, body, idempotencyKey) =>
      callApi(ctx, { method, path: '/api/inventory/' + path, body, idempotencyKey }),
  });

  server.registerTool(
    'praetor_get_current_user',
    {
      title: 'Get Current User',
      description: 'Return the authenticated Praetor user and granted permissions.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      return jsonResult({ user });
    },
  );

  server.registerTool(
    'praetor_list_api_operations',
    {
      title: 'List API Operations',
      description:
        'Discover Praetor REST operations that can be called through the generic MCP retrieval and mutation tools. Actual access is always decided by the target route using the current token permissions.',
      inputSchema: z.object({
        search: z.string().max(200).optional(),
        offset: z.number().int().nonnegative().default(0),
        limit: z.number().int().positive().max(500).default(100),
      }),
      annotations: { readOnlyHint: true },
    },
    async (args, ctx) => {
      const user = requireUser(ctx);
      try {
        return jsonResult({
          ...listApiOperations(fastify, args),
          grantedPermissions: user.permissions,
        });
      } catch (err) {
        return toolError(err instanceof Error ? err.message : 'OpenAPI catalog is unavailable');
      }
    },
  );

  server.registerTool(
    'praetor_retrieve',
    {
      title: 'Retrieve API Data',
      description:
        'Call a listed business JSON, text, or file GET route under /api using the authenticated MCP token. The target route applies the same permission and row-scope checks as the Praetor app.',
      inputSchema: retrieveRequestSchema,
      annotations: { readOnlyHint: true },
    },
    async (request, ctx) => {
      const { clientIp, rawToken } = requireMcpAuth(ctx);
      return jsonResult({
        ...(request.requestId ? { requestId: request.requestId } : {}),
        ...(await runApiRequest(fastify, rawToken, clientIp, { ...request, method: 'GET' }))
          .response,
      });
    },
  );

  server.registerTool(
    'praetor_bulk_retrieve',
    {
      title: 'Bulk Retrieve API Data',
      description:
        'Call up to 25 GET routes in one MCP request. Results preserve input order and report success or failure independently for each retrieval.',
      inputSchema: z.object({
        requests: z.array(retrieveRequestSchema).min(1).max(MAX_BULK_API_REQUESTS),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ requests }, ctx) => {
      if (!hasPermission(requireUser(ctx), 'access.mcp.bulk'))
        return toolError('Insufficient permissions');
      const { clientIp, rawToken } = requireMcpAuth(ctx);
      return runBulkApiRequests(
        fastify,
        rawToken,
        clientIp,
        requests.map((request) => ({ ...request, method: 'GET' })),
      );
    },
  );

  server.registerTool(
    'praetor_mutate',
    {
      title: 'Mutate API Data',
      description:
        'Call a listed business POST, PUT, PATCH, or DELETE route under /api using the authenticated full-access MCP token. The target route remains authoritative for permissions, validation, row scope, audit logging, and conflicts.',
      inputSchema: mutationRequestSchema,
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async (request, ctx) => {
      const { clientIp, rawToken, tokenScope } = requireMcpAuth(ctx);
      if (tokenScope === 'read_only') return toolError('MCP token is read-only');
      return jsonResult({
        ...(request.requestId ? { requestId: request.requestId } : {}),
        ...(await runApiRequest(fastify, rawToken, clientIp, request)).response,
      });
    },
  );

  server.registerTool(
    'praetor_bulk_mutate',
    {
      title: 'Bulk Mutate API Data',
      description:
        'Call up to 25 POST, PUT, PATCH, or DELETE routes in one MCP request. Results preserve input order and report success or failure independently; the batch is not transactional.',
      inputSchema: z.object({
        requests: z.array(mutationRequestSchema).min(1).max(MAX_BULK_API_REQUESTS),
      }),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async ({ requests }, ctx) => {
      if (!hasPermission(requireUser(ctx), 'access.mcp.bulk'))
        return toolError('Insufficient permissions');
      const { clientIp, rawToken, tokenScope } = requireMcpAuth(ctx);
      if (tokenScope === 'read_only') return toolError('MCP token is read-only');
      return runBulkApiRequests(fastify, rawToken, clientIp, requests);
    },
  );

  server.registerTool(
    'praetor_upload_supplier_quote_attachment',
    {
      title: 'Attach File to Supplier Quote',
      description: 'Upload a PDF, XLSX or DOCX to an editable supplier quote (up to 10 MiB).',
      inputSchema: fileInput(ATTACHMENT_MAX_BYTES).extend({
        quoteId: documentIdSchema,
        expectedUpdatedAt: z.number().int().nonnegative().optional(),
        idempotencyKey,
      }),
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async ({ quoteId, expectedUpdatedAt, idempotencyKey: key, ...file }, ctx) =>
      uploadFile(
        fastify,
        ctx,
        `/api/sales/supplier-quotes/${encodePathSegment(quoteId)}/attachments` +
          (expectedUpdatedAt === undefined ? '' : '?expectedUpdatedAt=' + expectedUpdatedAt),
        file,
        ATTACHMENT_MAX_BYTES,
        key,
      ),
  );

  server.registerTool(
    'praetor_download_supplier_quote_attachment',
    {
      title: 'Download Supplier Quote Attachment',
      description:
        'Return the complete attachment as an embedded MCP resource, including files above the generic GET response limit.',
      inputSchema: z.object({
        quoteId: documentIdSchema,
        attachmentId: z.string().min(1).max(100),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ quoteId, attachmentId }, ctx) => {
      const { rawToken, clientIp } = requireMcpAuth(ctx);
      const path = `/api/sales/supplier-quotes/${encodePathSegment(quoteId)}/attachments/${encodePathSegment(attachmentId)}/download`;
      const file = await injectApi(fastify, rawToken, clientIp, 'GET', path);
      if (file.statusCode !== 200) return domainResult(formatApiResponse(file).response);
      if (file.rawPayload.length > ATTACHMENT_MAX_BYTES)
        return toolError('Attachment exceeds the application file limit');
      return {
        content: [
          {
            type: 'resource',
            resource: {
              uri: `praetor:${path}`,
              mimeType: String(file.headers['content-type']),
              blob: file.rawPayload.toString('base64'),
            },
          },
        ],
      };
    },
  );

  server.registerTool(
    'praetor_upload_branding_logo',
    {
      title: 'Upload Company Logo',
      description: 'Replace the company logo with a PNG, JPEG, WEBP or SVG file (up to 2 MiB).',
      inputSchema: fileInput(BRANDING_LOGO_MAX_BYTES),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async (file, ctx) =>
      uploadFile(fastify, ctx, '/api/branding/logo', file, BRANDING_LOGO_MAX_BYTES),
  );

  server.registerTool(
    'praetor_time_report',
    {
      title: 'Generate Time Report',
      description:
        'Generate a scoped time report as JSON or export CSV. Use /api/reports/time-report/options to discover accessible filters. Dates are inclusive.',
      inputSchema: z.object({
        definition: z.object({
          periodPreset: z.enum(PERIOD_PRESETS).default('custom'),
          fromDate: z.string(),
          toDate: z.string(),
          userIds: z.array(z.string()).default([]),
          projectIds: z.array(z.string()).default([]),
          clientId: z.string().nullable().default(null),
          task: z
            .object({ projectId: z.string(), taskId: z.string().nullable(), name: z.string() })
            .nullable()
            .default(null),
          fields: z.array(z.enum(REPORT_FIELDS)).default(['duration']),
          groupBy: z.array(z.enum(REPORT_GROUPS)).default([]),
          totalsOnly: z.boolean().default(false),
          noteContains: z.string().default(''),
        }),
        format: z.enum(['json', 'csv']).default('json'),
        language: z.enum(['it', 'en']).default('it'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ definition, format, language }, ctx) => {
      const { rawToken, clientIp } = requireMcpAuth(ctx);
      const csv = format === 'csv';
      const { response } = await runApiRequest(fastify, rawToken, clientIp, {
        method: 'POST',
        path: csv ? '/api/reports/time-report/export.csv' : '/api/reports/time-report/generate',
        body: csv ? { definition, language } : definition,
      });
      return domainResult(response);
    },
  );

  server.registerTool(
    'praetor_list_clients',
    {
      title: 'List Clients',
      description:
        'List visible CRM clients. With CRM detail access, includes classificationId and classification. Discover choices via praetor_retrieve at /api/clients/classifications. Use classificationId in client writes via praetor_mutate.',
      inputSchema: z.object({
        classificationId: z
          .string()
          .min(1)
          .max(50)
          .regex(/^[a-z0-9-]+$/)
          .optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ classificationId }, ctx) => {
      const user = requireUser(ctx);
      const denied = enforceAny(user, CLIENT_LIST_PERMISSIONS);
      if (denied) return denied;
      const canViewClientDetails = hasPermission(user, 'crm.clients.view');
      if (classificationId && !canViewClientDetails)
        return toolError('Client details permission required');
      const clients = await clientsRepo.list(
        hasPermission(user, 'crm.clients_all.view')
          ? { canViewAllClients: true, classificationId }
          : { canViewAllClients: false, userId: user.id, classificationId },
      );
      return jsonResult({
        clients: clients.map((client) =>
          canViewClientDetails ? client : { id: client.id, name: client.name, description: null },
        ),
      });
    },
  );

  server.registerTool(
    'praetor_list_suppliers',
    {
      title: 'List Suppliers',
      description:
        'List suppliers visible to the authenticated user. Full details require crm.suppliers_all.view; other authorized callers receive selector fields only.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      const denied = enforceAny(user, SUPPLIER_LIST_PERMISSIONS);
      if (denied) return denied;
      const suppliers = hasPermission(user, 'crm.suppliers_all.view')
        ? await suppliersRepo.listAll()
        : await suppliersRepo.listOptions();
      return jsonResult({ suppliers });
    },
  );

  server.registerTool(
    'praetor_list_projects',
    {
      title: 'List Projects',
      description: 'List projects visible to the authenticated user.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      const denied = enforceAny(user, PROJECT_LIST_PERMISSIONS);
      if (denied) return denied;
      const projects = hasPermission(user, 'projects.manage_all.view')
        ? await projectsRepo.listAll()
        : await projectsRepo.listForUser(user.id);
      const visibleProjects = canViewProjectDetails(user.permissions)
        ? projects.map((project) => projectAmounts(project, user.permissions))
        : projects.map(projectsRepo.toProjectSummary);
      return jsonResult({ projects: visibleProjects });
    },
  );

  server.registerTool(
    'praetor_list_tasks',
    {
      title: 'List Tasks',
      description: 'List project tasks visible to the authenticated user.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      const denied = enforceAny(user, TASK_LIST_PERMISSIONS);
      if (denied) return denied;
      const tasks = hasPermission(user, 'projects.tasks_all.view')
        ? await tasksRepo.listAll()
        : await tasksRepo.listForUser(user.id);
      return jsonResult({ tasks: tasks.map((task) => projectAmounts(task, user.permissions)) });
    },
  );

  // Preserve the combined MCP envelopes, but use the same projections as the app
  // (including candidate selection, effective status and scoped project counts).
  for (const { name, title, sources } of documents) {
    server.registerTool(
      'praetor_list_' + name,
      {
        title: 'List ' + title,
        description:
          'List visible ' + name + ' using the application’s document permissions and projections.',
        annotations: { readOnlyHint: true },
      },
      async (ctx) => {
        const user = requireUser(ctx);
        const visible = sources.filter(([permission]) => hasPermission(user, permission));
        if (!visible.length) return toolError('Insufficient permissions');
        const { rawToken, clientIp } = requireMcpAuth(ctx);
        const results = await Promise.all(
          visible.map(async ([, path, key]) => ({
            key,
            response: await injectApi(fastify, rawToken, clientIp, 'GET', '/api/' + path),
          })),
        );
        const output: Record<string, unknown> = {};
        const scope: Record<string, boolean> = {};
        for (const [permission, , key, flag] of sources) {
          output[key] = [];
          if (flag) scope[flag] = hasPermission(user, permission);
        }
        for (const { key, response } of results) {
          if (response.statusCode !== 200)
            return domainResult(formatApiResponse(response).response);
          output[key] = response.json();
        }
        if (Object.keys(scope).length) output.scope = scope;
        return jsonResult(output);
      },
    );
  }

  server.registerTool(
    'praetor_get_users_hierarchy',
    {
      title: 'Get Users Hierarchy',
      description:
        'Return permission-scoped users and visible work-unit hierarchy, including managers and member user IDs.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      const denied = enforceAny(user, USER_HIERARCHY_PERMISSIONS);
      if (denied) return denied;

      const hasWorkUnitsView = hasAnyPermission(
        user,
        equivalentPermissionsFor('hr.work_units', 'view'),
      );
      // `hasCostsView` reflects ONLY the cross-user grant — the truthful meaning
      // of `scope.includesCosts` below is "can the client trust every row's
      // costPerHour to be populated?". With the explicit-split semantics, a
      // caller with only `hr.costs.view` sees their own cost but no others',
      // so `includesCosts` is correctly `false` for them. Per-row masking is
      // handled by canViewCostFor inside the .map.
      const hasCostsView = hasPermission(user, 'hr.costs_all.view');
      const hasUserManagementView = hasPermission(user, 'administration.user_management.view');
      const hasAllUsersView = canViewAllUsersWithPermissions(user.permissions);
      const hasAllWorkUnitsView = canViewAllWorkUnits(user);
      const hasAllEmailView =
        hasPermission(user, 'administration.user_management_all.view') ||
        hasPermission(user, 'administration.user_management.view');

      const users = hasAllUsersView
        ? await usersRepo.listAllForAdmin()
        : await usersRepo.listScopedForManager(user.id, {
            canViewManagedUsers:
              hasPermission(user, 'timesheets.tracker.view') ||
              hasWorkUnitsView ||
              hasUserManagementView,
            canViewInternal: hasPermission(user, 'hr.internal.view'),
            canViewExternal: hasPermission(user, 'hr.external.view'),
          });

      const visibleCostUserIds = users.reduce<string[]>((ids, entry) => {
        if (canViewCostFor(user, entry.id)) ids.push(entry.id);
        return ids;
      }, []);
      const currentCosts = await userHourlyCostPeriodsRepo.listCostsForDate(
        visibleCostUserIds,
        todayLocalDateOnly(),
      );
      const visibleWorkUnits = hasWorkUnitsView
        ? hasAllWorkUnitsView
          ? await workUnitsRepo.listAll()
          : await workUnitsRepo.listManagedBy(user.id)
        : [];

      return jsonResult({
        users: users.map((entry) =>
          maskUserResponse(
            { ...entry, costPerHour: currentCosts.get(entry.id) ?? entry.costPerHour },
            {
              canViewCosts: canViewCostFor(user, entry.id),
              canViewEmails: canViewUserEmailWithPermissions(user.permissions, entry.employeeType),
              canViewHrDetails: hasPermission(
                user,
                HR_VIEW_PERMISSION_BY_EMPLOYEE_TYPE[entry.employeeType],
              ),
            },
          ),
        ),
        // Expose only member user IDs, derived from the members the repo already returns
        // (no second user_work_units query). The member display names are deliberately
        // dropped here — they would bypass the per-user `maskUserResponse` scoping applied to
        // `users` above.
        workUnits: visibleWorkUnits.map(({ members, ...unit }) => ({
          ...unit,
          userIds: members.map((member) => member.id),
        })),
        scope: {
          canViewAllUsers: hasAllUsersView,
          canViewAllWorkUnits: hasAllWorkUnitsView,
          canViewWorkUnits: hasWorkUnitsView,
          includesCosts: hasCostsView,
          includesEmails: hasAllEmailView,
        },
      });
    },
  );

  server.registerTool(
    'praetor_list_time_entries',
    {
      title: 'List Time Entries',
      description: 'List time entries visible to the authenticated user.',
      inputSchema: z.object({
        userId: z.string().optional(),
        limit: z.number().int().positive().max(500).optional(),
        cursor: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async (args, ctx) => {
      const user = requireUser(ctx);
      return runTimeEntryTool(async () => {
        const result = await listTimeEntries(user, args);
        return {
          ...result,
          entries: result.entries.map((entry) => sanitizeTimeEntryForUser(user, entry)),
        };
      });
    },
  );

  server.registerTool(
    'praetor_create_time_entry',
    {
      title: 'Create Time Entry',
      description: 'Create a time entry using the same validation and permissions as the app.',
      inputSchema: createTimeEntryInputSchema,
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async (args, ctx) => {
      const user = requireUser(ctx);
      return runTimeEntryTool(async () => ({
        entry: sanitizeTimeEntryForUser(
          user,
          await createTimeEntry(user, args, args.idempotencyKey),
        ),
      }));
    },
  );

  server.registerTool(
    'praetor_bulk_create_time_entries',
    {
      title: 'Bulk Create Time Entries',
      description:
        'Create multiple time entries with per-item results using the same validation and permissions as the app.',
      inputSchema: z.object({
        entries: bulkItemsSchema(createTimeEntryInputSchema),
      }),
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async ({ entries }, ctx) => {
      if (!hasPermission(requireUser(ctx), 'access.mcp.bulk'))
        return toolError('Insufficient permissions');
      const user = requireUser(ctx);
      return runBulkTimeEntryTool(entries, async (entry) => ({
        entry: sanitizeTimeEntryForUser(
          user,
          await createTimeEntry(user, entry, entry.idempotencyKey),
        ),
      }));
    },
  );

  server.registerTool(
    'praetor_update_time_entry',
    {
      title: 'Update Time Entry',
      description:
        'Update duration, notes, placeholder state, or location for a time entry. Requires the current version from praetor_list_time_entries.',
      inputSchema: updateTimeEntryInputSchema,
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async ({ id, ...patch }, ctx) => {
      const user = requireUser(ctx);
      return runTimeEntryTool(async () => ({
        entry: sanitizeTimeEntryForUser(
          user,
          await updateTimeEntry(user, id, patch, patch.idempotencyKey),
        ),
      }));
    },
  );

  server.registerTool(
    'praetor_bulk_update_time_entries',
    {
      title: 'Bulk Update Time Entries',
      description:
        'Update multiple time entries with per-item results using the same validation and permissions as the app. Each item must include the current version from praetor_list_time_entries.',
      inputSchema: z.object({
        entries: bulkItemsSchema(updateTimeEntryInputSchema),
      }),
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async ({ entries }, ctx) => {
      if (!hasPermission(requireUser(ctx), 'access.mcp.bulk'))
        return toolError('Insufficient permissions');
      const user = requireUser(ctx);
      return runBulkTimeEntryTool(entries, async ({ id, ...patch }) => ({
        entry: sanitizeTimeEntryForUser(
          user,
          await updateTimeEntry(user, id, patch, patch.idempotencyKey),
        ),
      }));
    },
  );

  server.registerTool(
    'praetor_delete_time_entry',
    {
      title: 'Delete Time Entry',
      description: 'Delete a time entry visible to the authenticated user.',
      inputSchema: deleteEntryInput,
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async ({ id, ...options }, ctx) => {
      const user = requireUser(ctx);
      return runTimeEntryTool(async () => ({ ...(await deleteTimeEntry(user, id, options)) }));
    },
  );

  server.registerTool(
    'praetor_bulk_delete_time_entries',
    {
      title: 'Bulk Delete Time Entries',
      description:
        'Delete multiple time entries by ID with per-item results using the same permissions as the app.',
      inputSchema: z.object({ ids: bulkItemsSchema(z.union([z.string(), deleteEntryInput])) }),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    async ({ ids }, ctx) => {
      if (!hasPermission(requireUser(ctx), 'access.mcp.bulk'))
        return toolError('Insufficient permissions');
      const user = requireUser(ctx);
      return runBulkTimeEntryTool(ids, async (item) =>
        typeof item === 'string'
          ? deleteTimeEntry(user, item)
          : deleteTimeEntry(user, item.id, item),
      );
    },
  );

  server.registerTool(
    'praetor_list_notifications',
    {
      title: 'List Notifications',
      description: 'List notifications for the authenticated user.',
      annotations: { readOnlyHint: true },
    },
    async (ctx) => {
      const user = requireUser(ctx);
      const denied = enforce(user, 'notifications.view');
      if (denied) return denied;
      return jsonResult(await notificationsRepo.inboxForUser(user.id));
    },
  );

  server.registerTool(
    'praetor_mark_notification_read',
    {
      title: 'Mark Notification Read',
      description: 'Mark one notification as read for the authenticated user.',
      inputSchema: z.object({ id: z.string(), idempotencyKey }),
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ id, idempotencyKey }, ctx) => updateNotification(fastify, ctx, id, 'PUT', idempotencyKey),
  );

  server.registerTool(
    'praetor_delete_notification',
    {
      title: 'Delete Notification',
      description: 'Delete one notification for the authenticated user.',
      inputSchema: z.object({ id: z.string(), idempotencyKey }),
      annotations: { destructiveHint: true, idempotentHint: false },
    },
    ({ id, idempotencyKey }, ctx) => updateNotification(fastify, ctx, id, 'DELETE', idempotencyKey),
  );

  return server;
};

const sendMethodNotAllowed = (reply: FastifyReply) =>
  reply.code(405).send({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed' },
    id: null,
  });

export default async function (fastify: FastifyInstance, _opts: unknown) {
  fastify.post(
    '/',
    {
      bodyLimit: MCP_BODY_LIMIT,
      onRequest: [fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT), authenticateMcpToken],
      schema: {
        hide: true,
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const socket = request.raw.socket as typeof request.raw.socket & {
        destroySoon?: () => void;
      };
      if (socket && typeof socket.destroySoon !== 'function') {
        socket.destroySoon = () => {
          if (!socket.destroyed && typeof socket.destroy === 'function') socket.destroy();
        };
      }

      const transport = new NodeStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: MCP_BODY_LIMIT,
      });
      const mcpServer = buildServer(fastify);
      await mcpServer.connect(transport);
      reply.raw.on('close', () => {
        void transport.close().catch((err) => {
          request.log.warn({ err }, 'Failed to close MCP transport');
        });
      });
      await transport.handleRequest(request.raw, reply.raw, request.body);
    },
  );

  fastify.get('/', { schema: { hide: true } }, async (_request, reply) =>
    sendMethodNotAllowed(reply),
  );
  fastify.delete('/', { schema: { hide: true } }, async (_request, reply) =>
    sendMethodNotAllowed(reply),
  );
}
