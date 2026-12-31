import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { createPath, useLocation, useParams, useSearchParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { staerkeText } from '../../anzeige/staerke';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { isStandVeraltet, zustandNachFreigabe, type AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { ladeEinsatz } from '../../api/einsaetze';
import { listePersonalPerioden } from '../../api/kraefteZeitachse';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { EinsatzAnzeige } from '../../api/types';
import { gemeinsamerDatenstand } from '../../components/Datenstand';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useDrucken } from '../../components/druck/useDrucken';
import { einsatzRechteGrund, modulSperre } from '../../components/nurAnsicht';
import { freigabeVon, KEINE_BERECHTIGUNG, type ModulKey } from '../../einsatz/modulRegistry';
import { darfErfassungBeantragen, darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useModulFreigabenStand, useSprungSperre } from '../../einsatz/useSprungSperre';
import FahrzeugeDisponierenModal from '../../kraefte/FahrzeugeDisponierenModal';
import PersonalDisponierenModal from '../../kraefte/PersonalDisponierenModal';
import { abschnittDerEinheit } from '../../kraefte/kraeftebaumKern';
import { verdichte } from '../../kraefte/kraeftebild';
import { toTafelAdresse } from '../../kraefte/kraefteWeiche';
import { OHNE_EINHEIT_SCHLUESSEL, einheitZeilen } from '../../kraefte/meldebildRaster';
import { aktiveTreffer, type FrageTreffer } from '../../kraefte/tafel/fragen';
import { baueTafel, ohneBelegt } from '../../kraefte/tafel/tafelKern';
import { tafelZiel } from '../../kraefte/tafel/tafelZiel';
import { TafelZiehen } from '../../kraefte/tafel/TafelZiehen';
import { namenAus } from '../../kraefte/tafel/umgliedernKern';
import { frageZiel, useFrageAdresse } from '../../kraefte/tafel/useFrageAdresse';
import { useKraefteLage, type KraefteFreigaben } from '../../kraefte/tafel/useKraefteLage';
import { useBeendete } from '../../kraefte/useBeendete';
import { useLageberichtUebernahme } from '../../kraefte/useLageberichtUebernahme';
import { seitEintreffenJeEinheit } from '../../meldungen/rueckmeldung';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import { kraefteuebersichtPfad, parseRouteId } from '../../routing/deeplinks';
import { usePlatzAdresse } from '../../routing/platzAdresse';
import { Seite, Taste, Zustandszeile } from '../bausteine';
import type { SeitenAngaben } from '../rahmen/SeiteContext';
import { Beendete } from './Beendete';
import { EinheitAkte } from './EinheitAkte';
import { EinheitBilden } from './EinheitBilden';
import { passtNichtEingeteilt, type BlockLage } from './EinheitBlock';
import { EintreffenAkte } from './EintreffenAkte';
import { KraefteDruck } from './KraefteDruck';
import { KraefteFragen } from './KraefteFragen';
import { KRAEFTE_SEITE, KraefteGerippe } from './KraefteGerippe';
import {
  offenJeSpalte,
  OHNE_KEY,
  passendeSpalten,
  spalteVonAbschnitt,
  spalteVonEinheit,
  vorgabeOffen,
} from './klappen';
import { KraefteStart } from './KraefteStart';
import { KraefteTafel, type GezeigteTafel } from './KraefteTafel';
import { KraefteZuerst } from './KraefteZuerst';
import { buildKurznamen, imEinsatzUndVorOrt, rueckmeldungText } from './kraefteText';
import { RueckmeldungAkte } from './RueckmeldungAkte';
import { useSchritte } from './SchritteContext';
import { einheitZeileId } from './sprungziele';
import { useAnsichten } from './useAnsichten';
import { useEinheitHandlungen } from './useEinheitHandlungen';
import {
  buildFragen,
  buildFrageStaende,
  FRAGE_TEXT,
  zeigtText,
  type MittelStand,
} from './tafelFragen';
import { useGehalteneTafel } from './useGehalteneTafel';
import { einheitWeg } from './useRueckwege';
import { useKlappen } from './useKlappen';
import { useNeueEinheit } from './useNeueEinheit';
import { useSprung } from './useSprung';
import { useTafelSteht } from './useTafelSteht';
import { showBlock, type TafelSuche } from './useTafelSuche';
import { useVerschieben } from './useVerschieben';
import { SPRUNG_ANGABEN } from './useAkteSprung';
import { buildZiele, type VerschiebeSchritt } from './verschiebeZiele';
import { zuerstZeilen } from './zuerstZeilen';
import { buildZielAngaben } from './zielAngaben';
import './Schritte.css';
import './KraefteSeite.css';
import { useAlarmRueckmeldungen } from '../../einsatzvorschlag/DiveraZahlen';

/**
 * Die Kräftetafel: wer wo steht, mit welchem Auftrag, und was fällig ist. Sie steht auch an der
 * Adresse einer Einheit (`/einheiten/6`), dann mit deren Akte.
 *
 * Personen und Verlauf sind noch die alten (`kraefte/kraefteWeiche.ts`), ebenso die Fenster zum
 * Disponieren. Rückmeldung, Eintreffen und „Einheit bilden“ sind Formulare im Seitenplatz.
 */
export default function KraefteSeite() {
  const einsatzId = Number(useParams().id);
  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  return einsatz ? <KraefteSeiteMitEinsatz einsatz={einsatz} /> : <KraefteGerippe />;
}

/** Was die Adresse über den Filter hinaus trägt: die offene Akte und einmalige Sprünge. */
const OHNE_FILTER = [
  'einheit',
  'rueckmeldung',
  'eintreffen',
  'bilden',
  'erwartet',
  'filter_abschnitt',
  'ansicht',
  ...SPRUNG_ANGABEN,
];

function useTafelAdresse(einsatzId: number) {
  const { search } = useLocation();
  const suche = new URLSearchParams(search);
  for (const name of OHNE_FILTER) suche.delete(name);
  const pathname = kraefteuebersichtPfad(einsatzId);
  const platz = usePlatzAdresse(createPath({ pathname, search: `${suche}` }));
  return { ...platz, openAkte: (pfad: string) => platz.openAkte(toTafelAdresse(pfad)) };
}

type Fenster = 'personal' | 'fahrzeuge';

/** `?bilden=neu`, `vorlage` oder `unter-6`: unter welcher Einheit, und ob die Vorlagen offen stehen. */
function parseBilden(wert: string | null) {
  if (wert === null) return null;
  const unter = parseRouteId(/^unter-(.+)$/.exec(wert)?.[1]) ?? null;
  return { unter, isVorlageOffen: wert === 'vorlage' };
}

const ZUSTAND = {
  fehler: 'nichtGeladen',
  gesperrt: 'keineFreigabe',
  laden: 'laedt',
  daten: 'geladen',
} as const;

function KraefteSeiteMitEinsatz({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const { id: einsatzId } = einsatz;
  const { konventionen } = useAnzeigeKonventionen();
  const sprungGesperrt = useSprungSperre(einsatzId);
  const { freigaben, gescheitert, wiederholen } = useModulFreigabenStand(einsatzId);
  // Divera-Alarme mit Rückmeldungen (LLH-2739) stehen im Block „Erwartet“ mit.
  const alarme = useAlarmRueckmeldungen(einsatzId);
  const freiVon = (modul: ModulKey) => freigabeVon(modul, freigaben);
  const frei: KraefteFreigaben = {
    einheiten: freiVon('einheiten'),
    personal: freiVon('personal'),
    fahrzeuge: freiVon('fahrzeuge'),
    material: freiVon('material'),
    abschnitte: freiVon('einsatzabschnitte'),
    auftraege: freiVon('auftraege'),
    meldungen: freiVon('meldungen'),
    nachforderungen: freiVon('nachforderungen'),
  };
  const lage = useKraefteLage(einsatzId, frei, gescheitert, useUhr(), konventionen);
  const { raster, roh, jetztMs, fragen, erwartetZeilen, einheitenZustand } = lage;
  const beendete = useBeendete(einsatzId, frei);
  const perioden = useQuery({
    queryKey: einsatzKeys.kraefteZeitachsePersonal(einsatzId),
    queryFn: () => listePersonalPerioden(einsatzId),
    enabled: frei.personal === true,
  });
  const zeit = useMemo(() => (utc: string) => zeitKurz(utc, konventionen), [konventionen]);

  const [suche] = useSearchParams();
  const { einheitId } = useParams();
  const idAus = (name: string) => parseRouteId(suche.get(name) ?? undefined) ?? null;
  // Eine Akte zur Zeit, das Formular vor der Einheit.
  const rueckmeldungVon = idAus('rueckmeldung');
  const eintreffenVon = rueckmeldungVon === null ? idAus('eintreffen') : null;
  const bilden =
    rueckmeldungVon === null && eintreffenVon === null ? parseBilden(suche.get('bilden')) : null;
  const isFormular = rueckmeldungVon !== null || eintreffenVon !== null || bilden !== null;
  const gewaehlt = isFormular ? null : (parseRouteId(einheitId) ?? idAus('einheit'));
  /** Zu welchem Block die Akte gehört. */
  const markiert = rueckmeldungVon ?? gewaehlt;
  const adresse = useTafelAdresse(einsatzId);
  const einheitAdresse = useCallback(
    (id: number) => `${kraefteuebersichtPfad(einsatzId)}?einheit=${id}`,
    [einsatzId],
  );
  const [frage, setFrage] = useFrageAdresse({ ohneAuftrag: true });
  const { personen: personenAnsicht, verlauf } = useAnsichten(frageZiel(frage));
  const [fenster, setFenster] = useState<Fenster | null>(null);
  const closeFenster = () => setFenster(null);
  const { wege, ausgaben, bildungen } = useSchritte();

  const mittel: MittelStand = {
    Fahrzeuge: lage.fahrzeugeZustand,
    Personal: lage.personalZustand,
    Material: lage.materialZustand,
  };
  /** Woraus Offenes und die Fragen kommen. */
  const isOffenesLadend = [
    lage.erwartetZustand,
    lage.rueckmeldungZustand,
    lage.dienstZustand,
    ...Object.values(mittel),
  ].includes('laden');
  /** Dazu, woraus entsteht, was am Handy offen steht. */
  const isVollstaendig =
    !isOffenesLadend && lage.abschnitteZustand !== 'laden' && lage.auftraegeZustand !== 'laden';
  // Ohne die Abschnitte stünde jede Einheit kurz unter „ohne Abschnitt“, und Offenes und Erwartete
  // schöben alles unter sich weg. Ohne Netz lädt nichts, dann steht die Tafel sofort da.
  const { steht, isSpaet, isFertig } = useTafelSteht(einheitenZustand !== 'laden', isVollstaendig);
  const isLadend = !steht;
  const abschnittJe = useMemo(() => abschnittDerEinheit(roh.einheiten), [roh.einheiten]);
  const tafel = useMemo(
    () => baueTafel(raster, roh.abschnitte, (eid) => abschnittJe.get(eid)?.id ?? null),
    [raster, roh.abschnitte, abschnittJe],
  );

  const schreibGrund = (modul: ModulKey) =>
    sprungGesperrt(modul)
      ? KEINE_BERECHTIGUNG
      : darfImEinsatzSchreiben(einsatz, modul)
        ? undefined
        : einsatzRechteGrund(einsatz, modul);
  const isOffline = useOhneVerbindung();
  const bildenGrund = schreibGrund('einheiten');
  const ohneNetz = isOffline ? OHNE_VERBINDUNG_NICHT_AENDERBAR : undefined;

  /** Für diese Einheit sucht jemand ein Ziel. Es endet mit ihrer Akte. */
  const [zielwahlVon, setZielwahlVon] = useState<number | null>(null);
  if (zielwahlVon !== null && (zielwahlVon !== gewaehlt || ohneNetz || bildenGrund))
    setZielwahlVon(null);
  /** Diese Einheit hängt am Zeiger. */
  const [gezogen, setGezogen] = useState<number | null>(null);
  const gehalten = useGehalteneTafel(
    tafel,
    erwartetZeilen,
    roh.einheiten,
    isFormular || zielwahlVon !== null || gezogen !== null,
  );
  const namen = useMemo(
    () => namenAus(roh.einheiten, roh.fahrzeuge, roh.abschnitte),
    [roh.einheiten, roh.fahrzeuge, roh.abschnitte],
  );
  const verschieben = useVerschieben({
    einsatzId,
    namen,
    zeit,
    wege,
    gewaehlt,
    ziel: einheitAdresse,
  });
  const rechteVon = useEinheitHandlungen({
    einsatz,
    lage,
    frei,
    freiVon,
    schreibGrund,
    ohneNetz,
    wege,
    namen,
    verschieben,
    adresse: einheitAdresse,
    onZielwahl: setZielwahlVon,
    wartend: { anzahl: gehalten.wartend, onUebernehmen: gehalten.uebernehmen },
    onUntereinheit: (id) => adresse.open(`?bilden=unter-${id}`),
  });
  const { isBelegt } = wege;
  // Was jemand selbst verschoben hat, steht sofort dort, auch wenn der Zeiger noch auf der Tafel ruht.
  const { uebernehmen } = gehalten;
  const { version } = verschieben;
  useEffect(() => {
    if (version > 0) uebernehmen();
  }, [version, uebernehmen]);
  const zielRiegel = useBestaetigungsRiegel();
  const hasAbschnitte = lage.abschnitteZustand === 'daten';
  const zieleVon = (einheitId: number | null) => {
    const e = gehalten.einheiten.find((x) => x.id === einheitId);
    return e ? buildZiele(e, gehalten.einheiten, hasAbschnitte ? roh.abschnitte : null) : null;
  };
  // Ein Rückweg geht erst, wenn sein Ergebnis weder jetzt gilt noch dasteht. Die Akte zeigt den Stand
  // von jetzt, die Tafel den gehaltenen.
  const akteVon = zielwahlVon === null ? gewaehlt : null;
  const { check } = wege;
  const geladenAt = useServerStand([
    einsatzKeys.einheiten(einsatzId),
    einsatzKeys.personal(einsatzId),
    einsatzKeys.fahrzeuge(einsatzId),
    einsatzKeys.material(einsatzId),
  ]);
  useEffect(() => {
    if (einheitenZustand !== 'daten') return;
    const jetzt = new Map(roh.einheiten.map((e) => [e.id, e]));
    const aufTafel = new Map(gehalten.einheiten.map((e) => [e.id, e]));
    const fahrzeuge = new Map(roh.fahrzeuge.map((f) => [f.id, f]));
    const fahrzeug = lage.fahrzeugeZustand === 'daten' ? (id: number) => fahrzeuge.get(id) : null;
    const personal = lage.personalZustand === 'daten' ? roh.personal : null;
    const posten = new Map(roh.material.map((m) => [m.id, m]));
    const material =
      frei.material && lage.materialZustand === 'daten' ? (id: number) => posten.get(id) : null;
    const fuehrer = (id: number) => jetzt.get(id)?.fuehrer_id ?? null;
    const rest = { geladenAt, fuehrer, fahrzeug, personal, material };
    check(
      { einheit: (id) => jetzt.get(id), ...rest },
      { einheit: (id) => (id === akteVon ? jetzt : aufTafel).get(id), ...rest },
    );
  }, [
    check,
    geladenAt,
    einheitenZustand,
    roh.einheiten,
    gehalten.einheiten,
    roh.fahrzeuge,
    lage.fahrzeugeZustand,
    roh.personal,
    lage.personalZustand,
    roh.material,
    lage.materialZustand,
    frei.material,
    akteVon,
  ]);
  const zielwahlZiele = zieleVon(zielwahlVon);
  const zugZiele = zieleVon(gezogen)?.abschnitte ?? null;
  const setZiel = (schritt: VerschiebeSchritt) => {
    setZielwahlVon(null);
    void verschieben.move(schritt);
  };
  /** Der zweite Klick eines Doppelklicks öffnete sonst, was eben noch Ziel war. */
  const tapZiel = (schritt: VerschiebeSchritt) => {
    zielRiegel.angefragt();
    setZiel(schritt);
  };
  const ziehbar = useMemo(
    () =>
      new Map(
        bildenGrund || ohneNetz || !hasAbschnitte
          ? []
          : roh.einheiten
              // Je Einheit läuft ein Schritt: Ein zweiter Zug fiele wortlos ins Leere.
              .filter((e) => !isBelegt(einheitWeg(e.id)))
              .map((e) => [e.id, e.abschnitt_id ?? null]),
      ),
    [bildenGrund, ohneNetz, hasAbschnitte, roh.einheiten, isBelegt],
  );
  const handleEscape = (e: KeyboardEvent) => {
    if (zielwahlVon === null || e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    setZielwahlVon(null);
  };
  const isOhneEinheit =
    einheitenZustand === 'daten' && roh.einheiten.length === 0 && !tafel.ohne.nichtEingeteilt;
  // Eine Frage, deren Daten fehlen, dämpft nichts: Sonst sähe es aus, als träfe sie niemanden.
  const nichtEingeteilt = tafel.ohne.nichtEingeteilt;
  const isNichtEingeteilt = (t: FrageTreffer) =>
    nichtEingeteilt !== null && passtNichtEingeteilt(nichtEingeteilt, t);
  const frageStaende = buildFrageStaende(fragen, mittel, isNichtEingeteilt);
  const frageZustand = [...frage].map((f) => frageStaende[f].zustand).find((z) => z !== 'daten');
  const treffer = useMemo(
    () => (frageZustand ? null : aktiveTreffer(fragen, frage)),
    [frageZustand, fragen, frage],
  );

  const fristen = useMemo(
    () => seitEintreffenJeEinheit(lage.rueckmeldungenQuery.data),
    [lage.rueckmeldungenQuery.data],
  );
  const kurznamen = useMemo(() => buildKurznamen(raster), [raster]);
  const suchtext = useState('');
  const offen = useMemo(
    () =>
      zuerstZeilen({
        fragen,
        raster,
        rueckmeldung: lage.rueckmeldungJeZeile,
        fristen,
        hinweise: lage.hinweiseJeKey,
        kurznamen,
        erwartet: erwartetZeilen,
        zeit,
      }),
    [
      fragen,
      raster,
      lage.rueckmeldungJeZeile,
      fristen,
      lage.hinweiseJeKey,
      kurznamen,
      erwartetZeilen,
      zeit,
    ],
  );
  const { tafel: gezeigt, erwartet: gezeigtErwartet } = gehalten;
  /** Der Block im Seitenplatz sagt es dort selbst. */
  const vorbehaltVon = (id: number) =>
    id === gewaehlt ? undefined : wege.vorbehalt(einheitWeg(id));
  const offenJe = offenJeSpalte(gezeigt, offen, (id) => vorbehaltVon(id) !== undefined);
  const klappen = useKlappen({
    vorgabe:
      steht && einheitenZustand === 'daten'
        ? vorgabeOffen(gezeigt, gezeigtErwartet.length, offenJe)
        : null,
    isVollstaendig: isVollstaendig && gehalten.wartend === 0,
    hasAkte: isFormular || gewaehlt !== null,
    frage:
      frage.size === 0
        ? null
        : treffer
          ? {
              key: [...frage].sort().join(),
              passend: passendeSpalten(
                gezeigt,
                treffer,
                gezeigt.ohne.nichtEingeteilt !== null &&
                  passtNichtEingeteilt(gezeigt.ohne.nichtEingeteilt, treffer),
              ),
            }
          : 'unbekannt',
    gewaehlt: markiert === null ? null : spalteVonEinheit(gezeigt, markiert),
  });
  const { offen: offeneKlappen, isGesetzt: hatKlappen, open: openKlappe } = klappen;
  const openZiel = useCallback(
    (abschnittId: number | null) => {
      const key = abschnittId === null ? OHNE_KEY : spalteVonAbschnitt(gezeigt, abschnittId);
      if (!hatKlappen || key === null || offeneKlappen.has(key)) return true;
      openKlappe(key);
      return false;
    },
    [gezeigt, hatKlappen, offeneKlappen, openKlappe],
  );
  const showNeue = useNeueEinheit({
    einheiten: roh.einheiten,
    tafel: gezeigt,
    offen: isFormular ? 'formular' : gewaehlt,
    wurzel: gehalten.wurzel,
    uebernehmen,
    openKlappe,
  });
  // Das Ziel eines Sprungs ist ein Abschnitt oder das Erwartete.
  useSprung(
    steht && lage.abschnitteZustand !== 'laden',
    lage.erwartetZustand !== 'laden',
    openZiel,
  );
  const showNichtEingeteilt = () => {
    flushSync(() => openKlappe(OHNE_KEY));
    showBlock(OHNE_EINHEIT_SCHLUESSEL);
  };
  const blockLage: Omit<BlockLage, 'gefunden'> = {
    zeit,
    auftraege: lage.auftraegeZustand,
    fahrzeuge: lage.fahrzeugeZustand,
    rueckmeldungen: lage.rueckmeldungZustand,
    isStaerkeBekannt: lage.personalBekannt,
    rueckmeldung: lage.rueckmeldungJeZeile,
    hinweise: lage.hinweiseJeKey,
    kurznamen,
    fristen,
    treffer,
    gewaehlt: markiert,
    onOpen: (id) => {
      if (!zielRiegel.gesperrt()) adresse.open(`?einheit=${id}`);
    },
    vorbehalt: vorbehaltVon,
    onVorbehaltZu: (id) => wege.closeVorbehalt(einheitWeg(id)),
    zielwahl: zielwahlZiele && {
      ziele: zielwahlZiele,
      angaben: buildZielAngaben(gehalten.tafel, lage.personalBekannt),
      laeuft: zielwahlVon !== null && isBelegt(einheitWeg(zielwahlVon)),
      onZiel: tapZiel,
    },
    ziehbar,
  };

  const gesamt = useMemo(() => verdichte(roh.personal, roh.fahrzeuge, roh.material).staerke, [roh]);
  const periodenZustand = zustandNachFreigabe(perioden, frei.personal, gescheitert);
  const personen = imEinsatzUndVorOrt(
    lage.personalBekannt ? roh.personal : undefined,
    perioden.data,
    jetztMs,
    periodenZustand,
  );
  const standMs = gemeinsamerDatenstand(
    lage.einheitenQuery.dataUpdatedAt,
    lage.personalQuery.dataUpdatedAt,
    lage.fahrzeugeQuery.dataUpdatedAt,
    lage.materialQuery.dataUpdatedAt,
    lage.abschnitteQuery.dataUpdatedAt,
  );

  const uebernahme = useLageberichtUebernahme(einsatzId, roh, beendete);
  const { drucken, zustand: druck, wiederholen: ladeOrganisation } = useDrucken();
  const alleListen = [
    einheitenZustand,
    lage.personalZustand,
    lage.fahrzeugeZustand,
    lage.materialZustand,
    lage.abschnitteZustand,
  ];
  const berichtGrund =
    schreibGrund('lageberichte') ??
    ohneNetz ??
    modulSperre(
      [
        frei.einheiten === false && 'Einheiten',
        frei.personal === false && 'Personal',
        frei.fahrzeuge === false && 'Fahrzeuge',
        frei.material === false && 'Material',
        frei.abschnitte === false && 'Einsatzabschnitte',
      ].filter((name) => name !== false),
    ) ??
    (alleListen.includes('fehler')
      ? 'Nicht alle Listen geladen'
      : alleListen.includes('laden')
        ? 'Listen laden noch'
        : uebernahme.isPending
          ? 'Wird übernommen'
          : undefined);

  const offene =
    markiert === null ? undefined : einheitZeilen(raster).find((z) => z.einheitId === markiert);
  const rueckmeldungGrund = sprungGesperrt('meldungen')
    ? KEINE_BERECHTIGUNG
    : darfErfassungBeantragen(einsatz, 'meldungen')
      ? undefined
      : einsatzRechteGrund(einsatz, 'meldungen', 'record');
  // Hängt nicht an der Liste der Rückmeldungen: Das Formular braucht sie nicht, und die Taste spränge
  // sonst nach oder fehlte ohne Netz ganz.
  const isRueckmeldungOffen =
    gewaehlt !== null && zielwahlVon === null && offene !== undefined && !rueckmeldungGrund;

  const hasAkteHaupttaste =
    isRueckmeldungOffen ||
    (zielwahlVon === null && offene?.isNichtUebernommen === true && !bildenGrund);

  const angaben: SeitenAngaben = {
    ...KRAEFTE_SEITE,
    haupt: {
      text: 'Einheit bilden',
      onClick: () => adresse.open('?bilden=neu'),
      gesperrt: bildenGrund ?? ohneNetz,
      ruhig: isFormular || hasAkteHaupttaste,
    },
    mehr: [
      {
        text: 'Personal holen',
        onWahl: () => setFenster('personal'),
        gesperrt: schreibGrund('personal') ?? ohneNetz,
      },
      {
        text: 'Drucken oder als PDF',
        onWahl: () => drucken(),
        gesperrt: druck === 'fehler' ? 'Organisation nicht geladen' : undefined,
      },
      ...(druck === 'fehler'
        ? [{ text: 'Organisation erneut laden', onWahl: ladeOrganisation }]
        : []),
      {
        text: 'In Lagebericht übernehmen',
        onWahl: () => uebernahme.mutate(),
        gesperrt: berichtGrund,
      },
      {
        ...personenAnsicht,
        gesperrt: modulSperre(frei.personal === false ? ['Personal'] : []) ?? undefined,
      },
      verlauf,
    ],
  };

  const zustandsreihe = useRef<HTMLDivElement>(null);
  /** Was „Noch einmal laden“ angestoßen hat. Seine Zeilen bleiben stehen, damit die Tafel nicht rückt. */
  const [nachgeladen, setNachgeladen] = useState<string[]>([]);
  const ladeNeu = () => {
    const reihe = zustandsreihe.current;
    if (reihe) reihe.style.minHeight = `${reihe.getBoundingClientRect().height}px`;
    setNachgeladen(hatTafel ? fehlend.map(([text]) => text) : []);
    if (gescheitert) wiederholen();
    // Nur, was frei ist: `refetch` fragt auch eine abgeschaltete Liste ab.
    if (frei.einheiten) void lage.einheitenQuery.refetch();
    if (frei.personal) void lage.personalQuery.refetch();
    if (frei.personal) void perioden.refetch();
    if (frei.fahrzeuge) void lage.fahrzeugeQuery.refetch();
    if (frei.material) void lage.materialQuery.refetch();
    if (frei.abschnitte) void lage.abschnitteQuery.refetch();
    if (frei.auftraege) void lage.auftraegeQuery.refetch();
    if (frei.meldungen) void lage.rueckmeldungenQuery.refetch();
    if (frei.nachforderungen) void lage.nachforderungenQuery.refetch();
  };
  const hatTafel = steht && einheitenZustand === 'daten';
  const listen = [
    ['Einheiten', einheitenZustand],
    ['Personal', lage.personalZustand],
    ['Fahrzeuge', lage.fahrzeugeZustand],
    ['Material', lage.materialZustand],
    ['Einsatzabschnitte', lage.abschnitteZustand],
    ['Aufträge', lage.auftraegeZustand],
    ['Rückmeldungen', lage.rueckmeldungZustand],
    ['Nachforderungen', lage.erwartetZustand],
    // Ohne Freigabe nennt „Personal“ den Grund schon.
    ['Zeitachse', periodenZustand === 'gesperrt' ? 'daten' : periodenZustand],
  ] as const;
  const fehlend = listen.filter(
    ([text, z]) => z === 'fehler' || z === 'gesperrt' || (hatTafel && nachgeladen.includes(text)),
  );

  const isAufgeloesteBekannt = beendete.einheiten.data !== undefined;
  // Die Akte steht mit der Tafel zugleich da, sonst rückte sie mit jeder Liste, die noch kommt.
  const akteZustand: AbrufZustand =
    isLadend && einheitenZustand === 'daten'
      ? 'laden'
      : einheitenZustand === 'daten' && !isAufgeloesteBekannt
        ? zustandNachFreigabe(beendete.einheiten, frei.einheiten, gescheitert)
        : einheitenZustand;
  /** Worauf die Akte wartet: zuerst die Einheiten, dann, was mit der Tafel zusammen kommen soll. */
  const akteWartetAuf =
    isLadend && einheitenZustand === 'daten'
      ? listen
          .filter(([, z]) => z === 'laden')
          .map(([text]) => text)
          .join(', ') || 'Ablösung'
      : 'Einheiten';
  const openRueckmeldung = (id: number) => adresse.open(`?rueckmeldung=${id}`);
  const openEintreffen = (id: number) => adresse.open(`?eintreffen=${id}`);
  // Das Eintreffen wird ohne Netz nicht vorgemerkt, anders als die Rückmeldung.
  const eintreffenGrund = schreibGrund('nachforderungen') ?? ohneNetz;

  const eineFrage = frage.size === 1 ? [...frage][0] : null;
  const renderErgebnis = (gezeigt: GezeigteTafel) =>
    treffer && !isLadend ? (
      <span role="status">
        {zeigtText(frage, treffer, {
          ...gezeigt,
          isNichtEingeteilt: isNichtEingeteilt(treffer),
        })}
      </span>
    ) : (
      <Zustandszeile
        zustand={isLadend || !frageZustand ? 'laedt' : ZUSTAND[frageZustand]}
        text={eineFrage ? FRAGE_TEXT[eineFrage] : 'Mit Hinweisen'}
      />
    );

  const renderOben = (kopf?: ReactNode, tafelSuche?: TafelSuche) => (
    <>
      <KraefteZuerst
        einsatzId={einsatzId}
        offen={offen}
        laedt={isLadend || (isOffenesLadend && !isFertig)}
        haeltPlatz={isSpaet}
        kopf={kopf}
        abloesungFrei={freiVon('abloesung')}
        isFreigabeGescheitert={gescheitert}
        onRueckmeldung={openRueckmeldung}
        rueckmeldungGesperrt={rueckmeldungGrund}
        onEintreffen={openEintreffen}
        eintreffenGesperrt={eintreffenGrund}
        onAnsehen={(id) => (id === null ? showNichtEingeteilt() : adresse.open(`?einheit=${id}`))}
      />
      {!isOhneEinheit && (
        <KraefteFragen
          geladen={
            isLadend
              ? undefined
              : {
                  fragen: buildFragen(frageStaende, eineFrage),
                  aktiv: eineFrage,
                  onFrage: setFrage,
                  // Ohne Tafel ist nichts zu finden, und „kein Treffer“ wäre falsch.
                  suche: tafelSuche ?? { text: suchtext[0], onText: suchtext[1], ergebnis: '' },
                }
          }
        />
      )}
    </>
  );

  const inhalt = (
    <div className="ll-kraefte" onKeyDown={handleEscape}>
      {uebernahme.error && (
        <div className="ll-kraefte-zeile" role="alert">
          <span>Nicht in den Lagebericht übernommen: {fehlerText(uebernahme.error)}</span>
          <Taste onClick={() => uebernahme.mutate()}>Noch einmal</Taste>
        </div>
      )}
      {isStandVeraltet(lage.einheitenQuery) && (
        <Zustandszeile
          zustand="alt"
          text={`Stand ${zeitKurz(datenstandAufServeruhr(standMs), konventionen)}`}
        />
      )}
      {fehlend.length > 0 && (
        <div ref={zustandsreihe} className="ll-kraefte-zeile">
          {fehlend.map(([text, zustand]) => (
            <Zustandszeile key={text} zustand={ZUSTAND[zustand]} text={text} />
          ))}
          {fehlend.some(([, z]) => z === 'fehler' || z === 'laden') && (
            <Taste laeuft={!fehlend.some(([, z]) => z === 'fehler')} onClick={ladeNeu}>
              Noch einmal laden
            </Taste>
          )}
        </div>
      )}
      {einheitenZustand !== 'daten' && einheitenZustand !== 'laden' ? (
        renderOben()
      ) : (
        <TafelZiehen
          // Was sich ziehen lässt, sagt `ziehbar`.
          aktiv
          fahrzeugZiele={false}
          onLaeuft={(laeuft, daten) =>
            setGezogen(laeuft && daten?.art === 'karte' ? daten.eid : null)
          }
          onZug={(zug, ziel) => {
            if (zug.art !== 'karte' || ziel.art !== 'abschnitt') return;
            const hier = zieleVon(zug.eid)?.abschnitte.get(ziel.abschnittId);
            if (hier && !hier.grund && !hier.tafelGrund) setZiel(hier.schritt);
          }}
          marke={(name) => <span className="ll-zugmarke">{name}</span>}
        >
          <KraefteTafel
            oben={renderOben}
            gehalten={gehalten}
            abschnitte={lage.abschnitteZustand}
            isLadend={isLadend}
            isLeer={
              isOhneEinheit &&
              tafel.spalten.length === 0 &&
              !ohneBelegt(tafel.ohne, erwartetZeilen.length + alarme.length)
            }
            alarme={alarme}
            klappen={klappen}
            offenJe={offenJe}
            onEintreffen={openEintreffen}
            eintreffenGesperrt={eintreffenGrund}
            einteilenZiel={tafelZiel(einsatzId, OHNE_EINHEIT_SCHLUESSEL, null, {
              einheiten: sprungGesperrt('einheiten'),
              personal: sprungGesperrt('personal'),
              fahrzeuge: sprungGesperrt('fahrzeuge'),
              material: sprungGesperrt('material'),
            })}
            zahlen={{ ...personen, staerke: lage.personalBekannt ? staerkeText(gesamt) : '—' }}
            lage={blockLage}
            frage={
              frage.size > 0 ? { ergebnis: renderErgebnis, onAlle: () => setFrage(null) } : null
            }
            zugZiele={zugZiele}
            suchtext={suchtext}
          />
        </TafelZiehen>
      )}
      {isOhneEinheit && (
        <KraefteStart
          einsatz={einsatz}
          frei={frei}
          lage={lage}
          beendete={beendete}
          ohneNetz={ohneNetz}
          onBilden={() => adresse.open('?bilden=neu')}
          onVorlage={() => adresse.open('?bilden=vorlage')}
          onPersonal={() => setFenster('personal')}
          onFahrzeuge={() => setFenster('fahrzeuge')}
        />
      )}
      {!isLadend && <Beendete einsatzId={einsatzId} beendete={beendete} zeit={zeit} />}
    </div>
  );

  return (
    <>
      <Seite
        {...angaben}
        adresse={adresse}
        zeile={markiert === null ? undefined : einheitZeileId(markiert)}
        inhalt={inhalt}
        platz={
          rueckmeldungVon !== null ? (
            <RueckmeldungAkte
              key={`rueckmeldung-${rueckmeldungVon}`}
              einsatz={einsatz}
              zeile={offene}
              zustand={einheitenZustand}
              frist={
                offene
                  ? rueckmeldungText(
                      lage.rueckmeldungJeZeile.get(offene.key),
                      fristen.get(rueckmeldungVon)?.faellig_at,
                      lage.rueckmeldungZustand,
                      zeit,
                    ).text
                  : ''
              }
              letzte={lage.rueckmeldungenQuery.data?.einheiten.find(
                (r) => r.bezug_id === rueckmeldungVon,
              )}
              gesperrt={rueckmeldungGrund}
            />
          ) : eintreffenVon !== null ? (
            <EintreffenAkte
              key={`eintreffen-${eintreffenVon}`}
              einsatzId={einsatzId}
              nachforderung={lage.nachforderungenDaten?.find((n) => n.id === eintreffenVon)}
              zustand={lage.erwartetZustand}
              gesperrt={eintreffenGrund}
              onEingetroffen={showNeue}
            />
          ) : bilden !== null ? (
            <EinheitBilden
              key={`bilden-${bilden.unter ?? 'neu'}`}
              einsatz={einsatz}
              freigaben={freigaben}
              lage={lage}
              {...bilden}
              adresse={adresse}
              gesperrt={bildenGrund ?? ohneNetz}
              wege={wege}
              bildungen={bildungen}
              onNeuLaden={ladeNeu}
              onGebildet={showNeue}
            />
          ) : (
            gewaehlt !== null && (
              <EinheitAkte
                key={`einheit-${gewaehlt}`}
                einsatzId={einsatzId}
                einheitId={gewaehlt}
                zeile={steht ? offene : undefined}
                aufgeloest={beendete.einheiten.data?.find((e) => e.id === gewaehlt)}
                abschnitt={
                  (zielwahlVon === null
                    ? abschnittJe
                    : abschnittDerEinheit(gehalten.einheiten)
                  ).get(gewaehlt)?.name ?? null
                }
                zustand={akteZustand}
                wartetAuf={akteWartetAuf}
                adresse={einheitAdresse(gewaehlt)}
                lage={blockLage}
                kraefte={lage}
                ausgaben={ausgaben}
                {...rechteVon(gewaehlt, offene)}
                onRueckmeldung={isRueckmeldungOffen ? () => openRueckmeldung(gewaehlt) : undefined}
              />
            )
          )
        }
      />
      <KraefteDruck
        einsatz={einsatz}
        lage={lage}
        zustand={einheitenZustand}
        staerke={gesamt}
        standMs={standMs}
        zeit={zeit}
      />
      {frei.personal === true && (
        <PersonalDisponierenModal
          offen={fenster === 'personal'}
          einsatzId={einsatzId}
          einsatz={einsatz}
          onSchliessen={closeFenster}
        />
      )}
      {frei.fahrzeuge === true && (
        <FahrzeugeDisponierenModal
          offen={fenster === 'fahrzeuge'}
          einsatzId={einsatzId}
          einsatz={einsatz}
          onSchliessen={closeFenster}
        />
      )}
    </>
  );
}
