import type { ReactNode } from 'react';
import type { EinsatzFahrzeug, Fahrzeug } from '../api/types';
import { Kennung, Stapel, useRollen } from '../components/instrument/index';
import { DEMO_GROUP, DemoLabel, splitDemo } from '../stammdaten/demoAuswahl';
import { isFuehrungsfahrzeug } from './fernmeldeskizze';

/**
 * Vorschläge für den Rufnamen der eigenen Führungsstelle aus vorhandenen Stammdaten (LFH-1187):
 * die Funkrufnamen der Führungsfahrzeuge. Freitext bleibt erlaubt; ein Vorschlag wird nie still
 * gesetzt.
 *
 * Reihenfolge der Gruppen: die der Führungsstelle zugeordneten Fahrzeuge (jede Fachaufgabe, die
 * Zuordnung ist selbst die Aussage, wie LFH-1106), dann die übrigen disponierten
 * Führungsfahrzeuge, dann die nicht disponierten der Organisation, deren Demo-Daten zuletzt
 * (`stammdaten/demoAuswahl.tsx`). Führungsfahrzeug heißt: Fachaufgabe Führung im Zeichen
 * (`isFuehrungsfahrzeug`, dieselbe Regel wie Lagekarte und Skizze).
 */

export const RUFNAME_GROUP = {
  fuehrungsstelle: 'Fahrzeuge der Führungsstelle',
  disponiert: 'Disponierte Führungsfahrzeuge',
  organisation: 'Führungsfahrzeuge der Organisation',
  einheit: 'Fahrzeuge der Einheit',
  einheitDisponiert: 'Weitere disponierte Fahrzeuge',
  einheitOrganisation: 'Fahrzeuge der Organisation',
  abschnitt: 'Führungsfahrzeuge im Abschnitt',
} as const;

export interface RufnameVorschlag {
  funkrufname: string;
  typ: string | null;
  isDemo: boolean;
}

export interface RufnameGroup {
  title: string;
  vorschlaege: RufnameVorschlag[];
}

export interface RufnameSources {
  /** Die der Führungsstelle zugeordneten Fahrzeuge (`fahrzeug_ids`). */
  fahrzeugIds: readonly number[];
  /**
   * Die disponierten Fahrzeuge des Einsatzes; `null` ohne Freigabe der Fahrzeuge oder ohne
   * Daten. Dann fehlen die ersten beiden Gruppen — abwesend, nicht als leer behauptet — und die
   * Organisation kann Disponiertes nicht ausnehmen.
   */
  disponiert: readonly EinsatzFahrzeug[] | null;
  /** Die Fahrzeuge der Organisation; `null` ohne Lesezugriff oder ohne Daten: Gruppe 3 fehlt. */
  stamm: readonly Fahrzeug[] | null;
}

type WithFunkrufname = Pick<Fahrzeug, 'funkrufname' | 'fahrzeugtyp' | 'ist_demo'>;

export function rufnameVorschlaege({
  fahrzeugIds,
  disponiert,
  stamm,
}: RufnameSources): RufnameGroup[] {
  const zugeordnet = new Set(fahrzeugIds);
  return baueGruppen(
    disponiert,
    stamm,
    { title: RUFNAME_GROUP.fuehrungsstelle, trifft: (f) => zugeordnet.has(f.id) },
    { title: RUFNAME_GROUP.disponiert, trifft: isFuehrungsfahrzeug },
    { title: RUFNAME_GROUP.organisation, trifft: isFuehrungsfahrzeug },
  );
}

/**
 * Vorschläge für den Funkrufnamen einer Einheit oder der Leitung eines Abschnitts (LLH-2600,
 * Eingabe am Ort; Entscheidung Ruben 15.12.2026: nur aus Fahrzeugen, nichts erzeugt). Dieselbe
 * Ordnung wie bei der Führungsstelle: erst die Fahrzeuge der Stelle, dann übrige disponierte, dann
 * die Organisation, Demo-Daten zuletzt.
 *
 * - **Einheit:** ihre disponierten Fahrzeuge (`einheit_id`), dann alle übrigen disponierten, dann
 *   die nicht disponierten der Organisation; jede Fachaufgabe, denn eine Einheit funkt unter dem
 *   Rufnamen ihres Fahrzeugs.
 * - **Abschnitt:** die Führungsfahrzeuge der Einheiten des Abschnitts (`einheitenIds`), dann die
 *   übrigen disponierten Führungsfahrzeuge, dann die der Organisation.
 */
export function rufnameVorschlaegeFuerStelle(
  stelle: { art: 'einheit'; id: number } | { art: 'abschnitt'; einheitenIds: readonly number[] },
  disponiert: readonly EinsatzFahrzeug[] | null,
  stamm: readonly Fahrzeug[] | null,
): RufnameGroup[] {
  if (stelle.art === 'einheit') {
    return baueGruppen(
      disponiert,
      stamm,
      { title: RUFNAME_GROUP.einheit, trifft: (f) => f.einheit_id === stelle.id },
      { title: RUFNAME_GROUP.einheitDisponiert, trifft: () => true },
      { title: RUFNAME_GROUP.einheitOrganisation, trifft: () => true },
    );
  }
  const einheiten = new Set(stelle.einheitenIds);
  return baueGruppen(
    disponiert,
    stamm,
    {
      title: RUFNAME_GROUP.abschnitt,
      trifft: (f) => f.einheit_id != null && einheiten.has(f.einheit_id) && isFuehrungsfahrzeug(f),
    },
    { title: RUFNAME_GROUP.disponiert, trifft: isFuehrungsfahrzeug },
    { title: RUFNAME_GROUP.organisation, trifft: isFuehrungsfahrzeug },
  );
}

interface Gruppenregel<T> {
  title: string;
  trifft: (f: T) => boolean;
}

/**
 * Drei Gruppen in fester Folge: die eigenen disponierten Fahrzeuge, die übrigen disponierten, die
 * nicht disponierten der Organisation (Demo zuletzt). Ohne disponierte Fahrzeuge (`null`) fehlen
 * die ersten beiden Gruppen, abwesend statt leer behauptet.
 */
function baueGruppen(
  disponiert: readonly EinsatzFahrzeug[] | null,
  stamm: readonly Fahrzeug[] | null,
  eigene: Gruppenregel<EinsatzFahrzeug>,
  uebrige: Gruppenregel<EinsatzFahrzeug>,
  organisation: Gruppenregel<Fahrzeug>,
): RufnameGroup[] {
  // Ein Funkrufname steht nur einmal da, in der ersten Gruppe, die ihn nennt.
  const seen = new Set<string>();
  const toVorschlaege = (fahrzeuge: readonly WithFunkrufname[]): RufnameVorschlag[] =>
    fahrzeuge.flatMap((f) => {
      const funkrufname = f.funkrufname.trim();
      if (funkrufname === '' || seen.has(funkrufname)) return [];
      seen.add(funkrufname);
      return [{ funkrufname, typ: f.fahrzeugtyp?.trim() || null, isDemo: f.ist_demo }];
    });

  const groups: RufnameGroup[] = [];
  const addGroup = (title: string, fahrzeuge: readonly WithFunkrufname[]) => {
    const vorschlaege = toVorschlaege(fahrzeuge);
    if (vorschlaege.length > 0) groups.push({ title, vorschlaege });
  };

  if (disponiert) {
    addGroup(eigene.title, disponiert.filter(eigene.trifft));
    addGroup(
      uebrige.title,
      disponiert.filter((f) => !eigene.trifft(f) && uebrige.trifft(f)),
    );
  }
  if (stamm) {
    const imEinsatz = new Set((disponiert ?? []).map((f) => f.fahrzeug_id));
    const { echte, demo } = splitDemo(
      stamm.filter((f) => !imEinsatz.has(f.id) && organisation.trifft(f)),
    );
    addGroup(organisation.title, echte);
    addGroup(DEMO_GROUP, demo);
  }
  return groups;
}

/**
 * Der Platzhalter bei leerem Rufnamen: trägt die Führungsstelle genau ein Fahrzeug, dessen
 * Funkrufname — nur gezeigt, nie gesetzt (kein Rückschluss ohne Bestätigung).
 */
export function rufnamePlaceholder(
  fahrzeugIds: readonly number[],
  disponiert: readonly EinsatzFahrzeug[] | null,
): string | undefined {
  const zugeordnet = (disponiert ?? []).filter((f) => fahrzeugIds.includes(f.id));
  return zugeordnet.length === 1 ? zugeordnet[0].funkrufname.trim() || undefined : undefined;
}

export interface RufnameOption {
  value: string;
  label: ReactNode;
  /** Gefiltert wird nach Funkrufname und Typ; das Label ist ein ReactNode. */
  search: string;
}

export interface RufnameOptionGroup {
  label: string;
  title: string;
  options: RufnameOption[];
}

function VorschlagLabel({ vorschlag }: { vorschlag: RufnameVorschlag }) {
  const { rollen } = useRollen();
  return (
    <Stapel als="span" richtung="zeile" abstand="xs" ausrichten="baseline">
      <Kennung>{vorschlag.funkrufname}</Kennung>
      {vorschlag.typ && <span style={{ color: rollen.text2 }}>{vorschlag.typ}</span>}
    </Stapel>
  );
}

const searchText = (t: string) => t.toLocaleLowerCase('de');

/** Die Gruppen als Optionen für antds `AutoComplete`. */
export function rufnameOptions(groups: readonly RufnameGroup[]): RufnameOptionGroup[] {
  return groups.map(({ title, vorschlaege }) => ({
    label: title,
    title,
    options: vorschlaege.map((v) => {
      const label = <VorschlagLabel vorschlag={v} />;
      return {
        value: v.funkrufname,
        label: v.isDemo ? <DemoLabel>{label}</DemoLabel> : label,
        search: searchText([v.funkrufname, v.typ].filter(Boolean).join(' ')),
      };
    }),
  }));
}

/**
 * Filter für `AutoComplete`: im Combobox-Modus filtert antd sonst gar nicht. Gruppen tragen kein
 * `search` und fallen durch; rc-select prüft dann ihre Optionen einzeln.
 */
export function rufnameFilter(input: string, option?: RufnameOption | RufnameOptionGroup): boolean {
  return option != null && 'search' in option && option.search.includes(searchText(input.trim()));
}
