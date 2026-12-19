import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { LageberichtAbschnitt, LageberichtKopf } from '../api/types';
import {
  abschnittsFuellstand,
  aktuellerLagevortrag,
  hatNachfolger,
  istLagevortrag,
  kernAbschnitt,
  teileUebersicht,
  textAuszug,
  titelVorschlag,
} from './uebersicht';

dayjs.extend(utc);

function kopf(teil: Partial<LageberichtKopf> & { id: number }): LageberichtKopf {
  return {
    einsatz_id: 7,
    vorlage: 'lagebericht',
    titel: `Bericht ${teil.id}`,
    zeitstand: '2026-06-02 10:00:00',
    status: 'freigegeben',
    version: 1,
    vorgaenger_id: null,
    ersteller_id: 1,
    ersteller_name: 'A',
    erstellt_at: '2026-06-02 10:00:00',
    freigegeben_von_id: null,
    freigegeben_von_name: null,
    freigegeben_at: null,
    etb_eintrag_id: null,
    ...teil,
  };
}

describe('teileUebersicht', () => {
  it('nimmt die jüngste Freigabe nach Zeitstand als aktuellen Stand, nicht die zuletzt angelegte', () => {
    const t = teileUebersicht([
      kopf({ id: 30, zeitstand: '2026-06-02 09:00:00' }),
      kopf({ id: 10, zeitstand: '2026-06-02 12:00:00' }),
      kopf({ id: 20, zeitstand: '2026-06-02 11:00:00' }),
    ]);
    expect(t.aktuell?.id).toBe(10);
    expect(t.verlauf.map((b) => b.id)).toEqual([20, 30]);
  });

  it('entscheidet bei gleichem Zeitstand über die höhere Kennung', () => {
    const t = teileUebersicht([kopf({ id: 4 }), kopf({ id: 5 })]);
    expect(t.aktuell?.id).toBe(5);
    expect(t.verlauf.map((b) => b.id)).toEqual([4]);
  });

  it('hat ohne Freigabe keinen aktuellen Stand und keinen Verlauf', () => {
    const t = teileUebersicht([kopf({ id: 1, status: 'entwurf' })]);
    expect(t.aktuell).toBeNull();
    expect(t.verlauf).toEqual([]);
    expect(t.inArbeit.map((b) => b.id)).toEqual([1]);
  });

  it('ordnet Entwürfe jüngster Zeitstand zuerst', () => {
    const t = teileUebersicht([
      kopf({ id: 1, status: 'entwurf', zeitstand: '2026-06-02 08:00:00' }),
      kopf({ id: 2, status: 'entwurf', zeitstand: '2026-06-02 09:00:00' }),
    ]);
    expect(t.inArbeit.map((b) => b.id)).toEqual([2, 1]);
  });

  it('verliert keinen Bericht, auch nicht in einer Kette mit Zyklus', () => {
    // Datenfehler wie in `ketten.test.ts`: 1 → 2 → 1. Die Übersicht liest keine Kette, jeder
    // Bericht steht genau einmal.
    const berichte = [
      kopf({ id: 1, vorgaenger_id: 2, zeitstand: '2026-06-02 08:00:00' }),
      kopf({ id: 2, vorgaenger_id: 1, zeitstand: '2026-06-02 09:00:00' }),
      kopf({ id: 3, status: 'entwurf', vorgaenger_id: 2, version: 2 }),
      kopf({ id: 4, zeitstand: '2026-06-02 07:00:00' }),
    ];
    const t = teileUebersicht(berichte);
    const gezeigt = [t.aktuell, ...t.inArbeit, ...t.verlauf].map((b) => b?.id).sort();
    expect(gezeigt).toEqual([1, 2, 3, 4]);
  });
});

describe('Freie Berichte zählen nicht als aktueller Lagevortrag (LLH-2515)', () => {
  it('kennt nur die beiden Lagevortrags-Vorlagen als Lagevortrag', () => {
    expect(istLagevortrag({ vorlage: 'lagebericht' })).toBe(true);
    expect(istLagevortrag({ vorlage: 'lagebeurteilung' })).toBe(true);
    expect(istLagevortrag({ vorlage: 'freitext' })).toBe(false);
  });

  it('stellt einen jüngeren freigegebenen Freien Bericht in den Verlauf, nicht nach oben', () => {
    const vortrag = kopf({ id: 10, zeitstand: '2026-06-02 12:00:00' });
    const schnappschuss = kopf({
      id: 11,
      vorlage: 'freitext',
      titel: 'Kräfteübersicht 1410',
      zeitstand: '2026-06-02 14:10:00',
    });
    const t = teileUebersicht([schnappschuss, vortrag]);
    expect(t.aktuell?.id).toBe(10);
    expect(t.verlauf.map((b) => b.id)).toEqual([11]);
    expect(t.inArbeit).toEqual([]);
  });

  it('nimmt einen Lagevortrag zur Entscheidung als aktuellen Stand', () => {
    const t = teileUebersicht([
      kopf({ id: 1, zeitstand: '2026-06-02 09:00:00' }),
      kopf({ id: 2, vorlage: 'lagebeurteilung', zeitstand: '2026-06-02 11:00:00' }),
    ]);
    expect(t.aktuell?.id).toBe(2);
    expect(t.verlauf.map((b) => b.id)).toEqual([1]);
  });

  it('hat mit nur Freien Berichten keinen aktuellen Stand, sie stehen im Verlauf', () => {
    const t = teileUebersicht([
      kopf({ id: 1, vorlage: 'freitext' }),
      kopf({ id: 2, vorlage: 'freitext', status: 'entwurf' }),
    ]);
    expect(t.aktuell).toBeNull();
    expect(t.verlauf.map((b) => b.id)).toEqual([1]);
    expect(t.inArbeit.map((b) => b.id)).toEqual([2]);
  });

  it('lässt einen Entwurf nie gelten', () => {
    expect(
      aktuellerLagevortrag([kopf({ id: 1, status: 'entwurf', zeitstand: '2026-06-02 23:00:00' })]),
    ).toBeNull();
  });
});

describe('hatNachfolger', () => {
  it('erkennt einen fortgeschriebenen Bericht', () => {
    const berichte = [kopf({ id: 1 }), kopf({ id: 2, vorgaenger_id: 1, status: 'entwurf' })];
    expect(hatNachfolger(berichte, 1)).toBe(true);
    expect(hatNachfolger(berichte, 2)).toBe(false);
  });
});

describe('abschnittsFuellstand', () => {
  const abs = (teile: Record<string, string>): LageberichtAbschnitt[] =>
    Object.entries(teile).map(([schluessel, text]) => ({ schluessel, text }));

  it('zählt gefüllte Abschnitte gegen die Zahl der Vorlage, Leerraum zählt nicht', () => {
    expect(
      abschnittsFuellstand(
        'lagebericht',
        abs({ auftrag: 'A', eigene_lage: '  ', medienlage: 'x' }),
      ),
    ).toEqual({ gefuellt: 2, gesamt: 8 });
  });

  it('zählt einen fehlenden Abschnitt der Vorlage als leer und einen fremden Schlüssel nicht', () => {
    expect(abschnittsFuellstand('freitext', abs({ fremd: 'x' }))).toEqual({
      gefuellt: 0,
      gesamt: 1,
    });
  });

  it('kennt eine unbekannte Vorlage nicht', () => {
    expect(abschnittsFuellstand('gibtsnicht', [])).toBeNull();
  });
});

describe('kernAbschnitt', () => {
  it('nennt je Vorlage den Abschnitt, der die Lage zusammenfasst', () => {
    expect(kernAbschnitt('lagebericht')?.label).toBe('Zusammenfassung');
    expect(kernAbschnitt('lagebeurteilung')?.label).toBe('Vorschlag der besten Möglichkeit');
    expect(kernAbschnitt('freitext')?.label).toBe('Bericht');
    expect(kernAbschnitt('gibtsnicht')).toBeUndefined();
  });
});

describe('textAuszug', () => {
  it('nimmt die ersten drei Zeilen mit Text und meldet die Kürzung', () => {
    expect(textAuszug('eins\n\nzwei\ndrei\nvier')).toEqual({
      text: 'eins\n\nzwei\ndrei',
      gekuerzt: true,
    });
  });

  it('lässt einen kurzen Text ganz', () => {
    expect(textAuszug('eins\nzwei\n')).toEqual({ text: 'eins\nzwei', gekuerzt: false });
  });

  it('liefert für leeren Text nichts', () => {
    expect(textAuszug('  \n ')).toBeNull();
  });
});

describe('titelVorschlag', () => {
  /** 02.06.2026 14:10 in Berlin (Sommerzeit, UTC+2). */
  const jetzt = dayjs.utc('2026-06-02 12:10:00');
  const BERLIN = 'Europe/Berlin';

  it('nennt die Uhrzeit taktisch je Vorlage, in der Anzeigezone', () => {
    const taktisch = { zeitzone: BERLIN, zeitdarstellung: 'taktisch' } as const;
    expect(titelVorschlag('lagebericht', jetzt, taktisch)).toBe('Lageüberblick 1410');
    expect(titelVorschlag('lagebeurteilung', jetzt, taktisch)).toBe('Lagebeurteilung 1410');
    expect(titelVorschlag('freitext', jetzt, taktisch)).toBe('Bericht 1410');
  });

  it('folgt der Darstellung „Datum und Uhrzeit“ (LLH-1437)', () => {
    const datumUhrzeit = { zeitzone: BERLIN, zeitdarstellung: 'datum_uhrzeit' } as const;
    expect(titelVorschlag('lagebericht', jetzt, datumUhrzeit)).toBe('Lageüberblick 14:10');
    expect(titelVorschlag('freitext', jetzt, datumUhrzeit)).toBe('Bericht 14:10');
  });
});
