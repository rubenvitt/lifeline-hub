import { useQuery } from '@tanstack/react-query';
import {
  Paneel,
  PaneelZeile,
  Stapel,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import { SeitenFehler } from '../../components/SeitenZustand';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { datum, uhrzeit, zeitpunkt } from '../../anzeige/zeitDarstellung';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import {
  VERANSTALTUNG_ART_TEXT,
  VERANSTALTUNG_STATUS_TEXT,
  loadAdapterVeranstaltungen,
} from '../../api/adapter';
import { globalKeys } from '../../api/queryKeys';
import type { VeranstaltungsStatus } from '../../api/types';
import { ANBINDUNGEN_ABRUF_MS } from './anbindungAnzeige';

/**
 * Zeitraum einer Veranstaltung: der Beginn immer mit Monat, denn die Liste reicht über Monate und
 * `120700` hieße im Dezember und im Januar dasselbe; das Ende am selben Tag nur als Uhrzeit.
 */
function zeitraum(von: string, bis: string, konv: AnzeigeKonventionen): string {
  const ende = datum(von, konv) === datum(bis, konv) ? uhrzeit(bis, konv) : zeitpunkt(bis, konv);
  return `${zeitpunkt(von, konv)}–${ende}`;
}

/** Status, die keinen geplanten Dienst mehr meinen: der Name tritt zurück. */
const VORBEI: readonly VeranstaltungsStatus[] = ['abgesagt', 'entfernt'];

/**
 * Paneel „Abgerufene Veranstaltungen“ eines Adapters der Art „Veranstaltungen (Schnittstelle v1)“
 * (LLH-2335): der letzte Stand jeder Veranstaltung, nach Beginn, nur zum Prüfen, ob der Abruf
 * ankommt. Keine Aktion je Zeile; einen Einsatz daraus macht erst die Alarmübernahme (LLH-1192).
 * Den Lauf im Hintergrund zeigt der nächste Abruf (30 s) wie im Verlauf.
 */
export default function AdapterVeranstaltungen({ adapterId }: { adapterId: string }) {
  const { rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const q = useQuery({
    queryKey: globalKeys.adapterVeranstaltungen(adapterId),
    queryFn: () => loadAdapterVeranstaltungen(adapterId),
    refetchInterval: ANBINDUNGEN_ABRUF_MS,
  });
  const liste = q.data ?? [];
  return (
    <Paneel titel="Abgerufene Veranstaltungen" meta={q.data ? liste.length : undefined}>
      <PaneelZeile>
        <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
          Letzter Stand jeder Veranstaltung aus der liefernden Anwendung. Ein Einsatz entsteht
          daraus nicht.
        </span>
      </PaneelZeile>
      {q.isError && (
        <PaneelZeile>
          <SeitenFehler
            text={
              q.data ? 'Stand nicht aktuell: neu laden gescheitert' : 'Veranstaltungen nicht ladbar'
            }
            ursache={q.error}
            onWiederholen={() => void q.refetch()}
            laedt={q.isFetching}
          />
        </PaneelZeile>
      )}
      {!q.data ? (
        !q.isError && (
          <PaneelZeile>
            <span style={{ color: rollen.gedaempft }}>
              {q.fetchStatus === 'paused'
                ? 'Ohne Verbindung nicht geladen.'
                : 'Veranstaltungen werden geladen …'}
            </span>
          </PaneelZeile>
        )
      ) : liste.length === 0 ? (
        <PaneelZeile>
          <span style={{ color: rollen.gedaempft }}>Noch keine Veranstaltung abgerufen.</span>
        </PaneelZeile>
      ) : (
        liste.map((v) => {
          const vorbei = VORBEI.includes(v.status);
          const wo = [v.location, v.organizer].filter((t) => t !== '').join(' · ');
          return (
            <PaneelZeile key={v.id}>
              <div data-lfh="adapter-veranstaltung" data-status={v.status}>
                <Stapel richtung="zeile" umbruch abstand="md" ausrichten="baseline">
                  <span data-lfh="veranstaltung-zeitraum" style={monoStil('monoKlein')}>
                    {zeitraum(v.starts_at, v.ends_at, konv)}
                  </span>
                  <span
                    data-lfh="veranstaltung-name"
                    style={{ color: vorbei ? rollen.gedaempft : rollen.text }}
                  >
                    {v.name}
                  </span>
                  <span style={{ color: rollen.gedaempft }}>{VERANSTALTUNG_ART_TEXT[v.kind]}</span>
                  <span style={{ color: vorbei ? rollen.achtungText : rollen.gedaempft }}>
                    {VERANSTALTUNG_STATUS_TEXT[v.status]}
                  </span>
                  {wo !== '' && (
                    <span data-lfh="veranstaltung-ort" style={{ color: rollen.gedaempft }}>
                      {wo}
                    </span>
                  )}
                </Stapel>
                {v.remark !== '' && (
                  <div
                    data-lfh="veranstaltung-bemerkung"
                    style={{ ...schriftStil('textKlein'), color: rollen.schwach }}
                  >
                    {v.remark}
                  </div>
                )}
              </div>
            </PaneelZeile>
          );
        })
      )}
    </Paneel>
  );
}
