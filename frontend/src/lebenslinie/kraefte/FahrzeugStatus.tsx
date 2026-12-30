import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { isVeraltet } from '../../api/client';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { listeEinheiten, setzeEinheitStatus } from '../../api/einheiten';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Einheit, EinsatzFahrzeug } from '../../api/types';
import { STAND_BLEIBT } from '../../kraefte/datenWeg';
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
import { readFrisch } from './readFrisch';
import { RueckwegZeile } from './RueckwegZeile';
import type { Senden } from './useFormular';
import { fahrzeugWeg, handWeg, type Rueckwege } from './useRueckwege';

interface StatusProps {
  einsatzId: number;
  /** Name der Einheit, für eine Ablehnung, die ohne ihre Akte steht. */
  einheit: string;
  /** Warum niemand den Status setzen kann, für alle zugleich. */
  gesperrt?: string;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  /** Jeder Versuch beginnt und endet hier, damit auch eine geschlossene Akte es meldet. */
  onSenden: Senden;
  /** Zurückgenommen: Was unter `vorgang` davor scheiterte, steht nirgends mehr. */
  onUeberholt: (vorgang: string) => void;
}

const toWert = (id: number | null | undefined) => (id == null ? null : String(id));
const toId = (wert: string | null) => (wert === null ? null : Number(wert));
const handStand = (e: Einheit | undefined) => toWert(e?.status?.status?.status_id);

/** Was ein anderer inzwischen gesetzt hat, für die Zeile, an der die Person gerade wählt. */
const toKonflikt = (
  { wert, vermerk }: { wert: unknown; vermerk?: { at: string; von?: string | null } },
  zeit: StatusProps['zeit'],
) =>
  new AngabeKonflikt({
    wert: toWert(wert as number | null),
    von: vermerk?.von ?? undefined,
    um: vermerk && zeit(vermerk.at),
  });

/** Der Statuskatalog und, solange er fehlt, warum sich nichts wählen lässt. */
export function useStatusKatalog() {
  const { data, isError } = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: () => listeFahrzeugStatus(),
  });
  const grund = data ? undefined : isError ? 'Status nicht geladen' : 'Status laden';
  return { katalog: data, grund };
}

/** Eine Angabe und darunter, was sich an ihr zurücknehmen lässt. */
function StandZeile({
  wege,
  eintrag,
  onSenden,
  onUeberholt,
  children,
}: Pick<ComponentProps<typeof RueckwegZeile>, 'wege' | 'eintrag' | 'onSenden' | 'onUeberholt'> & {
  children: ReactNode;
}) {
  const zeile = useRef<HTMLDivElement>(null);
  return (
    <div ref={zeile}>
      {children}
      <RueckwegZeile
        wege={wege}
        eintrag={eintrag}
        onSenden={onSenden}
        onUeberholt={onUeberholt}
        onVerlust={() =>
          zeile.current
            ?.querySelector<HTMLElement>('.ll-angabe-wert')
            ?.focus({ preventScroll: true })
        }
      />
    </div>
  );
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
 * Der Stand eines Fahrzeugs der Einheit, änderbar mit dem Antippen. Er gehört dem Fahrzeug; die
 * Einheit hat nur ohne Fahrzeuge einen eigenen ({@link EinheitStatus}).
 */
export function FahrzeugStatus({
  einsatzId,
  einheit,
  fahrzeug: f,
  gesperrt,
  zeit,
  wege,
  onSenden,
  onUeberholt,
}: StatusProps & { fahrzeug: EinsatzFahrzeug }) {
  const queryClient = useQueryClient();
  const { katalog, grund } = useStatusKatalog();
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
      datenWeg: STAND_BLEIBT,
      frage: (fremd, id) => {
        gruende.current.set(id, toKonflikt(fremd, zeit));
        return 'offen';
      },
      quittiere: (antwort) => {
        const q = buildFahrzeugQuittung(antwort, katalog);
        if (!q) return;
        const { text, zuruecknehmen } = buildStatusRuecknahme(
          q,
          fahrzeugStatusRueckweg(einsatzId),
          queryClient,
        );
        wege.add(fahrzeugWeg(q.id), {
          text,
          zuruecknehmen: async () => {
            await zuruecknehmen();
            onUeberholt(fahrzeugWeg(q.id));
          },
          gilt: ({ fahrzeug }) => !fahrzeug || fahrzeug(q.id)?.status_id === q.beleg.status_id,
          davor: ({ fahrzeug }) => {
            const jetzt = fahrzeug?.(q.id);
            return (
              jetzt !== undefined && toWert(jetzt.status_id) === toWert(q.beleg.vorher_status_id)
            );
          },
          betrifft: [fahrzeugWeg(q.id)],
        });
      },
    },
  );
  const optionen = fmsStatusOptionen(katalog ?? []);

  return (
    <StandZeile
      wege={wege}
      eintrag={fahrzeugWeg(f.id)}
      onSenden={onSenden}
      onUeberholt={onUeberholt}
    >
      <Angabe
        name={f.funkrufname}
        wert={toWert(f.status_id)}
        optionen={mitAktuellem(optionen, f.status_id, f.status_label)}
        gesperrt={gesperrt ?? (f.ausser_dienst ? 'außer Dienst' : grund)}
        laeuft={wege.isBelegt(fahrzeugWeg(f.id))}
        ueberholt={wege.zurueckgenommen(fahrzeugWeg(f.id))}
        onUebernehmen={(neu, gesehen) =>
          onSenden({
            vorgang: fahrzeugWeg(f.id),
            send: () =>
              wege.track(fahrzeugWeg(f.id), async () => {
                await setzeStatus(f, Number(neu), toId(gesehen));
                const fehler = gruende.current.get(f.id);
                gruende.current.delete(f.id);
                if (fehler) throw fehler;
              }),
            ablehnung: (warum) => `${einheit}, ${f.funkrufname}: ${warum}`,
            betrifft: () => [fahrzeugWeg(f.id)],
          })
        }
      />
    </StandZeile>
  );
}

/** Der eigene Stand einer Einheit ohne Fahrzeuge. */
export function EinheitStatus({
  einsatzId,
  einheit: name,
  stelle: einheit,
  gesperrt,
  zeit,
  wege,
  onSenden,
  onUeberholt,
}: StatusProps & { stelle: Einheit }) {
  const queryClient = useQueryClient();
  const { katalog, grund } = useStatusKatalog();
  const stand = einheit.status?.status;
  const optionen = handStatusOptionen(katalog ?? []);

  const save = async (neu: number | null, erwartet: number | null) => {
    const antwort = await setzeEinheitStatus(einsatzId, einheit.id, neu, erwartet);
    replaceDaten<Einheit[]>(queryClient, einsatzKeys.einheiten(einsatzId), (alt) =>
      alt.map((e) => (e.id === antwort.id ? ohneBeleg(antwort) : e)),
    );
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    const q = buildEinheitQuittung(antwort, katalog);
    if (!q) return;
    const { text, zuruecknehmen } = buildStatusRuecknahme(
      q,
      einheitStatusRueckweg(einsatzId),
      queryClient,
    );
    wege.add(handWeg(einheit.id), {
      text,
      zuruecknehmen: async () => {
        await zuruecknehmen();
        onUeberholt(handWeg(einheit.id));
      },
      gilt: (gezeigt) => handStand(gezeigt.einheit(q.id)) === toWert(q.beleg.status_id),
      davor: (jetzt) => handStand(jetzt.einheit(q.id)) === toWert(q.beleg.vorher_status_id),
      betrifft: [handWeg(einheit.id)],
    });
  };
  const send = async (neu: number | null, gesehen: number | null) => {
    try {
      await save(neu, gesehen);
    } catch (e) {
      if (!isVeraltet(e)) throw e;
      const alle = {
        queryKey: einsatzKeys.einheiten(einsatzId),
        queryFn: () => listeEinheiten(einsatzId),
      };
      const frisch = (await readFrisch(queryClient, alle, e)).find((x) => x.id === einheit.id);
      if (!frisch) throw e;
      const wert = frisch.status?.status?.status_id ?? null;
      // Steht schon da, was die Person wollte, gibt es nichts zu entscheiden.
      if (wert === neu) return;
      const seit = frisch.status?.seit;
      throw toKonflikt({ wert, vermerk: seit ? { at: seit } : undefined }, zeit);
    }
  };

  return (
    <StandZeile
      wege={wege}
      eintrag={handWeg(einheit.id)}
      onSenden={onSenden}
      onUeberholt={onUeberholt}
    >
      <Angabe
        name="Stand"
        wert={toWert(stand?.status_id)}
        optionen={mitAktuellem(
          stand ? optionen : optionen.filter((o) => o.wert !== KEIN_HANDSTATUS),
          stand?.status_id,
          stand?.label,
        )}
        gesperrt={gesperrt ?? grund}
        laeuft={wege.isBelegt(handWeg(einheit.id))}
        ueberholt={wege.zurueckgenommen(handWeg(einheit.id))}
        onUebernehmen={(wert, gesehen) => {
          const neu = Number(wert);
          return onSenden({
            vorgang: handWeg(einheit.id),
            send: () =>
              wege.track(handWeg(einheit.id), () =>
                send(neu === KEIN_HANDSTATUS ? null : neu, toId(gesehen)),
              ),
            ablehnung: (warum) => `${name}, Stand: ${warum}`,
            betrifft: () => [handWeg(einheit.id)],
          });
        }}
      />
    </StandZeile>
  );
}
