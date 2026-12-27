import type { AbrufZustand, Quelle } from '../api/abrufZustand';
import type {
  EinsatzFahrzeug,
  Einheit,
  Einsatzabschnitt,
  Fernmeldeskizze,
  Fuehrungsstelle,
  KommunikationsStelle,
  MitgliedAnzeige,
  Sprechgruppe,
} from '../api/types';
import type { NetzQuellen } from './useNetzQuellen';

/**
 * Die eingefrorenen Quellen einer Fassung (LLH-2604, ADR-0183) als Quellen des Fernmeldenetzes.
 *
 * Der Server legt beim Ausgeben dieselben Listen ab, die die Lese-Routen liefern
 * (`crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs`, `FassungDaten`), Version `SCHEMA_VERSION`. Eine Fassung wird
 * mit dem heutigen Code gezeichnet: Tabelle, Organigramm und Skizze lesen sie wie die Live-Quellen.
 *
 * - Ein Feld, dessen Modul beim Ausgeben im Einsatz ausgeblendet war (`ausgeblendet`), ist
 *   `gesperrt` wie am Schirm, nicht leer.
 * - Nach der Schwärzung des Einsatzes ist `daten` leer (`{}`): jede Quelle ist dann `gesperrt`,
 *   es gibt nichts mehr zu zeigen außer den Kopfdaten der Fassung.
 */

/** Die Version des Dokuments, die dieser Code liest (Server: `fassung::SCHEMA_VERSION`). */
export const FASSUNG_SCHEMA_VERSION = 1;

/** Der eingefrorene Inhalt einer Fassung, wie ihn der Server unter `daten` ablegt. */
export interface FassungDaten {
  version: number;
  stand_at: string;
  /** Felder, deren Modul im Einsatz ausgeblendet war: `abschnitte`, `einheiten`, `fahrzeuge`. */
  ausgeblendet: string[];
  abschnitte: Einsatzabschnitt[];
  einheiten: Einheit[];
  fahrzeuge: EinsatzFahrzeug[];
  sprechgruppen: Sprechgruppe[];
  fuehrungsstelle: Fuehrungsstelle;
  stellen: KommunikationsStelle[];
  skizze: Fernmeldeskizze;
  mitglieder: MitgliedAnzeige[];
}

/** Lesbar ist ein Dokument mit Version; ein geschwärztes (`{}`) oder fremdes ist es nicht. */
export function istLesbar(daten: unknown): daten is FassungDaten {
  if (daten == null || typeof daten !== 'object') return false;
  const d = daten as Partial<FassungDaten>;
  return typeof d.version === 'number' && d.version <= FASSUNG_SCHEMA_VERSION;
}

function liste<T>(daten: readonly T[] | undefined, gesperrt: boolean): Quelle<T> {
  if (gesperrt || !daten) return { zustand: 'gesperrt', daten: [] };
  return { zustand: 'daten', daten: daten as T[] };
}

/**
 * Die Quellen einer Fassung. `zeitstempel` ist leer: der Stand einer Fassung ist ihr `stand_at`,
 * nicht das Alter eines Caches. `freigaben` fehlt: die Fassung trägt ihre Sperren selbst.
 */
export function fassungQuellen(daten: unknown): NetzQuellen {
  if (!istLesbar(daten)) return quellenOhneDaten('gesperrt');
  const aus = new Set(daten.ausgeblendet);
  return {
    abschnitte: liste(daten.abschnitte, aus.has('abschnitte')),
    einheiten: liste(daten.einheiten, aus.has('einheiten')),
    fahrzeuge: liste(daten.fahrzeuge, aus.has('fahrzeuge')),
    sprechgruppen: liste(daten.sprechgruppen, false),
    stellen: liste(daten.stellen, false),
    mitglieder: liste(daten.mitglieder, false),
    fuehrungsstelle: { zustand: 'daten', daten: daten.fuehrungsstelle },
    skizze: { zustand: 'daten', daten: daten.skizze },
    freigaben: undefined,
    zeitstempel: [],
  };
}

/** Alle Quellen im selben Zustand ohne Daten: Fassung lädt, scheitert oder ist unlesbar. */
export function quellenOhneDaten(zustand: Exclude<AbrufZustand, 'daten'>): NetzQuellen {
  const leer = { zustand, daten: [] };
  return {
    abschnitte: leer,
    einheiten: leer,
    fahrzeuge: leer,
    sprechgruppen: leer,
    stellen: leer,
    mitglieder: leer,
    fuehrungsstelle: { zustand, daten: null },
    skizze: { zustand, daten: null },
    freigaben: undefined,
    zeitstempel: [],
  };
}
