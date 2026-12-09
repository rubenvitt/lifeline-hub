import { useQuery } from '@tanstack/react-query';
import { loadPzcListen } from '../api/pzcListen';
import { globalKeys } from '../api/queryKeys';
import type { Person } from '../api/types';
import { heuteInZone } from '../anzeige/zeitEingabe';
import { useZeitEingabe } from '../anzeige/ZeitpunktEingabe';
import { monoStil, useRollen } from '../components/instrument';
import Textstufe from '../components/instrument/Textstufe';
import { serverJetzt } from '../offline/serveruhr';
import { PZC_TEILE, pzcAnzeige, pzcStandVon, type PzcAnzeige, type PzcStand } from './pzc';

/**
 * Die PZC-Listen (`GET /api/pzc-lists`, LLH-2549): Fachdaten aus dem Binary, sie ändern sich nur
 * mit dem Server. Ohne Netz liegen sie auf der Platte (`LAGEBILD_OFFLINE.global`).
 */
export function usePzcListen(enabled = true) {
  return useQuery({
    queryKey: globalKeys.pzcListen(),
    queryFn: loadPzcListen,
    staleTime: Infinity,
    enabled,
  });
}

/**
 * Der Code eines Stands zum Anzeigen (LLH-2550), das Alter am heutigen Tag der Anzeigezone; `null`
 * ohne PZC. Die Listen lädt er nur, wenn es einen Code gibt.
 */
export function usePzcAnzeige(
  stand: PzcStand,
  person: Pick<Person, 'geburtsdatum' | 'alter_geschaetzt'>,
): PzcAnzeige | null {
  const { zone } = useZeitEingabe();
  const mitCode = stand.indikation != null || stand.dringlichkeit != null;
  const listen = usePzcListen(mitCode);
  return pzcAnzeige(stand, person, listen.data?.lists, heuteInZone(zone, serverJetzt()));
}

/** Der Code des aktuellen Transportstands einer Person (Cache `transport_pzc_*`). */
export function usePersonPzc(
  p: Pick<
    Person,
    | 'geburtsdatum'
    | 'alter_geschaetzt'
    | 'transport_pzc_indikation'
    | 'transport_pzc_dringlichkeit'
    | 'transport_pzc_liste'
  >,
): PzcAnzeige | null {
  return usePzcAnzeige(pzcStandVon(p), p);
}

/**
 * Der Code in Mono, gruppiert zum Vorlesen („332 67 1“), eine fehlende Gruppe als Strich gleicher
 * Breite in der schwachen Textfarbe; das Wort zur Lücke steht im Klartext daneben.
 */
export function PzcCode({
  anzeige,
  ohneKuerzel = false,
  titel,
}: {
  anzeige: PzcAnzeige;
  /** Ohne das vorangestellte „PZC“ (Spalte „PZC“ der Betroffenenliste). */
  ohneKuerzel?: boolean;
  titel?: string;
}) {
  const { token, rollen } = useRollen();
  return (
    <span
      data-lfh="pzc-code"
      title={titel}
      style={{
        display: 'inline-flex',
        alignItems: 'baseline',
        columnGap: token.marginXS,
        whiteSpace: 'nowrap',
      }}
    >
      {!ohneKuerzel && (
        <span style={{ ...monoStil('monoFein'), color: rollen.gedaempft }}>PZC</span>
      )}
      {anzeige.gruppen.map((g, i) => (
        <span
          key={i}
          style={{
            ...monoStil('monoGross', 500),
            color: anzeige.fehlt.includes(PZC_TEILE[i]) ? rollen.schwach : undefined,
          }}
        >
          {g}
        </span>
      ))}
    </span>
  );
}

/** Code und Klartext in einer Zeile: `PZC 332 67 1` · „STEMI / OMI · 67 J · Notfall“. */
export function PzcZeile({ anzeige }: { anzeige: PzcAnzeige }) {
  const { token } = useRollen();
  return (
    <span
      data-lfh="pzc"
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        columnGap: token.marginSM,
        maxWidth: '100%',
      }}
    >
      <PzcCode anzeige={anzeige} />
      <span data-lfh="pzc-klartext">
        <Textstufe stufe="textKlein" ton="text2">
          {anzeige.klartext}
        </Textstufe>
      </span>
    </span>
  );
}
