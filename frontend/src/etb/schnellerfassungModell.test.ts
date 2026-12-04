import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { EtbBaustein } from '../api/types';
import {
  fehlendeSeiten,
  hatFormatierung,
  nachtragHinweis,
  nachtragMinuten,
  parseZeitBefehl,
  parseNurBefehl,
  zukunftsVerstoss,
  amZeilenanfang,
  atZielFeld,
  baueEintrag,
  einheitAusSchluessel,
  parseAtTrigger,
  parseSlashTrigger,
  parseTypBefehl,
  filterAtEintraege,
  filterSlashEintraege,
  METADATEN_FELDER,
  TYP_BEFEHLE_MITARBEIT,
  type MetaFeld,
} from './schnellerfassungModell';
dayjs.extend(utc);

describe('METADATEN_FELDER', () => {
  it('enthält genau die fünf Metadatenfelder in Anzeigereihenfolge', () => {
    expect(METADATEN_FELDER.map((f) => f.feld)).toEqual<MetaFeld[]>([
      'ereigniszeit',
      'von',
      'an',
      'meldeweg',
      'veranlassung',
    ]);
  });

  it('jedes Feld hat Label, Trigger-Keywords und Editor-Typ', () => {
    for (const def of METADATEN_FELDER) {
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.trigger.length).toBeGreaterThan(0);
      expect(['zeit', 'text', 'meldeweg']).toContain(def.editor);
    }
  });
});

describe('parseSlashTrigger', () => {
  it('aktiv, wenn / am Textanfang steht', () => {
    expect(parseSlashTrigger('/vo', 3)).toEqual({ aktiv: true, filter: 'vo', start: 0 });
  });

  it('aktiv, wenn / nach Whitespace steht', () => {
    const text = 'Pumpe läuft /zei';
    expect(parseSlashTrigger(text, text.length)).toEqual({
      aktiv: true,
      filter: 'zei',
      start: 12,
    });
  });

  it('inaktiv bei / mitten im Wort (z.B. 2/9)', () => {
    expect(parseSlashTrigger('2/9', 3)).toEqual({ aktiv: false, filter: '', start: -1 });
  });

  it('inaktiv, wenn zwischen / und Cursor ein Leerzeichen liegt', () => {
    expect(parseSlashTrigger('/von bar', 8)).toEqual({ aktiv: false, filter: '', start: -1 });
  });

  it('aktiv bei Caret mitten im Text direkt nach dem Filterwort (vor dem Space)', () => {
    expect(parseSlashTrigger('/von bar', 4)).toEqual({ aktiv: true, filter: 'von', start: 0 });
  });

  it('inaktiv ohne / links vom Cursor', () => {
    expect(parseSlashTrigger('Lage stabil', 11)).toEqual({ aktiv: false, filter: '', start: -1 });
  });

  it('leerer Filter direkt nach /', () => {
    expect(parseSlashTrigger('Lage /', 6)).toEqual({ aktiv: true, filter: '', start: 5 });
  });
});

function baustein(id: number, label: string): EtbBaustein {
  return { id, label, typ: 'meldung', inhalt: '', meldeweg: null, veranlassung: null, sortier: id };
}

describe('filterSlashEintraege', () => {
  const bausteine = [baustein(1, 'Lagemeldung'), baustein(2, 'Bereitstellung')];

  it('ohne Filter: alle Felder + alle Bausteine', () => {
    const r = filterSlashEintraege('', bausteine, []);
    expect(r.felder.map((e) => e.key)).toEqual([
      'ereigniszeit',
      'von',
      'an',
      'meldeweg',
      'veranlassung',
    ]);
    expect(r.bausteine.map((e) => e.label)).toEqual(['Lagemeldung', 'Bereitstellung']);
  });

  it('filtert Felder per Trigger-Stichwort (case-insensitive)', () => {
    const r = filterSlashEintraege('ZEI', bausteine, []);
    expect(r.felder.map((e) => e.key)).toEqual(['ereigniszeit']);
    expect(r.bausteine).toEqual([]);
  });

  it('filtert Bausteine per Label-Teilstring', () => {
    const r = filterSlashEintraege('lage', bausteine, []);
    expect(r.bausteine.map((e) => e.label)).toEqual(['Lagemeldung']);
  });

  it('markiert bereits gesetzte Felder', () => {
    const r = filterSlashEintraege('von', bausteine, ['von']);
    expect(r.felder[0]).toMatchObject({ key: 'von', gesetzt: true });
  });
});

describe('baueEintrag', () => {
  const jetztIso = '2026-06-10T12:00:00.000Z';

  it('Standardmeldung: typ + inhalt, ereigniszeit = jetzt (SQLite-UTC), leere Metadaten weggelassen', () => {
    const e = baueEintrag({ inhalt: 'Pumpe läuft', typ: 'meldung', metadaten: {}, jetztIso });
    expect(e).toMatchObject({
      typ: 'meldung',
      inhalt: 'Pumpe läuft',
      ereigniszeit: '2026-06-10 12:00:00',
    });
    expect(e.erfasst_lokal_at).toBe(jetztIso);
    expect(e.von).toBeUndefined();
    expect(e.berichtigt_eintrag_id).toBeUndefined();
  });

  it('übernimmt gesetzte Metadaten inkl. abweichender Ereigniszeit (SQLite-UTC-Format)', () => {
    const e = baueEintrag({
      inhalt: 'Lage',
      typ: 'lage',
      metadaten: {
        von: 'ELW 1',
        an: 'Abschnitt 2',
        meldeweg: 'funk',
        veranlassung: 'RTW nachfordern',
        ereigniszeit: dayjs.utc('2026-06-10 09:30:00'),
      },
      jetztIso,
    });
    expect(e).toMatchObject({
      von: 'ELW 1',
      an: 'Abschnitt 2',
      meldeweg: 'funk',
      veranlassung: 'RTW nachfordern',
      ereigniszeit: '2026-06-10 09:30:00',
    });
  });

  it('Berichtigung: typ=berichtigung + berichtigt_eintrag_id', () => {
    const e = baueEintrag({
      inhalt: 'Korrektur',
      typ: 'meldung',
      metadaten: {},
      berichtigungZuId: 5,
      jetztIso,
    });
    expect(e.typ).toBe('berichtigung');
    expect(e.berichtigt_eintrag_id).toBe(5);
  });

  it('leere Metadaten-Strings werden zu undefined', () => {
    const e = baueEintrag({
      inhalt: 'Pumpe läuft',
      typ: 'meldung',
      metadaten: { von: '', an: '' },
      jetztIso,
    });
    expect(e.von).toBeUndefined();
    expect(e.an).toBeUndefined();
  });
});

describe('Typbefehle (Neuentwurf S4)', () => {
  it('bietet Typen nur auf Wunsch an — und dann als ERSTE Sektion', () => {
    expect(filterSlashEintraege('', [], []).typen).toEqual([]);
    const mit = filterSlashEintraege('an', [], [], { typen: true });
    expect(mit.typen.map((t) => t.key)).toEqual(['anordnung']);
    expect(mit.typen[0]).toEqual({ art: 'typ', key: 'anordnung', label: '/anordnung' });
    // Die Felder bleiben daneben erhalten („An").
    expect(mit.felder.map((f) => f.key)).toContain('an');
  });

  it('erkennt den Zeilenanfang — Textanfang oder nach einem Umbruch', () => {
    expect(amZeilenanfang('/an', 0)).toBe(true);
    expect(amZeilenanfang('Zeile 1\n/an', 8)).toBe(true);
    expect(amZeilenanfang('Lage /an', 5)).toBe(false);
  });

  it('lässt der Mitarbeit nur Meldung und Lage als Typbefehl und im Menü (LLH-1817)', () => {
    expect(parseTypBefehl('/anordnung x', TYP_BEFEHLE_MITARBEIT)).toBeNull();
    expect(parseTypBefehl('/entscheidung x', TYP_BEFEHLE_MITARBEIT)).toBeNull();
    expect(parseTypBefehl('/lage x', TYP_BEFEHLE_MITARBEIT)).toEqual({ typ: 'lage', rest: 'x' });
    const treffer = filterSlashEintraege('', [], [], {
      typen: true,
      erlaubteTypen: TYP_BEFEHLE_MITARBEIT,
    });
    expect(treffer.typen.map((t) => t.key)).toEqual(['meldung', 'lage']);
  });

  it('setzt einen ausgetippten Befehl mit Leerzeichen, aber nur exakte Typwörter', () => {
    expect(parseTypBefehl('/anordnung Sandsäcke')).toEqual({
      typ: 'anordnung',
      rest: 'Sandsäcke',
    });
    expect(parseTypBefehl('/lage ')).toEqual({ typ: 'lage', rest: '' });
    // Kein Leerzeichen: noch nicht fertig getippt.
    expect(parseTypBefehl('/lage')).toBeNull();
    // Kein Typ, nur ähnlich — und nicht erfassbar.
    expect(parseTypBefehl('/lagebericht x')).toBeNull();
    expect(parseTypBefehl('/system x')).toBeNull();
    expect(parseTypBefehl('/berichtigung x')).toBeNull();
    // Mitten im Text ist es kein Befehl.
    expect(parseTypBefehl('Lage /anordnung x')).toBeNull();
  });
});

describe('@ für Von/An (Neuentwurf S4)', () => {
  it('erkennt @ am Wortanfang, nicht in einer Adresse', () => {
    expect(parseAtTrigger('Lage @ELW', 9)).toEqual({ aktiv: true, filter: 'ELW', start: 5 });
    expect(parseAtTrigger('mail@example', 12).aktiv).toBe(false);
  });

  it('ordnet bei einer Anordnung den Empfänger zu, sonst den Absender', () => {
    expect(atZielFeld('anordnung')).toBe('an');
    for (const typ of ['meldung', 'lage', 'entscheidung'] as const) {
      expect(atZielFeld(typ)).toBe('von');
    }
  });

  it('beschriftet die Treffer mit dem Zielfeld und bietet Freitext an', () => {
    const namen = ['ELW 1', 'Florian 1', 'Florian 2'];
    const meldung = filterAtEintraege('flo', namen, 'meldung');
    expect(meldung.map((x) => x.label)).toEqual(['Von: Florian 1', 'Von: Florian 2', 'Von: flo']);
    // Exakter Treffer: kein doppelter Freitext-Eintrag.
    expect(filterAtEintraege('ELW 1', namen, 'anordnung').map((x) => x.label)).toEqual([
      'An: ELW 1',
    ]);
    // Leerer Filter: nur die Liste, ohne Freitext.
    expect(filterAtEintraege('', namen, 'lage')).toHaveLength(3);
  });

  it('kehrt den Schlüssel um, auch wenn der Name selbst einen Doppelpunkt trägt', () => {
    expect(einheitAusSchluessel('an:ELW 1')).toEqual({ feld: 'an', wert: 'ELW 1' });
    expect(einheitAusSchluessel('von:Ruf: 4/83-1')).toEqual({ feld: 'von', wert: 'Ruf: 4/83-1' });
  });
});

describe('parseZeitBefehl (LLH-1088)', () => {
  // 14:31 in Berlin.
  const o = { zone: 'Europe/Berlin', jetzt: dayjs.utc('2026-10-17T12:31:00Z') };
  const zeit = (text: string, opt = o) => {
    const r = parseZeitBefehl(text, opt);
    return r && r.ok ? { iso: r.zeitpunkt.toISOString(), rest: r.rest } : r;
  };

  it('liest Uhrzeit, Uhrzeit mit Doppelpunkt, Tag mit Uhrzeit und relativ; der Rest bleibt Inhalt', () => {
    expect(zeit('/zeit 1420 Pumpe läuft')).toEqual({
      iso: '2026-10-17T12:20:00.000Z',
      rest: 'Pumpe läuft',
    });
    expect(zeit('/zeit 14:20 Pumpe')).toEqual({ iso: '2026-10-17T12:20:00.000Z', rest: 'Pumpe' });
    expect(zeit('/zeit 161420 Pumpe')).toEqual({ iso: '2026-10-16T12:20:00.000Z', rest: 'Pumpe' });
    expect(zeit('/zeit -10 Lage ruhig')).toEqual({
      iso: '2026-10-17T12:21:00.000Z',
      rest: 'Lage ruhig',
    });
    expect(zeit('/zeit -15 ')).toEqual({ iso: '2026-10-17T12:16:00.000Z', rest: '' });
  });

  it('eine Uhrzeit knapp voraus bleibt heute, weiter voraus fällt sie auf gestern (LLH-2426)', () => {
    expect(zeit('/zeit 1450 Pumpe')).toEqual({ iso: '2026-10-17T12:50:00.000Z', rest: 'Pumpe' });
    expect(zeit('/zeit 1830 Pumpe')).toEqual({ iso: '2026-10-16T16:30:00.000Z', rest: 'Pumpe' });
  });

  it('nennt bei einer unlesbaren Angabe den Grund und setzt nichts', () => {
    const r = parseZeitBefehl('/zeit 2590 Pumpe', o);
    expect(r).toMatchObject({ ok: false });
    expect(r && !r.ok && r.grund).toBeTruthy();
  });

  it('nennt, wo die Angabe im Text steht, auch unlesbar (LLH-1866: dort hin mit dem Cursor)', () => {
    expect(parseZeitBefehl('/zeit 2590 Pumpe', o)).toMatchObject({
      angabe: { start: 6, end: 10 },
    });
    expect(parseZeitBefehl('/zeit  14:20 x', o)).toMatchObject({ angabe: { start: 7, end: 12 } });
  });

  it('braucht eine Angabe und das ganze Wort „/zeit“ am Wortanfang', () => {
    expect(parseZeitBefehl('/zeit', o)).toBeNull();
    expect(parseZeitBefehl('/zeit ', o)).toBeNull();
    expect(parseZeitBefehl('/zeitlich 1420 x', o)).toBeNull();
    expect(parseZeitBefehl('Pegel/zeit 1420 x', o)).toBeNull();
  });

  it('erkennt den Befehl am Textende ohne Leerzeichen, aber als nicht abgeschlossen (LLH-1754)', () => {
    expect(parseZeitBefehl('/zeit 1420', o)).toMatchObject({
      ok: true,
      rest: '',
      abgeschlossen: false,
    });
    expect(parseZeitBefehl('/zeit 1420 Pumpe', o)).toMatchObject({ abgeschlossen: true });
  });

  it('erkennt den Befehl an jeder Stelle des Textes und nimmt ihn aus dem Inhalt (LLH-1754)', () => {
    expect(zeit('Pumpe läuft /zeit 1420')).toEqual({
      iso: '2026-10-17T12:20:00.000Z',
      rest: 'Pumpe läuft',
    });
    expect(zeit('Pumpe /zeit 1420 läuft')).toEqual({
      iso: '2026-10-17T12:20:00.000Z',
      rest: 'Pumpe läuft',
    });
    // Beim Tippen: das Leerzeichen vor dem Befehl bleibt, dahinter geht es weiter.
    expect(zeit('Pumpe /zeit 1420 ')).toEqual({
      iso: '2026-10-17T12:20:00.000Z',
      rest: 'Pumpe ',
    });
    expect(zeit('Lage\n/zeit 1420 ruhig')).toEqual({
      iso: '2026-10-17T12:20:00.000Z',
      rest: 'Lage\nruhig',
    });
  });

  it('nennt Anfang, Ende und Angabe eines Befehls mitten im Text (LLH-1754)', () => {
    expect(parseZeitBefehl('Pumpe /zeit 2590 läuft', o)).toMatchObject({
      ok: false,
      start: 6,
      ende: 17,
      angabe: { start: 12, end: 16 },
    });
  });

  it('liest die Uhrzeit in der Anzeigezone: kurz nach Mitternacht liegt 2350 am Vortag', () => {
    // 00:30 in Tokio am 18.10.; der Prozess läuft in Berlin.
    const tokio = { zone: 'Asia/Tokyo', jetzt: dayjs.utc('2026-10-17T15:30:00Z') };
    expect(zeit('/zeit 2350 Wache', tokio)).toEqual({
      iso: '2026-10-17T14:50:00.000Z',
      rest: 'Wache',
    });
  });
});

describe('zukunftsVerstoss (LLH-1088, seit LLH-2276 ungewöhnlich statt verboten)', () => {
  const jetzt = dayjs.utc('2026-10-17T12:20:00Z');

  it('lässt 60 s Uhrenspiel zu und nennt darüber den Abstand', () => {
    expect(zukunftsVerstoss({}, jetzt)).toBeNull();
    expect(zukunftsVerstoss({ ereigniszeit: jetzt.subtract(4, 'hour') }, jetzt)).toBeNull();
    expect(zukunftsVerstoss({ ereigniszeit: jetzt.add(60, 'second') }, jetzt)).toBeNull();
    expect(zukunftsVerstoss({ ereigniszeit: jetzt.add(61, 'second') }, jetzt)).toBe(
      'liegt 1 min in der Zukunft',
    );
    // Tippfehler 1820 statt 1420.
    expect(zukunftsVerstoss({ ereigniszeit: jetzt.add(4, 'hour') }, jetzt)).toBe(
      'liegt 4 h in der Zukunft',
    );
    expect(zukunftsVerstoss({ ereigniszeit: jetzt.add(26, 'hour') }, jetzt)).toBe(
      'liegt 1 d 02 h in der Zukunft',
    );
  });
});

describe('Feldzeile (kwc2yszv)', () => {
  it('hatFormatierung erkennt Auszeichnung, Liste und Verweis, nicht reinen Text', () => {
    expect(hatFormatierung('Pumpe läuft')).toBe(false);
    expect(hatFormatierung('Lage 1/2 ruhig - Abschnitt Nord')).toBe(false);
    expect(hatFormatierung('**Achtung** Gas')).toBe(true);
    expect(hatFormatierung('- Pumpe 1\n- Pumpe 2')).toBe(true);
    expect(hatFormatierung('1. erstens')).toBe(true);
    expect(hatFormatierung('siehe [Plan](https://x.de)')).toBe(true);
    expect(hatFormatierung('# Lage')).toBe(true);
    expect(hatFormatierung('`Code`')).toBe(true);
  });

  it('nachtragMinuten: ab einer Minute vor jetzt, sonst null', () => {
    const jetzt = dayjs.utc('2026-11-13T18:26:00Z');
    expect(nachtragMinuten(undefined, jetzt)).toBeNull();
    expect(nachtragMinuten(dayjs.utc('2026-11-13T18:25:30Z'), jetzt)).toBeNull();
    expect(nachtragMinuten(dayjs.utc('2026-11-13T18:12:00Z'), jetzt)).toBe(14);
    expect(nachtragMinuten(dayjs.utc('2026-11-13T18:30:00Z'), jetzt)).toBeNull();
  });

  it('nachtragHinweis nennt Minuten, ab einer Stunde Stunden und Minuten', () => {
    expect(nachtragHinweis(14)).toBe('Nachtrag · Ereignis vor 14 min');
    expect(nachtragHinweis(75)).toBe('Nachtrag · Ereignis vor 1 h 15 min');
    expect(nachtragHinweis(120)).toBe('Nachtrag · Ereignis vor 2 h');
  });

  it('fehlendeSeiten nennt beide fehlenden Seiten in Feldfolge', () => {
    expect(fehlendeSeiten({})).toEqual(['von', 'an']);
    expect(fehlendeSeiten({ von: 'ELW 1' })).toEqual(['an']);
    expect(fehlendeSeiten({ von: 'ELW 1', an: 'S2' })).toEqual([]);
  });
});

describe('parseNurBefehl (LLH-1754): ein Text nur aus einem Befehl wird nie gesendet', () => {
  it('erkennt einen Typbefehl ohne Leerzeichen', () => {
    expect(parseNurBefehl('/lage')).toEqual({ art: 'typ', typ: 'lage' });
    expect(parseNurBefehl('  /anordnung  ')).toEqual({ art: 'typ', typ: 'anordnung' });
  });

  it('erkennt ein Feld an seinen Stichwörtern', () => {
    expect(parseNurBefehl('/zeit')).toEqual({ art: 'feld', feld: 'ereigniszeit' });
    expect(parseNurBefehl('/von')).toEqual({ art: 'feld', feld: 'von' });
    expect(parseNurBefehl('/Empfänger')).toEqual({ art: 'feld', feld: 'an' });
    expect(parseNurBefehl('/funk')).toEqual({ art: 'feld', feld: 'meldeweg' });
  });

  it('nennt ein unbekanntes Wort und ein nacktes „/“', () => {
    expect(parseNurBefehl('/xyz')).toEqual({ art: 'unbekannt', befehl: '/xyz' });
    expect(parseNurBefehl('/')).toEqual({ art: 'unbekannt', befehl: '/' });
  });

  it('ein nicht erlaubter Typ ist kein Befehl', () => {
    expect(parseNurBefehl('/anordnung', TYP_BEFEHLE_MITARBEIT)).toEqual({
      art: 'unbekannt',
      befehl: '/anordnung',
    });
  });

  it('Text mit mehr als dem Befehl ist kein reiner Befehl', () => {
    expect(parseNurBefehl('/lage ruhig')).toBeNull();
    expect(parseNurBefehl('Pumpe /von')).toBeNull();
    expect(parseNurBefehl('1/2')).toBeNull();
    expect(parseNurBefehl('')).toBeNull();
  });
});
