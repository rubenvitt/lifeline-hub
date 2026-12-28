import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { Einheit } from '../../api/types';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { focusStelle } from '../bausteine';
import { spalteVonEinheit } from './klappen';
import { blockId, einheitZeileId, ERWARTET_ID } from './sprungziele';
import { showBlock } from './useTafelSuche';

/** Danach will sie niemand mehr gezeigt haben: Es verschöbe die Seite bei anderer Arbeit. */
const FRIST_MS = 10_000;

/** Steht der Fokus nirgends mehr oder noch an dem, was hier erwartet wurde? */
const isFokusFrei = () =>
  document.activeElement === document.body ||
  (document.getElementById(ERWARTET_ID)?.contains(document.activeElement) ?? false);

/**
 * Holt ins Bild, was jemand hier selbst gebildet oder als eingetroffen gemeldet hat: Es steht sofort
 * auf der Tafel, auch wenn sie gerade angehalten ist, sein Abschnitt geht auf, und die Tafel blättert
 * hin. Der Fokus geht nur mit, wenn er sonst nirgends stünde; an einer offenen Akte bleibt er.
 */
export function useNeueEinheit({
  einheiten,
  tafel,
  offen,
  wurzel,
  uebernehmen,
  openKlappe,
}: {
  /** Der Stand von jetzt. */
  einheiten: readonly Einheit[];
  /** Was dasteht. */
  tafel: Tafel;
  /** Die Einheit im Seitenplatz, `'formular'` für ein Formular dort, `null`, wenn er leer ist. */
  offen: number | 'formular' | null;
  wurzel: RefObject<HTMLElement | null>;
  uebernehmen: () => void;
  openKlappe: (key: string) => void;
}) {
  const [neue, setNeue] = useState<{ id: number | null; seit: number; isOffen?: true } | null>(
    null,
  );
  const id = neue?.id ?? null;
  const spalte = id === null ? null : spalteVonEinheit(tafel, id);
  const isWartend = id !== null && spalte === null && einheiten.some((e) => e.id === id);

  useEffect(() => {
    if (isWartend) uebernehmen();
  }, [isWartend, uebernehmen]);

  useEffect(() => {
    if (!neue) return;
    if (Date.now() - neue.seit > FRIST_MS) return setNeue(null);
    // Inzwischen ist etwas anderes offen: Dort wird gearbeitet.
    if (typeof offen === 'number' && offen !== neue.id) return setNeue(null);
    // Das Formular geht gerade erst zu.
    if (offen === 'formular') return;
    if (neue.id === null) {
      setNeue(null);
      // Es kam keine Einheit dazu, etwa Material: Der Fokus bleibt auf der Seite.
      if (document.activeElement === document.body)
        wurzel.current?.closest<HTMLElement>('.ll-seite-inhalt')?.focus({ preventScroll: true });
      return;
    }
    if (spalte === null) return;
    if (!neue.isOffen) {
      openKlappe(spalte);
      return setNeue({ ...neue, isOffen: true });
    }
    setNeue(null);
    const zeile = document.getElementById(einheitZeileId(neue.id));
    const block = zeile?.closest<HTMLElement>('.ll-einheit-zeilen');
    // Steht ihre Akte an Stelle der Tafel, führt die `Seite` beim Schließen zu ihr.
    if (!block || block.closest('[inert]')) return;
    showBlock(block.id.slice(blockId('').length));
    if (offen === null && isFokusFrei()) focusStelle(block);
  }, [neue, spalte, offen, wurzel, openKlappe]);

  /** `null`, wenn keine Einheit dazukam. Zu rufen, wenn der neue Stand geladen ist. */
  return useCallback((id: number | null) => setNeue({ id, seit: Date.now() }), []);
}
