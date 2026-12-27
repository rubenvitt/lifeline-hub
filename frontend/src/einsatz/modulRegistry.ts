import {
  IconAbmelden,
  IconArzttasche,
  IconBericht,
  IconBesprechungstisch,
  IconBesteck,
  IconDokument,
  IconDokumente,
  IconGewitterwolke,
  IconGlocke,
  IconHaus,
  IconHausHerz,
  IconHierarchie,
  IconHierarchieGefuellt,
  IconKacheln,
  IconKachelraster,
  IconKarte,
  IconKarteGefuellt,
  IconKistenstapel,
  IconKlemmbrett,
  IconKlemmbrettGefuellt,
  IconKlemmbrettListe,
  IconLagerhalle,
  IconListeDetails,
  IconLkw,
  IconLkwGefuellt,
  IconOrganigramm,
  IconPerson,
  IconPersonen,
  IconPersonengruppe,
  IconPfeileGegenlaeufig,
  IconPfote,
  IconPapierflieger,
  IconPosteingang,
  IconSprechblase,
  IconSprechblaseGefuellt,
  IconSprechblaseRund,
  IconFunkmast,
  IconTelefon,
  IconWarndreieck,
  IconZahnrad,
  IconZahnradGefuellt,
  type Icon,
  type IconPaar,
} from '../icons';
import type { ModulFreigaben } from '../api/types';

export type ModulStatus = 'fertig' | 'geplant' | 'wip';
export type KategorieKey =
  'fuehrung' | 'kraefte' | 'erfassung' | 'lage' | 'kommunikation' | 'einstellungen';
/** Module mit Navigationszähler, die der SERVER zählt; die Bedeutung je Quelle legt
    `crates/lifeline-fachmodule/src/einsatz/zaehler.rs` fest. */
export type ServerZaehlerQuelle =
  | 'etb'
  | 'personen'
  | 'einheiten'
  | 'einsatzabschnitte'
  | 'meldungen'
  | 'auftraege'
  | 'erinnerungen'
  | 'chat'
  | 'dokumente'
  | 'lagemeldungen'
  | 'nachforderungen';
/**
 * Module, deren Zähler der BROWSER aus der eigenen Modulliste rechnet: `abloesung` hängt an der
 * Uhr (Vorwarnzeit), `evakuierung` teilt sich die Übersicht mit Seite und Kennzahl, `betreuung`
 * mit der Seite, `wetter-pegel` zählt Unwetterwarnungen aus einer externen Quelle ohne
 * Live-Ereignis (LFH-663).
 */
export type ClientZaehlerQuelle = 'abloesung' | 'betreuung' | 'evakuierung' | 'wetter-pegel';
export type ModulZaehlerQuelle = ServerZaehlerQuelle | ClientZaehlerQuelle;

export interface Kategorie {
  key: KategorieKey;
  /** Voller Name — zugänglicher Name des Rail-Ziels, Kopf des Modulpanels, Drawer-Zeile. */
  label: string;
  /**
   * Sichtbares Etikett unter dem Rail-Icon: das tragende Wort des Namens, ohne „& …“, nie
   * abgekürzt (LLH-2279; vorher „Betroff.“, „Komm.“, „Einst.“). Der volle Name bleibt
   * `aria-label` und `title`. `modulRegistry.test.ts` hält es ohne Punkt.
   */
  kurz: string;
  /** Umriss inaktiv, Füllung aktiv (LFH-595, Spec `iconsatz`). */
  icon: IconPaar;
  /**
   * Steht abgesetzt am FUSS der Rail. Ein Flag statt einer zweiten Liste: `kategorien` bleibt die
   * EINE Aufzählung für Rail, Drawer, Rahmen und Kommandopalette.
   */
  fuss?: true;
}

export interface ModulEintrag {
  key: string;
  kategorie: KategorieKey;
  label: string;
  icon: Icon;
  /** Relativer Pfad-Abschnitt unter /einsaetze/:id (z. B. 'etb'). */
  route: string;
  status: ModulStatus;
  /**
   * Kurzbeschreibung aus wenigen Fachwörtern, zweite Zeile im Modulmenü und in der Sprungpalette
   * (LFH-965, Spec `modul-benennung`). Kein Satz, keine Bedienung, keine Technik.
   */
  beschreibung?: string;
  /**
   * Synonyme für die Sprungpalette (y3zh5ymv D2, Spec `sprungpalette`, „Module sind über
   * Synonyme auffindbar“): Abkürzungen, Alltagswörter und frühere Namen. Nirgends sichtbar, nur
   * suchbar. Ein früherer Modulname kommt immer hierher.
   */
  schlagworte?: readonly string[];
  /**
   * Deep-Link: das Modul leitet auf die `route` eines anderen Moduls um. Heute von keinem Eintrag
   * genutzt, als Infrastruktur erhalten.
   */
  verweistAuf?: string;
  /**
   * Kein eigener Eintrag in der Modulnavigation (Rail-Panel, Akkordeon): das Modul ist eine Ansicht
   * eines anderen und trägt nur noch Freigabe und Rechte seiner Daten. Bisher nur „Personal“
   * (LLH-2543): die Liste ist die Ansicht „Personen“ der Kräfte, die Adresse `personal` leitet
   * dorthin.
   */
  ohneNavigation?: true;
  /** Optionale, berechtigungsgesteuerte Quelle für den neutralen Navigationszähler. */
  zaehlerQuelle?: ModulZaehlerQuelle;
  /**
   * Kapitel der Anwenderhilfe zu diesem Modul: Slug unter `docs/anwender/kapitel/` (LLH-1824). Die
   * Hilfe-Seitenleiste öffnet es über „?“ (`hilfe/kontextKapitel.ts`); der Wächter
   * `hilfe/kontextKapitel.guard.test.ts` prüft, dass es das Kapitel gibt.
   */
  hilfeKapitel: string;
  /**
   * Das Modul lässt sich im Arbeitsmodus bearbeiten: ohne Rail, Modulpanel, Suche, Hilfe,
   * Benutzermenü und Ortspfad (LLH-2305, `frontend/AGENTS.md`, Rahmen, „Arbeitsmodus“).
   */
  arbeitsmodus?: true;
}

/**
 * Reihenfolge der Icon-Rail (eine Zeile je Kategorie; `fuss` unten abgesetzt). Icons aus dem
 * Satz (LFH-595): Hierarchie, Lkw, Klemmbrett, Karte, Sprechblase, Zahnrad — je als Paar.
 */
export const kategorien: Kategorie[] = [
  {
    key: 'fuehrung',
    label: 'Führung',
    kurz: 'Führung',
    icon: { umriss: IconHierarchie, gefuellt: IconHierarchieGefuellt },
  },
  {
    key: 'kraefte',
    label: 'Kräfte & Mittel',
    kurz: 'Kräfte',
    icon: { umriss: IconLkw, gefuellt: IconLkwGefuellt },
  },
  {
    // Die Kategorie der Betroffenen (y3zh5ymv D10, bis dahin „Erfassung“ samt ETB). „& Schäden“
    // wie „Kräfte & Mittel“: allein „Betroffene“ hieße sie wie ihr erstes Modul, und zwei Ziele
    // trügen in der Navigation denselben Namen. Der Schlüssel bleibt `erfassung`: an ihm hängt das
    // gemerkte Modul je Kategorie im Browserspeicher.
    key: 'erfassung',
    label: 'Betroffene & Schäden',
    // Voll ausgeschrieben (LLH-2279): die schmale Schrift trägt „BETROFFENE“ in der 90-px-Rail
    // (gemessen in `e2e/rail-etikett.spec.ts`).
    kurz: 'Betroffene',
    icon: { umriss: IconKlemmbrett, gefuellt: IconKlemmbrettGefuellt },
  },
  {
    key: 'lage',
    label: 'Lage',
    kurz: 'Lage',
    icon: { umriss: IconKarte, gefuellt: IconKarteGefuellt },
  },
  {
    key: 'kommunikation',
    label: 'Kommunikation',
    kurz: 'Kommunikation',
    icon: { umriss: IconSprechblase, gefuellt: IconSprechblaseGefuellt },
  },
  {
    key: 'einstellungen',
    label: 'Einstellungen',
    kurz: 'Einstellungen',
    icon: { umriss: IconZahnrad, gefuellt: IconZahnradGefuellt },
    fuss: true,
  },
];

/**
 * Schlüssel aller Module in Registry-Reihenfolge, Spiegel von `MODUL_KEYS` im Backend
 * (`crates/lifeline-fachmodule/src/einsatz/modul.rs`; beide gepinnt in `modulRegistry.test.ts`). Nur für den Typ
 * {@link ModulKey}: wer ein Modulrecht fragt (`einsatz/schreibrecht.ts`), nennt das Modul so, dass
 * der Compiler einen Tippfehler findet.
 */
export const MODUL_KEYS = [
  'ueberblick',
  'etb',
  'einsatzdaten',
  'einsatzabschnitte',
  'auftraege',
  'lagebesprechung',
  'dokumente',
  'kraefteuebersicht',
  'einheiten',
  'personal',
  'fahrzeuge',
  'material',
  'verpflegung',
  'bereitstellungsraeume',
  'nachforderungen',
  'abloesung',
  'personen',
  'unfallhilfsstellen',
  'evakuierung',
  'betreuung',
  'tiere',
  'schaeden',
  'lage-dashboard',
  'lagekarte',
  'lageberichte',
  'gefahrenzonen',
  'wetter-pegel',
  'lagemeldungen',
  'chat',
  'erinnerungen',
  'meldungen',
  'fernmeldewesen',
  'infotelefon',
  'einsatz-einstellungen',
] as const;

/** Schlüssel eines Moduls der Registry. */
export type ModulKey = (typeof MODUL_KEYS)[number];

export const modulRegistry: ModulEintrag[] = [
  // Führung — der Überblick ist die Startseite eines Einsatzes; Aufträge/Befehle stehen hier,
  // weil Anordnungen ein Führungsmittel sind, kein Nachrichtenkanal.
  {
    key: 'ueberblick',
    kategorie: 'fuehrung',
    label: 'Überblick',
    icon: IconKacheln,
    route: 'ueberblick',
    hilfeKapitel: 'ueberblick',
    status: 'fertig',
    beschreibung: 'Fristen, Vorgänge, Entscheidungen',
  },
  // ETB als Führungsmittel direkt hinter dem Überblick (y3zh5ymv D10; bis dahin unter Erfassung).
  {
    key: 'etb',
    kategorie: 'fuehrung',
    label: 'ETB',
    icon: IconKlemmbrett,
    route: 'etb',
    hilfeKapitel: 'einsatztagebuch',
    status: 'fertig',
    beschreibung: 'Einsatztagebuch',
    zaehlerQuelle: 'etb',
    schlagworte: ['Tagebuch', 'Einsatztagebuch'],
    arbeitsmodus: true,
  },
  {
    key: 'einsatzdaten',
    kategorie: 'fuehrung',
    label: 'Einsatzdaten',
    icon: IconDokument,
    route: 'einsatzdaten',
    hilfeKapitel: 'einsatzdaten',
    status: 'fertig',
    beschreibung: 'Bezeichnung, Stichwort, Zeiten, Leitung',
  },
  {
    key: 'einsatzabschnitte',
    kategorie: 'fuehrung',
    label: 'Einsatzabschnitte',
    icon: IconOrganigramm,
    route: 'einsatzabschnitte',
    hilfeKapitel: 'einsatzabschnitte',
    status: 'fertig',
    beschreibung: 'Abschnitte und ihre Einheiten',
    zaehlerQuelle: 'einsatzabschnitte',
    schlagworte: ['EA'],
  },
  {
    key: 'auftraege',
    kategorie: 'fuehrung',
    label: 'Aufträge/Befehle',
    icon: IconKlemmbrettListe,
    route: 'auftraege',
    hilfeKapitel: 'auftraege-befehle',
    status: 'fertig',
    beschreibung: 'Aufträge, Befehle, Quittungen',
    zaehlerQuelle: 'auftraege',
  },
  // LLH-1111: eigenes Modul (Führungsstufe B/C).
  {
    key: 'lagebesprechung',
    kategorie: 'fuehrung',
    label: 'Lagebesprechung',
    icon: IconBesprechungstisch,
    route: 'lagebesprechung',
    hilfeKapitel: 'lagebesprechung',
    status: 'fertig',
    beschreibung: 'Termin, Vorbereitung, Entschluss',
  },
  {
    key: 'dokumente',
    kategorie: 'fuehrung',
    label: 'Dokumente',
    icon: IconDokumente,
    route: 'dokumente',
    hilfeKapitel: 'dokumente',
    status: 'fertig',
    beschreibung: 'Lagepläne, Formulare, Fotos',
    zaehlerQuelle: 'dokumente',
  },
  // Kräfte & Mittel — die Seite „Kräfte“ steht vorn als Verdichtung der Kategorie. Bis LLH-2540
  // hieß sie „Kräfteübersicht“, bis y3zh5ymv (D7) „Meldebild“; beide Namen bleiben Synonyme. Route
  // und Schlüssel `kraefteuebersicht` bleiben, damit Deeplinks und gespeicherte Standard-Module
  // nicht brechen.
  {
    key: 'kraefteuebersicht',
    kategorie: 'kraefte',
    label: 'Kräfte',
    icon: IconListeDetails,
    route: 'kraefteuebersicht',
    hilfeKapitel: 'meldebild',
    status: 'fertig',
    beschreibung: 'Tafel nach Abschnitten, Stärke, Fragen',
    schlagworte: ['Kräfteübersicht', 'Meldebild', 'Stärke'],
  },
  {
    key: 'einheiten',
    kategorie: 'kraefte',
    label: 'Einheiten',
    icon: IconPersonengruppe,
    route: 'einheiten',
    hilfeKapitel: 'einheiten',
    status: 'fertig',
    beschreibung: 'Führer, Mannschaft, Fahrzeug',
    zaehlerQuelle: 'einheiten',
  },
  {
    key: 'personal',
    kategorie: 'kraefte',
    label: 'Personal',
    icon: IconPerson,
    route: 'personal',
    hilfeKapitel: 'personal',
    status: 'fertig',
    beschreibung: 'Einsatzkräfte, Ad-hoc-Kräfte',
    // Die Liste ist die Ansicht „Personen“ der Kräfte (LLH-2543); Freigabe und Rechte bleiben.
    ohneNavigation: true,
  },
  {
    key: 'fahrzeuge',
    kategorie: 'kraefte',
    label: 'Fahrzeuge',
    icon: IconLkw,
    route: 'fahrzeuge',
    hilfeKapitel: 'fahrzeuge',
    status: 'fertig',
    beschreibung: 'Disponierte Fahrzeuge',
    schlagworte: ['FMS', 'RTW', 'KTW', 'Kennzeichen'],
  },
  {
    key: 'material',
    kategorie: 'kraefte',
    label: 'Material',
    icon: IconKistenstapel,
    route: 'material',
    hilfeKapitel: 'material',
    status: 'fertig',
    beschreibung: 'Material, Verbrauchsgüter',
  },
  {
    // Essensportionen je Zeitfenster. Bewusst KEIN Zähler: Unterdeckung ist kein Alarmereignis.
    // Reihenfolge wie `MODUL_KEYS` im Backend.
    key: 'verpflegung',
    kategorie: 'kraefte',
    label: 'Verpflegung',
    icon: IconBesteck,
    route: 'verpflegung',
    hilfeKapitel: 'verpflegung',
    status: 'fertig',
    beschreibung: 'Portionen, Sonderkost, Ausgabe',
  },
  {
    key: 'bereitstellungsraeume',
    kategorie: 'kraefte',
    label: 'Bereitstellungsräume',
    icon: IconLagerhalle,
    route: 'bereitstellungsraeume',
    hilfeKapitel: 'bereitstellungsraeume',
    status: 'fertig',
    beschreibung: 'Bereitgestellte Einheiten und Fahrzeuge',
    schlagworte: ['BR'],
  },
  {
    // LLH-1078: aus „Kommunikation“ hierher, dort sucht die Führung Kräfte. Schlüssel und Route
    // bleiben (Deeplinks, gespeicherte Standard-Module, Freigaben). Die Beschreibung trägt
    // „Anforderung“ vorn, damit die Sprungpalette das Modul auch darunter findet. Der Zähler nennt
    // die offenen (angefordert, zugesagt, unterwegs).
    key: 'nachforderungen',
    kategorie: 'kraefte',
    label: 'Nachforderungen',
    icon: IconKistenstapel,
    route: 'nachforderungen',
    hilfeKapitel: 'nachforderung',
    status: 'fertig',
    beschreibung: 'Anforderung, Zusage, Eintreffen',
    zaehlerQuelle: 'nachforderungen',
  },
  {
    // Schichten und fällige Ablösungen. Der Zähler nennt die Schichten in der Vorwarnzeit oder
    // überfällig — was Handlung braucht.
    key: 'abloesung',
    kategorie: 'kraefte',
    label: 'Ablösung',
    icon: IconPfeileGegenlaeufig,
    route: 'abloesung',
    hilfeKapitel: 'abloesung',
    status: 'fertig',
    beschreibung: 'Schichten, fällige Ablösungen',
    zaehlerQuelle: 'abloesung',
  },
  // Erfassung
  {
    key: 'personen',
    kategorie: 'erfassung',
    label: 'Betroffene',
    icon: IconPersonen,
    route: 'personen',
    hilfeKapitel: 'betroffene',
    status: 'fertig',
    beschreibung: 'Vermisste, Betroffene, Patienten',
    zaehlerQuelle: 'personen',
    schlagworte: ['Patient', 'Vermisst'],
  },
  {
    key: 'unfallhilfsstellen',
    kategorie: 'erfassung',
    label: 'Unfallhilfsstellen',
    icon: IconArzttasche,
    route: 'unfallhilfsstellen',
    hilfeKapitel: 'unfallhilfsstellen',
    status: 'fertig',
    beschreibung: 'Behandlungsplätze, Belegung, Material',
    schlagworte: ['BHP', 'UHS', 'Behandlungsplatz'],
  },
  {
    // Räumung als MENGE mit Zeitbezug, seit LLH-1034 ein eigenes Modul neben der Betreuung. Der
    // Zähler nennt die aktiven Evakuierungsbezirke; dieselbe Übersicht speist die Kennzahl
    // „Evakuiert". Reihenfolge wie `MODUL_KEYS` im Backend.
    key: 'evakuierung',
    kategorie: 'erfassung',
    label: 'Evakuierung',
    icon: IconAbmelden,
    route: 'evakuierung',
    hilfeKapitel: 'evakuierung',
    status: 'fertig',
    beschreibung: 'Räumungsbezirke, Stand evakuiert',
    zaehlerQuelle: 'evakuierung',
  },
  {
    // Unterbringung als MENGE mit Zeitbezug. Der Zähler nennt die Stellen in Betrieb.
    key: 'betreuung',
    kategorie: 'erfassung',
    label: 'Betreuung',
    icon: IconHausHerz,
    route: 'betreuung',
    hilfeKapitel: 'betreuung',
    status: 'fertig',
    beschreibung: 'Betreuungsstellen, Unterbringung',
    zaehlerQuelle: 'betreuung',
  },
  {
    key: 'tiere',
    kategorie: 'erfassung',
    label: 'Tiere',
    icon: IconPfote,
    route: 'tiere',
    hilfeKapitel: 'tiere',
    status: 'fertig',
    beschreibung: 'Betroffene Tiere',
  },
  {
    key: 'schaeden',
    kategorie: 'erfassung',
    label: 'Schäden',
    icon: IconHaus,
    route: 'schaeden',
    hilfeKapitel: 'schaeden',
    status: 'fertig',
    beschreibung: 'Sach-, Infrastruktur-, Umweltschäden',
  },
  // Lage
  {
    key: 'lage-dashboard',
    kategorie: 'lage',
    label: 'Lagebild',
    icon: IconKachelraster,
    route: 'lage-dashboard',
    hilfeKapitel: 'lagebild',
    status: 'fertig',
    beschreibung: 'Lage in Zahlen, jüngste ETB-Einträge',
  },
  {
    key: 'lagekarte',
    kategorie: 'lage',
    label: 'Lagekarte',
    icon: IconKarte,
    route: 'lagekarte',
    hilfeKapitel: 'lagekarte',
    status: 'fertig',
    beschreibung: 'Einsatzort, Objekte, Gefahrengebiete',
    arbeitsmodus: true,
  },
  {
    key: 'lageberichte',
    kategorie: 'lage',
    label: 'Lageberichte',
    icon: IconBericht,
    route: 'lageberichte',
    hilfeKapitel: 'lageberichte',
    status: 'fertig',
    beschreibung: 'Gegliederte Lageberichte',
  },
  {
    key: 'gefahrenzonen',
    kategorie: 'lage',
    label: 'Gefahren',
    icon: IconWarndreieck,
    route: 'gefahren',
    hilfeKapitel: 'gefahren',
    status: 'fertig',
    beschreibung: 'Gefahrenmatrix, Warnstufen',
  },
  {
    key: 'wetter-pegel',
    kategorie: 'lage',
    label: 'Wetter & Pegel',
    icon: IconGewitterwolke,
    route: 'wetter-pegel',
    hilfeKapitel: 'wetter-pegel',
    status: 'fertig',
    // Gültige Unwetterwarnungen (schwer/extrem) am Einsatzort, neutral (LFH-663).
    zaehlerQuelle: 'wetter-pegel',
    beschreibung: 'Pegel, DWD-Warnungen, Vorhersage',
  },
  {
    key: 'lagemeldungen',
    kategorie: 'lage',
    label: 'Lagemeldungen',
    icon: IconPapierflieger,
    route: 'lagemeldungen',
    hilfeKapitel: 'lagemeldungen',
    status: 'fertig',
    // Neue, für alle gleich: noch von niemandem als gesehen gekennzeichnet (LLH-1206).
    zaehlerQuelle: 'lagemeldungen',
    beschreibung: 'Lagerelevante Meldungen',
  },
  // Kommunikation
  {
    key: 'chat',
    kategorie: 'kommunikation',
    label: 'Chat',
    icon: IconSprechblaseRund,
    route: 'chat',
    hilfeKapitel: 'chat',
    status: 'fertig',
    beschreibung: 'Nachrichten im Einsatz',
    zaehlerQuelle: 'chat',
  },
  {
    key: 'erinnerungen',
    kategorie: 'kommunikation',
    label: 'Erinnerungen',
    icon: IconGlocke,
    route: 'erinnerungen',
    hilfeKapitel: 'erinnerungen',
    status: 'fertig',
    beschreibung: 'Termine, Fristen',
    zaehlerQuelle: 'erinnerungen',
  },
  {
    key: 'meldungen',
    kategorie: 'kommunikation',
    label: 'Meldungen',
    icon: IconPosteingang,
    route: 'meldungen',
    hilfeKapitel: 'meldungen',
    status: 'fertig',
    beschreibung: 'Eingang, Ausgang, Bearbeitung',
    zaehlerQuelle: 'meldungen',
  },
  // LLH-1180: S6 als eigenes Modul (auch im ELW 1). Die Beschreibung ist Spec (40 Zeichen, D1).
  // Startseite ist seit LLH-2601 der Kommunikationsplan; die Suchworte seiner früheren Marke
  // trägt das Modul.
  {
    key: 'fernmeldewesen',
    kategorie: 'kommunikation',
    label: 'Fernmeldewesen',
    icon: IconFunkmast,
    route: 'fernmeldewesen',
    hilfeKapitel: 'funkplan',
    status: 'fertig',
    beschreibung: 'Kommunikationsplan, Funkplan, Skizze',
    schlagworte: ['Telefon', 'Rufnummer', 'Leitstelle', 'S6'],
  },
  {
    // i6k6mzed (design.md D3): eigenes Modul, ohne Modulzähler. Die
    // API liegt unter `…/staff/info-line`, `PFAD_KEY` ordnet sie `infotelefon` zu.
    key: 'infotelefon',
    kategorie: 'kommunikation',
    label: 'Informationstelefon',
    icon: IconTelefon,
    route: 'infotelefon',
    hilfeKapitel: 'infotelefon',
    status: 'fertig',
    beschreibung: 'Bürgeranrufe, Rückrufe, Anliegen',
  },
  // Einstellungen
  {
    key: 'einsatz-einstellungen',
    kategorie: 'einstellungen',
    label: 'Einstellungen',
    icon: IconZahnrad,
    route: 'einstellungen',
    hilfeKapitel: 'einsatz-einstellungen',
    status: 'fertig',
    beschreibung: 'Module, Darstellung, Einstieg',
  },
];

/**
 * Der eine sichtbare Name eines Moduls (LFH-965, Spec `modul-benennung`): Menü, h1, letzter
 * Pfadeintrag, Sprungpalette und Tab. Seiten holen ihren Titel hier statt aus einem eigenen
 * String. Ein unbekannter Schlüssel ist ein Programmierfehler und wirft.
 */
export function modulName(key: string): string {
  const modul = modulRegistry.find((m) => m.key === key);
  if (!modul) throw new Error(`Unbekanntes Modul: ${key}`);
  return modul.label;
}

export function moduleNachKategorie(kategorie: KategorieKey): ModulEintrag[] {
  return modulRegistry.filter((m) => m.kategorie === kategorie);
}

/** Die Module einer Kategorie, die die Navigation zeigt: ohne {@link ModulEintrag.ohneNavigation}. */
export function navigationsModule(kategorie: KategorieKey): ModulEintrag[] {
  return moduleNachKategorie(kategorie).filter((m) => !m.ohneNavigation);
}

/** Ziel-Route beim Anwählen eines Moduls: Deep-Link-Ziel, sonst die eigene Route. */
export function modulZielRoute(modul: ModulEintrag): string {
  return modul.verweistAuf ?? modul.route;
}

/**
 * Die Umkehrung von {@link ModulEintrag.route} — Registry-Eintrag zu einem Routen-Segment, eine
 * Stelle für Rahmen, `ModulStub` und Kommandopalette.
 * Gesucht wird über `route`, NICHT über `key` (bei 'gefahren' weichen sie ab), und nicht über
 * {@link modulZielRoute} — ein `verweistAuf`-Eintrag lieferte sonst zwei Einträge für dieselbe
 * Adresse.
 */
export function modulZuRoute(
  route: string | null | undefined,
  register: ModulEintrag[] = modulRegistry,
): ModulEintrag | null {
  if (!route) return null;
  return register.find((m) => m.route === route) ?? null;
}

/**
 * Das Modul, in dem ein Pfad liegt — `/einsaetze/:id/<route>/…`, sonst `null`. Das Segment NACH
 * der Einsatz-ID, nicht das letzte, sonst verlöre jede Sub-Route ihr Modul.
 * Eine Zeichenketten-Zerlegung statt eines Imports, damit die Registry frei von
 * `routing/deeplinks.ts` bleibt.
 */
export function modulAusPfad(
  pathname: string,
  register: ModulEintrag[] = modulRegistry,
): ModulEintrag | null {
  const teile = pathname.split('/').filter(Boolean); // z. B. ['einsaetze','5','etb']
  // Der Präfix wird mitgeprüft: sonst gälte `/admin/stammdaten/personal` als Modul „Personal".
  if (teile[0] !== 'einsaetze') return null;
  const altpfad = ALTPFAD_MODUL[`${teile[2]}/${teile[3] ?? ''}`];
  if (altpfad) return modulZuRoute(altpfad, register);
  return modulZuRoute(teile[2], register);
}

/**
 * Altpfade, die auf ein anderes Modul umleiten (LLH-1180, design.md D7): Sie gehören dem Ziel der
 * Weiterleitung, damit der Rahmen sie nach dessen Freigabe gatet. Spiegel von
 * `PFAD_KEY` im Backend (`crates/lifeline-fachmodule/src/einsatz/modul.rs`), wo dieselben Pfade per längstem Präfix
 * `fernmeldewesen` bzw. `infotelefon` gehören (i6k6mzed, design.md D3).
 */
const ALTPFAD_MODUL: Readonly<Record<string, string>> = {
  // Die Liste „Personal“ ist die Ansicht „Personen“ der Kräfte (LLH-2543); nur die Liste selbst,
  // `personal/<id>` (Personenansicht einer Kraft) bleibt beim Modul Personal.
  'personal/': 'kraefteuebersicht',
  'stab/funkplan': 'fernmeldewesen',
  'stab/kommunikationsplan': 'fernmeldewesen',
  'stab/infotelefon': 'infotelefon',
};

/** Module, die nicht ausgeblendet werden dürfen (Spiegel von `NICHT_AUSBLENDBAR` im Backend). */
const NICHT_AUSBLENDBARE_MODULE = ['einsatzdaten', 'einsatz-einstellungen'] as const;

/** Ob ein Modul ausgeblendet werden darf (alle außer den nicht-ausblendbaren). */
export function istModulAusblendbar(key: string): boolean {
  return !(NICHT_AUSBLENDBARE_MODULE as readonly string[]).includes(key);
}

/*
 * Modul-Gate des Clients (LFH-669). Die Regel (Ausblenden, Rolle aus Einsatz-Override, sonst
 * Org-Vorgabe, Admin-Ausnahme, nicht ausblendbare Module) wertet NUR der Server aus
 * (`crates/lifeline-fachmodule/src/einsatz/berechtigung.rs`, `modul_freigabe`); der Client liest das Ergebnis aus
 * `GET /api/incidents/{id}/module-access` (`einsatzKeys.modulFreigaben`). Eine Kopie der Regel
 * hier kannte die Org-Vorgaben nicht und hielt gesperrte Module für frei.
 */

/**
 * „Disabled statt versteckt": verweigert der Server dem Benutzer das Modul? Solange die Freigaben
 * unbekannt sind, nicht — die Navigation flackerte sonst beim Öffnen jedes Einsatzes; für
 * Datenabrufe gilt {@link istModulFreigegeben}, das bei Unbekanntem zu bleibt.
 */
export function istModulGesperrt(modul: ModulEintrag, freigaben?: ModulFreigaben): boolean {
  return freigaben?.[modul.key]?.zugriff === false;
}

/**
 * Sichtbarkeit eines Moduls in der Navigation, wie der Server sie meldet (`sichtbar` hängt nicht
 * am Admin: ein ausgeblendetes Modul steht für niemanden in der Navigation). Unbekannt → sichtbar.
 */
export function istModulSichtbar(modul: ModulEintrag, freigaben?: ModulFreigaben): boolean {
  return freigaben?.[modul.key]?.sichtbar !== false;
}

/**
 * „Ist dieses Modul bedienbar?" — die EINE Freigabe-Frage (fertig · sichtbar · Zugriff), genutzt
 * hier, in der Kommandopalette und vor jedem Abruf der Daten eines fremden Moduls. **Unbekannte
 * Freigaben geben nichts frei** (Laden, Fehler, fehlender Key): sonst ginge eine Anfrage auf
 * Verdacht an eine Liste, die mit 403 antwortet (Spec `modul-freigabe`).
 * Bewusst NICHT genutzt von `darfZaehlerZeigen` (`useModulZaehler.ts`), das ohne
 * `status === 'fertig'` prüft. Heute unbeobachtbar (alle Module mit Zähler sind fertig); ob ein
 * Zähler an einem unfertigen Modul stehen darf, ist eine offene fachliche Entscheidung.
 */
export function istModulFreigegeben(modul: ModulEintrag, freigaben?: ModulFreigaben): boolean {
  const freigabe = freigaben?.[modul.key];
  return modul.status === 'fertig' && !!freigabe && freigabe.sichtbar && freigabe.zugriff;
}

/**
 * {@link istModulFreigegeben} über den Modul-Key — für Verweise aus anderen Seiten. Ein
 * unbekannter Key ist nie frei. Bewusst nicht `darfZaehlerZeigen`: das sagte für jedes Modul
 * ohne Zähler still `false`.
 */
export function istKeyFreigegeben(key: string, freigaben?: ModulFreigaben): boolean {
  const modul = modulRegistry.find((m) => m.key === key);
  return !!modul && istModulFreigegeben(modul, freigaben);
}

/**
 * {@link istKeyFreigegeben} mit drittem Wert (LLH-1462): `undefined`, solange die Freigaben
 * unbekannt sind. Für Seiten, die eine gesperrte Nachbarliste nicht abfragen, die Sperre aber
 * benennen (`zustandNachFreigabe` in `api/abrufZustand.ts`): beim Laden darf noch kein Grund stehen.
 */
export function freigabeVon(key: string, freigaben?: ModulFreigaben): boolean | undefined {
  return freigaben == null ? undefined : istKeyFreigegeben(key, freigaben);
}

/**
 * Grund einer Sperre an einem Bedienelement (M16: erklären statt stumm wegschalten). EINE
 * Konstante für Navigation, Sprungstellen und Kartenebenen: eine abweichende Fassung fiele
 * niemandem auf, weil jede Stelle für sich plausibel aussieht.
 */
export const KEINE_BERECHTIGUNG = 'Keine Berechtigung';

/**
 * Ist ein Sprung in das Modul `key` gesperrt (LFH-888, Spec `modul-freigabe`)? Die Lesart der
 * Navigation ({@link istModulGesperrt}): gesperrt nur, wenn der Server `zugriff: false` meldet.
 * Solange die Freigaben unbekannt sind, steht der Sprung offen — ein Kopfknopf, der beim Laden
 * gesperrt aufblitzt, wäre falsch, und ein früher Klick landet im Modulwächter des Rahmens.
 * NICHT {@link istKeyFreigegeben}: dessen strenge Lesart ist für Datenabrufe gedacht.
 */
export function istSprungGesperrt(key: string, freigaben?: ModulFreigaben): boolean {
  return freigaben?.[key]?.zugriff === false;
}

/**
 * {@link istSprungGesperrt} über einen fertigen Zielpfad (`/einsaetze/:id/<route>/…?…`): für Stellen,
 * deren Ziel erst aus Daten entsteht (Kennzahlen des Lagebilds). Ein Pfad außerhalb eines Moduls
 * ist nie gesperrt.
 */
export function istPfadGesperrt(pfad: string, freigaben?: ModulFreigaben): boolean {
  const [pfadTeil, suche = ''] = pfad.split('#')[0].split('?');
  const modul = modulAusPfad(pfadTeil);
  if (modul == null) return false;
  if (istSprungGesperrt(modul.key, freigaben)) return true;
  return istPersonenAnsicht(pfadTeil, suche) && istSprungGesperrt('personal', freigaben);
}

/**
 * Führt ein Pfad in die Ansicht „Personen“ der Kräfte (LLH-2543)? Sie zeigt die Daten des Moduls
 * Personal und steht ohne dessen Freigabe gesperrt; ein Sprung dorthin ist es also auch. Dazu
 * zählt die alte Liste `personal`, die in die Ansicht weiterleitet.
 */
function istPersonenAnsicht(pfadTeil: string, suche: string): boolean {
  const teile = pfadTeil.split('/').filter(Boolean);
  if (teile[0] !== 'einsaetze') return false;
  if (teile[2] === 'personal') return teile[3] == null;
  // Ein Muster statt URLSearchParams: kein Leser des Parameters, nur ein Vergleich mit dem Ziel.
  return teile[2] === 'kraefteuebersicht' && /(?:^|&)ansicht=personen(?:&|$)/.test(suche);
}

/**
 * Rückweg aus einer Sackgasse (Modulwächter, Platzhalter; LFH-888): das
 * Standardmodul des Einsatzes, wenn es frei ist, sonst der Überblick, sonst das erste freie Modul
 * in Registry-Reihenfolge, zuletzt die Einsatzdaten (nie gesperrt). „Frei" in der strengen Lesart
 * ({@link istModulFreigegeben}), damit der Rückweg nie selbst in den Wächter führt. Den Pfad baut
 * der Aufrufer über {@link modulZielRoute}.
 */
export function freiesRueckwegModul(
  freigaben: ModulFreigaben | undefined,
  standardModul?: string | null,
  register: ModulEintrag[] = modulRegistry,
): ModulEintrag {
  const frei = (key: string | null | undefined) => {
    const modul = register.find((m) => m.key === key);
    return modul && istModulFreigegeben(modul, freigaben) ? modul : undefined;
  };
  return (
    frei(standardModul) ??
    frei('ueberblick') ??
    register.find((m) => istModulFreigegeben(m, freigaben)) ??
    register.find((m) => m.key === 'einsatzdaten')!
  );
}

/**
 * Ziel der Default-Route /einsaetze/:id: der Führungsüberblick, solange er fertig ist, sonst
 * der ETB-Fallback.
 */
export function redirectZiel(register: ModulEintrag[] = modulRegistry): string {
  const start = register.find((m) => m.key === 'ueberblick');
  return start && start.status === 'fertig' ? start.route : 'etb';
}

/**
 * Auflösung des Einsatz-Default-Moduls: die Ziel-Route, wenn `standardModul` auf einen
 * existierenden, fertigen Eintrag zeigt — sonst `redirectZiel()`. Kein Sprung auf geplante oder
 * unbekannte Module.
 */
export function aufloeseStandardModul(
  standardModul: string | null | undefined,
  register: ModulEintrag[] = modulRegistry,
): string {
  const modul = register.find((m) => m.key === standardModul);
  if (modul && modul.status === 'fertig') return modulZielRoute(modul);
  return redirectZiel(register);
}

/**
 * Erstes bedienbares Modul einer Kategorie — oder `null`. Anders als `aufloeseStandardModul`
 * ohne Fallback: der führte beim Klick auf „Lage" in eine andere Kategorie; der Aufrufer öffnet
 * dann nur das Panel. Die Registry-Reihenfolge ist die Rangfolge (`// Führung` u. a.).
 */
export function erstesFreigegebenesModul(
  kategorie: KategorieKey,
  freigaben: ModulFreigaben | undefined,
  register: ModulEintrag[] = modulRegistry,
): ModulEintrag | null {
  return (
    register.find(
      (m) => m.kategorie === kategorie && !m.ohneNavigation && istModulFreigegeben(m, freigaben),
    ) ?? null
  );
}
