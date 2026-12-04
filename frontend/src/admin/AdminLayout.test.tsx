import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { meHandler, server } from '../test/server';
import { setzeViewportBreite } from '../test/viewport';
import { renderMitProviders } from '../test/utils';
import AdminLayout, { seitenleistenStil } from './AdminLayout';
import { bringIntoView } from '../components/bringIntoView';
import { adminBenutzerPfad, defaultAdminPfad, ersteSektionPfad } from './adminNav';
import { betreiberFixture, benutzerFixture } from '../test/fixtures';
import type { BenutzerAnzeige } from '../api/types';

const fuehrungskraft = benutzerFixture({ id: 2, anzeigename: 'Eva', org_rolle: 'fuehrungskraft' });

const admin = betreiberFixture({ anzeigename: 'Chef' });

const sonstiger = benutzerFixture({ id: 3, anzeigename: 'Max' });

/** Zeigt den aktuellen Pfad — Landepunkt der Sektions-/Redirect-Routen. */
function Pfad() {
  return <div>PFAD:{useLocation().pathname}</div>;
}

/** Routen-Baum wie in App.tsx (registry-getriebene Redirects + generischer Sektions-Stub). */
function setup(me: BenutzerAnzeige, route = defaultAdminPfad()) {
  server.use(meHandler(me));
  return renderMitProviders(
    <Routes>
      <Route path="/benutzer" element={<Navigate to={adminBenutzerPfad()} replace />} />
      <Route path="/stammdaten" element={<Navigate to="/admin/stammdaten" replace />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<Navigate to={defaultAdminPfad()} replace />} />
        <Route
          path="stammdaten"
          element={<Navigate to={ersteSektionPfad('stammdaten')} replace />}
        />
        <Route
          path="einstellungen"
          element={<Navigate to={ersteSektionPfad('einstellungen')} replace />}
        />
        <Route path="karten" element={<Navigate to={ersteSektionPfad('karten')} replace />} />
        <Route path=":gruppe/:sektion" element={<Pfad />} />
        {/* Die Detailrouten NAMENTLICH wie in `App.tsx` — ein generisches `:gruppe/:sektion/:id`
            machte Adressen auflösbar, die es nicht gibt. */}
        <Route path="stammdaten/fahrzeuge/:fahrzeugId" element={<Pfad />} />
        <Route path="stammdaten/personal/:personalId" element={<Pfad />} />
        <Route path="benutzer" element={<Pfad />} />
        <Route path="uebersicht" element={<Pfad />} />
      </Route>
      <Route path="/einsaetze" element={<div>Einsätze</div>} />
    </Routes>,
    { route },
  );
}

describe('AdminLayout — Menüzahl Helfergeräte', () => {
  const geraet = (id: number, state: 'pending' | 'approved' | 'blocked') => ({
    id,
    name: `Gerät ${id}`,
    device_name: 'iPhone',
    shared: false,
    state,
    requested_at: '2026-12-03 11:41:00',
  });

  // Zuerst: eine vorher angemeldete Admin-Kennung bliebe sonst bis zur Antwort von `/api/auth/me`
  // im Speicher und löste den Abruf aus.
  it('fragt für die Führungskraft nicht ab (nur der Org-Admin darf)', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/helper-devices', () => {
        abgefragt = true;
        return HttpResponse.json([]);
      }),
    );
    setup(fuehrungskraft);
    await screen.findByRole('menuitem', { name: 'Helfergeräte' });
    expect(abgefragt).toBe(false);
  });

  it('zeigt bei zwei beantragten Geräten die Zahl 2, für Vorleser „(2 beantragt)“', async () => {
    server.use(
      http.get('/api/helper-devices', () =>
        HttpResponse.json([
          geraet(1, 'pending'),
          geraet(2, 'pending'),
          geraet(3, 'approved'),
          geraet(4, 'blocked'),
        ]),
      ),
    );
    setup(admin);
    const eintrag = await screen.findByRole('menuitem', { name: /Helfergeräte\s*\(2 beantragt\)/ });
    const marke = eintrag.querySelector<HTMLElement>('[data-lfh="menue-zahl"]')!;
    expect(marke).toHaveTextContent(/^2$/);
    expect(marke).toHaveAttribute('aria-hidden', 'true');
    expect(within(eintrag).getByText('(2 beantragt)')).toBeInTheDocument();
  });

  it('zeigt bei null beantragten Geräten keine Marke', async () => {
    server.use(http.get('/api/helper-devices', () => HttpResponse.json([geraet(3, 'approved')])));
    setup(admin);
    await screen.findByRole('menuitem', { name: 'Helfergeräte' });
    expect(screen.queryByText(/beantragt/)).toBeNull();
    expect(document.querySelector('[data-lfh="menue-zahl"]')).toBeNull();
  });
});

describe('AdminLayout — Sidebar', () => {
  it('Fuehrungskraft: Gruppen + Sektions-Einträge sichtbar, KEIN Benutzer-Eintrag', async () => {
    setup(fuehrungskraft);
    expect(await screen.findByText('Stammdaten')).toBeInTheDocument();
    // Die Übersicht steht als erster Eintrag vor den Gruppen (LLH-1820).
    expect(screen.getAllByRole('menuitem')[0]).toHaveTextContent('Übersicht');
    expect(screen.getByText('Einstellungen')).toBeInTheDocument();
    expect(screen.getByText('Karten')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Fahrzeuge' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Online-Quellen' })).toBeInTheDocument();
    // Benutzer nur für System-Admins.
    expect(screen.queryByRole('menuitem', { name: 'Benutzer' })).not.toBeInTheDocument();
    // Das Archiv gesperrter Einsätze ist dem System-Admin vorbehalten.
    expect(screen.queryByRole('menuitem', { name: 'Aufbewahrung' })).not.toBeInTheDocument();
    // Anmelde- und Admin-Spur ebenso (LFH-1097).
    expect(screen.queryByRole('menuitem', { name: 'Zugangsprotokoll' })).not.toBeInTheDocument();
  });

  it('Admin: Benutzer-Eintrag zusätzlich sichtbar', async () => {
    setup(admin);
    expect(await screen.findByRole('menuitem', { name: 'Benutzer' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Aufbewahrung' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Zugangsprotokoll' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Anzeige' })).toBeInTheDocument();
  });

  it('Nicht-Berechtigter: Redirect zu /einsaetze, keine Sidebar', async () => {
    setup(sonstiger);
    await waitFor(() => expect(screen.getByText('Einsätze')).toBeInTheDocument());
    expect(screen.queryByRole('menuitem', { name: 'Fahrzeuge' })).not.toBeInTheDocument();
  });

  it('aktive Sektion folgt der URL (/admin/karten/offline → „Offline-Karten" selektiert)', async () => {
    setup(fuehrungskraft, '/admin/karten/offline');
    await screen.findByText('PFAD:/admin/karten/offline');
    expect(screen.getByRole('menuitem', { name: 'Offline-Karten' })).toHaveClass(
      'ant-menu-item-selected',
    );
    expect(screen.getByRole('menuitem', { name: 'Fahrzeuge' })).not.toHaveClass(
      'ant-menu-item-selected',
    );
  });

  it('Klick auf einen Eintrag navigiert zur Sektions-Route', async () => {
    setup(fuehrungskraft);
    await screen.findByText('Stammdaten');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fahrzeuge' }));
    expect(await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge')).toBeInTheDocument();
  });

  it('Default- und Bestands-Redirects landen richtig', async () => {
    setup(fuehrungskraft, '/admin');
    // Seit LLH-1820 führt `/admin` immer auf die Übersicht.
    expect(await screen.findByText('PFAD:/admin/uebersicht')).toBeInTheDocument();
  });

  it('/stammdaten leitet auf die erste Stammdaten-Sektion', async () => {
    setup(fuehrungskraft, '/stammdaten');
    expect(await screen.findByText('PFAD:/admin/stammdaten/stichworte')).toBeInTheDocument();
  });

  it('/benutzer leitet auf /admin/benutzer', async () => {
    setup(admin, '/benutzer');
    expect(await screen.findByText('PFAD:/admin/benutzer')).toBeInTheDocument();
  });

  /**
   * Menü-Keys sind zweisegmentig, Detailrouten dreisegmentig — auf einer Detailseite muss der
   * Eintrag trotzdem markiert sein. Geprüft wird die Markierung UND ihre Eindeutigkeit (genau ein
   * selektierter Eintrag schlägt ein zu gieriges Präfix).
   */
  it.each([
    ['/admin/stammdaten/fahrzeuge/7', 'Fahrzeuge'],
    ['/admin/stammdaten/personal/5', 'Personal'],
  ])('Detailroute %s markiert weiterhin „%s"', async (pfad, eintrag) => {
    setup(fuehrungskraft, pfad);
    await screen.findByText(`PFAD:${pfad}`);
    expect(screen.getByRole('menuitem', { name: eintrag })).toHaveClass('ant-menu-item-selected');
    expect(document.querySelectorAll('.ant-menu-item-selected')).toHaveLength(1);
  });

  it('die Sektionsroute selbst bleibt markiert (Gegenaussage zum Präfix-Match)', async () => {
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    expect(screen.getByRole('menuitem', { name: 'Fahrzeuge' })).toHaveClass(
      'ant-menu-item-selected',
    );
    expect(document.querySelectorAll('.ant-menu-item-selected')).toHaveLength(1);
  });

  /**
   * `stammdaten/personal` ist echtes Präfix von `stammdaten/personal-status`. Heute genügt jeder
   * der beiden Riegel (Trenner `/`, längster Treffer) allein; der Test belegt also „mindestens
   * ein Riegel greift", nicht die Wahl des Tie-Breaks.
   */
  it('Präfix-gleiche Keys: Personal-Status markiert, Personal nicht', async () => {
    setup(fuehrungskraft, '/admin/stammdaten/personal-status');
    await screen.findByText('PFAD:/admin/stammdaten/personal-status');
    expect(screen.getByRole('menuitem', { name: 'Personal-Status' })).toHaveClass(
      'ant-menu-item-selected',
    );
    expect(screen.getByRole('menuitem', { name: 'Personal' })).not.toHaveClass(
      'ant-menu-item-selected',
    );
  });
});

describe('AdminLayout — unter lg (Handschirm)', () => {
  it('keine Seitenleiste: der Bereich steht zugeklappt über dem Inhalt und nennt die Sektion', async () => {
    setzeViewportBreite(390);
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    expect(document.querySelector('.ant-layout-sider')).toBeNull();
    const knopf = screen.getByRole('button', { name: /Verwaltung: Fahrzeuge/ });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menuitem', { name: 'Fahrzeuge' })).not.toBeInTheDocument();
  });

  it('auf der Übersicht nennt der Knopf sie auch (LLH-1820)', async () => {
    setzeViewportBreite(390);
    setup(fuehrungskraft);
    await screen.findByText(`PFAD:${defaultAdminPfad()}`);
    expect(screen.getByRole('button', { name: /Verwaltung: Übersicht/ })).toBeInTheDocument();
  });

  it('aufklappen, wählen → navigiert und klappt wieder zu', async () => {
    setzeViewportBreite(390);
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    await userEvent.click(screen.getByRole('button', { name: /Verwaltung: Fahrzeuge/ }));
    expect(screen.getByRole('button', { name: /Verwaltung: Fahrzeuge/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Offline-Karten' }));
    expect(await screen.findByText('PFAD:/admin/karten/offline')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Fahrzeuge' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Verwaltung: Offline-Karten/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('ab lg steht die Seitenleiste ohne Expander (Gegenaussage)', async () => {
    setzeViewportBreite(1024);
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    expect(document.querySelector('.ant-layout-sider')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Verwaltung/ })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Fahrzeuge' })).toBeInTheDocument();
  });
});

/**
 * Die Warnleiste der Datenträgerprüfung steht ÜBER dem Inhalt. Käme sie nach dem Seitentitel,
 * schöbe sie die Seite nach unten (LLH-1229); der Inhalt erscheint deshalb erst mit dem ersten
 * Befund. Den Sprung selbst misst `e2e/verwaltung-datentraeger-cls.spec.ts`.
 */
describe('AdminLayout — Inhalt wartet auf den Datenträger-Befund', () => {
  /** Hält die Antwort zurück, bis der Test sie freigibt. */
  function haltePruefung(antwort: () => Response) {
    let freigeben!: () => void;
    const tor = new Promise<void>((fertig) => {
      freigeben = fertig;
    });
    server.use(
      http.get('/api/system/storage', async () => {
        await tor;
        return antwort();
      }),
    );
    return freigeben;
  }

  const WARNUNG = {
    gesamt: 'unverschluesselt',
    warnung: true,
    extern_zugesichert: false,
    geprueft_um: '2026-10-09 12:00:00',
    orte: [{ art: 'datenbank', pfad: '/data', wert: 'unverschluesselt' }],
  };

  it.each([390, 1366])(
    'bei %i px: Navigation sofort, Inhalt erst zusammen mit der Warnleiste',
    async (breite) => {
      setzeViewportBreite(breite);
      const freigeben = haltePruefung(() => HttpResponse.json(WARNUNG));
      setup(admin, '/admin/stammdaten/fahrzeuge');
      expect(await screen.findByRole('navigation', { name: 'Verwaltung' })).toBeInTheDocument();
      // Die Seite hängt schon (sie lädt mit), steht aber nicht im Bild.
      expect(await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge')).not.toBeVisible();
      freigeben();
      expect(await screen.findByRole('status')).toHaveTextContent('Datenträger unverschlüsselt');
      expect(screen.getByText('PFAD:/admin/stammdaten/fahrzeuge')).toBeVisible();
    },
  );

  it('ein Fehler der Prüfung gibt den Inhalt ohne Warnleiste frei', async () => {
    const freigeben = haltePruefung(() => HttpResponse.json({ error: 'kaputt' }, { status: 500 }));
    setup(admin, '/admin/stammdaten/fahrzeuge');
    await screen.findByRole('navigation', { name: 'Verwaltung' });
    freigeben();
    await waitFor(() => expect(screen.getByText('PFAD:/admin/stammdaten/fahrzeuge')).toBeVisible());
    expect(document.querySelector('[data-lfh="datentraeger-warnung"]')).toBeNull();
  });

  it('wer die Prüfung nicht abfragt, wartet auch nicht auf sie', async () => {
    let abrufe = 0;
    server.use(
      http.get('/api/system/storage', () => {
        abrufe += 1;
        return new Promise<Response>(() => {});
      }),
    );
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    expect(await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge')).toBeVisible();
    expect(abrufe).toBe(0);
  });
});

/**
 * Seitenleiste ab lg (LFH-980): das Menü klebt, scrollt in sich und trägt zur Seitenhöhe nicht mehr
 * bei als die Verwaltung. Die Geometrie misst `e2e/verwaltungstabellen-schmal.spec.ts`.
 */
describe('AdminLayout — klebende Seitenleiste', () => {
  it('Stil: klebt unter dem Kopf, höchstens die Resthöhe, eigener Bildlauf; Verwaltung mindestens so hoch', () => {
    const { verwaltung, menue } = seitenleistenStil(76);
    const rest = 'calc(100dvh - 76px - var(--lfh-seiten-polsterung))';
    // Unter dem klebenden Kopf, nicht an der Fensterkante (LFH-952).
    expect(menue).toEqual({
      position: 'sticky',
      top: 'var(--lfh-kopf-oben, 0px)',
      maxHeight: rest,
      overflowY: 'auto',
    });
    expect(verwaltung).toEqual({ minHeight: rest });
  });

  it('ab lg trägt das Menü der Seitenleiste den Stil', async () => {
    setzeViewportBreite(1024);
    setup(fuehrungskraft, '/admin/stammdaten/fahrzeuge');
    await screen.findByText('PFAD:/admin/stammdaten/fahrzeuge');
    const menue = screen.getByRole('navigation', { name: 'Verwaltung' });
    expect(menue).toHaveStyle({ position: 'sticky', overflowY: 'auto' });
    expect(menue.closest('.ant-layout-sider')).not.toBeNull();
  });

  /** Rahmen per Attrappe: jsdom rechnet kein Layout. */
  function attrappe(oben: number, unten: number): HTMLElement {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({ top: oben, bottom: unten }) as DOMRect;
    return el;
  }

  it('bringIntoView: ein Eintrag unter dem Rand wird bis an den Rand gerollt, nicht weiter', () => {
    const rahmen = attrappe(100, 500);
    rahmen.scrollTop = 0;
    bringIntoView(rahmen, attrappe(600, 664));
    expect(rahmen.scrollTop).toBe(164);
  });

  it('bringIntoView: ein Eintrag über dem Rand wird nach oben geholt', () => {
    const rahmen = attrappe(100, 500);
    rahmen.scrollTop = 300;
    bringIntoView(rahmen, attrappe(40, 104));
    expect(rahmen.scrollTop).toBe(240);
  });

  it('bringIntoView: ein sichtbarer Eintrag bleibt, wo er ist', () => {
    const rahmen = attrappe(100, 500);
    rahmen.scrollTop = 50;
    bringIntoView(rahmen, attrappe(200, 264));
    expect(rahmen.scrollTop).toBe(50);
  });
});
