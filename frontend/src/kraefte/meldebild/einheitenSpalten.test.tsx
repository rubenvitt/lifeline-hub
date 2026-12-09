import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import { screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import type { RueckmeldungAnzeige } from '../meldebildRaster';
import { RueckmeldungKurz, rueckmeldungText, type RueckmeldungKontext } from './einheitenSpalten';
import { testZeile } from './testZeile';

const JETZT = dayjs.utc('2026-11-30T19:00:00Z');

const einheit = testZeile({
  key: 'eh-1',
  art: 'einheit',
  einheitId: 1,
  bezeichnung: 'Rettungsstaffel',
});

const ctx = (teil: Partial<RueckmeldungKontext> = {}): RueckmeldungKontext => ({
  rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
  jetzt: JETZT,
  ...teil,
});

describe('RueckmeldungKurz', () => {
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
