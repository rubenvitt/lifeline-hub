import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { erledigt, IN_ARBEIT, meldung, SOFORT } from './meldungFixture';
import { MeldungVerlauf } from './MeldungVerlauf';

const zeit = (utc: string) => utc.slice(11, 16);
const zeilen = () => screen.getAllByRole('listitem').map((z) => z.textContent);

describe('MeldungVerlauf', () => {
  it('nennt von einer neuen nur den Eingang', () => {
    render(<MeldungVerlauf meldung={meldung(1)} bearbeiter={null} zeit={zeit} />);
    expect(zeilen()).toEqual(['10:01 Eingegangen über Funk']);
  });

  it.each([
    ['telefon', 'Eingegangen über Telefon'],
    ['persoenlich', 'Eingegangen, persönlich'],
    ['sonstige', 'Eingegangen'],
  ] as const)('sagt den Weg %s als Satz', (meldeweg, text) => {
    render(<MeldungVerlauf meldung={meldung(1, { meldeweg })} bearbeiter={null} zeit={zeit} />);
    expect(zeilen()).toEqual([`10:01 ${text}`]);
  });

  it('nennt alles, was belegt ist, das Neueste zuerst', () => {
    render(
      <MeldungVerlauf
        meldung={meldung(1, {
          ...SOFORT,
          ...IN_ARBEIT,
          ...erledigt('11:40'),
          bestaetigt_at: '2026-01-01 10:05:00',
          bestaetigt_von_name: 'S3 Muster',
        })}
        bearbeiter={{ wer: 'S2', isIch: false, seit: '2026-01-01 10:20:00' }}
        lage={{ erstellt_at: '2026-01-01 10:30:00' }}
        zeit={zeit}
      />,
    );
    expect(zeilen()).toEqual([
      '11:40 Erledigt',
      '10:30 In die Lage übernommen',
      '10:20 Übernommen von S2',
      '10:05 Empfang bestätigt, S3 Muster',
      '10:01 Eingegangen über Funk',
    ]);
  });

  it('erfindet nichts: Ohne Übernahme fehlt, seit wann, und eine wieder offene ist nicht erledigt', () => {
    render(
      <MeldungVerlauf
        meldung={meldung(1, { ...IN_ARBEIT, erledigt_at: '2026-01-01 11:00:00' })}
        bearbeiter={{ wer: 'M. Beispiel', isIch: false }}
        zeit={zeit}
      />,
    );
    expect(zeilen()).toEqual(['10:01 Eingegangen über Funk']);
  });

  it('eine Lagemeldung kommt nicht erst in die Lage: Sie ist mit dem Eingang dort', () => {
    render(
      <MeldungVerlauf
        meldung={meldung(1)}
        bearbeiter={null}
        lage={{ erstellt_at: '2026-01-01 10:01:00' }}
        zeit={zeit}
      />,
    );
    expect(zeilen()).toEqual(['10:01 Eingegangen über Funk']);
  });

  it('nennt die eigene Übernahme „von mir“', () => {
    render(
      <MeldungVerlauf
        meldung={meldung(1, IN_ARBEIT)}
        bearbeiter={{ wer: 'S3', isIch: true, seit: '2026-01-01 10:20:00' }}
        zeit={zeit}
      />,
    );
    expect(zeilen()[0]).toBe('10:20 Übernommen von mir');
  });
});
