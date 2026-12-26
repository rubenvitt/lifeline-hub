import { beforeAll, describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Klappe } from './Klappe';

const inhalt = () => screen.getByText('Funkgerät');

beforeAll(() => applyLebenslinieCss('Klappe'));

describe('Klappe', () => {
  test('zwei Köpfe untereinander halten den Abstand der Hand', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Klappe titel="Material">
          <p>Funkgerät</p>
        </Klappe>
      </LebenslinieWurzel>,
    );
    const klappe = getComputedStyle(screen.getByRole('group'));
    expect([klappe.paddingTop, klappe.paddingBottom]).toEqual(['8px', '8px']);
  });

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

  test('bleibt offen, wenn der Verweis endet: Was jemand gerade ansieht, geht nicht zu', async () => {
    const klappe = (offen: boolean) => (
      <Klappe titel="Material" offen={offen}>
        <p>Funkgerät</p>
      </Klappe>
    );
    const { rerender } = render(klappe(false));
    await userEvent.click(screen.getByText('Material'));
    rerender(klappe(true));
    rerender(klappe(false));
    expect(inhalt()).toBeVisible();
    await userEvent.click(screen.getByText('Material'));
    expect(inhalt()).not.toBeVisible();
    // Ein Verweis allein genügt ebenso.
    rerender(klappe(true));
    rerender(klappe(false));
    expect(inhalt()).toBeVisible();
  });
});
