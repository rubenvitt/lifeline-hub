import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../../anzeige/format';
import { abgelehnt, eintrag, system, vorgemerkt } from './etbFixture';
import { buildPosten, buildVorgemerkt, type EtbPosten } from './etbPosten';
import { EtbZeile, type EtbZeileProps } from './EtbZeile';

const KONV: AnzeigeKonventionen = { ...DEFAULT_KONVENTIONEN, zeitzone: 'Europe/Berlin' };
const eins = (e: ReturnType<typeof eintrag>) =>
  buildPosten([e], { ordnung: 'nr', konventionen: KONV })[0];

function zeige(posten: EtbPosten, teil: Partial<EtbZeileProps> = {}) {
  const { container } = render(
    <EtbZeile
      posten={posten}
      einsatzId={7}
      ordnung="nr"
      konventionen={KONV}
      grundeintrag={null}
      {...teil}
    />,
  );
  return container;
}
const worte = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('EtbZeile', () => {
  it('sagt Zeit, Nummer, Art, Von, An und Weg, darunter den Wortlaut', () => {
    const el = zeige(eins(eintrag(196, { ereigniszeit: '2026-01-01 11:00:00' })));
    expect(worte(el.querySelector('.ll-etb-kopf'))).toBe(
      '1200 196 Meldung Deichwache Nord an Einsatzleitung, Funk',
    );
    expect(worte(el.querySelector('.ll-etb-text'))).toBe('Text 196');
  });

  it('nennt gleiche Seiten einmal und eine fehlende nicht', () => {
    const vermerk = zeige(eins(eintrag(1, { von: 'EL', an: 'EL', meldeweg: undefined })));
    expect(worte(vermerk.querySelector('.ll-etb-wer'))).toBe('Vermerk EL');
    const ohneAn = zeige(eins(eintrag(1, { an: undefined, meldeweg: undefined })));
    expect(worte(ohneAn.querySelector('.ll-etb-wer'))).toBe('von Deichwache Nord');
    const ohneVon = zeige(eins(eintrag(1, { von: undefined, meldeweg: undefined })));
    expect(worte(ohneVon.querySelector('.ll-etb-wer'))).toBe('an Einsatzleitung');
  });

  it('lässt den Wortlaut Zeichen für Zeichen stehen', () => {
    const inhalt = '**Pegel**  Wehr\n- 4,10 m\n  <b>steigt</b>';
    const el = zeige(eins(eintrag(1, { inhalt })));
    expect(el.querySelector('.ll-etb-text')?.textContent).toBe(inhalt);
  });

  it('hebt Anordnung und Entscheidung durch ihr Gewicht hervor, sonst nichts', () => {
    for (const typ of ['anordnung', 'entscheidung'] as const)
      expect(zeige(eins(eintrag(1, { typ }))).querySelector('[data-wichtig]')).not.toBeNull();
    for (const typ of ['meldung', 'lage'] as const)
      expect(zeige(eins(eintrag(1, { typ }))).querySelector('[data-wichtig]')).toBeNull();
    expect(zeige(eins(system(1))).querySelector('[data-leise]')).not.toBeNull();
  });

  it('nennt, was am Eintrag hängt, als Text ohne Mittelpunkt und ohne eigenes Ziel', () => {
    const el = zeige(
      eins(
        eintrag(1, {
          berichtigt_durch: [{ id: 190, lfd_nr: 190 }],
          received_at: '2026-01-01 11:20:00',
          auftrag_id: 6,
        } as never),
      ),
    );
    expect(worte(el.querySelector('.ll-etb-dazu'))).toBe(
      'berichtigt durch Nr. 190, nachgetragen um 1220, Auftrag',
    );
    expect(el.textContent).not.toContain('·');
    expect(el.querySelector('a, button')).toBeNull();
  });

  it('markiert die Fundstelle einer Suche', () => {
    const el = zeige(eins(eintrag(1, { inhalt: 'Pumpe läuft wieder' })), { begriff: 'pumpe' });
    expect(el.querySelector('mark')?.textContent).toBe('Pumpe');
    expect(el.querySelector('.ll-etb-text')?.getAttribute('data-ganz')).toBe('');
  });

  it('sagt „neu“, wo keine Linie stehen kann', () => {
    expect(worte(zeige(eins(eintrag(1)), { isNeu: true }).querySelector('.ll-etb-neu'))).toBe(
      'neu',
    );
    expect(zeige(eins(eintrag(1))).querySelector('.ll-etb-neu')).toBeNull();
  });

  it('zeigt Vorgemerktes ohne Nummer, mit seinem Tag und Zustand', () => {
    const [wartet, weg] = buildVorgemerkt([], {
      ausstehend: [vorgemerkt(4, 'a')],
      abgelehnt: [abgelehnt(5, 'b')],
    });
    const erster = zeige(wartet);
    expect(worte(erster.querySelector('.ll-etb-kopf'))).toBe('011230 Meldung EL an UA 1');
    expect(erster.querySelector('.ll-etb-nr')?.textContent?.trim()).toBe('');
    expect(worte(erster.querySelector('.ll-etb-dazu'))).toBe('vorgemerkt');
    expect(worte(zeige(weg).querySelector('.ll-etb-dazu'))).toBe(
      'abgelehnt: Einsatz ist abgeschlossen',
    );
  });

  it('nennt einen Antrag beim Wort', () => {
    const [antrag] = buildVorgemerkt([], {
      ausstehend: [{ ...vorgemerkt(4, 'a'), antrag: { id: 9, zustand: 'offen' } as never }],
      abgelehnt: [],
    });
    expect(worte(zeige(antrag).querySelector('.ll-etb-dazu'))).toBe('beantragt');
  });

  it('fasst Systemeinträge zusammen', () => {
    const [buendel] = buildPosten(
      [
        system(3, { ereigniszeit: '2026-01-01 11:30:00', received_at: '2026-01-01 11:30:00' }),
        system(2),
        system(1),
      ],
      { ordnung: 'nr', konventionen: KONV },
    );
    expect(worte(zeige(buendel))).toBe('1200 bis 1230 3 Systemeinträge, Nr. 1 bis 3');
  });
});
