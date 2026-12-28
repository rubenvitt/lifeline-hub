/**
 * Kanal des Arbeitsplatzes (LLH-2727, Epic LLH-2726 „Mehrere Bildschirme am Führungsplatz“).
 *
 * Ein Arbeitsplatz sind alle Fenster und Tabs derselben persönlichen Anmeldung in derselben
 * Desktop-App bzw. demselben Browser. Ein `BroadcastChannel` ist je Origin getrennt, und die
 * Desktop-App lädt jedes Fenster direkt vom Server: „je Server“ ergibt sich so von selbst, der
 * Name trägt nur noch die Benutzer-ID.
 *
 * Wie `auth/authKanal.ts`: ein Kanalobjekt je Fenster (ein `BroadcastChannel` stellt sich selbst
 * nichts zu), jede Nachricht wird geprüft und auf bekannte Felder bereinigt. Sie trägt keine
 * Personen- oder Einsatzdaten außer Kennungen und dem Pfad. Ohne `BroadcastChannel` gibt es keinen
 * Kanal: dann verhält sich jedes Fenster wie heute. Kein Weg über den Server.
 *
 * Spätere Teile des Epics hängen eigene Arten an (`gesehen`, `zeige`): in
 * {@link ArbeitsplatzNachricht} und in {@link bereinigt}, sonst fallen sie beim Empfang weg.
 *
 * Eine Nachricht mit `an` gilt einem Fenster (LLH-2729); die anderen lassen sie schon im Kanal
 * fallen. Außer Kennungen und Pfaden trägt nur die Ortwahl einen Kartenpunkt.
 */

import { neueClientId } from '../offline/clientId';
import { istWandPfad } from '../routing/deeplinks';

const PRAEFIX = 'lfh-arbeitsplatz:';

/** Was ein Fenster von sich zeigt. */
export interface FensterStand {
  /** Pfad ohne Suchteil und Sprungmarke. */
  pfad: string;
  /** Der Einsatz, in dem das Fenster steht, sonst `null`. */
  einsatzId: number | null;
  /** Zuletzt bedient (Fokus, Zeiger, Taste), ms seit Epoche. Teil 2 setzt danach die Alarmzeile. */
  bedientAm: number;
  /**
   * Ist das Fenster zu sehen (`document.visibilityState`)? Ein verdeckter Tab ist nie Ziel von
   * „Zeigen“ und „Öffnen“ (LLH-2729): dort sähe niemand, dass etwas geschieht.
   */
  sichtbar: boolean;
}

export type ArbeitsplatzNachricht =
  /** Ein Fenster ist neu da; die anderen antworten mit `stand`. */
  | { art: 'hallo'; von: string; stand: FensterStand }
  | { art: 'stand'; von: string; stand: FensterStand }
  | { art: 'tschuess'; von: string }
  /** Das Fenster `von` ist durch Bedienung in diesen Einsatz gewechselt. */
  | { art: 'einsatz'; von: string; einsatzId: number }
  /** Die Lagekarte des Fensters `an` zeigt, was der Pfad (`lagekartePfad` mit `zentrum` …) nennt. */
  | { art: 'zeige'; von: string; an: string; pfad: string }
  /** Das Fenster `an` öffnet den Pfad („Im anderen Fenster öffnen“). */
  | { art: 'oeffne'; von: string; an: string; pfad: string }
  /** Das Ortsfeld in `von` bittet die Lagekarte in `an` um einen Punkt. */
  | { art: 'ort-waehlen'; von: string; an: string; auftrag: string; einsatzId: number }
  /** Die Lagekarte in `von` liefert den Punkt; das Wählen ist damit zu Ende. */
  | { art: 'ort-gewaehlt'; von: string; an: string; auftrag: string; lat: number; lon: number }
  /** Eine Seite bricht das Wählen ab (Abbrechen, Formular zu, Fenster weg). */
  | { art: 'ort-ende'; von: string; an: string; auftrag: string }
  /**
   * Das Fenster `von` hat diese Benachrichtigungen gesehen oder quittiert (LLH-2728); `einsatzId`
   * `null` für die Org-Zentrale.
   */
  | { art: 'gesehen'; von: string; einsatzId: number | null; ids: number[] }
  /** Das Fenster `von` hat die Eingänge des Einsatzes bis `bis` gelesen (LLH-2728). */
  | { art: 'gelesen'; von: string; einsatzId: number; bis: number }
  /**
   * Das Fenster `von` hat den Ton zum Anlass `schluessel` gespielt (LLH-2678); wer ihn nicht hört,
   * ruft selbst.
   */
  | { art: 'ton'; von: string; schluessel: string };

/** Eine Nachricht ohne Absender; den setzt der Kanal. */
export type ArbeitsplatzSendung = OhneAbsender<ArbeitsplatzNachricht>;
type OhneAbsender<N> = N extends unknown ? Omit<N, 'von'> : never;

export interface ArbeitsplatzKanal {
  /** Die Kennung dieses Fensters. */
  readonly fensterId: string;
  /** Der Name des Kanals; die Web-Lock-Sperren der Fenster tragen ihn als Präfix. */
  readonly name: string;
  sende: (nachricht: ArbeitsplatzSendung) => void;
  /** Hört auf Nachrichten ANDERER Fenster; liefert die Abbestellung. */
  abonniere: (beiNachricht: (nachricht: ArbeitsplatzNachricht) => void) => () => void;
  schliesse: () => void;
}

/** Zufällige Kennung je geladener Seite. Nicht aus `sessionStorage`: ein dupliziertes Tab nähme
 *  sie mit, und zwei Fenster hießen gleich. */
export function neueFensterId(): string {
  return neueClientId();
}

/** Die Kennung dieses Fensters, einmal je geladener Seite. */
export const FENSTER_ID = neueFensterId();

export function kanalName(benutzerId: number): string {
  return `${PRAEFIX}${benutzerId}`;
}

/** Der Einsatz eines Pfads `/einsaetze/<id>/…`, sonst `null`. */
export function einsatzIdAusPfad(pfad: string): number | null {
  const treffer = /^\/einsaetze\/(\d+)(?:\/|$)/.exec(pfad);
  if (!treffer) return null;
  const id = Number(treffer[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function istText(wert: unknown, max = 2048): wert is string {
  return typeof wert === 'string' && wert.length > 0 && wert.length <= max;
}

function istId(wert: unknown): wert is number {
  return typeof wert === 'number' && Number.isSafeInteger(wert) && wert > 0;
}

/** Ein Pfad dieser App: beginnt mit genau einem `/` (`//host` wäre eine fremde Adresse). */
function istPfad(wert: unknown): wert is string {
  return istText(wert) && wert.startsWith('/') && !wert.startsWith('//');
}

function istGrad(wert: unknown, grenze: number): wert is number {
  return typeof wert === 'number' && Number.isFinite(wert) && Math.abs(wert) <= grenze;
}

/** Mehr Kennungen trägt eine Nachricht nicht; „Gesehen“ betrifft einen Alarm mit seinen Zeilen. */
const MAX_IDS = 200;

function bereinigteIds(daten: unknown): number[] | null {
  if (!Array.isArray(daten) || daten.length === 0 || daten.length > MAX_IDS) return null;
  return daten.every(istId) ? [...daten] : null;
}

function bereinigterStand(daten: unknown): FensterStand | null {
  if (typeof daten !== 'object' || daten === null) return null;
  const { pfad, einsatzId, bedientAm, sichtbar } = daten as Record<string, unknown>;
  if (!istPfad(pfad)) return null;
  if (einsatzId !== null && !istId(einsatzId)) return null;
  if (typeof bedientAm !== 'number' || !Number.isFinite(bedientAm)) return null;
  // Ein Fenster eines älteren Stands kennt `sichtbar` nicht: es ist dann kein Ziel.
  return { pfad, einsatzId, bedientAm, sichtbar: sichtbar === true };
}

/** Nur bekannte Arten und Felder; alles andere fällt weg. */
export function bereinigt(daten: unknown): ArbeitsplatzNachricht | null {
  if (typeof daten !== 'object' || daten === null) return null;
  const roh = daten as Record<string, unknown>;
  const von = roh.von;
  if (!istText(von, 100)) return null;
  switch (roh.art) {
    case 'hallo':
    case 'stand': {
      const stand = bereinigterStand(roh.stand);
      return stand ? { art: roh.art, von, stand } : null;
    }
    case 'tschuess':
      return { art: 'tschuess', von };
    case 'einsatz':
      return istId(roh.einsatzId) ? { art: 'einsatz', von, einsatzId: roh.einsatzId } : null;
    case 'gesehen': {
      const ids = bereinigteIds(roh.ids);
      const { einsatzId } = roh;
      if (!ids || (einsatzId !== null && !istId(einsatzId))) return null;
      return { art: 'gesehen', von, einsatzId, ids };
    }
    case 'gelesen':
      return istId(roh.einsatzId) && istId(roh.bis)
        ? { art: 'gelesen', von, einsatzId: roh.einsatzId, bis: roh.bis }
        : null;
    case 'ton':
      return istText(roh.schluessel, 512) ? { art: 'ton', von, schluessel: roh.schluessel } : null;
    default:
      return bereinigterAuftrag(roh, von);
  }
}

/** Die Arten an ein Fenster (LLH-2729): alle tragen `an`. */
function bereinigterAuftrag(
  roh: Record<string, unknown>,
  von: string,
): ArbeitsplatzNachricht | null {
  const an = roh.an;
  if (!istText(an, 100)) return null;
  switch (roh.art) {
    case 'zeige':
    case 'oeffne':
      return istPfad(roh.pfad) ? { art: roh.art, von, an, pfad: roh.pfad } : null;
    case 'ort-waehlen':
      return istText(roh.auftrag, 100) && istId(roh.einsatzId)
        ? { art: 'ort-waehlen', von, an, auftrag: roh.auftrag, einsatzId: roh.einsatzId }
        : null;
    case 'ort-gewaehlt':
      return istText(roh.auftrag, 100) && istGrad(roh.lat, 90) && istGrad(roh.lon, 180)
        ? { art: 'ort-gewaehlt', von, an, auftrag: roh.auftrag, lat: roh.lat, lon: roh.lon }
        : null;
    case 'ort-ende':
      return istText(roh.auftrag, 100) ? { art: 'ort-ende', von, an, auftrag: roh.auftrag } : null;
    default:
      return null;
  }
}

/**
 * Ist dieses Fenster das zuletzt bediente (LLH-2728)? Gezählt werden die anderen Fenster im Einsatz
 * `einsatzId`, ohne Angabe alle, nie die Wand. Gleich spät gewinnt die kleinere Kennung: So
 * entscheiden zwei Fenster, die noch niemand bedient hat, beide gleich.
 */
export function istZuletztBedient(
  eigen: { fensterId: string; bedientAm: number },
  andere: ReadonlyMap<string, FensterStand>,
  einsatzId?: number | null,
): boolean {
  for (const [id, stand] of andere) {
    if (einsatzId !== undefined && stand.einsatzId !== einsatzId) continue;
    // Die Wand zeigt weder Alarmzeile noch spielt sie Ton: ein Klick dort zieht nichts an sich.
    if (istWandPfad(stand.pfad)) continue;
    if (stand.bedientAm > eigen.bedientAm) return false;
    if (stand.bedientAm === eigen.bedientAm && id < eigen.fensterId) return false;
  }
  return true;
}

/**
 * Öffnet den Kanal der Anmeldung `benutzerId` für das Fenster `fensterId`; ohne
 * `BroadcastChannel` `null`. Wer ihn öffnet, schließt ihn auch (Abmelden, Benutzerwechsel).
 */
export function oeffneArbeitsplatzKanal(
  benutzerId: number,
  fensterId: string = FENSTER_ID,
): ArbeitsplatzKanal | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const name = kanalName(benutzerId);
  const kanal = new BroadcastChannel(name);
  const hoerer = new Set<(nachricht: ArbeitsplatzNachricht) => void>();
  let offen = true;
  kanal.onmessage = (ereignis: MessageEvent<unknown>) => {
    const nachricht = bereinigt(ereignis.data);
    // Eine eigene Kennung von außen ist kein anderes Fenster; was einem anderen gilt, nicht uns.
    if (!nachricht || nachricht.von === fensterId) return;
    if ('an' in nachricht && nachricht.an !== fensterId) return;
    for (const h of [...hoerer]) h(nachricht);
  };
  return {
    fensterId,
    name,
    sende: (sendung) => {
      if (!offen) return;
      kanal.postMessage({ ...sendung, von: fensterId });
    },
    abonniere: (beiNachricht) => {
      hoerer.add(beiNachricht);
      return () => hoerer.delete(beiNachricht);
    },
    schliesse: () => {
      if (!offen) return;
      offen = false;
      hoerer.clear();
      kanal.close();
    },
  };
}
