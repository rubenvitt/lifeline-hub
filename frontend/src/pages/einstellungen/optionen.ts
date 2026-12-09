import type {
  BenoetigteRolle,
  EinheitenSystem,
  Koordinatenformat,
  PzcList,
  PzcLists,
  Zeitdarstellung,
} from '../../api/types';
import { rollenOptionen } from '../../einsatz/rollenOption';
import { MODUL_STUFE } from '../../einsatz/rollenVokabular';

/**
 * Auswahllisten der Einstellungsseiten. Der Platzhalter der Selects bleibt an der Aufrufstelle und
 * nennt den System-Wert mit „(Vorgabe)“ (`components/vorgabeText.ts`, LFH-944).
 * `command-palette/befehle.ts` (`KOORD_BEFEHLE`) trägt dieselben Koordinatenwerte mit eigenen
 * Labels für den Palettenkontext.
 */

/**
 * Benötigte Rolle eines Moduls, von offen nach eng; '' = frei (für alle sichtbaren). „Führung im
 * Einsatz“ zählt die Rolle im Einsatz mit, „Führungskraft der Organisation“ nur die Org-Rolle
 * (Spec `modul-freigabe`, LFH-1150). Namen und Darf-Zeilen aus dem Rollen-Vokabular (LLH-1818).
 */
export const ROLLEN_OPTIONEN: { value: BenoetigteRolle | ''; label: string; darf: string }[] =
  rollenOptionen(MODUL_STUFE, ['frei', 'einsatzfuehrung', 'fuehrungskraft', 'admin']).map((o) => ({
    ...o,
    value: o.value === 'frei' ? '' : o.value,
  }));

/** Der Name einer gesetzten Stufe aus `ROLLEN_OPTIONEN`; `undefined` für frei oder unbekannt. */
export function rollenName(rolle: string | null | undefined): string | undefined {
  if (!rolle) return undefined;
  return ROLLEN_OPTIONEN.find((o) => o.value === rolle)?.label;
}

/** Kuratierte IANA-Zeitzonen; Freitext bleibt über die `AutoComplete` möglich. */
export const ZEITZONEN_OPTIONEN = [
  'Europe/Berlin',
  'Europe/London',
  'Europe/Paris',
  'Europe/Zurich',
  'Europe/Vienna',
  'Europe/Warsaw',
  'Europe/Moscow',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Istanbul',
  'Asia/Dubai',
  'Asia/Tokyo',
].map((z) => ({ value: z }));

/**
 * Zeitdarstellung (LLH-1053, Spec `zeitdarstellung`): das Beispiel im Namen zeigt die Schreibweise,
 * die die Rolle „Zeitpunkt“ dann trägt (`anzeige/zeitDarstellung.ts`). Leer = Vorgabe, taktisch.
 */
export const ZEITDARSTELLUNG_OPTIONEN: { value: Zeitdarstellung; label: string }[] = [
  { value: 'taktisch', label: 'Taktisch (101430okt26)' },
  { value: 'datum_uhrzeit', label: 'Datum und Uhrzeit (10.10.26 14:30)' },
];

/** Name der Vorgabe im Platzhalter eines leeren Felds „Zeitdarstellung“. */
export const ZEITDARSTELLUNG_VORGABE = 'Taktisch';

export const EINHEITEN_OPTIONEN: { value: EinheitenSystem; label: string }[] = [
  { value: 'metrisch', label: 'Metrisch (m, km)' },
  { value: 'imperial', label: 'Imperial (ft, mi)' },
];

export const KOORDINATEN_OPTIONEN: { value: Koordinatenformat; label: string }[] = [
  { value: 'wgs84', label: 'WGS84 dezimal' },
  { value: 'dms', label: 'WGS84 (Grad/Min/Sek)' },
  { value: 'utm', label: 'UTM' },
  { value: 'mgrs', label: 'MGRS' },
  { value: 'gk', label: 'Gauß-Krüger' },
];

/** Auswahl „PZC-Liste“ (LLH-2549): Bereich und Fassung der mitgelieferten Listen. */
export function pzcListenOptionen(
  listen: PzcList[] | undefined,
): { value: string; label: string }[] {
  return (listen ?? []).map((l) => ({ value: l.key, label: `${l.region} · ${l.version}` }));
}

/** Name der Vorgabe-Liste im Platzhalter eines leeren Felds „PZC-Liste“. */
export function pzcVorgabeName(daten: PzcLists | undefined): string {
  return pzcListenOptionen(daten?.lists).find((o) => o.value === daten?.default_key)?.label ?? '';
}
