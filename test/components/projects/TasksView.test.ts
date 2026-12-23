import { describe, expect, test } from 'bun:test';

const readTasksViewSource = () =>
  Bun.file(new URL('../../../components/projects/TasksView.tsx', import.meta.url)).text();

describe('TasksView', () => {
  describe('pagination', () => {
    test('delegates rows per page to StandardTable', async () => {
      const source = await readTasksViewSource();

      expect(source).toContain('data={tasks}');
      expect(source).toContain('defaultRowsPerPage={5}');
      expect(source).not.toContain('paginatedTasks');
      expect(source).not.toContain('praetor_tasks_rowsPerPage');
      expect(source).not.toContain('handleRowsPerPageChange');
    });
  });

  describe('assignment modal user list (issue #720)', () => {
    test('uses the dedicated assignment update permission for task membership changes', async () => {
      const source = await readTasksViewSource();

      expect(source).toMatch(
        /const canManageAssignments =\s*permissions\.includes\('projects\.assignments\.tasks'\) &&\s*hasScopedActionPermission\(\s*permissions,\s*'projects\.assignments',\s*'update',?\s*\);/,
      );
      expect(source).toMatch(
        /const openAssignments = useCallback\(\s*\(taskId: string\) => \{\s*if \(!canManageAssignments\) return;/,
      );
      expect(source).toMatch(
        /\{canManageAssignments && \(\s*<TableActionTooltip\s[\s\S]*?onOpenAssignments\(row\.id\)/,
      );
      expect(source).toContain('disabled={!canManageAssignments}');
    });

    test('filters top managers, admin-only, and disabled users out of the assignable list', async () => {
      const source = await readTasksViewSource();

      // Mirrors ProjectsView: top managers must not appear as removable members, otherwise a
      // top manager can toggle themselves off an activity.
      expect(source).toMatch(
        /const assignableUsers = users\.filter\(\s*\(u\) =>\s*!u\.hasTopManagerRole && !u\.isAdminOnly && !u\.isDisabled,?\s*\);/,
      );
    });

    test('passes the filtered list (not the raw users prop) to UserAssignmentModal', async () => {
      const source = await readTasksViewSource();

      expect(source).toContain('users={assignableUsers}');
      expect(source).not.toContain('users={users}');
    });
  });
});
