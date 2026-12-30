import type { TransportEingabe, TransportErwartetEingabe } from '../api/einsatzPerson';
import type { Person } from '../api/types';
import { istAngetroffen, verbleibKlasse } from './personenBilanz';
import { transportRang } from './personMeta';
import { isPzcDringlichkeit, PZC_TEILE, type PzcAnzeige } from './pzc';
import { transportErwartet, type TransportCache } from './transportAbgleich';

/**
 * Die Anmeldeliste für die Leitstelle (LLH-2552, Entwurf
 * `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 4) als
 * reine Funktionen: wer wartet, in welcher Folge, und der volle Transportstand, den „Ziel
 * eintragen“ sendet. Ansicht „Anmeldung“ der Betroffenenliste und Druck „Anmeldeliste“ lesen
 * dieselben Funktionen.
 */

/** Was die Liste von einer Person liest. */
export type AnmeldePerson = Pick<
  Person,
  | 'status'
  | 'storniert_at'
  | 'versorgung'
  | 'aktuelle_verbleib_art'
  | 'aktuelle_uhs_id'
  | 'aktuelle_sichtung_at'
  | 'registrier_nr'
  | 'transport_prioritaet'
  | 'transport_art'
  | 'transport_fachrichtung'
  | 'transport_pzc_indikation'
  | 'transport_pzc_dringlichkeit'
  | 'transport_zielklinik'
>;

/** Trägt die Person einen Transportstand? Jedes Feld zählt, auch die Zielklinik allein. */
export function hatTransportStand(p: AnmeldePerson): boolean {
  return (
    p.transport_prioritaet != null ||
    p.transport_art != null ||
    p.transport_fachrichtung != null ||
    p.transport_pzc_indikation != null ||
    p.transport_pzc_dringlichkeit != null ||
    p.transport_zielklinik != null
  );
}

/**
 * Wartet die Person auf ihre Anmeldung? Angetroffen, nicht storniert, mit Transportstand und
 * ohne Verbleib (offen oder in einer UHS). Mit Verbleib verschwindet die Zeile.
 */
export function wartetAufAnmeldung(p: AnmeldePerson): boolean {
  const klasse = verbleibKlasse(p);
  return (
    istAngetroffen(p) &&
    !p.storniert_at &&
    hatTransportStand(p) &&
    (klasse === 'offen' || klasse === 'uhs')
  );
}

/** Rang der Behandlungsdringlichkeit: 1, 2, 3, dann ohne. */
function dringlichkeitRang(d: number | null | undefined): number {
  return isPzcDringlichkeit(d) ? d : 4;
}

/**
 * Folge der Anmeldeliste: Behandlungsdringlichkeit des PZC (1, 2, 3, ohne), dann
 * Transportpriorität (sofort, dringlich, normal, ohne), dann die älteste Sichtung zuerst (ohne
 * Sichtung zuletzt), zuletzt die Registriernummer.
 */
export function anmeldeFolge(a: AnmeldePerson, b: AnmeldePerson): number {
  return (
    dringlichkeitRang(a.transport_pzc_dringlichkeit) -
      dringlichkeitRang(b.transport_pzc_dringlichkeit) ||
    transportRang(a.transport_prioritaet) - transportRang(b.transport_prioritaet) ||
    sichtungsFolge(a.aktuelle_sichtung_at, b.aktuelle_sichtung_at) ||
    a.registrier_nr - b.registrier_nr
  );
}

function sichtungsFolge(a: string | null | undefined, b: string | null | undefined): number {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  // Wire-Zeitstempel `YYYY-MM-DD HH:MM:SS` (UTC) sortieren als Text richtig.
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Die wartenden Personen in der Folge der Anmeldung. */
export function anmeldeliste<P extends AnmeldePerson>(personen: readonly P[]): P[] {
  return personen.filter(wartetAufAnmeldung).sort(anmeldeFolge);
}

/**
 * Der Klartext der Zeile: Wortlaut der Indikation, dazu jede Lücke des Codes als Wort („Alter
 * fehlt“); ohne PZC „PZC fehlt“. Alter und Dringlichkeit selbst stehen im Code.
 */
export function anmeldeKlartext(pzc: PzcAnzeige | null): string {
  if (!pzc) return 'PZC fehlt';
  const teile = [
    pzc.indikationText,
    ...PZC_TEILE.filter((t) => pzc.fehlt.includes(t)).map((t) => `${t} fehlt`),
  ].filter((t): t is string => t != null);
  return teile.join(' · ');
}

/**
 * Das Rettungsmittel in einer Zeile: der erste Rufname der Zusage, sonst die Art, dazu die
 * Einsatznummer der Leitstelle; `null` ohne Anforderung.
 */
export function rettungsmittelKurz(p: Pick<Person, 'rettungsmittel'>): string | null {
  const stand = p.rettungsmittel;
  if (!stand) return null;
  const name = stand.rufnamen[0] ?? stand.art;
  return stand.leitstelle_einsatznummer
    ? `${name} · Einsatznr. ${stand.leitstelle_einsatznummer}`
    : name;
}

/**
 * Der volle Transportstand mit neuer Zielklinik (LLH-2552): Priorität, Art, Fachrichtung und PZC
 * samt Liste und Marke „aus Sichtung“ unverändert aus dem Cache der Liste, nur die Zielklinik neu.
 * Leer heißt: Zuweisung aufheben. Der Body hat dieselbe Form wie der des Paneels „Transport
 * festlegen“ (`transportEingabe`). Der Cache ist zugleich `erwartet` (LLH-2744): was die Akte
 * inzwischen geändert hat, übernimmt der Server, statt es auf diesen Stand zurückzusetzen.
 */
export function zielEingabe(
  p: TransportCache,
  zielklinik: string | null | undefined,
): TransportEingabe & { erwartet: TransportErwartetEingabe } {
  const indikation = p.transport_pzc_indikation ?? null;
  const dringlichkeit = isPzcDringlichkeit(p.transport_pzc_dringlichkeit)
    ? p.transport_pzc_dringlichkeit
    : null;
  const klinik = zielklinik?.trim() || null;
  return {
    prioritaet: p.transport_prioritaet ?? null,
    art: p.transport_art ?? null,
    fachrichtung: p.transport_fachrichtung ?? null,
    ...(indikation != null || dringlichkeit != null
      ? {
          pzc_indikation: indikation,
          pzc_dringlichkeit: dringlichkeit,
          pzc_liste: indikation != null ? (p.transport_pzc_liste ?? null) : null,
          pzc_dringlichkeit_aus_sk:
            dringlichkeit != null && p.transport_pzc_dringlichkeit_aus_sk === true,
        }
      : {}),
    ...(klinik ? { zielklinik: klinik } : {}),
    erwartet: transportErwartet(p),
  };
}
