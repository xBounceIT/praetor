import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import * as realDrizzle from '../../db/drizzle.ts';
import * as realProjectRuleRecipientsRepo from '../../repositories/projectRuleRecipientsRepo.ts';
import * as realProjectRulesRepo from '../../repositories/projectRulesRepo.ts';
import * as realProjectsRepo from '../../repositories/projectsRepo.ts';
import * as realRolesRepo from '../../repositories/rolesRepo.ts';
import * as realUserAssignmentsRepo from '../../repositories/userAssignmentsRepo.ts';
import * as realUsersRepo from '../../repositories/usersRepo.ts';
import * as realAudit from '../../utils/audit.ts';
import * as realPermissions from '../../utils/permissions.ts';
import {
  installAuthMiddlewareMock,
  restoreAuthMiddlewareMock,
} from '../helpers/authMiddlewareMock.ts';
import { buildRouteTestApp } from '../helpers/buildRouteTestApp.ts';
import { sessionFixture } from '../helpers/sessionFixture.ts';
import { TX_SENTINEL } from '../helpers/txSentinel.ts';
import { makeWithDbTransactionMock } from '../helpers/withDbTransactionMock.ts';

const usersRepoSnap = { ...realUsersRepo };
const rolesRepoSnap = { ...realRolesRepo };
const permissionsSnap = { ...realPermissions };
const projectRulesRepoSnap = { ...realProjectRulesRepo };
const recipientsRepoSnap = { ...realProjectRuleRecipientsRepo };
const projectsRepoSnap = { ...realProjectsRepo };
const userAssignmentsRepoSnap = { ...realUserAssignmentsRepo };
const auditSnap = { ...realAudit };
const drizzleSnap = { ...realDrizzle };

const findAuthUserByIdMock = mock();
const userHasRoleMock = mock();
const getRolePermissionsMock = mock();
const listRulesMock = mock();
const createRuleMock = mock();
const updateRuleMock = mock();
const findRuleMock = mock();
const deleteRuleMock = mock();
const listRecipientOptionsMock = mock();
const findInvalidRecipientIdsMock = mock();
const findInvalidScheduleFilterIdsMock = mock();
const findProjectNameMock = mock();
const isProjectAssignedToUserMock = mock();
const logAuditMock = mock(async () => undefined);
const { withDbTransactionMock, resetWithDbTransactionMock } = makeWithDbTransactionMock();

let routePlugin: FastifyPluginAsync;
let app: FastifyInstance;
let currentPermissions: string[];

const USER = {
  id: 'u1',
  name: 'Manager',
  username: 'manager',
  role: 'manager',
  avatarInitials: 'MG',
  isDisabled: false,
  sessionVersion: 1,
  tokenVersion: 1,
};

const authHeaders = () => ({ authorization: `Bearer ${sessionFixture({ userId: USER.id })}` });

const SAMPLE_RULE = {
  id: 'pr-1',
  projectId: 'p1',
  name: 'Budget warning',
  field: 'budget_used_pct',
  operator: 'gte',
  value: '80',
  conditionLogic: 'and' as const,
  conditions: [{ field: 'budget_used_pct', operator: 'gte', value: '80', valueType: 'literal' }],
  actionType: 'notify',
  actionConfig: {
    recipientUserIds: ['u2'],
    recipientRoleIds: ['manager'],
    webhookIds: [],
    actions: [
      { type: 'notify', recipientType: 'user', recipientUserIds: ['u2'] },
      { type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] },
    ],
  },
  evaluationMode: 'continuous' as const,
  schedule: { frequency: 'monthly' as const, userIds: [], taskIds: [] },
  isEnabled: true,
  conditionMet: false,
  lastTriggeredAt: null,
  lastEvaluatedPeriod: null,
  createdBy: 'u1',
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

beforeAll(async () => {
  installAuthMiddlewareMock();

  mock.module('../../repositories/usersRepo.ts', () => ({
    ...usersRepoSnap,
    findAuthUserById: findAuthUserByIdMock,
  }));
  mock.module('../../repositories/rolesRepo.ts', () => ({
    ...rolesRepoSnap,
    userHasRole: userHasRoleMock,
  }));
  mock.module('../../utils/permissions.ts', () => ({
    ...permissionsSnap,
    getRolePermissions: getRolePermissionsMock,
  }));
  mock.module('../../repositories/projectRulesRepo.ts', () => ({
    ...projectRulesRepoSnap,
    listByProject: listRulesMock,
    create: createRuleMock,
    update: updateRuleMock,
    findByProjectAndId: findRuleMock,
    deleteByProjectAndId: deleteRuleMock,
    normalizeProjectRuleActionConfig: projectRulesRepoSnap.normalizeProjectRuleActionConfig,
  }));
  mock.module('../../repositories/projectRuleRecipientsRepo.ts', () => ({
    ...recipientsRepoSnap,
    listRecipientOptions: listRecipientOptionsMock,
    findInvalidRecipientIds: findInvalidRecipientIdsMock,
    findInvalidScheduleFilterIds: findInvalidScheduleFilterIdsMock,
  }));
  mock.module('../../repositories/projectsRepo.ts', () => ({
    ...projectsRepoSnap,
    findClientIdAndName: findProjectNameMock,
  }));
  mock.module('../../repositories/userAssignmentsRepo.ts', () => ({
    ...userAssignmentsRepoSnap,
    isProjectAssignedToUser: isProjectAssignedToUserMock,
  }));
  mock.module('../../utils/audit.ts', () => ({
    ...auditSnap,
    logAudit: logAuditMock,
  }));
  mock.module('../../db/drizzle.ts', () => ({
    ...drizzleSnap,
    withDbTransaction: withDbTransactionMock,
  }));

  routePlugin = (await import('../../routes/project-rules.ts')).default;
});

afterAll(() => {
  restoreAuthMiddlewareMock();
  mock.module('../../repositories/usersRepo.ts', () => usersRepoSnap);
  mock.module('../../repositories/rolesRepo.ts', () => rolesRepoSnap);
  mock.module('../../utils/permissions.ts', () => permissionsSnap);
  mock.module('../../repositories/projectRulesRepo.ts', () => projectRulesRepoSnap);
  mock.module('../../repositories/projectRuleRecipientsRepo.ts', () => recipientsRepoSnap);
  mock.module('../../repositories/projectsRepo.ts', () => projectsRepoSnap);
  mock.module('../../repositories/userAssignmentsRepo.ts', () => userAssignmentsRepoSnap);
  mock.module('../../utils/audit.ts', () => auditSnap);
  mock.module('../../db/drizzle.ts', () => drizzleSnap);
});

beforeEach(async () => {
  for (const fn of [
    findAuthUserByIdMock,
    userHasRoleMock,
    getRolePermissionsMock,
    listRulesMock,
    createRuleMock,
    updateRuleMock,
    findRuleMock,
    deleteRuleMock,
    listRecipientOptionsMock,
    findInvalidRecipientIdsMock,
    findInvalidScheduleFilterIdsMock,
    findProjectNameMock,
    isProjectAssignedToUserMock,
    logAuditMock,
    withDbTransactionMock,
  ]) {
    fn.mockReset();
  }
  resetWithDbTransactionMock();
  currentPermissions = ['projects.economics.view', 'projects.rules.view'];
  findAuthUserByIdMock.mockResolvedValue(USER);
  userHasRoleMock.mockResolvedValue(true);
  getRolePermissionsMock.mockImplementation(async () => currentPermissions);
  isProjectAssignedToUserMock.mockResolvedValue(true);
  findInvalidRecipientIdsMock.mockResolvedValue({ userIds: [], roleIds: [], webhookIds: [] });
  findInvalidScheduleFilterIdsMock.mockResolvedValue({ userIds: [], taskIds: [] });
  findProjectNameMock.mockResolvedValue({ clientId: 'c1', name: 'Project' });
  app = await buildRouteTestApp(routePlugin, '/api/projects');
});

afterEach(async () => {
  await app.close();
});

describe('project rule routes', () => {
  test('403 without projects.rules.view', async () => {
    currentPermissions = [];

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(403);
    expect(listRulesMock).not.toHaveBeenCalled();
  });

  test('403 when the user lacks project assignment and manage_all.view', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.view'];
    isProjectAssignedToUserMock.mockResolvedValue(false);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(403);
    expect(listRulesMock).not.toHaveBeenCalled();
  });

  test('GET rules hides cost-derived rules without reports.cost.view', async () => {
    const hoursRule = {
      ...SAMPLE_RULE,
      id: 'pr-hours',
      name: 'Hours warning',
      field: 'hours_to_date',
      value: '40',
      conditions: [{ field: 'hours_to_date', operator: 'gte', value: '40', valueType: 'literal' }],
    };
    const costTargetRule = {
      ...SAMPLE_RULE,
      id: 'pr-cost-target',
      name: 'Margin warning',
      field: 'revenue',
      value: 'cost_to_date',
      conditions: [
        {
          field: 'revenue',
          operator: 'gte',
          value: 'cost_to_date',
          valueType: 'field',
        },
      ],
    };
    listRulesMock.mockResolvedValue([SAMPLE_RULE, hoursRule, costTargetRule]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).map((rule: { name: string }) => rule.name)).toEqual([
      'Hours warning',
    ]);
  });

  test('GET rules retains cost-derived rules with reports.cost.view', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.view', 'reports.cost.view'];
    listRulesMock.mockResolvedValue([SAMPLE_RULE]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)[0].name).toBe('Budget warning');
  });

  test('GET rules redacts webhook identifiers without administration.webhooks.view', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.view', 'reports.cost.view'];
    listRulesMock.mockResolvedValue([
      {
        ...SAMPLE_RULE,
        actionConfig: {
          ...SAMPLE_RULE.actionConfig,
          webhookIds: ['webhook-1'],
          actions: [
            ...SAMPLE_RULE.actionConfig.actions,
            { type: 'webhook', webhookId: 'webhook-1' },
          ],
        },
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    const [redactedRule] = JSON.parse(res.body);
    expect(redactedRule.actionType).toBe('webhook');
    expect(redactedRule.actionConfig).toEqual({
      ...SAMPLE_RULE.actionConfig,
      webhookIds: [],
      actions: SAMPLE_RULE.actionConfig.actions,
    });
  });

  test('GET rules retains webhook identifiers for authorized callers', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.rules.view',
      'reports.cost.view',
      'administration.webhooks.view',
    ];
    const rule = {
      ...SAMPLE_RULE,
      actionConfig: {
        ...SAMPLE_RULE.actionConfig,
        webhookIds: ['webhook-1'],
        actions: [...SAMPLE_RULE.actionConfig.actions, { type: 'webhook', webhookId: 'webhook-1' }],
      },
    };
    listRulesMock.mockResolvedValue([rule]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)[0].actionConfig).toEqual(rule.actionConfig);
  });

  test('GET rules marks a redacted legacy webhook-only config as webhook', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.view', 'reports.cost.view'];
    listRulesMock.mockResolvedValue([
      {
        ...SAMPLE_RULE,
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: [],
          webhookIds: ['webhook-1'],
          actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
        },
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)[0]).toEqual(
      expect.objectContaining({
        actionType: 'webhook',
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: [],
          webhookIds: [],
          actions: [],
        },
      }),
    );
  });

  test('GET recipients returns webhook options to authorized callers', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.rules.view',
      'administration.webhooks.view',
    ];
    listRecipientOptionsMock.mockResolvedValue({
      users: [{ id: 'u2', name: 'Alice', username: 'alice', avatarInitials: 'AL' }],
      roles: [{ id: 'manager', name: 'Manager' }],
      webhooks: [{ id: 'webhook-1', name: 'Slack' }],
      filters: {
        users: [
          {
            id: 'u2',
            name: 'Alice',
            username: 'alice',
            avatarInitials: 'AL',
            isDisabled: false,
          },
        ],
        tasks: [{ id: 't1', name: 'Analysis', isDisabled: false }],
      },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules/recipients',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).users[0].id).toBe('u2');
    expect(JSON.parse(res.body).webhooks[0].id).toBe('webhook-1');
    expect(listRecipientOptionsMock).toHaveBeenCalledWith('p1');
  });

  test('GET recipients hides webhook options without administration.webhooks.view', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.view'];
    listRecipientOptionsMock.mockResolvedValue({
      users: [{ id: 'u2', name: 'Alice', username: 'alice', avatarInitials: 'AL' }],
      roles: [{ id: 'manager', name: 'Manager' }],
      webhooks: [{ id: 'webhook-1', name: 'Slack' }],
      filters: { users: [], tasks: [] },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/p1/rules/recipients',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).webhooks).toEqual([]);
  });

  test('POST rejects cost-derived fields without reports.cost.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Budget',
        field: 'budget_used_pct',
        operator: 'gte',
        value: '80',
        actionConfig: { recipientUserIds: [], recipientRoleIds: ['manager'] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toContain('requires reports.cost.view');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects cost-derived target fields without reports.cost.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Revenue vs cost',
        conditions: [
          { field: 'revenue', operator: 'gt', value: 'cost_to_date', valueType: 'field' },
        ],
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toContain('cost_to_date requires reports.cost.view');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects field targets on unary conditions', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
      'reports.cost.view',
      'administration.webhooks.view',
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Malformed boolean webhook',
        conditions: [
          {
            field: 'is_disabled',
            operator: 'is_false',
            value: 'cost_to_date',
            valueType: 'field',
          },
        ],
        actionConfig: { actions: [{ type: 'webhook', webhookId: 'webhook-1' }] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('unary operator cannot compare another field');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST accepts an empty legacy value for a unary condition', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    const createdRule = {
      ...SAMPLE_RULE,
      field: 'description',
      operator: 'is_empty',
      value: '',
      conditions: [{ field: 'description', operator: 'is_empty', value: '', valueType: 'literal' }],
    };
    createRuleMock.mockResolvedValue(createdRule);

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Missing description',
        field: 'description',
        operator: 'is_empty',
        value: '',
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        field: 'description',
        operator: 'is_empty',
        value: '',
        conditions: [
          { field: 'description', operator: 'is_empty', value: '', valueType: 'literal' },
        ],
      }),
      TX_SENTINEL,
    );
  });

  test('POST creates a rule and writes an audit log', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    const createdRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      conditions: [
        { field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' },
        { field: 'revenue', operator: 'gt', value: 'hours_to_date', valueType: 'field' },
      ],
      actionConfig: {
        recipientUserIds: ['u2'],
        recipientRoleIds: [],
        webhookIds: [],
        actions: [{ type: 'notify', recipientType: 'user', recipientUserIds: ['u2'] }],
      },
    };
    createRuleMock.mockResolvedValue(createdRule);

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Revenue',
        conditionLogic: 'and',
        conditions: [
          { field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' },
          { field: 'revenue', operator: 'gt', value: 'hours_to_date', valueType: 'field' },
        ],
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body)).toEqual(createdRule);
    expect(createRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.stringMatching(/^pr-/),
        projectId: 'p1',
        createdBy: USER.id,
        name: 'Revenue',
        conditionLogic: 'and',
        conditions: [
          { field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' },
          { field: 'revenue', operator: 'gt', value: 'hours_to_date', valueType: 'field' },
        ],
        actionType: 'notify',
      }),
      TX_SENTINEL,
    );
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project_rule.created', entityType: 'project_rule' }),
    );
  });

  test('POST creates a rule with notification and webhook actions', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
      'administration.webhooks.view',
    ];
    const createdRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: ['manager'],
        webhookIds: ['webhook-1'],
        actions: [
          { type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] },
          { type: 'webhook', webhookId: 'webhook-1' },
        ],
      },
    };
    createRuleMock.mockResolvedValue(createdRule);

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Revenue',
        conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
        actionConfig: {
          actions: [
            { type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] },
            { type: 'webhook', webhookId: 'webhook-1' },
          ],
        },
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionType: 'notify',
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: ['manager'],
          webhookIds: ['webhook-1'],
          actions: [
            { type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] },
            { type: 'webhook', webhookId: 'webhook-1' },
          ],
        },
      }),
      TX_SENTINEL,
    );
  });

  test('POST creates a monthly time-entry check scoped to one user and task', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    const periodicRule = {
      ...SAMPLE_RULE,
      name: 'Monthly activity check',
      field: 'period_hours',
      operator: 'eq',
      value: '0',
      conditions: [
        { field: 'period_hours', operator: 'eq', value: '0', valueType: 'literal' as const },
      ],
      evaluationMode: 'periodic' as const,
      schedule: {
        frequency: 'monthly:third:1' as const,
        userIds: ['u2'],
        taskIds: ['t1'],
      },
    };
    createRuleMock.mockResolvedValue(periodicRule);

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: periodicRule.name,
        conditions: periodicRule.conditions,
        evaluationMode: 'periodic',
        schedule: periodicRule.schedule,
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(201);
    expect(findInvalidScheduleFilterIdsMock).toHaveBeenCalledWith(
      'p1',
      periodicRule.schedule,
      TX_SENTINEL,
      { userIds: undefined, taskIds: undefined },
    );
    expect(createRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        evaluationMode: 'periodic',
        schedule: periodicRule.schedule,
      }),
      TX_SENTINEL,
    );
  });

  test('POST rejects an invalid custom monthly pattern', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Invalid monthly pattern',
        conditions: [{ field: 'period_hours', operator: 'eq', value: '0', valueType: 'literal' }],
        evaluationMode: 'periodic',
        schedule: {
          frequency: 'monthly:fifth:1',
          userIds: [],
          taskIds: [],
        },
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST accepts text conditions longer than the legacy varchar limit', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    const longValue = 'x'.repeat(1_000);
    createRuleMock.mockResolvedValue({
      ...SAMPLE_RULE,
      field: 'description',
      operator: 'contains',
      value: longValue,
      conditions: [
        { field: 'description', operator: 'contains', value: longValue, valueType: 'literal' },
      ],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Long description fragment',
        conditions: [
          { field: 'description', operator: 'contains', value: longValue, valueType: 'literal' },
        ],
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(201);
    expect(createRuleMock).toHaveBeenCalledWith(
      expect.objectContaining({
        value: longValue,
        conditions: [
          { field: 'description', operator: 'contains', value: longValue, valueType: 'literal' },
        ],
      }),
      TX_SENTINEL,
    );
  });

  test('POST rejects oversized schedule filters before repository work', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    const actionConfig = { recipientUserIds: ['u2'], recipientRoleIds: [] };
    const condition = {
      field: 'description',
      operator: 'contains',
      value: 'delivery',
      valueType: 'literal',
    };

    const tooManyUserFilters = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Oversized filters',
        conditions: [condition],
        evaluationMode: 'periodic',
        schedule: {
          frequency: 'monthly',
          userIds: Array.from({ length: 2_001 }, (_, index) => `u${index}`),
          taskIds: [],
        },
        actionConfig,
      },
    });

    expect(tooManyUserFilters.statusCode).toBe(400);
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects webhook actions without administration.webhooks.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    createRuleMock.mockResolvedValue({
      ...SAMPLE_RULE,
      actionType: 'webhook',
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-1'],
        actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Webhook',
        field: 'revenue',
        operator: 'gte',
        value: '1000',
        actionConfig: {
          actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
        },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects technical linkage fields and unsupported operators', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];

    const badField = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Technical field',
        field: 'client_id',
        operator: 'eq',
        value: 'c1',
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });
    expect(badField.statusCode).toBe(400);
    expect(JSON.parse(badField.body).error).toBe('field must be a supported project rule field');

    const badOperator = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Bad operator',
        field: 'status',
        operator: 'gte',
        value: 'active',
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });
    expect(badOperator.statusCode).toBe(400);
    expect(JSON.parse(badOperator.body).error).toBe('operator is not valid for field');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects an empty conditions array', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'No conditions',
        conditions: [],
        actionConfig: { recipientUserIds: ['u2'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('At least one condition is required');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects invalid recipients', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
    ];
    findInvalidRecipientIdsMock.mockResolvedValue({
      userIds: ['u-missing'],
      roleIds: [],
      webhookIds: [],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Revenue',
        field: 'revenue',
        operator: 'gte',
        value: '1000',
        actionConfig: { recipientUserIds: ['u-missing'], recipientRoleIds: [] },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('POST rejects missing or disabled webhooks', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.create',
      'administration.webhooks.view',
    ];
    findInvalidRecipientIdsMock.mockResolvedValue({
      userIds: [],
      roleIds: [],
      webhookIds: ['webhook-missing'],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/projects/p1/rules',
      headers: authHeaders(),
      payload: {
        name: 'Webhook',
        field: 'revenue',
        operator: 'gte',
        value: '1000',
        actionConfig: {
          actions: [{ type: 'webhook', webhookId: 'webhook-missing' }],
        },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(createRuleMock).not.toHaveBeenCalled();
  });

  test('PUT enforces rule ownership under the project', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    findRuleMock.mockResolvedValue(null);

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-missing',
      headers: authHeaders(),
      payload: { isEnabled: false },
    });

    expect(res.statusCode).toBe(404);
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT conceals cost-derived rules without reports.cost.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    findRuleMock.mockResolvedValue(SAMPLE_RULE);

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: false },
    });

    expect(res.statusCode).toBe(404);
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT rejects an empty update payload', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('At least one rule field is required');
    expect(findRuleMock).not.toHaveBeenCalled();
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT rejects newly added webhook actions without administration.webhooks.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    findRuleMock.mockResolvedValue(SAMPLE_RULE);

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        actionConfig: {
          actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
        },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(findInvalidRecipientIdsMock).not.toHaveBeenCalled();
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT preserves hidden webhook actions when updating visible recipients', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      actionConfig: {
        ...SAMPLE_RULE.actionConfig,
        webhookIds: ['webhook-1'],
        actions: [...SAMPLE_RULE.actionConfig.actions, { type: 'webhook', webhookId: 'webhook-1' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockImplementation(async (_projectId, _ruleId, patch) => ({
      ...existingRule,
      ...patch,
    }));

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        actionConfig: {
          actions: [{ type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] }],
        },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: ['manager'],
          webhookIds: ['webhook-1'],
          actions: [
            { type: 'notify', recipientType: 'role', recipientRoleIds: ['manager'] },
            { type: 'webhook', webhookId: 'webhook-1' },
          ],
        },
      }),
      TX_SENTINEL,
    );
  });

  test('PUT preserves a hidden webhook-only action when visible actions are empty', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      actionType: 'webhook' as const,
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-1'],
        actions: [{ type: 'webhook' as const, webhookId: 'webhook-1' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockImplementation(async (_projectId, _ruleId, patch) => ({
      ...existingRule,
      ...patch,
    }));

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        name: 'Renamed webhook rule',
        actionType: 'webhook',
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: [],
          webhookIds: [],
          actions: [],
        },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        name: 'Renamed webhook rule',
        actionType: 'webhook',
        actionConfig: existingRule.actionConfig,
      }),
      TX_SENTINEL,
    );
    expect(JSON.parse(res.body).actionConfig).toEqual({
      recipientUserIds: [],
      recipientRoleIds: [],
      webhookIds: [],
      actions: [],
    });
  });

  test('PUT marks a rule as webhook-only when no visible actions remain', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      actionConfig: {
        ...SAMPLE_RULE.actionConfig,
        webhookIds: ['webhook-1'],
        actions: [...SAMPLE_RULE.actionConfig.actions, { type: 'webhook', webhookId: 'webhook-1' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockImplementation(async (_projectId, _ruleId, patch) => ({
      ...existingRule,
      ...patch,
    }));

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        actionType: 'notify',
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: [],
          webhookIds: [],
          actions: [],
        },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        actionType: 'webhook',
        actionConfig: {
          recipientUserIds: [],
          recipientRoleIds: [],
          webhookIds: ['webhook-1'],
          actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
        },
      }),
      TX_SENTINEL,
    );
    expect(JSON.parse(res.body).actionType).toBe('webhook');
  });

  test('PUT preserves evaluation state when a custom monthly pattern is unchanged', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      evaluationMode: 'periodic' as const,
      schedule: {
        frequency: 'monthly:third:1' as const,
        userIds: ['u1', 'u2'],
        taskIds: ['t1', 't2'],
      },
      conditionMet: true,
      lastEvaluatedPeriod: 'monthly:UTC:2026-05-01:2026-06-01',
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockImplementation(async (_projectId, _ruleId, patch) => ({
      ...existingRule,
      ...patch,
    }));

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        name: 'Renamed without resetting',
        field: existingRule.field,
        operator: existingRule.operator,
        value: existingRule.value,
        conditionLogic: existingRule.conditionLogic,
        conditions: existingRule.conditions,
        actionType: existingRule.actionType,
        actionConfig: existingRule.actionConfig,
        evaluationMode: existingRule.evaluationMode,
        schedule: {
          frequency: 'monthly:third:1',
          userIds: ['u2', 'u1'],
          taskIds: ['t2', 't1'],
        },
        isEnabled: true,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        name: 'Renamed without resetting',
        schedule: existingRule.schedule,
        resetCondition: false,
      }),
      TX_SENTINEL,
    );
  });

  test('PUT accepts an unchanged unary condition from the full form payload', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'description',
      operator: 'is_empty',
      value: '',
      conditions: [{ field: 'description', operator: 'is_empty', value: '', valueType: 'literal' }],
      conditionMet: true,
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockImplementation(async (_projectId, _ruleId, patch) => ({
      ...existingRule,
      ...patch,
    }));

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        name: existingRule.name,
        field: existingRule.field,
        operator: existingRule.operator,
        value: '',
        conditionLogic: existingRule.conditionLogic,
        conditions: existingRule.conditions,
        actionType: existingRule.actionType,
        actionConfig: existingRule.actionConfig,
        evaluationMode: existingRule.evaluationMode,
        schedule: existingRule.schedule,
        isEnabled: existingRule.isEnabled,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        value: '',
        conditions: existingRule.conditions,
        resetCondition: false,
      }),
      TX_SENTINEL,
    );
  });

  test('PUT resets condition state when condition fields change', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      value: '1000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
      conditionMet: true,
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockResolvedValue({
      ...existingRule,
      value: '2000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '2000', valueType: 'literal' }],
      conditionMet: false,
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { value: '2000' },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({
        value: '2000',
        conditions: [{ field: 'revenue', operator: 'gte', value: '2000', valueType: 'literal' }],
        resetCondition: true,
      }),
      TX_SENTINEL,
    );
  });

  test('PUT resets condition state when a disabled rule is re-enabled', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    findRuleMock.mockResolvedValue({ ...SAMPLE_RULE, isEnabled: false, conditionMet: true });
    updateRuleMock.mockResolvedValue({ ...SAMPLE_RULE, isEnabled: true, conditionMet: false });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: true },
    });

    expect(res.statusCode).toBe(200);
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({ isEnabled: true, resetCondition: true }),
      TX_SENTINEL,
    );
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project_rule.enabled' }),
    );
  });

  test('PUT rejects re-enabling webhook rules without administration.webhooks.view', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
      isEnabled: false,
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-1'],
        actions: [{ type: 'webhook', webhookId: 'webhook-1' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: true },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(findInvalidRecipientIdsMock).not.toHaveBeenCalled();
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT rejects edits to enabled rules that reference an inactive hidden webhook', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-disabled'],
        actions: [{ type: 'webhook', webhookId: 'webhook-disabled' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockResolvedValue({ ...existingRule, name: 'Renamed rule' });
    findInvalidRecipientIdsMock.mockImplementation(async (...args: unknown[]) => {
      const options = args[3] as { allowedDisabledWebhookIds?: string[] } | undefined;
      return options?.allowedDisabledWebhookIds?.includes('webhook-disabled')
        ? { userIds: [], roleIds: [], webhookIds: [] }
        : { userIds: [], roleIds: [], webhookIds: ['webhook-disabled'] };
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { name: 'Renamed rule' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('actionConfig contains invalid recipients or webhooks');
    expect(findInvalidRecipientIdsMock).toHaveBeenCalledWith(
      'p1',
      existingRule.actionConfig,
      TX_SENTINEL,
      { allowedDisabledWebhookIds: [], allowedUnassignedRoleIds: [] },
    );
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT can disable a rule that references an existing inactive webhook', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-disabled'],
        actions: [{ type: 'webhook', webhookId: 'webhook-disabled' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockResolvedValue({ ...existingRule, isEnabled: false });
    findInvalidRecipientIdsMock.mockImplementation(async (...args: unknown[]) => {
      const options = args[3] as { allowedDisabledWebhookIds?: string[] } | undefined;
      return options?.allowedDisabledWebhookIds?.includes('webhook-disabled')
        ? { userIds: [], roleIds: [], webhookIds: [] }
        : { userIds: [], roleIds: [], webhookIds: ['webhook-disabled'] };
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: false },
    });

    expect(res.statusCode).toBe(200);
    expect(findInvalidRecipientIdsMock).toHaveBeenCalledWith(
      'p1',
      existingRule.actionConfig,
      TX_SENTINEL,
      { allowedDisabledWebhookIds: ['webhook-disabled'], allowedUnassignedRoleIds: [] },
    );
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({ isEnabled: false, resetCondition: false }),
      TX_SENTINEL,
    );
    expect(JSON.parse(res.body).actionConfig).toEqual({
      recipientUserIds: [],
      recipientRoleIds: [],
      webhookIds: [],
      actions: [],
    });
  });

  test('PUT can disable a rule whose role no longer has eligible project assignees', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    findRuleMock.mockResolvedValue(SAMPLE_RULE);
    updateRuleMock.mockResolvedValue({ ...SAMPLE_RULE, isEnabled: false });
    findInvalidRecipientIdsMock.mockImplementation(async (...args: unknown[]) => {
      const options = args[3] as { allowedUnassignedRoleIds?: string[] } | undefined;
      return options?.allowedUnassignedRoleIds?.includes('manager')
        ? { userIds: [], roleIds: [], webhookIds: [] }
        : { userIds: [], roleIds: ['manager'], webhookIds: [] };
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: false },
    });

    expect(res.statusCode).toBe(200);
    expect(findInvalidRecipientIdsMock).toHaveBeenCalledWith(
      'p1',
      SAMPLE_RULE.actionConfig,
      TX_SENTINEL,
      {
        allowedDisabledWebhookIds: [],
        allowedUnassignedRoleIds: ['manager'],
      },
    );
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({ isEnabled: false, resetCondition: false }),
      TX_SENTINEL,
    );
  });

  test('PUT can disable a periodic rule whose schedule filters were deleted', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'period_hours',
      operator: 'eq',
      value: '0',
      conditions: [
        { field: 'period_hours', operator: 'eq', value: '0', valueType: 'literal' as const },
      ],
      evaluationMode: 'periodic' as const,
      schedule: {
        frequency: 'monthly' as const,
        userIds: ['deleted-user'],
        taskIds: ['deleted-task'],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    updateRuleMock.mockResolvedValue({ ...existingRule, isEnabled: false });
    findInvalidScheduleFilterIdsMock.mockImplementation(async (...args: unknown[]) => {
      const allowed = args[3] as { userIds?: string[]; taskIds?: string[] } | undefined;
      return allowed?.userIds?.includes('deleted-user') && allowed.taskIds?.includes('deleted-task')
        ? { userIds: [], taskIds: [] }
        : { userIds: ['deleted-user'], taskIds: ['deleted-task'] };
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: false },
    });

    expect(res.statusCode).toBe(200);
    expect(findInvalidScheduleFilterIdsMock).toHaveBeenCalledWith(
      'p1',
      existingRule.schedule,
      TX_SENTINEL,
      {
        userIds: ['deleted-user'],
        taskIds: ['deleted-task'],
      },
    );
    expect(updateRuleMock).toHaveBeenCalledWith(
      'p1',
      'pr-1',
      expect.objectContaining({ isEnabled: false, resetCondition: false }),
      TX_SENTINEL,
    );
  });

  test('PUT rejects re-enabling a periodic rule whose schedule filters were deleted', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'period_hours',
      operator: 'eq',
      value: '0',
      conditions: [
        { field: 'period_hours', operator: 'eq', value: '0', valueType: 'literal' as const },
      ],
      evaluationMode: 'periodic' as const,
      schedule: {
        frequency: 'monthly' as const,
        userIds: ['deleted-user'],
        taskIds: ['deleted-task'],
      },
      isEnabled: false,
    };
    findRuleMock.mockResolvedValue(existingRule);
    findInvalidScheduleFilterIdsMock.mockResolvedValue({
      userIds: ['deleted-user'],
      taskIds: ['deleted-task'],
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: true },
    });

    expect(res.statusCode).toBe(400);
    expect(findInvalidScheduleFilterIdsMock).toHaveBeenCalledWith(
      'p1',
      existingRule.schedule,
      TX_SENTINEL,
      { userIds: [], taskIds: [] },
    );
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT rejects re-enabling a rule whose role has no eligible project assignees', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'reports.cost.view',
    ];
    const existingRule = { ...SAMPLE_RULE, isEnabled: false };
    findRuleMock.mockResolvedValue(existingRule);
    findInvalidRecipientIdsMock.mockResolvedValue({
      userIds: [],
      roleIds: ['manager'],
      webhookIds: [],
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: { isEnabled: true },
    });

    expect(res.statusCode).toBe(400);
    expect(findInvalidRecipientIdsMock).toHaveBeenCalledWith(
      'p1',
      existingRule.actionConfig,
      TX_SENTINEL,
      { allowedDisabledWebhookIds: [], allowedUnassignedRoleIds: [] },
    );
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('PUT rejects newly added inactive webhooks on disabled rules', async () => {
    currentPermissions = [
      'projects.economics.view',
      'projects.economics.edit',
      'projects.rules.update',
      'administration.webhooks.view',
    ];
    const existingRule = {
      ...SAMPLE_RULE,
      field: 'revenue',
      operator: 'gte',
      value: '1000',
      conditions: [{ field: 'revenue', operator: 'gte', value: '1000', valueType: 'literal' }],
      isEnabled: false,
      actionConfig: {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-existing'],
        actions: [{ type: 'webhook', webhookId: 'webhook-existing' }],
      },
    };
    findRuleMock.mockResolvedValue(existingRule);
    findInvalidRecipientIdsMock.mockResolvedValue({
      userIds: [],
      roleIds: [],
      webhookIds: ['webhook-new-disabled'],
    });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
      payload: {
        isEnabled: false,
        actionConfig: {
          actions: [{ type: 'webhook', webhookId: 'webhook-new-disabled' }],
        },
      },
    });

    expect(res.statusCode).toBe(400);
    expect(findInvalidRecipientIdsMock).toHaveBeenCalledWith(
      'p1',
      {
        recipientUserIds: [],
        recipientRoleIds: [],
        webhookIds: ['webhook-new-disabled'],
        actions: [{ type: 'webhook', webhookId: 'webhook-new-disabled' }],
      },
      TX_SENTINEL,
      { allowedDisabledWebhookIds: ['webhook-existing'], allowedUnassignedRoleIds: [] },
    );
    expect(updateRuleMock).not.toHaveBeenCalled();
  });

  test('DELETE checks ownership and writes an audit log', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.delete', 'reports.cost.view'];
    findRuleMock.mockResolvedValue(SAMPLE_RULE);
    deleteRuleMock.mockResolvedValue(true);

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(204);
    expect(deleteRuleMock).toHaveBeenCalledWith('p1', 'pr-1', TX_SENTINEL);
    expect(logAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project_rule.deleted', entityType: 'project_rule' }),
    );
  });

  test('DELETE conceals cost-derived rules without reports.cost.view', async () => {
    currentPermissions = ['projects.economics.view', 'projects.rules.delete'];
    findRuleMock.mockResolvedValue(SAMPLE_RULE);

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/projects/p1/rules/pr-1',
      headers: authHeaders(),
    });

    expect(res.statusCode).toBe(404);
    expect(deleteRuleMock).not.toHaveBeenCalled();
    expect(logAuditMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'project_rule.deleted' }),
    );
  });
});
