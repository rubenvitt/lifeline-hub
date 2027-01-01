import type { Person } from '../../api/types';
import type { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import type { useHandlung } from '../kraefte/useHandlung';
import type { PersonSchritte } from './usePersonSchritte';

/** Worunter steht, was jemand an einer Person begonnen hat, gleich mit welchen Filtern sie aufging. */
export const handlungZiel = (
  einsatzId: number,
  personId: number,
  handlung: 'notiz' | 'verbleib' | 'uebergabe' | 'hilfsstelle',
) => `einsatz-${einsatzId}/betroffen-${personId}/${handlung}`;

/** Was an einer Person gerade geht. */
export interface BlickLage {
  /** Warum an ihr niemand etwas eintragen kann: „R-009 ist abgemeldet“. Dann fehlen die Handlungen ganz. */
  sperre: string | null;
  /** Ob jemand hier schreiben darf, steht noch nicht fest. */
  isLadend: boolean;
  ohneNetz: boolean;
  /** Der Einsatz ist hier ein Spiegel: Was hinausgeht, ist ein Antrag. */
  isAntrag: boolean;
  /** Warum gerade nicht geht, was sich weder vormerken noch beantragen lässt. */
  direktSperre?: string;
  /** Dasselbe für die Hilfsstelle: Sie braucht beide Module. */
  uhsSperre?: string;
}

/** Was jede Handlung des Seitenblicks braucht. */
export interface HandlungArgs {
  einsatzId: number;
  person: Person;
  lage: BlickLage;
  schritte: PersonSchritte;
  handlung: ReturnType<typeof useHandlung>;
  /** Eben geöffnet oder verrutscht: So lange nimmt nichts einen Druck an. */
  riegel: ReturnType<typeof useBestaetigungsRiegel>;
  /** Sie steht gerade da. */
  isOffen: boolean;
  /** Ein Versuch ist zu Ende. */
  onEnde: (isGelungen: boolean) => void;
}

/** Was mit dem Druck geschieht, wenn der Server es nicht gleich bekommt. */
export const eintragVerb = ({
  ohneNetz,
  isAntrag,
}: BlickLage): 'beantragen' | 'vormerken' | null =>
  isAntrag ? 'beantragen' : ohneNetz ? 'vormerken' : null;

export const INS_TAGEBUCH = 'Kommt ins Tagebuch.';
export const NICHT_INS_TAGEBUCH = 'Kommt nicht ins Tagebuch.';
