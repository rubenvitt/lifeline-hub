import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import {
  bezirkBeschriftung,
  gefahrengebietStil,
  kreisBeschriftung,
  zoneStil,
  zonenBeschriftung,
  ZONE_TYPEN,
} from './zonenStil';
import { rollenFarbe, warnstufeKarte } from '../../theme/statusFarben';
import type { Warnstufe } from '../../api/types';

/**
 * Reine Ableitung ohne Render — Erwartung und Code lesen denselben Token, geprüft wird die Rolle,
 * nicht der Wert.
 */
const token = theme.getDesignToken();

describe('zoneStil', () => {
  it('leitet roten Stil für gefahrengebiet ab (gespeicherte Farbe wird ignoriert)', () => {
    const s = zoneStil('gefahrengebiet', '#abcdef');
    expect(s.fillColor).toBe('#cf1322');
    expect(s.lineColor).toBe('#cf1322');
    expect(s.fillOpacity).toBeGreaterThan(0);
  });

  it('absperrgrenze ist eine kräftige Linie ohne Füllung', () => {
    const s = zoneStil('absperrgrenze', null);
    expect(s.fillOpacity).toBe(0);
    expect(s.lineWidth).toBeGreaterThanOrEqual(3);
  });

  it('freie_skizze nutzt die gespeicherte Farbe (Fallback bei leer)', () => {
    expect(zoneStil('freie_skizze', '#00ff00').fillColor).toBe('#00ff00');
    expect(zoneStil('freie_skizze', null).fillColor).toBe('#1677ff');
  });

  // Geprüft wird die Herkunft aus `warnstufeKarte` (Rolle), nicht ein Farbwert — sonst wäre die
  // Skala nicht gebunden.
  it('zieht die Gefahrengebiet-Farbe aus dem Statusfarb-Vertrag, nicht aus einem Literal', () => {
    expect(gefahrengebietStil('akut', token).fillColor).toBe(rollenFarbe('alarm', token));
    expect(gefahrengebietStil('mittel', token).fillColor).toBe(rollenFarbe('achtung', token));
    // `keine` bleibt Alarm: ein unbewertetes Gefahrengebiet wird vorsichtshalber als Gefahr
    // gezeigt, nicht „ruhiger" als `niedrig` (Begründung in statusFarben.ts).
    expect(gefahrengebietStil('keine', token).fillColor).toBe(rollenFarbe('alarm', token));
    expect(gefahrengebietStil('keine', token).fillColor).not.toBe(
      gefahrengebietStil('niedrig', token).fillColor,
    );
    // Füllung und Linie tragen dieselbe Farbe — die Signatur bleibt einkanalig lesbar.
    const s = gefahrengebietStil('hoch', token);
    expect(s.lineColor).toBe(s.fillColor);
    expect(s.fillOpacity).toBeGreaterThan(0);
  });

  it('deckt jede Warnstufe ab — eine neue Variante bleibt nicht farblos', () => {
    for (const stufe of Object.keys(warnstufeKarte) as (keyof typeof warnstufeKarte)[]) {
      expect(gefahrengebietStil(stufe, token).fillColor, stufe).toBeTruthy();
    }
  });

  it('Katalog: nur freie_skizze erlaubt beide Geometrien', () => {
    const freie = ZONE_TYPEN.find((t) => t.typ === 'freie_skizze')!;
    expect(freie.geometrie).toBe('beides');
    expect(ZONE_TYPEN.find((t) => t.typ === 'absperrgrenze')!.geometrie).toBe('LineString');
    expect(ZONE_TYPEN.find((t) => t.typ === 'gefahrengebiet')!.geometrie).toBe('Polygon');
  });
});

// Die Farbe allein trägt die Skala nicht: fünf Stufen fallen auf zwei Rollen (`achtung`:
// niedrig/mittel, `alarm`: keine/hoch/akut). Der zweite Kanal auf der Kartenfläche ist der Text;
// diese Tests sichern zu, dass er die Stufen auflöst.
describe('zonenBeschriftung', () => {
  const ALLE = Object.keys(warnstufeKarte) as Warnstufe[];

  it('macht alle fünf Warnstufen am Text unterscheidbar', () => {
    const texte = ALLE.map((s) => zonenBeschriftung('Werkshalle Nord', s));
    expect(texte).toHaveLength(5);
    // Paarweise verschieden — genau das, was die Farbachse nicht leisten kann.
    expect(new Set(texte).size).toBe(5);
  });

  it('trennt `keine` von `akut`, obwohl beide auf der Rolle alarm liegen', () => {
    const token = theme.getDesignToken();
    // Vorbedingung: die Farbe ist hier tatsächlich gleich — sonst prüfte der Test nichts.
    expect(gefahrengebietStil('keine', token).lineColor).toBe(
      gefahrengebietStil('akut', token).lineColor,
    );
    expect(zonenBeschriftung('Werk', 'keine')).not.toBe(zonenBeschriftung('Werk', 'akut'));
  });

  it('nimmt den Wortlaut aus dem Statusfarb-Vertrag, nicht aus einem eigenen Literal', () => {
    for (const stufe of ALLE) {
      expect(zonenBeschriftung(null, stufe), stufe).toContain(warnstufeKarte[stufe].label);
    }
  });

  it('fügt Name und Stufe zur Plakette „NAME · STUFE"; ohne Namen steht die Stufe allein', () => {
    expect(zonenBeschriftung('Werkshalle Nord', 'hoch')).toBe('Werkshalle Nord · hoch');
    expect(zonenBeschriftung(null, 'hoch')).toBe('hoch');
    // Ein Name aus lauter Leerzeichen ist kein Name — sonst begänne die Plakette mit „ · ".
    expect(zonenBeschriftung('   ', 'hoch')).toBe('hoch');
  });

  it('sagt bei `keine`, dass keine STUFE gesetzt ist — nicht „keine Gefahr"', () => {
    expect(zonenBeschriftung('Werk', 'keine')).toBe('Werk · keine Stufe');
  });

  it('lässt Zonen ohne Warnstufe unverändert — die Stufe gehört nur ans Gefahrengebiet', () => {
    expect(zonenBeschriftung('Absperrung Süd', null)).toBe('Absperrung Süd');
    expect(zonenBeschriftung(null, null)).toBe('');
  });

  // Das Ladegate der Karte hängt nicht an der Gefahrengebiete-Query: Zonen werden gezeichnet,
  // während die Gebiete laden oder gescheitert sind. „keine" wäre dann eine Behauptung über Daten,
  // die es nicht gibt.
  it('nennt einen fehlenden Nachschlag `unbekannt` statt ihn zu `keine` zu runden', () => {
    expect(zonenBeschriftung('Werk', 'unbekannt')).toBe('Werk · Stufe unbekannt');
    expect(zonenBeschriftung(null, 'unbekannt')).toBe('Stufe unbekannt');
    // Die tragende Aussage: `unbekannt` und `keine` sind zwei Zustände, nicht einer.
    expect(zonenBeschriftung('Werk', 'unbekannt')).not.toBe(zonenBeschriftung('Werk', 'keine'));
  });

  // LLH-2306: die führende Gefahr in Worten vor der Stufe, weitere als „+n“.
  it('nennt die führende Gefahr vor der Stufe, weitere als „+n“', () => {
    expect(zonenBeschriftung('Halle 3', 'hoch', ['explosion', 'brand', 'einsturz'])).toBe(
      'Halle 3 · Explosion +2 · hoch',
    );
    expect(zonenBeschriftung(null, 'mittel', ['brand'])).toBe('Brand · mittel');
  });

  it('bleibt ohne bewertete Gefahr und ohne Nachschlag wie bisher', () => {
    expect(zonenBeschriftung('Halle 3', 'hoch', [])).toBe('Halle 3 · hoch');
    expect(zonenBeschriftung('Halle 3', 'hoch', undefined)).toBe('Halle 3 · hoch');
    expect(zonenBeschriftung('Halle 3', 'unbekannt', ['explosion'])).toBe(
      'Halle 3 · Stufe unbekannt',
    );
  });

  it('bleibt mit `unbekannt` von allen fünf echten Stufen unterscheidbar', () => {
    const texte = [...ALLE, 'unbekannt' as const].map((s) => zonenBeschriftung('Werk', s));
    expect(new Set(texte).size).toBe(6);
  });
});

describe('Evakuierungsbezirk (LFH-673)', () => {
  it('eigener Stil, nur Fläche, im Zeichen-Katalog', () => {
    expect(zoneStil('evakuierungsbezirk', null)).toEqual({
      fillColor: '#a0522d',
      fillOpacity: 0.15,
      lineColor: '#a0522d',
      lineWidth: 2,
    });
    // Nicht der Abschnittston (`kartenLayer.ts`) und nicht Hochwasser-Petrol (`fachebenen.ts`).
    expect(zoneStil('evakuierungsbezirk', null).lineColor).not.toBe('#722ed1');
    expect(zoneStil('evakuierungsbezirk', null).lineColor).not.toBe('#08979c');
    const typ = ZONE_TYPEN.find((t) => t.typ === 'evakuierungsbezirk')!;
    expect(typ).toEqual({
      typ: 'evakuierungsbezirk',
      label: 'Evakuierungsbezirk',
      geometrie: 'Polygon',
    });
    // Unterscheidbar von den Gefahren-/Absperrflächen.
    for (const andere of ['gefahrengebiet', 'absperrbereich', 'sperrgebiet'] as const) {
      expect(zoneStil(andere, null).fillColor).not.toBe('#a0522d');
    }
  });

  it('Beschriftung: Zonenname, sonst Bezirk, darunter der Räumungszustand als Wort', () => {
    const bezirk = { bezeichnung: 'Uferstraße 12–40', raeumung: 'laeuft' as const };
    expect(bezirkBeschriftung(null, bezirk)).toBe('Uferstraße 12–40 · Räumung: läuft');
    expect(bezirkBeschriftung('Nordufer', bezirk)).toBe('Nordufer · Räumung: läuft');
    expect(bezirkBeschriftung('  ', { ...bezirk, raeumung: 'geraeumt' })).toBe(
      'Uferstraße 12–40 · Räumung: geräumt',
    );
  });

  it('ohne Zuordnung oder ohne Modulrecht: nur Name bzw. Typwort, kein Zustand', () => {
    expect(bezirkBeschriftung(null, null)).toBe('Evakuierungsbezirk');
    expect(bezirkBeschriftung('Nordufer', null)).toBe('Nordufer');
  });
});

describe('kreisBeschriftung (LLH-1043)', () => {
  it('hängt den Radius an Name bzw. Name · Stufe', () => {
    expect(kreisBeschriftung('Nord', 'absperrbereich', 300)).toBe('Nord · r = 300 m');
    expect(kreisBeschriftung('Werk · hoch', 'gefahrengebiet', 1500)).toBe(
      'Werk · hoch · r = 1.500 m',
    );
  });

  it('ohne Namen steht das Typwort davor', () => {
    expect(kreisBeschriftung('', 'absperrbereich', 50)).toBe('Absperrbereich · r = 50 m');
    expect(kreisBeschriftung('  ', 'sperrgebiet', 100)).toBe('Sperrgebiet · r = 100 m');
  });
});
