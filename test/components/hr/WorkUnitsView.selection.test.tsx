import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WorkUnitsView from '../../../components/WorkUnitsView';
import { CurrentUserIdProvider } from '../../../contexts/CurrentUserContext';
import type { WorkUnit } from '../../../types';
import { installI18nMock } from '../../helpers/i18n';
import { render } from '../../helpers/render';

installI18nMock();

const alpha: WorkUnit = { id: 'a', name: 'Alpha', managers: [], description: 'First team' };
const beta: WorkUnit = {
  id: 'b',
  name: 'Beta',
  managers: [{ id: 'me', name: 'Test Manager' }],
  description: 'Second team',
};
const view = 'hr.work_units_all.view';

function mount(permissions: string[], units = [alpha, beta]) {
  const remove = mock(async () => {});
  const layout = (workUnits: WorkUnit[]) => (
    <CurrentUserIdProvider userId="me">
      <WorkUnitsView
        workUnits={workUnits}
        users={[]}
        permissions={permissions}
        onAddWorkUnit={async () => {}}
        onUpdateWorkUnit={async () => {}}
        onDeleteWorkUnit={remove}
        refreshWorkUnits={async () => {}}
      />
    </CurrentUserIdProvider>
  );
  const { rerender } = render(layout(units));
  return { remove, refresh: (next: WorkUnit[]) => rerender(layout(next)) };
}

const select = () => screen.getByRole('combobox', { name: 'hr:competenceCenters.select' });
const button = (name: RegExp) => screen.queryByRole('button', { name });

describe('Competence center selection', () => {
  test('shows only the selected roster and keeps its ID through reorder and rename', async () => {
    const { refresh } = mount([view]);
    const user = userEvent.setup();
    expect(select()).toHaveTextContent('Alpha');
    expect(screen.queryByText('Test Manager')).not.toBeInTheDocument();
    expect(
      button(/edit|delete|manageMembers|manageManagers|newCompetenceCenter/),
    ).not.toBeInTheDocument();
    await user.click(select());
    await user.click(await screen.findByRole('option', { name: 'Beta' }));
    expect(screen.getByText('Test Manager')).toBeVisible();
    expect(select()).toHaveTextContent('Beta');
    refresh([{ ...beta, name: 'Gamma' }, alpha]);
    expect(select()).toHaveTextContent('Gamma');
    expect(select().title).toBe('Gamma');
    refresh([alpha]);
    expect(select()).toHaveTextContent('Alpha');
    expect(screen.queryByText('Test Manager')).not.toBeInTheDocument();
    refresh([]);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByText(/noCompetenceCentersAssigned$/)).toBeVisible();
  });

  test('keeps the center details in the edit form without repeating them above the rosters', () => {
    mount([view, 'hr.work_units_all.update'], [alpha]);
    expect(select()).toHaveTextContent('Alpha');
    expect(screen.queryByRole('heading', { name: 'Alpha' })).not.toBeInTheDocument();
    expect(screen.queryByText('First team')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit: Alpha/ }));
    expect(screen.getByRole('textbox', { name: 'hr:competenceCenters.unitName' })).toHaveValue(
      'Alpha',
    );
    expect(screen.getByRole('textbox', { name: 'hr:competenceCenters.description' })).toHaveValue(
      'First team',
    );
  });

  test('global read does not grant writes outside managed centers', async () => {
    const { remove } = mount([
      view,
      'hr.work_units.update',
      'hr.work_units.assign',
      'hr.work_units.delete',
    ]);
    const user = userEvent.setup();
    expect(button(/edit|delete|manageMembers|manageManagers/)).not.toBeInTheDocument();
    await user.click(select());
    await user.click(await screen.findByRole('option', { name: 'Beta' }));
    expect(button(/edit: Beta/)).toBeVisible();
    expect(button(/manageManagers: Beta/)).toBeVisible();
    expect(button(/manageMembers: Beta/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: /delete: Beta/ }));
    await user.click(screen.getByRole('button', { name: /yesDelete/ }));
    expect(remove).toHaveBeenCalledWith('b', undefined, expect.any(String));
  });

  test('editing does not imply the separate member assignment grant', () => {
    mount([view, 'hr.work_units_all.update'], [alpha]);
    expect(button(/edit: Alpha/)).toBeVisible();
    expect(button(/manageManagers: Alpha/)).toBeVisible();
    expect(button(/manageMembers/)).not.toBeInTheDocument();
    expect(button(/delete|newCompetenceCenter/)).not.toBeInTheDocument();
  });

  test('preserves a creation draft when the first list arrives', () => {
    const { refresh } = mount([view, 'hr.work_units_all.create'], []);
    fireEvent.click(screen.getByRole('button', { name: /newCompetenceCenter/ }));
    const field = () => screen.getByRole('textbox', { name: 'hr:competenceCenters.unitName' });
    fireEvent.change(field(), { target: { value: 'Design' } });
    refresh([alpha]);
    expect(field()).toHaveValue('Design');
  });

  test('targets the correct center when two choices have the same name', async () => {
    const { remove } = mount(
      [view, 'hr.work_units_all.delete'],
      [alpha, { ...beta, name: alpha.name }],
    );
    const user = userEvent.setup();
    await user.click(select());
    const matches = await screen.findAllByRole('option', { name: 'Alpha' });
    await user.click(matches[1]);
    expect(screen.getByText('Test Manager')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /delete: Alpha/ }));
    await user.click(screen.getByRole('button', { name: /yesDelete/ }));
    expect(remove).toHaveBeenCalledWith('b', undefined, expect.any(String));
  });

  test('does not retarget an open dialog after the selected center leaves the list', () => {
    const { refresh } = mount([view, 'hr.work_units_all.delete']);
    fireEvent.click(screen.getByRole('button', { name: /delete: Alpha/ }));
    expect(button(/yesDelete/)).toBeVisible();
    refresh([beta]);
    expect(button(/yesDelete/)).not.toBeInTheDocument();
    expect(select()).toHaveTextContent('Beta');
  });
});
