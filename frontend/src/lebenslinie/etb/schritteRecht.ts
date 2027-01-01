import type { EinsatzAnzeige, EtbEintragAnzeige, ModulFreigaben } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { istKeyFreigegeben } from '../../einsatz/modulRegistry';
import {
  darfImEinsatzSchreiben,
  darfZielmodulSchreiben,
  hatModulrecht,
  isEinsatzGesperrt,
} from '../../einsatz/schreibrecht';
import { darfBerichtigen } from '../../etb/berichtigen';

interface Person {
  benutzerId: number | null;
  /** Hat der Rahmen hier „Eintragen“? */
  hasEintragen: boolean;
  /** Ein gekoppeltes Gerät schreibt nicht in andere Module. */
  darfFremdeModule: boolean;
}

/** Was die Person an diesem Eintrag auslösen darf: Was der Server ablehnte, steht nicht da. */
export interface SchritteRecht {
  berichtigen: boolean;
  auftrag: boolean;
  erinnerung: boolean;
  /** Warum gerade etwas fehlt, das die Person sonst dürfte: „Nur lesen, Einsatz abgeschlossen.“ */
  satz: string | null;
}

const KEINS: SchritteRecht = { berichtigen: false, auftrag: false, erinnerung: false, satz: null };

export function buildSchritteRecht(
  einsatz: EinsatzAnzeige | undefined,
  freigaben: ModulFreigaben | undefined,
  eintrag: EtbEintragAnzeige,
  { benutzerId, hasEintragen, darfFremdeModule }: Person,
): SchritteRecht {
  if (!einsatz) return KEINS;
  const berichtigen = hasEintragen && darfBerichtigen(einsatz, eintrag, benutzerId);
  if (isEinsatzGesperrt(einsatz)) {
    const grund = einsatzRechteGrund(einsatz, 'etb');
    const durfte = hatModulrecht(einsatz, 'etb') || hatModulrecht(einsatz, 'erinnerungen');
    const satz = berichtigen
      ? `Auftrag und Erinnerung gehen hier nicht, ${grund}.`
      : `Nur lesen, ${grund}.`;
    return { ...KEINS, berichtigen, satz: durfte ? satz : null };
  }
  return {
    berichtigen,
    auftrag:
      darfFremdeModule &&
      darfImEinsatzSchreiben(einsatz, 'etb') &&
      // Solange die Freigaben laden, fehlt die Taste, statt gleich wieder zu verschwinden.
      freigaben !== undefined &&
      darfZielmodulSchreiben(einsatz, 'auftraege', freigaben),
    erinnerung:
      darfFremdeModule &&
      istKeyFreigegeben('erinnerungen', freigaben) &&
      darfZielmodulSchreiben(einsatz, 'erinnerungen', freigaben),
    satz: null,
  };
}

/**
 * Etwas Abgelehntes erneut senden: Es fehlt, wo jemand nie eintragen durfte, und sagt im gesperrten
 * Einsatz, warum es gerade nicht geht.
 */
export function buildErneutRecht(
  einsatz: EinsatzAnzeige | undefined,
  hasEintragen: boolean,
): { darf: boolean; gesperrt?: string } {
  if (hasEintragen) return { darf: true };
  if (!einsatz || !isEinsatzGesperrt(einsatz) || !hatModulrecht(einsatz, 'etb', 'record'))
    return { darf: false };
  return { darf: true, gesperrt: einsatzRechteGrund(einsatz, 'etb') };
}
