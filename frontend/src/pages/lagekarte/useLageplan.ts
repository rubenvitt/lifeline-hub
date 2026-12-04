import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import type { KartenAufnahme } from './kartenAufnahme';
import type { KartenHandle } from './Kartenflaeche';
import { KARTE_NICHT_DARSTELLBAR } from './kartenGrafik';
import { lageplanLegende, type LageplanLegende, type LegendenQuellen } from './lageplan';
import { setzeKartenbild, setzeLageplanAnlage } from './lageplanBild';
import type { BeginneKartenHandlung } from './useKartenFehler';
import { zeitKurz, zeitpunkt } from '../../anzeige/zeitDarstellung';
import { aufgeloesteSchreibweise, type Schreibweise } from '../../anzeige/schreibweise';
import type { DruckEinsatz } from '../../components/druck/Druckkopf';
import { isUebung } from '../../einsatz/einsatzart';
import { serverJetzt, serverJetztMs } from '../../offline/serveruhr';

/** Was der Kopf des Lageplans nennt; die Seite weiß es, der Hook liest es erst bei der Aufnahme. */
export interface LageplanKopf {
  einsatz: DruckEinsatz;
  /** Name der aktiven Kartenansicht; `null` ohne gespeicherte Ansicht. */
  ansicht: string | null;
  /** Kartengrundlage, wie sie die Segmentleiste nennt. */
  grundlage: string | null;
  /** ISO-Stand: gesicherter Stand oder Datenstand; `null` = Zeitpunkt der Aufnahme. */
  stand: string | null;
}

/** Ein Blatt zum Drucken: das Bild als Objekt-URL plus alles, was darunter steht. */
export interface LageplanBlatt {
  bildUrl: string;
  /** Maße, Maßstab und Peilung des Ausschnitts. */
  aufnahme: KartenAufnahme;
  einsatz: LageplanKopf['einsatz'];
  zeilen: { etikett: string; wert: string }[];
  legende: LageplanLegende;
}

/** Die Anlage: fertiges Bild und der Stand, der darin steht. */
export interface LageplanAnlage {
  datei: Blob;
  standAt: string;
}

/** Quellen der Legende ohne die Uhr: sie liest der Hook beim Aufnehmen. */
export type LageplanQuellen = Omit<LegendenQuellen, 'jetztMs'>;

/** Gründe ohne Servermeldung, im Hinweis über der Karte bzw. im Dialog. */
export const KARTENBILD_FEHLT = 'Kartenbild nicht aufgenommen';

/** Die Anlage entstand ohne Bild; `message` ist der Grund, den der Dialog nennt. */
export class KeinKartenbild extends Error {}

function kopfZeilen(kopf: LageplanKopf, stand: string, dtg: (iso: string) => string) {
  return [
    { etikett: 'Stand', wert: dtg(stand) },
    ...(kopf.ansicht ? [{ etikett: 'Ansicht', wert: kopf.ansicht }] : []),
    ...(kopf.grundlage ? [{ etikett: 'Kartengrundlage', wert: kopf.grundlage }] : []),
  ];
}

/**
 * „Lageplan · Hochwasser Musterstadt (2026-014)“ — der Titel im Bild der Anlage. Eine Übung steht
 * vorn („ÜBUNG · Lageplan · …“, LLH-1725): das Bild wird heruntergeladen und weitergegeben, ohne
 * Rahmen und ohne Druckkopf.
 */
export function anlagenTitel(einsatz: LageplanKopf['einsatz']): string {
  const nummer = einsatz.einsatznummer_intern ? ` (${einsatz.einsatznummer_intern})` : '';
  const titel = `Lageplan · ${einsatz.bezeichnung}${nummer}`;
  return isUebung(einsatz) ? `ÜBUNG · ${titel}` : titel;
}

function vorladen(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  return typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve();
}

/**
 * Lageplan der Lagekarte (LLH-1051, Spec `lagekarte-druck`): nimmt den Ausschnitt auf Wahl auf.
 *
 * - `vorbereitenDruck` für `useDruckNebenwege`: Aufnahme, Bild geladen, dann steht das Blatt
 *   (`blatt`) und die Seite hängt die Druckwurzel ein. Nach `afterprint` geht es wieder: ein
 *   späteres Strg+P druckt nie ein altes Bild.
 * - `erstelleAnlage` für den Dialog „Als Anlage an …“: dasselbe als ganzes PNG-Blatt.
 *
 * Kopf und Legende liest der Hook über Refs erst bei der Aufnahme: sie gehören zum Bild dieses
 * Augenblicks, nicht zum Render davor. Ihre Zeiten stehen in der gewählten Schreibweise
 * (LLH-2435, Vorgabe die des Einsatzes), nie in der Wahl am Gerät: Blatt und Anlage gehen nach
 * außen, und die Anlage ist ein fertiges Bild.
 */
export function useLageplan({
  kartenRef,
  kopf,
  quellen,
  beginneHandlung,
}: {
  kartenRef: RefObject<KartenHandle | null>;
  kopf: LageplanKopf | null;
  quellen: LageplanQuellen;
  beginneHandlung: BeginneKartenHandlung;
}) {
  const { konventionenOhneGeraet: konventionen } = useAnzeigeKonventionen();
  const [blatt, setBlatt] = useState<LageplanBlatt | null>(null);
  const kopfRef = useRef(kopf);
  kopfRef.current = kopf;
  const quellenRef = useRef(quellen);
  quellenRef.current = quellen;
  const konventionenRef = useRef(konventionen);
  konventionenRef.current = konventionen;

  useEffect(() => {
    if (!blatt) return;
    const raeume = () => setBlatt(null);
    window.addEventListener('afterprint', raeume);
    return () => {
      window.removeEventListener('afterprint', raeume);
      URL.revokeObjectURL(blatt.bildUrl);
    };
  }, [blatt]);

  const nimmAuf = useCallback(
    async (wahl: Schreibweise) => {
      const k = kopfRef.current;
      if (!k) return null;
      const aufnahme = (await kartenRef.current?.nimmBildAuf()) ?? null;
      if (!aufnahme) return null;
      const konv = {
        ...konventionenRef.current,
        zeitdarstellung: aufgeloesteSchreibweise(wahl, konventionenRef.current.zeitdarstellung),
      };
      // Serveruhr (LLH-2417): Stand und Alter in der Legende stehen neben Serverzeitpunkten.
      const stand = k.stand ?? serverJetzt().toISOString();
      const legende = lageplanLegende({
        ...quellenRef.current,
        zeitKurz: (iso) => zeitKurz(iso, konv),
        jetztMs: serverJetztMs(),
      });
      const zeilen = kopfZeilen(k, stand, (iso) => zeitpunkt(iso, konv));
      return { aufnahme, stand, legende, zeilen, einsatz: k.einsatz };
    },
    [kartenRef],
  );

  // Ohne Kartengrafik kann kein Bild entstehen (LLH-1353): der Grund nennt den Zustand der Fläche.
  const grundOhneBild = useCallback(
    () =>
      kartenRef.current?.isDarstellbar() === false ? KARTE_NICHT_DARSTELLBAR : KARTENBILD_FEHLT,
    [kartenRef],
  );

  const vorbereitenDruck = useCallback(
    async (wahl: Schreibweise = 'einsatz'): Promise<boolean> => {
      const grund = grundOhneBild();
      const melde = beginneHandlung('lageplan-druck', 'Lageplan nicht gedruckt', grund);
      const auf = await nimmAuf(wahl);
      const bild = auf ? await setzeKartenbild(auf.aufnahme) : null;
      if (!auf || !bild) {
        melde(new Error(grund));
        return false;
      }
      const bildUrl = URL.createObjectURL(bild);
      await vorladen(bildUrl);
      setBlatt({
        bildUrl,
        aufnahme: auf.aufnahme,
        einsatz: auf.einsatz,
        zeilen: auf.zeilen,
        legende: auf.legende,
      });
      return true;
    },
    [beginneHandlung, nimmAuf, grundOhneBild],
  );

  /** Scheitert ohne Bild mit `KeinKartenbild`, dessen Text der Dialog als Grund zeigt. */
  const erstelleAnlage = useCallback(
    async (wahl: Schreibweise = 'einsatz'): Promise<LageplanAnlage> => {
      const grund = grundOhneBild();
      const auf = await nimmAuf(wahl);
      if (!auf) throw new KeinKartenbild(grund);
      const datei = await setzeLageplanAnlage({
        aufnahme: auf.aufnahme,
        titel: anlagenTitel(auf.einsatz),
        zeilen: auf.zeilen.map((z) => (z.etikett === 'Stand' ? `Stand ${z.wert}` : z.wert)),
        legende: auf.legende,
      });
      if (!datei) throw new KeinKartenbild(grund);
      return { datei, standAt: auf.stand };
    },
    [nimmAuf, grundOhneBild],
  );

  return { blatt, vorbereitenDruck, erstelleAnlage };
}
