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
 * Spätere Teile des Epics hängen eigene Arten an (`alarm-gesehen`, `zeige-auf-karte`): in
 * {@link ArbeitsplatzNachricht} und in {@link bereinigt}, sonst fallen sie beim Empfang weg.
 */

import { neueClientId } from '../offline/clientId';

const PRAEFIX = 'lfh-arbeitsplatz:';

/** Was ein Fenster von sich zeigt. */
export interface FensterStand {
  /** Pfad ohne Suchteil und Sprungmarke. */
  pfad: string;
  /** Der Einsatz, in dem das Fenster steht, sonst `null`. */
  einsatzId: number | null;
  /** Zuletzt bedient (Fokus, Zeiger, Taste), ms seit Epoche. Teil 2 setzt danach die Alarmzeile. */
  bedientAm: number;
}

export type ArbeitsplatzNachricht =
  /** Ein Fenster ist neu da; die anderen antworten mit `stand`. */
  | { art: 'hallo'; von: string; stand: FensterStand }
  | { art: 'stand'; von: string; stand: FensterStand }
  | { art: 'tschuess'; von: string }
  /** Das Fenster `von` ist durch Bedienung in diesen Einsatz gewechselt. */
  | { art: 'einsatz'; von: string; einsatzId: number };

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

function bereinigterStand(daten: unknown): FensterStand | null {
  if (typeof daten !== 'object' || daten === null) return null;
  const { pfad, einsatzId, bedientAm } = daten as Record<string, unknown>;
  if (!istText(pfad) || !pfad.startsWith('/')) return null;
  if (einsatzId !== null && !istId(einsatzId)) return null;
  if (typeof bedientAm !== 'number' || !Number.isFinite(bedientAm)) return null;
  return { pfad, einsatzId, bedientAm };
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
    default:
      return null;
  }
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
    // Eine eigene Kennung von außen ist kein anderes Fenster.
    if (!nachricht || nachricht.von === fensterId) return;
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
