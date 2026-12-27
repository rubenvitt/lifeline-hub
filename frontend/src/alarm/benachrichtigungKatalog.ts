import { anbindungenPfad, archivaktePfad } from '../admin/adminPfade';
import { EINSATZ_ROLLE } from '../einsatz/rollenVokabular';
import type {
  BenachrichtigungArt,
  BenachrichtigungBezugTyp,
  BenachrichtigungEreignis,
  BenachrichtigungStufe,
} from '../api/types';
import {
  abloesungPfad,
  kraefteuebersichtPfad,
  auftraegePfad,
  befehlDetailPfad,
  einheitDetailPfad,
  einsaetzePfad,
  einsatzdatenPfad,
  einsatzEinstellungenPfad,
  einsatzModulPfad,
  einsatzPfad,
  einheitenPfad,
  erinnerungenPfad,
  fahrzeugePfad,
  lageberichtDetailPfad,
  lageberichtePfad,
  lagebesprechungPfad,
  lagekartePfad,
  lagemeldungenPfad,
  meldungenPfad,
  nachforderungenPfad,
  personDetailPfad,
  personenPfad,
  wetterPegelPfad,
} from '../routing/deeplinks';

/**
 * Katalog der Benachrichtigungsarten im Client (design.md D4). Die Stufe spiegelt
 * `BenachrichtigungArt::stufe` (Server); der Record über den generierten Typ macht eine neue
 * Art zum Typfehler.
 *
 * - `name`: kurzer Name für die Einstellungsseite und die Zählzeilen des Sammeltoasts.
 * - `org`: Org-Art (Org-Kanal), gezeigt auch außerhalb eines Einsatzes.
 * - `einstellbar`: steht auf der Einstellungsseite; ein Schalter nur bei Hinweis-Arten, Alarme
 *   stehen dort als nicht abschaltbar. `unwetter` erkennt der Browser selbst
 *   (`wetter/useUnwetterHinweis.ts`); seit LLH-1425 ein Alarm (Warnstufe rot).
 *
 * Titel, Detailzeile und Sprungziel einer einzelnen Benachrichtigung bildet der Server
 * (`crates/lifeline-fachmodule/src/benachrichtigung/text.rs`); hier steht nur, was der Client ohne Text braucht.
 */
export const BENACHRICHTIGUNG_ARTEN: Record<
  BenachrichtigungArt,
  { name: string; stufe: BenachrichtigungStufe; org: boolean; einstellbar: boolean }
> = {
  sofortmeldung: { name: 'Sofortmeldung', stufe: 'alarm', org: false, einstellbar: true },
  sofortmeldung_eskaliert: {
    name: 'Sofortmeldung unbestätigt',
    stufe: 'alarm',
    org: false,
    einstellbar: true,
  },
  auftrag_ueberfaellig: {
    name: 'Auftrag überfällig',
    stufe: 'alarm',
    org: false,
    einstellbar: true,
  },
  abloesung_faellig: { name: 'Ablösung fällig', stufe: 'alarm', org: false, einstellbar: true },
  erinnerung_faellig: {
    name: 'Erinnerung fällig',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  abloesung_vorwarnung: {
    name: 'Ablösung steht an',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  abloesung_planung: {
    name: 'Keine ablösende Einheit geplant',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  abloesung_abloeser: {
    name: 'Ablösende Einheit',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Ein Wechsel an einer UHS oder in der Pause ist laut Plan fällig (LLH-2277).
  plan_wechsel_faellig: { name: 'Wechsel fällig', stufe: 'hinweis', org: false, einstellbar: true },
  auftrag_erteilt: { name: 'Neuer Auftrag', stufe: 'hinweis', org: false, einstellbar: true },
  auftrag_quittiert: {
    name: 'Auftrag quittiert',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  auftrag_erledigt: { name: 'Auftrag erledigt', stufe: 'hinweis', org: false, einstellbar: true },
  auftrag_abgelehnt: {
    name: 'Auftrag abgelehnt',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  befehl: { name: 'Neuer Befehl', stufe: 'hinweis', org: false, einstellbar: true },
  lagebericht: { name: 'Neuer Lagebericht', stufe: 'hinweis', org: false, einstellbar: true },
  // Eine Art für den Eingang einer Meldung und die Übernahme in die Lage (LLH-1062, Bezug
  // `lage_uebernahme`): ein Schalter für beides.
  meldung: {
    name: 'Neue Meldung und Lagemeldung',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Die letzte Rückmeldung einer Einheit ist älter als die Rückmeldefrist (LLH-1425).
  rueckmeldung_ueberfaellig: {
    name: 'Rückmeldung überfällig',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Die Dienststrecke einer Einheit ist länger als der Höchstdienst (LLH-2277).
  dienst_zu_lang: { name: 'Dienst zu lang', stufe: 'hinweis', org: false, einstellbar: true },
  lagebesprechung_vorher: {
    name: 'Lagebesprechung in 10 Minuten',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  lagebesprechung_faellig: {
    name: 'Lagebesprechung fällig',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  nachforderung_status: {
    name: 'Status einer Nachforderung',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Das erwartete Eintreffen ist verstrichen (LLH-2277).
  nachforderung_ueberfaellig: {
    name: 'Nachforderung überfällig',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  gefahr: { name: 'Neue Gefahr', stufe: 'hinweis', org: false, einstellbar: true },
  // Die Warnstufe eines Gebiets steigt auf „akut“ (LLH-2330).
  gefahr_verschaerft: {
    name: 'Gefahr verschärft',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  sichtung_eins: { name: 'Sichtung I', stufe: 'hinweis', org: false, einstellbar: true },
  // Eine Person ist als vermisst erfasst oder auf vermisst gesetzt (LLH-1425).
  vermisstenmeldung: { name: 'Vermisstenmeldung', stufe: 'alarm', org: false, einstellbar: true },
  wieder_verfuegbar: {
    name: 'Wieder verfügbar',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  chat_erwaehnung: { name: 'Erwähnung im Chat', stufe: 'hinweis', org: false, einstellbar: true },
  // Die Dateien des Einsatzes überschreiten die Hinweisgrenze (LLH-2188); Uploads gehen weiter.
  speicher_kontingent: {
    name: 'Viel Speicher belegt',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Eine Gerätekopplung läuft in 60 Minuten ab (LLH-2277); an die Einsatzleitung.
  kopplung_laeuft_ab: {
    name: 'Kopplung läuft ab',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  einsatz_aufnahme: {
    name: 'Aufnahme in einen Einsatz',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  einsatz_neu: { name: 'Neuer Einsatz', stufe: 'hinweis', org: true, einstellbar: true },
  // Warnstufe rot und darüber (LLH-1425, Katalog LLH-1142 E1).
  unwetter: { name: 'Unwetterwarnung', stufe: 'alarm', org: false, einstellbar: true },
  // Führung je Einsatz (LLH-1491): an die Einsatzleitung. Ungültig ist ein Alarm, eine gültige
  // Übernahme wartet auf die Entscheidung im Hinweisband.
  fuehrung_ungueltig: {
    name: 'Ungültige Übernahme der Führung',
    stufe: 'alarm',
    org: false,
    einstellbar: true,
  },
  fuehrung_uebernommen: {
    name: 'Führung übernommen',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Die Gegenstelle einer Direktkopplung bittet um die Führung (LLH-1678).
  fuehrung_angefragt: {
    name: 'Führung angefragt',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Störung einer Anbindung (LLH-2026): an die Admins der Org, ohne Einsatz.
  adapter_eingriff: {
    name: 'Anbindung braucht Eingriff',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  adapter_gestoert: { name: 'Anbindung gestört', stufe: 'hinweis', org: true, einstellbar: true },
  adapter_wieder_ok: {
    name: 'Anbindung läuft wieder',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  // Ein Einsatz wurde ohne Aufbewahrungsfrist abgeschlossen (LLH-2277): an die Admins der Org.
  aufbewahrung_ohne_frist: {
    name: 'Einsatz ohne Aufbewahrungsfrist',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  // Notweg (LLH-2283): eine weitere Einsatzleitung wurde bestimmt; an die bisherige, ohne Grund.
  einsatzleitung_notweg: {
    name: `Weitere ${EINSATZ_ROLLE.einsatzleitung.name} im Notweg`,
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  // Ein Spiegel bleibt nach der Nachbereitung, bis seine Bruchstelle geklärt ist (LLH-2486); an
  // die Einsatzleitung, einmal je Einsatz.
  bruchstelle_offen: {
    name: 'Änderungen nicht übernommen',
    stufe: 'hinweis',
    org: false,
    einstellbar: true,
  },
  // Ein Einsatzvorschlag aus einer Alarmmeldung (LLH-1192): an alle, die Einsätze anlegen dürfen,
  // ohne Einsatz. Probealarme melden sich nicht.
  einsatzvorschlag: {
    name: 'Neuer Einsatzvorschlag',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
  // Ein Einsatz ist archiviert und zur Löschung vorgemerkt (LLH-2635): an die Admins der Org,
  // bis jemand das Archiv herunterlädt, den Einsatz wiederherstellt oder die Karenz abläuft.
  einsatz_archiviert: {
    name: 'Einsatz archiviert',
    stufe: 'hinweis',
    org: true,
    einstellbar: true,
  },
};

/** Arten, die nur System-Admins erreichen (LLH-2026, LLH-2277): nur sie schalten sie. */
export const NUR_ADMIN_ARTEN: readonly BenachrichtigungArt[] = [
  'adapter_eingriff',
  'adapter_gestoert',
  'adapter_wieder_ok',
  'aufbewahrung_ohne_frist',
  'einsatz_archiviert',
];

/** Die Störungen einer Anbindung (LLH-2026): nur für Admins, ohne Einsatz. */
export const ADAPTER_ARTEN: readonly BenachrichtigungArt[] = [
  'adapter_eingriff',
  'adapter_gestoert',
  'adapter_wieder_ok',
];

export function istAdapterArt(art: BenachrichtigungArt): boolean {
  return ADAPTER_ARTEN.includes(art);
}

/** Alle Arten in Katalogreihenfolge. */
export const ALLE_ARTEN = Object.keys(BENACHRICHTIGUNG_ARTEN) as BenachrichtigungArt[];

export function istOrgArt(art: BenachrichtigungArt): boolean {
  return BENACHRICHTIGUNG_ARTEN[art]?.org ?? false;
}

/**
 * Ziel eines Sammel-Sprungs im Eingangsband: das Modul des Bezugs ({@link zielVon}) oder eine
 * engere Sicht darin ({@link sammelZielVon}, LLH-2462): `aufmerksamkeit` (Meldebild, Sicht
 * „Aufmerksamkeit“), `erinnerungen-faellig`, `nachforderungen-ueberfaellig` (`?nur=`, ADR-0161)
 * und `schichtplan` (Ablösung, Ansicht „Plan“).
 */
export type AlarmZiel =
  | 'meldungen'
  | 'lagemeldungen'
  | 'auftraege'
  | 'erinnerungen'
  | 'erinnerungen-faellig'
  | 'abloesung'
  | 'schichtplan'
  | 'aufmerksamkeit'
  | 'wetter-pegel'
  | 'befehle'
  | 'lageberichte'
  | 'lagebesprechung'
  | 'nachforderungen'
  | 'nachforderungen-ueberfaellig'
  | 'lagekarte'
  | 'personen'
  | 'einheiten'
  | 'fahrzeuge'
  | 'chat'
  | 'geraete'
  | 'einsatz'
  | 'einsaetze'
  | 'anbindungen';

/**
 * Knopftext je Ziel. Eine engere Sicht trägt den Text ihres Moduls (Entscheidung 05.12.2026):
 * dass sie eingegrenzt ist, sagt das Filterband der Zielseite. Nur das Meldebild nennt sich
 * selbst, weil es ein anderes Modul ist als das des Bezugs (Einheiten).
 */
export const ZIEL_SPRUENGE: readonly { ziel: AlarmZiel; text: string }[] = [
  { ziel: 'meldungen', text: 'Zu Meldungen' },
  { ziel: 'lagemeldungen', text: 'Zu Lagemeldungen' },
  { ziel: 'auftraege', text: 'Zu Aufträgen' },
  { ziel: 'erinnerungen', text: 'Zu Erinnerungen' },
  { ziel: 'erinnerungen-faellig', text: 'Zu Erinnerungen' },
  { ziel: 'abloesung', text: 'Zu Ablösungen' },
  { ziel: 'schichtplan', text: 'Zu Ablösungen' },
  { ziel: 'aufmerksamkeit', text: 'Zum Meldebild' },
  { ziel: 'wetter-pegel', text: 'Zu Wetter & Pegel' },
  { ziel: 'befehle', text: 'Zu Befehlen' },
  { ziel: 'lageberichte', text: 'Zu Lageberichten' },
  { ziel: 'lagebesprechung', text: 'Zur Lagebesprechung' },
  { ziel: 'nachforderungen', text: 'Zu Nachforderungen' },
  { ziel: 'nachforderungen-ueberfaellig', text: 'Zu Nachforderungen' },
  { ziel: 'lagekarte', text: 'Zur Lagekarte' },
  { ziel: 'personen', text: 'Zu Personen' },
  { ziel: 'einheiten', text: 'Zu Einheiten' },
  { ziel: 'fahrzeuge', text: 'Zu Fahrzeugen' },
  { ziel: 'chat', text: 'Zum Chat' },
  { ziel: 'geraete', text: 'Zu Geräten' },
  { ziel: 'einsatz', text: 'Zum Einsatz' },
  { ziel: 'einsaetze', text: 'Zu Einsätzen' },
  { ziel: 'anbindungen', text: 'Zu Anbindungen' },
];

/**
 * Pfad eines Sammel-Sprungs; `einsatzId` `null` (Org-Layout) führt in die Einsatzliste. Die
 * Anbindungen liegen außerhalb jedes Einsatzes (LLH-2026).
 */
export function zielPfad(ziel: AlarmZiel, einsatzId: number | null): string {
  if (ziel === 'anbindungen') return anbindungenPfad();
  if (einsatzId == null) return einsaetzePfad();
  switch (ziel) {
    case 'meldungen':
      return meldungenPfad(einsatzId);
    case 'lagemeldungen':
      return einsatzModulPfad(einsatzId, 'lagemeldungen');
    case 'auftraege':
      return auftraegePfad(einsatzId);
    case 'erinnerungen':
      return erinnerungenPfad(einsatzId);
    case 'erinnerungen-faellig':
      return erinnerungenPfad(einsatzId, { nur: 'faellig' });
    case 'abloesung':
      return abloesungPfad(einsatzId);
    case 'schichtplan':
      return abloesungPfad(einsatzId, { ansicht: 'plan' });
    case 'aufmerksamkeit':
      return kraefteuebersichtPfad(einsatzId, { hinweise: true });
    case 'wetter-pegel':
      return wetterPegelPfad(einsatzId);
    case 'befehle':
      return auftraegePfad(einsatzId, { reiter: 'befehle' });
    case 'lageberichte':
      return lageberichtePfad(einsatzId);
    case 'lagebesprechung':
      return lagebesprechungPfad(einsatzId);
    case 'nachforderungen':
      return nachforderungenPfad(einsatzId);
    case 'nachforderungen-ueberfaellig':
      return nachforderungenPfad(einsatzId, { nur: 'ueberfaellig' });
    case 'lagekarte':
      return lagekartePfad(einsatzId);
    case 'personen':
      return personenPfad(einsatzId);
    case 'einheiten':
      return einheitenPfad(einsatzId);
    case 'fahrzeuge':
      return fahrzeugePfad(einsatzId);
    case 'chat':
      return einsatzModulPfad(einsatzId, 'chat');
    case 'geraete':
      return einsatzEinstellungenPfad(einsatzId, 'geraete');
    case 'einsatz':
      return einsatzPfad(einsatzId);
    case 'einsaetze':
      return einsaetzePfad();
  }
}

const BEZUG_ZIEL: Record<BenachrichtigungBezugTyp, AlarmZiel> = {
  einsatz: 'einsatz',
  meldung: 'meldungen',
  // Die Übernahme in die Lage (LLH-1062): Bezug ist die Meldung, das Ziel die Lage-Sicht.
  lage_uebernahme: 'lagemeldungen',
  auftrag: 'auftraege',
  auftrag_empfaenger: 'auftraege',
  befehl: 'befehle',
  lagebericht: 'lageberichte',
  erinnerung: 'erinnerungen',
  abloesung: 'abloesung',
  // Hinweise zur ablösenden Einheit (LLH-1131): Bezug ist die Schicht.
  abloeser_alarmiert: 'abloesung',
  abloeser_eingetroffen: 'abloesung',
  abloeser_br_eingetroffen: 'abloesung',
  abloeser_abgerufen: 'abloesung',
  abloeser_entfallen: 'abloesung',
  // Gestrichene Alarmierung bzw. gestrichenes Eintreffen in der Kräfte-Zeitachse (LLH-1425).
  abloeser_alarmierung_gestrichen: 'abloesung',
  abloeser_eintreffen_gestrichen: 'abloesung',
  // Gestrichene Entlassung holt die entfallene Planung zurück (LLH-1510).
  abloeser_wiederhergestellt: 'abloesung',
  // Gebündelter Hinweis je Wechselzeitpunkt des Schichtplans (LLH-1555 Welle 3).
  schichtplan_wechsel: 'abloesung',
  lagebesprechung: 'lagebesprechung',
  nachforderung: 'nachforderungen',
  nachforderung_angefordert: 'nachforderungen',
  nachforderung_zugesagt: 'nachforderungen',
  nachforderung_unterwegs: 'nachforderungen',
  nachforderung_eingetroffen: 'nachforderungen',
  nachforderung_abgelehnt: 'nachforderungen',
  gefahrengebiet: 'lagekarte',
  person: 'personen',
  einheit: 'einheiten',
  fahrzeug: 'fahrzeuge',
  chat_nachricht: 'chat',
  // Ablauf einer Gerätekopplung (LLH-2277): die Geräteliste mit „Verlängern …“.
  geraet_kopplung: 'geraete',
  adapter: 'anbindungen',
  einsatzvorschlag: 'einsaetze',
};

/**
 * Sprung einer Benachrichtigung, deren Text nicht zu holen war (`alarm/useBenachrichtigungen.ts`).
 * Er folgt dem Server-Pfad (`benachrichtigung::text::pfad`, LLH-2429, ADR-0157), soweit Art,
 * Bezug und Kennung des Ereignisses reichen: je Bezug derselbe Builder, eine Org-Art in ihren
 * Einsatz.
 *
 * Drei Abweichungen bleiben, weil dem Ereignis die Kennung fehlt: die Empfängerzeile eines
 * Auftrags (Auftrag unbekannt, die Liste), die Chat-Nachricht (Kanal unbekannt, der Chat) und
 * „Dienst zu lang“ (Schicht unbekannt, der Arbeitsplatz der Einheit). Ausgeblendete Module prüft
 * nur der Server; hier fängt die Modul-Sperre des Rahmens.
 */
export function ersatzPfad(
  e: Pick<BenachrichtigungEreignis, 'art' | 'bezug_typ' | 'bezug_id' | 'einsatz_id'>,
): string {
  if (istAdapterArt(e.art) || e.bezug_typ === 'adapter') return anbindungenPfad();
  if (e.bezug_typ === 'einsatzvorschlag') return einsaetzePfad({ vorschlag: e.bezug_id });
  if (e.einsatz_id == null) return einsaetzePfad();
  const einsatz = e.einsatz_id;
  const id = e.bezug_id;
  // Die Frist trägt der Einsatz selbst ein (LLH-2277), wie der Server-Pfad.
  if (e.art === 'aufbewahrung_ohne_frist') {
    return einsatzEinstellungenPfad(einsatz, 'aufbewahrung');
  }
  // Die Archivakte zeigt Karenz, Prüfen und Wiederherstellen (LLH-2635), wie der Server-Pfad.
  if (e.art === 'einsatz_archiviert') return archivaktePfad(einsatz);
  // Die Sektion „Speicher“ zeigt die Belegung und wohin man zum Aufräumen geht (LLH-2459).
  if (e.art === 'speicher_kontingent') return einsatzEinstellungenPfad(einsatz, 'speicher');
  if (istOrgArt(e.art)) return einsatzPfad(einsatz);
  // Das Hinweisband klappt „Nicht übernommen“ auf (LLH-2486), wie der Server-Pfad.
  if (e.art === 'bruchstelle_offen') return einsatzdatenPfad(einsatz, { nichtUebernommen: true });
  // Anfrage und ungültige Übernahme klärt das Paneel „Führung“ der Einsatzdaten.
  if (e.art === 'fuehrung_angefragt' || e.art === 'fuehrung_ungueltig') {
    return einsatzdatenPfad(einsatz, { paneel: 'fuehrung' });
  }
  // Ein Hinweis trägt seinen Ausweg (LLH-2274): wie der Server-Pfad der Arbeitsplatz der Einheit
  // (LLH-2559); dort stehen „Rückmeldung erfassen“ und die Dienstdauer.
  if (
    (e.art === 'rueckmeldung_ueberfaellig' || e.art === 'dienst_zu_lang') &&
    e.bezug_typ === 'einheit'
  ) {
    return einheitDetailPfad(einsatz, id);
  }
  switch (e.bezug_typ) {
    case 'meldung':
      return meldungenPfad(einsatz, { meldung: id });
    case 'lage_uebernahme':
      return lagemeldungenPfad(einsatz, { meldung: id });
    case 'auftrag':
      return auftraegePfad(einsatz, { auftrag: id });
    case 'befehl':
      return befehlDetailPfad(einsatz, id);
    case 'lagebericht':
      return lageberichtDetailPfad(einsatz, id);
    case 'erinnerung':
      return erinnerungenPfad(einsatz, { erinnerung: id });
    case 'schichtplan_wechsel':
      return abloesungPfad(einsatz, { ansicht: 'plan', wechsel: id });
    case 'nachforderung':
    case 'nachforderung_angefordert':
    case 'nachforderung_zugesagt':
    case 'nachforderung_unterwegs':
    case 'nachforderung_eingetroffen':
    case 'nachforderung_abgelehnt':
      return nachforderungenPfad(einsatz, { nachforderung: id });
    case 'gefahrengebiet':
      return lagekartePfad(einsatz, { gefahrengebiet: id });
    case 'person':
      return personDetailPfad(einsatz, id);
    case 'einheit':
      return einheitDetailPfad(einsatz, id);
    case 'fahrzeug':
      return fahrzeugePfad(einsatz, { fahrzeug: id });
    case 'geraet_kopplung':
      return einsatzEinstellungenPfad(einsatz, 'geraete', { kopplung: id });
    default: {
      // Der Bezug jeder Benachrichtigung der Ablösung ist die Schicht (LLH-1131 Teil II).
      const ziel = zielVon(e);
      if (ziel === 'abloesung') return abloesungPfad(einsatz, { schicht: id });
      return zielPfad(ziel, einsatz);
    }
  }
}

/** Sammel-Ziel einer Benachrichtigung: das Modul ihres Bezugs, Org-Arten die Einsatzliste. */
export function zielVon(e: Pick<BenachrichtigungEreignis, 'art' | 'bezug_typ'>): AlarmZiel {
  if (istAdapterArt(e.art)) return 'anbindungen';
  if (istOrgArt(e.art)) return 'einsaetze';
  return BEZUG_ZIEL[e.bezug_typ] ?? 'einsatz';
}

/**
 * Sammel-Ziel einer Benachrichtigung (LLH-2462): die engste Sicht, die genau die Betroffenen
 * ihrer Art zeigt und deren Einträge die Handlung tragen; ohne solche Sicht {@link zielVon}.
 * Die Sichten sind dieselben wie die der Alarmzeile (`lage/alarmZiel.ts`, ADR-0161), damit
 * beide Wege an dieselbe Stelle führen. Das Eingangsband nimmt die engere Sicht nur, wenn alle
 * anstehenden Eingänge sie teilen, und weicht auf `zielVon` aus, wenn ihr Modul gesperrt ist
 * ({@link SAMMEL_ZIEL_MODUL}).
 *
 * „Dienst zu lang“ steht in der Sicht „Aufmerksamkeit“ als Hinweis der Einheit (LLH-2501), aus
 * derselben Einstufung wie die Alarmzeile (`buildEinstufungen`).
 */
export function sammelZielVon(e: Pick<BenachrichtigungEreignis, 'art' | 'bezug_typ'>): AlarmZiel {
  if (
    (e.art === 'rueckmeldung_ueberfaellig' || e.art === 'dienst_zu_lang') &&
    e.bezug_typ === 'einheit'
  ) {
    return 'aufmerksamkeit';
  }
  if (e.art === 'nachforderung_ueberfaellig') return 'nachforderungen-ueberfaellig';
  if (e.art === 'erinnerung_faellig') return 'erinnerungen-faellig';
  // Jeder Wechsel laut Plan steht in der Wechsel-Leiste der Ansicht „Plan“ (LLH-1555 Welle 3).
  if (e.bezug_typ === 'schichtplan_wechsel') return 'schichtplan';
  return zielVon(e);
}

/**
 * Modul einer engeren Sicht, die das Modul des Bezugs verlässt: Ist es gesperrt
 * (`istSprungGesperrt`), springt das Band auf das Modul des Bezugs. Die übrigen Sichten liegen
 * im Modul ihres Bezugs, das der Empfänger lesen darf (`aufloesung::empfaenger`).
 */
export const SAMMEL_ZIEL_MODUL: Partial<Record<AlarmZiel, string>> = {
  aufmerksamkeit: 'kraefteuebersicht',
};

/**
 * Schlüssel einer Benachrichtigung in der Alarmzone: ihre Kennung. Dieselbe Benachrichtigung
 * erscheint so nie zweimal (Replay, Nachreichen); zwei Benachrichtigungen zum selben Bezug sind
 * zwei Einträge.
 */
export function toastSchluessel(e: Pick<BenachrichtigungEreignis, 'benachrichtigung_id'>): string {
  return `b-${e.benachrichtigung_id}`;
}
