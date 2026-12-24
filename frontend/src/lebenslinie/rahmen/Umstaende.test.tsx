import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { applyLebenslinieCss } from '../../test/lebenslinieCss';
import { ThemeModeProvider, useWarnsperre } from '../../theme/ThemeModeProvider';
import { Umstaende } from './Umstaende';

const THEME = 'lifeline-hub.theme';
const NACHT = 'lifeline-hub.nacht';
const DICHTE = 'lifeline-hub.dichte';
const HELLIGKEIT = 'lifeline-hub.helligkeit';

beforeAll(() => applyLebenslinieCss('Taste', 'Wahl', 'Waehlbar', 'Akte'));

/** Der offene Alarm kommt von außen über `useWarnsperre`, wie im Einsatzrahmen. */
function Probe({ alarm, isAlteSeite }: { alarm: boolean; isAlteSeite: boolean }) {
  useWarnsperre(alarm);
  return <Umstaende id="blatt" isAlteSeite={isAlteSeite} onSchliessen={vi.fn()} />;
}

function renderBlatt({ alarm = false, isAlteSeite = false } = {}) {
  const baum = (a: boolean) => (
    <ThemeModeProvider>
      <Probe alarm={a} isAlteSeite={isAlteSeite} />
    </ThemeModeProvider>
  );
  const { rerender } = render(baum(alarm));
  return { setAlarm: (a: boolean) => rerender(baum(a)) };
}

const wahl = (name: string) => screen.getByRole('radio', { name });
const taste = (name: string) => screen.getByRole('button', { name });
const stufe = () => screen.getByRole('status').textContent;
const wurzel = () => document.getElementById('blatt');

describe('Licht und Hand', () => {
  test('eine Wahl wirkt sofort, sagt ihren Zustand an und lässt das Blatt offen', async () => {
    renderBlatt();
    expect(wahl('Dämmerung')).toBeChecked();
    await userEvent.click(wahl('Nacht'));
    expect(wahl('Nacht')).toBeChecked();
    expect(wurzel()).toHaveAttribute('data-licht', 'nacht');
    await userEvent.click(wahl('Tag'));
    expect(wurzel()).toHaveAttribute('data-licht', 'tag');
    await userEvent.click(wahl('Handschuh'));
    expect(wahl('Handschuh')).toBeChecked();
    expect(localStorage.getItem(DICHTE)).toBe('handschuh');
  });

  test('„System“ zeigt das wirksame Licht und stellt beim Öffnen nichts um', () => {
    localStorage.setItem(THEME, 'system');
    renderBlatt();
    expect(wahl('Tag')).toBeChecked();
    expect(localStorage.getItem(THEME)).toBe('system');
    expect(localStorage.getItem(NACHT)).toBeNull();
    expect(screen.getByText(/Folgt dem Gerät/)).toBeInTheDocument();
  });

  test('„System“: Ein Druck auf das schon wirksame Licht hält es fest', async () => {
    localStorage.setItem(THEME, 'system');
    renderBlatt();
    await userEvent.click(wahl('Tag'));
    expect(localStorage.getItem(THEME)).toBe('light');
    expect(wahl('Tag')).toBeChecked();
    expect(screen.queryByText(/Folgt dem Gerät/)).toBeNull();
  });

  test('auf einer alten Seite: Nacht ist gewählt, das Blatt zeigt Dämmerung und sagt es', async () => {
    renderBlatt({ isAlteSeite: true });
    expect(screen.getByText(/Nacht gilt hier noch nicht/)).toBeInTheDocument();
    await userEvent.click(wahl('Nacht'));
    expect(wahl('Nacht')).toBeChecked();
    expect(localStorage.getItem(NACHT)).toBe('1');
    expect(wurzel()).toHaveAttribute('data-licht', 'daemmerung');
  });

  test('auf einer neuen Seite steht der Satz nicht', () => {
    renderBlatt();
    expect(screen.queryByText(/Nacht gilt hier noch nicht/)).toBeNull();
  });

  test.each(['kompakt', 'komfortabel', 'handschuh'])(
    'jede Taste im Blatt ist bei %s 72 px hoch',
    (dichte) => {
      localStorage.setItem(DICHTE, dichte);
      renderBlatt();
      const ziele = [...screen.getAllByRole('radio'), ...screen.getAllByRole('button')];
      expect(ziele).toHaveLength(9);
      for (const ziel of ziele) expect(getComputedStyle(ziel).minHeight).toBe('72px');
    },
  );
});

describe('Helligkeit', () => {
  test('geht in Stufen von 100 bis 20 und zurück, an den Enden mit Grund', async () => {
    renderBlatt();
    const gelesen = [stufe()];
    for (let i = 0; i < 4; i++) {
      await userEvent.click(taste('Dunkler'));
      gelesen.push(stufe());
    }
    expect(gelesen).toEqual(['100 %', '80 %', '60 %', '40 %', '20 %']);
    expect(taste('Dunkler')).toHaveAccessibleDescription('dunkelste Stufe');
    await userEvent.click(taste('Dunkler'));
    expect(localStorage.getItem(HELLIGKEIT)).toBe('20');
    for (let i = 0; i < 4; i++) await userEvent.click(taste('Heller'));
    expect(stufe()).toBe('100 %');
    expect(taste('Heller')).toHaveAccessibleDescription('hellste Stufe');
  });

  test('schnelles Tippen zählt jeden Druck', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    renderBlatt();
    await userEvent.tripleClick(taste('Dunkler'));
    expect(stufe()).toBe('40 %');
  });

  test('bei offenem Alarm mindestens 80, danach gilt wieder die Wahl', async () => {
    localStorage.setItem(HELLIGKEIT, '40');
    const { setAlarm } = renderBlatt({ alarm: true });
    expect(stufe()).toBe('80 %');
    expect(document.documentElement.dataset.helligkeit).toBe('80');
    expect(taste('Dunkler')).toHaveAttribute('aria-disabled', 'true');
    expect(taste('Dunkler')).toHaveAccessibleDescription(/mindestens 80 %/);
    await userEvent.click(taste('Dunkler'));
    expect(localStorage.getItem(HELLIGKEIT)).toBe('40');
    expect(screen.getByText(/40 %/)).toBeInTheDocument();
    act(() => setAlarm(false));
    expect(stufe()).toBe('40 %');
    expect(document.documentElement.dataset.helligkeit).toBe('40');
  });

  test('„Heller“ geht bei offenem Alarm von der sichtbaren Stufe aus', async () => {
    localStorage.setItem(HELLIGKEIT, '40');
    renderBlatt({ alarm: true });
    await userEvent.click(taste('Heller'));
    expect(stufe()).toBe('100 %');
    await userEvent.click(taste('Dunkler'));
    expect(stufe()).toBe('80 %');
    expect(localStorage.getItem(HELLIGKEIT)).toBe('80');
  });

  test('die Stufe gehört zur Gruppe „Helligkeit“', () => {
    renderBlatt();
    const gruppe = screen.getByRole('group', { name: 'Helligkeit' });
    expect(within(gruppe).getByRole('status')).toHaveTextContent('100 %');
    expect(within(gruppe).getAllByRole('button')).toHaveLength(2);
  });
});
