import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ASSET_SCOPES, LICENSE_TYPES, PLACEMENTS } from '../db/schema/inventory.ts';
import { RESALE_BILLING_FREQUENCIES } from '../db/schema/resales.ts';
import type { McpAuthenticatedUser } from '../middleware/mcpAuth.ts';
import * as inventory from '../repositories/inventoryRepo.ts';
import { archiveImport } from '../schemas/inventoryArchive.ts';
import { mutationKeyPattern } from '../services/mutation.ts';
import { getUserVisibilityScope } from '../services/userVisibility.ts';
import { encodePathSegment } from '../utils/path-segments.ts';
import { hasPermission } from '../utils/permissions.ts';

const idempotencyKey = z.string().regex(new RegExp(mutationKeyPattern)).optional();
const id = z.string().trim().min(1).max(50);
const text = (max = 255) => z.string().trim().min(1).max(max);
const optional = (max = 255) => z.string().max(max).nullish();
const date = z.iso.date();
const paging = {
  limit: z.number().int().min(1).max(50).default(25),
  offset: z.number().int().min(0).max(2147483647).default(0),
};
const search = { ...paging, search: text().optional(), id: id.optional() };
const filters = {
  ...search,
  expiry: z
    .enum(['expired', 'soon', 'later', 'none'])
    .optional()
    .describe('Soon includes today through day 30. None means no date.'),
};
const purchase = {
  purchasedOn: date.nullish(),
  invoiceNumber: optional(100),
  amount: z.number().nonnegative().max(9999999999999.99).nullish(),
  notes: optional(4000).describe('Never enter credentials or product keys.'),
};
const placement = {
  placement: z.enum(PLACEMENTS),
  effectiveOn: date,
  userId: id.nullish().describe('Visible enabled account for personal use. Omit to release.'),
  recipientId: id.nullish().describe('Configured recipient for a transfer.'),
  destination: optional().describe(
    'Location for internal use. Transfer labels come from the recipient catalog.',
  ),
};
const target = z.strictObject({ id, version: z.number().int().positive() });
const saveTarget = target
  .optional()
  .describe(
    'Omit to create. To replace a record supply its ID and current version, and send the complete record.',
  );
const read = { readOnlyHint: true };
const write = { destructiveHint: true, idempotentHint: false };

type Gateway = {
  readOnly: (ctx: ServerContext) => boolean;
  requireUser: (ctx: ServerContext) => McpAuthenticatedUser;
  jsonResult: (data: Record<string, unknown>) => CallToolResult;
  toolError: (message: string) => CallToolResult;
  mutate: (
    ctx: ServerContext,
    method: 'POST' | 'PUT' | 'DELETE',
    path: string,
    body: unknown,
    idempotencyKey?: string,
  ) => Promise<CallToolResult>;
};
type Page = { limit: number; offset: number };
const scopeFor = (user: McpAuthenticatedUser) => ({
  ...getUserVisibilityScope({ user }),
  viewerId: user.id,
});

export function registerInventoryTools(
  server: McpServer,
  { readOnly, requireUser, jsonResult, toolError, mutate }: Gateway,
) {
  const view = 'inventory.assets.view';
  const own = 'inventory.own_assets.view';
  const page = async (
    ctx: ServerContext,
    permission: string,
    args: Page,
    load: (scope: inventory.Scope, page: Page) => Promise<unknown[] | null>,
    loadOwn?: (viewerId: string, page: Page) => Promise<unknown[]>,
  ) => {
    const user = requireUser(ctx);
    const { limit, offset } = args;
    const window = { limit: limit + 1, offset };
    let rows: unknown[];
    if (hasPermission(user.permissions, permission))
      rows = (await load(scopeFor(user), window)) ?? [];
    else if (permission === view && loadOwn && hasPermission(user.permissions, own))
      rows = await loadOwn(user.id, window);
    else return toolError('Insufficient permissions');
    return jsonResult({
      items: rows.slice(0, limit),
      offset,
      limit,
      nextOffset: rows.length > limit ? offset + limit : null,
    });
  };
  const save = (
    ctx: ServerContext,
    resource: 'assets' | 'subscriptions' | 'options',
    record: object,
    current?: z.infer<typeof target>,
    key?: string,
  ) =>
    current
      ? mutate(
          ctx,
          'PUT',
          resource + '/' + encodePathSegment(current.id),
          {
            ...record,
            version: current.version,
          },
          key,
        )
      : mutate(ctx, 'POST', resource, record, key);

  server.registerTool(
    'praetor_import_asset_archive',
    {
      title: 'Import historical asset records',
      description:
        'Append up to 200 records without creating accounts or changing stock. Use employee names as historical labels. Missing dates are unknown. Requires full people visibility, asset view, history and create.',
      annotations: write,
      inputSchema: archiveImport.extend({ idempotencyKey }),
    },
    async ({ idempotencyKey, ...args }, ctx) =>
      mutate(ctx, 'POST', 'archive', args, idempotencyKey),
  );
  server.registerTool(
    'praetor_list_asset_archive',
    {
      title: 'List imported asset history',
      description:
        'Search historical codes or employees, most recently imported first. Requires full people visibility, asset view and history.',
      annotations: read,
      inputSchema: z.strictObject({ ...paging, search: text().optional() }),
    },
    async (args, ctx) => {
      const user = requireUser(ctx);
      if (
        !scopeFor(user).canViewAllUsers ||
        !hasPermission(user.permissions, 'inventory.assets.history')
      )
        return toolError('Insufficient permissions');
      return page(ctx, view, args, (_, p) => inventory.listArchive({ ...args, ...p }));
    },
  );
  server.registerTool(
    'praetor_list_assets',
    {
      title: 'List internal assets',
      description:
        'Personal access returns current assignments only, without purchase data. Search visible equipment by code, model, brand, serial, internal location or current recipientName. For transfers, destination retains the original name. Type is a catalog ID. Set available=true for unassigned personal assets or false for assigned assets.',
      annotations: read,
      inputSchema: z.strictObject({
        ...filters,
        scope: z
          .enum(ASSET_SCOPES)
          .optional()
          .describe(
            'Internal includes transfers. Personal covers the personal register, limited to current assignments for own-only viewers.',
          ),
        type: id.optional(),
        placement: z.enum(PLACEMENTS).optional(),
        userId: id.optional(),
        available: z.boolean().optional(),
        recipientId: id.optional(),
      }),
    },
    async (args, ctx) =>
      page(
        ctx,
        view,
        args,
        (scope, p) => inventory.findAssets(scope, { ...args, ...p }, args.scope),
        args.scope === 'internal'
          ? undefined
          : (viewerId, p) => inventory.ownAssets(viewerId, { ...args, ...p }),
      ),
  );

  server.registerTool(
    'praetor_get_asset',
    {
      title: 'Get internal asset',
      description:
        'Get one visible asset. For transfers, recipientName is current and destination retains the original name. Personal access omits version, people and purchase data.',
      annotations: read,
      inputSchema: z.strictObject({ id }),
    },
    async ({ id }, ctx) => {
      const user = requireUser(ctx);
      const filter = { id, offset: 0, limit: 1 };
      const results = hasPermission(user.permissions, view)
        ? await inventory.findAssets(scopeFor(user), filter)
        : hasPermission(user.permissions, own)
          ? await inventory.ownAssets(user.id, filter)
          : null;
      if (!results) return toolError('Insufficient permissions');
      const [asset] = results;
      return asset ? jsonResult({ asset }) : toolError('Asset not found');
    },
  );

  server.registerTool(
    'praetor_asset_history',
    {
      title: 'Asset history',
      description:
        'List placement snapshots newest first. Actor and assignee names respect current user visibility.',
      annotations: read,
      inputSchema: z.strictObject({ id, ...paging }),
    },
    async (args, ctx) =>
      hasPermission(requireUser(ctx).permissions, 'inventory.assets.history')
        ? page(ctx, view, args, (scope, p) => inventory.history(scope, args.id, p))
        : toolError('Insufficient permissions'),
  );

  server.registerTool(
    'praetor_save_asset',
    {
      title: 'Save internal asset',
      description:
        'Create or fully replace an asset. Omitted optional fields are cleared on replacement. Use praetor_move_asset for placement alone.',
      annotations: write,
      inputSchema: z.strictObject({
        target: saveTarget,
        idempotencyKey,
        asset: z.strictObject({
          ...purchase,
          ...placement,
          code: text(100),
          type: id,
          supplier: optional(),
          brand: optional(100),
          model: optional(),
          serial: optional(),
          equipment: optional(2000),
          hasOsLicense: z.boolean().nullish(),
          hasOfficeLicense: z.boolean().nullish(),
          warrantyUntil: date.nullish(),
        }),
      }),
    },
    async ({ idempotencyKey, target, asset }, ctx) =>
      save(ctx, 'assets', asset, target, idempotencyKey),
  );

  server.registerTool(
    'praetor_move_asset',
    {
      title: 'Change asset assignment or destination',
      description:
        'Assign or reassign a person, release to personal stock, move to an internal location or transfer to a configured recipient. When switching registers, supply an active type ID from the destination (internal includes transfers). Other fields are preserved.',
      annotations: write,
      inputSchema: z.strictObject({ idempotencyKey, target, ...placement, type: id.optional() }),
    },
    async ({ idempotencyKey, target, ...move }, ctx) => {
      if (readOnly(ctx)) return toolError('MCP token is read-only');
      const user = requireUser(ctx);
      if (
        !hasPermission(user.permissions, view) ||
        !hasPermission(user.permissions, 'inventory.assets.update')
      )
        return toolError('Insufficient permissions');
      return save(ctx, 'assets', { ...move, placementOnly: true }, target, idempotencyKey);
    },
  );

  server.registerTool(
    'praetor_list_subscriptions',
    {
      title: 'List internal subscriptions',
      description:
        'Search by product or supplier, or get a record by ID. Set active=true for active services. Amounts are per billing frequency.',
      annotations: read,
      inputSchema: z.strictObject({
        ...filters,
        active: z.boolean().optional(),
        type: z.enum(LICENSE_TYPES).optional(),
        billingFrequency: z.enum(RESALE_BILLING_FREQUENCIES).optional(),
      }),
    },
    async (args, ctx) =>
      page(ctx, 'inventory.subscriptions.view', args, (_, p) =>
        inventory.listSubscriptions({ ...args, ...p }),
      ),
  );

  server.registerTool(
    'praetor_save_subscription',
    {
      title: 'Save internal subscription',
      description:
        'Create or fully replace a subscription. Perpetual licenses are one_time without expiry. Fixed terms need expiresOn. Recurring services can have a renewal date.',
      annotations: write,
      inputSchema: z.strictObject({
        target: saveTarget,
        idempotencyKey,
        subscription: z.strictObject({
          ...purchase,
          product: text(),
          supplier: text(),
          active: z.boolean(),
          type: z.enum(LICENSE_TYPES),
          billingFrequency: z.enum(RESALE_BILLING_FREQUENCIES),
          expiresOn: date.nullish(),
        }),
      }),
    },
    async ({ idempotencyKey, target, subscription }, ctx) =>
      save(ctx, 'subscriptions', subscription, target, idempotencyKey),
  );

  server.registerTool(
    'praetor_inventory_directory',
    {
      title: 'Inventory directory',
      description:
        'Find visible people and their selected flag IDs or list editable types, flags and transfer recipients, including inactive entries. Supply scope only for kind=type, where it is required. Personal access supports only kind=flag and returns selected flags.',
      annotations: read,
      inputSchema: z.strictObject({
        ...search,
        kind: z.enum(['people', 'type', 'flag', 'recipient']),
        scope: z.enum(ASSET_SCOPES).optional(),
      }),
    },
    async (args, ctx) => {
      if ((args.kind === 'type') !== (args.scope !== undefined))
        return toolError('Specify scope only for asset types, where it is required');
      return page(
        ctx,
        view,
        args,
        async (scope, p) =>
          args.kind === 'people'
            ? inventory.listPeople(scope, { ...args, ...p })
            : inventory.listOptions({ ...args, ...p, kind: args.kind }),
        args.kind === 'flag'
          ? (viewerId, p) => inventory.ownFlags(viewerId, { ...args, ...p })
          : undefined,
      );
    },
  );

  server.registerTool(
    'praetor_save_inventory_option',
    {
      title: 'Save inventory option',
      description:
        'Create or rename a type with scope and active=true. Legacy inactive types may be renamed or reactivated. Omit scope for flags and transfer recipients, which may also be disabled. Keep kind and scope unchanged.',
      annotations: write,
      inputSchema: z.strictObject({
        target: saveTarget,
        idempotencyKey,
        kind: z.enum(['type', 'flag', 'recipient']),
        scope: z.enum(ASSET_SCOPES).optional(),
        name: text(100),
        active: z.boolean(),
      }),
    },
    async ({ idempotencyKey, target, ...option }, ctx) =>
      save(ctx, 'options', option, target, idempotencyKey),
  );

  server.registerTool(
    'praetor_delete_asset_type',
    {
      title: 'Delete unused asset type',
      description:
        'Permanently delete a type from one register after confirmation. In-use types cannot be deleted.',
      annotations: write,
      inputSchema: z.strictObject({ idempotencyKey, target, scope: z.enum(ASSET_SCOPES) }),
    },
    async ({ idempotencyKey, target, scope }, ctx) =>
      mutate(
        ctx,
        'DELETE',
        'options/' + encodePathSegment(target.id),
        {
          scope,
          version: target.version,
        },
        idempotencyKey,
      ),
  );

  server.registerTool(
    'praetor_set_user_flag',
    {
      title: 'Set inventory user flag',
      description:
        'Set an active flag for a visible enabled account. Send version from the person’s flagVersions entry or 0 when absent to reject stale updates.',
      annotations: write,
      inputSchema: z.strictObject({
        idempotencyKey,
        userId: id,
        flagId: id,
        enabled: z.boolean(),
        version: z.number().int().nonnegative().optional(),
      }),
    },
    async ({ idempotencyKey, userId, flagId, enabled, version }, ctx) =>
      mutate(
        ctx,
        'PUT',
        'people/' + encodePathSegment(userId) + '/flags/' + encodePathSegment(flagId),
        { enabled, version },
        idempotencyKey,
      ),
  );
}
