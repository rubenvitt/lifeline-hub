import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { serializeAnySpec } from '@einsatzzeichen/core/exact';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { eintragZuId, wortkatalog } from '../../zeichen/wortkatalog';
import Schnellwahl, { type SchnellwahlProps } from './Schnellwahl';
import { stempelName, stempelQuittung } from './stempelName';
import { merkeZuletztVerwendet } from './zuletztVerwendet';
import { heftAn } from './angeheftet';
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
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('rtw') },
      { kuerzel: 'RTW', name: 'Rettungswagen' },
    );
    expect(props.onSchliessen).toHaveBeenCalled();
  });

  // RTW und KTW tragen dasselbe Zeichen: die Wahl nennt den gewählten Eintrag, nicht den ersten.
  it('„ktw“ + Enter nennt den KTW, obwohl er wie der RTW zeichnet', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('ktw{Enter}');
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('ktw') },
      { kuerzel: 'KTW', name: 'Krankentransportwagen' },
    );
  });

  // LLH-2579: eigene Begriffe der Organisation stehen in derselben Liste, mit Marke „ORG“.
  it('„gw“ findet den eigenen Begriff GW-San mit Marke und nimmt ihn', async () => {
    server.use(
      http.get('/api/symbol-terms', () =>
        HttpResponse.json([
          {
            id: 3,
            kuerzel: 'GW-San',
            name: 'Gerätewagen Sanität',
            suchwoerter: ['Sanitätsdienst'],
            zeichen_spec: spec('rtw'),
          },
        ]),
      ),
    );
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('gw');
    // Die Bibliothek führt auch GW-San (übriger Katalog); der eigene Begriff steht vorn.
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveAccessibleName(/GW-San/));
    const treffer = screen.getAllByRole('option')[0];
    expect(within(treffer).getByText('ORG')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('rtw') },
      { kuerzel: 'GW-San', name: 'Gerätewagen Sanität' },
    );
  });

  it('feste Treffer tragen keine Marke', async () => {
    const user = userEvent.setup();
    renderWahl();
    await user.keyboard('rtw');
    const treffer = screen.getAllByRole('option')[0];
    expect(within(treffer).queryByText('ORG')).toBeNull();
  });

  it('ohne Treffer zeigt das Suchfeld keine Liste an', async () => {
    const user = userEvent.setup();
    renderWahl();
    const feld = screen.getByRole('combobox', { name: 'Zeichen suchen' });
    await user.keyboard('rtw');
    expect(feld).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('xyz');
    expect(feld).toHaveAttribute('aria-expanded', 'false');
    expect(feld).not.toHaveAttribute('aria-controls');
  });

  it('Pfeil runter + Enter nimmt den zweiten Treffer', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('el');
    const treffer = screen.getAllByRole('option');
    expect(treffer[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('elw') },
      expect.objectContaining({ kuerzel: 'ELW 1' }),
    );
  });

  it('ein Tipp auf einen Treffer nimmt ihn', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl({ quelle: 'touch' });
    await user.type(screen.getByRole('combobox', { name: 'Zeichen suchen' }), 'lösch');
    await user.click(screen.getByRole('option', { name: /Löschzug einer Feuerwehr/ }));
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('lz') },
      expect.objectContaining({ kuerzel: 'LZ' }),
    );
  });

  it('Ziffer ohne Begriff nimmt die Kachel', async () => {
    merkeZuletztVerwendet({ zeichen_spec: spec('lf') });
    merkeZuletztVerwendet({ zeichen_spec: spec('rtw') });
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('2');
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('lf') },
      expect.objectContaining({ kuerzel: 'LF 20' }),
    );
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
    expect(props.onEigenes).toHaveBeenCalledWith('maus', null);
    expect(props.onSchliessen).toHaveBeenCalled();
  });

  it('„Eigenes Zeichen …“ nach einem Begriff: der hervorgehobene Treffer ist die Vorlage', async () => {
    const user = userEvent.setup();
    const { props } = renderWahl();
    await user.keyboard('rtw');
    await user.click(screen.getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }));
    expect(props.onEigenes).toHaveBeenCalledWith('maus', spec('rtw'));
  });

  // Die Quelle ist die des Drucks auf den Fuß, nicht die des Öffnens (Taste Z = Maus).
  it('„Eigenes Zeichen …“ per Finger: der Baukasten fokussiert sein Suchfeld nicht', () => {
    const { props } = renderWahl({ quelle: 'maus' });
    const eigenes = screen.getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' });
    fireEvent.pointerDown(eigenes, { pointerType: 'touch' });
    fireEvent.click(eigenes);
    expect(props.onEigenes).toHaveBeenCalledWith('touch', null);
  });

  it('ein Druck auf die Karte schließt nur: der folgende Klick erreicht sie nicht', () => {
    const { props } = renderWahl();
    const canvas = document.createElement('canvas');
    canvas.className = 'maplibregl-canvas';
    document.body.append(canvas);
    const klick = vi.fn();
    canvas.addEventListener('click', klick);
    fireEvent.pointerDown(canvas);
    expect(props.onSchliessen).toHaveBeenCalledTimes(1);
    fireEvent.click(canvas);
    expect(klick).not.toHaveBeenCalled();
    // Nur dieser eine Klick: der nächste kommt an.
    fireEvent.click(canvas);
    expect(klick).toHaveBeenCalledTimes(1);
    canvas.remove();
  });
});

describe('Schnellwahl — Angeheftet (LLH-2577)', () => {
  it('zeigt angeheftete Zeichen unter „Zuletzt“, ohne sie dort zu doppeln', () => {
    for (const id of ['rtw', 'lf', 'el']) merkeZuletztVerwendet({ zeichen_spec: spec(id) });
    heftAn(spec('lf'));
    heftAn(spec('brand'));
    renderWahl();
    const zuletzt = within(screen.getByRole('group', { name: 'Zuletzt' })).getAllByRole('button');
    expect(zuletzt.map((k) => k.getAttribute('aria-label'))).not.toContain(
      stempelName(spec('lf')).name,
    );
    expect(zuletzt).toHaveLength(2);
    const angeheftet = within(screen.getByRole('group', { name: 'Angeheftet' })).getAllByRole(
      'button',
    );
    expect(angeheftet).toHaveLength(2);
    expect(angeheftet[0]).toHaveAccessibleName(stempelName(spec('lf')).name);
    expect(angeheftet[0]).toHaveAttribute('aria-keyshortcuts', '5');
    expect(angeheftet[1]).toHaveAttribute('aria-keyshortcuts', '6');
  });

  it('Ziffer 5 nimmt die erste angeheftete Kachel, auch wenn „Zuletzt“ leer ist', async () => {
    heftAn(spec('brand'));
    const { props } = renderWahl();
    expect(screen.queryByRole('group', { name: 'Zuletzt' })).toBeNull();
    const user = userEvent.setup();
    await user.keyboard('1');
    expect(props.onWahl).not.toHaveBeenCalled();
    // Die „1“ steht jetzt als Begriff im Feld; leeren, dann die 5.
    await user.clear(screen.getByRole('combobox', { name: 'Zeichen suchen' }));
    await user.keyboard('5');
    expect(props.onWahl).toHaveBeenCalledWith(
      { zeichen_spec: spec('brand') },
      stempelName(spec('brand')),
    );
  });

  it('nimmt eine neu angeheftete Kachel auf, solange sie offen ist', () => {
    renderWahl();
    expect(screen.queryByRole('group', { name: 'Angeheftet' })).toBeNull();
    act(() => {
      heftAn(spec('rtw'));
    });
    expect(screen.getByRole('group', { name: 'Angeheftet' })).toBeInTheDocument();
  });

  it('Kopf „Zeichen tauschen“ im Modus tauschen', () => {
    renderWahl({ zweck: 'tauschen', eingebettet: true });
    expect(screen.getByRole('dialog', { name: 'Zeichen tauschen' })).toBeInTheDocument();
  });
});

describe('Schnellwahl am Punkt (LLH-2576)', () => {
  function renderAmOrt(
    ort: Partial<NonNullable<SchnellwahlProps['ort']>> = {},
    quelle: 'maus' | 'touch' = 'maus',
  ) {
    const karte = document.createElement('canvas');
    karte.tabIndex = -1;
    document.body.appendChild(karte);
    const alle: SchnellwahlProps = {
      id: 'schnellwahl-ort',
      quelle,
      onWahl: vi.fn(),
      onEigenes: vi.fn(),
      onSchliessen: vi.fn(),
      fokusZiel: () => karte,
      lage: 'frei',
      ort: {
        koordinate: '52,3741 N · 9,7382 E',
        laeuft: false,
        aktionen: [
          { key: 'kopieren', label: 'Koordinate kopieren' },
          { key: 'messen', label: 'Messen ab hier' },
        ],
        onAktion: vi.fn(),
        ...ort,
      },
    };
    const ansicht = renderMitProviders(<Schnellwahl {...alle} />);
    return { props: alle, karte, ansicht };
  }

  it('Kopf „Hier setzen“ mit Koordinate, Fokus im Suchfeld nur bei Maus', () => {
    renderAmOrt();
    const wahl = screen.getByRole('dialog', { name: 'Hier setzen' });
    expect(within(wahl).getByText('52,3741 N · 9,7382 E')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Zeichen suchen' })).toHaveFocus();
  });

  it('per langem Druck bleibt das Suchfeld ohne Fokus', () => {
    renderAmOrt({}, 'touch');
    expect(screen.getByRole('combobox', { name: 'Zeichen suchen' })).not.toHaveFocus();
  });

  it('eine Kachel nimmt in einem Griff und lässt die Fläche stehen, bis die Seite schließt', async () => {
    merkeZuletztVerwendet({ zeichen_spec: spec('rtw') });
    const user = userEvent.setup();
    const { props } = renderAmOrt({}, 'touch');
    await user.click(screen.getByRole('button', { name: /Rettungswagen/ }));
    expect(props.onWahl).toHaveBeenCalledExactlyOnceWith(
      { zeichen_spec: spec('rtw') },
      stempelName(spec('rtw')),
    );
    expect(props.onSchliessen).not.toHaveBeenCalled();
  });

  it('ein Treffer per Enter nennt den gewählten Eintrag', async () => {
    const user = userEvent.setup();
    const { props } = renderAmOrt();
    await user.type(screen.getByRole('combobox', { name: 'Zeichen suchen' }), 'ktw{Enter}');
    expect(props.onWahl).toHaveBeenCalledExactlyOnceWith(
      { zeichen_spec: spec('ktw') },
      { kuerzel: 'KTW', name: expect.stringMatching(/Krankentransportwagen/) },
    );
  });

  it('während des Anlegens nehmen Kacheln, Treffer und Ziffern nichts', async () => {
    merkeZuletztVerwendet({ zeichen_spec: spec('rtw') });
    const user = userEvent.setup();
    const { props } = renderAmOrt({ laeuft: true });
    const kachel = screen.getByRole('button', { name: /Rettungswagen/ });
    expect(kachel).toBeDisabled();
    await user.keyboard('1');
    await user.type(screen.getByRole('combobox', { name: 'Zeichen suchen' }), 'rtw{Enter}');
    expect(props.onWahl).not.toHaveBeenCalled();
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-disabled', 'true');
  });

  it('eine Ablehnung steht in der Fläche', () => {
    renderAmOrt({ fehler: <div role="alert">Zeichen nicht angelegt</div> });
    expect(
      within(screen.getByRole('dialog', { name: 'Hier setzen' })).getByRole('alert'),
    ).toHaveTextContent('Zeichen nicht angelegt');
  });

  it('die Ortsaktionen schließen und melden ihren Schlüssel', async () => {
    const user = userEvent.setup();
    const { props } = renderAmOrt();
    const gruppe = screen.getByRole('group', { name: 'An dieser Stelle' });
    await user.click(within(gruppe).getByRole('button', { name: 'Messen ab hier' }));
    expect(props.onSchliessen).toHaveBeenCalledOnce();
    expect(props.ort!.onAktion).toHaveBeenCalledExactlyOnceWith('messen');
  });

  it('„Schließen“ und Esc geben den Fokus an die Karte zurück', async () => {
    const user = userEvent.setup();
    const { props, karte } = renderAmOrt();
    await user.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(props.onSchliessen).toHaveBeenCalledOnce();
    expect(karte).toHaveFocus();
    screen.getByRole('combobox', { name: 'Zeichen suchen' }).focus();
    await user.keyboard('{Escape}');
    expect(props.onSchliessen).toHaveBeenCalledTimes(2);
    expect(karte).toHaveFocus();
  });

  it('ein Druck auf die Karte schließt (die Karte ist kein Knopf)', () => {
    const { props, karte } = renderAmOrt();
    karte.className = 'maplibregl-canvas';
    fireEvent.pointerDown(karte);
    expect(props.onSchliessen).toHaveBeenCalledOnce();
  });
});

describe('stempelName', () => {
  it('Katalogzeichen: Kürzel und Name aus dem Katalog', () => {
    expect(stempelName(spec('lf'))).toEqual({ kuerzel: 'LF 20', name: 'Löschfahrzeug 20' });
    expect(stempelName(spec('ktw'))).toEqual({ kuerzel: 'KTW', name: 'Krankentransportwagen' });
  });

  it('ein früher gesetztes Zeichen mehrerer Einträge nennt alle, statt einen zu raten', () => {
    const frueher = wortkatalog().find((e) => e.id === 'ktw')!.fruehereSpec!;
    expect(stempelName(frueher)).toEqual({
      kuerzel: 'RTW/KTW',
      name: 'Rettungswagen / Krankentransportwagen',
    });
  });

  it('ein Zeichen aus dem übrigen Katalog heißt wie dort', () => {
    const lna = eintragZuId('rettungsdienst.leitender-notarzt')!;
    expect(stempelName(lna.zeichenSpec)).toEqual({ kuerzel: 'LNA', name: 'Leitender Notarzt' });
  });

  it('die Quittung erklärt das Kürzel daneben', () => {
    expect(stempelQuittung({ kuerzel: 'RTW', name: 'Rettungswagen' })).toBe(
      'Rettungswagen (RTW) gesetzt',
    );
    expect(stempelQuittung({ kuerzel: 'Brand', name: 'Brand' })).toBe('Brand gesetzt');
  });

  it('fremdes Zeichen: der Name des Zeichens für beides', () => {
    const n = stempelName(serializeAnySpec({ kind: 'trailer' }));
    expect(n.name).toBeTruthy();
    expect(n.kuerzel).toBe(n.name);
  });
});
