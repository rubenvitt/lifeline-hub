import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Auftrag, AuftragEmpfaenger } from '../api/types';
import {
  phasenNachStand,
  zeilenStand,
  type Vorgangszeile,
} from '../components/instrument/diagramm';
import type { VorgangsPhaseStufe } from '../theme/tokens';

dayjs.extend(utc);

/**
 * Einzelaufträge im Vorgangs-Wasserfall (LLH-2360, Design
 * `docs/superpowers/specs/2026-12-08-omo56nzy-vorgangs-wasserfall-design.md`) — rein.
 *
 * - **Eine Zeile je Auftrag**, vier Phasen: bis Quittung (erteilt → letzte Quittung, sobald alle
 *   Empfänger quittiert haben), bis Beginn (→ in Bearbeitung), in Bearbeitung (→ vollzogen), bis
 *   Abnahme (→ abgenommen). Ein vollzogener Auftrag ohne Abnahme hat „bis Abnahme“ offen.
 * - Fehlt ein Zwischenschritt (etwa in Bearbeitung ohne alle Quittungen), geht seine Phase in der
 *   nächsten auf; die Ablesung nennt, was fehlt („Quittung 2 von 3“). Der Stand der Helfer-App
 *   steht nur in der Ablesung, nicht als Phase.
 * - **Aufgehoben:** die Zeile endet mit dem Wort, keine Phase ist offen.
 * - **Auswahl** ({@link verlaufAuftraege}): die offenen und die in den letzten
 *   {@link VERLAUF_STUNDEN} h abgeschlossenen (Abschluss wie am Server: aufgehoben, abgenommen,
 *   vollzogen), in der Folge der Erteilung.
 */

export const AUFTRAG_PHASEN = ['quittung', 'beginn', 'bearbeitung', 'abnahme'] as const;
export type AuftragPhase = (typeof AUFTRAG_PHASEN)[number];

export const AUFTRAG_PHASE_WORT: Record<AuftragPhase, string> = {
  quittung: 'bis Quittung',
  beginn: 'bis Beginn',
  bearbeitung: 'in Bearbeitung',
  abnahme: 'bis Abnahme',
};

export const AUFTRAG_PHASE_STUFE: Record<AuftragPhase, VorgangsPhaseStufe> = {
  quittung: 1,
  beginn: 2,
  bearbeitung: 3,
  abnahme: 4,
};

/** Wie die Ansicht „Eingetroffen“ der Nachforderungen: abgeschlossen bleibt 12 h sichtbar. */
export const VERLAUF_STUNDEN = 12;
const FENSTER_MS = VERLAUF_STUNDEN * 60 * 60_000;

const ms = (zeit: string) => dayjs.utc(zeit).valueOf();
const msOder = (zeit: string | null | undefined) => (zeit ? ms(zeit) : null);

type Empfaenger = Pick<
  AuftragEmpfaenger,
  'quittiert_at' | 'angenommen_at' | 'erledigt_at' | 'abgelehnt_at'
>;

export type AuftragFelder = Pick<
  Auftrag,
  | 'bearbeitungsstatus'
  | 'erteilt_at'
  | 'in_arbeit_at'
  | 'vollzogen_at'
  | 'abgenommen_at'
  | 'aufgehoben_at'
> & { empfaenger: readonly Empfaenger[] };

/** Letzte Quittung, sobald jeder Empfänger quittiert hat; sonst `null`. */
function letzteQuittung(empfaenger: readonly Empfaenger[]): number | null {
  if (empfaenger.length === 0) return null;
  let letzte = 0;
  for (const e of empfaenger) {
    const q = msOder(e.quittiert_at);
    if (q == null) return null;
    letzte = Math.max(letzte, q);
  }
  return letzte;
}

export function auftragZeile(a: AuftragFelder): Vorgangszeile<AuftragPhase> {
  const beginn = ms(a.erteilt_at);
  const abbruch =
    a.bearbeitungsstatus === 'aufgehoben'
      ? { zeit: msOder(a.aufgehoben_at) ?? beginn, wort: 'aufgehoben' }
      : null;
  const quittung = letzteQuittung(a.empfaenger);
  // Wie weit der Status reicht; „offen“ trägt die Quittung, wenn alle quittiert haben.
  const erreicht =
    a.bearbeitungsstatus === 'abgenommen'
      ? 4
      : a.bearbeitungsstatus === 'vollzogen'
        ? 3
        : a.bearbeitungsstatus === 'in_arbeit'
          ? 2
          : quittung != null
            ? 1
            : 0;
  const stempel = [
    quittung,
    msOder(a.in_arbeit_at),
    msOder(a.vollzogen_at),
    msOder(a.abgenommen_at),
  ];
  const phasen = phasenNachStand(
    beginn,
    AUFTRAG_PHASEN.map((ton, i) => ({ ton, bis: stempel[i] })),
    erreicht,
    !!abbruch,
  );
  return { beginn, phasen, abbruch };
}

/**
 * Hinweis der Ablesung: was an der Quittung fehlt („Quittung 2 von 3“) und der Stand der
 * Helfer-App („Helfer-App: 1 angenommen, 1 erledigt“). `null`, wenn es nichts zu sagen gibt.
 */
export function auftragVerlaufHinweis(a: AuftragFelder): string | null {
  const teile: string[] = [];
  const n = a.empfaenger.length;
  const quittiert = a.empfaenger.filter((e) => e.quittiert_at).length;
  if (n > 1 && quittiert < n && a.bearbeitungsstatus !== 'aufgehoben') {
    teile.push(`Quittung ${quittiert} von ${n}`);
  }
  const erledigt = a.empfaenger.filter((e) => e.erledigt_at).length;
  const abgelehnt = a.empfaenger.filter((e) => !e.erledigt_at && e.abgelehnt_at).length;
  const angenommen = a.empfaenger.filter(
    (e) => e.angenommen_at && !e.erledigt_at && !e.abgelehnt_at,
  ).length;
  const helfer = [
    angenommen > 0 && `${angenommen} angenommen`,
    erledigt > 0 && `${erledigt} erledigt`,
    abgelehnt > 0 && `${abgelehnt} abgelehnt`,
  ].filter(Boolean);
  if (helfer.length > 0) teile.push(`Helfer-App: ${helfer.join(', ')}`);
  return teile.length > 0 ? teile.join(' · ') : null;
}

/** Abschluss wie am Server (`auftragAbschlussCursor`): aufgehoben, abgenommen, vollzogen. */
export function auftragAbschluss(
  a: Pick<Auftrag, 'aufgehoben_at' | 'abgenommen_at' | 'vollzogen_at'>,
): string | null {
  return a.aufgehoben_at ?? a.abgenommen_at ?? a.vollzogen_at ?? null;
}

/** Liegt der Abschluss im Fenster des Verlaufs? Ohne Abschlusszeit (Altbestand): ja. */
export function imVerlaufsFenster(
  a: Pick<Auftrag, 'aufgehoben_at' | 'abgenommen_at' | 'vollzogen_at'>,
  jetzt: number,
): boolean {
  const ende = auftragAbschluss(a);
  return !ende || jetzt - ms(ende) <= FENSTER_MS;
}

const OFFEN: ReadonlySet<Auftrag['bearbeitungsstatus']> = new Set(['offen', 'in_arbeit']);

/**
 * Was der Verlauf zeigt: offen, oder vor höchstens 12 h abgeschlossen. Ein Auftrag, der in zwei
 * Listen steht (zwischen zwei Abrufen abgeschlossen), zählt einmal. Folge: Erteilung, dann Kennung.
 */
export function verlaufAuftraege<A extends AuftragFelder & Pick<Auftrag, 'id'>>(
  liste: readonly A[],
  jetzt: number,
): A[] {
  const gesehen = new Set<number>();
  return liste
    .filter((a) => {
      if (gesehen.has(a.id)) return false;
      gesehen.add(a.id);
      return OFFEN.has(a.bearbeitungsstatus) || imVerlaufsFenster(a, jetzt);
    })
    .sort((a, b) => {
      const zeit = ms(a.erteilt_at) - ms(b.erteilt_at);
      return zeit !== 0 ? zeit : a.id - b.id;
    });
}

/** Aussage des Bilds: wie viele, wie viele davon offen. */
export function auftragVerlaufAussage(zeilen: readonly Vorgangszeile<AuftragPhase>[]): string {
  const offen = zeilen.filter((z) => zeilenStand(z) === 'offen').length;
  const zahl = zeilen.length === 1 ? '1 Auftrag' : `${zeilen.length} Aufträge`;
  return `Verlauf: ${zahl}, davon ${offen} offen`;
}
