import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import { guardProjectFields, requireAction } from '../middleware/actionGuard.ts';
import {
  authenticateToken,
  requireAnyPermission,
  requirePermission,
  requireScopedPermission,
} from '../middleware/auth.ts';
import * as brandingRepo from '../repositories/brandingRepo.ts';
import * as clientOffersRepo from '../repositories/clientOffersRepo.ts';
import * as clientsOrdersRepo from '../repositories/clientsOrdersRepo.ts';
import * as clientsRepo from '../repositories/clientsRepo.ts';
import * as entriesRepo from '../repositories/entriesRepo.ts';
import * as projectsRepo from '../repositories/projectsRepo.ts';
import * as tasksRepo from '../repositories/tasksRepo.ts';
import * as userAssignmentsRepo from '../repositories/userAssignmentsRepo.ts';
import * as workUnitsRepo from '../repositories/workUnitsRepo.ts';
import {
  messageResponseSchema,
  standardErrorResponses,
  standardRateLimitedErrorResponses,
} from '../schemas/common.ts';
import { mutationHeaders, runMutation } from '../services/mutation.ts';
import {
  saveAssignments,
  userIdsSchema,
  StaleAssignments,
  InvalidAssignee,
} from '../services/projectAssignments.ts';
import { canEditEconomics, canReadEconomics } from '../utils/actionCatalog.ts';
import { deriveToggleAction, getAuditChangedFields, logAudit } from '../utils/audit.ts';
import { assertAuthenticated } from '../utils/auth-assert.ts';
import {
  BILLING_FREQUENCIES,
  BILLING_TYPES,
  DEFAULT_BILLING_TYPE,
  normalizeBillingFrequency,
  STORED_BILLING_TYPES,
} from '../utils/billing.ts';
import { ConflictError, ForeignKeyError, NotFoundError } from '../utils/http-errors.ts';
import { generatePrefixedId } from '../utils/order-ids.ts';
import {
  hasScopedActionPermission,
  canViewProjectDetails,
  requestHasPermission as hasPermission,
  makeAccessChecker,
} from '../utils/permissions.ts';
import { projectAmounts } from '../utils/projectEconomics.ts';
import {
  DEFAULT_PROJECT_STATUS,
  isProjectEndDateRequired,
  isProjectStartDateRequired,
  PROJECT_STATUSES,
} from '../utils/projectStatus.ts';
import { DEFAULT_PROJECT_TIPO, PROJECT_TIPOS } from '../utils/projectTipo.ts';
import { STANDARD_ROUTE_RATE_LIMIT } from '../utils/rate-limit.ts';
import { replyError } from '../utils/replyError.ts';
import {
  badRequest,
  ensureArrayOfStrings,
  forbidden,
  optionalDateString,
  optionalEnum,
  optionalNonEmptyString,
  optionalNonNegativeNumber,
  parseDateString,
  requireNonEmptyString,
  validateEnum,
} from '../utils/validation.ts';

const idParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
  },
  required: ['id'],
} as const;

const projectsListQuerySchema = {
  type: 'object',
  properties: {
    userId: { type: 'string' },
  },
} as const;

const versionSchema = { type: 'string', pattern: '^[a-f0-9]{32}$' } as const;
const projectSchema = {
  type: 'object',
  properties: {
    version: versionSchema,
    deleteVersion: versionSchema,
    id: { type: 'string' },
    name: { type: 'string' },
    clientId: { type: 'string' },
    description: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    createdAt: { type: 'number' },
    orderId: { type: ['string', 'null'] },
    offerId: { type: ['string', 'null'] },
    offerRevisionCode: { type: ['string', 'null'] },
    startDate: { type: ['string', 'null'] },
    endDate: { type: ['string', 'null'] },
    revenue: { type: ['number', 'null'] },
    hasHiddenTasks: {
      type: 'boolean',
      description:
        'On detail and update responses for scoped economic readers, true if the activity revenue sum would be incomplete.',
    },
    billingType: { type: 'string', enum: BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
    status: { type: 'string', enum: PROJECT_STATUSES },
    tipo: { type: 'string', enum: PROJECT_TIPOS },
    tipoConfirmed: { type: 'boolean' },
  },
  required: [
    'id',
    'name',
    'clientId',
    'isDisabled',
    'billingType',
    'billingFrequency',
    'status',
    'tipo',
    'tipoConfirmed',
  ],
} as const;

const projectListItemSchema = {
  ...projectSchema,
  required: [
    'id',
    'name',
    'clientId',
    'description',
    'isDisabled',
    'createdAt',
    'startDate',
    'endDate',
    'billingType',
    'billingFrequency',
    'status',
    'tipo',
  ],
} as const;

const scopedTaskReader = (request: FastifyRequest) =>
  canReadEconomics(request.user?.permissions) && !hasPermission(request, 'projects.tasks_all.view')
    ? request.user?.id
    : undefined;

const projectResponseForPermissions = (
  project: projectsRepo.Project,
  permissions: string[] | undefined,
) =>
  canViewProjectDetails(permissions)
    ? projectAmounts(project, permissions)
    : projectsRepo.toProjectSummary(project);

const projectOrderOptionSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    clientId: { type: 'string' },
    clientName: { type: 'string' },
    status: { type: 'string' },
    createdAt: { type: 'number' },
    updatedAt: { type: 'number' },
  },
  required: ['id', 'clientId', 'clientName', 'status', 'createdAt', 'updatedAt'],
} as const;

const rilProjectCatalogItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    orderId: { type: ['string', 'null'] },
  },
  required: ['id', 'name', 'orderId'],
} as const;

type DraftTask = {
  name: string;
  monthlyEffort?: number;
  duration?: number;
  revenue?: number;
  notes?: string;
  billingType?: (typeof STORED_BILLING_TYPES)[number];
  billingFrequency?: (typeof BILLING_FREQUENCIES)[number];
};
const draftQuantity = { type: 'number', minimum: 0, maximum: 99999999.99 } as const;
const draftTaskSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', maxLength: 255, pattern: '\\S' },
    notes: { type: 'string' },
    monthlyEffort: draftQuantity,
    duration: draftQuantity,
    revenue: { type: 'number', minimum: 0, maximum: 9999999999999.99 },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
  },
  required: ['name'],
} as const;

const projectCreateBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    draftTasks: { type: 'array', items: draftTaskSchema },

    name: { type: 'string' },
    clientId: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    orderId: { type: ['string', 'null'] },
    offerId: { type: ['string', 'null'] },
    startDate: {
      type: ['string', 'null'],
      description: 'Required for Active/Passive projects; optional for Internal projects.',
    },
    endDate: {
      type: ['string', 'null'],
      description:
        'Required for Active/Passive projects unless status is perpetuo; optional for Internal and perpetuo projects.',
    },
    revenue: { type: ['number', 'null'], maximum: 9_999_999_999_999.99 },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
    status: { type: 'string', enum: PROJECT_STATUSES },
    tipo: { type: 'string', enum: PROJECT_TIPOS },
  },
  required: ['name', 'tipo'],
} as const;

const projectUpdateBodySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    version: versionSchema,
    name: { type: 'string' },
    clientId: { type: ['string', 'null'] },
    description: { type: ['string', 'null'] },
    isDisabled: { type: 'boolean' },
    orderId: { type: ['string', 'null'] },
    offerId: { type: ['string', 'null'] },
    startDate: { type: ['string', 'null'] },
    endDate: { type: ['string', 'null'] },
    revenue: { type: ['number', 'null'], maximum: 9_999_999_999_999.99 },
    billingType: { type: 'string', enum: STORED_BILLING_TYPES },
    billingFrequency: { type: 'string', enum: BILLING_FREQUENCIES },
    status: { type: 'string', enum: PROJECT_STATUSES },
    tipo: { type: 'string', enum: PROJECT_TIPOS },
  },
} as const;

class PermissionError extends Error {}
class OrderRequiredError extends Error {}
class OrderClientMismatchError extends Error {}
class OrderStatusError extends Error {}
class OfferClientMismatchError extends Error {}
class InternalProjectLinksError extends Error {}
class DateRangeError extends Error {}

const canAccessClient = makeAccessChecker(
  (userId, clientId) => userAssignmentsRepo.isClientAssignedToUser(userId, clientId),
  'crm.clients_all.view',
);

const canAccessProject = makeAccessChecker(
  (userId, projectId) => userAssignmentsRepo.isProjectAssignedToUser(userId, projectId),
  'projects.manage_all.view',
);

const canListProjectsForTargetUser = async (
  request: FastifyRequest,
  targetUserId: string,
): Promise<boolean> => {
  const actorId = request.user?.id;
  if (!actorId) return false;
  if (
    targetUserId === actorId ||
    hasPermission(request, 'projects.manage_all.view') ||
    hasPermission(request, 'timesheets.tracker_all.view')
  ) {
    return true;
  }
  return workUnitsRepo.isUserManagedBy(actorId, targetUserId);
};

export default async function (fastify: FastifyInstance, _opts: unknown) {
  // GET / - List all projects
  fastify.get(
    '/',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'projects.manage.view',
          'projects.manage_all.view',
          'projects.tasks.view',
          'projects.tasks_all.view',
          'timesheets.tracker.view',
          'timesheets.tracker_all.view',
          'timesheets.ril.view',
          'timesheets.recurring.view',
        ),
      ],
      schema: {
        tags: ['projects'],
        summary: 'List projects',
        description:
          'Returns projects within assignment scope. Monetary fields are omitted without projects.economics.view.',
        querystring: projectsListQuerySchema,
        response: {
          200: { type: 'array', items: projectListItemSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const query = request.query as { userId?: unknown };
      const targetUserIdResult = optionalNonEmptyString(query.userId, 'userId');
      if (!targetUserIdResult.ok) return badRequest(reply, targetUserIdResult.message);

      const targetUserId = targetUserIdResult.value;
      if (targetUserId && !(await canListProjectsForTargetUser(request, targetUserId))) {
        return forbidden(reply, 'Insufficient permissions');
      }

      const canViewAll = hasPermission(request, 'projects.manage_all.view');
      const visibleProjects = targetUserId
        ? await projectsRepo.listForUser(targetUserId)
        : canViewAll
          ? await projectsRepo.listAll()
          : await projectsRepo.listForUser(request.user.id);

      const canReturnFullDetails =
        canViewProjectDetails(request.user.permissions) &&
        (!targetUserId || targetUserId === request.user.id || canViewAll);
      return canReturnFullDetails
        ? visibleProjects.map((project) => projectAmounts(project, request.user?.permissions))
        : visibleProjects.map(projectsRepo.toProjectSummary);
    },
  );

  fastify.get(
    '/ril-catalog',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requirePermission('timesheets.ril.view'),
      ],
      schema: {
        tags: ['ril'],
        summary: 'List the lightweight project catalog used for RIL order codes',
        querystring: {
          type: 'object',
          properties: { userId: { type: 'string' } },
          required: ['userId'],
        },
        response: {
          200: { type: 'array', items: rilProjectCatalogItemSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const query = request.query as { userId?: unknown };
      const targetUserIdResult = optionalNonEmptyString(query.userId, 'userId');
      if (!targetUserIdResult.ok) return badRequest(reply, targetUserIdResult.message);
      const targetUserId = targetUserIdResult.value;
      if (!targetUserId) return badRequest(reply, 'userId is required');

      if (!(await canListProjectsForTargetUser(request, targetUserId))) {
        return forbidden(reply, 'Insufficient permissions');
      }

      return projectsRepo.listRilCatalogForUser(targetUserId);
    },
  );

  fastify.get(
    '/order-options',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireAnyPermission(
          'projects.manage.view',
          'projects.manage_all.view',
          'projects.manage.create',
          'projects.manage_all.create',
          'projects.manage.update',
          'projects.manage_all.update',
        ),
      ],
      schema: {
        tags: ['projects'],
        summary: 'List confirmed client orders available for project links',
        response: {
          200: { type: 'array', items: projectOrderOptionSchema },
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const options = await clientsOrdersRepo.listConfirmedProjectOptions();
      const canViewAllOrderOptions =
        hasPermission(request, 'accounting.clients_orders.view') ||
        hasPermission(request, 'crm.clients_all.view') ||
        hasPermission(request, 'projects.manage_all.view') ||
        hasPermission(request, 'projects.manage_all.create') ||
        hasPermission(request, 'projects.manage_all.update');
      if (canViewAllOrderOptions) return options;

      const assignedClientIds = await userAssignmentsRepo.filterAssignedClientIds(
        request.user.id,
        options.map((order) => order.clientId),
      );
      return options.filter((order) => assignedClientIds.has(order.clientId));
    },
  );

  // GET /:id - Load the advanced project detail payload
  fastify.get(
    '/:id',
    {
      onRequest: [
        fastify.rateLimit(STANDARD_ROUTE_RATE_LIMIT),
        authenticateToken,
        requireScopedPermission('projects.manage', 'view'),
        requirePermission('projects.details.view'),
      ],
      schema: {
        tags: ['projects'],
        summary: 'Get project details',
        description:
          'Requires project access and projects.details.view. Revenue requires projects.economics.view.',
        params: idParamSchema,
        response: {
          200: projectSchema,
          ...standardRateLimitedErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;

      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);

      if (!(await canAccessProject(request, idResult.value))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'project.detail_view.denied',
          entityType: 'project',
          entityId: idResult.value,
          details: { secondaryLabel: 'project_access_denied' },
        });
      }

      const project = await projectsRepo.findById(
        idResult.value,
        undefined,
        scopedTaskReader(request),
      );
      if (!project) {
        return replyError(request, reply, {
          statusCode: 404,
          message: 'Project not found',
          action: 'project.detail_view.not_found',
          entityType: 'project',
          entityId: idResult.value,
        });
      }
      return projectAmounts(project, request.user?.permissions);
    },
  );

  // POST / - Create project (manager only)
  fastify.post(
    '/',
    {
      preHandler: guardProjectFields,
      onRequest: [authenticateToken, requireScopedPermission('projects.manage', 'create')],
      schema: {
        tags: ['projects'],
        summary: 'Create project',
        description:
          'Non-default status and commercial links require projects.manage.transition and projects.manage.link respectively. Providing revenue also requires projects.economics.view and projects.economics.edit.',
        headers: mutationHeaders,
        body: projectCreateBodySchema,
        response: {
          201: projectListItemSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const body = request.body as {
        name: string;
        clientId?: string | null;
        description?: string | null;
        orderId?: string | null;
        draftTasks?: DraftTask[];
        billingType?: string;
        billingFrequency?: string;
        offerId?: string | null;
        startDate?: string | null;
        endDate?: string | null;
        revenue?: number | string | null;
        tipo?: string;
        status?: string;
      };

      const { name, clientId, description, orderId } = body;
      const drafts = body.draftTasks ?? [];
      if (
        drafts.length &&
        (!hasScopedActionPermission(request.user.permissions, 'projects.tasks', 'create') ||
          (drafts.some((d) => Object.hasOwn(d, 'revenue')) &&
            !canEditEconomics(request.user.permissions)))
      )
        return forbidden(reply, 'Insufficient permissions');
      const nameResult = requireNonEmptyString(name, 'name');
      if (!nameResult.ok) return badRequest(reply, nameResult.message);

      // `tipo` is mandatory on create (issue #784): the form requires a deliberate choice.
      const tipoResult = validateEnum(body.tipo, PROJECT_TIPOS, 'tipo');
      if (!tipoResult.ok) return badRequest(reply, tipoResult.message);
      const isInternalProject = tipoResult.value === 'interno';

      const clientIdResult = isInternalProject
        ? optionalNonEmptyString(clientId, 'clientId')
        : requireNonEmptyString(clientId, 'clientId');
      if (!clientIdResult.ok) return badRequest(reply, clientIdResult.message);
      const requestedClientId = clientIdResult.value;
      if (
        !isInternalProject &&
        requestedClientId !== null &&
        !hasPermission(request, 'projects.manage_all.create') &&
        !(await canAccessClient(request, requestedClientId))
      ) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'project.create.denied',
          entityType: 'client',
          entityId: requestedClientId,
          details: { secondaryLabel: 'client_access_denied' },
        });
      }

      const orderIdResult = isInternalProject
        ? optionalNonEmptyString(orderId, 'orderId')
        : requireNonEmptyString(orderId, 'orderId');
      if (!orderIdResult.ok) return badRequest(reply, orderIdResult.message);

      const offerIdResult = optionalNonEmptyString(body.offerId, 'offerId');
      if (!offerIdResult.ok) return badRequest(reply, offerIdResult.message);
      if (isInternalProject && (orderIdResult.value || offerIdResult.value)) {
        return badRequest(reply, 'internal projects cannot link an order or offer');
      }

      const statusResult = optionalEnum(body.status, PROJECT_STATUSES, 'status');
      if (!statusResult.ok) return badRequest(reply, statusResult.message);
      const projectStatus = statusResult.value ?? DEFAULT_PROJECT_STATUS;

      const startDateResult = isProjectStartDateRequired({ tipo: tipoResult.value })
        ? parseDateString(body.startDate, 'startDate')
        : optionalDateString(body.startDate, 'startDate');
      if (!startDateResult.ok) return badRequest(reply, startDateResult.message);
      const endDateResult = isProjectEndDateRequired({
        tipo: tipoResult.value,
        status: projectStatus,
      })
        ? parseDateString(body.endDate, 'endDate')
        : optionalDateString(body.endDate, 'endDate');
      if (!endDateResult.ok) return badRequest(reply, endDateResult.message);
      if (
        startDateResult.value &&
        endDateResult.value &&
        startDateResult.value > endDateResult.value
      ) {
        return badRequest(reply, 'startDate must be on or before endDate');
      }

      const revenueResult = optionalNonNegativeNumber(body.revenue, 'revenue');
      if (!revenueResult.ok) return badRequest(reply, revenueResult.message);

      const billingTypeResult = optionalEnum(body.billingType, STORED_BILLING_TYPES, 'billingType');
      if (!billingTypeResult.ok) return badRequest(reply, billingTypeResult.message);
      const billingType = billingTypeResult.value ?? DEFAULT_BILLING_TYPE;
      const billingFrequencyResult = optionalEnum(
        body.billingFrequency,
        BILLING_FREQUENCIES,
        'billingFrequency',
      );
      if (!billingFrequencyResult.ok) return badRequest(reply, billingFrequencyResult.message);
      const billingFrequency = normalizeBillingFrequency(billingFrequencyResult.value);

      const userId = request.user.id;
      const key = request.headers['idempotency-key'];
      const createdTasks: { id: string; name: string }[] = [];
      try {
        const result = await runMutation({
          userId,
          key: typeof key === 'string' ? key : undefined,
          action: 'project.create',
          input: body,
          execute: async (tx) => {
            if (!isInternalProject) {
              if (
                !hasPermission(request, 'projects.manage_all.create') &&
                !hasPermission(request, 'crm.clients_all.view') &&
                !(await userAssignmentsRepo.isClientAssignedToUser(
                  userId,
                  requestedClientId as string,
                  tx,
                  true,
                ))
              )
                throw new PermissionError();
              const orderLink = await clientsOrdersRepo.findProjectLinkById(
                orderIdResult.value as string,
                tx,
              );
              if (!orderLink || orderLink.clientId !== requestedClientId)
                throw new OrderClientMismatchError(
                  'orderId does not belong to the specified clientId',
                );
              if (orderLink.status !== 'confirmed')
                throw new OrderStatusError('orderId must reference a confirmed client order');
              if (
                offerIdResult.value &&
                (await clientOffersRepo.findClientIdById(offerIdResult.value, tx)) !==
                  requestedClientId
              )
                throw new OfferClientMismatchError(
                  'offerId does not belong to the specified clientId',
                );
            }
            const id = generatePrefixedId('p');
            const projectClientId = isInternalProject
              ? (
                  await clientsRepo.ensureOwnCompanyClient(
                    (await brandingRepo.get(tx))?.companyName ?? null,
                    tx,
                  )
                ).id
              : (requestedClientId as string);
            const project = await projectsRepo.create(
              {
                id,
                name: nameResult.value,
                clientId: projectClientId,
                description: description || null,
                isDisabled: false,
                orderId: orderIdResult.value,
                offerId: offerIdResult.value,
                startDate: startDateResult.value,
                endDate: endDateResult.value,
                revenue: revenueResult.value,
                billingType,
                billingFrequency,
                tipo: tipoResult.value,
                status: statusResult.value ?? undefined,
              },
              tx,
            );

            await userAssignmentsRepo.assignClientToUser(userId, projectClientId, undefined, tx);
            await userAssignmentsRepo.assignProjectToUser(userId, id, undefined, tx);
            await userAssignmentsRepo.assignClientToTopManagers(projectClientId, tx);
            await userAssignmentsRepo.assignProjectToTopManagers(id, tx);

            for (const draft of drafts) {
              const taskId = generatePrefixedId('t');
              const task = await tasksRepo.create(
                {
                  id: taskId,
                  projectId: id,
                  name: draft.name.trim(),
                  description: null,
                  notes: draft.notes || null,
                  isDisabled: false,
                  isRecurring: false,
                  recurrencePattern: null,
                  recurrenceStart: null,
                  recurrenceDuration: 0,
                  monthlyEffort: draft.monthlyEffort ?? 0,
                  duration: draft.duration ?? 1,
                  revenue: draft.revenue ?? 0,
                  billingType: draft.billingType ?? billingType,
                  billingFrequency: draft.billingFrequency ?? billingFrequency,
                },
                tx,
              );
              await userAssignmentsRepo.assignTaskToUser(userId, taskId, undefined, tx);
              await userAssignmentsRepo.assignTaskToTopManagers(taskId, tx);
              createdTasks.push({ id: taskId, name: task.name });
            }
            // Include automatic assignments in deleteVersion and derived billing for any drafts.
            const completed =
              (await projectsRepo.findById(id, tx, scopedTaskReader(request))) ?? project;
            return { value: completed, resourceId: id };
          },
          replay: async (tx, id) => {
            if (!id) throw new NotFoundError('Project');
            if (
              !hasPermission(request, 'projects.manage_all.view') &&
              !(await userAssignmentsRepo.isProjectAssignedToUser(userId, id, tx, true))
            )
              throw new PermissionError();
            const current = await projectsRepo.findById(id, tx, scopedTaskReader(request));
            if (!current) throw new NotFoundError('Project');
            return current;
          },
        });
        const created = result.value;
        if (!result.replayed) {
          await logAudit({
            request,
            action: 'project.created',
            entityType: 'project',
            entityId: created.id,
            details: { targetLabel: nameResult.value, secondaryLabel: created.clientId },
          });
          for (const task of createdTasks)
            await logAudit({
              request,
              action: 'task.created',
              entityType: 'task',
              entityId: task.id,
              details: { targetLabel: task.name, secondaryLabel: created.id },
            });
        }
        return reply
          .code(201)
          .send(projectResponseForPermissions(created, request.user.permissions));
      } catch (err) {
        if (err instanceof PermissionError) return forbidden(reply, 'Insufficient permissions');
        if (
          err instanceof OrderClientMismatchError ||
          err instanceof OrderStatusError ||
          err instanceof OfferClientMismatchError
        )
          return badRequest(reply, err.message);
        if (err instanceof ForeignKeyError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.create.invalid',
            entityType: 'project',
            details: { secondaryLabel: 'fk_violation' },
          });
        }
        throw err;
      }
    },
  );

  // DELETE /:id - Delete project (manager only)
  fastify.delete(
    '/:id',
    {
      onRequest: [authenticateToken, requireScopedPermission('projects.manage', 'delete')],
      schema: {
        tags: ['projects'],
        summary: 'Delete project',
        headers: mutationHeaders,
        querystring: {
          type: 'object',
          properties: {
            deleteVersion: {
              ...versionSchema,
              description: 'Cascade revision from list or detail, required with Idempotency-Key.',
            },
          },
        },
        params: idParamSchema,
        response: {
          204: { type: 'null' },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      if (!assertAuthenticated(request, reply)) return;
      const userId = request.user.id;
      const key = request.headers['idempotency-key'];
      const { deleteVersion } = request.query as { deleteVersion?: string };
      if (key && !deleteVersion)
        return badRequest(reply, 'deleteVersion is required with Idempotency-Key');
      try {
        const { value } = await runMutation<{ name: string; clientId: string } | null>({
          userId,
          key: typeof key === 'string' ? key : undefined,
          action: 'project.delete',
          input: { id: idResult.value, deleteVersion: deleteVersion ?? null },
          execute: async (tx) => {
            if (
              !hasPermission(request, 'projects.manage_all.delete') &&
              !(await userAssignmentsRepo.isProjectAssignedToUser(userId, idResult.value, tx))
            )
              throw new PermissionError();
            const locked = await projectsRepo.lockNameAndClientById(idResult.value, tx);
            if (
              !hasPermission(request, 'projects.manage_all.delete') &&
              !(await userAssignmentsRepo.isProjectAssignedToUser(userId, idResult.value, tx, true))
            )
              throw new PermissionError();
            if (!locked) throw new NotFoundError('Project');
            if (
              deleteVersion &&
              (await projectsRepo.lockDeleteVersion(idResult.value, tx)) !== deleteVersion
            )
              throw new ConflictError('Project or related data changed. Reload before deleting.');
            await projectsRepo.deleteByIdAndRemoveUnusedClientCascade(
              idResult.value,
              locked.clientId,
              tx,
            );
            return { value: locked, resourceId: idResult.value };
          },
          // Successful deletion removes the assignment. The authenticated
          // receipt owner still needs delete permission and receives no data.
          replay: async () => null,
        });
        if (value)
          await logAudit({
            request,
            action: 'project.deleted',
            entityType: 'project',
            entityId: idResult.value,
            details: { targetLabel: value.name, secondaryLabel: value.clientId },
          });
        return reply.code(204).send();
      } catch (err) {
        if (err instanceof PermissionError)
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Insufficient permissions',
            action: 'project.delete.denied',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'project_access_denied' },
          });
        if (err instanceof NotFoundError) {
          return replyError(request, reply, {
            statusCode: 404,
            message: err.message,
            action: 'project.delete.not_found',
            entityType: 'project',
            entityId: idResult.value,
          });
        }
        throw err;
      }
    },
  );

  // PUT /:id - Update project (manager only)
  fastify.put(
    '/:id',
    {
      preHandler: guardProjectFields,
      onRequest: [authenticateToken, requireScopedPermission('projects.manage', 'update')],
      schema: {
        tags: ['projects'],
        summary: 'Update project',
        headers: mutationHeaders,
        description:
          'Send version from the read and one Idempotency-Key per edit. Keyed edits require version. A stale version returns 409. Legacy unversioned writes remain unconditional. Omit restricted fields to preserve them. Setting or clearing revenue requires projects.economics.view and projects.economics.edit. Status changes require projects.manage.transition. Commercial links require projects.manage.link.',
        params: idParamSchema,
        body: projectUpdateBodySchema,
        response: {
          200: projectListItemSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!assertAuthenticated(request, reply)) return;
      const userId = request.user.id;
      const key = request.headers['idempotency-key'];
      const { id } = request.params as { id: string };
      const body = request.body as {
        version?: string;
        name?: string;
        clientId?: string | null;
        description?: string | null;
        isDisabled?: boolean;
        orderId?: string | null;
        offerId?: string | null;
        startDate?: string | null;
        endDate?: string | null;
        revenue?: number | string | null;
        billingType?: string;
        billingFrequency?: string;
        tipo?: string;
        status?: string;
      };
      const {
        name,
        clientId,
        description,
        isDisabled,
        billingType,
        billingFrequency,
        tipo,
        status,
      } = body;
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      if (!(await canAccessProject(request, idResult.value, 'projects.manage_all.update'))) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'project.update.denied',
          entityType: 'project',
          entityId: idResult.value,
          details: { secondaryLabel: 'project_access_denied' },
        });
      }
      const billingTypeResult = optionalEnum(billingType, STORED_BILLING_TYPES, 'billingType');
      if (!billingTypeResult.ok) return badRequest(reply, billingTypeResult.message);
      const billingFrequencyResult = optionalEnum(
        billingFrequency,
        BILLING_FREQUENCIES,
        'billingFrequency',
      );
      if (!billingFrequencyResult.ok) return badRequest(reply, billingFrequencyResult.message);
      // `tipo` is optional on update, but when present it must be a valid value. Supplying it
      // confirms the field (the repo sets `tipo_confirmed`), satisfying the forced first-edit
      // confirmation for rollout-defaulted projects (issue #784).
      const tipoResult = optionalEnum(tipo, PROJECT_TIPOS, 'tipo');
      if (!tipoResult.ok) return badRequest(reply, tipoResult.message);
      const statusResult = optionalEnum(status, PROJECT_STATUSES, 'status');
      if (!statusResult.ok) return badRequest(reply, statusResult.message);

      // Parse each optional patch field into a `{provided, value}` tuple so we can distinguish
      // "absent from body" (skip) from "explicitly null" (clear) in the repo call below.
      type Patch<T> = { provided: true; value: T | null } | { provided: false };
      const parsePatch = <T>(
        key: 'orderId' | 'offerId' | 'startDate' | 'endDate' | 'revenue',
        parse: (raw: unknown) => { ok: true; value: T | null } | { ok: false; message: string },
      ): { ok: true; patch: Patch<T> } | { ok: false; error: string } => {
        if (!Object.hasOwn(body, key)) return { ok: true, patch: { provided: false } };
        const r = parse((body as Record<string, unknown>)[key]);
        return r.ok
          ? { ok: true, patch: { provided: true, value: r.value } }
          : { ok: false, error: r.message };
      };

      const orderIdResult = parsePatch<string>('orderId', (v) =>
        optionalNonEmptyString(v, 'orderId'),
      );
      if (!orderIdResult.ok) return badRequest(reply, orderIdResult.error);
      const orderIdPatch = orderIdResult.patch;

      const offerIdResult = parsePatch<string>('offerId', (v) =>
        optionalNonEmptyString(v, 'offerId'),
      );
      if (!offerIdResult.ok) return badRequest(reply, offerIdResult.error);
      const offerIdPatch = offerIdResult.patch;

      const startDateResult = parsePatch<string>('startDate', (v) =>
        optionalDateString(v, 'startDate'),
      );
      if (!startDateResult.ok) return badRequest(reply, startDateResult.error);
      const startDatePatch = startDateResult.patch;

      const endDateResult = parsePatch<string>('endDate', (v) => optionalDateString(v, 'endDate'));
      if (!endDateResult.ok) return badRequest(reply, endDateResult.error);
      const endDatePatch = endDateResult.patch;

      const revenueResult = parsePatch<number>('revenue', (v) =>
        optionalNonNegativeNumber(v, 'revenue'),
      );
      if (!revenueResult.ok) return badRequest(reply, revenueResult.error);
      const revenuePatch = revenueResult.patch;

      if (key !== undefined && !body.version)
        return badRequest(reply, 'version is required with Idempotency-Key');
      const checkScope = async (tx: DbExecutor) => {
        if (
          !hasPermission(request, 'projects.manage_all.update') &&
          !(await userAssignmentsRepo.isProjectAssignedToUser(userId, idResult.value, tx, true))
        ) {
          throw new PermissionError();
        }
      };
      const action = deriveToggleAction(
        getAuditChangedFields(body, { exclude: ['version'] }),
        'isDisabled',
        'project.updated',
        'project.disabled',
        'project.enabled',
        body.isDisabled,
      );

      const execute = async (tx: DbExecutor) => {
        const previousClientId = await projectsRepo.lockClientIdById(idResult.value, tx);
        if (previousClientId === null) {
          throw new NotFoundError('Project');
        }

        await checkScope(tx);
        const existingLinks = await projectsRepo.findClientLinksById(idResult.value, tx);
        if (!existingLinks) {
          throw new NotFoundError('Project');
        }
        if (body.version !== undefined && existingLinks.version !== body.version) {
          throw new ConflictError('Project has changed. Reload before saving.');
        }
        const previousTipo = existingLinks.tipo ?? DEFAULT_PROJECT_TIPO;
        const finalTipo = tipoResult.value ?? previousTipo;
        const isConvertingInternalToCommercial =
          previousTipo === 'interno' && finalTipo !== 'interno';

        // Validate the final date range against the locked row so a concurrent writer can't
        // sneak past us. Converting an open-ended Internal project back to a commercial type,
        // or leaving perpetuo without an end date, requires the commercial planning window.
        const needsDateResolution =
          startDatePatch.provided ||
          endDatePatch.provided ||
          isConvertingInternalToCommercial ||
          (statusResult.value !== null && statusResult.value !== 'perpetuo');
        if (needsDateResolution) {
          const existing = await projectsRepo.findDateRangeById(idResult.value, tx);
          const previousStatus = existing?.status ?? DEFAULT_PROJECT_STATUS;
          const finalStatus = statusResult.value ?? previousStatus;
          const isLeavingPerpetuo = previousStatus === 'perpetuo' && finalStatus !== 'perpetuo';
          const nextStart = startDatePatch.provided
            ? startDatePatch.value
            : (existing?.startDate ?? null);
          const nextEnd = endDatePatch.provided ? endDatePatch.value : (existing?.endDate ?? null);
          if (isConvertingInternalToCommercial && (!nextStart || !nextEnd)) {
            throw new DateRangeError(
              'startDate and endDate are required when converting an internal project to a commercial type',
            );
          }
          if (
            isLeavingPerpetuo &&
            isProjectEndDateRequired({ tipo: finalTipo, status: finalStatus }) &&
            (!nextStart || !nextEnd)
          ) {
            throw new DateRangeError(
              'startDate and endDate are required when leaving perpetuo status on a commercial project',
            );
          }
          if (nextStart && nextEnd && nextStart > nextEnd) {
            throw new DateRangeError('startDate must be on or before endDate');
          }
        }

        // Resolve the final commercial state from the locked row plus this patch.
        const finalOrderId = orderIdPatch.provided ? orderIdPatch.value : existingLinks.orderId;
        const finalOfferId = offerIdPatch.provided ? offerIdPatch.value : existingLinks.offerId;
        if (finalTipo === 'interno' && (finalOrderId || finalOfferId)) {
          throw new InternalProjectLinksError('internal projects cannot link an order or offer');
        }

        const ownCompanyClient =
          finalTipo === 'interno'
            ? await clientsRepo.ensureOwnCompanyClient(
                (await brandingRepo.get(tx))?.companyName ?? null,
                tx,
              )
            : null;
        const requestedClientId =
          ownCompanyClient?.id ??
          (typeof clientId === 'string' && clientId !== '' ? clientId : previousClientId);
        if (
          finalTipo !== 'interno' &&
          requestedClientId !== previousClientId &&
          !hasPermission(request, 'projects.manage_all.update') &&
          !hasPermission(request, 'crm.clients_all.view') &&
          !(await userAssignmentsRepo.isClientAssignedToUser(userId, requestedClientId, tx, true))
        ) {
          throw new PermissionError();
        }
        const clientChanged = requestedClientId !== previousClientId;

        if (finalTipo !== 'interno') {
          if (!finalOrderId) {
            throw new OrderRequiredError('orderId is required');
          }

          const orderLink = await clientsOrdersRepo.findProjectLinkById(finalOrderId, tx);
          if (orderLink === null || orderLink.clientId !== requestedClientId) {
            throw new OrderClientMismatchError('orderId does not belong to the specified clientId');
          }
          if (orderLink.status !== 'confirmed') {
            throw new OrderStatusError('orderId must reference a confirmed client order');
          }
          const shouldValidateOffer = clientChanged || offerIdPatch.provided;
          const offerClientId =
            shouldValidateOffer && finalOfferId
              ? await clientOffersRepo.findClientIdById(finalOfferId, tx)
              : null;
          if (finalOfferId && offerClientId !== null && offerClientId !== requestedClientId) {
            throw new OfferClientMismatchError('offerId does not belong to the specified clientId');
          }
        }

        const updated = await projectsRepo.update(
          idResult.value,
          {
            name: name || undefined,
            clientId: clientChanged ? requestedClientId : undefined,
            description: description === null ? null : description || undefined,
            isDisabled,
            orderId: orderIdPatch.provided ? orderIdPatch.value : undefined,
            offerId: offerIdPatch.provided ? offerIdPatch.value : undefined,
            startDate: startDatePatch.provided ? startDatePatch.value : undefined,
            endDate: endDatePatch.provided ? endDatePatch.value : undefined,
            revenue: revenuePatch.provided ? revenuePatch.value : undefined,
            billingType: billingTypeResult.value ?? undefined,
            billingFrequency: billingFrequencyResult.value ?? undefined,
            tipo: tipoResult.value ?? undefined,
            status: statusResult.value ?? undefined,
          },
          tx,
          scopedTaskReader(request),
        );

        if (!updated) {
          throw new NotFoundError('Project');
        }

        if (clientChanged) {
          const updatedClientName =
            ownCompanyClient?.name ?? (await clientsRepo.findName(updated.clientId, tx));
          if (updatedClientName === null) {
            throw new NotFoundError('Client');
          }
          await entriesRepo.reassignProjectClient(
            idResult.value,
            { id: updated.clientId, name: updatedClientName },
            tx,
          );

          const assignedUserIds = await projectsRepo.findNonTopManagerUserIds(idResult.value, tx);
          await projectsRepo.ensureClientCascadeAssignments(assignedUserIds, updated.clientId, tx);
          await projectsRepo.removeClientCascadeForUsersIfUnused(
            assignedUserIds,
            previousClientId,
            tx,
          );
          // Reassigned entries now have new tuple revisions in the deletion snapshot.
          const completed = await projectsRepo.findById(
            idResult.value,
            tx,
            scopedTaskReader(request),
          );
          if (!completed) throw new NotFoundError('Project');
          return { value: completed, resourceId: completed.id };
        }

        return { value: updated, resourceId: updated.id };
      };
      try {
        const result = await runMutation({
          userId,
          key: typeof key === 'string' ? key : undefined,
          action: 'project.update',
          input: { id: idResult.value, body },
          execute,
          replay: async (tx) => {
            await checkScope(tx);
            const current = await projectsRepo.findById(
              idResult.value,
              tx,
              scopedTaskReader(request),
            );
            if (!current) throw new NotFoundError('Project');
            return current;
          },
        });
        if (!result.replayed) {
          await logAudit({
            request,
            action,
            entityType: 'project',
            entityId: idResult.value,
            details: { targetLabel: result.value.name, secondaryLabel: result.value.clientId },
          });
        }
        return projectResponseForPermissions(result.value, request.user.permissions);
      } catch (err) {
        if (err instanceof PermissionError) {
          return replyError(request, reply, {
            statusCode: 403,
            message: 'Insufficient permissions',
            action: 'project.update.denied',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'permission_error' },
          });
        }
        if (err instanceof NotFoundError) {
          return replyError(request, reply, {
            statusCode: 404,
            message: err.message,
            action: 'project.update.not_found',
            entityType: 'project',
            entityId: idResult.value,
          });
        }
        if (err instanceof OrderRequiredError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'order_required' },
          });
        }
        if (err instanceof InternalProjectLinksError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'internal_project_links' },
          });
        }
        if (err instanceof OrderClientMismatchError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'order_client_mismatch' },
          });
        }
        if (err instanceof OrderStatusError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'order_not_confirmed' },
          });
        }
        if (err instanceof OfferClientMismatchError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'offer_client_mismatch' },
          });
        }
        if (err instanceof DateRangeError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'date_range_invalid' },
          });
        }
        if (err instanceof ForeignKeyError) {
          return replyError(request, reply, {
            statusCode: 400,
            message: err.message,
            action: 'project.update.invalid',
            entityType: 'project',
            entityId: idResult.value,
            details: { secondaryLabel: 'fk_violation' },
          });
        }
        throw err;
      }
    },
  );

  // GET /:id/users - Get assigned users for a project
  fastify.get(
    '/:id/users',
    {
      onRequest: [
        authenticateToken,
        requireAnyPermission('projects.assignments.view', 'projects.assignments.update'),
      ],
      schema: {
        tags: ['projects'],
        summary: 'Get project user assignments',
        params: idParamSchema,
        response: {
          200: { type: 'array', items: { type: 'string' } },
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      // `projects.assignments.view` is the "view all assignments" marker; without it, access stays
      // scoped to membership / manage_all.view exactly as before.
      const canViewAssignments =
        hasPermission(request, 'projects.assignments.view') ||
        (await canAccessProject(request, idResult.value));
      if (!canViewAssignments) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'project.assigned_users_view.denied',
          entityType: 'project',
          entityId: idResult.value,
          details: { secondaryLabel: 'project_access_denied' },
        });
      }
      return projectsRepo.findAssignedUserIds(idResult.value);
    },
  );

  // POST /:id/users - Update assigned users for a project (with cascade to client)
  fastify.post(
    '/:id/users',
    {
      preHandler: requireAction('projects.assignments.projects'),
      onRequest: [authenticateToken, requirePermission('projects.assignments.update')],
      schema: {
        tags: ['projects'],
        summary: 'Update project user assignments',
        params: idParamSchema,
        headers: mutationHeaders,
        body: userIdsSchema,
        response: {
          200: messageResponseSchema,
          ...standardErrorResponses,
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { id } = request.params as { id: string };
      const { userIds } = request.body as { userIds: string[] };
      const idResult = requireNonEmptyString(id, 'id');
      if (!idResult.ok) return badRequest(reply, idResult.message);
      // `projects.assignments.view` is the "manages all assignments" marker; without it, editing
      // stays scoped to membership / manage_all.view exactly as before.
      const canEditAssignments =
        hasPermission(request, 'projects.assignments.view') ||
        (await canAccessProject(request, idResult.value));
      if (!canEditAssignments) {
        return replyError(request, reply, {
          statusCode: 403,
          message: 'Insufficient permissions',
          action: 'project.assign_users.denied',
          entityType: 'project',
          entityId: idResult.value,
          details: { secondaryLabel: 'project_access_denied' },
        });
      }

      const userIdsResult = ensureArrayOfStrings(userIds, 'userIds');
      if (!userIdsResult.ok) return badRequest(reply, userIdsResult.message);
      try {
        const { value } = await saveAssignments(
          request,
          'project',
          idResult.value,
          userIdsResult.value,
        );
        if (value)
          await logAudit({
            request,
            action: 'project.users_assigned',
            entityType: 'project',
            entityId: idResult.value,
            details: { targetLabel: value.name, counts: { users: value.count } },
          });
      } catch (err) {
        if (err instanceof InvalidAssignee) return badRequest(reply, err.message);
        if (err instanceof StaleAssignments)
          return replyError(request, reply, {
            statusCode: 409,
            message: 'Assignments changed. Reload before saving.',
            errorCode: 'stale_assignments',
            action: 'project.assign_users.conflict',
            entityType: 'project',
            entityId: idResult.value,
          });
        if (err instanceof NotFoundError)
          return replyError(request, reply, {
            statusCode: 404,
            message: err.message,
            action: 'project.assign_users.not_found',
            entityType: 'project',
            entityId: idResult.value,
          });
        throw err;
      }
      return { message: 'Project assignments updated' };
    },
  );
}
