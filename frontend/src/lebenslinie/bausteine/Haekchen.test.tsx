import { useState } from 'react';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Haekchen } from './Haekchen';

const kasten = () => screen.getByRole('checkbox', { name: '83-1' });

beforeAll(() => applyLebenslinieCss('Haekchen', 'Waehlbar'));

describe('Haekchen', () => {
  test('ein Druck auf die Zeile oder die Leertaste setzt und nimmt es, der Zusatz wird mitgelesen', async () => {
    const melde = vi.fn();
    function Probe() {
      const [an, setAn] = useState(false);
      return (
        <Haekchen
          name="83-1"
          neben="RTW, ist bei Betreuungsgruppe"
          an={an}
          onWert={(neu) => {
            melde(neu);
            setAn(neu);
          }}
        />
      );
    }
    render(<Probe />);
    expect(kasten()).not.toBeChecked();
    expect(kasten()).toHaveAccessibleDescription('RTW, ist bei Betreuungsgruppe');
    await userEvent.click(screen.getByText('RTW, ist bei Betreuungsgruppe'));
    expect(kasten()).toBeChecked();
    await userEvent.keyboard(' ');
    expect(kasten()).not.toBeChecked();
    expect(melde.mock.calls).toEqual([[true], [false]]);
  });

  test('gesperrt nennt es den Grund und nimmt nichts an, bleibt aber mit Tab erreichbar', async () => {
    const melde = vi.fn();
    render(<Haekchen name="83-1" an gesperrt="kommt mit 83-1 mit" onWert={melde} />);
    await userEvent.tab();
    expect(kasten()).toHaveFocus();
    expect(kasten()).toHaveAccessibleDescription('kommt mit 83-1 mit');
    expect(screen.getByText('kommt mit 83-1 mit')).toBeVisible();
    await userEvent.click(kasten());
    expect(melde).not.toHaveBeenCalled();
  });

  test('während gespeichert wird, nimmt es nichts an und sagt es beim Vorlesen', async () => {
    const melde = vi.fn();
    render(<Haekchen name="83-1" an laeuft onWert={melde} />);
    await userEvent.click(kasten());
    expect(melde).not.toHaveBeenCalled();
    expect(kasten()).toHaveAccessibleDescription('Wird gespeichert');
  });

  test('trägt den Grund einer Ablehnung', () => {
    render(<Haekchen name="83-1" an fehler="in «Logistiktrupp»" onWert={vi.fn()} />);
    expect(kasten()).toBeInvalid();
    expect(kasten()).toHaveAccessibleDescription('in «Logistiktrupp»');
  });

  test('ist so hoch wie das Ziel der Hand', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Haekchen name="83-1" an onWert={vi.fn()} />
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(kasten()).minHeight).toBe('72px');
  });
});
