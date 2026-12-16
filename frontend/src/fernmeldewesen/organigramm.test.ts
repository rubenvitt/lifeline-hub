import { describe, expect, it } from 'vitest';
import type {
  Fernmeldeskizze,
  KommunikationsStelleMitKanaelen,
} from '../api/fernmeldeskizzeVertrag';
import type {
  Einheit,
  Einsatzabschnitt,
  Fuehrungsstelle,
  KommunikationsVerbindung,
  Sprechgruppe,
} from '../api/types';
import type { Quelle } from '../api/abrufZustand';
import { baueFernmeldenetz, type FernmeldenetzQuellen } from './fernmeldeskizze';
import { funkplanLuecken } from './funkplan';
import { countLuecken } from './luecken';
import { bildeAusschnitt, lueckenImAusschnitt } from './ausschnitt';
import {
  baueOrganigramm,
  lueckenSchluessel,
  lueckenZiele,
  sichtAuf,
  type Organigramm,
} from './organigramm';

/**
 * Das Organigramm des Kommunikationsplans (LLH-2601): Aufbau wie Bild K1 und die Regel der
 * Lücken-Schlüssel (LLH-2603): jede gezählte Lücke genau einmal, gleich viele wie `countLuecken`.
 */

const sg = (id: number, betriebsart: 'TMO' | 'DMO', bezeichnung: string, lokal = false) =>
  ({
    id,
    bezeichnung,
    betriebsart,
    aktiv: true,
    einsatz_lokal: lokal,
    sortier: id,
  }) as Sprechgruppe;
const EL = sg(1, 'TMO', '311_F_EL');
const SAN = sg(2, 'TMO', '311_F_SAN');
const DMO505 = sg(3, 'DMO', '505');
const LOKAL = sg(4, 'DMO', '507', true);

const tel = (id: number, mittel: KommunikationsVerbindung['mittel'], wert: string) => ({
  id,
  mittel,
  wert,
});

const abschnitt = (id: number, p: Partial<Einsatzabschnitt> = {}): Einsatzabschnitt => ({
  id,
  einsatz_id: 1,
  name: `Abschnitt ${id}`,
  sortier: id,
  sprechgruppen: [],
  verbindungen: [],
  ...p,
});

const einheit = (id: number, p: Partial<Einheit> = {}): Einheit =>
  ({
    id,
    einsatz_id: 1,
    name: `Einheit ${id}`,
    sortier: id,
    sprechgruppen: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    personal_mitglieder: [],
    ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    status: { quelle: 'ohne', verteilung: [] },
    verbindungen: [],
    ...p,
  }) as Einheit;

const stelle = (
  id: number,
  stellenart: KommunikationsStelleMitKanaelen['stellenart'],
  p: Partial<KommunikationsStelleMitKanaelen> = {},
): KommunikationsStelleMitKanaelen => ({
  id,
  stellenart,
  bezeichnung: `Stelle ${id}`,
  verbindungen: [],
  sprechgruppen: [],
  ...p,
});

const LEER_SKIZZE: Fernmeldeskizze = {
  lage: [],
  komponenten: [],
  verbindungen: [],
  bereiche: [],
  schriftfeld: {
    herausgeber: null,
    vs_vermerk: 'keiner',
    gueltig_ab: null,
    gez_name: null,
    gez_at: null,
  },
  stand: null,
};

const daten = <T>(d: T[]): Quelle<T> => ({ zustand: 'daten', daten: d });

function quellen(
  p: Partial<Omit<FernmeldenetzQuellen, 'skizze'>> & { skizze?: Partial<Fernmeldeskizze> } = {},
): FernmeldenetzQuellen {
  const { skizze, ...rest } = p;
  return {
    einsatzId: 7,
    abschnitte: daten([]),
    einheiten: daten([]),
    fuehrungsstelle: { zustand: 'daten', daten: null },
    sprechgruppen: daten([]),
    stellen: daten([]),
    fahrzeuge: daten([]),
    mitglieder: daten([]),
    skizze: { zustand: 'daten', daten: { ...LEER_SKIZZE, ...skizze } },
    rechte: { einheiten: true, einsatzabschnitte: true, verwaltung: true, fernmeldewesen: true },
    ...rest,
  };
}

const fs = (p: Partial<Fuehrungsstelle> = {}): FernmeldenetzQuellen['fuehrungsstelle'] => ({
  zustand: 'daten',
  daten: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [], ...p },
});

function bau(q: FernmeldenetzQuellen): { o: Organigramm; anzahl: number | null } {
  const netz = baueFernmeldenetz(q);
  const o = baueOrganigramm(netz, q);
  const { anzahl } = countLuecken(funkplanLuecken(q), netz.luecken);
  return { o, anzahl };
}

/** Die Übungslage des Entwurfs (Bild K1), verkürzt. */
const STARKREGEN = quellen({
  fuehrungsstelle: fs({
    rufname: 'Florian Musterstadt 11-1',
    bezeichnung: 'Führungsstelle',
    sprechgruppen: [EL],
    verbindungen: [tel(1, 'festnetz', '0561 123 4567'), tel(2, 'email', 'el@musterstadt.example')],
  }),
  abschnitte: daten([
    abschnitt(1, {
      name: 'Sanitätsdienst',
      kurzbezeichnung: 'EA 1',
      rufname: 'Rotkreuz Musterstadt 1/10-1',
      sprechgruppen: [SAN, EL],
      verbindungen: [tel(11, 'mobil', '0170 555 0101')],
    }),
    abschnitt(3, {
      name: 'Logistik',
      kurzbezeichnung: 'EA 3',
      rufname: 'Rotkreuz Musterstadt 1/30-1',
    }),
    abschnitt(4, {
      name: 'Personensuche',
      kurzbezeichnung: 'EA 4',
      sprechgruppen: [EL],
      ueber_abschnitt_id: null,
    }),
  ]),
  einheiten: daten([
    einheit(10, {
      name: 'Sanitätszug Musterstadt',
      abschnitt_id: 1,
      funkrufname: 'Musterstadt 64-1',
      sprechgruppen: [SAN, EL],
      verbindungen: [tel(101, 'mobil', '0170 1')],
    }),
    einheit(30, { name: 'Logistiktrupp', abschnitt_id: 3 }),
    einheit(40, {
      name: 'Erkundungstrupp Mühlbach',
      abschnitt_id: 4,
      funkrufname: 'Rotkreuz Musterstadt 1/41-1',
      sprechgruppen: [DMO505],
      verbindungen: [tel(401, 'festnetz', '0561 2')],
    }),
    einheit(41, {
      name: 'Trupp 2',
      abschnitt_id: 4,
      ueber_einheit_id: 40,
      funkrufname: 'Rotkreuz Musterstadt 1/42-1',
      sprechgruppen: [DMO505],
      verbindungen: [tel(411, 'mobil', '0170 3')],
    }),
    einheit(50, {
      name: 'Einheit ohne Abschnitt',
      funkrufname: 'Musterstadt 90-1',
      sprechgruppen: [EL],
      verbindungen: [tel(501, 'mobil', '0170 9')],
    }),
  ]),
  sprechgruppen: daten([EL, SAN, DMO505, LOKAL]),
  stellen: daten([
    stelle(5, 'leitstelle', {
      bezeichnung: 'ILS Musterstadt',
      verbindungen: [tel(51, 'festnetz', '0561 7000 112')],
    }),
    stelle(6, 'behoerde', { bezeichnung: 'Ordnungsamt Musterstadt' }),
    stelle(7, 'funktion', {
      funktion: 's5',
      funktion_label: 'S5',
      bezeichnung: 'Presse- und Medienarbeit',
      verbindungen: [tel(71, 'email', 'presse@musterstadt.example')],
    }),
  ]),
});

describe('baueOrganigramm · Aufbau (Bild K1)', () => {
  const { o } = bau(STARKREGEN);

  it('Einsatzleitung trägt Rufname, Verbindungen nach Mittel und ihre Sprechgruppe', () => {
    expect(o.einsatzleitung).toMatchObject({
      key: 'fs',
      erfasst: true,
      rufname: 'Florian Musterstadt 11-1',
    });
    expect(o.einsatzleitung!.verbindungen.festnetz.map((v) => v.wert)).toEqual(['0561 123 4567']);
    expect(o.einsatzleitung!.verbindungen.mobil).toEqual([]);
    expect(o.einsatzleitung!.verbindungen.email[0].verweis).toBe('mailto:el@musterstadt.example');
    expect(o.einsatzleitung!.sprechgruppen.map((s) => s.zeichen)).toEqual(['TMO 311_F_EL']);
  });

  it('gepflegte Führungsfunktionen stehen unter „Stab“, nicht bei den externen Stellen', () => {
    expect(o.einsatzleitung!.funktionen.map((f) => f.kennung)).toEqual([
      'S5 · Presse- und Medienarbeit',
    ]);
    expect(o.extern.map((x) => x.bezeichnung)).toEqual([
      'ILS Musterstadt',
      'Ordnungsamt Musterstadt',
    ]);
    expect(o.extern.map((x) => x.artLabel)).toEqual(['Leitstelle', 'Behörde']);
  });

  it('je Abschnitt ein Kasten mit Kurzbezeichnung, Rufname, Einheiten und Sprechgruppen', () => {
    expect(o.abschnitte.map((a) => [a.kurz, a.bezeichnung, a.rufname])).toEqual([
      ['EA 1', 'Sanitätsdienst', 'Rotkreuz Musterstadt 1/10-1'],
      ['EA 3', 'Logistik', 'Rotkreuz Musterstadt 1/30-1'],
      ['EA 4', 'Personensuche', null],
    ]);
    const ea1 = o.abschnitte[0];
    expect(ea1.sprechgruppen.map((s) => [s.zeichen, s.unterzeile])).toEqual([
      ['TMO 311_F_EL', 'mit der Einsatzleitung'],
      ['TMO 311_F_SAN', '2 Teilnehmer'],
    ]);
    expect(ea1.verbindungen.mobil.map((v) => v.verweis)).toEqual(['tel:01705550101']);
  });

  it('Einheit mit denselben Sprechgruppen wie ihr Abschnitt trägt keine Marke, abweichende schon', () => {
    const [ea1, , ea4] = o.abschnitte;
    expect(ea1.einheiten[0]).toMatchObject({ bezeichnung: 'Sanitätszug Musterstadt' });
    expect(ea1.einheiten[0].sprechgruppen).toEqual([]);
    const erkunder = ea4.einheiten[0];
    expect(erkunder.sprechgruppen.map((s) => s.zeichen)).toEqual(['DMO 505']);
    // Die Untereinheit hängt eingerückt darunter; gleich wie ihre obere Einheit: keine Marke.
    expect(erkunder.kinder.map((k) => [k.bezeichnung, k.sprechgruppen.length])).toEqual([
      ['Trupp 2', 0],
    ]);
  });

  it('Einheiten ohne Abschnitt bekommen ihren eigenen Kasten', () => {
    expect(o.ohneAbschnitt.map((e) => e.bezeichnung)).toEqual(['Einheit ohne Abschnitt']);
  });

  it('einsatzlokale Sprechgruppe ohne Teilnehmer steht in der Leiste darunter', () => {
    expect(o.weitereSprechgruppen.map((s) => [s.zeichen, s.luecken.map((l) => l.art)])).toEqual([
      ['DMO 507', ['lokal-ohne-zuordnung']],
    ]);
  });
});

describe('baueOrganigramm · Lücken am Ort', () => {
  it('Marken mit Schlüssel <element>:<art> an Abschnitt und Einheit', () => {
    const { o } = bau(STARKREGEN);
    const ea3 = o.abschnitte[1];
    expect(ea3.luecken.map((l) => l.schluessel)).toEqual(['ab-3:ohne-sprechgruppe']);
    expect(ea3.einheiten[0].luecken.map((l) => l.schluessel)).toEqual([
      'eh-30:ohne-funkrufname',
      'eh-30:ohne-telefon',
      'eh-30:ohne-sprechgruppe',
    ]);
    expect(ea3.lueckenzahl).toBe(4);
  });

  it('keine gemeinsame Sprechgruppe nennt die obere Stelle mit ihrer Kurzbezeichnung', () => {
    const { o } = bau(STARKREGEN);
    const erkunder = o.abschnitte[2].einheiten[0];
    expect(erkunder.luecken).toContainEqual({
      art: 'keine-gemeinsame',
      schluessel: 'eh-40:keine-gemeinsame',
      gegenstelle: 'EA 4',
    });
  });

  it('ohne Leitstelle steht „+ Leitstelle“ mit dem Schlüssel fs:leitstelle', () => {
    const { o, anzahl } = bau(quellen({ fuehrungsstelle: fs({ rufname: 'Florian 1' }) }));
    expect(o.leitstelleFehlt).toEqual({ art: 'leitstelle', schluessel: 'fs:leitstelle' });
    expect(lueckenSchluessel(o)).toEqual(['fs:leitstelle']);
    expect(anzahl).toBe(1);
  });

  it('Leitstelle ohne Verbindung trägt die Lücke selbst', () => {
    const { o } = bau(quellen({ stellen: daten([stelle(5, 'leitstelle')]) }));
    expect(o.leitstelleFehlt).toBeNull();
    expect(o.extern[0].luecken.map((l) => l.schluessel)).toEqual(['ks-5:leitstelle']);
  });

  it('Sprechgruppe mit nur einem Teilnehmer: Marke genau einmal, am Teilnehmer', () => {
    const solo = sg(9, 'DMO', '509');
    const { o } = bau(
      quellen({
        abschnitte: daten([abschnitt(1, { sprechgruppen: [solo] })]),
        sprechgruppen: daten([solo]),
      }),
    );
    expect(o.abschnitte[0].sprechgruppen[0].luecken.map((l) => l.schluessel)).toEqual([
      'sg-9:ein-teilnehmer',
    ]);
  });

  it('Schiene nur an einer Komponente: in der Leiste, damit ihre Lücke einen Ort hat', () => {
    const solo = sg(9, 'DMO', '509');
    const { o, anzahl } = bau(
      quellen({
        stellen: daten([stelle(5, 'leitstelle', { verbindungen: [tel(1, 'festnetz', '112')] })]),
        sprechgruppen: daten([solo]),
        skizze: {
          komponenten: [
            { id: 3, art: 'repeater', bezeichnung: 'Repeater', sprechgruppen: [solo] },
          ] as Fernmeldeskizze['komponenten'],
        },
      }),
    );
    expect(lueckenSchluessel(o)).toEqual(['sg-9:ein-teilnehmer']);
    expect(anzahl).toBe(1);
  });

  it('jede gezählte Lücke steht genau einmal (Zähler = Marken, Schlüssel eindeutig)', () => {
    const { o, anzahl } = bau(STARKREGEN);
    const schluessel = lueckenSchluessel(o);
    expect(new Set(schluessel).size).toBe(schluessel.length);
    expect(schluessel.length).toBe(anzahl);
    expect(o.lueckenzahl).toBe(anzahl);
  });

  it('Eigenschaft: auch über zufällige Lagen deckt sich die Zahl mit countLuecken', () => {
    let saat = 42;
    const zufall = (n: number) => {
      saat = (saat * 1103515245 + 12345) % 2 ** 31;
      return saat % n;
    };
    const gruppen = [EL, SAN, DMO505, LOKAL];
    const einige = () => gruppen.filter(() => zufall(3) === 0);
    for (let lauf = 0; lauf < 60; lauf++) {
      const abschnitte = Array.from({ length: 1 + zufall(4) }, (_, i) =>
        abschnitt(i + 1, {
          sprechgruppen: einige(),
          ueber_abschnitt_id: i > 0 && zufall(3) === 0 ? 1 : null,
        }),
      );
      const einheiten = Array.from({ length: zufall(7) }, (_, i) =>
        einheit(100 + i, {
          abschnitt_id: zufall(4) === 0 ? null : 1 + zufall(abschnitte.length),
          ueber_einheit_id: i > 0 && zufall(4) === 0 ? 100 : null,
          funkrufname: zufall(2) ? `Ruf ${i}` : null,
          sprechgruppen: einige(),
          verbindungen: zufall(2) ? [tel(1000 + i, 'mobil', '0170')] : [],
        }),
      );
      const q = quellen({
        fuehrungsstelle: zufall(2) ? fs({ rufname: 'Florian', sprechgruppen: einige() }) : fs(),
        abschnitte: daten(abschnitte),
        einheiten: daten(einheiten),
        sprechgruppen: daten(gruppen),
        stellen: daten(
          zufall(2)
            ? [stelle(5, 'leitstelle', zufall(2) ? { sprechgruppen: [] } : {})]
            : [stelle(6, 'behoerde')],
        ),
      });
      const { o, anzahl } = bau(q);
      const schluessel = lueckenSchluessel(o);
      expect(new Set(schluessel).size, `Lauf ${lauf}`).toBe(schluessel.length);
      expect(schluessel.length, `Lauf ${lauf}`).toBe(anzahl);
    }
  });
});

describe('sichtAuf · Ausschnitt und „Nur Lücken“ (LLH-2603)', () => {
  const netz = baueFernmeldenetz(STARKREGEN);
  const o = baueOrganigramm(netz, STARKREGEN);

  it('Ausschnitt zeigt nur seinen Abschnitt und zählt wie countLuecken im Ausschnitt', () => {
    for (const id of [1, 3, 4]) {
      const ausschnitt = bildeAusschnitt(STARKREGEN, `ab-${id}`);
      const sicht = sichtAuf(o, { ausschnitt, nurLuecken: false });
      expect(sicht.abschnitte.map((a) => a.id)).toEqual([id]);
      expect(sicht.ohneAbschnitt).toEqual([]);
      const imA = lueckenImAusschnitt(funkplanLuecken(STARKREGEN), netz.luecken, ausschnitt);
      const { anzahl } = countLuecken(imA.luecken, imA.netz);
      const schluessel = lueckenSchluessel(sicht);
      expect(new Set(schluessel).size, `ab-${id}`).toBe(schluessel.length);
      expect(schluessel.length, `ab-${id}`).toBe(anzahl);
      expect(sicht.lueckenzahl).toBe(anzahl);
    }
  });

  it('„Nur Lücken“ blendet Vollständiges aus, die Einsatzleitung bleibt, die Zahl bleibt', () => {
    const sicht = sichtAuf(o, { ausschnitt: null, nurLuecken: true });
    expect(sicht.einsatzleitung).toBeDefined();
    expect(sicht.lueckenzahl).toBe(o.lueckenzahl);
    expect(lueckenSchluessel(sicht).sort()).toEqual(lueckenSchluessel(o).sort());
    const vollstaendig = (e: { lueckenzahl: number }) => e.lueckenzahl === 0;
    expect(sicht.abschnitte.filter(vollstaendig)).toEqual([]);
    expect(sicht.ohneAbschnitt.filter(vollstaendig)).toEqual([]);
  });

  it('ohne Ausschnitt und ohne Filter bleibt das Organigramm unverändert', () => {
    expect(sichtAuf(o, { ausschnitt: null, nurLuecken: false })).toBe(o);
  });
});

describe('lueckenZiele · Folge für ‹ › (LLH-2603)', () => {
  const { o } = bau(STARKREGEN);
  const ziele = lueckenZiele(o);

  it('jede Marke genau einmal, mit sprechendem Namen', () => {
    expect(ziele.map((z) => z.schluessel).sort()).toEqual(lueckenSchluessel(o).sort());
    expect(ziele.find((z) => z.schluessel === 'eh-30:ohne-funkrufname')?.name).toBe(
      'Logistiktrupp, Funkrufname fehlt',
    );
    expect(ziele.find((z) => z.schluessel === 'eh-40:keine-gemeinsame')?.name).toBe(
      'Erkundungstrupp Mühlbach, keine gemeinsame mit EA 4',
    );
  });

  it('Lesereihenfolge: Einsatzleitung und externe Stellen vor den Abschnitten', () => {
    const ziele = lueckenZiele(bau({ ...STARKREGEN, stellen: daten([]) }).o);
    expect(ziele[0]).toMatchObject({ schluessel: 'fs:leitstelle', aufklappen: 'extern' });
    const erste = ziele.findIndex((z) => z.schluessel.startsWith('ab-'));
    const oben = ziele.map((z) => z.schluessel.startsWith('fs:'));
    const letzteOben = oben.lastIndexOf(true);
    expect(letzteOben).toBeLessThan(erste);
  });

  it('am Handy klappt jedes Ziel in einem Abschnitt dessen Zeile auf', () => {
    const imAbschnitt = ziele.filter((z) => /^(ab-3|eh-30):/.test(z.schluessel));
    expect(imAbschnitt).toHaveLength(4);
    for (const z of imAbschnitt) expect(z.aufklappen).toBe('ab-3');
    expect(ziele.find((z) => z.schluessel === 'sg-4:lokal-ohne-zuordnung')?.aufklappen).toBeNull();
  });
});
