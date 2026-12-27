import { afterEach, describe, expect, test } from 'bun:test';
import {
  syncProjectDetail,
  readProjectId,
  replaceProjectDetail,
  subscribeProjectDetail,
} from '../../utils/projectHistory';

const { history } = window;
const original = { state: history.state, url: window.location.href };
afterEach(() => {
  history.replaceState(original.state, '', original.url);
});

describe('project detail history', () => {
  test('restores the selected job on direct jumps between identical detail hashes', () => {
    history.replaceState(null, '', '#/projects/manage');
    syncProjectDetail('u1', 'job-a');
    history.pushState(null, '', '#/projects/manage');
    syncProjectDetail('u1', 'job-b');
    const restored: (string | null)[] = [];
    const unsubscribe = subscribeProjectDetail('u1', (id) => restored.push(id));
    try {
      history.go(-2);
      history.go(2);
      history.back();
      expect(restored).toEqual(['job-a', 'job-b']);
    } finally {
      unsubscribe();
    }
    history.forward();
    expect(restored).toHaveLength(2);
  });

  test('each detail entry restores its own job after returning to the list', () => {
    history.replaceState(null, '', '#/projects/manage');
    const start = history.length;
    syncProjectDetail('u1', 'job-a');
    syncProjectDetail('u1', 'job-a');
    expect(window.location.hash).toBe('#/projects/detail');
    history.pushState(null, '', '#/projects/manage');
    syncProjectDetail('u1', 'job-b');
    history.pushState(null, '', '#/projects/manage');
    history.back();
    expect(readProjectId('u1')).toBe('job-b');
    history.back();
    expect(readProjectId('u1')).toBeNull();
    history.back();
    expect(readProjectId('u1')).toBe('job-a');
    history.forward();
    history.forward();
    expect(readProjectId('u1')).toBe('job-b');
    expect(history.length).toBe(start + 4);
  });

  test('redirect replaces a missing or failed detail without adding a history entry', () => {
    history.replaceState(null, '', '#/projects/detail');
    const start = history.length;
    expect(readProjectId('u1')).toBeNull();
    replaceProjectDetail();
    syncProjectDetail('u1', null);
    expect(window.location.hash).toBe('#/projects/manage');
    replaceProjectDetail();
    expect(history.state).toBeNull();
    expect(history.length).toBe(start);
  });

  test('ignores a different account and invalid selections', () => {
    syncProjectDetail('u1', 'job-a');
    expect(readProjectId('u2')).toBeNull();
    history.replaceState({ userId: 'u1', projectId: 123 }, '', '#/projects/detail');
    expect(readProjectId('u1')).toBeNull();
  });
});
