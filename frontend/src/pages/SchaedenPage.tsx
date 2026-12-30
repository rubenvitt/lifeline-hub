import { IconHaus, IconOrtsmarke } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { schadenDetailPfad, schaedenDruckPfad } from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { Breadcrumb, Button, Typography, theme } from 'antd';
import { Segmentleiste, Textstufe, monoStil } from '../components/instrument';
import { isNichtGeladen } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import { ladeEinsatz } from '../api/einsaetze';
import { darfBeantragen, isEinsatzGesperrt } from '../einsatz/schreibrecht';
import { useAuth } from '../auth/AuthContext';
import BeantragtListe from '../einsatz/spiegel/BeantragtListe';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import {
  ladeSchadenKennzahlen,
  ladeSchaedenExport,
  listeSchaedenSeite,
  SCHADEN_SORTIERUNG_VORGABE,
  schadenCursor,
  SCHAEDEN_SEITE,
  schadenRegistrierAnzeige,
  type SchaedenFilter,
  type SchadenCursor,
  type SchadenSortierung,
  type SchadenSortSpalte,
} from '../api/einsatzSchaden';
import type { Ausmass, Gefahrentyp, Schaden, SchadenTyp } from '../api/types';
import {
  AUSMASS_META,
  GEFAHR_LABEL,
  GEFAHRENARTEN,
  gefahrText,
  STATUS_META,
  TYP_LABEL,
  geschaedigtAnzeige,
  SCHAEDEN_SICHTEN,
  SCHAEDEN_SICHT_ERLAUBT,
  type SchaedenSicht,
} from './schaeden/schadenHelfer';
import SchadenErfassenModal from './schaeden/SchadenErfassenModal';
import { useFilterUeberNeuaufbau } from '../components/useFilterUeberNeuaufbau';
import { buildVorgabeWahl, type GesetzteWahl } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import Datensicht, {
  spaltenFuer,
  type DatensichtSortierung,
  type Kartenplan,
} from '../components/Datensicht';
import { SeitenFehler, SeitenStandVeraltet } from '../components/SeitenZustand';
import { druckansichtNebenweg } from '../components/druck/useDruckNebenwege';
import EinsatzSeite from '../components/EinsatzSeite';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { modulName } from '../einsatz/modulRegistry';
import { useCsvExport } from '../components/useCsvExport';
import { schreibweiseVarianten } from '../components/schreibweiseVarianten';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { Status } from '../components/instrument/Status';
import { Marke } from '../components/instrument/Marke';
import { useAdressWert } from '../routing/useAdressWert';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Das eine Spaltenregister der Schadensliste. Funktion von `einsatzId`, weil die Geschädigt-Spalte
 * Deeplinks baut (`geschaedigtAnzeige(s, einsatzId)`). Durch `spaltenFuer<Schaden>()` geführt, nie
 * annotiert: eine Annotation weitete die Schlüsselliterale auf `string`.
 *
 * Typ, Ausmaß und Gefahr sind Spaltenfilter: geschlossene Wertemengen aus `schadenHelfer`, dort, wo die
 * Werte stehen. Die Reiterachse (Status) bleibt außen — sie ist das Arbeitsfach, nicht eine
 * Einengung darin.
 */
const schaedenSpalten = (einsatzId: number) =>
  spaltenFuer<Schaden>()([
    {
      title: 'Reg.-Nr.',
      key: 'reg',
      immerSichtbar: true,
      // Über die Zahl sortiert — über den Text läge „S-10" vor „S-9".
      sortWert: (s) => s.registrier_nr,
      suchText: (s) => schadenRegistrierAnzeige(s.registrier_nr),
      // Kein Anker: den Titel-Link setzt der Kartenplan über `titel.ziel`, in beiden Zweigen.
      render: (_, s) => (
        <Typography.Text strong style={monoStil('mono', 500)}>
          {schadenRegistrierAnzeige(s.registrier_nr)}
        </Typography.Text>
      ),
    },
    {
      title: 'Typ',
      key: 'typ',
      sortWert: (s) => TYP_LABEL[s.typ],
      filter: {
        werte: (Object.keys(TYP_LABEL) as SchadenTyp[]).map((t) => ({
          text: TYP_LABEL[t],
          value: t,
        })),
        trifft: (s, wert) => s.typ === wert,
      },
      render: (_, s) => <Marke>{TYP_LABEL[s.typ]}</Marke>,
    },
    {
      title: 'Ausmaß',
      key: 'ausmass',
      // Nach Schwere sortiert, nicht alphabetisch — „mittel" fiele sonst ans Ende.
      sortWert: (s) => (Object.keys(AUSMASS_META) as Ausmass[]).indexOf(s.ausmass),
      filter: {
        werte: (Object.keys(AUSMASS_META) as Ausmass[]).map((a) => ({
          text: AUSMASS_META[a].label,
          value: a,
        })),
        trifft: (s, wert) => s.ausmass === wert,
      },
      render: (_, s) => <Status darstellung={AUSMASS_META[s.ausmass]} />,
    },
    {
      // Gefahr und Schadensgrad in Worten (LLH-1115); gefiltert wird nach der Gefahr, wie im
      // Gefahrengebiet. Ohne Sortierung: die Gefahrenmatrix ist keine Rangfolge.
      title: 'Gefahr',
      key: 'gefahrenart',
      abBreite: 'md',
      filter: {
        werte: GEFAHRENARTEN.map((g) => ({ text: GEFAHR_LABEL[g], value: g })),
        trifft: (s, wert) => s.gefahrenart === wert,
      },
      render: (_, s) => gefahrText(s),
    },
    {
      title: 'Ort',
      key: 'ort',
      ellipsis: true,
      sortWert: (s) => s.ort,
      // Die Beschreibung trägt zur Suche bei, ohne eigene Spalte: Fließtext ist in einer
      // Vergleichstabelle nicht lesbar, aber das, wonach sucht, wer den Ort nicht mehr weiß.
      suchText: (s) => [s.ort, s.beschreibung].filter(Boolean).join(' '),
      render: (_, s) => s.ort,
    },
    {
      title: 'Status',
      key: 'status',
      render: (_, s) => (
        <Status
          darstellung={{
            ...STATUS_META[s.status],
            label:
              STATUS_META[s.status].label +
              (s.status === 'uebergeben' && s.uebergeben_an ? ` (${s.uebergeben_an})` : ''),
          }}
        />
      ),
    },
    {
      title: 'seit',
      key: 'seit',
      /**
       * Alter des Eintrags aus `erfasst_at`, nicht `geaendert_at`: das läuft bei jeder Übergabe und
       * jedem Statuswechsel weiter und beantwortet „wann zuletzt angefasst", nicht „seit wann
       * offen" (wie in `TierePage.tsx`).
       *
       * Keine Breitenschwelle: die Zeitachse ist der Zweck der Spalte.
       */
      sortWert: (s) => s.erfasst_at,
      render: (_, s) => <ZeitAnzeige wert={s.erfasst_at} />,
    },
    {
      title: 'Verortet',
      key: 'verortet',
      /**
       * Welche Schäden stehen auf der Karte? Die Frage, mit der man vor der Karte sitzt.
       *
       * Als Icon, nicht als Emoji. Das Icon des Satzes ist selbst `aria-hidden` (LFH-595); die
       * Hülle bleibt als zweite Sicherung gegen ein Vorleseziel in jeder Zeile.
       *
       * Filterachse statt Sortierung: „zeig mir die Unverorteten" ist die Arbeitsfrage.
       */
      sortWert: (s) => (s.lat != null && s.lon != null ? 1 : 0),
      filter: {
        werte: [
          { text: 'verortet', value: 'ja' },
          { text: 'nicht verortet', value: 'nein' },
        ],
        trifft: (s, wert) => (s.lat != null && s.lon != null) === (wert === 'ja'),
      },
      render: (_, s) =>
        s.lat != null && s.lon != null ? (
          <span aria-label="verortet" role="img">
            <IconOrtsmarke />
          </span>
        ) : (
          <Typography.Text type="secondary" aria-label="nicht verortet" role="img">
            —
          </Typography.Text>
        ),
    },
    {
      title: 'Geschädigt',
      key: 'geschaedigt',
      abBreite: 'lg',
      suchText: (s) =>
        s.geschaedigt_personal_name ?? s.geschaedigt_organisation_name ?? s.geschaedigt_kontakt,
      render: (_, s) => geschaedigtAnzeige(s, einsatzId),
    },
  ]);

type SchadenSpaltenKey = ReturnType<typeof schaedenSpalten>[number]['key'];

/** Sortierbare Spalten und ihr Schlüssel am Server (`SortSpalte`, LFH-1075). */
const SERVER_SPALTE: Partial<Record<SchadenSpaltenKey, SchadenSortSpalte>> = {
  reg: 'nr',
  typ: 'typ',
  ausmass: 'ausmass',
  ort: 'ort',
  seit: 'erfasst',
  verortet: 'verortet',
};

/** Vorgabe wie die Serverordnung: der jüngste Schaden oben. Steht nicht in der Adresse. */
const VORGABE_SORTIERUNG: DatensichtSortierung<SchadenSpaltenKey> = {
  spalte: 'reg',
  richtung: 'ab',
};

/** Keine Sortierung heißt Serverordnung: jüngste Nummer zuerst. */
function serverSortierung(s: DatensichtSortierung<SchadenSpaltenKey>): SchadenSortierung {
  const spalte = s && SERVER_SPALTE[s.spalte];
  return spalte && s ? { spalte, richtung: s.richtung } : SCHADEN_SORTIERUNG_VORGABE;
}

/**
 * Filter der Modulseite für den Server. Leere Felder fehlen, damit gleiche Sichten denselben
 * Query-Key tragen.
 */
function serverFilter(
  sicht: SchaedenSicht,
  suche: string,
  spaltenFilter: Readonly<Record<string, readonly string[]>>,
): SchaedenFilter {
  const f: SchaedenFilter = {};
  if (sicht !== 'alle') f.status = sicht;
  if (spaltenFilter.typ?.length) f.typen = spaltenFilter.typ as SchadenTyp[];
  if (spaltenFilter.ausmass?.length) f.ausmasse = spaltenFilter.ausmass as Ausmass[];
  if (spaltenFilter.gefahrenart?.length)
    f.gefahrenarten = spaltenFilter.gefahrenart as Gefahrentyp[];
  if (spaltenFilter.verortet?.length) f.verortet = spaltenFilter.verortet as ('ja' | 'nein')[];
  if (suche) f.q = suche;
  return f;
}

const schadenKarte = (einsatzId: number): Kartenplan<Schaden, SchadenSpaltenKey> => ({
  art: 'plan',
  titel: { spalte: 'reg', ziel: (s) => schadenDetailPfad(einsatzId, s.id) },
  sekundaer: ['ort', 'ausmass', 'seit'],
});

/** Ein beantragter Schaden in der Liste über den Schäden: Typ und Ort aus den erfassten Daten. */
function schadenAntragText(daten: { typ?: SchadenTyp; ort?: string }): string {
  const typ = daten.typ ? TYP_LABEL[daten.typ] : 'Schaden';
  return daten.ort ? `${typ} · ${daten.ort}` : typ;
}

export default function SchaedenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();

  const { token } = theme.useToken();
  // Der Reiter ist Zustand der Adresse (LLH-1826): er überlebt Weg und Zurück.
  const [sicht, setSicht] = useAdressWert('sicht', SCHAEDEN_SICHT_ERLAUBT, 'offen');
  const spalten = useMemo(() => schaedenSpalten(einsatzId), [einsatzId]);
  /**
   * Sortierung, Spaltenfilter und Suche stehen in der Adresse (LLH-1086, Vorbild für den Rollout
   * LLH-1096): Zurück, Neuladen und ein geteilter Link zeigen dieselbe Sicht. Die erste Abfrage
   * geht schon mit dem wiederhergestellten Stand hinaus.
   */
  const gedaechtnis = useListenGedaechtnis<SchadenSpaltenKey>('schaeden', spalten, {
    vorgabe: VORGABE_SORTIERUNG,
    einsatzId,
  });
  // Suche, Spaltenfilter und Sortierung wirken am Server (LFH-1075); `Datensicht` meldet sie.
  const [suche, setSuche] = useState(() => gedaechtnis.start.suche.trim());
  const [spaltenFilter, setSpaltenFilter] = useState<Readonly<Record<string, readonly string[]>>>(
    () => gedaechtnis.start.filter,
  );
  const [sortierung, setSortierung] = useState<DatensichtSortierung<SchadenSpaltenKey>>(
    () => gedaechtnis.start.sortierung,
  );
  /**
   * Die Sicht baut `Datensicht` neu auf (Schlüssel); Suche und Spaltenfilter nimmt sie aus dem
   * Gedächtnis mit, denn sie stehen in der Adresse und wirken am Server auf jede Statusmenge.
   */
  const wechsleSicht = useCallback((s: SchaedenSicht) => setSicht(s), [setSicht]);
  const isHandy = useHandyRahmen() !== null;
  const filterHalt = useFilterUeberNeuaufbau(sicht);

  const [erfassenOffen, setErfassenOffen] = useState(false);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });

  /**
   * Die Liste lädt seitenweise (LFH-1075, Spec `schaden-liste-blaettern`). Der Einsatz-Live-Stream
   * im EinsatzLayout hält die geladenen Seiten per Zeilenabgleich aktuell und die Kennzahlen per
   * Abgleich (`live/zeilenAbgleich.ts`).
   */
  const filter = useMemo(
    () => serverFilter(sicht, suche, spaltenFilter),
    [sicht, suche, spaltenFilter],
  );
  const sortierungAmServer = useMemo(() => serverSortierung(sortierung), [sortierung]);
  const seitenKey = einsatzKeys.schaedenSeiten(einsatzId, filter, sortierungAmServer);
  const schaedenQuery = useInfiniteQuery({
    queryKey: seitenKey,
    queryFn: ({ pageParam }) =>
      listeSchaedenSeite(einsatzId, filter, sortierungAmServer, pageParam),
    initialPageParam: undefined as SchadenCursor | undefined,
    getNextPageParam: (letzte) =>
      letzte.length < SCHAEDEN_SEITE
        ? undefined
        : schadenCursor(letzte[letzte.length - 1], sortierungAmServer.spalte),
    // Bis die Antwort auf Suche, Filter oder Sortierung da ist, bleiben die alten Zeilen stehen.
    placeholderData: keepPreviousData,
  });
  const filterOhneStatus = useMemo(
    () => serverFilter('alle', suche, spaltenFilter),
    [suche, spaltenFilter],
  );
  // Kopfzeile: der ganze Bestand. Ausschnitt: dieselben Filter wie die Liste, ohne den Status.
  const bestandQuery = useQuery({
    queryKey: einsatzKeys.schaedenKennzahlen(einsatzId, {}),
    queryFn: () => ladeSchadenKennzahlen(einsatzId, {}),
  });
  const ausschnittQuery = useQuery({
    queryKey: einsatzKeys.schaedenKennzahlen(einsatzId, filterOhneStatus),
    queryFn: () => ladeSchadenKennzahlen(einsatzId, filterOhneStatus),
  });

  // Erfassen ist beantragbar (LLH-2495): am Spiegel ein Antrag, ohne Netz vorgemerkt. Bearbeiten
  // und Löschen stehen auf der Detailseite und bleiben bei `darfImEinsatzSchreiben`.
  const darfSchreibenRoh = darfBeantragen(einsatzQuery.data, 'schaeden');
  // Auf diesem Gerät vorgemerkte oder am Spiegel beantragte Schäden: über der Liste, nicht in ihr
  // und nicht in den Kennzahlen (Muster `LagemeldungenPage`, LLH-1758).
  const { benutzer } = useAuth();
  const schaedenAmGeraet = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'schaden');
  // CSV des ganzen Einsatzes (LLH-1115): alle Schäden, Gefahr und Schadensgrad in Worten. Lesen,
  // ohne Schreib-Riegel.
  const csvExport = useCsvExport(einsatzId, 'schaeden', ladeSchaedenExport);

  // Schnellaktion: ?neu=1 öffnet die Erfassung (Command-Palette). Warten bis der Einsatz geladen
  // ist; Param immer löschen, Modal nur bei Schreibrecht. Einmal je Verlaufseintrag
  // (`useLinkAuftrag`, LLH-1558), geräumt aus einer Kopie statt der Instanz, die Render und andere
  // Effekte lesen.
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    if (darfSchreibenRoh) setErfassenOffen(true);
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, darfSchreibenRoh]);

  /**
   * Seitenzustand — nur `einsatzQuery`: Breadcrumb, Titelzeile und Einsatz-Status hängen an
   * `einsatzQuery.data`; ohne sie gibt es keinen Rahmen für einen Listenfehler. Dieselbe Antwort
   * wie auf `PersonenPage`/`TierePage`.
   */
  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="schaeden" />;
  }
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
  const darfSchreiben = darfBeantragen(einsatz, 'schaeden');
  // Abgeschlossen oder Spiegel: der Grund steht auf der Seite (LLH-1675).
  const nurAnsicht = isEinsatzGesperrt(einsatz);

  const geladen = schaedenQuery.data?.pages.flat() ?? [];
  const ausschnitt = ausschnittQuery.data;
  const ausschnittZahl = ausschnitt && (sicht === 'alle' ? ausschnitt.gesamt : ausschnitt[sicht]);
  const bestand = bestandQuery.data;
  const bestandZahl = bestand && (sicht === 'alle' ? bestand.gesamt : bestand[sicht]);

  /**
   * Listenzustand — an der Stelle der Liste entschieden, nie als Frühausstieg.
   *
   * Ohne Stand (`isNichtGeladen`) tritt der Fehler an die Stelle der Liste, sonst behauptete „Keine
   * Schäden in dieser Sicht" eine leere Menge. Mit Stand bleiben die Zeilen stehen und bekommen ein
   * Banner, auch wenn der Stand „keine“ ist (LLH-2674). Der Ladezweig liegt am Primitiv
   * (`ladend`).
   */
  // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht leer (LLH-2376).
  const listeGescheitert = isNichtGeladen(schaedenQuery);
  const standVeraltet = schaedenQuery.isError && !listeGescheitert;

  const orgId = einsatz.org_id ?? 0;

  /*
   * Startfläche der leeren Gesamtmenge (LLH-2640, Variante A): nur, wenn der Bestand über alle
   * Status null zählt. Ein leerer Reiter neben vollen bleibt beim Leertext der Sicht.
   */
  const leererBestand = bestand != null && bestand.gesamt === 0;
  const anfang = leererBestand && (
    <SeitenAnfang
      titel="Noch kein Schaden erfasst"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'schaeden')}
      einstiege={[
        { label: 'Ersten Schaden erfassen', icon: IconHaus, onClick: () => setErfassenOffen(true) },
      ]}
    />
  );

  // Statusfilter als Segmentleiste: eine Wahl, die die Liste darunter filtert — `radiogroup`, kein
  // Reiterfeld je Segment.
  const statusWahl = (
    <Segmentleiste
      beschriftung="Schäden nach Status filtern"
      wert={sicht}
      onWechsel={(neu) => {
        if (neu !== sicht) filterHalt.markFokus('wahl');
        wechsleSicht(neu);
      }}
      optionen={SCHAEDEN_SICHTEN.map((s) => ({ wert: s.key, label: s.label }))}
      style={{ marginBottom: isHandy ? undefined : token.margin }}
    />
  );
  const gesetzt: GesetzteWahl[] =
    sicht === 'offen'
      ? buildVorgabeWahl('Status: Offen', bestand?.offen ?? 0, bestand?.gesamt ?? 0)
      : [
          {
            text: `Status: ${SCHAEDEN_SICHTEN.find((s) => s.key === sicht)?.label}`,
            onAufheben: () => {
              filterHalt.markFokus('knopf');
              wechsleSicht('offen');
            },
            isEinschraenkung: sicht !== 'alle',
          },
        ];

  return (
    <EinsatzSeite
      dataUpdatedAt={schaedenQuery.dataUpdatedAt}
      // Leer steht keine Null: die Startfläche sagt, dass nichts erfasst ist (LLH-2640).
      meta={
        bestandQuery.data && !leererBestand
          ? `${bestandQuery.data.gesamt} Schäden · ${bestandQuery.data.offen} offen`
          : undefined
      }
      metaPlatzhalter="0 Schäden · 0 offen"
      titel={modulName('schaeden')}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('schaeden') },
          ]}
        />
      }
      haupt={
        darfSchreiben && (
          <Button type="primary" onClick={() => setErfassenOffen(true)}>
            Schaden erfassen
          </Button>
        )
      }
      // Drucken und CSV öffnen bzw. laden und senden nichts ab: Nebenwege, unter `md` hinter
      // „Weitere" (`frontend/AGENTS.md`, Aktionen). Beides ist Lesen — ohne Schreib-Riegel.
      weitere={{
        name: 'Weitere Aktionen zu den Schäden',
        eintraege: [
          druckansichtNebenweg({ ziel: schaedenDruckPfad(einsatzId, { sicht }), navigate }),
          {
            key: 'csv',
            label: 'CSV exportieren',
            laeuft: csvExport.laeuft,
            onWahl: () => csvExport.exportieren(),
            // Erfassungszeit in der Schreibweise des Einsatzes oder einer festen (LLH-2435).
            varianten: schreibweiseVarianten('der CSV-Datei', csvExport.exportieren),
          },
        ],
      }}
      // Zweiter Bedienweg auf die Primäraktion („Neue Zeile" in der Palette) — mit demselben
      // Rechte-Riegel wie der Knopf.
      neueZeile={darfSchreiben ? () => setErfassenOffen(true) : undefined}
      hinweis={
        (nurAnsicht || csvExport.fehler != null) && (
          <SeitenHinweise
            rechteText={einsatzRechteGrund(einsatz, 'schaeden')}
            rechteFehlt={nurAnsicht}
            fehler={csvExport.fehler}
            fehlerTitel="Export fehlgeschlagen"
            fehlerFallback="Keine Verbindung zum Server — Export nicht möglich"
          />
        )
      }
    >
      {/* Am Handy steht sie hinter „Filter“ der Liste, ohne Liste weiter hier. */}
      {(!isHandy || listeGescheitert) && statusWahl}

      <BeantragtListe
        titel="Nicht gesendet"
        eintraege={schaedenAmGeraet
          .filter((v) => v.antrag == null)
          .map((v) => ({
            schluessel: `vorgemerkt-${v.id}`,
            text: v.aktion.bezeichnung,
            zeit: v.erstellt_at,
          }))}
      />
      <BeantragtListe
        titel="Beantragte Schäden"
        eintraege={schaedenAmGeraet
          .filter((v) => v.antrag != null)
          .map((v) => ({
            schluessel: `antrag-${v.antrag!.id}`,
            text: schadenAntragText(v.aktion.daten),
            zeit: v.erstellt_at,
          }))}
      />

      {listeGescheitert ? (
        <SeitenFehler
          text="Schäden konnten nicht geladen werden"
          ursache={schaedenQuery.error}
          onWiederholen={() => void schaedenQuery.refetch()}
        />
      ) : (
        <>
          {standVeraltet && (
            <SeitenStandVeraltet
              deckt={[seitenKey]}
              onWiederholen={() => void schaedenQuery.refetch()}
            />
          )}

          <Datensicht
            /**
             * Vier Reiter, eine Sichtstelle — der Schlüssel trägt deshalb die Statusachse. Ohne ihn
             * reichte React dieselbe Instanz über alle vier Mengen weiter, und Suchbegriff und
             * Spaltenfilter im Primitiv filterten eine fremde Menge: im Reiter „Offen" nach einer
             * Straße gesucht, auf „Alle" gewechselt, und dort fehlen still Zeilen. Dieselbe Falle
             * ist an `PersonenPage` und `TierePage` behoben. Seit LLH-1086 nimmt die neue Instanz
             * Suche und Filter sichtbar aus dem Gedächtnis mit (Adresse, Chips, Filterhinweis); sie
             * wirken am Server auf die neue Statusmenge, nichts filtert still.
             */
            key={sicht}
            bezeichnung="Schäden im Einsatz"
            spalten={spalten}
            daten={geladen}
            zeilenSchluessel="id"
            ladend={schaedenQuery.isLoading}
            leerText="Keine Schäden in dieser Sicht"
            anfang={anfang}
            suche={{ platzhalter: 'S-Nr., Ort, Beschreibung' }}
            mehrzahl="Schäden"
            {...(isHandy && {
              ...filterHalt.datensicht,
              wahlen: <div ref={filterHalt.wahlRef}>{statusWahl}</div>,
              gesetzt,
            })}
            gedaechtnis={gedaechtnis}
            // Vorgabe wie die Serverordnung: der jüngste Schaden oben. Ein Sortierklick lädt neu.
            sortierung={sortierung}
            onSortierung={setSortierung}
            serverseitig={{
              // Die alten Zeilen bis zur Antwort sind kein eigener Stand.
              stand: schaedenQuery.isPlaceholderData ? 'vorläufig' : JSON.stringify(seitenKey),
              onSuche: setSuche,
              onFilter: setSpaltenFilter,
              // Serverzählung für den Filterhinweis: Treffer in dieser Statusmenge von allen darin.
              zahlen: { treffer: ausschnittZahl, gesamt: bestandZahl },
            }}
            onZeileKlick={(s) => navigate(schadenDetailPfad(einsatzId, s.id))}
            karte={schadenKarte(einsatzId)}
          />
          {schaedenQuery.hasNextPage &&
            (ausschnittZahl == null || geladen.length < ausschnittZahl) && (
              <div style={{ textAlign: 'center', marginTop: token.margin }}>
                <Button
                  onClick={() => void schaedenQuery.fetchNextPage()}
                  loading={schaedenQuery.isFetchingNextPage}
                >
                  Ältere laden
                </Button>
                {ausschnittZahl != null && (
                  <div style={{ marginTop: token.marginXS }}>
                    <Textstufe ton="gedaempft">
                      {geladen.length} von {ausschnittZahl} geladen
                    </Textstufe>
                  </div>
                )}
              </div>
            )}
        </>
      )}

      <SchadenErfassenModal
        open={erfassenOffen}
        onClose={() => setErfassenOffen(false)}
        einsatzId={einsatzId}
        orgId={orgId}
        orgName={einsatz.org_name ?? 'Eigene Organisation'}
      />
    </EinsatzSeite>
  );
}
