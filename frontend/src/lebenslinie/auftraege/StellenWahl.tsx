import { useQuery } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag } from '../../api/types';
import { abschnittTag, einheitTag } from '../../fuehrung/empfaengerKern';
import {
  bezeichnungsOptionen,
  funktionsOptionen,
  type FunktionsVorschlaege,
} from '../../fuehrung/funktionsOptionenKern';
import { Feld, Taste, Zustandszeile } from '../bausteine';
import { useBegin } from '../bausteine/akteEntwurf';
import { sortHaeufige } from './neuerAuftragKern';
import './StellenWahl.css';

interface Stelle {
  wert: string;
  name: string;
}

interface StellenWahlProps {
  einsatzId: number;
  vorschlaege: FunktionsVorschlaege;
  /** Wie `fuehrung/empfaengerKern.ts` sie kodiert: `einheit:4`, `funktion:s3` oder freier Text. */
  wert: readonly string[];
  /** Was im Suchfeld steht. Das Formular kennt es: Nicht Gewähltes ginge sonst still verloren. */
  suche: string;
  onWert: (neu: { empfaenger?: string[]; suche: string }) => void;
  /** Wer schon Aufträge hat, steht vorn; `undefined`, solange sie laden. */
  auftraege: readonly Auftrag[] | undefined;
  max: number;
  laeuft?: boolean;
  fehler?: string;
}

/** So viele stehen ohne Tippen da. */
const VORNE_MAX = 6;
/** So viele Treffer passen neben die offene Bildschirmtastatur. */
const TREFFER_MAX = 6;

/** Abschnitte und Einheiten des Einsatzes, je Abruf für sich. */
export function useStellen(einsatzId: number) {
  const abschnitte = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const einheiten = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const zustaende = { Abschnitte: abrufZustand(abschnitte), Einheiten: abrufZustand(einheiten) };
  const stellen: Stelle[] = [
    ...(geladeneDaten(abschnitte) ?? []).map((a) => ({ wert: abschnittTag(a.id), name: a.name })),
    ...(geladeneDaten(einheiten) ?? []).map((e) => ({ wert: einheitTag(e.id), name: e.name })),
  ];
  return {
    stellen,
    isLadend: Object.values(zustaende).includes('laden'),
    fehlende: Object.entries(zustaende).flatMap(([was, z]) => (z === 'fehler' ? [was] : [])),
  };
}

const toStelle = (o: { value: string; label: string }): Stelle => ({
  wert: o.value,
  name: o.label,
});
/** Wie jede gewählte Stelle heißt; eine, die es nicht mehr gibt, behält ihren Wert. */
export const nameStellen = (
  wert: readonly string[],
  stellen: readonly Stelle[],
  vorschlaege: FunktionsVorschlaege,
): string[] => {
  const namen = new Map(
    [
      ...stellen,
      ...funktionsOptionen(vorschlaege).map(toStelle),
      ...wert.flatMap((w) =>
        bezeichnungsOptionen(vorschlaege, w.split(':').slice(2).join(':')).map(toStelle),
      ),
    ].map((s) => [s.wert, s.name.trim()]),
  );
  return wert.map((w) => namen.get(w) ?? w);
};

/**
 * An wen: die Stellen des Einsatzes zum Antippen, alles andere über die Suche. Gewähltes bleibt an seinem
 * Platz, damit der nächste Druck nicht daneben trifft.
 */
export function StellenWahl({
  einsatzId,
  vorschlaege,
  wert,
  suche,
  onWert,
  auftraege,
  max,
  laeuft,
  fehler,
}: StellenWahlProps) {
  const id = useId();
  const gruppe = useRef<HTMLDivElement>(null);
  const begin = useBegin();
  const { stellen, isLadend, fehlende } = useStellen(einsatzId);
  /** Steht mit dem ersten Bild fest: Kommt ein Auftrag dazu, rückt hier nichts. */
  const [folge, setFolge] = useState<readonly string[] | null>(null);
  if (!folge && !isLadend && auftraege)
    setFolge(sortHaeufige(stellen, auftraege).map((s) => s.wert));
  const rang = (s: Stelle) => {
    const i = folge?.indexOf(s.wert) ?? -1;
    return i < 0 ? stellen.length : i;
  };
  const vorne = folge ? [...stellen].sort((a, b) => rang(a) - rang(b)).slice(0, VORNE_MAX) : [];
  const namen = nameStellen(wert, stellen, vorschlaege);
  const gezeigt = [
    ...vorne,
    ...wert
      .map((w, i) => ({ wert: w, name: namen[i] }))
      .filter((s) => !vorne.some((v) => v.wert === s.wert)),
  ];

  const getippt = suche.trim();
  const treffer = getippt
    ? [...stellen, ...funktionsOptionen(vorschlaege).map(toStelle)].filter(
        (s) => !wert.includes(s.wert) && s.name.toLowerCase().includes(getippt.toLowerCase()),
      )
    : [];
  const eigene = [
    ...bezeichnungsOptionen(vorschlaege, getippt).map(toStelle),
    { wert: getippt, name: `„${getippt}“ als Freitext` },
  ].filter((s) => getippt && !wert.includes(s.wert));
  const isVoll = wert.length >= max;
  const weitere = getippt ? treffer.length - TREFFER_MAX : stellen.length - vorne.length;

  /** Der Treffer verschwindet mit dem Druck; der Fokus geht dann an die gewählte Stelle. */
  const gewaehlt = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (gewaehlt.current === null) return;
    const ziel = [...(gruppe.current?.querySelectorAll<HTMLElement>('[data-stelle]') ?? [])].find(
      (e) => e.dataset.stelle === gewaehlt.current,
    );
    gewaehlt.current = null;
    ziel?.focus({ preventScroll: true });
  });
  const change = (empfaenger: string[], neueSuche = suche) => {
    begin();
    onWert({ empfaenger, suche: neueSuche });
  };
  const add = (w: string) => {
    if (!laeuft && !isVoll) change([...wert, w], '');
  };
  const toggle = (w: string) => {
    if (laeuft) return;
    if (wert.includes(w)) change(wert.filter((x) => x !== w));
    else if (!isVoll) change([...wert, w]);
  };

  const isAnSuche = !!fehler && getippt !== '';
  return (
    <div
      ref={gruppe}
      role="group"
      className="ll-stellen"
      aria-labelledby={`${id}-name`}
      aria-describedby={fehler && !isAnSuche ? `${id}-fehler` : undefined}
      data-fehler={fehler && !isAnSuche ? '' : undefined}
      tabIndex={-1}
    >
      <span id={`${id}-name`} className="ll-wahl-name">
        An wen
      </span>
      {fehler && !isAnSuche && (
        <span id={`${id}-fehler`} role="alert" className="ll-feld-fehler">
          {fehler}
        </span>
      )}
      {!folge && <Zustandszeile zustand="laedt" text="Einheiten" />}
      {fehlende.length > 0 && (
        <Zustandszeile zustand="nichtGeladen" text={fehlende.join(' und ')} />
      )}
      {gezeigt.length > 0 && (
        <div className="ll-stellen-reihe">
          {gezeigt.map((s) => (
            <button
              key={s.wert}
              type="button"
              role="checkbox"
              className="ll-wahl-taste ll-waehlbar"
              aria-checked={wert.includes(s.wert)}
              aria-disabled={laeuft ? true : undefined}
              data-stelle={s.wert}
              onClick={() => toggle(s.wert)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      {isVoll && <p className="ll-akte-neben">Mehr als {max} Stellen gehen nicht.</p>}
      <Feld
        name="Andere Stelle suchen oder eintippen"
        wert={suche}
        onWert={(neu) => onWert({ suche: neu })}
        // Enter nimmt nur, was eindeutig ist; Freitext geht nie ungefragt mit.
        onUebernehmen={() => {
          if (treffer.length === 1) add(treffer[0].wert);
        }}
        laeuft={laeuft}
        fehler={isAnSuche ? fehler : undefined}
      />
      {!isVoll && getippt !== '' && (
        <div className="ll-akte-reihe">
          {[...treffer.slice(0, TREFFER_MAX), ...eigene].map((s) => (
            <Taste
              key={s.wert}
              laeuft={laeuft}
              onClick={() => {
                gewaehlt.current = s.wert;
                add(s.wert);
              }}
            >
              {s.name}
            </Taste>
          ))}
        </div>
      )}
      {!isVoll && folge && weitere > 0 && (
        <p className="ll-akte-neben">
          {weitere} weitere {getippt ? 'mit mehr Buchstaben' : 'über die Suche'}
        </p>
      )}
    </div>
  );
}
