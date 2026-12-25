import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { EinsatzAnzeigeProvider } from '../../anzeige/AnzeigeKonventionenContext';
import { isNichtGeladen, ohneStand } from '../../api/abrufZustand';
import { useCommandPalette } from '../../command-palette/CommandPaletteProvider';
import { UebungsBand } from '../../components/instrument/Uebung';
import { RAHMEN_RANG, useRahmenObenStapel } from '../../components/rahmenOben';
import { useRahmenUntenQuelle } from '../../components/rahmenUnten';
import { sprungzielInhalt } from '../../components/SprungZumInhalt';
import { useViewport } from '../../components/useViewport';
import EinsatzInhalt, { EinsatzNichtGeladen } from '../../einsatz/EinsatzInhalt';
import HelferAlarmLinkAuftrag from '../../einsatz/HelferAlarmLinkAuftrag';
import HelferWartenBand from '../../einsatz/HelferWartenBand';
import { darfLeitungsaktion } from '../../einsatz/schreibrecht';
import SpiegelBand from '../../einsatz/spiegel/SpiegelBand';
import { modulAusPfad } from '../../einsatz/modulRegistry';
import { useEinsatzRahmen } from '../../einsatz/useEinsatzRahmen';
import { merkeModulBesuch } from '../../einsatz/zuletztModule';
import { ErinnerungAnlegenProvider } from '../../erinnerung/ErinnerungAnlegen';
import FuehrungHinweisband from '../../instanz/FuehrungHinweisband';
import IosPushHubBand from '../../instanz/IosPushHubBand';
import { useOhneVerbindung } from '../../offline/verbindung';
import HelferAlarmDialog from '../../pages/einstellungen/HelferAlarmDialog';
import { einsatzEinstellungenPfad } from '../../routing/deeplinks';
import { Taste, Zustandszeile } from '../bausteine';
import { loadLebenslinieSchrift } from '../schrift';
import '../grund.css';
import { AlarmeProvider } from './AlarmeContext';
import { AlarmPlatz } from './AlarmPlatz';
import { Alarmzeile } from './Alarmzeile';
import { AnmeldungEndet } from './AnmeldungEndet';
import { Bereiche, BereicheAmHandschuh } from './Bereiche';
import { Einsatzmenue } from './Einsatzmenue';
import { Kopf } from './Kopf';
import { Modulblatt } from './Modulblatt';
import { MehrAmHandy } from './MehrAmHandy';
import { bereichVon, buildBereiche, NEUE_MODULE, type BereichKey } from './navigation';
import { Ortszeile } from './Ortszeile';
import { useOpenAkte } from './PlatzContext';
import { SeitenAnkunft, SeiteProvider, useIsAlteSeite } from './SeiteContext';
import { Umstaende } from './Umstaende';
import { useBlaetter } from './useBlaetter';
import { lichtImRahmen, useUmstaende } from './useUmstaende';
import { Zeitlinie } from './Zeitlinie';
import { hasZeitlinie, minHoehe } from './zeitlinieKern';
import './Rahmen.css';

/**
 * Der neue Einsatzrahmen: Übungsband, Kopf, Bänder, Ortszeile, Seite, am unteren Rand die Zeitlinie
 * und die Bereiche.
 * Gewählt und nachgeladen wird er nur von `einsatz/EinsatzRahmenWahl`.
 *
 * Die Seite steht neben jeder Wurzel `.ll`, nicht darin: sie erbte sonst Schrift und Größe
 * (`lebenslinie/AGENTS.md`). Dasselbe gilt für die alten Bänder.
 */
export default function Rahmen({ einsatzId }: { einsatzId: number }) {
  const modul = modulAusPfad(useLocation().pathname);
  return (
    <SeiteProvider isNeu={modul !== null && NEUE_MODULE.has(modul.key)}>
      <RahmenMitSeite einsatzId={einsatzId} />
    </SeiteProvider>
  );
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
  const isOhneVerbindung = useOhneVerbindung();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const palette = useCommandPalette();
  const rahmen = useRef<HTMLDivElement>(null);
  const kopf = useKlebenderKopf();
  const unten = useRahmenUntenQuelle();
  const { blatt, toggle, close } = useBlaetter(rahmen);
  const openAkte = useOpenAkte();
  const [hasHelferAlarm, setHasHelferAlarm] = useState(false);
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
  const offen = blatt?.art === 'module' ? (blatt.bereich ?? aktuell) : null;
  const ab = minHoehe({ hand, istSchmal, istRechner });
  const isMitLinie =
    ab !== null &&
    !viewport.istNiedrigerAls(ab) &&
    hasZeitlinie(pathname) &&
    // Am Handy steht nur, was kommt.
    !(istSchmal && einsatz?.abgeschlossen_at);
  const isHandschuhAmHandy = istSchmal && hand === 'handschuh';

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

  const bereicheProps = { bereiche, aktuell, offen, onNavigate: go, onBlatt: toggleModule };
  const ueberblick = bereiche.flatMap((b) => b.punkte).find((p) => p.key === 'ueberblick');
  const einrichtung = einsatzEinstellungenPfad(einsatzId);
  const darfHelfer = einsatz !== undefined && darfLeitungsaktion(einsatz, 'incident:helpers');

  return (
    <EinsatzAnzeigeProvider einsatzId={einsatzId}>
      <AlarmeProvider
        einsatzId={einsatzId}
        freigaben={freigaben}
        onNavigate={openSache}
        onBlatt={showAlarme}
      >
        <ErinnerungAnlegenProvider einsatzId={einsatzId} einsatz={einsatz} freigaben={freigaben}>
          <div ref={rahmen} className="ll-rahmen">
            <UebungsBand einsatz={einsatz} flach />
            <div ref={kopf} className="ll-rahmen-oben">
              <Kopf
                einsatzId={einsatzId}
                kern={kern}
                licht={licht}
                hand={hand}
                isHandy={istSchmal}
                offen={blatt?.art ?? null}
                onBlatt={toggle}
              >
                {istRechner && <Bereiche ort="kopf" {...bereicheProps} />}
              </Kopf>
              <Alarmzeile licht={licht} hand={hand} isHandy={istSchmal} />
              <AnmeldungEndet ort="kopf" licht={licht} hand={hand} />
              {blatt?.art === 'umstaende' && (
                <Umstaende knopf={blatt.knopf} isAlteSeite={isAlteSeite} onSchliessen={close} />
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
                  modul={modul?.key ?? null}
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
            {einsatz?.ios_push_hub_gesperrt?.length ? <IosPushHubBand einsatz={einsatz} /> : null}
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
              modul={modul && { key: modul.key, text: modul.label }}
              isBlattOffen={offen !== null}
              onBlatt={toggleModule}
              onNavigate={go}
              einrichtung={einrichtung}
            />
            <main {...sprungzielInhalt} className="ll-rahmen-inhalt">
              {!isAlteSeite && (
                <div className="ll ll-rahmen-grund" data-licht={licht} data-hand={hand} />
              )}
              <EinsatzInhalt einsatzId={einsatzId} kern={kern} nachSeite={<SeitenAnkunft />} />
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
            {(isMitLinie || !istRechner) && (
              <div ref={unten} className="ll ll-rahmen-unten" data-licht={licht} data-hand={hand}>
                {isMitLinie && (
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
                  />
                ) : (
                  <Bereiche ort="unten" isKurz={istSchmal} {...bereicheProps} />
                )}
              </div>
            )}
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
    </EinsatzAnzeigeProvider>
  );
}
