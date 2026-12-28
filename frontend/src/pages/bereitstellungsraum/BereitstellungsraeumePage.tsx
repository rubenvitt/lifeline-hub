import { dauer } from '../../anzeige/dauer';
import { Breadcrumb, Button } from 'antd';
import type { Dayjs } from 'dayjs';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { freigabeVon } from '../../einsatz/modulRegistry';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { MODUL_EINHEITEN_GESPERRT } from '../../components/nurAnsicht';
import { useEffect, useMemo, useState } from 'react';
import { bereitstellungsraumDetailPfad, einsaetzePfad, einsatzPfad } from '../../routing/deeplinks';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { angehaltenOhneStand } from '../../api/abrufZustand';
import { ladeEinsatz } from '../../api/einsaetze';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { listeBr } from '../../api/einsatzBereitstellungsraum';
import { listeEinheiten } from '../../api/einheiten';
import { listeNachforderungen } from '../../api/nachforderungen';
import { erwartetJeRaum } from '../../bereitstellungsraum/erwarteteNachforderungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { BrListenEintrag, BrStatus } from '../../api/types';
import EinsatzSeite from '../../components/EinsatzSeite';
import { SeitenFehler, SeitenStandVeraltet } from '../../components/SeitenZustand';
import { SeitenAnfang } from '../../components/SeitenAnfang';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { IconLagerhalle } from '../../icons';
import { brStatus } from '../../theme/statusFarben';
import KatalogTabelle, { type KatalogSpalte } from '../../components/KatalogTabelle';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../../components/listenGedaechtnis';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import { staerkeImRaum } from '../../bereitstellungsraum/brZahlen';
import { useUhr } from '../../abloesung/useUhr';
import { WARTET_LANGE, wartetLange, wartezeitMinuten } from './brBelegungKern';
import BrAnlegenModal from './BrAnlegenModal';
import { KennungsLink } from '../../components/kennungsLink';
import { useRollen } from '../../components/instrument';
import { modulName } from '../../einsatz/modulRegistry';
import { Status } from '../../components/instrument/Status';
import { ModulGerippeSeite } from '../../einsatz/ModulWechselGerippe';

/** Status in der Reihenfolge des Lebenslaufs (geplant → aktiv → aufgelöst), nicht nach Alphabet. */
const STATUS_FOLGE = Object.keys(brStatus) as BrStatus[];
const STATUS_FILTER = STATUS_FOLGE.map((s) => ({ text: brStatus[s].label, value: s }));

/** Was das Gedächtnis von den Spalten wissen muss; die Spalten selbst hängen an Daten und Uhr. */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'bezeichnung', sorter: true },
  { key: 'status', sorter: true, filters: STATUS_FILTER },
  { key: 'standort', sorter: true },
  { key: 'staerke', sorter: true },
  { key: 'fahrzeuge', sorter: true },
  { key: 'einheiten', sorter: true },
  { key: 'wartezeit', sorter: true },
  { key: 'erwartet', sorter: true },
];
/** Die Abschnitte stehen erst mit den Räumen fest (Filterwerte aus `abschnitt_name`). */
const GEDAECHTNIS_AUS_DATEN: readonly string[] = ['abschnitt'];

/** Kräfte im Raum als eine Zahl für die Sortierung; unvollständig und leer stehen unten. */
function staerkeSumme(br: BrListenEintrag, einheiten: Parameters<typeof staerkeImRaum>[1]): number {
  const { staerke, unvollstaendig } = staerkeImRaum(br.einheit_ids, einheiten);
  if (unvollstaendig || staerke == null) return -1;
  return staerke.fuehrer + staerke.unterfuehrer + staerke.mannschaft;
}

function wartezeitSortWert(br: BrListenEintrag, jetzt: Dayjs): number {
  const seit = br.belegung.laengste_seit_at;
  return seit ? wartezeitMinuten(seit, jetzt) : -1;
}

export default function BereitstellungsraeumePage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  /**
   * Sortierung und Kopffilter stehen in der Adresse (LLH-1096, `components/listenGedaechtnis.ts`);
   * der Hook gehört der Seite und steht vor jedem frühen Ausstieg. Ohne Vorgabe: unsortiert steht
   * die Liste in der Reihenfolge des Servers wie bisher.
   */
  const gedaechtnis = useListenGedaechtnis('bereitstellungsraeume', GEDAECHTNIS_SPALTEN, {
    einsatzId,
    ausDaten: GEDAECHTNIS_AUS_DATEN,
  });
  const navigate = useNavigate();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const brQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
  });
  // Für die Stärke im Raum (LLH-1095 D13). Ohne Freigabe Einheiten keine Anfrage, „Stärke“ nennt
  // die Sperre (LLH-1462); bei einem Fehler bleibt `data` leer, und „Stärke“ zeigt „—“.
  const freigaben = useModulFreigaben(einsatzId);
  const einheitenFrei = freigabeVon('einheiten', freigaben);
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei === true,
  });
  // „Erwartet“ (LLH-2412): offene Nachforderungen je Raum aus der Liste des Einsatzes (derselbe
  // Cache wie deren Seite), ein Abruf für alle Räume. Ohne Freigabe kein Abruf und keine Spalte.
  const nachforderungenFrei = freigabeVon('nachforderungen', freigaben) === true;
  const nachforderungenQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: nachforderungenFrei,
  });
  const erwartet = useMemo(
    () => (nachforderungenQuery.data ? erwartetJeRaum(nachforderungenQuery.data) : null),
    [nachforderungenQuery.data],
  );
  const jetzt = useUhr(60_000);
  const { rollen } = useRollen();

  const [anlegen, setAnlegen] = useState(false);

  const schreibgeschuetzt = !darfImEinsatzSchreiben(einsatzQuery.data, 'bereitstellungsraeume');

  // Schnellaktion: ?neu=1 öffnet den Anlege-Dialog (Sprungpalette, LFH-506). Gelesen auf der
  // LISTEN-Route — `BereitstellungsraeumeDefault` am baren Modulpfad liest den Parameter nicht,
  // deshalb zeigt `bereitstellungsraeumeListePfad` hierher. Warten bis der Einsatz geladen ist;
  // Param immer löschen, Dialog nur bei Schreibrecht. Einmal je Verlaufseintrag
  // (`useLinkAuftrag`, LLH-1558): ein neu geladenes Schreibrecht öffnete den geschlossenen Dialog
  // sonst ein zweites Mal, solange der Router die Räumung noch nicht committet hat.
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    if (!schreibgeschuetzt) setAnlegen(true);
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, schreibgeschuetzt]);

  // Filterwerte Abschnitt aus den geladenen Räumen, stabil über einen Namensschlüssel.
  const abschnittSchluessel = [
    ...new Set(
      (brQuery.data ?? []).flatMap((br) => (br.abschnitt_name ? [br.abschnitt_name] : [])),
    ),
  ]
    .sort((a, b) => a.localeCompare(b, 'de'))
    .join('\u0000');
  const abschnittFilter = useMemo(
    () =>
      abschnittSchluessel === ''
        ? []
        : abschnittSchluessel.split('\u0000').map((name) => ({ text: name, value: name })),
    [abschnittSchluessel],
  );

  // Spalten der Belegung (LLH-1095 D13, Spec `bereitstellungsraum-belegung`, „Liste zeigt die
  // Belegung“): dieselben Werte wie die Detailseite — Fahrzeuge, Einheiten und längste Wartezeit
  // aus `belegung` des Servers, die Stärke nur über `staerkeImRaum`. Abschnitt und Standort sind
  // abwählbar und fallen unter `md` weg (Zähler im Schalter, Kriterium 14).
  //
  // Sortieren und Filtern (LLH-1096, Spec `tabellen-sortieren-filtern`): jede Spalte sortiert,
  // Status und Abschnitt sind Wertelisten und filtern. Standort ist Freitext, die Zahlen sind
  // keine Werteliste: sortierbar, ohne Filter.
  const spalten: KatalogSpalte<BrListenEintrag>[] = [
    {
      key: 'bezeichnung',
      title: 'Bezeichnung',
      dataIndex: 'bezeichnung',
      sorter: (a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de'),
      render: (b: string, br) => (
        <KennungsLink to={bereitstellungsraumDetailPfad(einsatzId, br.id)}>{b}</KennungsLink>
      ),
    },
    {
      key: 'status',
      title: 'Status',
      dataIndex: 'status',
      immerSichtbar: true,
      sorter: (a, b) => STATUS_FOLGE.indexOf(a.status) - STATUS_FOLGE.indexOf(b.status),
      filters: STATUS_FILTER,
      onFilter: (wert, br) => br.status === wert,
      render: (s: BrStatus) => <Status darstellung={brStatus[s]} />,
    },
    {
      key: 'abschnitt',
      title: 'Abschnitt',
      dataIndex: 'abschnitt_name',
      abBreite: 'md',
      sorter: (a, b) => (a.abschnitt_name ?? '').localeCompare(b.abschnitt_name ?? '', 'de'),
      filters: abschnittFilter.length > 0 ? abschnittFilter : undefined,
      onFilter: (wert, br) => br.abschnitt_name === wert,
      render: (a: string | null | undefined) => a ?? '—',
    },
    {
      key: 'standort',
      title: 'Standort',
      dataIndex: 'standort',
      abBreite: 'md',
      sorter: (a, b) => (a.standort ?? '').localeCompare(b.standort ?? '', 'de'),
      render: (s: string | null | undefined) => s ?? '—',
    },
    {
      key: 'staerke',
      title: 'Stärke',
      immerSichtbar: true,
      zahl: true,
      align: 'right',
      sorter: (a, b) => staerkeSumme(a, einheitenQuery.data) - staerkeSumme(b, einheitenQuery.data),
      render: (_: unknown, br) => {
        const { staerke, unvollstaendig } = staerkeImRaum(br.einheit_ids, einheitenQuery.data);
        // Der Grund steht sichtbar an der Zelle wie auf der Detailseite (Ton achtung), nie nur
        // als Tooltip: sonst sähe „unvollständig“ aus wie ein leerer Raum (D1, Touch).
        // Gesperrt ist kein Ausfall (LLH-1462): gedämpft, mit dem Modul als Grund.
        return unvollstaendig && einheitenFrei === false ? (
          <span data-lfh="br-staerke-gesperrt" style={{ color: rollen.gedaempft }}>
            {MODUL_EINHEITEN_GESPERRT}
          </span>
        ) : unvollstaendig ? (
          <span data-lfh="br-staerke-unvollstaendig" style={{ color: rollen.achtungText }}>
            — unvollständig
          </span>
        ) : (
          <StaerkeAnzeige wert={staerke} />
        );
      },
    },
    {
      key: 'fahrzeuge',
      title: 'Fahrzeuge',
      immerSichtbar: true,
      zahl: true,
      align: 'right',
      sorter: (a, b) => a.belegung.fahrzeuge - b.belegung.fahrzeuge,
      render: (_: unknown, br) => br.belegung.fahrzeuge,
    },
    {
      key: 'einheiten',
      title: 'Einheiten',
      immerSichtbar: true,
      zahl: true,
      align: 'right',
      sorter: (a, b) => a.belegung.einheiten - b.belegung.einheiten,
      render: (_: unknown, br) => br.belegung.einheiten,
    },
    {
      key: 'wartezeit',
      title: 'Längste Wartezeit',
      immerSichtbar: true,
      zahl: true,
      align: 'right',
      // Ohne wartende Kraft zählt die Wartezeit als −1: aufsteigend oben, absteigend unten.
      sorter: (a, b) => wartezeitSortWert(a, jetzt) - wartezeitSortWert(b, jetzt),
      render: (_: unknown, br) => {
        const seit = br.belegung.laengste_seit_at;
        if (!seit) return '—';
        const minuten = wartezeitMinuten(seit, jetzt);
        // Ab der Schwelle gelb mit Wort (LLH-2277): fällt auf, ohne zu melden.
        return wartetLange(minuten, br.wartezeit_schwelle_min) ? (
          <span data-lfh="br-wartet-lange" style={{ color: rollen.achtungText }}>
            {dauer(minuten)} · {WARTET_LANGE}
          </span>
        ) : (
          dauer(minuten)
        );
      },
    },
    ...(nachforderungenFrei
      ? [
          {
            key: 'erwartet',
            title: 'Erwartet',
            immerSichtbar: true,
            zahl: true,
            align: 'right',
            // Zahl der offenen Nachforderungen mit dem Raum als Ziel, nicht ihre Anzahl
            // (Entscheidung 05.12.2026): stimmt auch ohne Anzahl. Die Namen stehen am Raum.
            sorter: (a, b) => (erwartet?.get(a.id) ?? 0) - (erwartet?.get(b.id) ?? 0),
            render: (_: unknown, br) => (erwartet ? (erwartet.get(br.id) ?? 0) : '—'),
          } satisfies KatalogSpalte<BrListenEintrag>,
        ]
      : []),
  ];

  // Zwei Ebenen: der Seitenzustand hängt nur an `einsatzQuery` (Breadcrumb, Schreibrecht) und
  // rechtfertigt einen Frühausstieg. Der Zustand von `brQuery` gehört an die Stelle der Liste
  // (unten), nicht vor die ganze Seite.
  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="bereitstellungsraeume" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz konnte nicht geladen werden"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }

  const alle = brQuery.data ?? [];
  const sichtbar = alle.filter((br) => !br.storniert_at);

  /**
   * Ohne Zeilen im Zwischenspeicher ersetzt der Fehler die Tabelle, sonst behauptete der Leertext
   * eine leere Lage. Mit Zeilen bleiben sie stehen und bekommen ein Banner — sie sind echt, nur
   * womöglich alt.
   *
   * Gemessen an `alle`, nicht an `sichtbar` — dieselbe Achse wie in `TierePage`/`SchaedenPage`.
   * Folge: sind alle Räume storniert und scheitert die Aktualisierung, steht das Banner über einer
   * Tabelle mit Leertext. Das ist ehrlich — der Bestand ist leer, nur womöglich veraltet.
   */
  const listeGescheitert =
    (brQuery.isError && alle.length === 0) ||
    // Ohne Netz angehalten sind die Räume nicht geladen, nicht leer (LLH-2376).
    angehaltenOhneStand(brQuery);
  const standVeraltet = brQuery.isError && alle.length > 0;

  return (
    <EinsatzSeite
      titel={modulName('bereitstellungsraeume')}
      dataUpdatedAt={brQuery.dataUpdatedAt}
      // Leer keine Null: die Startfläche sagt, dass keiner erfasst ist (LLH-2640).
      meta={brQuery.isSuccess && alle.length > 0 ? `${alle.length} Räume` : undefined}

      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to={einsaetzePfad()}>Einsätze</Link> },
            { title: <Link to={einsatzPfad(einsatzId)}>{einsatzQuery.data?.bezeichnung}</Link> },
            { title: modulName('bereitstellungsraeume') },
          ]}
        />
      }
      haupt={
        <Button type="primary" disabled={schreibgeschuetzt} onClick={() => setAnlegen(true)}>
          Neu
        </Button>
      }
      isHauptImKopf={schreibgeschuetzt}
      // Zweiter Bedienweg auf die Primäraktion, mit demselben Rechte-Riegel wie der Knopf.
      neueZeile={schreibgeschuetzt ? undefined : () => setAnlegen(true)}
    >
      {/* Der Fehler tauscht die Tabelle aus: `Datensicht` führt den Kartenzweig an `Liste`,
          deren Vertrag keinen Fehlerbegriff kennt — ein Prop am Tabellen-Primitiv wirkte nur in
          einer Form. */}
      {listeGescheitert ? (
        <SeitenFehler
          text="Bereitstellungsräume konnten nicht geladen werden"
          ursache={brQuery.error}
          onWiederholen={() => void brQuery.refetch()}
        />
      ) : (
        <>
          {standVeraltet && (
            <SeitenStandVeraltet
              deckt={[einsatzKeys.br(einsatzId)]}
              onWiederholen={() => void brQuery.refetch()}
            />
          )}
          {/* `!isLoading` statt `isSuccess`: scheitert eine nachfolgende Aktualisierung, setzt
              react-query `status` auf `'error'`, die (leeren) Zeilen aus dem Cache gelten aber
              weiter. */}
          {!brQuery.isLoading && sichtbar.length === 0 && (
            // Startfläche (LLH-2640): dieselbe Anlage wie im Kopf; ohne Schreibrecht gesperrt mit
            // Grund.
            <SeitenAnfang
              titel="Noch keine Bereitstellungsräume erfasst"
              gesperrt={
                schreibgeschuetzt && einsatzQuery.data
                  ? einsatzRechteGrund(einsatzQuery.data, 'bereitstellungsraeume')
                  : null
              }
              einstiege={[
                {
                  label: 'Ersten BR anlegen',
                  icon: IconLagerhalle,
                  onClick: () => setAnlegen(true),
                },
              ]}
            />
          )}
          {(sichtbar.length > 0 || brQuery.isLoading) && (
            <KatalogTabelle<BrListenEintrag>
              rowKey="id"
              loading={brQuery.isLoading}
              dataSource={sichtbar}
              columns={spalten}
              gedaechtnis={gedaechtnis}
              mehrzahl="Räumen"
              spaltenSchalter={{ bezeichnung: modulName('bereitstellungsraeume') }}
              size="middle"
              pagination={false}
              locale={{ emptyText: 'Noch keine Bereitstellungsräume erfasst' }}
            />
          )}
        </>
      )}

      <BrAnlegenModal
        einsatzId={einsatzId}
        open={anlegen}
        onClose={() => setAnlegen(false)}
        onAngelegt={(br) => navigate(bereitstellungsraumDetailPfad(einsatzId, br.id))}
      />
    </EinsatzSeite>
  );
}
