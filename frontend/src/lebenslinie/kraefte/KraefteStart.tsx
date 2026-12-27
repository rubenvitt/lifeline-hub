import { useQuery } from '@tanstack/react-query';
import { listeFahrzeuge } from '../../api/fahrzeuge';
import { listePersonal } from '../../api/personal';
import { globalKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import type { KraefteFreigaben, KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import { freiImStamm, useVorlagenWeg } from '../../kraefte/useAnfangsWege';
import { Taste } from '../bausteine';
import type { BeendeteQueries } from '../../kraefte/useBeendete';

interface KraefteStartProps {
  einsatz: EinsatzAnzeige;
  frei: KraefteFreigaben;
  lage: KraefteLage;
  beendete: BeendeteQueries;
  ohneNetz?: string;
  /** Eine eigene, ohne Vorlage. */
  onBilden: () => void;
  onVorlage: () => void;
  onPersonal: () => void;
  onFahrzeuge: () => void;
}

const verfuegbar = (zahl: number | null) => (zahl === null ? '' : ` (${zahl} verfügbar)`);

/** Die leere Tafel: die Wege, die sie füllen, jeder mit dem, was da ist. */
export function KraefteStart({
  einsatz,
  frei,
  lage,
  beendete,
  ohneNetz,
  onBilden,
  onVorlage,
  onPersonal,
  onFahrzeuge,
}: KraefteStartProps) {
  const vorlagen = useVorlagenWeg({
    einsatzId: einsatz.id,
    einsatz,
    aktiv: true,
    inhalt: 'alle',
    onBilden: onVorlage,
  });
  // Dieselben Schlüssel wie in den Fenstern „Personal holen“ und „Fahrzeuge holen“.
  const stamm = useQuery({
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: frei.personal === true,
  });
  const bestand = useQuery({
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: frei.fahrzeuge === true,
  });
  const personal = freiImStamm(stamm.data, [
    lage.personalQuery.data?.map((p) => p.personal_id),
    beendete.personal.data?.map((p) => p.personal_id),
  ]);
  const fahrzeuge = freiImStamm(bestand.data, [
    lage.fahrzeugeQuery.data?.map((f) => f.fahrzeug_id),
    beendete.fahrzeuge.data?.map((f) => f.fahrzeug_id),
  ]);
  const grund = (modul: 'einheiten' | 'personal' | 'fahrzeuge') =>
    darfImEinsatzSchreiben(einsatz, modul) ? ohneNetz : einsatzRechteGrund(einsatz, modul);

  return (
    <div className="ll-kraefte-start">
      <p className="ll-akte-satz">Noch keine Einheit im Einsatz.</p>
      <div className="ll-kraefte-wege">
        {vorlagen.einstiege.map(({ zahl }) => (
          <Taste key="vorlage" gesperrt={grund('einheiten')} onClick={onVorlage}>
            Aus Vorlage{zahl != null && ` (${zahl})`}
          </Taste>
        ))}
        <Taste gesperrt={grund('einheiten')} onClick={onBilden}>
          Eigene Einheit bilden
        </Taste>
        {frei.personal === true && (
          <Taste gesperrt={grund('personal')} onClick={onPersonal}>
            Personal holen{verfuegbar(personal)}
          </Taste>
        )}
        {frei.fahrzeuge === true && (
          <Taste gesperrt={grund('fahrzeuge')} onClick={onFahrzeuge}>
            Fahrzeuge holen{verfuegbar(fahrzeuge)}
          </Taste>
        )}
      </div>
    </div>
  );
}
