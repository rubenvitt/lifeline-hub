import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { uebungszeit } from '../../../anzeige/dauer';
import { einsatzKeys } from '../../../api/queryKeys';
import type { UebungEinlage } from '../../../api/types';
import { ladeEinlagen } from '../../../api/uebung';
import DruckTabelle, { type DruckSpalte } from '../../../druck/DruckTabelle';
import ListenDruckSeite from '../../../druck/ListenDruckSeite';
import { umfangText } from '../../../druck/umfang';
import { serverJetzt } from '../../../offline/serveruhr';
import { regiePfad } from '../../../routing/deeplinks';
import { REAKTION, WEG } from '../../../stammdaten/drehbuch/drehbuchText';
import { absender, einlageNr, empfaenger } from './regieModell';
import './regieplanDruck.css';

const AUSGABE = { sprechzettel: 'Sprechzettel', digital: 'digital' } as const;

/**
 * Regieplan – Druckansicht (LLH-2717): alle Einlagen der Übung nach Übungszeit, mit Kästchen zum
 * Abhaken auf Papier. Für die, die die Übung leiten (der Server liefert die Einlagen nur
 * ihnen). Liest die Einlagen der Regie unter deren Key: ein Plan ändert sich im Lauf nicht, nur
 * der Zustand der Einlagen, und den hakt das Papier selbst ab.
 */
export default function RegieplanDruckPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const abfrage = useQuery({
    queryKey: einsatzKeys.uebungEinlagen(einsatzId),
    queryFn: () => ladeEinlagen(einsatzId),
  });
  const { isSuccess, isFetching, isError, error, refetch, data, dataUpdatedAt } = abfrage;
  const einlagen = [...(data?.injects ?? [])].sort((a, b) => a.at_ms - b.at_ms || a.nr - b.nr);

  return (
    <ListenDruckSeite
      einsatzId={einsatzId}
      modul="Regie"
      zurueckPfad={regiePfad(einsatzId)}
      dokumentart="Regieplan"
      abfrage={{ isSuccess, isFetching, isError, error, refetch }}
      stand={
        data && {
          geladenAt: (dataUpdatedAt ? new Date(dataUpdatedAt) : serverJetzt()).toISOString(),
          anzahl: einlagen.length,
        }
      }
      auswahl="Alle Einlagen des Drehbuchs"
      umfang={(n) => umfangText(n, 'Einlage', 'Einlagen')}
    >
      <div className="regieplan-blatt">
        <RegieplanTabelle einlagen={einlagen} />
      </div>
    </ListenDruckSeite>
  );
}

function erwartet(e: UebungEinlage): string {
  const teile = [e.expect.map((r) => REAKTION[r]).join(' · '), e.expect_note ?? ''].filter(Boolean);
  const notiz = e.note ? `Regie: ${e.note}` : '';
  return [teile.join(' – '), notiz].filter(Boolean).join('\n') || '—';
}

export function RegieplanTabelle({ einlagen }: { einlagen: readonly UebungEinlage[] }) {
  const spalten: DruckSpalte<UebungEinlage>[] = [
    { titel: '✓', wert: () => <span className="regieplan-kaestchen" aria-hidden="true" /> },
    { titel: 'Nr.', mono: true, wert: (e) => einlageNr(e.nr) },
    { titel: 'T+', mono: true, wert: (e) => uebungszeit(e.at_ms) },
    { titel: 'Weg', wert: (e) => WEG[e.channel] },
    { titel: 'Von → An', wert: (e) => `${absender(e)} → ${empfaenger(e)}` },
    { titel: 'Wortlaut', wert: (e) => e.text },
    { titel: 'Erwartet / Regie-Notiz', wert: erwartet },
    { titel: 'Ausgabe', wert: (e) => AUSGABE[e.output] },
  ];
  return (
    <DruckTabelle
      kennung="regieplan-tabelle"
      spalten={spalten}
      zeilen={einlagen}
      schluessel={(e) => e.nr}
    />
  );
}
