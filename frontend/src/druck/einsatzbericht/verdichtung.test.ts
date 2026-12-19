import { beforeEach, describe, expect, it } from 'vitest';
import type {
  EinsatzMaterial,
  Person,
  VerbleibAngaben,
  BetreuungUebersicht,
  EvakuierungUebersicht,
  Einheit,
  EinheitPerioden,
  EinsatzAnzeige,
  EinsatzPersonal,
  PersonPerioden,
  Schaden,
  Verpflegung,
} from '../../api/types';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import {
  BETROFFENEN_MERKMALE,
  daten,
  etbEintrag,
  lagebericht,
  lageberichtQuelle,
  material,
  periode,
  person,
  rohBericht,
} from './testdaten';
import {
  KEINE_EINTRAEGE,
  NICHT_GENUTZT,
  verdichteEinsatzbericht,
  type Abschnitt,
  type Einsatzbericht,
  type Inhalt,
} from './verdichtung';
import type { BlockSchluessel } from './quellen';
import { STANDARDUMFANG } from './auswahl';

import { bilanzFehler } from '../../components/instrument/diagramm/bilanzKern';

const konv: AnzeigeKonventionen = { zeitzone: 'Europe/Berlin' };

function block(b: Einsatzbericht, s: BlockSchluessel) {
  const gefunden = b.bloecke.find((x) => x.schluessel === s);
  if (!gefunden) throw new Error(`Block ${s} fehlt`);
  return gefunden;
}

function abschnitt(b: Einsatzbericht, s: BlockSchluessel, titel: string): Abschnitt {
  const a = block(b, s).abschnitte.find((x) => x.titel === titel);
  if (!a) throw new Error(`Abschnitt ${titel} fehlt in ${s}`);
  return a;
}

/** Wert einer Zeile über alle Zeilen-Inhalte eines Abschnitts. */
function wert(a: Abschnitt, etikett: string): string | undefined {
  for (const i of a.inhalt) {
    if (i.art === 'zeilen') {
      const z = i.zeilen.find((x) => x.etikett === etikett);
      if (z) return z.wert;
    }
  }
  return undefined;
}

function vermerke(a: Abschnitt): string[] {
  return a.inhalt.flatMap((i: Inhalt) => (i.art === 'vermerk' ? [i.text] : []));
}

function tabelle(a: Abschnitt) {
  const t = a.inhalt.find((i) => i.art === 'tabelle');
  if (!t || t.art !== 'tabelle') throw new Error(`keine Tabelle in ${a.titel}`);
  return t;
}

function einsatz(teil: Partial<EinsatzAnzeige>) {
  const roh = rohBericht();
  if (roh.quellen.einsatz.zustand !== 'daten') throw new Error('Testdaten');
  return daten({ ...roh.quellen.einsatz.daten, ...teil });
}

describe('verdichteEinsatzbericht – Blöcke', () => {
  it('liefert die neun Blöcke in fester Reihenfolge', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    expect(b.bloecke.map((x) => x.titel)).toEqual([
      'Stammdaten',
      'Zeiten',
      'Führung',
      'Kräfte',
      'Kräfteverlauf',
      'Lage',
      'Bilanz',
      'Hilfeleistungen',
      'ETB-Auszug',
    ]);
  });
});

describe('3.1 Stammdaten, Zeiten, Führung', () => {
  it('nennt die Stammdaten, fehlende Felder als „—“', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({ einsatz: einsatz({ stichwort: null, leitstellen_nr: undefined }) }),
      konv,
    );
    const a = block(b, 'stammdaten').abschnitte[0];
    expect(wert(a, 'Bezeichnung')).toBe('Großbrand Halle 3');
    expect(wert(a, 'Einsatznummer')).toBe('E-2026-17');
    expect(wert(a, 'Einsatzart')).toBe('Realeinsatz');
    expect(wert(a, 'Einsatzort')).toBe('Hafenstraße 3');
    expect(wert(a, 'Meldende Stelle')).toBe('ILS Nord');
    expect(wert(a, 'Sachverhalt')).toBe('Vollbrand einer Lagerhalle');
    expect(wert(a, 'Stichwort')).toBe('—');
    expect(wert(a, 'Leitstellennummer')).toBe('—');
  });

  it('laufender Einsatz: vorläufig, Ende „läuft“, Dauer bis zum Stand über die Sommerzeitgrenze', () => {
    // Beginn 00:30 UTC = 01:30 MEZ, Stand 02:00 UTC = 04:00 MESZ (Umstellung 29.03.2026).
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    expect(b.vorlaeufig).toBe(true);
    const a = block(b, 'zeiten').abschnitte[0];
    expect(wert(a, 'Beginn')).toBe('290130mrz26');
    expect(wert(a, 'Ende')).toBe('läuft');
    expect(wert(a, 'Dauer')).toBe('1 h 30 min (bis Stand)');
    expect(b.stand).toBe('290400mrz26');
  });

  it('abgeschlossener Einsatz: Ende und Dauer bis zum Abschluss, nicht vorläufig', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        einsatz: einsatz({ status: 'abgeschlossen', abgeschlossen_at: '2026-03-29T01:10:00' }),
      }),
      konv,
    );
    expect(b.vorlaeufig).toBe(false);
    const a = block(b, 'zeiten').abschnitte[0];
    expect(wert(a, 'Ende')).toBe('290310mrz26');
    expect(wert(a, 'Dauer')).toBe('40 min');
  });

  // Spec `einsatzbericht`, „Führungsfunktionen aus der Mitgliedschaft“ (i6k6mzed, D7).
  it('Führung: Einsatzleiter der Führungsstelle, Führungsfunktionen EL und S1–S6, Lagebesprechungen', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    const leitung = abschnitt(b, 'fuehrung', 'Einsatzleitung');
    expect(wert(leitung, 'Einsatzleiter')).toBe('Max Leiter');
    expect(wert(leitung, 'Seit')).toBe('290140mrz26');
    const funktionen = abschnitt(b, 'fuehrung', 'Führungsfunktionen');
    expect(wert(funktionen, 'EL')).toBe('Max Leiter');
    expect(wert(funktionen, 'S1')).toBe('nicht vergeben');
    expect(wert(funktionen, 'S2')).toBe('Sven Lage, Ute Lage');
    expect(wert(funktionen, 'S6')).toBe('nicht vergeben');
    expect(() => abschnitt(b, 'fuehrung', 'Stab')).toThrow();
    const lb = tabelle(abschnitt(b, 'fuehrung', 'Lagebesprechungen'));
    expect(lb.zeilen).toEqual([['1', '290315mrz26', 'Riegelstellung halten']]);
  });

  it('Führung: ohne Einsatzleiter „nicht erfasst“, nie die App-Rolle (LFH-1199)', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        fuehrungsstelle: {
          zustand: 'daten',
          daten: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] },
        },
      }),
      konv,
    );
    expect(abschnitt(b, 'fuehrung', 'Einsatzleitung').inhalt).toEqual([
      { art: 'vermerk', text: 'nicht erfasst' },
    ]);
  });

  it('Lagebesprechung im Einsatz ausgeblendet: Vermerk statt Verlauf', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({ lagebesprechungen: { zustand: 'nicht-genutzt' } }),
      konv,
    );
    expect(vermerke(abschnitt(b, 'fuehrung', 'Lagebesprechungen'))).toEqual([NICHT_GENUTZT]);
  });
});

describe('3.2 Kräfte', () => {
  it('Bilanz der Personen endet auf den aktiven Personen, Wort „Personen im Einsatz“ (LLH-2361)', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        personalEntlassen: daten([{ id: 14 }, { id: 15 }] as EinsatzPersonal[]),
      }),
      konv,
    );
    const [i] = abschnitt(b, 'kraefte', 'Bilanz der Personen').inhalt;
    if (i.art !== 'bilanz') throw new Error('keine Bilanz');
    expect(i.schritte.map((s) => [s.wort, s.wert])).toEqual([
      ['geführt', 5],
      ['entlassen', 2],
      ['Personen im Einsatz', 3],
    ]);
    expect(bilanzFehler(i.schritte)).toBeNull();
  });

  it('Stärke zum Druckzeitpunkt über die Wurzeln, Einheiten und Fahrzeuge', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    const a = abschnitt(b, 'kraefte', 'Stärke zum Druckzeitpunkt');
    // Gruppe 1 ist Zug 1 unterstellt und zählt nicht doppelt.
    expect(wert(a, 'Stärke')).toBe('1/2/9//12');
    expect(wert(a, 'Einheiten')).toBe('2');
    expect(wert(a, 'Fahrzeuge')).toBe('2');
  });

  it('insgesamt eingesetzt: Kräfte mit Periode, Helferstunden und Abdeckung', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    const a = abschnitt(b, 'kraefte', 'Insgesamt eingesetzt');
    expect(wert(a, 'Einheiten')).toBe('1');
    expect(wert(a, 'Personen')).toBe('2');
    // 60 min (abgeschlossen) + 60 min (offen bis Stand 02:00 UTC).
    expect(wert(a, 'Helferstunden')).toBe('2 h');
    expect(vermerke(a)).toContain('Zeitachse für 2 von 3 Personen erfasst');
  });

  it('Entlassene zählen in „insgesamt“ und in der Abdeckung, nicht in der Stärke (LLH-1079)', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        personalEntlassen: daten([{ id: 14 }, { id: 15 }] as EinsatzPersonal[]),
        personalPerioden: daten([
          { personal_id: 11, perioden: [periode('2026-03-29T00:30:00', '2026-03-29T01:30:00')] },
          { personal_id: 12, perioden: [periode('2026-03-29T01:00:00', null)] },
          { personal_id: 14, perioden: [periode('2026-03-29T00:30:00', '2026-03-29T01:00:00')] },
        ] as PersonPerioden[]),
      }),
      konv,
    );
    expect(wert(abschnitt(b, 'kraefte', 'Stärke zum Druckzeitpunkt'), 'Stärke')).toBe('1/2/9//12');
    const a = abschnitt(b, 'kraefte', 'Insgesamt eingesetzt');
    expect(wert(a, 'Personen')).toBe('3');
    expect(wert(a, 'Helferstunden')).toBe('2 h 30 min');
    expect(vermerke(a)).toContain('Zeitachse für 3 von 5 Personen erfasst');
  });

  it('ohne jede Periode: „keine Zeitachse erfasst“ statt 0', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({ personalPerioden: daten([] as PersonPerioden[]), einheitenPerioden: daten([]) }),
      konv,
    );
    const a = abschnitt(b, 'kraefte', 'Insgesamt eingesetzt');
    expect(wert(a, 'Einheiten')).toBe('keine Zeitachse erfasst');
    expect(wert(a, 'Personen')).toBe('keine Zeitachse erfasst');
    expect(wert(a, 'Helferstunden')).toBe('keine Zeitachse erfasst');
  });

  it('eine offene Periode endet in einem abgeschlossenen Einsatz beim Abschluss', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        einsatz: einsatz({ status: 'abgeschlossen', abgeschlossen_at: '2026-03-29T01:30:00' }),
        personalPerioden: daten([
          { personal_id: 12, perioden: [periode('2026-03-29T01:00:00', null)] },
        ] as PersonPerioden[]),
      }),
      konv,
    );
    expect(wert(abschnitt(b, 'kraefte', 'Insgesamt eingesetzt'), 'Helferstunden')).toBe('30 min');
  });

  it('nach Freigabe des Personals aller Einheiten Stärke 0/0/0//0, Einheiten insgesamt bleibt', () => {
    const leer = { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 };
    const b = verdichteEinsatzbericht(
      rohBericht({
        einheiten: daten([
          { id: 1, ueber_einheit_id: null, ist_kumuliert: leer },
          { id: 2, ueber_einheit_id: 1, ist_kumuliert: leer },
        ] as never),
      }),
      konv,
    );
    expect(wert(abschnitt(b, 'kraefte', 'Stärke zum Druckzeitpunkt'), 'Stärke')).toBe('0/0/0//0');
    expect(wert(abschnitt(b, 'kraefte', 'Insgesamt eingesetzt'), 'Einheiten')).toBe('1');
  });

  it('Fahrzeuge im Einsatz ausgeblendet: die Zeile sagt es, die übrigen bleiben', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({ fahrzeuge: { zustand: 'nicht-genutzt' } }),
      konv,
    );
    const a = abschnitt(b, 'kraefte', 'Stärke zum Druckzeitpunkt');
    expect(wert(a, 'Fahrzeuge')).toBe(NICHT_GENUTZT);
    expect(wert(a, 'Stärke')).toBe('1/2/9//12');
  });
});

describe('3.3 Lage', () => {
  it('Verzeichnis der freigegebenen Berichte nach Zeitstand, ohne Entwurf; letzter im Volltext', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        lageberichte: daten(
          lageberichtQuelle([
            lagebericht({
              id: 3,
              titel: 'Lage 3',
              zeitstand: '2026-03-29T01:40:00',
              freigegeben_at: '2026-03-29T01:45:00',
              abschnitte: [{ schluessel: 'lage', text: 'Feuer aus.' }],
            }),
            lagebericht({ id: 1, titel: 'Erstlage' }),
            lagebericht({
              id: 2,
              titel: 'Lage 2',
              zeitstand: '2026-03-29T01:00:00',
              freigegeben_at: '2026-03-29T01:05:00',
            }),
            lagebericht({
              id: 4,
              titel: 'Entwurf',
              status: 'entwurf',
              freigegeben_at: null,
              zeitstand: '2026-03-29T01:50:00',
            }),
          ]),
        ),
      }),
      konv,
    );
    const verzeichnis = tabelle(abschnitt(b, 'lage', 'Verzeichnis der Lageberichte'));
    expect(verzeichnis.zeilen.map((z) => z[1])).toEqual(['Erstlage', 'Lage 2', 'Lage 3']);
    expect(verzeichnis.zeilen[0]).toEqual(['290145mrz26', 'Erstlage', 'v1', 'Max Leiter']);
    const voll = abschnitt(b, 'lage', 'Letzter Lagebericht: Lage 3');
    const md = voll.inhalt.find((i) => i.art === 'markdown');
    expect(md && md.art === 'markdown' ? md.abschnitte.map((x) => x.text) : []).toEqual([
      'Feuer aus.',
    ]);
  });

  it('eine Kette mit freigegebener v1 und Entwurf v2 erscheint mit v1', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        lageberichte: daten(
          lageberichtQuelle([
            lagebericht({ id: 1, version: 1 }),
            lagebericht({
              id: 2,
              version: 2,
              vorgaenger_id: 1,
              status: 'entwurf',
              freigegeben_at: null,
            }),
          ]),
        ),
      }),
      konv,
    );
    const verzeichnis = tabelle(abschnitt(b, 'lage', 'Verzeichnis der Lageberichte'));
    expect(verzeichnis.zeilen).toHaveLength(1);
    expect(verzeichnis.zeilen[0][2]).toBe('v1');
  });

  it('fortgeschriebene und freigegebene v2 steht einmal mit v2', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        lageberichte: daten(
          lageberichtQuelle([
            lagebericht({ id: 1, version: 1 }),
            lagebericht({
              id: 2,
              version: 2,
              vorgaenger_id: 1,
              freigegeben_at: '2026-03-29T01:20:00',
            }),
          ]),
        ),
      }),
      konv,
    );
    const verzeichnis = tabelle(abschnitt(b, 'lage', 'Verzeichnis der Lageberichte'));
    expect(verzeichnis.zeilen.map((z) => z[2])).toEqual(['v2']);
  });

  it('ohne freigegebenen Bericht „keine Einträge“', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        lageberichte: daten(
          lageberichtQuelle([lagebericht({ status: 'entwurf', freigegeben_at: null })]),
        ),
      }),
      konv,
    );
    expect(vermerke(block(b, 'lage').abschnitte[0])).toEqual([KEINE_EINTRAEGE]);
  });
});

describe('3.4 Bilanz', () => {
  it('Personen nur als Zählung: Sichtung, Verbleib, Transporte, Status', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        personen: daten([
          person({ id: 1, aktuelle_sichtung: 'sk1', aktuelle_verbleib_art: 'transport' }),
          person({ id: 2, aktuelle_sichtung: 'sk2' }),
          person({ id: 3, aktuelle_sichtung: null, status: 'vermisst' }),
        ]),
      }),
      konv,
    );
    const a = abschnitt(b, 'bilanz', 'Personen');
    // Zuerst der Bilanz-Wasserfall (LLH-2361), Vermisste außerhalb im Satz.
    const [bilanz] = a.inhalt;
    if (bilanz.art !== 'bilanz') throw new Error('keine Bilanz');
    expect(bilanz.titel).toBe('Betroffene');
    expect(bilanz.schritte[0]).toMatchObject({ wort: 'erfasst', wert: 2 });
    expect(bilanz.satz).toBe('Nicht in der Bilanz: 1 vermisst.');
    expect(wert(a, 'Personen gesamt')).toBe('3');
    expect(wert(a, 'Patienten (SK I–IV)')).toBe('2');
    expect(wert(a, 'SK I')).toBe('1');
    expect(wert(a, 'SK II')).toBe('1');
    expect(wert(a, 'Ohne Sichtung')).toBe('1');
    expect(wert(a, 'Vermisst')).toBe('1');
    expect(wert(a, 'Transportiert')).toBe('1');
  });

  it('Personenbilanz in drei betitelten Gruppen, kein Etikett doppelt, Summe „Personen gesamt“ (LFH-956)', () => {
    const personen = [
      person({
        id: 1,
        aktuelle_sichtung: 'tot',
        status: 'verstorben',
        aktuelle_verbleib_art: 'verstorben',
      }),
      person({ id: 2, aktuelle_sichtung: 'sk2', status: 'erfasst' }),
      person({ id: 3, aktuelle_sichtung: null, status: 'vermisst' }),
      person({
        id: 4,
        aktuelle_sichtung: 'unverletzt',
        status: 'betroffen',
        aktuelle_verbleib_art: 'vor_ort',
      }),
      // Jede übrige Verbleib-Art, Sichtung und jeder Status einmal: eine spätere Kollision fällt auf.
      person({ id: 5, aktuelle_sichtung: 'sk1', aktuelle_verbleib_art: 'transport' }),
      person({ id: 6, aktuelle_sichtung: 'sk3', aktuelle_verbleib_art: 'notunterkunft' }),
      person({ id: 7, aktuelle_sichtung: 'sk4', aktuelle_verbleib_art: 'entlassung' }),
      person({ id: 8, aktuelle_uhs_id: 3 }),
      person({ id: 9, status: 'abgemeldet' }),
    ];
    const b = verdichteEinsatzbericht(rohBericht({ personen: daten(personen) }), konv);
    const a = abschnitt(b, 'bilanz', 'Personen');
    const gruppen = a.inhalt.flatMap((i) => (i.art === 'zeilen' && i.titel ? [i.titel] : []));
    expect(gruppen).toEqual(['Nach Sichtung', 'Nach Personenstatus', 'Nach Verbleib']);
    expect(wert(a, 'Personen gesamt')).toBe(String(personen.length));

    const etiketten = a.inhalt.flatMap((i) =>
      i.art === 'zeilen' ? i.zeilen.map((z) => z.etikett) : [],
    );
    const klein = etiketten.map((e) => e.toLocaleLowerCase('de'));
    expect(new Set(klein).size, `doppelt: ${etiketten.join(', ')}`).toBe(klein.length);
    // Einheitlich: jedes Etikett beginnt groß; das Präfix trägt jetzt die Überschrift.
    for (const e of etiketten) expect(e[0], e).toBe(e[0].toLocaleUpperCase('de'));
    expect(etiketten.some((e) => e.startsWith('Verbleib:'))).toBe(false);

    // „Tot“ (Sichtung) und „Verstorben“ (Status) sind getrennte Achsen; der Vermerk sagt es.
    expect(wert(a, 'Tot')).toBe('1');
    expect(wert(a, 'Verstorben')).toBe('1');
    expect(vermerke(a).join(' ')).toMatch(/Tot.*Sichtung.*Verstorben.*Personenstatus/);
  });

  it('enthält keinen Namen, kein Geburtsdatum, keine Registriernummer Betroffener', () => {
    const text = JSON.stringify(verdichteEinsatzbericht(rohBericht(), konv));
    for (const merkmal of BETROFFENEN_MERKMALE) expect(text).not.toContain(merkmal);
  });

  it('Schäden nach Status und Ausmaß; ohne Schaden „keine Einträge“', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    const a = abschnitt(b, 'bilanz', 'Schäden');
    expect(wert(a, 'Schäden gesamt')).toBe('1');
    expect(wert(a, 'Offen')).toBe('1');
    expect(wert(a, 'Mittel')).toBe('1');
    expect(a.inhalt.flatMap((i) => (i.art === 'zeilen' && i.titel ? [i.titel] : []))).toEqual([
      'Nach Status',
      'Nach Ausmaß',
    ]);
    const leer = verdichteEinsatzbericht(rohBericht({ schaeden: daten([] as Schaden[]) }), konv);
    expect(vermerke(abschnitt(leer, 'bilanz', 'Schäden'))).toEqual([KEINE_EINTRAEGE]);
  });

  it('Schäden nach Gefahr und Schadensgrad nur mit Angabe, in fester Reihenfolge (LLH-1342)', () => {
    const schaden = (teil: Partial<Schaden>) =>
      ({ id: 1, status: 'offen', ausmass: 'gross', typ: 'sachschaden', ...teil }) as Schaden;
    const b = verdichteEinsatzbericht(
      rohBericht({
        schaeden: daten([
          schaden({ gefahrenart: 'elektrizitaet', schadensgrad: 'zerstoert' }),
          schaden({ gefahrenart: 'brand', schadensgrad: 'zerstoert' }),
          schaden({ gefahrenart: 'elektrizitaet' }),
          schaden({ schadensgrad: 'angeschlagen' }),
          schaden({}),
        ]),
      }),
      konv,
    );
    const a = abschnitt(b, 'bilanz', 'Schäden');
    const gruppe = (titel: string) => {
      const g = a.inhalt.find((i) => i.art === 'zeilen' && i.titel === titel);
      if (!g || g.art !== 'zeilen') throw new Error(`Gruppe ${titel} fehlt`);
      return g.zeilen.map((z) => [z.etikett, z.wert]);
    };
    expect(gruppe('Nach Gefahr')).toEqual([
      ['Brand', '1'],
      ['Elektrizität', '2'],
    ]);
    expect(gruppe('Nach Schadensgrad')).toEqual([
      ['Angeschlagen', '1'],
      ['Total zerstört', '2'],
    ]);
  });

  it('Schäden ohne Gefahr und Schadensgrad: keine leere Gruppe (LLH-1342)', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        schaeden: daten([
          { id: 1, status: 'offen', ausmass: 'gering', typ: 'sachschaden', gefahrenart: null },
        ] as unknown as Schaden[]),
      }),
      konv,
    );
    const titel = abschnitt(b, 'bilanz', 'Schäden').inhalt.flatMap((i) =>
      i.art === 'zeilen' && i.titel ? [i.titel] : [],
    );
    expect(titel).toEqual(['Nach Status', 'Nach Ausmaß']);
  });

  it('Evakuierung aus den Bezirken, Betreuung aus den Stellen; je Modul ein Vermerk (LLH-1034)', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        evakuierung: daten({
          bezirke: [
            {
              raeumung: 'laufend',
              storniert_at: null,
              plan_personen: 40,
              plan_erhebung: 'gezaehlt',
              stand: { evakuiert: 25, erhebung: 'gezaehlt' },
            },
            {
              raeumung: 'laufend',
              storniert_at: null,
              plan_personen: 10,
              plan_erhebung: 'gezaehlt',
              stand: null,
            },
          ],
        } as unknown as EvakuierungUebersicht),
        betreuung: daten({
          stellen: [
            { storniert_at: null, kapazitaet_personen: 100, belegung: { belegt: 30 } },
            {
              storniert_at: '2026-03-29T01:00:00',
              kapazitaet_personen: 50,
              belegung: { belegt: 5 },
            },
          ],
        } as unknown as BetreuungUebersicht),
      }),
      konv,
    );
    const e = abschnitt(b, 'bilanz', 'Evakuierung');
    expect(wert(e, 'Evakuiert')).toBe('25 von 50 geplant');
    expect(wert(e, 'Bezirke ohne Standmeldung')).toBe('1');
    const a = abschnitt(b, 'bilanz', 'Betreuung');
    expect(wert(a, 'Betreuungsstellen')).toBe('1');
    expect(wert(a, 'Belegt')).toBe('30 von 100 Plätzen');
    // Zwei Module, zwei Vermerke: ohne Betreuung bleibt die Evakuierung im Bericht.
    const aus = verdichteEinsatzbericht(
      rohBericht({ betreuung: { zustand: 'nicht-genutzt' } }),
      konv,
    );
    expect(vermerke(abschnitt(aus, 'bilanz', 'Betreuung'))).toEqual([NICHT_GENUTZT]);
    expect(vermerke(abschnitt(aus, 'bilanz', 'Evakuierung'))).toEqual([KEINE_EINTRAEGE]);
    const ohneEvak = verdichteEinsatzbericht(
      rohBericht({ evakuierung: { zustand: 'nicht-genutzt' } }),
      konv,
    );
    expect(vermerke(abschnitt(ohneEvak, 'bilanz', 'Evakuierung'))).toEqual([NICHT_GENUTZT]);
  });

  it('Verpflegung als Summe über die Zeitfenster', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        verpflegung: daten({
          zeitfenster: [
            { bedarf: { gesamt: 50 }, ausgegeben: { gesamt: 45 }, fehlmenge: { gesamt: 5 } },
            { bedarf: { gesamt: 30 }, ausgegeben: { gesamt: 30 }, fehlmenge: { gesamt: 0 } },
          ],
          stellen: [],
        } as unknown as Verpflegung),
      }),
      konv,
    );
    const a = abschnitt(b, 'bilanz', 'Verpflegung');
    expect(wert(a, 'Zeitfenster')).toBe('2');
    expect(wert(a, 'Bedarf (Portionen)')).toBe('80');
    expect(wert(a, 'Ausgegeben')).toBe('75');
    expect(wert(a, 'Fehlmenge')).toBe('5');
  });
});

describe('3.5 ETB-Auszug', () => {
  it('Einträge je Typ und Entscheidungen nach Nummer, berichtigte gekennzeichnet', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        etbEntscheidungen: daten({
          eintraege: [
            etbEintrag({ id: 102, lfd_nr: 52, inhalt: 'Abschnitt Süd bilden' }),
            etbEintrag({ id: 100, lfd_nr: 37 }),
          ],
          berichtigungen: [
            etbEintrag({ id: 200, lfd_nr: 60, typ: 'berichtigung', berichtigt_eintrag_id: 100 }),
          ],
          hoechsteLfdNr: 52,
          geladenAt: '2026-03-29T02:00:00.000Z',
        }),
      }),
      konv,
    );
    const typen = abschnitt(b, 'etb', 'Einträge je Typ');
    expect(wert(typen, 'Gesamt')).toBe('3');
    expect(wert(typen, 'Meldung')).toBe('2');
    expect(wert(typen, 'Entscheidung')).toBe('1');
    const t = tabelle(abschnitt(b, 'etb', 'Entscheidungen'));
    expect(t.zeilen.map((z) => z[0])).toEqual(['37', '52']);
    expect(t.zeilen[0][3]).toBe('berichtigt durch Nr. 60');
    expect(t.zeilen[1][3]).toBe('');
  });

  it('ohne Entscheidungen „keine Einträge“', () => {
    const b = verdichteEinsatzbericht(
      rohBericht({
        etbEntscheidungen: daten({
          eintraege: [],
          berichtigungen: [],
          hoechsteLfdNr: null,
          geladenAt: '2026-03-29T02:00:00.000Z',
        }),
      }),
      konv,
    );
    expect(vermerke(abschnitt(b, 'etb', 'Entscheidungen'))).toEqual([KEINE_EINTRAEGE]);
  });
});

describe('Auswahl der Blöcke (LFH-902)', () => {
  it('ohne Auswahl die neun Standardblöcke, keine Anlage', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv);
    expect(b.bloecke.map((x) => x.schluessel)).toEqual(STANDARDUMFANG);
  });

  it('baut nur die gewählten Blöcke in Druckreihenfolge; ein abgewählter fehlt ganz', () => {
    const b = verdichteEinsatzbericht(rohBericht(), konv, ['etb', 'stammdaten']);
    expect(b.bloecke.map((x) => x.schluessel)).toEqual(['stammdaten', 'etb']);
  });

  it('liest abgewählte Quellen nicht (sie sind nicht abgerufen)', () => {
    const roh = rohBericht({
      personen: { zustand: 'nicht-gewaehlt' },
      personenVerbleibAngaben: { zustand: 'nicht-gewaehlt' },
      schaeden: { zustand: 'nicht-gewaehlt' },
      betreuung: { zustand: 'nicht-gewaehlt' },
      verpflegung: { zustand: 'nicht-gewaehlt' },
    });
    const auswahl = STANDARDUMFANG.filter((s) => s !== 'bilanz' && s !== 'hilfeleistungen');
    const b = verdichteEinsatzbericht(roh, konv, auswahl);
    expect(b.bloecke.map((x) => x.schluessel)).toEqual(auswahl);
  });
});

// Ein Sommertag ohne Zeitumstellung: 06:00 UTC = 08:00 in Berlin.
const STAND_SOMMER = '2026-06-01T12:32:00.000Z';

function sommerEinsatz(teil: Partial<EinsatzAnzeige> = {}) {
  return einsatz({ begonnen_at: '2026-06-01T05:30:00', ...teil });
}

describe('Anlage Einheiten mit Einsatzzeiten (LFH-902, design.md D5)', () => {
  const auswahl = ['einheiten-zeiten'] as const;

  function anlage(roh: ReturnType<typeof rohBericht>) {
    return block(verdichteEinsatzbericht(roh, konv, auswahl), 'einheiten-zeiten').abschnitte[0];
  }

  it('Einheit noch im Einsatz: Beginn, Ende „läuft“, Einsatzzeit bis zum Stand', () => {
    const roh = rohBericht(
      {
        einsatz: sommerEinsatz(),
        einheiten: daten([
          { id: 1, name: 'Zug 1', funkrufname: 'Florian 1/1', ueber_einheit_id: null },
        ] as Einheit[]),
        einheitenPerioden: daten([
          { einheit_id: 1, perioden: [periode('2026-06-01T06:00:00', null)] },
        ] as EinheitPerioden[]),
      },
      STAND_SOMMER,
    );
    expect(tabelle(anlage(roh))).toEqual({
      art: 'tabelle',
      kopf: ['Einheit', 'Beginn', 'Ende', 'Einsatzzeit'],
      zeilen: [['Zug 1 (Florian 1/1)', '010800jun26', 'läuft', '6 h 32 min']],
    });
  });

  it('mehrere Perioden: erste Alarmierung, letztes Ende, Summe; sortiert nach Beginn', () => {
    const roh = rohBericht(
      {
        einsatz: sommerEinsatz(),
        einheiten: daten([
          { id: 1, name: 'Zug 1', ueber_einheit_id: null },
          { id: 2, name: 'Gruppe 1', ueber_einheit_id: 1 },
        ] as Einheit[]),
        einheitenPerioden: daten([
          {
            einheit_id: 1,
            perioden: [
              periode('2026-06-01T07:00:00', '2026-06-01T08:00:00'),
              periode('2026-06-01T09:00:00', '2026-06-01T09:30:00'),
            ],
          },
          { einheit_id: 2, perioden: [periode('2026-06-01T06:30:00', '2026-06-01T07:10:00')] },
        ] as EinheitPerioden[]),
      },
      STAND_SOMMER,
    );
    expect(tabelle(anlage(roh)).zeilen).toEqual([
      ['Gruppe 1', '010830jun26', '010910jun26', '40 min'],
      ['Zug 1', '010900jun26', '011130jun26', '1 h 30 min'],
    ]);
  });

  it('Einheit ohne Zeitachse steht nicht mit 0 in der Tabelle, der Vermerk zählt sie', () => {
    const a = anlage(rohBericht());
    // Gruppe 1 hat in den Testdaten keine Periode.
    expect(tabelle(a).zeilen.map((z) => z[0])).toEqual(['Zug 1']);
    expect(vermerke(a)).toEqual(['Für 1 Einheit keine Zeitachse erfasst']);
  });

  it('offene Periode in einem abgeschlossenen Einsatz endet beim Abschluss', () => {
    const roh = rohBericht(
      {
        einsatz: sommerEinsatz({
          status: 'abgeschlossen',
          abgeschlossen_at: '2026-06-01T10:00:00',
        }),
        einheiten: daten([{ id: 1, name: 'Zug 1', ueber_einheit_id: null }] as Einheit[]),
        einheitenPerioden: daten([
          { einheit_id: 1, perioden: [periode('2026-06-01T06:00:00', null)] },
        ] as EinheitPerioden[]),
      },
      STAND_SOMMER,
    );
    expect(tabelle(anlage(roh)).zeilen).toEqual([['Zug 1', '010800jun26', 'nicht erfasst', '4 h']]);
  });

  it('Einheiten im Einsatz ausgeblendet: Vermerk', () => {
    const roh = rohBericht({
      einheiten: { zustand: 'nicht-genutzt' },
      einheitenPerioden: { zustand: 'nicht-genutzt' },
    });
    expect(vermerke(anlage(roh))).toEqual([NICHT_GENUTZT]);
  });

  it('führt eine aufgelöste Einheit mit Zeitachse weiter (LLH-1079)', () => {
    const roh = rohBericht(
      {
        einsatz: sommerEinsatz(),
        einheiten: daten([{ id: 1, name: 'Zug 1', ueber_einheit_id: null }] as Einheit[]),
        einheitenAufgeloest: daten([
          {
            id: 3,
            name: 'Gruppe Alt',
            ueber_einheit_id: null,
            aufgeloest_at: '2026-06-01 07:00:00',
          },
        ] as Einheit[]),
        einheitenPerioden: daten([
          { einheit_id: 1, perioden: [periode('2026-06-01T06:00:00', null)] },
          { einheit_id: 3, perioden: [periode('2026-06-01T05:45:00', '2026-06-01T07:00:00')] },
        ] as EinheitPerioden[]),
      },
      STAND_SOMMER,
    );
    expect(tabelle(anlage(roh)).zeilen.map((z) => z[0])).toEqual(['Gruppe Alt', 'Zug 1']);
  });

  it('ohne Einheit „keine Einträge“', () => {
    const roh = rohBericht({ einheiten: daten([]), einheitenPerioden: daten([]) });
    expect(vermerke(anlage(roh))).toEqual([KEINE_EINTRAEGE]);
  });
});

describe('Anlage Personal je Kopf (LFH-902, design.md D5)', () => {
  const auswahl = ['kraefte', 'personal-kopf'] as const;

  function kraft(teil: Partial<EinsatzPersonal>): EinsatzPersonal {
    return {
      id: 1,
      einsatz_id: 5,
      name: 'Anna Helferin',
      funktion: 'Truppführerin',
      einheit_id: 1,
      ist_adhoc: false,
      ist_demo: false,
      disponiert_at: '2026-06-01T05:30:00',
      bemerkung: 'GEHEIM-Bemerkung',
      traegerorganisation: 'GEHEIM-Traeger',
      personal_id: 987654,
      status_label: 'GEHEIM-Status',
      ...teil,
    } as EinsatzPersonal;
  }

  function roh() {
    return rohBericht(
      {
        einsatz: sommerEinsatz(),
        einheiten: daten([
          { id: 1, name: 'Zug 1', ueber_einheit_id: null },
          { id: 2, name: 'Bereitschaft', ueber_einheit_id: null },
        ] as Einheit[]),
        personal: daten([
          kraft({ id: 11, name: 'Zora Zander', einheit_id: 1 }),
          kraft({ id: 12, name: 'Anna Abel', einheit_id: 1, funktion: null }),
          kraft({ id: 13, name: 'Bert Bauer', einheit_id: 2 }),
          kraft({ id: 14, name: 'Frei Kraft', einheit_id: null }),
        ]),
        personalPerioden: daten([
          { personal_id: 11, perioden: [periode('2026-06-01T06:00:00', null)] },
          { personal_id: 12, perioden: [periode('2026-06-01T06:00:00', '2026-06-01T07:00:00')] },
          { personal_id: 13, perioden: [] },
        ] as PersonPerioden[]),
      },
      STAND_SOMMER,
    );
  }

  function anlage(b: Einsatzbericht) {
    return block(b, 'personal-kopf').abschnitte[0];
  }

  it('jede Kraft mit Name, Funktion, Einheit und Zeiten; sortiert nach Einheit, dann Name', () => {
    const t = tabelle(anlage(verdichteEinsatzbericht(roh(), konv, auswahl)));
    expect(t.kopf).toEqual(['Name', 'Funktion', 'Einheit', 'Beginn', 'Ende', 'Einsatzzeit']);
    expect(t.zeilen).toEqual([
      ['Bert Bauer', 'Truppführerin', 'Bereitschaft', '—', '—', 'keine Zeitachse'],
      ['Anna Abel', '—', 'Zug 1', '010800jun26', '010900jun26', '1 h'],
      ['Zora Zander', 'Truppführerin', 'Zug 1', '010800jun26', 'läuft', '6 h 32 min'],
      ['Frei Kraft', 'Truppführerin', '—', '—', '—', 'keine Zeitachse'],
    ]);
  });

  it('führt Entlassene mit, ohne Einheit und am Ende; Stornierte kommen nie an (LLH-1079)', () => {
    const r = roh();
    r.quellen.personalEntlassen = daten([
      kraft({ id: 15, name: 'Egon Entlassen', einheit_id: null, beendet_als: 'entlassen' }),
    ]);
    r.quellen.personalPerioden = daten([
      ...(r.quellen.personalPerioden as { daten: PersonPerioden[] }).daten,
      { personal_id: 15, perioden: [periode('2026-06-01T06:00:00', '2026-06-01T06:30:00')] },
    ]);
    const a = anlage(verdichteEinsatzbericht(r, konv, auswahl));
    const t = tabelle(a).zeilen;
    expect(t[t.length - 1]).toEqual([
      'Egon Entlassen',
      'Truppführerin',
      '—',
      '010800jun26',
      '010830jun26',
      '30 min',
    ]);
    expect(wert(a, 'Personen')).toBe('5');
    expect(wert(a, 'Davon entlassen')).toBe('1');
  });

  it('nennt die Einsatzfunktion vor der Qualifikation (LLH-1067)', () => {
    const r = roh();
    r.quellen.personal = daten([
      kraft({
        id: 11,
        name: 'Zora Zander',
        einheit_id: 1,
        funktion: 'Notfallsanitäter',
        einsatzfunktion: 'Sprechfunker',
      }),
    ]);
    const t = tabelle(anlage(verdichteEinsatzbericht(r, konv, auswahl)));
    expect(t.zeilen[0].slice(0, 2)).toEqual(['Zora Zander', 'Sprechfunker']);
    expect(JSON.stringify(t)).not.toContain('Notfallsanitäter');
  });

  it('Helferstunden gleichen denen im Block Kräfte', () => {
    const b = verdichteEinsatzbericht(roh(), konv, auswahl);
    const imKraefteblock = wert(abschnitt(b, 'kraefte', 'Insgesamt eingesetzt'), 'Helferstunden');
    expect(wert(anlage(b), 'Helferstunden')).toBe(imKraefteblock);
    expect(imKraefteblock).toBe('7 h 32 min');
  });

  it('enthält nur Name, Funktion, Einheit und Zeiten, keine weiteren Felder der Kraft', () => {
    const json = JSON.stringify(anlage(verdichteEinsatzbericht(roh(), konv, auswahl)));
    for (const verboten of ['GEHEIM-Bemerkung', 'GEHEIM-Traeger', '987654', 'GEHEIM-Status']) {
      expect(json).not.toContain(verboten);
    }
  });

  it('der Standardumfang enthält keinen Namen aus dem Personal', () => {
    const json = JSON.stringify(verdichteEinsatzbericht(roh(), konv));
    for (const name of ['Zora Zander', 'Anna Abel', 'Bert Bauer', 'Frei Kraft']) {
      expect(json).not.toContain(name);
    }
  });

  it('Einheiten ausgeblendet: Spalte Einheit „—“, die Anlage bleibt', () => {
    const r = roh();
    r.quellen.einheiten = { zustand: 'nicht-genutzt' };
    const t = tabelle(anlage(verdichteEinsatzbericht(r, konv, ['personal-kopf'])));
    expect(t.zeilen.map((z) => z[2])).toEqual(['—', '—', '—', '—']);
  });

  it('Personal ausgeblendet: Vermerk; ohne Kraft „keine Einträge“', () => {
    const r = roh();
    r.quellen.personal = { zustand: 'nicht-genutzt' };
    r.quellen.personalPerioden = { zustand: 'nicht-genutzt' };
    expect(vermerke(anlage(verdichteEinsatzbericht(r, konv, ['personal-kopf'])))).toEqual([
      NICHT_GENUTZT,
    ]);
    const leer = roh();
    leer.quellen.personal = daten([]);
    expect(vermerke(anlage(verdichteEinsatzbericht(leer, konv, ['personal-kopf'])))).toEqual([
      KEINE_EINTRAEGE,
    ]);
  });
});

describe('Block Hilfeleistungen (LLH-1575, design.md D2)', () => {
  const auswahl = ['hilfeleistungen'] as const;
  let id = 100;
  beforeEach(() => {
    id = 100;
  });
  /** Ein Kontakt am 12.06.2026; Stunde in Berliner Sommerzeit (UTC+2). */
  const kontakt = (stunde: number, teil: Partial<Person> = {}) =>
    person({
      id: ++id,
      registrier_nr: id,
      aktuelle_sichtung: 'sk3',
      erfasst_at: `2026-06-12T${String(stunde - 2).padStart(2, '0')}:15:00`,
      ...teil,
    });
  const transport = (stunde: number, teil: Partial<Person> = {}) =>
    kontakt(stunde, {
      aktuelle_verbleib_art: 'transport',
      aktueller_verbleib_status: 'abtransportiert',
      versorgung: 'abgeschlossen',
      ...teil,
    });

  function bericht(personen: Person[], angaben: VerbleibAngaben[] = []) {
    return verdichteEinsatzbericht(
      rohBericht({ personen: daten(personen), personenVerbleibAngaben: daten(angaben) }),
      konv,
      [...auswahl],
    );
  }

  it('Kontakte gesamt und nach Anlass, Vermisste zählen nicht', () => {
    const b = bericht([
      kontakt(18, { anlass: 'verletzung' }),
      kontakt(18, { anlass: 'verletzung' }),
      kontakt(20, { anlass: 'verletzung' }),
      kontakt(20, { anlass: 'hitze_kaelte' }),
      kontakt(20),
      kontakt(20, { status: 'vermisst', anlass: 'psychisch' }),
    ]);
    const a = abschnitt(b, 'hilfeleistungen', 'Kontakte');
    expect(wert(a, 'Kontakte gesamt')).toBe('5');
    const gruppe = a.inhalt.find((i) => i.art === 'zeilen' && i.titel === 'Nach Anlass');
    expect(gruppe?.art === 'zeilen' && gruppe.zeilen.map((z) => [z.etikett, z.wert])).toEqual([
      ['Verletzung', '3'],
      ['Hitze / Kälte', '1'],
      ['Ohne Anlass', '1'],
    ]);
  });

  it('Kontakte je Stunde in der Zone der Organisation, Stunden ohne Kontakt mit 0', () => {
    const b = bericht([kontakt(18), kontakt(18), kontakt(20)]);
    const t = tabelle(abschnitt(b, 'hilfeleistungen', 'Kontakte nach Stunde'));
    expect(t.kopf).toEqual(['Stunde ab', 'Kontakte']);
    expect(t.zeilen).toEqual([
      ['121800jun26', '2'],
      ['121900jun26', '0'],
      ['122000jun26', '1'],
    ]);
  });

  it('Transporte nach Rettungsmittel und Ziel, Voranmeldung zählt nicht', () => {
    const b = bericht(
      [
        transport(18, { aktuelles_verbleib_ziel: 'Klinikum Mitte' }),
        transport(19, { aktuelles_verbleib_ziel: 'Klinikum Mitte' }),
        transport(19, { aktuelles_verbleib_ziel: 'klinikum mitte ' }),
        transport(20, { aktuelles_verbleib_ziel: null, aktueller_transport_durch: 'eigen' }),
        transport(20, { aktueller_verbleib_status: 'angemeldet', versorgung: 'offen' }),
      ],
      [
        { person_id: 101, transportmittel: 'RTW 1-83-1' },
        { person_id: 102, transportmittel: 'RTW 1-83-1' },
        { person_id: 103, transportmittel: 'RTW 1-83-1' },
        { person_id: 104, transportmittel: 'KTW 1' },
        { person_id: 105, transportmittel: 'RTW 2' },
      ],
    );
    const a = abschnitt(b, 'hilfeleistungen', 'Transporte');
    expect(wert(a, 'Transporte gesamt')).toBe('4');
    const gruppe = (titel: string) => {
      const g = a.inhalt.find((i) => i.art === 'zeilen' && i.titel === titel);
      return g?.art === 'zeilen' ? g.zeilen.map((z) => [z.etikett, z.wert]) : null;
    };
    expect(gruppe('Nach Rettungsmittel')).toEqual([
      ['RTW 1-83-1', '3'],
      ['KTW 1', '1'],
    ]);
    expect(gruppe('Nach Ziel')).toEqual([
      ['Klinikum Mitte', '3'],
      ['Ohne Angabe', '1'],
    ]);
  });

  it('ohne Transport nur „Transporte gesamt 0“', () => {
    const a = abschnitt(bericht([kontakt(18)]), 'hilfeleistungen', 'Transporte');
    expect(wert(a, 'Transporte gesamt')).toBe('0');
    expect(a.inhalt).toHaveLength(1);
  });

  it('Verbleib wie in der Bilanz, dazu „Entlassen an“ nur bei Entlassungen', () => {
    const entlassen = (teil: Partial<Person> = {}) =>
      kontakt(18, { aktuelle_verbleib_art: 'entlassung', versorgung: 'abgeschlossen', ...teil });
    const b = bericht(
      [entlassen(), entlassen(), entlassen(), kontakt(19, { aktuelle_verbleib_art: 'vor_ort' })],
      [
        { person_id: 101, entlassen_an: 'polizei' },
        { person_id: 102, entlassen_an: 'polizei' },
        { person_id: 103, entlassen_an: 'selbst' },
      ],
    );
    const a = abschnitt(b, 'hilfeleistungen', 'Verbleib');
    expect(wert(a, 'Entlassen')).toBe('3');
    const g = a.inhalt.find((i) => i.art === 'zeilen' && i.titel === 'Entlassen an');
    expect(g?.art === 'zeilen' && g.zeilen.map((z) => [z.etikett, z.wert])).toEqual([
      ['Selbst', '1'],
      ['Polizei', '2'],
    ]);
    const ohne = abschnitt(bericht([kontakt(18)]), 'hilfeleistungen', 'Verbleib');
    expect(ohne.inhalt.some((i) => i.art === 'zeilen' && i.titel === 'Entlassen an')).toBe(false);
  });

  it('Verweigerungen gegen Rat, „Unterschrift verweigert“ nur mit Fall', () => {
    const b = bericht(
      [kontakt(18), kontakt(18), kontakt(19), kontakt(19, { status: 'vermisst' })],
      [
        { person_id: 101, gegen_rat: 'behandlung', unterschrift: 'verweigert' },
        { person_id: 102, gegen_rat: 'transport', unterschrift: 'liegt_vor' },
        { person_id: 103, gegen_rat: 'transport' },
        { person_id: 104, gegen_rat: 'behandlung' },
      ],
    );
    const a = abschnitt(b, 'hilfeleistungen', 'Verweigerungen gegen Rat');
    expect(wert(a, 'Behandlung abgelehnt')).toBe('1');
    expect(wert(a, 'Transport abgelehnt')).toBe('2');
    expect(wert(a, 'Unterschrift verweigert')).toBe('1');
    const keine = abschnitt(bericht([kontakt(18)]), 'hilfeleistungen', 'Verweigerungen gegen Rat');
    expect(wert(keine, 'Behandlung abgelehnt')).toBe('0');
    expect(wert(keine, 'Unterschrift verweigert')).toBeUndefined();
  });

  it('Kontakte je Einheit mit Abschnitt, ohne Einheit als Vermerk', () => {
    const einheit = (eid: number, name: string, abschnittName: string | null) => ({
      versorgende_einheit_id: eid,
      versorgende_einheit_name: name,
      versorgende_einheit_abschnitt_name: abschnittName,
    });
    const b = bericht([
      kontakt(18, einheit(1, 'Streife 1', 'Bühne')),
      kontakt(18, einheit(2, 'UHS', null)),
      kontakt(19, einheit(2, 'UHS', null)),
      kontakt(19),
    ]);
    const a = abschnitt(b, 'hilfeleistungen', 'Kontakte je Einheit');
    expect(tabelle(a).zeilen).toEqual([
      ['UHS', '—', '2'],
      ['Streife 1', 'Bühne', '1'],
    ]);
    expect(vermerke(a)).toEqual(['Ohne versorgende Einheit: 1']);
  });

  it('enthält keinen Namen, kein Geburtsdatum, keine Registriernummer Betroffener', () => {
    const text = JSON.stringify(
      bericht(
        [person({ antreff_ort: 'Fundort Quastenflosser', zustand: 'Wendelin-Zustand' })],
        [{ person_id: 1, transportmittel: 'RTW 1', gegen_rat: 'behandlung' }],
      ),
    );
    for (const merkmal of [...BETROFFENEN_MERKMALE, '"42"']) expect(text).not.toContain(merkmal);
  });

  it('ohne Kontakt „keine Einträge“, Modul ausgeblendet „nicht genutzt“', () => {
    expect(vermerke(block(bericht([]), 'hilfeleistungen').abschnitte[0])).toEqual([
      KEINE_EINTRAEGE,
    ]);
    const aus = verdichteEinsatzbericht(
      rohBericht({
        personen: { zustand: 'nicht-genutzt' },
        personenVerbleibAngaben: { zustand: 'nicht-genutzt' },
      }),
      konv,
      [...auswahl],
    );
    expect(vermerke(block(aus, 'hilfeleistungen').abschnitte[0])).toEqual([NICHT_GENUTZT]);
  });
});

describe('Anlage Materialverbrauch (LLH-1575, design.md D6)', () => {
  const auswahl = ['materialverbrauch'] as const;
  function anlage(aktiv: EinsatzMaterial[], entlassen: EinsatzMaterial[] = []) {
    const b = verdichteEinsatzbericht(
      rohBericht({ material: daten(aktiv), materialEntlassen: daten(entlassen) }),
      konv,
      [...auswahl],
    );
    return block(b, 'materialverbrauch').abschnitte[0];
  }

  it('summiert je Material über Posten, auch aus dem Einsatz genommene; Geräte fehlen', () => {
    const a = anlage(
      [
        material({ id: 1, ausgegeben: 4 }),
        material({ id: 2, material_id: 32, bezeichnung: 'Trage', art: 'geraet', menge: 1 }),
        material({
          id: 3,
          material_id: 33,
          bezeichnung: 'Kühlpack',
          kategorie: 'Sanitätsmaterial',
          ausgegeben: 0,
        }),
        material({
          id: 4,
          material_id: null,
          ist_adhoc: true,
          bezeichnung: 'Wasser 0,5 l',
          kategorie: null,
          ausgegeben: 24,
        }),
      ],
      [material({ id: 5, ausgegeben: 2 })],
    );
    expect(tabelle(a).kopf).toEqual(['Material', 'Kategorie', 'Ausgegeben']);
    expect(tabelle(a).zeilen).toEqual([
      ['Rettungsdecke', 'Sanitätsmaterial', '6'],
      ['Wasser 0,5 l', '—', '24'],
    ]);
  });

  it('ohne Verbrauch „keine Einträge“, Modul ausgeblendet „nicht genutzt“', () => {
    expect(vermerke(anlage([material({ ausgegeben: 0 })]))).toEqual([KEINE_EINTRAEGE]);
    const aus = verdichteEinsatzbericht(
      rohBericht({
        material: { zustand: 'nicht-genutzt' },
        materialEntlassen: { zustand: 'nicht-genutzt' },
      }),
      konv,
      [...auswahl],
    );
    expect(vermerke(block(aus, 'materialverbrauch').abschnitte[0])).toEqual([NICHT_GENUTZT]);
  });
});
