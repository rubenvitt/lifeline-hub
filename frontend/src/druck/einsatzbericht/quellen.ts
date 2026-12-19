import type { ModulFreigaben } from '../../api/types';
import { istModulSichtbar, modulRegistry } from '../../einsatz/modulRegistry';
import { BLOECKE, STANDARDUMFANG, type BlockSchluessel } from './auswahl';

/**
 * Einsatzbericht (LFH-726): woraus der Bericht schöpft und ob er es abrufen darf
 * (`openspec/changes/archive/2026-10-01-lfh-726-einsatzbericht/design.md` D3).
 *
 * Die Weiche fällt VOR dem Abruf: ein im Einsatz ausgeblendetes Modul ist „nicht genutzt“ und
 * sperrt den Druck nicht, ein Modul ohne Zugriff sperrt ihn. Am Server sähen beide gleich aus
 * (403), deshalb unterscheidet sie der Client über die Modulfreigaben, die der Server je Benutzer
 * ausrechnet (`GET …/module-access`, LFH-669: Override, Rolle UND Org-Vorgabe). Unbekannt gibt
 * nichts frei (Spec `modul-freigabe`). Der Server bleibt Türsteher: ein 403 trotz `abrufen`
 * (Aufbewahrungsfrist) wertet der Abruf als „kein Zugriff“, nie als leeren Bestand.
 *
 * Geprüft und abgerufen werden nur Quellen gewählter Blöcke (LFH-902, D3 in
 * `openspec/changes/archive/2026-10-05-lfh-902-einsatzbericht-bloecke-auswaehlen/design.md`):
 * „vollständig oder gar nicht“ gilt für die gewählte Menge.
 */

export { BLOECKE, type BlockSchluessel } from './auswahl';

export type QuellenSchluessel =
  | 'einsatz'
  | 'fuehrungsstelle'
  | 'mitglieder'
  | 'lagebesprechungen'
  | 'einheiten'
  | 'einheitenAufgeloest'
  | 'einheitenPerioden'
  | 'personal'
  | 'personalEntlassen'
  | 'personalPerioden'
  | 'fahrzeuge'
  | 'lageberichte'
  | 'personen'
  | 'personenVerbleibAngaben'
  | 'schaeden'
  | 'evakuierung'
  | 'betreuung'
  | 'verpflegung'
  | 'etbZaehler'
  | 'etbEntscheidungen'
  | 'material'
  | 'materialEntlassen';

export interface Quelle {
  schluessel: QuellenSchluessel;
  /** Die Blöcke, die aus der Quelle schöpfen; abgerufen wird sie, wenn einer gewählt ist. */
  bloecke: readonly BlockSchluessel[];
  /** Modul-Key des Server-Gates; `null` = kein Modul-Gate (nur Lesezugriff auf den Einsatz). */
  modul: string | null;
}

/**
 * Ein einzelner Block. Als Funktion statt `['etb']`: ein Array-Literal mit einem Modulnamen vorn
 * läse der Query-Key-Guard (`api/queryKeys.guard.test.ts`) als Inline-Key.
 */
const nur = (block: BlockSchluessel): readonly BlockSchluessel[] => [block];

/**
 * Block → Quelle → Modul. Hinter jeder Zeile steht das Gate der Route im Backend; weicht es ab,
 * zeigte der Bericht ein gesperrtes Modul als lesbar an (der Server wiese es mit 403 ab).
 */
export const QUELLEN: readonly Quelle[] = [
  // GET /api/incidents/{id} — `EinsatzLesezugriff` ohne Modul (src/routes/einsatz.rs:113).
  // Kopf, Stand und Abschluss des Einsatzes braucht jeder Block.
  { schluessel: 'einsatz', bloecke: BLOECKE.map((b) => b.schluessel), modul: null },
  // GET …/command-post — `EinsatzLesezugriff` ohne Modul (src/routes/einsatz_fuehrungsstelle.rs).
  // Sie trägt den Einsatzleiter (LFH-1199); die Mitglieder mit App-Rolle sind keine Leitung.
  { schluessel: 'fuehrungsstelle', bloecke: nur('fuehrung'), modul: null },
  // GET …/members — `EinsatzLesezugriff` ohne Modul (src/routes/einsatz.rs, `mitglieder`). Sie
  // tragen die Führungsfunktionen EL und S1–S7 (i6k6mzed, D7).
  { schluessel: 'mitglieder', bloecke: nur('fuehrung'), modul: null },
  // GET …/briefings — `EinsatzLesezugriff<Lagebesprechung>` (src/routes/lagebesprechung.rs,
  // `list`), seit LLH-1111 nicht mehr am Stab.
  { schluessel: 'lagebesprechungen', bloecke: nur('fuehrung'), modul: 'lagebesprechung' },
  // GET …/units — `EinsatzLesezugriff<Einheiten>` (src/routes/einsatz_einheit.rs:44).
  // Die Personal-Anlage liest daraus den Namen der Einheit je Kraft (LFH-902).
  {
    schluessel: 'einheiten',
    bloecke: ['kraefte', 'kraefteverlauf', 'einheiten-zeiten', 'personal-kopf'],
    modul: 'einheiten',
  },
  // GET …/units?aufgeloeste=1 — dasselbe Gate (LLH-1079). Eine aufgelöste Einheit bleibt
  // mit ihrer Zeitachse im Nachweis der Anlage und im Kräfteverlauf (LLH-2546).
  {
    schluessel: 'einheitenAufgeloest',
    bloecke: ['kraefteverlauf', 'einheiten-zeiten'],
    modul: 'einheiten',
  },
  // GET …/units/timeline — `EinsatzLesezugriff<Einheiten>` (src/routes/zeitachse.rs:176).
  {
    schluessel: 'einheitenPerioden',
    bloecke: ['kraefte', 'kraefteverlauf', 'einheiten-zeiten'],
    modul: 'einheiten',
  },
  // GET …/personnel — `EinsatzLesezugriff<Personal>` (src/routes/einsatz_personal.rs:46).
  { schluessel: 'personal', bloecke: ['kraefte', 'personal-kopf'], modul: 'personal' },
  // GET …/personnel?entlassene=1 — dasselbe Gate (LLH-1079). Entlassene sind geführt: sie zählen in
  // „insgesamt“ und in der Anlage, nie in der Stärke; Stornierte liefert der Server nicht.
  { schluessel: 'personalEntlassen', bloecke: ['kraefte', 'personal-kopf'], modul: 'personal' },
  // GET …/personnel/timeline — `EinsatzLesezugriff<Personal>` (src/routes/zeitachse.rs:237).
  {
    schluessel: 'personalPerioden',
    bloecke: ['kraefte', 'kraefteverlauf', 'personal-kopf'],
    modul: 'personal',
  },
  // GET …/vehicles — `EinsatzLesezugriff<Fahrzeuge>` (src/routes/einsatz_fahrzeug.rs:30).
  { schluessel: 'fahrzeuge', bloecke: nur('kraefte'), modul: 'fahrzeuge' },
  // GET …/situation-reports — `fordere_lesen` mit `MODUL_KEY = "lageberichte"`
  // (src/routes/lagebericht.rs:20/30, src/routes/vorlagendokument.rs:39).
  { schluessel: 'lageberichte', bloecke: nur('lage'), modul: 'lageberichte' },
  // GET …/persons — `EinsatzLesezugriff<Personen>` (src/routes/einsatz_person.rs, `liste`).
  // Die Hilfeleistungen zählen dieselben Personen (LLH-1575).
  { schluessel: 'personen', bloecke: ['bilanz', 'hilfeleistungen'], modul: 'personen' },
  // GET …/persons/whereabouts-details — `EinsatzLesezugriff<Personen>`
  // (src/routes/einsatz_person.rs, `verbleib_angaben`, LLH-1575 D3).
  { schluessel: 'personenVerbleibAngaben', bloecke: nur('hilfeleistungen'), modul: 'personen' },
  // GET …/damages — `EinsatzLesezugriff<Schaeden>` (src/routes/einsatz_schaden.rs:45).
  { schluessel: 'schaeden', bloecke: nur('bilanz'), modul: 'schaeden' },
  // GET …/evacuation — `EinsatzLesezugriff<Evakuierung>` (src/routes/evakuierung.rs, LLH-1034).
  { schluessel: 'evakuierung', bloecke: nur('bilanz'), modul: 'evakuierung' },
  // GET …/care — `EinsatzLesezugriff<Betreuung>` (src/routes/betreuung.rs).
  { schluessel: 'betreuung', bloecke: nur('bilanz'), modul: 'betreuung' },
  // GET …/catering — `EinsatzLesezugriff<Verpflegung>` (src/routes/verpflegung.rs:66).
  { schluessel: 'verpflegung', bloecke: nur('bilanz'), modul: 'verpflegung' },
  // GET …/etb/counts — `EinsatzLesezugriff<Etb>` (src/routes/etb.rs:360).
  { schluessel: 'etbZaehler', bloecke: nur('etb'), modul: 'etb' },
  // GET …/etb?typ=entscheidung — `EinsatzLesezugriff<Etb>` (src/routes/etb.rs:304).
  { schluessel: 'etbEntscheidungen', bloecke: nur('etb'), modul: 'etb' },
  // GET …/material — `EinsatzLesezugriff<Material>` (src/routes/einsatz_material.rs, `liste`).
  { schluessel: 'material', bloecke: nur('materialverbrauch'), modul: 'material' },
  // GET …/material?entlassene=1 — dasselbe Gate: was aus dem Einsatz genommen ist, war verbraucht.
  { schluessel: 'materialEntlassen', bloecke: nur('materialverbrauch'), modul: 'material' },
];

/**
 * `nicht-gewaehlt`: kein gewählter Block schöpft aus der Quelle (LFH-902, design.md D3). Sie wird
 * weder geprüft noch abgerufen — wer die Bilanz abwählt, braucht kein Recht an Personen.
 */
export type QuellenFreigabe = 'abrufen' | 'gesperrt' | 'nicht-genutzt' | 'nicht-gewaehlt';

export interface BerichtFreigabe {
  je: Record<QuellenSchluessel, QuellenFreigabe>;
  /** Anzeigenamen der gesperrten Module, je Modul einmal, in Reihenfolge der Quellen. */
  gesperrteModule: string[];
}

/** Zustand einer Quelle aus den Modulfreigaben; ausgeblendet geht vor gesperrt. */
function freigabeDerQuelle(quelle: Quelle, freigaben: ModulFreigaben): QuellenFreigabe {
  if (quelle.modul == null) return 'abrufen';
  return freigabeDesModuls(quelle.modul, freigaben);
}

/**
 * Zustand eines Moduls aus den Modulfreigaben, fail-closed; ausgeblendet geht vor gesperrt. Auch
 * die Einsatzakte (LLH-1835) weicht damit.
 */
export function freigabeDesModuls(
  key: string,
  freigaben: ModulFreigaben,
): Exclude<QuellenFreigabe, 'nicht-gewaehlt'> {
  const modul = modulRegistry.find((m) => m.key === key);
  // Ein unbekannter Key ist ein Programmierfehler (Test „nur Modul-Keys der Registry“); im
  // Betrieb fail-closed.
  if (!modul) return 'gesperrt';
  if (!istModulSichtbar(modul, freigaben)) return 'nicht-genutzt';
  // Nicht `istModulGesperrt`: das lässt Unbekanntes frei (gegen Flackern der Navigation). Vor einem
  // Abruf gilt fail-closed — ein fehlender Eintrag sperrt.
  if (freigaben[modul.key]?.zugriff !== true) return 'gesperrt';
  return 'abrufen';
}

export function berichtFreigabe(
  freigaben: ModulFreigaben,
  auswahl: readonly BlockSchluessel[] = STANDARDUMFANG,
): BerichtFreigabe {
  const je = {} as Record<QuellenSchluessel, QuellenFreigabe>;
  const gesperrteModule: string[] = [];
  for (const quelle of QUELLEN) {
    const zustand = quelle.bloecke.some((b) => auswahl.includes(b))
      ? freigabeDerQuelle(quelle, freigaben)
      : 'nicht-gewaehlt';
    je[quelle.schluessel] = zustand;
    if (zustand === 'gesperrt') {
      const label = modulLabel(quelle.modul);
      if (!gesperrteModule.includes(label)) gesperrteModule.push(label);
    }
  }
  return { je, gesperrteModule };
}

/** Anzeigename eines Moduls aus der Registry; ohne Treffer der Key selbst. */
export function modulLabel(key: string | null): string {
  if (key == null) return 'Einsatz';
  return modulRegistry.find((m) => m.key === key)?.label ?? key;
}
