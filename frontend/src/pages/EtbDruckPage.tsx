import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, Breadcrumb, Button, Typography, theme } from 'antd';
import { ladeEinsatz } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenFehler, SeitenGeleert, SeitenSkeleton } from '../components/SeitenZustand';
import { istNachSchwaerzungGeleert } from '../offline/nachSchwaerzungGeleert';
import Druckkopf, { druckEinsatzName } from '../components/druck/Druckkopf';
import DruckKnopf from '../components/druck/DruckKnopf';
import { ladeEtbVollstaendig } from '../etb/druckAbruf';
import { auswahlZeilen } from '../etb/druckAuswahl';
import EtbDruckTabelle from '../etb/EtbDruckTabelle';
import { etbFilterPfad, parseEtbDruckFilter } from '../routing/deeplinks';
import { etbTyp } from '../theme/statusFarben';
import { modulName } from '../einsatz/modulRegistry';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { ListenRueckweg } from '../components/ListenRueckweg';

/** „1 200 Einträge" — Tausender mit geschütztem Leerzeichen, Einzahl bei genau einem. */
function umfang(anzahl: number): string {
  const zahl = String(anzahl).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${zahl} ${anzahl === 1 ? 'Eintrag' : 'Einträge'}`;
}

/**
 * Der Stand des Schnappschusses, „181400nov26 · bis Nr. 220“: im Druckkopf und in der Laufzeile
 * jeder Seite derselbe Text.
 */
function standText(
  stand: { geladenAt: string; hoechsteLfdNr: number | null },
  konventionen: AnzeigeKonventionen,
): string {
  const zeit = zeitpunkt(stand.geladenAt, konventionen);
  return stand.hoechsteLfdNr != null ? `${zeit} · bis Nr. ${stand.hoechsteLfdNr}` : zeit;
}

/**
 * ETB-Druckansicht (LFH-22, design.md D5): das Einsatztagebuch für Papier und PDF über den
 * Druckdialog des Browsers.
 *
 * Vollständig oder gar nicht: die Seite lädt alle Einträge der Auswahl (`etb/druckAbruf.ts`,
 * Cursor-Schleife über die bestehende Liste — dieselben Gates, derselbe Filter). Solange nicht
 * alles da ist oder ein Teilabruf scheitert, ist „Drucken" gesperrt; ein Teilausdruck wäre eine
 * falsche Beweisunterlage.
 *
 * Schnappschuss: `einsatzKeys.etbDruck` ist nicht live; „Neu laden" holt neue Einträge.
 *
 * Der Filter kommt aus der Adresse (`parseEtbDruckFilter`), ein unbekannter Wert fällt ganz weg. Ein 403
 * der Liste heißt „kein Zugriff", ohne Druckknopf.
 */
export default function EtbDruckPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const { konventionen } = useAnzeigeKonventionen();
  const [searchParams] = useSearchParams();
  // Über den String memoisiert, nicht über die Instanz (Begründung in `EtbPage`).
  const filterText = searchParams.toString();
  const filter = useMemo(() => parseEtbDruckFilter(new URLSearchParams(filterText)), [filterText]);
  const [geladen, setGeladen] = useState(0);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Nur für den Namen einer gefilterten Einheit. Ohne Modulzugang (403) sagt der Kopf „eine Einheit
  // (Name nicht verfügbar)", nie die Kennung.
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: filter.einheit_id != null,
    retry: false,
  });
  const druckQuery = useQuery({
    queryKey: einsatzKeys.etbDruck(einsatzId, filter),
    queryFn: () => {
      setGeladen(0);
      return ladeEtbVollstaendig(einsatzId, filter, { onFortschritt: setGeladen });
    },
    // Ein Druckbeleg ist ein Schnappschuss: kein stilles Nachladen einer offenen Ansicht.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Beim Öffnen aber der Stand von jetzt: sonst lieferte ein erneuter Besuch innerhalb der
    // Cache-Frist den Schnappschuss des letzten Besuchs. Während des Ladens sperrt `isFetching` den
    // Knopf.
    refetchOnMount: 'always',
    // Ein gescheiterter Abruf wird nicht still wiederholt — die Person entscheidet.
    retry: false,
  });

  if (einsatzQuery.isLoading) return <SeitenSkeleton />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const keinZugriff = druckQuery.error instanceof ApiError && druckQuery.error.status === 403;
  const stand = druckQuery.data;

  const auswahl = auswahlZeilen(filter, {
    konventionen,
    typWort: (t) => etbTyp[t].label,
    einheitName: (eid) => einheitenQuery.data?.find((e) => e.id === eid)?.name,
  });

  const zurueck = etbFilterPfad(einsatzId, filter);

  return (
    <EinsatzSeite
      titel="ETB – Druckansicht"
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: <ListenRueckweg to={zurueck}>{modulName('etb')}</ListenRueckweg> },
            { title: 'Druckansicht' },
          ]}
        />
      }
      aktionen={
        <>
          <Button
            href={zurueck}
            onClick={(e) => {
              // Ein Link mit Knopfgestalt: Strg/⌘+Klick öffnet den neuen Tab wie jeder Link.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              navigate(zurueck);
            }}
          >
            Zurück zum ETB
          </Button>
          {!keinZugriff && (
            <Button onClick={() => void druckQuery.refetch()} disabled={druckQuery.isFetching}>
              Neu laden
            </Button>
          )}
          {!keinZugriff && (
            <DruckKnopf
              typ="primary"
              // Gesperrt, bis alles da ist — auch der Einheitenname für den Kopf.
              gesperrt={
                !druckQuery.isSuccess ||
                druckQuery.isFetching ||
                (filter.einheit_id != null && einheitenQuery.isLoading)
              }
            />
          )}
        </>
      }
    >
      {keinZugriff ? (
        <Alert
          type="info"
          showIcon
          title="Kein Zugriff auf das Einsatztagebuch"
          description="Modul gesperrt oder Aufbewahrungsfrist abgelaufen"
        />
      ) : istNachSchwaerzungGeleert(druckQuery.error) ? (
        <SeitenGeleert onWiederholen={() => void druckQuery.refetch()} />
      ) : druckQuery.isError ? (
        <Alert
          type="error"
          showIcon
          title="Das Tagebuch konnte nicht vollständig geladen werden"
          action={<Button onClick={() => void druckQuery.refetch()}>Erneut laden</Button>}
        />
      ) : !stand || druckQuery.isFetching ? (
        <Typography.Text role="status" aria-live="polite">
          {umfang(geladen)} geladen …
        </Typography.Text>
      ) : (
        <div className="etb-druck-root" data-lfh="druckwurzel">
          <Druckkopf
            dokumentart="Einsatztagebuch"
            einsatz={einsatz}
            sichtbarkeit="immer"
            // Am Bildschirm steht darüber der Seitenkopf mit dem `h1`.
            ebene={2}
            zeilen={[
              { etikett: 'Auswahl', wert: auswahl.join(' · ') },
              { etikett: 'Umfang', wert: umfang(stand.eintraege.length) },
              { etikett: 'Stand', wert: standText(stand, konventionen) },
            ]}
          />
          {stand.eintraege.length === 0 ? (
            <Typography.Paragraph style={{ marginBlockStart: token.margin }}>
              Keine Einträge in dieser Auswahl
            </Typography.Paragraph>
          ) : (
            <EtbDruckTabelle
              // Einsatz und Stand auf jeder Seite, die ihren Tabellenkopf wiederholt (LLH-1837).
              laufzeile={`Einsatztagebuch · ${druckEinsatzName(einsatz)} · Stand ${standText(stand, konventionen)}`}
              eintraege={stand.eintraege}
              berichtigungen={stand.berichtigungen}
              konventionen={konventionen}
            />
          )}
        </div>
      )}
    </EinsatzSeite>
  );
}
