import type { EinsatzAnzeige, Meldung, ModulFreigaben } from '../../api/types';
import {
  istKeyFreigegeben,
  istSprungGesperrt,
  KEINE_BERECHTIGUNG,
} from '../../einsatz/modulRegistry';
import {
  darfImEinsatzSchreiben,
  darfMeldungKorrigieren,
  darfZielmodulSchreiben,
  nurErfassen,
} from '../../einsatz/schreibrecht';

/** Was die Person an dieser Meldung auslösen darf. Ein Text ist der Grund, warum etwas gesperrt ist. */
export interface FolgenRecht {
  /** Folgen auslösen: in die Lage, Auftrag, Patient. Ohne es fehlen die Tasten ganz. */
  darf: boolean;
  darfBerichtigen: boolean;
  isOhneLagemeldung: boolean;
  erteilen?: string;
  /** Verknüpfen und lösen ändert nur den Verweis: Dort genügt die Freigabe. */
  zuordnen?: string;
  patient?: string;
  /** Hängt am Recht in den Erinnerungen: Auch wer Meldungen nur liest, lässt sich erinnern. */
  darfErinnern: boolean;
  /** Einheiten übernehmen, sonst höchstens zu ihnen gehen. */
  einheiten: 'schreiben' | 'lesen' | null;
  darfAbweisen: boolean;
  /** Module, in die ein Verweis führen darf. */
  isOffen: (modul: 'auftraege' | 'etb' | 'lagemeldungen' | 'personen' | 'lagekarte') => boolean;
}

export function buildFolgenRecht(
  einsatz: EinsatzAnzeige | undefined,
  freigaben: ModulFreigaben | undefined,
  m: Meldung,
  benutzerId: number | undefined,
  /** Ein gekoppeltes Gerät springt nicht in andere Module. */
  darfFremdeModule: boolean,
): FolgenRecht {
  const isOffen = (modul: string) => darfFremdeModule && !istSprungGesperrt(modul, freigaben);
  if (!einsatz)
    return {
      darf: false,
      darfBerichtigen: false,
      isOhneLagemeldung: true,
      darfErinnern: false,
      einheiten: null,
      darfAbweisen: false,
      isOffen,
    };
  const grund = (isFrei: boolean) => (isFrei ? undefined : KEINE_BERECHTIGUNG);
  return {
    darf: darfImEinsatzSchreiben(einsatz, 'meldungen'),
    darfBerichtigen: darfMeldungKorrigieren(einsatz, m, benutzerId),
    isOhneLagemeldung: nurErfassen(einsatz, 'meldungen'),
    erteilen: grund(darfFremdeModule && darfZielmodulSchreiben(einsatz, 'auftraege', freigaben)),
    zuordnen: grund(!istSprungGesperrt('auftraege', freigaben)),
    patient: grund(darfZielmodulSchreiben(einsatz, 'personen', freigaben)),
    darfErinnern:
      darfFremdeModule &&
      darfZielmodulSchreiben(einsatz, 'erinnerungen', freigaben) &&
      istKeyFreigegeben('erinnerungen', freigaben),
    einheiten: !isOffen('einheiten')
      ? null
      : darfImEinsatzSchreiben(einsatz, 'einheiten')
        ? 'schreiben'
        : 'lesen',
    darfAbweisen: darfZielmodulSchreiben(einsatz, 'fahrzeuge', freigaben),
    isOffen,
  };
}
