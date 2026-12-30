import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { listeAbloesungen } from '../../api/abloesungen';
import { zustandNachFreigabe } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { abloesungZiel } from '../../kraefte/meldebild/abloesungAusweg';
import { Stand, Taste, Zuerst } from '../bausteine';
import type { OffeneSache } from './zuerstZeilen';

interface KraefteZuerstProps {
  einsatzId: number;
  offen: readonly OffeneSache[];
  /** Eine Liste fehlt noch, aus der Offenes kommt. */
  laedt: boolean;
  haeltPlatz: boolean;
  /** Der Kopf der Tafel, rechts neben „Offen“. */
  kopf: ReactNode;
  /** Freigabe des Moduls Ablösung; `undefined`, solange unbekannt. */
  abloesungFrei: boolean | undefined;
  isFreigabeGescheitert: boolean;
  onRueckmeldung: (einheitId: number) => void;
  rueckmeldungGesperrt?: string;
  onEintreffen: (nachforderungId: number) => void;
  eintreffenGesperrt?: string;
  /** `null`: was ohne Einheit da ist. */
  onAnsehen: (einheitId: number | null) => void;
}

/** Was offen ist, über der Tafel, jede Zeile mit ihrem Ausweg. */
export function KraefteZuerst({
  einsatzId,
  offen,
  laedt,
  haeltPlatz,
  kopf,
  abloesungFrei,
  isFreigabeGescheitert,
  onRueckmeldung,
  rueckmeldungGesperrt,
  onEintreffen,
  eintreffenGesperrt,
  onAnsehen,
}: KraefteZuerstProps) {
  const navigate = useNavigate();
  const abloesungen = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: abloesungFrei === true && offen.some((z) => z.art === 'abloesung'),
  });
  const zustand = zustandNachFreigabe(abloesungen, abloesungFrei, isFreigabeGescheitert);
  const laufend = abloesungen.data;
  const planenGesperrt =
    zustand === 'gesperrt'
      ? KEINE_BERECHTIGUNG
      : laufend
        ? undefined
        : zustand === 'fehler'
          ? 'Ablösungen nicht geladen'
          : 'lädt';

  const taste = ({ art, id }: OffeneSache): ReactNode => {
    if (art === 'ausfall' || id === null)
      return <Taste onClick={() => onAnsehen(id)}>Ansehen</Taste>;
    if (art === 'abloesung')
      return (
        <Taste
          gesperrt={planenGesperrt}
          onClick={() => laufend && navigate(abloesungZiel(einsatzId, id, laufend))}
        >
          Ablösung planen
        </Taste>
      );
    return art === 'rueckmeldung' ? (
      <Taste gesperrt={rueckmeldungGesperrt} onClick={() => onRueckmeldung(id)}>
        Rückmeldung eintragen
      </Taste>
    ) : (
      <Taste gesperrt={eintreffenGesperrt} onClick={() => onEintreffen(id)}>
        Eintreffen eintragen
      </Taste>
    );
  };

  return (
    <Zuerst
      laedt={laedt}
      haeltPlatz={haeltPlatz}
      daneben={kopf}
      zeilen={offen.map((sache) => ({
        stand: <Stand art={sache.stand}>{sache.wort}</Stand>,
        text: sache.text,
        taste: taste(sache),
      }))}
    />
  );
}
