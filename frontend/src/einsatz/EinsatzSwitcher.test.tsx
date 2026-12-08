import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Outlet, Route, Routes, useLocation } from 'react-router';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import EinsatzSwitcher from './EinsatzSwitcher';
import DefaultModulRedirect from './DefaultModulRedirect';
import { schriftskala } from '../theme/tokens';
import { rechteFuer } from '../test/rechte';

function einsatz(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 7,
    bezeichnung: 'Hochwasser',
    stichwort: null,
    status: 'aktiv',
    begonnen_at: '2026-05-23 09:00:00',
    abgeschlossen_at: null,
    abgeschlossen_von: null,
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
    ...over,
  };
}

function PfadSonde() {
  return <span data-testid="pfad">{useLocation().pathname}</span>;
}

function setup() {
  return renderMitProviders(
    <>
      <Routes>
        <Route
          path="/einsaetze/:id/*"
          element={<EinsatzSwitcher aktuellId={7} aktuellName="Hochwasser" />}
        />
        <Route path="/einsaetze" element={<div>Heim-Seite</div>} />
      </Routes>
      <PfadSonde />
    </>,
    { route: '/einsaetze/7/etb' },
  );
}

describe('EinsatzSwitcher', () => {
  it('kennzeichnet eine Übung in der Liste mit der Übungsmarke (LLH-1725)', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([
          einsatz({ id: 7, bezeichnung: 'Hochwasser', einsatzart: 'realeinsatz' }),
          einsatz({ id: 8, bezeichnung: 'Starkregen Nord', einsatzart: 'uebung' }),
        ]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    const menue = await screen.findByRole('menu');
    const uebung = within(menue).getByRole('menuitem', { name: /Starkregen Nord/ });
    expect(uebung.querySelector('[data-lfh="uebung-marke"]')).not.toBeNull();
    const real = within(menue).getByRole('menuitem', { name: /Hochwasser/ });
    expect(real.querySelector('[data-lfh="uebung-marke"]')).toBeNull();
  });

  it('zeigt nur aktive Einsaetze plus Aktionen', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([
          einsatz({ id: 7, bezeichnung: 'Hochwasser' }),
          einsatz({ id: 8, bezeichnung: 'MANV B14' }),
          einsatz({ id: 9, bezeichnung: 'Alt-Einsatz', status: 'abgeschlossen' }),
        ]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    await waitFor(() => expect(screen.getByText('MANV B14')).toBeInTheDocument());
    expect(screen.queryByText('Alt-Einsatz')).not.toBeInTheDocument();
    expect(screen.getByText('Alle Einsätze …')).toBeInTheDocument();
    // Verwaltung gehört nicht in den Wechsler (LFH-954): sie steht gesperrt-statt-versteckt im Kopf.
    expect(screen.queryByText('Stammdaten')).not.toBeInTheDocument();
  });

  it('markiert den eigenen Einsatz, ein Klick darauf bleibt im Modul (LFH-954)', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([
          einsatz({ id: 7, bezeichnung: 'Hochwasser' }),
          einsatz({ id: 8, bezeichnung: 'MANV B14' }),
        ]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    const menue = await screen.findByRole('menu');
    const eigen = within(menue).getByRole('menuitem', { name: /Hochwasser/ });
    expect(eigen.className).toMatch(/-menu-item-selected/);
    expect(within(menue).getByRole('menuitem', { name: /MANV B14/ }).className).not.toMatch(
      /-menu-item-selected/,
    );
    await userEvent.click(eigen);
    expect(screen.getByTestId('pfad')).toHaveTextContent('/einsaetze/7/etb');
  });

  it('führt den eigenen Einsatz auch abgeschlossen und markiert ihn', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([einsatz({ id: 7, status: 'abgeschlossen' })]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    const eigen = await screen.findByRole('menuitem', { name: /Hochwasser/ });
    expect(eigen.className).toMatch(/-menu-item-selected/);
  });

  it('wechselt über einen anderen Einsatz in dessen Rahmen', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([einsatz({ id: 7 }), einsatz({ id: 8, bezeichnung: 'MANV B14' })]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /MANV B14/ }));
    await waitFor(() => expect(screen.getByTestId('pfad')).toHaveTextContent('/einsaetze/8'));
  });

  it('bleibt beim Wechsel im Modul und lässt Detail und Auswahl zurück (LLH-1821)', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([einsatz({ id: 7 }), einsatz({ id: 8, bezeichnung: 'MANV B14' })]),
      ),
    );
    const besucht: string[] = [];
    function AdressSonde() {
      const { pathname, search } = useLocation();
      besucht.push(`${pathname}${search}`);
      return <span data-testid="adresse">{`${pathname}${search}`}</span>;
    }
    // Der Rahmen in klein: Wechsler im Kopf, darunter die Index-Weiche und das Modul.
    renderMitProviders(
      <>
        <Routes>
          <Route
            path="/einsaetze/:id"
            element={
              <>
                <EinsatzSwitcher aktuellId={7} aktuellName="Hochwasser" />
                <Outlet />
              </>
            }
          >
            <Route index element={<DefaultModulRedirect />} />
            <Route path="fahrzeuge" element={<div>Fahrzeuge-Inhalt</div>} />
            <Route path="ueberblick" element={<div>Überblick-Inhalt</div>} />
          </Route>
        </Routes>
        <AdressSonde />
      </>,
      { route: '/einsaetze/7/fahrzeuge?fahrzeug=3' },
    );
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /MANV B14/ }));
    await waitFor(() =>
      expect(screen.getByTestId('adresse')).toHaveTextContent(/^\/einsaetze\/8\/fahrzeuge$/),
    );
    expect(besucht).toContain('/einsaetze/8?modul=fahrzeuge');
    expect(besucht.some((a) => a.includes('/ueberblick'))).toBe(false);
    // Die Ankunft ist keine Wahl (Spec `navigation-zuletzt-besucht`, „Einsatzwechsel im selben
    // Modul“): „Zuletzt besucht“ bleibt in jedem Einsatz unberührt.
    const zuletzt = Object.keys(localStorage).filter((k) => k.startsWith('lfh:nav:zuletzt:'));
    expect(zuletzt).toEqual([]);
  });

  it('wechselt außerhalb eines Moduls ohne Hinweis', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([einsatz({ id: 7 }), einsatz({ id: 8, bezeichnung: 'MANV B14' })]),
      ),
    );
    function SucheSonde() {
      const { pathname, search } = useLocation();
      return <span data-testid="adresse">{`${pathname}${search}`}</span>;
    }
    renderMitProviders(
      <>
        <Routes>
          <Route
            path="/einsaetze/:id/*"
            element={<EinsatzSwitcher aktuellId={7} aktuellName="Hochwasser" />}
          />
        </Routes>
        <SucheSonde />
      </>,
      { route: '/einsaetze/7' },
    );
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /MANV B14/ }));
    await waitFor(() =>
      expect(screen.getByTestId('adresse')).toHaveTextContent(/^\/einsaetze\/8$/),
    );
  });

  it('nennt die Einsatzart vor Nummer und Ort, bei einer Übung nicht (LLH-1821)', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([
          einsatz({ id: 7, bezeichnung: 'Hochwasser' }),
          einsatz({
            id: 8,
            bezeichnung: 'Stadtfest',
            einsatzart: 'sanitaetsdienst',
            einsatznummer_intern: 'E-2026-0431',
            einsatzort: 'Markt',
          }),
          einsatz({
            id: 9,
            bezeichnung: 'Stadtfest Probe',
            einsatzart: 'uebung',
            einsatzort: 'Markt',
          }),
        ]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    const menue = await screen.findByRole('menu');
    const neben = (name: RegExp) =>
      within(menue)
        .getByRole('menuitem', { name })
        .querySelector('[data-lfh="wechsler-nebenzeile"]')?.textContent;
    expect(neben(/E-2026-0431/)).toBe('Sanitätsdienst · E-2026-0431 · Markt');
    // Die Übung trägt schon die Marke „ÜBUNG“: keine zweite Nennung der Art. Ohne Nummer steht
    // der Beginn in der Zeitdarstellung der App (Vorgabe taktisch) an ihrer Stelle.
    expect(neben(/Stadtfest Probe/)).toBe('seit 23mai26 · Markt');
  });

  it('nennt je Einsatz Nummer und Ort, ohne Nummer den Beginn', async () => {
    server.use(
      http.get('/api/incidents', () =>
        HttpResponse.json([
          einsatz({ id: 7, einsatznummer_intern: 'E-2026-0431', einsatzort: 'Deich West' }),
          einsatz({ id: 8, bezeichnung: 'MANV B14', leitstellen_nr: '4711' }),
          einsatz({ id: 9, bezeichnung: 'Ohne Angaben' }),
        ]),
      ),
    );
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    const menue = await screen.findByRole('menu');
    expect(within(menue).getByRole('menuitem', { name: /Hochwasser/ })).toHaveTextContent(
      'E-2026-0431 · Deich West',
    );
    expect(within(menue).getByRole('menuitem', { name: /MANV B14/ })).toHaveTextContent('4711');
    expect(
      within(menue)
        .getByRole('menuitem', { name: /Ohne Angaben/ })
        .querySelector('[data-lfh="wechsler-nebenzeile"]')?.textContent,
    ).toMatch(/seit 23mai26$/);
  });

  /**
   * Ein Rahmen mit `flex: 1; min-width: 0` im Layout reicht NICHT: ein antd-Knopf kürzt ohne
   * eigenes `overflow` nicht. jsdom rechnet kein Layout, geprüft werden die gesetzten
   * Eigenschaften; das „…" belegt `e2e/kopfzeile-schmal.spec.ts`.
   */
  it('ein langer Name kürzt und steht vollständig im title', async () => {
    const lang = 'Hochwasser Nord — Deichverteidigung Abschnitt West, Lage 3';
    server.use(http.get('/api/incidents', () => HttpResponse.json([einsatz()])));
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/*"
          element={<EinsatzSwitcher aktuellId={7} aktuellName={lang} />}
        />
      </Routes>,
      { route: '/einsaetze/7/etb' },
    );

    const knopf = await screen.findByRole('button', { name: new RegExp(lang.slice(0, 20)) });
    // Der VOLLE Name bleibt am Knopf lesbar, auch wenn die Anzeige kürzt.
    expect(knopf).toHaveAttribute('title', lang);
    // Der Name bleibt Textinhalt und wandert NICHT in ein `aria-label` — sonst
    // kippte der zugängliche Name und die zwei Fälle oben mit ihm.
    expect(knopf).not.toHaveAttribute('aria-label');

    // DIE TRAGENDE ZEILE: ohne `maxWidth` bemäße sich der inline-flex-Knopf am Inhalt, das
    // `overflow: hidden` klippte nie, und die Behauptungen dahinter wären grün durch Nichtstun.
    expect(knopf.style.maxWidth).toBe('100%');

    // Eine sichtbare Zeile mit „…“; gebrochen wird für die Messung überall (LLH-1726, design.md
    // D2): so ist die Mindestbreite ein Zeichen, die Eigenbreite der ganze Name.
    const span = screen.getByText(lang);
    expect(span.style.overflow).toBe('hidden');
    expect(span.style.display).toBe('-webkit-box');
    expect(span.style.webkitLineClamp).toBe('1');
    expect(span.style.overflowWrap).toBe('anywhere');
    // antds Knopf vererbt `nowrap`: ohne `normal` bräche der Name nie, und seine Mindestbreite
    // wäre wieder der ganze Name (Kopf lief bei 1024 px über, LLH-1726).
    expect(span.style.whiteSpace).toBe('normal');
  });

  it('setzt den Namen in der Stufe `kartentitel`, in jeder Dichte (LLH-1726, LLH-1968)', async () => {
    server.use(http.get('/api/incidents', () => HttpResponse.json([einsatz()])));
    setup();
    const knopf = await screen.findByRole('button', { name: /Hochwasser/ });
    expect(knopf.style.fontSize).toBe(`${schriftskala.kartentitel.groesse}px`);
  });

  it('navigiert ueber „Alle Einsätze …" zur Heim-Seite', async () => {
    server.use(http.get('/api/incidents', () => HttpResponse.json([einsatz()])));
    setup();
    await userEvent.click(screen.getByRole('button', { name: /Hochwasser/ }));
    await userEvent.click(await screen.findByText('Alle Einsätze …'));
    await waitFor(() => expect(screen.getByText('Heim-Seite')).toBeInTheDocument());
  });
});
