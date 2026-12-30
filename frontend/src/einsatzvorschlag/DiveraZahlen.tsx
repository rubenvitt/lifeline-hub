import { useQuery } from '@tanstack/react-query';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ApiError } from '../api/client';
import { ladeAlarmRueckmeldungen, ladeVerfuegbarkeit } from '../api/einsatzvorschlaege';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type {
  DiveraRueckmeldungen,
  DiveraVerfuegbarkeit,
  EinsatzAlarmRueckmeldungen,
} from '../api/types';
import {
  Kennzahl,
  Kennzahlenband,
  MetaZeile,
  Paneel,
  PaneelZeile,
  Stapel,
  Textstufe,
  useRollen,
} from '../components/instrument';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { useModulFreigabenStand } from '../einsatz/useSprungSperre';

// Rückmeldungen und Verfügbarkeit aus Divera 24/7, nur als Zahl (LLH-2739, Entwurf B). Keine
// Namen: der Server übernimmt nur Zahlen je Status. Eine Quelle für Band, Leseansicht, Block
// „Erwartet“ und das Paneel auf „Einsätze“.

/** Augenbraue des Paneels auf „Einsätze“. */
export const VERFUEGBARKEIT_TITEL = 'Verfügbarkeit';

/** Kopf der Zählung: „12 von 40 Rückmeldungen“, ohne Empfängerzahl „12 Rückmeldungen“. */
export function rueckmeldungenKopf(r: Pick<DiveraRueckmeldungen, 'beantwortet' | 'alarmiert'>) {
  const wort = r.beantwortet === 1 && r.alarmiert == null ? 'Rückmeldung' : 'Rückmeldungen';
  return r.alarmiert != null
    ? `${r.beantwortet} von ${r.alarmiert} ${wort}`
    : `${r.beantwortet} ${wort}`;
}

/** Ein Teil je Status: „Komme 8“. */
export function statusTeile(r: Pick<DiveraRueckmeldungen, 'status'>): string[] {
  return r.status.map((z) => `${z.name} ${z.anzahl}`);
}

/** Zugänglicher Wortlaut der Zählung in einem Satz. */
export function rueckmeldungenText(r: DiveraRueckmeldungen): string {
  return [rueckmeldungenKopf(r), ...statusTeile(r)].join(' · ');
}

/** Die Zählung als Metazeile: Kopf, je Status eine Zahl, Stand. */
export function RueckmeldungenZeile({ r }: { r: DiveraRueckmeldungen }) {
  return (
    <div data-lfh="divera-rueckmeldungen">
      <MetaZeile aria-label={rueckmeldungenText(r)}>
        <MetaZeile.Teil mono>{rueckmeldungenKopf(r)}</MetaZeile.Teil>
        {statusTeile(r).map((t) => (
          <MetaZeile.Teil key={t} mono>
            {t}
          </MetaZeile.Teil>
        ))}
        {r.geaendert_at && (
          <MetaZeile.Teil>
            Stand{' '}
            <MetaZeile.Zahl>
              <ZeitAnzeige wert={r.geaendert_at} rolle="uhrzeit" />
            </MetaZeile.Zahl>
          </MetaZeile.Teil>
        )}
      </MetaZeile>
    </div>
  );
}

/** Überschrift eines Alarms im Block „Erwartet“: „Alarm · Stichwort“. */
export function alarmTitel(e: Pick<EinsatzAlarmRueckmeldungen, 'stichwort'>): string {
  const stichwort = e.stichwort?.trim();
  return stichwort ? `Alarm · ${stichwort}` : 'Alarm';
}

/**
 * Die Rückmeldungen der Alarme eines Einsatzes (Block „Erwartet“). Folgt dem Lesen des Moduls
 * Nachforderungen wie der Block selbst; ohne Freigabe, ohne Divera-Zählung oder bei einem Fehler
 * gibt es nichts, denn die Zahlen ergänzen den Block nur.
 */
export function useAlarmRueckmeldungen(einsatzId: number): EinsatzAlarmRueckmeldungen[] {
  const { freigaben } = useModulFreigabenStand(einsatzId);
  const frei = istKeyFreigegeben('nachforderungen', freigaben);
  const query = useQuery({
    queryKey: einsatzKeys.alarmRueckmeldungen(einsatzId),
    queryFn: () => ladeAlarmRueckmeldungen(einsatzId),
    enabled: frei,
  });
  return (frei && query.data) || [];
}

/** Ein Alarm mit seinen Rückmeldungen als Zeile im Block „Erwartet“. */
export function AlarmRueckmeldungenKarte({ eintrag }: { eintrag: EinsatzAlarmRueckmeldungen }) {
  return (
    <div data-lfh="erwartet-alarm">
      <Stapel abstand="xxs">
        <MetaZeile>
          <MetaZeile.Teil>{eintrag.quelle_name}</MetaZeile.Teil>
          {eintrag.alarmiert_at && (
            <MetaZeile.Teil mono>
              <ZeitAnzeige wert={eintrag.alarmiert_at} rolle="kurz" />
            </MetaZeile.Teil>
          )}
        </MetaZeile>
        <Textstufe als="span" stufe="kartentitel">
          {alarmTitel(eintrag)}
        </Textstufe>
        <RueckmeldungenZeile r={eintrag.rueckmeldungen} />
      </Stapel>
    </div>
  );
}

function VerfuegbarkeitBand({ v }: { v: DiveraVerfuegbarkeit }) {
  const erster = v.status[0];
  return (
    <Stapel abstand="xs">
      <Kennzahlenband beschriftung={VERFUEGBARKEIT_TITEL}>
        {v.status.map((z) => (
          <Kennzahl key={z.name} titel={z.name} wert={z.anzahl} groesse="klein" />
        ))}
      </Kennzahlenband>
      {erster && v.qualifikationen.length > 0 && (
        <MetaZeile aria-label={`${erster.name} nach Qualifikation`}>
          <MetaZeile.Teil>{erster.name}</MetaZeile.Teil>
          {v.qualifikationen.map((q) => (
            <MetaZeile.Teil key={q.name} mono>{`${q.name} ${q.anzahl}`}</MetaZeile.Teil>
          ))}
        </MetaZeile>
      )}
    </Stapel>
  );
}

/**
 * Paneel „Verfügbarkeit“ auf „Einsätze“ (LLH-2739): die anonyme Personalverfügbarkeit je
 * Divera-Adapter mit eingeschalteter Zählung. Steht nur, wenn es Zahlen gibt; ohne Anlegerecht
 * antwortet der Server 404, dann steht nichts da.
 */
export function VerfuegbarkeitPaneel() {
  const { token } = useRollen();
  const query = useQuery({
    queryKey: globalKeys.verfuegbarkeit(),
    queryFn: ladeVerfuegbarkeit,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });
  const items = query.data?.items ?? [];
  if (items.length === 0) return null;
  const mehrere = items.length > 1;
  return (
    <div data-lfh="divera-verfuegbarkeit">
      <Paneel
        titel={VERFUEGBARKEIT_TITEL}
        meta={mehrere ? undefined : items[0].name}
        style={{ marginBottom: token.margin }}
      >
        {items.map((e) => (
          <PaneelZeile key={e.adapter_id}>
            <Stapel abstand="xs">
              {mehrere && (
                <Textstufe als="span" stufe="kartentitel">
                  {e.name}
                </Textstufe>
              )}
              <VerfuegbarkeitBand v={e.verfuegbarkeit} />
              {e.verfuegbarkeit.geaendert_at && (
                <MetaZeile>
                  <MetaZeile.Teil>
                    Stand{' '}
                    <MetaZeile.Zahl>
                      <ZeitAnzeige wert={e.verfuegbarkeit.geaendert_at} rolle="uhrzeit" />
                    </MetaZeile.Zahl>
                  </MetaZeile.Teil>
                </MetaZeile>
              )}
            </Stapel>
          </PaneelZeile>
        ))}
      </Paneel>
    </div>
  );
}
