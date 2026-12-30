import { useState } from 'react';
import { Button } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FELD_KLASSE,
  Knopfreihe,
  Marke,
  Paneel,
  PaneelZeile,
  Stapel,
  monoStil,
  useRollen,
  useTrenner,
} from '../../components/instrument';
import { Select } from '../../components/Select';
import { SeitenFehler } from '../../components/SeitenZustand';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { loadDiveraZuordnung, saveDiveraZuordnung } from '../../api/adapter';
import { globalKeys } from '../../api/queryKeys';
import type { DiveraFahrzeugZeile, DiveraZuordnung } from '../../api/types';
import { ANBINDUNGEN_ABRUF_MS } from './anbindungAnzeige';

/** Die Wahl einer Zeile: eigene Änderung, sonst die gespeicherte Zuordnung, sonst der Vorschlag. */
function wahlVon(d: DiveraFahrzeugZeile, entwurf: Record<number, number | null>): number | null {
  if (d.divera_id in entwurf) return entwurf[d.divera_id] ?? null;
  return d.vehicle_id ?? d.suggested_vehicle_id ?? null;
}

/** Die Zeilen, deren Wahl von der gespeicherten Zuordnung abweicht. */
export function geaenderteZuordnung(
  z: DiveraZuordnung,
  entwurf: Record<number, number | null>,
): { divera_id: number; vehicle_id: number | null }[] {
  return z.divera_vehicles
    .map((d) => ({ divera_id: d.divera_id, vehicle_id: wahlVon(d, entwurf) }))
    .filter((e, i) => e.vehicle_id !== (z.divera_vehicles[i].vehicle_id ?? null));
}

/**
 * Paneel „Fahrzeuge“ eines Adapters der Art „Divera 24/7 · Fahrzeugstatus“ (LLH-2670): die
 * Fahrzeuge aus Divera mit Status und der Zuordnung zu einem Stammfahrzeug. Ohne Zuordnung ist
 * der Funkrufname vorbelegt (Marke „Vorschlag“), wirksam wird erst „Speichern“. Wie die
 * Veranstaltungen schreibt der Lauf die Liste, der nächste Abruf (30 s) zeigt sie.
 */
export default function AdapterDiveraFahrzeuge({
  adapterId,
  darfSchreiben,
}: {
  adapterId: string;
  darfSchreiben: boolean;
}) {
  const { rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const qc = useQueryClient();
  const [entwurf, setEntwurf] = useState<Record<number, number | null>>({});
  const q = useQuery({
    queryKey: globalKeys.adapterDiveraFahrzeuge(adapterId),
    queryFn: () => loadDiveraZuordnung(adapterId),
    refetchInterval: ANBINDUNGEN_ABRUF_MS,
  });
  const speichern = useMutation({
    mutationFn: (z: DiveraZuordnung) =>
      saveDiveraZuordnung(adapterId, geaenderteZuordnung(z, entwurf)),
    onSuccess: (neu) => {
      qc.setQueryData(globalKeys.adapterDiveraFahrzeuge(adapterId), neu);
      setEntwurf({});
    },
  });
  const trenner = useTrenner();
  const z = q.data;
  const liste = z?.divera_vehicles ?? [];
  const geaendert = z ? geaenderteZuordnung(z, entwurf) : [];
  const gewaehlt = new Map<number, number>();
  for (const d of liste) {
    const w = wahlVon(d, entwurf);
    if (w != null) gewaehlt.set(w, d.divera_id);
  }
  const optionen = (eigene: number) =>
    (z?.vehicles ?? []).map((f) => ({
      value: f.id,
      label: f.fahrzeugtyp ? `${f.funkrufname}${trenner}${f.fahrzeugtyp}` : f.funkrufname,
      disabled: gewaehlt.has(f.id) && gewaehlt.get(f.id) !== eigene,
    }));

  return (
    <Paneel titel="Fahrzeuge" meta={z ? liste.length : undefined}>
      {q.isError && (
        <PaneelZeile>
          <SeitenFehler
            text={z ? 'Stand nicht aktuell: neu laden gescheitert' : 'Fahrzeuge nicht ladbar'}
            ursache={q.error}
            onWiederholen={() => void q.refetch()}
            laedt={q.isFetching}
          />
        </PaneelZeile>
      )}
      {!z ? (
        !q.isError && (
          <PaneelZeile>
            <span style={{ color: rollen.gedaempft }}>
              {q.fetchStatus === 'paused'
                ? 'Ohne Verbindung nicht geladen.'
                : 'Fahrzeuge werden geladen …'}
            </span>
          </PaneelZeile>
        )
      ) : liste.length === 0 ? (
        <PaneelZeile>
          <span style={{ color: rollen.gedaempft }}>Noch kein Fahrzeug abgerufen.</span>
        </PaneelZeile>
      ) : (
        <>
          {liste.map((d) => {
            const wahl = wahlVon(d, entwurf);
            const vorschlag =
              !(d.divera_id in entwurf) && d.vehicle_id == null && d.suggested_vehicle_id != null;
            return (
              <PaneelZeile key={d.divera_id}>
                <div
                  data-lfh="divera-fahrzeug"
                  data-divera-id={d.divera_id}
                  style={{ opacity: d.in_divera ? 1 : 0.7 }}
                >
                  <Stapel richtung="zeile" umbruch abstand="md" ausrichten="mitte">
                    <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="baseline">
                      <span data-lfh="divera-name" style={{ color: rollen.text }}>
                        {d.name}
                      </span>
                      {d.vehicle_type && (
                        <span style={{ color: rollen.gedaempft }}>{d.vehicle_type}</span>
                      )}
                      {d.fms != null && (
                        <span data-lfh="divera-fms" style={monoStil('monoKlein')}>
                          {`S${d.fms}`}
                          {d.fms_at ? `${trenner}${zeitKurz(d.fms_at, konv)}` : ''}
                        </span>
                      )}
                      {!d.in_divera && <Marke>nicht mehr in Divera</Marke>}
                      {d.fms != null && !d.has_catalog_status && (
                        <Marke data-lfh="divera-ohne-katalog" style={{ color: rollen.achtungText }}>
                          Status ohne Gegenstück im Katalog
                        </Marke>
                      )}
                    </Stapel>
                    <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
                      {/* Feld ohne Formular (`frontend/AGENTS.md`, Bausteine, `Feld`). */}
                      <div
                        className={FELD_KLASSE}
                        style={{ width: 'var(--lfh-feld-mittel)', maxWidth: '100%' }}
                      >
                        <Select<number | null>
                          aria-label={`Stammfahrzeug für ${d.name}`}
                          placeholder="Stammfahrzeug"
                          allowClear
                          value={wahl}
                          disabled={!darfSchreiben || speichern.isPending}
                          options={optionen(d.divera_id)}
                          onChange={(v) => {
                            speichern.reset();
                            setEntwurf((e) => ({ ...e, [d.divera_id]: v ?? null }));
                          }}
                        />
                      </div>
                      {vorschlag && <Marke data-lfh="divera-vorschlag">Vorschlag</Marke>}
                    </Stapel>
                  </Stapel>
                </div>
              </PaneelZeile>
            );
          })}
          {darfSchreiben && (
            <PaneelZeile>
              <Knopfreihe>
                <Button
                  type="primary"
                  disabled={geaendert.length === 0}
                  loading={speichern.isPending}
                  onClick={() => speichern.mutate(z)}
                >
                  Speichern
                </Button>
                {Object.keys(entwurf).length > 0 && (
                  <Button
                    disabled={speichern.isPending}
                    onClick={() => {
                      speichern.reset();
                      setEntwurf({});
                    }}
                  >
                    Verwerfen
                  </Button>
                )}
              </Knopfreihe>
              <SpeicherFehler fehler={speichern.error} titel="Zuordnung nicht gespeichert" />
            </PaneelZeile>
          )}
        </>
      )}
    </Paneel>
  );
}
