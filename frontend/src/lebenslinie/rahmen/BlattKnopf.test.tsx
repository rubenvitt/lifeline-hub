import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setzeUngewoehnlichSperre } from '../../components/ungewoehnlichRiegel';
import { BlattKnopf } from './BlattKnopf';

const onUmschalten = vi.fn();
beforeEach(() => {
  onUmschalten.mockClear();
  setzeUngewoehnlichSperre(400);
});

const knopf = (isOffen: boolean) => (
  <BlattKnopf art="einsatz" klasse="" isOffen={isOffen} onUmschalten={onUmschalten}>
    Einsatz
  </BlattKnopf>
);
const press = () => userEvent.click(screen.getByRole('button', { name: 'Einsatz' }));

describe('BlattKnopf', () => {
  it.each([
    ['öffnet', false],
    ['schließt', true],
  ])('ein Doppelklick %s das Blatt einmal', async (_, isOffen) => {
    const { rerender } = render(knopf(isOffen));
    await press();
    rerender(knopf(!isOffen));
    await press();
    expect(onUmschalten).toHaveBeenCalledOnce();
  });

  it('ging das Blatt anderswo zu, zählt der nächste Druck sofort', async () => {
    const { rerender } = render(knopf(false));
    await press();
    rerender(knopf(true));
    rerender(knopf(false));
    await press();
    expect(onUmschalten).toHaveBeenCalledTimes(2);
  });
});
