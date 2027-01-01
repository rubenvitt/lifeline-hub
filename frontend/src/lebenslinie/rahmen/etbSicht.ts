import type { EtbEintragAnzeige } from '../../api/types';
import { useQuittung } from '../bausteine';

/** Der Eintrag steht nicht, wo die Person hinsieht: wo stattdessen, und der Weg dorthin. */
interface AusserSicht {
  /** „außerhalb des Filters“ */
  wo: string;
  show: () => void;
}

/**
 * Ob ein eben angenommener Eintrag in der Ansicht steht. `null` sofort: Er steht da. Als Versprechen, wo
 * erst der Server es sagen kann; auch dort `null`, wenn er nicht antwortet.
 */
type Pruefung = (eintrag: EtbEintragAnzeige) => Promise<AusserSicht | null> | null;

/**
 * Das offene Tagebuch. Auf Modulebene, denn „Eintragen“ steht im Rahmen, über der Seite, und eine
 * Antwort kommt auch, wenn jemand sie schon verlassen hat.
 */
let offen: { einsatzId: number; pruefe: Pruefung } | null = null;

/** Meldet das Tagebuch an, bis das Ergebnis gerufen wird. */
export function registerEtbSicht(einsatzId: number, pruefe: Pruefung): () => void {
  const eigene = { einsatzId, pruefe };
  offen = eigene;
  return () => {
    if (offen === eigene) offen = null;
  };
}

/**
 * Bestätigt einen angenommenen Eintrag. Steht er außerhalb dessen, was das offene Tagebuch zeigt, nennt
 * die Quittung ihn dort und bietet „Ansehen“ an, sonst `handlung`. Bis das feststeht, hat sie keine
 * Taste: Eine, die unter dem Finger zu einer anderen wird, träfe das Falsche.
 */
export function useEintragQuittung() {
  const melde = useQuittung();
  return (
    einsatzId: number,
    eintrag: EtbEintragAnzeige,
    text: string,
    handlung?: { text: string; onClick: () => void },
  ): void => {
    const antwort = offen?.einsatzId === einsatzId ? offen.pruefe(eintrag) : null;
    if (!antwort) return melde({ text, handlung });
    melde({ text });
    void antwort
      .catch(() => null)
      .then((ausser) =>
        melde(
          ausser
            ? {
                text: `${text}, ${ausser.wo}`,
                handlung: { text: 'Ansehen', onClick: ausser.show },
                statt: text,
              }
            : { text, handlung, statt: text },
        ),
      );
  };
}
