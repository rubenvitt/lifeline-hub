import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { serializeAnySpec } from '@einsatzzeichen/core/exact';
import { renderMitProviders } from '../../test/utils';
import { wortkatalog } from '../../zeichen/wortkatalog';
import Schnellwahl, { type SchnellwahlProps } from './Schnellwahl';
import { stempelName } from './stempelName';
import { merkeZuletztVerwendet } from './zuletztVerwendet';
import { escGehoertOverlay } from './zeichnenEsc';

const spec = (id: string) => wortkatalog().find((e) => e.id === id)!.zeichenSpec;

function renderWahl(props: Partial<SchnellwahlProps> = {}) {
  const knopf = document.createElement('button');
  knopf.textContent = 'Zeichen';
  document.body.appendChild(knopf);
  const alle: SchnellwahlProps = {
    id: 'schnellwahl-test',
    quelle: 'maus',
    onWahl: vi.fn(),
    onEigenes: vi.fn(),
    onSchliessen: vi.fn(),
    knopf: () => knopf,
    ...props,
  };
  renderMitProviders(<Schnellwahl {...alle} />);
  return { props: alle, knopf };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  document.body.innerHTML = '';
});

describe('Schnellwahl (LLH-2575)', () => {
  it('Kopf „Zeichen setzen“, Fokus im Suchfeld bei Maus', () => {
    renderWahl();
    const wahl = screen.getByRole('dialog', { name: 'Zeichen setzen' });
    expect(within(wahl).getByText('Zeichen setzen')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Zeichen suchen' })).toHaveFocus();
  });

  it('am Touchschirm bleibt das Suchfeld ohne Fokus', () => {
    renderWahl({ quelle: 'touch' });
    expect(screen.getByRole('combobox', { name: 'Zeichen suchen' })).not.toHaveFocus();
  });

  it('ohne Begriff „Zuletzt“ mit höchstens vier Kacheln, keine Gruppe „Angeheftet“', () => {
    for (const id of ['rtw', 'lf', 'el', 'brand', 'uhs', 'br']) {
      merkeZuletztVerwendet({ zeichen_spec: spec(id) });
    }
    renderWahl();
    const zuletzt = screen.getByRole('group', { name: 'Zuletzt' });
    const kacheln = within(zuletzt).getAllByRole('button');
    expect(kacheln).toHaveLength(4);
    // Das Jüngste vorn.
    expect(kacheln[0]).toHaveAccessibleName(/Bereitstellungsraum/);
    expect(screen.queryByRole('group', { name: 'Angeheftet' })).toBeNull();
  });

  it('„rtw“ + Enter nimmt den RTW', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('rtw{Enter}');
    expect(props.onWahl).toHaveBeenCalledWith({ zeichen_spec: spec('rtw') });
    expect(props.onSchliessen).toHaveBeenCalled();
  });

  it('Pfeil runter + Enter nimmt den zweiten Treffer', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('el');
    const treffer = screen.getAllByRole('option');
    expect(treffer[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(props.onWahl).toHaveBeenCalledWith({ zeichen_spec: spec('elw') });
  });

  it('ein Tipp auf einen Treffer nimmt ihn', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl({ quelle: 'touch' });
    await user.type(screen.getByRole('combobox', { name: 'Zeichen suchen' }), 'lösch');
    await user.click(screen.getByRole('option', { name: /Löschzug/ }));
    expect(props.onWahl).toHaveBeenCalledWith({ zeichen_spec: spec('lz') });
  });

  it('Ziffer ohne Begriff nimmt die Kachel', async () => {
    merkeZuletztVerwendet({ zeichen_spec: spec('lf') });
    merkeZuletztVerwendet({ zeichen_spec: spec('rtw') });
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('2');
    expect(props.onWahl).toHaveBeenCalledWith({ zeichen_spec: spec('lf') });
  });

  it('ohne Treffer ein Hinweis, Enter tut nichts', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('xyz{Enter}');
    expect(screen.getByText('Kein Zeichen zu „xyz“')).toBeInTheDocument();
    expect(props.onWahl).not.toHaveBeenCalled();
  });

  it('Esc schließt, ein Druck außerhalb auch, der Knopf nicht', async () => {
    const user = userEvent.setup();
    const { props, knopf } = renderWahl();
    await user.click(knopf);
    expect(props.onSchliessen).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(props.onSchliessen).toHaveBeenCalledTimes(1);
    await user.click(document.body);
    expect(props.onSchliessen).toHaveBeenCalledTimes(2);
  });

  it('offen gehört Esc der Schnellwahl (kein Modus-Esc dahinter)', () => {
    renderWahl();
    const e = new KeyboardEvent('keydown', { key: 'Escape' });
    expect(escGehoertOverlay(e)).toBe(true);
  });

  it('„Eigenes Zeichen zusammensetzen …“ öffnet den Baukasten', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.click(screen.getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }));
    expect(props.onEigenes).toHaveBeenCalled();
    expect(props.onSchliessen).toHaveBeenCalled();
  });
});

describe('stempelName', () => {
  it('Katalogzeichen: Kürzel und Name aus dem Katalog', () => {
    expect(stempelName(spec('rtw'))).toEqual({ kuerzel: 'RTW', name: 'Rettungswagen' });
  });

  it('fremdes Zeichen: der Name des Zeichens für beides', () => {
    const n = stempelName(serializeAnySpec({ kind: 'trailer' }));
    expect(n.name).toBeTruthy();
    expect(n.kuerzel).toBe(n.name);
  });
});
