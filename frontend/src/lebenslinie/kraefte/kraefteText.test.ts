import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { EinheitStatus, PersonPerioden, StatusWert } from '../../api/types';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import type { RasterZeile, RueckmeldungAnzeige } from '../../kraefte/meldebildRaster';
import {
  auftragText,
  erwartetText,
  hasHandlungsbedarf,
  hinweisTexte,
  imEinsatzUndVorOrt,
  mittelText,
  rueckmeldungText,
  standText,
} from './kraefteText';

dayjs.extend(utc);

const zeit = (wert: string) => dayjs.utc(wert).format('HHmm');
const rueckmeldung = (
  teil: Partial<RueckmeldungAnzeige> & { ruht?: boolean; ohneLetzte?: boolean } = {},
): RueckmeldungAnzeige => ({
  zustand: teil.zustand ?? 'aktuell',
  seitMin: null,
  letzte: teil.ohneLetzte
    ? null
    : ({
        ereigniszeit: '2026-12-26 18:15:00',
        faellig_at: '2026-12-26 20:15:00',
        ruht: teil.ruht ?? false,
      } as RueckmeldungAnzeige['letzte']),
});
const zeile = (teil: Partial<RasterZeile> = {}): RasterZeile =>
  ({ key: 'eh-1', art: 'einheit', einheitId: 1, bezeichnung: 'San-Zug', ...teil }) as RasterZeile;

describe('Stand', () => {
  const wert = (fms_anker: number, label: string): StatusWert => ({
    status_id: fms_anker,
    label,
    kategorie: 'gebunden',
    fms_anker,
    sortier: fms_anker,
  });

  it('nennt den Stand der Einheit und zählt abweichende Fahrzeuge aus', () => {
    const status = {
      quelle: 'gemischt',
      verteilung: [
        { anzahl: 2, status: wert(4, '4 – Am Einsatzort') },
        { anzahl: 1, status: wert(3, '3 – Auf Anfahrt') },
      ],
    } as unknown as EinheitStatus;
    expect(standText(status)).toBe('Am Einsatzort, 1 Fahrzeug auf Anfahrt');
    status.verteilung[1].anzahl = 2;
    status.verteilung[0].anzahl = 3;
    expect(standText(status)).toBe('Am Einsatzort, 2 Fahrzeuge auf Anfahrt');
  });

  it('sagt „ohne Status“, wenn keiner gesetzt ist', () => {
    expect(standText(null)).toMatch(/ohne Status/i);
  });
});

describe('Auftrag', () => {
  const auftrag = { id: 5, nr: 5, text: 'Erkundung Turnhalle', inArbeit: false };

  it('nennt Nummer und Text, sonst „ohne Auftrag“', () => {
    expect(auftragText({ ...auftrag, ueberfaellig: false }, 'daten')).toBe(
      'Nr. 5 Erkundung Turnhalle',
    );
    expect(auftragText({ ...auftrag, ueberfaellig: true }, 'daten')).toBe(
      'Nr. 5 überfällig: Erkundung Turnhalle',
    );
    expect(auftragText(null, 'daten')).toBe('ohne Auftrag');
  });

  it('behauptet ohne Daten nicht, es gebe keinen', () => {
    expect(auftragText(null, 'laden')).toBe('Aufträge: lädt');
    expect(auftragText(null, 'gesperrt')).toBe('Aufträge: keine Freigabe');
    expect(auftragText(null, 'fehler')).toBe('Aufträge: nicht geladen');
  });
});

describe('Rückmeldung', () => {
  it('nennt die letzte und wann die nächste fällig ist', () => {
    expect(rueckmeldungText(rueckmeldung(), undefined, 'daten', zeit)).toEqual({
      text: '1815, fällig 2015',
      isFaellig: false,
    });
  });

  it('trägt ab der Fälligkeit das Zeichen', () => {
    expect(
      rueckmeldungText(rueckmeldung({ zustand: 'ueberfaellig' }), undefined, 'daten', zeit),
    ).toEqual({ text: '1815, fällig seit 2015', isFaellig: true });
    expect(
      rueckmeldungText(
        rueckmeldung({ zustand: 'ueberfaellig', ohneLetzte: true }),
        '2026-12-26 18:40:00',
        'daten',
        zeit,
      ),
    ).toEqual({ text: 'noch keine Rückmeldung, fällig seit 1840', isFaellig: true });
  });

  it('ist vor der ersten Frist ruhig', () => {
    expect(
      rueckmeldungText(
        rueckmeldung({ zustand: 'keine', ohneLetzte: true }),
        '2026-12-26 20:15:00',
        'daten',
        zeit,
      ),
    ).toEqual({ text: 'noch keine Rückmeldung, fällig 2015', isFaellig: false });
  });

  it('sagt bei ruhender Einheit und ohne Pflicht, dass niemand wartet', () => {
    const erwartet = { text: 'Rückmeldung nicht erwartet', isFaellig: false };
    expect(rueckmeldungText(rueckmeldung({ ruht: true }), undefined, 'daten', zeit)).toEqual(
      erwartet,
    );
    expect(
      rueckmeldungText(
        rueckmeldung({ zustand: 'ohne_pflicht', ohneLetzte: true }),
        undefined,
        'daten',
        zeit,
      ),
    ).toEqual(erwartet);
  });

  it('nennt ohne Daten den Grund', () => {
    expect(rueckmeldungText(undefined, undefined, 'laden', zeit).text).toBe('Rückmeldungen: lädt');
    expect(rueckmeldungText(undefined, undefined, 'gesperrt', zeit).text).toBe(
      'Rückmeldungen: keine Freigabe',
    );
  });
});

describe('Hinweise und Handlungsbedarf', () => {
  const hinweis = (art: Hinweis['art'], text: string): Hinweis => ({
    art,
    text,
    rolle: 'alarm',
    mittelKey: null,
  });

  it('wiederholt die Rückmeldung nicht und nennt keine Person beim Namen', () => {
    expect(
      hinweisTexte([
        hinweis('ausfall_fahrzeug', 'KTW 85-2 nicht einsatzbereit'),
        hinweis('ausfall_person', 'Lena Beispiel ausgefallen'),
        hinweis('ausfall_person', 'Max Muster ausgefallen'),
        hinweis('rueckmeldung_ueberfaellig', 'Rückmeldung überfällig, 5 min'),
        hinweis('dienst_zu_lang', 'Dienst zu lang, 13 h'),
      ]),
    ).toEqual(['KTW 85-2 nicht einsatzbereit', '2 Personen ausgefallen', 'Dienst zu lang, 13 h']);
  });

  it('besteht bei fälliger Rückmeldung, Ausfall und nicht übernommener Einheit, auch darunter', () => {
    const lage = (r: [string, RueckmeldungAnzeige][] = [], h: [string, Hinweis[]][] = []) => ({
      rueckmeldung: new Map(r),
      hinweise: new Map(h),
    });
    const zug = zeile({ children: [zeile({ key: 'eh-2', einheitId: 2 })] });
    expect(hasHandlungsbedarf(zug, lage())).toBe(false);
    expect(hasHandlungsbedarf(zug, lage([['eh-1', rueckmeldung({ zustand: 'keine' })]]))).toBe(
      false,
    );
    expect(
      hasHandlungsbedarf(zug, lage([['eh-2', rueckmeldung({ zustand: 'ueberfaellig' })]])),
    ).toBe(true);
    expect(
      hasHandlungsbedarf(zug, lage([], [['eh-1', [hinweis('ausfall_fahrzeug', 'KTW')]]])),
    ).toBe(true);
    expect(hasHandlungsbedarf(zeile({ isNichtUebernommen: true }), lage())).toBe(true);
  });
});

describe('Erwartet', () => {
  const nachforderung = (teil: Partial<ErwarteteZeile> = {}) =>
    ({ eintreffen: '2026-12-26 19:45:00', ueberfaellig: false, ...teil }) as ErwarteteZeile;

  it('sagt, wann es kommt, und ab dann, dass es fehlt', () => {
    expect(erwartetText(nachforderung(), zeit)).toEqual({ text: 'kommt 1945', isFaellig: false });
    expect(erwartetText(nachforderung({ ueberfaellig: true }), zeit)).toEqual({
      text: 'erwartet 1945, überfällig',
      isFaellig: true,
    });
    expect(erwartetText(nachforderung({ eintreffen: null }), zeit).text).toBe('kommt, Zeit offen');
  });
});

describe('Nicht eingeteilt', () => {
  it('zählt Personen, Fahrzeuge und Material über alle Ebenen', () => {
    const kind = (key: string, art: RasterZeile['art'], children?: RasterZeile[]) =>
      zeile({ key, art, einheitId: null, children });
    expect(
      mittelText(
        zeile({
          children: [
            kind('ef-1', 'fahrzeug', [kind('ep-1', 'person')]),
            kind('ofz-x', 'ohne-fahrzeug', [kind('ep-2', 'person')]),
            kind('mg-x', 'material-gruppe', [kind('em-1', 'material')]),
          ],
        }),
      ),
    ).toBe('2 Personen, 1 Fahrzeug, 1 Posten Material');
  });
});

describe('Kopf', () => {
  const person = (id: number) => ({ id, beendet_at: null });
  const periode = (personal_id: number, eintreffen_at: string | null) =>
    ({
      personal_id,
      perioden: [
        { beginn_at: '2026-12-26 10:00:00', anker: 'alarmierung', eintreffen_at, ende_at: null },
      ],
    }) as unknown as PersonPerioden;
  const jetzt = dayjs.utc('2026-12-26 18:00:00').valueOf();

  it('zählt im Einsatz und davon vor Ort', () => {
    expect(
      imEinsatzUndVorOrt(
        [person(1), person(2), person(3)],
        [periode(1, '2026-12-26 11:00:00'), periode(2, null)],
        jetzt,
      ),
    ).toEqual({ imEinsatz: 3, vorOrt: 1 });
  });

  it('kennt ohne Zeitachse niemanden vor Ort, statt 0 zu behaupten', () => {
    expect(imEinsatzUndVorOrt([person(1)], [], jetzt)).toEqual({ imEinsatz: 1, vorOrt: null });
    expect(imEinsatzUndVorOrt([person(1)], undefined, jetzt)).toEqual({
      imEinsatz: 1,
      vorOrt: null,
    });
    expect(imEinsatzUndVorOrt(undefined, undefined, jetzt)).toEqual({
      imEinsatz: null,
      vorOrt: null,
    });
  });
});
