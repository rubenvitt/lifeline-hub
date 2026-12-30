import type { Meldung } from '../api/types';
import { MELDUNG_STATUS, istAbgeschlossen } from '../kommunikation';
import { istSofort } from './meldungKorrekturKern';

/** Anzeigename je Meldungsart (Karte und Lagevortrag, LFH-871). */
export const MELDUNGSART_LABEL: Record<string, string> = {
  lagemeldung: 'Lagemeldung',
  sofortmeldung: 'Sofortmeldung',
  rueckmeldung: 'Rückmeldung',
  vollzugsmeldung: 'Vollzugsmeldung',
  anfrage: 'Anfrage',
  sonstige: 'Sonstige',
};

/**
 * Alarmzustand einer Meldung — dieselbe Regel wie der rote Rand von `MeldungKarte`:
 * bestätigungspflichtige, unbestätigte Sofortmeldung, deren Frist abgelaufen oder die eskaliert
 * ist. Rein, damit Karte und Kennzahl eine Regel haben.
 */
export function istAlarmiert(m: Meldung): boolean {
  return !!(m.bestaetigung_pflicht && !m.ist_bestaetigt && (m.ist_ueberfaellig || m.eskaliert));
}

/**
 * {@link istAlarmiert} nach der Uhr von jetzt: Läuft die Frist ab, während die Liste steht, gilt das
 * sofort und nicht erst mit dem nächsten Abruf. Zahlen des Servers kennen nur `istAlarmiert`.
 */
export function isBestaetigungUeberfaellig(m: Meldung, jetzt: Date): boolean {
  if (istAlarmiert(m)) return true;
  const frist = m.bestaetigung_pflicht && !m.ist_bestaetigt ? m.bestaetigung_frist_at : null;
  // Zeiten vom Server sind UTC ohne Zone, `2026-01-01 12:03:00`.
  return !!frist && frist <= jetzt.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Offene, unbestätigte Sofortmeldung: die Regel des Zählers `sofort_offen`
 * (`crates/lifeline-fachmodule/src/einsatz/zaehler.rs`) und der Eingrenzung `?nur=sofort` der Meldungsseite (LLH-2428).
 * Gegen die Zählregel des Servers geprüft in `lage/verdichtungFixture.test.ts`.
 */
export function isSofortOffen(m: Meldung): boolean {
  return istSofort(m) && m.ist_offen && !m.ist_bestaetigt;
}

/**
 * Ungesichtet (Status `neu`), unbestätigt, dringend und keine Sofortmeldung: Zähler `dringend_offen`
 * und `?nur=dringend`. „Sichten“ nimmt eine Meldung heraus (LLH-2471).
 */
export function isDringendOffen(m: Meldung): boolean {
  return m.prioritaet === 'dringend' && !istSofort(m) && isUnbearbeitet(m) && !m.ist_bestaetigt;
}

/**
 * Offen und noch von niemandem angefasst (Eingangszustand): die Kennzahl „Unbearbeitet“ am Server
 * (`kennzahlen` in `crates/lifeline-einsatz/src/meldung/repo.rs`: offen und Status `neu`), die Gruppe „Neu“ der Liste und
 * die Eingrenzung `?nur=unbearbeitet` (LLH-2463).
 */
export function isUnbearbeitet(m: Meldung): boolean {
  return m.ist_offen && MELDUNG_STATUS[m.status]?.unbearbeitet === true;
}

interface MeldungKennzahlen {
  /** Offen und noch von niemandem angefasst (Eingangszustand, `unbearbeitet`). */
  unbearbeitet: number;
  /** Offen und bereits angefasst. */
  inArbeit: number;
  /**
   * Bestätigung überfällig nach {@link istAlarmiert} — quer zur Phase. Der Feldname folgt dem
   * Wortlaut der Seite (LFH-959), damit „Alarmiert“ nicht zurück in die Oberfläche rutscht.
   */
  bestaetigungUeberfaellig: number;
  /** Abgeschlossen (inkl. Ausnahme). */
  erledigt: number;
}

/**
 * Die Mengen des Kennzahlenbands der Meldungsseite — aus derselben Liste und derselben
 * Phasen-Semantik wie die Gruppen darunter, damit Zahl und Liste nie auseinanderlaufen.
 */
export function meldungKennzahlen(meldungen: readonly Meldung[]): MeldungKennzahlen {
  const k: MeldungKennzahlen = {
    unbearbeitet: 0,
    inArbeit: 0,
    bestaetigungUeberfaellig: 0,
    erledigt: 0,
  };
  for (const m of meldungen) {
    const status = MELDUNG_STATUS[m.status];
    if (istAbgeschlossen(status?.phase ?? 'offen')) k.erledigt += 1;
    else if (status?.unbearbeitet) k.unbearbeitet += 1;
    else k.inArbeit += 1;
    if (istAlarmiert(m)) k.bestaetigungUeberfaellig += 1;
  }
  return k;
}
