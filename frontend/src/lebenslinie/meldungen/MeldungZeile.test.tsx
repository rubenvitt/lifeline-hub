import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Meldung } from '../../api/types';
import { BESTAETIGT, erledigt, IN_ARBEIT, meldung, SOFORT } from './meldungFixture';
import { MeldungZeile } from './MeldungZeile';

const JETZT = new Date('2026-01-01T12:00:00Z');
const zeit = (utc: string) => utc.slice(11, 16).replace(':', '');
const renderZeile = (teil: Partial<Meldung> = {}) => {
  const { container } = render(
    <MeldungZeile meldung={meldung(1, teil)} jetzt={JETZT} zeit={zeit} />,
  );
  const stand = container.querySelector('.ll-meldung-stand');
  return {
    zeile: container.firstElementChild!,
    stand: stand?.textContent ?? '',
    zeichen: [...container.querySelectorAll('.ll-stand')].map((s) =>
      [s.getAttribute('data-art'), s.hasAttribute('data-in-arbeit') && 'in Arbeit', s.textContent]
        .filter(Boolean)
        .join(' '),
    ),
  };
};
const FRIST = { bestaetigung_pflicht: true, bestaetigung_frist_at: '2026-01-01 12:03:00' };

describe('MeldungZeile', () => {
  it('zeigt Uhrzeit, Absender und den Wortlaut Zeichen für Zeichen', () => {
    renderZeile({ inhalt: 'Straße  gesperrt · 2 VU, <b>kein</b> Durchkommen' });
    expect(screen.getByText('1000')).toBeInTheDocument();
    expect(screen.getByText('Trupp 1')).toBeInTheDocument();
    expect(document.querySelector('.ll-meldung-text')?.textContent).toBe(
      'Straße  gesperrt · 2 VU, <b>kein</b> Durchkommen',
    );
  });

  it('nennt an einer gewöhnlichen Meldung keinen Stand', () => {
    expect(renderZeile().stand).toBe('');
    expect(renderZeile({ status: 'gesichtet' }).stand).toBe('');
  });

  it('steht ungelesen fett, zu hören als „ungelesen“', () => {
    expect(renderZeile().zeile).toHaveAttribute('data-ungelesen');
    expect(screen.getByText(/ungelesen/)).toHaveClass('ll-nur-vorlesen');
    expect(renderZeile({ status: 'gesichtet' }).zeile).not.toHaveAttribute('data-ungelesen');
  });

  it('füllt Rot nur, solange niemand sie hat oder der Empfang nicht bestätigt ist', () => {
    expect(renderZeile(SOFORT).zeichen).toEqual(['handeln Sofortmeldung']);
    expect(renderZeile({ ...SOFORT, ...BESTAETIGT }).zeichen).toEqual(['handeln Sofortmeldung']);
    expect(renderZeile({ ...SOFORT, ...IN_ARBEIT, ...FRIST }).zeichen).toEqual([
      'handeln Sofortmeldung',
      'beachten bestätigen bis 1203',
    ]);
    expect(renderZeile({ ...SOFORT, ...IN_ARBEIT, ...BESTAETIGT }).zeichen).toEqual([
      'handeln in Arbeit Sofortmeldung',
    ]);
  });

  it('macht aus der abgelaufenen Frist ein Zeichen, nicht zwei', () => {
    const abgelaufen = { ...FRIST, bestaetigung_frist_at: '2026-01-01 11:58:00' };
    expect(renderZeile({ ...SOFORT, ...abgelaufen }).zeichen).toEqual([
      'handeln Sofortmeldung, bestätigen bis 1158',
    ]);
    expect(renderZeile(abgelaufen).zeichen).toEqual(['handeln bestätigen bis 1158']);
  });

  it('zeigt eine Dringende gelb, bis jemand sie hat', () => {
    expect(renderZeile({ prioritaet: 'dringend' }).zeichen).toEqual(['beachten dringend']);
    expect(renderZeile({ prioritaet: 'dringend', ...IN_ARBEIT }).zeichen).toEqual([
      'beachten in Arbeit dringend',
    ]);
  });

  it('nennt mit Komma, woher, an wen und bei wem', () => {
    expect(renderZeile({ richtung: 'extern', empfaenger: 'S2', status: 'gesichtet' }).stand).toBe(
      'von außen, an S2',
    );
    expect(renderZeile(IN_ARBEIT).stand).toBe('bei M. Beispiel');
  });

  it.each(['Einsatzleitung', ' einsatzleitung ', 'EL', '', undefined])(
    'verschweigt „%s“ als Empfänger',
    (empfaenger) => expect(renderZeile({ empfaenger }).stand).toBe(''),
  );

  it('nennt an einer erledigten, wann, und warnt nicht mehr', () => {
    const { stand, zeichen } = renderZeile({ ...SOFORT, ...BESTAETIGT, ...erledigt('11:40') });
    expect(stand).toBe('erledigt 1140, Sofortmeldung');
    expect(zeichen).toEqual([]);
  });

  it('warnt auch an einer erledigten, deren Bestätigung überfällig ist', () => {
    const { zeichen } = renderZeile({ ...FRIST, ist_ueberfaellig: true, ...erledigt('11:40') });
    expect(zeichen).toEqual(['handeln bestätigen bis 1203']);
  });
});
