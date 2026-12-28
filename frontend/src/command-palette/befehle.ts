import {
  IconAbmelden,
  IconDokument,
  IconDokumente,
  IconGlobus,
  IconHandStopp,
  IconHilfe,
  IconKarte,
  IconListe,
  IconMond,
  IconMonitor,
  IconPerson,
  IconPfeileAuswaerts,
  IconPfeileEinwaerts,
  IconSonne,
  IconUhr,
  IconZahnrad,
  type Icon,
} from '../icons';
import {
  kategorien,
  modulRegistry,
  istModulFreigegeben,
  modulZielRoute,
  type KategorieKey,
  type ModulKey,
} from '../einsatz/modulRegistry';
import { druckansichtVon } from '../components/druck/useDruckNebenwege';
import { darfPlanen, darfVerwaltung } from '../einsatz/schreibrecht';
import { sprungmarken, sprungVoraussetzungGesperrt, sprungZiel } from '../einsatz/sprungmarken';
import {
  bereitstellungsraeumeListePfad,
  dokumentePfad,
  einsaetzePfad,
  einsatzabschnittePfad,
  einsatzEinstellungenPfad,
  einsatzaktePfad,
  einsatzberichtPfad,
  einsatzModulPfad,
  einsatzPfad,
  auftraegePfad,
  etbPfad,
  fahrzeugePfad,
  hilfePfad,
  infotelefonPfad,
  lagekartePfad,
  lagemeldungenPfad,
  mitArbeitsmodus,
  meldungenPfad,
  nachforderungenPfad,
  personenPfad,
  planungenPfad,
  kartePfad,
  schaedenPfad,
  lagebesprechungPfad,
  tierePfad,
  unfallhilfsstellenListePfad,
} from '../routing/deeplinks';
import { GRUPPE_MERKBAR, sprungZu } from './typen';
import { ordneNachNutzung } from './schnellaktionZaehler';
import type { Befehl, BefehlKontext, Oeffnung, SchnellDialog, TastaturAktionId } from './typen';
import type { ThemeModus } from '../theme/ThemeModeProvider';
import type { Dichte } from '../theme/tokens';
import { HELLIGKEIT_OPTIONEN } from '../theme/darstellungOptionen';
import type { Koordinatenformat, Zeitdarstellung } from '../api/types';
import { isUebung } from '../einsatz/einsatzart';

/** Kontext einer Moduloption: der volle Kategoriename. */
function kategorieKontext(key: KategorieKey): string | undefined {
  return kategorien.find((k) => k.key === key)?.label;
}

/** Suchparameter, über den die Zielseite einer Schnellaktion den Auftrag liest. */
/**
 * Der Auftrag, den die Zielseite liest: `neu` (Erfassung), `zeichnen` (Zeichenmodus der Lagekarte),
 * `ansicht` (eine Ansicht des Moduls, y3zh5ymv D4).
 */
export type SchnellaktionParameter = 'neu' | 'zeichnen' | 'ansicht';

/**
 * Die Ziele stehen als **Builder** aus `routing/deeplinks.ts` in der Tabelle, nicht als
 * Routenstück: Unfallhilfsstellen und Bereitstellungsräume liegen unter `…/liste`, der bare
 * Modulpfad zeigt jeweils auf eine Seite, die `?neu=1` nicht liest.
 *
 * GEFAHREN ÜBER DIE LAGEKARTE (LFH-825): die Gefahrenmatrix hat keine Erfassungsmaske — ein
 * Gefahrengebiet entsteht durch Zeichnen auf der Lagekarte. „Gefahrengebiet zeichnen“ hat deshalb
 * den Träger `lagekarte` und den Parameter `zeichnen` (`?zeichnen=gefahrengebiet`), keinen
 * `?neu=1`-Leser auf der Matrix. So bleibt die Regel „Ziel unter dem Modulpfad des Trägers“
 * unverändert, und die Zeile hängt an der Freigabe der Karte, auf der gezeichnet wird.
 *
 * DIE REIHENFOLGE DER TABELLE IST DIE FESTE FOLGE, der Rückfall der gemessenen Ordnung
 * (Spec `sprungpalette`, „Schnellaktionen nach Nutzung geordnet“, y3zh5ymv D5): ohne gezählte
 * Ausführungen und bei Gleichstand gilt sie. Bewusst nicht die Registry-Reihenfolge (die ist die
 * Navigations-Rangfolge); sonst sortierte eine Umsortierung der Navigation still die Palette um.
 * Der `toEqual`-Pin in `befehle.test.ts` ist Absicht.
 *
 * Exportiert für `schnellaktionen.guard.test.ts` (Trägermodul, Ziel, Deckung gegen die Seiten,
 * die den Parameter des Eintrags lesen). Die Tabelle bleibt hier statt in der `modulRegistry`, die frei von
 * Router-/Deeplink-Bezügen ist.
 */
export const SCHNELLAKTIONEN: {
  modulKey: ModulKey;
  /**
   * Der Suchparameter, den die Zielseite liest: `neu` (Erfassung, `?neu=1`) oder `zeichnen`
   * (Zeichenmodus der Lagekarte, LFH-825). Der Guard prüft Ziel und Deckung je Parameter.
   */
  parameter: SchnellaktionParameter;
  /**
   * Befehls-Id `aktion:<kennung>`; ohne Kennung `aktion:<modulKey>`. Die Bestandszeilen tragen
   * keine, damit gemerkte Ids gültig bleiben (das Gedächtnis merkt Schnellaktionen über die Id).
   */
  kennung?: string;
  pfad: (einsatzId: number) => string;
  /** Objekt + Verb (LFH-1055); die frühere Beschriftung steht als letztes Schlagwort. */
  label: string;
  schlagworte: string[];
  /**
   * Abweichendes Recht der Zeile. Ohne Angabe braucht sie das Schreibrecht im Modul `rechtIn`
   * (sonst `modulKey`, LLH-2282). `zugriff` (LFH-1170) fragt statt des Moduls das Recht, den
   * Zugriff eines laufenden Einsatzes zu verwalten (`darfZugriffVerwalten`). `erfassen`
   * (LLH-2006) ist weiter: wer im Modul erfassen oder am Spiegel beantragen darf
   * (`darfErfassungBeantragen`); nur für ETB und Meldung, die das Erfassungs-Gate des Servers
   * trägt.
   */
  recht?: 'zugriff' | 'erfassen';
  /**
   * Das Modul, dessen Recht die Zeile braucht, wenn es nicht das Trägermodul ist: „Lagemeldung
   * erfassen“ schreibt eine Meldung (LLH-1031), also zählt das Schreibrecht in den Meldungen.
   */
  rechtIn?: ModulKey;
  /**
   * Ein weiteres Modul, dessen Freigabe die Zeile braucht (y3zh5ymv D4): „Lagemeldung erfassen“
   * schreibt eine Meldung, die Seite Lagemeldungen zeigt ohne die Meldungen nur „Nur Ansicht“.
   */
  braucht?: ModulKey;
}[] = [
  {
    modulKey: 'personen',
    parameter: 'neu',
    pfad: (id) => personenPfad(id, { neu: true }),
    label: 'Person erfassen',
    schlagworte: ['registrieren', 'vermisst', 'betroffen', 'patient', 'Neue Person erfassen'],
  },
  {
    modulKey: 'etb',
    parameter: 'neu',
    pfad: (id) => etbPfad(id, { neu: true }),
    label: 'ETB-Eintrag schreiben',
    schlagworte: ['tagebuch', 'eintrag', 'Neuer ETB-Eintrag'],
    recht: 'erfassen',
  },
  // Neu in y3zh5ymv (D4), mit `kennung`. Leser: `pages/MeldungenPage.tsx`,
  // `pages/LagemeldungenPage.tsx`, `pages/AuftraegePage.tsx`, `pages/NachforderungenPage.tsx`,
  // `pages/FahrzeugePage.tsx` (`ansicht`).
  {
    modulKey: 'meldungen',
    parameter: 'neu',
    kennung: 'meldung-erfassen',
    pfad: (id) => meldungenPfad(id, { neu: true }),
    label: 'Meldung erfassen',
    schlagworte: ['meldung', 'eingang', 'Neue Meldung'],
    recht: 'erfassen',
  },
  {
    modulKey: 'lagemeldungen',
    parameter: 'neu',
    kennung: 'lagemeldung-erfassen',
    pfad: (id) => lagemeldungenPfad(id, { neu: true }),
    label: 'Lagemeldung erfassen',
    schlagworte: ['lage', 'lagerelevant', 'Neue Lagemeldung'],
    rechtIn: 'meldungen',
    braucht: 'meldungen',
  },
  {
    modulKey: 'auftraege',
    parameter: 'neu',
    kennung: 'auftrag-erteilen',
    pfad: (id) => auftraegePfad(id, { neu: true }),
    label: 'Auftrag erteilen',
    schlagworte: ['auftrag', 'befehl', 'anweisung', 'Neuer Auftrag'],
  },
  {
    modulKey: 'nachforderungen',
    parameter: 'neu',
    kennung: 'nachforderung-stellen',
    pfad: (id) => nachforderungenPfad(id, { neu: true }),
    label: 'Nachforderung stellen',
    schlagworte: ['nachforderung', 'anforderung', 'nachfordern', 'Neue Nachforderung'],
  },
  {
    // Ein Sprung ins FMS-Tableau, keine Erfassung: der Status wird dort je Fahrzeug gesetzt. Die
    // Ansicht „FMS-Tableau“ steht daneben in „Ansichten“; diese Zeile folgt Objekt + Verb und zählt
    // in der Ordnung nach Nutzung mit (y3zh5ymv D4).
    modulKey: 'fahrzeuge',
    parameter: 'ansicht',
    kennung: 'fahrzeugstatus',
    pfad: (id) => fahrzeugePfad(id, { ansicht: 'tableau' }),
    label: 'Fahrzeugstatus setzen',
    schlagworte: ['fms', 'status', 'fahrzeug', 'tableau'],
  },
  {
    modulKey: 'unfallhilfsstellen',
    parameter: 'neu',
    pfad: (id) => unfallhilfsstellenListePfad(id, { neu: true }),
    label: 'Unfallhilfsstelle anlegen',
    schlagworte: ['uhs', 'behandlungsplatz', 'patientenablage', 'Neue Unfallhilfsstelle'],
  },
  {
    modulKey: 'schaeden',
    parameter: 'neu',
    pfad: (id) => schaedenPfad(id, { neu: true }),
    label: 'Schaden erfassen',
    schlagworte: ['schaden', 'objekt', 'Neuen Schaden erfassen'],
  },
  {
    // Eine Lagebesprechung fällt seltener an als Person, ETB-Eintrag, UHS oder Schaden. Leser: `pages/LagebesprechungPage.tsx`. Träger seit LLH-1111 das eigene Modul; `kennung`
    // hält die Bestands-Id `aktion:stab`, damit „Zuletzt ausgeführt“ die Zeile behält.
    modulKey: 'lagebesprechung',
    kennung: 'stab',
    parameter: 'neu',
    pfad: (id) => lagebesprechungPfad(id, { neu: true }),
    label: 'Lagebesprechung abschließen',
    schlagworte: ['lagebesprechung', 'entschluss', 'stab', 'führungsvorgang'],
  },
  {
    // Leser: `pages/DokumentePage.tsx`.
    modulKey: 'dokumente',
    parameter: 'neu',
    pfad: (id) => dokumentePfad(id, { neu: true }),
    label: 'Dokument ablegen',
    schlagworte: ['datei', 'hochladen', 'foto', 'lageplan', 'formular'],
  },
  // LFH-506, untereinander nach Erfassungshäufigkeit. Leser: `pages/TierePage.tsx`,
  // `pages/bereitstellungsraum/BereitstellungsraeumePage.tsx` (Listenroute, nicht der bare
  // Modulpfad), `pages/EinsatzabschnittePage.tsx`.
  {
    modulKey: 'tiere',
    parameter: 'neu',
    pfad: (id) => tierePfad(id, { neu: true }),
    label: 'Tier erfassen',
    schlagworte: ['tier', 'hund', 'katze', 'haustier', 'nutztier', 'Neues Tier erfassen'],
  },
  {
    modulKey: 'bereitstellungsraeume',
    parameter: 'neu',
    pfad: (id) => bereitstellungsraeumeListePfad(id, { neu: true }),
    label: 'Bereitstellungsraum anlegen',
    schlagworte: [
      'br',
      'bereitstellung',
      'sammelraum',
      'kräfte',
      'Neuen Bereitstellungsraum anlegen',
    ],
  },
  {
    modulKey: 'einsatzabschnitte',
    parameter: 'neu',
    pfad: (id) => einsatzabschnittePfad(id, { neu: true }),
    label: 'Einsatzabschnitt anlegen',
    schlagworte: [
      'abschnitt',
      'unterabschnitt',
      'gliederung',
      'ea',
      'Neuen Einsatzabschnitt anlegen',
    ],
  },
  {
    // LFH-825. Leser: `pages/LagekartePage.tsx` (`searchParams.get('zeichnen')`).
    modulKey: 'lagekarte',
    parameter: 'zeichnen',
    kennung: 'lagekarte-gefahrengebiet',
    pfad: (id) => lagekartePfad(id, { zeichnen: { typ: 'gefahrengebiet' } }),
    label: 'Gefahrengebiet zeichnen',
    schlagworte: ['gefahr', 'gefahrenbereich', 'gefahrenzone', 'zone', 'skizze', 'lagekarte'],
  },
  {
    // LFH-1170: Mitglieder aufnehmen ist einer der ersten Schritte eines Einsatzes,
    // die Sektion „Zugriff“ liegt aber in den Einstellungen. Leser:
    // `pages/EinsatzEinstellungenPage.tsx` (der Guard ordnet über den Dateinamen zu), weitergereicht
    // an die Sektion.
    modulKey: 'einsatz-einstellungen',
    parameter: 'neu',
    kennung: 'mitglied-aufnehmen',
    pfad: (id) => einsatzEinstellungenPfad(id, 'zugriff', { neu: true }),
    label: 'Mitglied aufnehmen',
    // Nicht „Person aufnehmen“, auch nicht als Schlagwort: so heißt im Lage-Überblick die
    // Erfassung von Betroffenen (dort führt die Palette „Person erfassen“).
    schlagworte: ['zugriff', 'hinzufügen', 'rolle', 'benutzer', 'einsatzkraft'],
    recht: 'zugriff',
  },
  {
    // LLH-1127: ein Bürgeranruf geht ein, die Erfassung soll in einem Griff offen sein.
    // Träger ist das eigene Modul Informationstelefon (i6k6mzed, design.md D3). Leser:
    // `pages/InfotelefonPage.tsx`.
    modulKey: 'infotelefon',
    parameter: 'neu',
    kennung: 'infotelefon-anruf',
    pfad: (id) => infotelefonPfad(id, { neu: true }),
    label: 'Anruf erfassen',
    schlagworte: ['anruf', 'bürgertelefon', 'hotline', 'infotelefon', 'informationstelefon'],
  },
];

/** Darf die Schnellaktion `a` mit den Rechten aus `k` erscheinen (LLH-2282)? Jede Zeile fragt das
 *  Recht ihres eigenen Moduls; die Freigabe (Leseachse) prüft der Aufrufer. */
function schnellaktionErlaubt(
  a: (typeof SCHNELLAKTIONEN)[number],
  k: Pick<BefehlKontext, 'darfSchreibenIn' | 'darfErfassenIn' | 'darfZugriffVerwalten'>,
): boolean {
  if (a.recht === 'zugriff') return k.darfZugriffVerwalten ?? false;
  const modul = a.rechtIn ?? a.modulKey;
  if (k.darfSchreibenIn?.(modul)) return true;
  return a.recht === 'erfassen' && (k.darfErfassenIn?.(modul) ?? false);
}

/** Befehls-Id einer Schnellaktion: `aktion:<kennung>`, ohne Kennung `aktion:<modulKey>`. */
export function schnellaktionId(a: { kennung?: string; modulKey: string }): string {
  return `aktion:${a.kennung ?? a.modulKey}`;
}

/**
 * Schnellaktionen, die NICHT springen, sondern einen Dialog über der aktuellen Seite öffnen
 * (LLH-2312, Entwurf `docs/superpowers/specs/2026-12-15-dcz6t7i2-erinnerungen-ueberall-design.md`).
 * Eigene Tabelle, weil der Guard `schnellaktionen.guard.test.ts` je Sprungzeile einen Leser ihres
 * Parameters auf der Zielseite verlangt; eine Dialogzeile hat keine Zielseite. Ihren Hörer prüft
 * `befehle.test.ts`. Sie stehen mit den Sprungzeilen in EINER Gruppe und EINER Ordnung nach
 * Nutzung, die feste Folge setzt sie hinter die Tabelle.
 */
export const DIALOG_SCHNELLAKTIONEN: {
  modulKey: ModulKey;
  dialog: SchnellDialog;
  kennung: string;
  label: string;
  schlagworte: string[];
  /** Die Marke des Tastenkürzels, das denselben Dialog öffnet. */
  kuerzel: (apple: boolean) => string;
}[] = [
  {
    modulKey: 'erinnerungen',
    dialog: 'erinnerung-anlegen',
    kennung: 'erinnerung-anlegen',
    label: 'Erinnerung anlegen',
    schlagworte: ['wecker', 'frist', 'termin', 'wiedervorlage', 'erinnerung'],
    kuerzel: (apple) => (apple ? '⌘ ⇧ E' : 'Strg + Shift + E'),
  },
];

/** Alle Befehls-Ids der Schnellaktionen; die Zählung (`schnellaktionZaehler.ts`) räumt gegen sie auf. */
export const SCHNELLAKTION_IDS: readonly string[] = [
  ...SCHNELLAKTIONEN.map(schnellaktionId),
  ...DIALOG_SCHNELLAKTIONEN.map(schnellaktionId),
];

const THEME_BEFEHLE: { id: string; label: string; modus: ThemeModus; icon: Icon }[] = [
  { id: 'theme:system', label: 'Licht: Gerät', modus: 'system', icon: IconMonitor },
  { id: 'theme:light', label: 'Licht: Tag', modus: 'light', icon: IconSonne },
  { id: 'theme:dark', label: 'Licht: Dämmerung', modus: 'dark', icon: IconMond },
];

/** Die Hand (Bediendichte) über die Palette, die schnelle Abkürzung neben der Leiste „Hand“ im
 *  Benutzermenü (Gruppe „Umstände“, LLH-1642, Wörter LLH-2688). Kein Ersatz: ein `Befehl` trägt kein Zustandsfeld, die Palette zeigt die
 *  aktive Stufe nicht an. */
const DICHTE_BEFEHLE: { id: string; label: string; stufe: Dichte; icon: Icon }[] = [
  { id: 'dichte:kompakt', label: 'Hand: Maus', stufe: 'kompakt', icon: IconPfeileEinwaerts },
  {
    id: 'dichte:komfortabel',
    label: 'Hand: Finger',
    stufe: 'komfortabel',
    icon: IconPfeileAuswaerts,
  },
  { id: 'dichte:handschuh', label: 'Hand: Handschuh', stufe: 'handschuh', icon: IconHandStopp },
];

const KOORD_BEFEHLE: { format: Koordinatenformat; label: string }[] = [
  { format: 'wgs84', label: 'WGS84 (Dezimalgrad)' },
  { format: 'dms', label: 'Grad/Minuten/Sekunden' },
  { format: 'utm', label: 'UTM' },
  { format: 'mgrs', label: 'MGRS / UTMREF' },
  { format: 'gk', label: 'Gauß-Krüger' },
];

/** Zeitdarstellung dieses Geräts (LLH-1053), dieselbe Wahl wie im Profil. */
const ZEIT_BEFEHLE: { id: string; art: Zeitdarstellung | null; label: string }[] = [
  { id: 'zeit:taktisch', art: 'taktisch', label: 'Zeitdarstellung: Taktisch' },
  { id: 'zeit:datum_uhrzeit', art: 'datum_uhrzeit', label: 'Zeitdarstellung: Datum und Uhrzeit' },
  { id: 'zeit:vorgabe', art: null, label: 'Zeitdarstellung: Vorgabe des Einsatzes' },
];

interface TastaturEreignis {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  defaultPrevented: boolean;
  repeat: boolean;
  isComposing?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

interface TastaturAktionDefinition {
  label: string;
  schlagworte: string[];
  /** Sichtbares Kürzel je Plattform — `null`, wo es keinen Tastenweg gibt. */
  kuerzel: (mac: boolean) => string | null;
}

/**
 * EIN exhaustives Verzeichnis je Aktion: eine neue `TastaturAktionId` ohne Eintrag bricht den
 * Typcheck (TS2741), statt still nie in der Palette zu erscheinen. Das Kürzel liegt am selben
 * Eintrag, damit keine ungebundene Aktion das Kürzel einer anderen trägt.
 */
export const TASTATUR_AKTIONEN: Record<TastaturAktionId, TastaturAktionDefinition> = {
  speichern: {
    label: 'Speichern',
    schlagworte: ['sichern', 'formular', 'submit'],
    kuerzel: (mac) => (mac ? '⌘ S / ⌘ ↵' : 'Strg + S / Strg + ↵'),
  },
  verwerfen: {
    label: 'Verwerfen',
    schlagworte: ['abbrechen', 'schließen', 'escape'],
    kuerzel: () => 'Esc',
  },
  'filter-zuruecksetzen': {
    label: 'Filter zurücksetzen',
    schlagworte: ['suche', 'leeren', 'reset'],
    kuerzel: (mac) => (mac ? '⌘ ⌫' : 'Strg + Rücktaste'),
  },
  'neue-zeile': {
    label: 'Neue Zeile',
    schlagworte: ['anlegen', 'erfassen', 'neu', 'hinzufügen'],
    kuerzel: () => null,
  },
  spalten: {
    label: 'Spalten',
    schlagworte: ['spalten', 'ausblenden', 'einblenden', 'tabelle', 'ansicht'],
    kuerzel: () => null,
  },
  /**
   * Öffnet das Statusmenü der FOKUSZEILE (LFH-507): die Ebene hängt am Primitiv `StatusWahl`, ihre
   * Wurzel ist die umgebende Zeile. Kein Kürzel, gewählt wird im Menü.
   */
  'status-setzen': {
    label: 'Status setzen',
    schlagworte: ['status', 'wechseln', 'ändern', 'fms', 'zustand'],
    kuerzel: () => null,
  },
};

/**
 * Die Reihenfolge der Gruppe „Aktionen“; getrennt, weil ein Record keine vertragliche Ordnung
 * hat. Dass sie jede Id genau einmal führt, prüft `befehle.test.ts`. Die drei Aktionen mit
 * Tastenweg bleiben vorn.
 */
export const TASTATUR_AKTION_REIHENFOLGE: readonly TastaturAktionId[] = [
  'speichern',
  'verwerfen',
  'filter-zuruecksetzen',
  'neue-zeile',
  'spalten',
  'status-setzen',
];

/** Reine Auflösung der globalen Mutationskürzel. Bereits behandelte und wiederholte
 * Ereignisse haben bewusst keinen Besitzer mehr. */
export function tastaturAktionFuerEreignis(e: TastaturEreignis): TastaturAktionId | null {
  if (e.defaultPrevented || e.repeat || e.isComposing || e.shiftKey || e.altKey) return null;
  const mitPrimaerModifikator = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape' && !mitPrimaerModifikator) return 'verwerfen';
  if (!mitPrimaerModifikator) return null;
  if (e.key.toLowerCase() === 's' || e.key === 'Enter') return 'speichern';
  if (e.key === 'Backspace') return 'filter-zuruecksetzen';
  return null;
}

/**
 * Sichtbarer Gegenpart zur Ereignisauflösung; der User-Agent ist ein Parameter, damit beide
 * Plattformzweige ohne globale Browserwerte testbar sind. `null` heißt „kein Tastenweg“.
 */
export function kuerzelFuerTastaturAktion(id: TastaturAktionId, userAgent: string): string | null {
  return TASTATUR_AKTIONEN[id].kuerzel(istApplePlattform(userAgent));
}

/**
 * EINE Plattformweiche für alle sichtbaren Kürzel (auch „⌘ ↵ / Strg + ↵ anderes Fenster“), damit ein
 * iPad mit Tastatur nicht einmal ⌘ und einmal Strg angezeigt bekommt.
 */
export function istApplePlattform(userAgent: string): boolean {
  return /Mac|iPhone|iPad|iPod/.test(userAgent);
}

export function baueBefehle(k: BefehlKontext): Befehl[] {
  const befehle: Befehl[] = [];

  // 1. Aktionen — die kontextabhängigen Tastatur-Aktionen der gerade aktiven Maske
  for (const id of TASTATUR_AKTION_REIHENFOLGE) {
    const ausfuehren = k.tastaturAktionen?.[id];
    if (!ausfuehren) continue;
    const definition = TASTATUR_AKTIONEN[id];
    const kuerzel = kuerzelFuerTastaturAktion(id, k.userAgent ?? '');
    befehle.push({
      id: `tastatur:${id}`,
      gruppe: 'aktionen',
      label: definition.label,
      schlagworte: definition.schlagworte,
      // Der Schlüssel FEHLT bei Aktionen ohne Tastenweg, statt auf `undefined` zu stehen:
      // `Befehl.kuerzel` ist optional, und die Palette rendert die Marke am truthy-Zweig.
      ...(kuerzel ? { kuerzel } : {}),
      ausfuehren,
    });
  }

  // 2. bis 4. gelten nur im Einsatz-Kontext.
  if (k.einsatzId != null) {
    // 2. Zuletzt besucht. Freigabe über `istModulFreigegeben` wie in der Modul-Schleife und im
    //    Navigationsrahmen: ein entzogenes Modul verschwindet aus der Abkürzung.
    //    Eigenes id-Präfix: derselbe Eintrag steht auch unter „Module“, gleiche `id` machten
    //    `aria-activedescendant` mehrdeutig.
    //    Das aktuelle Modul fällt heraus: ein Sprung auf die eigene Seite kostet einen der Plätze.
    for (const key of k.zuletztModulKeys ?? []) {
      if (key === k.aktuellerModulKey) continue;
      const m = modulRegistry.find((x) => x.key === key);
      if (!m || !istModulFreigegeben(m, k.freigaben)) continue;
      const ziel = einsatzModulPfad(k.einsatzId, modulZielRoute(m));
      befehle.push({
        id: `zuletzt:${m.key}`,
        gruppe: 'zuletzt',
        label: m.label,
        kontext: kategorieKontext(m.kategorie),
        nebenzeile: m.beschreibung,
        icon: m.icon,
        ...sprungZu(ziel, k.navigate, () => k.merkeModulBesuch?.(m.key)),
      });
    }

    // 3. Module
    for (const m of modulRegistry) {
      if (!istModulFreigegeben(m, k.freigaben)) continue;
      const ziel = einsatzModulPfad(k.einsatzId, modulZielRoute(m));
      befehle.push({
        id: `modul:${m.key}`,
        gruppe: 'module',
        label: m.label,
        kontext: kategorieKontext(m.kategorie),
        nebenzeile: m.beschreibung,
        icon: m.icon,
        // Synonyme der Registry (y3zh5ymv D2) und die Beschreibung; sichtbar ist nur die Beschreibung.
        schlagworte: [...(m.schlagworte ?? []), ...(m.beschreibung ? [m.beschreibung] : [])],
        ...sprungZu(ziel, k.navigate, () => k.merkeModulBesuch?.(m.key)),
      });
    }

    // 3a. Einsatzbericht (LFH-726): Unterroute der Einsatzdaten, kein Modul und keine
    //     Schnellaktion (er legt nichts an). Für jedes Mitglied, auch Beobachter: welche Teile es
    //     lesen darf, prüft der Bericht je Quelle selbst — anhand der Modulfreigaben. Solange die
    //     noch laden, steht er nicht da: die Gruppe „Module“ bleibt dann leer (LFH-669), und die
    //     Druckseite wartete ohnehin auf dieselben Freigaben.
    if (k.freigaben) {
      befehle.push({
        id: 'sprung:einsatzbericht',
        gruppe: 'module',
        label: druckansichtVon('Einsatzbericht'),
        kontext: kategorieKontext('fuehrung'),
        icon: IconDokument,
        schlagworte: ['einsatzbericht', 'abschlussbericht', 'nachbereitung', 'pdf', 'drucken'],
        ...sprungZu(einsatzberichtPfad(k.einsatzId), k.navigate),
      });
      // LLH-1835: die ganze Akte; die Rechte prüft die Seite wie beim Bericht.
      befehle.push({
        id: 'sprung:einsatzakte',
        gruppe: 'module',
        label: druckansichtVon('Einsatzakte'),
        kontext: kategorieKontext('fuehrung'),
        icon: IconDokument,
        schlagworte: ['einsatzakte', 'akte', 'übergabe', 'archiv', 'zip', 'pdf', 'drucken'],
        ...sprungZu(einsatzaktePfad(k.einsatzId), k.navigate),
      });
    }

    // 3b. Ansichten (LLH-1127): die Sprungmarken des Modulmenüs, dieselbe Tabelle. Angeboten nur,
    //     wenn das Zielmodul und das Modul aus `braucht` frei sind (LESEACHSE wie in 2. und 3.);
    //     eine gesperrte Marke steht im
    //     Menü mit Schloss, hier gar nicht. Nicht im Modul-Gedächtnis: eine Marke ist kein Modul.
    for (const marke of sprungmarken) {
      const ziel = sprungZiel(marke);
      if (!ziel || !istModulFreigegeben(ziel, k.freigaben)) continue;
      if (sprungVoraussetzungGesperrt(marke, k.freigaben)) continue;
      befehle.push({
        id: `ansicht:${marke.key}`,
        gruppe: 'ansichten',
        label: marke.label,
        kontext: ziel.label,
        icon: ziel.icon,
        schlagworte: [...marke.schlagworte, marke.hinweis],
        ...sprungZu(marke.pfad(k.einsatzId), k.navigate),
      });
    }

    // 3c. Arbeitsmodus (LLH-2305): je Modul mit Registry-Merkmal eine Zeile, angeboten bei
    //     Leserecht (eine Ansicht, kein Schreibweg); Strg/⌘+↵ legt sie ins andere Fenster.
    for (const modul of modulRegistry) {
      if (!modul.arbeitsmodus || !istModulFreigegeben(modul, k.freigaben)) continue;
      befehle.push({
        id: `ansicht:arbeitsmodus:${modul.key}`,
        gruppe: 'ansichten',
        label: `${modul.label} im Arbeitsmodus`,
        kontext: modul.label,
        icon: IconPfeileAuswaerts,
        schlagworte: ['arbeitsmodus', 'zen', 'vollbild', 'konzentriert', 'ohne rahmen'],
        ...sprungZu(mitArbeitsmodus(einsatzModulPfad(k.einsatzId, modul.route)), k.navigate),
      });
    }

    // 4. Schnellaktionen, jede mit dem Recht ihres Moduls (LLH-2282): Schreibrecht, Zeilen mit
    //    `recht: 'erfassen'` schon mit Erfassungsrecht (Antrag am Spiegel, LLH-2006), Zeilen mit
    //    `recht: 'zugriff'` mit dem Recht, den Zugriff zu verwalten. Wer schreiben darf, darf auch
    //    erfassen. Modulfilter ist die LESEACHSE `istModulFreigegeben` wie in 2. und 3., sonst
    //    zeigte eine Schnellaktion auf ein unfertiges Modul.
    // Nach Nutzung geordnet, bei Gleichstand die feste Folge der Tabelle (y3zh5ymv D5). Die
    // Folge gilt in der Startansicht und als Gleichstandsachse der Suche (Eingabeindex).
    const geordnet = ordneNachNutzung<
      (typeof SCHNELLAKTIONEN)[number] | (typeof DIALOG_SCHNELLAKTIONEN)[number]
    >(
      [...SCHNELLAKTIONEN, ...DIALOG_SCHNELLAKTIONEN],
      schnellaktionId,
      k.schnellaktionZaehlung ?? {},
    );
    for (const a of geordnet) {
      if ('dialog' in a) {
        // Dialogzeile (LLH-2312): Schreibrecht im Modul und dessen Freigabe, dazu ein Öffner.
        const oeffne = k.oeffneDialog;
        const m = modulRegistry.find((x) => x.key === a.modulKey);
        if (!oeffne || !k.darfSchreibenIn?.(a.modulKey)) continue;
        if (!m || !istModulFreigegeben(m, k.freigaben)) continue;
        const id = schnellaktionId(a);
        befehle.push({
          id,
          gruppe: 'schnellaktionen',
          label: a.label,
          kontext: m.label,
          icon: m.icon,
          schlagworte: a.schlagworte,
          kuerzel: a.kuerzel(istApplePlattform(k.userAgent ?? '')),
          ausfuehren: () => {
            k.zaehleSchnellaktion?.(id);
            oeffne(a.dialog);
          },
        });
        continue;
      }
      if (!schnellaktionErlaubt(a, k)) continue;
      const m = modulRegistry.find((x) => x.key === a.modulKey);
      if (!m || !istModulFreigegeben(m, k.freigaben)) continue;
      if (a.braucht) {
        const zusatz = modulRegistry.find((x) => x.key === a.braucht);
        if (!zusatz || !istModulFreigegeben(zusatz, k.freigaben)) continue;
      }
      const ziel = a.pfad(k.einsatzId);
      const id = schnellaktionId(a);
      befehle.push({
        id,
        gruppe: 'schnellaktionen',
        label: a.label,
        // Das Icon und der Name des Trägermoduls: die Zeile sagt ohne Lesen, WO sie landet.
        kontext: m.label,
        icon: m.icon,
        schlagworte: a.schlagworte,
        // Gemerkt wird das MODUL der Aktion (LFH-436): ein Griff, ein Modul. Gezählt wird die
        // Aktion selbst; die Kopie in „Zuletzt ausgeführt“ ruft dieses `ausfuehren` mit.
        ...sprungZu(ziel, k.navigate, () => {
          k.merkeModulBesuch?.(a.modulKey);
          k.zaehleSchnellaktion?.(id);
        }),
      });
    }
  }

  // 5. Einsatz-Wechsel — aktive Einsätze (global). Das Modul der Seite, auf der die Palette offen
  //    ist, reist als Hinweis mit (LLH-1821, Change `frgky8qr-einsatzwechsel-modul`, D1); ob es im
  //    Ziel frei ist, entscheidet dessen Index-Route. Im Ziel steht es, damit Strg+↵ es mitnimmt.
  for (const e of k.einsaetze) {
    if (e.status !== 'aktiv') continue;
    befehle.push({
      id: `einsatz:${e.id}`,
      gruppe: 'einsaetze',
      label: e.bezeichnung,
      icon: IconListe,
      // Eine Übung trägt die Marke und ist über „Übung“ zu finden (LLH-1725).
      ...(isUebung(e) ? { uebung: true as const } : {}),
      schlagworte: [...(e.stichwort ? [e.stichwort] : []), ...(isUebung(e) ? ['Übung'] : [])],
      ...sprungZu(einsatzPfad(e.id, { modul: k.aktuellerModulKey }), k.navigate),
    });
  }

  // 6. Schnelleinstellungen — global
  for (const t of THEME_BEFEHLE) {
    befehle.push({
      id: t.id,
      gruppe: 'einstellungen',
      label: t.label,
      icon: t.icon,
      // Die alten Wörter finden weiter (LLH-2688): „Darstellung“, „hell“, „dunkel“, „System“.
      schlagworte: ['theme', 'darstellung', 'hell', 'dunkel', 'system', 'licht'],
      ausfuehren: () => k.setThemeModus(t.modus),
    });
  }
  for (const d of DICHTE_BEFEHLE) {
    befehle.push({
      id: d.id,
      gruppe: 'einstellungen',
      label: d.label,
      icon: d.icon,
      schlagworte: [
        'dichte',
        'bediendichte',
        'kompakt',
        'komfortabel',
        'treffflaeche',
        'handschuh',
        'tablet',
        'bedienung',
      ],
      ausfuehren: () => k.setDichte(d.stufe),
    });
  }
  // Helligkeit (LFH-397): aus derselben Stufenliste wie das Benutzermenü, keine Handkopie.
  for (const h of HELLIGKEIT_OPTIONEN) {
    befehle.push({
      id: `helligkeit:${h.wert}`,
      gruppe: 'einstellungen',
      label: `Helligkeit: ${h.titel}`,
      icon: h.Icon,
      schlagworte: ['helligkeit', 'dimmen', 'abdunkeln', 'nacht', 'bildschirm'],
      ausfuehren: () => k.setHelligkeit(h.wert),
    });
  }
  for (const c of KOORD_BEFEHLE) {
    befehle.push({
      id: `koord:${c.format}`,
      gruppe: 'einstellungen',
      label: `Koordinaten: ${c.label}`,
      icon: IconGlobus,
      schlagworte: ['koordinaten', 'format', c.format],
      ausfuehren: () => k.setKoordinaten(c.format),
    });
  }
  for (const z of ZEIT_BEFEHLE) {
    befehle.push({
      id: z.id,
      gruppe: 'einstellungen',
      label: z.label,
      icon: IconUhr,
      schlagworte: ['zeit', 'uhrzeit', 'dtg', 'taktisch', 'datum', 'format'],
      ausfuehren: () => k.setZeitdarstellung(z.art),
    });
  }

  // 7. Navigation — global
  befehle.push({
    id: 'nav:einsaetze',
    gruppe: 'navigation',
    label: 'Alle Einsätze',
    icon: IconListe,
    ...sprungZu(einsaetzePfad(), k.navigate),
  });
  befehle.push({
    id: 'nav:profil',
    gruppe: 'navigation',
    label: 'Profil',
    icon: IconPerson,
    ...sprungZu('/profil', k.navigate),
  });
  // Die Anwenderhilfe (Spec `sprungpalette`, „Die Hilfe steht in der Palette“): für jeden, auch
  // ohne Einsatz. Das Icon ist das des Benutzermenüs.
  befehle.push({
    id: 'nav:hilfe',
    gruppe: 'navigation',
    label: 'Hilfe',
    icon: IconDokumente,
    schlagworte: ['Anleitung', 'Dokumentation', 'Handbuch'],
    ...sprungZu(hilfePfad(), k.navigate),
  });
  // Hilfe neben der Arbeit (LLH-1824): Aktionen, keine Navigation, deshalb ohne `ziel`.
  if (k.oeffneHilfe) {
    const oeffneHilfe = k.oeffneHilfe;
    befehle.push({
      id: 'hilfe:seite',
      gruppe: 'navigation',
      label: 'Hilfe zu dieser Seite',
      icon: IconHilfe,
      schlagworte: ['Hilfe', 'Anleitung', 'Doku', 'Kapitel', 'F1', '?'],
      ausfuehren: () => oeffneHilfe('seite'),
    });
    if (!k.istBeruehrung)
      befehle.push({
        id: 'hilfe:kuerzel',
        gruppe: 'navigation',
        label: 'Tastenkürzel',
        icon: IconHilfe,
        schlagworte: ['Tasten', 'Kürzel', 'Shortcuts', 'Tastatur'],
        ausfuehren: () => oeffneHilfe('kuerzel'),
      });
  }
  // Rundgang für Erstnutzer (LLH-1990): startet den Teil der aktuellen Seite.
  if (k.starteRundgang) {
    const starteRundgang = k.starteRundgang;
    befehle.push({
      id: 'hilfe:rundgang',
      gruppe: 'navigation',
      label: 'Rundgang',
      icon: IconHilfe,
      schlagworte: ['Einführung', 'Tour', 'Erste Schritte'],
      ausfuehren: () => starteRundgang(),
    });
  }
  // Verwaltungsbereich und Stammdaten hängen am AdminLayout-Gate `darfVerwaltung`, wie Topbar und
  // Route.
  if (darfVerwaltung(k.benutzer)) {
    befehle.push({
      id: 'nav:stammdaten',
      gruppe: 'navigation',
      label: 'Stammdaten',
      icon: IconListe,
      ...sprungZu('/stammdaten', k.navigate),
    });
    befehle.push({
      id: 'nav:admin',
      gruppe: 'navigation',
      label: 'Administration',
      icon: IconZahnrad,
      ...sprungZu('/admin', k.navigate),
    });
  }
  // Karte ohne Einsatz (LLH-2574): wie der Eintrag in der Kopfleiste für jedes Konto.
  befehle.push({
    id: 'nav:karte',
    gruppe: 'navigation',
    label: 'Karte',
    icon: IconKarte,
    ...sprungZu(kartePfad(), k.navigate),
  });
  // Vorplanung ohne Einsatz (LLH-1586): wie der Eintrag in der Kopfleiste nur für Planer.
  if (darfPlanen(k.benutzer)) {
    befehle.push({
      id: 'nav:planungen',
      gruppe: 'navigation',
      label: 'Planungen',
      icon: IconListe,
      ...sprungZu(planungenPfad(), k.navigate),
    });
  }
  // Die Benutzerverwaltung bleibt strenger: `/benutzer` leitet auf `/admin/benutzer`, und
  // AdminLayout zeigt den Punkt nur System-Admins.
  if (k.benutzer?.system_rolle === 'admin') {
    befehle.push({
      id: 'nav:benutzer',
      gruppe: 'navigation',
      label: 'Benutzerverwaltung',
      icon: IconPerson,
      ...sprungZu('/benutzer', k.navigate),
    });
  }
  // `nichtMerkbar`: der einzige Befehl ohne Rückweg. Gemerkt stünde er als erste, VORAUSGEWÄHLTE
  // Zeile der Startansicht, und `Strg/⌘+K` + Enter beendete die Sitzung.
  befehle.push({
    id: 'nav:abmelden',
    gruppe: 'navigation',
    label: 'Abmelden',
    icon: IconAbmelden,
    nichtMerkbar: true,
    ausfuehren: () => k.abmelden(),
  });

  // 8. Gedächtnis, ZULETZT, weil beide Hälften die FERTIGE Liste brauchen. Die Position im Array
  //    sagt nichts über die Palette: die Startansicht rendert über `GRUPPEN_REIHENFOLGE`.
  return mitGedaechtnis(befehle, k);
}

/**
 * Darf dieser Befehl ins Gedächtnis? KONJUNKTION aus Gruppenurteil und Einzel-Opt-out. EINE
 * Funktion für Schreib- UND Leseseite: der Serverstand kann von einem älteren Client stammen,
 * die Leseseite räumt ihn auf.
 */
function istMerkbar(b: Befehl): boolean {
  return GRUPPE_MERKBAR[b.gruppe] && !b.nichtMerkbar;
}

/** Id-Präfix der Gedächtniszeilen, wie bei `zuletzt:`: dieselbe `id` zweimal im Baum machte
 *  `aria-activedescendant` mehrdeutig. */
const AUSGEFUEHRT_PRAEFIX = 'ausgefuehrt:';

/**
 * Hängt das Gedächtnis an eine fertige Befehlsliste; rein, alles nach außen kommt über
 * `k.merkeBefehl` bzw. `k.zuletztBefehlIds`.
 *
 * ERST wickeln, DANN klonen: die Gedächtniszeile erbt die Meldung ihres Originals mit dessen
 * `b.id`. Andersherum wüchse bei jedem Griff ein Präfix an, das beim nächsten Aufbau nicht mehr
 * auflöst.
 */
function mitGedaechtnis(befehle: Befehl[], k: BefehlKontext): Befehl[] {
  // OHNE Callback bleibt die Liste unangetastet (kein Wrapper, keine neue Identität):
  // `useBefehle` wird auch außerhalb der Palette gerendert.
  const merkend = k.merkeBefehl
    ? befehle.map((b) =>
        istMerkbar(b)
          ? {
              ...b,
              // Die Öffnungsart geht durch: ein Griff mit Strg/⌘+↵ merkt sich den Befehl wie ein ↵.
              ausfuehren: (oeffnung?: Oeffnung) => {
                k.merkeBefehl?.(b.id);
                b.ausfuehren(oeffnung);
              },
            }
          : b,
      )
    : befehle;

  const ausgefuehrt: Befehl[] = [];
  for (const id of k.zuletztBefehlIds ?? []) {
    const treffer = merkend.find((b) => b.id === id);
    // DER RIEGEL GILT AUCH BEIM LESEN: ein älterer Client kann `GRUPPE_MERKBAR` nicht gekannt
    // haben, sonst stünde ein Modul zum DRITTEN Mal in der Liste.
    if (!treffer || !istMerkbar(treffer)) continue;
    ausgefuehrt.push({
      ...treffer,
      id: `${AUSGEFUEHRT_PRAEFIX}${treffer.id}`,
      gruppe: 'ausgefuehrt',
    });
  }
  return ausgefuehrt.length > 0 ? [...merkend, ...ausgefuehrt] : merkend;
}
