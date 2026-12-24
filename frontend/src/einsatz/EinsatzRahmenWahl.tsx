import { lazy, Suspense, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { meldeClientFehler } from '../api/clientFehler';
import { ladeEinsatz } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';
import { SeitenSkeleton } from '../components/SeitenZustand';
import { sprungzielInhalt } from '../components/SprungZumInhalt';
import { parseRouteId } from '../routing/deeplinks';
import { isUebung } from './einsatzart';
import { EinsatzNichtGeladen, isEinsatzNichtGeladen } from './EinsatzInhalt';
import EinsatzLayout from './EinsatzLayout';

/**
 * Lädt der neue Rahmen nicht (Netz weg, neue Version ausgerollt), steht für dieses Laden der Seite
 * der alte: er liegt im Startbündel, und im Einsatz geht die Arbeit weiter. Muster wie im
 * `SpiegelBand`; geworfen ersetzte die Fehlergrenze der Wurzel die ganze App, und „Neu laden“
 * führte ohne Netz wieder dorthin. Der Server erfährt es wie von der Fehlergrenze.
 */
const NeuerRahmen = lazy<ComponentType<{ einsatzId: number }>>(() =>
  import('../lebenslinie/rahmen/Rahmen').catch((fehler: unknown) => {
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
const getroffen = new Map<string, boolean>();

/** `true` neu, `false` alt, `undefined` solange Benutzer oder Einsatz für die Entscheidung fehlt. */
function chooseNeu(
  benutzer: SitzungsBenutzer | null,
  einsatzId: number,
  einsatz: EinsatzAnzeige | undefined,
): boolean | undefined {
  if (!benutzer) return undefined;
  const schluessel = `${benutzer.id}:${einsatzId}`;
  if (!getroffen.has(schluessel) && (einsatz || !hasSchalter(benutzer))) {
    getroffen.set(schluessel, isNeueOberflaeche(benutzer, einsatz));
  }
  return getroffen.get(schluessel);
}

/**
 * Wählt den Rahmen des Einsatzes: `EinsatzLayout` oder den neuen aus `lebenslinie/` (ADR-0196).
 * Ohne Schalter steht der alte sofort da, wie bisher; mit Schalter wartet ein Gerippe auf den
 * Einsatz, denn erst er sagt, ob es eine Übung ist. Der Kern (`useEinsatzRahmen`) läuft nur im
 * gewählten Rahmen, nie schon hier.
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
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: schalter && chooseNeu(benutzer, einsatzId, undefined) === undefined,
  });
  const neu = chooseNeu(benutzer, einsatzId, einsatzQuery.data);

  if (neu === false) return <EinsatzLayout />;
  if (neu === undefined) {
    return isEinsatzNichtGeladen(einsatzQuery) ? (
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

function RahmenGerippe() {
  return (
    <main
      {...sprungzielInhalt}
      data-testid="rahmen-gerippe"
      style={{ padding: 'var(--lfh-seiten-polsterung)' }}
    >
      <SeitenSkeleton />
    </main>
  );
}
