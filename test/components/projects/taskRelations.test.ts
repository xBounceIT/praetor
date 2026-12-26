import { expect, test } from 'bun:test';
import { taskRelations } from '../../../components/projects/taskRelations';

test('task rows preserve first matches, missing links and inherited disabled status', () => {
  const clients = [
    { id: 'a', name: 'Active' },
    { id: 'a', name: 'Duplicate', isDisabled: true },
    { id: 'b', name: 'Disabled', isDisabled: true },
  ];
  const projects = [
    { id: '1', name: 'First', clientId: 'a' },
    { id: '1', name: 'Duplicate', clientId: 'b', isDisabled: true },
    { id: '2', name: 'Disabled client', clientId: 'b' },
    { id: '3', name: 'Disabled project', clientId: 'a', isDisabled: true },
    { id: '4', name: 'Missing client', clientId: 'missing' },
    { id: '5', name: 'Disabled without client', clientId: 'missing', isDisabled: true },
  ];
  const relations = taskRelations(projects, clients);
  for (const projectId of ['1', '2', '3', '4', '5', 'missing']) {
    const project = projects.find((item) => item.id === projectId);
    const client = clients.find((item) => item.id === project?.clientId);
    expect(relations.projectFor({ projectId })).toBe(project);
    expect(relations.clientFor({ projectId })).toBe(client);
    expect(relations.inheritedDisabled({ projectId })).toBe(
      project?.isDisabled || client?.isDisabled || false,
    );
  }
});
