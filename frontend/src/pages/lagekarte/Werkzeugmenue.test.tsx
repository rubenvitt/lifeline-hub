import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders } from '../../test/utils';
import Werkzeugmenue, { werkzeugEintragStil, type WerkzeugmenueProps } from './Werkzeugmenue';
import { FREIE_SKIZZE_VORGABEFARBE, ZONE_TYPEN } from './zonenStil';
import { escGehoertOverlay } from './zeichnenEsc';

function renderMenue(props: Partial<WerkzeugmenueProps> = {}) {
  const knopf = document.createElement('button');
  knopf.textContent = 'Zeichenwerkzeuge';
  document.body.appendChild(knopf);
  const alle: WerkzeugmenueProps = {
    id: 'werkzeugmenue-test',
    onSchliessen: vi.fn(),
    onZone: vi.fn(),
    knopf: () => knopf,
    ...props,
  };
  const r = renderMitProviders(<Werkzeugmenue {...alle} />);
  return { ...r, props: alle, knopf };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  document.body.innerHTML = '';
});

describe('Werkzeugmenue (LLH-1038)', () => {
  it('trägt nur „Flächen und Linien“: kein Messen, kein taktisches Zeichen (LLH-2575)', () => {
    renderMenue();
    const menue = screen.getByRole('dialog', { name: 'Zeichenwerkzeuge' });
    expect(within(menue).getByRole('group', { name: 'Flächen und Linien' })).toBeInTheDocument();
    expect(within(menue).queryByRole('group', { name: 'Taktisches Zeichen' })).toBeNull();
    expect(within(menue).queryByRole('button', { name: 'Weitere …' })).toBeNull();
    expect(within(menue).queryByRole('button', { name: /Mess|Strecke|Radius/ })).toBeNull();
  });

  it('jeder Zonentyp hat seinen Eintrag, jede Flächenart „als Kreis“', () => {
    renderMenue();
    for (const t of ZONE_TYPEN) {
      expect(screen.getByRole('button', { name: t.label })).toBeInTheDocument();
      const kreis = screen.queryByRole('button', { name: `${t.label} als Kreis` });
      if (t.geometrie === 'LineString') expect(kreis).toBeNull();
      else expect(kreis).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Freie Skizze als Linie' })).toBeInTheDocument();
  });

  it('ein Eintrag startet seine Form, schließt das Menü und gibt den Fokus an den Knopf', async () => {
    const user = userEvent.setup();
    const { props, knopf } = renderMenue();
    await user.click(screen.getByRole('button', { name: 'Absperrbereich' }));
    expect(props.onZone).toHaveBeenCalledWith({ typ: 'absperrbereich', modus: 'polygon' });
    expect(props.onSchliessen).toHaveBeenCalled();
    expect(document.activeElement).toBe(knopf);
  });

  it('die freie Skizze als Linie trägt die Vorgabefarbe', async () => {
    const user = userEvent.setup();
    const { props } = renderMenue();
    await user.click(screen.getByRole('button', { name: 'Freie Skizze als Linie' }));
    expect(props.onZone).toHaveBeenCalledWith({
      typ: 'freie_skizze',
      modus: 'linie',
      farbe: FREIE_SKIZZE_VORGABEFARBE,
    });
  });

  it('der Kreis einer Flächenart startet den Kreis-Modus', async () => {
    const user = userEvent.setup();
    const { props } = renderMenue();
    await user.click(screen.getByRole('button', { name: 'Gefahrengebiet als Kreis' }));
    expect(props.onZone).toHaveBeenCalledWith({ typ: 'gefahrengebiet', modus: 'kreis' });
  });

  it('der Fokus steht beim Öffnen auf dem ersten Eintrag', () => {
    renderMenue();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Gefahrengebiet' }));
  });

  it('Esc schließt das Menü, nimmt die Taste und gibt den Fokus an den Knopf', () => {
    const { props, knopf } = renderMenue();
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(e);
    expect(props.onSchliessen).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(knopf);
  });

  it('solange es offen ist, gehört Esc dem Menü (escGehoertOverlay)', () => {
    renderMenue();
    expect(escGehoertOverlay(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(true);
  });

  it('ein Druck außerhalb schließt es, der Knopf selbst nicht', () => {
    const { props, knopf } = renderMenue();
    fireEvent.pointerDown(knopf);
    expect(props.onSchliessen).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Sperrgebiet' }));
    expect(props.onSchliessen).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(props.onSchliessen).toHaveBeenCalledTimes(1);
  });
});

describe('werkzeugEintragStil', () => {
  const token = (controlHeight: number) => ({ controlHeight });
  it('hält die Steuerhöhe jeder Dichtestufe als Boden (30 / 48 / 72)', () => {
    for (const h of [30, 48, 72]) {
      expect(werkzeugEintragStil(token(h)).minHeight).toBeGreaterThanOrEqual(h);
    }
  });
});
