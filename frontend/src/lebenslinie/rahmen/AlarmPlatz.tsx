import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { entsperreAlarmTon, spieleAlarmTon } from '../../alarm/alarmTon';
import { BENACHRICHTIGUNG_ARTEN, istOrgArt } from '../../alarm/benachrichtigungKatalog';
import { EINGANG_ARTEN, setzeStumm, useStummeArten } from '../../alarm/eingaengeStumm';
import { pushKanal } from '../../alarm/pushKanal';
import type { DesktopZustand } from '../../alarm/useAlarmBetrieb';
import {
  markVerlaufGelesen,
  useBenachrichtigungVerlauf,
} from '../../alarm/useBenachrichtigungVerlauf';
import { useMeldeImArbeitsplatz } from '../../alarm/arbeitsplatzAlarm';
import { useQuittiereNachNutzer } from '../../alarm/useBenachrichtigungen';
import { useHinweisText } from '../../alarm/useHinweisText';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { isNichtGeladen } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type {
  BenachrichtigungAnzeige,
  BenachrichtigungVerlauf,
  EinsatzAnzeige,
  TakeoverReference,
} from '../../api/types';
import { NOCH_DRAN_MINUTEN } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { spiegelGrund } from '../../components/nurAnsicht';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import type { ModulKey } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben, hatModulrecht } from '../../einsatz/schreibrecht';
import {
  saveBenachrichtigungQuittiertOfflineCapable,
  saveEingaengeGelesenOfflineCapable,
} from '../../offline/schreiben';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useVorgemerkteSchreibaktionen } from '../../offline/useVorgemerkteSchreibaktionen';
import { useOhneVerbindung } from '../../offline/verbindung';
import { BENACHRICHTIGUNGEN_PFAD } from '../../routing/deeplinks';
import { handleLinkKlick } from '../../routing/linkModifier';
import { Klappe, Stand, Taste, Verweis, Zustandszeile } from '../bausteine';
import { useAlarmeImRahmen } from './AlarmeContext';
import {
  AlarmSeit,
  AlarmText,
  BEARBEITER_UNBEKANNT,
  UNWETTER_ABGESCHALTET,
  WARNSTAND_UNBEKANNT,
  WerWann,
} from './AlarmSatz';
import { RahmenPlatz } from './RahmenPlatz';
import type { Alarm } from './useAlarme';
import type { Hand, Licht } from './useUmstaende';
import './AlarmPlatz.css';

/** Mehr gleiche Alarme als so viele stehen in einer Zeile mit Zahl. */
const GLEICHE_EINZELN = 5;

/** Das Modul, dessen Schreibrecht der Server für eine Übernahme verlangt (`src/uebernahme`). */
const MODUL: Record<TakeoverReference['reference_type'], ModulKey> = {
  meldung: 'meldungen',
  auftrag: 'auftraege',
  abloesung: 'abloesung',
  person: 'personen',
};

interface AlarmPlatzProps {
  einsatzId: number;
  einsatz: EinsatzAnzeige | undefined;
  knopf: RefObject<HTMLElement | null>;
  licht: Licht;
  hand: Hand;
  onNavigate: (pfad: string) => void;
  onSchliessen: () => void;
}

/** Das Blatt „Alarme und Eingänge“ im Seitenplatz: Neben ihm wird weiter gearbeitet. */
export function AlarmPlatz({
  einsatzId,
  einsatz,
  knopf,
  licht,
  hand,
  onNavigate,
  onSchliessen,
}: AlarmPlatzProps) {
  const eingaenge = useEingaenge(einsatzId);
  return (
    <RahmenPlatz
      art="alarme"
      knopf={knopf}
      titel="Alarme und Eingänge"
      kopf={
        <>
          <Zahl />
          <TonGestoert />
        </>
      }
      licht={licht}
      hand={hand}
      onSchliessen={onSchliessen}
    >
      <AlarmListe einsatz={einsatz} />
      <Ton />
      <Eingaenge onNavigate={onNavigate} {...eingaenge} />
      <StummJeArt />
      <div>
        <Verweis ziel={BENACHRICHTIGUNGEN_PFAD}>Einstellen, was sich meldet</Verweis>
      </div>
    </RahmenPlatz>
  );
}

const BROWSERHINWEISE: Record<DesktopZustand, string> = {
  erlaubt: 'an',
  aus: 'aus',
  blockiert: 'im Browser blockiert',
  'nicht-verfuegbar': 'nicht verfügbar',
};

const TON = { bereit: 'an', blockiert: 'gesperrt', prueft: 'wird geprüft' };

/** Neben „Schließen“, damit am niedrigen Tablet der erste Alarm samt Tasten ins Bild passt. */
function Zahl() {
  const { zahl } = useAlarmeImRahmen();
  if (zahl === 0) return null;
  return (
    <p className="ll-alarme-titel">
      {zahl} {zahl === 1 ? 'Alarm' : 'Alarme'} offen
    </p>
  );
}

/** Ohne Ton ruft kein Alarm: Das steht oben, auch wenn die Tasten unter den Alarmen liegen. */
function TonGestoert() {
  const { isStumm, status } = useAlarmeImRahmen().ton;
  if (!isStumm && status !== 'blockiert') return null;
  return <Stand art="beachten">Ton {isStumm ? 'stumm' : 'gesperrt'}</Stand>;
}

/** Womit sich dieses Gerät meldet. Es steht unter den Alarmen: Deren Tasten gehen vor. */
function Ton() {
  const { ton, desktop } = useAlarmeImRahmen();
  const isBereit = !ton.isStumm && ton.status === 'bereit';
  const isBlockiert = desktop.zustand === 'blockiert';
  return (
    <section className="ll-alarme-teil" aria-label="Dieses Gerät">
      <div className="ll-alarme-tasten">
        <span>Ton {ton.isStumm ? 'stumm' : TON[ton.status]}</span>
        {isBereit && (
          <Taste
            onClick={() =>
              void entsperreAlarmTon().then((s) => s === 'bereit' && spieleAlarmTon('alarm'))
            }
          >
            Ton prüfen
          </Taste>
        )}
        <Taste onClick={() => void ton.umschalten()}>
          {isBereit ? 'Stumm schalten' : 'Ton einschalten'}
        </Taste>
      </div>
      <div className="ll-alarme-tasten">
        <Stand art={isBlockiert ? 'beachten' : 'ruhig'}>
          Browserhinweise {BROWSERHINWEISE[desktop.zustand]}
        </Stand>
        {desktop.zustand === 'aus' && (
          <Taste onClick={desktop.aktivieren}>Browserhinweise einschalten</Taste>
        )}
      </div>
    </section>
  );
}

/**
 * Die Reihenfolge steht, solange das Blatt offen ist: Übernimmt jemand oder kommt ein Alarm dazu,
 * rückt keine Taste weg. Neues kommt unten an.
 */
function useFesteReihe(offen: readonly Alarm[]): readonly Alarm[] {
  const [reihe, setReihe] = useState<readonly string[]>([]);
  const neue = offen.filter((a) => !reihe.includes(a.id));
  // Schon im ersten Durchlauf ganz, sonst hielte der Riegel das Öffnen für einen Wechsel.
  const alle = neue.length > 0 ? [...reihe, ...neue.map((a) => a.id)] : reihe;
  if (alle !== reihe) setReihe(alle);
  return alle.flatMap((id) => offen.find((a) => a.id === id) ?? []);
}

/**
 * Gleiche Alarme als Gruppe, wenn es mehr als {@link GLEICHE_EINZELN} sind, sonst jeder für sich.
 * Ob eine Art gruppiert steht, entscheidet ihr erstes Bild und gilt, solange das Blatt offen ist:
 * Kommt einer dazu oder geht einer, klappt nichts unter dem Finger zu oder auf.
 */
function useGruppen(alarme: readonly Alarm[]): readonly { art?: string; alarme: Alarm[] }[] {
  const [isGruppe, setIsGruppe] = useState<ReadonlyMap<string, boolean>>(new Map());
  const jeArt = new Map<string, Alarm[]>();
  for (const a of alarme) jeArt.set(a.art, [...(jeArt.get(a.art) ?? []), a]);
  const neue = [...jeArt].filter(([art]) => !isGruppe.has(art));
  if (neue.length > 0)
    setIsGruppe(
      new Map([...isGruppe, ...neue.map(([art, g]) => [art, g.length > GLEICHE_EINZELN] as const)]),
    );
  return alarme.flatMap((a) => {
    if (!isGruppe.get(a.art)) return [{ alarme: [a] }];
    const gruppe = jeArt.get(a.art)!;
    return gruppe[0] === a ? [{ art: a.art, alarme: gruppe }] : [];
  });
}

/** Wie viele einer Gruppe jemand hat, ohne sie aufzuklappen. */
function gruppenZusatz(alarme: readonly Alarm[]): string {
  if (alarme.some((a) => a.isBearbeiterUnbekannt)) return BEARBEITER_UNBEKANNT;
  return `${alarme.filter((a) => a.uebernahme).length} übernommen`;
}

function AlarmListe({ einsatz }: { einsatz: EinsatzAnzeige | undefined }) {
  const { offen, zahl, zustand, standUm, isUnwetterAbgeschaltet, reload } = useAlarmeImRahmen();
  const isOhneNetz = useOhneVerbindung();
  const { zeitKurz } = useAnzeigeKonventionen();
  const alarme = useFesteReihe(offen);
  const gruppen = useGruppen(alarme);
  const haupt = gruppen.find((g) => !g.art && !g.alarme[0].uebernahme)?.alarme[0];
  const liste = useRef<HTMLElement>(null);
  const riegel = useBestaetigungsRiegel();

  // Geht oder kommt ein Eintrag, eine Taste oder eine Zeile darüber, rückt eine andere Taste unter
  // den Finger: 400 ms nimmt nichts an.
  const reihe = [
    zustand,
    isOhneNetz,
    ...alarme.map((a) => [a.id, !!a.uebernahme, a.isGesehen, a.isBearbeiterUnbekannt]),
  ].join();
  const gezeigt = useRef(reihe);
  const gedrueckt = useRef<Element | null>(null);
  useEffect(() => {
    if (gezeigt.current !== reihe) riegel.angefragt();
    gezeigt.current = reihe;
    // Ging die gedrückte Taste mit, stünde der Fokus sonst auf der Seite.
    if (!gedrueckt.current || gedrueckt.current.isConnected) return;
    gedrueckt.current = null;
    if (document.activeElement === document.body)
      liste.current?.closest<HTMLElement>('.ll-akte')?.focus({ preventScroll: true });
  });

  return (
    <section
      ref={liste}
      className="ll-alarme-teil"
      aria-label="Alarme"
      onClickCapture={(e) => {
        if (riegel.gesperrt()) {
          e.preventDefault();
          e.stopPropagation();
        } else gedrueckt.current = (e.target as Element).closest('button');
      }}
    >
      {zustand === 'laedt' && (
        <Zustandszeile zustand="laedt" text={zahl > 0 ? 'Weitere Alarme' : 'Alarme'} />
      )}
      {zustand === 'nichtGeladen' && (
        <Stoerung text="Alarme nicht abrufbar" isOhneNetz={isOhneNetz} onReload={reload} />
      )}
      {zustand === 'alt' && (
        <Stoerung
          text={`Stand ${zeitKurz(alsBackendZeit(datenstandAufServeruhr(standUm)))}, nicht aktuell`}
          isOhneNetz={isOhneNetz}
          onReload={reload}
        />
      )}
      {zustand === 'warnstandUnbekannt' && (
        <Stoerung text={WARNSTAND_UNBEKANNT} isOhneNetz={isOhneNetz} onReload={reload} />
      )}
      {zustand === 'aktuell' && zahl === 0 && <p className="ll-alarme-neben">Kein Alarm.</p>}
      {gruppen.length > 0 && (
        <ul className="ll-alarme-liste">
          {gruppen.map((g) =>
            !g.art ? (
              <Eintrag
                key={g.alarme[0].id}
                alarm={g.alarme[0]}
                einsatz={einsatz}
                isHaupt={g.alarme[0] === haupt}
              />
            ) : (
              <li key={g.art}>
                <Klappe titel={g.art} zahl={g.alarme.length} zusatz={gruppenZusatz(g.alarme)}>
                  <ul className="ll-alarme-liste">
                    {g.alarme.map((a) => (
                      <Eintrag key={a.id} alarm={a} einsatz={einsatz} isHaupt={false} />
                    ))}
                  </ul>
                </Klappe>
              </li>
            ),
          )}
        </ul>
      )}
      {zahl > alarme.length && (
        <p className="ll-alarme-neben">{zahl - alarme.length} weitere stehen hier nicht.</p>
      )}
      {/* Ohne Internet (LLH-2680): kein Zeichen an der Zahl, aber das Blatt sagt es. */}
      {isUnwetterAbgeschaltet && (
        <p className="ll-alarme-neben" data-lfh="unwetter-abgeschaltet">
          {UNWETTER_ABGESCHALTET}
        </p>
      )}
    </section>
  );
}

/** Ein unbekannter Stand: gelb, mit dem Weg zum nächsten Versuch, nie als Ruhe. */
function Stoerung({
  text,
  isOhneNetz,
  onReload,
}: {
  text: string;
  isOhneNetz: boolean;
  onReload: () => void;
}) {
  return (
    <div className="ll-alarme-stoerung" role="status">
      <Stand art="beachten">{text}</Stand>
      {isOhneNetz ? (
        <span>Neue Alarme kommen erst mit Netz.</span>
      ) : (
        <Taste onClick={onReload}>Erneut abrufen</Taste>
      )}
    </div>
  );
}

/**
 * Warum Übernehmen, „Noch dran“ und „Abgeben“ gesperrt sind; `null`, wenn es sie hier nicht gibt.
 */
function findSperre(
  { bezuege }: Alarm,
  einsatz: EinsatzAnzeige | undefined,
  isOhneNetz: boolean,
): { grund?: string } | null {
  if (bezuege.length === 0 || !einsatz) return null;
  const modul = MODUL[bezuege[0].reference_type];
  if (!hatModulrecht(einsatz, modul)) return null;
  if (einsatz.spiegel) return { grund: spiegelGrund(einsatz.spiegel) };
  if (!darfImEinsatzSchreiben(einsatz, modul)) return null;
  return isOhneNetz ? { grund: 'geht nur mit Netz' } : {};
}

function Eintrag({
  alarm,
  einsatz,
  isHaupt,
}: {
  alarm: Alarm;
  einsatz: EinsatzAnzeige | undefined;
  isHaupt: boolean;
}) {
  const { open, see, take, extend, giveBack } = useAlarmeImRahmen();
  const isOhneNetz = useOhneVerbindung();
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const sperre = findSperre(alarm, einsatz, isOhneNetz);
  const { uebernahme, zuletzt, isGesehen, gesehenAt } = alarm;
  const isFrei = alarm.frei.length > 0;
  const eigene = [uebernahme, zuletzt].find((u) => u?.meine);

  const run = async (was: string, handlung: () => Promise<void>) => {
    if (laeuft) return;
    setLaeuft(was);
    setFehler(null);
    await handlung().catch((e: unknown) =>
      setFehler(fehlerText(e, 'Nicht gespeichert, bitte noch einmal.')),
    );
    setLaeuft(null);
  };

  return (
    <li className="ll-alarm">
      <Stand art="handeln" inArbeit={!!uebernahme}>
        {uebernahme ? <WerWann uebernahme={uebernahme} /> : 'Alarm'}
      </Stand>
      <p className="ll-alarm-satz">
        <AlarmText alarm={alarm} />, <AlarmSeit alarm={alarm} />
      </p>
      {(gesehenAt || uebernahme) && (
        <p className="ll-alarme-neben">
          {gesehenAt && (
            <>
              von mir gesehen <ZeitAnzeige wert={gesehenAt} rolle="kurz" />
            </>
          )}
          {gesehenAt && uebernahme && ', '}
          {uebernahme && (
            <>
              übernommen bis <ZeitAnzeige wert={uebernahme.bis} rolle="kurz" />
            </>
          )}
        </p>
      )}
      {alarm.isBearbeiterUnbekannt && (
        <p className="ll-alarme-neben">
          {BEARBEITER_UNBEKANNT}
          {zuletzt && (
            <>
              , zuletzt <WerWann uebernahme={zuletzt} />
            </>
          )}
        </p>
      )}
      {alarm.ende && !uebernahme && !(sperre && isFrei) && (
        <p className="ll-alarme-neben">{alarm.ende}</p>
      )}
      <div className="ll-alarme-tasten">
        <Taste haupt={isHaupt} onClick={() => open(alarm)}>
          Öffnen
        </Taste>
        {sperre && isFrei && (
          <Taste
            gesperrt={sperre.grund}
            laeuft={laeuft === 'take'}
            onClick={() => void run('take', () => take(alarm))}
          >
            Ich übernehme das
          </Taste>
        )}
        {eigene && sperre && !sperre.grund && (
          <Taste
            laeuft={laeuft === 'back'}
            onClick={() => void run('back', () => giveBack(eigene))}
          >
            Abgeben
          </Taste>
        )}
        {!isGesehen && <Taste onClick={() => see(alarm)}>Gesehen</Taste>}
      </div>
      {eigene && sperre && (
        <NochDran
          laeuft={laeuft}
          gesperrt={sperre.grund}
          onExtend={(minuten) => run(`${minuten}`, () => extend(eigene, minuten))}
        />
      )}
      {fehler && (
        <p className="ll-alarm-fehler" role="alert">
          {fehler}
        </p>
      )}
    </li>
  );
}

function NochDran({
  laeuft,
  gesperrt,
  onExtend,
}: {
  laeuft: string | null;
  gesperrt: string | undefined;
  onExtend: (minuten: (typeof NOCH_DRAN_MINUTEN)[number]) => void;
}) {
  if (gesperrt) return <p className="ll-alarme-neben">Noch dran, Abgeben: {gesperrt}</p>;
  return (
    <div className="ll-alarme-tasten ll-alarme-dran" role="group" aria-label="Noch dran">
      <span aria-hidden="true">Noch dran</span>
      {NOCH_DRAN_MINUTEN.map((m) => (
        <Taste key={m} laeuft={laeuft === `${m}`} onClick={() => onExtend(m)}>
          {m} min
        </Taste>
      ))}
    </div>
  );
}

/** Ein Alarm, dessen Ursache weg ist. Ungesehen steht er unter „Neu“, oben fehlt er. */
const isVorbei = (n: BenachrichtigungAnzeige) => n.stufe === 'alarm' && !!n.erledigt_at;

/** Der Verlauf ohne die Alarme, die oben offen stehen; ein Hinweis zur selben Sache bleibt. */
function useEingaenge(einsatzId: number) {
  const { offen, hinweise } = useAlarmeImRahmen();
  const qc = useQueryClient();
  const { benutzer } = useAuth();
  const verlauf = useBenachrichtigungVerlauf(einsatzId);
  const quittiere = useQuittiereNachNutzer(einsatzId);
  const melde = useMeldeImArbeitsplatz();
  const [laeuft, setLaeuft] = useState(false);
  const [hasFehler, setHasFehler] = useState(false);
  const vorgemerkt =
    useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'eingaenge_gelesen').length > 0;

  const alarme = new Set(offen.map((a) => a.id));
  const alle = verlauf.data?.eintraege ?? [];
  const eintraege = alle.filter(
    (n) => n.stufe !== 'alarm' || !alarme.has(`${n.bezug_typ}-${n.bezug_id}`),
  );
  const isNeu = (n: BenachrichtigungAnzeige) => !n.quittiert_at && n.stufe !== 'still';
  const neu = eintraege.filter(isNeu);
  const isUngelesen = neu.some((n) => n.stufe === 'hinweis');

  const readAll = () => {
    hinweise.forEach((h) => (h.gelesen ?? h.ausblenden)());
    // „Alle gelesen“ lässt am Server jeden Alarm stehen, auch einen, der vorbei ist.
    neu.filter(isVorbei).forEach((n) => quittiere(n.id));
    if (!benutzer || !isUngelesen) return;
    const bis = Math.max(...alle.map((n) => n.id));
    const queryKey = einsatzKeys.benachrichtigungVerlauf(einsatzId);
    setLaeuft(true);
    setHasFehler(false);
    // Der Server meldet damit nur den jüngsten Eingang, und einen schon gelesenen meldet er nicht mehr.
    // „Aufgenommen in …“ geht deshalb einzeln voraus: Die Alarmzone anderer Fenster behielte es sonst.
    const org = neu.filter((n) => istOrgArt(n.art));
    Promise.allSettled(
      org.map((n) => saveBenachrichtigungQuittiertOfflineCapable(benutzer.id, einsatzId, n.id)),
    )
      .then((einzelne) => {
        // Danach gälte auch der abgelehnte als gelesen, und niemand könnte es noch einmal versuchen.
        const abgelehnt = einzelne.find((e) => e.status === 'rejected');
        if (abgelehnt) throw abgelehnt.reason;
        return saveEingaengeGelesenOfflineCapable(benutzer.id, einsatzId, bis);
      })
      .then(
        (zustand) => {
          // Gespeichert oder vorgemerkt: die anderen Fenster sofort (LLH-2728).
          melde.gesehen(
            einsatzId,
            org.map((n) => n.id),
          );
          melde.gelesen(einsatzId, bis);
          if (zustand === 'gesendet') return qc.invalidateQueries({ queryKey });
          replaceDaten<BenachrichtigungVerlauf>(qc, queryKey, (alt) =>
            markVerlaufGelesen(alt, bis),
          );
        },
        () => setHasFehler(true),
      )
      .finally(() => setLaeuft(false));
  };
  return {
    verlauf,
    neu,
    canRead: isUngelesen || hinweise.length > 0 || neu.some(isVorbei),
    quittiere,
    frueher: eintraege.filter((n) => !isNeu(n)),
    hinweise,
    laeuft,
    hasFehler,
    vorgemerkt,
    readAll,
  };
}

function Eingaenge({
  onNavigate,
  verlauf,
  neu,
  frueher,
  hinweise,
  canRead,
  quittiere,
  laeuft,
  hasFehler,
  vorgemerkt,
  readAll,
}: ReturnType<typeof useEingaenge> & Pick<AlarmPlatzProps, 'onNavigate'>) {
  const isOhneNetz = useOhneVerbindung();
  const isUnbekannt = isNichtGeladen(verlauf);
  const isAlt = useAlarmeImRahmen().isAlt(verlauf);
  const zeile = (n: BenachrichtigungAnzeige) => (
    <Eingang
      key={n.id}
      eingang={n}
      onOpen={() => {
        if (!n.quittiert_at) quittiere(n.id);
        onNavigate(n.pfad);
      }}
    />
  );
  return (
    <section className="ll-alarme-teil" aria-label="Eingänge">
      <h4 className="ll-alarme-titel">Neu</h4>
      {/* Hier und nicht im Fuß des Blatts: Der nähme dem ersten Alarm am niedrigen Tablet den Platz. */}
      {canRead && (
        <div className="ll-alarme-tasten">
          <Taste laeuft={laeuft} onClick={readAll}>
            Eingänge gelesen
          </Taste>
          <span className="ll-alarme-neben">offene Alarme bleiben</span>
        </div>
      )}
      {vorgemerkt && <p className="ll-alarme-neben">Offline vorgemerkt</p>}
      {hasFehler && (
        <p className="ll-alarm-fehler" role="alert">
          Nicht gespeichert, bitte noch einmal.
        </p>
      )}
      {isUnbekannt && (
        <div className="ll-alarme-stoerung" role="status">
          <Stand art="beachten">Eingänge nicht abrufbar</Stand>
          {!isOhneNetz && <Taste onClick={() => void verlauf.refetch()}>Erneut abrufen</Taste>}
        </div>
      )}
      {!isUnbekannt && isAlt && <Zustandszeile zustand="alt" text="Eingänge" />}
      {!isUnbekannt && !verlauf.data && <Zustandszeile zustand="laedt" text="Eingänge" />}
      {neu.length + hinweise.length > 0 ? (
        <ul className="ll-alarme-liste" aria-label="Neu">
          {hinweise.map((h) => (
            <li key={h.schluessel}>
              <EingangLink pfad={h.pfad} zeit={h.seit} titel={h.titel} onOpen={h.oeffnen}>
                {h.beschreibung}
              </EingangLink>
            </li>
          ))}
          {neu.map(zeile)}
        </ul>
      ) : (
        !isUnbekannt &&
        !isAlt &&
        verlauf.data && <p className="ll-alarme-neben">Keine neuen Eingänge.</p>
      )}
      {frueher.length > 0 && (
        <Klappe titel="Früher">
          <ul className="ll-alarme-liste">{frueher.map(zeile)}</ul>
        </Klappe>
      )}
    </section>
  );
}

function Eingang({ eingang, onOpen }: { eingang: BenachrichtigungAnzeige; onOpen: () => void }) {
  const { titel, detail } = useHinweisText(eingang, !eingang.quittiert_at, 0, ', ');
  const art = eingang.stufe !== 'alarm' ? '' : isVorbei(eingang) ? 'Alarm vorbei: ' : 'Alarm: ';
  return (
    <li>
      <EingangLink
        pfad={eingang.pfad}
        zeit={eingang.erstellt_at}
        titel={`${art}${titel}`}
        onOpen={onOpen}
      >
        {detail}
      </EingangLink>
    </li>
  );
}

function EingangLink({
  pfad,
  zeit,
  titel,
  onOpen,
  children,
}: {
  pfad: string;
  zeit: string;
  titel: string;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <a className="ll-punkt" href={pfad} onClick={(e) => handleLinkKlick(e, onOpen)}>
      <span className="ll-punkt-text">
        {titel}
        {children && <span className="ll-punkt-neben">{children}</span>}
      </span>
      <span className="ll-punkt-zahl">
        <ZeitAnzeige wert={zeit} rolle="kurz" />
      </span>
    </a>
  );
}

/** Je Art ein Schalter. Er macht nur dieses Gerät leise: Gezählt und gezeigt wird weiter. */
function StummJeArt() {
  const stumm = useStummeArten();
  const { benutzer } = useAuth();
  return (
    <Klappe titel="Stumm auf diesem Gerät" zahl={stumm.length}>
      {EINGANG_ARTEN.map((art) => {
        const isStumm = stumm.includes(art);
        return (
          <button
            key={art}
            type="button"
            role="switch"
            aria-checked={isStumm}
            className="ll-punkt"
            onClick={() => {
              setzeStumm(art, !isStumm);
              if (benutzer) void pushKanal().abgleichen(benutzer.id);
            }}
          >
            <span className="ll-punkt-text">{BENACHRICHTIGUNG_ARTEN[art].name}</span>
            <span className="ll-punkt-zahl">{isStumm ? 'stumm' : 'meldet sich'}</span>
          </button>
        );
      })}
    </Klappe>
  );
}
