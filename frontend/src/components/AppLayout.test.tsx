import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { rahmenFarben } from '../theme/tokens';
import { bedienzieleNachRolle, radiosImKopf, zaehleBedienziele } from '../test/kopfzeile';
import AppLayout from './AppLayout';
import { useEbene1Ort } from './Ebene1OrtKontext';
import { merkeLetztenOrt } from '../einsatz/letzterOrt';
import { adminFixture } from '../test/fixtures';
import type { BenutzerAnzeige } from '../api/types';

const admin = adminFixture({ anzeigename: 'Chef' });

function setup(me: BenutzerAnzeige) {
  server.use(meHandler(me));
  return renderMitProviders(
    <CommandPaletteProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<div>Inhalt</div>} />
        </Route>
      </Routes>
    </CommandPaletteProvider>,
  );
}

describe('AppLayout (globale Topbar)', () => {
  // Der Name steht erst ab `xl` im Benutzer-Trigger; die Tests lesen ihn als Ladeanker.
  beforeEach(() => setzeViewportBreite(1366));

  it('der Kopf klebt auf der Rahmenebene, in jeder Breite (LFH-952, LLH-1728)', async () => {
    const { unmount } = setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    const kopf = screen.getByRole('banner');
    expect(kopf).toHaveAttribute('data-lfh', 'rahmen-kopf');
    expect(kopf).toHaveStyle({ position: 'sticky', top: '0px', zIndex: '100' });
    unmount();

    setzeViewportBreite(390);
    setup(admin);
    await waitFor(() => expect(screen.getByRole('banner')).toBeInTheDocument());
    expect(screen.getByRole('banner')).toHaveStyle({ position: 'sticky', top: '0px' });
  });

  it('Admin: Verwaltung ist Link, Profil/Abmelden im Benutzermenü (Benutzer wohnt in der Sidebar)', async () => {
    setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Verwaltung' })).toBeInTheDocument();
    // Vorplanung (LLH-1586): wer planen darf, sieht „Planungen“.
    expect(screen.getByRole('link', { name: 'Planungen' })).toHaveAttribute('href', '/planungen');
    // Benutzer ist kein Topbar-Link (steht in der Admin-Sidebar).
    expect(screen.queryByRole('link', { name: 'Benutzer' })).not.toBeInTheDocument();
    expect(screen.getByText('Inhalt')).toBeInTheDocument();
    // Profil und Abmelden liegen im Benutzermenü.
    await userEvent.click(screen.getByRole('button', { name: 'Benutzermenü' }));
    expect(await screen.findByText('Profil')).toBeInTheDocument();
    expect(screen.getByText('Abmelden')).toBeInTheDocument();
  });

  it('Fuehrungskraft: Verwaltung frei, kein Benutzer-Topbar-Eintrag', async () => {
    setup({ ...admin, system_rolle: 'keiner', org_rolle: 'fuehrungskraft', anzeigename: 'Eva' });
    await waitFor(() => expect(screen.getByText('Eva')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Verwaltung' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Planungen' })).toBeInTheDocument();
    // Der Grund steht als sichtbarer Text (Tag), nicht nur im `title` — bei freier Berechtigung
    // darf er nicht erscheinen.
    expect(screen.queryByText('Keine Berechtigung')).not.toBeInTheDocument();
  });

  it('Sonstige: Verwaltung gesperrt, kein Admin-Tag, kein Benutzer-Eintrag', async () => {
    setup({ ...admin, system_rolle: 'keiner', org_rolle: 'keine', anzeigename: 'Max' });
    await waitFor(() => expect(screen.getByText('Max')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Verwaltung' })).not.toBeInTheDocument();
    // Die Karte ohne Einsatz (LLH-2574) steht jedem Konto offen, auch ohne Rolle, im Benutzermenü
    // (nicht mehr im Kopf, alpha-rot 13.12.).
    expect(screen.queryByRole('link', { name: 'Karte' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Benutzermenü' }));
    const menue = await screen.findByRole('menu');
    expect(within(menue).getByRole('menuitem', { name: 'Karte' })).toBeInTheDocument();
    // „Planungen“ fehlt ganz statt gesperrt (Abstimmung LLH-1586, anders als die Verwaltung).
    expect(screen.queryByText('Planungen')).not.toBeInTheDocument();
    // Der Grund steht als sichtbarer Tag-Text (auf dem Führungs-Tablet gibt es kein Hover).
    const grundTags = screen.getAllByText('Keine Berechtigung');
    // GENAU einer — sonst bliebe „kein Benutzer-Eintrag" unbewiesen.
    expect(grundTags).toHaveLength(1);
    const gesperrt = grundTags[0].closest('.ant-typography') as HTMLElement;
    expect(gesperrt).toHaveTextContent('Verwaltung');
    // Kein Icon-Vorleseziel im gesperrten Eintrag: das Wort trägt den Grund.
    expect(within(gesperrt).queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin')).not.toBeInTheDocument();
  });

  /**
   * AK 1 von LFH-392: die Zahl der Bedienziele ist BELEGT gesunken — kalibriert gegen den Bestand
   * (dieselbe Abfrage zählte vorher 10). `getAllByRole('button')` allein mäße vorher wie nachher 2;
   * die Herleitung steht in `test/kopfzeile.ts`.
   *
   * `radio: 0` IST DIE NULLAUSSAGE und die einzige, die rot werden kann: sie schlägt an, sobald
   * IRGENDEIN Segmented oder Radio in die Kopfzeile zurückkehrt, unabhängig von der Beschriftung.
   */
  it('AK1 — die Kopfzeile trägt nur noch 5 Bedienziele (vorher 10)', async () => {
    setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    // Seit LLH-1586 ein Link mehr: „Planungen“ für wer planen darf. „Karte“ (LLH-2574) steht seit
    // 13.12. im Benutzermenü, nicht im Kopf.
    expect(bedienzieleNachRolle()).toEqual({ button: 2, radio: 0, link: 3 });
    expect(zaehleBedienziele()).toBe(5);
  });

  /**
   * AK 2 als PAAR zum Test darüber: was aus der Kopfzeile verschwindet, ist woanders erreichbar.
   *
   * Geprüft wird ERREICHBARKEIT, nicht Wirkung: ohne `ThemeModeProvider` fällt `useThemeMode` auf
   * die Vorgaben zurück. Die Wirkung bis ans `<html>` prüft `BenutzerMenu.test.tsx`.
   */
  it('AK2 — alle drei Achsen sind ab lg im Benutzermenü erreichbar (LLH-1642: Leisten)', async () => {
    setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Benutzermenü' }));

    const menu = await screen.findByRole('menu');
    // Vorgabe: Nachtbetrieb, `kompakt`, 100 % sind gewählt.
    const darstellung = within(within(menu).getByRole('radiogroup', { name: 'Darstellung' }));
    expect(darstellung.getByRole('radio', { name: 'Dunkel' })).toBeChecked();
    expect(darstellung.getByRole('radio', { name: 'System' })).not.toBeChecked();
    const dichte = within(within(menu).getByRole('radiogroup', { name: 'Bediendichte' }));
    expect(dichte.getByRole('radio', { name: 'Kompakt' })).toBeChecked();
    expect(dichte.getByRole('radio', { name: 'Handschuh' })).not.toBeChecked();
    expect(
      within(within(menu).getByRole('radiogroup', { name: 'Helligkeit in %' })).getByRole('radio', {
        name: '100 %',
      }),
    ).toBeChecked();
  });

  it('rendert den sichtbaren Such-Trigger in der globalen Kopfzeile', async () => {
    setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());

    expect(screen.getByRole('button', { name: 'Suchen' })).toBeInTheDocument();
  });

  it('setzt den Kopfgrund aus rahmenFarben.grund, statt antds Header-Default zu erben (LFH-437)', async () => {
    setup(admin);
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    // Jede Kontrastaussage über Text in der Kopfleiste rechnet gegen diesen Grund
    // (`theme/rahmenKontrast.test.ts`). Fehlte er am `Header`, erbte die Leiste still antds
    // `Layout.headerBg` — kein Wert aus `theme/tokens.ts`, und die Rechnung gälte nicht mehr.
    expect(screen.getByRole('banner')).toHaveStyle({ backgroundColor: rahmenFarben.grund });
  });

  describe('unter lg', () => {
    // Breite VOR dem Render: antds Beobachter liest beim Abonnieren nur `matches`.
    beforeEach(() => setzeViewportBreite(390));

    it('legt beide Umschalter ab und behält das Benutzermenü', async () => {
      setup(admin);
      // Der Trigger trägt hier keinen Namen, deshalb hängt das Warten am `aria-label`.
      expect(await screen.findByRole('button', { name: 'Benutzermenü' })).toBeInTheDocument();
      // Über die ROLLE gezählt, nicht über ein Etikett, das es nicht mehr gibt (siehe
      // `test/kopfzeile.ts`).
      expect(radiosImKopf()).toBe(0);
      // Der Anzeigename ist mit dem Trigger geschrumpft; die Bestandsfälle oben laufen deshalb auf
      // der Standardbreite.
      expect(screen.queryByText('Chef')).not.toBeInTheDocument();
      const suche = screen.getByRole('button', { name: 'Suchen' });
      expect(suche).toHaveAttribute('aria-label', 'Suchen');
      expect(suche.style.width).toBe('48px');
      expect(suche.style.height).toBe('48px');
    });

    it('zeigt die Uhr, und statt der Wortmarke führt die Bildmarke zur Einsatzliste (LLH-1728, D5)', async () => {
      setup(admin);
      await screen.findByRole('button', { name: 'Benutzermenü' });
      const kopf = screen.getByRole('banner');
      expect(within(kopf).getByLabelText(/^Uhrzeit /)).toBeInTheDocument();
      expect(within(kopf).queryByText('lifeline-hub')).toBeNull();
      expect(within(kopf).getByRole('link', { name: 'lifeline-hub' })).toHaveAttribute(
        'href',
        '/einsaetze',
      );
    });
  });
});

describe('AppLayout · gesperrter Verwaltungs-Link (LFH-337 · M10)', () => {
  it('nennt den Grund als sichtbaren Text, nicht nur im title', async () => {
    // Default-`/api/auth/me` liefert 401 → benutzer = null → darfVerwaltung false.
    // CommandPaletteProvider ist Pflicht: AppLayout rendert CommandPaletteTrigger, dessen
    // useCommandPalette() außerhalb des Providers wirft.
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    expect(await screen.findByText('Keine Berechtigung')).toBeVisible();
  });

  it('färbt den gesperrten Link aus der Farbrolle, nicht aus einem rgba-Hartwert', async () => {
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    const text = (await screen.findByText('Verwaltung')).closest('span');
    // Die ROLLE ist die Aussage, nicht die Zahl: `rahmenFarben.gesperrt` (LFH-434). Die Zahl
    // rechnet `theme/rahmenKontrast.test.ts`.
    expect(text).toHaveStyle({ color: rahmenFarben.gesperrt });
  });

  it('zeigt für Berechtigte den freien Link ohne Sperrhinweis', async () => {
    server.use(meHandler(adminFixture({ anzeigename: 'A' })));
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    // Die Gegenaussage macht die erste überhaupt prüfbar: ohne sie wäre ein
    // dauerhaft eingeblendetes „Keine Berechtigung" ebenfalls grün.
    expect(await screen.findByRole('link', { name: 'Verwaltung' })).toBeInTheDocument();
    expect(screen.queryByText('Keine Berechtigung')).toBeNull();
  });

  /**
   * Der Tag steht erst ab `lg` (LFH-337): er kann weder kürzen noch umbrechen und sprengte bei
   * 390 px die Kopfzeile. Die Zahl misst `e2e/kopfzeile-schmal.spec.ts`, hier die Verdrahtung.
   *
   * ZWEI Zusicherungen: ohne „der gedämpfte Link steht noch" bliebe der Test grün, wenn jemand
   * den gesperrten Zweig entfernte — und „gesperrt statt versteckt" ist die Regel.
   */
  it('lässt auf 390 px nur den Tag weg, nicht den gedämpften Link', async () => {
    // Breite VOR dem Render: antds Beobachter liest beim Abonnieren nur `matches`.
    setzeViewportBreite(390);
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    const verwaltung = await screen.findByText('Verwaltung');
    expect(verwaltung).toBeVisible();
    // Immer noch der GESPERRTE Zweig — sonst prüfte die Zeile darunter einen Zustand ohne Tag.
    expect(screen.queryByRole('link', { name: 'Verwaltung' })).toBeNull();
    expect(screen.queryByText('Keine Berechtigung')).toBeNull();
  });

  /**
   * LFH-434: die Sperre trägt auf JEDER Breite einen Kanal ohne Farbe. `cursor: not-allowed`
   * sieht man auf Touch nicht, und der Tag steht erst ab `lg`.
   */
  it.each([390, 1366])('trägt auf %i px das Schloss vor dem gesperrten Link', async (breite) => {
    setzeViewportBreite(breite);
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    const gesperrt = (await screen.findByText('Verwaltung')).closest('.ant-typography')!;
    const schloss = gesperrt.querySelector('[data-lfh="sperr-schloss"]');
    expect(schloss).not.toBeNull();
    // Dekoration: das Wort (bzw. der Tag) trägt den Namen, kein zweites Vorleseziel.
    expect(schloss).toHaveAttribute('aria-hidden', 'true');
  });

  it('zeigt dem Berechtigten kein Schloss', async () => {
    server.use(meHandler(adminFixture({ anzeigename: 'A' })));
    renderMitProviders(
      <CommandPaletteProvider>
        <AppLayout />
      </CommandPaletteProvider>,
    );
    await screen.findByRole('link', { name: 'Verwaltung' });
    expect(document.querySelector('[data-lfh="sperr-schloss"]')).toBeNull();
  });
});

describe('AppLayout · Orientierung (LFH-954)', () => {
  beforeEach(() => {
    setzeViewportBreite(1366);
    localStorage.clear();
    document.title = 'lifeline-hub';
  });

  function Sonde() {
    const ort = useEbene1Ort();
    return (
      <div>
        <span data-testid="ort">{ort?.ort.join(' › ') ?? '—'}</span>
        <span data-testid="rueckweg">
          {ort?.rueckweg
            ? `${ort.rueckweg.label} → ${ort.rueckweg.pfad}${ort.rueckweg.uebung ? ' (Übung)' : ''}`
            : '—'}
        </span>
      </div>
    );
  }

  function setupAn(route: string, einsaetze: unknown[] = []) {
    server.use(
      meHandler(admin),
      http.get('/api/incidents', () => HttpResponse.json(einsaetze)),
    );
    return renderMitProviders(
      <CommandPaletteProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/einsaetze" element={<Sonde />} />
            <Route path="/profil" element={<Sonde />} />
            <Route path="/admin/*" element={<Sonde />} />
          </Route>
        </Routes>
      </CommandPaletteProvider>,
      { route },
    );
  }

  const aktiv = { id: 5, bezeichnung: 'Starkregen Nord', status: 'aktiv' };

  it('setzt den Tab-Titel der Ebene 1', async () => {
    setupAn('/admin/stammdaten/fahrzeuge');
    await waitFor(() => expect(document.title).toBe('Fahrzeuge · Verwaltung · lifeline-hub'));
  });

  it('„Verwaltung“ trägt im Verwaltungsbereich aria-current, sonst nicht', async () => {
    const { unmount } = setupAn('/admin/stammdaten/fahrzeuge');
    const link = await screen.findByRole('link', { name: 'Verwaltung' });
    expect(link).toHaveAttribute('aria-current', 'page');
    // Zweiter Kanal neben der Farbe (WCAG 1.4.1): die Unterkante.
    expect(link.style.boxShadow).toContain('inset');
    unmount();
    setupAn('/profil');
    expect(await screen.findByRole('link', { name: 'Verwaltung' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('Profil: Ortspfad und Rückweg an die gemerkte Adresse des aktiven Einsatzes', async () => {
    merkeLetztenOrt(admin.id, { einsatzId: 5, pfad: '/einsaetze/5/etb?eintrag=3' });
    setupAn('/profil', [aktiv]);
    expect(screen.getByTestId('ort')).toHaveTextContent('Profil');
    await waitFor(() =>
      expect(screen.getByTestId('rueckweg')).toHaveTextContent(
        'Zurück zu Starkregen Nord → /einsaetze/5/etb?eintrag=3',
      ),
    );
  });

  it('der Rückweg in eine Übung trägt die Kennzeichnung (LLH-1725)', async () => {
    merkeLetztenOrt(admin.id, { einsatzId: 5, pfad: '/einsaetze/5/etb' });
    setupAn('/profil', [{ ...aktiv, einsatzart: 'uebung' }]);
    await waitFor(() =>
      expect(screen.getByTestId('rueckweg')).toHaveTextContent(
        'Zurück zu Starkregen Nord → /einsaetze/5/etb (Übung)',
      ),
    );
  });

  it('kein Rückweg, wenn der Einsatz abgeschlossen ist oder fehlt', async () => {
    merkeLetztenOrt(admin.id, { einsatzId: 5, pfad: '/einsaetze/5/etb' });
    const { unmount } = setupAn('/profil', [{ ...aktiv, status: 'abgeschlossen' }]);
    await screen.findByTestId('ort');
    // Der Listenabruf muss angekommen sein, sonst bewiese das „—“ nichts.
    await waitFor(() => expect(screen.getByText('Chef')).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('rueckweg')).toHaveTextContent('—');
    unmount();
    setupAn('/profil', []);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('rueckweg')).toHaveTextContent('—');
  });

  it('die Einsatzliste trägt keinen Ortspfad', async () => {
    setupAn('/einsaetze');
    expect(await screen.findByTestId('ort')).toHaveTextContent('—');
  });
});
