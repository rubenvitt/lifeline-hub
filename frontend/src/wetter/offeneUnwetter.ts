import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { geladeneDaten } from '../api/abrufZustand';
import { FRAME_QUERY } from '../api/frameQuery';
import type { ModulFreigaben, WetterAnzeige } from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { useAuthOptional } from '../auth/AuthContext';
import { darfZaehlerZeigen } from '../einsatz/useModulZaehler';
import {
  istUnwetter,
  paarSchluessel,
  unwetterHinweisText,
  unwetterLage,
  WARNSTUFE_RANG,
} from './unwetter';
import { isUngesehen, markUnwetterGesehen, useUnwetterGedaechtnis } from './unwetterGedaechtnis';
import { teileWarnungen } from './wetterStand';

/** „Gesehen“ am Unwetter dieses Einsatzes, für das angemeldete Konto. */
export function useUnwetterGesehen(einsatzId: number): () => void {
  const benutzerId = useAuthOptional()?.benutzer?.id;
  return () => {
    if (benutzerId !== undefined) markUnwetterGesehen(benutzerId, einsatzId);
  };
}

type WarnTeil = WetterAnzeige['warnungen'];

export interface OffenesUnwetter {
  text: string;
  /** Wann es zuletzt gerufen hat, sonst Beginn der Warnung; Millisekunden. */
  seitUm: number;
  isGesehen: boolean;
  /** Wann „Gesehen“ gedrückt wurde, wenn es dieser Browser weiß. */
  gesehenUm?: number;
}

/**
 * Die Unwetterwarnungen am Einsatzort als EIN offener Alarm (Spec Lebenslinie, Regel 22). Der Server
 * kennt ihn nicht: Er beginnt und endet mit den Warnungen der Wetterabfrage, „Gesehen“ beendet ihn
 * nicht. `null` heißt: keine Warnung bekannt.
 *
 * Ein unbekannter Stand (Ausfall der Quelle, zu alt) beendet nichts: Dann gelten die zuletzt
 * bekannten Warnungen bis zu ihrem eigenen Ende. Nach einem Neuladen während eines Ausfalls kennt
 * dieser Tab keine; das sagt dort die Wetterseite.
 */
export function useOffenesUnwetter(
  einsatzId: number,
  freigaben: ModulFreigaben | undefined,
  jetzt: number,
): OffenesUnwetter | null {
  const { konventionen } = useAnzeigeKonventionen();
  const isFrei = darfZaehlerZeigen('wetter-pegel', freigaben);
  const wetter = useQuery({ ...FRAME_QUERY, ...wetterAbfrage(einsatzId), enabled: isFrei });
  const teil = isFrei ? geladeneDaten(wetter)?.warnungen : undefined;
  const [bekannt, setBekannt] = useState<WarnTeil>();
  const isBekannt = teil?.zustand === 'kein_ort' || unwetterLage(teil, jetzt) !== null;
  if (isBekannt && teil !== bekannt) setBekannt(teil);

  const gedaechtnis = useUnwetterGedaechtnis(useAuthOptional()?.benutzer?.id, einsatzId);
  const warnungen = useMemo(
    () => (bekannt?.daten ?? []).filter((w) => istUnwetter(w.stufe)),
    [bekannt],
  );
  if (!isFrei) return null;
  const { giltJetzt, angekuendigt } = teileWarnungen(warnungen, jetzt);
  const offen = [...giltJetzt, ...angekuendigt].sort(
    (a, b) => WARNSTUFE_RANG[b.stufe] - WARNSTUFE_RANG[a.stufe],
  );
  if (offen.length === 0) return null;
  const paare = [...new Set(offen.map(paarSchluessel))];
  const { titel, beschreibung } = unwetterHinweisText(
    offen[0],
    paare.length - 1,
    jetzt,
    konventionen,
  );
  const gemerkt = Object.values(gedaechtnis);
  const rufe = gemerkt.flatMap((e) => e.gerufenUm ?? []);
  const quittiert = gemerkt.flatMap((e) => e.quittiertUm ?? []);
  const beginn = Date.parse(offen[0].beginn ?? '');
  const isGesehen = !paare.some((p) => isUngesehen(gedaechtnis[p]));
  return {
    text: `${titel}: ${beschreibung}`,
    seitUm: rufe.length > 0 ? Math.max(...rufe) : Number.isFinite(beginn) ? beginn : jetzt,
    isGesehen,
    gesehenUm: isGesehen && quittiert.length > 0 ? Math.max(...quittiert) : undefined,
  };
}
