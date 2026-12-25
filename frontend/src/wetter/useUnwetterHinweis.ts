import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { spieleAlarmTon } from '../alarm/alarmTon';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { FRAME_QUERY } from '../api/frameQuery';
import { ladeEinstellungen } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { BenutzerAnzeige, ModulFreigaben } from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { darfZaehlerZeigen } from '../einsatz/useModulZaehler';
import {
  erkenneNeue,
  forgetWarnungen,
  hasWarnungenAndererOrt,
  paarSchluessel,
  unwetterHinweisText,
  unwetterLage,
} from './unwetter';
import { ladeGedaechtnis, speichereGedaechtnis } from './unwetterGedaechtnis';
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

  useEffect(() => {
    if (!aktiv || benutzerId == null || !data || !konventionenBereit) return;
    // Serveruhr (LLH-2417): Beginn und Ende der Warnungen kommen von der Quelle.
    const jetzt = serverJetztMs();
    const gemerkt = ladeGedaechtnis(benutzerId, einsatzId);
    const lage = unwetterLage(data.warnungen, jetzt);
    if (!lage) {
      // Ohne verwertbaren Stand bleibt auch das Gedächtnis unberührt: eine Lücke ist kein „weg". Nur
      // wo der Einsatzort fehlt oder verlegt ist, gelten die Warnungen des alten nicht mehr.
      const isOrtWeg =
        data.warnungen.zustand === 'kein_ort'
          ? Object.values(gemerkt).some((e) => e.warnungen)
          : !!data.ort_marke && hasWarnungenAndererOrt(gemerkt, data.ort_marke);
      if (isOrtWeg) speichereGedaechtnis(benutzerId, einsatzId, forgetWarnungen(gemerkt));
      return;
    }
    const ergebnis = erkenneNeue(
      gemerkt,
      [...lage.giltJetzt, ...lage.angekuendigt],
      jetzt,
      data.ort_marke,
    );
    speichereGedaechtnis(benutzerId, einsatzId, ergebnis.gedaechtnis);
    if (!ergebnis.neu) return;
    spieleAlarmTon('alarm');
    window.dispatchEvent(
      new CustomEvent('lfh:unwetter-alarm', {
        detail: {
          schluessel: paarSchluessel(ergebnis.neu),
          ...unwetterHinweisText(ergebnis.neu, ergebnis.weitere, jetzt, konventionen),
        },
      }),
    );
    // Die Konventionen formen nur den Text; ein Wechsel ist kein neuer Stand.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [aktiv, benutzerId, einsatzId, data, konventionenBereit]);
}
