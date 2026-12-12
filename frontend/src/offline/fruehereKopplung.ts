/**
 * Vorgemerktes eines beendeten Geräts (LLH-1331, Change `e8n4y8en-vorgemerktes-nach-kopplungsende`,
 * Spec `feldgeraet-bedienung`, „Vorgemerktes überdauert das Ende der Kopplung“).
 *
 * Jede Kopplung legt ein eigenes Gerätekonto an, die Warteschlange ist an die `benutzer_id`
 * gebunden. Damit vorgemerkte Einträge das Ende einer Kopplung überdauern, merkt sich der Browser
 * die Kennungen seiner Gerätekonten (D2). Eine neue Gerätesitzung im selben Einsatz mit derselben
 * Ansicht und Stelle übernimmt deren Zeilen (D3); alles andere bleibt sichtbar und lässt sich nur
 * nach Rückfrage verwerfen. Zeilen von Personen stehen nie in dieser Liste.
 */
import { useEffect, useState } from 'react';
import type { GeraetAnzeige } from '../api/types';
import {
  aktuelleSpeicherKennung,
  aktuelleUebergangsKennung,
  gleicheIdentitaet,
  wirksameKennung,
} from '../auth/identitaet';
import { sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';
import {
  beobachteQueueAenderungen,
  rebindQueueKonten,
  deleteQueueKonten,
  countQueueKonten,
} from './queue';

/** Ohne Obergrenze und ohne Aufräumen: ein vergessenes Konto ließe Zeilen unsichtbar zurück, die
 *  ein anderer Tab noch nach dem Zählen einreiht. Ein Eintrag sind wenige Byte je Kopplung. */
const SCHLUESSEL = 'lifeline-hub.geraet-konten';

export interface GeraetKonto {
  benutzer_id: number;
  /** Speicherkennung der Instanz des Kontos (LLH-2205, ADR-0128). Fehlt bei Einträgen von vor
   *  LLH-2205; sie gelten als Altbestand und geben beim Übernehmen nur Zeilen ohne Kennung ab. */
  instanz?: string;
  /** Instanzweite Kennung (`/me` → `speicher_kennung_instanz`, LLH-2378): Seit die
   *  Speicherkennung je Konto gilt, erkennt erst sie Gerätekonten derselben Instanz. Fehlt bei
   *  Einträgen von davor. */
  instanz_weit?: string;
  einsatz_id: number;
  ansicht: string;
  stelle_id: number | null;
}

function isKonto(wert: unknown): wert is GeraetKonto {
  if (typeof wert !== 'object' || wert === null) return false;
  const k = wert as Record<string, unknown>;
  return (
    typeof k.benutzer_id === 'number' &&
    (k.instanz === undefined || typeof k.instanz === 'string') &&
    (k.instanz_weit === undefined || typeof k.instanz_weit === 'string') &&
    typeof k.einsatz_id === 'number' &&
    typeof k.ansicht === 'string' &&
    (k.stelle_id === null || typeof k.stelle_id === 'number')
  );
}

/** Die gemerkten Gerätekonten, neueste zuerst. Ein unlesbarer Stand gilt als leer. */
export function loadGeraetKonten(): GeraetKonto[] {
  const roh = sicherLesen(SCHLUESSEL);
  if (!roh) return [];
  try {
    const wert: unknown = JSON.parse(roh);
    return Array.isArray(wert) ? wert.filter(isKonto) : [];
  } catch {
    return [];
  }
}

function save(konten: GeraetKonto[]): void {
  // Gesperrter Speicher (privater Modus): keine Übernahme, die Zeilen bleiben wie vor LLH-1331.
  sicherSchreiben(SCHLUESSEL, JSON.stringify(konten));
}

/** Gleicher Einsatz, gleiche Ansicht, gleiche Stelle (D3). */
function matches(a: GeraetKonto, b: GeraetKonto): boolean {
  return a.einsatz_id === b.einsatz_id && a.ansicht === b.ansicht && a.stelle_id === b.stelle_id;
}

function toKonto(
  benutzerId: number,
  geraet: GeraetAnzeige,
  instanz?: string,
  instanzWeit?: string,
): GeraetKonto {
  return {
    benutzer_id: benutzerId,
    ...(instanz ? { instanz } : {}),
    ...(instanzWeit ? { instanz_weit: instanzWeit } : {}),
    einsatz_id: geraet.einsatz_id,
    ansicht: geraet.ansicht,
    stelle_id: geraet.stelle_id ?? null,
  };
}

/** Frühere Gerätekonten: alle gemerkten außer denen mit der ID des aktuellen (ohne Sitzung
 *  alle). Je Konto zählen nur Zeilen seiner Kennung (LLH-2205, `countQueueKonten`). */
function fruehereKonten(aktuell: number | null): GeraetKonto[] {
  return loadGeraetKonten().filter((k) => k.benutzer_id !== aktuell);
}

/** Gehört das Konto zur Identität `(id, instanz)`? Altbestand ohne Kennung zählt über die ID. */
function istKonto(k: GeraetKonto, id: number, instanz: string | undefined): boolean {
  return gleicheIdentitaet(
    { id: k.benutzer_id, speicher_kennung: k.instanz },
    { id, speicher_kennung: instanz },
  );
}

/**
 * Übernimmt die Zeilen aller früheren Konten, die zum aktuellen passen (D3). Ohne gemerktes
 * aktuelles Konto nichts. Auch für Nachzügler: Ein Tab der beendeten Kopplung kann nach der
 * Bestätigung noch einreihen. Nur Konten und Zeilen dieser Instanz oder ohne Kennung (LLH-2205).
 */
export async function adoptFruehereKopplung(
  aktuell: number,
  instanz: string | undefined = aktuelleSpeicherKennung(),
  instanzWeit: string | undefined = aktuelleUebergangsKennung(),
): Promise<number> {
  const passende = passendeKonten(aktuell, instanz, instanzWeit);
  return passende.length > 0 ? rebindQueueKonten(passende, aktuell, instanz, instanzWeit) : 0;
}

/** Frühere Konten mit gleichem Einsatz, gleicher Ansicht und gleicher Stelle wie das aktuelle,
 *  an derselben Instanz oder ohne Kennung (Altbestand, LLH-2205). Kennt der Tab die Kennung nicht,
 *  nur Konten ohne Kennung. Welche ihrer Zeilen übergehen, entscheidet `rebindQueueKonten`. */
function passendeKonten(
  aktuell: number,
  instanz: string | undefined,
  instanzWeit: string | undefined,
): GeraetKonto[] {
  const konten = loadGeraetKonten();
  const eigenes = konten.find((k) => istKonto(k, aktuell, instanz));
  if (!eigenes) return [];
  return konten.filter(
    (k) =>
      k.benutzer_id !== aktuell &&
      matches(k, eigenes) &&
      // Die instanzweite Kennung von vor LLH-2378 zählt wie keine (ADR-0179); seither trägt jedes
      // Gerätekonto seine eigene Kennung, dieselbe Instanz zeigt `instanz_weit`.
      (!wirksameKennung(k.instanz) ||
        k.instanz === instanz ||
        (!!instanzWeit && k.instanz_weit === instanzWeit)),
  );
}

/**
 * Der Server hat eine Gerätesitzung bestätigt (`AuthProvider`, neben `merkeGeraet`): Konto
 * merken und passende frühere Konten übernehmen. Kein Konto wird vergessen: Ein Tab der beendeten
 * Kopplung kann noch einreihen, seine Zeilen bleiben so sichtbar und werden übernommen
 * ({@link useFruehereKopplungCount}). Wirft nie.
 */
export async function confirmGeraetKonto(
  benutzerId: number,
  geraet: GeraetAnzeige,
  instanz?: string,
  instanzWeit: string | undefined = aktuelleUebergangsKennung(),
): Promise<void> {
  try {
    const bisher = loadGeraetKonten().filter((k) => !istKonto(k, benutzerId, instanz));
    save([toKonto(benutzerId, geraet, instanz, instanzWeit), ...bisher]);
    await adoptFruehereKopplung(benutzerId, instanz, instanzWeit);
  } catch (e) {
    console.error('Frühere Kopplung: Übernahme fehlgeschlagen', e);
  }
}

/** Anzahl der Einträge früherer Gerätekonten (ausstehend und abgelehnt), ohne Payload; je
 *  Konto nur Zeilen seiner Kennung (LLH-2205). */
export function countFruehereKopplung(aktuell: number | null): Promise<number> {
  return countQueueKonten(fruehereKonten(aktuell));
}

/** Verwirft die Einträge nicht passender früherer Gerätekonten (nur nach Rückfrage, D3).
 *  Passende übernimmt es und löscht sie nie, auch keinen Nachzügler zwischen beiden Schritten.
 *  Je Konto nur Zeilen seiner Kennung, beim Konto ohne Kennung nur die ohne (LLH-2205): Zeilen
 *  einer Person dieser Instanz mit derselben ID bleiben. Die Konten bleiben gemerkt, siehe
 *  {@link confirmGeraetKonto}. */
export async function discardFruehereKopplung(aktuell: number): Promise<number> {
  const instanz = aktuelleSpeicherKennung();
  const instanzWeit = aktuelleUebergangsKennung();
  await adoptFruehereKopplung(aktuell, instanz, instanzWeit);
  const passende = passendeKonten(aktuell, instanz, instanzWeit);
  const passt = (k: GeraetKonto) =>
    passende.some((p) => p.benutzer_id === k.benutzer_id && p.instanz === k.instanz);
  return deleteQueueKonten(fruehereKonten(aktuell).filter((k) => !passt(k)));
}

/**
 * Reaktive Anzahl für „Kopplung beendet“ und die Gerätehülle. `aktiv = false` (Person, kein
 * Gerät) liefert immer 0: eine Person sieht und verwirft keine Zeilen von Gerätekonten. Mit
 * aktueller Gerätesitzung übernimmt jeder Lauf zuerst passende Nachzügler, auch aus anderen Tabs.
 */
export function useFruehereKopplungCount(aktuell: number | null, aktiv: boolean): number {
  const [anzahl, setAnzahl] = useState(0);
  useEffect(() => {
    if (!aktiv) {
      setAnzahl(0);
      return;
    }
    let gueltig = true;
    const laden = () => {
      // Eine Übernahme meldet die Änderung selbst und löst einen zweiten, dann leeren Lauf aus.
      const vorher = aktuell === null ? Promise.resolve(0) : adoptFruehereKopplung(aktuell);
      vorher
        .then(() => countFruehereKopplung(aktuell))
        .then(
          (n) => {
            if (gueltig) setAnzahl(n);
          },
          () => undefined,
        );
    };
    laden();
    const beenden = beobachteQueueAenderungen(laden);
    return () => {
      gueltig = false;
      beenden();
    };
  }, [aktuell, aktiv]);
  return aktiv ? anzahl : 0;
}
