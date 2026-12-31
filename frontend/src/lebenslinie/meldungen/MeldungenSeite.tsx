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
import { Aufklapper, Fragenleiste, Seite, Taste, Zeilen, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { ZeileBestaetigen } from './EmpfangBestaetigen';
import {
  buildFragen,
  eingrenzungText,
  filterMeldungen,
  findMeldungen,
  passtZurFrage,
  type FrageKey,
  type Gezaehlt,
} from './fragen';
import { buildGruppen, GRUPPE_TITEL, sortGruppen, type GruppenKey } from './gruppen';
import { LageAkte } from './LageAkte';
import { LageListe } from './LageListe';
import { buildLageGruppen, filterLage, findLage, getNaechsteEinzuarbeiten } from './lageSicht';
import { AlterStand, OhneListe } from './ListenStand';
import { MeldungAkte } from './MeldungAkte';
import { meldungenAngaben, SUCHE } from './MeldungenGerippe';
import { MeldungZeile } from './MeldungZeile';
import { findNaechste, getBearbeiter, getNaechsterSchritt } from './naechsterSchritt';
import { getSperre, UEBER_FUNK } from './sperre';
import { useLagemeldungen, useLageSchritte } from './useLage';
import { useAuftragStand, useMeldungen, useOffeneMeldung } from './useMeldungen';
import { useMeldungenAdresse, type Sicht } from './useMeldungenAdresse';
import { useMeldungSchritte } from './useMeldungSchritte';
import { useVorschlaege, useVorschlagSchritte } from './useVorschlaege';
import { VorschlaegeUnten } from './VorschlaegeUnten';
import { VorschlagAkte } from './VorschlagAkte';
import { VorschlagZeile } from './VorschlagZeile';
import { cutFlut, findVorschlaege, VORNE_MAX } from './vorschlaege';
import { eingangZiel, meldungZiel, type Ziel } from './ziel';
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

  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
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

  const nachladbar = [erledigte, ueberfaellige].find(
    ({ query }, i) => query.hasNextPage && (i === 0 ? isErledigt : !isErledigt),
  );
  const unten = nachladbar && (
    <div className="ll-meldungen-unten">
      <Taste
        laeuft={nachladbar.query.isFetchingNextPage}
        laeuftText="Lädt"
        gesperrt={ohneNetz ? 'ohne Netz' : undefined}
        onClick={() => void nachladbar.query.fetchNextPage()}
      >
        Ältere laden
      </Taste>
    </div>
  );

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
  const ungeprueft = hasUngeprueft && {
    key: 'ungeprueft' as GruppenKey,
    titel: GRUPPE_TITEL.ungeprueft,
    zahl:
      vorschlaege.zustand === 'fehler'
        ? null
        : gezeigteVorschlaege.length + (isSuchend ? 0 : vorschlaege.weitere),
    zeilen: vorne.map((v) => ({
      key: eingangZiel(v.id),
      id: eingangZiel(v.id),
      inhalt: <VorschlagZeile vorschlag={v} zeit={zeit} />,
    })),
    unten: (
      <VorschlaegeUnten
        vorschlaege={vorschlaege}
        gezeigt={gezeigteVorschlaege}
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
        verwirfAlle={vorschlagSchritte.verwirfAlle}
      />
    ),
  };
  const zeilen = sortGruppen([
    ...(ungeprueft ? [ungeprueft] : []),
    ...(zustand === 'daten' ? gruppen : []).map(({ key, meldungen }) => ({
      key,
      titel: GRUPPE_TITEL[key],
      // Von den erledigten sind nie alle geladen: Es zählt der Server, nur die Suche zählt selbst.
      zahl: isErledigt && !isSuchend ? erledigtZahl : meldungen.length,
      zeilen: meldungen.map((m: Meldung) => ({
        key: meldungZiel(m.id),
        id: meldungZiel(m.id),
        inhalt: (
          <MeldungZeile
            meldung={m}
            bearbeiter={bearbeiterVon(m) ?? undefined}
            auftrag={auftragVon(m)}
            jetzt={jetzt}
            zeit={zeit}
          />
        ),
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
    const liste = zeilen.length > 0 && (
      <Zeilen<Ziel>
        gruppen={zeilen}
        aktiv={isNichtGefunden ? null : adresse.offen}
        onWahl={(ziel) => adresse.open(ziel)}
        unten={unten}
      />
    );
    if (zustand === 'daten')
      return (
        <>
          {liste}
          {gezeigt.length === 0 && !(isSuchend && gezeigteVorschlaege.length > 0) && (
            <div className="ll-meldungen-zeile">{renderLeer()}</div>
          )}
          {!liste && unten}
        </>
      );
    return (
      <>
        <OhneListe zustand={zustand} was="Meldungen" {...erneut} />
        {liste}
      </>
    );
  };

  const renderMeldungen = (): ReactNode => (
    <>
      {zustand === 'daten' && (isStandVeraltet(quelle.query) || ohneNetz) && (
        <AlterStand stand={standText(quelle.query)} {...erneut} />
      )}
      {hinweis && (
        <div className="ll-meldungen-zeile">
          <p role="status">{hinweis}</p>
          <Taste onClick={adresse.clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      {isSuchend && isErledigt && erledigte.query.hasNextPage && (
        <p className="ll-meldungen-zeile">
          Die Suche trifft nur die {erledigte.liste.length} geladenen von {erledigtZahl ?? '—'}.
        </p>
      )}
      {renderListe()}
    </>
  );
  const eintrag = lagemeldungen.liste.find((l) => l.meldung_id === meldungId);
  const treffer = isLage ? lageGezeigt.length : gezeigt.length;
  const inhalt = (
    <div className="ll-meldungen">
      <Fragenleiste
        fragen={fragen}
        aktiv={frage}
        // Ohne Freigabe der Meldungen gibt es hinter der weggenommenen „Lage“ nichts zu sehen.
        onFrage={(key) => {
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
          onWert: setSuchtext,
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
        <div className="ll-meldungen-zeile">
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
          arbeiteAlleEin={lageSchritte.arbeiteAlleEin}
        />
      ) : (
        renderMeldungen()
      )}
    </div>
  );

  return (
    <Seite
      {...meldungenAngaben(sicht)}
      inhalt={inhalt}
      adresse={platz}
      zeile={adresse.offen ?? undefined}
      platz={
        eingangId !== null ? (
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
          />
        )
      }
    />
  );
}

/** Eine Zahl, die fehlt, obwohl ihr Abruf nicht scheiterte, gibt es nicht; dann gilt sie als ladend. */
const toGezaehlt = (zahl: number | null, zustand: ReturnType<typeof abrufZustand>): Gezaehlt =>
  zahl !== null ? { zahl } : zustand === 'daten' ? 'laden' : zustand;
