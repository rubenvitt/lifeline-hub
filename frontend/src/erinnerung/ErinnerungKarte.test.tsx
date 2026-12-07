import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import ErinnerungKarte from './ErinnerungKarte';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { mitProzessZone } from '../test/prozessZone';
import type { Erinnerung } from '../api/types';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import { ERINNERUNG_FAELLIG } from './erinnerungZustand';
import { farbenHell } from '../theme/tokens';

function erinnerung(over: Partial<Erinnerung>): Erinnerung {
  return {
    id: 1,
    einsatz_id: 7,
    titel: 'Nachfassen',
    beschreibung: null,
    faellig_at: '2026-06-11 10:00:00',
    intervall_minuten: null,
    empfaenger_funktion: null,
    bezug_typ: null,
    bezug_id: null,
    quelle: 'manuell',
    status: 'offen',
    erledigt_at: null,
    erstellt_von_id: 1,
    erstellt_at: '2026-06-11 09:00:00',
    ist_faellig: false,
    quittiert_at: null,
    quittiert_von_id: null,
    vollzug_status: 'offen',
    vollzogen_at: null,
    vollzogen_von_id: null,
    ...over,
  };
}

function renderKarte(ui: React.ReactElement, einsatzId = 7) {
  return render(
    <MemoryRouter initialEntries={[`/einsaetze/${einsatzId}/erinnerungen`]}>
      <Routes>
        <Route path="/einsaetze/:id/erinnerungen" element={ui} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ErinnerungKarte — Bezug-Deeplink (F36/LFH-257)', () => {
  // Der Text nennt die laufende Nummer, der Link selektiert über die DB-id (LFH-1146).
  it('verlinkt einen Auftrags-Bezug mit ?auftrag=<id>-Selektion', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ bezug_typ: 'auftrag', bezug_id: 42, bezug_lfd_nr: 3 })}
      />,
    );
    const link = screen.getByRole('link', { name: '› Auftrag #3' });
    expect(link).toHaveAttribute('href', '/einsaetze/7/auftraege?auftrag=42');
  });

  it('verlinkt einen Meldungs-Bezug mit ?meldung=<id>-Selektion', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ bezug_typ: 'meldung', bezug_id: 5, bezug_lfd_nr: 2 })}
      />,
    );
    const link = screen.getByRole('link', { name: '› Meldung #2' });
    expect(link).toHaveAttribute('href', '/einsaetze/7/meldungen?meldung=5');
  });

  it('verlinkt einen ETB-Bezug mit ?eintrag=<id>-Selektion', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ bezug_typ: 'etb', bezug_id: 9, bezug_lfd_nr: 4 })}
      />,
    );
    const link = screen.getByRole('link', { name: '› ETB-Eintrag #4' });
    expect(link).toHaveAttribute('href', '/einsaetze/7/etb?eintrag=9');
  });

  it('nennt ohne laufende Nummer keine Datenbank-ID (LFH-1146)', () => {
    renderKarte(
      <ErinnerungKarte erinnerung={erinnerung({ bezug_typ: 'abloesung', bezug_id: 11 })} />,
    );
    const link = screen.getByRole('link', { name: '› Ablösung' });
    expect(link).toHaveAttribute('href', '/einsaetze/7/abloesung?ansicht=laufend');
    expect(screen.queryByText(/#11/)).toBeNull();
  });

  it('rendert unbekannte Bezugstypen als Tag ohne Link', () => {
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({ bezug_typ: 'person', bezug_id: 3 })} />);
    expect(screen.getByText('› person')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('rendert ohne Bezug keinen Deeplink', () => {
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({})} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('ErinnerungKarte — Empfänger (LFH-549)', () => {
  it('zeigt Katalogwert mit aufgelöster Besetzung', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({
          empfaenger_funktion_code: 's2',
          empfaenger_anzeige: 'S2 Lage',
          aktuelle_besetzung: { zustand: 'extern', name: 'Müller' },
        })}
      />,
    );
    expect(screen.getByText('für: S2 Lage · Müller')).toBeInTheDocument();
  });

  it('zeigt ohne Auflösung nur den Empfänger, keinen Platzhalter', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ empfaenger_funktion: 'S2', empfaenger_anzeige: 'S2' })}
      />,
    );
    expect(screen.getByText('für: S2')).toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
  });
});

/** LFH-692 (Spec `zeiteingabe`): die Karte zeigt die Fälligkeit wie das Formular. */
describe('ErinnerungKarte — Fälligkeit in der Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');

  it('fällig 10:00 UTC steht als Berliner Zeit da', () => {
    const berlin = { zeitzone: 'Europe/Berlin' };
    render(
      <AnzeigeKonventionenProvider konventionen={berlin}>
        <MemoryRouter initialEntries={['/einsaetze/7/erinnerungen']}>
          <Routes>
            <Route
              path="/einsaetze/:id/erinnerungen"
              element={<ErinnerungKarte erinnerung={erinnerung({})} />}
            />
          </Routes>
        </MemoryRouter>
      </AnzeigeKonventionenProvider>,
    );
    const erwartet = zeitpunkt('2026-06-11 10:00:00', berlin);
    expect(erwartet).not.toBe(zeitpunkt('2026-06-11 10:00:00', DEFAULT_KONVENTIONEN));
    expect(screen.getByText(`fällig: ${erwartet}`, { exact: false })).toBeInTheDocument();
  });
});

describe('ErinnerungKarte — Deeplink-Hervorhebung (LLH-1429)', () => {
  const karte = () => document.querySelector('[data-erinnerung-id="1"]');

  it('trägt die Hervorhebung nur, wenn sie angesprungen ist', () => {
    const { unmount } = renderKarte(<ErinnerungKarte erinnerung={erinnerung({})} />);
    expect(karte()).not.toBeNull();
    expect(karte()).not.toHaveAttribute('data-hervorgehoben');
    unmount();
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({})} hervorgehoben />);
    expect(karte()).toHaveAttribute('data-hervorgehoben', 'true');
  });

  it('eine fällige trägt angesprungen die Markierung wie jede Karte, keinen Alarm (LLH-1911)', () => {
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({ ist_faellig: true })} hervorgehoben />);
    expect(karte()).toHaveAttribute('data-hervorgehoben', 'true');
    expect(karte()).not.toHaveAttribute('data-alarm');
  });
});

/**
 * LLH-1911 (`frontend/AGENTS.md`, „Linker Kartenrand“): eine fällige Erinnerung ist ein Wecker,
 * keine Frist — im Modul dasselbe Wort und dieselbe Rolle wie im Überblick, ohne Kante und Fläche.
 */
describe('ErinnerungKarte — fällig in Achtung wie im Überblick (LLH-1911)', () => {
  const karte = () => document.querySelector('[data-erinnerung-id="1"]');

  it('trägt „fällig“ in der Rolle aus ERINNERUNG_FAELLIG, ohne Alarmkante', () => {
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({ ist_faellig: true })} />);
    const chip = document.querySelector(
      `[data-lfh="status"][data-ton="${ERINNERUNG_FAELLIG.ton}"]`,
    );
    expect(chip).toHaveTextContent(ERINNERUNG_FAELLIG.wort);
    expect(karte()).not.toHaveAttribute('data-alarm');
    expect(document.querySelector('[data-ton="alarm"]')).toBeNull();
  });

  it('färbt die Fälligkeitszeile in achtungText, nicht in Alarmrot', () => {
    renderKarte(<ErinnerungKarte erinnerung={erinnerung({ ist_faellig: true })} />);
    const zeile = screen.getByText(/fällig: /);
    expect(zeile).toHaveStyle({ color: farbenHell.achtungText });
    expect(zeile).not.toHaveClass('ant-typography-danger');
  });

  it('eine noch nicht fällige trägt weder Chip noch Achtungsfarbe', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ ist_faellig: false, faellig_at: '2099-01-01 10:00:00' })}
      />,
    );
    expect(document.querySelector('[data-lfh="status"][data-ton="achtung"]')).toBeNull();
    expect(screen.getByText(/fällig: /)).not.toHaveStyle({ color: farbenHell.achtungText });
  });
});

describe('ErinnerungKarte — fällig mit der Seitenuhr (LLH-2491)', () => {
  it('schlägt auf „fällig“ um, wenn die Zeit verstrichen ist, auch ohne neues Flag vom Server', () => {
    // Ein Stand von der Platte ohne Netz: beim Abruf war sie noch nicht fällig.
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ ist_faellig: false, faellig_at: '2026-06-11 10:00:00' })}
      />,
    );
    const chip = document.querySelector(
      `[data-lfh="status"][data-ton="${ERINNERUNG_FAELLIG.ton}"]`,
    );
    expect(chip).toHaveTextContent(ERINNERUNG_FAELLIG.wort);
    expect(screen.getByText(/fällig: /)).toHaveStyle({ color: farbenHell.achtungText });
  });

  it('eine abgeschlossene bleibt ohne Chip, auch wenn ihre Zeit verstrichen ist', () => {
    renderKarte(
      <ErinnerungKarte
        erinnerung={erinnerung({ ist_faellig: false, status: 'erledigt' })}
        ansicht="abgeschlossen"
      />,
    );
    expect(document.querySelector('[data-lfh="status"][data-ton="achtung"]')).toBeNull();
  });
});
