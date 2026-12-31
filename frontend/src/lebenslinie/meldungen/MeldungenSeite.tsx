import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { abrufZustand, geladeneDaten, isStandVeraltet } from '../../api/abrufZustand';
import { ladeEinsatz } from '../../api/einsaetze';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { Meldung } from '../../api/types';
import { loadUebernahmen } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { useModulFreigabenStand, useSprungSperre } from '../../einsatz/useSprungSperre';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { LEERER_FILTER } from '../../lagemeldungen/zeitachse';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import { Aufklapper, Fragenleiste, Seite, Taste, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { Ausstehend, useAusstehende } from './Ausstehend';
import { ZeileBestaetigen } from './EmpfangBestaetigen';
import { ErfassenAkte } from './ErfassenAkte';
import {
  buildFragen,
  eingrenzungText,
  filterMeldungen,
  findMeldungen,
  passtZurFrage,
  type FrageKey,
  type Gezaehlt,
} from './fragen';
import { GehalteneZeilen } from '../liste/GehalteneZeilen';
import { buildGruppen, GRUPPE_TITEL, sortGruppen, type GruppenKey } from './gruppen';
import { LageAkte } from './LageAkte';
import { LageListe } from './LageListe';
import { buildLageGruppen, filterLage, findLage, getNaechsteEinzuarbeiten } from './lageSicht';
import { AlterStand, OhneListe, ZuDenNeuesten } from '../liste/ListenStand';
import { MeldungAkte } from './MeldungAkte';
import { artVon, meldungenAngaben, SUCHE } from './MeldungenGerippe';
import { MeldungZeile } from './MeldungZeile';
import { findNaechste, getBearbeiter, getNaechsterSchritt } from './naechsterSchritt';
import { nenntNeues } from './neues';
import { getSperre, UEBER_FUNK } from './sperre';
import { useErfassen } from './useErfassen';
import { useErfasste, type Verbirgt } from './useErfasste';
import type { HalteGruppe, HalteZeile } from '../liste/useGehalteneZeilen';
import { useKuerzel, type SchrittKuerzel } from './useKuerzel';
import { useLagemeldungen, useLageSchritte } from './useLage';
import { useAuftragStand, useMeldungen, useOffeneMeldung } from './useMeldungen';
import { useMeldungenAdresse, type Sicht } from './useMeldungenAdresse';
import { useMeldungSchritte } from './useMeldungSchritte';
import { useVorschlaege, useVorschlagSchritte } from './useVorschlaege';
import { useZeilenKuerzel } from './useZeilenKuerzel';
import { VorschlaegeUnten } from './VorschlaegeUnten';
import { VorschlagAkte } from './VorschlagAkte';
import { VorschlagZeile } from './VorschlagZeile';
import { cutFlut, findVorschlaege, VORNE_MAX } from './vorschlaege';
import { eingangZiel, meldungZiel, type Ziel } from './ziel';
import '../liste/Listenseite.css';
import './MeldungenSeite.css';

/** Für die Sperre an einem Eingang: Dort gibt es keinen Empfang zu bestätigen. */
const OHNE_BESTAETIGUNG = { bestaetigung_pflicht: false, ist_bestaetigt: false };

/** Was unter einer Frage steht, die niemanden trifft. */
const LEER: Record<Exclude<FrageKey, 'lage'>, string> = {
  neu: 'Alles gelesen.',
  ohne_bearbeiter: 'Keine gelesene Meldung ohne Bearbeiter.',
  in_arbeit: 'Nichts in Arbeit.',
  erledigt: 'Noch nichts erledigt.',
};

/** Womit sich die Sicht „Lage“ weiter eingrenzen lässt. */
const EINGRENZEN = 'Zeit, Ort, Quelle';

/**
 * Der Eingang der Meldungen: was zu tun ist, zuerst. Dieselbe Seite steht an zwei Adressen; unter
 * `/lagemeldungen` ist die Frage „Lage“ gestellt.
 */
export default function MeldungenSeite({ sicht }: { sicht: Sicht }) {
  const einsatzId = Number(useParams().id);
  // Suche, Erfasstes und was als neu gilt, gehören zu einem Einsatz.
  return <Meldungen key={einsatzId} einsatzId={einsatzId} sicht={sicht} />;
}

function Meldungen({ einsatzId, sicht }: { einsatzId: number; sicht: Sicht }) {
  const { konventionen } = useAnzeigeKonventionen();
  const uhr = useUhr();
  const jetzt = useMemo(() => uhr.toDate(), [uhr]);
  const zeit = useCallback((utc: string) => zeitKurz(utc, konventionen, uhr), [konventionen, uhr]);
  const isLage = sicht === 'lage';
  const isGesperrt = useSprungSperre(einsatzId);
  const freigaben = useModulFreigabenStand(einsatzId);
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  /** Fragt die Seite dieses Modul ab? Das eigene immer, das andere erst, wenn es frei ist. */
  const isLesbar = (modul: 'meldungen' | 'lagemeldungen') =>
    (modul === 'lagemeldungen') === isLage ||
    freigaben.gescheitert ||
    (freigaben.freigaben !== undefined && !isGesperrt(modul));
  const ohneNetz = useOhneVerbindung();
  const [suchtext, setSuchtext] = useState('');

  const adresse = useMeldungenAdresse(einsatzId, sicht);
  const { frage, eingrenzung, platz, meldungId, eingangId, adresseVon } = adresse;
  const { offene, erledigte, ueberfaellige, zahlen, erledigtGesamt } = useMeldungen(
    einsatzId,
    frage,
    eingrenzung,
    isLesbar('meldungen'),
  );
  const lagemeldungen = useLagemeldungen(einsatzId, isLesbar('lagemeldungen'));
  /** Wer die Meldungen nicht lesen darf, bekommt in der Sicht „Lage“ nur, was dort steht. */
  const isNurLage = isLage && isGesperrt('meldungen');
  const offeneZustand = abrufZustand(offene.query);
  const offen = useOffeneMeldung(
    einsatzId,
    isNurLage ? null : meldungId,
    [offene.liste, erledigte.liste, ueberfaellige.liste],
    offeneZustand === 'laden',
  );
  const isNichtGefunden =
    adresse.hasMeldung &&
    (meldungId === null ||
      (isNurLage
        ? lagemeldungen.zustand === 'daten' &&
          !lagemeldungen.liste.some((l) => l.meldung_id === meldungId)
        : offen.isNichtGefunden));

  // Was die Frage trifft, dann, was der Link eingrenzt, zuletzt die Suche.
  const isErledigt = frage === 'erledigt';
  const quelle = isErledigt ? erledigte : offene;
  const zustand = isErledigt ? abrufZustand(erledigte.query) : offeneZustand;
  const erledigtZahl = geladeneDaten(zahlen)?.erledigt ?? null;
  const getroffen = isErledigt
    ? erledigte.liste
    : [...offene.liste, ...ueberfaellige.liste].filter(
        // Die erledigten darunter bringt nur der Link; keine Frage nach offenen träfe sie.
        (m) => !m.ist_offen || (frage !== 'lage' && passtZurFrage(frage, m)),
      );
  const eingegrenzt = filterMeldungen(getroffen, eingrenzung);
  const gezeigt = findMeldungen(eingegrenzt, suchtext);
  const isSuchend = suchtext.trim() !== '';
  const isVollstaendig =
    zustand === 'daten' &&
    (eingrenzung.nur !== 'bestaetigung' || abrufZustand(ueberfaellige.query) === 'daten');
  const hinweis = eingrenzungText(
    eingrenzung,
    isErledigt ? erledigtZahl : isVollstaendig ? eingegrenzt.length : null,
    isErledigt ? erledigtGesamt : isVollstaendig ? getroffen.length : null,
  );

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const { data: einsatz } = einsatzQuery;
  const erfassen = useErfassen(einsatzId, einsatzQuery, artVon(sicht), adresse);
  const benutzerId = useAuth().benutzer?.id;
  const darf = !!einsatz && darfImEinsatzSchreiben(einsatz, 'meldungen');
  const uebernahmen = useQuery({
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  const uebernahmeVon = (m: Meldung) =>
    geladeneDaten(uebernahmen)?.find(
      (u) => u.reference_type === 'meldung' && u.reference_id === m.id,
    );
  const bearbeiterVon = (m: Meldung) => getBearbeiter(m, uebernahmeVon(m), benutzerId);
  const auftragVon = useAuftragStand(
    einsatzId,
    offen.meldung ? [...offene.liste, offen.meldung] : offene.liste,
  );
  const schritte = useMeldungSchritte(einsatzId);
  const gruppen = buildGruppen(gezeigt, jetzt);

  const lageSchritte = useLageSchritte(einsatzId);
  const darfEinarbeiten = !!einsatz && darfImEinsatzSchreiben(einsatz, 'lagemeldungen');
  const lageEingegrenzt = filterLage(lagemeldungen.liste, adresse.lageFilter, eingrenzung.richtung);
  const lageGezeigt = findLage(lageEingegrenzt, suchtext);
  const lageGruppen = buildLageGruppen(lageGezeigt);
  const [isEingrenzenOffen, setIsEingrenzenOffen] = useState(false);
  const eingrenzenId = useId();
  const eingrenzenTaste = useRef<HTMLButtonElement>(null);

  const findVerbirgt = (neu: Meldung): Verbirgt[] | null => {
    const l = lagemeldungen.liste.find((e) => e.meldung_id === neu.id);
    if (isLage && !l) return null;
    const isIn = (liste: readonly unknown[]) => liste.length > 0;
    const { nur, richtung } = eingrenzung;
    return [
      frage !== 'lage' && !passtZurFrage(frage, neu) && ('frage' as const),
      !isLage && !isIn(filterMeldungen([neu], { nur, richtung: 'alle' })) && ('nur' as const),
      l && isLage && !isIn(filterLage([l], adresse.lageFilter, 'alle')) && ('lage' as const),
      richtung !== 'alle' && neu.richtung !== richtung && ('richtung' as const),
      !isIn(l && isLage ? findLage([l], suchtext) : findMeldungen([neu], suchtext)) &&
        ('suche' as const),
    ].filter((teil) => teil !== false && teil !== undefined);
  };
  const erfasste = useErfasste(adresse, findVerbirgt, () => setSuchtext(''));

  const [vorige, setVorige] = useState<{ id: number; fuer: Ziel } | null>(null);
  const voriger = vorige && vorige.fuer === adresse.offen ? vorige.id : null;
  const openNaechste = (ziel: Ziel, von: number) => {
    setVorige({ id: von, fuer: ziel });
    adresse.open(ziel, { ersetzt: true });
  };

  // Ungeprüfte Eingänge sind keine Meldungen: Keine Frage und kein Link meint sie, keine Zahl zählt sie.
  const vorschlaege = useVorschlaege(einsatzId, jetzt, isLesbar('meldungen'));
  const vorschlagSchritte = useVorschlagSchritte(einsatzId, zeit);
  const hasVorschlaege = frage === null && !hinweis;
  const gezeigteVorschlaege = hasVorschlaege ? findVorschlaege(vorschlaege.liste, suchtext) : [];
  const [isFlutOffen, setIsFlutOffen] = useState(false);
  const [geoeffnet, setGeoeffnet] = useState(eingangId);
  if (eingangId !== null && eingangId !== geoeffnet) setGeoeffnet(eingangId);
  const vorne =
    isFlutOffen || isSuchend ? gezeigteVorschlaege : cutFlut(gezeigteVorschlaege, geoeffnet);
  const ersteVerdeckte = isSuchend ? undefined : gezeigteVorschlaege[VORNE_MAX];
  /** Mit der Tastatur geht es an der Stelle der Taste weiter, sie selbst rückt ans Ende. */
  const flutZeile = useRef<Ziel | null>(null);
  const toggleFlut = () => {
    if (!isFlutOffen && ersteVerdeckte) flutZeile.current = eingangZiel(ersteVerdeckte.id);
    setIsFlutOffen(!isFlutOffen);
    setGeoeffnet(eingangId);
  };
  useLayoutEffect(() => {
    if (!isFlutOffen || !flutZeile.current) return;
    document.getElementById(flutZeile.current)?.focus({ preventScroll: true });
    flutZeile.current = null;
  }, [isFlutOffen]);
  /** Kommen die Eingänge erst nach den Meldungen, sind sie nicht neu, nur später geladen. */
  const [ersteEingaenge, setErsteEingaenge] = useState<readonly Ziel[] | null>(null);
  if (!ersteEingaenge && vorschlaege.zustand === 'daten')
    setErsteEingaenge(vorschlaege.liste.map((v) => eingangZiel(v.id)));
  // Selbst Erfasstes erkennt auch wieder, wer es ohne Netz oder an einem anderen Gerät erfasst hat.
  const bekannte = new Set([
    ...erfasste.eigene,
    ...offene.liste.filter((m) => m.erfasst_von_id === benutzerId).map((m) => meldungZiel(m.id)),
    ...lagemeldungen.liste
      .filter((l) => l.erstellt_von_id === benutzerId)
      .map((l) => meldungZiel(l.meldung_id)),
    ...(ersteEingaenge ?? []),
  ]);
  const naechsterEingang = vorschlaege.liste.find((v) => v.id !== eingangId);
  /** Die Meldung, die eben aus einem Eingang wurde: Nach ihr kommt der nächste Eingang. */
  const [ausEingang, setAusEingang] = useState<number | null>(null);
  const getNaechste = (id: number): Ziel | null => {
    if (isLage) {
      const naechste = getNaechsteEinzuarbeiten(lageGruppen, id);
      return naechste === null ? null : meldungZiel(naechste);
    }
    if (ausEingang === id && vorschlaege.liste.length > 0)
      return eingangZiel(vorschlaege.liste[0].id);
    const naechste = findNaechste(gruppen, id);
    return naechste === null ? null : meldungZiel(naechste);
  };

  const wurzel = useRef<HTMLDivElement>(null);
  const focusSuche = () => {
    const feld = wurzel.current?.querySelector<HTMLInputElement>('.ll-fragen-suche input');
    // Steht die Akte an der Stelle der Liste, ist die Suche verborgen.
    if (!feld || feld.closest('[inert]')) return false;
    feld.focus();
    return true;
  };
  /** Ein Kürzel, das in der Akte weitergeht, die es öffnet. */
  const [kuerzel, setKuerzel] = useState<{ ziel: Ziel; taste: SchrittKuerzel } | null>(null);
  useZeilenKuerzel(() => wurzel.current?.querySelector('.ll-listenseite-liste'), {
    findMeldung: (ziel) => {
      if (isNurLage || !einsatz) return undefined;
      const m = [...offene.liste, ...ueberfaellige.liste, ...erledigte.liste].find(
        ({ id }) => meldungZiel(id) === ziel,
      );
      return m && getSperre(einsatz, ohneNetz, m) === null ? m : undefined;
    },
    getSchritt: (m) => getNaechsterSchritt(m, uebernahmeVon(m), { darf, benutzerId }),
    schritte,
    adresseVon,
    onOeffnen: (ziel, taste) => {
      setKuerzel({ ziel, taste });
      if (adresse.offen !== ziel) adresse.open(ziel);
    },
    onSuche: focusSuche,
  });
  useKuerzel(
    () => document.querySelector('.ll-platz-bahn .ll-akte'),
    (taste) => taste === '/' && focusSuche(),
  );

  // Steht nicht mehr da, was ein Schritt hinterließ, gibt es nichts mehr zurückzunehmen.
  const { checkMeldungen } = useSchritte().wege;
  const geladenAt = useServerStand([einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle')]);
  useEffect(() => {
    if (offeneZustand !== 'daten') return;
    const je = new Map(offene.liste.map((m) => [m.id, m]));
    checkMeldungen({ geladenAt, offene: (id) => je.get(id) });
  }, [checkMeldungen, geladenAt, offeneZustand, offene.liste]);

  const fragen = buildFragen({
    offene:
      offeneZustand === 'daten'
        ? filterMeldungen(offene.liste, { richtung: eingrenzung.richtung })
        : offeneZustand,
    lage:
      lagemeldungen.zustand === 'daten'
        ? { zahl: filterLage(lagemeldungen.liste, LEERER_FILTER, eingrenzung.richtung).length }
        : lagemeldungen.zustand,
    erledigt: toGezaehlt(erledigtZahl, abrufZustand(zahlen)),
    gesperrt: (key) =>
      isGesperrt(key === 'lage' ? 'lagemeldungen' : 'meldungen') ? KEINE_BERECHTIGUNG : undefined,
  });

  /** Zählt weiter, wenn die Person selbst etwas an der ganzen Liste getan hat. */
  const [runde, setRunde] = useState(0);
  const thenRunde =
    <A extends unknown[], T>(tu: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      try {
        return await tu(...args);
      } finally {
        setRunde((alt) => alt + 1);
      }
    };
  const nachladbar = [erledigte, ueberfaellige].find(
    ({ query }, i) => query.hasNextPage && (i === 0 ? isErledigt : !isErledigt),
  );
  const unten = nachladbar && (
    <div className="ll-listenseite-unten">
      <Taste
        laeuft={nachladbar.query.isFetchingNextPage}
        laeuftText="Lädt"
        gesperrt={ohneNetz ? 'ohne Netz' : undefined}
        onClick={() => void thenRunde(nachladbar.query.fetchNextPage)()}
      >
        Ältere laden
      </Taste>
    </div>
  );

  const showNeueste = (isErledigt ? erledigte : ueberfaellige).showNeueste;
  const schritt = [erfasste.eigene.size, isFlutOffen, runde].join();

  const renderLeer = (): ReactNode => {
    if (isSuchend || hinweis) return <Zustandszeile zustand="gefiltertLeer" text="Meldungen" />;
    if (frage && frage !== 'lage') return <p>{LEER[frage]}</p>;
    if (erledigtZahl === null) return <p>Nichts offen.</p>;
    if (erledigtZahl === 0) return <p>Noch keine Meldung.</p>;
    const zuletzt = erledigte.liste[0]?.erledigt_at;
    return (
      <>
        <p>{zuletzt ? `Nichts offen, zuletzt erledigt ${zeit(zuletzt)}.` : 'Nichts offen.'}</p>
        <Taste onClick={() => adresse.setFrage('erledigt')}>Erledigte zeigen</Taste>
      </>
    );
  };

  const erneut = {
    query: quelle.query,
    isOhneNetz: ohneNetz,
    onErneut: () => void Promise.all([quelle.query.refetch(), zahlen.refetch()]),
  };
  const standText = (query: { dataUpdatedAt: number }) =>
    `Stand ${zeitKurz(datenstandAufServeruhr(query.dataUpdatedAt), konventionen)}${ohneNetz ? ', ohne Netz' : ''}`;
  const hasUngeprueft =
    hasVorschlaege &&
    (vorschlaege.zustand === 'fehler'
      ? !isSuchend
      : gezeigteVorschlaege.length > 0 || (vorschlaege.weitere > 0 && !isSuchend));
  type SeitenGruppe = HalteGruppe<Ziel> & { key: GruppenKey };
  const toEingangZeile = (v: (typeof vorne)[number]): HalteZeile<Ziel> => ({
    key: eingangZiel(v.id),
    id: eingangZiel(v.id),
    inhalt: <VorschlagZeile vorschlag={v} zeit={zeit} />,
    danach: <VorschlagZeile vorschlag={v} zeit={zeit} isWeg />,
  });
  const ungeprueft: SeitenGruppe | false = hasUngeprueft && {
    key: 'ungeprueft',
    titel: GRUPPE_TITEL.ungeprueft,
    zahl:
      vorschlaege.zustand === 'fehler'
        ? null
        : gezeigteVorschlaege.length + (isSuchend ? 0 : vorschlaege.weitere),
    zeilen: vorne.map(toEingangZeile),
    unten: (wartend) => (
      <VorschlaegeUnten
        vorschlaege={vorschlaege}
        gezeigt={gezeigteVorschlaege.filter((v) => !wartend.has(eingangZiel(v.id)))}
        flut={
          ersteVerdeckte
            ? {
                eingeklappt: gezeigteVorschlaege.length - vorne.length,
                zeile: eingangZiel(ersteVerdeckte.id),
                onWechsel: toggleFlut,
              }
            : null
        }
        isSuchend={isSuchend}
        isOhneNetz={ohneNetz}
        darf={darf}
        // Ohne Netz sagt es schon die Zeile über der Liste.
        alt={isStandVeraltet(vorschlaege.query) && !ohneNetz ? standText(vorschlaege.query) : null}
        adresse={adresse.grund}
        verwirfAlle={thenRunde(vorschlagSchritte.verwirfAlle)}
        onErneut={() => void thenRunde(vorschlaege.query.refetch)()}
      />
    ),
  };
  const toZeile = (m: Meldung): HalteZeile<Ziel> => {
    const render = (stand: Meldung) => (
      <MeldungZeile
        meldung={stand}
        bearbeiter={bearbeiterVon(stand) ?? undefined}
        auftrag={auftragVon(stand)}
        jetzt={jetzt}
        zeit={zeit}
      />
    );
    return {
      key: meldungZiel(m.id),
      id: meldungZiel(m.id),
      inhalt: render(m),
      // Von den offenen fällt nur weg, was erledigt ist.
      danach: m.ist_offen && render({ ...m, ist_offen: false, status: 'erledigt' }),
    };
  };
  const ausstehende = useAusstehende(einsatzId, isLage);
  const zeilen = sortGruppen<SeitenGruppe>([
    ...(ungeprueft ? [ungeprueft] : []),
    ...(zustand === 'daten' && !isSuchend && !hinweis && (frage === null || frage === 'neu')
      ? ausstehende
      : []
    ).map((gruppe) => ({
      key: gruppe.key,
      titel: GRUPPE_TITEL[gruppe.key],
      zeilen: [],
      unten: <Ausstehend gruppe={gruppe} zeit={zeit} />,
    })),
    ...(zustand === 'daten' ? gruppen : []).map(({ key, meldungen }) => ({
      key,
      titel: GRUPPE_TITEL[key],
      // Von den erledigten sind nie alle geladen: Es zählt der Server, nur die Suche zählt selbst.
      zahl: isErledigt && !isSuchend ? erledigtZahl : meldungen.length,
      zeilen: meldungen.map((m) => ({
        ...toZeile(m),
        neben: key === 'zuerst' && darf && m.bestaetigung_pflicht && !m.ist_bestaetigt && (
          <ZeileBestaetigen
            meldung={m}
            gesperrt={ohneNetz ? UEBER_FUNK : undefined}
            ziel={adresseVon(meldungZiel(m.id))}
            bestaetige={schritte.bestaetige}
          />
        ),
      })),
    })),
  ]);
  const renderListe = (): ReactNode => {
    // Erst mit den Meldungen: Kämen sie danach, rutschten die Eingänge unter dem Finger weg.
    if (zustand === 'laden') return <Zustandszeile zustand="laedt" text="Meldungen" />;
    const gezeigteIds = new Set(gezeigt.map((m) => m.id));
    const isLeer = gezeigt.length === 0 && !(isSuchend && gezeigteVorschlaege.length > 0);
    return (
      <>
        {zustand !== 'daten' && <OhneListe zustand={zustand} was="Meldungen" {...erneut} />}
        <GehalteneZeilen<Ziel>
          // Kommen die Meldungen erst nach einem Fehler, ist nichts davon neu.
          key={zustand}
          gruppen={zeilen}
          uebrige={[
            ...offene.liste.filter((m) => !gezeigteIds.has(m.id)).map(toZeile),
            ...vorschlaege.liste.map(toEingangZeile),
          ]}
          sofort="zuerst"
          alle={[
            ...offene.liste.map((m) => meldungZiel(m.id)),
            ...vorschlaege.liste.map((v) => eingangZiel(v.id)),
          ]}
          bekannte={bekannte}
          ansicht={[frage, eingrenzung.nur, eingrenzung.richtung, suchtext].join('|')}
          schritt={schritt}
          nennt={(neue, weitere) => nenntNeues(neue, weitere, 'Meldung')}
          aktiv={isNichtGefunden ? null : adresse.offen}
          onWahl={(ziel) => adresse.open(ziel)}
          unten={unten}
          leer={
            zustand === 'daten' &&
            isLeer && <div className="ll-listenseite-zeile">{renderLeer()}</div>
          }
        />
      </>
    );
  };

  const renderMeldungen = (): ReactNode => (
    <>
      {zustand === 'daten' && (isStandVeraltet(quelle.query) || ohneNetz) && (
        <AlterStand stand={standText(quelle.query)} {...erneut} />
      )}
      {hinweis && (
        <div className="ll-listenseite-zeile">
          <p role="status">{hinweis}</p>
          <Taste onClick={adresse.clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      {isSuchend && isErledigt && erledigte.query.hasNextPage && (
        <p className="ll-listenseite-zeile">
          Die Suche trifft nur die {erledigte.liste.length} geladenen von {erledigtZahl ?? '—'}.
        </p>
      )}
      {showNeueste && <ZuDenNeuesten show={thenRunde(showNeueste)} isOhneNetz={ohneNetz} />}
      {renderListe()}
    </>
  );
  const eintrag = lagemeldungen.liste.find((l) => l.meldung_id === meldungId);
  const treffer = isLage ? lageGezeigt.length : gezeigt.length;
  const inhalt = (
    <div ref={wurzel} className="ll-listenseite">
      <Fragenleiste
        fragen={fragen}
        aktiv={frage}
        // Ohne Freigabe der Meldungen gibt es hinter der weggenommenen „Lage“ nichts zu sehen.
        onFrage={(key) => {
          erfasste.forget();
          if (key !== null || !isNurLage) adresse.setFrage(key as FrageKey | null);
        }}
        daneben={
          isLage && (
            <Aufklapper
              ref={eingrenzenTaste}
              offen={isEingrenzenOffen}
              flaeche={eingrenzenId}
              onUmschalten={() => setIsEingrenzenOffen(!isEingrenzenOffen)}
            >
              {EINGRENZEN}
            </Aufklapper>
          )
        }
        suche={{
          beispiel: SUCHE,
          wert: suchtext,
          onWert: (neu) => {
            erfasste.forget();
            setSuchtext(neu);
          },
          laedt: (isLage ? lagemeldungen.zustand : zustand) === 'laden',
          ergebnis: !isSuchend
            ? ''
            : treffer + gezeigteVorschlaege.length === 0
              ? 'kein Treffer'
              : [
                  `${treffer} von ${(isLage ? lageEingegrenzt : eingegrenzt).length}`,
                  gezeigteVorschlaege.length > 0 && `${gezeigteVorschlaege.length} nicht geprüft`,
                ]
                  .filter(Boolean)
                  .join(', '),
        }}
      />
      {isNichtGefunden && (
        <div className="ll-listenseite-zeile">
          {/* An der Stelle der Zeile, die es nicht gibt: Geht die Akte zu, landet der Fokus hier. */}
          <p role="status" id={adresse.offen ?? undefined} tabIndex={-1}>
            {isNurLage
              ? 'Diese Meldung steht nicht in der Lage.'
              : 'Diese Meldung gibt es in diesem Einsatz nicht.'}
          </p>
          <Taste onClick={platz.close}>Hinweis schließen</Taste>
        </div>
      )}
      {isLage ? (
        <LageListe
          einsatzId={einsatzId}
          lagemeldungen={lagemeldungen}
          eingegrenzt={lageEingegrenzt.length}
          gruppen={lageGruppen}
          isSuchend={isSuchend}
          isOhneNetz={ohneNetz}
          adresse={adresse}
          richtung={eingrenzung.richtung}
          eingrenzen={isEingrenzenOffen ? eingrenzenId : null}
          onEingegrenzt={() => {
            setIsEingrenzenOffen(false);
            eingrenzenTaste.current?.focus({ preventScroll: true });
          }}
          darf={darfEinarbeiten}
          hasMeldungen={!isNurLage}
          zeit={zeit}
          standText={standText}
          aktiv={isNichtGefunden ? null : adresse.offen}
          arbeiteAlleEin={thenRunde(lageSchritte.arbeiteAlleEin)}
          ausstehende={ausstehende}
          bekannte={bekannte}
          ansicht={suchtext}
          schritt={schritt}
        />
      ) : (
        renderMeldungen()
      )}
    </div>
  );

  return (
    <Seite
      {...meldungenAngaben(sicht, {
        onClick: () => adresse.openErfassen(artVon(sicht)),
        gesperrt: erfassen.gesperrt,
        laeuft: erfassen.isLadend,
        ruhig: adresse.offen !== null || erfassen.offen !== null,
      })}
      inhalt={inhalt}
      adresse={platz}
      zeile={adresse.offen ?? undefined}
      platz={
        erfassen.offen && einsatz ? (
          <ErfassenAkte
            key={`erfassen-${erfassen.offen}`}
            einsatz={einsatz}
            art={erfassen.offen}
            onErfasst={erfasste.addErfasste}
          />
        ) : eingangId !== null ? (
          <VorschlagAkte
            key={eingangZiel(eingangId)}
            einsatzId={einsatzId}
            isOhneNetz={ohneNetz}
            vorschlag={vorschlaege.liste.find((v) => v.id === eingangId)}
            zustand={vorschlaege.zustand}
            fehler={vorschlaege.query.error}
            onErneut={() => void vorschlaege.query.refetch()}
            zeit={zeit}
            adresse={adresseVon(eingangZiel(eingangId))}
            sperre={einsatz ? getSperre(einsatz, ohneNetz, OHNE_BESTAETIGUNG) : null}
            schritte={vorschlagSchritte}
            naechster={naechsterEingang ? eingangZiel(naechsterEingang.id) : null}
            onNaechster={(ziel) => adresse.open(ziel, { ersetzt: true })}
            onMeldung={(id) => {
              setAusEingang(id);
              erfasste.addEigene(id);
              adresse.open(meldungZiel(id), { ersetzt: true });
            }}
            vorige={voriger}
          />
        ) : meldungId === null || isNichtGefunden ? null : isNurLage ? (
          <LageAkte
            key={meldungId}
            einsatzId={einsatzId}
            eintrag={eintrag}
            zustand={lagemeldungen.zustand}
            fehler={lagemeldungen.query.error}
            onErneut={() => void lagemeldungen.query.refetch()}
            zeit={zeit}
            adresse={adresseVon(meldungZiel(meldungId))}
            isOffen={(modul) => darfFremdeModule && !isGesperrt(modul)}
            sperre={
              einsatz && !darfEinarbeiten
                ? `Nur lesen, ${einsatzRechteGrund(einsatz, 'lagemeldungen')}.`
                : ohneNetz
                  ? `${OHNE_VERBINDUNG_NICHT_AENDERBAR}.`
                  : null
            }
            arbeiteEin={lageSchritte.arbeiteEin}
            naechste={getNaechste(meldungId)}
            onNaechste={openNaechste}
          />
        ) : (
          <MeldungAkte
            key={meldungId}
            einsatzId={einsatzId}
            isOhneNetz={ohneNetz}
            meldung={offen.meldung}
            zustand={offen.zustand}
            fehler={offen.fehler}
            onErneut={offen.erneut}
            jetzt={jetzt}
            zeit={zeit}
            adresse={adresseVon(meldungZiel(meldungId))}
            getBearbeiter={bearbeiterVon}
            getAuftrag={auftragVon}
            getSchritt={(m) => getNaechsterSchritt(m, uebernahmeVon(m), { darf, benutzerId })}
            getSperre={(m) => (einsatz ? getSperre(einsatz, ohneNetz, m) : null)}
            schritte={schritte}
            lage={eintrag}
            sicht={sicht}
            onEinarbeiten={darfEinarbeiten ? lageSchritte.arbeiteEin : undefined}
            naechste={getNaechste(meldungId)}
            onNaechste={openNaechste}
            vorige={voriger}
            kuerzel={kuerzel?.ziel === meldungZiel(meldungId) ? kuerzel : null}
            onKuerzel={() => setKuerzel(null)}
          />
        )
      }
    />
  );
}

/** Eine Zahl, die fehlt, obwohl ihr Abruf nicht scheiterte, gibt es nicht; dann gilt sie als ladend. */
const toGezaehlt = (zahl: number | null, zustand: ReturnType<typeof abrufZustand>): Gezaehlt =>
  zahl !== null ? { zahl } : zustand === 'daten' ? 'laden' : zustand;
