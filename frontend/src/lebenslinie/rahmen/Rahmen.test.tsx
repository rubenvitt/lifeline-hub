import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { RAHMEN_UNTEN_VAR } from '../../components/rahmenUnten';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import Rahmen from './Rahmen';
import { useSeite } from './SeiteContext';

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

const NAME = 'Übung – Starkregen im Landkreis Musterstadt Nord 12';
let einsatz: EinsatzAnzeige;

beforeEach(() => {
  localStorage.clear();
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
      HttpResponse.json([einsatz, einsatzFixture({ id: 8, bezeichnung: 'Waldbrand' })]),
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

async function renderRahmen(route = '/einsaetze/7/etb') {
  const ergebnis = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="material" element={<NeueSeite />} />
            <Route path="*" element={<AlteSeite />} />
          </Route>
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route },
  );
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

  it('kürzt nur den Anfang des Namens, Ort und Nummer am Ende bleiben', async () => {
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
    expect(document.querySelector('.ll-rahmen-unten') === null).toBe(imKopf);
    // Klebende Füße alter Seiten stehen auf der Leiste.
    expect(document.documentElement.style.getPropertyValue(RAHMEN_UNTEN_VAR) !== '').toBe(!imKopf);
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
