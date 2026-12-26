import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import dotenv from 'dotenv';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import rateLimit, { type errorResponseBuilderContext } from 'fastify-rate-limit';
import { authConfiguration } from './auth/betterAuth.ts';
import { AUTH_COOKIE_PREFIX } from './auth/config.ts';
import { guardMcpOperation } from './middleware/mcpAuth.ts';
import aiRoutes from './routes/ai.ts';
import authRoutes from './routes/auth.ts';
import brandingRoutes from './routes/branding.ts';
import clientOffersRoutes from './routes/client-offers.ts';
import clientQuotesRoutes from './routes/client-quotes.ts';
import clientsOrdersRoutes from './routes/clients-orders.ts';
import clientsRoutes from './routes/clients.ts';
import documentCodeTemplatesRoutes from './routes/document-code-templates.ts';
import emailRoutes from './routes/email.ts';
import entriesRoutes from './routes/entries.ts';
import generalSettingsRoutes from './routes/general-settings.ts';
import inventoryRoutes from './routes/inventory.ts';
import invoicesRoutes from './routes/invoices.ts';
import logsRoutes from './routes/logs.ts';
import mcpRoutes from './routes/mcp.ts';
import notificationsRoutes from './routes/notifications.ts';
import productPackageRoutes from './routes/product-packages.ts';
import productionFrontend from './routes/production-frontend.ts';
import productsRoutes from './routes/products.ts';
import projectRulesRoutes from './routes/project-rules.ts';
import projectsRoutes from './routes/projects.ts';
import quoteCommunicationChannelsRoutes from './routes/quote-communication-channels.ts';
import reportsRoutes from './routes/reports.ts';
import resalesRoutes from './routes/resales.ts';
import revisionCodeTemplateRoutes from './routes/revision-code-template.ts';
import rilDraftsRoutes from './routes/ril-drafts.ts';
import rolesRoutes from './routes/roles.ts';
import settingsRoutes from './routes/settings.ts';
import supplierInvoicesRoutes from './routes/supplier-invoices.ts';
import supplierOrdersRoutes from './routes/supplier-orders.ts';
import supplierQuotesRoutes from './routes/supplier-quotes.ts';
import suppliersRoutes from './routes/suppliers.ts';
import tasksRoutes from './routes/tasks.ts';
import timeReportRoutes from './routes/time-reports.ts';
import usersRoutes from './routes/users.ts';
import viewsRoutes from './routes/views.ts';
import webhooksRoutes from './routes/webhooks.ts';
import workUnitsRoutes from './routes/work-units.ts';
import {
  ajvFormatsPlugin,
  ajvFormatsPluginOptions,
  requestSchemaController,
} from './utils/ajv-formats.ts';
import { APP_VERSION } from './utils/app-version.ts';
import { SupplierOrderReferenceConflict } from './utils/db-errors.ts';
import { logger, serializeError } from './utils/logger.ts';
import { PATH_PARAMETER_MAX_LENGTH } from './utils/path-segments.ts';
import { GLOBAL_RATE_LIMIT } from './utils/rate-limit.ts';
import { parseTrustProxyEnv } from './utils/trust-proxy.ts';

dotenv.config({ quiet: true });

// Exported for testing. Sanitize 5xx response bodies by default so a missing or incorrect
// NODE_ENV cannot expose internal details. Local development can opt in explicitly, while
// production always stays masked. The full error is still recorded via request.log.error.
// 4xx responses pass through so validation/auth messages remain useful to API clients.
export const buildErrorResponseMessage = (
  error: Error & { statusCode?: number },
  env: NodeJS.ProcessEnv = process.env,
): { statusCode: number; message: string } => {
  const statusCode =
    error instanceof SupplierOrderReferenceConflict ? 409 : error.statusCode || 500;
  const exposeInternalErrors =
    env.NODE_ENV === 'development' && env.EXPOSE_INTERNAL_ERRORS?.trim().toLowerCase() === 'true';
  const shouldMaskMessage = statusCode >= 500 && !exposeInternalErrors;
  const message = shouldMaskMessage
    ? 'Internal server error'
    : error.message || 'Internal server error';
  return { statusCode, message };
};

export const buildRateLimitErrorResponse = (
  _request: unknown,
  context: errorResponseBuilderContext,
): Error & { statusCode: number } => {
  const error = new Error('Too many requests') as Error & { statusCode: number };
  error.statusCode = context.statusCode;
  return error;
};

// Exported so tests can register the exact production error handler against a minimal
// Fastify instance, rather than re-implementing setErrorHandler in test setup.
export const registerErrorHandler = (fastify: FastifyInstance) => {
  fastify.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    request.log.error(
      {
        err: serializeError(error),
        statusCode: error.statusCode,
      },
      'Unhandled request error',
    );

    const { statusCode, message } = buildErrorResponseMessage(error);
    reply.code(statusCode).send({ error: message });
  });
};

export const buildApp = async ({ staticRoot }: { staticRoot?: string } = {}) => {
  const fastify = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    routerOptions: { maxParamLength: PATH_PARAMETER_MAX_LENGTH },
    trustProxy: parseTrustProxyEnv(process.env.TRUST_PROXY),
    // Register `ajv-formats` so JSON-schema `format` keywords (`date-time`, `date`, `email`, ...)
    // are actually validated. Without this, schemas like `{ type: 'string', format: 'date-time' }`
    // silently accept any string. See server/utils/ajv-formats.ts for the plugin wiring.
    schemaController: requestSchemaController(),
    ajv: {
      customOptions: {},
      plugins: [[ajvFormatsPlugin, ajvFormatsPluginOptions]],
    },
  });

  fastify.register(cors, {
    origin: (origin, done) => done(null, origin === authConfiguration().origin),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  fastify.register(rateLimit, {
    ...GLOBAL_RATE_LIMIT,
    global: true,
    hook: 'onRequest',
    // Keep page loads and static assets out of the shared API request budget.
    allowList: ({ routeOptions: { url } }) => url !== '/api' && !url?.startsWith('/api/'),
    errorResponseBuilder: buildRateLimitErrorResponse,
  });

  fastify.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024,
      files: 1,
      fields: 0,
    },
  });

  fastify.register(swagger, {
    openapi: {
      info: {
        title: 'Praetor API',
        description: 'Praetor API documentation',
        version: APP_VERSION,
      },
      components: {
        securitySchemes: {
          cookieAuth: {
            type: 'apiKey',
            in: 'cookie',
            name: `__Secure-${AUTH_COOKIE_PREFIX}.session_token`,
            description: `Praetor browser session. HTTP in development or on loopback in tests uses ${AUTH_COOKIE_PREFIX}.session_token.`,
          },
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Praetor personal access token or scoped MCP token',
          },
        },
      },
      security: [{ cookieAuth: [] }, { bearerAuth: [] }],
    },
  });

  fastify.addHook('onRequest', guardMcpOperation);
  fastify.register(authRoutes, { prefix: '/api/auth' });
  fastify.register(aiRoutes, { prefix: '/api/ai' });
  fastify.register(usersRoutes, { prefix: '/api/users' });
  fastify.register(viewsRoutes, { prefix: '/api/views' });
  fastify.register(clientsRoutes, { prefix: '/api/clients' });
  fastify.register(projectsRoutes, { prefix: '/api/projects' });
  fastify.register(projectRulesRoutes, { prefix: '/api/projects' });
  fastify.register(inventoryRoutes, { prefix: '/api/inventory' });
  fastify.register(resalesRoutes, { prefix: '/api/projects/resales' });
  fastify.register(tasksRoutes, { prefix: '/api/tasks' });
  fastify.register(entriesRoutes, { prefix: '/api/entries' });
  fastify.register(rilDraftsRoutes, { prefix: '/api/ril-drafts' });
  fastify.register(settingsRoutes, { prefix: '/api/settings' });
  fastify.register(generalSettingsRoutes, { prefix: '/api/general-settings' });
  fastify.register(documentCodeTemplatesRoutes, { prefix: '/api/document-code-templates' });
  fastify.register(revisionCodeTemplateRoutes, { prefix: '/api/revision-code-template' });
  fastify.register(brandingRoutes, { prefix: '/api/branding' });
  fastify.register(productPackageRoutes, { prefix: '/api/product-packages', legacy: true });
  fastify.register(productPackageRoutes, { prefix: '/api/v2/product-packages' });
  fastify.register(productsRoutes, { prefix: '/api/products' });
  fastify.register(quoteCommunicationChannelsRoutes, {
    prefix: '/api/sales/quote-communication-channels',
  });
  fastify.register(clientQuotesRoutes, { prefix: '/api/sales/client-quotes' });
  fastify.register(clientOffersRoutes, { prefix: '/api/sales/client-offers' });
  fastify.register(workUnitsRoutes, { prefix: '/api/work-units' });
  fastify.register(clientsOrdersRoutes, { prefix: '/api/clients-orders' });
  fastify.register(invoicesRoutes, { prefix: '/api/invoices' });
  fastify.register(suppliersRoutes, { prefix: '/api/suppliers' });
  fastify.register(supplierQuotesRoutes, { prefix: '/api/sales/supplier-quotes' });
  fastify.register(supplierOrdersRoutes, { prefix: '/api/accounting/supplier-orders' });
  fastify.register(supplierInvoicesRoutes, { prefix: '/api/accounting/supplier-invoices' });
  fastify.register(notificationsRoutes, { prefix: '/api/notifications' });
  fastify.register(emailRoutes, { prefix: '/api/email' });
  fastify.register(rolesRoutes, { prefix: '/api/roles' });
  fastify.register(reportsRoutes, { prefix: '/api/reports' });
  fastify.register(timeReportRoutes, { prefix: '/api/reports/time-report' });
  fastify.register(logsRoutes, { prefix: '/api/logs' });
  fastify.register(mcpRoutes, { prefix: '/api/mcp' });
  fastify.register(webhooksRoutes, { prefix: '/api/webhooks' });

  fastify.get(
    '/api/health',
    {
      schema: {
        tags: ['health'],
        summary: 'Health check',
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              timestamp: { type: 'string', format: 'date-time' },
            },
            required: ['status', 'timestamp'],
          },
        },
      },
    },
    async (_request, _reply) => {
      return { status: 'ok', timestamp: new Date().toISOString() };
    },
  );

  registerErrorHandler(fastify);

  if (staticRoot) await fastify.register(productionFrontend, { root: staticRoot });

  await fastify.ready();

  return fastify;
};

export default buildApp;
