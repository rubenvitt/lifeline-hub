import { QueryClient } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { freigabenFixture } from '../../test/fixtures';
import { Modulblatt } from './Modulblatt';
import { buildBereiche } from './navigation';

const onNavigate = vi.fn();
const onSchliessen = vi.fn();
const onHelferAlarm = vi.fn();
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

function renderBlatt(mehr: Partial<Parameters<typeof Modulblatt>[0]> = {}) {
  const bereiche = buildBereiche({
    einsatzId: 7,
    benutzerId: 1,
    freigaben: freigabenFixture({
      tiere: { zugriff: false },
      schaeden: { sichtbar: false, zugriff: false },
    }),
    zaehler: { auftraege: { wert: 120, beschreibung: '120 offen' } },
    vorrat: null,
  });
  return render(
    <Modulblatt
      knopf={{ current: null }}
      licht="tag"
      hand="maus"
      bereiche={bereiche}
      form="alle"
      start="fuehrung"
      modul="etb"
      einrichtung="/einsaetze/7/einstellungen/allgemein"
      onHelferAlarm={onHelferAlarm}
      onNavigate={onNavigate}
      onSchliessen={onSchliessen}
      {...mehr}
    />,
  );
}
const bereich = (name: string) => screen.getByRole('region', { name });
const bereiche = () => screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));

describe('Modulblatt', () => {
  it('am Rechner stehen alle fünf Bereiche, die Beschreibung nur am eigenen Modul', async () => {
    renderBlatt();
    expect(bereiche()).toEqual(['Führung', 'Kräfte', 'Betroffene', 'Lage', 'Kommunikation']);
    const etb = within(bereich('Führung')).getByRole('link', { name: /^ETB/ });
    expect(etb).toHaveAttribute('aria-current', 'page');
    expect(etb).toHaveTextContent('Einsatztagebuch');
    expect(document.querySelectorAll('.ll-punkt-neben')).toHaveLength(2);
    await userEvent.click(within(bereich('Kräfte')).getByRole('link', { name: 'Material' }));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/material', 'material');
  });

  it('bricht die Reihe der Bereiche um, steht der eigene trotzdem im Blick', () => {
    // Chromium gibt ein Promise zurück; als Rückgabe des Effekts risse es die Seite ab.
    const scroll = vi.fn(() => Promise.resolve());
    Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView'];
    const { unmount } = renderBlatt({ start: 'kommunikation' });
    expect(scroll.mock.contexts).toEqual([bereich('Kommunikation')]);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(unmount).not.toThrow();
  });

  it('gesperrte Module nennen den Grund, ausgeblendete fehlen, die Zahl steht ganz da', () => {
    renderBlatt();
    const tiere = within(bereich('Betroffene')).getByRole('link', { name: /Tiere/ });
    expect(tiere).toHaveTextContent('Keine Berechtigung');
    expect(tiere).toHaveAttribute('aria-disabled', 'true');
    expect(tiere).not.toHaveAttribute('href');
    expect(screen.queryByText('Schäden')).toBeNull();
    expect(within(bereich('Führung')).getByRole('link', { name: /Aufträge/ })).toHaveTextContent(
      '120',
    );
  });

  it('ohne Netz sagt ein Satz, was gestrichelt heißt, aber nur, wenn etwas fehlt', () => {
    const SATZ = 'Ohne Netz: Gestrichelte Module sind nicht geladen.';
    const { unmount } = renderBlatt();
    expect(screen.queryByText(SATZ)).toBeNull();
    unmount();
    const vorrat = new QueryClient();
    vorrat.setQueryData(einsatzKeys.auftraege(7), []);
    renderBlatt({
      bereiche: buildBereiche({
        einsatzId: 7,
        benutzerId: 1,
        freigaben: freigabenFixture(),
        zaehler: {},
        vorrat,
      }),
    });
    expect(screen.getByText(SATZ)).toBeInTheDocument();
    const link = (name: RegExp) => screen.getByRole('link', { name });
    expect(link(/^Material/)).toHaveAttribute('data-nicht-geladen');
    expect(link(/^Material/)).toHaveTextContent('nicht geladen');
    expect(link(/^Aufträge/)).not.toHaveAttribute('data-nicht-geladen');
  });

  it('Einrichtung steht bei Führung, „Helfer alarmieren“ bei Kräfte und nur mit Recht', async () => {
    renderBlatt();
    await userEvent.click(
      within(bereich('Führung')).getByRole('link', { name: 'Zugang und Einrichtung' }),
    );
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/einstellungen/allgemein');
    await userEvent.click(
      within(bereich('Kräfte')).getByRole('button', { name: 'Helfer alarmieren' }),
    );
    expect(onHelferAlarm).toHaveBeenCalledOnce();
  });

  it('ohne das Recht fehlt „Helfer alarmieren“', () => {
    renderBlatt({ onHelferAlarm: undefined });
    expect(screen.queryByRole('button', { name: 'Helfer alarmieren' })).toBeNull();
  });

  it('am Handy steht der eigene Bereich, „Alle Bereiche“ zeigt den Rest', async () => {
    renderBlatt({ form: 'einer', start: 'kraefte', hand: 'hand', children: <span>Suche</span> });
    expect(bereiche()).toEqual(['Kräfte']);
    expect(screen.getByText('Suche')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Alle Bereiche' }));
    expect(bereiche()).toHaveLength(5);
  });

  it('am Handy mit Handschuh: fünf Bereiche zur Wahl, darunter die Module des gewählten', async () => {
    renderBlatt({ form: 'wahl', start: 'lage', hand: 'handschuh' });
    const wahl = screen.getByRole('group', { name: 'Bereich wählen' });
    expect(within(wahl).getAllByRole('button')).toHaveLength(5);
    expect(bereiche()).toEqual(['Lage']);
    await userEvent.click(within(wahl).getByRole('button', { name: 'Kräfte' }));
    expect(bereiche()).toEqual(['Kräfte']);
  });

  it('am Handy mit Handschuh steht der Überblick zuoberst, ein Griff genügt', async () => {
    renderBlatt({ form: 'wahl', start: 'lage', hand: 'handschuh' });
    const link = screen.getByRole('link', { name: 'Überblick' });
    const wahl = screen.getByRole('group', { name: 'Bereich wählen' });
    expect(link.compareDocumentPosition(wahl)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Er steht einmal da, auch unter seinem Bereich nicht noch einmal.
    await userEvent.click(within(wahl).getByRole('button', { name: 'Führung' }));
    await userEvent.click(screen.getByRole('link', { name: 'Überblick' }));
    expect(onNavigate).toHaveBeenCalledWith('/einsaetze/7/ueberblick', 'ueberblick');
  });

  it('Esc schließt', async () => {
    renderBlatt();
    await userEvent.keyboard('{Escape}');
    expect(onSchliessen).toHaveBeenCalledOnce();
  });
});
