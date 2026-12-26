import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { showSpalte } from '../bausteine';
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
 * bleibt dabei im Bild. Enter geht zum gezeigten Treffer, steht der schon da, zum nächsten.
 *
 * Der Text steht nie in der Adresse: Gesucht werden auch Namen.
 */
export function useTafelSuche(tafel: Tafel, erwartet: readonly ErwarteteZeile[]) {
  const [text, setText] = useState('');
  const [key, setKey] = useState<string | null>(null);
  /** Zählt die Wechsel per Enter: Der neue Block steht erst nach dem Zeichnen da. */
  const [sprung, setSprung] = useState(0);
  const treffer = useMemo(() => findTreffer(tafel, erwartet, text), [tafel, erwartet, text]);
  const index = Math.max(treffer?.findIndex((t) => t.key === key) ?? 0, 0);
  const aktuell = treffer?.[index]?.key ?? null;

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
    onWeiter: () => {
      if (!treffer || aktuell === null || showBlock(aktuell)) return;
      setKey(treffer[(index + 1) % treffer.length].key);
      setSprung((n) => n + 1);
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
