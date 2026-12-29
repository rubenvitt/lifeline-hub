import { Breadcrumb, Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { ohneStand } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import { ladeEvakuierung } from '../api/evakuierung';
import { einsatzKeys } from '../api/queryKeys';
import BezirkTabelle from '../betreuung/BezirkTabelle';
import EvakuierungKennzahlen from '../betreuung/EvakuierungKennzahlen';
import { useFilterImKopf } from '../betreuung/useFilterImKopf';
import { useBezirkHandlungen } from '../betreuung/useBezirkHandlungen';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenFehler, SeitenStandVeraltet } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { modulName } from '../einsatz/modulRegistry';
import { darfBeantragen, darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { evakuierungsbezirkPfad, parseRouteId } from '../routing/deeplinks';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { IconAbmelden } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';

/** Fläche mit Sortierung und Filtern, die „Filter“ am Handy im neuen Rahmen aufklappt. */
const WAHLEN_ID = 'evakuierung-wahlen';

/**
 * Fachmodul Evakuierung (LLH-1034, bis dahin der obere Block der Betreuungsseite): Räumungsbezirke
 * mit ihrem Stand „evakuiert". Jeder Bezirk hat seine Detailseite (LLH-1076,
 * `pages/EvakuierungsbezirkPage.tsx`); `?bezirk=<id>` ist Altadresse (auch aus `…/betreuung?bezirk=`,
 * die die Betreuungsseite hierher umleitet) und führt vor jedem Abruf auf die Detailseite.
 *
 * Aufbau: Kopf mit genau einer Primäraktion „Evakuierungsbezirk anlegen", darunter das
 * Kennzahlenband der Räumung (entfällt ohne aktiven Bezirk), darunter die Bezirkstabelle mit
 * „Stand melden" je Zeile und dem Verlauf als Aufklappbereich. Handlungen und Dialoge liegen in
 * `useBezirkHandlungen`, damit eine Detailseite eines Bezirks dieselben nutzt.
 *
 * Live: Mutationen und das `evakuierung`-Ereignis invalidieren `einsatzKeys.evakuierung`; dasselbe
 * Fach speist Modulzähler und die Kennzahl „Evakuiert" im Lage-Dashboard.
 */
export default function EvakuierungPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const [params] = useSearchParams();
  const altBezirk = parseRouteId(params.get('bezirk') ?? undefined);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const evakuierungQuery = useQuery({
    queryKey: einsatzKeys.evakuierung(einsatzId),
    queryFn: () => ladeEvakuierung(einsatzId),
    enabled: altBezirk == null,
  });
  const darfSchreiben = einsatzQuery.data
    ? darfImEinsatzSchreiben(einsatzQuery.data, 'evakuierung')
    : false;
  const bezirke = useMemo(() => evakuierungQuery.data?.bezirke ?? [], [evakuierungQuery.data]);

  const handlungen = useBezirkHandlungen({ einsatzId, bezirke, darfSchreiben });
  const filter = useFilterImKopf(WAHLEN_ID);

  // Altadresse `?bezirk=<id>` (LLH-1076, design.md D2): auf die Detailseite. Ein unbekannter oder
  // fremder Bezirk führt von dort zurück hierher, ohne Parameter.
  if (altBezirk != null) {
    return <Navigate to={evakuierungsbezirkPfad(einsatzId, altBezirk)} replace />;
  }

  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="evakuierung" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;

  // Fehler ist nicht leer: ohne Daten tritt der Fehler an die Stelle von Band und Tabelle, mit
  // Daten bleiben sie stehen und bekommen ein Banner.
  // Ohne Netz angehalten und ohne Stand zählt wie gescheitert (LLH-2376): sonst Kennzahlen mit
  // Nullen und „Keine Evakuierungsbezirke“ für einen Stand, der nie geladen wurde.
  const gescheitert = ohneStand(evakuierungQuery);
  const veraltet = evakuierungQuery.isError && evakuierungQuery.data != null;
  const ladend = evakuierungQuery.isLoading;
  const leer = evakuierungQuery.data != null && bezirke.length === 0;

  // Startfläche des leeren Bestands (LLH-2640, Variante A): der eine Weg des Kopfes.
  const anfang = (
    <SeitenAnfang
      titel="Keine Evakuierungsbezirke"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'evakuierung')}
      einstiege={[
        { label: 'Ersten Bezirk anlegen', icon: IconAbmelden, onClick: handlungen.oeffneAnlegen },
      ]}
    />
  );

  return (
    <EinsatzSeite
      titel={modulName('evakuierung')}
      // Leer steht keine Null: die Startfläche sagt, dass kein Bezirk angelegt ist (LLH-2640).
      meta={
        evakuierungQuery.data && !leer
          ? `${bezirke.length} ${bezirke.length === 1 ? 'Bezirk' : 'Bezirke'}`
          : undefined
      }
      dataUpdatedAt={evakuierungQuery.dataUpdatedAt}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('evakuierung') },
          ]}
        />
      }
      // Auch beim Laden: Käme die Taste erst mit den Daten, rückte alles darunter.
      aktionen={!gescheitert && !leer && filter.knopf}
      // Gesperrt statt versteckt: der Hinweis darunter nennt den Grund.
      haupt={
        <Button type="primary" disabled={!darfSchreiben} onClick={handlungen.oeffneAnlegen}>
          Evakuierungsbezirk anlegen
        </Button>
      }
      isHauptImKopf={!darfSchreiben}
      neueZeile={darfSchreiben ? handlungen.oeffneAnlegen : undefined}
      hinweis={
        <SeitenHinweise
          rechteFehlt={!darfSchreiben}
          rechteText={einsatzRechteGrund(einsatz, 'evakuierung')}
          fehler={handlungen.ruecknahmeFehler}
          fehlerTitel="Meldung konnte nicht zurückgenommen werden"
        />
      }
    >
      {gescheitert ? (
        <SeitenFehler
          text="Evakuierung konnte nicht geladen werden"
          ursache={evakuierungQuery.error}
          onWiederholen={() => void evakuierungQuery.refetch()}
        />
      ) : (
        <>
          {veraltet && (
            <SeitenStandVeraltet
              deckt={[einsatzKeys.evakuierung(einsatzId)]}
              onWiederholen={() => void evakuierungQuery.refetch()}
            />
          )}
          <EvakuierungKennzahlen bezirke={bezirke} ladend={ladend} />
          <BezirkTabelle
            einsatzId={einsatzId}
            bezirke={bezirke}
            ladend={ladend}
            darfSchreiben={darfSchreiben}
            // „Stand melden“ am Spiegel als Antrag (LLH-1492, D13).
            darfMelden={darfBeantragen(einsatz, 'evakuierung')}
            onStandMelden={handlungen.oeffneStand}
            onAktion={handlungen.bezirkAktion}
            anfang={anfang}
            filter={filter.liste}
          />
        </>
      )}
      {handlungen.dialoge}
    </EinsatzSeite>
  );
}
