import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { uebungszeit } from '../../../anzeige/dauer';
import { einsatzKeys } from '../../../api/queryKeys';
import type { AuswertungEinlage, AuswertungEreignis, UebungAuswertung } from '../../../api/types';
import { ladeAuswertung } from '../../../api/uebung';
import DruckTabelle, { type DruckSpalte } from '../../../druck/DruckTabelle';
import ListenDruckSeite from '../../../druck/ListenDruckSeite';
import { umfangText } from '../../../druck/umfang';
import { serverJetzt } from '../../../offline/serveruhr';
import { auswertungPfad } from '../../../routing/deeplinks';
import { REAKTION, WEG } from '../../../stammdaten/drehbuch/drehbuchText';
import {
  eingangWort,
  erfasstText,
  laengsteText,
  nachweisText,
  reaktionText,
  schrittDauer,
  schrittZeit,
} from './auswertungModell';
import { einlageNr, empfaenger } from './regieModell';
import './regieplanDruck.css';

/**
 * Auswertung der Übung – Druckansicht (LLH-2724): Zusammenfassung, Einlagen mit ihren Zeiten und
 * erwarteten Reaktionen, Ereignisse gespielter Stellen. Für die Nachbesprechung auf Papier; die
 * Notizen der Regie zu einer Reaktion bleiben am Bildschirm.
 */
export default function AuswertungDruckPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const [suche] = useSearchParams();
  const uebungId = Number(suche.get('uebung'));
  const abfrage = useQuery({
    queryKey: einsatzKeys.uebungAuswertung(einsatzId, uebungId),
    queryFn: () => ladeAuswertung(einsatzId, uebungId),
    enabled: uebungId > 0,
  });
  const { isSuccess, isFetching, isError, error, refetch, data, dataUpdatedAt } = abfrage;

  return (
    <ListenDruckSeite
      einsatzId={einsatzId}
      modul="Regie"
      zurueckPfad={auswertungPfad(einsatzId, uebungId || undefined)}
      dokumentart="Auswertung der Übung"
      abfrage={{ isSuccess, isFetching, isError, error, refetch }}
      stand={
        data && {
          geladenAt: (dataUpdatedAt ? new Date(dataUpdatedAt) : serverJetzt()).toISOString(),
          anzahl: data.injects.length,
        }
      }
      auswahl={data?.exercise.title ?? 'Übung'}
      umfang={(n) => umfangText(n, 'Einlage', 'Einlagen')}
    >
      {data && <AuswertungBlatt auswertung={data} />}
    </ListenDruckSeite>
  );
}

function zusammenfassung(a: UebungAuswertung): string[] {
  const s = a.summary;
  const zeilen = [
    `Einlagen ${s.injects} (digital ${s.digital}, vorgelesen ${s.read_out}, übersprungen ${s.skipped}, nicht gelaufen ${s.not_run})`,
    `Ereignisse gespielter Stellen ${s.events}`,
    `Erwartet erfüllt ${s.reactions_met} von ${s.reactions_expected} · offen geblieben ${s.open_items}`,
  ];
  if (s.to_seen.median_ms != null) {
    zeilen.push(
      `Bis gesichtet: Median ${schrittDauer({ at: '', after_ms: s.to_seen.median_ms })}, längste ${laengsteText(s.to_seen.longest)}`,
    );
  }
  if (s.to_done.median_ms != null) {
    zeilen.push(
      `Bis erledigt: Median ${schrittDauer({ at: '', after_ms: s.to_done.median_ms })}, längste ${laengsteText(s.to_done.longest)}`,
    );
  }
  if (!a.clock_exact) zeilen.push('Zeiten genähert');
  return zeilen;
}

function eingang(e: AuswertungEinlage): string {
  if (e.state === 'uebersprungen') return 'übersprungen';
  if (e.state !== 'eingespielt') return 'nicht gelaufen';
  return `${schrittZeit(e.received)} ${eingangWort(e)}`;
}

function erwartet(e: AuswertungEinlage): string {
  return e.reactions.map((r) => reaktionText(r, REAKTION[r.kind])).join('\n') || '—';
}

export function AuswertungBlatt({ auswertung }: { auswertung: UebungAuswertung }) {
  const einlagen: DruckSpalte<AuswertungEinlage>[] = [
    { titel: 'Nr.', mono: true, wert: (e) => einlageNr(e.nr) },
    { titel: 'T+ Plan', mono: true, wert: (e) => uebungszeit(e.at_ms) },
    { titel: 'Weg', wert: (e) => WEG[e.channel] },
    { titel: 'Von → An', wert: (e) => `${e.from} → ${empfaenger(e)}` },
    { titel: 'Eingang', mono: true, wert: eingang },
    {
      titel: 'Erfasst',
      wert: (e) =>
        e.state === 'eingespielt'
          ? [erfasstText(e), e.captured?.step ? schrittZeit(e.captured.step) : '']
              .filter(Boolean)
              .join(' · ')
          : '',
    },
    { titel: 'Gesichtet', mono: true, wert: (e) => schrittZeit(e.seen) },
    { titel: 'Erledigt', mono: true, wert: (e) => schrittZeit(e.done) },
    { titel: 'Erwartet', wert: erwartet },
  ];
  const ereignisse: DruckSpalte<AuswertungEreignis>[] = [
    { titel: 'T+', mono: true, wert: (v) => schrittZeit(v.received) },
    { titel: 'Stelle', wert: (v) => v.station },
    { titel: 'Meldung', wert: (v) => `${nachweisText(v.report)} – ${v.text}` },
    { titel: 'Gesichtet', mono: true, wert: (v) => schrittZeit(v.seen) },
    { titel: 'Erledigt', mono: true, wert: (v) => schrittZeit(v.done) },
  ];
  return (
    <div className="regieplan-blatt" data-lfh="auswertung-druck">
      <h2>Zusammenfassung</h2>
      <ul>
        {zusammenfassung(auswertung).map((z) => (
          <li key={z}>{z}</li>
        ))}
      </ul>
      <h2>Einlagen</h2>
      <DruckTabelle
        kennung="auswertung-einlagen"
        spalten={einlagen}
        zeilen={auswertung.injects}
        schluessel={(e) => e.nr}
      />
      {auswertung.events.length > 0 && (
        <>
          <h2>Ereignisse gespielter Stellen</h2>
          <DruckTabelle
            kennung="auswertung-ereignisse"
            spalten={ereignisse}
            zeilen={auswertung.events}
            schluessel={(v) => v.report.id}
          />
        </>
      )}
    </div>
  );
}
