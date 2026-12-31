import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zahlText } from '../../anzeige/zahl';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { abrufZustand, geladeneDaten, isStandVeraltet } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { ladeEinsatz, ladeModulFreigaben } from '../../api/einsaetze';
import { listeEinheiten } from '../../api/einheiten';
import { SEITENGROESSE, type EtbFilterWerte } from '../../api/etb';
import { einsatzKeys } from '../../api/queryKeys';
import type { EtbEintragAnzeige } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { darfErfassungBeantragen } from '../../einsatz/schreibrecht';
import { useDarfOriginalLaden } from '../../einsatz/useDarfOriginalLaden';
import { filterMerkmale } from '../../etb/filterMerkmale';
import { istUngelesen } from '../../etb/lesemarkeModell';
import { useEtbOrdnung } from '../../etb/ordnungStore';
import { etbListenFilter } from '../../etb/seitenfenster';
import { useEtbDokumente } from '../../etb/useEtbDokumente';
import {
  findMarkeEintrag,
  useEtbLesemarke,
  useEtbLesemarkeSetzen,
} from '../../etb/useEtbLesemarke';
import { useEtbListe, wechsleEtbOrdnung } from '../../etb/useEtbListe';
import { anfangDerNachtraege, useEtbNachtraege } from '../../etb/useEtbNachtraege';
import { useEtbSprung } from '../../etb/useEtbSprung';
import { useEtbZaehler } from '../../etb/useEtbZaehler';
import { hierGeschrieben, istGefiltert, type SystemBuendel } from '../../etb/zeitachseModell';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { useLetzteLagebesprechung } from '../../lagebesprechung/useLetzteLagebesprechung';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { etbDruckPfad, etbFilterPfad } from '../../routing/deeplinks';
import { rollSchluessel } from '../../routing/rollGedaechtnis';
import { etbTyp } from '../../theme/statusFarben';
import { Seite, Strom, Taste, useQuittung, type StromLage } from '../bausteine';
import { useEintragen } from '../rahmen/eintragenKontext';
import { EtbAbgelehnt } from './EtbAbgelehnt';
import { EtbAuftrag } from './EtbAuftrag';
import { EtbEintragOffen } from './EtbEintragOffen';
import { etbAngaben } from './EtbGerippe';
import { EtbLeiste } from './EtbLeiste';
import { EtbLesestand, MERKEN, neuSeitText } from './EtbLesestand';
import { EtbSchritte } from './EtbSchritte';
import { findUngelesenAb, keyVon, tagesKopf, type EtbPosten } from './etbPosten';
import { EtbZeile } from './EtbZeile';
import { buildErneutRecht, buildSchritteRecht } from './schritteRecht';
import { useEtbAdresse } from './useEtbAdresse';
import { useEtbStrom } from './useEtbStrom';
import { useNeuAuftrag } from './useNeuAuftrag';
import './EtbSeite.css';

/** Das Einsatztagebuch: der Strom der Einträge, Suche und Filter, die Lesemarke, die Schritte am Eintrag. */
export default function EtbSeite() {
  const einsatzId = Number(useParams().id);
  // Was offen ist, gesucht und angesteuert wird, gehört zu einem Einsatz.
  return <Tagebuch key={einsatzId} einsatzId={einsatzId} />;
}

/** Was je Verlaufseintrag offen war: Wer aus einem Auftrag zurückkommt, findet es wieder so. */
const offenJeOrt = new Map<string, string | null>();

function Tagebuch({ einsatzId }: { einsatzId: number }) {
  const { konventionen } = useAnzeigeKonventionen();
  const uhr = useUhr();
  const ohneNetz = useOhneVerbindung();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const melde = useQuittung();
  const eintragen = useEintragen();
  const hasEintragen = eintragen !== null;
  const darfFremdeModule = useGeraetDarf()('fremde-module');

  const adresse = useEtbAdresse(einsatzId);
  const { filter, change, replace } = adresse;
  const isGefiltert = istGefiltert(filter);
  const ordnung = useEtbOrdnung();
  const liste = useEtbListe(einsatzId, filter, ordnung);
  const { query, eintraege, zumKopf } = liste;

  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const { data: freigaben } = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  useNeuAuftrag(einsatzId, einsatz !== undefined);
  const isEinheitenFrei = istKeyFreigegeben('einheiten', freigaben);
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: isEinheitenFrei,
  });
  // `enabled: false` hält nur den Abruf an, der Stand bliebe im Cache.
  const einheiten = isEinheitenFrei ? geladeneDaten(einheitenQuery) : undefined;
  const dokumente = useEtbDokumente(einsatzId, istKeyFreigegeben('dokumente', freigaben));
  const darfOriginal = useDarfOriginalLaden(einsatzId);
  const letzteLb = useLetzteLagebesprechung(einsatzId);
  const nachtraege = useEtbNachtraege(einsatzId, filter, letzteLb);
  const zaehler = useEtbZaehler(einsatzId, filter);
  const bezug = {
    jetzt: uhr,
    zone: konventionen.zeitzone,
    letzteLb: letzteLb.von,
    darstellung: konventionen.zeitdarstellung,
  };

  const lesemarke = useEtbLesemarke(einsatzId, !!filter.ohne_system);
  const marke = geladeneDaten(lesemarke);
  // Die Marke steht über dem Strom oder darin: Käme sie nach ihm, rückte alles, was schon dasteht.
  // Nur beim Öffnen, und nicht länger als ein Versuch.
  const [isMarkeAbgewartet, setIsMarkeAbgewartet] = useState(false);
  const isMarkeUnterwegs =
    lesemarke.isPending && lesemarke.fetchStatus === 'fetching' && lesemarke.failureCount === 0;
  const abruf = abrufZustand(query);
  if (!isMarkeAbgewartet && abruf === 'daten' && !isMarkeUnterwegs) setIsMarkeAbgewartet(true);
  const zustand = abruf === 'daten' && !isMarkeAbgewartet ? 'laden' : abruf;
  const merken = useEtbLesemarkeSetzen(einsatzId, !!filter.ohne_system);
  const isLinieMoeglich = ordnung === 'nr' && !isGefiltert;

  // Ein Verweis hierher steht für sich, auch in einer Folge von Systemeinträgen.
  const [einzeln, setEinzeln] = useState<ReadonlySet<number>>(() => new Set());
  const {
    posten,
    vorgemerkt,
    grundeintrag,
    eigene,
    unterwegs,
    benutzerId,
    erfassen,
    abgelehntVerwerfen,
  } = useEtbStrom({
    einsatzId,
    filter,
    ordnung,
    konventionen,
    liste,
    dokumente,
    marke: isLinieMoeglich ? (marke?.gesichtet_lfd_nr ?? null) : null,
    einzeln,
  });

  const ort = rollSchluessel(useLocation());
  const [offen, setOffen] = useState<string | null>(() => offenJeOrt.get(ort) ?? null);
  useEffect(() => {
    offenJeOrt.set(ort, offen);
  }, [ort, offen]);
  const [ziel, setZiel] = useState<number | null>(null);
  /** Die Adresse vor dem Sprung, solange er unterwegs ist: Danach steht darin ein anderer Filter. */
  const vorSprung = useRef<EtbFilterWerte | null>(null);
  const show = (id: number) => {
    setZiel(id);
    setEinzeln((alt) => (alt.has(id) ? alt : new Set([...alt, id])));
    const key = keyVonEintrag(eintraege.find((e) => e.id === id));
    if (!key) return;
    setOffen(key);
    // Ein zweiter Sprung zum selben Eintrag ändert am Strom nichts, was ihn rollen ließe.
    if (ziel === id)
      document
        .querySelector(`[data-zeile="${CSS.escape(key)}"]`)
        ?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  };
  useEtbSprung({
    einsatzId,
    filter,
    ordnung,
    liste,
    onZiel: (id) => {
      vorSprung.current = null;
      show(id);
    },
    onEingeblendet: () => {
      vorSprung.current ??= filter;
      melde({ text: 'Systemeinträge eingeblendet, um den Eintrag zu zeigen.' });
    },
    onAusserhalb: (id) => {
      const vorher = vorSprung.current ?? filter;
      vorSprung.current = null;
      if (!isGefiltert) {
        melde({ text: 'Diesen Eintrag gibt es in diesem Tagebuch nicht.' });
        return false;
      }
      const ohne: EtbFilterWerte = filter.ohne_system ? { ohne_system: true } : {};
      navigate(etbFilterPfad(einsatzId, ohne, { eintrag: id }), { replace: true });
      melde({
        text: 'Der Eintrag passt nicht zum Filter. Der Filter ist aufgehoben.',
        handlung: { text: 'Filter wieder setzen', onClick: () => replace(vorher) },
      });
      return true;
    },
  });
  const [isFlaecheOffen, setIsFlaecheOffen] = useState(false);
  const zielEintrag = ziel === null ? undefined : eintraege.find((e) => e.id === ziel);

  // Eingetragen wird am Ende des Buchs. Liegt das nicht im Fenster, holt die Seite es, sobald der
  // Eintrag angenommen ist.
  const zuletztUnterwegs = useRef(unterwegs);
  const [wartetSeit, setWartetSeit] = useState<number | null>(null);
  useEffect(() => {
    const isNeu = [...unterwegs].some((id) => !zuletztUnterwegs.current.has(id));
    zuletztUnterwegs.current = unterwegs;
    if (isNeu) setWartetSeit(query.dataUpdatedAt);
  }, [unterwegs, query.dataUpdatedAt]);
  const hasNeuere = query.hasPreviousPage;
  useEffect(() => {
    if (wartetSeit === null || query.dataUpdatedAt === wartetSeit) return;
    setWartetSeit(null);
    if (hasNeuere) void zumKopf();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [wartetSeit, query.dataUpdatedAt]);

  const istNeu = useCallback(
    (e: EtbEintragAnzeige) =>
      istUngelesen(e, marke, { eigeneBenutzerId: benutzerId, ohneSystem: !!filter.ohne_system }),
    [marke, benutzerId, filter.ohne_system],
  );
  const neuSeit = neuSeitText(marke, konventionen);
  const ungelesenAb = useMemo(
    () =>
      isLinieMoeglich && neuSeit && marke
        ? findUngelesenAb(posten, istNeu, { marke, hasAeltere: query.hasNextPage })
        : null,
    [isLinieMoeglich, neuSeit, marke, posten, istNeu, query.hasNextPage],
  );
  const bis = marke?.hoechste_lfd_nr;
  const merke = () => {
    if (bis != null && !merken.isPending) merken.mutate(bis);
  };
  const goZurStelle = async () => {
    const erste = ordnung === 'zeit' ? [...eintraege].reverse().find(istNeu) : undefined;
    if (erste) {
      show(erste.id);
      return true;
    }
    const id = await findMarkeEintrag(einsatzId, marke!.gesichtet_lfd_nr!);
    if (id !== null) navigate(etbFilterPfad(einsatzId, filter, { eintrag: id }));
    return id !== null;
  };

  const kopfVon = useCallback(
    (p: EtbPosten) => tagesKopf(p, ordnung, konventionen),
    [ordnung, konventionen],
  );
  const isEigen = useCallback(
    (p: EtbPosten) => p.art === 'eintrag' && hierGeschrieben(p.eintrag, eigene, benutzerId),
    [eigene, benutzerId],
  );
  const isOffen = useCallback((p: EtbPosten) => keyVon(p) === offen, [offen]);
  const zeile = useCallback(
    (posten: EtbPosten, lage: Pick<StromLage, 'isOffen'>) => (
      <EtbZeile
        posten={posten}
        einsatzId={einsatzId}
        ordnung={ordnung}
        konventionen={konventionen}
        grundeintrag={posten.art === 'eintrag' ? grundeintrag(posten.eintrag) : null}
        dokumente={posten.art === 'eintrag' ? dokumente?.get(posten.eintrag.id) : undefined}
        begriff={filter.q}
        isOffen={lage.isOffen}
        isNeu={!isLinieMoeglich && posten.art === 'eintrag' && istNeu(posten.eintrag)}
      />
    ),
    [einsatzId, ordnung, konventionen, grundeintrag, dokumente, filter.q, isLinieMoeglich, istNeu],
  );
  const [auftragAus, setAuftragAus] = useState<EtbEintragAnzeige | null>(null);
  const berichtige = useCallback(
    (e: EtbEintragAnzeige) => eintragen?.open({ berichtigt: e }),
    [eintragen],
  );
  const offenerTeil = useCallback(
    (p: EtbPosten): ReactNode => {
      if (p.art === 'buendel') return <Systemfolge buendel={p} zeile={zeile} offen={offenerTeil} />;
      if (p.art !== 'eintrag')
        return (
          <p className="ll-etb-offen">
            Auf diesem Gerät eingetragen, {zeitKurz(p.puffer.erstellt_at, konventionen)}. Es hat
            noch keine Nummer
            {p.art === 'ausstehend' && !p.puffer.antrag && ' und wird von selbst gesendet'}.
          </p>
        );
      return (
        <EtbEintragOffen
          eintrag={p.eintrag}
          einsatzId={einsatzId}
          konventionen={konventionen}
          grundeintrag={grundeintrag(p.eintrag)}
          dokumente={dokumente?.get(p.eintrag.id)}
          darfOriginal={darfOriginal}
          begriff={filter.q}
        >
          <EtbSchritte
            eintrag={p.eintrag}
            einsatzId={einsatzId}
            konventionen={konventionen}
            recht={buildSchritteRecht(einsatz, freigaben, p.eintrag, {
              benutzerId: benutzerId ?? null,
              hasEintragen,
              darfFremdeModule,
            })}
            onBerichtigen={berichtige}
            onAuftrag={setAuftragAus}
          />
        </EtbEintragOffen>
      );
    },
    [
      zeile,
      konventionen,
      einsatzId,
      grundeintrag,
      dokumente,
      darfOriginal,
      filter.q,
      einsatz,
      freigaben,
      benutzerId,
      hasEintragen,
      darfFremdeModule,
      berichtige,
    ],
  );

  const erneut = buildErneutRecht(einsatz, hasEintragen);
  const darunter = useCallback(
    (p: EtbPosten): ReactNode =>
      p.art === 'abgelehnt' &&
      einsatz && (
        <EtbAbgelehnt
          puffer={p.puffer}
          einsatz={einsatz}
          konventionen={konventionen}
          darfSenden={erneut.darf}
          gesperrt={erneut.gesperrt}
          erfassen={erfassen}
          onVerwerfen={abgelehntVerwerfen}
        />
      ),
    [einsatz, konventionen, erneut.darf, erneut.gesperrt, erfassen, abgelehntVerwerfen],
  );

  const andere = ordnung === 'nr' ? 'zeit' : 'nr';
  const isAndereNieGeladen =
    ohneNetz &&
    qc.getQueryData(einsatzKeys.etbListe(einsatzId, etbListenFilter(filter, andere))) === undefined;
  const treffer = geladeneDaten(zaehler.treffer)?.gesamt;
  const gesamt = geladeneDaten(zaehler.gesamt)?.gesamt;
  const zahl =
    isGefiltert && treffer !== undefined && gesamt !== undefined
      ? `${zahlText(treffer)} von ${zahlText(gesamt)}`
      : null;
  const systemZahl = geladeneDaten(zaehler.mitSystem)?.je_typ.system;
  const standZeit = zeitKurz(datenstandAufServeruhr(query.dataUpdatedAt), konventionen);
  const isAlt = zustand === 'daten' && (ohneNetz || isStandVeraltet(query));
  const stand = isAlt ? `Stand ${standZeit}${ohneNetz ? ', ohne Netz' : ''}` : null;
  const reload = () => void Promise.all([query.refetch(), zaehler.treffer.refetch()]);
  const clear = () => replace(filter.ohne_system ? { ohne_system: true } : {});
  /** „Filter aufheben“ steht dann an der Stelle des Stroms. */
  const isOhneTreffer = zustand === 'daten' && !isAlt && posten.length === 0;
  const isNurLesen = einsatz !== undefined && !darfErfassungBeantragen(einsatz, 'etb');

  const saetze = [
    stand && ohneNetz && (
      <p key="stand" role="status">
        {stand}
      </p>
    ),
    isNurLesen && <p key="lesen">Nur lesen: {einsatzRechteGrund(einsatz, 'etb', 'record')}</p>,
    merken.isError && (
      <p key="merken" role="alert">
        Nicht gemerkt: {fehlerText(merken.error)}
      </p>
    ),
  ];
  const hinweise = (nach: () => void): ReactNode[] => [
    stand && !ohneNetz && (
      <div key="stand" className="ll-etb-hinweis">
        <p role="status">{stand}</p>
        <Taste laeuft={query.isFetching} laeuftText="Lädt" onClick={reload}>
          Erneut laden
        </Taste>
      </div>
    ),
    isGefiltert && (
      <div key="filter" className="ll-etb-hinweis">
        <p role="status">
          {[
            zahl,
            ...filterMerkmale(filter, {
              bezug,
              typWort: (typ) => etbTyp[typ].label,
              einheitName: (id) => einheiten?.find((e) => e.id === id)?.name,
            }),
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
        {!isOhneTreffer && (
          <Taste
            onClick={() => {
              clear();
              nach();
            }}
          >
            Filter aufheben
          </Taste>
        )}
      </div>
    ),
    nachtraege.length > 0 && letzteLb.von && (
      <div key="nachtraege" className="ll-etb-hinweis">
        <p>
          {nachtraege.length >= SEITENGROESSE
            ? '99+ Nachträge'
            : nachtraege.length === 1
              ? '1 Nachtrag'
              : `${nachtraege.length} Nachträge`}{' '}
          vor {zeitKurz(letzteLb.von, konventionen)} eingetragen
        </p>
        <Taste
          onClick={() => {
            change({ von: anfangDerNachtraege(nachtraege) });
            nach();
          }}
        >
          Zeigen
        </Taste>
      </div>
    ),
    neuSeit && zustand === 'daten' && ungelesenAb === null && (
      <EtbLesestand
        key="lesestand"
        text={neuSeit}
        onMerken={() => {
          merke();
          nach();
        }}
        zurStelle={
          marke?.gesichtet_lfd_nr == null
            ? undefined
            : async () => {
                const ok = await goZurStelle();
                if (ok) nach();
                return ok;
              }
        }
      />
    ),
  ];

  const renderStand = (): ReactNode => {
    if (zustand === 'laden') return <p role="status">Einträge werden geladen</p>;
    if (zustand === 'gesperrt')
      return (
        <p>
          Das Tagebuch ist für dieses Konto nicht freigegeben. Zugriff gibt es in den Einstellungen
          des Einsatzes.
        </p>
      );
    if (zustand === 'fehler')
      return ohneNetz ? (
        <p role="status">Einträge auf diesem Gerät nicht geladen, ohne Netz.</p>
      ) : (
        <>
          <p role="alert">Einträge nicht geladen: {fehlerText(query.error)}</p>
          <Taste laeuft={query.isFetching} laeuftText="Lädt" onClick={reload}>
            Erneut laden
          </Taste>
        </>
      );
    if (posten.length > 0) return null;
    if (isAlt) return <p>Im Stand von {standZeit} steht hier kein Eintrag.</p>;
    if (isGefiltert)
      return (
        <>
          <p>Kein Eintrag passt.</p>
          <Taste onClick={clear}>Filter aufheben</Taste>
        </>
      );
    return (
      <>
        <p>Noch kein Eintrag.{hasEintragen && ' Mit „Eintragen“ beginnt das Tagebuch.'}</p>
        {!!systemZahl && !!filter.ohne_system && (
          <Taste onClick={() => change({ ohne_system: undefined })}>Systemeinträge zeigen</Taste>
        )}
      </>
    );
  };

  const sichtbar = zustand === 'daten' ? posten : NICHTS;
  const satz = renderStand();
  return (
    <Seite
      {...etbAngaben([
        { text: 'Druckansicht', onWahl: () => navigate(etbDruckPfad(einsatzId, filter)) },
      ])}
      inhalt={
        <div className="ll-etb-seite">
          <EtbLeiste
            adresse={adresse}
            onAufheben={clear}
            filter={filter}
            jeTyp={geladeneDaten(zaehler.jeTyp)?.je_typ}
            systemZahl={systemZahl}
            ordnung={ordnung}
            onOrdnung={(neu) => wechsleEtbOrdnung(qc, einsatzId, filter, neu)}
            ordnungGesperrt={isAndereNieGeladen ? 'ohne Netz nicht geladen' : undefined}
            bezug={bezug}
            einheiten={einheiten}
            isOffen={isFlaecheOffen}
            onOffen={setIsFlaecheOffen}
            zahl={zahl}
            stand={stand}
            saetze={saetze}
            hinweise={hinweise}
          />
          {/* Vorgemerktes steht schon da, solange die Liste lädt; danach beginnt er am Ende. */}
          <div key={zustand} inert={isFlaecheOffen}>
            {satz && <div className="ll-etb-stand">{satz}</div>}
            {(sichtbar.length > 0 || vorgemerkt.length > 0) && (
              <Strom<EtbPosten>
                eintraege={sichtbar}
                keyVon={keyVon}
                kopfVon={kopfVon}
                zeile={zeile}
                offen={offenerTeil}
                isOffen={isOffen}
                darunter={darunter}
                onOeffnen={(p) => {
                  setZiel(null);
                  setOffen(offen === keyVon(p) ? null : keyVon(p));
                }}
                vorgemerkt={vorgemerkt}
                isEigen={isEigen}
                ungelesenAb={ungelesenAb}
                neuSeit={neuSeit ? { text: neuSeit, taste: MERKEN, onTaste: merke } : undefined}
                onAeltere={
                  zustand === 'daten' && query.hasNextPage
                    ? () => void query.fetchNextPage()
                    : undefined
                }
                onNeuere={
                  zustand === 'daten' && hasNeuere
                    ? () => void query.fetchPreviousPage()
                    : undefined
                }
                laedt={
                  query.isFetchingNextPage
                    ? 'aeltere'
                    : query.isFetchingPreviousPage
                      ? 'neuere'
                      : null
                }
                ansicht={JSON.stringify(liste.listenFilter)}
                ziel={keyVonEintrag(zielEintrag) ?? null}
              />
            )}
          </div>
          {auftragAus && (
            <EtbAuftrag
              einsatzId={einsatzId}
              eintrag={auftragAus}
              einheiten={einheiten}
              onZu={() => setAuftragAus(null)}
            />
          )}
        </div>
      }
    />
  );
}

const NICHTS: readonly EtbPosten[] = [];

const keyVonEintrag = (eintrag: EtbEintragAnzeige | undefined): string | undefined =>
  eintrag && (eintrag.client_id ?? `eintrag-${eintrag.id}`);

/** Eine aufgeklappte Folge von Systemeinträgen: Jeder steht für sich da und geht für sich auf. */
function Systemfolge({
  buendel,
  zeile,
  offen,
}: {
  buendel: SystemBuendel;
  zeile: (posten: EtbPosten, lage: Pick<StromLage, 'isOffen'>) => ReactNode;
  offen: (posten: EtbPosten) => ReactNode;
}) {
  const [offener, setOffener] = useState<string | null>(null);
  return (
    <ol className="ll-etb-folge">
      {buendel.zeilen.map((posten) => {
        const isOffen = posten.schluessel === offener;
        return (
          <li key={posten.schluessel}>
            <button
              type="button"
              aria-expanded={isOffen}
              onClick={() => setOffener(isOffen ? null : posten.schluessel)}
            >
              {zeile(posten, { isOffen })}
            </button>
            {isOffen && offen(posten)}
          </li>
        );
      })}
    </ol>
  );
}
