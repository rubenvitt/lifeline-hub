import type { UeberlagerungQuelle } from './fachebenen';
import type { AbloesungStatus, EtbTyp, Funktionsansicht, GeraetAnzeige, QuelleArt } from './types';
import type { SchaedenFilter, SchadenSortierung } from './einsatzSchaden';

/**
 * Query-Key-Registry (LFH-122/307) mit zwei Hälften: `einsatzKeys` für alles unter einer
 * `einsatzId` und `globalKeys` für alles darüber (Mandant, Stammdaten-Kataloge, Instanz,
 * externe Quellen).
 *
 * `useEinsatzLiveStream` leitet Listener, Invalidierung UND den lagged-Vollabgleich aus
 * {@link EINSATZ_STREAM_EVENTS} ab, die Org-Ereignisse und den Org-Abgleich aus
 * {@link ORG_STREAM_EVENTS}/{@link ORG_LIVE_KEYS} (`live/orgListener.ts`, LFH-734); ein neues
 * Live-Modul ist EIN Eintrag hier. `queryKeys.guard.test.ts` verlangt, dass Prefixe nur hier als Literal vorkommen und
 * kein Inline-String-Array als Query-Key dient.
 */

/** Query-Key-Prefixe (erstes Element eines `[prefix, einsatzId, …]`-Keys). */
export const EINSATZ_KEYS = {
  uhs: 'einsatz-uhs',
  schaeden: 'einsatz-schaeden',
  // Fotos und Dateien an einem Schaden: eigener Prefix neben der Schadensliste, live über das
  // `schaden`-Ereignis.
  schadenAnhaenge: 'einsatz-schaden-anhaenge',
  // Schadenmarker für Lagekarte und Lage-Dashboard (LFH-931): schlanke Projektion ohne
  // Freitexte, eigener Prefix neben der Schadenliste, live über `schaden`.
  schadenMarker: 'einsatz-schaden-marker',
  // LFH-758: dasselbe an Tieren und UHS, live über `tier` bzw. `uhs`.
  tierAnhaenge: 'einsatz-tier-anhaenge',
  uhsAnhaenge: 'einsatz-uhs-anhaenge',
  // Zugriffsprotokoll der UHS-Dateien (nur Einsatzleitung), bewusst nicht live.
  uhsAnhangZugriffe: 'einsatz-uhs-anhang-zugriffe',
  fahrzeuge: 'einsatz-fahrzeuge',
  material: 'einsatz-material',
  // Letzte Bewegungen eines Postens (LLH-2536): eigener Prefix neben der Liste, live über
  // `material`. Er trägt, wer gebucht hat (Name einer Person), und bleibt deshalb von der Platte
  // eines Geräts fern, auch wenn die Liste dorthin darf.
  materialBewegungen: 'einsatz-material-bewegungen',
  tiere: 'einsatz-tiere',
  // Tiermarker der Lagekarte (LLH-2492): schlanke Projektion ohne Halter und Freitexte, eigener
  // Prefix neben der Tierliste, live über `tier`.
  tierMarker: 'einsatz-tier-marker',
  zonen: 'einsatz-zonen',
  freieZeichen: 'einsatz-freie-zeichen',
  gefahrengebiete: 'gefahrengebiete',
  gefahrenmatrix: 'gefahrenmatrix',
  einheiten: 'einsatz-einheiten',
  // Vorschau einer Einheiten-Vorlage im Einsatz (LLH-1049): eigener Prefix, damit sie NICHT mit
  // den Einheiten auf die Platte geht (Bilden nur mit Server); live über einheit/fahrzeug/personal.
  einheitAusVorlage: 'einsatz-einheit-aus-vorlage',
  fuehrungskraefte: 'einsatz-fuehrungskraefte',
  personal: 'einsatz-personal',
  abschnitte: 'einsatz-abschnitte',
  personen: 'einsatz-personen',
  // Personenauswahl ohne Freitexte (LFH-940): Picker, Sprungpalette, Chat-Bezug. Eigener Prefix,
  // live über `person`; im Lagebild offline wie die Vollliste (design.md D8).
  personenAuswahl: 'einsatz-personen-auswahl',
  lageberichte: 'einsatz-lageberichte',
  lagebericht: 'einsatz-lagebericht',
  // Bild-Anlagen (LFH-1028): eigener Prefix, live über `lagebericht` mit `anlagen`.
  lageberichtAnlagen: 'einsatz-lagebericht-anlagen',
  chatKanaele: 'einsatz-chat-kanaele',
  chatNachrichten: 'einsatz-chat-nachrichten',
  erinnerungen: 'einsatz-erinnerungen',
  auftraege: 'einsatz-auftraege',
  nachforderungen: 'einsatz-nachforderungen',
  // Rückmeldungen der Divera-Alarme des Einsatzes, nur als Zahl (LLH-2739), im Block „Erwartet“.
  alarmRueckmeldungen: 'einsatz-alarm-rueckmeldungen',
  // Übliche Arten der Organisation (LLH-1379): eigener Prefix, nicht live (zählt andere
  // Einsätze; ein Sub-Key unter `nachforderungen` holte sie bei jedem Ereignis neu) und nicht im
  // Lagebild offline (Wortlaut anderer Einsätze gehört nicht auf die Platte).
  nachforderungArten: 'einsatz-nachforderung-arten',
  // Kennungen der letzten 24 Stunden zum Koppeln der Ortung (LLH-2091): Abruf beim Öffnen des
  // Dialogs, nicht live (der Einwurf einer Kennung ist kein Einsatzereignis) und nicht im
  // Lagebild offline (Kennungen fremder Geräte gehören nicht auf die Platte).
  ortungKandidaten: 'einsatz-ortung-kandidaten',
  meldungen: 'einsatz-meldungen',
  // Vorschläge des Maschinen-Eingangs (LLH-2112): eigener Prefix, live über `meldung`, nicht im
  // Lagebild offline (unverifiziert, nach 12 h abgelaufen, ohne Netz nicht zu behandeln).
  meldungVorschlaege: 'einsatz-meldung-vorschlaege',
  lagemeldungen: 'einsatz-lagemeldungen',
  br: 'einsatz-br',
  brDetail: 'einsatz-br-detail',
  // Verlauf eines Raums (LLH-1095): eigener Prefix, lädt erst beim Aufklappen; live über
  // `bereitstellungsraum`, nicht auf der Platte.
  brVerlauf: 'einsatz-br-verlauf',
  // Erwartete Kräfte aus Nachforderungen mit Ziel = Raum (LLH-1387): eigener Prefix, lädt nur im
  // offenen Dialog „Eintreffen buchen“; live über `nachforderung` (Führung) und
  // `bereitstellungsraum` (eine Buchung am Gerät), nicht auf der Platte.
  brErwartet: 'einsatz-br-erwartet',
  // Stamm-Treffer zum Raum (LLH-1300): Einheiten-Vorlagen je Suchtext, lädt nur im offenen Dialog
  // „Eintreffen buchen“ ab drei Zeichen; live über `bereitstellungsraum` (eine Buchung bildet eine
  // Einheit, die dann kein Treffer mehr ist), nicht auf der Platte.
  brStammTreffer: 'einsatz-br-stamm-treffer',
  kartenbilder: 'einsatz-kartenbilder',
  // Fremdebenen der Lagekarte (LLH-2099): Liste und je Ebene das normierte GeoJSON.
  fremdebenen: 'einsatz-fremdebenen',
  fremdebeneDaten: 'einsatz-fremdebene-daten',
  etb: 'etb',
  befehle: 'einsatz-befehle',
  befehl: 'einsatz-befehl',
  befehlAnlagen: 'einsatz-befehl-anlagen',
  kartenAnsicht: 'einsatz-karten-ansicht',
  lageSnapshot: 'einsatz-lage-snapshot',
  // Lagebesprechung (LLH-1111): Stand und Verlauf unter EINEM Prefix, eigenes Ereignis.
  lagebesprechung: 'einsatz-lagebesprechung',
  // Fernmeldewesen (LLH-1180): Kommunikationsplan und Skizze unter EINEM Prefix, eigenes Ereignis.
  fernmeldewesen: 'einsatz-fernmeldewesen',
  // Modulzähler des Navigationsrahmens: hängt an jedem Ereignis, das die Liste eines gezählten
  // Moduls invalidiert (Vollständigkeit: `queryKeys.test.ts`).
  modulZaehler: 'einsatz-modul-zaehler',
  // Verdichtetes Lagebild des Lagemonitors (LFH-892): Zahlen ohne Personenbezug. Personen-
  // Ereignisse erreichen den Monitor nicht; er holt die Zahlen zusätzlich im Takt.
  lagemonitor: 'einsatz-lagemonitor',
  dokumente: 'einsatz-dokumente',
  // Dokumenten-Eingang (LLH-2292): Eingänge vor der Ablage, eigenes Ereignis.
  dokumentEingang: 'einsatz-dokument-eingang',
  abloesungen: 'einsatz-abloesungen',
  // Kräfte-Zeitachse (LFH-552): Perioden je Einheit/Person und Zeitachse einer Kraft unter EINEM
  // Prefix. Kein eigenes Live-Ereignis — jedes Ereignis entsteht in einer Transaktion, die
  // `einheit`, `personal`, `fahrzeug` oder `abloesung` ohnehin sendet.
  kraefteZeitachse: 'einsatz-kraefte-zeitachse',
  betreuung: 'einsatz-betreuung',
  // Storno-Stand einer Betreuungsstelle, wenn sie aus der Übersicht fällt (LLH-1832).
  betreuungsstelleStand: 'einsatz-betreuungsstelle-stand',
  // Registrierliste einer Betreuungsstelle (LLH-1612): eigener Prefix, damit sie NICHT mit der
  // Betreuung auf die Platte geht (Namen, Geburtsdaten, Unverträglichkeiten). Live über
  // `betreuung` (Registrieren, Abmelden) und `person` (Kostform, Verbleib, Storno).
  registrierliste: 'einsatz-registrierliste',
  // Registrierliste drucken (LLH-1616): Schnappschuss, nicht live, nicht auf der Platte.
  registrierlisteDruck: 'einsatz-registrierliste-druck',
  // Evakuierungsbezirke (LLH-1034): eigenes Modul neben der Betreuung, eigener Prefix.
  evakuierung: 'einsatz-evakuierung',
  verpflegung: 'einsatz-verpflegung',
  // Informationstelefon (LFH-554, seit i6k6mzed ein eigenes Modul): NICHT im Lagebild offline
  // (Personenbezug).
  infotelefon: 'einsatz-infotelefon',
  // Versandliste des Ausgangskorbs (LLH-2093), live über das `ausgang`-Ereignis.
  deliveries: 'einsatz-deliveries',
  // Einsatzkopf, live über das `einsatz`-Ereignis (LFH-555).
  einsatz: 'einsatz',
  // Eigene Anträge am Spiegel (LLH-1492, design.md D13): live über das `einsatz`-Ereignis (die
  // Zähler stehen im Kopf) und damit im Vollabgleich nach `lagged`, den der Spiegel je
  // übernommenem Paket meldet. Nicht im Lagebild offline: ohne Verbindung trägt die Warteschlange.
  antraege: 'einsatz-antraege',
  // Nicht übernommene Erfassungen am Spiegel (LLH-1646), live über `einsatz` (Zähler im Kopf).
  bruchstelle: 'einsatz-bruchstelle',
  // Eigene Führungsstelle (LFH-849): eigener Endpunkt, live über dasselbe `einsatz`-Ereignis.
  fuehrungsstelle: 'einsatz-fuehrungsstelle',
  // Führung je Einsatz (LLH-1491): Akte und Verlauf, live über das `einsatz`-Ereignis (jeder
  // Wechsel meldet den Kopf). Nicht im Lagebild offline: ohne Netz ändert sich die Führung hier
  // nur durch eigene Bedienung, und die braucht den Server.
  fuehrung: 'einsatz-fuehrung',
  // Programmpunkte der Veranstaltung (LLH-1570): eigener Endpunkt, live über das `einsatz`-Ereignis.
  programmpunkte: 'einsatz-programmpunkte',
  // Drehbuch und Besetzung der Übung samt Auswahlliste (LLH-2716), live über das
  // `einsatz`-Ereignis (Vorbereiten und Zuordnen melden den Kopf).
  uebung: 'einsatz-uebung',
  // Nicht live über SSE getrieben (siehe NICHT_LIVE_KEYS + Guard-Test):
  einstellungen: 'einsatz-einstellungen',
  // Speicherbelegung (LLH-2459): eigener Prefix, weil `einstellungen` im Lagebild offline liegt
  // und die Liste der größten Dateien Dateinamen trägt (Patientenfotos, LFH-767). Nicht live.
  speicherBelegung: 'einsatz-speicher-belegung',
  mitglieder: 'einsatz-mitglieder',
  // Personen, die die Einsatzleitung aufnehmen kann (LFH-1141): eigener Prefix, damit die
  // Klassifizierung je Prefix eindeutig bleibt; Schreiben im Zugriff invalidiert beide.
  mitgliedAuswahl: 'einsatz-mitglieder-auswahl',
  // Kandidaten des Notwegs zur Einsatzleitung (LLH-2283): eigener Prefix wie `mitgliedAuswahl`.
  einsatzleitungKandidaten: 'einsatz-einsatzleitung-kandidaten',
  sprechgruppen: 'einsatz-sprechgruppen',
  modulOverrides: 'einsatz-modul-overrides',
  // Modul-Vorgaben der Einsatz-Org (LLH-1183), für den Editor „Module“.
  modulVorgaben: 'einsatz-modul-vorgaben',
  // Offene Punkte vor dem Einsatzabschluss (LLH-1814): ein Abruf beim Öffnen des Dialogs. Nicht
  // im Lagebild offline: ohne Netz schließt niemand ab.
  abschlussPruefung: 'einsatz-abschluss-pruefung',
  // Helferstunden nach dem Abschluss (LLH-2115): Namen und Zeiten je Person, nicht live, nicht
  // im Lagebild offline. Der Key trägt den Abschlusszeitpunkt.
  helferstunden: 'einsatz-helferstunden',
  // Gerätekopplungen der Einsatzleitung (LFH-892).
  geraete: 'einsatz-geraete',
  // Helfer-Übersicht der Einsatzleitung (Helfer-App): Einladung und Helfer-Kopplungen, live über
  // `helfer` (nur an die Einsatzleitung).
  helfer: 'einsatz-helfer',
  // Helfer-Alarme des Einsatzes (LLH-2567): live über `helfer` mit `helfer_alarm_id`.
  helferAlarme: 'einsatz-helfer-alarme',
  // Erreichbare Geräte je Gruppe vor dem Auslösen (LLH-2567): gelesen beim Öffnen des Dialogs.
  helferAlarmErreichbarkeit: 'einsatz-helfer-alarm-erreichbarkeit',
  // Ob die Org ein Sprachmodell angebunden hat (LLH-2308). Nicht live: ein Abruf je Seite.
  sprachmodell: 'einsatz-sprachmodell',
  // Empfänger der Zusammenfassung und Namen im Text (LLH-2334). Nicht live: Links und Anbindungen
  // melden kein Ereignis an die Lageberichte; gelesen mit der Seite und beim Öffnen der Rückfrage.
  lageberichtAussen: 'einsatz-lagebericht-aussen',
  // Freigaben für Anbindungen (Maschinenzugänge) an diesem Einsatz (LLH-1638), Seite der Geräte.
  anbindungen: 'einsatz-anbindungen',
  // Links auf das Lagebild für Externe (LLH-1496), Seite der Geräte.
  lagebildFreigaben: 'einsatz-lagebild-freigaben',
  // Effektive Modulfreigaben des angemeldeten Benutzers (LFH-669); daraus liest das Modul-Gate.
  modulFreigaben: 'einsatz-modul-freigaben',
  // Verlauf der eigenen Benachrichtigungen samt ungelesenen Eingängen (LLH-1143): Knopf
  // „Eingänge“, Tab-Titel und App-Badge lesen denselben Key.
  benachrichtigungVerlauf: 'einsatz-benachrichtigung-verlauf',
  // Offene eigene Alarme, auch gesehene, und die laufenden Übernahmen (Lebenslinie, Regeln 21/22).
  alarme: 'einsatz-alarme',
  uebernahmen: 'einsatz-uebernahmen',
  // Vorgabe je Funktion am Einsatz (LLH-1421), live über das `einsatz`-Ereignis.
  benachrichtigungVorgaben: 'einsatz-benachrichtigung-vorgaben',
  ortVorschau: 'ort-vorschau',
  // Auf dem Gerät dekodierte HEIC-Vorschau eines Anhangs (LFH-759): Object-URLs, die
  // `erzeugeQueryClient` beim Verlassen des Caches freigibt.
  anhangHeicVorschau: 'einsatz-anhang-heic-vorschau',
  // Adresssuche der Lagekarte (LFH-638): Suchtext → Treffer des Geocoders.
  ortSuche: 'ort-suche',
  // Ortssuche des Ortsfelds im Einsatz (LFH-1175): andere Route, eigenes Fach.
  einsatzortSuche: 'einsatzort-suche',
  // Singular-Detail-Keys: der SSE-Fan-out invalidiert die Listen-Prefixe, nicht diese (eigenes
  // erstes Element, kein Prefix-Match). Bewusst NICHT_LIVE.
  uhsDetail: 'einsatz-uhs-detail',
  // Plan einer UHS (LFH-999): Object-URL des Bildes, Key mit sha256. Eigener Prefix statt
  // Sub-Key des Details: das `uhs`-Ereignis invalidiert das Detail, ein Sub-Key lüde das
  // unveränderte Bild bei jedem Ereignis neu.
  uhsPlanBild: 'einsatz-uhs-plan-bild',
  person: 'einsatz-person',
  // Storno-Stand der offenen Detailseite (LLH-1832): protokollfrei und live, das Detail nicht.
  personStand: 'einsatz-person-stand',
  personAudit: 'einsatz-person-audit',
  // Zugriffe auf die ganze Personenliste (LFH-916): eigener Prefix, unter `personen` zöge ihn
  // jedes `person`-Ereignis per Präfix mit.
  personenListenzugriffe: 'einsatz-personen-listenzugriffe',
  // Auswahl „Bestätigt von“ am UHS-Gerät (LFH-1046): eigener Prefix, unter `personen` zöge ihn
  // jedes `person`-Ereignis mit; das Personal liefert dem Gerät kein Ereignis.
  personenBestaetiger: 'einsatz-personen-bestaetiger',
  // Vorschläge zum Rettungsmittel der Verbleib-Maske (LLH-1332): eigener Prefix, live über
  // `person` (bisher verwendete) und `fahrzeug` (Fahrzeuge im Einsatz).
  personenTransportmittel: 'einsatz-personen-transportmittel',
  // Krankenhäuser als Ziel eines Transports (LLH-2551): Org-Katalog, einsatzbezogen gelesen.
  personenKrankenhaeuser: 'einsatz-personen-krankenhaeuser',
  // Wahl der versorgenden Einheit (LLH-1567): eigener Prefix, live über `einheit`.
  personenEinheiten: 'einsatz-personen-einheiten',
  // Ziel „Zur UHS“ am Einheitengerät (LLH-1580): eigener Prefix, live über `uhs` (das Gerät selbst
  // bekommt `uhs` nicht und lädt beim Öffnen des Kontakts neu).
  personenUhs: 'einsatz-personen-uhs',
  // Fotos und Dateien an einer Person (LFH-757): live über das `person`-Ereignis. Nicht im
  // Lagebild offline (Patientenfotos und ihre Dateinamen bleiben vom Gerät fern, LFH-767).
  personAnhaenge: 'einsatz-person-anhaenge',
  tier: 'einsatz-tier',
  schaden: 'einsatz-schaden',
  // Snapshot-Dokument: eigener Prefix, damit die Listen-Invalidierung (`lage_snapshot`) die
  // unveränderlichen Dokumente nicht per Prefix mit-refetcht.
  lageSnapshotDokument: 'einsatz-lage-snapshot-dokument',
  // Eingefrorener Inhalt einer Fremdebene eines Stands (LLH-2130): unter seinem Hash unveränderlich,
  // nicht im Lagebild offline wie das Dokument.
  lageSnapshotFremdebeneDaten: 'einsatz-lage-snapshot-fremdebene-daten',
  // Maßgebliche Pegel mit Messung: kein Live-Event, 5-min-Nachfrage.
  pegel: 'einsatz-pegel',
  // Wetter am Einsatzort: DWD-Warnungen + Vorhersage, kein Live-Event.
  wetter: 'einsatz-wetter',
  // ETB-Druckansicht: Schnappschuss, eigener Prefix außerhalb von `etb`.
  etbDruck: 'einsatz-etb-druck',
  // Druck der Modul-Listen (LFH-727): Schnappschüsse, eigene Prefixe außerhalb der Listen.
  personenDruck: 'einsatz-personen-druck',
  // PASS-Liste (LLH-1198): Schnappschuss wie der Personendruck, eigener Prefix.
  passListeDruck: 'einsatz-pass-liste-druck',
  // Anmeldeliste (LLH-2552): Schnappschuss wie der Personendruck, eigener Prefix.
  anmeldelisteDruck: 'einsatz-anmeldeliste-druck',
  tiereDruck: 'einsatz-tiere-druck',
  schaedenDruck: 'einsatz-schaeden-druck',
  // Einsatzbericht: ein Schnappschuss über alle Quellen (LFH-726).
  einsatzberichtDruck: 'einsatz-einsatzbericht-druck',
  // Einsatzakte: ein Schnappschuss über alle Kapitel (LLH-1835).
  einsatzakteDruck: 'einsatz-einsatzakte-druck',
  // Auftragsdruck: ein Auftrag als Schnappschuss, eigener Prefix außerhalb von `auftraege` (LLH-1171).
  auftragDruck: 'einsatz-auftrag-druck',
  // Druckansicht einer Person: Schnappschuss, eigener Prefix außerhalb von `person` (LLH-1120).
  personDruck: 'einsatz-person-druck',
  // Druckansicht des Schichtplans: Schnappschuss, eigener Prefix außerhalb von `abloesungen` (LLH-1557).
  schichtplanDruck: 'einsatz-schichtplan-druck',
} as const;

export type EinsatzKey = (typeof EINSATZ_KEYS)[keyof typeof EINSATZ_KEYS];

/** Wessen Meldereihe ein Verlauf trägt: Standmeldungen eines Bezirks (Modul Evakuierung) oder
 *  Belegungsmeldungen einer Stelle (Modul Betreuung). */
export type BetreuungVerlaufArt = 'bezirk' | 'stelle';

/**
 * Wire-Event-Name (SSE `type`) → die Query-Key-Prefixe, die das Event invalidiert.
 * NICHT enthalten:
 * - `sofortmeldung`: im Hook, invalidiert die `meldung`-Keys, aber nicht im lagged-Fan-out
 *   (Ton und Toast trägt die Benachrichtigung, design.md D5).
 * - `lagged`: rein abgeleitet (Union aller Keys hier, dedupliziert) → im Hook.
 */
export const EINSATZ_STREAM_EVENTS = {
  // Ablegen und Entfernen einer UHS-Datei verteilen `uhs` (LFH-758). Das Detail trägt die Plätze
  // und ist live, weil der UHS-Laptop den Grundriss offen hält, den die Einsatzleitung ändert
  // (LFH-892).
  uhs: [
    EINSATZ_KEYS.uhs,
    EINSATZ_KEYS.uhsDetail,
    EINSATZ_KEYS.uhsAnhaenge,
    EINSATZ_KEYS.lagemonitor,
    // Ziel „Zur UHS“ am Einheitengerät (LLH-1580).
    EINSATZ_KEYS.personenUhs,
  ],
  // Ablegen und Entfernen einer Datei verteilen `schaden`; die Anhangliste der Detailseite hängt
  // deshalb mit daran. Gezielt (Zeile, Anhangliste) ordnet {@link EINSATZ_STREAM_ZIELE} zu.
  // Das Detail ist live (LLH-1832, Storno-Sperre); sein Abruf schreibt kein Protokoll.
  schaden: [
    EINSATZ_KEYS.schaeden,
    EINSATZ_KEYS.schadenMarker,
    EINSATZ_KEYS.schadenAnhaenge,
    EINSATZ_KEYS.schaden,
  ],
  // Der Status einer Einheit ist aus ihren Fahrzeugen abgeleitet.
  // Ein markierter Fahrzeugstatus schreibt die Zeitachse seiner Einheit (LFH-552).
  fahrzeug: [
    EINSATZ_KEYS.fahrzeuge,
    EINSATZ_KEYS.einheiten,
    EINSATZ_KEYS.modulZaehler,
    EINSATZ_KEYS.kraefteZeitachse,
    // Der Zustand jedes Fahrzeugs einer Vorlage im Einsatz (LLH-1049).
    EINSATZ_KEYS.einheitAusVorlage,
    // „Im Einsatz“ der Verbleib-Maske (LLH-1332).
    EINSATZ_KEYS.personenTransportmittel,
  ],
  // Das UHS-Detail trägt das dort verortete Material (LFH-892).
  // Eine Bewegung schreibt die Liste und die letzten Bewegungen ihres Postens (LLH-2536).
  material: [EINSATZ_KEYS.material, EINSATZ_KEYS.uhsDetail, EINSATZ_KEYS.materialBewegungen],
  // Ablegen und Entfernen einer Tier-Datei verteilen `tier` (LFH-758).
  // Das Detail ist live (LLH-1832, Storno-Sperre); sein Abruf schreibt kein Protokoll.
  tier: [EINSATZ_KEYS.tiere, EINSATZ_KEYS.tierMarker, EINSATZ_KEYS.tierAnhaenge, EINSATZ_KEYS.tier],
  // Der Lagemonitor zeigt die Gefahrenzonen aus seinem Lagebild (LLH-1153).
  lage_zone: [EINSATZ_KEYS.zonen, EINSATZ_KEYS.gefahrengebiete, EINSATZ_KEYS.lagemonitor],
  freies_zeichen: [EINSATZ_KEYS.freieZeichen],
  // Warnstufe, Bestätigung und Name eines Gebiets stehen im Lagebild des Monitors (LLH-1746).
  gefahr: [EINSATZ_KEYS.gefahrenmatrix, EINSATZ_KEYS.gefahrengebiete, EINSATZ_KEYS.lagemonitor],
  einheit: [
    EINSATZ_KEYS.einheiten,
    EINSATZ_KEYS.fuehrungskraefte,
    // Mitglieder-Zuordnungen an Einheiten betreffen auch Personal-, Fahrzeug- und Material-Listen.
    EINSATZ_KEYS.personal,
    EINSATZ_KEYS.fahrzeuge,
    EINSATZ_KEYS.material,
    EINSATZ_KEYS.modulZaehler,
    // Ablösungsschichten tragen den Einheitsnamen per Join, und das Auflösen einer Einheit entfernt
    // ihre Schichten; beides feuert nur `einheit`.
    EINSATZ_KEYS.abloesungen,
    // Handstatus, Nachtrag und Streichung an einer Einheit (LFH-552).
    EINSATZ_KEYS.kraefteZeitachse,
    EINSATZ_KEYS.lagemonitor,
    // „in «2. Zug»“ an den Kräften einer Vorlage (LLH-1049).
    EINSATZ_KEYS.einheitAusVorlage,
    // Die Empfängerliste der Verpflegung ist eine Projektion der Einheiten in
    // `GET …/catering` (LLH-1055 D4); der Server verteilt `einheit` dafür auch an Leser der
    // Verpflegung.
    EINSATZ_KEYS.verpflegung,
    // Wahl der versorgenden Einheit (LLH-1567): Name, Abschnitt, Auflösen.
    EINSATZ_KEYS.personenEinheiten,
  ],
  // Abschnittsname und -liste speisen die Rhythmus-Vorgaben der Ablösung; Bezirke,
  // Betreuungsstellen, die BR-Liste, Einheiten und Dokumente tragen den Abschnittsnamen per Join.
  // Leser ohne Modul `einsatzabschnitte` bekommen dieses Ereignis nicht; für sie meldet der Server
  // beim Umbenennen und Auflösen die betroffenen Räume, Stellen, Bezirke, Einheiten und Dokumente
  // mit deren eigenem Ereignis, die Ablösung bei jedem Anlegen, Umbenennen und Auflösen
  // (LLH-1291, LLH-1501).
  abschnitt: [
    EINSATZ_KEYS.abschnitte,
    EINSATZ_KEYS.fuehrungskraefte,
    EINSATZ_KEYS.modulZaehler,
    EINSATZ_KEYS.abloesungen,
    EINSATZ_KEYS.betreuung,
    EINSATZ_KEYS.evakuierung,
    // „Abschnitt“ an der Einheit, etwa in der Vorschau der Kräfte und am FMS-Tableau (LLH-1501).
    EINSATZ_KEYS.einheiten,
    // Bezug „Abschnitt“ eines Dokuments (LLH-1501).
    EINSATZ_KEYS.dokumente,
    // Abschnittsflächen im Lagebild des Lagemonitors (LLH-1153).
    EINSATZ_KEYS.lagemonitor,
    // Die BR-Liste trägt den Abschnittsnamen per Join (LLH-1095).
    EINSATZ_KEYS.br,
    // Abschnitte als Empfänger und Abschnittsnamen der Einheiten in der Empfängerliste der
    // Verpflegung (LLH-1055 D4).
    EINSATZ_KEYS.verpflegung,
  ],
  // Betroffene Personen (Modul `personen`); `personal` ist ein eigenes Ereignis. Die
  // Betreuungsübersicht trägt „davon namentlich n“ je Stelle, das sich mit jedem Verbleib ändert.
  // Kein zweites Server-Ereignis: `person` erreicht nur Leser mit Personenrecht, und nur die sehen
  // die Zahl.
  // Ablegen und Entfernen einer Datei an einer Person verteilen `person` (LFH-757); die
  // Anhangliste hängt mit daran. Das Detail (`person`) bleibt NICHT live: jeder Abruf schreibt
  // eine Audit-Zeile, die Liste der Anhänge schreibt keine. Live ist stattdessen sein Stand
  // (`personStand`, LLH-1832), der protokollfrei sagt, ob die Person storniert ist.
  person: [
    EINSATZ_KEYS.personen,
    EINSATZ_KEYS.personenAuswahl,
    EINSATZ_KEYS.modulZaehler,
    EINSATZ_KEYS.betreuung,
    EINSATZ_KEYS.personAnhaenge,
    EINSATZ_KEYS.personenTransportmittel,
    // Registrierliste (LLH-1612): Kostform, Verbleib oder Storno einer Person ändert sie.
    EINSATZ_KEYS.registrierliste,
    EINSATZ_KEYS.personStand,
    EINSATZ_KEYS.alarme,
    EINSATZ_KEYS.uebernahmen,
  ],
  // Disponiertes Personal (Modul `personal`) — die Zuordnung wirkt zugleich auf
  // Einheiten-/Abschnittsführung und die Führungskräfte-Sicht der Lagekarte.
  personal: [
    EINSATZ_KEYS.personal,
    EINSATZ_KEYS.einheiten,
    EINSATZ_KEYS.abschnitte,
    EINSATZ_KEYS.fuehrungskraefte,
    EINSATZ_KEYS.modulZaehler,
    // Statuswechsel, Nachtrag, Streichung und Fan-out an einer Person (LFH-552).
    EINSATZ_KEYS.kraefteZeitachse,
    EINSATZ_KEYS.lagemonitor,
    // Die Stärke einer UHS zählt die Positionen ihrer Kräfte (LFH-1045): eine geänderte Position
    // oder eine entlassene Kraft ändert Liste und Detail der UHS.
    EINSATZ_KEYS.uhs,
    EINSATZ_KEYS.uhsDetail,
    // Der Zustand jeder Person einer Vorlage im Einsatz (LLH-1049).
    EINSATZ_KEYS.einheitAusVorlage,
  ],
  lagebericht: [
    EINSATZ_KEYS.lageberichte,
    EINSATZ_KEYS.lagebericht,
    EINSATZ_KEYS.lageberichtAnlagen,
  ],
  chat: [EINSATZ_KEYS.chatKanaele, EINSATZ_KEYS.chatNachrichten, EINSATZ_KEYS.modulZaehler],
  erinnerung: [EINSATZ_KEYS.erinnerungen, EINSATZ_KEYS.modulZaehler],
  // Erledigen und Übernehmen eines Alarms senden kein eigenes Ereignis, sondern das ihrer Sache:
  // Deshalb hängen `alarme` und `uebernahmen` an Meldung, Auftrag, Ablösung und Person.
  auftrag: [
    EINSATZ_KEYS.auftraege,
    EINSATZ_KEYS.modulZaehler,
    EINSATZ_KEYS.alarme,
    EINSATZ_KEYS.uebernahmen,
  ],
  // Der Modulzähler zählt die offenen Nachforderungen je Stufe (LLH-1078).
  // Erwartete Kräfte eines Raums lesen Status, Zusage und Verweise (LLH-1387).
  nachforderung: [EINSATZ_KEYS.nachforderungen, EINSATZ_KEYS.brErwartet, EINSATZ_KEYS.modulZaehler],
  meldung: [
    EINSATZ_KEYS.meldungen,
    EINSATZ_KEYS.lagemeldungen,
    EINSATZ_KEYS.modulZaehler,
    EINSATZ_KEYS.alarme,
    EINSATZ_KEYS.uebernahmen,
  ],
  // Offene Vorschläge von Fremdsystemen (LLH-2180): neue kommen gebündelt, höchstens zwei je 5 s.
  meldung_vorschlag: [EINSATZ_KEYS.meldungVorschlaege, EINSATZ_KEYS.modulZaehler],
  // Liste + Detail + Verlauf (Prefix-Match: ['einsatz-br-detail', einsatzId] trifft alle brIds).
  bereitstellungsraum: [
    EINSATZ_KEYS.br,
    EINSATZ_KEYS.brDetail,
    EINSATZ_KEYS.brVerlauf,
    EINSATZ_KEYS.brErwartet,
    EINSATZ_KEYS.brStammTreffer,
  ],
  karte_bild: [EINSATZ_KEYS.kartenbilder],
  karte_fremdebene: [EINSATZ_KEYS.fremdebenen, EINSATZ_KEYS.fremdebeneDaten],
  // Prefix-Match deckt ['etb', einsatzId, filter] mit ab.
  etb: [EINSATZ_KEYS.etb, EINSATZ_KEYS.modulZaehler],
  // Invalidiert Befehls-Liste UND -Detail (Prefix-Match trifft alle befehlIds).
  befehl: [EINSATZ_KEYS.befehle, EINSATZ_KEYS.befehl, EINSATZ_KEYS.befehlAnlagen],
  // „Für den Einsatz speichern“ aktualisiert den Ansichts-Switcher aller Betrachter.
  karten_ansicht: [EINSATZ_KEYS.kartenAnsicht],
  lage_snapshot: [EINSATZ_KEYS.lageSnapshot],
  // Mitgliederliste (i6k6mzed, design.md D2): Aufnahme, Rolle, Führungsfunktion, Entfernen. Aus ihr
  // lösen Aufträge und Erinnerungen an ein Sachgebiet zur Lesezeit auf (LFH-549), Organigramm,
  // Fernmeldeskizze und Kommunikationsplan lesen sie direkt. Aufträge und Erinnerungen sind
  // gezählte Listen, deshalb geht der Modulzähler mit (Regel aus `queryKeys.test.ts`), auch wenn
  // sich die Zahl hier nicht ändert. Den Kopf (`meine_*`) frischt das zugleich verteilte `einsatz`.
  // Helfer-App: Einlösen, Bestätigen, Ablehnen, Abmelden, Verlängern, Pause und (höchstens alle
  // 30 s) eine neue Position eines Helfers. Der Server schickt es nur an die Einsatzleitung.
  // Dazu der Stand eines Helfer-Alarms (LLH-2567): Auslösen, übergeben, gesehen, zugestellt,
  // Antwort, Ende.
  helfer: [EINSATZ_KEYS.helfer, EINSATZ_KEYS.helferAlarme],
  mitglieder: [
    EINSATZ_KEYS.mitglieder,
    EINSATZ_KEYS.auftraege,
    EINSATZ_KEYS.erinnerungen,
    EINSATZ_KEYS.modulZaehler,
  ],
  // Lagebesprechung (LLH-1111): Stand und Verlauf unter EINEM Prefix. Kein Modulzähler (das Modul
  // zählt nichts); der ETB-Nachweis des Abschlusses kommt über das eigene `etb`-Ereignis.
  lagebesprechung: [EINSATZ_KEYS.lagebesprechung],
  // Fernmeldewesen (LLH-1180): Kommunikationsplan und Skizze. Kein Modulzähler (das Modul zählt
  // nichts); die Besetzung im Nebentext kommt über `mitglieder`.
  fernmeldewesen: [EINSATZ_KEYS.fernmeldewesen],
  // Eine einsatzlokale Sprechgruppe (LLH-2413): ihr Name steht in der Sprechgruppenliste und in
  // allen Listen, die sie anzeigen (Abschnitte, Einheiten, Führungsstelle, Kommunikationsplan).
  // Einheiten und Abschnitte sind gezählte Listen, deshalb hängt der Modulzähler mit dran.
  sprechgruppe: [
    EINSATZ_KEYS.sprechgruppen,
    EINSATZ_KEYS.fernmeldewesen,
    EINSATZ_KEYS.einheiten,
    EINSATZ_KEYS.abschnitte,
    EINSATZ_KEYS.fuehrungsstelle,
    EINSATZ_KEYS.modulZaehler,
  ],
  // Der ETB-Nachweis kommt über das eigene `etb`-Ereignis.
  dokument: [EINSATZ_KEYS.dokumente, EINSATZ_KEYS.modulZaehler],
  // Der Eingang ist keine gezählte Liste; die Übernahme sendet zusätzlich `dokument`.
  dokument_eingang: [EINSATZ_KEYS.dokumentEingang],
  // Schichten und Rhythmus-Vorgaben hängen unter EINEM Prefix (Sub-Keys 'liste'/'vorgaben'). Trägt
  // das Ereignis `art`, stammt es vom Scheduler; alarmiert wird über die Benachrichtigung.
  // Der Vollzug beendet die Einsatzperiode der abgelösten Einheit (LFH-552).
  abloesung: [
    EINSATZ_KEYS.abloesungen,
    EINSATZ_KEYS.kraefteZeitachse,
    EINSATZ_KEYS.alarme,
    EINSATZ_KEYS.uebernahmen,
  ],
  // Stellen und ihre Meldereihen unter EINEM Prefix, damit ein Ereignis Übersicht und Kopfzahl
  // trifft. Nutzlast nur Kennungen. Den Modulzähler rechnet der Client aus der Übersicht
  // (`ClientZaehlerQuelle`), er hängt am selben Prefix. Dazu die Verpflegung (LLH-1295): ihre
  // Empfängerliste trägt die Betreuungsstellen, und ein Storno löst den Bezug von Ausgaben.
  // Registrieren und Abmelden (LLH-1612) senden `betreuung` mit der Stelle: die Registrierliste
  // hängt mit daran.
  betreuung: [
    EINSATZ_KEYS.betreuung,
    EINSATZ_KEYS.verpflegung,
    EINSATZ_KEYS.registrierliste,
    EINSATZ_KEYS.betreuungsstelleStand,
  ],
  // Bezirke und ihre Standreihen (LLH-1034), wie `betreuung`. Die Kennzahl „Evakuiert“ und der
  // Modulzähler lesen dieselbe Übersicht.
  evakuierung: [EINSATZ_KEYS.evakuierung],
  // Zeitfenster samt Deckung und Ausgaben unter EINEM Prefix. Kein Fan-out von `nachforderung`:
  // das DTO trägt nur die Kennung.
  verpflegung: [EINSATZ_KEYS.verpflegung],
  // Einsatzkopf (LFH-555). Der Stand der Lagebesprechung liefert den Termin der nächsten
  // Lagebesprechung aus derselben Spalte mit (LFH-46, Entscheidung 11; LLH-1111), deshalb hängt er
  // hier mit dran: eine Terminwahrheit, zwei Caches. `lagekennzahlen` lösen es aus, aber nur beim Umschalten einer
  // Kennzahl, nicht bei jeder Pegel- oder Bezirksänderung (LFH-855). Eine Änderung der
  // Mitgliedschaft (`meine_*`, LFH-854, i6k6mzed) löst es aus, daneben `mitglieder`. Die eigene
  // Führungsstelle (LFH-849) meldet ihre Änderung über dasselbe Ereignis.
  // Die Vorgabe je Funktion (LLH-1421, design.md D4) meldet ihr Setzen über dasselbe Ereignis.
  einsatz: [
    EINSATZ_KEYS.einsatz,
    EINSATZ_KEYS.lagebesprechung,
    EINSATZ_KEYS.fuehrungsstelle,
    // Führung je Einsatz (LLH-1491): jeder Wechsel meldet den Kopf.
    EINSATZ_KEYS.fuehrung,
    EINSATZ_KEYS.benachrichtigungVorgaben,
    // Programmpunkte (LLH-1570) melden ihre Änderung über dasselbe Ereignis; der Lagemonitor
    // zeigt die nächsten davon.
    EINSATZ_KEYS.programmpunkte,
    EINSATZ_KEYS.lagemonitor,
    // Drehbuch und Besetzung der Übung (LLH-2716).
    EINSATZ_KEYS.uebung,
    // Anträge am Spiegel (LLH-1492): ihre Zähler stehen im Kopf, ein Abgleich meldet `lagged`.
    EINSATZ_KEYS.antraege,
    // Die Bruchstelle (LLH-1646): Stellen und Verwerfen melden den Kopf.
    EINSATZ_KEYS.bruchstelle,
    // Ein Abschluss lässt nur noch ungesehene Alarme offen.
    EINSATZ_KEYS.alarme,
    // Neue Zahlen der Divera-Rückmeldungen (LLH-2739) melden sich über dasselbe Ereignis.
    EINSATZ_KEYS.alarmRueckmeldungen,
  ],
  // Anrufe des Moduls Informationstelefon; der Server gatet das Ereignis nach `infotelefon`.
  infotelefon: [EINSATZ_KEYS.infotelefon],
  // Versandliste an Lagebericht, Befehl und Nachforderung (LLH-2093); der Server gatet das
  // Ereignis nach den drei Modulen der Quellen.
  ausgang: [EINSATZ_KEYS.deliveries],
} as const satisfies Record<string, readonly EinsatzKey[]>;

export type EinsatzStreamEvent = keyof typeof EINSATZ_STREAM_EVENTS;

/** Listen, die ein Live-Ereignis zeilenweise abgleicht (`live/zeilenAbgleich.ts`, LFH-931;
 *  Personen seit LLH-1682). */
export type ZeilenZiel = 'schaeden' | 'personen';

/** Ein gezielter Abgleich: einen Key (samt Prefix-Match) oder eine Zeile einer Liste. */
export type LiveAbgleich =
  | { readonly art: 'key'; readonly key: readonly unknown[] }
  | { readonly art: 'zeile'; readonly ziel: ZeilenZiel; readonly id: number };

type LivePayload = Readonly<Record<string, unknown>>;

const kennung = (p: LivePayload, feld: string): number | null =>
  typeof p[feld] === 'number' ? p[feld] : null;

const key = (k: readonly unknown[]): LiveAbgleich => ({ art: 'key', key: k });

/** Dokument mit Kopfliste (LFH-931, design.md D2): `nur_inhalt` heißt, der PATCH hat nur
 *  Abschnitte geändert; dann bleibt die Kopfliste, und nur das Detail dieser Kennung gleicht ab. */
const dokument =
  (
    feld: string,
    liste: readonly unknown[],
    detail: (id: number) => readonly unknown[],
    anlagen?: (id: number) => readonly unknown[],
  ) =>
  (p: LivePayload): readonly LiveAbgleich[] | null => {
    const id = kennung(p, feld);
    if (id === null) return null;
    // `anlagen` (LFH-1028): nur die Anlagen dieses Dokuments; Kopf und Text bleiben.
    if (p.anlagen === true && anlagen) return [key(anlagen(id))];
    return p.nur_inhalt === true ? [key(detail(id))] : [key(liste), key(detail(id))];
  };

/**
 * Gezielte Zuordnung nach Payload (LFH-931, Spec `live-abgleich`, design.md D4): Wire-Event →
 * Funktion von Payload und Einsatz auf die Abgleiche, die dieses Objekt betrifft. `null` (Kennung
 * fehlt, etwa beim Purge) fällt auf die Prefixe aus {@link EINSATZ_STREAM_EVENTS} zurück, die
 * auch `lagged` und jeder Wiederaufbau ohne Nachlieferung abgleichen.
 */
export const EINSATZ_STREAM_ZIELE: Partial<
  Record<EinsatzStreamEvent, (p: LivePayload, einsatzId: number) => readonly LiveAbgleich[] | null>
> = {
  lagebericht: (p, e) =>
    dokument(
      'lagebericht_id',
      einsatzKeys.lageberichte(e),
      (id) => einsatzKeys.lagebericht(e, id),
      (id) => einsatzKeys.lageberichtAnlagen(e, id),
    )(p),
  befehl: (p, e) =>
    dokument(
      'befehl_id',
      einsatzKeys.befehle(e),
      (id) => einsatzKeys.befehl(e, id),
      (id) => einsatzKeys.befehlAnlagen(e, id),
    )(p),
  // `anhang`: eine Datei am Schaden; Liste und Marker tragen davon nichts.
  schaden: (p, e) => {
    const sid = kennung(p, 'schaden_id');
    if (sid === null) return null;
    if (p.anhang === true) return [key(einsatzKeys.schadenAnhaenge(e, sid))];
    return [
      { art: 'zeile', ziel: 'schaeden', id: sid },
      key(einsatzKeys.schaden(e, sid)),
      key(einsatzKeys.schaedenGeschaedigtAlle(e)),
      key(einsatzKeys.schaedenKennzahlenAlle(e)),
    ];
  },
  // LLH-1682: Liste, Auswahl und Betroffene je Stelle zeilenweise über die nicht protokollierte
  // Zeilen-Route; die übrigen Abnehmer des Ereignisses wie bisher, die Anhänge nur dieser Person.
  person: (p, e) => {
    const pid = kennung(p, 'person_id');
    if (pid === null) return null;
    return [
      { art: 'zeile', ziel: 'personen', id: pid },
      key(einsatzKeys.personStand(e, pid)),
      key(einsatzKeys.modulZaehler(e)),
      key(einsatzKeys.betreuung(e)),
      key(einsatzKeys.personAnhaenge(e, pid)),
      key(einsatzKeys.personenTransportmittel(e)),
      key(einsatzKeys.registrierlisteAlle(e)),
      key(einsatzKeys.alarme(e)),
      key(einsatzKeys.uebernahmen(e)),
    ];
  },
};

/**
 * Managed einsatz-scoped Keys, die BEWUSST nicht über den SSE-Live-Feed invalidiert werden.
 * `queryKeys.guard.test.ts` verlangt, dass jeder Key aus {@link EINSATZ_KEYS} entweder in
 * {@link EINSATZ_STREAM_EVENTS} auftaucht ODER hier steht.
 *
 * - `einstellungen`: selten geändert, kein Live-Event. Der Einsatzkopf
 *   `einsatz` ist seit LFH-555 live, die Mitglieder sind es seit i6k6mzed (`mitglieder`).
 * - `helferstunden` (LLH-2115): steht erst nach dem Abschluss fest und ändert sich danach nicht;
 *   der Key trägt den Abschlusszeitpunkt, ein erneuter Abschluss lädt also neu.
 * - `mitgliedAuswahl` (LFH-1141): die eigene Aufnahme oder Entfernung invalidiert sie, eine neu
 *   angelegte Person erscheint beim nächsten Abruf.
 * - `einsatzleitungKandidaten` (LLH-2283): geladen, wenn der Notweg sich öffnet; der eigene Notweg
 *   invalidiert sie.
 * - `person`/`personAudit`: jeder Abruf schreibt eine Zeile ins Zugriffsprotokoll; die offene
 *   Detailseite gleicht stattdessen `personStand` ab (LLH-1832). Tier- und Schadendetail sind seit
 *   LLH-1832 live.
 * - `modulOverrides`: das Backend kennt kein LiveEvent dafür (`LiveEvent::ALLE`); ein Override
 *   eines anderen Nutzers propagiert nicht live.
 * - `modulVorgaben` (LLH-1183): Org-Vorgaben ohne LiveEvent wie `orgModulEinstellungen`; die
 *   eigene Änderung in der Verwaltung invalidiert sie für alle Einsätze.
 * - `geraete` (LFH-892): Kopplungen sieht nur die Einsatzleitung auf ihrer Einstellungsseite; die
 *   eigene Änderung setzt die Antwort, der letzte Zugriff eines Geräts ist kein Ereignis.
 * - `anbindungen` (LLH-1638): wie `geraete`; die Freigabe setzt die Antwort, ein Abruf des
 *   Fremdsystems ist kein Ereignis. Umstellen von einem anderen Einsatz aus, Widerruf und
 *   Rechteentzug ändern den Stand von außen: das Paneel fragt dafür alle 30 s nach
 *   (`pages/einstellungen/EinsatzAnbindungen.tsx`).
 * - `lagebildFreigaben` (LLH-1496): wie `anbindungen`; Anlegen und Widerruf setzen die
 *   Antwort, eine Öffnung des Links ist kein Ereignis.
 * - `modulFreigaben`: abgeleitet aus Overrides und Org-Vorgaben, beide ohne LiveEvent (LFH-669).
 *   Die eigene Änderung invalidiert die Mutation; die eines anderen wirkt beim nächsten Abruf,
 *   das 403 der Server-Gates bleibt das Netz.
 * - `ortVorschau`: abgeleiteter Geo-Lookup mit Debounce + Client-Cache; live zu invalidieren
 *   wäre schädlich (Nominatim-ToS).
 * - `ortSuche`, `einsatzortSuche`: Adresssuche auf Enter (LFH-638, LFH-1175), aus demselben
 *   Grund nie live; bewusst auch
 *   nicht im Lagebild offline (der Suchtext kann eine Personenadresse sein).
 * - `pegel`: kein Live-Ereignis; die Abfrage fragt alle 5 min nach (`PEGEL_ABRUF_MS`), die
 *   Mutationen setzen die Antwort per `setQueryData`.
 * - `wetter`: externe Quelle (Bright Sky), 5-min-Nachfrage; nach einer Verlegung des Einsatzorts
 *   sofort (`wetter/useUnwetterHinweis.ts`).
 * - `etbDruck`: ein Druckbeleg ist ein Schnappschuss; ein neuer Eintrag darf ihn nicht still
 *   ergänzen („Neu laden“ ist eine ausdrückliche Handlung). Deshalb der eigene Prefix: unter
 *   `etb` zöge ihn das `etb`-Ereignis per Präfix mit.
 * - `personenDruck`/`tiereDruck`/`schaedenDruck` (LFH-727): dieselbe Begründung wie `etbDruck`
 *   für die Druckansichten der Modul-Listen. Beim Personendruck kommt hinzu: jeder Abruf ist ein
 *   Eintrag im Zugriffsprotokoll, ein Live-Refetch schriebe also Protokollzeilen ohne Handlung.
 *   Ebenso `passListeDruck` und `anmeldelisteDruck` (LLH-2552).
 * - `uhsAnhangZugriffe` (LFH-758): das Zugriffsprotokoll der UHS-Dateien lädt erst beim
 *   Aufklappen, wie `personAudit`; ein Live-Refetch zeigte Abrufe anderer ohne Handlung der
 *   Einsatzleitung und liefe bei jedem `uhs`-Ereignis mit.
 * - `personenListenzugriffe` (LFH-916): Export und Druck der Personenliste lädt erst mit der
 *   geöffneten Ansicht, aus demselben Grund wie `uhsAnhangZugriffe`.
 * - `personenBestaetiger` (LFH-1046): das Gerät erhält keine Personal-Ereignisse (Ansicht); die
 *   Auswahl lädt mit dem Dialog neu.
 * - `personenKrankenhaeuser` (LLH-2551): der Katalog „Externe Stellen“ meldet sich über das
 *   Org-Ereignis `stammdaten`, das nur globale Keys trifft, und ein Gerät bekommt es nicht; die
 *   Vorschläge laden mit der Verbleib-Maske neu.
 * - `einsatzberichtDruck`: derselbe Schnappschuss-Grundsatz für den Einsatzbericht (LFH-726): EIN
 *   Stand über alle Quellen; ein Modul-Ereignis darf den geöffneten Bericht nicht still ändern.
 * - `einsatzakteDruck` (LLH-1835): derselbe Schnappschuss-Grundsatz für die Einsatzakte; sie
 *   enthält die Betroffenenliste, jeder Abruf schreibt also einen `druck`-Eintrag ins
 *   Zugriffsprotokoll, ein Live-Refetch schriebe weitere.
 * - `auftragDruck` (LLH-1171): derselbe Schnappschuss-Grundsatz für das Blatt eines Auftrags; eine
 *   Quittung an einem anderen Gerät darf es nicht still ändern. Unter `auftraege` zöge ihn das
 *   Ereignis `auftrag` per Präfix mit.
 * - `personDruck` (LLH-1120): derselbe Schnappschuss-Grundsatz für das Blatt einer Person; jeder
 *   Abruf schreibt einen `druck`-Eintrag ins Zugriffsprotokoll, ein Live-Refetch schriebe weitere.
 * - `registrierlisteDruck` (LLH-1616): derselbe Schnappschuss-Grundsatz für die Registrierliste
 *   einer Betreuungsstelle; jeder Abruf schreibt je Person einen Protokolleintrag, ein
 *   Live-Refetch schriebe weitere.
 * - `schichtplanDruck` (LLH-1557): derselbe Schnappschuss-Grundsatz für Aushang und Zettel des
 *   Schichtplans; unter `abloesungen` zöge ihn das Ereignis `abloesung` per Präfix mit.
 * - `lageSnapshotFremdebeneDaten` (LLH-2130): der Key trägt den Hash des eingefrorenen Inhalts,
 *   er ändert sich nie; gelöscht wird er nur mit dem Stand.
 * - `anhangHeicVorschau` (LFH-759): ein Anhang ändert sich nie, die Schwärzung löscht ihn nur;
 *   ein Live-Refetch dekodierte dasselbe HEIC noch einmal.
 * - `uhsPlanBild` (LFH-999): der Key trägt den sha256 aus dem live geführten Detail; ein neuer
 *   Plan ist ein neuer Key, ein Live-Refetch lüde dieselben Bytes noch einmal.
 * - `benachrichtigungVerlauf` (LLH-1143): das Ereignis `benachrichtigung` ist empfängergebunden
 *   und steht deshalb nicht in `EINSATZ_STREAM_EVENTS` (`live/benachrichtigungListener.ts`); die
 *   Zentrale gleicht den Verlauf bei jedem ihrer Ereignisse über den Sammler ab
 *   (`alarm/useBenachrichtigungVerlauf.ts`).
 */
export const NICHT_LIVE_KEYS = [
  EINSATZ_KEYS.einstellungen,
  EINSATZ_KEYS.speicherBelegung,
  EINSATZ_KEYS.mitgliedAuswahl,
  EINSATZ_KEYS.einsatzleitungKandidaten,
  EINSATZ_KEYS.modulOverrides,
  EINSATZ_KEYS.modulVorgaben,
  EINSATZ_KEYS.abschlussPruefung,
  EINSATZ_KEYS.helferstunden,
  EINSATZ_KEYS.geraete,
  // Erreichbarkeit vor dem Helfer-Alarm (LLH-2567): ein Abruf je Öffnen des Dialogs; die Live-
  // Verbindung eines Geräts meldet kein Ereignis.
  EINSATZ_KEYS.helferAlarmErreichbarkeit,
  EINSATZ_KEYS.sprachmodell,
  EINSATZ_KEYS.lageberichtAussen,
  EINSATZ_KEYS.anbindungen,
  EINSATZ_KEYS.lagebildFreigaben,
  EINSATZ_KEYS.modulFreigaben,
  EINSATZ_KEYS.benachrichtigungVerlauf,
  EINSATZ_KEYS.ortVorschau,
  EINSATZ_KEYS.ortSuche,
  EINSATZ_KEYS.einsatzortSuche,
  EINSATZ_KEYS.anhangHeicVorschau,
  EINSATZ_KEYS.person,
  EINSATZ_KEYS.personAudit,
  EINSATZ_KEYS.lageSnapshotDokument,
  EINSATZ_KEYS.lageSnapshotFremdebeneDaten,
  EINSATZ_KEYS.pegel,
  EINSATZ_KEYS.wetter,
  EINSATZ_KEYS.etbDruck,
  EINSATZ_KEYS.personenDruck,
  EINSATZ_KEYS.passListeDruck,
  EINSATZ_KEYS.anmeldelisteDruck,
  EINSATZ_KEYS.tiereDruck,
  EINSATZ_KEYS.schaedenDruck,
  EINSATZ_KEYS.einsatzberichtDruck,
  EINSATZ_KEYS.einsatzakteDruck,
  EINSATZ_KEYS.auftragDruck,
  EINSATZ_KEYS.personDruck,
  EINSATZ_KEYS.registrierlisteDruck,
  EINSATZ_KEYS.schichtplanDruck,
  EINSATZ_KEYS.uhsAnhangZugriffe,
  EINSATZ_KEYS.uhsPlanBild,
  EINSATZ_KEYS.personenListenzugriffe,
  EINSATZ_KEYS.personenBestaetiger,
  EINSATZ_KEYS.personenKrankenhaeuser,
  EINSATZ_KEYS.nachforderungArten,
  EINSATZ_KEYS.ortungKandidaten,
] as const satisfies readonly EinsatzKey[];

/**
 * Abfragen, die nur die Person neu auslöst, Teil von {@link NICHT_LIVE_KEYS}: Der Server schreibt
 * jeden Abruf ins Zugriffsprotokoll, oder die Antwort ist ein Schnappschuss zum Drucken. Der
 * QueryClient setzt ihnen `meta.manualOnly` und schaltet das selbsttätige Neuladen ab
 * (`api/queryClient.ts`); die Erholung lässt sie aus (`offline/AGENTS.md`, „Erholung nach einem
 * Verbindungsfehler“), und nach einer Schwärzung werden sie geleert statt neu geladen
 * (LLH-2675, `offline/schwaerzungsWaechter.ts`). Wächter: `api/manualOnly.guard.test.ts` und
 * `tests/zugriffsprotokoll_guard.rs`.
 */
export const MANUAL_ONLY_KEYS = [
  EINSATZ_KEYS.person,
  EINSATZ_KEYS.etbDruck,
  EINSATZ_KEYS.personenDruck,
  EINSATZ_KEYS.passListeDruck,
  EINSATZ_KEYS.anmeldelisteDruck,
  EINSATZ_KEYS.tiereDruck,
  EINSATZ_KEYS.schaedenDruck,
  EINSATZ_KEYS.einsatzberichtDruck,
  EINSATZ_KEYS.einsatzakteDruck,
  EINSATZ_KEYS.auftragDruck,
  EINSATZ_KEYS.personDruck,
  EINSATZ_KEYS.registrierlisteDruck,
  EINSATZ_KEYS.schichtplanDruck,
] as const satisfies readonly (typeof NICHT_LIVE_KEYS)[number][];

/**
 * Typisierte Key-Factory für alle einsatz-scoped Queries. Konvention: 2-elementige Funktionen
 * `[prefix, einsatzId]` sind zugleich der Invalidierungs-Prefix (TanStack matcht per Prefix);
 * Detail-/Filter-Varianten hängen weitere Elemente an.
 */
/** Phase einer geteilten Liste (Meldungen, Erinnerungen; LFH-940). */
export type ListenPhase = 'offen' | 'abgeschlossen';

/** Sub-Key der Rückmeldungen unter dem `meldungen`-Prefix. */
const RUECKMELDUNGEN_SUBKEY = 'rueckmeldungen';

/**
 * Trifft die Rückmeldungen ALLER Einsätze. Die Fälligkeit rechnet der Server aus der
 * Rückmeldefrist; ändert eine Org-Vorgabe sie, meldet das kein Live-Ereignis.
 */
export function istRueckmeldungenKey(key: readonly unknown[]): boolean {
  return key[0] === EINSATZ_KEYS.meldungen && key[2] === RUECKMELDUNGEN_SUBKEY;
}

/** Alle einsatz-scoped Prefixe als Menge — Grundlage von {@link istKeyDesEinsatzes}. */
const EINSATZ_PREFIXE: ReadonlySet<unknown> = new Set<unknown>(Object.values(EINSATZ_KEYS));

/**
 * Trifft JEDEN einsatz-scoped Key eines Einsatzes, Listen wie Detail- und Sub-Keys (nach Import
 * oder Entfernen der Demo-Daten). Ein Prefix-Match reicht nicht, die Einsatz-ID steht an Stelle
 * 1 hinter vielen verschiedenen Prefixen; alle Accessoren von {@link einsatzKeys} tragen sie
 * dort.
 *
 * Seit LFH-723 auch für `removeQueries`: der Rechteentzug räumt damit alle Keys eines
 * Einsatzes (`api/queryClient.ts`). Die XOR-Auflage aus dem Kopf von {@link GLOBAL_KEYS}
 * löst das NICHT aus — die Räumung wählt nur einsatzbezogene Keys, deren Partition
 * live/nicht-live ohnehin maschinell erzwungen ist; eine Menge „alle Org-Keys" braucht sie
 * nicht.
 */
export function istKeyDesEinsatzes(key: readonly unknown[], einsatzId: number): boolean {
  return isEinsatzKey(key) && key[1] === einsatzId;
}

/** Trägt der Key Daten irgendeines Einsatzes (nicht der Organisation)? */
export function isEinsatzKey(key: readonly unknown[]): boolean {
  return EINSATZ_PREFIXE.has(key[0]);
}

export const einsatzKeys = {
  // Einsatz-Stammdaten. einsatzId nullbar: die Kommandopalette lädt den Einsatz nur im
  // Einsatzkontext (enabled-Guard).
  einsatz: (einsatzId: number | null) => [EINSATZ_KEYS.einsatz, einsatzId] as const,
  /** Eigene Führungsstelle (LFH-849), live über `einsatz`. */
  fuehrungsstelle: (einsatzId: number) => [EINSATZ_KEYS.fuehrungsstelle, einsatzId] as const,
  /** Führung je Einsatz (LLH-1491), live über `einsatz`. */
  fuehrung: (einsatzId: number) => [EINSATZ_KEYS.fuehrung, einsatzId] as const,
  programmpunkte: (einsatzId: number) => [EINSATZ_KEYS.programmpunkte, einsatzId] as const,
  /** Drehbuch und Besetzung der offenen Übung (LLH-2716), live über `einsatz`. */
  uebungBesetzung: (einsatzId: number) => [EINSATZ_KEYS.uebung, einsatzId, 'besetzung'] as const,
  /** Einlagen und Selbstlauf der offenen Übung für die Regie (LLH-2717), live über `einsatz`. */
  uebungEinlagen: (einsatzId: number) => [EINSATZ_KEYS.uebung, einsatzId, 'einlagen'] as const,
  /** Auswahlliste der Drehbücher beim Vorbereiten (LLH-2716). */
  uebungDrehbuecher: (einsatzId: number) =>
    [EINSATZ_KEYS.uebung, einsatzId, 'drehbuecher'] as const,
  /** Übungen des Einsatzes, auch beendete (LLH-2724), live über `einsatz`. */
  uebungen: (einsatzId: number) => [EINSATZ_KEYS.uebung, einsatzId, 'uebungen'] as const,
  /** Auswertung einer Übung (LLH-2724), live über `einsatz`. */
  uebungAuswertung: (einsatzId: number, uebungId: number) =>
    [EINSATZ_KEYS.uebung, einsatzId, 'auswertung', uebungId] as const,
  einstellungen: (einsatzId: number) => [EINSATZ_KEYS.einstellungen, einsatzId] as const,
  /** Aufbewahrung je Datenkategorie (LFH-749) — Unter-Key der Einstellungen: dieselbe Seite,
   *  dieselbe Invalidierung, kein Live-Ereignis, kein Personenbezug. */
  aufbewahrungKategorien: (einsatzId: number) =>
    [EINSATZ_KEYS.einstellungen, einsatzId, 'aufbewahrung-kategorien'] as const,
  /** Speicherbelegung der Sektion „Speicher“ (LLH-2459): nicht live, nicht im Lagebild offline. */
  speicherBelegung: (einsatzId: number) => [EINSATZ_KEYS.speicherBelegung, einsatzId] as const,
  /** Richtwerte des Unterkunftsrechners im Einsatz (LLH-1520, design.md D2/D9) — Unter-Key der
   *  Einstellungen: dieselbe Seite, kein Live-Ereignis, kein Personenbezug, mit dem Prefix im
   *  Lagebild offline, damit der Rechner ohne Netz mit den wirksamen Werten rechnet. */
  unterkunftRichtwerte: (einsatzId: number) =>
    [EINSATZ_KEYS.einstellungen, einsatzId, 'unterkunft-richtwerte'] as const,
  mitglieder: (einsatzId: number) => [EINSATZ_KEYS.mitglieder, einsatzId] as const,
  /** Aufnehmbare Personen der Einsatz-Org (LFH-1141), nur für die Einsatzleitung, nicht live. */
  mitgliedAuswahl: (einsatzId: number) => [EINSATZ_KEYS.mitgliedAuswahl, einsatzId] as const,
  /** Kandidaten des Notwegs (LLH-2283), nur für Admin und Führungskraft, nicht live. */
  einsatzleitungKandidaten: (einsatzId: number) =>
    [EINSATZ_KEYS.einsatzleitungKandidaten, einsatzId] as const,
  sprechgruppen: (einsatzId: number) => [EINSATZ_KEYS.sprechgruppen, einsatzId] as const,
  // einsatzId nullbar aus demselben Grund wie bei `einsatz`.
  modulOverrides: (einsatzId: number | null) => [EINSATZ_KEYS.modulOverrides, einsatzId] as const,
  /** Modul-Vorgaben der Einsatz-Org (LLH-1183), nicht live. */
  modulVorgaben: (einsatzId: number) => [EINSATZ_KEYS.modulVorgaben, einsatzId] as const,
  // Invalidierungs-Prefix über ALLE Einsätze: eine Org-Vorgabe gilt für jeden Einsatz der Org.
  modulVorgabenAlle: () => [EINSATZ_KEYS.modulVorgaben] as const,
  /** Offene Punkte vor dem Einsatzabschluss (LLH-1814), nur die Einsatzleitung, nicht live. */
  abschlussPruefung: (einsatzId: number) => [EINSATZ_KEYS.abschlussPruefung, einsatzId] as const,
  /**
   * Helferstunden eines abgeschlossenen Einsatzes (LLH-2115), nicht live: nach dem Abschluss
   * ändert sich nichts mehr. Ein neuer Abschluss nach dem Wiederöffnen ist ein neuer Key.
   */
  helferstunden: (einsatzId: number, abgeschlossenAt: string) =>
    [EINSATZ_KEYS.helferstunden, einsatzId, abgeschlossenAt] as const,
  /** Kopplungen und Modulsperren je Ansicht (LFH-892), nicht live. */
  geraete: (einsatzId: number) => [EINSATZ_KEYS.geraete, einsatzId] as const,
  /** Helfer-Übersicht (Einladung und Helfer), live über `helfer`. */
  helfer: (einsatzId: number) => [EINSATZ_KEYS.helfer, einsatzId] as const,
  /** Helfer-Alarme des Einsatzes (LLH-2567), live über `helfer`. */
  helferAlarme: (einsatzId: number) => [EINSATZ_KEYS.helferAlarme, einsatzId] as const,
  /** Erreichbare Geräte je Gruppe (LLH-2567), nicht live. */
  helferAlarmErreichbarkeit: (einsatzId: number) =>
    [EINSATZ_KEYS.helferAlarmErreichbarkeit, einsatzId] as const,
  sprachmodell: (einsatzId: number) => [EINSATZ_KEYS.sprachmodell, einsatzId] as const,
  /** Empfänger der Zusammenfassung; `text` leer: nur die Zahlen (LLH-2334), nicht live. */
  lageberichtAussen: (einsatzId: number, text: string) =>
    [EINSATZ_KEYS.lageberichtAussen, einsatzId, text] as const,
  /** Anbindungen der Org aus Sicht dieses Einsatzes (LLH-1638), nicht live. */
  anbindungen: (einsatzId: number) => [EINSATZ_KEYS.anbindungen, einsatzId] as const,
  /** Links auf das Lagebild für Externe an diesem Einsatz (LLH-1496), nicht live. */
  lagebildFreigaben: (einsatzId: number) => [EINSATZ_KEYS.lagebildFreigaben, einsatzId] as const,
  // einsatzId nullbar aus demselben Grund wie bei `einsatz`.
  modulFreigaben: (einsatzId: number | null) => [EINSATZ_KEYS.modulFreigaben, einsatzId] as const,
  // Invalidierungs-Prefix über ALLE Einsätze: eine Org-Vorgabe wirkt auf jeden Einsatz der Org.
  modulFreigabenAlle: () => [EINSATZ_KEYS.modulFreigaben] as const,
  benachrichtigungVerlauf: (einsatzId: number) =>
    [EINSATZ_KEYS.benachrichtigungVerlauf, einsatzId] as const,
  alarme: (einsatzId: number) => [EINSATZ_KEYS.alarme, einsatzId] as const,
  uebernahmen: (einsatzId: number) => [EINSATZ_KEYS.uebernahmen, einsatzId] as const,
  /** Vorgabe je Funktion am Einsatz (LLH-1421), Sektion „Benachrichtigungen“. */
  benachrichtigungVorgaben: (einsatzId: number) =>
    [EINSATZ_KEYS.benachrichtigungVorgaben, einsatzId] as const,

  // Personen / Personal
  personen: (einsatzId: number) => [EINSATZ_KEYS.personen, einsatzId] as const,
  /** Betroffene einer Betreuungsstelle (LLH-1044, Serverfilter); unter `personen`, damit das
   *  `person`-Ereignis und jede Personen-Mutation sie mit auffrischen. */
  personenDerStelle: (einsatzId: number, stelleId: number) =>
    [EINSATZ_KEYS.personen, einsatzId, 'stelle', stelleId] as const,
  /** Prefix aller {@link einsatzKeys.personenDerStelle} eines Einsatzes (Zeilenabgleich, LLH-1682). */
  personenDerStelleAlle: (einsatzId: number) =>
    [EINSATZ_KEYS.personen, einsatzId, 'stelle'] as const,
  personenAuswahl: (einsatzId: number) => [EINSATZ_KEYS.personenAuswahl, einsatzId] as const,
  // personId nullbar: der Person-Detail-Drawer rendert ohne Auswahl (enabled-Guard).
  person: (einsatzId: number, personId: number | null) =>
    [EINSATZ_KEYS.person, einsatzId, personId] as const,
  personStand: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.personStand, einsatzId, personId] as const,
  personAudit: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.personAudit, einsatzId, personId] as const,
  personenListenzugriffe: (einsatzId: number) =>
    [EINSATZ_KEYS.personenListenzugriffe, einsatzId] as const,
  personenBestaetiger: (einsatzId: number) =>
    [EINSATZ_KEYS.personenBestaetiger, einsatzId] as const,
  personenTransportmittel: (einsatzId: number) =>
    [EINSATZ_KEYS.personenTransportmittel, einsatzId] as const,
  personenKrankenhaeuser: (einsatzId: number) =>
    [EINSATZ_KEYS.personenKrankenhaeuser, einsatzId] as const,
  personenEinheiten: (einsatzId: number) => [EINSATZ_KEYS.personenEinheiten, einsatzId] as const,
  personenUhs: (einsatzId: number) => [EINSATZ_KEYS.personenUhs, einsatzId] as const,
  personAnhaenge: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.personAnhaenge, einsatzId, personId] as const,
  personal: (einsatzId: number) => [EINSATZ_KEYS.personal, einsatzId] as const,
  /** Einsatzkräfte ohne UHS (LFH-1045), Auswahl beim Zuordnen; unter `personal`, weil jede
   *  Zuordnung `personal` verteilt. */
  personalOhneUhs: (einsatzId: number) => [EINSATZ_KEYS.personal, einsatzId, 'ohne-uhs'] as const,
  /** Entlassene Kräfte (LLH-1079, Block „Entlassen“); unter `personal`, weil Entlassen und
   *  erneutes Disponieren `personal` verteilen. */
  personalEntlassene: (einsatzId: number) =>
    [EINSATZ_KEYS.personal, einsatzId, 'entlassene'] as const,
  fuehrungskraefte: (einsatzId: number) => [EINSATZ_KEYS.fuehrungskraefte, einsatzId] as const,

  // Struktur
  einheiten: (einsatzId: number) => [EINSATZ_KEYS.einheiten, einsatzId] as const,
  /** Aufgelöste Einheiten (LLH-1079); unter `einheiten`, weil das Auflösen `einheit` verteilt. */
  einheitenAufgeloeste: (einsatzId: number) =>
    [EINSATZ_KEYS.einheiten, einsatzId, 'aufgeloeste'] as const,
  /** Wer beim Entlassen einer Einheit geht (LLH-2541, E1); unter `einheiten`, frischt mit ihnen. */
  einheitEntlassung: (einsatzId: number, eid: number) =>
    [EINSATZ_KEYS.einheiten, einsatzId, 'entlassung', eid] as const,
  /** Vorschau einer Einheiten-Vorlage im Einsatz (LLH-1049): Baum und Zustand jeder Kraft. */
  einheitAusVorlage: (einsatzId: number, vorlageId: number) =>
    [EINSATZ_KEYS.einheitAusVorlage, einsatzId, vorlageId] as const,
  abschnitte: (einsatzId: number) => [EINSATZ_KEYS.abschnitte, einsatzId] as const,
  fahrzeuge: (einsatzId: number) => [EINSATZ_KEYS.fahrzeuge, einsatzId] as const,
  /** Entlassene Fahrzeuge (LLH-1079 Teil II): unter dem Präfix der Liste, gleiche Invalidierung. */
  fahrzeugeEntlassene: (einsatzId: number) =>
    [EINSATZ_KEYS.fahrzeuge, einsatzId, 'entlassene'] as const,
  material: (einsatzId: number) => [EINSATZ_KEYS.material, einsatzId] as const,
  /** Aus dem Einsatz genommenes Material (LLH-1079 Teil II): unter dem Präfix der Liste. */
  materialEntlassene: (einsatzId: number) =>
    [EINSATZ_KEYS.material, einsatzId, 'entlassene'] as const,
  /** Letzte Bewegungen eines Postens (LLH-2536). */
  materialBewegungen: (einsatzId: number, emId: number) =>
    [EINSATZ_KEYS.materialBewegungen, einsatzId, emId] as const,

  // UHS
  uhs: (einsatzId: number) => [EINSATZ_KEYS.uhs, einsatzId] as const,
  uhsDetail: (einsatzId: number, uhsId: number) =>
    [EINSATZ_KEYS.uhsDetail, einsatzId, uhsId] as const,
  uhsAnhaenge: (einsatzId: number, uhsId: number) =>
    [EINSATZ_KEYS.uhsAnhaenge, einsatzId, uhsId] as const,
  uhsAnhangZugriffe: (einsatzId: number, uhsId: number) =>
    [EINSATZ_KEYS.uhsAnhangZugriffe, einsatzId, uhsId] as const,
  uhsPlanBild: (einsatzId: number, uhsId: number, sha256: string) =>
    [EINSATZ_KEYS.uhsPlanBild, einsatzId, uhsId, sha256] as const,

  // Schäden / Tiere (inkl. personenbezogener Kontext-Filter)
  schaeden: (einsatzId: number) => [EINSATZ_KEYS.schaeden, einsatzId] as const,
  schaedenGeschaedigt: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'geschaedigt', personId] as const,
  /** Prefix aller {@link einsatzKeys.schaedenGeschaedigt}-Listen eines Einsatzes. */
  schaedenGeschaedigtAlle: (einsatzId: number) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'geschaedigt'] as const,
  /** Modulseite (LFH-1075): eine Seitenkette je Sicht und Sortierung. */
  schaedenSeiten: (einsatzId: number, sicht: SchaedenFilter, sortierung: SchadenSortierung) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'seiten', { sicht, sortierung }] as const,
  /** Prefix aller {@link einsatzKeys.schaedenSeiten} eines Einsatzes (Zeilenabgleich). */
  schaedenSeitenAlle: (einsatzId: number) => [EINSATZ_KEYS.schaeden, einsatzId, 'seiten'] as const,
  /** Zahlen der Modulseite zu einer Sicht ohne Status (LFH-1075). */
  schaedenKennzahlen: (einsatzId: number, sicht: Omit<SchaedenFilter, 'status'>) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'kennzahlen', sicht] as const,
  schaedenKennzahlenAlle: (einsatzId: number) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'kennzahlen'] as const,
  /** Auswahl ohne Freitext: Chat-Bezug, Zuweisung, Sprungpalette (LFH-1075). */
  schaedenAuswahl: (einsatzId: number) => [EINSATZ_KEYS.schaeden, einsatzId, 'auswahl'] as const,
  /** Ein Schaden unter dem Listen-Prefix, live (Palettenvorschau, LFH-1075); anders als das
   *  Detailfach {@link einsatzKeys.schaden} der Detailseite. */
  schaedenEinzeln: (einsatzId: number, schadenId: number) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'einzeln', schadenId] as const,
  schaedenEinzelnAlle: (einsatzId: number) =>
    [EINSATZ_KEYS.schaeden, einsatzId, 'einzeln'] as const,
  schadenMarker: (einsatzId: number) => [EINSATZ_KEYS.schadenMarker, einsatzId] as const,
  schaden: (einsatzId: number, schadenId: number) =>
    [EINSATZ_KEYS.schaden, einsatzId, schadenId] as const,
  schadenAnhaenge: (einsatzId: number, schadenId: number) =>
    [EINSATZ_KEYS.schadenAnhaenge, einsatzId, schadenId] as const,
  tiere: (einsatzId: number) => [EINSATZ_KEYS.tiere, einsatzId] as const,
  tierMarker: (einsatzId: number) => [EINSATZ_KEYS.tierMarker, einsatzId] as const,
  tiereHalter: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.tiere, einsatzId, 'halter', personId] as const,
  tier: (einsatzId: number, tierId: number) => [EINSATZ_KEYS.tier, einsatzId, tierId] as const,
  tierAnhaenge: (einsatzId: number, tierId: number) =>
    [EINSATZ_KEYS.tierAnhaenge, einsatzId, tierId] as const,

  // Lage
  zonen: (einsatzId: number) => [EINSATZ_KEYS.zonen, einsatzId] as const,
  freieZeichen: (einsatzId: number) => [EINSATZ_KEYS.freieZeichen, einsatzId] as const,
  kartenAnsicht: (einsatzId: number) => [EINSATZ_KEYS.kartenAnsicht, einsatzId] as const,
  lageSnapshot: (einsatzId: number) => [EINSATZ_KEYS.lageSnapshot, einsatzId] as const,
  lageSnapshotDokument: (einsatzId: number, snapshotId: number) =>
    [EINSATZ_KEYS.lageSnapshotDokument, einsatzId, snapshotId] as const,
  lageSnapshotFremdebeneDaten: (einsatzId: number, snapshotId: number, sha256: string) =>
    [EINSATZ_KEYS.lageSnapshotFremdebeneDaten, einsatzId, snapshotId, sha256] as const,
  gefahrengebiete: (einsatzId: number) => [EINSATZ_KEYS.gefahrengebiete, einsatzId] as const,
  gefahrenmatrix: (einsatzId: number, gewaehlt: number | null) =>
    [EINSATZ_KEYS.gefahrenmatrix, einsatzId, gewaehlt] as const,
  lageberichte: (einsatzId: number) => [EINSATZ_KEYS.lageberichte, einsatzId] as const,
  lagebericht: (einsatzId: number, berichtId: number) =>
    [EINSATZ_KEYS.lagebericht, einsatzId, berichtId] as const,
  lageberichtAnlagen: (einsatzId: number, berichtId: number) =>
    [EINSATZ_KEYS.lageberichtAnlagen, einsatzId, berichtId] as const,
  kartenbilder: (einsatzId: number) => [EINSATZ_KEYS.kartenbilder, einsatzId] as const,
  fremdebenen: (einsatzId: number) => [EINSATZ_KEYS.fremdebenen, einsatzId] as const,
  fremdebeneDaten: (einsatzId: number, ebeneId: number) =>
    [EINSATZ_KEYS.fremdebeneDaten, einsatzId, ebeneId] as const,
  // Maßgebliche Pegel, NICHT live (siehe NICHT_LIVE_KEYS).
  pegel: (einsatzId: number) => [EINSATZ_KEYS.pegel, einsatzId] as const,
  /** Vorschlag aus der Vorhersage-Reihe `WV` je Pegel, Sub-Key unter demselben Prefix. */
  pegelVorhersage: (einsatzId: number, pegelId: number) =>
    [EINSATZ_KEYS.pegel, einsatzId, 'vorhersage', pegelId] as const,
  /** 24-h-Verlauf aller Pegel, Sub-Key unter demselben, nicht-live Prefix. */
  pegelVerlauf: (einsatzId: number) => [EINSATZ_KEYS.pegel, einsatzId, 'verlauf'] as const,
  /** Wetter am Einsatzort, NICHT live (siehe NICHT_LIVE_KEYS). */
  wetter: (einsatzId: number) => [EINSATZ_KEYS.wetter, einsatzId] as const,
  // ETB-Druckansicht: Vollabruf einer Auswahl, nicht live (siehe NICHT_LIVE_KEYS).
  etbDruck: <F>(einsatzId: number, filter: F) =>
    [EINSATZ_KEYS.etbDruck, einsatzId, filter] as const,
  // Druck der Modul-Listen (LFH-727): Vollabruf ohne Filter im Key, nicht live (siehe
  // NICHT_LIVE_KEYS). Der Filter wählt im Client aus der geladenen Menge.
  personenDruck: (einsatzId: number) => [EINSATZ_KEYS.personenDruck, einsatzId] as const,
  passListeDruck: (einsatzId: number) => [EINSATZ_KEYS.passListeDruck, einsatzId] as const,
  anmeldelisteDruck: (einsatzId: number) => [EINSATZ_KEYS.anmeldelisteDruck, einsatzId] as const,
  tiereDruck: (einsatzId: number) => [EINSATZ_KEYS.tiereDruck, einsatzId] as const,
  schaedenDruck: (einsatzId: number) => [EINSATZ_KEYS.schaedenDruck, einsatzId] as const,
  // Einsatzbericht: alle Quellen der gewählten Blöcke in einem Abruf, nicht live (siehe
  // NICHT_LIVE_KEYS). `auswahl` ist `auswahlSchluessel` (LFH-902): eine andere Auswahl lädt andere
  // Quellen und bekommt ihren eigenen Stand.
  einsatzberichtDruck: (einsatzId: number, auswahl: string) =>
    [EINSATZ_KEYS.einsatzberichtDruck, einsatzId, auswahl] as const,
  // Einsatzakte (LLH-1835): alle Kapitel in einem Abruf, nicht live (siehe NICHT_LIVE_KEYS).
  einsatzakteDruck: (einsatzId: number) => [EINSATZ_KEYS.einsatzakteDruck, einsatzId] as const,
  // Auftragsdruck (LLH-1171): ein Auftrag einzeln, nicht live (siehe NICHT_LIVE_KEYS).
  auftragDruck: (einsatzId: number, auftragId: number) =>
    [EINSATZ_KEYS.auftragDruck, einsatzId, auftragId] as const,
  personDruck: (einsatzId: number, personId: number) =>
    [EINSATZ_KEYS.personDruck, einsatzId, personId] as const,

  // Lagebesprechung (LLH-1111): Stand; der Verlauf hängt als Sub-Key unter DEMSELBEN Prefix.
  lagebesprechung: (einsatzId: number) => [EINSATZ_KEYS.lagebesprechung, einsatzId] as const,
  lagebesprechungen: (einsatzId: number) =>
    [EINSATZ_KEYS.lagebesprechung, einsatzId, 'verlauf'] as const,
  // Ablösung: argumentlos = Invalidierungs-Prefix; Liste je Statusfilter und Rhythmus-Vorgaben
  // hängen als Sub-Keys darunter.
  abloesungen: (einsatzId: number) => [EINSATZ_KEYS.abloesungen, einsatzId] as const,
  abloesungListe: (einsatzId: number, status: AbloesungStatus) =>
    [EINSATZ_KEYS.abloesungen, einsatzId, 'liste', status] as const,
  abloesungVorgaben: (einsatzId: number) =>
    [EINSATZ_KEYS.abloesungen, einsatzId, 'vorgaben'] as const,
  /** Vorgabe des Einsatzes (LLH-1122); live über `abloesung` wie die Abschnittsvorgaben. */
  abloesungEinsatzVorgabe: (einsatzId: number) =>
    [EINSATZ_KEYS.abloesungen, einsatzId, 'schichtmodell'] as const,
  /** Vorlage des Wechsels laut Plan einer Schicht (LLH-1555); live über `abloesung`. */
  abloesungPlanVorlage: (einsatzId: number, abloesungId: number) =>
    [EINSATZ_KEYS.abloesungen, einsatzId, 'plan-vorlage', abloesungId] as const,
  /** Schichtplan des Einsatzes (LLH-1552); live über `abloesung` wie die Schichten. */
  schichtplan: (einsatzId: number) => [EINSATZ_KEYS.abloesungen, einsatzId, 'schichtplan'] as const,
  /** Der nächste Wechsel eines Blocks (LLH-1555); unter dem Plan, live mit ihm. */
  schichtplanWechsel: (einsatzId: number, blockId: number) =>
    [EINSATZ_KEYS.abloesungen, einsatzId, 'schichtplan', 'wechsel', blockId] as const,
  schichtplanDruck: (einsatzId: number) => [EINSATZ_KEYS.schichtplanDruck, einsatzId] as const,
  // Kräfte-Zeitachse (LFH-552): argumentlos = Invalidierungs-Prefix; Perioden-Listen je Kraftart
  // und die Zeitachse einer Kraft hängen als Sub-Keys darunter.
  kraefteZeitachse: (einsatzId: number) => [EINSATZ_KEYS.kraefteZeitachse, einsatzId] as const,
  kraefteZeitachseEinheiten: (einsatzId: number) =>
    [EINSATZ_KEYS.kraefteZeitachse, einsatzId, 'einheiten'] as const,
  kraefteZeitachsePersonal: (einsatzId: number) =>
    [EINSATZ_KEYS.kraefteZeitachse, einsatzId, 'personal'] as const,
  // Wirksame Grenzwerte des Schichtplans für die Einstufung (LLH-730) — unter dem Unterbereich des
  // Moduls, damit eine Modulsperre sie mit räumt (`einsatz/gesperrteListen.ts`) und `abloesung`
  // (Grenzwerte setzen) sie über den Prefix trifft.
  kraefteZeitachseGrenzwerte: (einsatzId: number, modul: 'einheiten' | 'personal') =>
    [EINSATZ_KEYS.kraefteZeitachse, einsatzId, modul, 'grenzwerte'] as const,
  kraefteZeitachseEinheit: (einsatzId: number, einheitId: number) =>
    [EINSATZ_KEYS.kraefteZeitachse, einsatzId, 'einheit', einheitId] as const,
  kraefteZeitachsePerson: (einsatzId: number, epId: number) =>
    [EINSATZ_KEYS.kraefteZeitachse, einsatzId, 'person', epId] as const,
  // Betreuung: argumentlos = Invalidierungs-Prefix (Übersicht und Modulzähler teilen ihn). Die Kopfzahl hängt als Sub-Key darunter, der Stichtag als Wire-String (UTC ohne
  // Zonenkennung), ohne Stichtag der feste Platzhalter 'jetzt'. Nie „jetzt“ als Zeitstempel: der
  // wäre bei jedem Rendern ein neues Cache-Fach samt Abruf.
  betreuung: (einsatzId: number) => [EINSATZ_KEYS.betreuung, einsatzId] as const,
  betreuungsstelleStand: (einsatzId: number, stelleId: number) =>
    [EINSATZ_KEYS.betreuungsstelleStand, einsatzId, stelleId] as const,
  betreuungKopfzahl: (einsatzId: number, zeitpunkt?: string) =>
    [EINSATZ_KEYS.betreuung, einsatzId, 'kopfzahl', zeitpunkt ?? 'jetzt'] as const,
  /** Belegungsreihe einer Stelle, Sub-Key unter dem Betreuungs-Prefix: das `betreuung`-Ereignis
   *  und jede eigene Mutation treffen den offenen Verlauf mit. */
  betreuungVerlauf: (einsatzId: number, stelleId: number) =>
    [EINSATZ_KEYS.betreuung, einsatzId, 'verlauf', stelleId] as const,
  /** Kostformen der Registrierten ohne Personenbezug (LLH-1612), Sub-Key unter dem
   *  Betreuungs-Prefix: nur Zahlen, darf mit der Betreuung auf die Platte. */
  betreuungKostformen: (einsatzId: number) =>
    [EINSATZ_KEYS.betreuung, einsatzId, 'kostformen'] as const,
  /** Registrierliste einer Stelle (LLH-1612). */
  registrierliste: (einsatzId: number, stelleId: number) =>
    [EINSATZ_KEYS.registrierliste, einsatzId, stelleId] as const,
  /** Invalidierungs-Prefix aller Registrierlisten des Einsatzes. */
  registrierlisteAlle: (einsatzId: number) => [EINSATZ_KEYS.registrierliste, einsatzId] as const,
  registrierlisteDruck: (einsatzId: number, stelleId: number, hasUnvertraeglichkeiten: boolean) =>
    [EINSATZ_KEYS.registrierlisteDruck, einsatzId, stelleId, hasUnvertraeglichkeiten] as const,
  // Evakuierung (LLH-1034): argumentlos = Invalidierungs-Prefix (Übersicht, Modulzähler und
  // Kennzahl „Evakuiert“ teilen ihn).
  evakuierung: (einsatzId: number) => [EINSATZ_KEYS.evakuierung, einsatzId] as const,
  /** Standreihe eines Bezirks unter dem Evakuierungs-Prefix, wie {@link betreuungVerlauf}. */
  evakuierungVerlauf: (einsatzId: number, bezirkId: number) =>
    [EINSATZ_KEYS.evakuierung, einsatzId, 'verlauf', bezirkId] as const,
  // Verpflegung: ein Abruf trägt alle Zeitfenster samt Deckung und Ausgaben.
  verpflegung: (einsatzId: number) => [EINSATZ_KEYS.verpflegung, einsatzId] as const,
  // Informationstelefon (LLH-732): argumentlos = Invalidierungs-Prefix, das `infotelefon`-Ereignis
  // trifft Seitenkette, Zählung und Einzelabruf zusammen.
  infotelefon: (einsatzId: number) => [EINSATZ_KEYS.infotelefon, einsatzId] as const,
  /** Seitenkette des Protokolls je Sicht der Segmentleiste. */
  infotelefonListe: (einsatzId: number, sicht: 'alle' | 'offen') =>
    [EINSATZ_KEYS.infotelefon, einsatzId, 'liste', sicht] as const,
  /** Zahlen über den ganzen Bestand: Kennzahlen und „Nach Anliegen“. */
  infotelefonZaehler: (einsatzId: number) =>
    [EINSATZ_KEYS.infotelefon, einsatzId, 'zaehler'] as const,
  /** Ein Anruf für den Deeplink auf eine nicht geladene Zeile. */
  infotelefonAnruf: (einsatzId: number, anrufId: number) =>
    [EINSATZ_KEYS.infotelefon, einsatzId, 'anruf', anrufId] as const,
  /** Die früheren Fassungen eines Anrufs (LLH-2311); das Ereignis trifft sie über den Prefix. */
  infotelefonFassungen: (einsatzId: number, anrufId: number) =>
    [EINSATZ_KEYS.infotelefon, einsatzId, 'fassungen', anrufId] as const,
  /** Versandliste einer Quelle (LLH-2093); das `ausgang`-Ereignis trifft alle per Prefix. */
  deliveries: (einsatzId: number, kind: QuelleArt, id: number) =>
    [EINSATZ_KEYS.deliveries, einsatzId, kind, id] as const,
  /**
   * Alle Versände einer Quellart im Einsatz (ein Abruf je Board statt je Karte). Zugleich Prefix
   * der Keys je Quelle: wer ihn invalidiert, trifft beide.
   */
  deliveriesArt: (einsatzId: number, kind: QuelleArt) =>
    [EINSATZ_KEYS.deliveries, einsatzId, kind] as const,
  /**
   * Kommunikationsplan (LFH-848), unter dem Prefix des Fernmeldewesens (LLH-1180): das
   * `fernmeldewesen`-Ereignis trifft ihn mit. Ohne Netz lesbar
   * (`LAGEBILD_OFFLINE.einsatzUnterKeys`, LFH-848 design.md D9), wie seit LLH-2315 die Skizze.
   */
  fernmeldewesenKommunikationsplan: (einsatzId: number) =>
    [EINSATZ_KEYS.fernmeldewesen, einsatzId, 'kommunikationsplan'] as const,
  /**
   * Daten der taktischen Fernmeldeskizze (LFH-893), unter dem Prefix des Fernmeldewesens: das
   * `fernmeldewesen`-Ereignis trifft sie mit, jede Schreibaktion des Servers sendet es. Ohne Netz
   * lesbar (`LAGEBILD_OFFLINE.einsatzUnterKeys`, LLH-2315); bearbeitet wird die Skizze nur mit
   * Server.
   */
  fernmeldewesenSkizze: (einsatzId: number) =>
    [EINSATZ_KEYS.fernmeldewesen, einsatzId, 'skizze'] as const,
  /**
   * Fassungen der Fernmeldepläne (LLH-2604): Liste und je Nummer der eingefrorene Inhalt, unter
   * dem Prefix des Fernmeldewesens (das Ereignis kommt beim Ausgeben); eine ausgegebene Fassung
   * ändert sich nie. Ohne Netz lesbar (LLH-2606, `LAGEBILD_OFFLINE.einsatzUnterKeys`): die Liste
   * und die Dokumente der geltenden und kommenden Fassungen (`offline/fassungenVorhalt.ts`).
   */
  fernmeldewesenFassungen: (einsatzId: number) =>
    [EINSATZ_KEYS.fernmeldewesen, einsatzId, 'fassungen'] as const,
  fernmeldewesenFassung: (einsatzId: number, nummer: number) =>
    [EINSATZ_KEYS.fernmeldewesen, einsatzId, 'fassungen', nummer] as const,

  // Dokumentenablage.
  dokumente: (einsatzId: number) => [EINSATZ_KEYS.dokumente, einsatzId] as const,
  // Dokumenten-Eingang (LLH-2292): Liste samt `qr_ready`.
  dokumentEingang: (einsatzId: number) => [EINSATZ_KEYS.dokumentEingang, einsatzId] as const,

  // Bereitstellungsraum
  br: (einsatzId: number) => [EINSATZ_KEYS.br, einsatzId] as const,
  brDetail: (einsatzId: number, brId: number) => [EINSATZ_KEYS.brDetail, einsatzId, brId] as const,
  brVerlauf: (einsatzId: number, brId: number) =>
    [EINSATZ_KEYS.brVerlauf, einsatzId, brId] as const,
  brErwartet: (einsatzId: number, brId: number) =>
    [EINSATZ_KEYS.brErwartet, einsatzId, brId] as const,
  /** Ohne `suche` der Prefix aller Suchen am Raum (Invalidierung). */
  brStammTreffer: (einsatzId: number, brId: number, suche?: string) =>
    suche == null
      ? ([EINSATZ_KEYS.brStammTreffer, einsatzId, brId] as const)
      : ([EINSATZ_KEYS.brStammTreffer, einsatzId, brId, suche] as const),

  // Befehle
  befehle: (einsatzId: number) => [EINSATZ_KEYS.befehle, einsatzId] as const,
  befehl: (einsatzId: number, befehlId: number) =>
    [EINSATZ_KEYS.befehl, einsatzId, befehlId] as const,
  befehlAnlagen: (einsatzId: number, befehlId: number) =>
    [EINSATZ_KEYS.befehlAnlagen, einsatzId, befehlId] as const,

  // Kommunikation
  chatKanaele: (einsatzId: number) => [EINSATZ_KEYS.chatKanaele, einsatzId] as const,
  chatNachrichten: (einsatzId: number) => [EINSATZ_KEYS.chatNachrichten, einsatzId] as const,
  chatNachrichtenKanal: (einsatzId: number, kanalId: number | null) =>
    [EINSATZ_KEYS.chatNachrichten, einsatzId, kanalId] as const,
  erinnerungen: (einsatzId: number) => [EINSATZ_KEYS.erinnerungen, einsatzId] as const,
  /** Erinnerungen nach Phase (LFH-940): offene ungeblättert, abgeschlossene als Seitenkette. */
  erinnerungenPhase: (einsatzId: number, phase: ListenPhase) =>
    [EINSATZ_KEYS.erinnerungen, einsatzId, phase] as const,
  erinnerungKennzahlen: (einsatzId: number) =>
    [EINSATZ_KEYS.erinnerungen, einsatzId, 'kennzahlen'] as const,
  /** Vollliste ohne Phase: Sprungpalette, Chat-Bezug, Geräteseite, Übernahme. */
  meldungen: (einsatzId: number) => [EINSATZ_KEYS.meldungen, einsatzId] as const,
  /** Meldungsseite nach Phase und Richtung (LFH-940); `abgeschlossen` ist eine Seitenkette. */
  meldungenPhase: (einsatzId: number, phase: ListenPhase, richtung: string) =>
    [EINSATZ_KEYS.meldungen, einsatzId, phase, richtung] as const,
  meldungKennzahlen: (einsatzId: number, richtung: string) =>
    [EINSATZ_KEYS.meldungen, einsatzId, 'kennzahlen', richtung] as const,
  /** Erledigte Meldungen mit überfälliger Bestätigung (`?nur=bestaetigung`, LLH-2428); unter dem
   *  `meldungen`-Prefix, damit jedes Meldungsereignis sie neu lädt. */
  meldungenBestaetigungUeberfaellig: (einsatzId: number, richtung: string) =>
    [EINSATZ_KEYS.meldungen, einsatzId, 'bestaetigung-ueberfaellig', richtung] as const,
  /** Einzelabruf für einen Deeplink auf eine nicht geladene Meldung. */
  meldungEinzeln: (einsatzId: number, meldungId: number) =>
    [EINSATZ_KEYS.meldungen, einsatzId, 'einzeln', meldungId] as const,
  /** Letzte Rückmeldung je Einheit/Abschnitt, unter dem `meldungen`-Prefix: jede
   *  Meldungs-Invalidierung trifft sie mit. */
  meldungenRueckmeldungen: (einsatzId: number) =>
    [EINSATZ_KEYS.meldungen, einsatzId, RUECKMELDUNGEN_SUBKEY] as const,
  /** Offene Vorschläge des Maschinen-Eingangs (LLH-2112). */
  meldungVorschlaege: (einsatzId: number) => [EINSATZ_KEYS.meldungVorschlaege, einsatzId] as const,
  /** Welche Meldung aus einem nicht mehr offenen Vorschlag wurde (`lebenslinie/meldungen/`). */
  meldungVorschlagVerbleib: (einsatzId: number, vorschlagId: number) =>
    [EINSATZ_KEYS.meldungVorschlaege, einsatzId, 'verbleib', vorschlagId] as const,
  lagemeldungen: (einsatzId: number) => [EINSATZ_KEYS.lagemeldungen, einsatzId] as const,
  /** Vollliste ohne Phase: Überblick, Sprungpalette, Chat, Übernahme. */
  auftraege: (einsatzId: number) => [EINSATZ_KEYS.auftraege, einsatzId] as const,
  /** Auftragsboard nach Phase, Richtung, Empfänger und Suchbegriff (LFH-1071, oxgob5gk D9);
   *  `abgeschlossen` ist eine Seitenkette. Das Meldebild liest die ungefilterte offene Liste mit:
   *  ohne Suchbegriff steht `''`, damit alle denselben Eintrag teilen. `vollzogen` sind die ohne
   *  Abnahme (`lebenslinie/auftraege/`); der Server zählt sie sonst zu den abgeschlossenen. */
  auftraegePhase: (
    einsatzId: number,
    phase: ListenPhase | 'vollzogen',
    richtung: string,
    empfaenger: string,
    suche = '',
  ) => [EINSATZ_KEYS.auftraege, einsatzId, phase, richtung, empfaenger, suche] as const,
  auftragKennzahlen: (einsatzId: number, richtung: string, empfaenger: string, suche = '') =>
    [EINSATZ_KEYS.auftraege, einsatzId, 'kennzahlen', richtung, empfaenger, suche] as const,
  /** Einzelabruf für einen Deeplink auf einen nicht geladenen Auftrag. */
  auftragEinzeln: (einsatzId: number, auftragId: number) =>
    [EINSATZ_KEYS.auftraege, einsatzId, 'einzeln', auftragId] as const,
  nachforderungen: (einsatzId: number) => [EINSATZ_KEYS.nachforderungen, einsatzId] as const,
  alarmRueckmeldungen: (einsatzId: number) =>
    [EINSATZ_KEYS.alarmRueckmeldungen, einsatzId] as const,
  nachforderungArten: (einsatzId: number) => [EINSATZ_KEYS.nachforderungArten, einsatzId] as const,
  ortungKandidaten: (einsatzId: number, efId: number) =>
    [EINSATZ_KEYS.ortungKandidaten, einsatzId, efId] as const,

  // ETB
  etb: (einsatzId: number) => [EINSATZ_KEYS.etb, einsatzId] as const,
  etbListe: <F>(einsatzId: number, filter: F) => [EINSATZ_KEYS.etb, einsatzId, filter] as const,
  // Eigene Lesemarke als Sub-Key unter DEMSELBEN Prefix wie die Liste: jedes `etb`-Ereignis zieht
  // die Zahl „neu seit der letzten Sichtung“ mit. Ohne Systemeinträge gezählt ist ein eigenes Fach
  // darunter (Review S4); `etbLesemarke(id)` trifft als Präfix beide.
  etbLesemarke: (einsatzId: number, ohneSystem = false) =>
    ohneSystem
      ? ([EINSATZ_KEYS.etb, einsatzId, 'lesemarke', 'ohne_system'] as const)
      : ([EINSATZ_KEYS.etb, einsatzId, 'lesemarke'] as const),
  // Exakte Zählung unter demselben Prefix. Der Filter ist Teil des Keys: Kopf und Typ-Segmente zählen
  // genau, was die Liste zeigt.
  etbZaehler: <F>(einsatzId: number, filter: F) =>
    [EINSATZ_KEYS.etb, einsatzId, 'zaehler', filter] as const,
  /** Ein einzelner Eintrag, aus dem ein Auftrag wird (`?erteilen=etb-…`, LLH-2773). */
  etbEinzeln: (einsatzId: number, eintragId: number) =>
    [EINSATZ_KEYS.etb, einsatzId, 'einzeln', eintragId] as const,
  // Einträge je fünf Minuten, unter demselben Prefix: jedes `etb`-Ereignis zählt neu. Jede Stunde
  // hat ihr eigenes Fach; `etbTimelines(id)` trifft als Präfix alle.
  etbTimelines: (einsatzId: number) => [EINSATZ_KEYS.etb, einsatzId, 'timeline'] as const,
  etbTimeline: (einsatzId: number, from: string, to: string) =>
    [EINSATZ_KEYS.etb, einsatzId, 'timeline', from, to] as const,

  // Modulzähler des Navigationsrahmens
  modulZaehler: (einsatzId: number) => [EINSATZ_KEYS.modulZaehler, einsatzId] as const,
  lagemonitor: (einsatzId: number) => [EINSATZ_KEYS.lagemonitor, einsatzId] as const,

  // Abgeleitetes
  // Die gerundeten Koordinaten sind Teil des Keys (Cache-Trefferquote + serverseitiger
  // Cache-Share hängen daran) — die Rundung passiert im Aufrufer, nicht hier.
  ortVorschau: (
    einsatzId: number,
    lat: number | null,
    lon: number | null,
    exclude: string | null,
  ) => [EINSATZ_KEYS.ortVorschau, einsatzId, lat, lon, exclude] as const,
  // Der getrimmte Suchtext ist der Key: gleiche Begriffe treffen den Client-Cache (LFH-638).
  ortSuche: (einsatzId: number, begriff: string) =>
    [EINSATZ_KEYS.ortSuche, einsatzId, begriff] as const,
  einsatzortSuche: (einsatzId: number, begriff: string) =>
    [EINSATZ_KEYS.einsatzortSuche, einsatzId, begriff] as const,
  // Download-Adresse der bereinigten Fassung ist der Key: ein Anhang ändert sich nie (LFH-759).
  anhangHeicVorschau: (einsatzId: number, href: string) =>
    [EINSATZ_KEYS.anhangHeicVorschau, einsatzId, href] as const,
  /** Eigene Anträge am Spiegel (LLH-1492), live über `einsatz`. */
  antraege: (einsatzId: number) => [EINSATZ_KEYS.antraege, einsatzId] as const,
  /** Nicht übernommene Erfassungen am Spiegel (LLH-1646), live über `einsatz`. */
  bruchstelle: (einsatzId: number) => [EINSATZ_KEYS.bruchstelle, einsatzId] as const,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Nicht-einsatz-scoped Query-Keys
// ═══════════════════════════════════════════════════════════════════════════════════════════

/**
 * Query-Key-Prefixe für alles, was NICHT unter einer `einsatzId` hängt. Bewusst nicht
 * `ORG_KEYS`: `admin-karte`/`karte-config` sind instanzweit, `fachebene` bezeichnet externe
 * Fremdquellen.
 *
 * Die Gliederung unten ist DOKUMENTATION. Erzwungen ist seit LFH-734 eine andere Partition:
 * jeder Key ist live über {@link ORG_STREAM_EVENTS} ODER steht in {@link NICHT_LIVE_GLOBAL_KEYS}
 * (`queryKeys.guard.test.ts`, Guard (g)).
 *
 * Die Wire-Strings sind EINGEFROREN und byte-gepinnt (`queryKeys.test.ts`): ein geänderter Key
 * bricht nichts, er trifft still ein anderes Cache-Fach.
 */
export const GLOBAL_KEYS = {
  // Mandant / Organisation
  einsaetze: 'einsaetze',
  benutzer: 'benutzer',
  organisation: 'organisation',
  orgEinstellungen: 'org-einstellungen',
  orgModulEinstellungen: 'org-modul-einstellungen',
  authProvider: 'auth-provider',
  // Anbindungen: Maschinenzugänge für Fremdsysteme (LLH-1652), Verwaltung.
  anbindungen: 'anbindungen',
  // Verlauf der Zustellversuche des Webhooks einer Anbindung (LLH-1656).
  anbindungWebhookVersuche: 'anbindung-webhook-versuche',
  // Einwurf-Zugänge für Absender ohne Signatur (LLH-1654), Verwaltung auf derselben Seite.
  einwurfZugaenge: 'einwurf-zugaenge',
  // Einsatzvorschläge aus Alarmmeldungen (LLH-1192): Band über den Kacheln auf „Einsätze“.
  einsatzvorschlaege: 'einsatzvorschlaege',
  // Helfergeräte der Org (Helfer-App): Liste samt Menüzahl und Stand des Org-QR, Verwaltung.
  helferGeraete: 'helfer-geraete',
  helferGeraeteOrgQr: 'helfer-geraete-org-qr',
  // Gruppen der Helfergeräte (LLH-2567), Verwaltung auf der Seite „Helfergeräte“.
  helferGruppen: 'helfer-gruppen',
  // Adapter (LLH-2018): Anbindungen, die der Hub selbst abruft, Verwaltung auf derselben Seite.
  adapter: 'adapter',
  // Verlauf der Abrufversuche eines Adapters (LLH-2018).
  adapterVersuche: 'adapter-versuche',
  // Abgerufene Veranstaltungen eines Adapters (LLH-2335).
  adapterVeranstaltungen: 'adapter-veranstaltungen',
  // Fahrzeuge aus Divera und ihre Zuordnung (LLH-2670).
  adapterDiveraFahrzeuge: 'adapter-divera-fahrzeuge',
  // Lagebild für Externe (LLH-1496): Abruf der Seite `/extern` mit dem Schlüssel aus dem Link.
  lagebildExtern: 'lagebild-extern',
  // Dokumenten-Eingang für Externe (LLH-2292): Prüfung des Codes auf der Seite `/eingang`.
  dokumentEingangCode: 'dokument-eingang-code',
  // Instanzkopplung (LLH-1490): Identität, Kopplungen und Unterschriftsschlüssel der Org.
  instanzkopplung: 'instanzkopplung',
  // Archiv-Schlüssel der Org (LLH-1494): Empfänger der Archive am Ende der Nachbereitung.
  orgArchivSchluessel: 'org-archiv-schluessel',
  // Archiv einspielen (LLH-1711): ob diese Instanz Blöcke annimmt (nicht am Hub).
  archivEinspielen: 'archiv-einspielen',
  // Herkunft der Stammdaten (LLH-1493): welche Zeilen vom Hub kommen; frisch mit `stammdaten`.
  stammdatenHerkunft: 'stammdaten-herkunft',
  // Offene Schnappschüsse des Stammdaten-Abrufs (LLH-1194): Hinweis „zum Prüfen“, nur für Admins.
  stammdatenSchnappschuesse: 'stammdaten-schnappschuesse',
  // Präferenzen des ANGEMELDETEN Benutzers.
  benutzerEinstellungen: 'benutzer-einstellungen',
  // Versionsstand der Instanz und Lesestand der Neuigkeiten (Spec `versionsstand`).
  versionsstand: 'versionsstand',
  // Abgelehnte Anträge des angemeldeten Kontos an Einsätzen ohne Spiegel (LLH-1648, nach der
  // Verwahrung am Hub); einsatzübergreifend in der Betriebszeile.
  abgelehnteAntraege: 'abgelehnte-antraege',
  // Laufende Sitzungen (LFH-1092): die eigenen und die einer Person für den Admin.
  sitzungen: 'sitzungen',
  // Passkeys einer Person (LLH-2174): die eigenen im Profil und die einer Person für den Admin.
  passkeys: 'passkeys',
  // Stand der Sitzungsbestätigung und ihre Wege (LLH-2174), gelesen beim Öffnen des Dialogs.
  bestaetigung: 'bestaetigung',
  // Stand der Demo-Daten der eigenen Organisation, nur für den System-Admin; 404 heißt „nicht
  // freigeschaltet“.
  demoDaten: 'demo-daten',
  // Aufbewahrung abgeschlossener Einsätze der eigenen Organisation (Übersicht, Archivakte,
  // Archiv-ETB), nur für den System-Admin.
  aufbewahrung: 'aufbewahrung',
  // Zugangsprotokoll (LFH-1097): Anmelde- und Admin-Spur, nur für den System-Admin.
  zugangsprotokoll: 'zugangsprotokoll',
  // Vorplanung ohne Einsatz (LLH-1585): Liste und Planungen, nur für Planer der Organisation.
  planungen: 'planungen',
  // Druckansicht einer Planung (LLH-1593): ein Schnappschuss außerhalb von `planungen`, damit das
  // Ereignis `planung` ihn nicht per Präfix auffrischt.
  planungDruck: 'planung-druck',
  // Skizzen an der Karte ohne Einsatz (LLH-2583): eigene und geteilte, kein Org-Ereignis.
  skizzen: 'skizzen',
  // Entwurf der Karte ohne Einsatz vor dem „Ablegen“ (LLH-2583): nur im Speicher der Sitzung.
  skizzeEntwurf: 'skizze-entwurf',

  // Stammdaten-Kataloge
  personal: 'personal',
  personalStatus: 'personal-status',
  personalVorschlaege: 'personal-vorschlaege',
  fahrzeuge: 'fahrzeuge',
  fahrzeugStatus: 'fahrzeug-status',
  fahrzeugVorschlaege: 'fahrzeug-vorschlaege',
  material: 'material',
  materialKategorien: 'material-kategorien',
  sprechgruppen: 'sprechgruppen',
  qualifikationen: 'qualifikationen',
  einheitTypen: 'einheit-typen',
  // Katalog „Einheiten-Vorlagen“ (LLH-1042). Nicht im Lagebild: im Einsatz gebildet wird nur
  // mit Netz (LLH-1049), und die Verwaltung arbeitet ohnehin online.
  einheitVorlagen: 'einheit-vorlagen',
  // Verpflegungsplan der Organisation (LLH-1058). Nicht im Lagebild: einen Tag aus der Vorlage
  // legt nur an, wer Netz hat; Zeitfenster entstehen ohne Netz nicht.
  verpflegungVorlagen: 'verpflegung-vorlagen',
  etbBausteine: 'etb-bausteine',
  // Eigene Begriffe der Org im Wortkatalog der Zeichen (LLH-2579). Nicht im Lagebild: ohne Stand
  // sucht die Schnellwahl im festen Katalog, und die Karte beschriftet mit dessen Kürzeln.
  zeichenBegriffe: 'zeichen-begriffe',
  // Drehbücher des Trainingsmodus (LLH-2716). Nicht im Lagebild: bearbeitet und gewählt wird nur
  // mit Netz, und Übende sollen sie nicht vorher lesen.
  drehbuecher: 'drehbuecher',
  stichwortVorschlaege: 'stichwort-vorschlaege',
  // Katalog „Einsatz-Vorlagen“ (LLH-1375). Nicht im Lagebild: gewählt wird eine Vorlage nur beim
  // Anlegen, und das geht nur mit Netz.
  einsatzVorlagen: 'einsatz-vorlagen',
  // Bestand der Bereitschaft auf der Übersicht der Verwaltung (LLH-1820). Zählt Stammdaten und
  // folgt deshalb ihren Ereignissen; neue Benutzer sieht die Seite beim nächsten Öffnen.
  bereitschaft: 'bereitschaft',
  // Personenauswahl im Anlegedialog (LLH-1820). Nicht live: sie lädt beim Aufklappen des Teils
  // „Mitglieder“ und gilt nur für diesen einen Dialog.
  mitgliedAuswahlAnlage: 'mitglied-auswahl-anlage',
  // Ortssuche ohne Einsatz (LFH-1175), etwa beim Anlegen. Nicht `ort-suche`: das ist der
  // Einsatz-Prefix der Lagekarte, ein gleicher Wire-String träfe dessen Fach.
  orgOrtSuche: 'org-ort-suche',
  // Ort-Vorschau ohne Einsatz (LLH-1376), aus demselben Grund nicht `ort-vorschau`.
  orgOrtVorschau: 'org-ort-vorschau',
  // Katalog „Externe Stellen“ (LFH-1194). Nicht im Lagebild: ohne Netz bleibt die meldende
  // Stelle Freitext, und Rufnummern gehören nicht ohne Not auf die Platte.
  externeStellen: 'externe-stellen',
  // Katalog der Führungsfunktionen mit Mandantenlabels (LFH-549). Nicht im Lagebild: gelesen
  // werden Snapshot und Auflösung, die im Auftrag stecken.
  fuehrungsfunktionen: 'fuehrungsfunktionen',
  // Einsatzrollen der Organisation mit ihren Rechten (LLH-2282), darunter das Fach `katalog` für
  // den Rechtekatalog. Nicht im Lagebild: die Rechte der Person im Einsatz liefert der Einsatz
  // selbst (`rechte`), die Rollen braucht nur, wer Zugriff vergibt, und das geht nur mit Netz.
  einsatzrollen: 'einsatzrollen',
  // Richtwerte des Unterkunftsrechners je Organisation (LLH-1520). Nicht im Lagebild: im Einsatz
  // liest der Rechner die Einsatz-Fassung (Unter-Key der Einstellungen), die die Org-Werte trägt.
  unterkunftRichtwerte: 'unterkunft-richtwerte',
  // Katalog „Schichtmodelle“ (LLH-1122). Nicht im Lagebild: der Einsatz trägt seine Kopie
  // (`einsatz-abloesungen`), und gewählt wird ein Modell nur mit Netz.
  schichtmodelle: 'schichtmodelle',
  // PZC-Listen (LLH-2549): Fachdaten aus dem Binary, für alle Organisationen gleich.
  pzcListen: 'pzc-listen',

  // Instanz / Betrieb — NICHT mandantenbezogen
  adminKarte: 'admin-karte',
  karteConfig: 'karte-config',
  // Datenträgerprüfung des Server-Rechners (LFH-1100), nur für den System-Admin.
  datentraeger: 'datentraeger',

  // Externe Quellen
  fachebene: 'fachebene',
} as const;

/** Ein globaler Key; nur die Lagebild-Allowlist unten braucht den Typ (LFH-723). */
type GlobalKey = (typeof GLOBAL_KEYS)[keyof typeof GLOBAL_KEYS];

/**
 * Dienstfilter der Stammdaten-Listen (`personal` / `fahrzeuge` / `material`). String-Union
 * statt boolean, weil der Wert als Key-Element auf der Wire liegt. Eingefroren: ein Umbau auf
 * ein Filter-Objekt änderte jeden Cache-Key dieser drei Listen.
 */
type Dienstfilter = 'alle' | 'im-dienst';

/** Die beiden Spuren unter dem `zugangsprotokoll`-Prefix (LFH-1097). */
export type ZugangsprotokollSpur = 'anmeldungen' | 'zugangsaenderungen';

/** Die drei adressierten Bereiche unter dem `aufbewahrung`-Prefix. */
type AufbewahrungBereich = 'akte' | 'etb' | 'antraege';

/** Die sieben Bereiche unter dem `admin-karte`-Prefix. */
type AdminKarteBereich =
  | 'katalog'
  | 'bau-status'
  | 'offline-karten'
  | 'baubare-regionen'
  | 'offline-katalog'
  | 'offline-vorhandene'
  | 'online-quellen'
  // LFH-993: Status der automatischen Aktualisierung der Offline-Karten.
  | 'aktualisierung';

/**
 * Typisierte Key-Factory für alle nicht-einsatz-scoped Queries. Wie bei {@link einsatzKeys} ist
 * der ARGUMENTLOSE Accessor zugleich der Invalidierungs-Prefix; Filter-Varianten hängen ein
 * Element an. Deshalb ZWEI Accessoren statt eines optionalen Arguments: `personal()`
 * invalidiert beide Fächer, `personalListe('alle')` adressiert genau eines.
 */
export const globalKeys = {
  // Mandant / Organisation — alle einelementig
  einsaetze: () => [GLOBAL_KEYS.einsaetze] as const,
  benutzer: () => [GLOBAL_KEYS.benutzer] as const,
  organisation: () => [GLOBAL_KEYS.organisation] as const,
  orgEinstellungen: () => [GLOBAL_KEYS.orgEinstellungen] as const,
  orgModulEinstellungen: () => [GLOBAL_KEYS.orgModulEinstellungen] as const,
  authProvider: () => [GLOBAL_KEYS.authProvider] as const,
  anbindungen: () => [GLOBAL_KEYS.anbindungen] as const,
  anbindungWebhookVersuche: (zugangId: string) =>
    [GLOBAL_KEYS.anbindungWebhookVersuche, zugangId] as const,
  einwurfZugaenge: () => [GLOBAL_KEYS.einwurfZugaenge] as const,
  einsatzvorschlaege: () => [GLOBAL_KEYS.einsatzvorschlaege] as const,
  einsatzvorschlag: (id: number) => [GLOBAL_KEYS.einsatzvorschlaege, id] as const,
  /** Personalverfügbarkeit aus Divera (LLH-2739): unter dem Präfix der Vorschläge, dasselbe
   * Org-Ereignis meldet sie. */
  verfuegbarkeit: () => [GLOBAL_KEYS.einsatzvorschlaege, 'verfuegbarkeit'] as const,
  helferGeraete: () => [GLOBAL_KEYS.helferGeraete] as const,
  helferGeraeteOrgQr: () => [GLOBAL_KEYS.helferGeraeteOrgQr] as const,
  helferGruppen: () => [GLOBAL_KEYS.helferGruppen] as const,
  /** Adapter der Org samt Arten und Zustand des Geheimnisspeichers (LLH-2018). */
  adapter: () => [GLOBAL_KEYS.adapter] as const,
  adapterVersuche: (adapterId: string) => [GLOBAL_KEYS.adapterVersuche, adapterId] as const,
  adapterVeranstaltungen: (adapterId: string) =>
    [GLOBAL_KEYS.adapterVeranstaltungen, adapterId] as const,
  adapterDiveraFahrzeuge: (adapterId: string) =>
    [GLOBAL_KEYS.adapterDiveraFahrzeuge, adapterId] as const,
  /** Abruf der Seite `/extern` (LLH-1496). Ohne den Schlüssel: der bleibt aus dem Cache. */
  lagebildExtern: () => [GLOBAL_KEYS.lagebildExtern] as const,
  /** Kartenkonfiguration der Seite `/extern`, mit dem Schlüssel des Links geholt (LLH-2200). */
  lagebildExternKarteConfig: () => [GLOBAL_KEYS.lagebildExtern, 'karte-config'] as const,
  /** Prüfung des Codes auf `/eingang` (LLH-2292). Ohne den Code: der bleibt aus dem Cache. */
  dokumentEingangCode: () => [GLOBAL_KEYS.dokumentEingangCode] as const,
  instanzkopplung: () => [GLOBAL_KEYS.instanzkopplung] as const,
  stammdatenHerkunft: () => [GLOBAL_KEYS.stammdatenHerkunft] as const,
  /** Offene Schnappschüsse des Stammdaten-Abrufs (LLH-1194), Hinweis über dem Personal. */
  stammdatenSchnappschuesse: () => [GLOBAL_KEYS.stammdatenSchnappschuesse] as const,
  orgArchivSchluessel: () => [GLOBAL_KEYS.orgArchivSchluessel] as const,
  archivEinspielen: () => [GLOBAL_KEYS.archivEinspielen] as const,
  /**
   * Halter des letzten Unterschriftsschlüssels (LLH-1605), für die Warnung der Benutzerverwaltung.
   * Liegt unter dem Prefix `instanzkopplung`: wer die Kopplungen abgleicht, gleicht sie mit ab.
   */
  instanzkopplungLetzteSchluessel: () =>
    [GLOBAL_KEYS.instanzkopplung, 'letzte-schluessel'] as const,
  /** Einsätze beim Gegenüber (LLH-1491), unter dem Prefix `instanzkopplung` wie die Kopplungen. */
  instanzkopplungFuehrung: () => [GLOBAL_KEYS.instanzkopplung, 'fuehrung'] as const,
  /**
   * Sitzungen (LFH-1092): der argumentlose Accessor ist der Invalidierungs-Prefix für beide
   * Fächer, die eigenen Sitzungen und die einer Person (für den Admin).
   */
  sitzungen: () => [GLOBAL_KEYS.sitzungen] as const,
  sitzungenEigene: () => [GLOBAL_KEYS.sitzungen, 'eigene'] as const,
  sitzungenVon: (benutzerId: number) => [GLOBAL_KEYS.sitzungen, 'benutzer', benutzerId] as const,
  /**
   * Passkeys (LLH-2174): der argumentlose Accessor ist der Invalidierungs-Prefix für beide Fächer,
   * die eigenen Passkeys und die einer Person (für den Admin).
   */
  passkeys: () => [GLOBAL_KEYS.passkeys] as const,
  passkeysEigene: () => [GLOBAL_KEYS.passkeys, 'eigene'] as const,
  passkeysVon: (benutzerId: number) => [GLOBAL_KEYS.passkeys, 'benutzer', benutzerId] as const,
  bestaetigung: () => [GLOBAL_KEYS.bestaetigung] as const,
  demoDaten: () => [GLOBAL_KEYS.demoDaten] as const,
  /**
   * Aufbewahrung: der ARGUMENTLOSE Accessor ist Übersicht UND Invalidierungs-Prefix für Akte und
   * Archiv-ETB. Der ETB-Typfilter hängt als Token an (`'alle'` ohne Filter), nie als Objekt.
   */
  aufbewahrung: () => [GLOBAL_KEYS.aufbewahrung] as const,
  aufbewahrungAkte: (einsatzId: number) =>
    [GLOBAL_KEYS.aufbewahrung, 'akte' satisfies AufbewahrungBereich, einsatzId] as const,
  aufbewahrungEtb: (einsatzId: number, typ: EtbTyp | undefined) =>
    [
      GLOBAL_KEYS.aufbewahrung,
      'etb' satisfies AufbewahrungBereich,
      einsatzId,
      typ ?? 'alle',
    ] as const,
  /** Löschersuchen nach Art. 17 eines Einsatzes (LFH-751). */
  aufbewahrungAntraege: (einsatzId: number) =>
    [GLOBAL_KEYS.aufbewahrung, 'antraege' satisfies AufbewahrungBereich, einsatzId] as const,
  /** Prefix beider Spuren des Zugangsprotokolls. */
  zugangsprotokoll: () => [GLOBAL_KEYS.zugangsprotokoll] as const,
  /** Liste der Planungen; zugleich Prefix jeder einzelnen Planung (LLH-1585). */
  planungen: () => [GLOBAL_KEYS.planungen] as const,
  planung: (planungId: number) => [GLOBAL_KEYS.planungen, planungId] as const,
  /** Karte der Planung (LLH-2582): unter dem Präfix der Planung, also live mit `planung`. */
  planungZonen: (planungId: number) => [GLOBAL_KEYS.planungen, planungId, 'zonen'] as const,
  planungZeichen: (planungId: number) => [GLOBAL_KEYS.planungen, planungId, 'zeichen'] as const,
  planungDruck: (planungId: number) => [GLOBAL_KEYS.planungDruck, planungId] as const,
  /** Skizzen (LLH-2583): Liste, eine Skizze und ihre Zeichnungen unter dem Präfix `skizzen`. */
  skizzen: () => [GLOBAL_KEYS.skizzen] as const,
  skizze: (skizzeId: number) => [GLOBAL_KEYS.skizzen, skizzeId] as const,
  skizzeZonen: (skizzeId: number) => [GLOBAL_KEYS.skizzen, skizzeId, 'zonen'] as const,
  skizzeZeichen: (skizzeId: number) => [GLOBAL_KEYS.skizzen, skizzeId, 'zeichen'] as const,
  /** Was an `/karte` gezeichnet, aber noch nicht abgelegt ist; nie vom Server. */
  skizzeEntwurf: () => [GLOBAL_KEYS.skizzeEntwurf] as const,
  /** Seitenkette einer Spur mit ihrem Filter. */
  zugangsprotokollSeiten: (
    spur: ZugangsprotokollSpur,
    filter: Readonly<Record<string, string | undefined>>,
  ) => [GLOBAL_KEYS.zugangsprotokoll, spur, filter] as const,

  // Stammdaten-Kataloge ohne Filter
  qualifikationen: () => [GLOBAL_KEYS.qualifikationen] as const,
  personalStatus: () => [GLOBAL_KEYS.personalStatus] as const,
  personalVorschlaege: () => [GLOBAL_KEYS.personalVorschlaege] as const,
  fahrzeugStatus: () => [GLOBAL_KEYS.fahrzeugStatus] as const,
  fahrzeugVorschlaege: () => [GLOBAL_KEYS.fahrzeugVorschlaege] as const,
  materialKategorien: () => [GLOBAL_KEYS.materialKategorien] as const,
  einheitTypen: () => [GLOBAL_KEYS.einheitTypen] as const,
  etbBausteine: () => [GLOBAL_KEYS.etbBausteine] as const,
  zeichenBegriffe: () => [GLOBAL_KEYS.zeichenBegriffe] as const,
  drehbuecher: () => [GLOBAL_KEYS.drehbuecher] as const,
  drehbuch: (id: number) => [GLOBAL_KEYS.drehbuecher, id] as const,
  stichwortVorschlaege: () => [GLOBAL_KEYS.stichwortVorschlaege] as const,
  einsatzVorlagen: () => [GLOBAL_KEYS.einsatzVorlagen] as const,
  bereitschaft: () => [GLOBAL_KEYS.bereitschaft] as const,
  mitgliedAuswahlAnlage: () => [GLOBAL_KEYS.mitgliedAuswahlAnlage] as const,
  fuehrungsfunktionen: () => [GLOBAL_KEYS.fuehrungsfunktionen] as const,
  einsatzrollen: () => [GLOBAL_KEYS.einsatzrollen] as const,
  einsatzrollenKatalog: () => [GLOBAL_KEYS.einsatzrollen, 'katalog'] as const,
  unterkunftRichtwerte: () => [GLOBAL_KEYS.unterkunftRichtwerte] as const,
  schichtmodelle: () => [GLOBAL_KEYS.schichtmodelle] as const,
  pzcListen: () => [GLOBAL_KEYS.pzcListen] as const,

  // Dienstfilter-Listen: barer Prefix (= Invalidierung beider Fächer) + adressiertes Fach
  personal: () => [GLOBAL_KEYS.personal] as const,
  personalListe: (filter: Dienstfilter) => [GLOBAL_KEYS.personal, filter] as const,
  fahrzeuge: () => [GLOBAL_KEYS.fahrzeuge] as const,
  fahrzeugeListe: (filter: Dienstfilter) => [GLOBAL_KEYS.fahrzeuge, filter] as const,
  material: () => [GLOBAL_KEYS.material] as const,
  materialListe: (filter: Dienstfilter) => [GLOBAL_KEYS.material, filter] as const,
  // Der bare Prefix invalidiert die Liste und die Paare mit Einsatz-Sprechgruppen (LLH-1645);
  // `stammdaten` nimmt ihn mit (LFH-734).
  sprechgruppen: () => [GLOBAL_KEYS.sprechgruppen] as const,
  sprechgruppenAlle: () => [GLOBAL_KEYS.sprechgruppen, 'alle'] as const,
  sprechgruppenAuchLokal: () => [GLOBAL_KEYS.sprechgruppen, 'auch-lokal'] as const,
  /**
   * Externe Stellen (LFH-1194): `'aktiv'` für die Vorschläge, `'alle'` für die Verwaltung. Der
   * argumentlose Accessor ist der Invalidierungs-Prefix beider Fächer.
   */
  externeStellen: () => [GLOBAL_KEYS.externeStellen] as const,
  externeStellenListe: (umfang: 'aktiv' | 'alle') => [GLOBAL_KEYS.externeStellen, umfang] as const,
  /**
   * Kanaladressen (LLH-2093), unter dem Prefix der Stellen einsortiert: dasselbe Org-Ereignis
   * (Stammdaten) frischt sie auf, und sie bleiben wie die Stellen aus dem Lagebild draußen.
   * Je Stelle für das Formular, als Sammlung (`kanal`) für die Auswahl im Senden-Dialog.
   */
  externeStelleKanaele: (stelleId: number) =>
    [GLOBAL_KEYS.externeStellen, 'kanaele', stelleId] as const,
  externeStellenKanaeleSammlung: (kanal: string) =>
    [GLOBAL_KEYS.externeStellen, 'kanaele-sammlung', kanal] as const,
  /**
   * Einheiten-Vorlagen (LLH-1042): `'alle'` für die Verwaltung, `'aktiv'` für das Bilden im
   * Einsatz (LLH-1049). Der argumentlose Accessor ist der Invalidierungs-Prefix beider Fächer.
   */
  einheitVorlagen: () => [GLOBAL_KEYS.einheitVorlagen] as const,
  einheitVorlagenListe: (scope: 'aktiv' | 'alle') => [GLOBAL_KEYS.einheitVorlagen, scope] as const,
  // Verpflegungsplan (LLH-1058): die Verwaltung liest `'alle'`, der Tag aus der Vorlage `'aktiv'`;
  // `stammdaten` invalidiert den baren Prefix und damit beide Fächer.
  verpflegungVorlagen: () => [GLOBAL_KEYS.verpflegungVorlagen] as const,
  verpflegungVorlagenListe: (scope: 'aktiv' | 'alle') =>
    [GLOBAL_KEYS.verpflegungVorlagen, scope] as const,

  /**
   * Präferenzen EINES Benutzers. Der Server-Slot ist pro Benutzer, sein Cache-Fach muss es auch
   * sein: `main.tsx` hält EINEN QueryClient für die Lebensdauer des Tabs, und am gemeinsamen
   * Fükw-Rechner sähe sonst die zweite Schicht das Gedächtnis der ersten und schriebe es in ihr
   * eigenes Serverfach zurück. Beim Abmelden zu räumen geht nicht: es gibt keinen solchen
   * Mechanismus, und eine Sitzung kann ohne Abmeldung enden (401).
   *
   * `null` heißt „niemand angemeldet“; das Fach bleibt leer, weil die Abfrage dann abgeschaltet
   * ist. KEIN barer Prefix-Accessor daneben. Die Bindung an die Id bleibt, obwohl `logout()`
   * seit LFH-723 den Cache räumt: sie hängt nicht daran, dass jeder Weg hinaus dort durchläuft.
   */
  benutzerEinstellungenVon: (benutzerId: number | null) =>
    [GLOBAL_KEYS.benutzerEinstellungen, benutzerId] as const,
  versionsstand: () => [GLOBAL_KEYS.versionsstand] as const,
  /** An die Person gebunden wie {@link benutzerEinstellungenVon}; `null` = niemand angemeldet. */
  abgelehnteAntraegeVon: (benutzerId: number | null) =>
    [GLOBAL_KEYS.abgelehnteAntraege, benutzerId] as const,

  // Karte: barer Prefix (invalidiereKarte trifft alle sieben Bereiche) + adressierter Bereich.
  datentraeger: () => [GLOBAL_KEYS.datentraeger] as const,
  adminKarte: () => [GLOBAL_KEYS.adminKarte] as const,
  adminKarteBereich: (bereich: AdminKarteBereich) => [GLOBAL_KEYS.adminKarte, bereich] as const,
  karteConfig: () => [GLOBAL_KEYS.karteConfig] as const,
  orgOrtSuche: (begriff: string) => [GLOBAL_KEYS.orgOrtSuche, begriff] as const,
  // Gerundete Koordinaten wie `einsatzKeys.ortVorschau`; die Rundung passiert im Aufrufer.
  orgOrtVorschau: (lat: number | null, lon: number | null) =>
    [GLOBAL_KEYS.orgOrtVorschau, lat, lon] as const,

  // Externe Fachebenen. `kritis` und `energie` tragen eine BBox im Key und haben einen eigenen
  // Accessor, sonst entstünden zwei Cache-Fächer für denselben Zustand. `bbox` ist
  // `string | null`, NICHT `undefined`.
  fachebene: (
    quelle: Exclude<UeberlagerungQuelle, 'kritis' | 'energie' | 'copernicus' | 'copernicus_bilder'>,
  ) => [GLOBAL_KEYS.fachebene, quelle] as const,
  fachebeneKritis: (bbox: string | null) => [GLOBAL_KEYS.fachebene, 'kritis', bbox] as const,
  fachebeneEnergie: (bbox: string | null) => [GLOBAL_KEYS.fachebene, 'energie', bbox] as const,
  /** Copernicus (LLH-1200): je Ausschnitt und Archiv-Schalter ein eigener Stand. */
  fachebeneCopernicus: (bbox: string | null, archiv: boolean) =>
    [GLOBAL_KEYS.fachebene, 'copernicus', bbox, archiv] as const,
  /** Copernicus-Satellitenbilder (LLH-2021): Schlüssel wie die Vektorebene. */
  fachebeneCopernicusBilder: (bbox: string | null, archiv: boolean) =>
    [GLOBAL_KEYS.fachebene, 'copernicus_bilder', bbox, archiv] as const,
  /** Drohnenlage (LLH-2106): einsatzbezogen, darum die Einsatz-ID im Key. */
  fachebeneDrohne: (einsatzId: number) => [GLOBAL_KEYS.fachebene, 'drohne', einsatzId] as const,
  /** Drohnenquellen der Org aus Sicht eines Einsatzes (LLH-2106): Zuschaltung, Mission, Halter. */
  drohnenQuellen: (einsatzId: number) =>
    [GLOBAL_KEYS.fachebene, 'drohne-quellen', einsatzId] as const,
} as const;

/**
 * Org-Ereignis (SSE `type`, LFH-734) → die globalen Prefixe, die es invalidiert. Wie bei
 * {@link EINSATZ_STREAM_EVENTS} beantwortet die Liste „welcher Cache könnte stale sein", nicht
 * „wer darf es erfahren" (das entscheidet der Server). Invalidiert wird der EINSTELLIGE Prefix
 * `[key]`, er trifft auch die Filter-Fächer (`personalListe('alle')`). Ohne aktiven Beobachter
 * wird nur markiert, nicht abgerufen; die Admin-Listen kosten Nicht-Admins deshalb nichts.
 *
 * Beide Ereignisse kommen über den Einsatz-Strom oder, außerhalb eines Einsatzes, über den
 * Org-Strom `/api/live` (`live/orgListener.ts`). Kontrakt gegen das Rust-`OrgLiveEvent`:
 * `orgLiveEvent.contract.test.ts`.
 */
export const ORG_STREAM_EVENTS = {
  // Die Liste samt Switcher und Sprungpalette, dazu die Admin-Listen, deren Zeilen an Einsätzen
  // hängen (Demo-Stand, Aufbewahrung).
  einsatzliste: [GLOBAL_KEYS.einsaetze, GLOBAL_KEYS.demoDaten, GLOBAL_KEYS.aufbewahrung],
  // Vorplanung (LLH-1585): Liste und jede Planung, nur an die Planer der Organisation. Die
  // Demo-Übersicht zählt Planungen mit.
  planung: [GLOBAL_KEYS.planungen, GLOBAL_KEYS.demoDaten],
  // Einsatzvorschläge (LLH-1192): Liste und jeder Vorschlag, nur an die Anlegeberechtigten.
  einsatzvorschlaege: [GLOBAL_KEYS.einsatzvorschlaege],
  stammdaten: [
    GLOBAL_KEYS.personal,
    GLOBAL_KEYS.personalStatus,
    GLOBAL_KEYS.personalVorschlaege,
    GLOBAL_KEYS.fahrzeuge,
    GLOBAL_KEYS.fahrzeugStatus,
    GLOBAL_KEYS.fahrzeugVorschlaege,
    GLOBAL_KEYS.material,
    GLOBAL_KEYS.materialKategorien,
    GLOBAL_KEYS.sprechgruppen,
    GLOBAL_KEYS.qualifikationen,
    GLOBAL_KEYS.einheitTypen,
    GLOBAL_KEYS.einheitVorlagen,
    GLOBAL_KEYS.verpflegungVorlagen,
    GLOBAL_KEYS.etbBausteine,
    GLOBAL_KEYS.zeichenBegriffe,
    GLOBAL_KEYS.drehbuecher,
    GLOBAL_KEYS.stichwortVorschlaege,
    GLOBAL_KEYS.einsatzVorlagen,
    GLOBAL_KEYS.bereitschaft,
    GLOBAL_KEYS.externeStellen,
    GLOBAL_KEYS.fuehrungsfunktionen,
    GLOBAL_KEYS.einsatzrollen,
    GLOBAL_KEYS.unterkunftRichtwerte,
    GLOBAL_KEYS.schichtmodelle,
    GLOBAL_KEYS.organisation,
    // Eine übernommene Nachlieferung vom Hub (LLH-1493) ändert, was „vom Hub“ ist.
    GLOBAL_KEYS.stammdatenHerkunft,
    // Eine Übernahme aus Datei oder Schnappschuss (LLH-2121) erledigt den Hinweis „zum Prüfen“ auf
    // jedem Schirm. Ein neuer Schnappschuss aus dem Lauf im Hintergrund meldet weiter nichts.
    GLOBAL_KEYS.stammdatenSchnappschuesse,
    // Die Liste zeigt den Namen der Organisation und Labels der Führungsfunktionen.
    GLOBAL_KEYS.einsaetze,
  ],
} as const satisfies Record<string, readonly GlobalKey[]>;

export type OrgStreamEvent = keyof typeof ORG_STREAM_EVENTS;

/** Alle live geführten globalen Prefixe, dedupliziert — der Vollabgleich nach `lagged` und
 *  nach jedem Wiederaufbau einer Live-Verbindung. */
export const ORG_LIVE_KEYS: readonly GlobalKey[] = [
  ...new Set(Object.values(ORG_STREAM_EVENTS).flat()),
];

/**
 * Globale Keys, die BEWUSST kein Org-Ereignis auffrischt (Spec `org-live`, „Bewusst nicht
 * live"). `queryKeys.guard.test.ts` verlangt, dass jeder Key aus {@link GLOBAL_KEYS} entweder in
 * {@link ORG_STREAM_EVENTS} auftaucht ODER hier steht.
 *
 * - `benutzer`, `authProvider`: Benutzerverwaltung und Anmeldewege, nur für den Admin.
 * - `anbindungen` (LLH-1652): Verwaltung der Maschinenzugänge; die eigene Änderung setzt die
 *   Antwort. Ablehnungen, „zuletzt genutzt“ und eine Freigabe am Einsatz (LLH-1638) zeigt der
 *   nächste Abruf, kein Ereignis je Anfrage eines Fremdsystems.
 * - `anbindungWebhookVersuche` (LLH-1656): Verlauf der Zustellversuche; der Lauf im Hintergrund
 *   meldet kein Ereignis je Versuch. Die Ansicht fragt im Takt der Liste nach.
 * - `einwurfZugaenge` (LLH-1654): Verwaltung der Einwurf-Zugänge; die eigene Änderung setzt die
 *   Antwort. „Zuletzt genutzt“ zeigt der nächste Abruf, kein Ereignis je Einwurf.
 * - `helferGeraete`, `helferGeraeteOrgQr` (LLH-2393): Verwaltung der Helfergeräte und Stand des
 *   Org-QR; die eigene Änderung setzt die Antwort, ein neuer Antrag zeigt der nächste Abruf
 *   (Menüzahl und Seite teilen den Key), kein Ereignis je Antrag.
 * - `helferGruppen` (LLH-2567): Gruppen der Helfergeräte; die eigene Änderung setzt die Antwort,
 *   nur die Leitung der Organisation schreibt sie.
 * - `adapter`, `adapterVersuche` (LLH-2018): Verwaltung der Adapter und Verlauf ihrer Abrufe; die
 *   eigene Änderung setzt die Antwort, den Zustand aus dem Lauf im Hintergrund zeigt der nächste
 *   Abruf (30 s), kein Ereignis je Abruf. Geheimnisse stehen in keinem der beiden.
 * - `adapterVeranstaltungen` (LLH-2335): abgerufene Veranstaltungen eines Adapters; der Lauf im
 *   Hintergrund schreibt sie, der nächste Abruf (30 s) zeigt sie, kein Ereignis je Abruf.
 * - `adapterDiveraFahrzeuge` (LLH-2670): Fahrzeuge aus Divera mit Zuordnung; wie die
 *   Veranstaltungen schreibt sie der Lauf, der nächste Abruf (30 s) zeigt sie.
 * - `lagebildExtern` (LLH-1496): Seite ohne Sitzung und ohne Live-Verbindung; sie fragt alle 30 s.
 * - `instanzkopplung` (LLH-1490): Verwaltung der Kopplungen; „zuletzt gesehen“ frischt ein Abruf
 *   alle 30 s auf, kein Org-Ereignis (die Meldungen einer anderen Instanz sind keine Fachdaten).
 * - `orgArchivSchluessel` (LLH-1494): Verwaltung der Archiv-Schlüssel, nur der System-Admin;
 *   die eigene Änderung setzt die Antwort.
 * - `archivEinspielen` (LLH-1711): ob die Instanz Archivblöcke annimmt; ändert sich nur mit einer
 *   Kopplung, gelesen beim Öffnen der Aufbewahrung.
 * - `orgEinstellungen`, `orgModulEinstellungen`: enger Lesekreis; ein Modulwechsel wirkt auf den
 *   Rechte-Schnappschuss der Einsatz-Ströme und ist ein eigenes Thema.
 * - `benutzerEinstellungen`: Präferenzen des angemeldeten Benutzers, nur er schreibt sie.
 * - `sitzungen`: Anmeldungen einer Person, gelesen beim Öffnen und nach dem Beenden.
 * - `passkeys` (LLH-2174): Passkeys einer Person, gelesen beim Öffnen und nach dem Entfernen oder
 *   Anlegen; eine Änderung am Konto meldet kein Org-Ereignis. Nie offline (Bezeichnung und
 *   Zeitpunkte gehören zum Konto, nicht zum Lagebild).
 * - `bestaetigung` (LLH-2174): Stand des Bestätigungsfensters der eigenen Sitzung; jedes Öffnen
 *   des Dialogs fragt frisch, ein Ereignis gäbe es nur für die eigene Sitzung.
 * - `abgelehnteAntraege` (LLH-1648): eigene abgelehnte Anträge nach der Verwahrung; die Ablehnung
 *   kam vorher, die Verwahrung meldet kein Org-Ereignis. Gelesen beim Laden, beim Fokus und nach
 *   dem Verwerfen.
 * - `adminKarte`, `karteConfig`, `datentraeger`: instanzweit, nicht mandantenbezogen.
 * - `fachebene`: externe Quellen mit eigener Nachfrage.
 * - `zugangsprotokoll`: geladen beim Öffnen und bei Filterwechsel, nie live (LFH-1097).
 * - `orgOrtSuche`: Adresssuche auf Enter wie `ortSuche` (LFH-1175, auch `/karte` ohne Einsatz,
 *   LLH-2574); nie live, nie offline (der Suchtext kann eine Personenadresse sein).
 * - `orgOrtVorschau`: abgeleiteter Geo-Lookup wie `ortVorschau` (LLH-1376); live zu invalidieren
 *   wäre schädlich (Nominatim-ToS).
 * - `planungDruck` (LLH-1593): derselbe Schnappschuss-Grundsatz wie `schichtplanDruck`; eine
 *   Änderung an der Planung darf Aushang und Zettel vor dem Druck nicht still ändern.
 * - `mitgliedAuswahlAnlage` (LLH-1820): Personenauswahl im Anlegedialog, geladen beim Aufklappen;
 *   wer inzwischen nicht mehr aufnehmbar ist, lehnt der Server beim Anlegen mit Namen ab.
 * - `pzcListen` (LLH-2549): Fachdaten im Binary; sie ändern sich nur mit einer neuen Version des
 *   Servers, nie im Betrieb.
 */
export const NICHT_LIVE_GLOBAL_KEYS = [
  // Skizzen (LLH-2583): eine geteilte Skizze lesen andere beim Öffnen frisch; der Entwurf lebt
  // nur im Speicher.
  GLOBAL_KEYS.skizzen,
  GLOBAL_KEYS.skizzeEntwurf,
  // Seite `/eingang` (LLH-2292): Externe ohne Sitzung, kein Org-Stream.
  GLOBAL_KEYS.dokumentEingangCode,
  GLOBAL_KEYS.benutzer,
  GLOBAL_KEYS.authProvider,
  GLOBAL_KEYS.anbindungen,
  GLOBAL_KEYS.anbindungWebhookVersuche,
  GLOBAL_KEYS.einwurfZugaenge,
  GLOBAL_KEYS.helferGeraete,
  GLOBAL_KEYS.helferGeraeteOrgQr,
  GLOBAL_KEYS.helferGruppen,
  GLOBAL_KEYS.adapter,
  GLOBAL_KEYS.adapterVersuche,
  GLOBAL_KEYS.adapterVeranstaltungen,
  GLOBAL_KEYS.adapterDiveraFahrzeuge,
  GLOBAL_KEYS.lagebildExtern,
  GLOBAL_KEYS.instanzkopplung,
  GLOBAL_KEYS.orgArchivSchluessel,
  GLOBAL_KEYS.archivEinspielen,
  GLOBAL_KEYS.orgEinstellungen,
  GLOBAL_KEYS.orgModulEinstellungen,
  GLOBAL_KEYS.benutzerEinstellungen,
  GLOBAL_KEYS.versionsstand,
  GLOBAL_KEYS.sitzungen,
  GLOBAL_KEYS.passkeys,
  GLOBAL_KEYS.bestaetigung,
  GLOBAL_KEYS.abgelehnteAntraege,
  GLOBAL_KEYS.adminKarte,
  GLOBAL_KEYS.karteConfig,
  GLOBAL_KEYS.datentraeger,
  GLOBAL_KEYS.fachebene,
  GLOBAL_KEYS.zugangsprotokoll,
  GLOBAL_KEYS.orgOrtSuche,
  GLOBAL_KEYS.orgOrtVorschau,
  GLOBAL_KEYS.planungDruck,
  GLOBAL_KEYS.mitgliedAuswahlAnlage,
  GLOBAL_KEYS.pzcListen,
] as const satisfies readonly GlobalKey[];

/**
 * Was vom Lagebild ohne Netz lesbar bleibt (LFH-723, design.md D3) — die EINE Quelle für
 * „was darf auf die Platte".
 *
 * Sie steht hier und nicht im Persister, damit Invalidierung, SSE-Fan-out und Vorhaltung über
 * dieselben Keys sprechen: ein URL-Cache daneben wäre eine zweite Wahrheit ohne Invalidierung
 * und ohne Benutzerbindung. Gelistet sind die fünf Ansichten ETB, Meldebild, Betroffene,
 * Aufträge und Lagekarte sowie die Rahmendaten, ohne die sie nicht rendern (Einsatzkopf,
 * Freigaben, Einstellungen, Zähler, Einsatzliste, Kartenkonfiguration, Organisation,
 * Fahrzeugstatus-Katalog, PZC-Listen), die Präferenzen der Person (Standard-Rufname, LFH-894), der
 * Verlauf ihrer Benachrichtigungen (LLH-1422), ihre offenen Alarme samt Übernahmen und die Liste samt Seite der Bereitstellungsräume (LLH-1318, LLH-2492). Von den Meldungen die Rückmeldungen und die festen Ansichten
 * des Eingangs (offen, Kennzahlen, überfällige Bestätigungen; LLH-2492), nicht die Liste, die Seiten
 * der abgeschlossenen und den Einzelabruf. Die eigene Führungsstelle und die Mitglieder liegen gekürzt darin (LLH-2492, Entscheidung
 * Ruben 05.12.2026, LLH-2315): die Führungsstelle ohne Adresse, Verbindungen und Vermerke, die
 * Mitglieder ohne Benutzernamen; die Betroffenen samt Auswahl mit PAT-Nummer
 * (`offline/lagebildKuerzung.ts`).
 * Dazu die Module ohne Personenbezug (LLH-2315): Gefahrenmatrix, Pegel, Wetter, Ablösung samt
 * Schichtplan, Verpflegung, Sprechgruppen, Fernmeldeskizze, Lagebesprechung und von den
 * Erinnerungen die offenen und die Kennzahlen.
 *
 * Bewusst draußen: Druck (ein Schnappschuss), Personen-Audit samt Listenzugriffen der
 * Personenliste (LFH-916, nur für die Einsatzleitung), die Auswahl „Bestätigt von“ am Gerät
 * (LFH-1046, Geräte speichern nichts), die Personenauswahl im Zugriff (LFH-1141: Namen der Org,
 * und ohne Netz nimmt niemand jemanden auf), Chat, Dokumente, die
 * Anhanglisten der Erfassungsmodule samt UHS-Zugriffsprotokoll (LFH-21/LFH-758: ohne Netz lädt
 * keine Datei, und Dateinamen an einer UHS können Patienten nennen), HEIC-Vorschau
 * (Object-URLs, nur im Speicher, LFH-759),
 * Snapshot-Dokumente, Fremdquellen, Org-Einstellungs- und Admin-Keys samt der
 * Modul-Vorgaben am Einsatz (LLH-1183, nur der Editor liest sie, wie die Overrides), der
 * Funktionskatalog (LFH-549: Aufträge tragen Snapshot und Auflösung selbst), die externen
 * Stellen (LFH-1194: ohne Netz bleibt die meldende Stelle Freitext; Rufnummern), die
 * Schichtmodelle (LLH-1122: der Einsatz trägt seine Kopie), das Informationstelefon
 * außer seiner Zählung (Rückrufnummern, LFH-554 design.md D8; Zählung seit LLH-2494), die Bild-Anlagen an
 * Lagebericht und Befehl (LFH-1028: ohne Netz lädt kein Bild), die Tierliste (LLH-1123: sie
 * trägt Halterkontakt und Kennzeichnung; die Kartenebene „Tiere" liest seit LLH-2492 stattdessen
 * die schmalen Tiermarker ohne Halter und Freitexte, die im Lagebild liegen), von den Bereitstellungsräumen Verlauf und Dialogdaten (LLH-1318; die Seite
 * eines Raums liegt seit LLH-2492 darin) und die Vorgabe je Funktion (LLH-1421: nur
 * die Einstellungsseite liest sie, geschrieben wird mit Netz) und die offenen Punkte vor dem
 * Abschluss (LLH-1814: ohne Netz schließt niemand ab).
 * `lagebildOffline.guard.test.ts` vergleicht die Liste mit JEDEM verwalteten Prefix.
 */
export const LAGEBILD_OFFLINE = {
  einsatz: [
    // Rahmen. Freigaben statt Overrides (LFH-669): ohne sie lädt keine Seite die Daten eines
    // fremden Moduls; die Overrides liest nur noch der Editor (Einstellungs-Key, draußen).
    EINSATZ_KEYS.einsatz,
    EINSATZ_KEYS.modulFreigaben,
    EINSATZ_KEYS.einstellungen,
    EINSATZ_KEYS.modulZaehler,
    // ETB — nur in seinen festen Ansichten ({@link istFesteEtbAnsicht}, LFH-939 D4). Ergebnisse
    // freier Eingaben (Volltext, Zeitraum, Einheit, Nummernsprung der Palette, Bezugssuche)
    // filtert `istLagebildOfflineKey` heraus; ihr kurzes `gcTime` setzt `api/queryClient.ts`.
    EINSATZ_KEYS.etb,
    // Meldebild
    EINSATZ_KEYS.einheiten,
    EINSATZ_KEYS.personal,
    EINSATZ_KEYS.fahrzeuge,
    EINSATZ_KEYS.material,
    EINSATZ_KEYS.abschnitte,
    EINSATZ_KEYS.auftraege,
    // Spalte „Im Einsatz" (LFH-552)
    EINSATZ_KEYS.kraefteZeitachse,
    // Aufträge
    EINSATZ_KEYS.befehle,
    // Betroffene — ohne Freitexte und Fundort (LFH-1095, `offline/lagebildKuerzung.ts`).
    EINSATZ_KEYS.personen,
    // Auswahl ohne Freitexte (LFH-940, D8): hält die Personensuche der Palette ohne Netz.
    EINSATZ_KEYS.personenAuswahl,
    // Vorschläge zum Rettungsmittel (LLH-1332): die Verbleib-Maske merkt ohne Netz vor.
    EINSATZ_KEYS.personenTransportmittel,
    // Krankenhäuser als Ziel (LLH-2551): Bezeichnung, Ort, Fachrichtungen; ohne Rufnummer.
    EINSATZ_KEYS.personenKrankenhaeuser,
    EINSATZ_KEYS.uhs,
    // Lagekarte
    EINSATZ_KEYS.zonen,
    EINSATZ_KEYS.freieZeichen,
    EINSATZ_KEYS.gefahrengebiete,
    EINSATZ_KEYS.schaeden,
    EINSATZ_KEYS.schadenMarker,
    // Tiermarker der Karte (LLH-2492): Art, Status, Koordinate; ohne Halter und Freitexte.
    EINSATZ_KEYS.tierMarker,
    EINSATZ_KEYS.lagemeldungen,
    EINSATZ_KEYS.fuehrungskraefte,
    // Eigene Führungsstelle (LLH-2492): Gegenstelle in Funkplan und Kommunikationsplan, Marker der
    // Lagekarte. Gekürzt ohne Adresse, Verbindungen und Vermerke (LFH-849: personenbezogen).
    EINSATZ_KEYS.fuehrungsstelle,
    // Mitglieder (LLH-2492): Besetzung in Kommunikationsplan, Organigramm und Skizze; gekürzt ohne
    // Benutzernamen (Anmeldekennung).
    EINSATZ_KEYS.mitglieder,
    EINSATZ_KEYS.betreuung,
    EINSATZ_KEYS.evakuierung,
    // Bereitstellungsräume (LLH-1318, Entscheidung Ruben 01.11.2026): die Liste mit Belegung,
    // ungekürzt wie die Betreuungsstellen — Standort und Notiz beschreiben den Raum, keine Person.
    // Sie trägt die Modulseite, die Kartenebene und den Materialort. Die Seite eines Raums liegt
    // seit LLH-2492 ebenso ungekürzt darin (lockert LLH-1318, Entscheidung Ruben 05.12.2026,
    // LLH-2315): ohne sie öffnet sich nach dem Neuladen ohne Netz kein Raum. Verlauf und die
    // Daten der Dialoge (erwartete Kräfte, Stamm-Treffer) bleiben draußen.
    EINSATZ_KEYS.br,
    EINSATZ_KEYS.brDetail,
    EINSATZ_KEYS.kartenAnsicht,
    EINSATZ_KEYS.kartenbilder,
    // Fremdebenen (LLH-2099): Liste und je Ebene das normierte GeoJSON, damit die Karte ohne Netz
    // dieselben Ebenen zeigt; die Daten nur im Budget (LLH-2130, `offline/fremdebenenBudget.ts`).
    EINSATZ_KEYS.fremdebenen,
    EINSATZ_KEYS.fremdebeneDaten,
    EINSATZ_KEYS.lageSnapshot,
    // Verlauf der eigenen Benachrichtigungen (LLH-1422): ohne Netz lesbar, „Alle gelesen“ wird
    // vorgemerkt (`offline/schreiben.ts`). Die Detailzeile liest der Server nur aus Retain-Spalten
    // (Nummern, Labels; `crates/lifeline-einsatz/src/benachrichtigung/text.rs`), Freitexte stehen nicht darin.
    EINSATZ_KEYS.benachrichtigungVerlauf,
    // Offene Alarme mit demselben Text und wer sie übernommen hat: Ohne sie stünde nach einem
    // Neuladen ohne Netz kein Alarm mehr da. „Gesehen“ wird vorgemerkt, Übernehmen braucht Netz.
    EINSATZ_KEYS.alarme,
    EINSATZ_KEYS.uebernahmen,
    // Ohne Personenbezug (LLH-2315, Paket A / LLH-2491): Sachtext, externe Daten, Einheiten und
    // Zeiten. Lesbar ohne Netz, vorgemerkt wird hier nichts (eine Änderung überschriebe Bestehendes).
    // Gefahrenmatrix: Bewertung je Gebiet; das Bewerten bleibt online (ADR-0008).
    EINSATZ_KEYS.gefahrenmatrix,
    // Pegel (samt Vorhersage und Verlauf) und Wetter: externe Quellen. Ohne Netz zeigen sie Mess-
    // bzw. Abrufzeit, „veraltet“ und abgelaufene Warnungen als solche (`wetter/wetterStand.ts`).
    EINSATZ_KEYS.pegel,
    EINSATZ_KEYS.wetter,
    // Ablösung und Schichtplan: Einheiten und Zeiten, die Besatzung als Namen wie im Personal. Ein
    // Vollzug verschiebt Kräfte und bleibt online; die Druckansicht hat einen eigenen Prefix.
    EINSATZ_KEYS.abloesungen,
    // Verpflegung: die Ausgabe ist vormerkbar (LFH-688), also muss es auch etwas zum Zählen geben.
    EINSATZ_KEYS.verpflegung,
    // Sprechgruppen des Einsatzes: Funkplan und Fernmeldeskizze lesen sie ohne Netz mit.
    EINSATZ_KEYS.sprechgruppen,
    // Lagebesprechung, Stand und Verlauf (löst LLH-1111 ab): ein vorgemerkter Abschluss ergäbe zwei
    // Abschlüsse von zwei Geräten, deshalb nur lesen.
    EINSATZ_KEYS.lagebesprechung,
  ],
  /** Einzelne Sub-Keys eines sonst ungelisteten Prefix: `[prefix, einsatzId, sub]`. */
  einsatzUnterKeys: [
    [EINSATZ_KEYS.meldungen, 'rueckmeldungen'],
    // Meldungseingang in festen Ansichten (LLH-2315/LLH-2492): die Arbeitsliste der Sichter
    // (offen je Richtung, Kennzahlen, überfällige Bestätigungen); der Text liegt über den
    // ETB-Eintrag ohnehin auf der Platte. Seiten der abgeschlossenen, Einzelabruf und Vollliste
    // bleiben draußen.
    [EINSATZ_KEYS.meldungen, 'offen'],
    [EINSATZ_KEYS.meldungen, 'kennzahlen'],
    [EINSATZ_KEYS.meldungen, 'bestaetigung-ueberfaellig'],
    // Kommunikationsplan (LFH-848, design.md D9): die Telefonliste wird gebraucht, wenn der Server
    // weg ist. Der Prefix des Fernmeldewesens (LLH-1180) steht nur mit einzelnen Unter-Keys hier.
    [EINSATZ_KEYS.fernmeldewesen, 'kommunikationsplan'],
    // Fernmeldeskizze (LLH-2315): lesbar ohne Netz; bearbeitet wird sie nur mit Server (versioniert,
    // 409). Die Besetzung kommt aus den Mitgliedern, die seit LLH-2492 gekürzt vorgehalten werden.
    [EINSATZ_KEYS.fernmeldewesen, 'skizze'],
    // Fassungen der Fernmeldepläne (LLH-2606): die Liste und die Dokumente der geltenden und
    // kommenden Fassungen je Ausschnitt; abgelöste fallen (`offline/fassungenVorhalt.ts`). Das
    // Dokument gekürzt wie live, nur das Telefon der Führungsstelle bleibt (Entscheidung Ruben
    // 16.12.2026: der Ausdruck ohne Netz ist derselbe wie mit Netz).
    [EINSATZ_KEYS.fernmeldewesen, 'fassungen'],
    // Erinnerungen (LLH-2315): nur die offenen und die Kennzahlen, Fristen laufen ohne Netz weiter.
    // Die abgeschlossenen (Seitenkette) und die Vollliste bleiben draußen.
    [EINSATZ_KEYS.erinnerungen, 'offen'],
    [EINSATZ_KEYS.erinnerungen, 'kennzahlen'],
    // Zählung des Informationstelefons (LLH-2494): nur Zahlen. Liste und einzelne Anrufe tragen
    // Namen und Rückrufnummern von Bürgern und bleiben draußen.
    [EINSATZ_KEYS.infotelefon, 'zaehler'],
  ],
  global: [
    GLOBAL_KEYS.einsaetze,
    GLOBAL_KEYS.karteConfig,
    GLOBAL_KEYS.organisation,
    GLOBAL_KEYS.fahrzeugStatus,
    // Präferenzen der Person (LFH-894): ohne den Standard-Rufnamen hielte die Von/An-Pflicht
    // jede Erfassung nach einem Kaltstart ohne Server auf. Das Fach trägt sonst nur das
    // Palettengedächtnis; der Datensatz ist an die Person gebunden und geht beim Abmelden.
    GLOBAL_KEYS.benutzerEinstellungen,
    // PZC-Listen (LLH-2550): Fachdaten aus dem Binary ohne Personenbezug. Ohne sie bliebe die
    // Indikation im Paneel „Transport festlegen“ ohne Netz leer, und ein vorgemerkter Transport
    // trüge keinen Code.
    GLOBAL_KEYS.pzcListen,
  ],
} as const satisfies {
  einsatz: readonly EinsatzKey[];
  einsatzUnterKeys: readonly (readonly [EinsatzKey, string])[];
  global: readonly GlobalKey[];
};

const LAGEBILD_EINSATZ: ReadonlySet<unknown> = new Set<unknown>(LAGEBILD_OFFLINE.einsatz);
const LAGEBILD_GLOBAL: ReadonlySet<unknown> = new Set<unknown>(LAGEBILD_OFFLINE.global);

/**
 * Filterfelder, die eine FESTE ETB-Ansicht ergeben (LFH-939, design.md D4): Gesamtliste, je ein
 * Reiter je Typ, feste Ausschnitte (Überblick, Lage-Dashboard, Bezugswahl ohne Suche). Ihre Menge
 * ist begrenzt. Eine Positivliste statt einer Negativliste: ein neues Filterfeld landet nicht
 * still auf der Platte, es muss hier aufgenommen werden. `ohne_system` ist der Schalter der
 * Vorgabe-Ansicht (Systemeinträge aus, kwc2yszv D6), keine freie Eingabe.
 */
const ETB_FESTE_FILTERFELDER: ReadonlySet<string> = new Set([
  'typ',
  'limit',
  'ohne_system',
  'ordnung',
]);

/**
 * Ist dieser ETB-Key eine feste Ansicht? Liste (`['etb', id, filter]`), Zähler
 * (`['etb', id, 'zaehler', filter]`) und Lesemarke. Alles mit einer freien Eingabe (Volltext,
 * Zeitraum, Einheit, Nummernsprung, Bezugssuche, Lageentwicklung) ist es nicht.
 */
export function istFesteEtbAnsicht(key: readonly unknown[]): boolean {
  if (key[0] !== EINSATZ_KEYS.etb || typeof key[1] !== 'number') return false;
  if (key.length === 2 || key[2] === 'lesemarke') return true;
  const filter = key[2] === 'zaehler' ? key[3] : key[2];
  if (filter === null || typeof filter !== 'object' || Array.isArray(filter)) return false;
  return Object.entries(filter).every(
    ([feld, wert]) => wert === undefined || ETB_FESTE_FILTERFELDER.has(feld),
  );
}

/** Gehört der Key zur Allowlist {@link LAGEBILD_OFFLINE}? Einsatz-Keys verlangen an Stelle 1
 *  eine Einsatz-ID, wie jeder Accessor von {@link einsatzKeys} sie setzt. */
export function istLagebildOfflineKey(key: readonly unknown[]): boolean {
  if (LAGEBILD_GLOBAL.has(key[0])) return true;
  if (typeof key[1] !== 'number') return false;
  if (key[0] === EINSATZ_KEYS.etb) return istFesteEtbAnsicht(key);
  if (LAGEBILD_EINSATZ.has(key[0])) return true;
  return LAGEBILD_OFFLINE.einsatzUnterKeys.some(
    ([prefix, unter]) => key[0] === prefix && key[2] === unter,
  );
}

/** Die Teile der Kopplung, an denen der Stand eines Geräts hängt (`GeraetAnzeige` aus `/me`). */
export type GeraetOfflineBindung = Pick<GeraetAnzeige, 'ansicht' | 'einsatz_id' | 'stelle_id'>;

/**
 * Was ein gekoppeltes Gerät ohne Netz vorhält, je Ansicht (LLH-2493, ADR-0165; ersetzt D8 der
 * LFH-892). Ein Gerät schreibt NUR diese Keys, und nur im eigenen Einsatz; die Liste der Person
 * ({@link LAGEBILD_OFFLINE}) gilt für ein Gerät nie. Gekürzt wird wie bei einer Person
 * (`offline/lagebildKuerzung.ts`). Grenze (Abstimmung 06.12.2026): Personen nur in den
 * UHS-Ansichten (der Server liefert dort nur die eigene UHS), das Detail einer Person nie;
 * Einheiten und Abschnitte tragen Führer- und Mitgliedernamen und bleiben draußen. Gehalten von
 * `api/geraetOffline.guard.test.ts`.
 */
const GERAET_UHS = [
  EINSATZ_KEYS.einsatz,
  EINSATZ_KEYS.modulFreigaben,
  EINSATZ_KEYS.personen,
  // Nur die eigene UHS ({@link GERAET_STELLEN_DETAIL}).
  EINSATZ_KEYS.uhsDetail,
  // „Bestätigt von“ (LFH-1046): Namen von Einsatzkräften, nicht von Patienten.
  EINSATZ_KEYS.personenBestaetiger,
  // Verbleib-Maske: Vorschläge zum Transportmittel und Krankenhäuser als Ziel (LLH-2551, ohne
  // Personenbezug und ohne Rufnummer).
  EINSATZ_KEYS.personenTransportmittel,
  EINSATZ_KEYS.personenKrankenhaeuser,
  // Reiter „Material“ (LLH-2536): der Server liefert nur die Posten der eigenen UHS, ohne
  // Personenbezug. Die letzten Bewegungen (Name, wer gebucht hat) bleiben draußen.
  EINSATZ_KEYS.material,
] as const;

export const GERAET_OFFLINE = {
  'uhs-tablet': GERAET_UHS,
  'uhs-laptop': GERAET_UHS,
  verpflegung: [EINSATZ_KEYS.einsatz, EINSATZ_KEYS.modulFreigaben, EINSATZ_KEYS.verpflegung],
  // Belegung melden: die Stelle nur mit Zahlen. Betroffene und Registrierliste bleiben draußen.
  betreuungsstelle: [EINSATZ_KEYS.einsatz, EINSATZ_KEYS.modulFreigaben, EINSATZ_KEYS.betreuung],
  // Der eigene Raum: Einheiten und Fahrzeuge nur mit Namen und Funkrufnamen. Reiter „Material“
  // (LLH-2555): der Server liefert nur die Posten des eigenen Raums, ohne Personenbezug; die
  // letzten Bewegungen bleiben draußen wie an der UHS.
  bereitstellungsraum: [
    EINSATZ_KEYS.einsatz,
    EINSATZ_KEYS.modulFreigaben,
    EINSATZ_KEYS.brDetail,
    EINSATZ_KEYS.material,
  ],
  // Nur die Kopplung selbst: Melden geht über die Bindung, die Listen tragen Namen.
  einsatzabschnitt: [EINSATZ_KEYS.einsatz, EINSATZ_KEYS.modulFreigaben],
  einheit: [EINSATZ_KEYS.einsatz, EINSATZ_KEYS.modulFreigaben],
  // Unbeaufsichtigt und ohne Bildschirmsperre: kein Stand, auch kein Kopf.
  lagemonitor: [],
  helfer: [],
  // Gespielte Leitstelle (LLH-2721): läuft im Server, kein Gerät, kein Stand.
  leitstelle: [],
} as const satisfies Record<Funktionsansicht, readonly EinsatzKey[]>;

/** Detail-Keys einer Stelle (`[prefix, einsatzId, stelleId]`): nur die eigene. */
const GERAET_STELLEN_DETAIL: ReadonlySet<unknown> = new Set<unknown>([
  EINSATZ_KEYS.uhsDetail,
  EINSATZ_KEYS.brDetail,
]);

/** Positivliste der Ansicht; leer für eine Ansicht, die dieses Bundle nicht kennt (neuerer
 *  Server, älteres Bundle aus dem Service Worker): dann hält das Gerät nichts. */
function geraetListe(ansicht: Funktionsansicht): readonly EinsatzKey[] {
  return (GERAET_OFFLINE as Partial<Record<string, readonly EinsatzKey[]>>)[ansicht] ?? [];
}

/** Hält diese Ansicht überhaupt einen Stand (und damit einen Kopf) auf der Platte? */
export function haeltGeraetStand(ansicht: Funktionsansicht): boolean {
  return geraetListe(ansicht).length > 0;
}

/** Gehört der Key zur Positivliste der Ansicht dieses Geräts, im eigenen Einsatz und bei einem
 *  Stellen-Detail an der eigenen Stelle? Globale Keys nie. */
export function istGeraetOfflineKey(
  bindung: GeraetOfflineBindung,
  key: readonly unknown[],
): boolean {
  if (key[1] !== bindung.einsatz_id) return false;
  const liste: readonly unknown[] = geraetListe(bindung.ansicht);
  if (!liste.includes(key[0])) return false;
  if (GERAET_STELLEN_DETAIL.has(key[0])) {
    return bindung.stelle_id != null && key[2] === bindung.stelle_id;
  }
  return true;
}
