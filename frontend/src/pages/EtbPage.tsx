import { Alert, App, Breadcrumb, Button } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  onlineManager,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';
import { isNichtGeladen } from '../api/abrufZustand';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeDokumente } from '../api/dokumente';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { istKeyFreigegeben, modulName } from '../einsatz/modulRegistry';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  darfZielmodulSchreiben,
  nurErfassen,
} from '../einsatz/schreibrecht';
import { useAntraegeAusCache } from '../einsatz/spiegel/useSpiegelAntraege';
import { etbAntraegeAlsAusstehend } from '../etb/etbZeile';
import { useAuth } from '../auth/AuthContext';
import { listeBausteine } from '../api/etbBaustein';
import {
  erteileAuftragAusEtb,
  ladeEtbLesemarke,
  ladeEtbZaehler,
  listeEtb,
  SEITENGROESSE,
  type EtbFilterWerte,
  type EtbOrdnung,
  type NeuerEintrag,
} from '../api/etb';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EtbEintragAnzeige, NeuerAuftrag } from '../api/types';
import {
  etbDruckPfad,
  etbFilterPfad,
  etbPfad,
  parseEtbFilter,
  parseRouteId,
} from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { SeitenFehler, SeitenLeer } from '../components/SeitenZustand';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconKlemmbrett } from '../icons';
import { RechteHinweis } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import type { Speicherung } from '../components/Erfassung';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import EtbZeitachse, { type GezeigteRaender } from '../etb/EtbZeitachse';
import EtbSendestatus from '../etb/EtbSendestatus';
import { vorgemerkteZeile } from '../etb/vorgemerkteZeile';
import {
  ETB_FILTERLEISTE_OBEN,
  ETB_KOPF_UNTERKANTE,
  ETB_KOPF_UNTERKANTE_WERT,
  useEtbKopfKleben,
} from '../etb/etbKopfKleben';
import EtbLesemarkeBanner, { useEtbLesemarke } from '../etb/EtbLesemarkeBanner';
import {
  buchstandDerSeiten,
  lesemarkeVorAbruf,
  seiteMitStand,
  teilenMitStaenden,
  type Seitenstaende,
} from '../etb/buchstandDerListe';
import { istUngelesen, lesemarkeImFenster } from '../etb/lesemarkeModell';
import { Select } from '../components/Select';
import EtbFilterleiste, { EtbVolltext, type LeistenFilter } from '../etb/EtbFilterleiste';
import FilterBereich, {
  GesetzteWahlen,
  countEinschraenkungen,
  type GesetzteWahl,
} from '../components/FilterBereich';
import ZeitraumWahl from '../anzeige/ZeitraumWahl';
import { zeitraumBeschriftung } from '../anzeige/zeitfenster';
import { filterMerkmale } from '../etb/filterMerkmale';
import { serverJetzt } from '../offline/serveruhr';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { useLetzteLagebesprechung } from '../lagebesprechung/useLetzteLagebesprechung';
import WiedervorlageModal from '../etb/WiedervorlageModal';
import AuftragAusEtbModal from '../etb/AuftragAusEtbModal';
import Schnellerfassung from '../etb/Schnellerfassung';
import { useStandardRufname } from '../etb/useStandardRufname';
import EtbEntwurfsTabs from '../etb/entwuerfe/EtbEntwurfsTabs';
import { useEntwurfsDateien } from '../etb/entwuerfe/useEntwurfsDateien';
import { useEntwurfsVersand } from '../etb/entwuerfe/useEntwurfsVersand';
import { useEtbErfassung } from '../offline/useEtbErfassung';
import { abgelehntSchluessel, baueZeilen } from '../etb/etbZeile';
import {
  ETB_CURSOR,
  ETB_CURSOR_ZEIT,
  etbListenFilter,
  etbSeitenAbfrage,
  etbSeitenAbfrageZeit,
  sprungRichtung,
  type EtbZeitCursor,
} from '../etb/seitenfenster';
import EtbOrdnungWahl from '../etb/EtbOrdnungWahl';
import { setzeEtbOrdnung, useEtbOrdnung } from '../etb/ordnungStore';
import { eigeneZeileZiel, sprungAnker } from '../etb/ordnungSprung';
import {
  fensterOptionen,
  useKopfAnnehmen,
  type FensterParam,
} from '../components/fensterBeideRichtungen';
import { kopfVerlassen, zuAnker, zumKopf as fensterZumKopf } from '../components/listenFenster';
import { funkprotokollFolge } from '../components/useFunkprotokollLauf';
import { scrolleZurZeile } from '../components/Datensicht';
import type { AbgelehnterEintrag } from '../offline/queue';
import { useTastaturEbene } from '../command-palette/CommandPaletteProvider';
import EinsatzSeite from '../components/EinsatzSeite';
import {
  Filterhinweis,
  monoStil,
  Segmentleiste,
  SegmentUmschalter,
  Status,
  useRollen,
  type SegmentOption,
} from '../components/instrument';
import { FOKUSABSTAND_ETB, useFokusabstandUnten } from '../components/fokusabstandUnten';
import { useFunkprotokollLauf } from '../components/useFunkprotokollLauf';
import { useViewport } from '../components/useViewport';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import { useFokusInLeiste } from '../components/fokusInLeiste';
import { DRUCKANSICHT } from '../components/druck/useDruckNebenwege';
import { neueClientId } from '../offline/clientId';
import { etbTyp, etbTypFarbe } from '../theme/statusFarben';
import {
  dokumenteJeEintrag,
  filterZusammenfuehren,
  istGefiltert,
  kopfMeta,
  pufferZustand,
  segmentTitel,
  segmentZahl,
  typSegmente,
  type TypSegment,
} from '../etb/zeitachseModell';

/**
 * Stapelebene der klebenden Filterleiste (kwc2yszv D8): unter dem klebenden Seitenkopf
 * (`KOPF_KLEBT_EBENE` 30, ihre Popups liegen in antds Overlays), über der angepinnten Erfassung (20),
 * damit die Zeitachse beim Rollen darunter verschwindet.
 */
const FILTERLEISTE_EBENE = 25;

/**
 * Wie viele Merkmale der aufklappbaren Leiste von der Vorgabe abweichen: Volltext, Zeitraum,
 * Einheit und eingeblendete Systemeinträge (kwc2yszv D6: ausgeblendet ist die Vorgabe).
 */
function leistenFilterZahl(filter: EtbFilterWerte): number {
  return (
    (filter.q ? 1 : 0) +
    (filter.von || filter.bis ? 1 : 0) +
    (filter.einheit_id != null ? 1 : 0) +
    (!filter.ohne_system && filter.typ !== 'system' ? 1 : 0)
  );
}

/** Der Cursor der Liste: die laufende Nummer, nach Ereigniszeit der Eintrag (LLH-2289). */
type EtbCursor = number | EtbZeitCursor;

/**
 * Die Fenster-Optionen der Liste je Ordnung. Beide Adapter bedienen dieselbe Liste; die Seite deutet
 * den Seitenparameter in `queryFn` je Ordnung, der Cache-Schlüssel trennt sie (`etbListenFilter`).
 */
function fensterJeOrdnung(ordnung: EtbOrdnung) {
  const optionen =
    ordnung === 'zeit'
      ? fensterOptionen(ETB_CURSOR_ZEIT, SEITENGROESSE)
      : fensterOptionen(ETB_CURSOR, SEITENGROESSE);
  /*
   * Der Doppelschritt über `unknown` ist sicher, weil keine Seite je beide Cursorarten sieht: der
   * Schlüssel trägt die Ordnung (`etbListenFilter`, `ordnung: 'zeit'` nur nach Zeit), also hat jede
   * Ordnung ihren eigenen Cache-Eintrag. Ein Seitenparameter, den der eine Adapter schrieb, kommt
   * nur zum selben Adapter und zur `queryFn` derselben Ordnung zurück. Fiele die Ordnung aus dem
   * Schlüssel, läse der Zeit-Adapter Nummern und umgekehrt — dann trüge der Cast nicht mehr.
   */
  return optionen as unknown as ReturnType<typeof fensterOptionen<EtbEintragAnzeige, EtbCursor>>;
}

export default function EtbPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const [searchParams] = useSearchParams();
  // Schnellaktion `?neu=1` und Sprung `?eintrag=` gelten einmal je Verlaufseintrag
  // (`useLinkAuftrag`, LLH-1558) und räumen aus einer Kopie statt der Instanz, die Render und andere
  // Effekte lesen. Bis der Router die Räumung committet, steht der Auftrag noch in `searchParams`.
  const neuAuftrag = useLinkAuftrag();
  const eintragAuftrag = useLinkAuftrag();
  const navigate = useNavigate();
  // Live-Updates über useEinsatzLiveStream im EinsatzLayout: der etb-Listener invalidiert ['etb',
  // einsatzId] (der Prefix deckt die gefilterte Liste ab).
  /**
   * Der Filter steht in der URL, nicht im Seitenzustand: er überlebt einen Reload, ist teilbar und
   * landet im Verlauf.
   *
   * `useMemo` über den Query-String, nicht über das `searchParams`-Objekt: react-router gibt bei
   * jedem Render eine neue Instanz zurück, ein Memo darauf wäre wirkungslos und jede
   * Effekt-Abhängigkeit am Ergebnis liefe im Kreis.
   */
  const filterText = searchParams.toString();
  const filter = useMemo<EtbFilterWerte>(
    () => parseEtbFilter(new URLSearchParams(filterText)),
    [filterText],
  );
  /**
   * Zählmarke, die `EtbFilterleiste` neu aufsetzt. Die Leiste nimmt ihren Anfangsstand aus
   * `startWerte` und hält den sichtbaren Stand danach selbst (Begründung im Dateikopf von
   * `etb/EtbFilterleiste.tsx`). Ein Reset allein auf der URL ließe die sichtbaren Eingaben stehen.
   */
  const [filterMarke, setFilterMarke] = useState(0);
  const filterWurzel = useRef<HTMLDivElement>(null);
  // Der Ausschluss der Systemeinträge ist die Vorgabe, kein Filter (kwc2yszv D6).
  const filterAktiv = istGefiltert(filter);

  /**
   * Kam die Filteränderung von der Leiste selbst? Dann darf sie nicht neu aufgesetzt werden — der
   * Remount nähme dem Suchfeld bei jedem entprellten Wort den Fokus.
   *
   * Jede fremde Änderung (Zurücksetzen, Deeplink, Zurück-Taste) setzt sie neu auf, und zwar in der
   * Runde nach der Navigation: react-router liefert die geräumte URL erst in der Folgerunde, ein
   * Remount in derselben Runde schriebe den alten Suchbegriff zurück ins Feld.
   */
  const eigeneFilteraenderung = useRef(false);
  const vorigerFilterText = useRef(filterText);
  useEffect(() => {
    if (vorigerFilterText.current === filterText) return;
    vorigerFilterText.current = filterText;
    if (eigeneFilteraenderung.current) {
      eigeneFilteraenderung.current = false;
      return;
    }
    setFilterMarke((m) => m + 1);
  }, [filterText]);

  /**
   * Der aktuelle Filter für verspätet eintreffende Meldungen: die Leiste meldet ihre Suche
   * entprellt, und ein Nachläufer sähe sonst einen Filter ohne den inzwischen per Segment gewählten
   * Typ (`etb/zeitachseModell.ts`, `filterZusammenfuehren`).
   */
  const filterRef = useRef(filter);
  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  /**
   * Eine eigene Filteränderung — aus der Leiste (q/von/bis) oder der Typleiste. Beide setzen die
   * Marke, damit die Leiste nicht neu aufgesetzt wird: ein Segmentklick nähme sonst einem halb
   * getippten Suchbegriff Feld und Fokus.
   */
  function filterAendern(teil: Partial<EtbFilterWerte>) {
    const vorher = etbFilterPfad(einsatzId, filterRef.current);
    const naechster = filterZusammenfuehren(filterRef.current, teil);
    const neu = etbFilterPfad(einsatzId, naechster);
    // Keine Navigation ohne Änderung: die Marke bliebe sonst stehen und schluckte die nächste
    // fremde Änderung.
    if (neu === vorher) return;
    // Sofort, nicht erst mit der Navigation: „Alle aufheben“ ändert mehrere Merkmale nacheinander.
    filterRef.current = naechster;
    eigeneFilteraenderung.current = true;
    // `replace`, damit eine Suche nicht dreißig Verlaufseinträge hinterlässt.
    navigate(neu, { replace: true });
  }

  function leisteGeaendert(werte: LeistenFilter) {
    filterAendern(werte);
  }

  function typGewaehlt(segment: TypSegment) {
    filterAendern({ typ: segment === 'alle' ? undefined : segment });
  }

  /** Räumt auch das Suchfeld: als fremde Änderung, damit es neu aufgesetzt wird. */
  function leereSuche() {
    filterAendern({ q: undefined });
    eigeneFilteraenderung.current = false;
  }

  function filterZuruecksetzen() {
    navigate(etbPfad(einsatzId), { replace: true });
  }

  useTastaturEbene({
    name: 'ETB-Filter',
    wurzel: filterWurzel,
    aktionen: { 'filter-zuruecksetzen': filterZuruecksetzen },
  });

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });

  const bausteineQuery = useQuery({ queryKey: globalKeys.etbBausteine(), queryFn: listeBausteine });

  // Modulrechte: Dokumente mit ETB-Bezug und die Auftrags-Ziele fragen nur mit Freigabe ab.
  const modulFreigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });

  // Auftrags-Ziele für das ETB→Auftrag-Formular, nur mit Modulrecht (LLH-1839): ohne liefe ein 403
  // und mit ihm eine Benutzerprüfung (`api/client.ts`), bei jedem neuen Freigabestand erneut.
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', modulFreigabenQuery.data);
  const einheitenFrei = istKeyFreigegeben('einheiten', modulFreigabenQuery.data);
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  // `enabled: false` hält nur den Abruf an: ein Stand von vor dem Rechteentzug bleibt im Cache.
  const abschnitte = abschnitteFrei ? abschnitteQuery.data : undefined;
  const einheiten = einheitenFrei ? einheitenQuery.data : undefined;

  /**
   * Seitenfenster (LFH-947, `etb/seitenfenster.ts`; seit LLH-2036 über
   * `components/fensterBeideRichtungen.ts`): höchstens `FENSTER_MAX_SEITEN` Seiten, in beide
   * Richtungen blätterbar. Ein Live-Ereignis lädt damit höchstens so viele Seiten neu, wie im
   * Fenster liegen — nicht so viele, wie je geblättert wurde. Eine nicht volle `neuer`-Seite vorn
   * wird zum Kopf (`useKopfAnnehmen`), damit das nächste Neuladen die neuesten Einträge liest.
   */
  /*
   * Ordnung der Liste (LLH-2289, `etb/ordnungStore.ts`): nach Nummer wie bisher, oder nach
   * Ereigniszeit. Nur dann trägt der Listenschlüssel `ordnung: 'zeit'` und die Abfrage Eintrags-
   * Cursor (`etb/seitenfenster.ts`); nach Nummer bleiben Schlüssel und Parameter unverändert.
   */
  const ordnung = useEtbOrdnung();
  const listenFilter = useMemo(() => etbListenFilter(filter, ordnung), [filter, ordnung]);
  const etbListenSchluessel = einsatzKeys.etbListe(einsatzId, listenFilter);
  const qc = useQueryClient();
  /*
   * Höchststand des Buchs je Seite (LLH-2518, `etb/buchstandDerListe.ts`): nach Zeit trägt jede
   * Seite den Stand der Lesemarke von vor ihrem Abruf. Die Achse nimmt ihn statt der Lesemarke,
   * die einem eben committeten Nachtrag vorauseilen kann.
   */
  const [seitenstaende] = useState<Seitenstaende>(() => new WeakMap());
  const etbQuery = useInfiniteQuery({
    queryKey: etbListenSchluessel,
    // Die Casts tragen aus demselben Grund wie in `fensterJeOrdnung`: der Schlüssel trennt die
    // Caches der Ordnungen, ein Seitenparameter kommt nur zu seiner eigenen Ordnung zurück.
    queryFn: ({ pageParam }) =>
      ordnung === 'zeit'
        ? seiteMitStand(
            seitenstaende,
            () =>
              lesemarkeVorAbruf(qc, einsatzKeys.etbLesemarke(einsatzId, !!filter.ohne_system), () =>
                ladeEtbLesemarke(einsatzId, !!filter.ohne_system),
              ),
            () =>
              listeEtb(einsatzId, {
                ...listenFilter,
                ...etbSeitenAbfrageZeit(pageParam as FensterParam<EtbZeitCursor>),
              }),
          )
        : listeEtb(einsatzId, {
            ...filter,
            ...etbSeitenAbfrage(pageParam as FensterParam<number>),
          }),
    structuralSharing: teilenMitStaenden(seitenstaende),
    ...fensterJeOrdnung(ordnung),
  });
  useKopfAnnehmen(etbListenSchluessel, etbQuery.data, SEITENGROESSE);

  /*
   * Exakte Zählungen (LFH-612, Spec `etb-zaehler`, kwc2yszv D7), alle unter dem `etb`-Präfix, das
   * `etb`-Live-Ereignis zieht sie mit. Gleiche Filter ergeben gleiche Schlüssel: ohne Typfilter
   * teilen sich Kopf und Segmente EINE Abfrage.
   *  - Kopf: über denselben Filter wie die Liste („n Treffer“ ist genau ihre Menge).
   *  - Typ-Segmente: derselbe Filter ohne den Typ — ein Segment nennt, was ein Wechsel zeigte.
   *  - System: dazu ohne den Ausschluss — die Zahl am Umschaltknopf und „m Systemeinträge
   *    ausgeblendet“ im Kopf (LFH-958).
   */
  const zaehlerQuery = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filter),
    queryFn: () => ladeEtbZaehler(einsatzId, filter),
  });
  const filterOhneTyp = useMemo<EtbFilterWerte>(() => {
    const { typ: _typ, ...rest } = filter;
    void _typ;
    return rest;
  }, [filter]);
  const segmentQuery = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filterOhneTyp),
    queryFn: () => ladeEtbZaehler(einsatzId, filterOhneTyp),
  });
  const filterMitSystem = useMemo<EtbFilterWerte>(() => {
    const { ohne_system: _aus, ...rest } = filterOhneTyp;
    void _aus;
    return rest;
  }, [filterOhneTyp]);
  const systemZaehlerQuery = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filterMitSystem),
    queryFn: () => ladeEtbZaehler(einsatzId, filterMitSystem),
  });
  /*
   * Die Gesamtzahl für das Filterband (LLH-1071, „n von m“): dieselbe Zählung ohne Filter, aber mit
   * der Vorgabe der Systemeinträge — „7 von 112“ vergleicht dieselbe Art Einträge. Unter demselben
   * Präfix und in derselben Bauart wie der Kopf: der Modulzähler liefe über ein anderes
   * Sammelfenster und stünde kurz neben einer unpassenden Trefferzahl.
   */
  const gesamtFilter = useMemo<EtbFilterWerte>(
    () => (filter.ohne_system ? { ohne_system: true } : {}),
    [filter.ohne_system],
  );
  const gesamtQuery = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, gesamtFilter),
    queryFn: () => ladeEtbZaehler(einsatzId, gesamtFilter),
    enabled: filterAktiv,
  });
  const systemZahlId = useId();
  const systemAnzahl = systemZaehlerQuery.data?.je_typ.system;

  // Dokumente der Ablage mit ETB-Bezug (LFH-743): EINE Sammelabfrage über die Dokumentenliste,
  // nach Eintrag zugeordnet. Das Modulrecht `dokumente` bleibt maßgeblich — ohne Freigabe (auch
  // solange sie lädt oder scheitert) geht keine Anfrage und es erscheint kein Verweis. Live über
  // das Ereignis `dokument` (derselbe Key wie die Dokumentenseite).
  const dokumenteFrei = istKeyFreigegeben('dokumente', modulFreigabenQuery.data);
  // Die letzte Lagebesprechung für „Seit letzter Lagebesprechung“ (LLH-1080): Freigabe und
  // Minutengrenze im gemeinsamen Hook, dieselben Regeln wie in den Lagemeldungen (LLH-1322).
  const { stand: letzteLbStand, von: letzteLb } = useLetzteLagebesprechung(einsatzId);

  /*
   * Nachträge vor der Lagebesprechung (LLH-1071/LLH-1080, Entscheidung Ruben 17.10.2026): „seit
   * LB“ grenzt nach Ereigniszeit ab. Wer nach der Besprechung einen früheren Funkspruch nachträgt,
   * fiele still heraus. Eine Seite mit denselben Filtern bis zur Besprechung, absteigend nach
   * Nummer: was eine höhere Kennung als der Besprechungseintrag trägt (die Kennung wächst mit der
   * Nummer, `etb/seitenfenster.ts`), wurde danach erfasst. Mehr als eine Seite zählt „99+“.
   */
  const seitLb =
    letzteLbStand != null &&
    filter.von != null &&
    filter.bis == null &&
    alsZeitpunkt(filter.von)?.isSame(alsZeitpunkt(letzteLb)) === true;
  const filterOhneZeit = useMemo<EtbFilterWerte>(() => {
    const { von: _v, bis: _b, ...rest } = filter;
    void _v;
    void _b;
    return rest;
  }, [filter]);
  const lbZeit = letzteLb ?? undefined;
  const lbEintrag = letzteLbStand?.etb_eintrag_id;
  /*
   * `?? null`, nie `undefined` im Schlüssel (LLH-1412): TanStack lässt `undefined` beim Hashen weg.
   * Ohne Lagebesprechung und ohne Zeitfilter lag die Abfrage sonst im Fach der Seitenkette oben,
   * und deren Neuladen lief mit den Optionen dieser Abfrage (ohne `getNextPageParam`).
   */
  const nachtraegeQuery = useQuery({
    queryKey: einsatzKeys.etbListe(einsatzId, {
      ...filterOhneZeit,
      nachtraegeVorLb: lbEintrag ?? null,
    }),
    queryFn: () => listeEtb(einsatzId, { ...filterOhneZeit, bis: lbZeit }),
    enabled: seitLb && lbZeit != null && lbEintrag != null,
  });
  const nachtraege = useMemo(() => {
    const lb = alsZeitpunkt(lbZeit);
    if (!seitLb || lb == null || lbEintrag == null) return [];
    return (nachtraegeQuery.data ?? []).filter(
      (e) => e.id > lbEintrag && (alsZeitpunkt(e.ereigniszeit)?.isBefore(lb) ?? false),
    );
  }, [nachtraegeQuery.data, seitLb, lbZeit, lbEintrag]);
  const dokumenteQuery = useQuery({
    queryKey: einsatzKeys.dokumente(einsatzId),
    queryFn: () => listeDokumente(einsatzId),
    enabled: dokumenteFrei,
  });
  const dokumenteListe = dokumenteFrei ? dokumenteQuery.data : undefined;
  const dokumenteZuEintrag = useMemo(
    () => (dokumenteListe ? dokumenteJeEintrag(dokumenteListe) : undefined),
    [dokumenteListe],
  );

  // Die leere Ersatzliste bleibt, die Chronologie braucht ein Array. Lade- und Fehler-Gate stehen
  // in `leerInhalt` weiter unten.
  const etbSeiten = etbQuery.data?.pages;
  const eintraege = useMemo(() => etbSeiten?.flat() ?? [], [etbSeiten]);

  const { message } = App.useApp();
  const [berichtigungZu, setBerichtigungZu] = useState<EtbEintragAnzeige | null>(null);
  /**
   * Standard-Rufname für Von/An (LFH-894): einmal je Seite, Entwurfs-Reiter und Berichtigung
   * teilen ihn. Das Fach liest nur die angemeldete Person.
   */
  const rufname = useStandardRufname();
  /**
   * Der Schalter „Werte behalten" liegt hier, nicht in `EtbEntwurfsTabs`: die Berichtigung rendert
   * eine eigene `Schnellerfassung` statt der Tabs, der Container verschwindet dabei. Läge der
   * Zustand dort, stünde eine abgewählte Wertübernahme nach jeder Berichtigung wieder auf an.
   *
   * Vorgabe aus (wie in `components/Erfassung.tsx`): ein Schalter, der von selbst ansteht, ist
   * benutzt, ohne gewählt worden zu sein.
   */
  const [werteBehalten, setWerteBehalten] = useState(false);
  /**
   * Ob ein Entwurf gerade sendet. Solange ist „Berichtigen" gesperrt: die Berichtigung ersetzt die
   * Entwurfs-Reiter, und ein laufender Upload verlöre seinen sichtbaren Zustand samt möglichem
   * Fehlergrund.
   */
  const [entwurfSendet, setEntwurfSendet] = useState(false);
  /** Gewählte Anhänge je Entwurf — hier, damit sie eine Berichtigung überleben. */
  const entwurfsDateien = useEntwurfsDateien();
  /** Sendezustand je Entwurf — hier, damit der Grund eines gescheiterten Uploads sie überlebt. */
  const entwurfsVersand = useEntwurfsVersand();
  const [wiedervorlageZu, setWiedervorlageZu] = useState<{
    eintrag: EtbEintragAnzeige;
    termin?: string | null;
  } | null>(null);
  const [auftragZu, setAuftragZu] = useState<EtbEintragAnzeige | null>(null);
  /** Eigener Eintrag außerhalb des Filters, einmalig gemeldet — nur unter dem Filter von damals. */
  const [ausserhalb, setAusserhalb] = useState<{ id: number; lfd_nr: number; fuer: string } | null>(
    null,
  );
  /**
   * Die Hervorhebung trägt eine Zählmarke neben der id: ein zweiter Sprung auf denselben Eintrag
   * änderte die id nicht, der Scroll-Effekt liefe nicht wieder.
   */
  const [hervorhebung, setHervorhebung] = useState<{ id: number; marke: number } | null>(null);
  const highlightId = hervorhebung?.id ?? null;
  // Mit der Ordnung wechselt die Lage jedes Eintrags: eine Hervorhebung der alten Ordnung zeigte
  // auf die falsche Stelle (LLH-2289). Im Render zurückgesetzt, nicht im Effekt: kein Bild dazwischen.
  const [hervorhebungOrdnung, setHervorhebungOrdnung] = useState(ordnung);
  if (hervorhebungOrdnung !== ordnung) {
    setHervorhebungOrdnung(ordnung);
    setHervorhebung(null);
  }
  const zeitachseKopf = useRef<HTMLDivElement>(null);
  const zeitachsenSpalte = useRef<HTMLDivElement>(null);
  const { istSchmal } = useViewport();
  /*
   * Seitenkopf und Filterleiste kleben ab `md` unter dem Rahmen, solange sie ins Fenster passen
   * (kwc2yszv D8, `etb/etbKopfKleben.ts`). Die Messung braucht die Elemente als Callback-Refs; die
   * bestehenden Ref-Objekte (Tastatur-Ebene, Bildlauf) bleiben daneben bedient.
   */
  const isHandy = useHandyRahmen() !== null;
  const kleben = useEtbKopfKleben(!istSchmal && !isHandy);
  const { filterleisteRef, zeitachseRef } = kleben;
  const filterWurzelRef = useCallback(
    (el: HTMLDivElement | null) => {
      filterWurzel.current = el;
      filterleisteRef(el);
    },
    [filterleisteRef],
  );
  const zeitachseKopfRef = useCallback(
    (el: HTMLDivElement | null) => {
      zeitachseKopf.current = el;
      zeitachseRef(el);
    },
    [zeitachseRef],
  );
  /**
   * Handschirm, zuerst die Zeitachse (LFH-955, design.md D4): unter `md` stehen Volltext,
   * Zeitraum und Einheit hinter „Filter“, Druck und Abschluss im Menü „Weitere“, und die
   * Erfassungsleiste klappt ohne Fokus ein.
   */
  const filterZahl = leistenFilterZahl(filter);
  const filterKnopfRef = useRef<HTMLButtonElement>(null);
  /**
   * Die Filterleiste unter `md`: offen, wenn gewählt. Ein Filter, der von außen kommt (Deeplink,
   * „ETB ›“, Zurück), klappt sie auf, damit ein Treffer nicht ohne sichtbaren Grund dasteht;
   * zuklappen darf man sie trotzdem, die Zahl am Knopf nennt den Grund. Das Leeren eines Filters
   * klappt nichts zu: die Leiste verschwände sonst unter dem Finger. Am Handy im neuen Rahmen nennt
   * der Text über der Erfassung den Grund (`FilterBereich`), dort bleibt sie zu.
   */
  const [filterOffen, setFilterOffen] = useState(!isHandy && filterZahl > 0);
  const [vorigeFilterZahl, setVorigeFilterZahl] = useState(filterZahl);
  if (vorigeFilterZahl !== filterZahl) {
    setVorigeFilterZahl(filterZahl);
    if (vorigeFilterZahl === 0 && !isHandy) setFilterOffen(true);
  }
  const { fokusInLeiste, setFokusInLeiste, leistenFokus } = useFokusInLeiste();
  // `?neu=1` (Schnellaktion) gilt als Fokus in der Leiste: kommt sie erst nach dem Laden der
  // Entwürfe, montiert sie damit aufgeklappt und fokussiert ihr Feld selbst (`startFokus`).
  // Ein verbrauchter Auftrag zählt nicht mehr: wer die Leiste vor dem Commit der Räumung verlässt,
  // bekommt den Fokus nicht zurückgeschoben.
  if (searchParams.get('neu') === '1' && !neuAuftrag.verbraucht() && !fokusInLeiste)
    setFokusInLeiste(true);
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  // Fokusabstand zur angepinnten Erfassungsleiste (WCAG 2.4.11): sonst rollte der Browser jeden per
  // Tab angesteuerten Zeilenauslöser hinter die Leiste. Verbraucht als `scroll-margin` an der
  // Zeitachse (`index.css`), nicht am Dokument.
  const erfassungRef = useFokusabstandUnten(token.marginSM, FOKUSABSTAND_ETB);
  const { erfassen, ausstehend, abgelehnt, abgelehntVerwerfen, eigeneClientIds } = useEtbErfassung(
    einsatzId,
    benutzer?.id,
  );

  function oeffneWiedervorlage(eintrag: EtbEintragAnzeige) {
    const kontext = { eintrag };
    setWiedervorlageZu(kontext);
    // Der Einsatzkopf ist live (LFH-555), doch bei gestörtem Strom steht der Cache. Nur ein
    // frischer Abruf darf die absolute Schnellwahl anbieten; bei Fehler bleiben die relativen
    // Vorgaben bedienbar.
    // Die Identität schützt vor Antworten nach Schließen oder erneutem Öffnen.
    void ladeEinsatz(einsatzId).then(
      (frisch) =>
        setWiedervorlageZu((aktuell) =>
          aktuell === kontext
            ? { ...kontext, termin: frisch.naechste_lagebesprechung_at }
            : aktuell,
        ),
      () => {},
    );
  }

  /*
   * Grund eines gescheiterten „Erneut senden“ an seiner Zeile (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“), je Zeile: zwei Zeilen können zugleich senden. Schlüssel mit Einsatz,
   * die Seite bleibt beim Einsatzwechsel montiert; der Wechsel räumt die alten Gründe.
   */
  const erneutFehler = useZeilenFehler<string>();
  const [erneutFehlerEinsatz, setErneutFehlerEinsatz] = useState(einsatzId);
  if (erneutFehlerEinsatz !== einsatzId) {
    setErneutFehlerEinsatz(einsatzId);
    erneutFehler.leere();
  }

  /**
   * `nurProtokollieren`: derselbe Eintrag ohne Meldung (LLH-1037, design.md D9), der Weg hinaus,
   * wenn er beim Abspielen am gesperrten Modul Meldungen scheiterte.
   */
  async function abgelehntErneutSenden(
    puffer: AbgelehnterEintrag,
    { nurProtokollieren = false }: { nurProtokollieren?: boolean } = {},
  ) {
    const schluessel = `${einsatzId}:${abgelehntSchluessel(puffer)}`;
    erneutFehler.beginne(schluessel);
    try {
      // Mit neuer client_id: ein abgelehnter Eintrag ist nie erfasst worden, ein neuer Schlüssel
      // legt also keine Dublette an. Mit dem alten liefe ein client_id-Konflikt (409) endlos in
      // dieselbe Ablehnung.
      await erfassen({
        ...puffer.eintrag,
        client_id: neueClientId(),
        ...(nurProtokollieren ? { in_meldungseingang: false } : {}),
      });
      if (puffer.id != null) await abgelehntVerwerfen(puffer.id);
    } catch (err) {
      erneutFehler.melde(schluessel, err, 'Erneut senden fehlgeschlagen');
    }
  }

  // Schnellaktion: ?neu=1 fokussiert die angepinnte Erfassungszeile (Command-Palette).
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    const leiste = document.querySelector('.etb-erfassung-sticky');
    if (leiste instanceof HTMLElement) {
      // Die Leiste steht am Seitenfuß — ins Bild rollt ihr unteres Ende.
      leiste.scrollIntoView?.({ block: 'end' });
      // Ziel ist das erste leere Pflichtfeld, sonst der Inhalt (Spec `etb-schnellerfassung-tastatur`,
      // „Fokus im ersten leeren Pflichtfeld“); die Schnellerfassung nennt es in `data-startfeld`.
      // Eingeklappt (Handschirm) steht die Feldzeile noch nicht: erst der Inhalt klappt die Leiste
      // auf, zwei Bilder später steht das Feld.
      const fokussiereStart = (): boolean => {
        const ziel = leiste.querySelector('[data-startfeld]')?.getAttribute('data-startfeld');
        // „rufname“: ohne Standard füllt die Abfrage die fehlende Seite (LLH-1764).
        const pflicht = ziel
          ? leiste.querySelector(
              ziel === 'rufname'
                ? '[data-lfh="etb-rufname-abfrage"] input'
                : `[data-lfh="etb-feld-${ziel}"] input`,
            )
          : null;
        const feld = pflicht ?? leiste.querySelector('textarea');
        if (feld instanceof HTMLElement) feld.focus();
        return pflicht != null || !ziel;
      };
      if (!fokussiereStart()) {
        requestAnimationFrame(() => requestAnimationFrame(() => void fokussiereStart()));
      }
    }
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag]);

  // Deeplink ?eintrag=<id>: die Seite blättert in die Richtung des Ziels (LFH-947, design.md D4:
  // die Kennung wächst mit der laufenden Nummer), bis es im Fenster liegt; mit `maxPages` fällt
  // dabei das andere Ende weg, das Ziel liegt in der zuletzt geholten Seite. Ist in der Richtung
  // nichts mehr zu holen, wird der Param ohne Highlight geräumt.
  const zielEintragId = parseRouteId(searchParams.get('eintrag') ?? undefined);
  /*
   * Läuft oder lief schon ein Anker-Abruf für dieses Ziel in dieser Liste (Ziel und Filter)? Der
   * Effekt läuft bei jeder Änderung neu, auch bevor eine Navigation mit eingeblendeten
   * Systemeinträgen committet ist (sie läuft als Transition).
   */
  const ankerFuer = useRef<string | null>(null);
  // Das Ziel kann ein ausgeblendeter Systemeintrag sein (LFH-958, seit kwc2yszv D6 die Vorgabe).
  const ausgeblendetMoeglich = !!filter.ohne_system && filter.typ == null;
  useEffect(() => {
    if (zielEintragId == null) return;
    if (eintragAuftrag.verbraucht()) return;
    if (etbQuery.isLoading) return;
    if (etbQuery.isFetchingNextPage || etbQuery.isFetchingPreviousPage) return;
    const richtung = sprungRichtung(etbQuery.data?.pages ?? [], zielEintragId);
    if (richtung === 'da') {
      ankerFuer.current = null;
      setHervorhebung((v) => ({ id: zielEintragId, marke: (v?.marke ?? 0) + 1 }));
      eintragAuftrag.raeume('eintrag');
      return;
    }
    /*
     * Nach Ereigniszeit sagt die Kennung nichts über die Lage in der Liste (LLH-2289): ein Ziel
     * außerhalb des Fensters öffnet das Fenster an ihm, statt dorthin zu blättern. Die Ankerseite
     * beginnt mit dem Ziel, wenn es zum Filter passt. Passt es nicht, kommt sie trotzdem (200,
     * ohne das Ziel; 422 heißt nur „nicht in diesem Einsatz“): bei der Vorgabe ist es vielleicht
     * ein ausgeblendeter Systemeintrag — dann wie unten einblenden, sonst den Param räumen. Ein
     * zweiter Abruf liefe ins selbe Fenster ohne Ziel und ersetzte es bei jedem Datenwechsel.
     */
    const anker = sprungAnker(ordnung, richtung, zielEintragId);
    if (anker != null) {
      const ankerSchluessel = `${zielEintragId}|${JSON.stringify(listenFilter)}`;
      if (ankerFuer.current === ankerSchluessel) return;
      ankerFuer.current = ankerSchluessel;
      let zielGeladen = false;
      void zuAnker(
        qc,
        etbListenSchluessel,
        () =>
          listeEtb(einsatzId, { ...listenFilter, ...etbSeitenAbfrageZeit(anker) }).then((seite) => {
            zielGeladen = seite.some((e) => e.id === zielEintragId);
            return seite;
          }),
        anker,
      ).then((ok) => {
        // Erst nach der Entscheidung frei: ein Lauf dazwischen holte die Ankerseite noch einmal.
        // Mit dem Ziel im Fenster läuft der Effekt mit den neuen Daten wieder und hebt es hervor.
        if (ok && zielGeladen) {
          ankerFuer.current = null;
          return;
        }
        if (ok && ausgeblendetMoeglich) {
          // Die Marke bleibt: für diese Liste ist entschieden, die eingeblendete hat einen anderen
          // Schlüssel und holt ihren eigenen Anker.
          navigate(etbFilterPfad(einsatzId, filterMitSystem, { eintrag: zielEintragId }), {
            replace: true,
          });
          message.info('Systemeinträge eingeblendet, um den Eintrag zu zeigen');
          return;
        }
        ankerFuer.current = null;
        eintragAuftrag.raeume('eintrag');
      });
      return;
    }
    // Scheiterte das letzte Blättern an einer Serverantwort, gibt der Sprung auf: sonst riefe der
    // Effekt nach jedem Fehler sofort wieder ab (ohne Wiederholung, `api/queryClient.ts`).
    const gescheitert = etbQuery.isFetchNextPageError || etbQuery.isFetchPreviousPageError;
    if (!gescheitert && richtung === 'aelter' && etbQuery.hasNextPage) {
      etbQuery.fetchNextPage();
      return; // nach dem Laden re-läuft der Effekt (etbQuery.data ändert sich)
    }
    if (!gescheitert && richtung === 'neuer' && etbQuery.hasPreviousPage) {
      etbQuery.fetchPreviousPage();
      return;
    }
    if (!gescheitert && ausgeblendetMoeglich) {
      // Das Ziel kann ein ausgeblendeter Systemeintrag sein (LFH-958, design.md D5; seit kwc2yszv D6
      // die Vorgabe): einblenden und erneut suchen. Der zweite Durchlauf findet ihn oder räumt den
      // Param wie sonst. Unter einem Typfilter verbirgt der Ausschluss nichts, was der Filter zeigen
      // würde.
      navigate(etbFilterPfad(einsatzId, filterMitSystem, { eintrag: zielEintragId }), {
        replace: true,
      });
      message.info('Systemeinträge eingeblendet, um den Eintrag zu zeigen');
      return;
    }
    eintragAuftrag.raeume('eintrag');
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    zielEintragId,
    etbQuery.data,
    etbQuery.hasNextPage,
    etbQuery.hasPreviousPage,
    etbQuery.isFetchingNextPage,
    etbQuery.isFetchingPreviousPage,
    etbQuery.isFetchNextPageError,
    etbQuery.isFetchPreviousPageError,
    etbQuery.isLoading,
    filter.ohne_system,
    eintragAuftrag,
    ordnung,
  ]);

  useEffect(() => {
    if (hervorhebung == null) return;
    /*
     * Über das Primitiv, nicht über einen eigenen Selektor: die Zeitachsen-Einträge tragen dieselbe
     * Marke (`data-lfh="datensicht-karte"`) und Hervorhebungsklasse, an denen `scrolleZurZeile`
     * eine Karte findet.
     */
    scrolleZurZeile(`eintrag-${hervorhebung.id}`);
  }, [hervorhebung]);

  /*
   * Kein `onError`: den Grund zeigt der Dialog (`speicherung`, LFH-1077). Der Einsatz reist in
   * den `variables` mit, die Seite bleibt beim Einsatzwechsel montiert.
   */
  const auftragMutation = useMutation({
    mutationFn: (v: { einsatzId: number; eintragId: number; daten: NeuerAuftrag }) =>
      erteileAuftragAusEtb(v.einsatzId, v.eintragId, v.daten),
    onSuccess: (_d, v) => {
      // ETB (neue Anordnung) + Auftrags-Board aktualisieren.
      qc.invalidateQueries({ queryKey: einsatzKeys.etb(v.einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(v.einsatzId) });
      setAuftragZu(null);
      message.success('Auftrag aus ETB-Eintrag erteilt');
    },
  });
  // Nur der Auftrag DIESES Einsatzes gehört in den Dialog: ein laufender aus dem vorigen sperrt
  // hier kein Schließen, seine Ablehnung steht hier nicht.
  const diesesAuftrag = auftragMutation.variables?.einsatzId === einsatzId;
  const auftragSpeicherung: Speicherung = {
    error: diesesAuftrag ? auftragMutation.error : null,
    isPending: diesesAuftrag && auftragMutation.isPending,
    reset: auftragMutation.reset,
  };

  /**
   * Gesendete und gepufferte Einträge als eine Chronologie. Die Banner unten fassen zusammen, die
   * Zeilen zeigen — sonst fehlte in der Chronologie die eigene, gerade erfasste Meldung.
   */
  // Anträge am Spiegel (LLH-1492, Spec `spiegel-antraege`, „ETB-Eintrag am Hub“): wie ausstehende,
  // ohne Nummer und nicht im Zähler. Abgelehnte stehen mit Grund im Hinweisband.
  const antraege = useAntraegeAusCache(einsatzId);
  const beantragt = useMemo(
    () => etbAntraegeAlsAusstehend(antraege, benutzer?.id, einsatzId),
    [antraege, benutzer?.id, einsatzId],
  );
  const chronologie = useMemo(
    () =>
      baueZeilen({
        eintraege,
        ausstehend: beantragt.length > 0 ? [...ausstehend, ...beantragt] : ausstehend,
        abgelehnt,
      }),
    [eintraege, ausstehend, beantragt, abgelehnt],
  );

  /*
   * Funkprotokoll-Ordnung (LLH-1149, design.md D2): die Seite öffnet am Ende, läuft dort neuen
   * Einträgen nach und hält beim Nachladen oben die Lesestelle. Die Chronologie steht in
   * Serverordnung — ihre erste Zeile ist die jüngste, ihre letzte die älteste. Ein Sprungziel
   * rollt selbst (`scrolleZurZeile`), dann nicht ans Ende.
   */
  /*
   * Lesemarke (LLH-1149, D3): steht der zuletzt gesichtete Eintrag im ungefilterten Fenster, ist
   * sie eine Linie in der Achse, sonst ein Banner darüber. Derselbe Abruf wie im Banner. Nach
   * Ereigniszeit gibt es keine Linie (LLH-2289, D4): jede ungelesene Zeile trägt „Neu“.
   */
  const lesemarkeQuery = useEtbLesemarke(einsatzId, !!filter.ohne_system);
  const geladeneNummern = useMemo(() => eintraege.map((e) => e.lfd_nr), [eintraege]);
  const markeInAchse =
    ordnung !== 'zeit' && lesemarkeImFenster(lesemarkeQuery.data, geladeneNummern, filterAktiv);
  const markeNr = lesemarkeQuery.data?.gesichtet_lfd_nr;
  /*
   * „Neu“ trägt, was die Zahl der Lesemarke zählt (`istUngelesen`). Ohne gesetzte Marke reicht die
   * Seite nichts, ebenso ohne eigene Benutzer-ID (`/me` lädt, offline ohne Cache): sonst trüge jede
   * eigene Zeile kurz „Neu“, anders als die Zählung des Servers.
   */
  const lesemarkeDaten = lesemarkeQuery.data;
  /*
   * Lesestand der Achse nach Zeit: gesichtet wie die Lesemarke, der Höchststand aber der, den die
   * geladenen Seiten kennen (LLH-2518, `buchstandDerSeiten`), nicht der der Lesemarke selbst.
   * Je Render gerechnet (wenige Seiten), nicht gemerkt: ein Abruf, der eine Seite unverändert
   * lässt, hebt ihren Stand (`teilenMitStaenden`), ohne dass die Seiten ihre Identität ändern.
   */
  const buchstandDerListe = buchstandDerSeiten(etbSeiten, seitenstaende);
  const lesestand = useMemo(
    () =>
      lesemarkeDaten && {
        gesichtet_lfd_nr: lesemarkeDaten.gesichtet_lfd_nr,
        hoechste_lfd_nr: buchstandDerListe,
      },
    [lesemarkeDaten, buchstandDerListe],
  );
  const eigeneBenutzerId = benutzer?.id;
  const ungelesen = useMemo(
    () =>
      ordnung === 'zeit' && lesemarkeDaten?.gesichtet_lfd_nr != null && eigeneBenutzerId != null
        ? (e: EtbEintragAnzeige) =>
            istUngelesen(e, lesemarkeDaten, {
              eigeneBenutzerId,
              ohneSystem: !!filter.ohne_system,
            })
        : undefined,
    [ordnung, lesemarkeDaten, eigeneBenutzerId, filter.ohne_system],
  );
  /*
   * „Zur Marke springen“ nach Ereigniszeit: zur ersten ungelesenen Zeile in Lesefolge im Fenster.
   * Gibt es keine, gilt der Sprung zum Eintrag der Marke wie nach Nummer.
   */
  const zurErstenUngelesenen = useMemo(
    () =>
      ungelesen == null
        ? undefined
        : () => {
            const erste = funkprotokollFolge(eintraege).find(ungelesen);
            if (erste == null) return false;
            setHervorhebung((v) => ({ id: erste.id, marke: (v?.marke ?? 0) + 1 }));
            return true;
          },
    [ungelesen, eintraege],
  );
  const lesemarkeLinie = useMemo(
    () =>
      markeInAchse && markeNr != null
        ? {
            nachLfdNr: markeNr,
            knoten: (
              <EtbLesemarkeBanner
                key="lesemarke"
                einsatzId={einsatzId}
                form="linie"
                ohneSystem={!!filter.ohne_system}
              />
            ),
          }
        : undefined,
    [markeInAchse, markeNr, einsatzId, filter.ohne_system],
  );

  // Die Ränder meldet die Zeitachse aus den GEZEIGTEN Zeilen (`onGezeigt`): was sie zurückhält,
  // steht nicht im Bild, erst sein Erscheinen soll mitlaufen.
  const [gezeigt, setGezeigt] = useState<GezeigteRaender>({
    juengste: undefined,
    aelteste: undefined,
    anzahl: 0,
  });
  const { amEnde, zumEnde } = useFunkprotokollLauf({
    wurzel: zeitachseKopf,
    // Erst mit dem Einsatz steht die Seite statt ihres Skeletts (Frühausstieg unten).
    bereit: !etbQuery.isLoading && einsatzQuery.data != null,
    juengste: gezeigt.juengste,
    aelteste: gezeigt.aelteste,
    kopfImFenster: !etbQuery.hasPreviousPage,
    /*
     * Nach Ereigniszeit landet ein fremder Nachtrag mitten in der Achse, jüngste und älteste Zeile
     * bleiben (LLH-2289, I1): am Ende hält die Seite die Unterkante, sonst schöbe die neue Zeile
     * alles Sichtbare nach unten, die Seite stünde nicht mehr am Ende, und der Hinweis „Nachtrag
     * weiter oben“ ginge mit dem Einfrieren verloren. Nach Nummer kommen Zeilen nur unten an.
     */
    bestand: ordnung === 'zeit' ? gezeigt.anzahl : undefined,
    // Umschalten öffnet die neue Ordnung wie beim ersten Mal am Ende (I3).
    start: ordnung,
    ohneStartlauf: zielEintragId != null,
    // Das Ende ist die Spalte über der Erfassung, nicht das Dokumentende: unter ihr stehen noch die
    // Hinweise zu vorgemerkten Einträgen.
    ende: { spalte: zeitachsenSpalte, fussVariable: FOKUSABSTAND_ETB },
  });

  /**
   * Steht das Fenster tief im Tagebuch, läge der eigene neue Eintrag außerhalb (LFH-947): das
   * Neuladen nach dem Senden beginnt bei der ersten gehaltenen Seite. Die Seite holt deshalb den
   * Kopf und ersetzt das Fenster durch ihn (`zumKopf` in `components/listenFenster.ts`, LLH-2036):
   * Scheitert der Abruf, bleibt das Fenster, wie es ist — kein `resetQueries`, das ließe bei
   * schlechtem Netz eine leere Zeitachse zurück. Kam während des Abrufs ein Live-Ereignis, wird der
   * Kopf noch einmal geholt.
   */
  async function zumKopf() {
    await fensterZumKopf(qc, einsatzKeys.etbListe(einsatzId, listenFilter), () =>
      listeEtb(einsatzId, listenFilter),
    );
  }

  /**
   * Umschalten der Ordnung (LLH-2289, I3): die neue Ordnung lädt vom Kopf, wie beim Öffnen. Ein
   * Fenster der Zielordnung ohne Kopf (Sprung-Anker, „Neuere laden“) wird vorher verworfen, sonst
   * käme es unverändert zurück. Ohne Netz bleibt es: verworfen ließe es nur einen Ladekreis
   * (dieselbe Abwägung wie `useKopfBeimVerlassen`). Ans Ende rollt `useFunkprotokollLauf` (`start`).
   */
  function ordnungWechseln(neu: EtbOrdnung) {
    if (neu === ordnung) return;
    const ziel = einsatzKeys.etbListe(einsatzId, etbListenFilter(filter, neu));
    if (onlineManager.isOnline() && kopfVerlassen(qc.getQueryData(ziel))) {
      qc.removeQueries({ queryKey: ziel, exact: true });
    }
    setzeEtbOrdnung(neu);
  }

  /**
   * Eingabe unten, neueste unten — und was nach dem eigenen Eintrag passiert (LLH-1149).
   *
   * Die Erfassung steht wie in einem Funkprotokoll am Fuß der Seite, und die Zeitachse endet
   * direkt darüber mit dem jüngsten Eintrag. Nach einem angenommenen Eintrag (gesendet oder
   * gepuffert) rollt die Seite ans Ende, auch wenn man vorher hochgerollt hatte: der eigene
   * Eintrag steht dann direkt über dem Feld. Das ist die Antwort auf eine eigene Handlung, kein
   * Sprung unter dem Cursor (WCAG 3.2.5 zielt auf ungefragte Änderungen). Der Fokus bleibt im
   * Feld. Bei einer Ablehnung rollt nichts: der Wortlaut steht noch im Feld, der Grund an der
   * Erfassung (`Schnellerfassung`, LFH-1077), kein Toast.
   */
  async function erfassenUndZeigen(e: NeuerEintrag) {
    const angenommen = await erfassen(e);
    if (ordnung === 'zeit' && angenommen) {
      await zeigeEigenenNachZeit(angenommen);
      return;
    }
    if (etbQuery.hasPreviousPage) await zumKopf();
    zumEnde();
    if (angenommen && filterAktiv) await pruefeAusserhalb(angenommen);
  }

  /**
   * Nach Ereigniszeit steht der eigene Eintrag dort, wo seine Ereigniszeit ihn hinstellt — ein
   * Nachtrag mitten in der Achse, nicht unten (LLH-2289). Passt er zum Filter, entscheidet die
   * Lage im geholten Fenster: letzte gesendete Zeile → ans Ende wie sonst, sonst Hervorhebung seiner
   * Zeile (der Bildlauf folgt ihr, `scrolleZurZeile`); liegt er nicht im Fenster, öffnet der Anker
   * des Sprungs das Fenster an ihm. Passt er nicht zum Filter, gilt der Weg der Nummer-Ordnung.
   */
  async function zeigeEigenenNachZeit(angenommen: EtbEintragAnzeige) {
    const schluessel = einsatzKeys.etbListe(einsatzId, listenFilter);
    const passt = !filterAktiv || (await pruefeAusserhalb(angenommen));
    if (!passt) {
      if (etbQuery.hasPreviousPage) await zumKopf();
      zumEnde();
      return;
    }
    // Der Kopf der Liste ist frisch (der Server hat den Eintrag), das tiefe Fenster wird ersetzt.
    if (etbQuery.hasPreviousPage) await zumKopf();
    else await qc.refetchQueries({ queryKey: schluessel, exact: true });
    const gesendet = holeGeladene(schluessel);
    const eigener = `eintrag-${angenommen.id}`;
    if (!gesendet.some((z) => z.schluessel === eigener)) {
      const anker: FensterParam<EtbZeitCursor> = {
        aelter: { id: angenommen.id, einschliessend: true },
      };
      const ok = await zuAnker(
        qc,
        schluessel,
        () => listeEtb(einsatzId, { ...listenFilter, ...etbSeitenAbfrageZeit(anker) }),
        anker,
      );
      if (ok) setHervorhebung((v) => ({ id: angenommen.id, marke: (v?.marke ?? 0) + 1 }));
      else zumEnde();
      return;
    }
    if (eigeneZeileZiel(funkprotokollFolge(gesendet), eigener) === 'ende') zumEnde();
    else setHervorhebung((v) => ({ id: angenommen.id, marke: (v?.marke ?? 0) + 1 }));
  }

  /** Die gesendeten Zeilen der Liste im Cache, in Serverordnung (neueste zuerst). */
  function holeGeladene(schluessel: QueryKey): { schluessel: string }[] {
    const daten = qc.getQueryData<InfiniteData<EtbEintragAnzeige[], unknown>>(schluessel);
    return (daten?.pages.flat() ?? []).map((x) => ({ schluessel: `eintrag-${x.id}` }));
  }

  /*
   * Eigener Eintrag außerhalb des Filters (LLH-1071, Spec `etb-filterleiste`): passt er nicht,
   * steht er nach dem Neuladen nirgends — wer das nicht sieht, erfasst ihn womöglich doppelt. Ob er
   * passt, entscheidet allein der Server: die Liste ordnet nach Nummer absteigend, ein passender
   * neuer Eintrag stünde also in der ersten Seite.
   */
  async function pruefeAusserhalb(angenommen: EtbEintragAnzeige): Promise<boolean> {
    if (ordnung === 'zeit') {
      // Die Zeit-Ordnung hat keine „erste Seite“, in der ein neuer Eintrag stehen müsste: der
      // Server fragt in Nummer-Ordnung, ob der jüngste Treffer bis zu dieser Nummer der eigene ist.
      try {
        const zeilen = await listeEtb(einsatzId, {
          ...filter,
          limit: 1,
          before_lfd_nr: angenommen.lfd_nr + 1,
        });
        if (zeilen[0]?.id === angenommen.id) return true;
        setAusserhalb({ id: angenommen.id, lfd_nr: angenommen.lfd_nr, fuer: filterText });
        return false;
      } catch {
        // Ohne Antwort des Servers wird nichts behauptet.
        return true;
      }
    }
    const schluessel = einsatzKeys.etbListe(einsatzId, filter);
    await qc.refetchQueries({ queryKey: schluessel, exact: true });
    // Scheitert das Nachladen, liegt nur der alte Stand vor: dort fehlte auch ein passender
    // Eintrag. Ohne Antwort des Servers wird nichts behauptet.
    if (qc.getQueryState(schluessel)?.status === 'error') return true;
    const daten =
      qc.getQueryData<InfiniteData<EtbEintragAnzeige[], FensterParam<number>>>(schluessel);
    const da = daten?.pages[0]?.some((x) => x.id === angenommen.id) ?? false;
    if (!da) setAusserhalb({ id: angenommen.id, lfd_nr: angenommen.lfd_nr, fuer: filterText });
    return da;
  }

  // Seitenzustand: ohne den Einsatz gibt es weder Breadcrumb noch Schreibrecht — deshalb
  // Frühausstieg. Der Listenzustand des Tagebuchs entscheidet sich unten.
  if (einsatzQuery.isLoading) {
    // Kopf sofort, damit er beim Eintreffen des Einsatzes nicht nachrutscht (LLH-1830).
    return <ModulGerippeSeite modulKey="etb" />;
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

  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'etb');
  // „Auftrag erteilen“ schreibt in die Aufträge: ohne deren Freigabe (LFH-1051) oder ohne das
  // Schreibrecht dort (LLH-2282) gesperrt sichtbar.
  const auftragGesperrt = !darfZielmodulSchreiben(einsatz, 'auftraege', modulFreigabenQuery.data);
  // Erfassen und Berichtigen sind am Spiegel ein Antrag (LLH-1492, D13); Wiedervorlage und Auftrag
  // bleiben gesperrt. Mitarbeit erfasst auch (LLH-1817), berichtigt aber nur Eigenes.
  const darfErfassen = darfErfassungBeantragen(einsatz, 'etb');

  /**
   * Der Zustandsraum des Tagebuchs, dritter und vierter Teil: leer mit und ohne Filter. Laden und
   * Fehler unterdrücken diesen Knoten in `EtbZeitachse`.
   *
   * Ohne Erfassungsrecht wird die Erfassungsleiste nicht gerendert: die Kachel der Startfläche
   * steht dann gesperrt mit Grund (LLH-2640), ein Sprung dorthin zeigte ins Leere. Kein
   * Hinweissatz (LFH-1078): den Weg zeigt die Kachel.
   */
  const leerInhalt = filterAktiv ? (
    <SeitenLeer
      titel="Kein Eintrag passt zum Filter"
      aktion={{ label: 'Filter zurücksetzen', onClick: filterZuruecksetzen }}
    />
  ) : (
    <SeitenAnfang
      titel="Noch keine Einträge"
      gesperrt={darfErfassen ? null : einsatzRechteGrund(einsatz, 'etb', 'record')}
      einstiege={[
        {
          label: 'Ersten Eintrag erfassen',
          icon: IconKlemmbrett,
          // Ziel aus der Deeplink-Registry: `?neu=1` rollt die Erfassungszeile ins Bild und
          // fokussiert sie (Effekt oben).
          pfad: etbPfad(einsatzId, { neu: true }),
        },
      ]}
    />
  );

  /**
   * Die Einheiten als Filterwahl. Steht eine Einheit in der URL, die nicht in der Liste ist (lädt
   * noch oder aufgelöst), bekommt sie eine eigene Zeile — sonst zeigte der Select die rohe Zahl.
   */
  const einheitOptionen = (einheiten ?? []).map((e) => ({ value: e.id, label: e.name }));
  if (filter.einheit_id != null && !einheitOptionen.some((o) => o.value === filter.einheit_id)) {
    einheitOptionen.push({ value: filter.einheit_id, label: `Einheit ${filter.einheit_id}` });
  }

  const filterleisteSichtbar = !istSchmal || isHandy || filterOffen;
  const puffer = pufferZustand(ausstehend, abgelehnt);
  // Die Zahl je Typ steht am Segment (kwc2yszv D7, statt einer Bilanz-Leiste); ohne Zählung keine.
  const segmentJeTyp = segmentQuery.data?.je_typ;
  const segmentOptionen: SegmentOption<TypSegment>[] = typSegmente(filter.typ).map((t) => {
    const zahl = segmentZahl(segmentJeTyp, t);
    return {
      wert: t,
      label: t === 'alle' ? 'Alle' : etbTyp[t].label,
      // Der Punkt ist Zierde neben dem Wort; „Alle" trägt die neutrale Stufe.
      punkt: t === 'alle' ? rollen.schwach : etbTypFarbe(t, token).kante,
      zahl,
      titel: segmentTitel(t, zahl),
      // Die Form der Zahl, solange die Zählung aussteht: kommt sie spät, bräche die Filterleiste
      // erst dann um und schöbe die Zeitachse (LLH-2640, `e2e/rahmen-cls-dichte.spec.ts`).
      zahlPlatzhalter: segmentQuery.isError ? undefined : '0',
    };
  });

  /**
   * Sprung zu den vorgemerkten Zeilen (Sendestatus im Kopf, kwc2yszv D7): sie stehen in der
   * Funkprotokoll-Ordnung unten in der Zeitachse; gerollt wird wie ein `?eintrag=` zur ersten
   * abgelehnten, sonst zur ersten ausstehenden (`etb/vorgemerkteZeile.ts`).
   */
  function zuVorgemerkten() {
    const wurzel = zeitachseKopf.current;
    if (wurzel) vorgemerkteZeile(wurzel)?.scrollIntoView?.({ block: 'center' });
  }
  const sendestatus = <EtbSendestatus puffer={puffer} onSprung={zuVorgemerkten} />;

  /*
   * Das Filterband (LLH-1071, Spec `etb-filterleiste`, „Filterband über der Erfassung“): bei jedem
   * Filtermerkmal direkt über der Erfassung, auf jeder Breite — in der Funkprotokoll-Ordnung ist
   * dort der Blick, und es klebt mit der Leiste. Zahlen nur aus den Serverzählungen.
   */
  const bezug = {
    jetzt: serverJetzt(),
    zone: konventionen.zeitzone,
    letzteLb,
    darstellung: konventionen.zeitdarstellung,
  };
  const einheitName = (id: number) => einheiten?.find((x) => x.id === id)?.name;
  const merkmale = filterMerkmale(filter, {
    bezug,
    typWort: (t) => etbTyp[t].label,
    einheitName,
  });
  // Am Handy im neuen Rahmen steht im Band der Text der übrigen Listen, je Merkmal aufhebbar.
  const gesetzt: GesetzteWahl[] = [];
  if (filter.typ)
    gesetzt.push({
      text: `Typ: ${etbTyp[filter.typ].label}`,
      onAufheben: () => filterAendern({ typ: undefined }),
    });
  if (filter.von || filter.bis)
    gesetzt.push({
      text: `Zeitraum: ${zeitraumBeschriftung({ von: filter.von, bis: filter.bis }, bezug)}`,
      onAufheben: () => filterAendern({ von: undefined, bis: undefined }),
    });
  if (filter.einheit_id != null)
    gesetzt.push({
      text: `Einheit: ${einheitName(filter.einheit_id) ?? 'gewählt'}`,
      onAufheben: () => filterAendern({ einheit_id: undefined }),
    });
  if (!filter.ohne_system && filter.typ !== 'system')
    gesetzt.push({
      text: 'Mit Systemeinträgen',
      onAufheben: () => filterAendern({ ohne_system: true }),
      isEinschraenkung: false,
    });
  // Das Suchfeld steht oben, dieser Text unten: Ohne den Begriff fehlte hier ein Grund. Zuletzt, weil
  // erst danach das Feld neu aufgesetzt wird (`leereSuche`).
  if (filter.q) gesetzt.push({ text: `Suche: „${filter.q}“`, onAufheben: leereSuche });
  // Einmalig (Spec „Eigener Eintrag außerhalb des Filters“): ein anderer Filter räumt den Hinweis,
  // er kehrt mit dem alten nicht zurück.
  if (ausserhalb != null && ausserhalb.fuer !== filterText) setAusserhalb(null);
  const ausserhalbHier = ausserhalb != null && ausserhalb.fuer === filterText ? ausserhalb : null;
  const nachtragsGrenze = alsZeitpunkt(lbZeit);
  const bandZusaetze = [
    ausserhalbHier && (
      <span key="ausserhalb">
        Nr. <span style={monoStil('monoKlein')}>{ausserhalbHier.lfd_nr}</span> erfasst – außerhalb
        des Filters ·{' '}
        <Button
          type="link"
          style={{ paddingInline: 0 }}
          onClick={() => {
            setAusserhalb(null);
            navigate(etbPfad(einsatzId, { eintrag: ausserhalbHier.id }));
          }}
        >
          anzeigen
        </Button>
      </span>
    ),
    nachtraege.length > 0 && nachtragsGrenze && (
      <span key="nachtraege">
        +
        <span style={monoStil('monoKlein')}>
          {nachtraege.length > 99 ? '99+' : nachtraege.length}
        </span>{' '}
        {nachtraege.length === 1 ? 'Nachtrag' : 'Nachträge'} vor{' '}
        <span style={monoStil('monoKlein')}>{zeitKurz(lbZeit!, konventionen, serverJetzt())}</span>{' '}
        erfasst ·{' '}
        <Button
          type="link"
          style={{ paddingInline: 0 }}
          onClick={() =>
            filterAendern({
              // Auf die volle Minute wie jede Grenze der Zeitraumwahl: „seit 0810“ zeigt
              // dann auch, was um 08:10:20 geschah, wenn der früheste Nachtrag um
              // 08:10:35 lag.
              von: alsBackendZeit(
                alsZeitpunkt(
                  nachtraege.reduce(
                    (frueh, e) => (e.ereigniszeit < frueh ? e.ereigniszeit : frueh),
                    nachtraege[0].ereigniszeit,
                  ),
                )!.startOf('minute'),
              ),
            })
          }
        >
          anzeigen
        </Button>
      </span>
    ),
  ].filter(Boolean);
  const [treffer, gesamt] = [zaehlerQuery.data?.gesamt, gesamtQuery.data?.gesamt];
  const band = isHandy ? (
    gesetzt.length > 0 && (
      <div style={{ marginBottom: token.marginXS }}>
        <GesetzteWahlen
          gesetzt={gesetzt}
          stand={
            merkmale.length > 0 && treffer != null && gesamt != null
              ? `${treffer} von ${gesamt}`
              : undefined
          }
          knopfRef={filterKnopfRef}
          isEinzeilig
        />
        {merkmale.length > 0 && bandZusaetze.map((zusatz, i) => <div key={i}>{zusatz}</div>)}
      </div>
    )
  ) : merkmale.length > 0 ? (
    <div style={{ marginBottom: token.marginXS }}>
      <Filterhinweis
        treffer={zaehlerQuery.data?.gesamt}
        gesamt={gesamtQuery.data?.gesamt}
        merkmale={merkmale}
        onZuruecksetzen={filterZuruecksetzen}
        zusaetze={bandZusaetze}
      />
    </div>
  ) : null;

  // Die Erfassung hängt auf jeder Breite als `fuss` an der Seitenwurzel: in der Zeitachsenspalte
  // stiege sie nie über deren Oberkante, und an zwei Orten je nach Breite hängte ein Wechsel der
  // Breite sie neu ein — der Text einer laufenden Berichtigung wäre weg. Das Filterband steht im
  // selben Fuß, darüber; ohne Schreibrecht steht es dort allein.
  const erfassung =
    darfErfassen || band ? (
      <div ref={erfassungRef} className="etb-erfassung-sticky">
        {band}
        {/* Fokus in der Leiste klappt sie auf (D4, `components/fokusInLeiste.ts`); das Band
            gehört nicht dazu, ein Zurücksetzen klappt die Erfassung nicht auf. */}
        <div {...leistenFokus}>
          {darfErfassen &&
            (berichtigungZu ? (
              <Schnellerfassung
                key="berichtigung"
                erfassen={erfassenUndZeigen}
                berichtigungZu={berichtigungZu}
                // Kette einer Berichtigung (LLH-1099): die Nummer nur mit geladenem Grundeintrag.
                berichtigungGrundNr={
                  eintraege.find((x) => x.id === berichtigungZu.berichtigt_eintrag_id)?.lfd_nr ??
                  null
                }
                onBerichtigungAbbrechen={() => setBerichtigungZu(null)}
                bausteine={bausteineQuery.data ?? []}
                einsatz={einsatz}
                rufname={rufname}
              />
            ) : (
              <EtbEntwurfsTabs
                key={einsatzId}
                einsatzId={einsatzId}
                erfassen={erfassenUndZeigen}
                bausteine={bausteineQuery.data ?? []}
                einsatz={einsatz}
                rufname={rufname}
                werteBehalten={werteBehalten}
                onWerteBehaltenChange={setWerteBehalten}
                onSendetChange={setEntwurfSendet}
                dateien={entwurfsDateien}
                versand={entwurfsVersand}
                einklappbar={istSchmal && !fokusInLeiste}
              />
            ))}
        </div>
      </div>
    ) : null;

  // Der Typfilter als Segmentleiste. Er schreibt in denselben URL-Filter wie die Leiste darunter
  // (`etbPfad`/`parseEtbFilter`); das gewählte Segment wird aus der URL gelesen, Zurück/Vor
  // stimmen also. Unter `md` einzeilig mit waagerechtem Bildlauf (wie die Feldzeile, LFH-373):
  // umbrochen kostete er zwei Zeilen über der Zeitachse.
  const typleiste = (
    <Segmentleiste<TypSegment>
      optionen={segmentOptionen}
      wert={filter.typ ?? 'alle'}
      onWechsel={typGewaehlt}
      beschriftung="Einträge nach Typ filtern"
      style={
        istSchmal
          ? { flexWrap: 'nowrap', overflowX: 'auto', flex: '1 1 0', minWidth: 0, maxWidth: '100%' }
          : undefined
      }
    />
  );

  // Der Einsatzabschluss steht nicht hier, sondern auf den Einsatzdaten (LFH-960): Unumkehrbares
  // für den ganzen Einsatz gehört nicht in den Kopf einer Arbeitsseite.
  // Unter `md` steht der Umschalter der Ordnung im Menü: die Segmentleiste fände im Kopf keinen
  // Platz (LLH-2289). Der aktive Eintrag ist markiert (`gewaehlt`).
  const weitereEintraege: MenueEintrag<'druck' | 'ordnung-nr' | 'ordnung-zeit'>[] = [
    { key: 'druck', label: DRUCKANSICHT },
    { key: 'ordnung-nr', label: 'Nach Nr. ordnen' },
    { key: 'ordnung-zeit', label: 'Nach Zeit ordnen' },
  ];

  // Ab `md` steht der Typ in der Filterleiste über der Zeitachse (LLH-1065): der Kopf trägt, was
  // ÖFFNET, nicht was filtert. Unter `md` rollt er einzeilig im Kopf (LFH-955 D3).
  const kopfAktionen = istSchmal ? (
    <>
      {!isHandy && typleiste}
      {/* Sendestatus in der Aktionszeile, nicht in der Meta-Zeile: dort bräche er mit der spät
          kommenden Zahl um und schöbe die Zeitachse; hier nimmt er der rollenden Typleiste Breite,
          keine Höhe (kwc2yszv D7). Im neuen Rahmen steht er nur, wenn etwas aussteht. */}
      {!(isHandy && puffer.art === 'uebertragen') && (
        <span style={{ display: 'inline-flex', alignItems: 'center', flex: '0 0 auto' }}>
          {sendestatus}
        </span>
      )}
      {!isHandy && (
        <Button
          aria-expanded={filterleisteSichtbar}
          aria-controls="etb-filterleiste"
          onClick={() => setFilterOffen((o) => !o)}
        >
          {filterZahl > 0 ? `Filter (${filterZahl})` : 'Filter'}
        </Button>
      )}
      {/* Druck im Menü: auf dem Handschirm kostete er eine Kopfzeile über der Zeitachse. */}
      <MenueAusloeser
        eintraege={weitereEintraege}
        zugaenglicherName="Weitere Aktionen zum Einsatztagebuch"
        gewaehlt={ordnung === 'zeit' ? 'ordnung-zeit' : 'ordnung-nr'}
        onWahl={(key) => {
          if (key === 'druck') navigate(etbDruckPfad(einsatzId, filter));
          else ordnungWechseln(key === 'ordnung-zeit' ? 'zeit' : 'nr');
        }}
      />
    </>
  ) : (
    <>
      {/* Die Ordnung der Zeitachse (LLH-2289) steht im Kopf, nicht in der Filterleiste: dort ist
          bei 1180 px kein Platz mehr (`e2e/rahmen-stehen-bleiben.spec.ts`: Leiste einzeilig). Sie
          filtert nichts, sie ordnet. Unter `md` steht sie im Menü „Weitere“. */}
      <EtbOrdnungWahl onWechsel={ordnungWechseln} />
      {/* Sendestatus vor dem Druck (kwc2yszv D7, Entwurf `Main.dc.html`). */}
      <span style={{ display: 'inline-flex', alignItems: 'center' }}>{sendestatus}</span>
      {/* Einstieg in die Druckansicht: öffnet und sendet nichts ab, gehört also in den Kopf
          — sekundär, „genau eine Primäraktion" bleibt. Link mit Knopfgestalt (Strg/⌘+Klick
          öffnet einen Tab). Der aktive Filter geht mit. */}
      <Button
        href={etbDruckPfad(einsatzId, filter)}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          navigate(etbDruckPfad(einsatzId, filter));
        }}
      >
        {DRUCKANSICHT}
      </Button>
    </>
  );

  /*
   * Ausschluss der Systemeinträge (LFH-958, LLH-1065): ein Typfilter wie die Segmente, deshalb in
   * ihrer Optik und neben ihnen — ein Umschaltknopf statt antds Switch. Der Name bleibt fest, die
   * Zahl ist Beschreibung: sonst sagte ein Bildschirmleser bei jeder neuen Zählung den Knopf neu
   * an. Aus streicht er den Punkt (zweites Zeichen neben der Fläche).
   */
  const systemKnopf = (
    <>
      <SegmentUmschalter
        an={!filter.ohne_system}
        onWechsel={(an) => filterAendern({ ohne_system: an ? undefined : true })}
        zugaenglicherName="Systemeinträge zeigen"
        label="System"
        // „System 171“ wie im Entwurf; dass sie ausgeblendet sind, sagen Zustand und Kopf
        // (kwc2yszv D6).
        zahl={systemAnzahl == null ? undefined : String(systemAnzahl)}
        zahlPlatzhalter={systemZaehlerQuery.isError ? undefined : '0'}
        beschreibungId={systemAnzahl != null ? systemZahlId : undefined}
        punkt={etbTypFarbe('system', token).kante}
      />
      {systemAnzahl != null && (
        <span id={systemZahlId} hidden>
          {systemAnzahl}
        </span>
      )}
    </>
  );

  const zeitraumUndEinheit = (
    <>
      {/* Ein Bedienziel statt zweier Felder (LLH-1080): schreibt absolute Grenzen
          einmal, kein Entprellen — ein Sprungwert wie Typ und Einheit. */}
      <ZeitraumWahl
        von={filter.von}
        bis={filter.bis}
        letzteLb={letzteLb}
        onWahl={(g) => filterAendern(g)}
        kennung="etb-zeitraum"
      />
      {/* Kontrolliert aus der URL wie die Typleiste — Ziel des Knopfs „ETB ›" an
          der Einheit auf der Lagekarte. Kein Entprellen: ein Sprungwert. */}
      {/* Feld ohne Formular (`frontend/AGENTS.md`, Bausteine, `Feld`): Feldstufe
          `kurz`, das Raster streckt die Auswahl auf genau diese Breite; ein langer
          Name endet mit „…“, die offene Liste zeigt ihn ganz. Mit `schmal` (200 px)
          brach die Filterleiste bei 1180 px schon mit zweistelligen Zählern um, und
          die Köpfe klebten bei 600 px Höhe nicht mehr (LLH-2037,
          `e2e/rahmen-stehen-bleiben.spec.ts`). */}
      <div style={{ display: 'grid', width: 'var(--lfh-feld-kurz)' }}>
        <Select<number>
          aria-label="Nach Einheit filtern"
          placeholder="Einheit"
          allowClear
          value={filter.einheit_id}
          options={einheitOptionen}
          onChange={(id) => filterAendern({ einheit_id: id ?? undefined })}
        />
      </div>
    </>
  );

  // Ohne Filter nennt der Kopf auch die ausgeblendeten Systemeinträge: er wartet auf beide
  // Zählungen, sonst bräche die Meta-Zeile zweimal um und schöbe die Zeitachse (Review S3,
  // LLH-1463). Scheitert die Systemzählung, steht die Zahl ohne sie.
  const systemZahlWartet = !filterAktiv && !!filter.ohne_system && systemZaehlerQuery.isPending;
  /** Gescheitert, oder ohne Netz angehalten ohne Stand (LLH-2376): beides ist nicht geladen. */
  const etbNichtGeladen = isNichtGeladen(etbQuery);
  const kopfZahl = systemZahlWartet
    ? undefined
    : kopfMeta({
        zaehler: zaehlerQuery.data,
        gefiltert: filterAktiv,
        systemAusgeblendet: filter.ohne_system ? systemAnzahl : undefined,
      });

  return (
    <EinsatzSeite
      titel={modulName('etb')}
      breadcrumb={
        // Ohne Einsatznamen (Spec `seiten-orientierung`, Ortspfad): mit ihm bräche der Kopf bei
        // 1440 px in eine zweite Zeile und kostete die Zeitachse einen Eintrag (LFH-958). Den
        // Einsatz nennt der Wechsler darüber. Der letzte Eintrag steht nur für den Trenner.
        <Breadcrumb
          items={[{ title: <Link to="/einsaetze">Einsätze</Link> }, { title: modulName('etb') }]}
        />
      }
      meta={kopfZahl}
      // Das Merkmal der Zeit-Ordnung (LLH-2289) hängt nicht an der Zählung: `kopfMeta` liefert
      // bis zu ihr nichts, die Ordnung steht aber vom ersten Bild an fest.
      metaZusatz={
        ordnung === 'zeit' ? (
          <span data-lfh="etb-ordnung-merkmal">
            <Status groesse="klein" ton="neutral" wort="nach Zeit" />
          </span>
        ) : undefined
      }
      // Die Form der Zahl, solange die Zählung aussteht (LLH-1463): kommt sie spät, bräche die
      // Meta-Zeile sonst erst dann um und schöbe die Zeitachse (`e2e/leisten-flaeche.spec.ts`).
      // Scheitert die Zählung, kommt keine Zahl mehr: dann auch kein Platzhalter.
      metaPlatzhalter={
        zaehlerQuery.isError
          ? undefined
          : filterAktiv
            ? '000 Treffer'
            : filter.ohne_system
              ? '000 Einträge · 000 Systemeinträge ausgeblendet'
              : '000 Einträge'
      }
      dataUpdatedAt={etbQuery.dataUpdatedAt}
      aktionen={kopfAktionen}
      // Nur mit Inhalt gesetzt: ein leerer Slot hielte Abstand (LFH-1078, Erfahrung aus P1).
      hinweis={
        darfErfassen ? undefined : (
          <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'etb', 'record')} />
        )
      }
      fuss={erfassung}
      kopfKlebt={kleben.klebt}
      kopfRef={kleben.seitenkopfRef}
    >
      {/* Die Zeitachse nimmt die ganze Breite: die Bilanz-Spalte ab `xl` ist entfallen (kwc2yszv
          D7), ihre Zahlen stehen an den Typ-Segmenten und im Kopf. Der Container trägt die
          Unterkante der klebenden Köpfe für den Spaltenkopf der Zeitachse (D8,
          `etb/etbKopfKleben.ts`). */}
      <div>
        <div
          ref={zeitachsenSpalte}
          data-lfh="etb-seite"
          style={{ minWidth: 0, [ETB_KOPF_UNTERKANTE]: ETB_KOPF_UNTERKANTE_WERT } as CSSProperties}
        >
          {/* Eine Filterleiste über der Zeitachse (LLH-1065): ab `md` Typ, System, Zeitraum,
              Einheit und Volltext; unter `md` hinter „Filter (n)“. Entprellung und die Weiche
              „eigene gegen fremde Änderung" in `EtbFilterleiste` und im Effekt oben. Ab `md`
              klebt sie unter dem Seitenkopf, solange beide ins Fenster passen (D8). */}
          <div
            ref={filterWurzelRef}
            id="etb-filterleiste"
            hidden={!filterleisteSichtbar}
            data-lfh={kleben.klebt ? 'etb-kopf-klebt' : undefined}
            style={{
              // Der Abstand der Leiste nach unten gehört zur Fläche, klebend wie rollend: sonst
              // rollte die Zeitachse durch einen Spalt, und die gemessene Höhe spränge mit dem
              // Kleben, das an ihr hängt (Review S1, `etb/etbKopfKleben.ts`). Nicht bei `hidden`: ein
              // `display` am Element hebt das Attribut auf.
              display: filterleisteSichtbar ? 'flow-root' : undefined,
              ...(kleben.klebt
                ? {
                    position: 'sticky',
                    top: ETB_FILTERLEISTE_OBEN, // --lfh-rahmen-oben, zählt den Seitenkopf mit, `etbKopfKleben.ts`
                    zIndex: FILTERLEISTE_EBENE,
                    background: rollen.grund,
                  }
                : {}),
            }}
          >
            {isHandy ? (
              <FilterBereich
                name="Einsatztagebuch filtern"
                suche={
                  <EtbVolltext key={filterMarke} startWerte={filter} onChange={leisteGeaendert} />
                }
                gesetzt={[]}
                zahl={countEinschraenkungen(gesetzt) - (filter.q ? 1 : 0)}
                isOffen={filterOffen}
                onOffenWechsel={setFilterOffen}
                knopfRef={filterKnopfRef}
                style={{ gap: token.marginXS, marginBottom: token.marginXS }}
              >
                {typleiste}
                {zeitraumUndEinheit}
                {systemKnopf}
              </FilterBereich>
            ) : (
              filterleisteSichtbar && (
                <EtbFilterleiste
                  key={filterMarke}
                  startWerte={filter}
                  onChange={leisteGeaendert}
                  vorn={
                    !istSchmal ? (
                      <>
                        {typleiste}
                        {systemKnopf}
                      </>
                    ) : undefined
                  }
                  mitte={
                    <>
                      {zeitraumUndEinheit}
                      {istSchmal && systemKnopf}
                    </>
                  }
                />
              )
            )}
          </div>

          {/* Die Meldung steht über der Zeitachse, statt sie auszutauschen: geladene Einträge
              bleiben lesbar, wenn nur das Nachladen scheitert. */}
          {/* Ohne Netz angehalten und ohne Stand ebenso (LLH-2376): sonst stünde „Noch keine
              Einträge“ für ein Tagebuch, das nie geladen wurde. */}
          {etbNichtGeladen && (
            <div style={{ marginBottom: token.marginSM }}>
              <SeitenFehler
                text="ETB-Einträge konnten nicht geladen werden"
                ursache={etbQuery.error}
                onWiederholen={() => void etbQuery.refetch()}
              />
            </div>
          )}

          <div
            ref={zeitachseKopfRef}
            data-lfh="etb-zeitachse-rahmen"
            style={{ border: `1px solid ${rollen.linie}`, background: rollen.grund }}
          >
            {/* „neu seit der letzten Sichtung" — als Linie in der Achse, wenn die Marke im
                Fenster steht, sonst hier als Banner im Fluss; das Sammelbanner des
                Live-Zuflusses liegt dagegen auf der Zeitachse. */}
            {!markeInAchse && (
              <EtbLesemarkeBanner
                einsatzId={einsatzId}
                ohneSystem={!!filter.ohne_system}
                onZurMarke={zurErstenUngelesenen}
              />
            )}
            {/* Funkprotokoll (LLH-1149): ältere Einträge stehen oben, also auch der Weg zu ihnen.
                Die Lesestelle hält `useFunkprotokollLauf` beim Einfügen darüber. */}
            {etbQuery.hasNextPage && (
              <div
                style={{
                  textAlign: 'center',
                  padding: token.paddingXS,
                  borderBlockEnd: `1px solid ${rollen.linie}`,
                }}
              >
                <Button
                  onClick={() => etbQuery.fetchNextPage()}
                  loading={etbQuery.isFetchingNextPage}
                >
                  Ältere laden
                </Button>
              </div>
            )}
            <EtbZeitachse
              // Neue Ordnung, neue Lage der Einträge: offene Bündel (Schlüssel = ältester Eintrag)
              // gälten nicht mehr (LLH-2289).
              key={ordnung}
              zeilen={chronologie}
              einsatzId={einsatzId}
              highlightId={highlightId}
              fundstellen={filter.q}
              // Unter „System“ sucht jemand genau diese Einträge: dort kein Bündel (LLH-1106).
              buendeln={filter.typ !== 'system'}
              kopfKlebt={kleben.klebt}
              sprungMarke={hervorhebung?.marke}
              eigeneClientIds={eigeneClientIds}
              eigeneBenutzerId={benutzer?.id}
              amEnde={amEnde}
              onZumEnde={zumEnde}
              onGezeigt={setGezeigt}
              fensterSchluessel={JSON.stringify(filter)}
              lesemarke={lesemarkeLinie}
              ordnung={ordnung}
              ungelesen={ungelesen}
              lesestand={lesestand}
              ladend={etbQuery.isLoading}
              fehler={etbNichtGeladen}
              leerText={leerInhalt}
              dokumente={dokumenteZuEintrag}
              onBerichtigen={darfErfassen ? (e) => setBerichtigungZu(e) : undefined}
              berichtigenGesperrt={entwurfSendet ? 'erst nach dem Senden' : undefined}
              berichtigenNurEigene={nurErfassen(einsatz, 'etb')}
              onWiedervorlage={darfSchreiben ? oeffneWiedervorlage : undefined}
              onAuftragErteilen={darfSchreiben ? (e) => setAuftragZu(e) : undefined}
              auftragGesperrt={auftragGesperrt}
              onErneutSenden={(p) => void abgelehntErneutSenden(p)}
              onNurProtokollieren={(p) =>
                void abgelehntErneutSenden(p, { nurProtokollieren: true })
              }
              zeilenFehler={(s) => erneutFehler.grund(`${einsatzId}:${s}`)}
              onVerwerfen={(p) => {
                if (p.id != null) void abgelehntVerwerfen(p.id);
              }}
            />

            {/* Das Fenster steht nicht am neuesten Eintrag (LFH-947): der Rückweg ans Ende,
                lückenlos über den Cursor. Keine Zahl — die zählt der Server im Kopf. */}
            {etbQuery.hasPreviousPage && (
              <div
                style={{
                  textAlign: 'center',
                  padding: token.paddingXS,
                  borderBlockStart: `1px solid ${rollen.linie}`,
                }}
              >
                <Button
                  onClick={() => etbQuery.fetchPreviousPage()}
                  loading={etbQuery.isFetchingPreviousPage}
                >
                  Neuere laden
                </Button>
              </div>
            )}
          </div>

          {/* Gepufferte Einträge stehen als Zeilen ganz unten; die Zusammenfassung direkt
              darunter, über der Erfassung, wo der Blick nach dem Erfassen ist (LLH-1149).
              Abgelehnt zuletzt, wie in der Zeitachse: es verlangt eine Handlung. */}
          {ausstehend.length > 0 && (
            <Alert
              type="info"
              showIcon
              style={{ marginTop: token.marginSM }}
              title={`${ausstehend.length === 1 ? '1 Eintrag' : `${ausstehend.length} Einträge`} offline vorgemerkt`}
              description={
                <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
                  {ausstehend.map((a) => (
                    <li key={a.id}>{a.eintrag.inhalt}</li>
                  ))}
                </ul>
              }
            />
          )}
          {abgelehnt.length > 0 && (
            <Alert
              type="error"
              showIcon
              style={{ marginTop: token.marginSM }}
              title={`${abgelehnt.length === 1 ? '1 gepufferter Eintrag' : `${abgelehnt.length} gepufferte Einträge`} abgelehnt und NICHT gespeichert`}
              description={
                <ul style={{ margin: 0, paddingLeft: '1.2em' }}>
                  {abgelehnt.map((a) => (
                    <li key={a.id}>
                      {a.eintrag.inhalt} — {a.grund}
                      {a.id != null && (
                        <Button type="link" onClick={() => void abgelehntVerwerfen(a.id!)}>
                          verwerfen
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              }
            />
          )}
        </div>
      </div>

      {darfSchreiben && (
        <WiedervorlageModal
          einsatzId={einsatzId}
          eintrag={wiedervorlageZu?.eintrag ?? null}
          naechsteLagebesprechungAt={wiedervorlageZu?.termin}
          onClose={() => setWiedervorlageZu(null)}
        />
      )}
      {darfSchreiben && (
        <AuftragAusEtbModal
          einsatzId={einsatzId}
          eintrag={auftragZu}
          abschnitte={(abschnitte ?? []).map((a) => ({ id: a.id, name: a.name }))}
          einheiten={(einheiten ?? []).map((e) => ({ id: e.id, name: e.name }))}
          senden={auftragSpeicherung.isPending}
          speicherung={auftragSpeicherung}
          onAbbrechen={() => setAuftragZu(null)}
          // mutateAsync: die Erfassungshülle darf die Felder nur leeren, wenn der Auftrag
          // angekommen ist (Bauform wie Meldung→Auftrag und Chat→Auftrag).
          onAnlegen={(daten) =>
            auftragZu
              ? auftragMutation.mutateAsync({ einsatzId, eintragId: auftragZu.id, daten })
              : Promise.reject(new Error('Kein Quell-Eintrag'))
          }
        />
      )}
    </EinsatzSeite>
  );
}
