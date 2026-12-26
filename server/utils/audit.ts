import type { FastifyRequest } from 'fastify';
import type { DbExecutor } from '../db/drizzle.ts';
import type { AuditLogDetails } from '../db/schema/auditLogs.ts';
import * as auditLogsRepo from '../repositories/auditLogsRepo.ts';
import siemService from '../services/siem.ts';
import { createChildLogger, serializeError } from './logger.ts';

// Canonical list of `entityType` values written by `logAudit`/`replyError` calls. Shared with
// the frontend log viewer so a typo here surfaces at compile time on both sides instead of
// silently producing a dropdown entry that never matches any rows.
export const AUDIT_ENTITY_TYPES = [
  'auth',
  'route',
  'app_branding',
  'client',
  'client_offer',
  'client_order',
  'client_classification',
  'client_profile_option',
  'client_quote',
  'email_config',
  'invoice',
  'mcp_token',
  'notification',
  'product',
  'product_package',
  'product_category',
  'product_subcategory',
  'product_type',
  'project',
  'project_rule',
  'resale',
  'resale_activity',
  'resale_category',
  'internal_asset',
  'internal_subscription',
  'inventory_option',
  'inventory_flag',
  'reports_ai',
  'reports_ai_message',
  'reports_ai_session',
  'role',
  'saved_view',
  'settings',
  'siem_config',
  'supplier',
  'supplier_invoice',
  'supplier_order',
  'supplier_quote',
  'supplier_quote_attachment',
  'task',
  'user',
  'webhook',
  'work_unit',
] as const;

export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

const logger = createChildLogger({ module: 'audit' });

const SENSITIVE_AUDIT_FIELDS = new Set([
  'password',
  'passwordHash',
  'password_hash',
  'smtpPassword',
  'smtp_password',
  'bindPassword',
  'bind_password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'clientSecret',
  'apiKey',
  'api_key',
  'geminiApiKey',
  'gemini_api_key',
  'openrouterApiKey',
  'openrouter_api_key',
  'anthropicApiKey',
  'anthropic_api_key',
  'openaiApiKey',
  'openai_api_key',
  'localApiKey',
  'local_api_key',
]);

export interface AuditLogParams {
  request: Pick<FastifyRequest, 'ip' | 'user'>;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: AuditLogDetails;
  /** Override user ID - required for the login handler where request.user is not yet populated. */
  userId?: string;
}

export const getAuditChangedFields = (
  input: Record<string, unknown>,
  options: { exclude?: string[] } = {},
): string[] | undefined => {
  const excluded = new Set([...SENSITIVE_AUDIT_FIELDS, ...(options.exclude ?? [])]);
  const changedFields = Object.entries(input)
    .flatMap(([key, value]) => (value !== undefined && !excluded.has(key) ? [key] : []))
    .toSorted((left, right) => left.localeCompare(right));

  return changedFields.length > 0 ? changedFields : undefined;
};

export const deriveToggleAction = (
  changedFields: string[] | undefined,
  toggleKey: string,
  baseAction: string,
  onAction: string,
  offAction: string,
  isOn: boolean | undefined,
): string => {
  if (changedFields?.length === 1 && changedFields[0] === toggleKey) {
    return isOn ? onAction : offAction;
  }
  return baseAction;
};

export const getAuditCounts = (
  input: Record<string, number | null | undefined>,
): Record<string, number> | undefined => {
  const counts = Object.fromEntries(
    Object.entries(input).filter(
      ([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
    ),
  ) as Record<string, number>;

  return Object.keys(counts).length > 0 ? counts : undefined;
};

const normalizeAuditDetails = (details?: AuditLogDetails): AuditLogDetails | null => {
  if (!details) return null;

  const changedFields =
    details.changedFields
      ?.flatMap((field) => {
        if (!field) return [];
        const trimmed = field.trim();
        if (!trimmed || SENSITIVE_AUDIT_FIELDS.has(trimmed)) return [];
        return [trimmed];
      })
      .toSorted((left, right) => left.localeCompare(right)) ?? [];

  const counts = details.counts
    ? Object.fromEntries(
        Object.entries(details.counts).filter(
          ([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
        ),
      )
    : undefined;

  const normalized: AuditLogDetails = {
    targetLabel: details.targetLabel?.trim() || undefined,
    secondaryLabel: details.secondaryLabel?.trim() || undefined,
    changedFields: changedFields.length > 0 ? Array.from(new Set(changedFields)) : undefined,
    counts: counts && Object.keys(counts).length > 0 ? counts : undefined,
    fromValue: details.fromValue?.trim() || undefined,
    toValue: details.toValue?.trim() || undefined,
    reason: details.reason?.trim() || undefined,
  };

  return Object.values(normalized).some((value) => value !== undefined) ? normalized : null;
};

// Stage the durable entry with the business write. Invoke the returned SIEM
// notification only after commit, never on rollback or replay.
export async function stageAudit(
  { request, action, entityType, entityId, details, userId }: AuditLogParams,
  tx?: DbExecutor,
) {
  const effectiveUserId = userId ?? request.user?.id;
  if (!effectiveUserId) throw new Error('Missing audit user');
  const normalizedDetails = normalizeAuditDetails(details);
  // PostgreSQL varchar(100) counts Unicode code points, including supplementary characters.
  const normalizedEntityId = entityId?.match(/^.{0,100}/su)?.[0] ?? null;
  await auditLogsRepo.create(
    {
      userId: effectiveUserId,
      action,
      entityType: entityType ?? null,
      entityId: normalizedEntityId,
      ipAddress: request.ip || 'unknown',
      details: normalizedDetails,
    },
    tx,
  );
  return async () => {
    try {
      await siemService.captureAudit({
        action,
        actorId: effectiveUserId,
        actorName: request.user?.username,
        ipAddress: request.ip || 'unknown',
        entityType: entityType ?? null,
        entityId: normalizedEntityId,
        details: normalizedDetails,
      });
    } catch (err) {
      logger.error(
        { siemInternal: true, err: serializeError(err), action },
        'SIEM audit enqueue failed',
      );
    }
  };
}
export async function logAudit(params: AuditLogParams): Promise<void> {
  const { userId, request, action } = params;
  const effectiveUserId = userId ?? request.user?.id;
  if (!effectiveUserId) {
    logger.warn({ action }, 'Audit log skipped: no user ID available');
    return;
  }

  try {
    const notify = await stageAudit(params);
    await notify();
  } catch (err) {
    logger.error(
      { err: serializeError(err), userId: effectiveUserId, action },
      'Audit log insert failed',
    );
  }
}
