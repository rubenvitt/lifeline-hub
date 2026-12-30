import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { spieleAlarmTon } from '../alarm/alarmTon';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { FRAME_FAILURES, FRAME_QUERY, useFailures } from '../api/frameQuery';
import { ladeEinstellungen } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { BenutzerAnzeige, ModulFreigaben } from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { darfZaehlerZeigen } from '../einsatz/useModulZaehler';
import {
  erkenneNeue,
  leaveAltenOrt,
  paarSchluessel,
  unwetterHinweisText,
  unwetterLage,
  type Ortslage,
} from './unwetter';
import { useOrtsstand } from './useOrtsstand';
import { laesstVerdecktNichtHaengen, unwetterTakt } from './unwetterTakt';
import { clearWarnungen, ladeGedaechtnis, speichereGedaechtnis } from './unwetterGedaechtnis';
import { serverJetztMs } from '../offline/serveruhr';

interface Args {
  einsatzId: number;
  benutzer: BenutzerAnzeige | null;
  freigaben?: ModulFreigaben;
}

/**
 * Erkennt im Einsatzrahmen eine NEUE Unwetterwarnung am Einsatzort und meldet sie der
 * AlarmZentrale (LFH-663, `openspec/changes/archive/2026-10-01-lfh-663-unwetterwarnung-alarmbudget/design.md`
 * D2/D6). Kein Live-Ereignis: die Quelle ist extern, der Rahmen fragt nach — dieselbe Abfrage wie
 * Modulseite und Modulzähler, also kein zusätzlicher Abruf.
 *
 * Seit LLH-1425 ein Alarm (Katalog LLH-1142 E1: Unwetter-Warnstufe rot, also `schwer` und
 * darüber, `unwetter.ts`; geringere Stufen meldet der Rahmen gar nicht): lauter Ton (`alarm`) und
 * Fenster-Ereignis `lfh:unwetter-alarm`, Ton beim Auslöser, Alarm im gemeinsamen Budget der
 * AlarmZentrale. Ein Alarm lässt sich nicht abschalten; ein gespeichertes „Unwetterwarnung aus“
 * aus der Zeit, als sie ein Hinweis war, wirkt nicht mehr. „Neu" entscheidet `erkenneNeue` gegen
 * das Gedächtnis je Person und Einsatz; es wird im selben synchronen Zug gelesen und geschrieben,
 * damit Tabs desselben Browsers nicht doppelt melden.
 *
 * Wird der Einsatzort gesetzt oder verlegt, fragt er sofort nach. Was für den alten Ort gemerkt ist
 * oder rief, endet mit der Antwort für den neuen, spätestens wenn der Abruf als gescheitert gilt
 * (`leaveAltenOrt`; der Ruf über `lfh:unwetter-ort`).
 */
export function useUnwetterHinweis({ einsatzId, benutzer, freigaben }: Args): void {
  // Nur bei bekannter Freigabe des Servers (LFH-669): unbekannte Freigaben geben nichts frei, ein
  // ausgeblendetes oder gesperrtes Modul bekommt keine Anfrage.
  const aktiv = benutzer != null && darfZaehlerZeigen('wetter-pegel', freigaben);
  // Auch im verdeckten Tab nachfragen: genau dort trägt die Desktop-Meldung den Hinweis.
  const { data } = useQuery({
    ...FRAME_QUERY,
    ...wetterAbfrage(einsatzId),
    enabled: aktiv,
    refetchIntervalInBackground: true,
    // Nach altem Stand oder Ausfall einmal kurz nachfragen (LLH-2683).
    refetchInterval: unwetterTakt,
  });
  // Dasselbe Cache-Fach wie der `EinsatzAnzeigeProvider`: der Text entsteht erst, wenn Zeitzone
  // und Zeitformat des Einsatzes feststehen (oder ihr Abruf gescheitert ist).
  const einstellungen = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });
  const konventionenBereit = einstellungen.isSuccess || einstellungen.isError;
  const { konventionen } = useAnzeigeKonventionen();
  const benutzerId = benutzer?.id;
  const { teil, ortSeit, isVeraltet } = useOrtsstand(einsatzId, data);
  const isGescheitert = useFailures(einsatzKeys.wetter(einsatzId)) >= FRAME_FAILURES;
  const qc = useQueryClient();

  // Verdeckt hängt der Takt sonst an einem angehaltenen Wiederholversuch (LLH-2683).
  useEffect(() => {
    if (!aktiv) return;
    const queryKey = einsatzKeys.wetter(einsatzId);
    return laesstVerdecktNichtHaengen(qc, () => qc.getQueryCache().find({ queryKey, exact: true }));
  }, [aktiv, qc, einsatzId]);

  // Je Verlegung einmal: Hinkt die Antwort weiter hinterher, bleibt es beim Takt.
  useEffect(() => {
    if (aktiv && isVeraltet) void qc.invalidateQueries({ queryKey: einsatzKeys.wetter(einsatzId) });
  }, [aktiv, isVeraltet, ortSeit, qc, einsatzId]);

  const isEntzogen = benutzerId != null && !!freigaben && !aktiv;
  useEffect(() => {
    if (isEntzogen) clearWarnungen((s) => s.benutzerId === benutzerId && s.einsatzId === einsatzId);
  }, [isEntzogen, benutzerId, einsatzId]);

  useEffect(() => {
    if (!aktiv || benutzerId == null || (!teil && !isGescheitert)) return;
    const lage = unwetterLage(teil, serverJetztMs());
    const ortslage: Ortslage = {
      ortSeit,
      isOhneOrt: teil?.zustand === 'kein_ort',
      paare: lage ? [...lage.giltJetzt, ...lage.angekuendigt].map(paarSchluessel) : [],
    };
    const alt = ladeGedaechtnis(benutzerId, einsatzId);
    const neu = leaveAltenOrt(alt, ortslage);
    if (neu !== alt) speichereGedaechtnis(benutzerId, einsatzId, neu);
    window.dispatchEvent(new CustomEvent('lfh:unwetter-ort', { detail: ortslage }));
  }, [aktiv, benutzerId, einsatzId, teil, ortSeit, isGescheitert]);

  useEffect(() => {
    if (!aktiv || benutzerId == null || !teil || !konventionenBereit) return;
    // Serveruhr (LLH-2417): Beginn und Ende der Warnungen kommen von der Quelle.
    const jetzt = serverJetztMs();
    const lage = unwetterLage(teil, jetzt);
    // Ohne verwertbaren Stand bleibt auch das Gedächtnis unberührt: eine Lücke ist kein „weg".
    if (!lage) return;
    const ergebnis = erkenneNeue(
      ladeGedaechtnis(benutzerId, einsatzId),
      [...lage.giltJetzt, ...lage.angekuendigt],
      jetzt,
      ortSeit,
    );
    speichereGedaechtnis(benutzerId, einsatzId, ergebnis.gedaechtnis);
    if (!ergebnis.neu) return;
    // Je Warnung einmal im Arbeitsplatz (LLH-2728).
    spieleAlarmTon('alarm', `unwetter-${einsatzId}-${paarSchluessel(ergebnis.neu)}`);
    window.dispatchEvent(
      new CustomEvent('lfh:unwetter-alarm', {
        detail: {
          schluessel: paarSchluessel(ergebnis.neu),
          ortSeit,
          ...unwetterHinweisText(ergebnis.neu, ergebnis.weitere, jetzt, konventionen),
        },
      }),
    );
    // Die Konventionen formen nur den Text; ein Wechsel ist kein neuer Stand.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [aktiv, benutzerId, einsatzId, data, teil, konventionenBereit]);
}
