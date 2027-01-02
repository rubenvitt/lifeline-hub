import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import {
  abrufZustand,
  geladeneDaten,
  isStandVeraltet,
  type AbrufZustand,
} from '../../api/abrufZustand';
import { ladeEinsatz } from '../../api/einsaetze';
import { ladeEtbEintrag } from '../../api/etb';
import { ladeMeldung } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { Auftrag } from '../../api/types';
import { loadUebernahmen } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { darfZielmodulSchreiben } from '../../einsatz/schreibrecht';
import { useModulFreigaben, useSprungSperreStand } from '../../einsatz/useSprungSperre';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { befehlDetailPfad, getErteilenEintrag, meldungenPfad } from '../../routing/deeplinks';
import { Akte, Fragenleiste, Seite, Taste, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { auftragWeg, befehlWeg } from '../kraefte/useRueckwege';
import { GehalteneZeilen } from '../liste/GehalteneZeilen';
import { AlterStand, OhneListe, ZuDenNeuesten } from '../liste/ListenStand';
import type { HalteZeile } from '../liste/useGehalteneZeilen';
import { MeldungZeile } from '../meldungen/MeldungZeile';
import { toBearbeiter } from '../meldungen/naechsterSchritt';
import { auftraegeAngaben, SUCHE } from './AuftraegeGerippe';
import { AuftragAkte } from './AuftragAkte';
import { buildAuftragRecht } from './auftragRecht';
import { AuftragZeile, ZeilenTaste } from './AuftragZeile';
import { BefehlAkte } from './BefehlAkte';
import { BefehlEntwerfen } from './BefehlEntwerfen';
import { BefehlZeile } from './BefehlZeile';
import { buildListe } from './buildListe';
import { quellenVon, type FrageKey, type Quelle } from './fragen';
import {
  FOLGE,
  GRUPPE_TITEL,
  toEintraege,
  toZiel,
  type Eintrag,
  type GruppenKey,
  type Ziel,
} from './gruppen';
import type { Eingaben, Herkunft } from './neuerAuftragKern';
import { NeuerAuftrag } from './NeuerAuftrag';
import { useAuftraege, useOffenerAuftrag } from './useAuftraege';
import { useAuftraegeAdresse } from './useAuftraegeAdresse';
import { useAuftragSchritte } from './useAuftragSchritte';
import { useBefehlSchritte } from './useBefehlSchritte';
import { useErteilen } from './useErteilen';
import { useErteilte } from './useErteilte';
import { findGeltende, getBefehlSchritt, getSchritt } from './schritt';
import { buildAuftragSpalten, buildBefehlSpalten, SPALTEN, type Spalte } from './spalten';
import type { Geoeffnet } from './useSchreibTeil';
import { useOffenerBefehl } from './useOffenerBefehl';
import {
  getBefehlZeilenSchritt,
  getZeilenSchritt,
  useZeilenSchritte,
  type ZeilenSchritt,
} from './useZeilenSchritte';
import { auftragName, befehlName, nenntNeues } from './zeilenText';
import '../liste/Listenseite.css';

/** Was unter einer Frage steht, die niemanden trifft. */
const LEER: Record<FrageKey, string> = {
  auftrag_fehlt: 'Keine Sofortmeldung ohne Auftrag.',
  quittung: 'Alle haben quittiert.',
  abnahme: 'Nichts abzunehmen.',
  laeuft: 'Kein Auftrag läuft.',
  entwurf: 'Kein Entwurf.',
  abgeschlossen: 'Noch nichts abgeschlossen.',
};

/** So heißt jede Quelle, wenn sie lädt oder fehlt. */
const QUELLE_TEXT: Record<Quelle, string> = {
  auftraege: 'Aufträge',
  vollzogene: 'Vollzogene Aufträge',
  befehle: 'Befehle',
  meldungen: 'Sofortmeldungen',
};

/** Ohne eine davon weiß niemand, wie viele in der Gruppe stehen. Auch Befehle warten auf Quittungen. */
const QUELLEN_DER_GRUPPE: Record<GruppenKey, readonly Quelle[]> = {
  auftrag_fehlt: ['meldungen'],
  quittung: ['auftraege', 'befehle'],
  abnahme: ['vollzogene'],
  laeuft: ['auftraege'],
  entwurf: ['befehle'],
  abgeschlossen: ['befehle'],
};

/** Wo ohne Frage steht, dass eine Quelle fehlt: in der Gruppe, die ohne sie leer bliebe. */
const GRUPPE_DER_QUELLE: Record<Exclude<Quelle, 'auftraege'>, GruppenKey> = {
  vollzogene: 'abnahme',
  befehle: 'entwurf',
  meldungen: 'auftrag_fehlt',
};
const NEBENQUELLEN = ['vollzogene', 'befehle', 'meldungen'] as const;

/** Die Aufträge und Befehle: was fehlt, zuerst. */
export default function AuftraegeSeite() {
  const einsatzId = Number(useParams().id);
  // Was als neu gilt, gehört zu einem Einsatz.
  return <Auftraege key={einsatzId} einsatzId={einsatzId} />;
}

function Auftraege({ einsatzId }: { einsatzId: number }) {
  const navigate = useNavigate();
  const { konventionen } = useAnzeigeKonventionen();
  const uhr = useUhr();
  const jetzt = useMemo(() => uhr.toDate(), [uhr]);
  const zeit = useCallback((utc: string) => zeitKurz(utc, konventionen, uhr), [konventionen, uhr]);
  const standUhr = { jetzt, zeit };
  const ohneNetz = useOhneVerbindung();
  const benutzerId = useAuth().benutzer?.id;
  const sperreStand = useSprungSperreStand(einsatzId);
  const darfFremdeModule = useGeraetDarf()('fremde-module');

  const adresse = useAuftraegeAdresse(einsatzId);
  const { frage, eingrenzung, platz, auftragId, befehlId } = adresse;
  const isAbgeschlossen = frage === 'abgeschlossen';
  const meldungenStand = darfFremdeModule ? sperreStand('meldungen') : 'gesperrt';
  const daten = useAuftraege(einsatzId, {
    isAbgeschlossen,
    eingrenzung,
    suche: adresse.begriff,
    meldungenStand,
  });
  const { quellen, queries, laufende, abgeschlossene, zahlen } = daten;
  const offen = useOffenerAuftrag(
    einsatzId,
    auftragId,
    daten.auftragQuellen,
    quellen.auftraege === 'laden',
  );
  const isOhneAuftrag = adresse.hasAuftrag && (auftragId === null || offen.isNichtGefunden);
  const { befehle } = daten;
  const offenerBefehl = useOffenerBefehl(einsatzId, befehlId, {
    liste: befehle,
    query: queries.befehle,
  });
  const isOhneBefehl = adresse.hasBefehl && (befehlId === null || offenerBefehl.isNichtGefunden);

  const uebernahmen = useQuery({
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  const bearbeiterVon = (a: Auftrag) => {
    const u = geladeneDaten(uebernahmen)?.find(
      (x) => x.reference_type === 'auftrag' && x.reference_id === a.id,
    );
    return u && toBearbeiter(u);
  };
  const beiWem = (a: Auftrag) => {
    const bearbeiter = bearbeiterVon(a);
    return bearbeiter && (bearbeiter.isIch ? 'mir' : bearbeiter.wer);
  };

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const { data: einsatz } = einsatzQuery;
  const freigaben = useModulFreigaben(einsatzId);
  const recht = buildAuftragRecht(einsatz, freigaben, ohneNetz, darfFremdeModule);
  const schritte = useAuftragSchritte(einsatzId);
  const befehlSchritte = useBefehlSchritte(einsatzId);
  const zeilenSchritte = useZeilenSchritte();

  const erteilen = useErteilen(
    einsatzQuery,
    { meldungen: meldungenStand, etb: darfFremdeModule ? sperreStand('etb') : 'gesperrt' },
    adresse,
  );
  const meldungId = typeof erteilen.offen === 'number' ? erteilen.offen : null;
  const meldungQuery = useQuery({
    queryKey: einsatzKeys.meldungEinzeln(einsatzId, meldungId ?? 0),
    queryFn: () => ladeMeldung(einsatzId, meldungId!),
    enabled: meldungId !== null,
  });
  /** Steht schon in der Liste, was der Abruf noch holt, beginnt das Formular gleich damit. */
  const quellmeldung =
    geladeneDaten(meldungQuery) ??
    [...daten.sofortmeldungen.ohneAuftrag, ...daten.sofortmeldungen.mitAuftrag].find(
      (m) => m.id === meldungId,
    );
  const eintragId = getErteilenEintrag(erteilen.offen);
  const eintragQuery = useQuery({
    queryKey: einsatzKeys.etbEinzeln(einsatzId, eintragId ?? 0),
    queryFn: () => ladeEtbEintrag(einsatzId, eintragId!),
    enabled: eintragId !== null,
  });
  const quelleintrag = eintragId === null ? undefined : geladeneDaten(eintragQuery);
  const herkunft: Herkunft | undefined = quellmeldung
    ? { art: 'meldung', aus: quellmeldung }
    : quelleintrag && { art: 'eintrag', aus: quelleintrag };
  /** Jede Runde beginnt das Formular neu, mit dem, was „Werte behalten“ hielt. Es gilt, bis es zugeht. */
  const [start, setStart] = useState<{ runde: number; werte: Eingaben | null }>({
    runde: 0,
    werte: null,
  });
  const beginRunde = (werte: Eingaben | null) =>
    setStart((alt) => ({ runde: alt.runde + 1, werte }));
  if (start.werte && adresse.erteilen === null) beginRunde(null);
  const erteilte = useErteilte(adresse, () => adresse.setSuchtext(''));

  // Ändert jemand anders etwas, geht der Rückweg, der darauf beruhte. Geprüft wird erst mit beiden
  // Listen: Ein Auftrag wechselt mit seinem Vollzug von der einen in die andere.
  const { checkAuftraege, checkBefehle } = useSchritte().wege;
  const geladenAt = useServerStand([
    einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle', ''),
    einsatzKeys.auftraegePhase(einsatzId, 'vollzogen', 'alle', 'alle', ''),
  ]);
  const isLaufendeDa = quellen.auftraege === 'daten' && quellen.vollzogene === 'daten';
  const offener = offen.auftrag;
  useEffect(() => {
    if (!isLaufendeDa) return;
    const je = new Map(laufende.map((a) => [a.id, a]));
    if (offener) je.set(offener.id, offener);
    checkAuftraege({ geladenAt, auftrag: (id) => je.get(id) });
  }, [checkAuftraege, geladenAt, isLaufendeDa, laufende, offener]);
  const befehleGeladenAt = useServerStand([einsatzKeys.befehle(einsatzId)]);
  const isBefehleDa = quellen.befehle === 'daten';
  const { befehl } = offenerBefehl;
  useEffect(() => {
    if (!isBefehleDa) return;
    checkBefehle({
      geladenAt: befehleGeladenAt,
      befehl: (id) => (befehl?.id === id ? befehl : befehle.find((b) => b.id === id)),
    });
  }, [checkBefehle, befehleGeladenAt, isBefehleDa, befehle, befehl]);

  const liste = buildListe(daten, adresse);
  const { alles, gruppen, isGezeigt, isSuchend, hinweis, treffer } = liste;
  const gezeigt = gruppen.flatMap((g) => g.eintraege);

  // Die abgeschlossenen Aufträge kommen seitenweise, alles andere ganz.
  const isSeiten = isAbgeschlossen && !eingrenzung.isNurBefehle;
  const gebraucht = quellenVon(frage, eingrenzung);
  const hauptquery = isSeiten ? abgeschlossene.query : queries[gebraucht[0]];
  const zustand = isSeiten ? abrufZustand(abgeschlossene.query) : quellen[gebraucht[0]];
  const nebenquellen = isSeiten ? gebraucht : gebraucht.slice(1);
  // Was gesperrt ist, sagt schon die Frage danach.
  const fehlende = nebenquellen.filter((q) => ['laden', 'fehler'].includes(quellen[q]));

  /** Zählt weiter, wenn die Person selbst etwas an der ganzen Liste getan hat. */
  const [runde, setRunde] = useState(0);
  const thenRunde =
    <T,>(tu: () => Promise<T>) =>
    async (): Promise<T> => {
      try {
        return await tu();
      } finally {
        setRunde((alt) => alt + 1);
      }
    };

  /** Kommt eine Quelle erst nach den Aufträgen, ist nichts davon neu, nur später geladen. */
  const [erste, setErste] = useState<Partial<Record<Quelle, readonly Ziel[]>>>({});
  const erstmals = NEBENQUELLEN.filter((q) => !erste[q] && quellen[q] === 'daten');
  if (erstmals.length > 0) {
    const je: Record<(typeof NEBENQUELLEN)[number], Eintrag[]> = {
      vollzogene: toEintraege({ ...alles, befehle: [], sofortmeldungen: [] }),
      befehle: toEintraege({ ...alles, auftraege: [], sofortmeldungen: [] }),
      meldungen: toEintraege({ ...alles, auftraege: [], befehle: [] }),
    };
    setErste({ ...erste, ...Object.fromEntries(erstmals.map((q) => [q, je[q].map(toZiel)])) });
  }
  const bekannte = new Set<Ziel>([
    ...toEintraege({
      auftraege: laufende.filter((a) => a.erstellt_von_id === benutzerId),
      befehle: daten.befehle.filter((b) => b.ersteller_id === benutzerId),
      sofortmeldungen: [],
    }).map(toZiel),
    ...Object.values(erste).flat(),
  ]);

  const renderSchritt = (an: string, schritt: ZeilenSchritt | null) =>
    schritt && (
      <ZeilenTaste
        an={an}
        text={schritt.text}
        gesperrt={recht.gesperrt}
        laeuft={zeilenSchritte.laeuftAn(schritt.sache)}
        onClick={() => void zeilenSchritte.run(schritt)}
      />
    );
  /** „Vollzug melden“ in der Spalte: Der Auftrag, dessen Akte gleich mit dem Feld dafür aufgeht. */
  const [vollzug, setVollzug] = useState<{ id: number; geoeffnet: Geoeffnet } | null>(null);
  /** Eine Taste, die in die Akte führt. Schmal führt die Zeile selbst dorthin. */
  const renderWeg = (an: string, text: string, tu: () => void, gesperrt?: string) => (
    <ZeilenTaste
      an={an}
      text={text}
      gesperrt={gesperrt}
      laeuft={false}
      onClick={() => !zeilenSchritte.isRuhe() && tu()}
    />
  );
  /** Der Schritt sitzt in der ersten Spalte, die fehlt. */
  const findSpalte = (spalten: readonly Spalte[]) =>
    spalten.findIndex((s) => s.fehlt !== undefined) + 1;
  const toZeile = (e: Eintrag): HalteZeile<Ziel> => {
    const key = toZiel(e);
    if (e.art === 'befehl') {
      const b = e.befehl;
      const an = befehlName(b);
      const schritt = getBefehlZeilenSchritt(einsatzId, b, befehlSchritte);
      const isNurInSpalte = !schritt && getBefehlSchritt(b) === 'quittung';
      const neben =
        recht.darf &&
        (b.status === 'entwurf' ? (
          <ZeilenTaste
            an={an}
            text="Bearbeiten"
            gesperrt={recht.gesperrt}
            laeuft={false}
            onClick={() =>
              !zeilenSchritte.isRuhe() && void navigate(befehlDetailPfad(einsatzId, b.id))
            }
          />
        ) : isNurInSpalte ? (
          renderWeg(an, 'Quittungen öffnen', () => adresse.openBefehl(b.id))
        ) : (
          renderSchritt(an, schritt)
        ));
      return {
        key,
        id: key,
        inhalt: <BefehlZeile befehl={b} uhr={standUhr} isMitTaste={!!neben} />,
        neben,
        spalte: findSpalte(buildBefehlSpalten(b, zeit)),
        isNurInSpalte,
      };
    }
    if (e.art === 'meldung')
      return {
        key,
        id: key,
        inhalt: (
          <span className="ll-auftrag-meldung">
            <MeldungZeile meldung={e.meldung} jetzt={jetzt} zeit={zeit} />
          </span>
        ),
        // Es fehlt der Auftrag, also schon „Erteilt“.
        spalte: 1,
        neben: erteilen.darfAusMeldung && (
          <Taste onClick={() => !zeilenSchritte.isRuhe() && adresse.openErteilen(e.meldung.id)}>
            Auftrag erteilen <span className="ll-nur-vorlesen">aus Nr. {e.meldung.lfd_nr}</span>
          </Taste>
        ),
        danach: (
          <span className="ll-auftrag-meldung">
            <MeldungZeile
              meldung={{ ...e.meldung, ist_offen: false, status: 'erledigt' }}
              jetzt={jetzt}
              zeit={zeit}
            />
          </span>
        ),
      };
    const a = e.auftrag;
    const an = auftragName(a);
    const schritt = getZeilenSchritt(einsatzId, a, schritte);
    const fehlt = getSchritt(a);
    const isNurInSpalte = !schritt && (fehlt === 'quittung' || fehlt === 'laeuft');
    const openVollzug = () => {
      setVollzug({ id: a.id, geoeffnet: { teil: 'vollzug' } });
      adresse.openAuftrag(a.id);
    };
    const neben =
      recht.darf &&
      (!isNurInSpalte
        ? renderSchritt(an, schritt)
        : fehlt === 'quittung'
          ? renderWeg(an, 'Quittungen öffnen', () => adresse.openAuftrag(a.id))
          : renderWeg(an, 'Vollzug melden', openVollzug, recht.gesperrt));
    return {
      key,
      id: key,
      inhalt: <AuftragZeile auftrag={a} bei={beiWem(a)} uhr={standUhr} isMitTaste={!!neben} />,
      neben,
      spalte: findSpalte(buildAuftragSpalten(a, zeit)),
      isNurInSpalte,
      danach: <AuftragZeile auftrag={a} uhr={standUhr} isWeg />,
    };
  };
  const openZeile = (ziel: Ziel) => {
    if (zeilenSchritte.isRuhe()) return;
    const id = Number(ziel.split('-')[1]);
    if (ziel.startsWith('auftrag-')) adresse.openAuftrag(id);
    else if (ziel.startsWith('befehl-')) adresse.openBefehl(id);
    else void navigate(meldungenPfad(einsatzId, { meldung: id }));
  };

  const erneut = (query: typeof hauptquery) => ({
    query,
    isOhneNetz: ohneNetz,
    // Was die Person selbst holt, steht gleich da, auch wenn sie noch auf die Liste zielt.
    onErneut: () =>
      void thenRunde(() => Promise.all([query.refetch(), zahlen.eingegrenzt.refetch()]))(),
  });
  const untenVon = new Map(
    fehlende.map((q) => {
      const key = frage ?? GRUPPE_DER_QUELLE[q as keyof typeof GRUPPE_DER_QUELLE];
      const stand = quellen[q] as Exclude<AbrufZustand, 'daten'>;
      return [
        key,
        <OhneListe key={q} zustand={stand} was={QUELLE_TEXT[q]} {...erneut(queries[q])} />,
      ] as const;
    }),
  );
  const zeilen = FOLGE.filter(isGezeigt).flatMap((key) => {
    const eintraege = gruppen.find((g) => g.key === key)?.eintraege ?? [];
    const unten = untenVon.get(key);
    if (eintraege.length === 0 && !unten) return [];
    const isUngewiss = QUELLEN_DER_GRUPPE[key].some((q) =>
      q === gebraucht[0] && !isSeiten ? zustand !== 'daten' : fehlende.includes(q),
    );
    return [
      {
        key,
        titel: GRUPPE_TITEL[key],
        zahl: isUngewiss ? null : isAbgeschlossen ? treffer : eintraege.length,
        unten,
        zeilen: eintraege.map(toZeile),
      },
    ];
  });

  /** Was dasteht und nicht das Neueste ist; es gilt der älteste Stand. */
  const alte = [hauptquery, ...nebenquellen.map((q) => queries[q])].filter(
    (q) => abrufZustand(q) === 'daten' && (isStandVeraltet(q) || ohneNetz),
  );
  const renderAlterStand = () => {
    const at = Math.min(...alte.map((q) => q.dataUpdatedAt));
    const stand = `Stand ${zeitKurz(datenstandAufServeruhr(at), konventionen)}`;
    return (
      <AlterStand
        stand={ohneNetz ? `${stand}, ohne Netz` : stand}
        query={{ error: null, isFetching: alte.some((q) => q.isFetching) }}
        isOhneNetz={ohneNetz}
        onErneut={() => void thenRunde(() => Promise.all(alte.map((q) => q.refetch())))()}
      />
    );
  };

  const hasWeitere =
    isSeiten && (abgeschlossene.query.hasNextPage || abgeschlossene.showNeueste !== null);
  const renderLeer = (): ReactNode => {
    // Der Server liefert auch die vollzogenen; eine ganze Seite davon heißt nicht, dass es keinen gibt.
    if (hasWeitere) return <p>Unter den geladenen ist keiner abgenommen.</p>;
    if (isSuchend || hinweis) return <Zustandszeile zustand="gefiltertLeer" text="Aufträge" />;
    if (frage) return <p>{LEER[frage]}</p>;
    if (liste.zahlAbgeschlossen === 0 && liste.isVollstaendig)
      return <p>Noch kein Auftrag. Der erste steht hier, sobald er erteilt ist.</p>;
    return (
      <>
        <p>Hier steht nichts offen.</p>
        <Taste onClick={() => adresse.setFrage('abgeschlossen')}>Abgeschlossene zeigen</Taste>
      </>
    );
  };

  const unten = isSeiten && abgeschlossene.query.hasNextPage && (
    <div className="ll-listenseite-unten">
      <Taste
        laeuft={abgeschlossene.query.isFetchingNextPage}
        laeuftText="Lädt"
        gesperrt={ohneNetz ? 'ohne Netz' : undefined}
        onClick={() => void thenRunde(abgeschlossene.query.fetchNextPage)()}
      >
        Ältere laden
      </Taste>
    </div>
  );
  const renderListe = (): ReactNode => {
    if (zustand === 'laden')
      return <Zustandszeile zustand="laedt" text={QUELLE_TEXT[gebraucht[0] ?? 'auftraege']} />;
    const gezeigteZiele = new Set(gezeigt.map(toZiel));
    const alle = toEintraege(alles);
    return (
      <>
        {zustand !== 'daten' && (
          <OhneListe
            zustand={zustand}
            was={QUELLE_TEXT[gebraucht[0] ?? 'auftraege']}
            {...erneut(hauptquery)}
          />
        )}
        <GehalteneZeilen<Ziel>
          // Kommen die Aufträge erst nach einem Fehler, ist nichts davon neu.
          key={zustand}
          gruppen={zeilen}
          uebrige={[
            ...alle,
            ...toEintraege({
              auftraege: [],
              befehle: [],
              sofortmeldungen: daten.sofortmeldungen.mitAuftrag,
            }),
          ]
            .filter((e) => !gezeigteZiele.has(toZiel(e)))
            .map(toZeile)}
          sofort="auftrag_fehlt"
          alle={alle.map(toZiel)}
          bekannte={bekannte}
          ansicht={liste.ansicht}
          schritt={`${runde}, ${erteilte.zahl}`}
          nennt={nenntNeues}
          spalten={SPALTEN}
          aktiv={isOhneAuftrag || isOhneBefehl ? null : adresse.offen}
          onWahl={openZeile}
          unten={unten}
          leer={
            zustand === 'daten' &&
            fehlende.length === 0 &&
            gezeigt.length === 0 && <div className="ll-listenseite-zeile">{renderLeer()}</div>
          }
        />
      </>
    );
  };

  const inhalt = (
    <div className="ll-listenseite">
      <Fragenleiste
        fragen={liste.fragen}
        aktiv={frage}
        onFrage={(key) => {
          erteilte.forget();
          adresse.setFrage(key as FrageKey | null);
        }}
        suche={{
          beispiel: SUCHE,
          wert: adresse.suchtext,
          onWert: (neu) => {
            erteilte.forget();
            adresse.setSuchtext(neu);
          },
          laedt: quellen.auftraege === 'laden',
          ergebnis: !isSuchend
            ? ''
            : treffer === 0
              ? 'kein Treffer'
              : `${treffer ?? '—'} von ${liste.zahl ?? '—'}`,
        }}
      />
      {(isOhneAuftrag || isOhneBefehl) && (
        <div className="ll-listenseite-zeile">
          {/* An der Stelle der Zeile, die es nicht gibt: Geht die Akte zu, landet der Fokus hier. */}
          <p role="status" id={adresse.offen ?? undefined} tabIndex={-1}>
            Diesen {isOhneAuftrag ? 'Auftrag' : 'Befehl'} gibt es in diesem Einsatz nicht.
          </p>
          <Taste onClick={platz.close}>Hinweis schließen</Taste>
        </div>
      )}
      {alte.length > 0 && renderAlterStand()}
      {hinweis && (
        <div className="ll-listenseite-zeile">
          <p role="status">{hinweis}</p>
          <Taste onClick={adresse.clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      {isSeiten && abgeschlossene.showNeueste && (
        <ZuDenNeuesten show={thenRunde(abgeschlossene.showNeueste)} isOhneNetz={ohneNetz} />
      )}
      {renderListe()}
    </div>
  );

  const renderFormular = () => {
    if (erteilen.isEntwerfen)
      return <BefehlEntwerfen key="entwerfen" einsatzId={einsatzId} isOhneNetz={ohneNetz} />;
    if (erteilen.offen === null) return null;
    if (erteilen.offen !== 'frei' && !herkunft) {
      const query = eintragId === null ? meldungQuery : eintragQuery;
      return (
        <Akte
          key={`laedt-${erteilen.offen}`}
          titel="Neuer Auftrag"
          kopf={null}
          fuss={null}
          ersetztHaupt
        >
          <Zustandszeile
            zustand={query.isError ? 'nichtGeladen' : 'laedt'}
            text={eintragId === null ? 'Meldung' : 'Eintrag'}
          />
        </Akte>
      );
    }
    return (
      <NeuerAuftrag
        key={`erteilen-${erteilen.offen}-${start.runde}`}
        einsatzId={einsatzId}
        herkunft={herkunft}
        behalten={start.werte}
        onNeu={beginRunde}
        auftraege={quellen.auftraege === 'laden' ? undefined : laufende}
        jetzt={uhr}
        isOhneNetz={ohneNetz}
        darfVormerken={
          darfFremdeModule && !!einsatz && darfZielmodulSchreiben(einsatz, 'etb', freigaben)
        }
        openAuftrag={adresse.openAuftrag}
        onErteilt={erteilte.addErteilten}
      />
    );
  };

  const renderAkte = () => {
    if (isOhneAuftrag || isOhneBefehl) return null;
    if (auftragId !== null)
      return (
        <AuftragAkte
          key={`auftrag-${auftragId}`}
          einsatzId={einsatzId}
          auftrag={offen.auftrag}
          zustand={offen.zustand}
          fehler={offen.fehler}
          onErneut={offen.erneut}
          uhr={standUhr}
          getBearbeiter={bearbeiterVon}
          recht={recht}
          schritte={schritte}
          grundVonZeile={zeilenSchritte.grundVon(auftragWeg(auftragId))}
          vonZeile={vollzug?.id === auftragId ? vollzug.geoeffnet : null}
          onVonZeile={() => setVollzug(null)}
        />
      );
    if (befehlId === null) return null;
    return (
      <BefehlAkte
        key={`befehl-${befehlId}`}
        einsatzId={einsatzId}
        offen={offenerBefehl}
        geltende={befehl && findGeltende(befehle, befehl)}
        onFassung={(id) => adresse.openBefehl(id, { ersetzt: true })}
        uhr={standUhr}
        isOhneNetz={ohneNetz}
        recht={recht}
        schritte={befehlSchritte}
        grundVonZeile={zeilenSchritte.grundVon(befehlWeg(befehlId))}
      />
    );
  };

  return (
    <Seite
      {...auftraegeAngaben(
        {
          onClick: () => adresse.openErteilen('frei'),
          gesperrt: erteilen.gesperrt,
          laeuft: erteilen.isLadend,
          ruhig: adresse.offen !== null || erteilen.offen !== null || erteilen.isEntwerfen,
        },
        {
          onWahl: adresse.openEntwerfen,
          gesperrt: erteilen.isLadend ? 'lädt' : (erteilen.gesperrt ?? recht.gesperrt),
        },
      )}
      inhalt={inhalt}
      adresse={platz}
      zeile={adresse.offen ?? undefined}
      platz={renderFormular() ?? renderAkte()}
    />
  );
}
