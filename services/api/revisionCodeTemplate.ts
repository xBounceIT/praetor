import type { RevisionCodeTemplate } from '../../types';
import { fetchApi } from './client';

type CodeFields = Pick<RevisionCodeTemplate, 'prefix' | 'template' | 'sequencePadding'>;
export type RevisionCodeTemplateUpdate = CodeFields & { expected?: CodeFields };

export const revisionCodeTemplateApi = {
  get: (): Promise<RevisionCodeTemplate> =>
    fetchApi<RevisionCodeTemplate>('/revision-code-template'),

  update: (template: RevisionCodeTemplateUpdate): Promise<RevisionCodeTemplate> =>
    fetchApi<RevisionCodeTemplate>('/revision-code-template', {
      method: 'PUT',
      body: JSON.stringify(template),
    }),
};
