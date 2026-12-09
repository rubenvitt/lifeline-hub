import { describe, expect, it } from 'vitest';
import { PERSON_NAME_MAX } from '../api/eingabegrenzen';
import type { Uhs } from '../api/types';
import {
  ANLASS_KUERZEL,
  MASSNAHME_KUERZEL,
  SICHTUNG_BUCHSTABEN,
  VERMISST_KUERZEL,
  anlassAus,
  befehlModus,
  befehlZuVorbelegung,
  massnahmeAus,
  loeseBefehl,
  loeseUhsAuf,
  nameAus,
  parsePersonBefehl,
} from './personBefehl';

/**
 * Der Parser der Betroffenen-Zeile. Jede Aussage über ein Kürzel steht mit ihrer Gegenhälfte,
 * sonst wäre ein Parser grün, der alles als Namen oder alles als Kürzel führt.
 */

function uhs(id: number, bezeichnung: string, extra: Partial<Uhs> = {}): Uhs {
  return {
    id,
    einsatz_id: 1,
    bezeichnung,
    typ: 'uhs',
    status: 'aktiv',
    erfasst_at: '2026-05-27 09:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-05-27 09:00:00',
    geaendert_von: 1,
    ...extra,
  } as Uhs;
}

describe('parsePersonBefehl — das Beispiel des Entwurfs', () => {
  it('zerlegt „Kowalski, Anna w 34 sk3" in Name, Geschlecht+Alter und Sichtung', () => {
    const b = parsePersonBefehl('Kowalski, Anna w 34 sk3');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe).toEqual({
      name: 'Kowalski',
      vorname: 'Anna',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      sichtung: 'sk3',
    });
    expect(b.teile.map((t) => t.art)).toEqual(['name', 'geschlecht', 'sichtung']);
    expect(b.teile[1]).toMatchObject({ text: 'w 34', alter: 34 });
  });

  it('ist reihenfolgeunabhängig', () => {
    const a = parsePersonBefehl('sk3 w 34 Kowalski, Anna');
    const b = parsePersonBefehl('w 34 Kowalski, Anna sk3');
    expect(a.eingabe).toEqual(b.eingabe);
    expect(a.eingabe).toEqual(parsePersonBefehl('Kowalski, Anna w 34 sk3').eingabe);
    // Der Name steht als EIN Teil an seiner ersten Stelle.
    expect(a.teile.map((t) => t.art)).toEqual(['sichtung', 'geschlecht', 'name']);
  });
});

describe('Name', () => {
  it('trennt „Nachname, Vorname" am Komma', () => {
    expect(nameAus('Kowalski, Anna')).toEqual({ name: 'Kowalski', vorname: 'Anna' });
    expect(nameAus('von der Heide, Eva Maria')).toEqual({
      name: 'von der Heide',
      vorname: 'Eva Maria',
    });
  });

  it('führt ohne Komma alles als Nachnamen', () => {
    expect(nameAus('Kowalski')).toEqual({ name: 'Kowalski', vorname: null });
  });

  it('kennt „unbekannt" und „?" als ausdrücklich keinen Namen', () => {
    expect(parsePersonBefehl('unbekannt m ~50 sk1').eingabe).toEqual({
      geschlecht: 'maennlich',
      alter_geschaetzt: 50,
      sichtung: 'sk1',
    });
    expect(nameAus('?')).toEqual({ name: null, vorname: null });
  });

  it('behält einen einzelnen Namensteil (Vorname ohne Nachnamen)', () => {
    expect(nameAus(', Anna')).toEqual({ name: null, vorname: 'Anna' });
  });
});

describe('Geschlecht und Alter', () => {
  it.each([
    ['w 34', 'weiblich', 34],
    ['m ~50', 'maennlich', 50],
    ['d 7', 'divers', 7],
    ['W34', 'weiblich', 34],
    ['m~50', 'maennlich', 50],
  ])('„%s" → %s, %i Jahre', (text, geschlecht, alter) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe).toEqual({ geschlecht, alter_geschaetzt: alter });
    expect(b.probleme).toEqual([]);
  });

  it('nimmt Geschlecht ohne Alter und Alter ohne Geschlecht', () => {
    expect(parsePersonBefehl('Meier w').eingabe).toEqual({ name: 'Meier', geschlecht: 'weiblich' });
    expect(parsePersonBefehl('Meier ~8').eingabe).toEqual({ name: 'Meier', alter_geschaetzt: 8 });
  });

  it('führt ein Wort mit mehr als einem Buchstaben nicht als Geschlecht', () => {
    // Gegenhälfte: „Mw" oder „mw" sind Namensteile, keine Kürzel.
    expect(parsePersonBefehl('Mw').eingabe).toEqual({ name: 'Mw' });
  });

  it('meldet ein Alter außerhalb 0–120 und sendet dann nicht', () => {
    expect(parsePersonBefehl('w 200').probleme).toEqual(['Alter außerhalb 0–120 („w 200")']);
    expect(parsePersonBefehl('150').probleme).toHaveLength(1);
  });

  it('meldet doppelte Angaben', () => {
    expect(parsePersonBefehl('w 34 m').probleme).toEqual(['Geschlecht doppelt angegeben („m")']);
    expect(parsePersonBefehl('34 40').probleme).toEqual(['Alter doppelt angegeben („40")']);
  });
});

describe('Sichtung', () => {
  it.each([
    ['sk1', 'sk1'],
    ['sk2', 'sk2'],
    ['sk3', 'sk3'],
    ['sk4', 'sk4'],
    ['skt', 'tot'],
    ['sku', 'unverletzt'],
    ['SK1', 'sk1'],
    ['SKIII', 'sk3'],
    ['SK III', 'sk3'],
    ['sk iv', 'sk4'],
    ['SK 2', 'sk2'],
    ['SK I', 'sk1'],
  ])('„%s" → %s', (text, kategorie) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe).toEqual({ sichtung: kategorie });
    expect(b.teile).toEqual([{ art: 'sichtung', text, wert: kategorie }]);
  });

  it('der Hinweis liest die Buchstaben-Kürzel aus derselben Quelle, die der Parser erkennt (LFH-948)', () => {
    expect(SICHTUNG_BUCHSTABEN).toEqual([
      { kuerzel: 'skt', kategorie: 'tot' },
      { kuerzel: 'sku', kategorie: 'unverletzt' },
    ]);
    for (const { kuerzel, kategorie } of SICHTUNG_BUCHSTABEN) {
      expect(parsePersonBefehl(kuerzel).eingabe).toEqual({ sichtung: kategorie });
    }
  });

  it.each(['sk5', 'skx', 'skiiii', 'sk'])('führt „%s" NICHT als Sichtung', (text) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe.sichtung).toBeUndefined();
  });

  it('meldet eine zweite Sichtung, statt die erste still zu überschreiben', () => {
    const b = parsePersonBefehl('sk1 sk3');
    expect(b.eingabe.sichtung).toBe('sk1');
    expect(b.probleme).toEqual(['Sichtung doppelt angegeben („sk3")']);
  });
});

describe('Anlass (LLH-1566)', () => {
  it.each([
    ['!intox', 'intoxikation'],
    ['!verl', 'verletzung'],
    ['!Trauma', 'verletzung'],
    ['!intern', 'internistisch'],
    ['!neuro', 'neurologisch'],
    ['!hitze', 'hitze_kaelte'],
    ['!Kälte', 'hitze_kaelte'],
    ['!stich', 'allergie'],
    ['!psych', 'psychisch'],
    ['!sonst', 'sonstiges'],
  ])('„%s" → %s', (text, anlass) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe).toEqual({ anlass });
    expect(b.teile).toEqual([{ art: 'anlass', text, wert: anlass }]);
    expect(b.probleme).toEqual([]);
  });

  it('jedes Kürzel der Hinweiszeile führt zu seinem Anlass', () => {
    for (const [anlass, kuerzel] of Object.entries(ANLASS_KUERZEL)) {
      for (const k of kuerzel) expect(anlassAus(`!${k}`)).toBe(anlass);
    }
  });

  it('nimmt den Anlass neben Name und Sichtung', () => {
    const b = parsePersonBefehl('Kowalski, Anna w 34 sk2 !intox');
    expect(b.eingabe).toEqual({
      name: 'Kowalski',
      vorname: 'Anna',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      sichtung: 'sk2',
      anlass: 'intoxikation',
    });
  });

  it('meldet ein unbekanntes Kürzel und führt es nicht als Namen', () => {
    const b = parsePersonBefehl('Bauer !blau');
    expect(b.eingabe).toEqual({ name: 'Bauer' });
    expect(b.probleme).toEqual(['Unbekannter Anlass („!blau")']);
  });

  it('meldet einen zweiten Anlass, statt den ersten still zu überschreiben', () => {
    const b = parsePersonBefehl('!intox !verl');
    expect(b.eingabe.anlass).toBe('intoxikation');
    expect(b.probleme).toEqual(['Anlass doppelt angegeben („!verl")']);
  });

  it('beendet einen „@“-Suchtext am Anlass', () => {
    const b = parsePersonBefehl('Bauer @Weserstadion !hitze');
    expect(b.uhsSuche).toBe('Weserstadion');
    expect(b.eingabe.anlass).toBe('hitze_kaelte');
  });
});

describe('Leichter Fall: Maßnahmen und Entlassung (LLH-1572)', () => {
  it('nimmt Maßnahmen und Entlassung in EINE Eingabe, Status betroffen', () => {
    const b = parsePersonBefehl('!hitze +kuehl +lager >entl');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe).toEqual({
      anlass: 'hitze_kaelte',
      massnahmen: ['kuehlung', 'lagerung'],
      entlassen: true,
      status: 'betroffen',
    });
    expect(b.teile.map((t) => t.art)).toEqual(['anlass', 'massnahme', 'massnahme', 'entlassen']);
  });

  it('kennt jedes Kürzel der Liste, auch mit „ä“ und groß', () => {
    for (const [m, kuerzel] of Object.entries(MASSNAHME_KUERZEL)) {
      for (const k of kuerzel) expect(massnahmeAus(`+${k}`)).toBe(m);
    }
    expect(massnahmeAus('+Wärme')).toBe('waermeerhalt');
    expect(massnahmeAus('+blau')).toBeNull();
  });

  it('Maßnahmen ohne Entlassung bleiben eine gewöhnliche Anlage', () => {
    const b = parsePersonBefehl('Bauer +wunde');
    expect(b.eingabe).toEqual({ name: 'Bauer', massnahmen: ['wundversorgung'] });
    expect(b.probleme).toEqual([]);
  });

  it('meldet Unbekanntes und Doppeltes, statt es als Namen zu führen', () => {
    const b = parsePersonBefehl('!verl +kuehl +kuehl +blau >heim >entl >ent');
    expect(b.eingabe).toEqual({
      anlass: 'verletzung',
      massnahmen: ['kuehlung'],
      entlassen: true,
      status: 'betroffen',
    });
    expect(b.probleme).toEqual([
      'Maßnahme doppelt angegeben („+kuehl")',
      'Unbekannte Maßnahme („+blau")',
      'Unbekannter Verbleib („>heim")',
      'Entlassung doppelt angegeben („>ent")',
    ]);
  });

  it('verlangt zur Entlassung den Anlass', () => {
    const b = parsePersonBefehl('+kuehl >entl');
    expect(b.probleme).toEqual(['Entlassung ohne Anlass („!…“ fehlt)']);
  });

  it('beendet einen „@“-Suchtext an Maßnahme und Entlassung', () => {
    const b = parsePersonBefehl('!hitze @UHS Bühne +kuehl >entl');
    expect(b.uhsSuche).toBe('UHS Bühne');
    expect(b.eingabe.massnahmen).toEqual(['kuehlung']);
    expect(b.eingabe.entlassen).toBe(true);
  });
});

describe('Koordinate und Unerkanntes', () => {
  it('liest „#lat/lon“ als Koordinate im Spec-Szenario (LFH-613)', () => {
    const b = parsePersonBefehl('Kowalski, Anna w 34 sk3 #52.2691/9.1342');
    expect(b.probleme).toEqual([]);
    expect(b.teile).toContainEqual({
      art: 'koordinate',
      text: '#52.2691/9.1342',
      lat: 52.2691,
      lon: 9.1342,
    });
    expect(b.eingabe).toEqual({
      name: 'Kowalski',
      vorname: 'Anna',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      sichtung: 'sk3',
      antreff_lat: 52.2691,
      antreff_lon: 9.1342,
    });
  });

  it('nimmt das deutsche Dezimalkomma und Minus', () => {
    const b = parsePersonBefehl('Meier #-52,5/-9,25');
    expect(b.eingabe).toMatchObject({ name: 'Meier', antreff_lat: -52.5, antreff_lon: -9.25 });
    expect(b.probleme).toEqual([]);
  });

  it.each(['#52.2691', '#95/9', '#52/200', '#', '#abc/9'])(
    'schluckt ein unbrauchbares „%s“ nicht als Namen, sondern meldet es',
    (wort) => {
      const b = parsePersonBefehl(`Kowalski ${wort} sk3`);
      expect(b.eingabe.name).toBe('Kowalski');
      expect(b.eingabe).not.toHaveProperty('antreff_lat');
      expect(b.eingabe).not.toHaveProperty('antreff_lon');
      expect(b.teile).toContainEqual(expect.objectContaining({ art: 'unerkannt', text: wort }));
      expect(b.probleme).toHaveLength(1);
      expect(b.probleme[0]).toMatch(/^Koordinate unbrauchbar/);
    },
  );

  it('meldet eine zweite Koordinate, statt die erste still zu überschreiben', () => {
    const b = parsePersonBefehl('Kowalski #52.1/9.3 #53/10');
    expect(b.eingabe).toMatchObject({ antreff_lat: 52.1, antreff_lon: 9.3 });
    expect(b.probleme).toEqual(['Koordinate doppelt angegeben („#53/10")']);
  });

  it('beendet einen „@“-Suchtext an der Koordinate', () => {
    const b = parsePersonBefehl('Bauer @Weserstadion #52.1/9.3');
    expect(b.uhsSuche).toBe('Weserstadion');
    expect(b.eingabe).toMatchObject({ antreff_lat: 52.1, antreff_lon: 9.3 });
  });

  it('bringt die Koordinate durch loeseBefehl in die Anlage', () => {
    const e = loeseBefehl(parsePersonBefehl('Kowalski #52.2691/9.1342'), []);
    expect(e).toEqual({
      ok: true,
      eingabe: { name: 'Kowalski', antreff_lat: 52.2691, antreff_lon: 9.1342 },
      uhs: null,
    });
  });

  it('ist bei nur Leerraum leer und ohne Problem', () => {
    const b = parsePersonBefehl('   ');
    expect(b.leer).toBe(true);
    expect(b.probleme).toEqual([]);
    expect(b.teile).toEqual([]);
  });
});

describe('Unfallhilfsstelle', () => {
  it('nimmt nach „@" alle Wörter bis zum nächsten Kürzel', () => {
    const b = parsePersonBefehl('Bauer, Lena @UHS Weserstadion w 8 sk3');
    expect(b.uhsSuche).toBe('UHS Weserstadion');
    expect(b.eingabe).toEqual({
      name: 'Bauer',
      vorname: 'Lena',
      geschlecht: 'weiblich',
      alter_geschaetzt: 8,
      sichtung: 'sk3',
    });
  });

  it('führt Zahlen in der Bezeichnung als Teil des Namens der Stelle', () => {
    const b = parsePersonBefehl('@UHS 2 sk3');
    expect(b.uhsSuche).toBe('UHS 2');
    expect(b.eingabe).toEqual({ sichtung: 'sk3' });
  });

  it('meldet ein nacktes „@"', () => {
    expect(parsePersonBefehl('Meier @').probleme).toEqual([
      '„@" ohne Bezeichnung der Unfallhilfsstelle',
    ]);
  });
});

describe('loeseUhsAuf', () => {
  const liste = [
    uhs(1, 'Weserstadion'),
    uhs(2, 'UHS Nord'),
    uhs(3, 'UHS Nordhafen'),
    uhs(4, 'Altstadt', { status: 'aufgeloest' }),
  ];

  it('trifft eindeutig, auch mit oder ohne „UHS"', () => {
    expect(loeseUhsAuf('weserstadion', liste)).toEqual({ uhs: liste[0] });
    expect(loeseUhsAuf('UHS Weserstadion', liste)).toEqual({ uhs: liste[0] });
    expect(loeseUhsAuf('weser', liste)).toEqual({ uhs: liste[0] });
  });

  it('bevorzugt den exakten Treffer vor dem Teilwort', () => {
    // „Nord" steckt in beiden, heißt aber genau eine.
    expect(loeseUhsAuf('Nord', liste)).toEqual({ uhs: liste[1] });
  });

  it('rät bei Mehrdeutigkeit nicht', () => {
    expect(loeseUhsAuf('Nor', liste)).toEqual({
      problem: '„Nor" ist mehrdeutig (2 Unfallhilfsstellen)',
    });
  });

  it('bietet eine aufgelöste Stelle nicht an', () => {
    expect(loeseUhsAuf('Altstadt', liste)).toEqual({
      problem: 'Keine Unfallhilfsstelle „Altstadt"',
    });
  });
});

describe('loeseBefehl', () => {
  const liste = [uhs(7, 'Weserstadion')];

  it('setzt uhs_id im selben Anlagesatz', () => {
    const e = loeseBefehl(parsePersonBefehl('Kowalski sk3 @Weser'), liste);
    expect(e).toEqual({
      ok: true,
      eingabe: { name: 'Kowalski', sichtung: 'sk3', uhs_id: 7 },
      uhs: liste[0],
    });
  });

  it('sendet ohne „@" kein uhs_id', () => {
    const e = loeseBefehl(parsePersonBefehl('Kowalski sk3'), liste);
    expect(e.ok && e.eingabe).not.toHaveProperty('uhs_id');
  });

  it('sendet bei unbekannter Stelle nicht', () => {
    expect(loeseBefehl(parsePersonBefehl('Kowalski @Mars'), liste)).toEqual({
      ok: false,
      probleme: ['Keine Unfallhilfsstelle „Mars"'],
    });
  });

  // Eine eigene Rolle ohne Schreibrecht in Unfallhilfsstellen (LLH-2525): die Anlage mit `uhs_id`
  // lehnte der Server ab; `@` ist dann ein Problem mit dem Grund, ohne `@` geht es weiter.
  it('ohne Schreibrecht in der UHS: „@“ nennt den Grund und sendet nicht', () => {
    const grund = 'ohne Schreibrecht in Unfallhilfsstellen';
    expect(loeseBefehl(parsePersonBefehl('Kowalski @Weser'), liste, grund)).toEqual({
      ok: false,
      probleme: [grund],
    });
    expect(loeseBefehl(parsePersonBefehl('Kowalski sk3'), liste, grund).ok).toBe(true);
  });

  it('liefert für leere Eingabe „nicht senden" OHNE Grund', () => {
    expect(loeseBefehl(parsePersonBefehl(''), liste)).toEqual({ ok: false, probleme: [] });
  });

  it('sendet eine Person ganz ohne Angaben außer der Sichtung', () => {
    // An der Aufnahme ist die Kategorie oft das Einzige, was man weiß.
    expect(loeseBefehl(parsePersonBefehl('sk1'), liste)).toEqual({
      ok: true,
      eingabe: { sichtung: 'sk1' },
      uhs: null,
    });
  });
});

/**
 * Grenze von Name und Vorname (LLH-1329): die Schnellerfassung prüft die Länge VOR dem Senden und
 * vor der Warteschlange, mit dem Wortlaut des Servers; gekürzt wird nie. Als Paar mit der Grenze
 * selbst, sonst wäre auch ein Parser grün, der jeden Namen ablehnt. Mutationsprobe: die Prüfung
 * in `parsePersonBefehl` entfernt → das Problem fehlt, und die Zeile sendet.
 */
describe('Name und Vorname an der Grenze (LLH-1329)', () => {
  const lang = (n: number) => 'x'.repeat(n);

  it('nimmt genau die Grenze an', () => {
    const b = parsePersonBefehl(`${lang(PERSON_NAME_MAX)}, ${lang(PERSON_NAME_MAX)}`);
    expect(b.probleme).toEqual([]);
    expect(b.eingabe.name).toHaveLength(PERSON_NAME_MAX);
  });

  it('meldet ein Zeichen mehr je Feld und kürzt nicht', () => {
    const name = parsePersonBefehl(lang(PERSON_NAME_MAX + 1));
    expect(name.probleme).toEqual([`Name darf höchstens ${PERSON_NAME_MAX} Zeichen lang sein`]);
    expect(name.eingabe.name).toHaveLength(PERSON_NAME_MAX + 1);
    const vorname = parsePersonBefehl(`Kowalski, ${lang(PERSON_NAME_MAX + 1)} w 34`);
    expect(vorname.probleme).toEqual([
      `Vorname darf höchstens ${PERSON_NAME_MAX} Zeichen lang sein`,
    ]);
    expect(loeseBefehl(vorname, []).ok).toBe(false);
  });
});

describe('Farbe als Sichtung (LLH-1767)', () => {
  it.each([
    ['rot', 'sk1'],
    ['gelb', 'sk2'],
    ['grün', 'sk3'],
    ['gruen', 'sk3'],
    ['blau', 'sk4'],
    ['Rot', 'sk1'],
    ['GRÜN', 'sk3'],
  ])('„%s" → %s', (text, kategorie) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe).toEqual({ sichtung: kategorie });
    expect(b.teile).toEqual([{ art: 'sichtung', text, wert: kategorie }]);
  });

  it('führt „schwarz" und „weiß" NICHT als Sichtung (häufige Nachnamen)', () => {
    expect(parsePersonBefehl('schwarz').eingabe).toEqual({ name: 'schwarz' });
    expect(parsePersonBefehl('weiß').eingabe).toEqual({ name: 'weiß' });
  });

  it('lässt ein Farbwort am Komma im Namen („Grün, Anna", „Meier, Rot")', () => {
    expect(parsePersonBefehl('Grün, Anna w 34 rot').eingabe).toEqual({
      name: 'Grün',
      vorname: 'Anna',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      sichtung: 'sk1',
    });
    expect(parsePersonBefehl('Meier, Rot').eingabe).toEqual({ name: 'Meier', vorname: 'Rot' });
  });

  it('meldet Farbe und Kürzel zusammen als doppelte Sichtung', () => {
    expect(parsePersonBefehl('rot sk3').probleme).toEqual(['Sichtung doppelt angegeben („sk3")']);
  });
});

describe('„ca" vor dem Alter (LLH-1767)', () => {
  it.each(['ca 40', 'ca. 40', 'Ca 40', 'circa 40', 'ca40', 'ca.40'])('„%s" → 40 Jahre', (text) => {
    const b = parsePersonBefehl(text);
    expect(b.eingabe).toEqual({ alter_geschaetzt: 40 });
    expect(b.probleme).toEqual([]);
    expect(b.teile).toEqual([{ art: 'alter', text, wert: 40 }]);
  });

  it('nimmt „ca" auch hinter dem Geschlecht („m ca 40")', () => {
    const b = parsePersonBefehl('m ca 40');
    expect(b.eingabe).toEqual({ geschlecht: 'maennlich', alter_geschaetzt: 40 });
    expect(b.teile).toEqual([{ art: 'geschlecht', text: 'm ca 40', wert: 'maennlich', alter: 40 }]);
  });

  it('versteht „Mann ca 40 rot" als Name, Alter und Sichtung (der Fall aus der Analyse)', () => {
    const b = parsePersonBefehl('Mann ca 40 rot');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe).toEqual({ name: 'Mann', alter_geschaetzt: 40, sichtung: 'sk1' });
  });

  it('führt ein „ca" ohne folgende Zahl nicht als Alter', () => {
    // Gegenhälfte: „Ca" allein ist ein Name (und kein stilles Verschlucken).
    expect(parsePersonBefehl('Ca').eingabe).toEqual({ name: 'Ca' });
  });

  it('meldet „ca 200" als Alter außerhalb 0–120', () => {
    expect(parsePersonBefehl('ca 200').probleme).toEqual(['Alter außerhalb 0–120 („ca 200")']);
  });
});

describe('Unerkannte Wörter (LLH-1767)', () => {
  it('nimmt nur den ersten zusammenhängenden Block freier Wörter als Namen', () => {
    const b = parsePersonBefehl('Mann ca 40 rot verwirrt');
    expect(b.eingabe.name).toBe('Mann');
    expect(b.teile).toContainEqual({
      art: 'unerkannt',
      text: 'verwirrt',
      grund: 'Nicht verstanden',
    });
    expect(b.probleme).toEqual(['„verwirrt" nicht verstanden']);
  });

  it('fasst einen späteren Block zu EINEM unerkannten Teil zusammen', () => {
    const b = parsePersonBefehl('Kowalski w 34 Anna Maria sk3');
    expect(b.eingabe.name).toBe('Kowalski');
    expect(b.teile.map((t) => t.art)).toEqual(['name', 'geschlecht', 'unerkannt', 'sichtung']);
    expect(b.probleme).toEqual(['„Anna Maria" nicht verstanden']);
  });

  it('lässt einen Namen hinter den Kürzeln gelten, wenn er der einzige Block ist', () => {
    // Gegenhälfte: die Reihenfolge bleibt frei (siehe „ist reihenfolgeunabhängig").
    const b = parsePersonBefehl('sk3 w 34 Kowalski, Anna');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe.name).toBe('Kowalski');
  });

  it('sperrt das Senden, solange ein Wort nicht verstanden ist', () => {
    expect(loeseBefehl(parsePersonBefehl('Mann rot verwirrt'), [])).toEqual({
      ok: false,
      probleme: ['„verwirrt" nicht verstanden'],
    });
  });
});

describe('Vermisst melden über die Kurzeingabe (LLH-2302)', () => {
  it('legt mit „>verm“ eine vermisste Person an, Status wie aus der Maske', () => {
    const b = parsePersonBefehl('Kowalski, Anna w 34 >verm');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe).toEqual({
      name: 'Kowalski',
      vorname: 'Anna',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      status: 'vermisst',
    });
    expect(b.teile.map((t) => t.art)).toEqual(['name', 'geschlecht', 'vermisst']);
    expect(befehlModus(b)).toBe('vermisst');
  });

  it('kennt jedes Kürzel, auch groß; ohne Kürzel bleibt es eine gewöhnliche Anlage', () => {
    for (const k of VERMISST_KUERZEL) {
      expect(parsePersonBefehl(`Bauer >${k.toUpperCase()}`).eingabe.status).toBe('vermisst');
    }
    const ohne = parsePersonBefehl('Bauer w 34');
    expect(ohne.eingabe.status).toBeUndefined();
    expect(befehlModus(ohne)).toBe('erfassen');
    // Das bloße Wort ist kein Kürzel: es bleibt Teil des Namens.
    expect(parsePersonBefehl('Vermisst').eingabe).toEqual({ name: 'Vermisst' });
  });

  it('nimmt die Koordinate als letzten bekannten Ort mit', () => {
    const b = parsePersonBefehl('Meier >verm #52.2691/9.1342');
    expect(b.probleme).toEqual([]);
    expect(b.eingabe).toEqual({
      name: 'Meier',
      antreff_lat: 52.2691,
      antreff_lon: 9.1342,
      status: 'vermisst',
    });
  });

  it('nennt jede Angabe einer angetroffenen Person als Problem, statt zu senden', () => {
    const b = parsePersonBefehl('Meier sk3 !verl +kuehl >entl @Turnhalle >verm');
    expect(b.probleme).toEqual([
      '„sk3“ geht nicht mit vermisst',
      '„!verl“ geht nicht mit vermisst',
      '„+kuehl“ geht nicht mit vermisst',
      '„>entl“ geht nicht mit vermisst',
      '„@Turnhalle“ geht nicht mit vermisst',
    ]);
    expect(loeseBefehl(b, []).ok).toBe(false);
  });

  it('verlangt wie die Maske mindestens eine Angabe zur Person', () => {
    expect(parsePersonBefehl('>verm').probleme).toEqual(['Vermisstmeldung ohne Angabe zur Person']);
    expect(parsePersonBefehl('unbekannt >verm').probleme).toEqual([
      'Vermisstmeldung ohne Angabe zur Person',
    ]);
    // Gegenhälfte: jede einzelne Angabe genügt.
    for (const zeile of ['Bauer >verm', 'm >verm', '~50 >verm', '>verm #52.1/9.2']) {
      expect(parsePersonBefehl(zeile).probleme).toEqual([]);
    }
  });

  it('meldet ein doppeltes „>verm“', () => {
    const b = parsePersonBefehl('Bauer >verm >vermisst');
    expect(b.probleme).toEqual(['Vermisst doppelt angegeben („>vermisst“)']);
  });

  it('belegt „Vermisst melden“ ohne Sichtung und Anlass vor', () => {
    const b = parsePersonBefehl('Kowalski w 34 sk3 !verl >verm #52.1/9.2');
    expect(befehlZuVorbelegung(b)).toEqual({
      name: 'Kowalski',
      geschlecht: 'weiblich',
      alter_geschaetzt: 34,
      punkt: { lat: 52.1, lon: 9.2 },
    });
    // Gegenhälfte: ohne „>verm“ gehen Sichtung und Anlass mit.
    expect(befehlZuVorbelegung(parsePersonBefehl('Kowalski sk3 !verl'))).toEqual({
      name: 'Kowalski',
      sichtung: 'sk3',
      anlass: 'verletzung',
    });
  });
});
