import { useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { EinsatzAnzeigeProvider } from '../../anzeige/AnzeigeKonventionenContext';
import { isNichtGeladen, ohneStand } from '../../api/abrufZustand';
import { useCommandPalette } from '../../command-palette/CommandPaletteProvider';
import { useDruckModus } from '../../components/druck/useDruckModus';
import { UebungsBand } from '../../components/instrument/Uebung';
import { RAHMEN_RANG, useRahmenObenStapel } from '../../components/rahmenOben';
import { sprungzielInhalt } from '../../components/SprungZumInhalt';
import { isAmHandy, useViewport } from '../../components/useViewport';
import EinsatzInhalt, { EinsatzNichtGeladen } from '../../einsatz/EinsatzInhalt';
import HelferAlarmLinkAuftrag from '../../einsatz/HelferAlarmLinkAuftrag';
import HelferWartenBand from '../../einsatz/HelferWartenBand';
import { darfErfassungBeantragen, darfLeitungsaktion, hatRecht } from '../../einsatz/schreibrecht';
import SpiegelBand from '../../einsatz/spiegel/SpiegelBand';
import { istKeyFreigegeben, modulAusPfad } from '../../einsatz/modulRegistry';
import { BisherigContext, NeuerRahmenContext, type NeuerRahmen } from '../../einsatz/neuerRahmen';
import { useEinsatzRahmen } from '../../einsatz/useEinsatzRahmen';
import { merkeModulBesuch } from '../../einsatz/zuletztModule';
import { ErinnerungAnlegenProvider } from '../../erinnerung/ErinnerungAnlegen';
import {
  EntwurfsDateienContext,
  useEigeneEntwurfsDateien,
} from '../../etb/entwuerfe/useEntwurfsDateien';
import FuehrungHinweisband from '../../instanz/FuehrungHinweisband';
import IosPushHubBand from '../../instanz/IosPushHubBand';
import { useOhneVerbindung } from '../../offline/verbindung';
import HelferAlarmDialog from '../../pages/einstellungen/HelferAlarmDialog';
import { einsatzEinstellungenPfad, regiePfad } from '../../routing/deeplinks';
import { RAHMEN_ATTRIBUT } from '../../theme/randkante';
import { istEingabefeld } from '../../alarm/useEingangshinweis';
import { QuittungProvider, Taste, TastenRuheContext, Zustandszeile } from '../bausteine';
import { loadLebenslinieSchrift } from '../schrift';
import '../grund.css';
import { EtbGerippe } from '../etb/EtbGerippe';
import { KraefteGerippe } from '../kraefte/KraefteGerippe';
import { AuftraegeGerippe } from '../auftraege/AuftraegeGerippe';
import { BetroffeneGerippe } from '../betroffene/BetroffeneGerippe';
import { MeldungenGerippe } from '../meldungen/MeldungenGerippe';
import { UeberblickGerippe } from '../ueberblick/UeberblickGerippe';
import { SchritteProvider } from '../kraefte/SchritteContext';
import { AlarmeProvider } from './AlarmeContext';
import { AlarmPlatz } from './AlarmPlatz';
import { Alarmzeile } from './Alarmzeile';
import { AnmeldungEndet } from './AnmeldungEndet';
import { Bereiche, BereicheAmHandschuh } from './Bereiche';
import { Einsatzmenue } from './Einsatzmenue';
import { Kopf } from './Kopf';
import { Modulblatt } from './Modulblatt';
import { MehrAmHandy } from './MehrAmHandy';
import {
  bereichVon,
  buildBereiche,
  currentPunkt,
  isNeueSeite,
  type BereichKey,
} from './navigation';
import { Ortszeile } from './Ortszeile';
import {
  EintragenContext,
  type Eintragen as EintragenWert,
  type EintragenVorgabe,
} from './eintragenKontext';
import { Eintragen, Schreibzeile } from './Schreibzeile';
import { isZu, planeUnten } from './schreibzeileKern';
import { useIsPlatzStatt, useOpenAkte } from './PlatzContext';
import { SeitenAnkunft, SeiteProvider, useAngemeldeteSeite, useIsAlteSeite } from './SeiteContext';
import { Umstaende } from './Umstaende';
import { Unten } from './Unten';
import { useAblehnungen } from './useAblehnungen';
import { useBlaetter } from './useBlaetter';
import { hasText, type SchreibStand, type ZeitRoh } from './useSchreibzeile';
import { lichtImRahmen, useUmstaende } from './useUmstaende';
import { useRaeumeVerlassene } from './useZeitlinie';
import { Zeitlinie } from './Zeitlinie';
import { hasZeitlinie } from './zeitlinieKern';
import './Rahmen.css';

/** Das Gerippe der neuen Seite an dieser Adresse; vor einer alten steht deren eigenes. */
const buildGerippe: NeuerRahmen['gerippe'] = (ort) => {
  if (!isNeueSeite(ort)) return null;
  const modul = modulAusPfad(ort.pathname)?.key;
  if (modul === 'meldungen') return <MeldungenGerippe sicht="meldungen" />;
  if (modul === 'etb') return <EtbGerippe />;
  if (modul === 'lagemeldungen') return <MeldungenGerippe sicht="lage" />;
  if (modul === 'auftraege') return <AuftraegeGerippe />;
  if (modul === 'personen') return <BetroffeneGerippe />;
  if (modul === 'ueberblick') return <UeberblickGerippe />;
  return <KraefteGerippe />;
};

/** Die Haupttaste einer neuen Seite, die am Handy beim Daumen steht (`SeitenTaste.isUnten`). */
function HauptUnten() {
  const haupt = useAngemeldeteSeite()?.haupt;
  if (!haupt?.isUnten || haupt.gesperrt) return null;
  return (
    <Taste haupt={!haupt.ruhig} laeuft={haupt.laeuft} onClick={haupt.onClick}>
      {haupt.text}
    </Taste>
  );
}

/** Sagt der Seite, wer sie trägt. Ein Bauteil für sich, damit sein Wert erst mit seinen Teilen wechselt. */
function SeitenRahmen({
  isHandy,
  hauptPlatz,
  titel,
  children,
}: {
  isHandy: boolean;
  hauptPlatz: HTMLElement | null;
  titel: string | undefined;
  children: ReactNode;
}) {
  const wert = useMemo<NeuerRahmen>(
    () => ({ gerippe: buildGerippe, handy: isHandy ? { hauptPlatz, titel } : null }),
    [isHandy, hauptPlatz, titel],
  );
  const isImDruck = useDruckModus();
  return (
    <NeuerRahmenContext value={wert}>
      {/* Auf Papier hat die Seite die bisherige Gestalt, auch gedruckt aus dem neuen Rahmen. Was am Handy
          anders angeordnet ist, bleibt es. */}
      <BisherigContext value={isImDruck}>{children}</BisherigContext>
    </NeuerRahmenContext>
  );
}

/** Stellt `useEintragen`. Der Wert wechselt nur mit der Frage, ob hier jemand eintragen darf. */
function EintragenProvider({
  isMoeglich,
  onOpen,
  children,
}: {
  isMoeglich: boolean;
  onOpen: EintragenWert['open'];
  children: ReactNode;
}) {
  // Eine Quittung ruft es, wenn längst eine andere Seite offen ist.
  const jetzt = useRef(onOpen);
  useLayoutEffect(() => {
    jetzt.current = onOpen;
  });
  const wert = useMemo<EintragenWert | null>(
    () => (isMoeglich ? { open: (vorgabe) => jetzt.current(vorgabe) } : null),
    [isMoeglich],
  );
  return <EintragenContext value={wert}>{children}</EintragenContext>;
}

/**
 * Trägt die Seite sich am Handy? Eine Bildschirmtastatur kann das Fenster eines Tablets quer so niedrig machen
 * wie ein Handy. Baute die Seite sich dafür um, verlöre das Feld, in das gerade jemand tippt, Text und Fokus.
 * Darum zählt eine Höhe nicht, die bei offener Eingabe unterschritten wird, bis das Fenster wieder hoch ist.
 */
function useIsSeiteAmHandy({ istSchmal }: { istSchmal: boolean }, isHandy: boolean): boolean {
  const [stand, setStand] = useState({ isHandy, isSeite: isHandy });
  let jetzt = stand;
  if (stand.isHandy !== isHandy || (istSchmal && !stand.isSeite)) {
    jetzt = {
      isHandy,
      isSeite: isHandy && (istSchmal || !istEingabefeld(document.activeElement)),
    };
    setStand(jetzt);
  }
  return jetzt.isSeite;
}

/**
 * Der neue Einsatzrahmen: Übungsband, Kopf, Bänder, Ortszeile, Seite, am unteren Rand die Zeitlinie,
 * die Schreibzeile mit der Quittung und die Bereiche.
 * Gewählt und nachgeladen wird er nur von `einsatz/EinsatzRahmenWahl`.
 *
 * Die Seite steht neben jeder Wurzel `.ll`, nicht darin: sie erbte sonst Schrift und Größe
 * (`lebenslinie/AGENTS.md`). Dasselbe gilt für die alten Bänder.
 */
export default function Rahmen({ einsatzId }: { einsatzId: number }) {
  useOhneBalken();
  const isNeu = isNeueSeite(useLocation());
  const entwurfsDateien = useEigeneEntwurfsDateien();
  return (
    <SeiteProvider isNeu={isNeu}>
      <EntwurfsDateienContext value={entwurfsDateien}>
        <RahmenMitSeite einsatzId={einsatzId} />
      </EntwurfsDateienContext>
    </SeiteProvider>
  );
}

/**
 * Schaltet am Dokument Randkanten und Großbuchstaben ab (`theme/randkante.ts`), auch für Dialoge und
 * Blätter außerhalb des Rahmens. Vor jedem Layout-Effekt, damit nichts darunter noch mit Kante misst.
 */
function useOhneBalken() {
  useInsertionEffect(() => {
    const html = document.documentElement;
    html.setAttribute(RAHMEN_ATTRIBUT, 'neu');
    return () => html.removeAttribute(RAHMEN_ATTRIBUT);
  }, []);
}

/** Der klebende Kopf: unter dem Übungsband, und seine Höhe zählt für alles, was darunter klebt. */
function useKlebenderKopf() {
  const { ref: mess, oben } = useRahmenObenStapel<HTMLDivElement>(true, RAHMEN_RANG.kopfUnterBand);
  const [kopf, setKopf] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => mess(kopf), [mess, kopf]);
  useLayoutEffect(() => {
    if (kopf) kopf.style.top = `${oben}px`;
  }, [kopf, oben]);
  return setKopf;
}

function RahmenMitSeite({ einsatzId }: { einsatzId: number }) {
  const kern = useEinsatzRahmen(einsatzId, { isLebenslinie: true });
  const { einsatz, freigaben, freigabenQuery, modul, benutzer, modulZaehler } = kern;
  const isAlteSeite = useIsAlteSeite();
  const { licht: gewaehlt, hand } = useUmstaende();
  const licht = lichtImRahmen(gewaehlt, isAlteSeite);
  const { pathname } = useLocation();
  const viewport = useViewport();
  const { istSchmal, istRechner } = viewport;
  const isHandy = isAmHandy(viewport);
  const isSeiteAmHandy = useIsSeiteAmHandy(viewport, isHandy);
  const isOhneVerbindung = useOhneVerbindung();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const palette = useCommandPalette();
  const rahmen = useRef<HTMLDivElement>(null);
  const kopf = useKlebenderKopf();
  const { blatt, toggle, open, close } = useBlaetter(rahmen);
  const openAkte = useOpenAkte();
  const isPlatzStatt = useIsPlatzStatt();
  const [schreibStand, setSchreibStand] = useState<SchreibStand>('leer');
  const ablehnungen = useAblehnungen();
  const zeitRest = useRef<ZeitRoh>({});
  /** Was eine Seite oder die Quittung von „Eintragen“ will, bis die Zeile es übernimmt. */
  const [schreibAuftrag, setSchreibAuftrag] = useState<EintragenVorgabe | null>(null);
  const [hasHelferAlarm, setHasHelferAlarm] = useState(false);
  const [hauptPlatz, setHauptPlatz] = useState<HTMLElement | null>(null);
  useRaeumeVerlassene(einsatzId);
  useEffect(() => {
    void loadLebenslinieSchrift();
  }, []);

  if (isNichtGeladen(kern.einsatzQuery)) {
    return <EinsatzNichtGeladen einsatzQuery={kern.einsatzQuery} />;
  }

  const bereiche = buildBereiche({
    einsatzId,
    benutzerId: benutzer?.id,
    freigaben,
    zaehler: modulZaehler,
    vorrat: isOhneVerbindung ? queryClient : null,
  });
  const aktuell = bereichVon(kern.bereich);
  const punkt = currentPunkt(bereiche, modul);
  const offen = blatt?.art === 'module' ? (blatt.bereich ?? aktuell) : null;
  const isZeitlinienSeite = hasZeitlinie(pathname);
  const { isMitLinie, ort } = planeUnten({
    hand,
    istSchmal,
    istRechner,
    istNiedrigerAls: viewport.istNiedrigerAls,
    // Am Handy steht nur, was kommt.
    hasLinie: isZeitlinienSeite && !(istSchmal && einsatz?.abgeschlossen_at),
    hasEintragen:
      isZeitlinienSeite &&
      istKeyFreigegeben('etb', freigaben) &&
      darfErfassungBeantragen(einsatz, 'etb'),
  });
  /** Am Handy steht eine Akte statt der Seite: Zeitlinie, „Eintragen“ und Bereiche weichen (`Rahmen.css`). */
  const isPlatzHandy = isPlatzStatt && isHandy;
  const isHandschuhAmHandy = istSchmal && hand === 'handschuh';
  /**
   * Quer ist die Höhe knapp und Breite da: Dort steht die Haupttaste neben den Bereichen. Mit
   * Handschuh steht sie vor ihnen in derselben Reihe, eine zweite nähme zu viel Höhe.
   */
  const hauptOrt = !isHandy
    ? null
    : isHandschuhAmHandy
      ? 'reihe'
      : viewport.istNiedrigerAls(500) && viewport.abBreite('sm')
        ? 'leiste'
        : 'linie';
  const isEintragenOffen = blatt?.art === 'eintragen';
  const isStaendig = ort === 'reihe' && !isZu(modul?.key);
  // Am Tablet nimmt die Zeile den Platz der Linie. Ist er zu schmal oder fehlt er, geht ein Blatt auf.
  const isReiheStattLinie = ort === 'leiste' && isMitLinie && viewport.abBreite('lg');
  const hasReihe = ort === 'reihe' || (isReiheStattLinie && isEintragenOffen);

  const toggleModule = (knopf: HTMLElement, bereich: BereichKey = aktuell) =>
    toggle('module', knopf, bereich);
  const go = (pfad: string, modulKey?: string) => {
    // Vor dem Wechsel: Gemerkt wird, was jemand gewählt hat (`einsatz/zuletztModule.ts`).
    if (benutzer && modulKey) merkeModulBesuch(benutzer.id, einsatzId, modulKey);
    close();
    navigate(pfad);
  };

  // Eine Akte der offenen Seite geht in deren Platz auf: Filter und Rollstand der Liste bleiben.
  const openSache = (pfad: string) => {
    if (!openAkte(pfad)) go(pfad);
  };
  const showAlarme = () => {
    const knopf = rahmen.current?.querySelector<HTMLElement>('[data-ll-oeffnet="alarme"]');
    if (knopf && blatt?.art !== 'alarme') toggle('alarme', knopf);
  };

  const openEintragen = (vorgabe: EintragenVorgabe = {}) => {
    const knopf = rahmen.current?.querySelector<HTMLElement>('[data-ll-oeffnet="eintragen"]');
    // Am Rechner steht sie ständig, und es gibt keinen Knopf.
    if (knopf) open('eintragen', knopf);
    setSchreibAuftrag(vorgabe);
  };

  const eintragen = (wo: typeof ort) =>
    wo !== null &&
    wo === ort &&
    !isStaendig && (
      <Eintragen
        ort={wo}
        stand={schreibStand}
        isOffen={isEintragenOffen}
        isSchliessen={ort === 'reihe' || isReiheStattLinie}
        onBlatt={toggle}
      />
    );

  // Je Ort eine eigene Stelle im Baum: Die Tabfolge bleibt die sichtbare Folge. Sie weicht, solange
  // etwas mit eigener gefüllter Taste offen ist.
  const haupt = (wo: typeof hauptOrt) =>
    wo === hauptOrt && (
      <div
        ref={setHauptPlatz}
        className="ll-rahmen-haupt"
        data-ort={wo}
        data-weicht={isEintragenOffen || blatt?.art === 'alarme' ? '' : undefined}
      >
        <HauptUnten />
      </div>
    );

  const bereicheProps = { bereiche, aktuell, offen, onNavigate: go, onBlatt: toggleModule };
  const ueberblick = bereiche.flatMap((b) => b.punkte).find((p) => p.key === 'ueberblick');
  const einrichtung = einsatzEinstellungenPfad(einsatzId);
  const darfHelfer = einsatz !== undefined && darfLeitungsaktion(einsatz, 'incident:helpers');

  return (
    <EinsatzAnzeigeProvider einsatzId={einsatzId}>
      <QuittungProvider>
        <EintragenProvider isMoeglich={ort !== null} onOpen={openEintragen}>
          <SchritteProvider einsatzId={einsatzId}>
            <TastenRuheContext value={hasText(schreibStand) && (isStaendig || isEintragenOffen)}>
              <AlarmeProvider
                einsatzId={einsatzId}
                freigaben={freigaben}
                onNavigate={openSache}
                onBlatt={showAlarme}
              >
                <ErinnerungAnlegenProvider
                  einsatzId={einsatzId}
                  einsatz={einsatz}
                  freigaben={freigaben}
                >
                  <div ref={rahmen} className="ll-rahmen">
                    <UebungsBand
                      einsatz={einsatz}
                      flach={isHandy ? 'handy' : 'breit'}
                      ohneTrenner
                      regie={
                        einsatz && hatRecht(einsatz, 'incident:exercise')
                          ? regiePfad(einsatzId)
                          : undefined
                      }
                    />
                    <div ref={kopf} className="ll-rahmen-oben">
                      <Kopf
                        einsatzId={einsatzId}
                        kern={kern}
                        licht={licht}
                        hand={hand}
                        isHandy={istSchmal}
                        offen={blatt?.art ?? null}
                        onBlatt={toggle}
                        eintragen={eintragen('kopf')}
                      >
                        {istRechner && <Bereiche ort="kopf" {...bereicheProps} />}
                      </Kopf>
                      <Alarmzeile
                        einsatzId={einsatzId}
                        licht={licht}
                        hand={hand}
                        isHandy={istSchmal}
                      />
                      <AnmeldungEndet ort="kopf" licht={licht} hand={hand} />
                      {blatt?.art === 'umstaende' && (
                        <Umstaende
                          knopf={blatt.knopf}
                          isAlteSeite={isAlteSeite}
                          onSchliessen={close}
                        />
                      )}
                      {blatt?.art === 'einsatz' && einsatz && (
                        <Einsatzmenue
                          knopf={blatt.knopf}
                          licht={licht}
                          hand={hand}
                          einsatz={einsatz}
                          modul={modul?.key ?? null}
                          onNavigate={go}
                          onSchliessen={close}
                        />
                      )}
                      {blatt && offen && (
                        <Modulblatt
                          key={offen}
                          knopf={blatt.knopf}
                          licht={licht}
                          hand={hand}
                          bereiche={bereiche}
                          form={!istSchmal ? 'alle' : isHandschuhAmHandy ? 'wahl' : 'einer'}
                          start={offen}
                          modul={punkt?.key ?? null}
                          einrichtung={einrichtung}
                          onHelferAlarm={darfHelfer ? () => setHasHelferAlarm(true) : undefined}
                          onNavigate={go}
                          onSchliessen={close}
                        >
                          {istSchmal && (
                            <MehrAmHandy
                              licht={licht}
                              funktion={einsatz?.meine_funktion}
                              onSuche={() => {
                                const knopf = blatt.knopf.current;
                                close();
                                palette.oeffne(knopf);
                              }}
                              onUmstaende={() => toggle('umstaende', blatt.knopf.current!)}
                              onSchliessen={close}
                            />
                          )}
                        </Modulblatt>
                      )}
                    </div>
                    {einsatz?.fuehrung?.offen && <FuehrungHinweisband einsatz={einsatz} />}
                    {einsatz?.ios_push_hub_gesperrt?.length ? (
                      <IosPushHubBand einsatz={einsatz} />
                    ) : null}
                    {einsatz && <HelferWartenBand einsatz={einsatz} />}
                    <AnmeldungEndet ort="seite" licht={licht} hand={hand} />
                    {ohneStand(freigabenQuery) && (
                      <div className="ll ll-rahmen-freigaben" data-licht={licht} data-hand={hand}>
                        <Zustandszeile zustand="nichtGeladen" text="Modulfreigaben" />
                        <Taste onClick={() => void freigabenQuery.refetch()}>Erneut abrufen</Taste>
                      </div>
                    )}
                    <SpiegelBand einsatz={einsatz} />
                    <Ortszeile
                      licht={licht}
                      hand={hand}
                      bereiche={bereiche}
                      aktuell={aktuell}
                      modul={punkt}
                      isBlattOffen={offen !== null}
                      onBlatt={toggleModule}
                      onNavigate={go}
                      einrichtung={einrichtung}
                    />
                    <main {...sprungzielInhalt} className="ll-rahmen-inhalt">
                      {!isAlteSeite && (
                        <div className="ll ll-rahmen-grund" data-licht={licht} data-hand={hand} />
                      )}
                      <SeitenRahmen
                        isHandy={isSeiteAmHandy}
                        hauptPlatz={hauptPlatz}
                        titel={punkt?.text}
                      >
                        <EinsatzInhalt
                          einsatzId={einsatzId}
                          kern={kern}
                          nachSeite={<SeitenAnkunft />}
                        />
                      </SeitenRahmen>
                      {blatt?.art === 'alarme' && (
                        <AlarmPlatz
                          einsatzId={einsatzId}
                          einsatz={einsatz}
                          knopf={blatt.knopf}
                          licht={licht}
                          hand={hand}
                          onNavigate={openSache}
                          onSchliessen={close}
                        />
                      )}
                    </main>
                    <Unten
                      licht={licht}
                      hand={hand}
                      platz={
                        isPlatzHandy && !isEintragenOffen
                          ? 'eigen'
                          : hasReihe
                            ? 'reihe'
                            : isMitLinie
                              ? 'linie'
                              : 'eigen'
                      }
                      onOeffnen={openSache}
                    >
                      {isMitLinie && !(isReiheStattLinie && isEintragenOffen) && (
                        <Zeitlinie
                          einsatz={einsatz}
                          freigaben={freigaben}
                          isGescheitert={ohneStand(freigabenQuery)}
                          isHandy={istSchmal}
                          licht={licht}
                          hand={hand}
                          blatt={blatt}
                          onBlatt={toggle}
                          onNavigate={openSache}
                          onSchliessen={close}
                        />
                      )}
                      {haupt('linie')}
                      {eintragen('linie')}
                      {einsatz && ort && (
                        <Schreibzeile
                          einsatz={einsatz}
                          ablehnungen={ablehnungen}
                          zeitRest={zeitRest}
                          form={hasReihe ? 'reihe' : 'blatt'}
                          isStaendig={isStaendig}
                          knopf={isEintragenOffen ? blatt.knopf : null}
                          licht={licht}
                          hand={hand}
                          auftrag={schreibAuftrag}
                          onAuftrag={() => setSchreibAuftrag(null)}
                          onStand={setSchreibStand}
                          onSchliessen={close}
                        />
                      )}
                      {eintragen('reihe')}
                      {haupt('reihe')}
                      {istRechner ? null : isHandschuhAmHandy ? (
                        <BereicheAmHandschuh
                          ueberblick={
                            ueberblick && !ueberblick.gesperrt
                              ? { pfad: ueberblick.pfad, isAktuell: modul?.key === 'ueberblick' }
                              : null
                          }
                          bereiche={bereiche}
                          aktuell={aktuell}
                          isOffen={offen !== null}
                          onNavigate={(pfad) => go(pfad, 'ueberblick')}
                          onBlatt={toggleModule}
                        >
                          {eintragen('leiste')}
                        </BereicheAmHandschuh>
                      ) : (
                        <Bereiche
                          ort="unten"
                          isKurz={istSchmal || hand === 'handschuh'}
                          {...bereicheProps}
                        />
                      )}
                      {haupt('leiste')}
                      {!istRechner && !isHandschuhAmHandy && eintragen('leiste')}
                    </Unten>
                  </div>
                  {einsatz && <HelferAlarmLinkAuftrag einsatz={einsatz} />}
                  {/* Am Rahmen, nicht im Blatt: Schließt das Blatt, bleibt der Dialog. */}
                  {darfHelfer && (
                    <HelferAlarmDialog
                      einsatzId={einsatzId}
                      offen={hasHelferAlarm}
                      onSchliessen={() => setHasHelferAlarm(false)}
                    />
                  )}
                </ErinnerungAnlegenProvider>
              </AlarmeProvider>
            </TastenRuheContext>
          </SchritteProvider>
        </EintragenProvider>
      </QuittungProvider>
    </EinsatzAnzeigeProvider>
  );
}
