import { App, Breadcrumb, Button } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  einsaetzePfad,
  einsatzPfad,
  parseUhsAufnahmeRueckweg,
  uhsAufnahmeZurueckPfad,
  uhsDetailPfad,
  type UhsAufnahmeRueckweg,
} from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { useEffect, useState } from 'react';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { listeUhs } from '../api/einsatzUhs';
import { einsatzKeys } from '../api/queryKeys';
import UhsAnlegenModal from './uhs/UhsAnlegenModal';
import type { Uhs, UhsStatus, UhsTyp } from '../api/types';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenFehler, SeitenStandVeraltet } from '../components/SeitenZustand';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconArzttasche } from '../icons';
import { uhsStatus, uhsTyp } from '../theme/statusFarben';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../components/listenGedaechtnis';
import { KennungsLink } from '../components/kennungsLink';
import { modulName } from '../einsatz/modulRegistry';
import { Status } from '../components/instrument/Status';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

const TYP_FILTER = (Object.keys(uhsTyp) as UhsTyp[]).map((t) => ({
  text: uhsTyp[t].label,
  value: t,
}));
/** Status in der Reihenfolge des Lebenslaufs (geplant → aktiv → aufgelöst), nicht nach Alphabet. */
const STATUS_FOLGE = Object.keys(uhsStatus) as UhsStatus[];
const STATUS_FILTER = STATUS_FOLGE.map((s) => ({ text: uhsStatus[s].label, value: s }));

/** Was das Gedächtnis von den Spalten wissen muss; die Spalten selbst hängen an `einsatzId`. */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'bezeichnung', sorter: true },
  { key: 'typ', sorter: true, filters: TYP_FILTER },
  { key: 'status', sorter: true, filters: STATUS_FILTER },
  { key: 'standort', sorter: true },
];

export default function UnfallhilfsstellenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  /**
   * Sortierung und Kopffilter stehen in der Adresse (LLH-1096, `components/listenGedaechtnis.ts`);
   * der Hook gehört der Seite und steht vor jedem frühen Ausstieg. Ohne Vorgabe: unsortiert steht
   * die Liste in der Reihenfolge des Servers wie bisher.
   */
  const gedaechtnis = useListenGedaechtnis('unfallhilfsstellen', GEDAECHTNIS_SPALTEN, {
    einsatzId,
  });
  // Live-Updates über useEinsatzLiveStream im EinsatzLayout.

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
  });

  const [anlegen, setAnlegen] = useState(false);
  /**
   * Kam der Auftrag aus der Aufnahme einer Person (LLH-2414, „UHS anlegen“ in der Auswahl), trägt er
   * die getippte Bezeichnung und den Rückweg: nach dem Anlegen geht es mit der neuen UHS dorthin
   * zurück, nach dem Abbrechen ohne. Festgehalten beim Lesen, weil der Auftrag danach geräumt wird.
   */
  const [ausAufnahme, setAusAufnahme] = useState<{
    bezeichnung?: string;
    rueckweg: UhsAufnahmeRueckweg;
  } | null>(null);
  const navigate = useNavigate();
  const { message } = App.useApp();

  const schreibgeschuetzt = !darfImEinsatzSchreiben(einsatzQuery.data, 'unfallhilfsstellen');

  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  // Schnellaktion: ?neu=1 öffnet den Anlegen-Dialog, sobald die Rechte feststehen. Einmal je
  // Verlaufseintrag (`useLinkAuftrag`, LLH-1558), geräumt aus einer Kopie statt der Instanz, die
  // Render und andere Effekte lesen.
  //
  // Die Rechte stehen erst mit dem geladenen Einsatz fest (LLH-2506): beim Laden, nach einem
  // gescheiterten Abruf und ohne Netz bleibt der Auftrag liegen, „Erneut abrufen“ führt ihn aus.
  // Kam er aus der Aufnahme einer Person und darf hier niemand anlegen, geht es sofort mit Grund
  // dorthin zurück: geräumt stünde man sonst ohne Rückweg auf der Liste.
  const einsatzFuerAuftrag = einsatzQuery.data;
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (!einsatzFuerAuftrag) return;
    const rueckweg = parseUhsAufnahmeRueckweg(searchParams);
    if (schreibgeschuetzt && rueckweg) {
      // Verbraucht, ohne die Adresse zu ändern: die Navigation unten ersetzt den Eintrag.
      neuAuftrag.weiter(() => {});
      // Mit Schlüssel: StrictMode führt den Effekt in der Entwicklung zweimal aus (`useLinkAuftrag`).
      void message.info({
        key: 'uhs-nicht-angelegt',
        content: `UHS nicht angelegt · ${einsatzRechteGrund(einsatzFuerAuftrag, 'unfallhilfsstellen')}`,
      });
      navigate(uhsAufnahmeZurueckPfad(einsatzId, rueckweg), { replace: true });
      return;
    }
    if (!schreibgeschuetzt) {
      setAnlegen(true);
      setAusAufnahme(
        rueckweg ? { bezeichnung: searchParams.get('bezeichnung') ?? undefined, rueckweg } : null,
      );
    }
    neuAuftrag.raeume('neu', 'bezeichnung', 'aufnahme', 'aufnahme_von');
  }, [
    searchParams,
    neuAuftrag,
    einsatzFuerAuftrag,
    schreibgeschuetzt,
    message,
    navigate,
    einsatzId,
  ]);

  // Sortieren und Filtern (LLH-1096, Spec `tabellen-sortieren-filtern`): jede Spalte sortiert,
  // Typ und Status sind Wertelisten und filtern. Standort ist Freitext: sortierbar, ohne Filter.
  const spalten: KatalogSpalte<Uhs>[] = [
    {
      key: 'bezeichnung',
      title: 'Bezeichnung',
      dataIndex: 'bezeichnung',
      sorter: (a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de'),
      render: (b: string, u) => (
        <KennungsLink to={uhsDetailPfad(einsatzId, u.id)}>{b}</KennungsLink>
      ),
    },
    {
      key: 'typ',
      title: 'Typ',
      dataIndex: 'typ',
      sorter: (a, b) => uhsTyp[a.typ].label.localeCompare(uhsTyp[b.typ].label, 'de'),
      filters: TYP_FILTER,
      onFilter: (wert, u) => u.typ === wert,
      render: (t: UhsTyp) => uhsTyp[t].label,
    },
    {
      key: 'status',
      title: 'Status',
      dataIndex: 'status',
      sorter: (a, b) => STATUS_FOLGE.indexOf(a.status) - STATUS_FOLGE.indexOf(b.status),
      filters: STATUS_FILTER,
      onFilter: (wert, u) => u.status === wert,
      render: (s: UhsStatus) => <Status darstellung={uhsStatus[s]} />,
    },
    {
      key: 'standort',
      title: 'Standort',
      dataIndex: 'standort',
      sorter: (a, b) => (a.standort ?? '').localeCompare(b.standort ?? '', 'de'),
      render: (s: string | null) => s ?? '—',
    },
  ];

  // Zwei Ebenen, getrennt gehalten:
  //
  // Seitenzustand — nur `einsatzQuery`. Breadcrumb und Schreibrecht hängen an ihr; nur sie
  // rechtfertigt einen Frühausstieg.
  //
  // Listenzustand — `uhsQuery`. Ihr Zustand gehört an die Stelle der Liste (unten), nicht in diesen
  // Guard: sonst stünde die ganze Seite im Ladebild oder Fehler.
  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="unfallhilfsstellen" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz konnte nicht geladen werden"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }

  const alle = uhsQuery.data ?? [];

  /**
   * Zwei Lagen, zwei Antworten — der Fehler allein reicht als Bedingung nicht. Ohne Zeilen im
   * Zwischenspeicher tritt der Fehler an die Stelle der Tabelle, sonst behauptete „Noch keine
   * Unfallhilfsstellen erfasst" eine leere Lage. Mit Zeilen bleiben sie stehen und bekommen ein
   * Banner: echt, nur womöglich alt.
   *
   * Gemessen an der ungefilterten Menge (Muster `TierePage`/`SchaedenPage`): an einer engeren Sicht
   * gemessen kippte die Seite bei jedem Filter mit null Treffern in den Fehlerzweig.
   */
  // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht leer (LLH-2376); die Tabelle zeigte
  // sonst „Noch keine Unfallhilfsstellen erfasst“.
  const listeGescheitert = (uhsQuery.isError || angehaltenOhneStand(uhsQuery)) && alle.length === 0;
  const standVeraltet = uhsQuery.isError && alle.length > 0;

  return (
    <EinsatzSeite
      titel={modulName('unfallhilfsstellen')}
      dataUpdatedAt={uhsQuery.dataUpdatedAt}
      // Leer keine Null: die Startfläche sagt, dass keine erfasst ist (LLH-2640).
      meta={uhsQuery.isSuccess && alle.length > 0 ? `${alle.length} Hilfsstellen` : undefined}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to={einsaetzePfad()}>Einsätze</Link> },
            { title: <Link to={einsatzPfad(einsatzId)}>{einsatzQuery.data?.bezeichnung}</Link> },
            { title: modulName('unfallhilfsstellen') },
          ]}
        />
      }
      haupt={
        <Button type="primary" disabled={schreibgeschuetzt} onClick={() => setAnlegen(true)}>
          Neu
        </Button>
      }
      isHauptImKopf={schreibgeschuetzt}
      // Zweiter Bedienweg auf die Primäraktion („Neue Zeile" in der Palette) — mit demselben
      // Rechte-Riegel wie der Knopf (dort `disabled`).
      neueZeile={schreibgeschuetzt ? undefined : () => setAnlegen(true)}
    >
      {/* Der Fehler tauscht die Tabelle aus: `Datensicht` führt den Kartenzweig an `Liste`,
          deren Vertrag keinen Fehlerbegriff kennt. Der Leertext ist gleich dem aus
          `UnfallhilfsstellenDefault`. */}
      {listeGescheitert ? (
        <SeitenFehler
          text="Unfallhilfsstellen konnten nicht geladen werden"
          ursache={uhsQuery.error}
          onWiederholen={() => void uhsQuery.refetch()}
        />
      ) : uhsQuery.isSuccess && alle.length === 0 ? (
        // Startfläche (LLH-2640): dieselbe Anlage wie im Kopf; ohne Schreibrecht gesperrt mit Grund.
        <SeitenAnfang
          titel="Noch keine Unfallhilfsstellen erfasst"
          gesperrt={
            schreibgeschuetzt && einsatzQuery.data
              ? einsatzRechteGrund(einsatzQuery.data, 'unfallhilfsstellen')
              : null
          }
          einstiege={[
            {
              label: 'Erste Unfallhilfsstelle anlegen',
              icon: IconArzttasche,
              onClick: () => setAnlegen(true),
            },
          ]}
        />
      ) : (
        <>
          {standVeraltet && (
            <SeitenStandVeraltet
              deckt={[einsatzKeys.uhs(einsatzId)]}
              onWiederholen={() => void uhsQuery.refetch()}
            />
          )}
          <KatalogTabelle<Uhs>
            rowKey="id"
            loading={uhsQuery.isLoading}
            dataSource={alle}
            columns={spalten}
            gedaechtnis={gedaechtnis}
            mehrzahl="Hilfsstellen"
            pagination={false}
            locale={{ emptyText: 'Noch keine Unfallhilfsstellen erfasst' }}
          />
        </>
      )}

      {/* Nach dem Anlegen in die neue UHS (LLH-1921), wie Bereitstellungsraum und Switcher. */}
      <UhsAnlegenModal
        einsatzId={einsatzId}
        open={anlegen}
        bezeichnung={ausAufnahme?.bezeichnung}
        onClose={() => setAnlegen(false)}
        onAngelegt={(uhs) =>
          navigate(
            ausAufnahme
              ? uhsAufnahmeZurueckPfad(einsatzId, ausAufnahme.rueckweg, uhs.id)
              : uhsDetailPfad(einsatzId, uhs.id),
          )
        }
        onAbgebrochen={() => {
          if (ausAufnahme) navigate(uhsAufnahmeZurueckPfad(einsatzId, ausAufnahme.rueckweg));
          setAusAufnahme(null);
        }}
      />
    </EinsatzSeite>
  );
}
