import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Typography } from 'antd';
import { ladePersonenDruck, registrierAnzeige } from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import type { Person } from '../api/types';
import { heuteInZone } from '../anzeige/zeitEingabe';
import { useZeitEingabe } from '../anzeige/ZeitpunktEingabe';
import { DRUCK_ABFRAGE } from '../druck/abfrageOptionen';
import DruckTabelle, { type DruckSpalte } from '../druck/DruckTabelle';
import ListenDruckSeite from '../druck/ListenDruckSeite';
import { umfangText } from '../druck/umfang';
import { serverJetzt } from '../offline/serveruhr';
import { anmeldeKlartext, anmeldeliste, rettungsmittelKurz } from '../personen/anmeldeliste';
import { GESCHLECHT_KURZ } from '../personen/personBefehl';
import { usePzcListen } from '../personen/PzcAnzeige';
import { pzcAnzeige, pzcListenName, pzcStandVon, type PzcAnzeige } from '../personen/pzc';
import { personenPfad } from '../routing/deeplinks';

/** Eine Zeile der Papierform: die Person und ihr Code zum Druckzeitpunkt. */
interface AnmeldeZeile {
  p: Person;
  pzc: PzcAnzeige | null;
}

/** Die Spalten der Ansicht „Anmeldung“ ohne den Knopf, in Vorlesereihenfolge. */
const SPALTEN: readonly DruckSpalte<AnmeldeZeile>[] = [
  { titel: 'Nr.', wert: (z) => registrierAnzeige(z.p.registrier_nr), mono: true },
  { titel: 'PZC', wert: (z) => z.pzc?.code ?? '—', mono: true },
  { titel: 'Klartext', wert: (z) => anmeldeKlartext(z.pzc) },
  { titel: 'Geschl.', wert: (z) => (z.p.geschlecht ? GESCHLECHT_KURZ[z.p.geschlecht] : '—') },
  { titel: 'Rettungsmittel', wert: (z) => rettungsmittelKurz(z.p) ?? '—' },
  { titel: 'Zielklinik', wert: (z) => z.p.transport_zielklinik ?? '—' },
];

/**
 * Druckansicht der Anmeldeliste (LLH-2552, Entwurf
 * `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 4): eine
 * Seite für den Funktisch mit denselben Zeilen und Spalten wie die Ansicht „Anmeldung“, ohne
 * Auswahl. Kopf mit Einsatz und Stand (Serveruhr) aus `ListenDruckSeite`, darunter die PZC-Liste
 * der Codes.
 *
 * Die Personen kommen wie bei der Betroffenenliste über `GET …/persons/print`: jeder Abruf ist ein
 * `druck`-Eintrag im Zugriffsprotokoll. Deshalb kein Retry, nicht live, beim Öffnen frisch
 * (`DRUCK_ABFRAGE`). Das Alter im Code gilt am Tag des Abrufs.
 */
export default function AnmeldelisteDruckPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { zone } = useZeitEingabe();
  const listen = usePzcListen();

  const druckQuery = useQuery({
    queryKey: einsatzKeys.anmeldelisteDruck(einsatzId),
    queryFn: async () => ({
      personen: await ladePersonenDruck(einsatzId),
      geladenAt: serverJetzt().toISOString(),
    }),
    ...DRUCK_ABFRAGE,
    // Keine Personendaten im Speicher, wenn die Ansicht verlassen ist.
    gcTime: 0,
  });
  const daten = druckQuery.data;
  // Felder hier lesen, nicht erst im Rahmen (Begründung in `PersonenDruckPage`).
  const { isSuccess, isFetching, isError, error, refetch } = druckQuery;
  const zeilen = useMemo<AnmeldeZeile[]>(() => {
    if (!daten) return [];
    const heute = heuteInZone(zone, serverJetzt());
    return anmeldeliste(daten.personen).map((p) => ({
      p,
      pzc: pzcAnzeige(pzcStandVon(p), p, listen.data?.lists, heute),
    }));
  }, [daten, listen.data, zone]);
  // Die Liste der Codes in Worten; mehrere, wenn Organisation oder Einsatz inzwischen gewechselt
  // haben und ältere Stände noch auf der vorigen stehen.
  const listenNamen = useMemo(() => {
    const kennungen = new Set(zeilen.map((z) => z.p.transport_pzc_liste).filter(Boolean));
    return (listen.data?.lists ?? []).filter((l) => kennungen.has(l.key)).map(pzcListenName);
  }, [zeilen, listen.data]);

  return (
    <ListenDruckSeite
      einsatzId={einsatzId}
      modul="Betroffene"
      zurueckPfad={personenPfad(einsatzId, { ansicht: 'anmeldung' })}
      dokumentart="Anmeldeliste"
      // Ohne geladene PZC-Listen fehlte der Klartext auf dem Blatt: „Drucken“ wartet auf sie.
      abfrage={{
        isSuccess: isSuccess && !listen.isLoading,
        isFetching: isFetching || listen.isLoading,
        isError,
        error,
        refetch,
      }}
      stand={daten && { geladenAt: daten.geladenAt, anzahl: zeilen.length }}
      auswahl="mit Transport, ohne Verbleib"
      umfang={(n) => umfangText(n, 'Patient', 'Patienten')}
      hinweis="Zugriff wird protokolliert."
    >
      {listenNamen.length > 0 && (
        <Typography.Paragraph data-lfh="anmeldeliste-pzc-liste">
          PZC-Liste: {listenNamen.join(', ')}
        </Typography.Paragraph>
      )}
      <DruckTabelle
        kennung="anmeldeliste-tabelle"
        spalten={SPALTEN}
        zeilen={zeilen}
        schluessel={(z) => z.p.id}
      />
    </ListenDruckSeite>
  );
}
