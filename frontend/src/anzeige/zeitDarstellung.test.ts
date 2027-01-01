import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { mitProzessZone } from '../test/prozessZone';
import { mitVorgehenderGeraeteuhr } from '../test/vorgehendeUhr';
import {
  stunde,
  datum,
  kalendertag,
  kalenderdatumLang,
  tagUndUhrzeit,
  leereUhrzeit,
  MONATE_DTG,
  uhrzeit,
  uhrzeitOhneDatum,
  wirksameZeitdarstellung,
  zeitKurz,
  zeitMitTagwort,
  zeitpunkt,
  zeitraumVonBis,
  ueberMonatsgrenze,
  tagAusgeschrieben,
  zeitMitWochentag,
} from './zeitDarstellung';
import type { AnzeigeKonventionen } from './format';

dayjs.extend(utc);

const BERLIN = 'Europe/Berlin';
const taktisch: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'taktisch' };
const datumUhrzeit: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'datum_uhrzeit' };

/** 10.10.2026 14:30 Europe/Berlin (Sommerzeit, UTC+2). */
const WERT = '2026-10-10 12:30:00';
/** Am selben Tag in Berlin, später. */
const JETZT_HEUTE = dayjs.utc('2026-10-10 16:00:00');
/** Am Vortag desselben Werts: 09.10.2026 14:30 Berlin. */
const WERT_VORTAG = '2026-10-09 12:30:00';

// Die Prozesszone (= Browserzone im Test) ist UTC, die Anzeigezone Berlin: so fiele jede Stelle
// auf, die in der Browserzone rechnet (`test/prozessZone.ts`).
describe('Zeitdarstellung — drei Rollen (LLH-1053, Spec `zeitdarstellung`)', () => {
  mitProzessZone('UTC');

  describe('taktisch (Vorgabe)', () => {
    it('Zeitpunkt ist die volle DTG: Tag, Uhrzeit, Monat klein, Jahr zweistellig', () => {
      expect(zeitpunkt(WERT, taktisch)).toBe('101430okt26');
    });
    it('Kurz: heute nur die Uhrzeit, am Vortag Tag und Uhrzeit', () => {
      expect(zeitKurz(WERT, taktisch, JETZT_HEUTE)).toBe('1430');
      expect(zeitKurz(WERT_VORTAG, taktisch, JETZT_HEUTE)).toBe('091430');
    });
    it('Uhrzeit ohne Doppelpunkt', () => {
      expect(uhrzeit(WERT, taktisch)).toBe('1430');
    });
    it('ohne gesetzte Darstellung gilt taktisch', () => {
      expect(zeitpunkt(WERT, { zeitzone: BERLIN })).toBe('101430okt26');
      expect(zeitpunkt(WERT, { zeitzone: BERLIN, zeitdarstellung: null })).toBe('101430okt26');
    });
  });

  describe('Datum und Uhrzeit', () => {
    it('Zeitpunkt `10.10.26 14:30`', () => {
      expect(zeitpunkt(WERT, datumUhrzeit)).toBe('10.10.26 14:30');
    });
    it('Kurz: heute `14:30`, am Vortag `09.10. 14:30`', () => {
      expect(zeitKurz(WERT, datumUhrzeit, JETZT_HEUTE)).toBe('14:30');
      expect(zeitKurz(WERT_VORTAG, datumUhrzeit, JETZT_HEUTE)).toBe('09.10. 14:30');
    });
    it('Uhrzeit `14:30`', () => {
      expect(uhrzeit(WERT, datumUhrzeit)).toBe('14:30');
    });
  });

  it('die Monatskürzel nach E1: klein, drei Buchstaben, ohne Umlaut', () => {
    expect(MONATE_DTG).toEqual([
      'jan',
      'feb',
      'mrz',
      'apr',
      'mai',
      'jun',
      'jul',
      'aug',
      'sep',
      'okt',
      'nov',
      'dez',
    ]);
    // Je Monat der 15., 10:00 UTC — weit weg von jeder Tages- oder Zonengrenze.
    const kuerzel = Array.from({ length: 12 }, (_, i) =>
      zeitpunkt(`2026-${String(i + 1).padStart(2, '0')}-15 10:00:00`, taktisch).slice(6, 9),
    );
    expect(kuerzel).toEqual([...MONATE_DTG]);
  });

  it('Monatswechsel: der Monat folgt der Anzeigezone, nicht UTC', () => {
    // 31.10. 23:30 UTC ist in Berlin (Winterzeit, UTC+1) schon der 1. November.
    expect(zeitpunkt('2026-10-31 23:30:00', taktisch)).toBe('010030nov26');
    expect(zeitpunkt('2026-10-31 23:30:00', datumUhrzeit)).toBe('01.11.26 00:30');
  });

  it('Jahreswechsel: Tag, Monat und Jahr springen gemeinsam', () => {
    expect(zeitpunkt('2026-12-31 23:15:00', taktisch)).toBe('010015jan27');
    expect(zeitpunkt('2026-12-31 23:15:00', datumUhrzeit)).toBe('01.01.27 00:15');
    // „Heute“ über die Jahresgrenze: der 31.12. ist am 1.1. ein anderer Tag.
    const neujahr = dayjs.utc('2027-01-01 08:00:00');
    expect(zeitKurz('2026-12-31 20:00:00', taktisch, neujahr)).toBe('312100');
    expect(zeitKurz('2026-12-31 20:00:00', datumUhrzeit, neujahr)).toBe('31.12. 21:00');
  });

  it('Sommerzeitgrenze: die Uhrzeit folgt dem Versatz des Augenblicks', () => {
    // 29.03.2026: 01:00 UTC springt die Berliner Uhr von 02:00 auf 03:00.
    expect(zeitpunkt('2026-03-29 00:30:00', taktisch)).toBe('290130mrz26');
    expect(zeitpunkt('2026-03-29 01:30:00', taktisch)).toBe('290330mrz26');
    // 25.10.2026: die Stunde 02:00–03:00 kommt zweimal; die DTG zeigt beide gleich.
    expect(zeitpunkt('2026-10-25 00:30:00', taktisch)).toBe('250230okt26');
    expect(zeitpunkt('2026-10-25 01:30:00', taktisch)).toBe('250230okt26');
  });

  it('„heute“ wird in der Anzeigezone bestimmt, nicht in der Browserzone', () => {
    // Jetzt: 10.10. 22:30 UTC = 11.10. 00:30 Berlin. Wert: 10.10. 21:00 UTC = 10.10. 23:00 Berlin.
    // In UTC wären beide am 10.10.; in Berlin ist der Wert von gestern.
    const jetzt = dayjs.utc('2026-10-10 22:30:00');
    expect(zeitKurz('2026-10-10 21:00:00', taktisch, jetzt)).toBe('102300');
    expect(zeitKurz('2026-10-10 22:45:00', taktisch, jetzt)).toBe('0045');
  });

  it('nimmt auch einen dayjs-Wert', () => {
    expect(zeitpunkt(dayjs.utc(WERT), taktisch)).toBe('101430okt26');
  });

  it('leer bleibt leer', () => {
    expect(zeitpunkt(null, taktisch)).toBe('');
    expect(zeitKurz(undefined, datumUhrzeit)).toBe('');
    expect(uhrzeit('', taktisch)).toBe('');
  });

  it('Datum: der Tagesteil der DTG bzw. `10.10.26`, in der Anzeigezone (LLH-1061)', () => {
    expect(datum(WERT, taktisch)).toBe('10okt26');
    expect(datum(WERT, datumUhrzeit)).toBe('10.10.26');
    // 31.10. 23:30 UTC ist in Berlin schon der 01.11.
    expect(datum('2026-10-31 23:30:00', taktisch)).toBe('01nov26');
    expect(datum(null, taktisch)).toBe('');
  });

  it('Tag und Uhrzeit ohne Heute-Prüfung, unlesbar bleibt leer', () => {
    expect(tagUndUhrzeit(WERT, taktisch)).toBe('101430');
    expect(tagUndUhrzeit(WERT, datumUhrzeit)).toBe('10.10. 14:30');
    expect(tagUndUhrzeit('Unsinn', taktisch)).toBe('');
    expect(zeitpunkt('Unsinn', taktisch)).toBe('');
  });

  describe('Zeitraum mit Beginn und Ende (LLH-2425, LLH-2470)', () => {
    it('der Beginn nennt immer Monat und Jahr, das Ende im selben Monat nur Tag und Uhrzeit', () => {
      // 01.06.2027 08:00 bis 14.06.2027 08:00 Berlin: ohne Monat sähe eine Planung in sechs
      // Monaten aus wie eine nächste Woche.
      const [von, bis] = ['2027-06-01 06:00:00', '2027-06-14 06:00:00'];
      expect(zeitraumVonBis(von, bis, taktisch)).toBe('010800jun27–140800');
      expect(zeitraumVonBis(von, bis, datumUhrzeit)).toBe('01.06.27 08:00–14.06. 08:00');
    });

    it('über eine Monatsgrenze nennen beide Enden Monat und Jahr', () => {
      // 01.06.2027 08:00 bis 01.07.2027 08:00 Berlin: ohne Monat stünde „010800–010800“.
      const [von, bis] = ['2027-06-01 06:00:00', '2027-07-01 06:00:00'];
      expect(zeitraumVonBis(von, bis, taktisch)).toBe('010800jun27–010800jul27');
      expect(zeitraumVonBis(von, bis, datumUhrzeit)).toBe('01.06.27 08:00–01.07.27 08:00');
    });

    it('derselbe Monat in einem anderen Jahr zählt als Monatsgrenze', () => {
      const [von, bis] = ['2027-03-01 07:00:00', '2028-03-01 07:00:00'];
      expect(zeitraumVonBis(von, bis, taktisch)).toBe('010800mrz27–010800mrz28');
    });

    it('der Monat gilt in der Anzeigezone, nicht in UTC', () => {
      // 30.06.2027 23:30 UTC ist in Berlin schon der 01.07. 01:30: selber Monat wie das Ende.
      expect(zeitraumVonBis('2027-06-30 23:30:00', '2027-07-02 06:00:00', taktisch)).toBe(
        '010130jul27–020800',
      );
    });

    it('ein unlesbares Ende bleibt leer, der Rest steht', () => {
      expect(zeitraumVonBis('2027-06-01 06:00:00', 'Unsinn', taktisch)).toBe('010800jun27–');
      expect(zeitraumVonBis('Unsinn', '2027-06-01 06:00:00', taktisch)).toBe('–010800');
    });

    it('über eine Monatsgrenze: Monat oder Jahr verschieden, in der Anzeigezone', () => {
      expect(ueberMonatsgrenze('2027-06-01 06:00:00', '2027-06-30 06:00:00', taktisch)).toBe(false);
      expect(ueberMonatsgrenze('2027-06-01 06:00:00', '2027-07-01 06:00:00', taktisch)).toBe(true);
      expect(ueberMonatsgrenze('2027-03-01 07:00:00', '2028-03-01 07:00:00', taktisch)).toBe(true);
      // 30.06. 23:30 UTC ist in Berlin der 01.07.
      expect(ueberMonatsgrenze('2027-06-30 23:30:00', '2027-07-02 06:00:00', taktisch)).toBe(false);
      expect(ueberMonatsgrenze('2027-06-01 06:00:00', 'Unsinn', taktisch)).toBe(false);
    });
  });

  it('Kalendertag ohne Zone: der gespeicherte Tag bleibt der Tag', () => {
    expect(kalendertag('2026-03-29', taktisch)).toBe('29mrz26');
    expect(kalendertag('2026-03-29', datumUhrzeit)).toBe('29.03.26');
    expect(kalendertag('2026-03-29', { zeitzone: 'Pacific/Kiritimati' })).toBe('29mrz26');
    expect(kalendertag('', taktisch)).toBe('');
    expect(kalendertag('Unsinn', taktisch)).toBe('');
  });

  it('Uhrzeit ohne Datum (LLH-1437): die Rolle „Uhrzeit“ ohne Zone, `HH:MM` vom Server', () => {
    expect(uhrzeitOhneDatum('14:30', taktisch)).toBe('1430');
    expect(uhrzeitOhneDatum('14:30', datumUhrzeit)).toBe('14:30');
    expect(uhrzeitOhneDatum('06:30', {})).toBe('0630');
    // Keine Zonenrechnung: die Wanduhrzeit IST schon die Uhrzeit.
    expect(uhrzeitOhneDatum('06:30', { zeitzone: 'Pacific/Kiritimati' })).toBe('0630');
    expect(uhrzeitOhneDatum('', datumUhrzeit)).toBe('');
    expect(uhrzeitOhneDatum(null, taktisch)).toBe('');
    // Unlesbares wird nicht umgedeutet, sondern steht, wie es kam.
    expect(uhrzeitOhneDatum('abends', datumUhrzeit)).toBe('abends');
  });

  it('der Leerwert einer Zeitspalte hat die Ziffernbreite der Darstellung', () => {
    expect(leereUhrzeit(taktisch)).toBe('————');
    expect(leereUhrzeit(datumUhrzeit)).toBe('——:——');
    expect(leereUhrzeit({})).toBe('————');
  });

  it('eine ungültige Zone crasht nicht, sondern fällt auf die Browserzone (hier UTC)', () => {
    expect(zeitpunkt(WERT, { zeitzone: 'Müll/Quatsch' })).toBe('101230okt26');
  });
});

describe('wirksameZeitdarstellung — Gerät vor Einsatz vor Organisation vor Vorgabe', () => {
  it('nimmt die erste gesetzte Stufe', () => {
    expect(
      wirksameZeitdarstellung({ geraet: 'datum_uhrzeit', einsatz: 'taktisch', org: 'taktisch' }),
    ).toBe('datum_uhrzeit');
    expect(
      wirksameZeitdarstellung({ geraet: null, einsatz: 'datum_uhrzeit', org: 'taktisch' }),
    ).toBe('datum_uhrzeit');
    expect(wirksameZeitdarstellung({ geraet: null, einsatz: null, org: 'datum_uhrzeit' })).toBe(
      'datum_uhrzeit',
    );
    expect(wirksameZeitdarstellung({})).toBe('taktisch');
  });

  it('im Druck zählt das Gerät nie (E4: ein Ausdruck ist ein Dokument der Führungsstelle)', () => {
    expect(
      wirksameZeitdarstellung({ geraet: 'datum_uhrzeit', einsatz: null, org: null, druck: true }),
    ).toBe('taktisch');
    expect(
      wirksameZeitdarstellung({ geraet: 'taktisch', einsatz: 'datum_uhrzeit', druck: true }),
    ).toBe('datum_uhrzeit');
  });
});

describe('stunde — Achse eines Stundenverlaufs (LLH-1574)', () => {
  it('zweistellige Stunde der Anzeigezone, in beiden Darstellungen gleich', () => {
    expect(stunde('2026-06-11 12:20:00', { zeitzone: 'Europe/Berlin' })).toBe('14');
    expect(
      stunde('2026-06-11 00:05:00', {
        zeitzone: 'Asia/Kolkata',
        zeitdarstellung: 'datum_uhrzeit',
      }),
    ).toBe('05');
    expect(stunde(null, { zeitzone: 'Europe/Berlin' })).toBe('');
  });
});

describe('kalenderdatumLang — gespeicherter Datumsvorschlag (LLH-2174)', () => {
  mitProzessZone('UTC');

  it('TT.MM.JJJJ in der Anzeigezone, in beiden Darstellungen gleich', () => {
    // 30.11.2026 23:30 UTC ist in Berlin schon der 01.12.2026.
    const spaet = dayjs.utc('2026-11-30 23:30:00');
    expect(kalenderdatumLang(spaet, taktisch)).toBe('01.12.2026');
    expect(kalenderdatumLang(spaet, datumUhrzeit)).toBe('01.12.2026');
    expect(kalenderdatumLang('2026-11-30 22:59:00', taktisch)).toBe('30.11.2026');
  });

  it('ohne Zone in der Browserzone (hier UTC), leer und unlesbar bleiben leer', () => {
    expect(kalenderdatumLang('2026-11-30 23:30:00', {})).toBe('30.11.2026');
    expect(kalenderdatumLang(null, taktisch)).toBe('');
    expect(kalenderdatumLang('Unsinn', taktisch)).toBe('');
  });
});

describe('zeitKurz ohne `jetzt` nach der Serveruhr (LLH-2417)', () => {
  mitProzessZone('UTC');
  // Server 10.10. 23:58 Berlin, das Gerät geht 5 min vor und steht schon im 11.10.
  mitVorgehenderGeraeteuhr(Date.parse('2026-10-10T21:58:00Z'));

  it('„heute“ ist der Tag der Serveruhr, nicht der des Geräts', () => {
    expect(zeitKurz('2026-10-10 21:50:00', taktisch)).toBe('2350');
    expect(zeitKurz('2026-10-10 21:50:00', datumUhrzeit)).toBe('23:50');
  });
});

describe('zeitMitTagwort: an der Taste, die einen Zeitpunkt einträgt (LLH-2691)', () => {
  mitProzessZone('UTC');
  const jetzt = dayjs.utc('2026-12-28 03:35:00');

  it('nennt den Tag, sobald es nicht der heutige der Anzeigezone ist', () => {
    const faelle = [
      ['2026-12-28 03:00:00', '0400', '04:00'],
      // 0010 in Berlin, in UTC noch der Tag davor.
      ['2026-12-27 23:10:00', '0010', '00:10'],
      ['2026-12-27 05:00:00', 'gestern 0600', 'gestern 06:00'],
      ['2026-12-28 23:10:00', 'morgen 0010', 'morgen 00:10'],
      ['2026-12-26 05:00:00', '260600dez26', '26.12.26 06:00'],
      ['2025-12-28 05:00:00', '280600dez25', '28.12.25 06:00'],
    ];
    for (const [wert, kurz, lang] of faelle) {
      expect(zeitMitTagwort(wert, taktisch, jetzt)).toBe(kurz);
      expect(zeitMitTagwort(wert, datumUhrzeit, jetzt)).toBe(lang);
    }
    expect(zeitMitTagwort(null, taktisch, jetzt)).toBe('');
  });

  it('kennt „gestern“ auch über den Jahreswechsel', () => {
    expect(zeitMitTagwort('2026-12-31 22:50:00', taktisch, dayjs.utc('2026-12-31 23:35:00'))).toBe(
      'gestern 2350',
    );
  });
});

describe('Tag als Kopf und Zeit an einem anderen Tag', () => {
  // 22:50 UTC ist in Berlin 23:50 am selben Tag, 23:50 UTC schon der nächste.
  it('schreibt den Tag in der Anzeigezone aus, in jeder Darstellung gleich', () => {
    expect(tagAusgeschrieben('2026-12-23 22:50:00', taktisch)).toBe('Mittwoch, 23. Dezember 2026');
    expect(tagAusgeschrieben('2026-12-23 23:50:00', datumUhrzeit)).toBe(
      'Donnerstag, 24. Dezember 2026',
    );
    expect(tagAusgeschrieben(null, taktisch)).toBe('');
  });

  it('nennt den Tag an der Zeit', () => {
    expect(zeitMitWochentag('2026-12-23 22:50:00', taktisch)).toBe('232350dez26');
    expect(zeitMitWochentag('2026-12-23 22:50:00', datumUhrzeit)).toBe('Mi 23:50');
  });
});
