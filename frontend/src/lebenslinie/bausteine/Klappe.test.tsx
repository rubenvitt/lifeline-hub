import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Klappe } from './Klappe';

const inhalt = () => screen.getByText('Funkgerät');

describe('Klappe', () => {
  test('ist zu, nennt ihre Zahl und klappt auf und zu; der Inhalt bleibt dabei bestehen', async () => {
    render(
      <Klappe titel="Material" zahl={1200}>
        <p>Funkgerät</p>
      </Klappe>,
    );
    const kopf = screen.getByText('Material').closest('summary')!;
    expect(kopf).toHaveTextContent('Material 1.200');
    expect(inhalt()).not.toBeVisible();
    await userEvent.click(kopf);
    expect(inhalt()).toBeVisible();
    await userEvent.click(kopf);
    expect(inhalt()).not.toBeVisible();
  });

  test('geht auf, wenn ein Verweis sie später öffnet, und bleibt sonst, wie sie steht', async () => {
    const klappe = (offen: boolean, text = 'Funkgerät') => (
      <Klappe titel="Material" offen={offen}>
        <p>{text}</p>
      </Klappe>
    );
    const { rerender } = render(klappe(false));
    rerender(klappe(true));
    expect(inhalt()).toBeVisible();
    await userEvent.click(screen.getByText('Material'));
    rerender(klappe(true));
    expect(inhalt()).not.toBeVisible();
  });
});
