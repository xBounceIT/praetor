import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuditLogDetails } from '../db/schema/auditLogs.ts';
import { logAudit } from './audit.ts';

export type AuditableErrorStatus = 400 | 403 | 404 | 409;

export interface ReplyErrorParams {
  statusCode: AuditableErrorStatus;
  message: string;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: AuditLogDetails;
  errorCode?: string;
  skipAudit?: boolean;
  // Additional fields merged into the response body alongside `error` (and optional `errorCode`).
  // Use sparingly: API clients already key on `error` and HTTP status.
  extraBody?: Record<string, unknown>;
}

// The audit writer uses its own connection. Inside a write transaction unwind first,
// then send the audited error after rollback, including errors from nested helpers.
const deferred = new WeakSet<FastifyRequest>();

export class DeferredReplyError extends Error {
  constructor(readonly params: ReplyErrorParams) {
    super(params.message);
  }
}

export async function deferReplyErrors<T>(
  request: FastifyRequest,
  write: () => Promise<T>,
): Promise<T> {
  if (deferred.has(request)) return write();
  deferred.add(request);
  try {
    return await write();
  } finally {
    deferred.delete(request);
  }
}

// Emits an audit row for 4xx error responses (400/403/404/409) before sending the reply.
// `logAudit` swallows its own insert failures, so this helper never throws on audit failure.
export async function replyError(
  request: FastifyRequest,
  reply: FastifyReply,
  params: ReplyErrorParams,
): Promise<FastifyReply> {
  if (deferred.has(request)) throw new DeferredReplyError(params);
  if (!params.skipAudit) {
    await logAudit({
      request,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      details: params.details,
    });
  }
  const body: Record<string, unknown> = { error: params.message };
  if (params.errorCode) body.errorCode = params.errorCode;
  if (params.extraBody) Object.assign(body, params.extraBody);
  return reply.code(params.statusCode).send(body);
}
