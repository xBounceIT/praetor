import { describe, expect, test } from 'bun:test';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkUnit } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();

const WorkUnitsView = (await import('../../../components/WorkUnitsView')).default;

const PERMISSIONS = ['hr.work_units.view'];
const noop = async () => {};

const layout = (workUnits: WorkUnit[]) => (
  <WorkUnitsView
    workUnits={workUnits}
    users={[]}
    permissions={PERMISSIONS}
    onAddWorkUnit={noop}
    onUpdateWorkUnit={noop}
    onDeleteWorkUnit={noop}
    refreshWorkUnits={noop}
  />
);
const renderView = (workUnits: WorkUnit[]) => render(layout(workUnits));

describe('<WorkUnitsView /> rosters', () => {
  test('keeps the empty-state title in the page heading hierarchy', () => {
    renderView([]);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'competenceCenters.noCompetenceCentersAssigned',
      }),
    ).toBeInTheDocument();
  });

  const people = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: prefix + i, name: prefix + ' ' + (i + 1) }));
  const unit: WorkUnit = {
    id: 'A',
    name: 'Design',
    managers: people('Manager', 15),
    members: people('Member', 19),
  };
  const column = (kind: string) =>
    within(screen.getByRole('region', { name: 'hr:competenceCenters.' + kind + ': Design' }));
  const rows = (kind: string) =>
    within(column(kind).getByRole('list', { name: 'hr:competenceCenters.' + kind })).getAllByRole(
      'listitem',
    );

  test('paginates the two lists independently and searches all pages in real time', async () => {
    renderView([unit]);
    const managers = column('managers');
    const members = column('members');
    const user = userEvent.setup();
    expect(managers.getByText('15')).toBeVisible();
    expect(members.getByText('19')).toBeVisible();
    expect(rows('managers')).toHaveLength(7);
    expect(rows('members')).toHaveLength(7);
    expect(managers.getByRole('button', { name: /previous/ })).toBeDisabled();
    await user.click(managers.getByRole('button', { name: /next/ }));
    expect(managers.getByText('Manager 8')).toBeVisible();
    expect(members.getByText('Member 1')).toBeVisible();
    await user.click(members.getByRole('button', { name: /next/ }));
    expect(members.getByText('Member 8')).toBeVisible();
    const search = members.getByRole('searchbox');
    fireEvent.change(search, { target: { value: '  meMBer 19  ' } });
    expect(rows('members')).toHaveLength(1);
    expect(members.getByText('Member 19')).toBeVisible();
    expect(managers.getByText('Manager 8')).toBeVisible();
    expect(members.getByText('1 / 19')).toBeVisible();
    expect(members.queryByRole('navigation')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'Member 1' } });
    expect(members.getByText('11 / 19')).toBeVisible();
    await user.click(members.getByRole('button', { name: /next/ }));
    expect(rows('members')).toHaveLength(4);
    expect(members.getByText('Member 19')).toBeVisible();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(members.getByText('0 / 19')).toBeVisible();
    expect(members.queryByRole('navigation')).not.toBeInTheDocument();
    expect(members.getByText('common:emptyStates.noResults')).toBeVisible();
    expect(members.queryByText('Member 19')).not.toBeInTheDocument();
    await user.clear(search);
    expect(members.getByText('Member 1')).toBeVisible();
    await user.click(managers.getByRole('button', { name: /next/ }));
    expect(rows('managers')).toHaveLength(1);
    expect(managers.getByText('Manager 15')).toBeVisible();
    expect(managers.getByRole('button', { name: /next/ })).toBeDisabled();
    await user.click(managers.getByRole('button', { name: /previous/ }));
    expect(managers.getByText('Manager 8')).toBeVisible();
  });

  test('resets both columns when switching centers, including centers with identical names', async () => {
    const user = userEvent.setup();
    renderView([unit, { ...unit, id: 'B', members: people('Other', 9) }]);
    await user.click(column('managers').getByRole('button', { name: /next/ }));
    await user.type(column('members').getByRole('searchbox'), '19');
    await user.click(screen.getByRole('combobox'));
    await user.click((await screen.findAllByRole('option', { name: 'Design' }))[1]);
    expect(column('members').getByRole('searchbox')).toHaveValue('');
    expect(column('members').getByText('Other 1')).toBeVisible();
    expect(column('managers').getByText('Manager 1')).toBeVisible();
  });

  test('clamps a vanished last page without losing the other search on refresh', async () => {
    const user = userEvent.setup();
    const { rerender } = renderView([unit]);
    const managers = column('managers');
    await user.type(column('members').getByRole('searchbox'), '17');
    await user.click(managers.getByRole('button', { name: /next/ }));
    await user.click(managers.getByRole('button', { name: /next/ }));
    rerender(layout([{ ...unit, managers: unit.managers.slice(0, 14) }]));
    expect(managers.getByText('Manager 8')).toBeVisible();
    expect(managers.getByRole('button', { name: /next/ })).toBeDisabled();
    expect(column('members').getByText('Member 17')).toBeVisible();
    rerender(layout([unit]));
    expect(managers.getByText('Manager 8')).toBeVisible();
  });

  test('shows a "no members assigned" empty state when a unit has no members', () => {
    renderView([
      {
        id: 'wu-2',
        name: 'Design',
        managers: [],
        members: [],
        userCount: 0,
      },
    ]);

    expect(screen.getByText(/competenceCenters\.noManagersAssigned/)).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByText(/competenceCenters\.noMembersAssigned/)).toBeInTheDocument();
  });

  test('uses userCount instead of claiming no members when the preview is omitted', () => {
    renderView([
      {
        id: 'wu-3',
        name: 'Platform',
        managers: [],
        userCount: 3,
      },
    ]);

    expect(screen.getByText('3')).toBeVisible();
    expect(screen.getByText(/competenceCenters\.memberCount/)).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/competenceCenters\.noMembersAssigned/)).not.toBeInTheDocument();
  });
});
