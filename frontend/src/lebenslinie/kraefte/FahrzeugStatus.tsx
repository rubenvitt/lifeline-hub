import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, type ReactNode } from 'react';
import { listeFahrzeuge } from '../../api/fahrzeuge';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { setzeEinheitStatus } from '../../api/einheiten';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzFahrzeug } from '../../api/types';
import {
  fmsStatusOptionen,
  handStatusOptionen,
  KEIN_HANDSTATUS,
} from '../../kraefte/fmsTableauKern';
import { useFahrzeugStatusWechsel } from '../../kraefte/useFahrzeugStatusWechsel';
import {
  buildEinheitQuittung,
  buildFahrzeugQuittung,
  buildStatusRuecknahme,
  einheitStatusRueckweg,
  fahrzeugStatusRueckweg,
  ohneBeleg,
} from '../../kraefte/useStatusQuittung';
import { Angabe, AngabeKonflikt } from '../bausteine';
import { RueckwegZeile } from './RueckwegZeile';
import type { Rueckwege } from './useRueckwege';

interface StatusProps {
  einsatzId: number;
  /** Warum niemand den Status setzen kann, für alle zugleich. */
  gesperrt?: string;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  /** Jeder Versuch beginnt und endet hier, damit auch eine geschlossene Akte es meldet. */
  onSenden: (name: string, send: () => Promise<void>) => Promise<void>;
}

const fahrzeugWeg = (efId: number) => `fahrzeug-${efId}`;
const handWeg = (einheitId: number) => `stand-${einheitId}`;
const toWert = (id: number | null | undefined) => (id == null ? null : String(id));

function useKatalog() {
  const { data, isError } = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: () => listeFahrzeugStatus(),
  });
  const grund = data ? undefined : isError ? 'Status nicht geladen' : 'Status laden';
  return { katalog: data, grund };
}

/** Was steht, steht auch zur Wahl da, selbst wenn der Katalog es nicht mehr führt. */
const mitAktuellem = (
  optionen: readonly { wert: number; label: string }[],
  id: number | null | undefined,
  label: string | null | undefined,
) => [
  ...(id != null && !optionen.some((o) => o.wert === id)
    ? [{ wert: String(id), text: label ?? 'unbekannt' }]
    : []),
  ...optionen.map((o) => ({ wert: String(o.wert), text: o.label.replace(' · ', ' ') })),
];

/**
 * Der Stand jedes Fahrzeugs der Einheit, änderbar mit dem Antippen. Er gehört dem Fahrzeug; die
 * Einheit hat nur ohne Fahrzeuge einen eigenen ({@link EinheitStatus}).
 */
export function FahrzeugStatus({
  einsatzId,
  fahrzeuge,
  gesperrt,
  zeit,
  wege,
  onSenden,
}: StatusProps & { fahrzeuge: readonly EinsatzFahrzeug[] }): ReactNode {
  const queryClient = useQueryClient();
  const { katalog, grund } = useKatalog();
  const bestand = useQuery({
    queryKey: globalKeys.fahrzeugeListe('alle'),
    queryFn: () => listeFahrzeuge(),
    enabled: !gesperrt,
  });
  const ausserDienst = new Set(
    bestand.data?.filter((f) => f.dienststatus === 'ausser_dienst').map((f) => f.id),
  );
  /** Warum der letzte Versuch je Fahrzeug scheiterte; `setzeStatus` selbst lehnt nie ab. */
  const gruende = useRef(new Map<number, unknown>());
  const { setzeStatus } = useFahrzeugStatusWechsel(
    einsatzId,
    katalog,
    {
      beginne: (id) => gruende.current.delete(id),
      melde: (id, fehler) => gruende.current.set(id, fehler),
    },
    {
      frage: (fremd, id) => {
        gruende.current.set(
          id,
          new AngabeKonflikt({
            wert: toWert(fremd.wert as number | null),
            von: fremd.vermerk?.von ?? undefined,
            um: fremd.vermerk && zeit(fremd.vermerk.at),
          }),
        );
        return 'offen';
      },
      quittiere: (antwort) => {
        const q = buildFahrzeugQuittung(antwort, katalog);
        if (q)
          wege.add(
            fahrzeugWeg(q.id),
            buildStatusRuecknahme(q, fahrzeugStatusRueckweg(einsatzId), queryClient),
          );
      },
    },
  );
  const optionen = fmsStatusOptionen(katalog ?? []);

  return fahrzeuge.map((f) => {
    const weg = wege.get(fahrzeugWeg(f.id));
    return (
      <div key={f.id}>
        <Angabe
          name={f.funkrufname}
          wert={toWert(f.status_id)}
          optionen={mitAktuellem(optionen, f.status_id, f.status_label)}
          gesperrt={
            gesperrt ??
            (f.fahrzeug_id != null && ausserDienst.has(f.fahrzeug_id) ? 'außer Dienst' : grund)
          }
          onUebernehmen={(neu, gesehen) =>
            onSenden(f.funkrufname, async () => {
              await setzeStatus(f, Number(neu), gesehen === null ? null : Number(gesehen));
              const fehler = gruende.current.get(f.id);
              gruende.current.delete(f.id);
              if (fehler) throw fehler;
            })
          }
        />
        {weg && <RueckwegZeile weg={weg} />}
      </div>
    );
  });
}

/**
 * Der eigene Stand einer Einheit ohne Fahrzeuge. Der Server vergleicht hier nicht, was die Person
 * gesehen hat; der letzte gilt.
 */
export function EinheitStatus({
  einsatzId,
  einheit,
  gesperrt,
  wege,
  onSenden,
}: Omit<StatusProps, 'zeit'> & { einheit: Einheit }) {
  const queryClient = useQueryClient();
  const { katalog, grund } = useKatalog();
  const stand = einheit.status?.status;
  const weg = wege.get(handWeg(einheit.id));
  const optionen = handStatusOptionen(katalog ?? []);

  const send = async (neu: number) => {
    const antwort = await setzeEinheitStatus(
      einsatzId,
      einheit.id,
      neu === KEIN_HANDSTATUS ? null : neu,
    );
    queryClient.setQueryData<Einheit[]>(einsatzKeys.einheiten(einsatzId), (alt) =>
      alt?.map((e) => (e.id === antwort.id ? ohneBeleg(antwort) : e)),
    );
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    const q = buildEinheitQuittung(antwort, katalog);
    if (q)
      wege.add(
        handWeg(einheit.id),
        buildStatusRuecknahme(q, einheitStatusRueckweg(einsatzId), queryClient),
      );
  };

  return (
    <div>
      <Angabe
        name="Stand"
        wert={toWert(stand?.status_id)}
        optionen={mitAktuellem(
          stand ? optionen : optionen.filter((o) => o.wert !== KEIN_HANDSTATUS),
          stand?.status_id,
          stand?.label,
        )}
        gesperrt={gesperrt ?? grund}
        onUebernehmen={(neu) => onSenden('Stand', () => send(Number(neu)))}
      />
      {weg && <RueckwegZeile weg={weg} />}
    </div>
  );
}
