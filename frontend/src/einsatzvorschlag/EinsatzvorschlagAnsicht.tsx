import { isNichtGeladen } from '../api/abrufZustand';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { formatiere } from '../anzeige/koordinaten';
import { Button, Drawer, Spin } from 'antd';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { globalKeys } from '../api/queryKeys';
import { ladeEinsatzvorschlag } from '../api/einsatzvorschlaege';
import { ApiError } from '../api/client';
import type { EinsatzAnzeige, Einsatzvorschlag } from '../api/types';
import { RueckmeldungenZeile } from './DiveraZahlen';
import { Datenfeld, Datenraster, MetaZeile, Stapel, Textstufe } from '../components/instrument';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { SeitenFehler } from '../components/SeitenZustand';
import SektionHeader from '../components/SektionHeader';
import { VERANSTALTUNG_ART_TEXT } from '../api/adapter';
import { darfLeitungsaktion } from '../einsatz/schreibrecht';
import { einsatzPfad } from '../routing/deeplinks';
import {
  bietetHelferAlarm,
  DEUTUNG_TEXT,
  quelleText,
  vorschlagTitel,
} from './einsatzvorschlagText';

/** Ein Einsatzmittel als eine Zeile: Funkrufname, dann die Kennungen, die der Absender nennt. */
function einsatzmittelZeile(m: Einsatzvorschlag['einsatzmittel'][number]): string {
  const kennungen = [
    m.issi && `ISSI ${m.issi}`,
    m.opta && `OPTA ${m.opta}`,
    m.fms && `FMS ${m.fms}`,
    m.ric && `RIC ${m.ric}`,
  ].filter(Boolean);
  return [m.funkrufname, ...kennungen].filter(Boolean).join(' · ');
}

/**
 * Leseansicht eines Einsatzvorschlags (LLH-1192): alle gedeuteten Felder und der Verlauf seiner
 * Meldungen, ohne deren Inhalt. Die Adresse trägt `?vorschlag=<id>` (Deeplink des Hinweises
 * „Neuer Einsatzvorschlag“). Ein entschiedener oder gelöschter Vorschlag liest sich weiter, solange
 * der Server ihn hält; „Einsatz anlegen“ steht nur am offenen. Am angenommenen oder verknüpften
 * führt der Name in den Einsatz und „Helfer alarmieren“ dort in den Dialog (LLH-2580).
 */
export default function EinsatzvorschlagAnsicht({
  id,
  einsaetze,
  onClose,
  onAnnehmen,
}: {
  id: number | null;
  /** Einsätze der Liste: Name und Rechte des Einsatzes, den der Vorschlag ergab. */
  einsaetze: readonly EinsatzAnzeige[];
  onClose: () => void;
  onAnnehmen: (v: Einsatzvorschlag) => void;
}) {
  const navigate = useNavigate();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const query = useQuery({
    queryKey: globalKeys.einsatzvorschlag(id ?? 0),
    queryFn: () => ladeEinsatzvorschlag(id ?? 0),
    enabled: id != null,
  });
  const v = query.data?.vorschlag;
  const verlauf = query.data?.verlauf ?? [];
  const nichtDa = query.error instanceof ApiError && query.error.status === 404;
  // Der Einsatz, den er ergab; ohne Eintrag in der Liste (nicht sichtbar) bleibt das Feld weg.
  const einsatz =
    v?.incident_id != null ? einsaetze.find((e) => e.id === v.incident_id) : undefined;
  const helferAlarm =
    einsatz != null &&
    (v?.state === 'angenommen' || v?.state === 'verknuepft') &&
    bietetHelferAlarm(v) &&
    darfLeitungsaktion(einsatz, 'incident:helpers');

  return (
    <Drawer
      open={id != null}
      size={520}
      title={v ? vorschlagTitel(v) : 'Einsatzvorschlag'}
      onClose={onClose}
      extra={
        v?.state === 'offen' ? (
          <Button type="primary" onClick={() => onAnnehmen(v)}>
            Einsatz anlegen
          </Button>
        ) : (
          helferAlarm && (
            <Button
              type="primary"
              onClick={() => navigate(einsatzPfad(einsatz.id, { helferAlarm: true }))}
            >
              Helfer alarmieren
            </Button>
          )
        )
      }
    >
      {query.isPending && id != null ? (
        <Spin />
      ) : nichtDa ? (
        <Textstufe ton="gedaempft">Einsatzvorschlag nicht mehr vorhanden</Textstufe>
      ) : isNichtGeladen(query) ? (
        <SeitenFehler
          text="Einsatzvorschlag nicht ladbar"
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
          laedt={query.isFetching}
        />
      ) : v ? (
        <Stapel abstand="md">
          <MetaZeile>
            <MetaZeile.Teil>{quelleText(v)}</MetaZeile.Teil>
            <MetaZeile.Teil>
              {(v.veranstaltung ? ZUSTAND_VERANSTALTUNG_TEXT : ZUSTAND_TEXT)[v.state]}
            </MetaZeile.Teil>
          </MetaZeile>

          <Datenraster spalten={2} beschriftung={v.veranstaltung ? 'Veranstaltung' : 'Alarm'}>
            {einsatz && (
              <Datenfeld label="Einsatz" breit>
                <Link to={einsatzPfad(einsatz.id)}>{einsatz.bezeichnung}</Link>
              </Datenfeld>
            )}
            {v.veranstaltung ? (
              <>
                <Datenfeld label="Art">{VERANSTALTUNG_ART_TEXT[v.veranstaltung.art]}</Datenfeld>
                <Datenfeld label="Veranstalter">{v.veranstaltung.veranstalter ?? '–'}</Datenfeld>
                <Datenfeld label="Beginn" mono>
                  <ZeitAnzeige wert={v.veranstaltung.beginn_at} rolle="kurz" />
                </Datenfeld>
                <Datenfeld label="Ende" mono>
                  <ZeitAnzeige wert={v.veranstaltung.ende_at} rolle="kurz" />
                </Datenfeld>
              </>
            ) : (
              <>
                <Datenfeld label="Stichwort">{v.stichwort ?? '–'}</Datenfeld>
                <Datenfeld label="Einsatznummer" mono>
                  {v.einsatznummer ?? '–'}
                </Datenfeld>
                <Datenfeld label="Alarmzeit" mono>
                  {v.alarmiert_at ? <ZeitAnzeige wert={v.alarmiert_at} rolle="kurz" /> : '–'}
                </Datenfeld>
                <Datenfeld label="Eingang" mono>
                  <ZeitAnzeige wert={v.created_at} rolle="kurz" />
                </Datenfeld>
              </>
            )}
            <Datenfeld label="Einsatzort" breit>
              {v.ort_zeile ?? '–'}
              {v.lat != null && v.lon != null && (
                <Textstufe als="div" ton="gedaempft">
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatiere(v.lat, v.lon, konv.koordinatenformat ?? 'wgs84')}
                  </span>
                </Textstufe>
              )}
            </Datenfeld>
            {v.rueckmeldungen && (
              <Datenfeld label="Rückmeldungen" breit>
                <RueckmeldungenZeile r={v.rueckmeldungen} />
              </Datenfeld>
            )}
            {v.meldung && (
              <Datenfeld label={v.veranstaltung ? 'Bemerkung' : 'Meldung'} breit>
                <span style={{ whiteSpace: 'pre-wrap' }}>{v.meldung}</span>
              </Datenfeld>
            )}
            {v.meldebild && (
              <Datenfeld label="Meldebild" breit>
                {v.meldebild}
              </Datenfeld>
            )}
            {(v.meldender_name || v.meldender_telefon) && (
              <Datenfeld label="Meldender" breit>
                {[v.meldender_name, v.meldender_telefon].filter(Boolean).join(' · ')}
              </Datenfeld>
            )}
            {v.einsatzmittel.length > 0 && (
              <Datenfeld label="Einsatzmittel" breit>
                <Stapel abstand="xxs">
                  {v.einsatzmittel.map((m, i) => (
                    <span key={i}>{einsatzmittelZeile(m)}</span>
                  ))}
                </Stapel>
              </Datenfeld>
            )}
            {v.zusatz.map((z, i) => (
              <Datenfeld key={`zusatz-${i}`} label={z.bezeichnung} breit>
                {z.wert}
              </Datenfeld>
            ))}
          </Datenraster>
          {!v.veranstaltung && verlauf.length > 0 && (
            <div>
              <SektionHeader titel="Verlauf" />
              <Stapel abstand="xxs">
                {verlauf.map((m, i) => (
                  <MetaZeile key={i}>
                    <MetaZeile.Teil mono>
                      <ZeitAnzeige wert={m.received_at} rolle="kurz" />
                    </MetaZeile.Teil>
                    <MetaZeile.Teil ton="text">
                      {m.deutung ? DEUTUNG_TEXT[m.deutung] : 'abgelegt'}
                    </MetaZeile.Teil>
                    {m.repeated > 0 && (
                      <MetaZeile.Teil mono>{`+${m.repeated} gleich`}</MetaZeile.Teil>
                    )}
                  </MetaZeile>
                ))}
              </Stapel>
            </div>
          )}
        </Stapel>
      ) : null}
    </Drawer>
  );
}

const ZUSTAND_TEXT: Record<Einsatzvorschlag['state'], string> = {
  offen: 'offen',
  abgelaufen: 'abgelaufen',
  angenommen: 'Einsatz angelegt',
  verknuepft: 'mit Einsatz verknüpft',
  verworfen: 'verworfen',
  beendet: 'von der Quelle beendet',
};

/** Zustand einer Veranstaltung: „beendet“ heißt hier abgesagt oder in der Quelle entfernt. */
const ZUSTAND_VERANSTALTUNG_TEXT: Record<Einsatzvorschlag['state'], string> = {
  ...ZUSTAND_TEXT,
  abgelaufen: 'vorbei',
  beendet: 'abgesagt oder entfernt',
};
