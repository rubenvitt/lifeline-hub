// Barrel über die aus Rust generierten Schemas (`types.generated.ts`, LFH-120). Nicht von Hand
// pflegen: Response-Typen ändern sich über die Rust-Structs + `scripts/check-typ-codegen.sh`.
// FE-lokale Typen (Eingabe-Bodies, Record-Maps) sind unten als „kein Backend-Schema“ markiert.
import type { components } from './types.generated';

type S = components['schemas'];

// ============================== Auth ==============================
export type AuthProvider = S['AuthProviderAnzeige'];
export type AppCode = S['AppCode'];
export type Einmalpasswort = S['Einmalpasswort'];
// TOTP-Enroll-DTOs (`/api/auth/totp/enroll/start|finish`).
export type TotpEnrollStart = S['TotpEnrollStart'];
export type TotpEnrollFinish = S['TotpEnrollFinish'];
/** Antwort von `GET /api/auth/me`: der Benutzer, bei einer Gerätesitzung (LFH-892) mit `geraet`. */
export type MeAntwort = S['MeAntwort'];
// Bestand der Bereitschaft (LLH-1820, `GET /api/administration/inventory`).
export type Bereitschaft = S['Bereitschaft'];

// ============================== Gerätekopplung (LFH-892) ==============================
export type Funktionsansicht = S['Funktionsansicht'];
export type GeraetAnzeige = S['GeraetAnzeige'];
export type LagemonitorAnzeige = S['LagemonitorAnzeige'];
export type LagemonitorKachel = S['LagemonitorKachel'];
export type LagemonitorDrohne = S['LagemonitorDrohne'];
export type LagemonitorUhs = S['LagemonitorUhs'];
export type LagemonitorZone = S['LagemonitorZone'];
export type LagemonitorAbschnitt = S['LagemonitorAbschnitt'];
export type LagemonitorZeichen = S['LagemonitorZeichen'];
export type LagemonitorSanitaetsdienst = S['LagemonitorSanitaetsdienst'];
export type KopplungAnzeige = S['KopplungAnzeige'];
export type KopplungStatus = S['KopplungStatus'];
export type KopplungMitCode = S['KopplungMitCode'];
export type KopplungsCode = S['KopplungsCode'];
export type GeraeteUebersicht = S['GeraeteUebersicht'];
export type HelferAnzeige = S['HelferAnzeige'];
export type HelferEinladungAnzeige = S['HelferEinladungAnzeige'];
export type HelferStatus = S['HelferStatus'];
export type HelferUebersicht = S['HelferUebersicht'];
export type HelferZiel = S['HelferZiel'];
export type HelferZielArt = S['HelferZielArt'];
// Helfergeräte der Organisation (Helfer-App, Admin-Seite „Helfergeräte“) und ihr Org-QR
export type GeraetZustand = S['GeraetZustand'];
export type HelferGeraetAnzeige = S['HelferGeraetAnzeige'];
export type HelferGeraetEinladung = S['HelferGeraetEinladung'];
export type HelferGeraetEinladungStand = S['HelferGeraetEinladungStand'];
// Helfer-Alarm (LLH-2566/LLH-2567): Gruppen der Helfergeräte, Alarm in den Einsatz
export type HelferGruppe = S['HelferGruppe'];
export type HelferAlarmAnzeige = S['HelferAlarmAnzeige'];
export type AlarmEmpfaengerAnzeige = S['AlarmEmpfaengerAnzeige'];
export type AlarmAntwort = S['AlarmAntwort'];
export type AlarmAusgeloest = S['AlarmAusgeloest'];
export type HelferGruppeErreichbarkeit = S['Erreichbarkeit'];
// Anbindungen: Maschinenzugänge für Fremdsysteme (LLH-1652)
export type AnbindungenListe = S['AnbindungenListe'];
export type AnbindungAnzeige = S['AnbindungAnzeige'];
export type AnbindungAblehnung = S['AnbindungAblehnung'];
export type AnbindungCode = S['AnbindungCode'];
// Freigabe eines Einsatzes für eine Anbindung durch die Einsatzleitung (LLH-1638)
export type AnbindungFreigabe = S['AnbindungFreigabe'];
export type Scope = S['Scope'];
// Einwurf-Zugänge: Absender ohne Signatur (LLH-1654)
export type EinwurfZugaengeListe = S['EinwurfZugaengeListe'];
export type EinwurfZugangAnzeige = S['EinwurfZugangAnzeige'];
export type EinwurfZugangSchluessel = S['EinwurfZugangSchluessel'];
export type EinwurfFreigabe = S['EinwurfFreigabe'];
// Alarmübernahme (LLH-1192, ADR-0198): Profil und Deutung am Einwurf-Zugang, Einsatzvorschläge.
export type AlarmProfil = S['AlarmProfil'];
export type AlarmDeutung = S['AlarmDeutung'];
export type Einsatzvorschlag = S['Einsatzvorschlag'];
export type EinsatzvorschlagDetail = S['EinsatzvorschlagDetail'];
export type EinsatzvorschlagListe = S['EinsatzvorschlagListe'];
export type EinsatzvorschlagVerlaufEintrag = S['EinsatzvorschlagVerlaufEintrag'];
// Rückmeldungen und Verfügbarkeit aus Divera, nur als Zahl (LLH-2739).
export type DiveraZahl = S['DiveraZahl'];
export type DiveraRueckmeldungen = S['DiveraRueckmeldungen'];
export type DiveraVerfuegbarkeit = S['DiveraVerfuegbarkeit'];
export type DiveraVerfuegbarkeitListe = S['DiveraVerfuegbarkeitListe'];
export type EinsatzAlarmRueckmeldungen = S['EinsatzAlarmRueckmeldungen'];
export type EinwurfTransport = S['EinwurfTransport'];
export type ZugangZustand = S['ZugangZustand'];
// Webhook einer Anbindung (LLH-1656).
export type WebhookAnzeige = S['WebhookAnzeige'];
export type WebhookLetzterFehler = S['WebhookLetzterFehler'];
export type WebhookVersuch = S['WebhookVersuch'];
export type WebhookTestErgebnis = S['WebhookTestErgebnis'];
export type WebhookZertifikat = S['WebhookZertifikat'];
export type WebhookZustand = S['WebhookZustand'];
export type WebhookFehler = S['WebhookFehler'];
export type RuhtGrund = S['RuhtGrund'];
export type EventType = S['EventType'];
export type AblehnungGrund = S['AblehnungGrund'];
// Adapter: Anbindungen, die der Hub selbst abruft (LLH-2017/LLH-2018)
export type AdapterListe = S['AdapterListe'];
export type AdapterAnzeige = S['AdapterAnzeige'];
export type AdapterArtAnzeige = S['AdapterArtAnzeige'];
export type AdapterFeld = S['Feld'];
export type AdapterFeldTyp = S['FeldTyp'];
export type AdapterPlatz = S['Platz'];
export type AdapterGeheimnisAnzeige = S['AdapterGeheimnisAnzeige'];
export type AdapterLetzterFehler = S['AdapterLetzterFehler'];
export type AdapterUebergabe = S['AdapterUebergabe'];
export type AdapterVersuchAnzeige = S['AdapterVersuchAnzeige'];
// Webhook-Adresse, die den Abruf anstößt (LLH-2669)
export type AdapterWebhookAnzeige = S['AdapterWebhookAnzeige'];
export type AdapterWebhookNeu = S['AdapterWebhookNeu'];
// Abgerufene Veranstaltungen eines Adapters (LLH-2335)
export type VeranstaltungAnzeige = S['VeranstaltungAnzeige'];
// LLH-2670: Zuordnung der Divera-Fahrzeuge (Art `divera_fms`).
export type DiveraZuordnung = S['DiveraZuordnung'];
export type DiveraFahrzeugZeile = S['DiveraFahrzeugZeile'];
export type StammfahrzeugWahl = S['StammfahrzeugWahl'];
export type ZuordnungEintrag = S['ZuordnungEintrag'];
export type VeranstaltungsArt = S['VeranstaltungsArt'];
export type VeranstaltungsStatus = S['VeranstaltungsStatus'];
export type AdapterPruefErgebnis = S['AdapterPruefErgebnis'];
// Anbindung „Postfach (IMAP)“ (LLH-1195)
export type AdapterAbgewiesen = S['AdapterAbgewiesen'];
export type PostfachProfil = S['PostfachProfil'];
export type PostfachMailTest = S['PostfachMailTest'];
export type PostfachMailTestAlarm = S['PostfachMailTestAlarm'];
/** Art einer Meldung der Alarmübernahme (nicht `lage/alarmZeile` AlarmArt). */
export type AlarmMeldungArt = S['AlarmArt'];
export type AlarmOrt = S['AlarmOrt'];
export type AdapterZustand = S['AdapterZustand'];
export type AdapterFehler = S['AdapterFehler'];
export type GeheimnisspeicherZustand = S['GeheimnisspeicherZustand'];
// Lagebild für Externe (LLH-1496)
export type LagebildStufe = S['LagebildStufe'];
export type LagebildDauer = S['LagebildDauer'];
export type LagebildFreigabeAnzeige = S['LagebildFreigabeAnzeige'];
export type LagebildOeffnung = S['LagebildOeffnung'];
export type LagebildFreigabeMitSchluessel = S['LagebildFreigabeMitSchluessel'];
export type LagebildExtern = S['LagebildExtern'];
export type LagebildEinsatz = S['LagebildEinsatz'];
export type LagebildQuelle = S['LagebildQuelle'];
export type GeoJsonFeatureCollection = S['GeoJsonFeatureCollection'];
// Instanzkopplung (LLH-1490)
export type InstanzUebersicht = S['InstanzUebersicht'];
export type InstanzKopplungAnzeige = S['InstanzKopplungAnzeige'];
export type InstanzStammdatenStand = S['InstanzStammdatenStand'];
export type KontoKonfliktAnzeige = S['KontoKonfliktAnzeige'];
export type StammdatenHerkunftAnzeige = S['StammdatenHerkunftAnzeige'];
export type StammdatenArt = S['StammdatenArt'];
export type ElwVerlorenAntwort = S['ElwVerlorenAntwort'];
export type InstanzKopplungRichtung = S['InstanzKopplungRichtung'];
// Direktkopplung vor Ort (LLH-1497).
export type InstanzKopplungArt = S['InstanzKopplungArt'];
export type InstanzZertifikatZustand = S['InstanzZertifikatZustand'];
export type InstanzLanAntwort = S['InstanzLanAntwort'];
export type InstanzGefunden = S['InstanzGefunden'];
export type InstanzKopplungZustand = S['InstanzKopplungZustand'];
export type InstanzProtokoll = S['InstanzProtokoll'];
// Spiegel und Anträge (LLH-1492)
export type InstanzSpiegelStand = S['InstanzSpiegelStand'];
export type InstanzSpiegelEinsatz = S['InstanzSpiegelEinsatz'];
export type EinsatzSpiegelAnzeige = S['EinsatzSpiegelAnzeige'];
/** Ein Hub, dessen iOS-Push das Relais sperrt (LLH-2074). */
export type IosPushHubSperre = S['IosPushHubSperre'];
export type EinsatzVerwahrungAnzeige = S['EinsatzVerwahrungAnzeige'];
export type SpiegelAntragAnzeige = S['SpiegelAntragAnzeige'];
export type AbgelehnterAntragAnzeige = S['AbgelehnterAntragAnzeige'];
// Nicht übernommene Erfassungen am Spiegel (LLH-1646).
export type BruchErfassung = S['BruchErfassung'];
export type BruchAlleErgebnis = S['BruchAlleErgebnis'];
export type KopplungscodeAntwort = S['KopplungscodeAntwort'];
export type UnterschriftSchluesselAnzeige = S['UnterschriftSchluesselAnzeige'];
export type UnterschriftSchluesselZustand = S['UnterschriftSchluesselZustand'];
export type UnterschriftSchluesselHerkunft = S['UnterschriftSchluesselHerkunft'];
export type UnterschriftRegistrierenStart = S['UnterschriftRegistrierenStart'];
export type UnterschriftGegenzeichnenStart = S['UnterschriftGegenzeichnenStart'];
export type UnterschriftAssertion = S['UnterschriftAssertion'];
export type LetzterSchluesselHalter = S['LetzterSchluesselHalter'];
// Führung je Einsatz (LLH-1491)
export type EinsatzFuehrung = S['EinsatzFuehrung'];
export type FuehrungAnzeige = S['FuehrungAnzeige'];
export type FuehrungOffen = S['FuehrungOffen'];
export type FuehrungGegenueber = S['FuehrungGegenueber'];
export type FuehrungVerlaufEintrag = S['FuehrungVerlaufEintrag'];
export type FuehrungWechselArt = S['FuehrungWechselArt'];
export type FuehrungCodeAntwort = S['FuehrungCodeAntwort'];
export type AnsichtSperre = S['AnsichtSperre'];
export type AnsichtAuswahl = S['AnsichtAuswahl'];
export type Bindungsart = S['Bindungsart'];

// ============================== Benutzer / Einsatz ==============================
export type SystemRolle = S['SystemRolle'];
export type OrgRolle = S['OrgRolle'];
export type BenutzerAnzeige = S['BenutzerAnzeige'];
/** Eine laufende Sitzung in der Sitzungsliste (LFH-1092). */
export type SitzungAnzeige = S['SitzungAnzeige'];
export type SitzungenBeendet = S['SitzungenBeendet'];
/** Ein Passkey in der Liste, ohne Schlüsseldaten (LLH-2174). */
export type PasskeyAnzeige = S['PasskeyAnzeige'];
export type PasskeysEntfernt = S['PasskeysEntfernt'];
/** Stand der Sitzungsbestätigung und die Wege dazu (LLH-2174). */
export type ConfirmStatus = S['ConfirmStatus'];
export type ConfirmMethod = S['ConfirmMethod'];
export type EinsatzStatus = S['EinsatzStatus'];
export type EinsatzRolle = S['EinsatzRolle'];
export type Einsatzart = S['Einsatzart'];
/** Aktive lagebezogene Kennzahl am Einsatz (LFH-640) — Auslöser eines Lageplatzes im Lage-Dashboard. */
export type Lagekennzahl = S['Lagekennzahl'];
/** Antwort der Wahl der Lagekennzahlen (LLH-1371, `PUT …/situation-metric-selection`). */
export type LagekennzahlWahl = S['LagekennzahlWahl'];
export type EinsatzAnzeige = S['EinsatzAnzeige'];
/** Die offene Übung eines Einsatzes mit ihrer Uhr (LLH-2715), im Kopf als `exercise`. */
export type UebungAnzeige = S['UebungAnzeige'];
export type UebungZustand = S['UebungZustand'];
/** Drehbuch des Trainingsmodus (LLH-2716): Dokument im Format `lifeline-hub/drehbuch`. */
export type Drehbuch = S['Drehbuch'];
export type DrehbuchRolle = S['Rolle'];
export type DrehbuchEinlage = S['Einlage'];
export type DrehbuchAbsender = S['EinlageAbsender'];
export type Rollenart = S['Rollenart'];
export type Einlageweg = S['Einlageweg'];
export type Reaktion = S['Reaktion'];
export type DrehbuchKopf = S['DrehbuchKopf'];
export type GespeichertesDrehbuch = S['GespeichertesDrehbuch'];
/** Rollen einer Übung und ihre Stellen (LLH-2716). */
export type UebungBesetzung = S['UebungBesetzung'];
export type UebungRolle = S['UebungRolle'];
export type Zuordnung = S['RollenZuordnung'];
/** Regie der Übung (LLH-2717): Einlagen mit Zustand und Ausgabeweg. */
export type UebungEinlagen = S['UebungEinlagen'];
// Auswertung der Übung (LLH-2724, `GET /api/incidents/{id}/exercises/{uid}/evaluation`).
export type UebungEintrag = S['UebungEintrag'];
export type UebungAuswertung = S['UebungAuswertung'];
export type AuswertungUebung = S['AuswertungUebung'];
export type AuswertungZusammenfassung = S['AuswertungZusammenfassung'];
export type AuswertungKennzahl = S['AuswertungKennzahl'];
export type AuswertungLaengste = S['AuswertungLaengste'];
export type AuswertungEinlage = S['AuswertungEinlage'];
export type AuswertungEreignis = S['AuswertungEreignis'];
export type AuswertungErfasst = S['AuswertungErfasst'];
export type AuswertungReaktion = S['AuswertungReaktion'];
export type AuswertungKandidat = S['AuswertungKandidat'];
export type AuswertungSchritt = S['AuswertungSchritt'];
export type AuswertungHerkunft = S['AuswertungHerkunft'];
export type ReaktionStand = S['ReaktionStand'];
export type Nachweis = S['Nachweis'];
export type NachweisArt = S['NachweisArt'];
export type ErfasstZuordnung = S['ErfasstZuordnung'];
export type ReaktionSetzen = S['ReaktionSetzen'];
export type UebungEinlage = S['UebungEinlage'];
export type EinlageZustand = S['EinlageZustand'];
export type EinlageAusgabe = S['EinlageAusgabe'];
/** Offene Punkte vor dem Einsatzabschluss (LLH-1814). */
export type AbschlussPruefung = S['AbschlussPruefung'];
export type AbschlussAufbewahrung = S['AbschlussAufbewahrung'];
export type AbschlussGruppe = S['AbschlussGruppe'];
export type AbschlussEintrag = S['AbschlussEintrag'];
export type AbschlussKraefte = S['AbschlussKraefte'];
export type AbschlussKraft = S['AbschlussKraft'];
export type MitgliedAnzeige = S['MitgliedAnzeige'];
export type MitgliedAuswahl = S['MitgliedAuswahl'];
export type StichwortVorschlag = S['StichwortVorschlag'];
/** Präferenzen des angemeldeten Benutzers. `eintraege` ist SPARSE: ein fehlender Schlüssel
 *  heißt „nie geschrieben“; der Wert ist ein opaker Text, dessen Form nur der Besitzer des
 *  Schlüssels kennt. */
export type BenutzerEinstellungen = S['BenutzerEinstellungenAnzeige'];
export type VersionsstandAnzeige = S['VersionsstandAnzeige'];

// ============================== Benachrichtigungen (kcjecn9e) ==============================
export type BenachrichtigungArt = S['BenachrichtigungArt'];
export type BenachrichtigungStufe = S['BenachrichtigungStufe'];
export type BenachrichtigungBezugTyp = S['BenachrichtigungBezugTyp'];
/** Eine Benachrichtigung mit dem Text, den der Server beim Lesen bildet. */
export type BenachrichtigungAnzeige = S['BenachrichtigungAnzeige'];
/** Nutzlast von `benachrichtigung` (Einsatz-Strom) und `org_benachrichtigung` (Org-Kanal). */
export type BenachrichtigungEreignis = S['BenachrichtigungEreignis'];
/** Verlauf eines Einsatzes samt Zahl der ungelesenen Eingänge (LLH-1143, design.md D3). */
export type BenachrichtigungVerlauf = S['BenachrichtigungVerlauf'];
/** Die offenen eigenen Alarme, je Sache einer, auch gesehene. */
export type OpenAlarms = S['OpenAlarms'];
export type OpenAlarm = S['OpenAlarm'];
/** Eine Sache, die sich übernehmen lässt. */
export type TakeoverReference = S['TakeoverReference'];
/** Eine laufende Übernahme („Ich übernehme das“). */
export type UebernahmeAnzeige = S['UebernahmeAnzeige'];
/** Vorgabe je Funktion am Einsatz (LLH-1421, design.md D4). */
export type BenachrichtigungVorgaben = S['BenachrichtigungVorgaben'];
export type BenachrichtigungVorgabeArt = S['BenachrichtigungVorgabeArt'];
/** Spalte der Vorgabe: Führungsfunktion oder `ohne`. */
export type VorgabeFunktion = S['VorgabeFunktion'];
/** Antwort von `GET /api/web-push` (LLH-1223): Schlüssel der Instanz, Abo dieser Sitzung. */
export type WebPushStand = S['WebPushStand'];
export type IosPushStand = S['IosPushStand'];
export type AndroidPushStand = S['AndroidPushStand'];

// ============================== Karten-/Anzeige-Defaults ==============================
export type BasemapModus = S['BasemapModus'];
export type Zeitdarstellung = S['Zeitdarstellung'];
export type EinheitenSystem = S['EinheitenSystem'];
export type Koordinatenformat = S['Koordinatenformat'];

/** Sichtbarkeit der externen Lage-Layer als Karten-Default pro Einsatz. Kein Backend-Schema:
 *  Rust serialisiert `fachebenen_sichtbar` untypisiert; FE-lokale Formgebung. */
export interface FachebenenSichtbar {
  nina: boolean;
  dwd: boolean;
  pegelonline: boolean;
  // Opak durchgereicht, aber ein Typ, der weniger Felder behauptet als die Daten haben, führt
  // in die Irre.
  hochwasser: boolean;
  odl: boolean;
  kritis: boolean;
  autobahn: boolean;
}

// ============================== Datenträgerprüfung (LFH-1100) ==============================
/** Letztes Ergebnis der Datenträgerprüfung des Server-Rechners, nur für den System-Admin. */
export type DatentraegerStatus = S['DatentraegerStatus'];
export type DatentraegerOrt = S['DatentraegerOrt'];

// ============================== Demo-Daten ==============================
/** Stand der Demo-Daten der eigenen Organisation, die eine Antwort aller Endpunkte: je Lage ein
 *  Eintrag (LLH-1576). `import` fehlt ohne aktiven Import der Lage, `bericht` fehlt, solange sie
 *  nie importiert wurde. */
export type DemoDatenStatus = S['DemoDatenStatus'];
export type DemoLage = S['DemoLage'];
export type DemoLageStatus = S['DemoLageStatus'];
export type DemoBerichtZeile = S['DemoBerichtZeile'];
export type DemoStammdatenArt = S['DemoStammdatenArt'];
export type DemoVorgang = S['DemoVorgang'];
/** Antwort von Import und Neu-Import: der Status plus die Zugänge der Übungskonten (LLH-2316). */
export type DemoImportAntwort = S['DemoImportAntwort'];
/** Body von Import und Neu-Import (kein Backend-Schema, wie andere Eingabe-Bodies). */
export interface DemoImportEingabe {
  uebungskonten: boolean;
}
export type UebungskontoZugang = S['UebungskontoZugang'];
export type UebungskontoRolle = S['UebungskontoRolle'];

// ============================== Admin — Org-weite Einstellungen ==============================
export type OrgEinstellungen = S['OrgEinstellungenAnzeige'];

/** PUT-Body für org-weite Einstellungen (PUT /api/org-settings, Vollersatz).
 *  Kein Backend-Schema, FE-lokal. */
export interface OrgEinstellungenUpdate {
  zeitzone: string | null;
  zeitdarstellung: Zeitdarstellung | null;
  einheiten: EinheitenSystem | null;
  koordinatenformat: Koordinatenformat | null;
  /** Kennung der PZC-Liste (`GET /api/pzc-lists`); null = Vorgabe. */
  pzc_liste: string | null;
  retention_dauer_tage: number | null;
  /** Skelett-Frist in Tagen ab Abschluss (LFH-750); null = das Skelett bleibt unbegrenzt. */
  skelett_dauer_tage: number | null;
  /** Bestätigt das erstmalige Setzen oder Verkürzen der Skelett-Frist; ohne → 409. */
  skelett_dauer_bestaetigt?: boolean;
  /** Nachbereitung in Tagen ab Abschluss (LLH-1494); null = keine. */
  nachbereitung_tage: number | null;
  etb_nummer_praefix: string | null;
  meldung_nummer_praefix: string | null;
  auftrag_nummer_praefix: string | null;
  /** Präfix der Einsatznummer (LFH-617) — beim Anlegen in die Nummer eingefroren. */
  einsatz_nummer_praefix: string | null;
  meldung_bestaetigung_frist_min: number | null;
  auftrag_quittierung_frist_min: number | null;
  rueckmeldung_frist_min: number | null;
  br_wartezeit_schwelle_min: number | null;
  /** Auto-ETB-Dual-Publish: false schaltet ab; true/null = an. */
  auto_etb_eintraege: boolean | null;
  /** Kategorie-Vorgaben (LFH-749). Fehlt das Feld, bleiben sie am Server unverändert — nur die
   *  Sektion „Einsatz-Defaults“ schickt es mit. */
  aufbewahrung_kategorien?: KategorieVorgabe[];
  /** „Ortung im Einsatz“ (Helfer-App). Fehlt das Feld, bleibt der Schalter am Server, wie er ist;
   *  nur die Sektion „Einsatz-Vorgaben“ schickt es mit. Einschalten bestätigt die Einwilligung. */
  ortung_im_einsatz?: boolean;
  /** „Auch Personen orten“; nur zusammen mit `ortung_im_einsatz` (sonst 422). */
  ortung_personen?: boolean;
  /** Org-Schalter „Trainingsmodus“ (LLH-2715): aus sperrt alle Schreibwege einer Übung außer Beenden. */
  trainingsmodus?: boolean;
  /** Vorgabe der geführten Vorsichtung in der Helfer-App (LLH-2449): Kennung der Fassung aus
   *  `crates/lifeline-einsatz/src/helfer/vorsichtung.json`; null = keine Vorgabe, die Wahl bleibt am Handy. */
  vorsichtung_verfahren: string | null;
}

/** Benötigte Rolle eines Moduls (Spec `modul-freigabe`, LFH-1150); `null` = frei. Der Server
 *  typisiert das Feld als freien String und weist andere Werte mit 400 ab. */
export type BenoetigteRolle = 'admin' | 'fuehrungskraft' | 'einsatzfuehrung';

/** Vorgabe der Organisation für ein Modul (LLH-1179): Rolle und aufgelöste Sichtbarkeit
 *  (`false` nur, wenn die Organisation das Modul ausblendet). */
export type OrgModulEinstellung = S['OrgModulEinstellung'];

/** Org-weite Modul-Vorgaben (GET /api/org-module-settings): Map modul_key → Vorgabe; fehlt ein
 *  Key, gibt die Organisation nichts vor (sichtbar, frei). Die Map ist FE-lokal, der Eintrag nicht. */
export type OrgModulEinstellungen = Record<string, OrgModulEinstellung>;

/** PUT-Eingabe einer Org-Modul-Vorgabe; der Client schickt immer beide Felder (design.md D5 der
 *  Change `archive/2026-10-13-ivtkmf43-org-modul-sichtbarkeit`). Kein Backend-Schema, FE-lokal. */
export interface OrgModulEinstellungUpdate {
  benoetigte_rolle: BenoetigteRolle | null;
  sichtbar: boolean;
}

export type EinsatzEinstellungen = S['EinstellungenMitOrgDefaults'];

/** PUT-Eingabe (Vollersatz) der Einsatz-Einstellungen. Kein Backend-Schema, FE-lokal. */
export interface EinstellungenUpdate {
  standard_modul: string | null;
  basemap_modus: BasemapModus | null;
  karten_zoom_start: number | null;
  fachebenen_sichtbar: FachebenenSichtbar | null;
  zeitzone: string | null;
  zeitdarstellung: Zeitdarstellung | null;
  einheiten: EinheitenSystem | null;
  koordinatenformat: Koordinatenformat | null;
  /** Kennung der PZC-Liste; null = die der Organisation, sonst die Vorgabe. */
  pzc_liste: string | null;
  // Verhalten & Automatik.
  etb_nummer_praefix: string | null;
  etb_nummer_start: number | null;
  meldung_nummer_praefix: string | null;
  meldung_nummer_start: number | null;
  auftrag_nummer_praefix: string | null;
  auftrag_nummer_start: number | null;
  meldung_bestaetigung_frist_min: number | null;
  auftrag_quittierung_frist_min: number | null;
  rueckmeldung_frist_min: number | null;
  br_wartezeit_schwelle_min: number | null;
  /** Auto-ETB-Dual-Publish: false schaltet ab; true/null = an. */
  auto_etb_eintraege: boolean | null;
  /** Aufbewahrungs-Dauer-Politik in Tagen (LFH-135); null/0 = keine Auto-Frist. */
  retention_dauer_tage: number | null;
}

export type ModulOverride = S['EinsatzModulOverride'];

/** Map `modul_key → Override` (Rohdaten des Editors „Module"); fehlt ein Key, hat der Einsatz keinen Override.
 *  Kein Backend-Schema, FE-lokal. */
export type ModulOverrides = Record<string, ModulOverride>;

/** Effektive Freigabe eines Moduls für den angemeldeten Benutzer (LFH-669). */
export type ModulFreigabe = S['ModulFreigabe'];

/** Antwort von `GET /api/incidents/{id}/module-access`: ein Eintrag je Modul-Key der Registry.
 *  Die Map selbst ist kein Backend-Schema, FE-lokal. */
export type ModulFreigaben = Record<string, ModulFreigabe>;

/** PUT-Eingabe eines einzelnen Modul-Overrides. Kein Backend-Schema, FE-lokal. */
export interface ModulOverrideUpdate {
  /** Eigener Wert des Einsatzes; `null` = erbt (Organisation ?? sichtbar, LLH-1179). */
  sichtbar: boolean | null;
  benoetigte_rolle: BenoetigteRolle | null;
}

// ============================== ETB ==============================
export type EtbTyp = S['EtbTyp'];
/** Quelle eines Versands im Ausgangskorb (LLH-2093). */
export type QuelleArt = S['QuelleArt'];
export type MeldeWeg = S['MeldeWeg'];
export type EtbEintragAnzeige = S['EtbEintragAnzeige'];
export type Zeitstelle = S['Zeitstelle'];
export type EtbBaustein = S['EtbBaustein'];
export type ZeichenBegriff = S['ZeichenBegriff'];
/** Katalog „Externe Stellen“ (LFH-1194). */
export type ExterneStelle = S['ExterneStelle'];
export type ExterneStelleArt = S['ExterneStelleArt'];
/** Mailadresse (und später weitere Kanäle) einer externen Stelle (LLH-2093). */
export type ExterneStelleKanal = S['ExterneStelleKanal'];
export type KrankenhausAuswahl = S['KrankenhausAuswahl'];
export type KanalArt = S['KanalArt'];
/** Adresse samt Stelle, für die Auswahl im Senden-Dialog. */
export type KanalMitStelle = S['KanalMitStelle'];
/** Ein Versand des Ausgangskorbs, wie ihn die Versandliste zeigt (LLH-2093). */
export type Versand = S['Versand'];
export type VersandZustand = S['VersandZustand'];
/** Fehlercode eines Versands und `grund` einer 422-Antwort beim Senden (LLH-2093). */
export type AusgangFehler = S['AusgangFehler'];
export type SendenAnfrage = S['CreateDeliveriesBody'];
/** Eigener Lesestand im Tagebuch eines Einsatzes (LFH-611). */
export type EtbLesemarke = S['EtbLesemarkeAnzeige'];
/** Exakte Zahl der ETB-Einträge gesamt und je Typ, filtertreu zur Liste (LFH-612). */
export type EtbZaehler = S['EtbZaehlerAnzeige'];
export type EtbTimeline = S['EtbTimeline'];
/** Zähler je erlaubtem Modul für den Navigationsrahmen (LFH-612); ein fehlendes Feld heißt
 *  „Modul nicht erlaubt", nicht 0. */
export type ModulZaehler = S['ModulZaehlerAnzeige'];
/** Trefferzahl eines ETB-Filters ohne Seitendeckel (LFH-619, Sammeltreffer der Palette). */
export type EtbAnzahl = S['EtbAnzahlAnzeige'];

// ============================== SSE-Live-Feed ==============================
/** Wire-Event-Namen des Einsatz-Live-Feeds; Kontrakt gegen `EINSATZ_STREAM_EVENTS`
 *  (queryKeys.ts) via `liveEvent.contract.test.ts`. Wahrheitsquelle: Rust `LiveEvent`. */
export type LiveEvent = S['LiveEvent'];
/** Wire-Event-Namen der Org-Ereignisse (LFH-734); Kontrakt gegen `ORG_STREAM_EVENTS`
 *  (queryKeys.ts) via `orgLiveEvent.contract.test.ts`. Wahrheitsquelle: Rust `OrgLiveEvent`. */
export type OrgLiveEvent = S['OrgLiveEvent'];

// ============================== Fahrzeuge / Material / Personal ==============================
export type Dienststatus = S['Dienststatus'];
export type StatusKategorie = S['StatusKategorie'];
export type Staerke = S['Staerke'];
export type Fahrzeug = S['FahrzeugAnzeige'];
export type FahrzeugVorschlaege = S['FahrzeugVorschlaege'];
export type FahrzeugStatus = S['FahrzeugStatus'];
export type EinsatzFahrzeug = S['EinsatzFahrzeugAnzeige'];
export type EntlassungVorzustand = S['EntlassungVorzustand'];
export type EntlassungAntwort = S['EntlassungAntwort'];
/** Beleg eines Statuswechsels für „Rückgängig“ (LLH-1781). */
export type StatusRuecknahmeBeleg = S['StatusRuecknahmeBeleg'];
/** Antwort des Status-PATCH: das Fahrzeug, dazu der Beleg bei einem echten Wechsel. */
export type FahrzeugPatchAntwort = S['FahrzeugPatchAntwort'];
export type SammelStatusAntwort = S['SammelStatusAntwort'];
export type SammelRuecknahmeAntwort = S['SammelRuecknahmeAntwort'];
export type NichtGeaendert = S['NichtGeaendert'];
/** Beleg eines Personal- oder Einheitsstatuswechsels für „Rückgängig“ (LLH-1986). */
export type HandStatusRuecknahmeBeleg = S['HandStatusRuecknahmeBeleg'];
/** Beleg eines Materialstatuswechsels für „Rückgängig“ (LLH-1986). */
export type MaterialStatusRuecknahmeBeleg = S['MaterialStatusRuecknahmeBeleg'];
/** Antwort des PATCH einer Kraft: die Kraft, dazu der Beleg bei einem echten Statuswechsel. */
export type PersonalPatchAntwort = S['PersonalPatchAntwort'];
/** Antwort des PATCH eines Postens: der Posten, dazu der Beleg bei einem echten Statuswechsel. */
export type MaterialPatchAntwort = S['MaterialPatchAntwort'];
export type MaterialMovement = S['MaterialMovement'];
export type MaterialMovementEntry = S['MaterialMovementEntry'];
export type MaterialMovementKind = S['MaterialMovementKind'];
export type MaterialMovementResult = S['MaterialMovementResult'];
/** Antwort des Handstatus-PUT: die Einheit, dazu der Beleg bei einem echten Wechsel. */
export type EinheitStatusAntwort = S['EinheitStatusAntwort'];
export type EntlassungRuecknahmeAntwort = S['EntlassungRuecknahmeAntwort'];
export type RuecknahmeAusgelassen = S['RuecknahmeAusgelassen'];
/** Wer beim Entlassen einer Einheit geht (LLH-2541, E1, `GET …/units/{eid}/stand-down`). */
export type EinheitEntlassungVorschau = S['EinheitEntlassungVorschau'];
export type EinheitEntlassungAntwort = S['EinheitEntlassungAntwort'];
export type EinheitEntlassungRuecknahmeAntwort = S['EinheitEntlassungRuecknahmeAntwort'];
export type PersonalEntlassungVorzustand = S['PersonalEntlassungVorzustand'];
export type PersonalEntlassungAntwort = S['PersonalEntlassungAntwort'];
export type PersonalEntlassungRuecknahmeAntwort = S['PersonalEntlassungRuecknahmeAntwort'];
export type MaterialStatus = S['MaterialStatus'];
export type MaterialArt = S['MaterialArt'];
export type Material = S['MaterialAnzeige'];
export type EinsatzMaterial = S['EinsatzMaterialAnzeige'];
export type MaterialEntlassungVorzustand = S['MaterialEntlassungVorzustand'];
export type MaterialEntlassungAntwort = S['MaterialEntlassungAntwort'];
export type MaterialRuecknahmeAntwort = S['MaterialRuecknahmeAntwort'];
export type StaerkePosition = S['StaerkePosition'];
export type Personal = S['PersonalAnzeige'];
export type PersonalVorschlaege = S['PersonalVorschlaege'];
export type Qualifikation = S['Qualifikation'];
/** Qualifikationssoll (LLH-1553): wirksame Einträge mit Label. */
export type QualiSollEintrag = S['QualiSollEintrag'];
/** Eingabe des Qualifikationssolls; `[]` = kein eigenes. */
export interface QualiSollEingabe {
  qualifikation_id: number;
  anzahl: number;
}
export type PersonalStatus = S['PersonalStatus'];
export type EinheitTyp = S['EinheitTyp'];
export type EinsatzPersonal = S['EinsatzPersonalAnzeige'];
/** Grund je abgelehnter Kraft der Sammel-Disposition (LLH-1100, `ApiError.zeilen`). */
export type ZeilenGrund = S['ZeilenGrund'];
export type ZeilenArt = S['ZeilenArt'];

// ============================== LLH-1042 Einheiten-Vorlagen ==============================
export type EinheitVorlage = S['EinheitVorlage'];
export type EinheitVorlageFahrzeug = S['EinheitVorlageFahrzeug'];
export type EinheitVorlagePersonal = S['EinheitVorlagePersonal'];
/** Material-Position einer Vorlage (LLH-1261): Stamm-Material, Menge, Ort Einheit oder Fahrzeug. */
export type EinheitVorlageMaterial = S['EinheitVorlageMaterial'];

// ============================== LLH-1049 Einheit aus Vorlage ==============================
/** Vorschau einer Vorlage im Einsatz: Baum und Zustand jeder Kraft (Spec `einheit-vorlagen`). */
export type VorlageVorschau = S['VorlageVorschau'];
export type VorschauKnoten = S['VorschauKnoten'];
export type VorschauFahrzeug = S['VorschauFahrzeug'];
export type VorschauPersonal = S['VorschauPersonal'];
export type VorschauZustand = S['VorschauZustand'];
/** Material-Position in der Vorschau (LLH-1261): neu, außer Dienst oder schon im Einsatz. */
export type VorschauMaterial = S['VorschauMaterial'];
export type VorschauMaterialZustand = S['VorschauMaterialZustand'];
export type AusVorlageErgebnis = S['AusVorlageErgebnis'];

/** POST-Body des Bildens (`AusVorlageBody` in `src/routes/einsatz_einheit.rs`). Kein
 *  Backend-Schema, FE-lokal. Jede Zeile trägt ihr „umhängen“ (design.md D3). */
export interface AusVorlageEingabe {
  vorlage_id: number;
  /** `stand` der Vorschau; hat jemand die Vorlage seither geändert, 409 `veraltet`. */
  erwartet_stand?: string;
  /** Name der obersten Einheit; fehlt er, gilt der Name der Vorlage. */
  name?: string | null;
  abschnitt_id?: number | null;
  /** `erwartet_…`: wo die Kraft beim Wählen stand; steht sie inzwischen woanders, 422 an der Zeile.
   *  `null` heißt „ohne Einheit“ bzw. „ohne Fahrzeug“, ein fehlendes Feld prüft nichts. */
  fahrzeuge: { fahrzeug_id: number; umhaengen: boolean; erwartet_einheit_id?: number | null }[];
  personal: {
    personal_id: number;
    umhaengen: boolean;
    erwartet_einheit_id?: number | null;
    erwartet_ef_id?: number | null;
  }[];
  /** Gewählte Material-Positionen der Vorlage (LLH-1261); ohne „umhängen“. */
  material: { vorlage_material_id: number }[];
}

/** POST-Body einer Einheiten-Vorlage (`VorlageBody` in `src/routes/einheit_vorlage.rs`). Kein
 *  Backend-Schema, FE-lokal. Das Soll geht als Trio oder gar nicht. */
export interface NeueEinheitVorlage {
  name: string;
  typ_id: number;
  ueber_vorlage_id?: number | null;
  funkrufname?: string | null;
  tz_fachaufgabe?: string | null;
  tz_organisation?: string | null;
  soll_fuehrer?: number | null;
  soll_unterfuehrer?: number | null;
  soll_mannschaft?: number | null;
  /** Eigenes Qualifikationssoll (LLH-1553); `[]` = keins, es gilt das des Typs. */
  quali_soll?: QualiSollEingabe[] | null;
  bemerkung?: string | null;
  sortier?: number;
}

/** PATCH-Body (Tri-State: fehlender Key = unverändert, `null` = leeren bzw. Wurzel). Kein
 *  Backend-Schema, FE-lokal. Name und Typ lassen sich nicht leeren. */
export interface PatchEinheitVorlage {
  name?: string;
  typ_id?: number;
  ueber_vorlage_id?: number | null;
  funkrufname?: string | null;
  tz_fachaufgabe?: string | null;
  tz_organisation?: string | null;
  soll_fuehrer?: number | null;
  soll_unterfuehrer?: number | null;
  soll_mannschaft?: number | null;
  /** Eigenes Qualifikationssoll (LLH-1553); `[]` = keins, es gilt das des Typs. */
  quali_soll?: QualiSollEingabe[] | null;
  bemerkung?: string | null;
  sortier?: number;
  aktiv?: boolean;
}

/** Eine Material-Position im PUT (LLH-1261). Kein Backend-Schema, FE-lokal. Ohne Fahrzeug liegt
 *  sie an der Einheit. */
export interface EinheitVorlageMaterialEingabe {
  material_id: number;
  menge: number;
  fahrzeug_id?: number | null;
}

/** Eine Zeile der Stammbesetzung im PUT. Kein Backend-Schema, FE-lokal. */
export interface EinheitVorlagePersonalEingabe {
  personal_id: number;
  fahrzeug_id?: number | null;
  staerke_position?: StaerkePosition | null;
}

// ============================== LFH-109 Sprechgruppen-Katalog ==============================
export type Betriebsart = S['Betriebsart'];
export type Sprechgruppe = S['SprechgruppeAnzeige'];
/** Katalog-Sprechgruppe, deren Name ein Einsatz zugleich lokal trägt (LLH-1645). */
export type SprechgruppeAuchLokal = S['SprechgruppeAuchLokal'];

/** Eingabe-Body für Anlegen und PATCH einer Sprechgruppe. Kein Backend-Schema, FE-lokal. */
export interface SprechgruppeEingabe {
  bezeichnung: string;
  betriebsart: Betriebsart;
  hinweis?: string | null;
  netz?: string | null;
  sicherheit?: string | null;
  sortier?: number;
}

// ============================== Struktur (Abschnitte / Einheiten) ==============================
export type Einsatzabschnitt = S['EinsatzabschnittAnzeige'];
export type AbschnittLagezustand = S['AbschnittLagezustand'];
export type Einheit = S['EinheitAnzeige'];
/** Quelle einer Position an Einheit, Fahrzeug oder Person (Helfer-App). */
export type Positionsquelle = S['Positionsquelle'];
/** Wer eine Angabe zuletzt geändert hat und wann (LLH-1834, Spec `aenderungsvermerk`). */
export type FeldVermerk = S['FeldVermerk'];
/** Wer gerade welche Angabe bearbeitet (LLH-1946); Daten des Live-Ereignisses `praesenz`. */
export type PraesenzStand = S['PraesenzStand'];
export type PraesenzEintrag = S['PraesenzEintrag'];
export type PraesenzObjekt = S['PraesenzObjekt'];
/** Beim Auflösen festgehaltene Besetzung einer Einheit (LLH-1266), nur an aufgelösten. */
export type LetzteBesetzung = S['LetzteBesetzung'];
export type LetztePerson = S['LetztePerson'];
export type LetztesFahrzeug = S['LetztesFahrzeug'];
export type LetztesMaterial = S['LetztesMaterial'];
export type EinheitStatus = S['EinheitStatus'];
export type StatusWert = S['StatusWert'];
export type FuehrungskraftKarte = S['FuehrungskraftKarte'];
export type OrganisationInfo = S['OrganisationAnzeige'];
/** Eigene Führungsstelle des Einsatzes (LFH-849), seit LFH-1181 ein Ort mit Art und Standort. */
export type Fuehrungsstelle = S['FuehrungsstelleAnzeige'];
/** `mobil` (ELW) oder `ortsfest` (TEL im Rathaus), nie leer (LFH-1181). */
export type FuehrungsstellenArt = S['FuehrungsstellenArt'];
/** Der Einsatzleiter an der eigenen Führungsstelle (LFH-1199). */
export type Einsatzleiter = S['EinsatzleiterAnzeige'];
export type EinsatzleiterArt = S['EinsatzleiterArt'];
/** Programmpunkt der Veranstaltung (LLH-1570): Bezeichnung und Zeitpunkt. */
export type Programmpunkt = S['Programmpunkt'];

/**
 * Ein neuer Einsatzleiter im PATCH der Führungsstelle: eine disponierte Person oder ein externer
 * als Freitext; ohne `seit` gilt die Zeit des Speicherns.
 */
export type EinsatzleiterEingabe =
  | { art: 'personal'; personal_id: number; seit?: string }
  | { art: 'extern'; name: string; seit?: string };

/**
 * Teiländerung der Führungsstelle (kein Backend-Schema, `routes/einsatz_fuehrungsstelle.rs`):
 * fehlender Schlüssel = unverändert, `null` = leeren. Ohne `sprechgruppe_ids`: die Sprechgruppen
 * gehen einzeln über `ordneFuehrungsstelleSprechgruppeZu`/`loeseFuehrungsstelleSprechgruppe`
 * (LLH-1456, D4), damit kein Speichern die Zuordnung eines anderen Arbeitsplatzes überschreibt. Der
 * Server nimmt das Feld weiter an (Wire-Grenze).
 */
export interface FuehrungsstellePatch {
  /** Nie `null`: die Art lässt sich nicht leeren (400). */
  art?: FuehrungsstellenArt;
  bezeichnung?: string | null;
  standort_adresse?: string | null;
  /** Koordinate des Standorts, nur als Paar (sonst 422). */
  standort_lat?: number | null;
  standort_lon?: number | null;
  rufname?: string | null;
  /** LLH-1134: Telefon und weitere Verbindungen; ersetzt vollständig (`[]` leert). */
  verbindungen?: NeueVerbindung[];
  /** Dispositionszeilen, die die Führungsstelle tragen (LFH-1106); ersetzt vollständig. */
  fahrzeug_ids?: number[];
  /** Der Einsatzleiter (LFH-1199); `null` leert ihn, ein Wechsel schreibt ins ETB. */
  einsatzleiter?: EinsatzleiterEingabe | null;
}

// ============================== E‑2 Personen ==============================
export type PersonStatus = S['PersonStatus'];
/** Stand eines Vermisstenabgleichs (Farbe: `theme/statusFarben.ts:abgleichStatus`). */
export type AbgleichStatus = S['AbgleichStatus'];
export type Person = S['PersonAnzeige'];
/** Personenauswahl ohne Freitexte (LFH-940): Zeile je nicht stornierter Person für Picker,
 *  Sprungpalette und Chat-Bezug. */
export type PersonAuswahl = S['PersonAuswahl'];
export type Sichtungskategorie = S['Sichtungskategorie'];
export type VerbleibArt = S['VerbleibArt'];
export type VerbleibStatus = S['VerbleibStatus'];
export type TransportDurch = S['TransportDurch'];
export type EntlassenAn = S['EntlassenAn'];
export type GegenRat = S['GegenRat'];
export type Unterschrift = S['Unterschrift'];
export type Versorgung = S['Versorgung'];
export type TransportmittelAuswahl = S['TransportmittelAuswahl'];
export type VerbleibAngaben = S['VerbleibAngaben'];
export type VersorgendeEinheitAuswahl = S['VersorgendeEinheitAuswahl'];
export type UhsZielAuswahl = S['UhsZielAuswahl'];
export type MeldungPatient = S['MeldungPatient'];
export type EinsatzTransportfahrzeug = S['EinsatzTransportfahrzeug'];
export type Sichtung = S['SichtungAnzeige'];
export type Verlaufsnotiz = S['NotizAnzeige'];
export type Verbleib = S['VerbleibAnzeige'];
export type Bestaetiger = S['Bestaetiger'];
export type Abgleich = S['AbgleichAnzeige'];
export type PersonDetail = S['PersonDetail'];
/** Storno-Stand einer offenen Detailseite (LLH-1832, Spec `storno-sperre`). */
export type StornoStand = S['StornoStand'];
/** Stand des für eine Person angeforderten Rettungsmittels (LLH-1573). */
export type RettungsmittelStand = S['RettungsmittelStand'];
export type PersonZugriff = S['ZugriffAnzeige'];
export type PersonZugriffArt = S['ZugriffArt'];
/** Eine Zeile der PASS-Liste (LLH-1198, `crates/lifeline-einsatz/src/person/pass.rs`): je Spalte fertiger Text. */
export type PassZeile = S['PassZeile'];
export type PersonAnhang = S['PersonAnhangAnzeige'];
/** Anlass der Hilfeleistung (LLH-1566): Verlaufseintrag und sein Katalog. */
export type Anlass = S['AnlassAnzeige'];
export type PersonAnlass = S['PersonAnlass'];
/** Transport einer Person (LLH-1325): Verlaufseintrag und seine Kataloge. */
export type Transport = S['TransportAnzeige'];
export type TransportPrioritaet = S['TransportPrioritaet'];
export type TransportArt = S['TransportArt'];
export type Fachrichtung = S['Fachrichtung'];
/** Maßnahme am Patienten (LLH-1324): Eintrag mit Durchführung, aufgehoben mit `aufgehoben_at`. */
export type Massnahme = S['MassnahmeAnzeige'];
export type MassnahmeArt = S['MassnahmeArt'];
/** Verletzung am Körperschema (LLH-1113): Ansicht, Region, Art, optional Schwere und Lage. */
export type Verletzung = S['VerletzungAnzeige'];
export type VerletzungAnsicht = S['VerletzungAnsicht'];
export type VerletzungArt = S['VerletzungArt'];
export type VerletzungSchwere = S['VerletzungSchwere'];
export type KoerperRegion = S['KoerperRegion'];

// ============================== E‑3 Unfallhilfsstellen ==============================
export type UhsTyp = S['UhsTyp'];
export type UhsStatus = S['UhsStatus'];
export type PlatzTyp = S['PlatzTyp'];
export type Verfuegbarkeit = S['Verfuegbarkeit'];
export type BelegungsArt = S['BelegungsArt'];
export type Uhs = S['UhsAnzeige'];
export type UhsPlatz = S['PlatzAnzeige'];
export type UhsBelegung = S['BelegungAnzeige'];
/** Rücknahme eines UHS-Austritts (LLH-1924): das neue Ereignis, `ohne_platz` = im Wartebereich. */
export type UhsBelegungRuecknahme = S['BelegungRuecknahme'];
export type UhsDetail = S['UhsDetail'];
/** Kraft an einer UHS (LFH-1045): Name, Funktion, Position, Einheit. */
export type UhsKraft = S['UhsKraft'];

// ============================== LFH-14 Bereitstellungsräume ==============================
export type BrStatus = S['BrStatus'];
export type ObjektTyp = S['ObjektTyp'];
export type BrBelegungsArt = S['BrBelegungsArt'];
export type Bereitstellungsraum = S['BrAnzeige'];
export type BrDetail = S['BrDetail'];
export type BrEinheitKurz = S['BrEinheitKurz'];
export type BrFahrzeugKurz = S['BrFahrzeugKurz'];
export type BrBelegung = S['BrBelegungAnzeige'];
// LLH-1095: Kennzahlen, Fahrzeuge der Einheiten, Liste mit Belegung, Verlauf.
export type BrBelegungKennzahlen = S['BrBelegungKennzahlen'];
export type BrEinheitFahrzeug = S['BrEinheitFahrzeug'];
export type BrListenEintrag = S['BrListenEintrag'];
export type BrVerlaufArt = S['BrVerlaufArt'];
export type BrVerlaufEintrag = S['BrVerlaufEintrag'];
// LLH-1075: Eintreffen buchen (bekannt oder unangemeldet), Übernehmen einer unangemeldeten Einheit.
export type EintreffenEingabe = S['EintreffenEingabe'];
/** Erwartete Kraft aus einer Nachforderung mit Ziel = Raum (LLH-1387). */
export type ErwarteteKraft = S['ErwarteteKraft'];
/** Einheiten-Vorlage als Treffer beim Eintreffen am Raum (LLH-1300). */
export type StammTreffer = S['StammTreffer'];
export type EintreffenErgebnis = S['EintreffenErgebnis'];
export type EintreffenZeitachse = S['EintreffenZeitachse'];
export type UebernahmeBody = S['UebernahmeBody'];
// LLH-1085: Abruf einer Kraft aus dem Raum (abgeleitet im Detail, Antwort der Route).
export type BrAbrufKurz = S['BrAbrufKurz'];
export type BrAbrufErgebnis = S['BrAbrufErgebnis'];
/** Abgerufen im Raum stehende Einheit in der Raumliste (LLH-1309). */
export type BrEinheitAbruf = S['BrEinheitAbruf'];

// ============================== Chat / Anhänge ==============================
export type ChatKanal = S['ChatKanalAnzeige'];
export type Anhang = S['AnhangAnzeige'];
export type ChatNachricht = S['ChatNachrichtAnzeige'];
export type BezugTyp = S['BezugTyp'];
/**
 * Eine Erwähnung beim Senden einer Nachricht (LLH-1220, handgepflegt wie alle Request-DTOs): ein
 * Mitglied oder eine Führungsfunktion. Der Text trägt nur `@Anzeige`.
 */
export type ChatErwaehnung = { benutzer_id: number } | { funktion: Fuehrungsfunktion };

// ============================== E‑5 Schäden ==============================
export type SchadenStatus = S['SchadenStatus'];
export type SchadenTyp = S['SchadenTyp'];
export type Ausmass = S['Ausmass'];
export type SchadenAbschlussGrund = S['SchadenAbschlussGrund'];
export type Schaden = S['SchadenAnzeige'];
/** LFH-931: Schadenmarker für Lagekarte und Lage-Dashboard, ohne Freitexte. */
export type SchadenMarker = S['SchadenMarker'];
/** LLH-2492: Tiermarker der Lagekarte, ohne Halter, Kennzeichnung und Fundort-Text. */
export type TierMarker = S['TierMarker'];
export type Schadensgrad = S['Schadensgrad'];
export type SchadenKennzahlen = S['SchadenKennzahlen'];
export type SchadenAuswahl = S['SchadenAuswahl'];
/** LFH-21: Foto/Datei an einem Schaden; `id` ist die Linker-id, nicht `anhang.id`. */
export type SchadenAnhang = S['SchadenAnhangAnzeige'];
export type TierAnhang = S['TierAnhangAnzeige'];
export type UhsAnhang = S['UhsAnhangAnzeige'];
/** LFH-758: Lese-Audit je Abruf einer UHS-Datei (nur Einsatzleitung). */
export type AnhangZugriff = S['AnhangZugriffAnzeige'];

// ============================== E‑4 Tiere ==============================
export type TierStatus = S['TierStatus'];
export type Spezies = S['Spezies'];
export type AbschlussGrund = S['AbschlussGrund'];
export type Tier = S['TierAnzeige'];

// ============================== L-3 Gefahren- & Absperrzonen ==============================
export type Gefahrentyp = S['Gefahrentyp'];
export type Schutzobjekt = S['Schutzobjekt'];
export type Warnstufe = S['Warnstufe'];
export type GefahrBewertung = S['GefahrBewertungAnzeige'];
export type Gefahrengebiet = S['GefahrengebietAnzeige'];
export type ZoneTyp = S['LageZoneTyp'];
export type LageZone = S['LageZoneAnzeige'];

// ============================== LFH-170 Freie taktische Zeichen ==============================
/** Ein freies Zeichen, wie die Route es liefert (`zeichen_spec` ist dort Pflicht, LLH-1160) oder
 *  wie ein Lage-Snapshot von vor LFH-836 es eingefroren hat: nur die Altform, ohne
 *  `zeichen_spec`. Der Leseadapter `zeichen/freiesZeichen.ts` nimmt beides. */
export type FreiesZeichen = Omit<S['FreiesZeichenAnzeige'], 'zeichen_spec'> & {
  zeichen_spec?: string | null;
  grundzeichen?: string | null;
  organisation?: string | null;
  fachaufgabe?: string | null;
  symbol?: string | null;
  einheit?: string | null;
  funktion?: string | null;
  farbe?: string | null;
};

/** POST-Body für ein freies taktisches Zeichen (Punkt-Marker ohne Fachobjekt). Kein
 *  Backend-Schema, FE-lokal. Das Zeichen steht allein in `zeichen_spec`, der kanonischen
 *  Zeichenbeschreibung von @einsatzzeichen (`serializeAnySpec`; LFH-836, design.md D1). Den alten
 *  Body mit Grundzeichen und Overlays lehnt der Server seit LLH-1160 ab. */
export interface NeuesFreiesZeichen {
  lat: number;
  lon: number;
  zeichen_spec: string;
  label?: string | null;
  /** Ansichts-Zugehörigkeit (LFH-320): aktive Ansicht beim Anlegen; `null` = auf allen. */
  ansicht_id?: number | null;
}

/** PATCH-Body (ohne lat/lon, nicht verschiebbar). `zeichen_spec` schreibt das Zeichen; eine
 *  Altzeile (Hülle aus Migration 0192) wird so beim nächsten Ändern zur Spec. */
export type FreiesZeichenUpdate = Omit<NeuesFreiesZeichen, 'lat' | 'lon'>;

/** Teil-PATCH: Nur eine Umbenennung schickt bloß `label`, dann bleibt die gespeicherte Form —
 *  auch die Hülle einer Altzeile mit Alt-Kennung und Alt-Farbe — unverändert (LFH-836, Review). */
export type FreiesZeichenPatch = Partial<FreiesZeichenUpdate> & {
  /** Altwerte der gesendeten Felder (Feld-CAS, LLH-2745); 409 `veraltet` bei Abweichung. */
  erwartet?: Partial<FreiesZeichenUpdate>;
};

// ============================== LFH-319 Kartenansichten ==============================
export type KartenAnsicht = S['KartenAnsichtAnzeige'];
export type KartenTheme = S['KartenTheme'];

/** PATCH-Body einer Ansicht, FE-lokal. Drei unabhängige Operationen im selben Endpunkt: „Für
 *  den Einsatz speichern“ (Config-Vollersatz), Umbenennen (`name`) und Standard-Setzen
 *  (`ist_standard: true`). Ein reines Umbenennen sendet NUR `name`, sonst wischte der
 *  Vollersatz die Config. `layer_sichtbar`/`fachebenen_sichtbar` sind serialisierte Bool-Maps. */
export interface PatchKartenAnsicht {
  name?: string;
  ist_standard?: boolean;
  basemap_modus?: BasemapModus | null;
  online_stil?: string | null;
  karten_theme?: KartenTheme | null;
  layer_sichtbar?: Record<string, boolean> | null;
  fachebenen_sichtbar?: Record<string, boolean> | null;
  zentrum_lat?: number | null;
  zentrum_lon?: number | null;
  zoom?: number | null;
}

/** POST-Body „Als neue Ansicht speichern“: Pflicht-`name` + der aktuelle Karten-Zustand
 *  (dieselben Config-Felder wie beim Speichern). Nie Standard. */
export interface NeueKartenAnsicht {
  name: string;
  basemap_modus?: BasemapModus | null;
  online_stil?: string | null;
  karten_theme?: KartenTheme | null;
  layer_sichtbar?: Record<string, boolean> | null;
  fachebenen_sichtbar?: Record<string, boolean> | null;
  zentrum_lat?: number | null;
  zentrum_lon?: number | null;
  zoom?: number | null;
}

// ============================== LFH-321 Lage-Snapshots ==============================
export type LageSnapshot = S['LageSnapshotAnzeige'];
export type LageSnapshotDokument = S['LageSnapshotDokument'];

/** POST-Body „Stand sichern“: optionale Bezeichnung/Notiz. FE-lokal. */
export interface NeuerLageSnapshot {
  bezeichnung?: string | null;
  notiz?: string | null;
}

// ============================== LFH-48 Lageberichte ==============================
export type LageberichtVorlageKey = S['LageberichtVorlage'];
export type LageberichtStatus = S['LageberichtStatus'];
export type LageberichtAbschnitt = S['LageberichtAbschnitt'];
export type LageberichtAnzeige = S['LageberichtAnzeige'];
export type DraftResponse = S['DraftResponse'];
export type LanguageModelAvailability = S['LanguageModelAvailability'];
export type OutboundCheck = S['OutboundCheck'];
/** LFH-931: Listenzeile ohne Abschnitte; den Text liefert nur das Detail. */
export type LageberichtKopf = S['LageberichtKopf'];

// ============================== LFH-64 Befehlsgebung ==============================
export type BefehlVorlageKey = S['BefehlVorlage'];
export type BefehlAbschnitt = S['BefehlAbschnitt'];
export type BefehlAnzeige = S['BefehlAnzeige'];
/** LFH-931: Listenzeile ohne Abschnitte. */
export type BefehlKopf = S['BefehlKopf'];

// ============================== LFH-1028 Dokument-Anlagen ==============================
export type DokumentAnlage = S['DokumentAnlageAnzeige'];
/** Ein Eintrag des Verteilers an Befehl und Lagebericht (LLH-1172), mit Anzeigename. */
export type VerteilerEintrag = S['VerteilerEintragAnzeige'];
export type AnlageArt = S['AnlageArt'];

// ============================== LFH-606 Pegel-Kennzahl ==============================
export type PegelAnzeige = S['PegelAnzeige'];
export type PegelPrognose = S['PegelPrognose'];
export type PegelVorhersage = S['PegelVorhersage'];
export type PegelVorhersageAntwort = S['PegelVorhersageAntwort'];

// ============================== LFH-633 Wetter & Pegel ==============================
export type PegelVerlauf = S['PegelVerlauf'];
export type WetterAnzeige = S['WetterAnzeige'];
export type WetterOrt = S['WetterOrt'];
export type WetterWarnung = S['WetterWarnung'];
export type WetterWarnstufe = S['WetterWarnstufe'];
export type WetterAktuell = S['WetterAktuell'];
export type WetterErgaenzung = S['WetterErgaenzung'];
export type WetterMessgroesse = S['WetterMessgroesse'];
export type WetterSymbol = S['WetterSymbol'];
// LLH-2621: Verlauf aller Fassungen für die Einsatzakte.
export type WetterWarnungsverlauf = S['WetterWarnungsverlauf'];
export type WetterVerlaufEintrag = S['WetterVerlaufEintrag'];
export type WetterEndeArt = S['WetterEndeArt'];

// ============================== LFH-632 Dokumentenablage ==============================
export type Dokument = S['DokumentAnzeige'];
export type DokumentKategorie = S['DokumentKategorie'];
// Dokumenten-Eingang (LLH-2292).
export type DocumentInbox = S['DocumentInbox'];
export type DocumentInboxItem = S['DocumentInboxItem'];
export type InboxDisplayCode = S['InboxDisplayCode'];
export type InboxOrigin = S['InboxOrigin'];
export type InboxStatus = S['InboxStatus'];

// ============================== LLH-2282 Einsatzrollen ==============================
export type IncidentRole = S['IncidentRole'];
export type PermissionCatalog = S['PermissionCatalog'];

// ============================== PZC-Listen ==============================
/** Die mitgelieferten PZC-Listen samt Vorgabe (`GET /api/pzc-lists`). */
export type PzcLists = S['PzcLists'];
export type PzcList = S['PzcList'];
export type PzcCode = S['PzcCode'];
export type PermissionGroup = S['PermissionGroup'];
export type CatalogPermission = S['CatalogPermission'];

/** Kein Backend-Schema: Body von `POST /api/incident-roles` und `PUT …/{rolle_id}`. */
export interface IncidentRoleBody {
  name: string;
  description?: string | null;
  permissions: string[];
}

// ============================== LFH-549 Funktionskatalog ==============================
export type Fuehrungsfunktion = S['Fuehrungsfunktion'];
export type FuehrungsfunktionEintrag = S['FuehrungsfunktionAnzeige'];
export type AktuelleBesetzung = S['AktuelleBesetzung'];

/** Kein Backend-Schema: Eingabe-Body von `PUT /api/org-command-roles/{funktion}`. */
export interface FuehrungsfunktionUpdate {
  /** Leer = Standardlabel. */
  label?: string | null;
  /** Nur für `s7`. */
  aktiv?: boolean;
}

// ============================== LLH-1520 Unterkunftsrechner ==============================
export type UnterkunftRichtwerte = S['UnterkunftRichtwerte'];
export type RichtwertEbenen = S['RichtwertEbenen'];
export type RichtwertHerkunft = S['RichtwertHerkunft'];

// ============================== LFH-46 Sachgebiete S1–S6 ==============================
export type Sachgebiet = S['Sachgebiet'];

// Kommunikationsplan des S6 (LFH-848).
export type KommunikationsStelle = S['KommunikationsStelle'];
export type KommunikationsVerbindung = S['KommunikationsVerbindung'];
export type Stellenart = S['Stellenart'];
export type Verbindungsmittel = S['Verbindungsmittel'];

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/staff/comms-plan/positions`, FE-lokal.
 * `funktion` nur bei `stellenart: 'funktion'`; `bezeichnung` Pflicht bei externen Stellen und bei
 * Führungshilfspersonal/Fachberater, sonst weglassen (422).
 */
export interface NeueKommunikationsStelle {
  stellenart: Stellenart;
  funktion?: Fuehrungsfunktion;
  bezeichnung?: string;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/positions/{sid}/connections`, FE-lokal; zugleich
 * ein Eintrag der Ersatzliste `verbindungen` an Abschnitt, Einheit und Führungsstelle (LLH-1134).
 */
export interface NeueVerbindung {
  mittel: Verbindungsmittel;
  wert: string;
  hinweis?: string;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/kommunikationsplan/verbindungen/{vid}`. Fehlt =
 * unverändert, `hinweis: null` löscht. Unbekannte Felder lehnt der Server mit 400 ab.
 */
export interface VerbindungPatch {
  mittel?: Verbindungsmittel;
  wert?: string;
  hinweis?: string | null;
}

// ============================== LLH-1111 Lagebesprechung ==============================
export type Lagebesprechung = S['LagebesprechungAnzeige'];
export type LagebesprechungStand = S['LagebesprechungStand'];

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/briefings`, FE-lokal.
 *
 * `naechste_at` ist DREIWERTIG: Schlüssel fehlt = Termin unverändert · `null` = löschen · Wert =
 * setzen. Ein leerer String löscht STILL (`support::trimme_tri`), Aufrufer schicken nie `''`.
 * Zeiten als UTC 'YYYY-MM-DD HH:mm:ss'.
 */
export interface LagebesprechungAbschlussBody {
  entschluss: string;
  abgehalten_at?: string;
  naechste_at?: string | null;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PUT …/briefing/schedule`, FE-lokal. Der Schlüssel
 * ist Pflicht: Zeitpunkt (UTC 'YYYY-MM-DD HH:mm:ss') = setzen, `null` = kein Termin.
 */
export interface LagebesprechungTerminBody {
  naechste_at: string | null;
}

// ============================== LFH-552 Kräfte-Zeitachse ==============================
export type ZeitachseArt = S['ZeitachseArt'];
export type ZeitachseQuelle = S['ZeitachseQuelle'];
export type ZeitachseMarke = S['ZeitachseMarke'];
export type Einsatzperiode = S['Einsatzperiode'];
export type ZeitachseEreignis = S['ZeitachseEreignis'];
export type Zeitachse = S['ZeitachseAnzeige'];
export type EinheitPerioden = S['EinheitPerioden'];
export type PersonPerioden = S['PersonPerioden'];
/** Helferstunden nach dem Abschluss (LLH-2115): je Person ihre Perioden bis zum Abschluss. */
export type Helferstunden = S['Helferstunden'];
export type HelferstundenPerson = S['HelferstundenPerson'];
export type HelferstundenPeriode = S['HelferstundenPeriode'];

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/{einheiten|personal}/{id}/zeitachse`. Art ohne
 * `abloesung` (400); Zeitpunkt als UTC 'YYYY-MM-DD HH:mm:ss', nicht in der Zukunft (422).
 */
export interface ZeitachseNachtragBody {
  art: Exclude<ZeitachseArt, 'abloesung'>;
  zeitpunkt_at: string;
  notiz?: string;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/{einheiten|personal}/{id}/zeitachse/periode`
 * (LLH-1538). Alarmierung und/oder Eintreffen, die Entlassung Pflicht (sonst 400); Zeitpunkte als
 * UTC 'YYYY-MM-DD HH:mm:ss', nicht in der Zukunft, in Zeitfolge (sonst 422).
 */
export interface ZeitachsePeriodeBody {
  alarmierung_at?: string;
  eintreffen_at?: string;
  entlassung_at: string;
  notiz?: string;
}

// ============================== LFH-635 Ablösung ==============================
export type Abloesung = S['AbloesungAnzeige'];
export type AbloesungVollzug = S['AbloesungVollzugAnzeige'];
export type AbloesungVorgabe = S['AbloesungVorgabeAnzeige'];
export type AbloesungEinstufung = S['Einstufung'];
/** Vorgabe des Einsatzes (LLH-1122): Kopie eines Schichtmodells, Vorwarnung, folgende Schichten. */
export type AbloesungEinsatzVorgabe = S['AbloesungEinsatzVorgabeAnzeige'];
export type RhythmusQuelle = S['RhythmusQuelle'];
/** Status einer Schicht (LLH-1128: `beendet` endet ohne Ablösung, mit `beendet_grund`). */
export type AbloesungStatus = S['AbloesungStatus'];
export type BeendetGrund = S['BeendetGrund'];
/** Ein Ablöser einer Schicht und eine Folgeschicht aus ihrem Vollzug (LLH-1132). */
export type AbloesungAbloeser = S['AbloesungAbloeser'];
export type AbloesungFolge = S['AbloesungFolge'];
/** Warnung zur geplanten ablösenden Einheit (LLH-1131): schon geplant oder selbst im Einsatz. */
export type AbloesungPlanungWarnung = S['AbloesungPlanungWarnung'];
/** Zuletzt entfallene Planung einer laufenden Schicht ohne Ablöser (LLH-1309). */
export type AbloesungPlanungEntfallen = S['AbloesungPlanungEntfallen'];
export type PlanungEntfallenGrund = S['PlanungEntfallenGrund'];
/** Art des Vollzugs und eine Person beim Besatzungswechsel (LLH-1150). */
export type AbloesungArt = S['AbloesungArt'];
/** Fälligkeit laut Schichtplan (LLH-1555): Folgeblock der Schicht und die Vorlage ihres Wechsels. */
export type AbloesungPlanFolgeblock = S['AbloesungPlanFolgeblock'];
export type AbloesungPlanVorlage = S['AbloesungPlanVorlage'];
export type PlanVorlagePerson = S['PlanVorlagePerson'];
export type PlanVorlageKommen = S['PlanVorlageKommen'];
/** Verbleib der abgelösten Einheit nach dem Vollzug (LLH-1308). */
export type AbloesungVerbleib = S['AbloesungVerbleib'];
/** Wie eine Schicht begann: von Hand, mit dem Eintreffen oder als Folgeschicht (LLH-1312). */
export type BeginnQuelle = S['BeginnQuelle'];
export type AbloesungBesatzung = S['AbloesungBesatzung'];
export type BesatzungRolle = S['BesatzungRolle'];
/** Eine Person des geplanten Besatzungswechsels samt Verteilung (LLH-1319). */
export type AbloesungBesatzungPlan = S['AbloesungBesatzungPlan'];

/**
 * Kein Backend-Schema: eine Person der neuen Besatzung mit Verteilung (LLH-1319,
 * `abloesung::BesatzungZiel`). `einheit_id` fehlt = die Einheit der Schicht, sonst eine erbende
 * Untereinheit (422); `fahrzeug_id` fehlt = die Person behält ihr Fahrzeug, sonst ein aktives
 * Fahrzeug einer dieser Einheiten (404/409/422).
 */
export interface BesatzungZielEingabe {
  personal_id: number;
  einheit_id?: number;
  fahrzeug_id?: number;
}

// ============================== LLH-1552 Schichtplan ==============================
/** Der Schichtplan eines Einsatzes: Grenzwerte, Blöcke mit Befunden, Helfer (Soll, kein Ist). */
export type Schichtplan = S['SchichtplanAnzeige'];
export type SchichtplanBlock = S['PlanBlockAnzeige'];
/** Ein Zeitpunkt der Wechsel-Leiste (LLH-1555 Welle 3); Stand und Einträge rechnet der Server. */
export type SchichtplanWechselpunkt = S['PlanWechselpunkt'];
export type SchichtplanPerson = S['PlanPersonAnzeige'];
export type SchichtplanHelfer = S['PlanHelferAnzeige'];
export type SchichtplanGrenzwerte = S['SchichtplanGrenzwerte'];
export type SchichtplanBefund = S['PlanBefund'];
export type SchichtplanBefundArt = S['PlanBefundArt'];
export type SchichtplanPostenArt = S['PostenArt'];
export type SchichtplanPersonArt = S['PlanPersonArt'];

// ============================== LLH-1556 Schichtplan einlesen ==============================
/** Vorschau einer Schichtplan-Datei: Abgleich, Zählung, Fehler und Hinweise; nichts geschrieben. */
export type SchichtplanImportVorschau = S['ImportVorschau'];
export type SchichtplanImportErgebnis = S['ImportErgebnis'];
export type SchichtplanImportZaehlung = S['ImportZaehlung'];
export type SchichtplanImportPosten = S['VorschauPosten'];
export type SchichtplanImportPerson = S['VorschauPerson'];
export type SchichtplanImportMeldung = S['ImportMeldung'];
export type SchichtplanImportPostenZiel = S['VorschauPosten']['ziel'];
export type SchichtplanImportPersonZiel = S['VorschauPerson']['ziel'];
export type SchichtplanImportTreffer = S['Treffer'];

/** Kein Backend-Schema: Wahl eines Postens beim Einlesen (`uebernahme::PostenEntscheidung`). */
export type SchichtplanPostenWahlEingabe =
  | { art: 'einheit'; einheit_id: number }
  | { art: 'uhs'; uhs_id: number }
  | { art: 'neu'; einheit_vorlage_id?: number | null };

/** Kein Backend-Schema: Wahl einer Person beim Einlesen (`uebernahme::PersonEntscheidung`). */
export type SchichtplanPersonWahlEingabe =
  | { art: 'stamm'; personal_id: number }
  | { art: 'helfer'; helfer_id: number }
  | { art: 'einsatz'; einsatz_personal_id: number }
  | { art: 'neu' };

/**
 * Kein Backend-Schema: Teil `entscheidungen` beim Einlesen (`uebernahme::Entscheidungen`), je
 * Schlüssel aus der Vorschau. Fehlt ein Schlüssel, gilt der Vorschlag.
 */
export interface SchichtplanEntscheidungenEingabe {
  posten: Record<string, SchichtplanPostenWahlEingabe>;
  personen: Record<string, SchichtplanPersonWahlEingabe>;
}

/** Kein Backend-Schema: der Posten eines Blocks im Request (`schichtplan::PostenEingabe`). */
export type SchichtplanPostenEingabe =
  { art: 'einheit'; einheit_id: number } | { art: 'uhs'; uhs_id: number } | { art: 'pause' };

/**
 * Kein Backend-Schema: eine Person im Request (`schichtplan::PlanPersonEingabe`). `einsatz`
 * nur für Ad-hoc-Kräfte; Stamm-Personal immer über `personal_id`, auch wenn disponiert.
 */
export type SchichtplanPersonEingabe =
  | { art: 'stamm'; personal_id: number }
  | { art: 'einsatz'; einsatz_personal_id: number }
  | { art: 'helfer'; helfer_id: number };

/**
 * Kein Backend-Schema: `POST …/schichtplan/bloecke`. `soll_anzahl`/`quali_soll` fehlen = Vorgabe
 * des Postens, `null` = kein Soll (an der Pause nie eins, sonst 422).
 */
export interface SchichtplanBlockBody {
  posten: SchichtplanPostenEingabe;
  von: string;
  bis: string;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
  personen?: SchichtplanPersonEingabe[];
  notiz?: string;
}

/** Kein Backend-Schema: `PATCH …/schichtplan/bloecke/{bid}`; `version` Pflicht (409). */
export interface SchichtplanBlockAendernBody {
  version: number;
  posten?: SchichtplanPostenEingabe;
  von?: string;
  bis?: string;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
  /** Die ganze Liste. */
  personen?: SchichtplanPersonEingabe[];
  notiz?: string | null;
}

/** Kein Backend-Schema: `POST …/schichtplan/erzeugen`; ohne Länge gilt das Schichtmodell. */
export interface SchichtplanErzeugenBody {
  posten: SchichtplanPostenEingabe;
  von: string;
  bis: string;
  laenge_minuten?: number;
}

/** Kein Backend-Schema: `PATCH …/schichtplan/grenzwerte`; `null` = Vorgabe (720 / 480 min). */
export interface SchichtplanGrenzwerteBody {
  max_dienst_minuten?: number | null;
  min_ruhe_minuten?: number | null;
}

/** Kein Backend-Schema: `POST …/schichtplan/helfer` (Felder fehlen = leer). */
export interface SchichtplanHelferBody {
  name: string;
  telefon?: string | null;
  organisation?: string | null;
  qualifikationen?: number[];
}

/** Kein Backend-Schema: `PATCH …/schichtplan/helfer/{hid}` (fehlt = unverändert). */
export type SchichtplanHelferAendernBody = Partial<SchichtplanHelferBody>;

/** Der nächste Wechsel eines UHS- oder Pausenblocks zum Vorbelegen (LLH-1555). */
export type SchichtplanWechselVorlage = S['WechselVorlage'];
export type SchichtplanWechselPerson = S['WechselVorlagePerson'];
export type SchichtplanWechsel = S['PlanWechselAnzeige'];
export type SchichtplanWechselArt = S['WechselArt'];

/**
 * Kein Backend-Schema: `POST …/schichtplan/bloecke/{bid}/wechsel`. `kommen` und `gehen` nur an der
 * UHS (sonst 400); fehlt `vollzogen_at`, gilt jetzt.
 */
export interface SchichtplanWechselBody {
  art: SchichtplanWechselArt;
  vollzogen_at?: string;
  kommen?: SchichtplanPersonEingabe[];
  gehen?: number[];
}

// ============================== LLH-1561 Vorplanung ohne Einsatz ==============================
/** Eine Planung der Organisation: Kopf, Posten, Blöcke mit Befunden, Helfer, Kennzahlen. */
export type Planung = S['PlanungAnzeige'];
export type PlanungKopf = S['PlanungKopf'];
export type PlanungListeneintrag = S['PlanungListeneintrag'];
export type PlanungKennzahlen = S['PlanungKennzahlen'];
export type PlanungPosten = S['PlanungPostenAnzeige'];
export type PlanungPostenArt = S['PlanungPostenArt'];
/** Ein Block der Planung in der Form des Einsatz-Blocks, der Posten als `posten_id`. */
export type PlanungBlock = S['PlanungBlockAnzeige'];
/** Übernahme in einen Einsatz (LLH-1587): danach ist die Planung schreibgeschützt. */
export type PlanungUebernahme = S['PlanungUebernahme'];
export type PlanungUebernahmeErgebnis = S['PlanungUebernahmeErgebnis'];
/** Vorschau der Übernahme mit dem Stand der Planung, auf dem sie beruht (LLH-1610). */
export type PlanungUebernahmeVorschau = S['PlanungUebernahmeVorschau'];
/** Kein Backend-Schema: Ziel der Übernahme, immer ein neuer Einsatz (LLH-2299). */
export type PlanungUebernahmeZiel = { art: 'neu'; vorlage_id?: number };
/** Kein Backend-Schema: Vorschau und Übernahme einer Planung, Wahl wie beim Einlesen. */
export interface PlanungUebernahmeBody {
  ziel: PlanungUebernahmeZiel;
  entscheidungen?: SchichtplanEntscheidungenEingabe;
}
/** Kein Backend-Schema: Übernehmen schickt den Stand aus der Vorschau zurück (LLH-1610). */
export interface PlanungUebernehmenBody extends PlanungUebernahmeBody {
  stand: number;
}

/** Fläche oder Linie der Karte einer Planung (LLH-2582); Felder englisch wie die Route. */
export type PlanZone = S['PlanZone'];
/** Freies taktisches Zeichen der Karte einer Planung (LLH-2582). */
export type PlanSymbol = S['PlanSymbol'];
/** Kein Backend-Schema: Kreis beim Anlegen einer Zone der Planung, das Polygon rechnet der Server. */
export interface PlanKreisEingabe {
  center_lat: number;
  center_lon: number;
  radius_m: number;
}
/** Kein Backend-Schema: `POST /api/plans/{id}/zones`, Geometrie oder Kreis wie an der Lagezone. */
export interface PlanZoneBody {
  kind: ZoneTyp;
  geometry_type?: 'Polygon' | 'LineString';
  geometry?: string;
  circle?: PlanKreisEingabe;
  label?: string | null;
  color?: string | null;
  note?: string | null;
}
/** Kein Backend-Schema: `PATCH /api/plans/{id}/zones/{zid}`; `null` leert. */
export interface PlanZonePatch {
  kind?: ZoneTyp;
  label?: string | null;
  color?: string | null;
  note?: string | null;
  circle_radius_m?: number;
  circle_center_lat?: number;
  circle_center_lon?: number;
  geometry?: string;
  /** Altwerte der gesendeten Felder (Feld-CAS, LLH-2745), Kreis nur ganz. */
  expected?: {
    kind?: ZoneTyp;
    label?: string | null;
    color?: string | null;
    note?: string | null;
    geometry?: string;
    circle_radius_m?: number;
    circle_center_lat?: number;
    circle_center_lon?: number;
  };
}
/** Kein Backend-Schema: `POST /api/plans/{id}/free-symbols`. */
export interface PlanSymbolBody {
  lat: number;
  lon: number;
  symbol_spec: string;
  label?: string | null;
}
/** Kein Backend-Schema: `PATCH /api/plans/{id}/free-symbols/{sid}`; der Ort bleibt. */
export interface PlanSymbolPatch {
  symbol_spec?: string;
  label?: string | null;
  /** Altwerte der gesendeten Felder (Feld-CAS, LLH-2745). */
  expected?: { symbol_spec?: string; label?: string | null };
}

/** Skizze an der Karte ohne Einsatz (LLH-2583): eigene oder für die Organisation geteilte. */
export type Skizze = S['Sketch'];
/** Fläche oder Linie einer Skizze, Felder wie an der Karte einer Planung. */
export type SkizzeZone = S['SketchZone'];
/** Freies taktisches Zeichen einer Skizze. */
export type SkizzeSymbol = S['SketchSymbol'];
/** Was eine Übernahme kopiert hat. */
export type SkizzenUebernahme = S['SketchTransferResult'];
/** Kein Backend-Schema: `POST /api/sketches`, „Ablegen“ mit allem, was gezeichnet ist. */
export interface SkizzeAblegenBody {
  name: string;
  zones: PlanZoneBody[];
  symbols: PlanSymbolBody[];
}
/** Kein Backend-Schema: `PATCH /api/sketches/{id}`; der Name lässt sich nicht leeren. */
export interface SkizzePatch {
  name?: string;
  shared?: boolean;
}

/** Kein Backend-Schema: `POST /api/plans`; Einsatzart fehlt = Sanitätsdienst. */
/** „Als Kopie anlegen“ (LLH-2299): `erster_tag` als `JJJJ-MM-TT`, ohne ihn bleibt der Zeitraum. */
export interface PlanungKopierenBody {
  bezeichnung: string;
  erster_tag?: string;
}
export interface PlanungBody {
  bezeichnung: string;
  einsatzart?: Einsatzart;
  ort?: string;
  von: string;
  bis: string;
  max_dienst_minuten?: number;
  min_ruhe_minuten?: number;
}

/** Kein Backend-Schema: `PATCH /api/plans/{id}`; `version` Pflicht (409), `null` = leeren. */
export interface PlanungAendernBody {
  version: number;
  bezeichnung?: string;
  einsatzart?: Einsatzart;
  ort?: string | null;
  von?: string;
  bis?: string;
  /** `null` = Vorgabe (720 min). */
  max_dienst_minuten?: number | null;
  /** `null` = Vorgabe (480 min). */
  min_ruhe_minuten?: number | null;
}

/**
 * Kein Backend-Schema: `POST …/posts`. Bei `einheit` höchstens eins von Vorlage und Fahrzeug,
 * bei `uhs` Pflicht der Typ. `soll_anzahl`/`quali_soll` fehlen = die der Vorlage bzw. des
 * Fahrzeugs, `null` = keins.
 */
export interface PlanungPostenBody {
  bezeichnung: string;
  abschnitt?: string;
  art: PlanungPostenArt;
  einheit_vorlage_id?: number;
  fahrzeug_id?: number;
  uhs_typ?: UhsTyp;
  schichtlaenge_minuten?: number;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
}

/** Kein Backend-Schema: `PATCH …/posts/{pid}`; die Herkunft bleibt, `null` = leeren. */
export interface PlanungPostenAendernBody {
  bezeichnung?: string;
  abschnitt?: string | null;
  schichtlaenge_minuten?: number | null;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
}

/** Kein Backend-Schema: eine Person der Planung, Stamm-Personal oder ein Helfer der Planung. */
export type PlanungPersonEingabe =
  { art: 'stamm'; personal_id: number } | { art: 'helfer'; helfer_id: number };

/** Kein Backend-Schema: `POST …/blocks`; `posten_id` `null` = die Pause. */
export interface PlanungBlockBody {
  posten_id: number | null;
  von: string;
  bis: string;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
  personen?: PlanungPersonEingabe[];
  notiz?: string;
}

/** Kein Backend-Schema: `PATCH …/blocks/{bid}`; `version` Pflicht (409), `posten_id: null` = Pause. */
export interface PlanungBlockAendernBody {
  version: number;
  posten_id?: number | null;
  von?: string;
  bis?: string;
  soll_anzahl?: number | null;
  quali_soll?: QualiSollEingabe[] | null;
  /** Die ganze Liste. */
  personen?: PlanungPersonEingabe[];
  notiz?: string | null;
}

/** Kein Backend-Schema: `POST …/generate`; ohne Länge gilt die Schichtlänge des Postens. */
export interface PlanungErzeugenBody {
  posten_id: number | null;
  von: string;
  bis: string;
  laenge_minuten?: number;
}

// ============================== LLH-1375 Einsatz-Vorlagen ==============================
/**
 * Modulsatz der Organisation mit optionaler Einsatzart und optionalem Schichtmodell (LLH-1313);
 * `ausgeblendet` sind Modulschlüssel.
 */
export type EinsatzVorlage = S['EinsatzVorlage'];

/**
 * Kein Backend-Schema: `POST /api/incident-templates`, `PUT /api/incident-templates/{id}`
 * (Vollersatz, alle Felder Pflicht). Gespeichert werden die ausgeblendeten Module.
 * `schichtmodell_id: null` = die Vorlage gibt kein Schichtmodell vor.
 */
export interface EinsatzVorlageEingabe {
  bezeichnung: string;
  einsatzart: Einsatzart | null;
  schichtmodell_id: number | null;
  ausgeblendet: string[];
}

// ============================== LLH-1122 Schichtmodelle ==============================
export type Schichtmodell = S['Schichtmodell'];
export type SchichtmodellTyp = S['SchichtmodellTyp'];
export type EinsatzSchichtmodell = S['EinsatzSchichtmodell'];

/**
 * Kein Backend-Schema: die Werte eines Schichtmodells (`schichtmodell::WerteBody`), beim
 * Anlegen und Ändern in den Stammdaten und als eigene Werte am Einsatz. Nur die Felder des Typs;
 * ein Feld des anderen Typs lehnt der Server mit 422 ab. Vorwarnung und Planungsvorlauf fehlen
 * = Vorgabe (30 bzw. 120 min). Wechselzeiten als `HH:MM`.
 */
export interface SchichtmodellWerteBody {
  bezeichnung: string;
  typ: SchichtmodellTyp;
  rhythmus_minuten?: number;
  wechselzeiten?: string[];
  mindestdauer_minuten?: number;
  vorwarnung_minuten?: number;
  planungsvorlauf_minuten?: number;
}

/** Kein Backend-Schema: `POST /api/shift-models`, `PUT /api/shift-models/{id}` (ganzer Satz). */
export interface SchichtmodellBody extends SchichtmodellWerteBody {
  ist_vorgabe: boolean;
}

/**
 * Kein Backend-Schema: `PUT …/reliefs/shift-model`. Genau eine Angabe: ein Modell der
 * Organisation (Kopie), eigene Werte oder `schichtmodell: null` (entfernen).
 */
export type EinsatzSchichtmodellBody =
  { schichtmodell_id: number } | { schichtmodell: SchichtmodellWerteBody | null };

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/reliefs`, FE-lokal. Ohne
 * `rhythmus_minuten` gilt die Vorgabe des Abschnitts der Einheit (fehlt die, 400); ohne
 * `beginn_at` der Zeitpunkt der Anlage. Zeiten als UTC 'YYYY-MM-DD HH:mm:ss'.
 */
export interface SchichtBeginnenBody {
  einheit_id: number;
  beginn_at?: string;
  rhythmus_minuten?: number;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/reliefs/{id}`, FE-lokal. DREIWERTIG:
 * Schlüssel fehlt = unverändert · `rhythmus_minuten: null` = zurück zur Abschnittsvorgabe ·
 * `abloeser_ids: []` = Planung aufheben. `abloeser_ids` (LLH-1132, höchstens
 * `ABLOESUNG_ABLOESER_MAX`) ersetzt die Liste der Ablöser; die Einzelangabe
 * `abloesende_einheit_id` ist Bestand und nicht zugleich erlaubt (422). `besatzung_plan`
 * (LLH-1319, höchstens `ABLOESUNG_BESATZUNG_MAX`) ersetzt den geplanten Besatzungswechsel, `[]`
 * hebt ihn auf; eine Schicht plant entweder Ablöser oder einen Besatzungswechsel (sonst 422),
 * der Dialog sendet deshalb beide Listen.
 */
export interface SchichtAendernBody {
  beginn_at?: string;
  rhythmus_minuten?: number | null;
  abloesende_einheit_id?: number | null;
  abloeser_ids?: number[];
  besatzung_plan?: BesatzungZielEingabe[];
}

/**
 * Kein Backend-Schema: eine Person aus dem Schichtplan, die der Vollzug in den Einsatz übernimmt
 * (LLH-1555): genau eins von `stamm_personal_id` (Personal der Organisation) und `plan_helfer_id`
 * (Helfer des Plans); `einheit_id` ist das Ziel der Verteilung (fehlt = die Einheit der Schicht).
 */
export interface UebernahmeEingabe {
  stamm_personal_id?: number;
  plan_helfer_id?: number;
  einheit_id?: number;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/reliefs/{id}/execution`. `abloeser_ids`
 * (LLH-1132): je Knoten-Ablöser eine Folgeschicht, eine schon laufende ohne Vorgänger wird
 * übernommen. `abschnitt_uebergeben` verlangt die Freigabe des Moduls Einheiten (sonst 403).
 * `art: 'besatzung'` (LLH-1150) mit `besatzung_ids` (`einsatz_personal.id`, höchstens
 * `ABLOESUNG_BESATZUNG_MAX`, Pflicht) ist der Besatzungswechsel, ohne Ablöser und ohne
 * Abschnittsübergabe (sonst 422); er verlangt ebenfalls die Freigabe des Moduls Einheiten.
 * Statt `besatzung_ids` nimmt `besatzung` (LLH-1319) die Personen mit Verteilung; beide zugleich
 * → 422. `verbleib` (LLH-1308, fehlt = `ruhe`) nur bei `art: 'einheit'`; `bereitstellungsraum` braucht
 * `verbleib_br_id` (aktiver Raum) und die Freigabe des Moduls Bereitstellungsräume (sonst 403).
 */
export interface VollzugBody {
  vollzogen_at?: string;
  /** Aus dem Schichtplan (LLH-1555): Personen, die erst in den Einsatz kommen. */
  uebernahme?: UebernahmeEingabe[];
  /** Aus dem Schichtplan: Kräfte der bisherigen Besatzung, die im Folgeblock bleiben. */
  bleiben?: number[];
  /** Der Folgeblock, in den der Vollzug wechselt; muss der der Schicht sein (sonst 422). */
  plan_block_id?: number;
  abloesende_einheit_id?: number;
  abloeser_ids?: number[];
  abschnitt_uebergeben?: boolean;
  art?: AbloesungArt;
  besatzung_ids?: number[];
  besatzung?: BesatzungZielEingabe[];
  verbleib?: AbloesungVerbleib;
  verbleib_br_id?: number;
}

// ============================== LFH-639 Betreuung ==============================
export type Erhebung = S['Erhebung'];
export type Raeumungszustand = S['Raeumungszustand'];
export type BetreuungsstelleArt = S['BetreuungsstelleArt'];
export type BetreuungsstelleStatus = S['BetreuungsstelleStatus'];
export type Evakuierungsbezirk = S['EvakuierungsbezirkAnzeige'];
export type Betreuungsstelle = S['BetreuungsstelleAnzeige'];
export type BetreuungUebersicht = S['BetreuungUebersicht'];
/** Lesequelle des Moduls Evakuierung (`GET …/evacuation`, LLH-1034): die Bezirke. */
export type EvakuierungUebersicht = S['EvakuierungUebersicht'];
export type StelleNamentlich = S['StelleNamentlich'];
export type BelegungKopfzahl = S['BelegungKopfzahl'];
/** Antwort auf Melden/Zurücknehmen eines Stands: `meldung_id` ist die GEMELDETE bzw.
 *  zurückgenommene Meldung — `bezirk.stand` ist die aktuelle und bei einer Nachtragung
 *  eine andere. Ein Rückgängig nimmt deshalb `meldung_id`, nie `bezirk.stand.id`. */
export type BezirkMeldung = S['BezirkMeldungAnzeige'];
/** Wie {@link BezirkMeldung}, für Belegungsmeldungen einer Stelle. */
export type StelleMeldung = S['StelleMeldungAnzeige'];
/** Eine Standmeldung im Verlauf eines Bezirks, zurückgenommene eingeschlossen. */
export type StandVerlaufEintrag = S['StandVerlaufEintrag'];
/** Eine Belegungsmeldung im Verlauf einer Stelle. */
export type BelegungVerlaufEintrag = S['BelegungVerlaufEintrag'];
/** Gezählt (Belegung wird gemeldet) oder namentlich geführt (der Server meldet sie aus der
 *  Registrierung, LLH-1612, design.md D5). */
export type Belegungsart = S['Belegungsart'];
/** Herkunft einer Belegungsmeldung: von Hand oder aus der Registrierung (nicht zurücknehmbar). */
export type BelegungQuelle = S['BelegungQuelle'];

// ============================== LLH-1612 Registrierstelle ==============================
/** Kostform einer Person: `normal` und die fünf Sonderkost-Formen der Verpflegung. Nicht
 *  {@link Kostform}: der Name trägt die fünf Sonderkost-Schlüssel der Verpflegung. */
export type PersonKostform = S['Kostform'];
/** Geschlecht einer Person (Wire-Werte). */
export type Geschlecht = S['Geschlecht'];
/** Ein Haushalt mit den an DIESER Stelle registrierten Personen. */
export type Haushalt = S['HaushaltAnzeige'];
/** Eine an der Stelle registrierte Person (Registrierliste, Antwort der Registrierung). */
export type RegistriertePerson = S['RegistriertePerson'];
/** Registrierliste einer Stelle (`GET …/positions/{sid}/registrations`), nur mit Personenrecht. */
export type RegistrierListe = S['RegistrierListe'];
/** Antwort auf „Abmelden“: die abgemeldeten Personen (übersprungene fehlen). */
export type Abmeldung = S['AbmeldungAnzeige'];
/** Kostformen der Registrierten ohne Personenbezug (`GET …/care/diets`). */
export type KostformZaehlung = S['KostformZaehlung'];

/** Kein Backend-Schema: eine Person im Body von `POST …/positions/{sid}/registrations`. */
export interface RegistrierPersonEingabe {
  /** Nachname, Pflicht (leer → 422 „Person n: Nachname fehlt“). */
  name: string;
  vorname?: string;
  /** Kalenderdatum `YYYY-MM-DD`. */
  geburtsdatum?: string;
  geschlecht?: Geschlecht;
  herkunft_adresse?: string;
  kontakt?: string;
  /** Pflicht; „Normalkost“ ist `normal`. */
  kostform: PersonKostform;
  unvertraeglichkeiten?: string;
  notiz?: string;
}

/**
 * Kein Backend-Schema: Body von `POST …/care/positions/{sid}/registrations`. Ohne
 * `haushalt_id` entsteht ein neuer Haushalt (die erste Person ist die Bezugsperson), mit ihm
 * werden die Personen angehängt. Höchstens `REGISTRIERUNG_PERSONEN_MAX` Personen.
 */
export interface RegistrierungEingabe {
  haushalt_id?: number;
  personen: RegistrierPersonEingabe[];
  /** Erfassungszeit; nur an der vorgemerkten Kopie (LFH-705). */
  zeitpunkt_at?: string;
  /** Idempotenzschlüssel; ein Replay liefert den angelegten Haushalt. */
  client_id?: string;
}

/**
 * Kein Backend-Schema: Body von `POST …/care/positions/{sid}/departures`. Genau eins von
 * `haushalt_id` und `person_ids` (sonst 422); `ziel` geht nie ins ETB.
 */
export interface AbmeldungEingabe {
  haushalt_id?: number;
  person_ids?: number[];
  ziel?: string;
  zeitpunkt_at?: string;
  client_id?: string;
}

/**
 * Kein Backend-Schema: Body von `PUT …/care/positions/{sid}/persons/{pid}/household`
 * (LLH-1615). Genau eins von `haushalt_id` und `neuer_haushalt: true` (sonst 422).
 */
export type HaushaltZielEingabe = { haushalt_id: number } | { neuer_haushalt: true };

/** Kein Backend-Schema: Eingabe-Body von `POST …/evacuation/districts` (`BezirkAnlegen`), FE-lokal. */
export interface EvakuierungsbezirkEingabe {
  bezeichnung: string;
  /** Ganzzahlig ≥ 1; fehlt oder kleiner → 400. */
  plan_personen: number;
  plan_erhebung: Erhebung;
  abschnitt_id?: number;
  sammelstelle?: string;
  /** Koordinate der Sammelstelle (LLH-1121): nur als Paar, sonst 422. */
  sammelstelle_lat?: number;
  sammelstelle_lon?: number;
  notiz?: string;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/evacuation/districts/{id}` (`BezirkAendern`).
 * DREIWERTIG bei `abschnitt_id`/`sammelstelle`/`notiz`: Schlüssel fehlt = unverändert · `null` =
 * lösen bzw. leeren. Ein PATCH ohne tatsächliche Änderung schreibt keinen ETB-Eintrag.
 */
export interface EvakuierungsbezirkPatch {
  bezeichnung?: string;
  abschnitt_id?: number | null;
  plan_personen?: number;
  plan_erhebung?: Erhebung;
  raeumung?: Raeumungszustand;
  sammelstelle?: string | null;
  /** Koordinate der Sammelstelle: als Paar senden; `null`/`null` entfernt die Verortung. */
  sammelstelle_lat?: number | null;
  sammelstelle_lon?: number | null;
  notiz?: string | null;
  /**
   * Altwert der Sammelstelle (LLH-2745, Feld-CAS): der Stand, den die Karte beim Verorten gesehen hat;
   * weicht er ab, 409 `veraltet` und nichts wird geschrieben. Fehlt er, ohne Vergleich.
   */
  erwartet?: { sammelstelle_lat: number | null; sammelstelle_lon: number | null };
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/evacuation/districts/{id}/progress` (`StandMelden`).
 * `evakuiert` ist eine ABSOLUTE Anzahl (≥ 0), kein Delta. Ohne `zeitpunkt_at` gilt „jetzt“, sonst
 * UTC `YYYY-MM-DD HH:mm:ss` über `alsBackendZeit`, höchstens 60 s in der Zukunft.
 */
export interface StandmeldungEingabe {
  evakuiert: number;
  erhebung: Erhebung;
  zeitpunkt_at?: string;
  /** Idempotenzschlüssel der Offline-Queue; ein Replay liefert die gespeicherte Meldung. */
  client_id?: string;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/care/positions` (`StelleAnlegen`). Ohne
 * Kapazität gibt es keine Zahl freier Plätze.
 */
export interface BetreuungsstelleEingabe {
  bezeichnung: string;
  art: BetreuungsstelleArt;
  abschnitt_id?: number;
  /** Ganzzahlig ≥ 1, sonst 400. */
  kapazitaet_personen?: number;
  standort?: string;
  /** Koordinate des Standorts (LLH-1121): nur als Paar, sonst 422. */
  lat?: number;
  lon?: number;
  notiz?: string;
  /** Wer die Stelle leitet (LLH-1044), höchstens `BETREUUNG_LEITUNG_MAX` Zeichen. */
  leitung?: string;
  /** Wie die Stelle erreichbar ist, höchstens `BETREUUNG_KONTAKTWEG_MAX` Zeichen. */
  kontaktweg?: string;
  /** Vorgabe `gezaehlt` (LLH-1612). */
  belegungsart?: Belegungsart;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/care/positions/{id}` (`StelleAendern`).
 * DREIWERTIG bei `abschnitt_id`/`kapazitaet_personen`/`standort`/`notiz`/`leitung`/
 * `kontaktweg`: Schlüssel fehlt = unverändert · `null` = lösen bzw. „keine Kapazität“ bzw.
 * leeren. `status: 'geschlossen'` bei
 * Belegung > 0 ist 422.
 */
export interface BetreuungsstellePatch {
  bezeichnung?: string;
  art?: BetreuungsstelleArt;
  abschnitt_id?: number | null;
  kapazitaet_personen?: number | null;
  status?: BetreuungsstelleStatus;
  standort?: string | null;
  notiz?: string | null;
  leitung?: string | null;
  kontaktweg?: string | null;
  /** Koordinate: als Paar senden; `null`/`null` entfernt die Verortung. */
  lat?: number | null;
  lon?: number | null;
  /** Auf `namentlich` schreibt der Server eine Meldung mit der Zahl der Registrierten (LLH-1612). */
  belegungsart?: Belegungsart;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/care/positions/{id}/occupancies`
 * (`BelegungMelden`). Absolute Anzahl (≥ 0); Zeitpunkt wie bei {@link StandmeldungEingabe}.
 * Nicht `BelegungEingabe`, den Namen trägt die UHS-Belegung (`api/einsatzUhs.ts`).
 */
export interface BelegungsmeldungEingabe {
  belegt: number;
  zeitpunkt_at?: string;
  /** Idempotenzschlüssel wie bei {@link StandmeldungEingabe}. */
  client_id?: string;
}

// ============================== LFH-634 Verpflegung ==============================
/** Übersicht `GET …/catering`: alle Zeitfenster nach Beginn, dazu die Verpflegungsstellen
 *  (LLH-1040, keine eigene Leseroute). */
export type Verpflegung = S['VerpflegungAnzeige'];
/** Zeitfenster samt Bedarf, ausgegebener Menge, Fehlmenge und Ausgaben. */
export type VerpflegungZeitfenster = S['ZeitfensterAnzeige'];
/** Eine Ausgabe; von der Nachforderung trägt sie nur `nachforderung_id`. */
export type VerpflegungAusgabe = S['AusgabeAnzeige'];
/** Antwort auf Erfassen/Zurücknehmen: `ausgabe_id` ist die betroffene Ausgabe — ein
 *  Rückgängig nimmt diese Kennung, `zeitfenster` trägt die nachgerechnete Deckung. */
export type VerpflegungAusgabeErgebnis = S['AusgabeErgebnis'];
/** Die fünf festen Kostformen als Teilmenge. */
export type Sonderkost = S['Sonderkost'];
export type Kostform = keyof Sonderkost;
/** Verpflegungsart eines Zeitfensters (warm, kalt, Getränke), nur Anzeige (LLH-1040). */
export type Verpflegungsart = S['Verpflegungsart'];
/** Verpflegungsstelle (LLH-1040): Feldküche, Ausgabestelle oder Zuführung, Status wie beim BR.
 *  Stornierte kommen nicht vor, aufgelöste schon (die Karte braucht ihre Namen). */
export type Verpflegungsstelle = S['VerpflegungsstelleAnzeige'];
export type VerpflegungsstelleArt = S['VerpflegungsstelleArt'];
export type VerpflegungsstelleStatus = S['VerpflegungsstelleStatus'];
/** Ausgegebene Menge an einer Stelle (`je_stelle` am Zeitfenster), nur das Ist; ohne
 *  `stelle_id` der Eintrag „ohne Stelle“. Der Client rechnet je Stelle nichts nach. */
export type VerpflegungStelleIst = S['StelleIst'];
/** Empfängerliste der Verpflegung (LLH-1055): Projektion in `GET …/catering`, keine eigene
 *  Leseroute und ohne Personenangaben — nie `GET …/units` für die Verpflegung lesen. */
export type VerpflegungEmpfaenger = S['VerpflegungEmpfaenger'];
/** Eine Einheit als Empfänger: Gliederung, Abschnitt, Ist-Stärke (eigene und kumuliert) und
 *  Eintreffen. Aufgelöste stehen nur drin, wenn eine Ausgabe sie nennt. */
export type EmpfaengerEinheit = S['EmpfaengerEinheit'];
/** Ein Einsatzabschnitt als Empfänger (Zuführung an den Abschnitt). */
export type EmpfaengerAbschnitt = S['EmpfaengerAbschnitt'];
/** Betreuungsstelle der Empfängerliste (LLH-1295): nur Kennung, Bezeichnung, geschlossen. */
export type EmpfaengerBetreuungsstelle = S['EmpfaengerBetreuungsstelle'];

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/catering/positions` (`StelleAnlegen`).
 * Bezeichnung eindeutig unter den nicht stornierten Stellen (sonst 409); `lat` und `lon` nur
 * als Paar (sonst 422).
 */
export interface VerpflegungsstelleEingabe {
  bezeichnung: string;
  art: VerpflegungsstelleArt;
  standort?: string;
  lat?: number;
  lon?: number;
  abschnitt_id?: number;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/catering/positions/{sid}` (`StelleAendern`).
 * Schlüssel fehlt = unverändert; `null` leert Standort, Koordinate und Abschnitt.
 */
export interface VerpflegungsstellePatch {
  bezeichnung?: string;
  art?: VerpflegungsstelleArt;
  standort?: string | null;
  lat?: number | null;
  lon?: number | null;
  abschnitt_id?: number | null;
}

/**
 * Kein Backend-Schema: `sonderkost` in den Eingabe-Bodies (`SonderkostEingabe`). Jedes Feld
 * optional; beim PATCH ersetzen gesetzte Felder, fehlende bleiben stehen.
 */
export type SonderkostEingabe = Partial<Sonderkost>;

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/catering/time-slots` (`ZeitfensterAnlegen`).
 * Zeiten als UTC `YYYY-MM-DD HH:mm:ss` oder ISO mit Zone; `bis_at` muss nach `von_at` liegen
 * (sonst 422).
 */
export interface ZeitfensterEingabe {
  bezeichnung: string;
  von_at: string;
  bis_at: string;
  bedarf_kraefte: number;
  bedarf_betreute: number;
  bedarf_weitere?: number;
  sonderkost?: SonderkostEingabe;
  /** Fehlt = ohne Angabe (LLH-1040). */
  verpflegungsart?: Verpflegungsart;
  /** Zugeordnete Stellen, höchstens 20; fehlt oder leer = einsatzweit. */
  stelle_ids?: number[];
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH …/catering/time-slots/{id}`
 * (`ZeitfensterAendern`). Schlüssel fehlt = unverändert; nur `verpflegungsart` kennt `null`
 * (leeren). `stelle_ids` ersetzt die Zuordnung, `[]` leert sie. Wertgleichheit (bei den Stellen
 * auch in anderer Reihenfolge) schreibt weder ETB-Eintrag noch Ereignis.
 */
export type ZeitfensterPatch = Omit<Partial<ZeitfensterEingabe>, 'verpflegungsart'> & {
  verpflegungsart?: Verpflegungsart | null;
};

/** Eine Mahlzeit des Verpflegungsplans der Organisation (LLH-1058): Uhrzeiten `HH:MM` ohne
 *  Datum, `folgetag` heißt „Ende am nächsten Tag“. */
export type VerpflegungVorlage = S['VerpflegungVorlage'];
/** Antwort auf „Tag aus der Vorlage anlegen“: angelegt in Anfragereihenfolge, übersprungen mit
 *  Bezeichnung (am Tag schon gleichnamig vorhanden). */
export type VerpflegungTagErgebnis = S['VerpflegungTagErgebnis'];

/**
 * Kein Backend-Schema: Eingabe-Body von `POST /api/catering-templates` (`VorlageBody`).
 * Uhrzeiten als `HH:MM` oder `HHMM`; Ende gleich Beginn 422, gleicher aktiver Name 409.
 */
export interface VerpflegungVorlageEingabe {
  bezeichnung: string;
  beginn: string;
  ende: string;
  verpflegungsart?: Verpflegungsart;
}

/**
 * Kein Backend-Schema: Eingabe-Body von `PATCH /api/catering-templates/{vid}`
 * (`PatchVorlage`). Schlüssel fehlt = unverändert; `verpflegungsart: null` leert die Art,
 * `aktiv` schaltet in beide Richtungen (es gibt kein Löschen).
 */
export type VerpflegungVorlagePatch = Partial<
  Omit<VerpflegungVorlageEingabe, 'verpflegungsart'>
> & {
  verpflegungsart?: Verpflegungsart | null;
  aktiv?: boolean;
};

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/catering/time-slots/from-template`
 * (`TagAusVorlage`). Die Tagesgrenzen und jede Uhrzeit hat der Client in der Anzeigezone auf den
 * Tag gelegt (`anzeige/uhrzeit.ts`); ein Zeitfenster trägt die Felder des Einzelanlegens ohne
 * Stellen. Höchstens `VERPFLEGUNG_AUS_VORLAGE_MAX` Zeitfenster.
 */
export interface TagAusVorlageEingabe {
  tag_von_at: string;
  tag_bis_at: string;
  zeitfenster: Omit<ZeitfensterEingabe, 'stelle_ids'>[];
}

/**
 * Kein Backend-Schema: Eingabe-Body von `POST …/catering/time-slots/{id}/distributions`
 * (`AusgabeErfassen`). Ohne `zeitpunkt_at` gilt „jetzt“; `menge` > 0; die Sonderkost ist
 * Teilmenge der Menge (sonst 422). Eine fremde `nachforderung_id` ist 404.
 */
export interface AusgabeEingabe {
  menge: number;
  zeitpunkt_at?: string;
  ort?: string;
  sonderkost?: SonderkostEingabe;
  nachforderung_id?: number;
  bemerkung?: string;
  /** Verpflegungsstelle (LLH-1040): fremd, unbekannt oder storniert 422, aufgelöst 409 — außer
   *  `zeitpunkt_at` liegt vor der Auflösung. */
  verpflegungsstelle_id?: number;
  /** Empfänger (LLH-1055, LLH-1295), höchstens einer von `einheit_id`, `abschnitt_id` und
   *  `betreuungsstelle_id` (mehr als einer 422). Unbekannte oder fremde Einheit, Abschnitt oder
   *  Stelle 404, ebenso eine stornierte Stelle; aufgelöste Einheit 409 — außer `zeitpunkt_at`
   *  liegt vor der Auflösung. Eine geschlossene Stelle nimmt an. */
  einheit_id?: number;
  abschnitt_id?: number;
  betreuungsstelle_id?: number;
  /** Idempotenzschlüssel der Offline-Queue (LFH-688); ein Replay liefert die gespeicherte Ausgabe. */
  client_id?: string;
}

// ============================== LFH-51 Terminierte Erinnerungen ==============================
export type Erinnerung = S['ErinnerungAnzeige'];
/** Zahlen der Erinnerungsseite aus einem eigenen Abruf (LFH-940). */
export type ErinnerungKennzahlen = S['ErinnerungKennzahlen'];

/** Kein Backend-Schema: Eingabe-Body, FE-lokal. */
export interface NeueErinnerung {
  titel: string;
  beschreibung?: string;
  /** 'YYYY-MM-DD HH:MM' (UTC). */
  faellig_at: string;
  intervall_minuten?: number;
  /** Freitext — oder die Bezeichnung bei Führungshilfspersonal/Fachberater (LFH-549). */
  empfaenger_funktion?: string;
  /** Katalogcode (LFH-549). */
  empfaenger_funktion_code?: Fuehrungsfunktion;
  /** Generischer Sachbezug (z. B. 'etb' + ETB-Eintrag-ID); both-or-neither. */
  bezug_typ?: string;
  bezug_id?: number;
}

// ============================== LFH-52 Aufträge/Befehle ==============================
export type AuftragPrioritaet = S['Prioritaet'];
export type EmpfaengerTyp = S['EmpfaengerTyp'];
export type Richtung = S['Richtung'];
export type AuftragEmpfaenger = S['AuftragEmpfaengerAnzeige'];
export type Auftrag = S['AuftragDetail'];
export type AuftragKennzahlen = S['AuftragKennzahlen'];

/** Kein Backend-Schema: Eingabe-Body, FE-lokal. */
export interface NeuerEmpfaenger {
  empfaenger_typ: EmpfaengerTyp;
  abschnitt_id?: number;
  einheit_id?: number;
  person_id?: number;
  fahrzeug_id?: number;
  /** Freitext — oder die Bezeichnung bei Führungshilfspersonal/Fachberater (LFH-549). */
  funktion_text?: string;
  /** Katalogcode beim Funktionsempfänger (LFH-549). */
  funktion?: Fuehrungsfunktion;
  extern_kategorie?: AdressatKategorie;
  extern_bezeichnung?: string;
}

/** Kein Backend-Schema: Eingabe-Body, FE-lokal. */
export interface NeuerAuftrag {
  auftrag_text: string;
  absicht?: string;
  lage?: string;
  ort?: string;
  /** Koordinate des Ziels (LLH-1114), nur als Paar und nur neben `ort`. */
  ort_lat?: number;
  ort_lon?: number;
  zeit?: string;
  mittel?: string;
  verbindung?: string;
  sicherheit?: string;
  /** Weg der Einheit (FwDV 100: Einheit – Auftrag – Mittel – Ziel – Weg, LLH-1091). */
  weg?: string;
  prioritaet?: AuftragPrioritaet;
  richtung?: Richtung;
  /** 'YYYY-MM-DD HH:MM' (UTC). */
  frist_at?: string;
  /** Bis wann er zu erledigen ist, nicht vor `frist_at`. Format wie dort. */
  erledigungsfrist_at?: string;
  /** Erteilzeitpunkt (UTC); leer = jetzt. */
  erteilt_at?: string;
  empfaenger: NeuerEmpfaenger[];
}

/** Die Felder des Befehlsschemas, die eine Berichtigung einzeln leeren kann. */
export type AuftragSchemafeld =
  'absicht' | 'lage' | 'ort' | 'zeit' | 'mittel' | 'verbindung' | 'sicherheit' | 'weg';

/**
 * Kein Backend-Schema: Teil-Patch der Berichtigung (LLH-1098), FE-lokal. Ein fehlendes Feld bleibt,
 * `null` leert ein optionales Feld; `empfaenger` ersetzt die ganze Liste.
 */
export type AuftragPatch = {
  auftrag_text?: string;
  empfaenger?: NeuerEmpfaenger[];
  prioritaet?: AuftragPrioritaet;
  /** 'YYYY-MM-DD HH:MM' (UTC); `null` entfernt die Frist. */
  frist_at?: string | null;
  /** Bis wann er zu erledigen ist; Format und `null` wie oben. */
  erledigungsfrist_at?: string | null;
  /** Koordinate des Ziels (LLH-1114): nur als Paar; `null` entfernt sie, ein leeres Ziel auch. */
  ort_lat?: number | null;
  ort_lon?: number | null;
} & Partial<Record<AuftragSchemafeld, string | null>>;

/** Kein Backend-Schema: Body von `POST …/tasks/{aid}/void` (LLH-1098), FE-lokal. */
export interface AuftragAufhebenBody {
  grund: string;
}

// --- Meldungen ---
export type MeldungPrioritaet = S['Prioritaet'];
export type MeldungStatus = S['MeldungStatus'];
export type Meldungsart = S['Meldungsart'];
export type MeldungMeldeweg = S['MeldeWeg'];
export type Meldung = S['MeldungAnzeige'];
/** Body von `PUT …/reports/{mid}/task`: Meldung mit bestehendem Auftrag verknüpfen (LLH-2411). */
export type AuftragVerknuepfung = S['AuftragVerknuepfung'];
/** Vorschlag eines maschinellen Zugangs im Meldungseingang, unverifiziert (LLH-2112). */
export type ReportSuggestion = S['ReportSuggestion'];
/** Offene Vorschläge eines Einsatzes, gedeckelt, mit Rest und Zahl je Zugang (LLH-2180). */
export type ReportSuggestionList = S['ReportSuggestionList'];
/** Offene Vorschläge eines Zugangs, für das Sammelverwerfen (LLH-2180). */
export type ReportSuggestionAccessCount = S['ReportSuggestionAccessCount'];
export type DiscardedReportSuggestions = S['DiscardedReportSuggestions'];
/** Herkunft einer aus einem Vorschlag übernommenen Meldung (LLH-2112). */
export type MaschinenHerkunft = S['MaschinenHerkunft'];
/** Zahlen der Meldungsseite aus einem eigenen Abruf (LFH-940): „Alarmiert“ quer zur Phase. */
export type MeldungKennzahlen = S['MeldungKennzahlen'];

/** Kein Backend-Schema: Eingabe-Body, FE-lokal. */
export interface NeueMeldung {
  absender: string;
  empfaenger?: string;
  /** Empfängerfunktion aus dem Katalog (ohne Führungshilfspersonal/Fachberater); ihre Nutzer
   * bekommen den Hinweis „Neue Meldung“. */
  empfaenger_funktion?: Fuehrungsfunktion;
  meldeweg: MeldungMeldeweg;
  inhalt: string;
  meldungsart?: Meldungsart;
  prioritaet?: MeldungPrioritaet;
  richtung?: Richtung;
  /** Ereigniszeit (UTC) 'YYYY-MM-DD HH:mm:ss'. Pflicht (≠ Erfassungszeit). */
  ereigniszeit: string;
  /** Bestätigungspflicht erzwingen; undefined ⇒ aus Sofort-Klassifikation abgeleitet. */
  bestaetigung_pflicht?: boolean;
  /** Override der Default-Bestätigungsfrist (Minuten ab Eingang). */
  bestaetigung_frist_min?: number;
  /** Stabiler Offline-Idempotenzschlüssel; bei Replay liefert der Server die
   * bereits angelegte Meldung statt einer Dublette. */
  client_id?: string;
  /** Strukturierter Absender: Einheit ODER Abschnitt dieses Einsatzes, nie beide. */
  einheit_id?: number;
  abschnitt_id?: number;
  /** Verortung, nur bei der Art Lagemeldung (sonst 422), vom Einheitengerät an jeder Art
   *  (LLH-1579); lat und lon nur gemeinsam. */
  lat?: number;
  lon?: number;
  /** Ortstext der Verortung (LLH-2307), wie lat/lon nur bei der Art Lagemeldung. */
  lage_ort?: string;
}

export type LageMeldung = S['LageMeldungAnzeige'];
/** Die Felder, die LLH-1031 an die Lagemeldung gebracht hat. */
type LageMeldungSeit1031 =
  'meldungsart' | 'prioritaet' | 'meldung_status' | 'richtung' | 'is_von_geraet';
/** Eine Lagemeldung, wie ein eingefrorener Lage-Stand sie trägt: Stände von vor LLH-1031 haben
 *  die Felder ab `meldungsart` nicht, und ihr `id` ist die Kennung des früheren Lageobjekts. */
export type LageMeldungStand = Omit<LageMeldung, LageMeldungSeit1031> &
  Partial<Pick<LageMeldung, LageMeldungSeit1031>>;
export type LageGesehen = S['LageGesehenAnzeige'];
/** Kein Backend-Schema: Eingabe-Body von `POST …/situation/seen`, FE-lokal. */
export interface LageGesehenBody {
  meldung_ids: number[];
}
/** Korrektur einer Meldung (`PATCH …/reports/{mid}`, LLH-1066): nur die geänderten Felder.
 * Wortlaut, Absender, Meldeweg und Ereigniszeit bleiben, wie die Meldung einging (422). */
export interface MeldungKorrekturPatch {
  meldungsart?: Meldungsart;
  prioritaet?: MeldungPrioritaet;
  richtung?: Richtung;
  /** Von-Bezug als Paar: steht eines, ersetzt es den Bezug; `null` löst ihn. */
  einheit_id?: number | null;
  abschnitt_id?: number | null;
  empfaenger?: string | null;
  /** Empfängerfunktion aus dem Katalog wie beim Erfassen (LLH-1381); `null` leert. */
  empfaenger_funktion?: Fuehrungsfunktion | null;
  /** `true` übernimmt in die Lage, `false` nimmt aus der Lage (nicht bei einer Lagemeldung). */
  lagerelevant?: boolean;
  /** Leer oder `null`: der Wortlaut gilt. */
  lage_text?: string | null;
  /** Ortstext der Verortung (LLH-2307); `null` oder leer leert ihn. */
  lage_ort?: string | null;
  /** Nur gemeinsam; beide `null` entfernt die Verortung. */
  lat?: number | null;
  lon?: number | null;
}
/** Letzte Rückmeldung je Einheit bzw. direkt gebundenem Abschnitt. */
export type Rueckmeldungen = S['RueckmeldungenAnzeige'];
export type LetzteRueckmeldung = S['LetzteRueckmeldung'];
export type RueckmeldungSeitEintreffen = S['RueckmeldungSeitEintreffen'];

// ============================== LFH-87 Nachforderung Kräfte/Mittel ==============================
export type NachforderungPrioritaet = S['Prioritaet'];
export type NachforderungStatus = S['NachforderungStatus'];
export type AdressatKategorie = S['AdressatKategorie'];
export type Nachforderung = S['NachforderungAnzeige'];
/** Übliche Art der Organisation für Schnellwahl und Vorschläge (LLH-1379). */
export type NachforderungArtUeblich = S['NachforderungArtUeblich'];

/** Kein Backend-Schema: Eingabe-Body, FE-lokal. */
export interface NeueNachforderung {
  art: string;
  /** Details/Zweck, optional (LLH-1089). */
  bezeichnung?: string;
  anzahl?: number;
  adressat_kategorie: AdressatKategorie;
  adressat_bezeichnung?: string;
  begruendung?: string;
  prioritaet?: NachforderungPrioritaet;
  /** Ereigniszeit der Anforderung (UTC); leer = jetzt. */
  angefordert_at?: string;
  /** Betreuungsstelle, für die angefordert wird (LLH-1082); fehlt = einsatzweit. */
  betreuungsstelle_id?: number;
  /** Ziel (Meldeort, LLH-1089): höchstens eines von Raum, Abschnitt und Freitext. */
  ziel_br_id?: number;
  ziel_abschnitt_id?: number;
  ziel_text?: string;
  /** Bedarfszeit „benötigt bis“ (UTC); fehlt = sofort. */
  benoetigt_bis?: string;
  /**
   * Idempotenzschlüssel (LLH-1526): ein erneuter Versuch derselben Anlage nach einem Netzfehler
   * liefert die schon gespeicherte Nachforderung statt einer zweiten.
   */
  client_id?: string;
  /**
   * Person, für die ein Rettungsmittel angefordert wird (LLH-1573); dann gilt Anzahl 1 und kein
   * Stellenbezug daneben.
   */
  person_id?: number;
}

/**
 * Body von `POST …/resource-requests/{nid}/commitment` (LLH-1097 D4), FE-lokal. Eine Anzahl unter der
 * angeforderten teilt den Rest als eigene Position ab (D1).
 */
export interface NachforderungZusageEingabe {
  /** Zugesagte Menge; fehlt = die angeforderte. */
  anzahl?: number;
  /** „Wer“: Rufnamen oder freie Angaben. */
  rufnamen?: string[];
  /** Voraussichtliches Eintreffen (UTC); fehlt = ohne. */
  eintreffen_erwartet_at?: string;
  /** Einsatznummer der Leitstelle (LLH-1573), nur mit Personenbezug. */
  leitstelle_einsatznummer?: string;
}

/**
 * Body von `PATCH …/resource-requests/{nid}` (LLH-1097 D9), FE-lokal: nur Geändertes, `null` leert.
 * Steht ein Zielfeld im Body, ersetzt der Body das ganze Ziel. Wer und Eintreffen nur in zugesagt
 * und unterwegs.
 */
export interface PatchNachforderung {
  anzahl?: number;
  prioritaet?: NachforderungPrioritaet;
  bezeichnung?: string | null;
  ziel_br_id?: number | null;
  ziel_abschnitt_id?: number | null;
  ziel_text?: string | null;
  eintreffen_erwartet_at?: string | null;
  rufnamen?: string[];
  /** Einsatznummer der Leitstelle (LLH-1573), nur mit Personenbezug und nach der Zusage. */
  leitstelle_einsatznummer?: string | null;
}

/**
 * Body von `POST …/units/from-resource-request` (LLH-1383 D2), FE-lokal. Je Zeile genau eines:
 * `name` legt eine neue Einheit an, `einheit_id` verknüpft eine schon geführte (D3).
 */
export interface EinheitenAusNachforderungEingabe {
  nachforderung_id: number;
  einheiten: ({ name: string } | { einheit_id: number })[];
  /** Einheitstyp der neuen Einheiten. */
  typ_id?: number;
  /** In den Bereitstellungsraum des Ziels buchen (D5). */
  in_bereitstellungsraum?: boolean;
  /** Verbleib frei gewählt (LLH-2296): ein aktiver Bereitstellungsraum … */
  br_id?: number;
  /** … oder ein Einsatzabschnitt; höchstens eines der drei Verbleib-Felder. */
  abschnitt_id?: number;
}

/**
 * Body von `POST …/resource-requests/{nid}/arrival` (LLH-2296, kein Backend-Schema): Eintreffen
 * melden und das Eingetroffene in einem Schritt übernehmen.
 */
export interface NachforderungEintreffenEingabe {
  als: 'melden' | 'einheiten' | 'material';
  /** Nur `einheiten`: je Zeile eine neue (`name`) oder bestehende Einheit (`einheit_id`). */
  einheiten?: ({ name: string } | { einheit_id: number })[];
  typ_id?: number;
  /** Nur `einheiten`: Verbleib im Raum oder Abschnitt; ohne beides nur im Einsatz. */
  br_id?: number;
  abschnitt_id?: number;
  /** Nur `material`: Art, Menge und höchstens ein Ort. */
  material?: {
    art: MaterialArt;
    menge: number;
    einheit_id?: number | null;
    einsatz_fahrzeug_id?: number | null;
    uhs_id?: number | null;
    br_id?: number | null;
  };
}

// ============================== Zugangsprotokoll (LFH-1097) ==============================
/** Ereignis der Anmeldespur (`auth_audit`). */
export type AnmeldeEreignis = S['Ereignis'];
/** Zeile der Anmeldespur (`GET /api/access-log/logins`). */
export type AnmeldeEintrag = S['AnmeldeEintragAnzeige'];
/** Aktion der Admin-Spur (`admin_audit`). */
export type AdminAktion = S['AdminAktion'];
/** Zeile der Admin-Spur (`GET /api/access-log/access-changes`). */
export type Zugangsaenderung = S['ZugangsaenderungAnzeige'];
/** Anmeldeweg eines Eintrags der Anmeldespur und einer Sitzung (LFH-1152). */
export type Anmeldeweg = S['Anmeldeweg'];
/** Strukturiertes Detail einer Zugangsänderung: Rollen bzw. beendete Sitzung (LFH-1152). */
export type ZugangsAngaben = S['ZugangsAngaben'];

// ============================== Aufbewahrung (Archiv des Org-Admins) ==============================
/** Aufbewahrungszustand eines abgeschlossenen Einsatzes (sieben Werte, `retention::zustand`). */
export type AufbewahrungZustand = S['AufbewahrungZustand'];
/** Zeile der Aufbewahrungsübersicht (`GET /api/retention`). */
export type AufbewahrungEintrag = S['AufbewahrungEintragAnzeige'];
/** Pseudonyme Archivakte: Kopf, Zustand, Register — nur Retain-Spalten. */
export type ArchivAkte = S['ArchivAkteAnzeige'];
// Archiv am Hub (LLH-1494): Block der Archivakte und Archiv-Schlüssel der Org.
export type ArchivAngabe = S['ArchivAngabe'];
export type ArchivEmpfaengerAnzeige = S['ArchivEmpfaengerAnzeige'];
export type ArchivEingespielt = S['ArchivEingespieltAnzeige'];
export type ArchivEinspielenVerfuegbarkeit = S['ArchivEinspielenVerfuegbarkeit'];
export type NeuerArchivEmpfaenger = S['NeuerArchivEmpfaenger'];
export type ArchivPerson = S['ArchivPersonAnzeige'];
export type ArchivTier = S['ArchivTierAnzeige'];
export type ArchivSchaden = S['ArchivSchadenAnzeige'];
/** ETB-Eintrag der Archivakte im Wortlaut, ohne Anhänge und Rückverweise. */
export type ArchivEtbEintrag = S['ArchivEtbEintragAnzeige'];

/** Body von `POST /api/retention/incidents/{id}/restore`. Kein Backend-Schema,
 *  FE-lokal. `retention_bis` ist PFLICHT: ein Zeitpunkt in der Zukunft (UTC,
 *  `YYYY-MM-DD HH:mm:ss`) oder `null` für unbegrenzt. */
export interface WiederherstellenBody {
  retention_bis: string | null;
}

/** Body von `PUT /api/incidents/{id}/retention-period`. `null` hebt die Frist auf; eine
 *  Verkürzung braucht `bestaetigt: true`, sonst 409. Kein Backend-Schema, FE-lokal. */
export interface FristSetzenBody {
  retention_bis: string | null;
  bestaetigt?: boolean;
}

/** Body von `PUT /api/incidents/{id}/follow-up` (LLH-1494). `null` hebt die Frist auf.
 *  Kein Backend-Schema, FE-lokal. */
export interface NachbereitungSetzenBody {
  nachbereitung_bis: string | null;
}

// ---- Löschersuchen nach Art. 17 (LFH-751) ----
/** Personenart eines Löschersuchens: Betroffene, externe Kraft, Anruf. */
export type PersonenArt = S['PersonenArt'];
/** Zielart eines Antrags: `einsatz` oder eine {@link PersonenArt}; `medienkontakt` nur in alten
 *  Anträgen (das Modul Presse und Medienarbeit ist entfernt, i6k6mzed). */
export type AntragZielArt = S['AntragZielArt'];
export type AntragStand = S['AntragStand'];
/** Ein Schwärzungsantrag der Archivakte — Ziel nur als Art und pseudonyme Kennung. */
export type Schwaerzungsantrag = S['SchwaerzungsantragAnzeige'];
/** Treffer der pseudonymen Personensuche — ohne Name oder Kontakt. */
export type PersonTreffer = S['PersonTrefferAnzeige'];

/** Body von `POST …/redaction-requests`. Kein Backend-Schema, FE-lokal. `ziel.id` fehlt beim
 *  Einsatz und ist bei einer Person Pflicht; `bestaetigung` ist die eingetippte Kennung. */
export interface NeuerSchwaerzungsantrag {
  /** Eine Person per `id` oder per `kennung` (`R-042`, am archivierten Einsatz, LLH-1712). */
  ziel: { art: AntragZielArt; id?: number; kennung?: string };
  aktenzeichen: string;
  bestaetigung: string;
}

// ============================== LFH-749 Fristen je Datenkategorie ==============================
/** Datenkategorie mit eigener Aufbewahrungsfrist (`behandlung`, `personenauskunft`, `anhaenge`). */
export type Datenkategorie = S['Datenkategorie'];
/** Org-Vorgabe einer Kategorie: Dauer in Tagen und Rechtsgrundlage. */
export type KategorieVorgabe = S['KategorieVorgabe'];
/** Aufbewahrung einer Kategorie am Einsatz bzw. in der Archivakte (Frist, Zustand, Rechtsgrundlage). */
export type KategorieAufbewahrung = S['KategorieAufbewahrungAnzeige'];

/** Body von `PUT /api/incidents/{id}/retention-period/{kategorie}`. `null` hebt die Frist auf
 *  (die Kategorie folgt der Einsatz-Frist); eine Verkürzung braucht `bestaetigt: true`, sonst 409;
 *  die erste Frist einer Kategorie braucht eine Rechtsgrundlage, sonst 422. Kein Backend-Schema,
 *  FE-lokal. */
export interface KategorieFristBody {
  retention_bis: string | null;
  bestaetigt?: boolean;
  rechtsgrundlage?: string;
}

// ============================== LFH-554 Informationstelefon ==============================
export type InfotelefonAnliegen = S['InfotelefonAnliegen'];
export type InfotelefonStatus = S['InfotelefonStatus'];
export type InfotelefonAnruf = S['InfotelefonAnrufAnzeige'];
/** Eine abgelöste Fassung eines Anrufs (LLH-2311). */
export type InfotelefonFassung = S['InfotelefonFassungAnzeige'];
export type InfotelefonZaehler = S['InfotelefonZaehler'];
export type InfotelefonAnliegenZaehler = S['InfotelefonAnliegenZaehler'];

// ============================== LLH-2604 Fassungen der Fernmeldepläne ==============================
// ADR-0183: der Server friert beim Ausgeben die Quellen ein; `daten` ist das Dokument
// (`fernmeldewesen/fassungQuellen.ts`, `FassungDaten`).
export type FernmeldeFassung = S['FernmeldeFassungAnzeige'];
export type FernmeldeFassungDokument = S['FernmeldeFassungDokument'];
export type FernmeldePlan = S['Plan'];

// ============================== LFH-893 Taktische Fernmeldeskizze ==============================
// API-Vertrag: openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/design.md (D14).
export type Fernmeldeskizze = S['Fernmeldeskizze'];
export type SkizzenLage = S['SkizzenLage'];
/** 409 auf `PUT …/staff/comms-sketch/layout/{element}`: Fehlertext und gespeicherter Stand. */
export type SkizzenLageKonflikt = S['SkizzenLageKonflikt'];
export type SkizzenKomponente = S['SkizzenKomponente'];
export type SkizzenVerbindung = S['SkizzenVerbindung'];
export type SkizzenBezug = S['SkizzenBezug'];
export type SkizzenBezugArt = S['SkizzenBezugArt'];
export type SkizzenBereich = S['SkizzenBereich'];
/** 409 auf `PATCH …/staff/comms-sketch/areas/{bid}`: Fehlertext und gespeicherter Stand. */
export type SkizzenBereichKonflikt = S['SkizzenBereichKonflikt'];
export type Schriftfeld = S['Schriftfeld'];
export type Komponentenart = S['Komponentenart'];
export type Verbindungsart = S['Verbindungsart'];
export type Verbindungsmedium = S['Verbindungsmedium'];
export type Verbindungsstatus = S['Verbindungsstatus'];
export type Verkehrsart = S['Verkehrsart'];
export type VsVermerk = S['VsVermerk'];
/** Kanal einer externen Stelle des Kommunikationsplans (`KommunikationsStelle.sprechgruppen`). */
export type StellenKanal = S['StellenKanal'];

// ============================== LLH-1633 Stammdaten einlesen ==============================
/** Vorschau einer Stammdaten-Datei (Fahrzeuge, Personal, Qualifikationen); nichts geschrieben. */
export type StammdatenVorschau = S['StammdatenVorschau'];
export type StammdatenErgebnis = S['StammdatenErgebnis'];
export type StammdatenZeile = S['StammdatenZeile'];
export type StammdatenDateiArt = S['StammdatenDateiArt'];
export type StammdatenTrefferGrund = S['StammdatenTrefferGrund'];
export type StammdatenQualiZeile = S['QualiZeile'];
export type StammdatenKandidat = S['Kandidat'];
export type StammdatenFeldAenderung = S['FeldAenderungDto'];
export type StammdatenFeldAenderungArt = S['FeldAenderungArt'];
export type StammdatenZeilenErgebnis = S['ZeilenErgebnis'];
export type StammdatenZeilenWahl = S['ZeilenWahl'];
export type StammdatenZeilenEntscheidung = S['ZeilenEntscheidung'];
export type StammdatenQualiWahl = S['QualiWahl'];
export type StammdatenQualiEntscheidung = S['QualiEntscheidung'];
export type StammdatenEntscheidungen = S['Entscheidungen'];
export type StammdatenArtZaehlung = S['ArtZaehlung'];
export type StammdatenZaehlung = S['Zaehlung'];
export type StammdatenDateiMeldung = S['DateiMeldung'];
// LLH-1194: offene Schnappschüsse des Stammdaten-Abrufs.
export type StammdatenSchnappschuss = S['SchnappschussInfo'];
export type StammdatenSchnappschussListe = S['SchnappschussListe'];
