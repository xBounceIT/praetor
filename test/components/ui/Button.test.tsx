import { expect, test } from 'bun:test';
import { screen } from '@testing-library/react';
import { Button } from '../../../components/ui/button';
import { InputGroupButton } from '../../../components/ui/input-group';
import { render } from '../../helpers/render';

test('compact icon insets distinguish the button glyph size from the input group control size', () => {
  render(
    <>
      <Button size="xs">Add</Button>
      <Button size="icon-xs" aria-label="Edit" />
      <InputGroupButton size="xs">Search</InputGroupButton>
      <InputGroupButton size="icon-xs" aria-label="Clear" />
    </>,
  );

  for (const name of ['Add', 'Edit']) {
    expect(screen.getByRole('button', { name })).toHaveAttribute('data-icon-size', 'xs');
  }
  for (const name of ['Search', 'Clear']) {
    expect(screen.getByRole('button', { name })).not.toHaveAttribute('data-icon-size');
  }
});
