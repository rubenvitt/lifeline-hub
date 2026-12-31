import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { showSpalte } from '../bausteine';
import { spalteVonBlock } from './klappen';
import { blockId } from './sprungziele';
import { findTreffer } from './tafelSuche';

/** Holt den Block ins Bild; `true`, wenn er noch nicht ganz dastand. */
export function showBlock(key: string): boolean {
  const block = document.getElementById(blockId(key));
  if (!block) return false;
  const vorher = block.getBoundingClientRect();
  block.scrollIntoView?.({ block: 'nearest' });
  showSpalte(block);
  const { left, top } = block.getBoundingClientRect();
  return Math.abs(left - vorher.left) > 1 || Math.abs(top - vorher.top) > 1;
}

/**
 * Die Suche der Tafel. Tippen rahmt die Treffer und holt die Spalte des ersten herbei; das Suchfeld
 * bleibt dabei im Bild. Pfeil runter geht zum gezeigten Treffer, steht der schon da, zum nächsten,
 * Pfeil hoch ebenso zum vorigen. Enter öffnet den gezeigten (`onOeffnen`).
 *
 * Der Text steht nie in der Adresse: Gesucht werden auch Namen. Er gehört der Seite, damit er ohne
 * Tafel (Einheiten nicht geladen) erhalten bleibt.
 */
export function useTafelSuche(
  [text, setText]: readonly [string, Dispatch<SetStateAction<string>>],
  tafel: Tafel,
  erwartet: readonly ErwarteteZeile[],
  /** Dieser Abschnitt soll offen stehen; `null`: keiner mehr. */
  onTreffer: (abschnitt: string | null) => void,
  /** Öffnet, was zum Block gehört: die Akte der Einheit, das Eintreffen des Erwarteten. */
  onOeffnen: (key: string) => void = () => undefined,
) {
  const [key, setKey] = useState<string | null>(null);
  /** Zählt die Wechsel per Pfeil: Der neue Block steht erst nach dem Zeichnen da. */
  const [sprung, setSprung] = useState(0);
  const treffer = useMemo(() => findTreffer(tafel, erwartet, text), [tafel, erwartet, text]);
  const index = Math.max(treffer?.findIndex((t) => t.key === key) ?? 0, 0);
  const aktuell = treffer?.[index]?.key ?? null;

  const handleTreffer = useEffectEvent(onTreffer);
  // Auch, wenn der Treffer umzieht: Sonst stünde er danach hinter einem zugeklappten Kopf.
  const abschnitt = aktuell === null ? null : spalteVonBlock(tafel, aktuell);
  useEffect(() => handleTreffer(abschnitt), [aktuell, abschnitt]);
  const showAktuell = useEffectEvent((isGanz: boolean) => {
    if (aktuell === null) return;
    const block = document.getElementById(blockId(aktuell));
    if (isGanz) showBlock(aktuell);
    else if (block) showSpalte(block);
  });
  useEffect(() => showAktuell(false), [text]);
  useEffect(() => {
    if (sprung > 0) showAktuell(true);
  }, [sprung]);

  return {
    text,
    onText: (neu: string) => {
      setText(neu);
      setKey(null);
    },
    onWeiter: (richtung: 1 | -1 = 1) => {
      if (!treffer || aktuell === null || showBlock(aktuell)) return;
      const naechster = treffer[(index + richtung + treffer.length) % treffer.length].key;
      setKey(naechster);
      // Zugleich, damit der Block schon dasteht, wenn die Seite zu ihm rollt.
      onTreffer(spalteVonBlock(tafel, naechster));
      setSprung((n) => n + 1);
    },
    onOeffnen: () => {
      if (aktuell !== null) onOeffnen(aktuell);
    },
    gefunden: useMemo(
      () => treffer && { namen: new Map(treffer.map((t) => [t.key, t.namen])), aktuell },
      [treffer, aktuell],
    ),
    ergebnis:
      treffer === null
        ? ''
        : treffer.length === 0
          ? 'kein Treffer'
          : `${index + 1} von ${treffer.length}`,
  };
}

/** Was die Leiste über der Tafel von der Suche braucht. */
export type TafelSuche = Pick<ReturnType<typeof useTafelSuche>, 'text' | 'onText' | 'ergebnis'> &
  Partial<Pick<ReturnType<typeof useTafelSuche>, 'onWeiter' | 'onOeffnen'>>;
