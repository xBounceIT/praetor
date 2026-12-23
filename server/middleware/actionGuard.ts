import type { FastifyReply, FastifyRequest } from 'fastify';
import { type ActionId, canEditEconomics, isAction } from '../utils/actionCatalog.ts';
import { requestHasPermission } from '../utils/permissions.ts';
import { DEFAULT_PROJECT_STATUS } from '../utils/projectStatus.ts';
import { forbidden } from '../utils/validation.ts';

// Check fields after Fastify validation. Omitting a field keeps it unchanged.
// These checks supplement the route's existing verb, scope and record guards.
export const requireAction =
  (action: ActionId) => async (request: FastifyRequest, reply: FastifyReply) => {
    if (!requestHasPermission(request, action)) return forbidden(reply, 'Insufficient permissions');
  };

export async function guardProjectFields(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as Record<string, unknown>;
  const creating = request.method === 'POST';
  if (Object.hasOwn(body, 'revenue') && !canEditEconomics(request.user?.permissions))
    return forbidden(reply, 'Project economic editing permission required');
  if (
    body.status !== undefined &&
    !(creating && body.status === DEFAULT_PROJECT_STATUS) &&
    !requestHasPermission(request, 'projects.manage.transition')
  )
    return forbidden(reply, 'Project status permission required');
  if (
    (creating
      ? body.orderId != null || body.offerId != null
      : Object.hasOwn(body, 'orderId') || Object.hasOwn(body, 'offerId')) &&
    !requestHasPermission(request, 'projects.manage.link')
  )
    return forbidden(reply, 'Project link permission required');
}

type DocumentResource =
  | 'sales.client_quotes'
  | 'sales.client_offers'
  | 'accounting.clients_orders'
  | 'accounting.supplier_orders'
  | 'accounting.clients_invoices'
  | 'accounting.supplier_invoices';
export function requireDocumentStatus(
  request: FastifyRequest,
  resource: DocumentResource,
  status: unknown,
) {
  const operation = ['accepted', 'confirmed', 'approved'].includes(String(status))
    ? 'accept'
    : ['denied', 'rejected'].includes(String(status))
      ? 'deny'
      : 'transition';
  const action = resource + '.' + operation;
  if (!isAction(action) || !requestHasPermission(request, action))
    throw Object.assign(new Error('Document status permission required'), { statusCode: 403 });
}

export const guardDocumentFields =
  (resource: DocumentResource) => async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as Record<string, unknown>;
    const creating = request.method === 'POST';
    const status = body.status;
    if (
      resource.endsWith('_invoices') &&
      (status === 'paid' ||
        (Object.hasOwn(body, 'amountPaid') && (!creating || Number(body.amountPaid) !== 0))) &&
      !requestHasPermission(request, resource + '.payment')
    )
      return forbidden(reply, 'Payment permission required');
    if (status === undefined || (creating && (status === 'draft' || status === 'quoted'))) return;
    requireDocumentStatus(request, resource, status);
  };
