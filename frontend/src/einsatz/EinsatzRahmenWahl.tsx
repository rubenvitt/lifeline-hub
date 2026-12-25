import { lazy, Suspense, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'antd';
import { useNavigate, useParams } from 'react-router';
import { meldeClientFehler } from '../api/clientFehler';
import { ladeEinsatz, listeEinsaetze } from '../api/einsaetze';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinsatzAnzeige } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';
import Stapel from '../components/instrument/Stapel';
import { SeitenSkeleton } from '../components/SeitenZustand';
import { sprungzielInhalt } from '../components/SprungZumInhalt';
import { einsaetzePfad, parseRouteId } from '../routing/deeplinks';
import { isUebung } from './einsatzart';
import { EinsatzNichtGeladen } from './EinsatzInhalt';
import EinsatzLayout from './EinsatzLayout';
import { isNichtGeladen } from '../api/abrufZustand';

/** So lange darf der neue Rahmen laden, danach steht der alte. */
const RAHMEN_FRIST_MS = 10_000;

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

/**
 * Lädt der neue Rahmen nicht (Netz weg oder zu langsam, neue Version ausgerollt), steht für dieses
 * Laden der Seite der alte: er liegt im Startbündel, und im Einsatz geht die Arbeit weiter. Muster
 * wie im `SpiegelBand`; geworfen ersetzte die Fehlergrenze der Wurzel die ganze App, und „Neu
 * laden“ führte ohne Netz wieder dorthin. Der Server erfährt es wie von der Fehlergrenze.
 */
const NeuerRahmen = lazy<ComponentType<{ einsatzId: number }>>(() =>
  importRahmen().catch((fehler: unknown) => {
    void meldeClientFehler(fehler, window.location.pathname);
    return { default: EinsatzLayout };
  }),
);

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

/** Ein vorgehaltener Stand, soweit er entscheiden darf: Er belegt nie, dass es eine Übung ist. */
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
 * nächsten Laden im alten. Nur ohne Netz (Abruf angehalten) zählt der vorgehaltene Einsatz.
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
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: schalter && chooseNeu(benutzer, einsatzId, vorgehalten) === undefined,
  });
  const neu = chooseNeu(
    benutzer,
    einsatzId,
    einsatzQuery.isFetching || einsatzQuery.isError
      ? onlyEcht(einsatzQuery.data)
      : einsatzQuery.data,
  );

  if (neu === false) return <EinsatzLayout />;
  if (neu === undefined) {
    return isNichtGeladen(einsatzQuery) ? (
      <EinsatzNichtGeladen einsatzQuery={einsatzQuery} />
    ) : (
      <RahmenGerippe />
    );
  }
  return (
    <Suspense fallback={<RahmenGerippe />}>
      <NeuerRahmen einsatzId={einsatzId} />
    </Suspense>
  );
}

/**
 * Das Gerippe kann bei totem Netz lange stehen, und Kopf und Navigation fehlen noch: Der Rückweg
 * geht auch dann, denn die Einsatzliste liegt im Startbündel und zeigt ohne Netz ihren
 * vorgehaltenen Stand. Den Grund setzt es selbst, sonst wäre der Schirm nachts so lange weiß.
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
        <SeitenSkeleton />
        <div>
          <Button onClick={() => void navigate(einsaetzePfad())}>Zur Einsatzliste</Button>
        </div>
      </Stapel>
    </main>
  );
}
