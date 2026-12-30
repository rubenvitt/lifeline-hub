import { Button } from 'antd';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import EinsatzSeite from '../../components/EinsatzSeite';
import { useHandyRahmen } from '../../einsatz/neuerRahmen';
import { RAHMEN_UNTEN_VAR } from '../../components/rahmenUnten';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { serverJetzt } from '../../offline/serveruhr';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { rechteFuer } from '../../test/rechte';
import { renderMitProviders } from '../../test/utils';
import {
  sendeBreitenAenderung,
  setzeViewportBreite,
  setzeViewportHoehe,
} from '../../test/viewport';
import { RAHMEN_ATTRIBUT } from '../../theme/randkante';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import Rahmen from './Rahmen';
import { useSeite } from './SeiteContext';

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
// Die Hilfe selbst prüft ihr eigener Test; hier zählt, was der Rahmen beim Öffnen tut.
const oeffneHilfe = vi.fn();
vi.mock('../../hilfe/HilfeSeitenleisteProvider', () => ({
  useHilfeSeitenleiste: () => ({ oeffneHilfe, offen: false }),
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

const NAME = 'Übung – Starkregen im Landkreis Musterstadt Nord 12';
const FUEHRUNG = { fuehrend: true, bei: 'ELW 1', epoche: 1, offen: false, beendet: false };
let einsatz: EinsatzAnzeige;

beforeEach(() => {
  localStorage.clear();
  oeffneHilfe.mockClear();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  einsatz = einsatzFixture({
    id: 7,
    bezeichnung: NAME,
    einsatzart: 'uebung',
    einsatznummer_intern: 'E-2026-0007',
  });
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/incidents', () =>
      HttpResponse.json([
        einsatz,
        einsatzFixture({ id: 8, bezeichnung: 'Waldbrand' }),
        einsatzFixture({ id: 9, bezeichnung: 'Hochwasser Süd', einsatzart: 'uebung' }),
        einsatzFixture({ id: 10, bezeichnung: 'Übung – Stromausfall', einsatzart: 'uebung' }),
      ]),
    ),
    http.get('/api/incidents/:id', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/:id/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
  );
});

function AlteSeite() {
  const { pathname } = useLocation();
  return (
    <div data-testid="seite">
      {pathname}
      <input aria-label="Text" />
      <Link to="/einsaetze/7/material">Zum Material</Link>
    </div>
  );
}

function NeueSeite() {
  useSeite({ titel: 'Material im Einsatz', form: 'bestand' });
  return <Link to="/einsaetze/7/etb">Zum ETB</Link>;
}

function SeiteMitTaste() {
  const handy = useHandyRahmen();
  return (
    <EinsatzSeite
      titel="Schäden"
      haupt={
        <Button type="primary" disabled>
          Schaden erfassen
        </Button>
      }
    >
      <p data-testid="handy">{handy ? `Handy: ${handy.titel}` : 'breit'}</p>
      <input aria-label="Suche" />
      <Link to="/einsaetze/7/etb">Zum ETB</Link>
    </EinsatzSeite>
  );
}

const renderNur = (route: string) =>
  renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="material" element={<NeueSeite />} />
            <Route path="schaeden" element={<SeiteMitTaste />} />
            <Route path="*" element={<AlteSeite />} />
          </Route>
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route },
  );

async function renderRahmen(route = '/einsaetze/7/etb') {
  const ergebnis = renderNur(route);
  await waitFor(() => expect(kopf()).toHaveTextContent('Starkregen'));
  await screen.findByRole('link', { name: /^Zum / });
  return ergebnis;
}
const kopf = () => document.querySelector<HTMLElement>('[data-lfh="ll-rahmen-kopf"]')!;
const blatt = (name: string) => screen.queryByRole('complementary', { name });
const bereiche = () => screen.getByRole('navigation', { name: 'Bereiche' });

describe('Kopf', () => {
  it.each([390, 1024, 1366, 1920])(
    'zeigt bei %i px Einsatz, ÜBUNG, Alarme und Uhr',
    async (breite) => {
      setzeViewportBreite(breite);
      await renderRahmen();
      expect(within(kopf()).getByText('ÜBUNG')).toBeInTheDocument();
      expect(within(kopf()).getByLabelText(/^Uhrzeit/)).toBeInTheDocument();
      expect(
        within(kopf()).getAllByRole('button', { name: /Alarm|Benachrichtigung|Ton/ }).length,
      ).toBeGreaterThan(0);
      // Kein doppeltes „Übung“, der volle Name steht im Namen des Knopfs.
      expect(kopf().querySelector('.ll-rahmen-einsatz')?.textContent).toBe(
        'Starkregen im Landkreis Musterstadt Nord 12',
      );
      expect(within(kopf()).getByRole('button', { name: `Einsatz ${NAME}` })).toBeInTheDocument();
      expect(document.querySelector('[data-lfh="uebung-band"]')).not.toBeNull();
    },
  );

  it('eine Kopie eines anderen Hubs sagt es neben dem Namen, das Einsatzmenü nennt den Hub', async () => {
    einsatz = { ...einsatz, fuehrung: { ...FUEHRUNG, fuehrend: false, bei: 'Hub Nord' } };
    await renderRahmen();
    expect(within(kopf()).getByText('ÜBUNG')).toBeInTheDocument();
    expect(within(kopf()).getByText('Kopie')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: `Einsatz ${NAME}` }));
    expect(blatt(NAME)).toHaveTextContent('KopieFührung: Hub Nord');
  });

  it('führt diese Instanz, steht nichts von einer Kopie da', async () => {
    einsatz = { ...einsatz, fuehrung: { ...FUEHRUNG, fuehrend: true } };
    await renderRahmen();
    expect(within(kopf()).queryByText('Kopie')).toBeNull();
  });

  it('teilt den Namen in einen kürzbaren Anfang und ein Ende mit Ort und Nummer', async () => {
    await renderRahmen();
    const [anfang, ende] = kopf().querySelector('.ll-rahmen-einsatz')!.children;
    expect(anfang).toHaveClass('ll-kopf-name-anfang');
    expect(ende).toHaveTextContent('Nord 12');
  });

  it.each([
    [1366, true],
    [1365, false],
  ])('bei %i px stehen die Bereiche im Kopf: %s', async (breite, imKopf) => {
    setzeViewportBreite(breite);
    await renderRahmen();
    expect(kopf().contains(bereiche())).toBe(imKopf);
    expect(document.querySelector('.ll-rahmen-unten')!.contains(bereiche())).toBe(!imKopf);
    // Klebende Füße alter Seiten stehen auf der Leiste, auch auf der Zeitlinie allein.
    expect(document.documentElement.style.getPropertyValue(RAHMEN_UNTEN_VAR)).not.toBe('');
  });

  it('am Rechner klebt ohne Platz unten nur der Ort der Quittung', async () => {
    setzeViewportBreite(1366);
    setzeViewportHoehe(499);
    await renderRahmen();
    const unten = document.querySelector('.ll-rahmen-unten')!;
    // So niedrig gilt auch hier `isAmHandy`: Der Platz der Haupttaste ist da, leer nimmt er nichts ein.
    const [haupt, quittung, ...rest] = unten.children;
    expect(haupt).toHaveClass('ll-rahmen-haupt');
    expect(haupt).toBeEmptyDOMElement();
    expect(rest).toEqual([]);
    expect(quittung).toContainElement(screen.getByRole('status', { name: 'Quittung' }));
    expect(document.documentElement.style.getPropertyValue(RAHMEN_UNTEN_VAR)).toBe('0px');
  });
});

describe('Kein Balken, keine Großbuchstaben', () => {
  const satz = () => document.documentElement.getAttribute(RAHMEN_ATTRIBUT);

  it('steht am Dokument, solange der Rahmen steht, damit auch Dialoge es sehen', async () => {
    expect(satz()).toBeNull();
    const { unmount } = await renderRahmen();
    expect(satz()).toBe('neu');
    unmount();
    expect(satz()).toBeNull();
  });

  it('bleibt beim Wechsel des Einsatzes, der den Rahmen neu aufbaut', () => {
    function Wechsel() {
      const [id, setId] = useState(7);
      return (
        <>
          <button onClick={() => setId(8)}>wechseln</button>
          <Rahmen key={id} einsatzId={id} />
        </>
      );
    }
    renderMitProviders(
      <ThemeModeProvider>
        <CommandPaletteProvider>
          <Wechsel />
        </CommandPaletteProvider>
      </ThemeModeProvider>,
      { route: '/einsaetze/7/etb' },
    );
    expect(satz()).toBe('neu');
    fireEvent.click(screen.getByRole('button', { name: 'wechseln' }));
    expect(satz()).toBe('neu');
  });
});

describe('Blätter', () => {
  it('Einsatzmenü: Daten, Wechsel in dasselbe Modul, Zugang und Einstellungen', async () => {
    await renderRahmen();
    await userEvent.click(screen.getByRole('button', { name: `Einsatz ${NAME}` }));
    const menue = blatt(NAME)!;
    expect(menue).toHaveTextContent('E-2026-0007');
    expect(menue).toHaveTextContent('Einsatzdauer');
    expect(await within(menue).findByRole('link', { name: /Waldbrand/ })).toHaveAttribute(
      'href',
      '/einsaetze/8?modul=etb',
    );
    expect(within(menue).getByRole('link', { name: 'Alle Einsätze' })).toHaveAttribute(
      'href',
      '/einsaetze',
    );
    await userEvent.click(within(menue).getByRole('link', { name: 'Zugang zum Einsatz' }));
    expect(screen.getByTestId('seite')).toHaveTextContent('/einsaetze/7/einstellungen/zugriff');
    expect(blatt(NAME)).toBeNull();
  });

  it('„Einsatz wechseln“ kennzeichnet eine Übung, auch ohne das Wort im Namen', async () => {
    await renderRahmen();
    await userEvent.click(screen.getByRole('button', { name: `Einsatz ${NAME}` }));
    const wechsel = screen.getByRole('navigation', { name: 'Einsatz wechseln' });
    const uebung = await within(wechsel).findByRole('link', { name: /Hochwasser Süd/ });
    expect(within(uebung).getByText('ÜBUNG')).toBeInTheDocument();
    // Steht das Wort schon im Namen, steht es nicht zweimal da.
    expect(within(wechsel).getByRole('link', { name: /^ÜBUNG Stromausfall/ })).toBeInTheDocument();
    const echt = within(wechsel).getByRole('link', { name: /Waldbrand/ });
    expect(within(echt).queryByText('ÜBUNG')).toBeNull();
  });

  it('höchstens ein Blatt; ein Klick auf die Seite schließt es', async () => {
    await renderRahmen();
    await userEvent.click(within(bereiche()).getByRole('link', { name: 'Führung' }));
    expect(blatt('Bereiche')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Umstände' }));
    expect(blatt('Bereiche')).toBeNull();
    expect(blatt('Umstände')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Text'));
    expect(blatt('Umstände')).toBeNull();
    expect(screen.getByLabelText('Text')).toHaveFocus();
  });

  it('Esc bringt den Fokus zum Bereich zurück, ohne die Seite zu rollen', async () => {
    await renderRahmen();
    const fuehrung = within(bereiche()).getByRole('link', { name: 'Führung' });
    await userEvent.click(fuehrung);
    const focus = vi.spyOn(fuehrung, 'focus');
    await userEvent.keyboard('{Escape}');
    expect(blatt('Bereiche')).toBeNull();
    expect(fuehrung).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  // Safari auf dem iPad gibt einer Taste beim Tippen keinen Fokus; `fireEvent.click` auch nicht.
  it.each([
    ['Einsatz', () => screen.getByRole('button', { name: `Einsatz ${NAME}` })],
    ['Umstände', () => screen.getByRole('button', { name: 'Umstände' })],
    ['Bereich', () => within(bereiche()).getByRole('link', { name: 'Führung' })],
  ])('%s: Der Fokus kehrt auch ohne vorherigen Fokus zum Knopf zurück', async (_, knopf) => {
    await renderRahmen();
    fireEvent.click(knopf());
    expect(document.querySelector('[data-ll-blatt]')).toContainElement(
      document.activeElement as HTMLElement,
    );
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[data-ll-blatt]')).toBeNull();
    expect(knopf()).toHaveFocus();
  });

  it('Licht und Hand stehen nur unter „Umstände“, nicht im Benutzermenü (LLH-2688)', async () => {
    await renderRahmen();
    await userEvent.click(within(kopf()).getByRole('button', { name: 'Benutzermenü' }));
    await screen.findByRole('menuitem', { name: 'Abmelden' });
    expect(screen.queryByRole('group', { name: 'Umstände' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Licht' })).toBeNull();
  });

  it('am Handy schließt „Hilfe zu dieser Seite“ das Modulblatt', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    await userEvent.click(within(bereiche()).getByRole('link', { name: 'Führung' }));
    await userEvent.click(within(blatt('Führung')!).getByRole('button', { name: 'Benutzermenü' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hilfe zu dieser Seite' }));
    expect(oeffneHilfe).toHaveBeenCalledWith('seite');
    expect(blatt('Führung')).toBeNull();
  });

  it('am Handy trägt das Modulblatt Suche, Umstände und die eigene Stelle', async () => {
    setzeViewportBreite(390);
    await renderRahmen();
    expect(within(kopf()).queryByRole('button', { name: 'Umstände' })).toBeNull();
    await userEvent.click(within(bereiche()).getByRole('link', { name: 'Führung' }));
    const module = blatt('Führung')!;
    expect(
      within(module).getByRole('button', { name: /Benutzermenü|Konto|Admin/ }),
    ).toBeInTheDocument();
    await userEvent.click(within(module).getByRole('button', { name: 'Umstände' }));
    expect(blatt('Führung')).toBeNull();
    expect(blatt('Umstände')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(within(bereiche()).getByRole('link', { name: 'Führung' })).toHaveFocus();
  });

  it('am Handy mit Handschuh stehen unten „Überblick“ und „Bereiche“', async () => {
    setzeViewportBreite(390);
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    await renderRahmen();
    expect(within(bereiche()).getByRole('link', { name: 'Überblick' })).toBeInTheDocument();
    await userEvent.click(within(bereiche()).getByRole('button', { name: /^Bereiche/ }));
    expect(blatt('Bereiche')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bereich wählen' })).toBeInTheDocument();
  });
});

describe('Alte und neue Seite', () => {
  it('der Sprunglink findet den Inhalt, und dieser liegt nicht in der Wurzel „ll“', async () => {
    await renderRahmen();
    const ziel = document.querySelector('[data-lfh="sprungziel-inhalt"]')!;
    expect(ziel).toContainElement(screen.getByTestId('seite'));
    expect(screen.getByTestId('seite').closest('.ll')).toBeNull();
  });

  it('eine neue Seite bekommt die Nacht und ihren Grund, eine alte nur Dämmerung', async () => {
    localStorage.setItem('lifeline-hub.theme', 'dark');
    localStorage.setItem('lifeline-hub.nacht', '1');
    await renderRahmen();
    expect(kopf()).toHaveAttribute('data-licht', 'daemmerung');
    expect(document.querySelector('.ll-rahmen-grund')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Zum Material' }));
    expect(await screen.findByRole('heading', { name: 'Material im Einsatz' })).toBeInTheDocument();
    expect(kopf()).toHaveAttribute('data-licht', 'nacht');
    expect(document.querySelector('.ll-rahmen-grund')).toHaveAttribute('data-licht', 'nacht');
    await userEvent.click(screen.getByRole('link', { name: 'Zum ETB' }));
    expect(await screen.findByTestId('seite')).toBeInTheDocument();
    expect(kopf()).toHaveAttribute('data-licht', 'daemmerung');
  });

  it('solange die Freigaben laden, steht an der Stelle einer neuen Seite schon ihr Gerippe', async () => {
    let answer = () => {};
    const wait = new Promise<void>((r) => (answer = r));
    server.use(
      http.get('/api/incidents/7/module-access', async () => {
        await wait;
        return HttpResponse.json(freigabenFixture());
      }),
    );
    const { unmount } = renderNur('/einsaetze/7/kraefteuebersicht');
    // Mit Titel und Tasten: Kämen sie nach, rückte die Seite.
    expect(await screen.findByRole('button', { name: /Einheit bilden/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mehr' })).toBeInTheDocument();
    answer();
    await screen.findByRole('link', { name: /^Zum / });
    unmount();
  });

  it.each([
    ['meldungen', 'Meldungen'],
    ['lagemeldungen', 'Lagemeldungen'],
  ])('vor den neuen %s steht deren Gerippe mit eigenem Titel', async (route, titel) => {
    server.use(http.get('/api/incidents/7/module-access', () => new Promise(() => {})));
    renderNur(`/einsaetze/7/${route}`);
    expect(await screen.findByText('Meldungen: lädt')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(titel);
  });

  it('ohne Modulfreigaben steht eine Warnung mit „Erneut abrufen“, die Module bleiben', async () => {
    server.use(
      http.get('/api/incidents/7/module-access', () => new HttpResponse(null, { status: 500 }), {
        once: true,
      }),
    );
    await renderRahmen();
    expect(await screen.findByText(/Modulfreigaben/)).toHaveTextContent('nicht geladen');
    expect(screen.getByRole('navigation', { name: 'Module' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    await waitFor(() => expect(screen.queryByText(/Modulfreigaben/)).toBeNull());
  });
});

describe('Haupttaste einer alten Seite', () => {
  const unten = () => document.querySelector<HTMLElement>('.ll-rahmen-unten')!;
  const inhalt = () => document.querySelector<HTMLElement>('.ll-rahmen-inhalt')!;
  const taste = (wo: HTMLElement) => within(wo).queryByRole('button', { name: 'Schaden erfassen' });

  it('mit Handschuh steht sie in der Reihe der Bereiche, der Überblick zuoberst unter „Bereiche“', async () => {
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    await renderRahmen('/einsaetze/7/schaeden');
    const platz = unten().querySelector<HTMLElement>('.ll-rahmen-haupt')!;
    expect(platz).toHaveAttribute('data-ort', 'reihe');
    expect(taste(platz)).toBeInTheDocument();
    expect(platz.nextElementSibling).toBe(
      within(unten()).getByRole('navigation', { name: 'Bereiche' }),
    );
    await userEvent.click(within(unten()).getByRole('button', { name: /^Bereiche/ }));
    const module = blatt('Bereiche')!;
    expect(within(module).getByRole('link', { name: /^Überblick/ })).toBeInTheDocument();
  });

  it.each([
    ['hochkant', 390, 844],
    ['quer', 844, 390],
  ])('steht am Handy %s unten vor „Eintragen“, mit derselben Sperre', async (_, breite, hoehe) => {
    setzeViewportBreite(breite);
    setzeViewportHoehe(hoehe);
    await renderRahmen('/einsaetze/7/schaeden');
    expect(taste(unten())).toBeDisabled();
    expect(taste(inhalt())).toBeNull();
    expect(screen.getByTestId('handy')).toHaveTextContent('Handy: Schäden');
    const eintragen = within(unten()).getByRole('button', { name: /^Eintragen/ });
    expect(
      taste(unten())!.compareDocumentPosition(eintragen) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    [1024, 768],
    [1440, 900],
  ])('bleibt bei %i × %i in der Seite, und unten ist kein Platz', async (breite, hoehe) => {
    setzeViewportBreite(breite);
    setzeViewportHoehe(hoehe);
    await renderRahmen('/einsaetze/7/schaeden');
    expect(taste(inhalt())).toBeInTheDocument();
    expect(unten().querySelector('.ll-rahmen-haupt')).toBeNull();
    expect(screen.getByTestId('handy')).toHaveTextContent('breit');
  });

  it('auf einer Seite ohne Haupttaste ist der Platz wieder leer', async () => {
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
    await renderRahmen('/einsaetze/7/schaeden');
    await userEvent.click(screen.getByRole('link', { name: 'Zum ETB' }));
    await screen.findByTestId('seite');
    expect(unten().querySelector('.ll-rahmen-haupt')).toBeEmptyDOMElement();
  });

  it('am Tablet baut die Tastatur unter einem Feld die Seite nicht um, ein niedriges Fenster ohne sie schon', async () => {
    setzeViewportBreite(1280);
    setzeViewportHoehe(800);
    await renderRahmen('/einsaetze/7/schaeden');
    const setzeHoehe = (hoehe: number) =>
      act(() => {
        setzeViewportHoehe(hoehe);
        // Sagt den Hörern Bescheid, auch wenn sich nur die Höhe ändert.
        sendeBreitenAenderung(1280);
      });
    const feld = screen.getByRole('textbox', { name: 'Suche' });
    act(() => feld.focus());
    setzeHoehe(400);
    expect(screen.getByTestId('handy')).toHaveTextContent('breit');
    // Der Druck auf eine Taste nimmt dem Feld den Fokus, bevor die Tastatur weicht: Auch dann rückt nichts.
    act(() => feld.blur());
    expect(screen.getByTestId('handy')).toHaveTextContent('breit');
    setzeHoehe(800);
    setzeHoehe(400);
    expect(screen.getByTestId('handy')).toHaveTextContent('Handy: Schäden');
  });

  it('gedreht zieht sie mit um', async () => {
    setzeViewportBreite(390);
    setzeViewportHoehe(844);
    await renderRahmen('/einsaetze/7/schaeden');
    act(() => {
      setzeViewportBreite(844);
      setzeViewportHoehe(390);
    });
    expect(unten().querySelectorAll('.ll-rahmen-haupt')).toHaveLength(1);
    expect(taste(unten())).toBeInTheDocument();
  });
});

describe('Bänder unter dem Kopf', () => {
  const band = (name: string) => document.querySelector(`[data-lfh="${name}"]`);

  it('ein Spiegel nennt die führende Stelle', async () => {
    einsatz = {
      ...einsatz,
      spiegel: {
        gegenstelle: 'ELW 1 Musterstadt',
        letzter_abgleich_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
        beendet: false,
        antraege_ausstehend: 0,
        antraege_abgelehnt: 0,
        bruchstelle: 0,
      },
    };
    server.use(http.get('/api/incidents/7/requests', () => HttpResponse.json([])));
    await renderRahmen();
    expect(band('spiegel-band')).toHaveTextContent('ELW 1 Musterstadt');
    expect(band('spiegel-band')!.closest('.ll')).toBeNull();
  });

  it('eine offene Übernahme der Führung wartet auf die Entscheidung', async () => {
    einsatz = { ...einsatz, fuehrung: { ...FUEHRUNG, offen: true } };
    server.use(
      http.get('/api/incidents/7/leadership', () => new HttpResponse(null, { status: 500 })),
    );
    await renderRahmen();
    expect(
      await screen.findByText('Übernahme der Führung wartet auf Entscheidung'),
    ).toBeInTheDocument();
    expect(band('fuehrung-hinweisband')!.closest('.ll')).toBeNull();
  });

  it('ein gesperrter Hub für iOS-Push steht mit Folge da', async () => {
    einsatz = {
      ...einsatz,
      ios_push_hub_gesperrt: [{ hub_name: 'Hub Nord', since: '2026-11-23 08:15:00' }],
    };
    await renderRahmen();
    expect(band('ios-push-hub-band')).toHaveTextContent('Hub Nord');
    expect(band('ios-push-hub-band')!.closest('.ll')).toBeNull();
  });

  it('wartende Helfer werden gezählt', async () => {
    server.use(
      http.get('/api/incidents/7/helpers', () =>
        HttpResponse.json({ helpers: [{ id: 1, state: 'unbestaetigt', display_name: 'Kraft 1' }] }),
      ),
    );
    await renderRahmen();
    expect(await screen.findByText('1 Helfer wartet auf Bestätigung')).toBeInTheDocument();
    expect(band('helfer-warten-band')!.closest('.ll')).toBeNull();
  });

  it.each([
    [5 * 60, false],
    [17, false],
    [15, true],
    [1, true],
  ])(
    'endet die Anmeldung in %i min, steht der Weg zum Erneuern da, klebend: %s',
    async (minuten, isKlebend) => {
      const endet = serverJetzt().add(minuten, 'minute').add(-5, 'second');
      server.use(
        http.get('/api/auth/me', () =>
          HttpResponse.json({
            ...benutzerFixture(),
            sitzung_endet_spaetestens: alsBackendZeit(endet),
          }),
        ),
      );
      await renderRahmen();
      const hinweis = await screen.findByRole('button', { name: /^Anmeldung endet .+ erneuern$/ });
      expect(document.querySelector('.ll-rahmen-oben')!.contains(hinweis)).toBe(isKlebend);
    },
  );
});

describe('Helfer alarmieren', () => {
  const openModule = async () => {
    await userEvent.click(within(bereiche()).getByRole('link', { name: 'Führung' }));
    return within(blatt('Bereiche')!);
  };

  it('mit Recht öffnet es den Dialog, und der überlebt das Schließen des Blatts', async () => {
    server.use(
      http.get('/api/incidents/7/helper-alarms/reachability', () =>
        HttpResponse.json([{ group_id: 1, name: 'Bereitschaft', devices: 3, reachable: 2 }]),
      ),
    );
    await renderRahmen();
    const module = await openModule();
    await userEvent.click(module.getByRole('button', { name: 'Helfer alarmieren' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer alarmieren' });
    await userEvent.click(within(bereiche()).getByRole('link', { name: 'Führung' }));
    expect(blatt('Bereiche')).toBeNull();
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Alarm auslösen' })).toBeInTheDocument();
  });

  it('ohne Recht fehlt der Knopf', async () => {
    einsatz = { ...einsatz, meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') };
    await renderRahmen();
    const module = await openModule();
    expect(module.getByRole('link', { name: 'Fahrzeuge' })).toBeInTheDocument();
    expect(module.queryByRole('button', { name: 'Helfer alarmieren' })).toBeNull();
  });
});
