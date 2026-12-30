import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { EinsatzRahmenProvider } from './EinsatzRahmenKontext';
import { modulAusPfad } from './modulRegistry';
import { NeuerRahmenContext, type NeuerRahmen } from './neuerRahmen';
import ModulWechselGerippe, { ModulGerippeSeite } from './ModulWechselGerippe';

/**
 * LLH-1838 (Spec `seiten-zustaende`, „Modulwechsel zeigt sofort Kopf und Gerippe“ und „Gerippe nur
 * beim Wechsel des Moduls“). Der Zwischenstand liegt in jsdom innerhalb eines `act`: das Gerippe
 * wird eingehängt und gleich wieder abgelöst. Deshalb zeichnet ein MutationObserver jedes
 * eingehängte Gerippe auf, statt den DOM danach abzufragen.
 */

let beobachter: MutationObserver | null = null;
afterEach(() => {
  beobachter?.disconnect();
  beobachter = null;
});

/** Zählt, wie oft ein Gerippe in `wurzel` eingehängt wurde, samt der Überschrift darin. */
function gerippeProtokoll(wurzel: HTMLElement) {
  const eingehaengt: string[] = [];
  beobachter = new MutationObserver((eintraege) => {
    for (const eintrag of eintraege) {
      eintrag.addedNodes.forEach((knoten) => {
        if (!(knoten instanceof HTMLElement)) return;
        const gerippe = knoten.matches('[data-testid="modul-gerippe"]')
          ? knoten
          : knoten.querySelector('[data-testid="modul-gerippe"]');
        if (gerippe) eingehaengt.push(gerippe.querySelector('h1')?.textContent ?? '');
      });
    }
  });
  beobachter.observe(wurzel, { childList: true, subtree: true });
  return eingehaengt;
}

function Rahmen() {
  const { pathname } = useLocation();
  return (
    <>
      <nav>
        <Link to="/einsaetze/7/ueberblick">zum Überblick</Link>
        <Link to="/einsaetze/7/einheiten">zu Einheiten</Link>
        <Link to="/einsaetze/7/einheiten/3">zur Einheit</Link>
        <Link to="/einsaetze/7/einheiten?filter=frei">Einheiten gefiltert</Link>
        <Link to="/einsaetze/7/kraefteuebersicht">zur Tafel</Link>
      </nav>
      <ModulWechselGerippe modul={modulAusPfad(pathname)}>
        <Outlet />
      </ModulWechselGerippe>
    </>
  );
}

function mitRahmen(route: string, neuerRahmen: NeuerRahmen | null = null) {
  return renderMitProviders(
    <NeuerRahmenContext value={neuerRahmen}>
      <Routes>
        <Route path="/einsaetze/:id" element={<Rahmen />}>
          <Route path="ueberblick" element={<div>Überblick-Inhalt</div>} />
          <Route path="einheiten" element={<div>Einheiten-Liste</div>} />
          <Route path="einheiten/:einheitId" element={<div>Einheit-Seite</div>} />
          <Route path="kraefteuebersicht" element={<div>Tafel</div>} />
        </Route>
      </Routes>
    </NeuerRahmenContext>,
    { route },
  );
}

describe('ModulWechselGerippe', () => {
  it('zeigt beim Wechsel in ein anderes Modul erst Kopf und Gerippe, dann die Seite', async () => {
    const { container } = mitRahmen('/einsaetze/7/ueberblick');
    expect(await screen.findByText('Überblick-Inhalt')).toBeInTheDocument();
    const protokoll = gerippeProtokoll(container);

    await userEvent.click(screen.getByRole('link', { name: 'zu Einheiten' }));

    expect(await screen.findByText('Einheiten-Liste')).toBeInTheDocument();
    expect(protokoll).toEqual(['Einheiten']);
    expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument();
    expect(screen.queryByText('Überblick-Inhalt')).not.toBeInTheDocument();
  });

  it('zeigt beim ersten Aufruf kein Gerippe vorab', async () => {
    const protokoll: string[] = [];
    const wurzel = document.body;
    beobachter = new MutationObserver((eintraege) => {
      for (const eintrag of eintraege) {
        eintrag.addedNodes.forEach((knoten) => {
          if (
            knoten instanceof HTMLElement &&
            (knoten.matches('[data-testid="modul-gerippe"]') ||
              knoten.querySelector('[data-testid="modul-gerippe"]'))
          )
            protokoll.push('gerippe');
        });
      }
    });
    beobachter.observe(wurzel, { childList: true, subtree: true });

    mitRahmen('/einsaetze/7/einheiten');

    expect(await screen.findByText('Einheiten-Liste')).toBeInTheDocument();
    expect(protokoll).toEqual([]);
  });

  it('zeigt bei einem Wechsel im selben Modul kein Gerippe', async () => {
    const { container } = mitRahmen('/einsaetze/7/einheiten');
    expect(await screen.findByText('Einheiten-Liste')).toBeInTheDocument();
    const protokoll = gerippeProtokoll(container);

    await userEvent.click(screen.getByRole('link', { name: 'zur Einheit' }));
    expect(await screen.findByText('Einheit-Seite')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Einheiten gefiltert' }));
    expect(await screen.findByText('Einheiten-Liste')).toBeInTheDocument();

    expect(protokoll).toEqual([]);
  });
});

describe('ModulWechselGerippe im neuen Rahmen', () => {
  const neuerRahmen: NeuerRahmen = {
    gerippe: ({ pathname }) =>
      pathname.endsWith('/kraefteuebersicht') ? (
        <div data-testid="modul-gerippe">
          <h1>Neu</h1>
        </div>
      ) : null,
    handy: null,
  };

  it('zeigt vor einer neuen Seite ihr eigenes Gerippe, vor einer alten das alte', async () => {
    const { container } = mitRahmen('/einsaetze/7/ueberblick', neuerRahmen);
    const protokoll = gerippeProtokoll(container);
    await userEvent.click(await screen.findByRole('link', { name: 'zur Tafel' }));
    expect(await screen.findByText('Tafel')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'zum Überblick' }));
    expect(await screen.findByText('Überblick-Inhalt')).toBeInTheDocument();
    expect(protokoll).toEqual(['Neu', 'Überblick']);
  });

  it('führt Tafel und Einheit als eine Seite', async () => {
    const { container } = mitRahmen('/einsaetze/7/kraefteuebersicht', neuerRahmen);
    const protokoll = gerippeProtokoll(container);
    await userEvent.click(await screen.findByRole('link', { name: 'zur Einheit' }));
    expect(await screen.findByText('Einheit-Seite')).toBeInTheDocument();
    expect(protokoll).toEqual([]);
  });
});

describe('ModulGerippeSeite', () => {
  it('trägt den Modulnamen als h1 und ein verzögertes Gerippe', () => {
    const { container } = renderMitProviders(<ModulGerippeSeite modulKey="fahrzeuge" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Fahrzeuge' })).toBeInTheDocument();
    expect(container.querySelector('.lfh-skelett--verzoegert')).not.toBeNull();
    expect(screen.queryByText(/wird geladen…/)).not.toBeInTheDocument();
  });

  it('trägt im Einsatzrahmen denselben Ortspfad wie die Modulseiten, damit der Titel nicht springt', () => {
    renderMitProviders(
      <EinsatzRahmenProvider
        value={{ id: 5, bezeichnung: 'Starkregen Musterstadt', status: 'aktiv' } as EinsatzAnzeige}
      >
        <ModulGerippeSeite modulKey="personal" />
      </EinsatzRahmenProvider>,
    );

    expect(screen.getByRole('link', { name: 'Einsätze' })).toHaveAttribute('href', '/einsaetze');
    expect(screen.getByText('Starkregen Musterstadt')).toBeInTheDocument();
  });
});
