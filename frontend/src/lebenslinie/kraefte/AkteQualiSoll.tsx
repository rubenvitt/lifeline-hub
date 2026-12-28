import { useQuery } from '@tanstack/react-query';
import { patcheEinheit } from '../../api/einheiten';
import { listeQualifikationen } from '../../api/qualifikationen';
import { globalKeys } from '../../api/queryKeys';
import type { Einheit, QualiSollEingabe } from '../../api/types';
import { qualiSollEingabe } from '../../kraefte/qualiSoll';
import { AkteAngabe, type AngabenLage } from './AkteAngabe';

const sollOf = (einheit: Einheit, id: number) =>
  einheit.quali_soll?.find((q) => q.qualifikation_id === id);

/** Ohne eine einzige Zeile gilt am Server wieder das Soll des Typs. */
const NICHT_VOM_TYP = 'Das Soll folgt danach nicht mehr dem Typ, bis alle auf 0 stehen';

/** Setzt die Zahl an ihrer Stelle, ergänzt sie hinten; ohne Zahl fällt die Zeile weg. */
const mitAnzahl = (soll: readonly QualiSollEingabe[], id: number, anzahl: number) => {
  const zeile = { qualifikation_id: id, anzahl };
  if (anzahl === 0) return soll.filter((q) => q.qualifikation_id !== id);
  return soll.some((q) => q.qualifikation_id === id)
    ? soll.map((q) => (q.qualifikation_id === id ? zeile : q))
    : [...soll, zeile];
};

/**
 * Wie viele mit welcher Qualifikation die Einheit haben soll, je Qualifikation eine Zeile. Ohne eigenes
 * gilt das Soll des Typs; die erste Änderung macht daraus ein eigenes.
 */
export function AkteQualiSoll({ lage }: { lage: AngabenLage }) {
  const { einsatzId, einheit, darf } = lage;
  const katalog = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
    enabled: darf,
  });
  const soll = einheit.quali_soll ?? [];
  // Der Server vergleicht die ganze Liste. Gesehen hat die Person ihre Zeile; die anderen gelten, wie
  // sie dastehen.
  const save = (id: number, neu: number, gesehen: number) => {
    const alle = qualiSollEingabe(soll);
    return patcheEinheit(
      einsatzId,
      einheit.id,
      { quali_soll: mitAnzahl(alle, id, neu) },
      { quali_soll: mitAnzahl(alle, id, gesehen) },
    );
  };
  const isVomTyp = !einheit.quali_soll_eigen && einheit.typ_id != null;
  const weitere = (katalog.data ?? []).filter((q) => !sollOf(einheit, q.id));

  return (
    <>
      {soll.map(({ qualifikation_id: id, label }) => (
        <AkteAngabe
          key={id}
          lage={lage}
          name={`Soll ${label}`}
          feld="quali_soll"
          valueOf={(e) => sollOf(e, id)?.anzahl.toString() ?? null}
          pruefe={(neu) =>
            neu === null || /^\s*\d{1,3}\s*$/.test(neu) ? undefined : 'Zahl, 0 nimmt sie heraus'
          }
          folge={isVomTyp ? NICHT_VOM_TYP : undefined}
          save={(neu, gesehen) => save(id, Number(neu), Number(gesehen))}
        />
      ))}
      {soll.length > 0 && !einheit.quali_soll_eigen && (
        <p className="ll-akte-neben">Qualifikationen nach dem Typ</p>
      )}
      {darf && (weitere.length > 0 || !katalog.data) && (
        <AkteAngabe
          lage={{
            ...lage,
            gesperrt:
              lage.gesperrt ??
              (katalog.data
                ? undefined
                : katalog.isError
                  ? 'Qualifikationen nicht geladen'
                  : 'Qualifikationen laden'),
          }}
          name="Weitere Qualifikation"
          feld="quali_soll"
          valueOf={() => null}
          optionen={weitere.map((q) => ({ wert: String(q.id), text: q.label }))}
          folge={
            isVomTyp
              ? `Gilt sofort, mit Soll 1. ${NICHT_VOM_TYP}.`
              : 'Gilt sofort, mit Soll 1. Zurück geht es mit Soll 0.'
          }
          save={(neu) => save(Number(neu), 1, 0)}
        />
      )}
    </>
  );
}
