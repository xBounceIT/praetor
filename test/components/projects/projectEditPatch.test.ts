import { expect, test } from 'bun:test';
import { projectEditPatch } from '../../../components/projects/projectEditPatch';
import type { Project } from '../../../types';

const project: Project = {
  id: 'p1',
  name: 'job',
  clientId: 'c1',
  status: 'in_corso',
  tipo: 'attivo',
  tipoConfirmed: true,
  revenue: 42.01,
  description: 'original',
  version: 'v1',
};
test('description edit does not resubmit stale status, links or economics', () => {
  expect(
    projectEditPatch(project, {
      name: 'job',
      status: 'in_corso',
      tipo: 'attivo',
      revenue: 42.01,
      offerId: null,
      description: 'edited',
    }),
  ).toEqual({ version: 'v1', description: 'edited' });
});
test('explicit clears, transitions and first type confirmations survive the diff', () => {
  expect(
    projectEditPatch(
      { ...project, tipoConfirmed: false },
      { status: 'in_pausa', tipo: 'attivo', description: '', revenue: null },
    ),
  ).toEqual({
    version: 'v1',
    status: 'in_pausa',
    tipo: 'attivo',
    description: null,
    revenue: null,
  });
});
