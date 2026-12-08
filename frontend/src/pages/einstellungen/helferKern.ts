/**
 * Reiner Kern des Bereichs „Helfer“ der Geräte-Sektion (Helfer-App, Spec
 * `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, „Oberfläche“).
 */
import type { HelferBestaetigungBody } from '../../api/helfer';
import type {
  EinsatzPersonal,
  HelferAnzeige,
  HelferStatus,
  HelferUebersicht,
  HelferZiel,
  Qualifikation,
} from '../../api/types';

/** Gültigkeit einer Einladung: Vorgabe 4 h, höchstens 72 h (Spiegel von `einladung::VORGABE_MINUTEN`). */
export const EINLADUNG_VORGABE_MINUTEN = 4 * 60;

/** Wählbare Gültigkeiten der Einladung, in Minuten. */
export const EINLADUNG_DAUER_OPTIONEN: readonly { value: number; label: string }[] = [
  { value: 60, label: '1 Stunde' },
  { value: EINLADUNG_VORGABE_MINUTEN, label: '4 Stunden' },
  { value: 12 * 60, label: '12 Stunden' },
  { value: 24 * 60, label: '24 Stunden' },
  { value: 72 * 60, label: '72 Stunden' },
];

/** Die drei Gruppen der Liste, in dieser Reihenfolge. */
export type HelferGruppe = 'wartet' | 'angemeldet' | 'beendet';

export const HELFER_GRUPPEN: readonly HelferGruppe[] = ['wartet', 'angemeldet', 'beendet'];

/** Kopf je Gruppe. */
export const GRUPPEN_TITEL: Record<HelferGruppe, string> = {
  wartet: 'Wartende Helfer',
  angemeldet: 'Angemeldete Helfer',
  beendet: 'Beendet',
};

/** Zustand in Worten; `unbestaetigt` heißt im Text „wartet“. */
export const HELFER_STATUS_WORT: Record<HelferStatus, string> = {
  unbestaetigt: 'wartet',
  aktiv: 'angemeldet',
  abgelehnt: 'abgelehnt',
  beendet: 'beendet',
};

export function helferGruppe(state: HelferStatus): HelferGruppe {
  if (state === 'unbestaetigt') return 'wartet';
  if (state === 'aktiv') return 'angemeldet';
  return 'beendet';
}

const RANG: Record<HelferGruppe, number> = { wartet: 0, angemeldet: 1, beendet: 2 };

/**
 * „Wartet“ vor „Angemeldet“ vor „Beendet“, je Gruppe nach dem Anmelden (wer am längsten wartet,
 * steht oben). Die Zeitpunkte sind kanonisch (`YYYY-MM-DD HH:MM:SS`), der Textvergleich ordnet
 * sie richtig.
 */
export function sortHelfer(liste: readonly HelferAnzeige[]): HelferAnzeige[] {
  return [...liste].sort(
    (a, b) =>
      RANG[helferGruppe(a.state)] - RANG[helferGruppe(b.state)] ||
      a.created_at.localeCompare(b.created_at) ||
      a.id - b.id,
  );
}

function normalisiere(name: string): string {
  return name.trim().toLocaleLowerCase('de').replace(/\s+/g, ' ');
}

function erstesWort(name: string): string {
  return normalisiere(name)
    .split(' ')[0]
    .replace(/[.,;]+$/, '');
}

/**
 * Vorschlag für die Person eines Helfers aus den Kräften des Einsatzes: erst der gleiche Name,
 * dann das gleiche erste Wort, beides ohne Groß- und Kleinschreibung. Trifft eine Stufe mehr als
 * eine Kraft, gibt es keinen Vorschlag: die Leitung wählt selbst.
 */
export function suggestPerson(
  displayName: string,
  kraefte: readonly { id: number; name: string }[],
): number | null {
  const gesucht = normalisiere(displayName);
  if (!gesucht) return null;
  const gleich = kraefte.filter((k) => normalisiere(k.name) === gesucht);
  if (gleich.length > 0) return gleich.length === 1 ? gleich[0].id : null;
  const wort = erstesWort(displayName);
  const treffer = kraefte.filter((k) => erstesWort(k.name) === wort);
  return treffer.length === 1 ? treffer[0].id : null;
}

/**
 * Die nicht entlassene Kraft des Einsatzes, die genau so heißt wie der Helfer (getrimmt, ohne
 * Groß- und Kleinschreibung); bei mehreren die erste. Grundlage des Hinweises „Gleicher Name im
 * Einsatz“, damit „Als Kraft aufnehmen“ niemanden doppelt anlegt.
 */
export function namensTreffer(
  name: string,
  kraefte: readonly EinsatzPersonal[],
): EinsatzPersonal | null {
  const gesucht = normalisiere(name);
  if (!gesucht) return null;
  return kraefte.find((k) => k.beendet_at == null && normalisiere(k.name) === gesucht) ?? null;
}

/**
 * Vorgabe der Funktion einer aufgenommenen Kraft, wie der Server sie ohne Angabe wählt
 * (`helfer::bestaetigung::funktion_aus_profil`, LLH-2391): die erste Qualifikation des Profils in
 * Katalogreihenfolge (`sortier`, `id`; Groß- und Kleinschreibung egal, Schreibweise des Katalogs),
 * sonst die erste des Profils.
 */
export function funktionVorgabe(
  profil: readonly string[],
  katalog: readonly Qualifikation[],
): string | undefined {
  const klein = profil.map((q) => q.trim().toLocaleLowerCase('de'));
  const sortiert = [...katalog].sort((a, b) => a.sortier - b.sortier || a.id - b.id);
  const treffer = sortiert.find((k) => klein.includes(k.label.trim().toLocaleLowerCase('de')));
  if (treffer) return treffer.label;
  const erste = profil[0]?.trim();
  return erste || undefined;
}

/** Die Kraft eines Helfers im Dialog „Helfer bestätigen“ (Body: `admit`, `person_id`, `personal_id`). */
export type KraftWahl = 'aufnehmen' | 'vorhanden' | 'stammdaten' | 'keine';

export const KRAFT_OPTIONEN: readonly { wert: KraftWahl; label: string }[] = [
  { wert: 'aufnehmen', label: 'Als Kraft aufnehmen' },
  { wert: 'vorhanden', label: 'Vorhandene Kraft' },
  { wert: 'stammdaten', label: 'Aus Stammdaten' },
  { wert: 'keine', label: 'Keine' },
];

/**
 * Vorwahl der Kraft: die zugeordnete Person bleibt („Vorhandene Kraft“); ein Wartender wird als
 * Kraft aufgenommen; ein angemeldeter Helfer ohne Kraft bekommt beim Ändern nicht still eine.
 */
export function kraftVorgabe(h: Pick<HelferAnzeige, 'state' | 'person'>): KraftWahl {
  if (h.person) return 'vorhanden';
  return h.state === 'aktiv' ? 'keine' : 'aufnehmen';
}

/**
 * Das Modul, in das eine neue Kraft am Ziel kommt (LLH-2525, Server `helfer.rs` `bestaetigen`,
 * `platz_der_kraft`): eine Einheit ist ein Platz in Einheiten, ein Fahrzeug ein Platz in
 * Fahrzeugen (dazu die Einheit des Fahrzeugs, wenn es eine hat). Ohne Ziel keins.
 */
export function zielModul(
  ziel: Pick<HelferZiel, 'kind'> | null | undefined,
): 'einheiten' | 'fahrzeuge' | null {
  if (!ziel) return null;
  return ziel.kind === 'vehicle' ? 'fahrzeuge' : 'einheiten';
}

/** Ob zwei Ziele dasselbe meinen. */
export function gleichesZiel(a: HelferZiel | null | undefined, b: HelferZiel | null | undefined) {
  return a != null && b != null && a.kind === b.kind && a.id === b.id;
}

/**
 * Das angemeldete Ortungsgerät eines Ziels außer dem Helfer `ohne` — der Halter, den das Bestätigen
 * verdrängen müsste. Ein Ziel hat höchstens eines (Spec „Ein Ortungsgerät je Ziel“).
 */
export function findTracker(
  liste: readonly HelferAnzeige[],
  ziel: HelferZiel | null | undefined,
  ohne: number,
): HelferAnzeige | undefined {
  return liste.find(
    (h) => h.id !== ohne && h.state === 'aktiv' && h.is_tracker && gleichesZiel(h.target, ziel),
  );
}

/** „Fahrzeug Rotkreuz 1/83-1“ bzw. „Einheit Zug 1“. */
export function zielText(ziel: HelferZiel | null | undefined): string {
  if (!ziel) return 'ohne Ziel';
  return `${ziel.kind === 'vehicle' ? 'Fahrzeug' : 'Einheit'} ${ziel.name}`;
}

/** Auswahlwert eines Ziels: `unit:<id>` bzw. `vehicle:<id>`; leer ohne Ziel. */
export function zielSchluessel(ziel: HelferZiel | null | undefined): string | undefined {
  return ziel ? `${ziel.kind}:${ziel.id}` : undefined;
}

/**
 * Körper für „Alle bestätigen“: jede Person als Kraft mit den Vorgaben des Servers (`admit: {}`),
 * gebunden an das Wunschziel, das die Liste zeigt (409 `target_changed`, LLH-2194). Ortungsgerät
 * nur mit Wunsch, Ortung der Organisation und Ziel; ist das Ziel schon belegt, lehnt der Server
 * mit 409 ab und die Person wartet weiter.
 */
export function alleBestaetigenKoerper(
  h: HelferAnzeige,
  uebersicht: Pick<HelferUebersicht, 'tracking_enabled'>,
): HelferBestaetigungBody {
  return {
    admit: {},
    ...(h.target ? { expected_target: { kind: h.target.kind, id: h.target.id } } : {}),
    is_tracker: h.wants_tracking && uebersicht.tracking_enabled && h.target != null,
  };
}

/**
 * Wen „Alle bestätigen“ schickt: nicht, wer so heißt wie eine Kraft des Einsatzes
 * ({@link namensTreffer}) oder wie ein Wartender davor in derselben Runde (der als Kraft
 * aufgenommen wird). Diese warten weiter und gehen durch den Dialog, sonst stünde dieselbe Person
 * zweimal im Einsatz.
 */
export function teileAlleBestaetigen(
  wartende: readonly HelferAnzeige[],
  kraefte: readonly EinsatzPersonal[],
): { senden: HelferAnzeige[]; namensgleich: HelferAnzeige[] } {
  const senden: HelferAnzeige[] = [];
  const namensgleich: HelferAnzeige[] = [];
  const schonInDerRunde = new Set<string>();
  for (const h of wartende) {
    const name = normalisiere(h.display_name);
    if (namensTreffer(h.display_name, kraefte) || (name && schonInDerRunde.has(name))) {
      namensgleich.push(h);
    } else {
      senden.push(h);
      if (name) schonInDerRunde.add(name);
    }
  }
  return { senden, namensgleich };
}
