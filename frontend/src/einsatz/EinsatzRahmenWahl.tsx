import { useEffect, useEffectEvent, useRef, useState, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'antd';
import { useNavigate, useNavigationType, useParams } from 'react-router';
import { isNichtGeladen } from '../api/abrufZustand';
import { meldeClientFehler } from '../api/clientFehler';
import { ladeEinsatz, listeEinsaetze } from '../api/einsaetze';
import { FRAME_QUERY } from '../api/frameQuery';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinsatzAnzeige } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';
import Stapel from '../components/instrument/Stapel';
import { SeitenSkeleton } from '../components/SeitenZustand';
import { sprungzielInhalt } from '../components/SprungZumInhalt';
import { istVerbindungsfehler } from '../offline/verbindung';
import { einsaetzePfad, parseRouteId } from '../routing/deeplinks';
import { isUebung } from './einsatzart';
import { EinsatzNichtGeladen } from './EinsatzInhalt';
import EinsatzLayout from './EinsatzLayout';

/** So lange darf der neue Rahmen laden, danach steht der alte. */
const RAHMEN_FRIST_MS = 10_000;

/** So lange darf der Server schweigen, danach zählt auch eine nur vorgehaltene Übung. */
const SERVER_FRIST_MS = 3_000;

/**
 * Der Import des neuen Rahmens mit Frist: Bei totem Netz hängt er, statt zu scheitern. Wer zuerst
 * da ist, gilt; ein später eintreffender Chunk ändert nichts mehr.
 */
function importRahmen() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frist = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const fehler = new Error('Der neue Rahmen lädt zu lange');
      fehler.name = 'TimeoutError';
      reject(fehler);
    }, RAHMEN_FRIST_MS);
  });
  return Promise.race([import('../lebenslinie/rahmen/Rahmen'), frist]).finally(() =>
    clearTimeout(timer),
  );
}

type Rahmen = ComponentType<{ einsatzId: number }>;
/** Ein Import je Laden der Seite; sein Ergebnis gilt bis zum nächsten. */
let loading: Promise<Rahmen> | undefined;
let loaded: Rahmen | undefined;

/**
 * Lädt der neue Rahmen nicht (Netz weg oder zu langsam, neue Version ausgerollt), steht für dieses
 * Laden der Seite der alte: er liegt im Startbündel, und im Einsatz geht die Arbeit weiter. Muster
 * wie im `SpiegelBand`; geworfen ersetzte die Fehlergrenze der Wurzel die ganze App, und „Neu
 * laden“ führte ohne Netz wieder dorthin. Der Server erfährt es wie von der Fehlergrenze.
 */
function loadRahmen(): Promise<Rahmen> {
  loading ??= importRahmen()
    .then((modul): Rahmen => modul.default)
    .catch((fehler: unknown): Rahmen => {
      void meldeClientFehler(fehler, window.location.pathname);
      return EinsatzLayout;
    })
    .then((rahmen) => (loaded = rahmen));
  return loading;
}

/**
 * Der neue Rahmen, sobald er gebraucht wird und geladen ist. Kein `lazy`: Dessen `Suspense`-Ersatz
 * wäre ein zweites Gerippe, das seine Verzögerung von vorn begänne und dafür kurz verschwände.
 */
function useNeuerRahmen(isNeeded: boolean): Rahmen | undefined {
  const [rahmen, setRahmen] = useState(() => loaded);
  useEffect(() => {
    if (!isNeeded || rahmen) return;
    let aktiv = true;
    void loadRahmen().then((geladen) => {
      if (aktiv) setRahmen(() => geladen);
    });
    return () => {
      aktiv = false;
    };
  }, [isNeeded, rahmen]);
  return rahmen;
}

/**
 * Ein gekoppeltes Gerät hat kein Benutzerkonto dieser Art und bleibt beim alten Weg. `=== true`:
 * ein Server vor Migration 0487 nennt das Feld nicht, das gilt als aus.
 */
const hasSchalter = (benutzer: SitzungsBenutzer): boolean =>
  benutzer.neue_oberflaeche === true && benutzer.geraet == null;

/** Neue Oberfläche: Schalter des Benutzers an und der Einsatz eine Übung (Spec Lebenslinie, 9). */
export function isNeueOberflaeche(
  benutzer: SitzungsBenutzer | null,
  einsatz: EinsatzAnzeige | undefined,
): boolean {
  return benutzer != null && hasSchalter(benutzer) && isUebung(einsatz);
}

/**
 * Die getroffenen Wahlen, je Benutzer und Einsatz. Im Modul, damit eine Wahl genau bis zum nächsten
 * Laden der Seite gilt: Wechselte der Rahmen im Betrieb, baute React die Seite neu auf, und ein
 * angefangener Text wäre fort.
 */
const choices = new Map<string, boolean>();

/** `true` neu, `false` alt, `undefined` solange Benutzer oder Einsatz für die Entscheidung fehlt. */
function chooseNeu(
  benutzer: SitzungsBenutzer | null,
  einsatzId: number,
  einsatz: EinsatzAnzeige | undefined,
): boolean | undefined {
  if (!benutzer) return undefined;
  const key = `${benutzer.id}:${einsatzId}`;
  if (!choices.has(key) && (einsatz || !hasSchalter(benutzer))) {
    choices.set(key, isNeueOberflaeche(benutzer, einsatz));
  }
  return choices.get(key);
}

/** Ein vorgehaltener Stand, soweit er neben einem erreichbaren Server entscheiden darf. */
const onlyEcht = (einsatz: EinsatzAnzeige | undefined): EinsatzAnzeige | undefined =>
  isUebung(einsatz) ? undefined : einsatz;

/**
 * Wählt den Rahmen des Einsatzes: `EinsatzLayout` oder den neuen aus `lebenslinie/` (ADR-0196).
 * Ohne Schalter steht der alte sofort da, wie bisher; mit Schalter wartet ein Gerippe auf den
 * Einsatz, denn erst er sagt, ob es eine Übung ist.
 *
 * Die Einsatzart lässt sich ändern (Einsatzdaten), und Liste wie Einsatz können Stunden alt von der
 * Platte kommen. „Echt“ gilt deshalb sofort aus jedem vorgehaltenen Stand, „Übung“ erst aus der
 * Antwort des Servers. So führt ein veralteter Stand einen echten Einsatz nicht in den neuen
 * Rahmen, solange der Server erreichbar ist; umgekehrt steht eine Übung schlimmstenfalls bis zum
 * nächsten Laden im alten.
 *
 * Antwortet der Server nicht, zählt der vorgehaltene Einsatz auch als Übung: ohne Netz (Abruf
 * angehalten), nach dem ersten Fehlversuch an der Leitung oder wenn der Abruf 3 s hängt. Sonst
 * verlöre die Übung bei jedem Laden ohne Server ihren Rahmen. Ist der Einsatz inzwischen echt,
 * steht er so bis zum nächsten Laden im neuen; ein stehender Rahmen wechselt nie. Eine Ablehnung
 * des Servers (etwa 500) entscheidet nichts; solange nichts gewählt ist, steht dann die Sackgasse
 * mit „Erneut“, obwohl ein Serverfehler den Stand sonst stehen lässt (LLH-2673).
 *
 * Der Kern (`useEinsatzRahmen`) läuft nur im gewählten Rahmen, nie schon hier.
 */
export default function EinsatzRahmenWahl() {
  const einsatzId = parseRouteId(useParams().id);
  // Eine verbogene ID leitet `EinsatzLayout` auf die Einsatzliste.
  if (einsatzId == null) return <EinsatzLayout />;
  return <Wahl einsatzId={einsatzId} />;
}

function Wahl({ einsatzId }: { einsatzId: number }) {
  const { benutzer } = useAuth();
  // Derselbe Schlüssel wie im Kern: der gewählte Rahmen findet den Einsatz im Cache. Nach der Wahl
  // fragt nur noch er.
  const schalter = benutzer != null && hasSchalter(benutzer);
  // Nur mitlesen, nie abrufen: Wer von der Einsatzliste kommt, hat sie schon.
  const { data: liste } = useQuery({
    queryKey: globalKeys.einsaetze(),
    queryFn: listeEinsaetze,
    enabled: false,
  });
  const vorgehalten = onlyEcht(liste?.find((e) => e.id === einsatzId));
  const einsatzQuery = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: schalter && chooseNeu(benutzer, einsatzId, vorgehalten) === undefined,
  });
  const { data, error, failureReason, isError, isFetching } = einsatzQuery;
  const abgelehnt = isError && !istVerbindungsfehler(error);
  const isOverdue = useOverdue(isFetching && !abgelehnt, einsatzId);
  const antwortetNicht = isOverdue || istVerbindungsfehler(failureReason ?? error);
  const neu = chooseNeu(
    benutzer,
    einsatzId,
    antwortetNicht || !(isFetching || isError) ? data : onlyEcht(data),
  );

  const NeuerRahmen = useNeuerRahmen(neu === true);
  useFokusNachWechsel(einsatzId);

  // Je Einsatz ein eigener Rahmen, auch im alten: Zurück und Vor zwischen derselben Seite zweier
  // Einsätze hängten sonst nichts aus, und eine begonnene Eingabe ginge samt Formular mit.
  if (neu === false) return <EinsatzLayout key={einsatzId} />;
  // Ein Serverfehler lässt den vorgehaltenen Einsatz sonst stehen (LLH-2673); hier entscheidet er
  // nichts, und ohne Wahl gäbe es keinen Rahmen, der ihn zeigt: dann „Erneut“ statt Gerippe.
  if (neu === undefined && (isNichtGeladen(einsatzQuery) || abgelehnt)) {
    return <EinsatzNichtGeladen einsatzQuery={einsatzQuery} />;
  }
  // Je Einsatz ein eigener Rahmen: Sonst gingen gemerkte Alarme, offene Blätter und der Entwurf einer
  // Akte in den nächsten mit.
  return neu && NeuerRahmen ? (
    <NeuerRahmen key={einsatzId} einsatzId={einsatzId} />
  ) : (
    <RahmenGerippe />
  );
}

/** Der Name des Einsatzes im Kopf, im neuen wie im alten Rahmen. */
const NAME_IM_KOPF = [
  '[data-lfh="ll-rahmen-kopf"] [data-ll-oeffnet="einsatz"]',
  '[data-lfh="rahmen-kopf"] [data-lfh="kopf-einsatzname"] button',
].join(', ');

/**
 * Mit dem Rahmen des vorigen Einsatzes geht der Knopf, der den Fokus hatte. Wer gewählt hat, steht
 * danach wieder am Namen des Einsatzes; nach „Zurück“ bleibt der Fokus, wo der Browser ihn lässt.
 * Lädt der Einsatz noch, steht im alten Kopf statt des Namens ein Kreisel: Dann holt ihn das
 * nächste Zeichnen, solange niemand den Fokus woanders hingesetzt hat.
 */
function useFokusNachWechsel(einsatzId: number) {
  const isZurueck = useNavigationType() === 'POP';
  const vorher = useRef(einsatzId);
  const isOffen = useRef(false);
  const focusName = useEffectEvent(() => {
    if (!isOffen.current) return;
    if (isZurueck || document.activeElement !== document.body) {
      isOffen.current = false;
      return;
    }
    const name = document.querySelector<HTMLElement>(NAME_IM_KOPF);
    if (!name) return;
    isOffen.current = false;
    name.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (vorher.current === einsatzId) return;
    vorher.current = einsatzId;
    isOffen.current = true;
  }, [einsatzId]);
  useEffect(() => focusName());
}

/** Läuft der Abruf dieses Einsatzes schon länger als {@link SERVER_FRIST_MS}? */
function useOverdue(laeuft: boolean, einsatzId: number): boolean {
  const [overdueId, setOverdueId] = useState<number | null>(null);
  useEffect(() => {
    if (!laeuft) return;
    const timer = setTimeout(() => setOverdueId(einsatzId), SERVER_FRIST_MS);
    return () => {
      clearTimeout(timer);
      setOverdueId(null);
    };
  }, [laeuft, einsatzId]);
  return laeuft && overdueId === einsatzId;
}

/**
 * Das Gerippe kann bei totem Netz lange stehen, und Kopf und Navigation fehlen noch: Der Rückweg
 * geht auch dann, denn die Einsatzliste liegt im Startbündel und zeigt ohne Netz ihren
 * vorgehaltenen Stand. Den Grund setzt es selbst, sonst wäre der Schirm nachts so lange weiß.
 * Balken und Knopf erscheinen erst nach 120 ms, damit ein schnelles Laden nicht blitzt.
 */
function RahmenGerippe() {
  const navigate = useNavigate();
  return (
    <main
      {...sprungzielInhalt}
      data-testid="rahmen-gerippe"
      style={{
        minHeight: '100dvh',
        padding: 'var(--lfh-seiten-polsterung)',
        background: 'var(--lfh-grund)',
      }}
    >
      <Stapel abstand="md">
        <SeitenSkeleton verzoegert />
        <div className="lfh-verzoegert">
          <Button onClick={() => void navigate(einsaetzePfad())}>Zur Einsatzliste</Button>
        </div>
      </Stapel>
    </main>
  );
}
