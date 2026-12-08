import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import * as sf from './statusFarben';
import { abstand, kontrast } from '../test/farbmass';
import {
  antdAlgorithmus,
  antdToken,
  etbTypFarbenDunkel,
  etbTypFarbenHell,
  fachebeneFarbenDunkel,
  fachebeneFarbenHell,
  farbenDunkel,
  farbenHell,
  FREMDEBENEN_PALETTE,
  vorgangsPhaseFarbenDunkel,
  vorgangsPhaseFarbenHell,
  warnstufeFarbenDunkel,
  warnstufeFarbenHell,
  type Farbrollen,
} from './tokens';
import type { EinsatzStatus, MaterialStatus } from '../api/types';
import type { FachebeneQuelle } from '../api/fachebenen';

/** Vollständiger GlobalToken eines Modus — dieselbe Ableitung wie im `ThemeModeProvider`,
 *  damit der Test die echte Kette Rolle → antd-Token prüft und nicht ein Stück davon. */
function tokenFuer(farben: Farbrollen, dunkel: boolean) {
  return theme.getDesignToken({
    algorithm: antdAlgorithmus(dunkel),
    token: antdToken(farben),
  });
}

const hellToken = tokenFuer(farbenHell, false);
const dunkelToken = tokenFuer(farbenDunkel, true);
const ALLE_ROLLEN: sf.Statusrolle[] = ['alarm', 'achtung', 'normal', 'neutral', 'bedien', 'marke'];

/** Aus dem Modul abgeleitet statt handgepflegt, damit keine zusätzliche Karte am Kanal-Test
 *  vorbeiläuft. Die Liste unten ist der Wächter: kommt eine Karte dazu, wird sie laut. */
const ALLE_MAPS = Object.fromEntries(
  Object.entries(sf).filter(
    ([, wert]) =>
      !!wert &&
      typeof wert === 'object' &&
      Object.values(wert).every((e) => !!e && typeof e === 'object' && 'rolle' in e),
  ),
) as Record<string, Record<string, sf.StatusDarstellung>>;

describe('Statusfarb-Vertrag', () => {
  it('deckt alle neununddreißig Vertragskarten ab — eine weitere Map rutscht nicht still durch', () => {
    // „Karten“, nicht „Enums“: `dringlichkeit` ist über eine Statusrolle geschlüsselt und
    // beschriftet die Stufe selbst.
    expect(Object.keys(ALLE_MAPS).sort()).toEqual([
      'abgleichStatus',
      'abloesungEinstufung',
      'abschnittLagezustand',
      'aufbewahrungZustand',
      'belegungsArt',
      'besatzungsUrteil',
      'betreuungsstelleStatus',
      'brStatus',
      'capSchwere',
      'copernicusKlasse',
      'dienststatus',
      'dringlichkeit',
      'dwdWarnkriterium',
      'dwdWarnstufe',
      'einheitStaerkeUrteil',
      'einsatzStatus',
      'etbTyp',
      'hochwasserKlasse',
      'infotelefonStatus',
      'kartenBauStatus',
      'luftqualitaetIndex',
      'materialStatus',
      'odlStufe',
      'offlineKarteStatus',
      'pegelZustand',
      'personStatus',
      'raeumungszustand',
      'schadenAusmass',
      'schadenStatus',
      'schwaerzungsantragStand',
      'statusKategorie',
      'transportDurch',
      'uhsStatus',
      'uhsTyp',
      'verfuegbarkeit',
      'verpflegungDeckung',
      'verpflegungsstelleStatus',
      'warnstufeKarte',
      'warnstufeKennzahl',
    ]);
  });

  it('nennt, wer transportiert: Eigentransport als Achtung, fremd neutral (LLH-1332, D5)', () => {
    expect(sf.transportDurch.eigen).toEqual({ rolle: 'achtung', label: 'Eigentransport' });
    expect(sf.transportDurch.fremd).toEqual({ rolle: 'neutral', label: 'fremdes Rettungsmittel' });
    expect(sf.uebergabeOffen).toEqual({ rolle: 'achtung', label: 'Übergabe offen' });
  });

  it('kennt einen fehlenden oder unbekannten Personenstatus als neutral „unbekannt“ (LLH-1957)', () => {
    // Bis LLH-1779 las die Statusmarke `personStatus[status].rolle` und riss die ganze Liste mit.
    expect(sf.personStatusDarstellung('vermisst')).toBe(sf.personStatus.vermisst);
    for (const kaputt of [undefined, null, '', 'xyz']) {
      expect(sf.personStatusDarstellung(kaputt as never)).toEqual({
        rolle: 'neutral',
        label: 'unbekannt',
      });
    }
  });

  it('liest eine fehlende oder unbekannte Sichtung als „ohne Sichtung“ (LLH-1998)', () => {
    // `sichtung['xyz']` war `undefined`, und Liste, Detail und Druck stürzten beim Zeichnen ab.
    expect(sf.personSichtung('sk2')).toBe('sk2');
    expect(sf.personSichtung('unverletzt')).toBe('unverletzt');
    for (const kaputt of [undefined, null, '', 'xyz', 'ohne', 'toString']) {
      expect(sf.personSichtung(kaputt as never)).toBeNull();
    }
  });

  it('warnt bei einer Kontamination mit Wort, als Achtung, nicht als Alarm (LLH-1326, D11)', () => {
    // `alarm` kollidierte mit dem Rot von SK I; ein neutrales Wort ginge in der Zeile unter.
    expect(sf.kontamination).toEqual({ rolle: 'achtung', label: 'kontaminiert' });
  });

  it('gibt jedem Eintrag einen zweiten Kanal (WCAG 1.4.1)', () => {
    for (const [name, map] of Object.entries(ALLE_MAPS)) {
      for (const [schluessel, d] of Object.entries(map)) {
        expect(d.label, `${name}.${schluessel} ohne Text`).toBeTruthy();
        expect(d.label.trim(), `${name}.${schluessel} nur Leerraum`).not.toBe('');
      }
    }
  });

  it('hält die zwei Warnstufen-Lesarten getrennt — der Widerspruch ist benannt, nicht zufällig', () => {
    expect(sf.warnstufeKarte.keine.rolle).toBe('alarm');
    expect(sf.warnstufeKennzahl.keine.rolle).toBe('normal');
  });

  it('nutzt keine gesättigte Farbe für den Normalzustand (ASM, A1 Festlegung 5)', () => {
    expect(sf.uhsStatus.aktiv.rolle).toBe('normal');
    expect(sf.statusKategorie.verfuegbar.rolle).toBe('normal');
  });

  it('färbt den planmäßigen Endzustand „aufgelöst" neutral, nicht rot (LFH-962)', () => {
    expect(sf.uhsStatus.aufgeloest).toEqual({ rolle: 'neutral', label: 'aufgelöst' });
    expect(sf.brStatus.aufgeloest).toEqual({ rolle: 'neutral', label: 'aufgelöst' });
  });

  it('färbt nur die echte Unterbesetzung rot — „nicht erfasst" und „kein Soll" sind neutral (LFH-962)', () => {
    expect(sf.besatzungsUrteil).toEqual({
      nicht_erfasst: { rolle: 'neutral', label: 'Besatzung nicht erfasst' },
      kein_soll: { rolle: 'neutral', label: 'kein Soll' },
      erfuellt: { rolle: 'normal', label: 'Soll erfüllt' },
      unterbesetzt: { rolle: 'alarm', label: 'unterbesetzt' },
    });
  });

  it('eine unterbesetzte EINHEIT ist ein Führungshinweis (achtung), kein Alarm; sonst kein Zeichen (LLH-1029)', () => {
    // Dasselbe Wort wie am Fahrzeug, anderer Ton: dort rückt ein Fahrzeug unterbesetzt aus, hier
    // fehlt einem Zug eine Gruppe (Alarmbudget EEMUA 191). „Soll erfüllt“ bleibt neutral, damit
    // die Gliederung keinen Grün-Teppich trägt.
    expect(sf.einheitStaerkeUrteil).toEqual({
      kein_soll: { rolle: 'neutral', label: 'kein Soll' },
      erfuellt: { rolle: 'neutral', label: 'Soll erfüllt' },
      unterbesetzt: { rolle: 'achtung', label: 'unterbesetzt' },
    });
  });

  it('übersetzt den Dienststatus der Stammdaten an EINER Stelle (LFH-476)', () => {
    // Ein Stammdatum außer Dienst ist ein bewusster Zustand, keine Gefahr — wie
    // `verfuegbarkeit.gesperrt`. Die Katalog-Tabs lesen von hier (`stammdaten/dienststatus.tsx`).
    expect(sf.dienststatus.in_dienst).toEqual({ rolle: 'normal', label: 'in Dienst' });
    expect(sf.dienststatus.ausser_dienst).toEqual({ rolle: 'neutral', label: 'außer Dienst' });
  });

  it('`gebunden` ist Normalbetrieb und neutral, nicht gelb (Spec `statusrollen`, eon26eat D1)', () => {
    // Vorher `achtung`: im laufenden Einsatz war die Kräfte-Seite fast ganz gelb, und echter
    // Handlungsbedarf („unterbesetzt“, „ohne Leiter“) fiel nicht mehr auf.
    expect(sf.statusKategorie.gebunden.rolle).toBe('neutral');
    expect(sf.statusKategorie.verfuegbar.rolle).toBe('normal');
    expect(sf.statusKategorie.nicht_verfuegbar.rolle).toBe('alarm');
  });

  describe('fahrzeugStatusRolle: Sprechwunsch bleibt gelb (Spec `statusrollen`, eon26eat D2)', () => {
    it.each([5, 0])('FMS-Anker %i ist `achtung`, gleich welche Kategorie', (anker) => {
      expect(sf.fahrzeugStatusRolle('gebunden', anker)).toBe('achtung');
      expect(sf.fahrzeugStatusRolle('verfuegbar', anker)).toBe('achtung');
    });

    it.each([3, 4, 7])('FMS-Anker %i nimmt die Rolle der Kategorie', (anker) => {
      expect(sf.fahrzeugStatusRolle('gebunden', anker)).toBe('neutral');
    });

    it('ohne Anker gilt die Kategorie', () => {
      expect(sf.fahrzeugStatusRolle('gebunden', null)).toBe('neutral');
      expect(sf.fahrzeugStatusRolle('gebunden', undefined)).toBe('neutral');
      expect(sf.fahrzeugStatusRolle('nicht_verfuegbar', null)).toBe('alarm');
    });
  });

  it('trägt selbst keinen Farbwert — Farben stehen nur in tokens.ts/rollen.css', () => {
    for (const map of Object.values(ALLE_MAPS)) {
      for (const d of Object.values(map)) {
        expect(JSON.stringify(d)).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
      }
    }
  });

  it('übersetzt jede Rolle in einen Farbwert des aktiven Modus', () => {
    for (const rolle of ALLE_ROLLEN) {
      for (const token of [hellToken, dunkelToken]) {
        expect(sf.rollenFarbe(rolle, token), `${rolle} ohne Farbwert`).toMatch(/^(#|rgb)/i);
      }
    }
  });

  // Nur Verschiedenheit, nicht Unterscheidbarkeit: `marke` und `alarm` sind beide Rot in anderer
  // Sättigung; den zweiten Kanal trägt `label`.
  it('gibt in BEIDEN Modi keiner Rolle den Farbwert einer anderen', () => {
    for (const token of [hellToken, dunkelToken]) {
      const werte = ALLE_ROLLEN.map((r) => sf.rollenFarbe(r, token).toLowerCase());
      expect(new Set(werte).size).toBe(werte.length);
    }
  });

  it('folgt dem Modus — `marke` hat keinen antd-Token und muss trotzdem umschalten', () => {
    expect(sf.rollenFarbe('marke', hellToken)).toBe(farbenHell.marke);
    expect(sf.rollenFarbe('marke', dunkelToken)).toBe(farbenDunkel.marke);
    expect(sf.rollenFarbe('alarm', hellToken)).not.toBe(sf.rollenFarbe('alarm', dunkelToken));
  });

  it('fällt ohne unsere Tokens auf den Hellmodus zurück, statt zu werfen', () => {
    expect(sf.rollenFarbe('marke', theme.getDesignToken({}))).toBe(farbenHell.marke);
  });
});

describe('Warnstufe als Fläche (LFH-368 · B5h)', () => {
  it('pinnt die zwei neuen Intensitäten byte-genau', () => {
    expect(farbenHell.achtungFuellungStark).toBe('rgba(122, 82, 0, 0.2)');
    expect(farbenHell.alarmFuellungStark).toBe('rgba(176, 35, 24, 0.2)');
    // Dieselbe Intensität, der Farbton aus `achtung` #e8cc3a bzw. `alarm` #ff6b6b.
    expect(farbenDunkel.achtungFuellungStark).toBe('rgba(232, 204, 58, 0.24)');
    expect(farbenDunkel.alarmFuellungStark).toBe('rgba(255, 107, 107, 0.24)');
  });

  it('nutzt DREI Farbtöne für fünf Stufen — keine sechste Farbe', () => {
    expect(sf.warnstufeFlaeche.keine.fuellung).toBeNull();
    expect(sf.warnstufeFlaeche.niedrig.fuellung).toBe('achtungFuellung');
    expect(sf.warnstufeFlaeche.mittel.fuellung).toBe('achtungFuellungStark');
    expect(sf.warnstufeFlaeche.hoch.fuellung).toBe('alarmFuellung');
    expect(sf.warnstufeFlaeche.akut.fuellung).toBe('alarmFuellungStark');
  });

  it('gibt jeder Stufe einen zweiten Kanal — Text UND Kürzel', () => {
    for (const [stufe, d] of Object.entries(sf.warnstufeFlaeche)) {
      expect(d.label.trim(), `${stufe} ohne Text`).not.toBe('');
      expect(d.kuerzel.trim(), `${stufe} ohne Kürzel`).not.toBe('');
    }
    // Fünf Kürzel, fünf verschiedene — sonst trägt der Kanal nichts.
    const kuerzel = Object.values(sf.warnstufeFlaeche).map((d) => d.kuerzel);
    expect(new Set(kuerzel).size).toBe(kuerzel.length);
  });

  it('folgt dem Modus — genau das konnte `warnstufeFarbe` nicht', () => {
    expect(sf.flaechenFarbe('akut', hellToken)).toBe(farbenHell.alarmFuellungStark);
    expect(sf.flaechenFarbe('akut', dunkelToken)).toBe(farbenDunkel.alarmFuellungStark);
    expect(sf.flaechenFarbe('akut', hellToken)).not.toBe(sf.flaechenFarbe('akut', dunkelToken));
  });

  it('liefert für `keine` eine leere Fläche, keinen Farbwert', () => {
    expect(sf.flaechenFarbe('keine', hellToken)).toBe('transparent');
    expect(sf.flaechenFarbe('keine', dunkelToken)).toBe('transparent');
  });

  it('bleibt wie die Sichtung aus der Rollen-Abdeckung heraus', () => {
    // Eine Fläche ist keine Statusrolle und gehört deshalb nicht in `ALLE_MAPS`.
    expect(Object.keys(ALLE_MAPS)).not.toContain('warnstufeFlaeche');
    expect(Object.keys(ALLE_MAPS)).not.toContain('sichtung');
    // Ebenso die Ebenenfarbe der Fachebenen (LFH-593): eine Identität, keine Statusrolle.
    expect(Object.keys(ALLE_MAPS)).not.toContain('fachebeneFarbe');
    expect(Object.keys(ALLE_MAPS)).toHaveLength(39);
  });
});

describe('dwdWarnkriterium (LLH-2421): Stundenwert der Vorhersage → Marke', () => {
  const wort = (d: sf.StatusDarstellung | null) => (d ? `${d.rolle} ${d.label}` : null);

  it('Böen: erst über 50 km/h, die übrigen Stufen ab ihrem unteren Wert', () => {
    expect(sf.dwdKriteriumBoeen(50)).toBeNull();
    expect(wort(sf.dwdKriteriumBoeen(51))).toBe('achtung Windböen');
    expect(wort(sf.dwdKriteriumBoeen(64))).toBe('achtung Windböen');
    expect(wort(sf.dwdKriteriumBoeen(65))).toBe('achtung Sturmböen');
    expect(wort(sf.dwdKriteriumBoeen(89))).toBe('achtung Sturmböen');
    expect(wort(sf.dwdKriteriumBoeen(90))).toBe('achtung Schwere Sturmböen');
    expect(wort(sf.dwdKriteriumBoeen(104))).toBe('achtung Schwere Sturmböen');
    expect(wort(sf.dwdKriteriumBoeen(105))).toBe('alarm Orkanartige Böen');
    expect(wort(sf.dwdKriteriumBoeen(119))).toBe('alarm Orkanartige Böen');
    expect(wort(sf.dwdKriteriumBoeen(120))).toBe('alarm Orkanböen');
    expect(wort(sf.dwdKriteriumBoeen(160))).toBe('alarm Orkanböen');
  });

  it('Regen in 1 h: ab 15 mm, heftig über 25, extrem über 40', () => {
    expect(sf.dwdKriteriumRegen(14.9)).toBeNull();
    expect(wort(sf.dwdKriteriumRegen(15))).toBe('achtung Starkregen');
    expect(wort(sf.dwdKriteriumRegen(25))).toBe('achtung Starkregen');
    expect(wort(sf.dwdKriteriumRegen(25.1))).toBe('alarm Heftiger Starkregen');
    expect(wort(sf.dwdKriteriumRegen(40))).toBe('alarm Heftiger Starkregen');
    expect(wort(sf.dwdKriteriumRegen(40.1))).toBe('alarm Extrem heftiger Starkregen');
  });

  it('Temperatur: Frost unter 0 °C, strenger Frost unter −10 °C', () => {
    expect(sf.dwdKriteriumFrost(0)).toBeNull();
    expect(wort(sf.dwdKriteriumFrost(-0.1))).toBe('achtung Frost');
    expect(wort(sf.dwdKriteriumFrost(-10))).toBe('achtung Frost');
    expect(wort(sf.dwdKriteriumFrost(-10.1))).toBe('achtung Strenger Frost');
  });

  it('verglichen wird der gerundete, angezeigte Wert: Zahl und Marke widersprechen sich nie', () => {
    // Böen stehen als ganze km/h da, Regen und Temperatur mit einer Nachkommastelle.
    expect(sf.dwdKriteriumBoeen(50.4)).toBeNull();
    expect(wort(sf.dwdKriteriumBoeen(50.6))).toBe('achtung Windböen');
    expect(wort(sf.dwdKriteriumBoeen(64.4))).toBe('achtung Windböen');
    expect(wort(sf.dwdKriteriumBoeen(64.6))).toBe('achtung Sturmböen');
    expect(sf.dwdKriteriumRegen(14.94)).toBeNull();
    expect(wort(sf.dwdKriteriumRegen(14.96))).toBe('achtung Starkregen');
    expect(wort(sf.dwdKriteriumRegen(25.04))).toBe('achtung Starkregen');
    expect(sf.dwdKriteriumFrost(-0.04)).toBeNull();
    expect(wort(sf.dwdKriteriumFrost(-0.06))).toBe('achtung Frost');
    // Halbe Werte runden wie die Anzeige vom Nullpunkt weg: −0,05 zeigt „−0,1“ und ist Frost,
    // −10,05 zeigt „−10,1“ und ist strenger Frost.
    expect(wort(sf.dwdKriteriumFrost(-0.05))).toBe('achtung Frost');
    expect(wort(sf.dwdKriteriumFrost(-10.05))).toBe(wort(sf.dwdKriteriumFrost(-10.1)));
    expect(wort(sf.dwdKriteriumFrost(-10.05))).not.toBe('achtung Frost');
  });

  it('ohne lesbaren Wert keine Marke', () => {
    for (const leer of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(sf.dwdKriteriumBoeen(leer)).toBeNull();
      expect(sf.dwdKriteriumRegen(leer)).toBeNull();
      expect(sf.dwdKriteriumFrost(leer)).toBeNull();
    }
  });

  it('Ton wie die amtliche Warnstufe: DWD-Stufe 1–2 achtung, 3–4 alarm; keine Stufe ist Blau', () => {
    const alarm = Object.entries(sf.dwdWarnkriterium)
      .filter(([, d]) => d.rolle === 'alarm')
      .map(([k]) => k)
      .sort();
    expect(alarm).toEqual([
      'extrem_heftiger_starkregen',
      'heftiger_starkregen',
      'orkanartige_boeen',
      'orkanboeen',
    ]);
    for (const d of Object.values(sf.dwdWarnkriterium)) {
      expect(['alarm', 'achtung']).toContain(d.rolle);
    }
  });
});

describe('dwdWarnstufe (LFH-633)', () => {
  // Byte-Pin gegen handgeschriebene Literale: die amtlichen Bezeichnungen des DWD sind der
  // zweite Kanal, je zwei Stufen teilen sich eine Rolle.
  it('bildet die vier DWD-Stufen auf Rolle und amtliche Bezeichnung ab', () => {
    expect(sf.dwdWarnstufe.gering).toEqual({ rolle: 'achtung', label: 'Wetterwarnung' });
    expect(sf.dwdWarnstufe.maessig).toEqual({ rolle: 'achtung', label: 'Markantes Wetter' });
    expect(sf.dwdWarnstufe.schwer).toEqual({ rolle: 'alarm', label: 'Unwetterwarnung' });
    expect(sf.dwdWarnstufe.extrem).toEqual({ rolle: 'alarm', label: 'Extremes Unwetter' });
  });

  it('keine Warnstufe ist Bedienblau oder neutral — eine amtliche Warnung ist kein Ruhezustand', () => {
    for (const d of Object.values(sf.dwdWarnstufe)) {
      expect(['achtung', 'alarm']).toContain(d.rolle);
    }
  });
});

describe('dwdStufeAusSeverity (LFH-662)', () => {
  it('bildet die CAP-Schwere des DWD-WFS auf die vier DWD-Stufen ab, wie der Server', () => {
    expect(sf.dwdStufeAusSeverity('Minor')).toBe('gering');
    expect(sf.dwdStufeAusSeverity('Moderate')).toBe('maessig');
    expect(sf.dwdStufeAusSeverity('Severe')).toBe('schwer');
    expect(sf.dwdStufeAusSeverity('Extreme')).toBe('extrem');
    // Groß-/Kleinschreibung zählt nicht (`stufe_aus_severity` im Backend vergleicht ebenso).
    expect(sf.dwdStufeAusSeverity('severe')).toBe('schwer');
  });

  it('erfindet keine Stufe für eine unbekannte Schwere', () => {
    for (const v of ['Unknown', '', 'x', null, undefined]) {
      expect(sf.dwdStufeAusSeverity(v)).toBeNull();
    }
  });
});

describe('capSchwere (LFH-662)', () => {
  // Byte-Pin: das Wort ist der zweite Kanal (WCAG 1.4.1); die Rollen sind dieselben wie bei
  // `dwdWarnstufe`, damit dieselbe CAP-Stufe überall gleich gefärbt ist.
  it('bildet die vier CAP-Stufen auf Rolle und Wort ab', () => {
    expect(sf.capSchwere).toEqual({
      extreme: { rolle: 'alarm', label: 'Extrem' },
      severe: { rolle: 'alarm', label: 'Schwer' },
      moderate: { rolle: 'achtung', label: 'Mäßig' },
      minor: { rolle: 'achtung', label: 'Gering' },
    });
  });

  it('färbt jede CAP-Stufe wie die gleiche DWD-Stufe, keine ist Bedienblau', () => {
    expect(sf.capSchwere.minor.rolle).toBe(sf.dwdWarnstufe.gering.rolle);
    expect(sf.capSchwere.moderate.rolle).toBe(sf.dwdWarnstufe.maessig.rolle);
    expect(sf.capSchwere.severe.rolle).toBe(sf.dwdWarnstufe.schwer.rolle);
    expect(sf.capSchwere.extreme.rolle).toBe(sf.dwdWarnstufe.extrem.rolle);
    for (const d of Object.values(sf.capSchwere)) expect(d.rolle).not.toBe('bedien');
  });

  it('schlägt eine Schwere unabhängig von der Schreibweise nach', () => {
    expect(sf.capSchwereVon('Severe')).toEqual(sf.capSchwere.severe);
    expect(sf.capSchwereVon('MINOR')).toEqual(sf.capSchwere.minor);
    expect(sf.capSchwereVon('Unknown')).toBeNull();
    expect(sf.capSchwereVon(null)).toBeNull();
  });
});

describe('pegelZustand (LFH-881)', () => {
  // Byte-Pin: das Wort ist der zweite Kanal (WCAG 1.4.1). Über MHW ist keine Meldestufe, deshalb
  // `achtung` statt `alarm`; unter MNW ist das Gegenstück und trägt dieselbe Rolle
  // (`openspec/changes/archive/2026-10-04-lfh-881-pegelzustand-statusvertrag/design.md` D1–D3).
  it('bildet die drei aussagekräftigen PEGELONLINE-Zustände auf Rolle und Wort ab', () => {
    expect(sf.pegelZustand).toEqual({
      high: { rolle: 'achtung', label: 'Hoch' },
      normal: { rolle: 'normal', label: 'Normal' },
      low: { rolle: 'achtung', label: 'Niedrig' },
    });
  });

  it('färbt keinen Zustand in Alarm oder Bedienblau', () => {
    for (const d of Object.values(sf.pegelZustand)) {
      expect(d.rolle).not.toBe('alarm');
      expect(d.rolle).not.toBe('bedien');
    }
  });

  it('schlägt nur die drei Wire-Werte nach, alles andere ist `null`', () => {
    expect(sf.pegelZustandVon('high')).toEqual(sf.pegelZustand.high);
    expect(sf.pegelZustandVon('low')).toEqual(sf.pegelZustand.low);
    for (const v of ['unknown', 'commented', 'out-dated', 'constructor', '', null, undefined, 3]) {
      expect(sf.pegelZustandVon(v)).toBeNull();
    }
  });
});

describe('abloesungEinstufung (LFH-635)', () => {
  it('bildet die drei Stufen auf Rolle und Wort ab', () => {
    expect(sf.abloesungEinstufung.planmaessig).toEqual({ rolle: 'neutral', label: 'planmäßig' });
    expect(sf.abloesungEinstufung.vorwarnung).toEqual({
      rolle: 'achtung',
      label: 'Ablösung bald fällig',
    });
    expect(sf.abloesungEinstufung.ueberfaellig).toEqual({ rolle: 'alarm', label: 'überfällig' });
  });
});

describe('aufbewahrungZustand (LFH-23, design.md D4)', () => {
  // Byte-Pin gegen handgeschriebene Literale: das Wort ist der zweite Kanal (WCAG 1.4.1).
  it('bildet die zehn Zustände auf Rolle und Wort ab', () => {
    expect(sf.aufbewahrungZustand).toEqual({
      ohne_frist: { rolle: 'neutral', label: 'ohne Frist' },
      frist_laeuft: { rolle: 'neutral', label: 'Frist läuft' },
      faellig: { rolle: 'achtung', label: 'fällig' },
      vorgemerkt: { rolle: 'achtung', label: 'zur Löschung vorgemerkt' },
      schwaerzung_ausstehend: { rolle: 'alarm', label: 'Schwärzung steht aus' },
      geschwaerzt: { rolle: 'neutral', label: 'geschwärzt' },
      schwaerzung_beantragt: { rolle: 'achtung', label: 'Schwärzung beantragt' },
      // LFH-750: endgültige Löschung des Skeletts.
      loeschung_ausstehend: { rolle: 'alarm', label: 'Löschung steht aus' },
      endgueltig_geloescht: { rolle: 'neutral', label: 'endgültig gelöscht' },
      // LLH-1494: an die verwahrende Gegenstelle übergeben.
      verwahrt: { rolle: 'neutral', label: 'verwahrt' },
    });
  });

  it('Stand eines Löschersuchens (LFH-751): nur „offen“ ist hervorgehoben', () => {
    expect(sf.schwaerzungsantragStand).toEqual({
      offen: { rolle: 'achtung', label: 'offen' },
      zurueckgenommen: { rolle: 'neutral', label: 'zurückgenommen' },
      vollzogen: { rolle: 'neutral', label: 'vollzogen' },
    });
  });

  it('kein Zustand ist Bedienblau — Wiederherstellen ist eine Aktion, kein Zustand', () => {
    for (const d of Object.values(sf.aufbewahrungZustand)) {
      expect(d.rolle).not.toBe('bedien');
    }
  });
});

describe('verpflegungDeckung (LFH-634, design.md D3)', () => {
  // Byte-Pin gegen handgeschriebene Literale: das Wort ist der zweite Kanal (WCAG 1.4.1).
  it('bildet die drei Einstufungen auf Rolle und Wort ab', () => {
    expect(sf.verpflegungDeckung.gedeckt).toEqual({ rolle: 'normal', label: 'gedeckt' });
    expect(sf.verpflegungDeckung.offen).toEqual({ rolle: 'neutral', label: 'offen' });
    expect(sf.verpflegungDeckung.unterdeckung).toEqual({ rolle: 'alarm', label: 'Unterdeckung' });
  });

  it('führt genau die drei Einstufungen', () => {
    expect(Object.keys(sf.verpflegungDeckung).sort()).toEqual(['gedeckt', 'offen', 'unterdeckung']);
  });
});

describe('verpflegungsstelleStatus (LLH-1040, wie brStatus)', () => {
  it('färbt geplant und aufgelöst neutral, aktiv normal, mit Wort', () => {
    expect(sf.verpflegungsstelleStatus).toEqual({
      geplant: { rolle: 'neutral', label: 'geplant' },
      aktiv: { rolle: 'normal', label: 'aktiv' },
      aufgeloest: { rolle: 'neutral', label: 'aufgelöst' },
    });
  });
});

describe('Betreuung (LFH-639, design.md D8)', () => {
  // Byte-Pin gegen handgeschriebene Literale. `bedien` kommt nicht vor: die Rolle trägt eine
  // aktive Beziehung (Übergabe, Reservierung, Verortung), keinen Zustand der Entität selbst.
  it('bildet die vier Räumungszustände ab — „läuft" ist planmäßig und neutral (eon26eat D3)', () => {
    expect(sf.raeumungszustand).toEqual({
      angeordnet: { rolle: 'achtung', label: 'angeordnet' },
      laeuft: { rolle: 'neutral', label: 'läuft' },
      geraeumt: { rolle: 'normal', label: 'geräumt' },
      aufgehoben: { rolle: 'neutral', label: 'aufgehoben' },
    });
  });

  it('bildet die drei Stellenstatus ab — „geschlossen" ist umkehrbar und kein Alarm', () => {
    expect(sf.betreuungsstelleStatus).toEqual({
      vorbereitet: { rolle: 'neutral', label: 'vorbereitet' },
      in_betrieb: { rolle: 'normal', label: 'in Betrieb' },
      geschlossen: { rolle: 'neutral', label: 'geschlossen' },
    });
  });

  it('vergibt in beiden Karten nie `bedien`', () => {
    const rollen = [
      ...Object.values(sf.raeumungszustand),
      ...Object.values(sf.betreuungsstelleStatus),
    ].map((d) => d.rolle);
    expect(rollen).not.toContain('bedien');
  });
});

describe('auslastung (LFH-639, design.md D8)', () => {
  const FAST_VOLL = { rolle: 'achtung', label: 'fast voll' };
  const VOLL = { rolle: 'alarm', label: 'voll' };
  const UEBERBELEGT = { rolle: 'alarm', label: 'überbelegt' };

  it('stuft ohne Kapazität nicht ein — es gibt keine Zahl, gegen die man messen könnte', () => {
    expect(sf.auslastung(40, null)).toBeNull();
    expect(sf.auslastung(40, undefined)).toBeNull();
  });

  it('stuft ohne Meldung nicht ein — keine Meldung ist nicht 0', () => {
    expect(sf.auslastung(null, 150)).toBeNull();
    expect(sf.auslastung(undefined, 150)).toBeNull();
  });

  it('Grenzen bei Kapazität 100: 89 % nichts, 90 % fast voll, 100 % voll, 101 % überbelegt', () => {
    expect(sf.auslastung(89, 100)).toBeNull();
    expect(sf.auslastung(90, 100)).toEqual(FAST_VOLL);
    expect(sf.auslastung(99, 100)).toEqual(FAST_VOLL);
    expect(sf.auslastung(100, 100)).toEqual(VOLL);
    expect(sf.auslastung(101, 100)).toEqual(UEBERBELEGT);
  });

  it('Grenzen bei nicht runder Kapazität 150 — ganzzahlig verglichen, keine Gleitkomma-Kante', () => {
    // 90 % von 150 = 135. 134 liegt darunter (89,3 %), 135 genau auf der Schwelle.
    expect(sf.auslastung(134, 150)).toBeNull();
    expect(sf.auslastung(135, 150)).toEqual(FAST_VOLL);
    expect(sf.auslastung(149, 150)).toEqual(FAST_VOLL);
    expect(sf.auslastung(150, 150)).toEqual(VOLL);
    expect(sf.auslastung(151, 150)).toEqual(UEBERBELEGT);
  });

  it('Grenze bei Kapazität 7, wo 90 % keine ganze Zahl ist (6,3)', () => {
    expect(sf.auslastung(6, 7)).toBeNull();
    expect(sf.auslastung(7, 7)).toEqual(VOLL);
  });

  it('eine leere Stelle ist nicht eingestuft, auch bei kleiner Kapazität', () => {
    expect(sf.auslastung(0, 1)).toBeNull();
    expect(sf.auslastung(1, 1)).toEqual(VOLL);
  });

  it('trägt immer ein Wort — der zweite Kanal ist Pflicht', () => {
    for (const [b, k] of [
      [90, 100],
      [100, 100],
      [170, 150],
    ] as const) {
      expect(sf.auslastung(b, k)?.label.trim()).toBeTruthy();
    }
  });
});

describe('materialStatus', () => {
  // Byte-Pin gegen HANDGESCHRIEBENE Literale, nie gegen die Konstante selbst:
  // sonst prüfte der Test die Karte gegen sich selbst.
  it('bildet alle fünf Wire-Werte auf Rolle und Label ab', () => {
    expect(sf.materialStatus.einsatzbereit).toEqual({ rolle: 'normal', label: 'einsatzbereit' });
    expect(sf.materialStatus.im_einsatz).toEqual({ rolle: 'bedien', label: 'im Einsatz' });
    expect(sf.materialStatus.defekt).toEqual({ rolle: 'alarm', label: 'defekt' });
    expect(sf.materialStatus.verbraucht).toEqual({ rolle: 'alarm', label: 'verbraucht' });
    expect(sf.materialStatus.desinfektion_noetig).toEqual({
      rolle: 'achtung',
      label: 'Desinfektion nötig',
    });
  });

  it('deckt das Enum vollständig ab — eine sechste Variante bricht hier', () => {
    const alle: MaterialStatus[] = [
      'einsatzbereit',
      'im_einsatz',
      'defekt',
      'verbraucht',
      'desinfektion_noetig',
    ];
    expect(Object.keys(sf.materialStatus).sort()).toEqual([...alle].sort());
  });

  it('trägt an jedem Wert den zweiten Kanal — zwei Werte teilen sich `alarm`', () => {
    // `defekt` und `verbraucht` sind beide rot. Ohne unterscheidbares Label wäre die
    // Farbe der einzige Kanal, und genau das verbietet WCAG 1.4.1.
    expect(sf.materialStatus.defekt.label).not.toBe(sf.materialStatus.verbraucht.label);
    for (const d of Object.values(sf.materialStatus)) expect(d.label.length).toBeGreaterThan(0);
  });
});

describe('Betroffenen-Farbachsen (LFH-455)', () => {
  it('bewahrt die fachliche Farbsprache als eigene Achse', () => {
    expect(Object.fromEntries(Object.entries(sf.sichtung).map(([k, d]) => [k, d.farbe]))).toEqual({
      sk1: 'rot',
      sk2: 'gelb',
      sk3: 'gruen',
      sk4: 'blau',
      tot: 'schwarz',
      unverletzt: null,
    });
    expect(Object.values(sf.sichtung).every((d) => d.label.trim().length > 0)).toBe(true);
  });
  it('ordnet Schadensstatus und Schadensausmaß ihren Rollen zu', () => {
    expect(sf.schadenStatus).toEqual({
      offen: { label: 'offen', rolle: 'neutral' },
      uebergeben: { label: 'übergeben', rolle: 'bedien' },
      abgeschlossen: { label: 'abgeschlossen', rolle: 'neutral' },
    });
    expect(
      Object.fromEntries(Object.entries(sf.schadenAusmass).map(([k, d]) => [k, d.rolle])),
    ).toEqual({ gering: 'neutral', mittel: 'achtung', gross: 'achtung', katastrophal: 'alarm' });
  });
  it('kennzeichnet Bezüge als Beziehung mit expliziter Beschriftung', () => {
    expect(sf.bezugsDarstellung('UHS Nord')).toEqual({ label: 'UHS Nord', rolle: 'bedien' });
  });
});

/**
 * Die Zuordnung ist zitiert (A0-Spec §6, Prüflistenzeile 7); geprüft werden Vollständigkeit,
 * Rollen und echte Beschriftungen.
 */
describe('einsatzStatus (LFH-345 · C10 Befund M14, LFH-358)', () => {
  it('deckt das Enum vollständig ab — eine dritte Variante bricht hier', () => {
    // Literal statt `Object.keys(…)`, sonst prüfte die Zusicherung die Map gegen sich selbst. Ein
    // dritter Wert aus dem Codegen bricht schon den `EinsatzStatus[]`-Typcheck.
    const alle: EinsatzStatus[] = ['aktiv', 'abgeschlossen'];
    expect(Object.keys(sf.einsatzStatus).sort()).toEqual([...alle].sort());
  });

  it('zeigt ein Wort, nicht den Wire-Wert — genau der gemeldete Mangel', () => {
    // Ein `label` gleich dem Wire-Schlüssel wäre der rohe Enum-String im Seitenkopf, nur als
    // gepflegte Beschriftung getarnt.
    for (const [wire, d] of Object.entries(sf.einsatzStatus)) {
      expect(d.label).not.toBe(wire);
    }
    expect(sf.einsatzStatus.aktiv.label).toBe('Aktiv');
    expect(sf.einsatzStatus.abgeschlossen.label).toBe('Abgeschlossen');
  });

  it('trägt die zitierten Rollen — kein erfundener Farbwert', () => {
    expect(sf.einsatzStatus.aktiv.rolle).toBe('normal');
    expect(sf.einsatzStatus.abgeschlossen.rolle).toBe('neutral');
  });
});

describe('dringlichkeit (LFH-395, hierher mit LFH-358)', () => {
  it('bleibt über die drei stufbaren Rollen geschlüsselt, nicht über alle sechs', () => {
    // Je Stufe ein Wort UND ein Formzeichen (dreieck, balken, kreis); ein vierter Schlüssel
    // bräuchte eine vierte Form.
    expect(Object.keys(sf.dringlichkeit).sort()).toEqual(['achtung', 'alarm', 'normal']);
  });

  it('trägt den zweiten UND dritten Kanal — Wort und Form, je Stufe verschieden', () => {
    const formen = Object.values(sf.dringlichkeit).map((d) => d.form);
    expect(new Set(formen).size).toBe(formen.length);
    expect(formen).not.toContain(undefined);
    expect(sf.dringlichkeit.alarm.label).toBe('dringend');
  });
});

describe('luftqualitaetIndex (LFH-79)', () => {
  it('deckt die fünf UBA-Stufen und „keine Daten" ab', () => {
    // LITERAL: dieselben Wire-Wörter pinnt `karte::luftqualitaet::tests::bildet_die_indexstufen_ab`.
    expect(Object.keys(sf.luftqualitaetIndex).sort()).toEqual([
      'gut',
      'keine_daten',
      'maessig',
      'schlecht',
      'sehr_gut',
      'sehr_schlecht',
    ]);
  });

  it('legt fünf Stufen auf drei Rollen — ohne Blau', () => {
    expect(sf.luftqualitaetIndex.sehr_gut.rolle).toBe('normal');
    expect(sf.luftqualitaetIndex.gut.rolle).toBe('normal');
    expect(sf.luftqualitaetIndex.maessig.rolle).toBe('achtung');
    expect(sf.luftqualitaetIndex.schlecht.rolle).toBe('alarm');
    expect(sf.luftqualitaetIndex.sehr_schlecht.rolle).toBe('alarm');
    expect(sf.luftqualitaetIndex.keine_daten.rolle).toBe('neutral');
  });

  it('unterscheidet jede Stufe im Wort — die Farbe tut es nur für drei', () => {
    const labels = Object.values(sf.luftqualitaetIndex).map((d) => d.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(sf.luftqualitaetIndex.maessig.label).toBe('mäßig');
  });
});

describe('odlStufe (LFH-78)', () => {
  it('deckt die vier Wire-Wörter der ODL-Ebene ab', () => {
    // LITERAL: gegenüber `karte::normalisierung::odl_tests` gepinnt, nicht aus dem Typ abgeleitet.
    expect(Object.keys(sf.odlStufe).sort()).toEqual([
      'erhoeht',
      'keine_messung',
      'normal',
      'stark_erhoeht',
    ]);
  });

  it('staffelt die Stufen über neutral, normal, achtung und alarm', () => {
    expect(sf.odlStufe.keine_messung).toEqual({ rolle: 'neutral', label: 'keine Messung' });
    expect(sf.odlStufe.normal).toEqual({ rolle: 'normal', label: 'unauffällig' });
    expect(sf.odlStufe.erhoeht).toEqual({ rolle: 'achtung', label: 'erhöht' });
    expect(sf.odlStufe.stark_erhoeht).toEqual({ rolle: 'alarm', label: 'stark erhöht' });
  });

  it('nennt im Wort keinen Maßstab — es gilt für Standort- UND Bänder-Bewertung (LFH-598)', () => {
    // Unter relativer Bewertung ist eine Sonde mit 0,19 µSv/h und Faktor 3,2 „stark erhöht",
    // liegt aber im natürlichen Bereich: ein Label, das den natürlichen Bereich nennt, wäre dort
    // falsch. Der Maßstab steht je Sonde im Inspector.
    for (const d of Object.values(sf.odlStufe)) {
      expect(d.label).not.toMatch(/natürlich|Grundpegel|µSv|×/);
    }
  });

  it('behauptet im Wort keine Gefahr — die Bänder sind keine BfS-Schwelle', () => {
    // Das Label beschreibt eine Auffälligkeit, nicht eine Gefährdung: das BfS veröffentlicht
    // keinen Schwellenwert für „gefährlich", eine solche Aussage stünde ohne Beleg.
    for (const d of Object.values(sf.odlStufe)) {
      expect(d.label).not.toMatch(/gef(a|ä)hr|kritisch|alarm/i);
    }
  });
});

describe('copernicusKlasse (LLH-1200)', () => {
  it('deckt die Klassen der Copernicus-Ebene ab', () => {
    // LITERAL: dieselben Wire-Wörter pinnt Rust in
    // `karte::copernicus::tests::bildet_die_copernicus_klassen_ab`.
    expect(Object.keys(sf.copernicusKlasse).sort()).toEqual([
      'beobachtet',
      'beschaedigt',
      'gebiet',
      'kein_schaden',
      'max_ausdehnung',
      'nicht_ausgewertet',
      'schaden_moeglich',
      'tiefe_gering',
      'tiefe_hoch',
      'tiefe_mittel',
      'unbekannt',
      'zerstoert',
    ]);
  });

  it('staffelt Wassertiefe und Schaden über achtung und alarm', () => {
    expect(sf.copernicusKlasse.tiefe_gering.rolle).toBe('achtung');
    expect(sf.copernicusKlasse.tiefe_mittel.rolle).toBe('alarm');
    expect(sf.copernicusKlasse.tiefe_hoch.rolle).toBe('alarm');
    expect(sf.copernicusKlasse.schaden_moeglich.rolle).toBe('achtung');
    expect(sf.copernicusKlasse.beschaedigt.rolle).toBe('alarm');
    expect(sf.copernicusKlasse.zerstoert.rolle).toBe('alarm');
    expect(sf.copernicusKlasse.kein_schaden.rolle).toBe('normal');
  });

  it('sagt mit neutral „keine Aussage“: Gebiet, nicht ausgewertet, unbekannt', () => {
    expect(sf.copernicusKlasse.gebiet.rolle).toBe('neutral');
    expect(sf.copernicusKlasse.nicht_ausgewertet.rolle).toBe('neutral');
    expect(sf.copernicusKlasse.unbekannt.rolle).toBe('neutral');
  });

  it('trennt gleiche Rollen im Wort', () => {
    const labels = Object.values(sf.copernicusKlasse).map((d) => d.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('hochwasserKlasse (LFH-77)', () => {
  it('deckt die sieben Klassen des LHP ab', () => {
    // LITERAL, nicht aus `HOCHWASSER_KLASSEN` abgeleitet: sonst prüfte die Liste sich selbst.
    expect(Object.keys(sf.hochwasserKlasse).sort()).toEqual([
      'gross',
      'kein_hochwasser',
      'keine_daten',
      'klein',
      'mittel',
      'sehr_gross',
      'unklassifiziert',
    ]);
  });

  it('staffelt die vier Meldeklassen über achtung und alarm', () => {
    expect(sf.hochwasserKlasse.klein.rolle).toBe('achtung');
    expect(sf.hochwasserKlasse.mittel.rolle).toBe('achtung');
    expect(sf.hochwasserKlasse.gross.rolle).toBe('alarm');
    expect(sf.hochwasserKlasse.sehr_gross.rolle).toBe('alarm');
  });

  it('hält „kein Hochwasser" von „keine Aussage" getrennt', () => {
    // `normal` heißt: gemessen und unauffällig. `neutral` heißt: dieser Pegel sagt nichts
    // über Hochwasser — ob mangels Daten oder mangels Meldeklassen, ist operativ dasselbe.
    expect(sf.hochwasserKlasse.kein_hochwasser.rolle).toBe('normal');
    expect(sf.hochwasserKlasse.keine_daten.rolle).toBe('neutral');
    expect(sf.hochwasserKlasse.unklassifiziert.rolle).toBe('neutral');
  });

  it('unterscheidet die beiden neutralen Klassen im Wort — die Farbe kann es nicht', () => {
    expect(sf.hochwasserKlasse.keine_daten.label).not.toBe(
      sf.hochwasserKlasse.unklassifiziert.label,
    );
  });
});

describe('ETB-Typfarben als Kante + Typwort (Neuentwurf, 21.09.2026)', () => {
  const TYPEN = ['meldung', 'anordnung', 'entscheidung', 'lage', 'berichtigung', 'system'] as const;

  it('pinnt die Nachtkanten als Literale (Entwurf, Entscheidung aufgehellt: LLH-1320)', () => {
    expect(TYPEN.map((t) => sf.etbTypFarbe(t, dunkelToken).kante)).toEqual([
      '#1677ff',
      '#d46b08',
      '#8f4be3',
      '#13c2c2',
      // Eine Spur heller als der Entwurf (#cf1322): nachts hält sie auf der helleren `flaeche2`
      // der vier Flächenstufen sonst keine 3 : 1 (Change `eon26eat-farbe-entlasten`, D5).
      '#d41b25',
      farbenDunkel.schwach,
    ]);
  });

  it('folgt dem Modus und fällt ohne unsere Tokens auf Hell zurück', () => {
    for (const t of TYPEN) {
      expect(sf.etbTypFarbe(t, dunkelToken)).toBe(etbTypFarbenDunkel[t]);
      expect(sf.etbTypFarbe(t, hellToken)).toBe(etbTypFarbenHell[t]);
      expect(sf.etbTypFarbe(t, theme.getDesignToken({}))).toBe(etbTypFarbenHell[t]);
    }
  });

  it('unterscheidet die fünf farbigen Typen — System bleibt neutral', () => {
    for (const palette of [etbTypFarbenDunkel, etbTypFarbenHell]) {
      const kanten = TYPEN.filter((t) => t !== 'system').map((t) => palette[t].kante);
      expect(new Set(kanten).size).toBe(5);
    }
  });

  it('hält das Typwort am Tag ≥ 7 : 1 auf jeder Fläche, auf der die Zeitachse steht', () => {
    // `grund` ist seit den vier Flächenstufen (LLH-1720) die dunkelste Tagesfläche unter der
    // Zeitachse; der alte Meldungston `#0a47a6` lag dort bei 6,89.
    expect(kontrast('#0a47a6', farbenHell.grund)).toBeLessThan(7);
    for (const t of TYPEN) {
      for (const grund of ['grund', 'paneel', 'flaeche'] as const) {
        expect(
          kontrast(etbTypFarbenHell[t].wort, farbenHell[grund]),
          `${t} auf ${grund}`,
        ).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('lässt den Wortlaut beim Vertrag — die Typfarbe trägt keinen zweiten Kanal selbst', () => {
    for (const t of TYPEN) expect(sf.etbTyp[t].label.trim()).not.toBe('');
  });

  it('nennt den Typ „Lage“ nie „Lagemeldungen“ — das ist nur das Modul (LLH-1046)', () => {
    expect(sf.etbTyp.lage.label).toBe('Lage');
    expect(sf.etbTypMehrzahl.lage).toBe('Lagefeststellungen');
    const woerter = [
      ...Object.values(sf.etbTyp).map((d) => d.label),
      ...Object.values(sf.etbTypMehrzahl),
    ];
    expect(woerter.filter((w) => /lagemeldung/i.test(w))).toEqual([]);
  });
});

describe('Warnstufen-Balken (Neuentwurf, 21.09.2026)', () => {
  it('pinnt die Entwurfswerte im Nachtmodus als Literale', () => {
    expect(
      (['niedrig', 'mittel', 'hoch', 'akut'] as const).map((w) =>
        sf.warnstufeBalkenFarbe(w, dunkelToken),
      ),
    ).toEqual(['#d4b106', '#d46b08', '#cf1322', '#a8071a']);
  });

  it('gibt `keine` keinen Balken und folgt sonst dem Modus', () => {
    expect(sf.warnstufeBalkenFarbe('keine', dunkelToken)).toBeNull();
    expect(sf.warnstufeBalkenFarbe('keine', hellToken)).toBeNull();
    expect(sf.warnstufeBalkenFarbe('niedrig', hellToken)).toBe(warnstufeFarbenHell.niedrig);
    expect(sf.warnstufeBalkenFarbe('niedrig', dunkelToken)).toBe(warnstufeFarbenDunkel.niedrig);
  });
});

describe('Nacht-Algorithmus hält die Signalfarben auf dem Rollenwert (Neuentwurf)', () => {
  it('colorPrimary/Error/Warning/Success sind nachts genau die Rollen', () => {
    // Literale: ohne die zweite Algorithmusstufe rechnete `darkAlgorithm` die Seeds um.
    expect(dunkelToken.colorPrimary).toBe('#4d94d6');
    expect(dunkelToken.colorError).toBe('#ff6b6b');
    expect(dunkelToken.colorWarning).toBe('#e8cc3a');
    expect(dunkelToken.colorSuccess).toBe('#52c41a');
    expect(dunkelToken.colorPrimaryHover).toBe('#7db3e8');
  });

  it('die übrigen Ableitungen bleiben die des Dunkel-Algorithmus', () => {
    const nurDunkel = theme.getDesignToken({
      algorithm: theme.darkAlgorithm,
      token: antdToken(farbenDunkel),
    });
    // `colorPrimaryBg` ist keine Ableitung mehr, sondern die Rolle `auswahlFlaeche` (LFH-984).
    expect(dunkelToken.colorBgBase).toBe(nurDunkel.colorBgBase);
  });
});

describe('abschnittLagezustand (LFH-608)', () => {
  it('legt die drei Stufen auf die drei Dringlichkeitsrollen, ohne Bedienblau', () => {
    // Gegen handgeschriebene Literale — die Rollen sind die Aussage, nicht die Konstante.
    expect(sf.abschnittLagezustand).toEqual({
      planmaessig: { rolle: 'normal', label: 'planmäßig' },
      angespannt: { rolle: 'achtung', label: 'angespannt' },
      kritisch: { rolle: 'alarm', label: 'kritisch' },
    });
  });
});

describe('Ebenenfarbe der Fachebenen (LFH-593)', () => {
  // Handgeschriebene Liste statt `fachebeneKeys()`: eine neue Ebene muss hier eine Farbe belegen.
  // Die Satellitenbilder (LLH-2021) teilen den Ton der Vektorebene, Test unten.
  const EBENEN: Exclude<FachebeneQuelle, 'copernicus_bilder'>[] = [
    'nina',
    'dwd',
    'pegelonline',
    'hochwasser',
    'luftqualitaet',
    'odl',
    'autobahn',
    'kritis',
    'energie',
    'copernicus',
    'drohne',
  ];

  it('gibt den Satellitenbildern den Ton der Copernicus-Vektorebene, keinen neuen', () => {
    for (const t of [hellToken, dunkelToken]) {
      expect(sf.fachebeneFarbe('copernicus_bilder', t)).toBe(sf.fachebeneFarbe('copernicus', t));
    }
  });

  it('hält am Tag die bisherigen Töne — keine Umfärbung (Literale)', () => {
    expect(EBENEN.map((q) => sf.fachebeneFarbe(q, hellToken))).toEqual([
      '#cf1322',
      '#d48806',
      '#096dd9',
      '#08979c',
      '#5b6b82',
      '#7cb305',
      '#c41d7f',
      '#531dab',
      '#d4b106',
      '#873800',
      '#f5590f',
    ]);
  });

  it('pinnt die Nachttöne als Literale', () => {
    expect(EBENEN.map((q) => sf.fachebeneFarbe(q, dunkelToken))).toEqual([
      '#ff4d4f',
      '#ffa940',
      '#4096ff',
      '#36cfc9',
      '#8c9bb3',
      '#a0d911',
      '#f759ab',
      '#9254de',
      '#fadb14',
      '#c48a5a',
      '#ff8c5a',
    ]);
  });

  it('folgt dem Modus und fällt ohne unsere Tokens auf Hell zurück', () => {
    for (const q of EBENEN) {
      expect(sf.fachebeneFarbe(q, hellToken)).toBe(fachebeneFarbenHell[q]);
      expect(sf.fachebeneFarbe(q, dunkelToken)).toBe(fachebeneFarbenDunkel[q]);
      expect(sf.fachebeneFarbe(q, theme.getDesignToken({}))).toBe(fachebeneFarbenHell[q]);
    }
  });

  it('hebt sich nachts vom hellsten und dunkelsten Leistengrund ab (≥ 3 : 1, WCAG 1.4.11)', () => {
    // Gegenprobe im Test selbst: der Tageston von KRITIS läge nachts bei 1,79 : 1 — genau das
    // behob die Achse.
    expect(kontrast(fachebeneFarbenHell.kritis, farbenDunkel.flaeche3)).toBeLessThan(3);
    for (const q of EBENEN) {
      for (const grund of ['paneel', 'flaeche', 'flaeche2', 'flaeche3'] as const) {
        expect(
          kontrast(sf.fachebeneFarbe(q, dunkelToken), farbenDunkel[grund]),
          `${q} auf ${grund}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('hält die Ebenen im Panel unterscheidbar — nachts nicht enger als am Tag', () => {
    // Die Ebenen stehen im Panel untereinander. Das engste Tagespaar (DWD/Energie) liegt bei
    // ΔE 25,2; nachts darf kein Paar enger stehen.
    for (const [palette, name] of [
      [fachebeneFarbenHell, 'Tag'],
      [fachebeneFarbenDunkel, 'Nacht'],
    ] as const) {
      for (const [i, a] of EBENEN.entries()) {
        for (const b of EBENEN.slice(i + 1)) {
          expect(abstand(palette[a], palette[b]), `${name}: ${a}/${b}`).toBeGreaterThanOrEqual(25);
        }
      }
    }
  });
});

describe('Palette der Fremdebenen (LLH-2099)', () => {
  const TOENE = ['fremd-1', 'fremd-2', 'fremd-3', 'fremd-4', 'fremd-5', 'fremd-6'] as const;

  it('hat sechs Töne mit je einem Wert für hell und dunkel und folgt dem Modus', () => {
    expect(Object.keys(FREMDEBENEN_PALETTE.hell)).toEqual([...TOENE]);
    expect(Object.keys(FREMDEBENEN_PALETTE.dunkel)).toEqual([...TOENE]);
    for (const t of TOENE) {
      expect(sf.fremdebeneFarbe(t, hellToken)).toBe(FREMDEBENEN_PALETTE.hell[t]);
      expect(sf.fremdebeneFarbe(t, dunkelToken)).toBe(FREMDEBENEN_PALETTE.dunkel[t]);
    }
  });

  it('fällt bei einem unbekannten Schlüssel auf den ersten Ton', () => {
    expect(sf.fremdebeneFarbe('lila', hellToken)).toBe(FREMDEBENEN_PALETTE.hell['fremd-1']);
  });

  it('hebt sich in beiden Modi von jedem Leistengrund ab (≥ 3 : 1) und bleibt unterscheidbar', () => {
    for (const [palette, grund, name] of [
      [FREMDEBENEN_PALETTE.hell, farbenHell, 'Tag'],
      [FREMDEBENEN_PALETTE.dunkel, farbenDunkel, 'Nacht'],
    ] as const) {
      for (const [i, t] of TOENE.entries()) {
        for (const g of ['paneel', 'flaeche', 'flaeche2', 'flaeche3'] as const) {
          expect(kontrast(palette[t], grund[g]), `${name}: ${t} auf ${g}`).toBeGreaterThanOrEqual(
            3,
          );
        }
        for (const u of TOENE.slice(i + 1)) {
          expect(abstand(palette[t], palette[u]), `${name}: ${t}/${u}`).toBeGreaterThanOrEqual(20);
        }
      }
    }
  });
});

describe('Phasen des Vorgangs-Wasserfalls (LLH-2360)', () => {
  const STUFEN = [1, 2, 3, 4] as const;
  const MODI = [
    ['Tag', vorgangsPhaseFarbenHell, farbenHell, hellToken],
    ['Nacht', vorgangsPhaseFarbenDunkel, farbenDunkel, dunkelToken],
  ] as const;

  it.each(MODI)('%s: folgt dem Modus', (_name, palette, _rollen, token) => {
    for (const s of STUFEN) expect(sf.vorgangsPhaseFarbe(s, token)).toBe(palette[s]);
  });

  it.each(MODI)(
    '%s: Kante ≥ 3 : 1 gegen Fläche und Paneel, Füllung ≥ 2 : 1 gegen die Fläche',
    (name, palette, rollen) => {
      for (const s of STUFEN) {
        for (const g of ['flaeche', 'paneel'] as const) {
          expect(
            kontrast(palette[s].kante, rollen[g]),
            `${name}: Kante ${s} auf ${g}`,
          ).toBeGreaterThanOrEqual(3);
        }
        expect(
          kontrast(palette[s].fuellung, rollen.flaeche),
          `${name}: Füllung ${s}`,
        ).toBeGreaterThanOrEqual(2);
      }
    },
  );

  it.each(MODI)(
    '%s: die Stufen sind geordnet (Abstand zur Fläche wächst)',
    (_n, palette, rollen) => {
      const k = STUFEN.map((s) => kontrast(palette[s].fuellung, rollen.flaeche));
      for (let i = 1; i < k.length; i++) expect(k[i]).toBeGreaterThan(k[i - 1]);
    },
  );
});
