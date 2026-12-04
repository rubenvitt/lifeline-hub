import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import { screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import type { RueckmeldungAnzeige } from '../meldebildRaster';
import {
  EinheitZelle,
  FahrzeugChips,
  KraefteZelle,
  LageZelle,
  RueckmeldungKurz,
  rueckmeldungText,
  type EinheitenSpaltenKontext,
} from './einheitenSpalten';
import { testZeile } from './testZeile';

const JETZT = dayjs.utc('2026-11-30T19:00:00Z');
const S3 = {
  status_id: 3,
  label: '3 – Auf Anfahrt',
  kategorie: 'gebunden',
  fms_anker: 3,
  sortier: 3,
} as const;
const S4 = {
  status_id: 4,
  label: '4 – Am Einsatzort',
  kategorie: 'gebunden',
  fms_anker: 4,
  sortier: 4,
} as const;

const fahrzeug = (id: number, code: string, ton: 'normal' | 'alarm' = 'normal') =>
  testZeile({
    key: `ef-${id}`,
    art: 'fahrzeug',
    bezeichnung: `Rotkreuz Musterstadt 83-${id}`,
    status: { ton, wort: 'Am Einsatzort', code },
  });

const einheit = testZeile({
  key: 'eh-1',
  art: 'einheit',
  einheitId: 1,
  bezeichnung: 'Rettungsstaffel',
  einheitStatus: {
    quelle: 'gemischt',
    verteilung: [
      { anzahl: 1, status: S4 },
      { anzahl: 1, status: S3 },
    ],
  },
  staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 3, gesamt: 4 },
  children: [fahrzeug(1, 'S4'), fahrzeug(2, 'S3')],
});

const ctx = (teil: Partial<EinheitenSpaltenKontext> = {}): EinheitenSpaltenKontext => ({
  einsatzId: 1,
  auftraege: 'daten',
  rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
  hinweise: new Map(),
  jetzt: JETZT,
  sprungGesperrt: () => false,
  personalBekannt: true,
  ...teil,
});

describe('Spalte Einheit', () => {
  const imAbschnitt = {
    key: 'eh-1',
    tiefe: 0,
    zeile: { ...einheit, zusatz: 'Staffel', abschnitt: 'EA Nord' },
  };

  it('der Abschnitt im Nebentext führt auf seinen Abschnitt (LLH-2275)', () => {
    renderMitProviders(
      <EinheitZelle zeile={imAbschnitt} ctx={ctx({ abschnittVon: () => 5 })} onOeffne={() => {}} />,
    );
    expect(screen.getByRole('link', { name: 'EA Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=5',
    );
    expect(document.querySelector('[data-lfh="kraeftebaum-nebentext"]')).toHaveTextContent(
      'Staffel · EA Nord',
    );
  });

  it('ohne Recht auf Einsatzabschnitte steht der Abschnitt als Text', () => {
    renderMitProviders(
      <EinheitZelle
        zeile={imAbschnitt}
        ctx={ctx({
          abschnittVon: () => 5,
          sprungGesperrt: (m) => m === 'einsatzabschnitte',
        })}
      />,
    );
    expect(screen.getByText('Staffel · EA Nord')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'EA Nord' })).toBeNull();
  });
});

describe('Spalte Lage', () => {
  it('gemischt: Lagewort mit Zusatz, nie „gemischt“; ohne Auftrag „kein Auftrag“', () => {
    renderMitProviders(<LageZelle zeile={einheit} ctx={ctx()} />);
    const zelle = document.querySelector('[data-lfh="einheit-lage"]')!;
    expect(zelle).toHaveTextContent('Am Einsatzort, 1 Fz auf Anfahrt');
    expect(zelle).toHaveTextContent('kein Auftrag');
    expect(zelle).not.toHaveTextContent('gemischt');
  });

  it('Aufträge gesperrt: der Grund statt „kein Auftrag“', () => {
    renderMitProviders(<LageZelle zeile={einheit} ctx={ctx({ auftraege: 'gesperrt' })} />);
    expect(screen.getByText('Modul Aufträge gesperrt')).toBeInTheDocument();
    expect(screen.queryByText('kein Auftrag')).toBeNull();
  });

  it('der erste Hinweis in seiner Rolle, weitere als Zahl', () => {
    renderMitProviders(
      <LageZelle
        zeile={einheit}
        ctx={ctx({
          hinweise: new Map([
            [
              'eh-1',
              [
                {
                  art: 'ausfall_fahrzeug',
                  rolle: 'alarm',
                  text: 'KTW 85-2 nicht einsatzbereit',
                  mittelKey: 'ef-2',
                },
                {
                  art: 'rueckmeldung_keine',
                  rolle: 'alarm',
                  text: 'Keine Rückmeldung',
                  mittelKey: null,
                },
              ],
            ],
          ]),
        })}
      />,
    );
    const h = document.querySelector('[data-lfh="einheit-hinweis"]')!;
    expect(h).toHaveTextContent('KTW 85-2 nicht einsatzbereit');
    expect(h).toHaveAttribute('data-ton', 'alarm');
    expect(h.parentElement).toHaveTextContent('+1');
  });
});

describe('Spalte Fahrzeuge', () => {
  it('Chip mit Kurzform und Code, voller Name im Titel', () => {
    renderMitProviders(<FahrzeugChips zeile={einheit} />);
    const chips = document.querySelectorAll('[data-lfh="einheit-fahrzeuge"] [data-lfh="status"]');
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent('S4');
    expect(chips[0]).toHaveTextContent('83-1');
    expect(chips[0].getAttribute('title')).toBe('Rotkreuz Musterstadt 83-1: Am Einsatzort');
  });
});

describe('Spalte Kräfte', () => {
  it('Summe und Schreibweise; Personal unbekannt „—“', () => {
    const { rerender } = renderMitProviders(<KraefteZelle zeile={einheit} personalBekannt />);
    expect(document.querySelector('[data-lfh="einheit-kraefte"]')).toHaveTextContent('40/1/3//4');
    rerender(<KraefteZelle zeile={einheit} personalBekannt={false} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('Spalte Rückmeldung', () => {
  const r = (teil: Partial<RueckmeldungAnzeige>): RueckmeldungAnzeige => ({
    zustand: 'aktuell',
    letzte: null,
    seitMin: null,
    ...teil,
  });

  it('Text: Abstand, überfällig mit Dauer, nie', () => {
    const letzte = {
      bezug_id: 1,
      ereigniszeit: '2026-11-30T18:48:00Z',
      faellig_at: '2026-11-30T19:48:00Z',
      inhalt: '',
      lfd_nr: 3,
      meldeweg: 'funk',
      meldung_id: 3,
    } as RueckmeldungAnzeige['letzte'];
    expect(rueckmeldungText(r({ letzte }), JETZT)).toBe('vor 12 min');
    expect(rueckmeldungText(r({ zustand: 'ueberfaellig', seitMin: 40 }), JETZT)).toBe(
      'überfällig 40 min',
    );
    expect(rueckmeldungText(r({ zustand: 'keine' }), JETZT)).toBe('Keine Rückmeldung');
  });

  it('Problem in Alarmrolle; gesperrt „—“, laden „…“', () => {
    const { rerender } = renderMitProviders(
      <RueckmeldungKurz
        zeile={einheit}
        ctx={ctx({
          rueckmeldung: {
            zustand: 'daten',
            jeZeile: new Map([['eh-1', r({ zustand: 'ueberfaellig', seitMin: 40 })]]),
          },
        })}
      />,
    );
    expect(document.querySelector('[data-lfh="einheit-rueckmeldung"]')).toHaveAttribute(
      'data-zustand',
      'ueberfaellig',
    );
    rerender(
      <RueckmeldungKurz
        zeile={einheit}
        ctx={ctx({ rueckmeldung: { zustand: 'gesperrt', jeZeile: new Map() } })}
      />,
    );
    expect(screen.getByText('—')).toBeInTheDocument();
    rerender(
      <RueckmeldungKurz
        zeile={einheit}
        ctx={ctx({ rueckmeldung: { zustand: 'laden', jeZeile: new Map() } })}
      />,
    );
    expect(screen.getByText('…')).toBeInTheDocument();
  });

  it('mit Ausweg ist ein Problem ein Knopf, der die Erfassung öffnet (LLH-2274)', () => {
    const aufgerufen: string[] = [];
    const mitAusweg = ctx({
      rueckmeldung: {
        zustand: 'daten',
        jeZeile: new Map([['eh-1', r({ zustand: 'keine' })]]),
      },
      onRueckmeldung: (z) => aufgerufen.push(z.key),
    });
    const { rerender } = renderMitProviders(<RueckmeldungKurz zeile={einheit} ctx={mitAusweg} />);
    const knopf = screen.getByRole('button', {
      name: `Keine Rückmeldung, Rückmeldung ${einheit.bezeichnung} erfassen`,
    });
    knopf.click();
    expect(aufgerufen).toEqual(['eh-1']);
    // In der Frist ist es kein Hinweis: Text, kein Knopf.
    const letzte = {
      ereigniszeit: JETZT.subtract(12, 'minute').toISOString(),
      faellig_at: JETZT.add(48, 'minute').toISOString(),
      lfd_nr: 3,
      meldeweg: 'funk',
      meldung_id: 3,
    } as RueckmeldungAnzeige['letzte'];
    rerender(
      <RueckmeldungKurz
        zeile={einheit}
        ctx={{
          ...mitAusweg,
          rueckmeldung: { zustand: 'daten', jeZeile: new Map([['eh-1', r({ letzte })]]) },
        }}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    // Ohne Ausweg (kein Recht) bleibt das Problem Text.
    rerender(
      <RueckmeldungKurz zeile={einheit} ctx={{ ...mitAusweg, onRueckmeldung: undefined }} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Keine Rückmeldung')).toBeInTheDocument();
  });
});
