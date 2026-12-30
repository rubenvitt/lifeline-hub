import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { FRAME_FAILURES, FRAME_QUERY, useFailures } from '../api/frameQuery';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben, WetterWarnstufe } from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { useAuthOptional } from '../auth/AuthContext';
import { darfZaehlerZeigen } from '../einsatz/useModulZaehler';
import {
  isUngesehen,
  paarSchluessel,
  unwetterHinweisText,
  unwetterLage,
  WARNSTUFE_RANG,
  type GemerkteWarnung,
  type UnwetterGedaechtnis,
} from './unwetter';
import { markUnwetterGesehen, useUnwetterGedaechtnis } from './unwetterGedaechtnis';
import { readWarnstand, type Warnstand } from './warnstand';
import { useOrtsstand } from './useOrtsstand';
import { teileWarnungen } from './wetterStand';

/** „Gesehen“ am Unwetter dieses Einsatzes, für das angemeldete Konto. */
export function useUnwetterGesehen(einsatzId: number): () => void {
  const benutzerId = useAuthOptional()?.benutzer?.id;
  return () => {
    if (benutzerId !== undefined) markUnwetterGesehen(benutzerId, einsatzId);
  };
}

export interface OffenesUnwetter {
  text: string;
  /** Wann es zuletzt gerufen hat, sonst Beginn der Warnung; Millisekunden. */
  seitUm: number;
  isGesehen: boolean;
  /** Wann „Gesehen“ gedrückt wurde, wenn es dieser Browser weiß. */
  gesehenUm?: number;
}

export interface Unwetterstand {
  /** `null`: keine Warnung bekannt. Ruhe heißt das nur bei `bekannt`. */
  unwetter: OffenesUnwetter | null;
  /**
   * `bekannt` ist auch, wo es keine Warnungen gibt: ohne Einsatzort und ohne das Modul.
   * `abgeschaltet`: Der Server bekommt keine (LLH-2680).
   */
  warnstand: Warnstand;
  reload: () => void;
}

/**
 * Die Unwetterwarnungen am Einsatzort als EIN offener Alarm (Spec Lebenslinie, Regel 22). Der Server
 * kennt ihn nicht: Er beginnt und endet mit den Warnungen der Wetterabfrage, „Gesehen“ beendet ihn
 * nicht.
 *
 * Ein unbekannter Stand (Ausfall der Quelle, zu alt, nicht abrufbar) beendet nichts: Dann gelten die
 * gemerkten Warnungen bis zu ihrem eigenen Ende, auch nach einem Neuladen
 * (`unwetterGedaechtnis.ts`, geschrieben von `useUnwetterHinweis`). Ein Gerät ohne Gemerktes kennt
 * keine und sagt das über `warnstand`.
 */
export function useOffenesUnwetter(
  einsatzId: number,
  freigaben: ModulFreigaben | undefined,
  jetzt: number,
): Unwetterstand {
  const { konventionen } = useAnzeigeKonventionen();
  const isFrei = darfZaehlerZeigen('wetter-pegel', freigaben);
  const wetter = useQuery({ ...FRAME_QUERY, ...wetterAbfrage(einsatzId), enabled: isFrei });
  const isGescheitert = useFailures(einsatzKeys.wetter(einsatzId)) >= FRAME_FAILURES;
  // Nach den Freigaben fragt niemand im Takt: Schon der erste Fehlschlag bleibt stehen.
  const isModulGescheitert = useFailures(einsatzKeys.modulFreigaben(einsatzId)) > 0;
  const gedaechtnis = useUnwetterGedaechtnis(useAuthOptional()?.benutzer?.id, einsatzId);
  const qc = useQueryClient();
  const reload = () => {
    if (isFrei) void wetter.refetch();
    // Ohne sie fragt niemand nach dem Wetter.
    if (!freigaben)
      void qc.refetchQueries({ queryKey: einsatzKeys.modulFreigaben(einsatzId), exact: true });
  };
  // Eine Antwort von vor der letzten Verlegung ist keine.
  const { teil } = useOrtsstand(einsatzId, wetter.data);
  const modul = freigaben
    ? isFrei
      ? 'frei'
      : 'gesperrt'
    : isModulGescheitert
      ? 'gescheitert'
      : 'laedt';
  const warnstand = readWarnstand({ modul, teil, isGescheitert }, jetzt);
  // Ohne Internet (LLH-2680) kommt keine Warnung mehr; auch eine gemerkte endet nie von selbst.
  if (modul === 'gesperrt' || teil?.zustand === 'kein_ort' || warnstand === 'abgeschaltet')
    return { unwetter: null, warnstand, reload };

  // Auch nach einem Fehlversuch: Der Stand trägt seine eigene Zeit und gilt höchstens sechs Stunden.
  const lage = unwetterLage(teil, jetzt) ?? teileWarnungen(gemerkteWarnungen(gedaechtnis), jetzt);
  return {
    unwetter: buildUnwetter(
      [...lage.giltJetzt, ...lage.angekuendigt],
      gedaechtnis,
      jetzt,
      konventionen,
    ),
    warnstand,
    reload,
  };
}

type Warnung = GemerkteWarnung & { stufe: WetterWarnstufe };

function buildUnwetter(
  warnungen: readonly Warnung[],
  gedaechtnis: UnwetterGedaechtnis,
  jetzt: number,
  konventionen: AnzeigeKonventionen,
): OffenesUnwetter | null {
  const offen = [...warnungen].sort((a, b) => WARNSTUFE_RANG[b.stufe] - WARNSTUFE_RANG[a.stufe]);
  if (offen.length === 0) return null;
  const paare = [...new Set(offen.map(paarSchluessel))];
  const weitere = paare.length - 1;
  const { titel, beschreibung } = unwetterHinweisText(offen[0], weitere, jetzt, konventionen);
  const gemerkt = Object.values(gedaechtnis);
  const rufe = gemerkt.flatMap((e) => e.gerufenUm ?? []);
  const quittiert = gemerkt.flatMap((e) => e.quittiertUm ?? []);
  const beginn = Date.parse(offen[0].beginn ?? '');
  // Eine eben herabgestufte Warnung steht erst nach diesem Bild im Gedächtnis.
  const isGesehen = !paare.some((p) =>
    gedaechtnis[p] ? isUngesehen(gedaechtnis[p]) : gemerkt.some(isUngesehen),
  );
  return {
    text: `${titel}: ${beschreibung}`,
    seitUm: rufe.length > 0 ? Math.max(...rufe) : Number.isFinite(beginn) ? beginn : jetzt,
    isGesehen,
    gesehenUm: isGesehen && quittiert.length > 0 ? Math.max(...quittiert) : undefined,
  };
}

const gemerkteWarnungen = (gedaechtnis: UnwetterGedaechtnis): Warnung[] =>
  Object.values(gedaechtnis).flatMap(({ stufe, warnungen = [] }) =>
    warnungen.map((w) => ({ ...w, stufe })),
  );
