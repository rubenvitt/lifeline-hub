import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { gleicheIdentitaet, type SitzungsBenutzer } from '../auth/identitaet';
import type { LagebildBenutzer, LagebildDatensatz } from './lagebildSpeicher';

/**
 * Höchstliegezeit eines vorgehaltenen Stands ohne Serverbestätigung (LFH-723, Entscheidung
 * des Auftraggebers 28.09.2026): eine Einsatzschicht plus Übergabe. Gezählt ab der letzten
 * erfolgreichen Server-Antwort (`bestaetigtAt`), NICHT ab dem letzten Speichern — gespeichert
 * wird bei jeder Cache-Änderung, auch einer ohne Server, und die Frist verlängerte sich sonst
 * beliebig (design.md D4).
 */
export const HOECHSTLIEGEZEIT_MS = 24 * 60 * 60 * 1000;

/** Ausgang der Sitzungsprüfung beim Start. `abgelehnt` ist JEDE Server-Antwort ungleich
 *  Erfolg (401 und alle anderen) — nur ein Netzfehler öffnet die Offline-Identität. */
export type MeErgebnis =
  { art: 'ok'; benutzer: SitzungsBenutzer } | { art: 'abgelehnt' } | { art: 'netzfehler' };

export interface StartEntscheidung {
  benutzer: LagebildBenutzer | null;
  wiederherstellen: boolean;
  loeschen: boolean;
}

dayjs.extend(utc);

/** Ein Gerät hält seinen Stand höchstens bis zum Ende der Kopplung (LLH-2493, ADR-0165): die
 *  Frist ist min(24 h, Kopplung). `laeuft_ab_at` ist eine Serverzeit, verglichen wird deshalb
 *  mit der Serveruhr. */
function kopplungLaeuft(satz: LagebildDatensatz, serverJetzt: number): boolean {
  const ende = satz.benutzer.geraet?.laeuft_ab_at;
  return ende == null || dayjs.utc(ende).valueOf() > serverJetzt;
}

function gueltig(
  satz: LagebildDatensatz,
  jetzt: number,
  buster: string,
  serverJetzt: number,
): boolean {
  return (
    satz.buster === buster &&
    jetzt - satz.bestaetigtAt <= HOECHSTLIEGEZEIT_MS &&
    kopplungLaeuft(satz, serverJetzt)
  );
}

/** Wer ist angemeldet, und darf der vorgehaltene Stand in den Speicher? (design.md D2) */
export function startEntscheidung(
  me: MeErgebnis,
  satz: LagebildDatensatz | undefined,
  jetzt: number,
  buster: string,
  serverJetzt: number = jetzt,
): StartEntscheidung {
  if (me.art === 'abgelehnt') {
    return { benutzer: null, wiederherstellen: false, loeschen: true };
  }
  if (me.art === 'netzfehler') {
    if (satz && gueltig(satz, jetzt, buster, serverJetzt)) {
      return { benutzer: satz.benutzer, wiederherstellen: true, loeschen: false };
    }
    return { benutzer: null, wiederherstellen: false, loeschen: satz !== undefined };
  }
  if (!satz) return { benutzer: me.benutzer, wiederherstellen: false, loeschen: false };
  // Gleiche ID an einer anderen Instanz ist eine andere Person (LLH-2205): ihr Stand geht. Ein
  // Kopf ohne Kennung (vor LLH-2205) zählt einmalig als eigener.
  const passt =
    gleicheIdentitaet(satz.benutzer, me.benutzer) && gueltig(satz, jetzt, buster, serverJetzt);
  return { benutzer: me.benutzer, wiederherstellen: passt, loeschen: !passt };
}
