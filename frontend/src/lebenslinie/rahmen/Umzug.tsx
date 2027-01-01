import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './Umzug.css';

interface UmzugProps {
  /** Wo es gerade steht. `null`: Der neue Ort kommt noch, so lange steht es nirgends. */
  ort: HTMLElement | null;
  /** Ruft, bevor ein Ort aus dem Baum geht: Danach sind Fokus und Rollstand schon verloren. */
  subscribe: (melde: () => void) => () => void;
  children: ReactNode;
}

/** Bringt Fokus, Auswahl und Rollstand in `knoten` zurück, nachdem er umgezogen ist. */
function remember(knoten: HTMLElement): () => void {
  const aktiv = document.activeElement;
  const fokus = aktiv instanceof HTMLElement && knoten.contains(aktiv) ? aktiv : null;
  const feld =
    fokus instanceof HTMLInputElement || fokus instanceof HTMLTextAreaElement ? fokus : null;
  const auswahl = feld && ([feld.selectionStart, feld.selectionEnd] as const);
  const gerollt = [...knoten.querySelectorAll('*')]
    .filter((e) => e.scrollTop !== 0 || e.scrollLeft !== 0)
    .map((e) => [e, e.scrollLeft, e.scrollTop] as const);
  return () => {
    for (const [e, links, oben] of gerollt) {
      e.scrollLeft = links;
      e.scrollTop = oben;
    }
    // Steht er inzwischen woanders, arbeitet dort jemand.
    if (!fokus?.isConnected || document.activeElement !== document.body) return;
    fokus.focus({ preventScroll: true });
    if (feld && auswahl) feld.setSelectionRange(...auswahl);
  };
}

/**
 * Zeigt etwas an einem Ort, der wechseln darf, etwa im Platz einer Seite, die gerade fertig lädt. Ein
 * gewöhnliches Portal baute es am neuen Ort neu: Fokus, Rollstand, ein halber Druck und die offene
 * Bildschirmtastatur gingen verloren. Hier zieht derselbe Knoten um.
 */
export function Umzug({ ort, subscribe, children }: UmzugProps) {
  const [knoten] = useState(() => {
    const neu = document.createElement('div');
    neu.className = 'll-umzug';
    return neu;
  });
  const [isDa, setIsDa] = useState(false);
  const restore = useRef<(() => void) | null>(null);

  useLayoutEffect(
    () =>
      subscribe(() => {
        if (knoten.isConnected) restore.current = remember(knoten);
      }),
    [subscribe, knoten],
  );
  useLayoutEffect(() => {
    if (!ort) return;
    ort.append(knoten);
    // Erst jetzt: Was sich beim Entstehen misst oder den Fokus nimmt, muss im Baum stehen.
    setIsDa(true);
    restore.current?.();
    restore.current = null;
  }, [ort, knoten]);
  useLayoutEffect(() => () => knoten.remove(), [knoten]);

  return isDa && createPortal(children, knoten);
}
