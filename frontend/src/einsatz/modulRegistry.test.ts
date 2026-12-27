import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { auftragDruckPfad } from '../routing/deeplinks';
import {
  MODUL_KEYS,
  modulRegistry,
  kategorien,
  moduleNachKategorie,
  navigationsModule,
  istModulGesperrt,
  istModulSichtbar,
  istModulAusblendbar,
  redirectZiel,
  modulZielRoute,
  aufloeseStandardModul,
  erstesFreigegebenesModul,
  modulZuRoute,
  modulAusPfad,
  istKeyFreigegeben,
  istModulFreigegeben,
  istSprungGesperrt,
  istPfadGesperrt,
  freiesRueckwegModul,
  KEINE_BERECHTIGUNG,
  modulName,
  type ModulEintrag,
} from './modulRegistry';
import { freigabenFixture } from '../test/fixtures';
import { IconTelefon } from '../icons';

const offen: ModulEintrag = {
  key: 'x',
  kategorie: 'erfassung',
  label: 'X',
  icon: modulRegistry[0].icon,
  route: 'x',
  status: 'geplant',
  hilfeKapitel: 'einsatz-oberflaeche',
};

describe('modulName (LFH-965)', () => {
  it('liefert das Menü-Label, der eine Name des Moduls', () => {
    expect(modulName('etb')).toBe('ETB');
    expect(modulName('lage-dashboard')).toBe('Lagebild');
    expect(modulName('personen')).toBe('Betroffene');
    expect(modulName('gefahrenzonen')).toBe('Gefahren');
  });

  it('wirft bei einem unbekannten Schlüssel statt still einen falschen Titel zu setzen', () => {
    expect(() => modulName('gibt-es-nicht')).toThrow(/gibt-es-nicht/);
  });

  it('Meldungen ohne Richtungszusatz, Lagemeldungen mit eigenem Symbol (LLH-1046)', () => {
    const meldungen = modulRegistry.find((m) => m.key === 'meldungen');
    const lage = modulRegistry.find((m) => m.key === 'lagemeldungen');
    expect(meldungen).toMatchObject({
      label: 'Meldungen',
      route: 'meldungen',
      beschreibung: 'Eingang, Ausgang, Bearbeitung',
    });
    expect(lage).toMatchObject({
      label: 'Lagemeldungen',
      route: 'lagemeldungen',
      beschreibung: 'Lagerelevante Meldungen',
    });
    expect(meldungen?.icon).not.toBe(lage?.icon);
    // Das Paneel des Lagebilds zeigt ETB-Einträge, keine Meldungen.
    expect(modulRegistry.find((m) => m.key === 'lage-dashboard')?.beschreibung).toBe(
      'Lage in Zahlen, jüngste ETB-Einträge',
    );
  });

  it('kein Modulname ist englisch', () => {
    const englisch = /\b(Dashboard|Settings|Home|Overview)\b/;
    expect(modulRegistry.filter((m) => englisch.test(m.label)).map((m) => m.label)).toEqual([]);
  });

  it('jede Beschreibung ist eine Wortgruppe: kein Satzpunkt, kein Gedankenstrich, kurz', () => {
    for (const m of modulRegistry) {
      expect(m.beschreibung, m.key).toBeTruthy();
      expect(m.beschreibung!, m.key).not.toMatch(/[.—→]/);
      expect(m.beschreibung!.length, m.key).toBeLessThanOrEqual(40);
    }
  });
});

describe('modulRegistry', () => {
  /** Synonyme für die Sprungpalette (y3zh5ymv D2, Spec `sprungpalette`). */
  it('Schlagworte sind Wörter und wiederholen nicht den Namen', () => {
    for (const m of modulRegistry) {
      for (const w of m.schlagworte ?? []) {
        expect(w.trim(), m.key).toBe(w);
        expect(w.length, m.key).toBeGreaterThan(1);
        expect(w.toLocaleLowerCase('de'), m.key).not.toBe(m.label.toLocaleLowerCase('de'));
      }
    }
  });
  it('der frühere Name „Meldebild“ trifft die Kräfteübersicht weiter', () => {
    expect(modulRegistry.find((m) => m.key === 'kraefteuebersicht')?.schlagworte).toContain(
      'Meldebild',
    );
  });
  it('führt das Informationstelefon als eigenes Modul der Kommunikation (i6k6mzed, design.md D3)', () => {
    expect(modulRegistry.find((m) => m.key === 'infotelefon')).toMatchObject({
      kategorie: 'kommunikation',
      label: 'Informationstelefon',
      icon: IconTelefon,
      route: 'infotelefon',
      status: 'fertig',
      beschreibung: 'Bürgeranrufe, Rückrufe, Anliegen',
    });
    // Kein Modulzähler (Spec `stab-infotelefon`).
    expect(modulRegistry.find((m) => m.key === 'infotelefon')?.zaehlerQuelle).toBeUndefined();
  });

  it('MODUL_KEYS folgt der Registry und dem Backend (`crates/lifeline-fachmodule/src/einsatz/modul.rs`)', () => {
    expect(modulRegistry.map((m) => m.key)).toEqual([...MODUL_KEYS]);
    const quelle = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../crates/lifeline-fachmodule/src/einsatz/modul.rs',
      ),
      'utf8',
    );
    const block = /pub const MODUL_KEYS: \[&str; \d+\] = \[([\s\S]*?)\];/.exec(quelle);
    expect(block).not.toBeNull();
    const backend = [...block![1].matchAll(/^\s*"([^"]+)",/gm)].map((m) => m[1]);
    expect(backend).toEqual([...MODUL_KEYS]);
  });

  it('enthaelt das fertige ETB-Modul in der Kategorie Führung (y3zh5ymv D10)', () => {
    const etb = modulRegistry.find((m) => m.key === 'etb');
    expect(etb).toBeDefined();
    expect(etb?.status).toBe('fertig');
    expect(etb?.kategorie).toBe('fuehrung');
    expect(etb?.route).toBe('etb');
  });

  it('führt Evakuierung direkt vor der Betreuung, beide nach den Unfallhilfsstellen (LFH-639, LLH-1034)', () => {
    // Reihenfolge-Pin: dieselbe Folge wie `MODUL_KEYS` im Backend (`crates/lifeline-fachmodule/src/einsatz/modul.rs`).
    expect(moduleNachKategorie('erfassung').map((m) => m.key)).toEqual([
      'personen',
      'unfallhilfsstellen',
      'evakuierung',
      'betreuung',
      'tiere',
      'schaeden',
    ]);
    const evakuierung = modulRegistry.find((m) => m.key === 'evakuierung');
    expect(evakuierung).toMatchObject({
      kategorie: 'erfassung',
      label: 'Evakuierung',
      route: 'evakuierung',
      status: 'fertig',
      beschreibung: 'Räumungsbezirke, Stand evakuiert',
      // Ohne Zählerquelle fände `darfZaehlerZeigen('evakuierung', …)` kein Modul, Zähler und
      // Kennzahl blieben aus.
      zaehlerQuelle: 'evakuierung',
    });
    expect(typeof evakuierung?.icon).toBe('function');
    const betreuung = modulRegistry.find((m) => m.key === 'betreuung');
    expect(betreuung).toMatchObject({
      kategorie: 'erfassung',
      label: 'Betreuung',
      route: 'betreuung',
      status: 'fertig',
      beschreibung: 'Betreuungsstellen, Unterbringung',
      zaehlerQuelle: 'betreuung',
    });
    expect(typeof betreuung?.icon).toBe('function');
  });

  it('liefert jede Kategorie aus der Reihenfolge mit mindestens einem Modul', () => {
    for (const k of kategorien) {
      expect(moduleNachKategorie(k.key).length).toBeGreaterThan(0);
    }
  });

  it('navigationsModule lässt Personal weg, Freigabe und Rechte behalten es (LLH-2543)', () => {
    expect(navigationsModule('kraefte').map((m) => m.key)).not.toContain('personal');
    expect(moduleNachKategorie('kraefte').map((m) => m.key)).toContain('personal');
    // Ohne Kräfteübersicht führt die Kategorie nicht auf die Weiterleitung, sondern weiter.
    const ohneKraefte = freigabenFixture({ kraefteuebersicht: { zugriff: false } });
    expect(erstesFreigegebenesModul('kraefte', ohneKraefte)?.key).toBe('einheiten');
  });

  it('moduleNachKategorie filtert nach Kategorie', () => {
    expect(moduleNachKategorie('erfassung').every((m) => m.kategorie === 'erfassung')).toBe(true);
  });

  it('istModulAusblendbar: Stammdaten + Einstellungen nicht ausblendbar', () => {
    expect(istModulAusblendbar('einsatzdaten')).toBe(false);
    expect(istModulAusblendbar('einsatz-einstellungen')).toBe(false);
    expect(istModulAusblendbar('etb')).toBe(true);
  });

  // --- Freigaben des Servers (LFH-669): der Client rechnet keine Rolle nach ---

  const fertig: ModulEintrag = { ...offen, status: 'fertig' };

  it('istModulGesperrt: folgt allein `zugriff` des Servers', () => {
    expect(istModulGesperrt(offen, freigabenFixture({ x: { zugriff: false } }))).toBe(true);
    expect(istModulGesperrt(offen, freigabenFixture({ x: { zugriff: true } }))).toBe(false);
  });

  it('istModulGesperrt: unbekannte Freigaben sperren die Navigation nicht (kein Flackern)', () => {
    expect(istModulGesperrt(offen, undefined)).toBe(false);
  });

  it('istModulSichtbar: folgt allein `sichtbar` des Servers', () => {
    expect(istModulSichtbar(offen, freigabenFixture({ x: { sichtbar: false } }))).toBe(false);
    expect(istModulSichtbar(offen, freigabenFixture({ x: { sichtbar: true } }))).toBe(true);
    expect(istModulSichtbar(offen, undefined)).toBe(true);
  });

  it('istModulFreigegeben: fertig, sichtbar und Zugriff', () => {
    expect(istModulFreigegeben(fertig, freigabenFixture({ x: {} }))).toBe(true);
    expect(istModulFreigegeben(fertig, freigabenFixture({ x: { zugriff: false } }))).toBe(false);
    expect(istModulFreigegeben(fertig, freigabenFixture({ x: { sichtbar: false } }))).toBe(false);
    // Nicht fertig bleibt zu, auch wenn der Server Zugriff gibt.
    expect(istModulFreigegeben(offen, freigabenFixture({ x: {} }))).toBe(false);
  });

  it('istModulFreigegeben: ausgeblendet bleibt zu, auch wenn der Server (Admin) Zugriff gibt', () => {
    expect(
      istModulFreigegeben(fertig, freigabenFixture({ x: { sichtbar: false, zugriff: true } })),
    ).toBe(false);
  });

  it('istModulFreigegeben: unbekannte Freigaben geben nichts frei — keine Anfrage auf Verdacht', () => {
    expect(istModulFreigegeben(fertig, undefined)).toBe(false);
    // Bekannte Freigaben ohne Eintrag für den Key: ebenso zu.
    expect(istModulFreigegeben(fertig, {})).toBe(false);
  });

  it('redirectZiel: der Führungsüberblick ist die Startseite (Neuentwurf, 21.09.2026)', () => {
    expect(redirectZiel(modulRegistry)).toBe('ueberblick');
  });

  it('redirectZiel: Fallback ETB solange der Überblick nicht fertig ist', () => {
    const ohneFertigenUeberblick = modulRegistry.map((m) =>
      m.key === 'ueberblick' ? { ...m, status: 'geplant' as const } : m,
    );
    expect(redirectZiel(ohneFertigenUeberblick)).toBe('etb');
  });

  /**
   * Modulstruktur: Führung trägt Überblick und Aufträge, das Meldebild steht vorn unter Kräfte &
   * Mittel, Lage führt keine Kräfteübersicht. Die Reihenfolge ist die Rangfolge von
   * `erstesFreigegebenesModul`.
   */
  it('Modulstruktur: Führung, Kräfte-Kopf, Lage ohne Meldebild', () => {
    // y3zh5ymv D10: das ETB steht als Führungsmittel direkt hinter dem Überblick.
    expect(moduleNachKategorie('fuehrung').map((m) => m.key)).toEqual([
      'ueberblick',
      'etb',
      'einsatzdaten',
      'einsatzabschnitte',
      'auftraege',
      'lagebesprechung',
      'dokumente',
    ]);
    const kraefte = moduleNachKategorie('kraefte');
    expect(kraefte[0].key).toBe('kraefteuebersicht');
    expect(kraefte[0].label).toBe('Kräfte');
    // Route bleibt — Deeplinks und gespeicherte Standard-Module tragen weiter.
    expect(kraefte[0].route).toBe('kraefteuebersicht');
    expect(moduleNachKategorie('lage').map((m) => m.key)).not.toContain('kraefteuebersicht');
    expect(moduleNachKategorie('kommunikation').map((m) => m.key)).not.toContain('auftraege');
    // Fernmeldewesen (LLH-1180) und Informationstelefon (i6k6mzed) stehen am Ende der
    // Kategorie; der Chat bleibt ihr Kopf.
    expect(moduleNachKategorie('kommunikation').map((m) => m.key)).toEqual([
      'chat',
      'erinnerungen',
      'meldungen',
      'fernmeldewesen',
      'infotelefon',
    ]);
    // LLH-1078: die Nachforderungen stehen bei Kräfte & Mittel, Schlüssel und Route bleiben.
    const nf = kraefte.find((m) => m.key === 'nachforderungen');
    expect(nf).toMatchObject({
      label: 'Nachforderungen',
      route: 'nachforderungen',
      zaehlerQuelle: 'nachforderungen',
    });
    expect(kraefte.map((m) => m.key).slice(-3)).toEqual([
      'bereitstellungsraeume',
      'nachforderungen',
      'abloesung',
    ]);
  });

  it('Kategorien: Etikett je Kategorie, nur Einstellungen steht am Rail-Fuß', () => {
    // y3zh5ymv D10: die Kategorie der Betroffenen; der Schlüssel `erfassung` bleibt (Browserspeicher).
    expect(kategorien.find((k) => k.key === 'erfassung')?.label).toBe('Betroffene & Schäden');
    expect(kategorien.map((k) => k.kurz)).toEqual([
      'Führung',
      'Kräfte',
      'Betroffene',
      'Lage',
      'Kommunikation',
      'Einstellungen',
    ]);
    expect(kategorien.filter((k) => k.fuss).map((k) => k.key)).toEqual(['einstellungen']);
  });

  it('kein Rail-Etikett ist abgekürzt (LLH-2279): kein Punkt, und es steht im vollen Namen', () => {
    for (const k of kategorien) {
      expect(k.kurz, k.key).not.toMatch(/\./);
      // Das Etikett ist ein Wort des Namens („Kräfte“ aus „Kräfte & Mittel“), kein eigenes Kürzel.
      expect(k.label.split(/\s+/), k.key).toContain(k.kurz);
    }
  });

  it('aufloeseStandardModul: liefert Route eines fertigen Standard-Moduls', () => {
    expect(aufloeseStandardModul('etb')).toBe('etb');
  });

  it('aufloeseStandardModul: Fallback auf redirectZiel bei null', () => {
    expect(aufloeseStandardModul(null)).toBe(redirectZiel());
  });

  it('aufloeseStandardModul: Fallback bei unbekanntem Modul-Key', () => {
    expect(aufloeseStandardModul('gibtsnicht')).toBe(redirectZiel());
  });

  /**
   * Die Statusachse wird gegen einen STUB-Register geprüft: `aufloeseStandardModul` nimmt ihn als
   * Argument, und im Bestand gibt es kein `wip`-Modul mehr, an dem ein Test hängen könnte.
   */
  it('aufloeseStandardModul: Fallback bei nicht-fertigem Modul (wip)', () => {
    const stub: ModulEintrag[] = [
      {
        key: 'fertig-modul',
        kategorie: 'lage',
        label: 'F',
        icon: () => null,
        route: 'f',
        status: 'fertig',
        hilfeKapitel: 'einsatz-oberflaeche',
      },
      {
        key: 'wip-modul',
        kategorie: 'fuehrung',
        label: 'W',
        icon: () => null,
        route: 'w',
        status: 'wip',
        hilfeKapitel: 'einsatz-oberflaeche',
      },
    ];
    expect(aufloeseStandardModul('wip-modul', stub)).toBe(redirectZiel(stub));
    // Gegenprobe: ein FERTIGES Modul wird auf seine Route aufgelöst — sonst wäre der Test auch grün,
    // wenn die Funktion pauschal auf `redirectZiel` fiele.
    expect(aufloeseStandardModul('fertig-modul', stub)).toBe('f');
  });

  it('aufloeseStandardModul: nutzt modulZielRoute (key!=route, z.B. gefahrenzonen)', () => {
    expect(aufloeseStandardModul('gefahrenzonen')).toBe('gefahren');
  });

  it('fahrzeuge ist fertig, abrollbehaelter ist entfernt', () => {
    const fahrzeuge = modulRegistry.find((m) => m.key === 'fahrzeuge');
    expect(fahrzeuge?.status).toBe('fertig');
    expect(fahrzeuge?.kategorie).toBe('kraefte');
    expect(modulRegistry.find((m) => m.key === 'abrollbehaelter')).toBeUndefined();
  });

  it('personal ist fertig in der Kategorie kraefte', () => {
    const personal = modulRegistry.find((m) => m.key === 'personal');
    expect(personal?.status).toBe('fertig');
    expect(personal?.kategorie).toBe('kraefte');
    expect(personal?.route).toBe('personal');
  });

  it('material ist fertig in der Kategorie kraefte', () => {
    const material = modulRegistry.find((m) => m.key === 'material');
    expect(material?.status).toBe('fertig');
    expect(material?.kategorie).toBe('kraefte');
    expect(material?.route).toBe('material');
  });

  it('einheiten und einsatzabschnitte sind fertig', () => {
    const einheiten = modulRegistry.find((m) => m.key === 'einheiten');
    const abschnitte = modulRegistry.find((m) => m.key === 'einsatzabschnitte');
    expect(einheiten?.status).toBe('fertig');
    expect(abschnitte?.status).toBe('fertig');
  });

  it('Lageberichte-Modul ist fertig (Kategorie lage)', () => {
    const lb = modulRegistry.find((m) => m.key === 'lageberichte');
    expect(lb).toBeDefined();
    expect(lb?.status).toBe('fertig');
    expect(lb?.kategorie).toBe('lage');
  });

  it('gefahrenzonen ist eine eigene Seite (kein Deep-Link mehr)', () => {
    const gz = modulRegistry.find((m) => m.key === 'gefahrenzonen');
    expect(gz).toBeDefined();
    expect(gz?.kategorie).toBe('lage');
    expect(gz?.status).toBe('fertig');
    // Der Gefahren-Button zeigt die Gefahrenmatrix selbst, nicht die Lagekarte.
    expect(gz?.verweistAuf).toBeUndefined();
    expect(gz?.route).toBe('gefahren');
    expect(modulZielRoute(gz!)).toBe('gefahren');
  });

  it('modulZielRoute: Deep-Link-Ziel hat Vorrang vor der eigenen Route', () => {
    expect(modulZielRoute({ ...offen, route: 'gefahrenzonen', verweistAuf: 'lagekarte' })).toBe(
      'lagekarte',
    );
  });

  it('modulZielRoute: ohne Deep-Link die eigene Route', () => {
    expect(modulZielRoute({ ...offen, route: 'etb' })).toBe('etb');
  });
});

describe('erstesFreigegebenesModul (LFH-337)', () => {
  it('liefert das erste fertige Modul der Kategorie in Registry-Reihenfolge', () => {
    const m = erstesFreigegebenesModul('fuehrung', freigabenFixture());
    expect(m?.kategorie).toBe('fuehrung');
    expect(m?.status).toBe('fertig');
  });

  it('überspringt ausgeblendete Module', () => {
    const m = erstesFreigegebenesModul(
      'kraefte',
      freigabenFixture({ kraefteuebersicht: { sichtbar: false, zugriff: false } }),
    );
    // Konkretes Folgemodul statt bloßer Ungleichheit: ein Resolver, der fälschlich `null`
    // liefert, bestünde `not.toBe(...)` trivial.
    expect(erstesFreigegebenesModul('kraefte', freigabenFixture())?.key).toBe('kraefteuebersicht');
    expect(m?.key).toBe('einheiten');
  });

  it('überspringt gesperrte Module', () => {
    const m = erstesFreigegebenesModul(
      'kraefte',
      freigabenFixture({ kraefteuebersicht: { zugriff: false } }),
    );
    expect(m?.key).toBe('einheiten');
  });

  it('liefert null, solange die Freigaben unbekannt sind', () => {
    expect(erstesFreigegebenesModul('kraefte', undefined)).toBeNull();
  });

  it('liefert null, wenn die Kategorie kein freigegebenes Modul hat', () => {
    // Gegenaussage: der Resolver KANN ablehnen — sonst navigierte der Aufrufer auf `undefined`.
    const nurGeplant: ModulEintrag[] = [
      {
        key: 'x',
        kategorie: 'lage',
        label: 'X',
        icon: () => null,
        route: 'x',
        status: 'geplant',
        hilfeKapitel: 'einsatz-oberflaeche',
      },
    ];
    expect(erstesFreigegebenesModul('lage', freigabenFixture({ x: {} }), nurGeplant)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
/** Die Umkehrung Route → Eintrag. */
describe('modulZuRoute / modulAusPfad', () => {
  it('findet den Eintrag zu einem Routen-Segment', () => {
    expect(modulZuRoute('etb')?.key).toBe('etb');
    // Schlüssel und Route fallen NICHT überall zusammen — 'gefahren' ist der Bestandsfall.
    expect(modulZuRoute('gefahren')?.key).toBe('gefahrenzonen');
    expect(modulZuRoute('gefahrenzonen')).toBeNull();
  });

  it('liefert null für Unbekanntes und für nichts', () => {
    expect(modulZuRoute('gibtsnicht')).toBeNull();
    expect(modulZuRoute(undefined)).toBeNull();
    expect(modulZuRoute('')).toBeNull();
  });

  it('liest das Modul-Segment aus dem Pfad, auch auf einer Sub-Route', () => {
    expect(modulAusPfad('/einsaetze/7/etb')?.key).toBe('etb');
    // Fernmeldewesen (LLH-1180): neue Modulroute und Unterroute.
    expect(modulAusPfad('/einsaetze/7/fernmeldewesen')?.key).toBe('fernmeldewesen');
    expect(modulAusPfad('/einsaetze/7/fernmeldewesen/funkplan')?.key).toBe('fernmeldewesen');
    // Die Altpfade unter `stab/` gehören dem Ziel ihrer Weiterleitung (design.md D7), damit der
    // Rahmen sie nach dessen Freigabe gatet.
    expect(modulAusPfad('/einsaetze/7/stab/funkplan')?.key).toBe('fernmeldewesen');
    expect(modulAusPfad('/einsaetze/7/stab/kommunikationsplan')?.key).toBe('fernmeldewesen');
    // Den Stab gibt es nicht mehr (i6k6mzed, design.md D8): seine übrigen Adressen gehören keinem
    // Modul und leiten in den Einsatz.
    expect(modulAusPfad('/einsaetze/7/stab/funkplanung')).toBeNull();
    // Informationstelefon (i6k6mzed, design.md D3): eigenes Modul, die Altadresse gehört ihm.
    expect(modulAusPfad('/einsaetze/7/infotelefon')?.key).toBe('infotelefon');
    expect(modulAusPfad('/einsaetze/7/stab/infotelefon')?.key).toBe('infotelefon');
    expect(modulAusPfad('/einsaetze/7/stab/presse')).toBeNull();
    expect(modulAusPfad('/einsaetze/7/stab')).toBeNull();
    // Der Einsatzbericht (LFH-726) erbt die Einsatzdaten: nie ausgeblendet, nie gesperrt.
    expect(modulAusPfad('/einsaetze/7/einsatzdaten/bericht')?.key).toBe('einsatzdaten');
    expect(modulAusPfad('/einsaetze/7/verpflegung/3/ausgabe')?.key).toBe('verpflegung');
    // Tag aus Vorlage anlegen (LLH-1058) gatet nach der Verpflegung.
    expect(modulAusPfad('/einsaetze/7/verpflegung/aus-vorlage')?.key).toBe('verpflegung');
    // Das Segment NACH der Einsatz-ID, nicht das letzte: sonst verlöre eine Unterseite ihr Modul.
    expect(modulAusPfad('/einsaetze/7/unfallhilfsstellen/liste')?.key).toBe('unfallhilfsstellen');
    expect(modulAusPfad('/einsaetze/7/personen/12')?.key).toBe('personen');
    // Die Personenansicht (LLH-1060) gatet nach dem Modul Personal.
    expect(modulAusPfad('/einsaetze/7/personal/12')?.key).toBe('personal');
    // Die Personalliste ist die Ansicht „Personen“ der Kräfte (LLH-2543): die Altadresse gehört
    // dem Ziel ihrer Weiterleitung, die Ansicht einer Kraft bleibt beim Modul Personal.
    expect(modulAusPfad('/einsaetze/7/personal')?.key).toBe('kraefteuebersicht');
    // Die Druckansicht eines Auftrags (LLH-1171) erbt Sperre und Sichtbarkeit von Aufträge/Befehle.
    expect(modulAusPfad(auftragDruckPfad(7, 31))?.key).toBe(
      modulAusPfad('/einsaetze/7/auftraege')?.key,
    );
    expect(modulAusPfad(auftragDruckPfad(7, 31))).not.toBeNull();
  });

  it('liefert null ausserhalb eines Einsatz-Moduls', () => {
    expect(modulAusPfad('/einsaetze/7')).toBeNull();
    expect(modulAusPfad('/einsaetze')).toBeNull();
    expect(modulAusPfad('/profil')).toBeNull();
    // Kein Einsatz-Bereich: sonst gälte `/admin/stammdaten/personal` als Modul „Personal".
    expect(modulAusPfad('/admin/stammdaten/personal')).toBeNull();
  });
});

describe('istKeyFreigegeben (LFH-633)', () => {
  it('Paar: sichtbares Modul ist frei, ausgeblendetes nicht', () => {
    expect(istKeyFreigegeben('wetter-pegel', freigabenFixture())).toBe(true);
    expect(
      istKeyFreigegeben('wetter-pegel', freigabenFixture({ 'wetter-pegel': { sichtbar: false } })),
    ).toBe(false);
  });

  it('Paar: gesperrtes Modul ist nicht frei (Org-Vorgabe, LFH-669)', () => {
    expect(
      istKeyFreigegeben('wetter-pegel', freigabenFixture({ 'wetter-pegel': { zugriff: false } })),
    ).toBe(false);
  });

  it('ein unbekannter Key ist nie frei — kein Link auf ein Modul, das es nicht gibt', () => {
    expect(istKeyFreigegeben('gibt-es-nicht', freigabenFixture({ 'gibt-es-nicht': {} }))).toBe(
      false,
    );
  });
});

describe('istSprungGesperrt (LFH-888)', () => {
  it('gesperrt allein bei bekanntem `zugriff: false`', () => {
    expect(istSprungGesperrt('etb', freigabenFixture({ etb: { zugriff: false } }))).toBe(true);
    expect(istSprungGesperrt('etb', freigabenFixture())).toBe(false);
  });

  it('unbekannte Freigaben sperren keinen Sprung (kein Aufblitzen beim Laden)', () => {
    expect(istSprungGesperrt('etb', undefined)).toBe(false);
  });

  it('System-Admin im ausgeblendeten Modul: erreichbar, also nicht gesperrt', () => {
    expect(
      istSprungGesperrt('meldungen', freigabenFixture({ meldungen: { sichtbar: false } })),
    ).toBe(false);
  });

  it('ein unbekannter Key ist nie gesperrt — der Server kennt ihn nicht', () => {
    expect(istSprungGesperrt('gibt-es-nicht', freigabenFixture())).toBe(false);
  });

  it('der Grundtext ist EINE Konstante', () => {
    expect(KEINE_BERECHTIGUNG).toBe('Keine Berechtigung');
  });
});

describe('istPfadGesperrt (LFH-888)', () => {
  it('liest das Modul aus dem Pfad, auch mit Query und Unterroute', () => {
    const f = freigabenFixture({ personen: { zugriff: false } });
    expect(istPfadGesperrt('/einsaetze/1/personen?sichtung=rot', f)).toBe(true);
    expect(istPfadGesperrt('/einsaetze/1/personen/5', f)).toBe(true);
    expect(istPfadGesperrt('/einsaetze/1/etb', f)).toBe(false);
  });

  it('die Ansicht „Personen“ der Kräfte folgt der Freigabe des Moduls Personal (LLH-2543)', () => {
    const f = freigabenFixture({ personal: { zugriff: false } });
    expect(istPfadGesperrt('/einsaetze/1/kraefteuebersicht?ansicht=personen&personal=8', f)).toBe(
      true,
    );
    expect(istPfadGesperrt('/einsaetze/1/personal', f)).toBe(true);
    // Die Tafel und die Ansicht einer Kraft hängen nicht an der Liste.
    expect(istPfadGesperrt('/einsaetze/1/kraefteuebersicht', f)).toBe(false);
    expect(istPfadGesperrt('/einsaetze/1/kraefteuebersicht?ansicht=verlauf', f)).toBe(false);
    expect(istPfadGesperrt('/einsaetze/1/personal/5', f)).toBe(true);
  });

  it('außerhalb eines Moduls oder bei unbekannten Freigaben nie gesperrt', () => {
    expect(istPfadGesperrt('/admin/stammdaten/personal', freigabenFixture())).toBe(false);
    expect(istPfadGesperrt('/einsaetze/1/personen', undefined)).toBe(false);
  });
});

describe('freiesRueckwegModul (LFH-888)', () => {
  it('nimmt das Standardmodul, wenn es frei ist', () => {
    expect(freiesRueckwegModul(freigabenFixture(), 'etb').key).toBe('etb');
  });

  it('gesperrtes Standardmodul → Überblick', () => {
    expect(freiesRueckwegModul(freigabenFixture({ etb: { zugriff: false } }), 'etb').key).toBe(
      'ueberblick',
    );
  });

  it('ohne Standardmodul → Überblick', () => {
    expect(freiesRueckwegModul(freigabenFixture(), null).key).toBe('ueberblick');
  });

  it('gesperrter Überblick → erstes freies Modul in Registry-Reihenfolge', () => {
    const freigaben = freigabenFixture({ ueberblick: { zugriff: false } });
    const erwartet = modulRegistry.find(
      (m) => m.key !== 'ueberblick' && istModulFreigegeben(m, freigaben),
    );
    expect(erwartet).toBeDefined();
    expect(freiesRueckwegModul(freigaben, 'ueberblick').key).toBe(erwartet!.key);
  });

  it('nichts frei → Einsatzdaten, die nie gesperrt sind', () => {
    const alleZu = Object.fromEntries(
      modulRegistry.map((m) => [m.key, { sichtbar: true, zugriff: false }]),
    );
    expect(freiesRueckwegModul(alleZu, 'etb').key).toBe('einsatzdaten');
  });
});
