/**
 * Personenbezogene Daten auf dem Gerät (LFH-767, Spec `geraetedaten-raeumung`). Herleitung:
 * `openspec/changes/archive/2026-10-02-lfh-767-geraet-raeumung-abmelden/design.md`.
 *
 * Grundsatz: Was der Server wieder liefern kann, geht bei jedem Ausgang. Was nur auf diesem
 * Gerät liegt (ETB-Entwürfe), überlebt einen unfreiwilligen Ausgang, an die Person gebunden und
 * befristet. Die Offline-Queue bleibt bei jedem Ausgang, sie ist Beweissicherung; abgelehnte
 * Einträge löscht sie selbst 30 Tage nach der Ablehnung (LFH-1093).
 *
 * Einziger Aufrufer ist der `AuthProvider` (`auth/AuthContext.tsx`), wie beim Lagebild.
 */
import { ausgeblendetRaeumen } from '../alarm/benachrichtigungGedaechtnis';
import { inhalteRaeumen } from '../alarm/hinweisInhaltSpeicher';
import { ortCacheRaeumen } from '../anzeige/ortCache';
import { erfassungsSitzungRaeumen } from '../components/erfassungsSitzung';
import { listenGedaechtnisRaeumen } from '../components/listenGedaechtnis';
import { materialQuittungenRaeumen } from '../geraet/material/stehendeQuittung';
import { verlaufGedaechtnisRaeumen } from '../routing/verlaufGedaechtnis';
import { rollGedaechtnisRaeumen } from '../routing/rollGedaechtnis';
import { entwuerfeAufraeumen, entwuerfeRaeumen } from '../etb/entwuerfe/entwurfStore';
import { clearStartlisteAusgeblendet } from '../pages/fuehrung/startlisteSpeicher';
import { zuletztRaeumen } from '../stammdaten/zuletztVerwendet';
import { gemerkteStellenRaeumen } from '../verpflegung/stellenGedaechtnis';
import { clearWarnungen } from '../wetter/unwetterGedaechtnis';
import { personErfassungsQuittungenAufraeumen, personErfassungsQuittungenRaeumen } from './queue';
import { queueZaehlerMerkerRaeumen } from './queueZaehlerMerker';

/**
 * - `jeder-ausgang`: beim Abmelden UND beim Sitzungsende (401) geräumt.
 * - `gebunden-befristet`: an `benutzer_id` gebunden; Abmelden und Benutzerwechsel räumen,
 *   ein Sitzungsende nicht; ohne angemeldeten Besitzer höchstens 24 h.
 * - `lagebild`: eigener Weg, `lagebildLoeschen` (LFH-723).
 * - `queue`: bleibt bei jedem Ausgang, Beweissicherung (LFH-705); Ablehnungen befristet (LFH-1093).
 * - `bleibt`: kein Personenbezug, bewusst stehen gelassen.
 */
export type GeraeteEntscheidung =
  'jeder-ausgang' | 'gebunden-befristet' | 'lagebild' | 'queue' | 'bleibt';

export interface GeraeteSpeicherort {
  /** DB-Name (samt Store) bzw. Schlüssel oder Schlüsselpräfix. */
  ort: string;
  /** Die schreibende Quelldatei, relativ zu `frontend/src/` — daran hängt der Guard. */
  datei: string;
  entscheidung: GeraeteEntscheidung;
  grund: string;
  /** Nur bei `jeder-ausgang`: der Räumschritt in `PLATTE` oder `TAB`, der den Ort leert
   *  (LLH-2012, gehalten vom Guard). */
  schritt?: string;
}

/** Vollständig gehalten von `geraetRaeumung.guard.test.ts`. */
export const GERAETESPEICHER: readonly GeraeteSpeicherort[] = [
  {
    ort: 'IndexedDB lifeline-lagebild',
    datei: 'offline/lagebildSpeicher.ts',
    entscheidung: 'lagebild',
    grund:
      'Vorgehaltenes Lagebild einer Person bzw. enger Stand der Ansicht eines gekoppelten Geräts (ADR-0165); Löschen, Frist und Rechteentzug regelt LFH-723.',
  },
  {
    ort: 'IndexedDB lifeline-offline: ausstehend, abgelehnt, schreibaktionen, schreibaktionenAbgelehnt',
    datei: 'offline/queue.ts',
    entscheidung: 'queue',
    grund:
      'Offline-Queue, an benutzer_id gebunden; Beweissicherung, kein Ausgang räumt sie. Ausstehendes bleibt unbefristet, Abgelehntes geht 30 Tage nach abgelehnt_at beim Öffnen der DB (LFH-1093).',
  },
  {
    ort: 'IndexedDB lifeline-offline: personErfassungsQuittungen',
    datei: 'offline/queue.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'personErfassungsQuittungen',
    grund:
      'Nur Kennung und R-Nr der Person (LFH-941); die Person liegt nach dem Replay auf dem Server, die Quittung ist nur der Hinweis darauf.',
  },
  {
    ort: 'localStorage lfh:queue-zaehler',
    datei: 'offline/queueZaehlerMerker.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'queueZaehlerMerker',
    grund:
      'Zuletzt gelesener Zähler der Offline-Queue mit Benutzer-id, nur Zahlen (LLH-1910): die Kopfleiste zeigt „n NICHT GESENDET“ schon im ersten Bild. Die Queue bleibt und füllt ihn nach der nächsten Anmeldung wieder.',
  },
  {
    ort: 'IndexedDB lifeline-etb-entwuerfe; localStorage lifeline-etb-entwuerfe-ausstehend:<id>, lifeline-etb-entwuerfe-zustand:<id>, lifeline-etb-entwuerfe-entfernt:<id>',
    datei: 'etb/entwuerfe/entwurfStore.ts',
    entscheidung: 'gebunden-befristet',
    grund:
      'Ungesendeter ETB-Text, nur auf diesem Gerät; ein Sitzungsablauf darf ihn nicht kosten (LFH-142).',
  },
  {
    ort: 'localStorage etb-entwurf-aktiv-<benutzer>-<einsatz>',
    datei: 'etb/entwuerfe/useEtbEntwuerfe.ts',
    entscheidung: 'gebunden-befristet',
    grund: 'Nur die id des aktiven Entwurfs, kein Personenbezug; geht beim Abmelden mit.',
  },
  {
    ort: 'IndexedDB lifeline-ortcache',
    datei: 'anzeige/ortCache.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'ortCache',
    grund:
      'Verrät, welche Orte im Einsatz nachgeschlagen wurden; die Ortsvorschau des Servers füllt ihn wieder.',
  },
  {
    ort: 'sessionStorage lfh:erfassung:<einsatz>:<maske>:<feld>, lfh:erfassung:besitzer',
    datei: 'components/erfassungsSitzung.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'erfassungsSitzung',
    grund:
      'Letzter Antreff- bzw. Schadensort; ein zweiter Benutzer im selben Tab bekäme ihn sonst vorbelegt. Zusätzlich an benutzer_id gebunden, ein Benutzerwechsel ohne Abmelden räumt ihn (LFH-785).',
  },
  {
    ort: 'sessionStorage lfh:alarm:ausgeblendet',
    datei: 'alarm/benachrichtigungGedaechtnis.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'alarmAusgeblendet',
    grund:
      'Kennungen der Benachrichtigungen, die der Nutzer in diesem Tab mit ✕ ausgeblendet hat (LLH-1736); der Server liefert sie unquittiert wieder, ein zweiter Benutzer im Tab braucht sie nicht.',
  },
  {
    ort: 'sessionStorage lfh:liste:<seite>:<einsatz>, lfh:liste:@besitzer',
    datei: 'components/listenGedaechtnis.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'listenGedaechtnis',
    grund:
      'Sortierung, Spaltenfilter und Suchbegriff einer Liste für den Rückweg ohne Adressparameter (LLH-1086); ein Suchbegriff kann einen Namen tragen, die nächste Person im Tab bekäme ihn sonst vorbelegt. Zusätzlich an benutzer_id gebunden, ein Benutzerwechsel ohne Abmelden räumt ihn (LLH-1428).',
  },
  {
    ort: 'sessionStorage lfh:verlauf',
    datei: 'routing/verlaufGedaechtnis.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'verlaufGedaechtnis',
    grund:
      'Vorige Adresse je Verlaufseintrag für den Rückweg im Ortspfad (LLH-1997); die Adressen tragen Filter- und Suchtexte, auch Namen, die nächste Person im Tab braucht sie nicht.',
  },
  {
    ort: 'sessionStorage lfh:material-quittung:<einsatz>:<posten>',
    datei: 'geraet/material/stehendeQuittung.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'materialQuittung',
    grund:
      'Stehende Quittung nach einem Gerätestatus-Wechsel am UHS-Gerät (LLH-2536): Gerätename, Status und Rücknahme-Beleg; die nächste Person im Tab soll den Wechsel nicht zurücknehmen können.',
  },
  {
    ort: 'sessionStorage lfh:rolle, lfh:rolle-stelle',
    datei: 'routing/rollGedaechtnis.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'rollGedaechtnis',
    grund:
      'Rollposition je Verlaufseintrag für das Zurück (LLH-1826): nur Schlüssel, Pixelwerte und die Kennung der gelesenen Zeile, ohne Einsatzinhalt; ein Ausgang braucht sie nicht.',
  },
  {
    ort: 'localStorage lfh:klappband:<seite>',
    datei: 'components/instrument/KlappBand.tsx',
    entscheidung: 'bleibt',
    grund:
      'Ob ein Kennzahlenband einer Seite eingeklappt ist (LLH-1786): Geräte-Einstellung „offen“/„zu“, ohne Personenbezug und ohne Einsatzinhalt.',
  },
  {
    ort: 'localStorage lfh:spalten:<seite>',
    datei: 'components/listenGedaechtnis.ts',
    entscheidung: 'bleibt',
    grund:
      'Gewählte Spalten einer Liste je Seite (LLH-1086): Geräte-Einstellung aus Spaltenschlüsseln, ohne Personenbezug und ohne Einsatzinhalt.',
  },
  {
    ort: 'localStorage lfh:betroffene:gliederung',
    datei: 'lebenslinie/betroffene/gliederungStore.ts',
    entscheidung: 'bleibt',
    grund:
      'Wie die Betroffenen gegliedert sind (ohne, nach Sichtung, nach Ort): Geräte-Einstellung, ohne Personenbezug und ohne Einsatzinhalt. Filter und Suche merkt sich das Gerät nicht.',
  },
  {
    ort: 'localStorage startliste-ausgeblendet:<einsatz>',
    datei: 'pages/fuehrung/startlisteSpeicher.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'startlisteAusgeblendet',
    grund:
      'Ob die Startliste „Einsatz starten“ des Überblicks in diesem Browser ausgeblendet ist, je Einsatz (LLH-1815); kein Personenbezug, aber Einsatzkennungen. Die nächste Person sieht die Liste wieder, solange Punkte offen sind.',
  },
  {
    ort: 'localStorage lfh:verpflegung:stelle:<einsatz>',
    datei: 'verpflegung/stellenGedaechtnis.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'verpflegungsstelle',
    grund:
      'Nur die Kennung der Verpflegungsstelle, an der am Desktop gezählt wird (LLH-1040); der Server liefert die Stellen wieder, eine nächste Person soll nicht an fremder Stelle buchen.',
  },
  {
    ort: 'localStorage lfh:stammdatenfeld:zuletzt:<kontext>',
    datei: 'stammdaten/zuletztVerwendet.ts',
    entscheidung: 'jeder-ausgang',
    schritt: 'stammdatenfeldZuletzt',
    grund:
      'Zuletzt übernommene Werte des Vorschlagsfelds (LLH-1144), etwa Absender und Empfänger; Freitext kann einen Personennamen tragen, und die Kataloge liefert der Server wieder.',
  },
  {
    ort: 'localStorage lfh:abmeldung-offen',
    datei: 'auth/abmeldungOffen.ts',
    entscheidung: 'bleibt',
    grund:
      'Merker einer Abmeldung, deren Serverruf scheiterte (LLH-1535): nur Benutzer-id und Sitzungskennung. Muss jeden Ausgang überleben, sonst übernähme ein Tab die noch gültige Sitzung wieder; fällt mit der nachgeholten Abmeldung oder der nächsten Anmeldung.',
  },
  {
    ort: 'localStorage lfh:offline-quittung-signal',
    datei: 'offline/ereignisse.ts',
    entscheidung: 'bleibt',
    grund: 'Datenarmes Tab-Signal (Benutzer- und Einsatz-id), ohne Personendaten (LFH-688).',
  },
  {
    ort: 'localStorage lifeline-hub.geraet-gekoppelt',
    datei: 'geraet/geraetMarke.ts',
    entscheidung: 'bleibt',
    grund:
      'Nur „dieser Browser ist ein gekoppeltes Gerät" (LFH-892), damit ein Ende der Kopplung „Kopplung beendet" statt der Anmeldung zeigt; kein Personenbezug.',
  },
  {
    ort: 'localStorage lifeline-hub.geraet-konten',
    datei: 'offline/fruehereKopplung.ts',
    entscheidung: 'bleibt',
    grund:
      'Nur Kennungen der Gerätekonten dieses Browsers mit Einsatz, Ansicht und Stelle (LLH-1331); gebraucht gerade nach dem Ende einer Kopplung, damit eine neue Kopplung derselben Stelle deren Vorgemerktes übernimmt. Kein Eintrag wird vergessen, sonst blieben spät eingereihte Zeilen eines alten Tabs unsichtbar; wenige Byte je Kopplung.',
  },
  {
    ort: 'localStorage lifeline-serveruhr',
    datei: 'offline/serveruhr.ts',
    entscheidung: 'bleibt',
    grund: 'Uhrversatz zum Server; eine Eigenschaft des Geräts, nicht der Person.',
  },
  {
    ort: 'localStorage lifeline-unwetter-gemeldet:<benutzer>:<einsatz>',
    datei: 'wetter/unwetterGedaechtnis.ts',
    entscheidung: 'gebunden-befristet',
    grund:
      'Gemerkte Warnungen am Einsatzort, damit ein Ausfall der Quelle keine Ruhe vortäuscht. Ereignis und Zeitraum grenzen den Ort ein, darum gehen sie beim Abmelden und beim Entzug von Einsatz oder Modul. Stufe, Ereignis und Zeitpunkte bleiben, sonst riefe dieselbe Warnung nach der Anmeldung erneut. Diese Angaben zählen sechs Stunden, gehen danach aber nicht von selbst, sondern erst, wenn der Einsatz wieder offen ist oder geräumt wird: beim Abmelden, mit der Anmeldung einer anderen Person, beim Start ohne Person nach 24 h.',
  },
  {
    ort: 'localStorage <praefix>:letzteAuswahl:<einsatz>',
    datei: 'components/direkteinstiegKern.ts',
    entscheidung: 'bleibt',
    grund: 'Nur die Datensatz-id der zuletzt geöffneten UHS bzw. des Bereitstellungsraums.',
  },
  {
    ort: 'localStorage lfh:nav:zuletzt:<benutzer>:<einsatz>',
    datei: 'einsatz/zuletztModule.ts',
    entscheidung: 'bleibt',
    grund: 'Modulnamen, schon je Benutzer getrennt; kein Inhalt aus dem Einsatz.',
  },
  {
    ort: 'localStorage lfh:nav:kategorie-modul:<benutzer>:<einsatz>',
    datei: 'einsatz/kategorieModul.ts',
    entscheidung: 'bleibt',
    grund:
      'Je Kategorie ein Modulname, je Benutzer getrennt, 12 h gültig; kein Inhalt aus dem Einsatz.',
  },
  {
    ort: 'localStorage lfh:nav:letzter-ort:<benutzer>',
    datei: 'einsatz/letzterOrt.ts',
    entscheidung: 'bleibt',
    grund: 'Eine Adresse im Einsatz (Kennungen, kein Inhalt), je Benutzer getrennt, 12 h gültig.',
  },
  {
    ort: 'localStorage lfh:nav:eingeklappt',
    datei: 'einsatz/navPersistenz.ts',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung (Modulmenü zu oder offen gewählt), ohne Personenbezug.',
  },
  {
    ort: 'localStorage lifeline-hub.theme, lifeline-hub.nacht, lifeline-hub.dichte, lifeline-hub.helligkeit',
    datei: 'theme/ThemeModeProvider.tsx',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung der Darstellung; der Fükw-Rechner behält sie über Personen hinweg.',
  },
  {
    ort: 'localStorage lifeline.koordinatensystem',
    datei: 'anzeige/koordinatenSystemStore.ts',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung des Koordinatensystems, ohne Personenbezug.',
  },
  {
    ort: 'localStorage lifeline.zeitdarstellung',
    datei: 'anzeige/zeitDarstellungStore.ts',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung der Zeitdarstellung (LLH-1053), ohne Personenbezug.',
  },
  {
    ort: 'localStorage lifeline.etb.ordnung',
    datei: 'etb/ordnungStore.ts',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung der ETB-Ordnung (LLH-2289), ohne Personenbezug.',
  },
  {
    ort: 'localStorage lfh:alarm:mute',
    datei: 'alarm/alarmTon.ts',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung der Alarmtöne, ohne Personenbezug.',
  },
  {
    ort: 'localStorage lfh:eingaenge:stumm',
    datei: 'alarm/eingaengeStumm.ts',
    entscheidung: 'bleibt',
    grund:
      'Geräte-Einstellung „Stumm auf diesem Gerät“ (LLH-1421): nur Namen von Eingangsarten, ohne Personenbezug, wie der Alarmton.',
  },
  {
    ort: 'localStorage lfh:web-push:<benutzer>',
    datei: 'alarm/webPush.ts',
    entscheidung: 'bleibt',
    grund:
      'Nur „diese Person hat hier Push gewählt“ (LLH-1223) und ob mit Absender und Wortlaut (LLH-1369), damit ihre nächste Sitzung das Abo samt Wahl wieder anmeldet; kein Inhalt. Das Abo selbst liegt am Server und fällt mit der Sitzung.',
  },
  {
    ort: 'localStorage lfh:web-push-endpunkt',
    datei: 'alarm/webPush.ts',
    entscheidung: 'bleibt',
    grund:
      'SHA-256 des zuletzt angemeldeten Push-Endpunkts dieses Browsers (LLH-1839): der Seitenstart erkennt daran ein rotiertes Abo. Kein Endpunkt, kein Personenbezug; ausschalten entfernt ihn.',
  },
  {
    ort: 'localStorage lfh:ios-push:<benutzer>',
    datei: 'alarm/iosPush.ts',
    entscheidung: 'bleibt',
    grund:
      'Nur „diese Person hat hier iOS-Push gewählt“ und ob mit Absender und Wortlaut, damit ihre nächste Sitzung das Gerät samt Wahl wieder anmeldet; kein Inhalt, kein Token. Die Anmeldung liegt am Server.',
  },
  {
    ort: 'localStorage lfh:android-push:<benutzer>',
    datei: 'alarm/androidPush.ts',
    entscheidung: 'bleibt',
    grund:
      'Nur „diese Person hat in der Android-App Meldungen bei geschlossener App gewählt“ und ob mit Absender und Wortlaut, damit ihre nächste Sitzung das Gerät samt Wahl wieder anmeldet; kein Inhalt, kein Geheimnis. Kennung und Geheimnis hält die App im Keystore, die Anmeldung liegt am Server.',
  },
  {
    ort: 'localStorage lfh:ios-push-token',
    datei: 'alarm/iosPush.ts',
    entscheidung: 'bleibt',
    grund:
      'SHA-256 aus Kennung, Token und Schlüssel, die dieses Gerät zuletzt für iOS-Push angemeldet hat: der Seitenstart erkennt daran ein geändertes Token oder einen neuen Schlüssel. Weder Token noch Schlüssel, kein Personenbezug; ausschalten entfernt ihn.',
  },
  {
    ort: 'localStorage lfh:lagekarte:zeitachse-eingeklappt',
    datei: 'pages/lagekarte/SnapshotLeiste.tsx',
    entscheidung: 'bleibt',
    grund: 'Geräte-Einstellung der Lagekarte (Zeitachse), ohne Personenbezug.',
  },
  {
    ort: 'localStorage lfh:lagekarte:leiste-offen:*; lfh:lagekarte:leiste-ansicht; lfh:lagekarte:ebenen-gruppen; lfh:lagekarte:objekte-gruppen',
    datei: 'pages/lagekarte/leistenWahl.ts',
    entscheidung: 'bleibt',
    grund:
      'Geräte-Einstellung der Lagekarte (Leiste offen, zuletzt gewählte Ansicht, Gruppen des Ebenenbaums und der Objektliste offen/zu), ohne Personenbezug.',
  },
  {
    ort: 'localStorage lfh:lagekarte:fremdebenen-aus:<einsatz_id>',
    datei: 'pages/lagekarte/useFremdebenen.ts',
    entscheidung: 'bleibt',
    grund:
      'Geräte-Einstellung der Lagekarte: welche Fremdebenen dieser Arbeitsplatz ausgeblendet hat, nur deren Nummern je Einsatz, ohne Inhalt und ohne Personenbezug (LLH-2099).',
  },
  {
    ort: 'sessionStorage lfh:arbeitsmodus',
    datei: 'einsatz/arbeitsmodus.ts',
    entscheidung: 'bleibt',
    grund:
      'Arbeitsmodus dieses Tabs (LLH-2305): nur Einsatznummer und Modulschlüssel der Ansicht, ohne Inhalt und ohne Personenbezug.',
  },
  {
    ort: 'localStorage lfh:lagekarte:zeichen-zuletzt-v2; lfh:lagekarte:zeichen-zuletzt (Altschlüssel)',
    datei: 'pages/lagekarte/zuletztVerwendet.ts',
    entscheidung: 'bleibt',
    grund:
      'Zuletzt gewählte taktische Zeichen (Zeichenbeschreibungen), ohne Einsatzinhalt. Den Altschlüssel übernimmt und löscht das erste Lesen (LFH-836, D10).',
  },
  {
    ort: 'localStorage lfh:lagekarte:zeichen-angeheftet-v1',
    datei: 'pages/lagekarte/angeheftet.ts',
    entscheidung: 'bleibt',
    grund:
      'In der Schnellwahl angeheftete taktische Zeichen (bis vier Zeichenbeschreibungen), ohne Einsatzinhalt, Bezeichnung oder Ort (LLH-2577).',
  },
];

/** Freiwilliges Abmelden oder Sitzungsende (401) — nur das erste kostet die Entwürfe. */
export type AusgangsAnlass = 'abmelden' | 'sitzungsende';

/** Jeden Ort einzeln: ein Fehler (Kontingent, gesperrte Transaktion) darf die übrigen nicht
 *  stehen lassen und die Abmeldung nicht aufhalten. Was liegen bleibt, räumt der nächste Start
 *  als fremd oder abgelaufen nach (design.md D4). */
async function einzeln(schritte: Record<string, () => unknown>): Promise<void> {
  await Promise.all(
    Object.entries(schritte).map(async ([ort, schritt]) => {
      try {
        await schritt();
      } catch (e) {
        console.error(`Gerät räumen: ${ort} ließ sich nicht leeren`, e);
      }
    }),
  );
}

/** Was auf der Platte liegt (IndexedDB, `localStorage`) und bei jedem Ausgang geht. Nicht der
 *  Speicher des Tabs (`sessionStorage`, Arbeitsspeicher). */
const PLATTE: Record<string, () => unknown> = {
  personErfassungsQuittungen: personErfassungsQuittungenRaeumen,
  ortCache: ortCacheRaeumen,
  verpflegungsstelle: gemerkteStellenRaeumen,
  startlisteAusgeblendet: clearStartlisteAusgeblendet,
  stammdatenfeldZuletzt: zuletztRaeumen,
  queueZaehlerMerker: queueZaehlerMerkerRaeumen,
};

/** Was nur im Tab liegt (`sessionStorage`, Arbeitsspeicher) und bei jedem Ausgang geht. */
const TAB: Record<string, () => unknown> = {
  erfassungsSitzung: erfassungsSitzungRaeumen,
  alarmAusgeblendet: ausgeblendetRaeumen,
  // Absender, Wortlaut und Titel der Hinweise im Speicher des Tabs (LLH-1737, LLH-2686), kein
  // Speicherort.
  verlaufInhalt: inhalteRaeumen,
  listenGedaechtnis: listenGedaechtnisRaeumen,
  verlaufGedaechtnis: verlaufGedaechtnisRaeumen,
  rollGedaechtnis: rollGedaechtnisRaeumen,
  materialQuittung: materialQuittungenRaeumen,
};

/** Die Namen der Räumschritte, für den Guard (LLH-2012): jeder Ort `jeder-ausgang` nennt genau
 *  einen davon als `schritt`. */
export const RAEUMSCHRITTE: {
  readonly platte: readonly string[];
  readonly tab: readonly string[];
} = { platte: Object.keys(PLATTE), tab: Object.keys(TAB) };

/**
 * Der Weg hinaus (LFH-767, design.md D2): läuft nach `lagebildLoeschen` in `abmeldenLokal`.
 * Was der Server wieder liefern kann, geht bei jedem Anlass; die ETB-Entwürfe und die gemerkten
 * Unwetterwarnungen nur beim Abmelden. Wirft nie.
 */
export async function geraetRaeumen(anlass: AusgangsAnlass): Promise<void> {
  await einzeln({
    ...PLATTE,
    ...TAB,
    ...(anlass === 'abmelden'
      ? { etbEntwuerfe: entwuerfeRaeumen, unwetterwarnungen: () => clearWarnungen(() => true) }
      : {}),
  });
}

/**
 * Unterbrochene Sitzung im Betrieb (LLH-1770): nur die Platte geht sofort. Der Speicher des Tabs
 * bleibt, bis dieselbe Person sich wieder anmeldet oder die Frist den vollen Ausgang
 * (`geraetRaeumen('sitzungsende')`) auslöst — sonst stünde sie nach der Anmeldung nicht dort, wo
 * sie war. Wirft nie.
 */
export async function geraetPlatteRaeumen(): Promise<void> {
  await einzeln(PLATTE);
}

/**
 * Der Speicher des Tabs, wenn die unterbrochene Sitzung nicht mit derselben Person weitergeht
 * (LLH-1770): andere Person (Neuladen), Konflikt, SSO aus dem Dialog. Die Platte ist schon leer
 * (`geraetPlatteRaeumen`). Synchron — läuft unmittelbar vor einem Neuladen. Wirft nie.
 */
export function geraetTabRaeumen(): void {
  for (const [ort, schritt] of Object.entries(TAB)) {
    try {
      void schritt();
    } catch (e) {
      console.error(`Gerät räumen: ${ort} ließ sich nicht leeren`, e);
    }
  }
}

const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Nach Start und Anmeldung (LFH-767, design.md D4/D5): Mit bestätigter Person gehen fremde
 * Entwürfe und Quittungen; ohne Person nur, was länger als 24 h liegt. `instanz` ist die
 * Speicherkennung der Person (LLH-2205), soweit bekannt: Entwürfe einer anderen Instanz sind
 * fremd. `kontoErstelltAt` hält Altbestand eines gelöschten Kontos gleicher ID fern (LLH-2378).
 * Wirft nie.
 */
export async function geraetFuerBenutzerRaeumen(
  benutzerId: number | null,
  instanz?: string,
  jetzt: number = Date.now(),
  kontoErstelltAt?: string | null,
): Promise<void> {
  await einzeln({
    etbEntwuerfe: () => entwuerfeAufraeumen(benutzerId, jetzt, instanz, kontoErstelltAt),
    personErfassungsQuittungen: () => personErfassungsQuittungenAufraeumen(benutzerId, jetzt),
    unwetterwarnungen: () =>
      clearWarnungen((s) =>
        benutzerId === null
          ? Object.values(s.gedaechtnis).every((e) => e.gesehenAt < jetzt - TAG_MS)
          : s.benutzerId !== benutzerId,
      ),
  });
}
