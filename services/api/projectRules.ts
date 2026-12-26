import type {
  ProjectRule,
  ProjectRuleActionConfig,
  ProjectRuleActionType,
  ProjectRuleCondition,
  ProjectRuleConditionLogic,
  ProjectRuleEvaluationMode,
  ProjectRuleRecipientOptions,
  ProjectRuleSchedule,
} from '../../types';
import { fetchApi } from './client';

export type ProjectRulePayload = {
  name: string;
  field: string;
  operator: string;
  value: string;
  conditionLogic?: ProjectRuleConditionLogic;
  conditions?: ProjectRuleCondition[];
  actionType?: ProjectRuleActionType;
  actionConfig: ProjectRuleActionConfig;
  evaluationMode?: ProjectRuleEvaluationMode;
  schedule?: ProjectRuleSchedule;
  isEnabled?: boolean;
};

export const projectRulesApi = {
  list: (projectId: string, signal?: AbortSignal): Promise<ProjectRule[]> =>
    fetchApi<ProjectRule[]>(`/projects/${projectId}/rules`, { signal }),

  getRecipients: (projectId: string, signal?: AbortSignal): Promise<ProjectRuleRecipientOptions> =>
    fetchApi<ProjectRuleRecipientOptions>(`/projects/${projectId}/rules/recipients`, { signal }),

  create: (projectId: string, data: ProjectRulePayload, key: string): Promise<ProjectRule> =>
    fetchApi<ProjectRule>(`/projects/${projectId}/rules`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(data),
    }),

  update: (
    projectId: string,
    ruleId: string,
    data: Partial<ProjectRulePayload> & { configVersion: number },
    key: string,
  ): Promise<ProjectRule> =>
    fetchApi<ProjectRule>(`/projects/${projectId}/rules/${ruleId}`, {
      method: 'PUT',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(data),
    }),

  delete: (projectId: string, ruleId: string, configVersion: number, key: string): Promise<void> =>
    fetchApi<void>(`/projects/${projectId}/rules/${ruleId}?configVersion=${configVersion}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': key },
    }),
};
