import type { GlobalToken } from 'antd';
import type { BilanzTon } from '../components/instrument/diagramm/bilanzKern';
import {
  etbTypFarbenDunkel,
  etbTypFarbenHell,
  anlassVerlaufFarbenDunkel,
  anlassVerlaufFarbenHell,
  type AnlassVerlaufTon,
  vorgangsPhaseFarbenDunkel,
  vorgangsPhaseFarbenHell,
  type VorgangsPhaseFarbe,
  type VorgangsPhaseStufe,
  fachebeneFarbenDunkel,
  fachebeneFarbenHell,
  farbenDunkel,
  FREMDEBENEN_PALETTE,
  farbenHell,
  warnstufeFarbenDunkel,
  warnstufeFarbenHell,
  type EtbTypFarbe,
  type EtbTypTon,
  type FachebeneTon,
  type WarnstufeBalken,
  type sichtungsfarben,
} from './tokens';
import type {
  AbgleichStatus,
  AbloesungEinstufung,
  AbschnittLagezustand,
  AntragStand,
  AufbewahrungZustand,
  BelegungsArt,
  BetreuungsstelleStatus,
  Ausmass,
  BrStatus,
  Dienststatus,
  EinsatzStatus,
  EtbTyp,
  InfotelefonStatus,
  MaterialStatus,
  PersonStatus,
  Raeumungszustand,
  SchadenStatus,
  Sichtungskategorie,
  StatusKategorie,
  TransportDurch,
  UhsStatus,
  UhsTyp,
  Verfuegbarkeit,
  VerpflegungsstelleStatus,
  Warnstufe,
  WetterWarnstufe,
} from '../api/types';
import type {
  CopernicusKlasse,
  FachebeneQuelle,
  HochwasserKlasse,
  LuftqualitaetKlasse,
  OdlStufe,
} from '../api/fachebenen';
import type { BauStatus, OfflineKarteStatus } from '../api/offlineKarten';
import { gerundet } from '../anzeige/zahl';

/**
 * Statusfarb-Vertrag (LFH-328 · A2): EINE Quelle für „welche Bedeutung hat welche Statusfarbe“.
 *
 * DIESE DATEI TRÄGT KEINEN FARBWERT. Sie bildet Domänen-Enums auf **Rollen** ab
 * (`alarm`/`achtung`/`normal`/`neutral`/`bedien`/`marke`); die Werte stehen ausschließlich in
 * `tokens.ts` bzw. `rollen.css`. {@link rollenFarbe} ist die einzige Übersetzung Rolle →
 * Farbwert und liest den aktiven Modus aus dem antd-Token.
 *
 * JEDER EINTRAG TRÄGT EINEN ZWEITEN KANAL: `label` ist Pflichtfeld (WCAG 1.4.1).
 * `Record<Enum, StatusDarstellung>` bricht zusätzlich bei einer neuen Enum-Variante den
 * Typcheck.
 *
 * ── DIE GRENZE DES VERTRAGS ──
 *
 * Für Fahrzeug- und Personalstatus kommt die Farbe aus der DATENBANK: `status_farbe` ist
 * mandantengepflegter Freitext, den das Backend nur trimmt (kein Enum, kein Format-Check). Dieser
 * Vertrag deckt nur die Fallback-Achse ({@link statusKategorie}); die DB-Achse bleibt draußen.
 * Ebenfalls draußen: Farb-/Label-Maps anderer Achsen (`kommunikation/phase.ts`, `TierePage`,
 * `clusterDonut.ts`, `taktischesZeichen.ts` u. a.). Sichtung ist ein eigener Vertrag: eine
 * fachliche Farbkennzeichnung, keine A0-Statusrolle.
 *
 * ── DRITTE DARSTELLUNGSSORTE: FLÄCHE ──
 *
 * {@link warnstufeFlaeche} bildet Stufen auf die Füllungsrollen aus `tokens.ts` ab,
 * {@link flaechenFarbe} löst sie je Modus auf. Eigener Typ ({@link Flaechendarstellung}), weil
 * eine Füllung keine {@link Statusrolle} ist. Wer eine VIERTE Sorte braucht, benennt sie hier.
 *
 * ── MODUSPALETTEN OHNE ROLLE ──
 *
 * {@link etbTypFarbe}, {@link warnstufeBalkenFarbe} und {@link fachebeneFarbe} (LFH-593) lösen je
 * Modus aus eigenen Paletten in `tokens.ts` auf. Die Ebenenfarbe ist eine Identität, kein Status;
 * sie steht hier, damit sie wie alles Übrige den Modus wechselt, nicht als Vertragskarte.
 *
 * `theme/statusVertrag.guard.test.ts` hält die Grenzen maschinell: keine
 * `Record<…, StatusDarstellung>` außerhalb DIESER DATEI (nicht bloß des Verzeichnisses) und kein
 * `<Tag color={…}>`, das ein Vertrags-Enum einfärbt (dafür `components/instrument/Status.tsx`). Die
 * blinden Flecken stehen im Kopf des Guards.
 */

/** Eine A0-Statusrolle. Farbwerte stehen ausschließlich in `tokens.ts`/`rollen.css`. */
export type Statusrolle = 'alarm' | 'achtung' | 'normal' | 'neutral' | 'bedien' | 'marke';

/** Zweiter Kanal ist Pflicht (WCAG 1.4.1): `label` trägt ihn immer, `form` optional zusätzlich. */
export interface StatusDarstellung {
  rolle: Statusrolle;
  /** Pflicht — nie weglassbar. Der Text IST der zweite Kanal. */
  label: string;
  form?: 'dreieck' | 'kreis' | 'balken';
}

/**
 * Status eines Einsatzes. Zuordnung nach A0-Spec §6, Prüflistenzeile 7
 * (`aktiv` → `normal`, `abgeschlossen` → `neutral`).
 */
export const einsatzStatus: Record<EinsatzStatus, StatusDarstellung> = {
  // Großgeschrieben, weil es eine BESCHRIFTUNG ist: der Wire-Wert als Label erfüllte den
  // zweiten Kanal nur formal.
  aktiv: { rolle: 'normal', label: 'Aktiv' },
  abgeschlossen: { rolle: 'neutral', label: 'Abgeschlossen' },
};

/**
 * Lagezustand eines Einsatzabschnitts (LFH-608), die Kante der Abschnittszeile im
 * Führungs-Überblick. „Nicht beurteilt“ hat KEINEN Eintrag: das Feld ist dann leer, eine
 * Neutralstufe behauptete eine Beurteilung. Das Blau der UHS-Zeile im Entwurf ist Bedienrolle,
 * keine Lagestufe.
 */
export const abschnittLagezustand: Record<AbschnittLagezustand, StatusDarstellung> = {
  planmaessig: { rolle: 'normal', label: 'planmäßig' },
  angespannt: { rolle: 'achtung', label: 'angespannt' },
  kritisch: { rolle: 'alarm', label: 'kritisch' },
};

/** Registrierung/Fallbearbeitung, unabhängig von der medizinischen Sichtung.
 * Abgemeldet ist keine medizinische Entwarnung; verstorben kein Alarm wie SK I. */
export const personStatus: Record<PersonStatus, StatusDarstellung> = {
  erfasst: { label: 'erfasst', rolle: 'neutral' },
  vermisst: { label: 'vermisst', rolle: 'achtung' },
  betroffen: { label: 'betroffen', rolle: 'neutral' },
  verstorben: { label: 'verstorben', rolle: 'neutral' },
  abgemeldet: { label: 'abgemeldet', rolle: 'neutral' },
};

const PERSON_STATUS_UNBEKANNT: StatusDarstellung = { rolle: 'neutral', label: 'unbekannt' };

/**
 * Darstellung des Status einer Person, auch wenn der Datensatz keinen oder einen unbekannten
 * Status trägt (LLH-1957): dann neutral „unbekannt“. Der Server liefert ihn zwar immer, aber ein
 * veralteter Stand im Gerät darf nicht die ganze Liste reißen: `personStatus[status]` allein war
 * `undefined`, und die Statusmarke stürzte beim Zeichnen ab („reading 'rolle'“).
 */
export function personStatusDarstellung(
  status: PersonStatus | null | undefined,
): StatusDarstellung {
  return status != null && Object.prototype.hasOwnProperty.call(personStatus, status)
    ? personStatus[status]
    : PERSON_STATUS_UNBEKANNT;
}

/**
 * Übergabe ist eine aktive Beziehung, wie Material im Einsatz oder UHS-Zuordnung. `offen` ist der
 * Eingang wie beim Auftrag und deshalb `neutral` (Spec `statusrollen`, eon26eat D3); Dringliches
 * zeigt das Ausmaß.
 */
export const schadenStatus: Record<SchadenStatus, StatusDarstellung> = {
  offen: { label: 'offen', rolle: 'neutral' },
  uebergeben: { label: 'übergeben', rolle: 'bedien' },
  abgeschlossen: { label: 'abgeschlossen', rolle: 'neutral' },
};

export const schadenAusmass: Record<Ausmass, StatusDarstellung> = {
  gering: { label: 'gering', rolle: 'neutral' },
  mittel: { label: 'mittel', rolle: 'achtung' },
  gross: { label: 'groß', rolle: 'achtung' },
  katastrophal: { label: 'katastrophal', rolle: 'alarm' },
};

/** Ein Datensatzbezug, kein Betriebsstatus der referenzierten Entität. */
export function bezugsDarstellung(label: string): StatusDarstellung {
  return { label, rolle: 'bedien' };
}

interface SichtungsDarstellung {
  label: string;
  farbe: keyof typeof sichtungsfarben | null;
}

/** Eigene fachliche Farbsprache: SK IV/blau ist eine ausdrücklich benannte Ausnahme
 * zur blauen Bedien-/Beziehungsrolle. Schwarz kennzeichnet Tote; es färbt nie Text.
 * Die Labels bleiben der unabhängige zweite Kanal. */
export const sichtung: Record<Sichtungskategorie, SichtungsDarstellung> = {
  sk1: { label: 'SK I', farbe: 'rot' },
  sk2: { label: 'SK II', farbe: 'gelb' },
  sk3: { label: 'SK III', farbe: 'gruen' },
  sk4: { label: 'SK IV', farbe: 'blau' },
  tot: { label: 'tot', farbe: 'schwarz' },
  unverletzt: { label: 'unverletzt', farbe: null },
};

/**
 * Die Sichtung einer Person, wie die Oberfläche sie liest (LLH-1998): eine fehlende oder unbekannte
 * Kategorie gilt als „ohne Sichtung“ (`null`). Der Server liefert nur gültige Werte, aber ein
 * veralteter Stand im Gerät darf nicht die ganze Liste reißen: `sichtung[k]` allein war bei einem
 * unbekannten Wert `undefined`, und Liste, Detail und Druck stürzten ab („reading 'label'“).
 * Ungesichtet ist die fachlich sichere Lesart, denn die Person fällt so zur Nachsichtung auf.
 * Jede Stelle, die mit `aktuelle_sichtung` einer Person nachschlägt, zählt oder gruppiert, geht
 * hier durch; die kompakte `SichtungsTag`-Form zeigt einen unbekannten Wert ohnehin als „—“.
 */
export function personSichtung(
  wert: Sichtungskategorie | null | undefined,
): Sichtungskategorie | null {
  return wert != null && Object.prototype.hasOwnProperty.call(sichtung, wert) ? wert : null;
}

/**
 * Kräfte-Statuskategorie (Fallback-Achse für Fahrzeug- und Personalstatus).
 *
 * `gebunden` (auf Anfahrt, am Einsatzort, alarmiert, im Einsatz) ist Normalbetrieb und deshalb
 * `neutral`, an JEDER Stelle (Spec `statusrollen`, Change `eon26eat-farbe-entlasten` D1). Vorher
 * `achtung`: im laufenden Einsatz war die Kräfte-Seite fast ganz gelb. Wer den Status eines
 * einzelnen Fahrzeugs färbt, geht über {@link fahrzeugStatusRolle}.
 */
export const statusKategorie: Record<StatusKategorie, StatusDarstellung> = {
  verfuegbar: { rolle: 'normal', label: 'verfügbar' },
  gebunden: { rolle: 'neutral', label: 'gebunden' },
  nicht_verfuegbar: { rolle: 'alarm', label: 'nicht verfügbar' },
};

/**
 * FMS-Anker, deren Status eine Antwort verlangt: 5 Sprechwunsch, 0 Priorisierter Sprechwunsch.
 * Ihre Bedeutung legt der Funkstandard fest, nicht der Mandant (eon26eat D2).
 */
const FMS_SPRECHWUNSCH: ReadonlySet<number> = new Set([5, 0]);

/**
 * Rolle des Status EINES Fahrzeugs: ein Sprechwunsch ist `achtung` (jemand muss antworten),
 * sonst die Rolle der Kategorie. Ein Status ohne Anker bleibt bei seiner Kategorie. Zählungen
 * nach Kategorie (Verdichtung, Verteilung) gehen nicht hier durch.
 */
export function fahrzeugStatusRolle(
  kategorie: StatusKategorie,
  fmsAnker: number | null | undefined,
): Statusrolle {
  if (fmsAnker != null && FMS_SPRECHWUNSCH.has(fmsAnker)) return 'achtung';
  return statusKategorie[kategorie].rolle;
}

/**
 * Darstellung des Status EINES Fahrzeugs oder einer Einheit aus Kategorie und FMS-Anker: das
 * Kategorie-Etikett mit der Rolle aus {@link fahrzeugStatusRolle}. Der Aufrufer setzt `label`.
 */
export function kategorieDarstellung(
  kategorie: StatusKategorie,
  fmsAnker: number | null | undefined,
): StatusDarstellung {
  return { ...statusKategorie[kategorie], rolle: fahrzeugStatusRolle(kategorie, fmsAnker) };
}

/** Verfügbarkeit eines UHS-Platzes. `gesperrt` ist `neutral`, nicht `alarm`: ein bewusster
 *  Zustand, keine Gefahr. */
export const verfuegbarkeit: Record<Verfuegbarkeit, StatusDarstellung> = {
  frei: { rolle: 'normal', label: 'frei' },
  defekt: { rolle: 'alarm', label: 'defekt' },
  aufbereitung: { rolle: 'achtung', label: 'in Aufbereitung' },
  gesperrt: { rolle: 'neutral', label: 'gesperrt' },
  reserviert: { rolle: 'bedien', label: 'reserviert' },
};

/**
 * ETB-Eintragstyp als ETIKETT (`Status`) und Quelle des Wortlauts (`label`).
 *
 * Die Zeitachse zeigt den Typ als farbige KANTE plus TYPWORT; diese Farbe liefert
 * {@link etbTypFarbe} aus einer eigenen Palette, weil ein Eintragstyp eine Kategorie ist und
 * keine Dringlichkeit. Die Rollen hier gelten nur für die Etikett-Darstellung.
 */
export const etbTyp: Record<EtbTyp, StatusDarstellung> = {
  meldung: { rolle: 'bedien', label: 'Meldung' },
  // Ein Eintragstyp ist eine Kategorie, keine Dringlichkeit (eon26eat D3): `neutral`.
  anordnung: { rolle: 'neutral', label: 'Anordnung' },
  lage: { rolle: 'neutral', label: 'Lage' },
  entscheidung: { rolle: 'neutral', label: 'Entscheidung' },
  system: { rolle: 'neutral', label: 'System' },
  berichtigung: { rolle: 'alarm', label: 'Berichtigung' },
};

/**
 * Mehrzahl je Eintragstyp: „5 Meldungen“ (Titel der ETB-Typ-Segmente, Lageentwicklung im
 * Lagevortrag). `lage`
 * heißt „Lagefeststellungen“ (FwDV 100, Phase Lagefeststellung; LLH-1065): „Lagemeldungen“ ist
 * das Modul der lagerelevanten Meldungen.
 */
export const etbTypMehrzahl: Record<EtbTyp, string> = {
  meldung: 'Meldungen',
  anordnung: 'Anordnungen',
  entscheidung: 'Entscheidungen',
  lage: 'Lagefeststellungen',
  berichtigung: 'Berichtigungen',
  system: 'Systemeinträge',
};

/**
 * Status einer Unfallhilfsstelle. `aufgeloest` ist `neutral`, nicht `alarm` (LFH-962): der
 * planmäßige Endzustand nach Lageende, keine Gefahr — wie `dienststatus.ausser_dienst`,
 * `schadenStatus.abgeschlossen` und `betreuungsstelleStatus.geschlossen`. Rot neben echten
 * Alarmen verbrauchte die Alarmfarbe. Die Rangfolge in den Switchern hängt nicht an der Rolle.
 */
export const uhsStatus: Record<UhsStatus, StatusDarstellung> = {
  geplant: { rolle: 'neutral', label: 'geplant' },
  aktiv: { rolle: 'normal', label: 'aktiv' },
  aufgeloest: { rolle: 'neutral', label: 'aufgelöst' },
};

/** Typ einer Unfallhilfsstelle: eine Kategorie, keine Lage, deshalb durchgängig `neutral`;
 *  unterschieden wird über den Text und das taktische Zeichen. */
export const uhsTyp: Record<UhsTyp, StatusDarstellung> = {
  patientenablage: { rolle: 'neutral', label: 'Patientenablage' },
  behandlungsplatz: { rolle: 'neutral', label: 'Behandlungsplatz' },
  verletztensammelstelle: { rolle: 'neutral', label: 'Verletztensammelstelle' },
  sonstige: { rolle: 'neutral', label: 'Sonstige' },
};

/**
 * Status eines Einsatzmaterials. `im_einsatz` ist `bedien`: die Rolle steht in dieser Datei
 * schon für aktive Beziehungen (`verfuegbarkeit.reserviert`, `belegungsArt.wechsel`,
 * `etbTyp.meldung`). `defekt` und `verbraucht` teilen sich `alarm`, unterschieden über `label`.
 * `pages/MaterialPage.tsx` und `kraefte/MaterialAmOrt.tsx` (Material am Ort, über
 * `materialDarstellung`) lesen beide von hier.
 */
export const materialStatus: Record<MaterialStatus, StatusDarstellung> = {
  einsatzbereit: { rolle: 'normal', label: 'einsatzbereit' },
  im_einsatz: { rolle: 'bedien', label: 'im Einsatz' },
  defekt: { rolle: 'alarm', label: 'defekt' },
  verbraucht: { rolle: 'alarm', label: 'verbraucht' },
  desinfektion_noetig: { rolle: 'achtung', label: 'Desinfektion nötig' },
};

/**
 * Dienststatus eines Stammdatums (Fahrzeug, Personal, Material, LFH-476). `ausser_dienst` ist
 * `neutral`, nicht `alarm`: bewusst aus dem Bestand genommen, keine Gefahr — wie
 * `verfuegbarkeit.gesperrt`. `stammdaten/dienststatus.tsx` liest Wort und Rolle für alle drei
 * Katalog-Tabs von hier, auch den Wortlaut der Filterwerte.
 */
export const dienststatus: Record<Dienststatus, StatusDarstellung> = {
  in_dienst: { rolle: 'normal', label: 'in Dienst' },
  ausser_dienst: { rolle: 'neutral', label: 'außer Dienst' },
};

/** Status eines Bereitstellungsraums. `aufgeloest` ist `neutral` wie bei {@link uhsStatus}. */
export const brStatus: Record<BrStatus, StatusDarstellung> = {
  geplant: { rolle: 'neutral', label: 'geplant' },
  aktiv: { rolle: 'normal', label: 'aktiv' },
  aufgeloest: { rolle: 'neutral', label: 'aufgelöst' },
};

/**
 * Urteil über die Besatzung eines disponierten Fahrzeugs (Ist aus den zugeordneten Kräften gegen
 * das Soll des Fahrzeugs). Kein Domänen-Enum: das Urteil fällt im Client
 * (`pages/FahrzeugePage.tsx:besatzungsUrteilVon`).
 */
export type BesatzungsUrteil = 'nicht_erfasst' | 'kein_soll' | 'erfuellt' | 'unterbesetzt';

/**
 * Besatzungs-Ampel (LFH-962). Rot nur für die echte Unterbesetzung: eine Besatzung, die niemand
 * dem Fahrzeug zugeordnet hat (das Personal läuft oft über die Einheit), ist „nicht erfasst" und
 * neutral — sonst stünde jedes Fahrzeug rot, und die echte Unterbesetzung fiele nicht mehr auf
 * (Alarmbudget EEMUA 191). Ohne Soll gibt es kein Urteil: neutral, nicht Blau (Blau bedient).
 */
export const besatzungsUrteil: Record<BesatzungsUrteil, StatusDarstellung> = {
  nicht_erfasst: { rolle: 'neutral', label: 'Besatzung nicht erfasst' },
  kein_soll: { rolle: 'neutral', label: 'kein Soll' },
  erfuellt: { rolle: 'normal', label: 'Soll erfüllt' },
  unterbesetzt: { rolle: 'alarm', label: 'unterbesetzt' },
};

/**
 * Urteil über die Stärke einer EINHEIT: Ist kumuliert (Server, eigen + unterstellte) gegen ihr
 * Soll, je Achse F/UF/M (`kraefte/kraeftebaumKern.ts:einheitStaerkeUrteilVon`). Kein Domänen-Enum,
 * das Urteil fällt im Client.
 */
export type EinheitStaerkeUrteil = 'kein_soll' | 'erfuellt' | 'unterbesetzt';

/**
 * Stärke-Urteil einer Einheit (LLH-1029, Entscheidung 13.10.2026): „unterbesetzt“ ist `achtung`,
 * nicht `alarm` wie an {@link besatzungsUrteil}. Fehlt einem Zug eine Gruppe, ist das ein
 * Führungshinweis; ein unterbesetzt ausrückendes Fahrzeug bleibt die Gefahr (Alarmbudget
 * EEMUA 191, `frontend/AGENTS.md`, „Layout und Live“). „Soll erfüllt“ ist neutral und wird nicht
 * gezeichnet: eine Gliederung voller grüner Marken verdeckte die eine, auf die es ankommt.
 */
export const einheitStaerkeUrteil: Record<EinheitStaerkeUrteil, StatusDarstellung> = {
  kein_soll: { rolle: 'neutral', label: 'kein Soll' },
  erfuellt: { rolle: 'neutral', label: 'Soll erfüllt' },
  unterbesetzt: { rolle: 'achtung', label: 'unterbesetzt' },
};

/**
 * Offene Übernahme einer unangemeldet eingetroffenen Einheit (LLH-1075, design.md D14):
 * Führungshinweis, keine Gefahr, darum `achtung`. Eine einzelne Darstellung, keine Karte über
 * einem Enum; `kraefte/NichtUebernommenMarke.tsx` zeichnet sie.
 */
export const uebernahmeOffen: StatusDarstellung = { rolle: 'achtung', label: 'nicht übernommen' };

/**
 * Eine abgerufene, noch nicht ausgerückte Kraft im Bereitstellungsraum (LLH-1085 Teil II): sie
 * wartet auf das Ausrücken, das der Einweiser bucht. Normalbetrieb, deshalb `neutral` (Spec
 * `statusrollen`, eon26eat D3; vorher `achtung` wie {@link uebernahmeOffen}). Eine einzelne
 * Darstellung, keine Karte über einem Enum: „abgerufen“ leitet der Server aus dem jüngsten
 * Belegungsereignis ab.
 */
export const brAbgerufen: StatusDarstellung = { rolle: 'neutral', label: 'abgerufen' };

/**
 * Kontamination „ja“ an einer Person (LLH-1326, Change `y18v58dt-pat-kern`, design.md D11): eine
 * Gefahr für die Kräfte (Dekon, Eigenschutz), darum `achtung` mit Wort; `alarm` kollidierte mit
 * dem Rot von SK I. Eine einzelne Darstellung, keine Karte über einem Enum: „nein“ und „keine
 * Angabe“ tragen keine Marke. Steht in Patientenkopf, Betroffenenliste und Patientenliste am Gerät.
 */
export const kontamination: StatusDarstellung = { rolle: 'achtung', label: 'kontaminiert' };

/**
 * Wer einen Patienten transportiert (LLH-1332, Change `y4l621ih-patientenverbleib-uebergabe`,
 * design.md D5): die Marke am Feld „Rettungsmittel“ sagt den Ausgang. Ein Eigentransport bleibt
 * bis zur Übergabe in unserer Verantwortung, darum `achtung`; ein fremdes Rettungsmittel schließt
 * den Patienten ab und bleibt neutral.
 */
export const transportDurch: Record<TransportDurch, StatusDarstellung> = {
  eigen: { rolle: 'achtung', label: 'Eigentransport' },
  fremd: { rolle: 'neutral', label: 'fremdes Rettungsmittel' },
};

/**
 * Ein Eigentransport seit mehr als 60 Minuten ohne quittierte Übergabe (LLH-1332, Spec
 * `uhs-grundriss`): Hinweis, keine Gefahr. Eine einzelne Darstellung wie {@link brAbgerufen}.
 */
export const uebergabeOffen: StatusDarstellung = { rolle: 'achtung', label: 'Übergabe offen' };

/** Bewegungsart einer UHS-Belegung. `austritt` ist eine Buchungsart, kein Zustand (eon26eat D3). */
export const belegungsArt: Record<BelegungsArt, StatusDarstellung> = {
  eintritt: { rolle: 'normal', label: 'Eintritt' },
  wechsel: { rolle: 'bedien', label: 'Wechsel' },
  austritt: { rolle: 'neutral', label: 'Austritt' },
};

/** Die Rücknahme eines Austritts (LLH-1924): ein Eintritt, der keiner ist. */
export const austragenZurueckgenommen: StatusDarstellung = {
  rolle: 'normal',
  label: 'Austragen zurückgenommen',
};

/** Darstellung einer Bewegung: die Rücknahme eines Austritts heißt so, nicht „Eintritt“. */
export function belegungsDarstellung(b: {
  art: BelegungsArt;
  ruecknahme_von?: number | null;
}): StatusDarstellung {
  return b.ruecknahme_von != null ? austragenZurueckgenommen : belegungsArt[b.art];
}

/**
 * Warnstufe als **Objektsignatur auf der Karte**.
 *
 * `keine` ist bewusst `alarm`: ein Gefahrengebiet ohne gesetzte Warnstufe wird vorsichtshalber
 * als Gefahr dargestellt. Die Gegenlesart steht als {@link warnstufeKennzahl} daneben.
 *
 * Fünf Stufen auf zwei Rollen (`niedrig`/`mittel` → `achtung`, `keine`/`hoch`/`akut` →
 * `alarm`); die Farbe unterscheidet also nur zwei. Der tragende zweite Kanal auf der Karte ist
 * der TEXT: `pages/lagekarte/zonenStil.ts:zonenBeschriftung` liest `label` von hier. Wer ein
 * Wort ändert, ändert die Kartenbeschriftung mit. `form` bleibt ungesetzt: es trägt nur drei
 * Zeichen für fünf Stufen.
 */
export const warnstufeKarte: Record<Warnstufe, StatusDarstellung> = {
  keine: { rolle: 'alarm', label: 'keine' },
  niedrig: { rolle: 'achtung', label: 'niedrig' },
  mittel: { rolle: 'achtung', label: 'mittel' },
  hoch: { rolle: 'alarm', label: 'hoch' },
  akut: { rolle: 'alarm', label: 'akut' },
};

/**
 * Warnstufe als **Kennzahl im Lagebild**.
 *
 * `keine` ist hier `normal`, im Widerspruch zu {@link warnstufeKarte} mit Absicht: die Karte
 * zeigt ein Objekt (unbewertet ⇒ vorsichtshalber Gefahr), das Dashboard eine Kennzahl (nichts
 * gemeldet ⇒ kein Alarmbeitrag). Die Werte sind kopiert, weil `theme/` nicht von `pages/`
 * abhängen darf.
 */
export const warnstufeKennzahl: Record<Warnstufe, StatusDarstellung> = {
  keine: { rolle: 'normal', label: 'keine' },
  niedrig: { rolle: 'normal', label: 'niedrig' },
  mittel: { rolle: 'achtung', label: 'mittel' },
  hoch: { rolle: 'alarm', label: 'hoch' },
  akut: { rolle: 'alarm', label: 'akut' },
};

/**
 * Hochwasserklasse eines LHP-Pegels auf der Lagekarte (LFH-77).
 *
 * Vier Meldeklassen auf zwei Rollen: `klein`/`mittel` → `achtung`, `gross`/`sehr_gross` →
 * `alarm`. „Ohne Daten“ und „unklassifiziert“ sind beide `neutral` (das Portal malt sie grau
 * bzw. blau, Blau ist hier aber `bedien`); unterschieden über `label`.
 *
 * Zweiter Kanal auf der Karte ist der Punktdurchmesser (`pages/lagekarte/hochwasserStil.ts`),
 * im Inspector das Wort. Die Staffelung über die vier Klassen ist eine eigene: das Portal
 * trennt nur gemeldet von nicht gemeldet.
 */
export const hochwasserKlasse: Record<HochwasserKlasse, StatusDarstellung> = {
  keine_daten: { rolle: 'neutral', label: 'keine Daten' },
  unklassifiziert: { rolle: 'neutral', label: 'ohne Meldeklassen' },
  kein_hochwasser: { rolle: 'normal', label: 'kein Hochwasser' },
  klein: { rolle: 'achtung', label: 'kleines Hochwasser' },
  mittel: { rolle: 'achtung', label: 'mittleres Hochwasser' },
  gross: { rolle: 'alarm', label: 'großes Hochwasser' },
  sehr_gross: { rolle: 'alarm', label: 'sehr großes Hochwasser' },
};

/**
 * Klasse eines Objekts der Copernicus-Ebene auf der Lagekarte (LLH-1200).
 *
 * Beobachtete Fläche und geringe Wassertiefe → `achtung`, ab 0,5 m Tiefe → `alarm`; Schäden
 * staffeln „möglicherweise“ (`achtung`) gegen „beschädigt“ und „zerstört“ (`alarm`). `neutral`
 * trägt alles, was keine Aussage über die Lage ist: der Umriss des Auswertungsgebiets, nicht
 * ausgewertete Flächen und unbekannte Klassen. Zweiter Kanal: Linienbreite bzw. Punktgröße
 * (`pages/lagekarte/copernicusStil.ts`), im Inspector das Wort.
 */
export const copernicusKlasse: Record<CopernicusKlasse, StatusDarstellung> = {
  gebiet: { rolle: 'neutral', label: 'Auswertungsgebiet' },
  nicht_ausgewertet: { rolle: 'neutral', label: 'nicht ausgewertet' },
  beobachtet: { rolle: 'achtung', label: 'betroffene Fläche' },
  max_ausdehnung: { rolle: 'achtung', label: 'größte Ausdehnung' },
  tiefe_gering: { rolle: 'achtung', label: 'Wassertiefe unter 0,5 m' },
  tiefe_mittel: { rolle: 'alarm', label: 'Wassertiefe 0,5 bis 1 m' },
  tiefe_hoch: { rolle: 'alarm', label: 'Wassertiefe über 1 m' },
  schaden_moeglich: { rolle: 'achtung', label: 'möglicherweise beschädigt' },
  beschaedigt: { rolle: 'alarm', label: 'beschädigt' },
  zerstoert: { rolle: 'alarm', label: 'zerstört' },
  kein_schaden: { rolle: 'normal', label: 'kein sichtbarer Schaden' },
  unbekannt: { rolle: 'neutral', label: 'Klasse unbekannt' },
};

/**
 * Stufe des UBA-Luftqualitätsindex einer Messstation auf der Lagekarte (LFH-79).
 *
 * `sehr_gut`/`gut` → `normal`; `maessig` → `achtung` (das UBA schließt ab „mäßig“ Wirkungen bei
 * Langzeitexposition nicht mehr aus); `schlecht`/`sehr_schlecht` → `alarm`. `keine_daten` ist
 * `neutral`, nicht „gute Luft“. Zweiter Kanal: Punktdurchmesser
 * (`pages/lagekarte/luftqualitaetStil.ts`), im Inspector das Wort.
 */
export const luftqualitaetIndex: Record<LuftqualitaetKlasse, StatusDarstellung> = {
  keine_daten: { rolle: 'neutral', label: 'keine Daten' },
  sehr_gut: { rolle: 'normal', label: 'sehr gut' },
  gut: { rolle: 'normal', label: 'gut' },
  maessig: { rolle: 'achtung', label: 'mäßig' },
  schlecht: { rolle: 'alarm', label: 'schlecht' },
  sehr_schlecht: { rolle: 'alarm', label: 'sehr schlecht' },
};

/**
 * Bewertungsstufe einer ODL-Sonde des BfS auf der Lagekarte (LFH-78).
 *
 * Die Stufen sind eine Projekt-Einteilung, keine BfS-Schwelle: relativ zum Grundpegel der
 * Sonde oder, solange keiner vorliegt, nach absoluten Bändern. Die Labels nennen deshalb keinen
 * Maßstab (den nennt der Inspector) und beschreiben eine Auffälligkeit, keine Gefährdung; Regen
 * hebt Werte kurzzeitig bis Faktor 3. Zweiter Kanal: Punktdurchmesser (`pages/lagekarte/odlStil.ts`).
 */
export const odlStufe: Record<OdlStufe, StatusDarstellung> = {
  keine_messung: { rolle: 'neutral', label: 'keine Messung' },
  normal: { rolle: 'normal', label: 'unauffällig' },
  erhoeht: { rolle: 'achtung', label: 'erhöht' },
  stark_erhoeht: { rolle: 'alarm', label: 'stark erhöht' },
};

/**
 * Einstufung einer laufenden Ablösungsschicht (LFH-635). Drei Stufen (EEMUA 191: ≤ 3
 * Eskalationsstufen). „planmäßig“ ist `neutral`, nicht `normal`: es ist der Ruhezustand der
 * Liste, kein hervorzuhebender Gutzustand. Die Uhrzeit der Fälligkeit steht immer daneben.
 */
export const abloesungEinstufung: Record<AbloesungEinstufung, StatusDarstellung> = {
  planmaessig: { rolle: 'neutral', label: 'planmäßig' },
  vorwarnung: { rolle: 'achtung', label: 'Ablösung bald fällig' },
  ueberfaellig: { rolle: 'alarm', label: 'überfällig' },
};

/**
 * Deckung eines Verpflegungszeitfensters (LFH-634). Die Einstufung rechnet
 * `verpflegung/deckung.ts` im Client gegen die Uhr, das Backend liefert nur die Fehlmenge.
 * „offen“ ist `neutral`: eine Fehlmenge vor Beginn ist Planungsstand. „Unterdeckung“ gilt erst
 * nach Beginn und ist `alarm`.
 */
export type VerpflegungDeckung = 'gedeckt' | 'offen' | 'unterdeckung';

/**
 * Aufbewahrungszustand eines abgeschlossenen Einsatzes (LFH-23). Erscheint in Übersicht und
 * Akte. `faellig` und `vorgemerkt` teilen sich `achtung` (nur während `vorgemerkt` ist
 * Wiederherstellen möglich); `schwaerzung_ausstehend` ist `alarm`, weil dort jede Rücknahme
 * verloren ist. Kein `bedien`: Wiederherstellen ist eine Aktion, kein Zustand.
 * `loeschung_ausstehend` ist aus demselben Grund `alarm` (der nächste Lauf löscht das Skelett
 * endgültig); `endgueltig_geloescht` ist ein Endzustand und `neutral` (LFH-750).
 */
export const aufbewahrungZustand: Record<AufbewahrungZustand, StatusDarstellung> = {
  ohne_frist: { rolle: 'neutral', label: 'ohne Frist' },
  frist_laeuft: { rolle: 'neutral', label: 'Frist läuft' },
  faellig: { rolle: 'achtung', label: 'fällig' },
  vorgemerkt: { rolle: 'achtung', label: 'zur Löschung vorgemerkt' },
  schwaerzung_ausstehend: { rolle: 'alarm', label: 'Schwärzung steht aus' },
  geschwaerzt: { rolle: 'neutral', label: 'geschwärzt' },
  // LFH-751: offener Einsatz-Antrag — wie `vorgemerkt` noch zurücknehmbar, deshalb `achtung`.
  schwaerzung_beantragt: { rolle: 'achtung', label: 'Schwärzung beantragt' },
  loeschung_ausstehend: { rolle: 'alarm', label: 'Löschung steht aus' },
  endgueltig_geloescht: { rolle: 'neutral', label: 'endgültig gelöscht' },
  // LLH-1494: an die verwahrende Installation übergeben; ein Endzustand wie der vorige.
  verwahrt: { rolle: 'neutral', label: 'verwahrt' },
};

/**
 * Stand eines Löschersuchens nach Art. 17 (LFH-751, design.md D9). Nur `offen` ist
 * hervorgehoben (`achtung`): bis zur Fälligkeit läuft die Rücknahmefrist. Zurückgenommen und
 * vollzogen sind Endzustände, `neutral`. Eigene Karte statt `aufbewahrungZustand`, weil der
 * Antrag an einer Person hängen kann und den Zustand des Einsatzes nicht ändert.
 */
export const schwaerzungsantragStand: Record<AntragStand, StatusDarstellung> = {
  offen: { rolle: 'achtung', label: 'offen' },
  zurueckgenommen: { rolle: 'neutral', label: 'zurückgenommen' },
  vollzogen: { rolle: 'neutral', label: 'vollzogen' },
};

/** Rückrufstatus eines Anrufs am Informationstelefon (LFH-554): ein offener Rückruf wartet. */
export const infotelefonStatus: Record<InfotelefonStatus, StatusDarstellung> = {
  offen: { rolle: 'achtung', label: 'Rückruf offen' },
  erledigt: { rolle: 'neutral', label: 'erledigt' },
};

export const verpflegungDeckung: Record<VerpflegungDeckung, StatusDarstellung> = {
  gedeckt: { rolle: 'normal', label: 'gedeckt' },
  offen: { rolle: 'neutral', label: 'offen' },
  unterdeckung: { rolle: 'alarm', label: 'Unterdeckung' },
};

/**
 * Status einer Verpflegungsstelle (LLH-1040, Lebenszyklus wie der Bereitstellungsraum):
 * „aufgelöst" ist der planmäßige Endzustand, deshalb neutral wie `brStatus`.
 */
export const verpflegungsstelleStatus: Record<VerpflegungsstelleStatus, StatusDarstellung> = {
  geplant: { rolle: 'neutral', label: 'geplant' },
  aktiv: { rolle: 'normal', label: 'aktiv' },
  aufgeloest: { rolle: 'neutral', label: 'aufgelöst' },
};

/**
 * Räumungszustand eines Evakuierungsbezirks (LFH-639). „angeordnet“ ist `achtung`, dort muss
 * jemand anfangen; „läuft“ ist der planmäßige Ablauf und `neutral` (Spec `statusrollen`, eon26eat
 * D3). „geräumt“ ist der Sollzustand (`normal`), „aufgehoben“ ist beendet (`neutral`) und zählt in
 * der Kennzahl nicht mehr mit. Kein `bedien`: das ist eine Beziehung, kein Zustand.
 */
export const raeumungszustand: Record<Raeumungszustand, StatusDarstellung> = {
  angeordnet: { rolle: 'achtung', label: 'angeordnet' },
  laeuft: { rolle: 'neutral', label: 'läuft' },
  geraeumt: { rolle: 'normal', label: 'geräumt' },
  aufgehoben: { rolle: 'neutral', label: 'aufgehoben' },
};

/**
 * Betriebsstatus einer Betreuungsstelle (LFH-639). Wie `uhsStatus`, aber „geschlossen“ ist
 * `neutral`: eine Stelle lässt sich wieder öffnen, ein umkehrbarer Zustand ist kein Alarm. Die
 * ART der Stelle ist eine Kategorie und bekommt keine Karte.
 */
export const betreuungsstelleStatus: Record<BetreuungsstelleStatus, StatusDarstellung> = {
  vorbereitet: { rolle: 'neutral', label: 'vorbereitet' },
  in_betrieb: { rolle: 'normal', label: 'in Betrieb' },
  geschlossen: { rolle: 'neutral', label: 'geschlossen' },
};

/**
 * Auslastung einer Betreuungsstelle (LFH-639), eine BERECHNETE Einstufung. Deshalb eine
 * Funktion: der Abdeckungstest leitet die Vertragskarten aus den Objekt-Exporten ab.
 *
 *  - Keine Kapazität, keine Meldung oder unter 90 % → `null` (ohne Wort keine Farbe).
 *  - Ab 90 % `achtung` „fast voll“, genau 100 % `alarm` „voll“, darüber `alarm`
 *    „überbelegt“ (Überbelegung ist erlaubt).
 *
 * Verglichen wird ganzzahlig (`belegt · 10 ≥ kapazität · 9`), damit an der Kante kein
 * Gleitkomma-Quotient entscheidet.
 */
export function auslastung(
  belegt: number | null | undefined,
  kapazitaet: number | null | undefined,
): StatusDarstellung | null {
  if (belegt == null || kapazitaet == null || kapazitaet < 1) return null;
  if (belegt > kapazitaet) return { rolle: 'alarm', label: 'überbelegt' };
  if (belegt === kapazitaet) return { rolle: 'alarm', label: 'voll' };
  if (belegt * 10 >= kapazitaet * 9) return { rolle: 'achtung', label: 'fast voll' };
  return null;
}

/**
 * Amtliche DWD-Warnstufe einer Wetterwarnung am Einsatzort (LFH-633).
 * `gering`/`maessig` → `achtung`, `schwer`/`extrem` → `alarm`, unterschieden über die amtlichen
 * Bezeichnungen in `label`. `gering` ist nicht `neutral` (eine Warnung ist kein Ruhezustand),
 * und keine Stufe ist Blau (`bedien`).
 */
export const dwdWarnstufe: Record<WetterWarnstufe, StatusDarstellung> = {
  gering: { rolle: 'achtung', label: 'Wetterwarnung' },
  maessig: { rolle: 'achtung', label: 'Markantes Wetter' },
  schwer: { rolle: 'alarm', label: 'Unwetterwarnung' },
  extrem: { rolle: 'alarm', label: 'Extremes Unwetter' },
};

/** Ein Warnkriterium des DWD, das an einem Stundenwert der Vorhersage hängt. */
export type DwdWarnkriterium =
  | 'windboeen'
  | 'sturmboeen'
  | 'schwere_sturmboeen'
  | 'orkanartige_boeen'
  | 'orkanboeen'
  | 'starkregen'
  | 'heftiger_starkregen'
  | 'extrem_heftiger_starkregen'
  | 'frost'
  | 'strenger_frost';

/**
 * Marke an einem Drei-Stunden-Block der Vorhersage (LLH-2421, `frontend/AGENTS.md`, „Wetter &
 * Pegel“): ein Stundenwert erreicht ein veröffentlichtes Warnkriterium des DWD. Die Wörter und
 * Grenzen sind die des DWD
 * (https://www.dwd.de/DE/wetter/warnungen_aktuell/kriterien/warnkriterien.html, gelesen
 * 04.12.2026), keine eigenen. Rolle wie {@link dwdWarnstufe}: DWD-Stufe 1–2 `achtung`, 3–4
 * `alarm`. Eine Marke ist KEINE amtliche Warnung; sie löst keinen Alarm aus und zählt nirgends.
 *
 * Nur Kriterien an einem Stundenwert: Dauerregen (12 h und länger), Starkregen über 6 h und
 * „extreme Orkanböen“ (gilt nur überörtlich) bleiben Sache der amtlichen Warnung.
 */
export const dwdWarnkriterium: Record<DwdWarnkriterium, StatusDarstellung> = {
  windboeen: { rolle: 'achtung', label: 'Windböen' },
  sturmboeen: { rolle: 'achtung', label: 'Sturmböen' },
  schwere_sturmboeen: { rolle: 'achtung', label: 'Schwere Sturmböen' },
  orkanartige_boeen: { rolle: 'alarm', label: 'Orkanartige Böen' },
  orkanboeen: { rolle: 'alarm', label: 'Orkanböen' },
  starkregen: { rolle: 'achtung', label: 'Starkregen' },
  heftiger_starkregen: { rolle: 'alarm', label: 'Heftiger Starkregen' },
  extrem_heftiger_starkregen: { rolle: 'alarm', label: 'Extrem heftiger Starkregen' },
  frost: { rolle: 'achtung', label: 'Frost' },
  strenger_frost: { rolle: 'achtung', label: 'Strenger Frost' },
};

/**
 * Der Wert in der Genauigkeit, in der die Seite ihn zeigt (`stellen` Nachkommastellen); ohne
 * lesbaren Wert `null`. Verglichen wird der gerundete Wert, damit Zahl und Marke sich nie
 * widersprechen („65“ ohne „Sturmböen“). Die Rundung ist dieselbe wie in `wetter/wetterText.ts`
 * (`gerundet` aus `anzeige/zahl.ts`), auch bei halben und negativen Werten.
 */
function angezeigt(wert: number | null | undefined, stellen: 0 | 1): number | null {
  if (wert == null || !Number.isFinite(wert)) return null;
  return gerundet(wert, stellen);
}

/**
 * Böen einer Stunde in km/h → Marke. Windböen erst ÜBER 50 km/h (der DWD schreibt „> 50 km/h“),
 * die übrigen Stufen ab ihrem unteren Wert: 65 Sturmböen, 90 schwere Sturmböen, 105 orkanartige
 * Böen, 120 Orkanböen.
 */
export function dwdKriteriumBoeen(kmh: number | null | undefined): StatusDarstellung | null {
  const v = angezeigt(kmh, 0);
  if (v == null || v <= 50) return null;
  if (v >= 120) return dwdWarnkriterium.orkanboeen;
  if (v >= 105) return dwdWarnkriterium.orkanartige_boeen;
  if (v >= 90) return dwdWarnkriterium.schwere_sturmboeen;
  if (v >= 65) return dwdWarnkriterium.sturmboeen;
  return dwdWarnkriterium.windboeen;
}

/**
 * Regen einer Stunde in mm (l/m²) → Marke: Starkregen 15 bis 25, heftiger Starkregen über 25
 * bis 40, extrem heftiger Starkregen über 40. Der Grenzwert gehört zur niedrigeren Stufe, wie
 * der DWD „> 40“ schreibt.
 */
export function dwdKriteriumRegen(mmJeStunde: number | null | undefined): StatusDarstellung | null {
  const v = angezeigt(mmJeStunde, 1);
  if (v == null || v < 15) return null;
  if (v > 40) return dwdWarnkriterium.extrem_heftiger_starkregen;
  if (v > 25) return dwdWarnkriterium.heftiger_starkregen;
  return dwdWarnkriterium.starkregen;
}

/** Lufttemperatur in °C → Marke: Frost unter 0 °C, strenger Frost unter −10 °C. */
export function dwdKriteriumFrost(celsius: number | null | undefined): StatusDarstellung | null {
  const v = angezeigt(celsius, 1);
  if (v == null || v >= 0) return null;
  return v < -10 ? dwdWarnkriterium.strenger_frost : dwdWarnkriterium.frost;
}

/**
 * CAP-Schwere (`SEVERITY` des DWD-WFS) → DWD-Stufe, wie `stufe_aus_severity` im Backend
 * (`crates/lifeline-fachmodule/src/wetter/quelle.rs`). Anders als dort wird Unbekanntes NICHT auf `gering` gerundet: der
 * Inspector zeigt das Objekt selbst, und ein erfundenes Wort wäre eine Aussage, die die Quelle
 * nicht macht (LFH-662, design.md D5). Unbekannt → `null`.
 */
export function dwdStufeAusSeverity(severity: unknown): WetterWarnstufe | null {
  switch (typeof severity === 'string' ? severity.toLowerCase() : null) {
    case 'minor':
      return 'gering';
    case 'moderate':
      return 'maessig';
    case 'severe':
      return 'schwer';
    case 'extreme':
      return 'extrem';
    default:
      return null;
  }
}

/** Die vier Stufen der CAP-Schwere (Common Alerting Protocol), klein geschrieben. */
type CapSchwere = 'extreme' | 'severe' | 'moderate' | 'minor';

/**
 * Schwere einer NINA-Warnung (CAP, LFH-662). Eine eigene Karte neben {@link dwdWarnstufe}, weil
 * eine NINA-Warnung kein Wetter ist: „Unwetterwarnung“ wäre für eine MoWaS-Gefahrstoffwarnung
 * falsch. Die Rollen sind dieselben wie dort, damit dieselbe CAP-Stufe überall gleich gefärbt
 * ist; keine Stufe ist Blau (`bedien`).
 */
export const capSchwere: Record<CapSchwere, StatusDarstellung> = {
  extreme: { rolle: 'alarm', label: 'Extrem' },
  severe: { rolle: 'alarm', label: 'Schwer' },
  moderate: { rolle: 'achtung', label: 'Mäßig' },
  minor: { rolle: 'achtung', label: 'Gering' },
};

/** Nachschlag in {@link capSchwere} ohne Rücksicht auf die Schreibweise; unbekannt → `null`. */
export function capSchwereVon(schwere: unknown): StatusDarstellung | null {
  if (typeof schwere !== 'string') return null;
  const k = schwere.toLowerCase();
  return Object.prototype.hasOwnProperty.call(capSchwere, k) ? capSchwere[k as CapSchwere] : null;
}

/** Die drei aussagekräftigen Werte von PEGELONLINE `stateMnwMhw`, wie die Quelle sie liefert. */
type PegelZustand = 'high' | 'normal' | 'low';

/**
 * Zustand eines PEGELONLINE-Pegels gegenüber mittlerem Niedrig- (MNW) und Hochwasser (MHW),
 * gezeigt im Fachebenen-Inspector (LFH-881,
 * `openspec/changes/archive/2026-10-04-lfh-881-pegelzustand-statusvertrag/design.md`).
 *
 * Über MHW ist keine Meldestufe, nur höher als das Mittel der Jahreshöchststände: `achtung`,
 * nicht `alarm`, den auf der Lagekarte das große Hochwasser von {@link hochwasserKlasse} trägt
 * (D1). Unter MNW ist das Gegenstück und trägt dieselbe Rolle; das Wort unterscheidet (D2).
 */
export const pegelZustand: Record<PegelZustand, StatusDarstellung> = {
  high: { rolle: 'achtung', label: 'Hoch' },
  normal: { rolle: 'normal', label: 'Normal' },
  low: { rolle: 'achtung', label: 'Niedrig' },
};

/**
 * Nachschlag in {@link pegelZustand}. `unknown`, `commented`, `out-dated` und alles andere sagen
 * nichts über den Wasserstand aus → `null`; `hasOwnProperty`, damit `constructor` nicht in den
 * Prototyp greift (D4).
 */
export function pegelZustandVon(zustand: unknown): StatusDarstellung | null {
  if (typeof zustand !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(pegelZustand, zustand)
    ? pegelZustand[zustand as PegelZustand]
    : null;
}

/**
 * Stand eines Vermisstenabgleichs (LFH-1022). Vorher ein antd-Preset (`gold`/`green`), das den
 * Textboden nicht hielt, und der Drahtwert als Wort („bestaetigt“). Der offene Verdacht braucht
 * eine Entscheidung (`achtung`), der bestätigte ist erledigt (`normal`), der verworfene neutral.
 */
export const abgleichStatus: Record<AbgleichStatus, StatusDarstellung> = {
  verdacht: { rolle: 'achtung', label: 'Verdacht' },
  bestaetigt: { rolle: 'normal', label: 'bestätigt' },
  verworfen: { rolle: 'neutral', label: 'verworfen' },
};

/**
 * Status einer Offline-Karte auf dem Server (LFH-1022, vorher antd-Presets in
 * `karten/OfflineKartenVerwaltung.tsx`). Ein laufender Download trägt `bedien` wie jede aktive
 * Beziehung ({@link materialStatus}); `registriert` wartet auf nichts Eigenes und ist neutral.
 */
export const offlineKarteStatus: Record<OfflineKarteStatus, StatusDarstellung> = {
  registriert: { rolle: 'neutral', label: 'registriert' },
  laedt: { rolle: 'bedien', label: 'lädt' },
  bereit: { rolle: 'normal', label: 'bereit' },
  fehler: { rolle: 'alarm', label: 'Fehler' },
};

/**
 * Phase eines Kartenbaus im zentralen karten-service (LFH-1022). Laufende Phasen `bedien` wie
 * {@link offlineKarteStatus}, die Warteschlange neutral.
 */
export const kartenBauStatus: Record<BauStatus, StatusDarstellung> = {
  queued: { rolle: 'neutral', label: 'wartet' },
  building: { rolle: 'bedien', label: 'baut' },
  uploading: { rolle: 'bedien', label: 'lädt hoch' },
  publishing: { rolle: 'bedien', label: 'veröffentlicht' },
  done: { rolle: 'normal', label: 'fertig' },
  failed: { rolle: 'alarm', label: 'Fehler' },
};

/**
 * Die drei Rollen, die eine Kennzahl **stufen** können, als VERENGUNG von {@link Statusrolle}.
 * `Extract<>` statt einer zweiten Literalliste, damit eine Umbenennung im Vertrag die
 * Konsumenten im Typcheck bricht. Drei, weil {@link dringlichkeit} je Stufe ein Formzeichen
 * trägt und es kein viertes gibt.
 */
type Dringlichkeit = Extract<Statusrolle, 'alarm' | 'achtung' | 'normal'>;

/**
 * Der ZWEITE KANAL des Dringlichkeitsmarkers (LFH-395, WCAG 1.4.1).
 *
 * Die einzige Karte, deren Schlüssel eine {@link Statusrolle} statt eines Domänen-Enums ist:
 * sie beschriftet die Stufe selbst. `label` benennt die STUFE, nicht ihren Anlass, weil dieselbe
 * Stufe an Auftrags- und Meldungszeile aus verschiedenen Anlässen entsteht.
 */
export const dringlichkeit: Record<Dringlichkeit, StatusDarstellung> = {
  alarm: { rolle: 'alarm', label: 'dringend', form: 'dreieck' },
  achtung: { rolle: 'achtung', label: 'erhöht', form: 'balken' },
  normal: { rolle: 'normal', label: 'normal', form: 'kreis' },
};

/**
 * Übersetzt eine Rolle in den Farbwert des aktiven Modus.
 *
 * Vier Rollen liegen als antd-Token vor (`antdToken()` leitet sie ab); `neutral` ist der
 * gedämpfte Grauwert aus antds Textskala. `marke` kennt antd nicht und darf NICHT auf
 * `colorError` ausweichen, sonst trüge `alarm` Gefahr UND Ortssignatur; der Wert kommt direkt aus
 * den Rollen.
 *
 * Den Modus erkennt {@link istDunklerModus} über die Helligkeit von `colorBgBase`, nicht über
 * einen Vergleich mit Rollenwerten: der `darkAlgorithm` rechnet Seed-Tokens um. Ein fremdes
 * Theme (z. B. blanker `ConfigProvider` im Test) landet im Hellmodus, statt zu werfen.
 */
export function rollenFarbe(rolle: Statusrolle, token: GlobalToken): string {
  switch (rolle) {
    case 'alarm':
      return token.colorError;
    case 'achtung':
      return token.colorWarning;
    case 'normal':
      return token.colorSuccess;
    case 'bedien':
      return token.colorPrimary;
    case 'neutral':
      return token.colorTextTertiary;
    case 'marke':
      return (istDunklerModus(token) ? farbenDunkel : farbenHell).marke;
  }
}

/** antd hat keinen Modus-Token; die Helligkeit der Basisfläche ist das einzige Signal,
 *  das ohne zweiten Provider auskommt und den Algorithmus-Umbau der Seeds übersteht. */
function istDunklerModus(token: GlobalToken): boolean {
  const kurz = token.colorBgBase.trim().replace('#', '');
  const hex = kurz.length === 3 ? [...kurz].map((z) => z + z).join('') : kurz;
  if (hex.length < 6) return false;
  const wert = Number.parseInt(hex.slice(0, 6), 16);
  if (Number.isNaN(wert)) return false;
  // Relative Helligkeit nach ITU-R BT.709 — dieselbe Gewichtung, die WCAG 1.4.3 nutzt.
  const helligkeit =
    0.2126 * ((wert >> 16) & 255) + 0.7152 * ((wert >> 8) & 255) + 0.0722 * (wert & 255);
  return helligkeit < 128;
}

/** Eine Flächen-Füllungsrolle. Bewusst enger als `keyof Farbrollen`: `markeGlut` ist
 *  ein Schatten, keine Fläche, und `text` schon gar nicht. */
type Fuellungsrolle =
  | 'achtungFuellung'
  | 'achtungFuellungStark'
  | 'alarmFuellung'
  | 'alarmFuellungStark'
  | 'normalFuellung';

/**
 * Die dritte Darstellungssorte: eine FLÄCHE, kein Etikett. Eigener Typ, weil eine Füllung keine
 * {@link Statusrolle} ist und `rollenFarbe` sie nicht auflösen kann.
 */
interface Flaechendarstellung {
  /** `null` = keine Fläche. Kein `'transparent'` als Rollenname — das ist ein Wert. */
  fuellung: Fuellungsrolle | null;
  /** Pflicht, zweiter Kanal (WCAG 1.4.1). */
  label: string;
  /** Ein Zeichen für die Zelle, in der der volle Text nicht steht. Zweiter Kanal dort. */
  kuerzel: string;
}

/**
 * Warnstufe als **Fläche der Gefahrenmatrix**. Fünf Stufen über die INTENSITÄT derselben Rolle
 * plus {@link Flaechendarstellung.kuerzel}, ohne sechste Farbe.
 *
 * `keine` ist leer und NICHT `alarm` wie auf der Karte: hier heißt die Stufe ausdrücklich „für
 * dieses Schutzobjekt besteht keine Gefahr“, und eine Matrix voller roter Zellen zeigte nichts an.
 */
export const warnstufeFlaeche: Record<Warnstufe, Flaechendarstellung> = {
  keine: { fuellung: null, label: 'keine', kuerzel: '–' },
  niedrig: { fuellung: 'achtungFuellung', label: 'niedrig', kuerzel: 'N' },
  mittel: { fuellung: 'achtungFuellungStark', label: 'mittel', kuerzel: 'M' },
  hoch: { fuellung: 'alarmFuellung', label: 'hoch', kuerzel: 'H' },
  akut: { fuellung: 'alarmFuellungStark', label: 'akut', kuerzel: 'A' },
};

/**
 * Fläche → Farbwert des aktiven Modus. Wie der `marke`-Zweig in {@link rollenFarbe}: für
 * Füllungsrollen gibt es keinen antd-Token, der Modus kommt über {@link istDunklerModus}.
 */
export function flaechenFarbe(w: Warnstufe, token: GlobalToken): string {
  const rolle = warnstufeFlaeche[w].fuellung;
  if (rolle === null) return 'transparent';
  return (istDunklerModus(token) ? farbenDunkel : farbenHell)[rolle];
}

/**
 * ETB-Typfarbe des aktiven Modus: Kante (2 px) und Typwort. Nur Farbe; der Wortlaut kommt aus
 * {@link etbTyp}. Modus wie bei {@link flaechenFarbe}. Exhaustiv über `EtbTyp`.
 */
const ETB_TYP_TON: Record<EtbTyp, EtbTypTon> = {
  meldung: 'meldung',
  anordnung: 'anordnung',
  entscheidung: 'entscheidung',
  lage: 'lage',
  berichtigung: 'berichtigung',
  system: 'system',
};

export function etbTypFarbe(typ: EtbTyp, token: GlobalToken): EtbTypFarbe {
  return (istDunklerModus(token) ? etbTypFarbenDunkel : etbTypFarbenHell)[ETB_TYP_TON[typ]];
}

/**
 * Balkenfarbe einer Warnstufe (Gefahrenmatrix) im aktiven Modus; `keine` hat keinen Balken.
 * Die Zellfläche bleibt {@link flaechenFarbe}.
 */
const WARNSTUFE_BALKEN: Record<Warnstufe, WarnstufeBalken | null> = {
  keine: null,
  niedrig: 'niedrig',
  mittel: 'mittel',
  hoch: 'hoch',
  akut: 'akut',
};

export function warnstufeBalkenFarbe(w: Warnstufe, token: GlobalToken): string | null {
  const stufe = WARNSTUFE_BALKEN[w];
  if (stufe === null) return null;
  return (istDunklerModus(token) ? warnstufeFarbenDunkel : warnstufeFarbenHell)[stufe];
}

/**
 * Ebenenfarbe einer Fachebene im aktiven Modus (LFH-593): Kartenpunkt, Panel-Quadrat,
 * Inspector-Akzent. Nur Farbe; der zweite Kanal ist der Ebenenname. Modus wie bei
 * {@link flaechenFarbe}. Exhaustiv über `FachebeneQuelle`.
 */
const FACHEBENE_TON: Record<FachebeneQuelle, FachebeneTon> = {
  nina: 'nina',
  dwd: 'dwd',
  pegelonline: 'pegelonline',
  hochwasser: 'hochwasser',
  luftqualitaet: 'luftqualitaet',
  odl: 'odl',
  autobahn: 'autobahn',
  autobahn_parken: 'autobahn_parken',
  kritis: 'kritis',
  energie: 'energie',
  copernicus: 'copernicus',
  // Die Satellitenbilder zeichnen keinen Ebenenpunkt; Panel und Akzent teilen den Ton der
  // Vektorebene derselben Quelle (LLH-2021), kein neuer Farbton.
  copernicus_bilder: 'copernicus',
  drohne: 'drohne',
};

export function fachebeneFarbe(quelle: FachebeneQuelle, token: GlobalToken): string {
  return (istDunklerModus(token) ? fachebeneFarbenDunkel : fachebeneFarbenHell)[
    FACHEBENE_TON[quelle]
  ];
}

/**
 * Ebenenfarbe einer Fremdebene (LLH-2099) aus ihrem Palettenschlüssel (`color` am Draht) im
 * aktiven Modus. Ein unbekannter Schlüssel (älterer oder neuerer Server) fällt auf den ersten Ton,
 * statt die Ebene ohne Farbe zu zeichnen.
 */
export function fremdebeneFarbe(schluessel: string, token: GlobalToken): string {
  const palette = istDunklerModus(token) ? FREMDEBENEN_PALETTE.dunkel : FREMDEBENEN_PALETTE.hell;
  return palette[schluessel as keyof typeof palette] ?? palette['fremd-1'];
}

/**
 * Füllung und Kante einer Phase im Vorgangs-Wasserfall (LLH-2360) im aktiven Modus. Nur Farbe;
 * das Wort steht in Legende und Ablesung.
 */
export function vorgangsPhaseFarbe(
  stufe: VorgangsPhaseStufe,
  token: GlobalToken,
): VorgangsPhaseFarbe {
  return (istDunklerModus(token) ? vorgangsPhaseFarbenDunkel : vorgangsPhaseFarbenHell)[stufe];
}

/**
 * Säulenfarbe eines Anlass-Tons im Paneel „Verlauf“ (LLH-1574) im aktiven Modus. Nur Farbe; der
 * zweite Kanal ist das Wort in Legende und Ablesung.
 */
export function anlassVerlaufFarbe(ton: AnlassVerlaufTon, token: GlobalToken): string {
  return (istDunklerModus(token) ? anlassVerlaufFarbenDunkel : anlassVerlaufFarbenHell)[ton];
}

/**
 * Säulenfarbe eines Bilanz-Tons (LLH-2361, Entwurf `docs/design/2026-12-10-bilanz-wasserfall/`):
 * Zugang im Grau „übrige“, Abgänge gedämpft in der Rahmenfarbe (kein Rot: ein Abgang ist kein
 * Fehler), der Bestand und seine Teile in der geprüften Blau-Reihe der Vorgangsphasen, der erste
 * Teil am kräftigsten. Nur Farbe; Wort und Zahl stehen an jeder Säule.
 */
export function bilanzFarbe(ton: BilanzTon, token: GlobalToken): string {
  if (ton === 'zugang') return anlassVerlaufFarbe('uebrige', token);
  if (ton === 'abgang') return token.colorBorder;
  const stufe: Record<Exclude<BilanzTon, 'zugang' | 'abgang'>, VorgangsPhaseStufe> = {
    bestand: 4,
    teil0: 4,
    teil1: 3,
    teil2: 2,
    teil3: 1,
  };
  return vorgangsPhaseFarbe(stufe[ton], token).fuellung;
}
