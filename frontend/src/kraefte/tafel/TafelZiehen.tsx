import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useDndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { schriftStil, useRollen } from '../../components/instrument';
import { ZugPointerSensor } from '../../components/zugPointerSensor';
import type { ZiehDaten, ZielDaten } from './umgliedernKern';

/**
 * Ziehen auf der Kräfte-Tafel (LLH-2541): eine Person am Namen auf eine Karte, eine Fahrzeugzeile
 * oder „Nicht eingeteilt“, eine Karte am Kopf auf eine Spalte oder einen Unterabschnitt. Nur mit
 * der Maus: auf dem Tablet rollt der Finger die Tafel, den Weg ohne Ziehen tragen die Menüs
 * (WCAG 2.5.7). dnd-kit mit `ZugPointerSensor` wie die Gliederung (`frontend/AGENTS.md`,
 * „Aktionen“). Ein gültiges Ziel rahmt sich in Blau, ein Zug ins Leere oder Escape ändert nichts.
 */

interface Zug {
  daten: ZiehDaten;
}

/** Das Ziel trägt den Namen für die Ansage; was es annimmt, sagt `nimmt`. */
interface ZielEintrag {
  ziel: ZielDaten;
  name: string;
}

const ZiehenAn = createContext<{ aktiv: boolean; fahrzeugZiele: boolean }>({
  aktiv: false,
  fahrzeugZiele: false,
});

const name = (d: unknown) => (d as Zug | undefined)?.daten.name ?? 'Eintrag';
const zielName = (d: unknown) => (d as ZielEintrag | undefined)?.name;

/** Deutsche Ansagen statt dnd-kits englischer Vorgabe (wie `GliederungDrag.tsx`). */
const ANSAGEN: Announcements = {
  onDragStart: ({ active }) => `${name(active.data.current)} gefasst.`,
  onDragOver: ({ active, over }) => {
    const z = zielName(over?.data.current);
    return z
      ? `${name(active.data.current)} über ${z}.`
      : `${name(active.data.current)} über keinem Ziel.`;
  },
  onDragEnd: ({ active, over }) => {
    const z = zielName(over?.data.current);
    return z
      ? `${name(active.data.current)} auf ${z} losgelassen.`
      : `${name(active.data.current)} losgelassen, nichts geändert.`;
  },
  onDragCancel: ({ active }) => `Ziehen von ${name(active.data.current)} abgebrochen.`,
};

/**
 * Das innerste Ziel unter dem Zeiger: eine Fahrzeugzeile in einer Karte, eine Untereinheit in
 * ihrer Obereinheit, ein Unterabschnitt in seiner Spalte.
 */
const innerstes: CollisionDetection = (args) => {
  const treffer = pointerWithin(args);
  const flaeche = (id: string | number) => {
    const r = args.droppableRects.get(id);
    return r ? r.width * r.height : Number.POSITIVE_INFINITY;
  };
  return [...treffer].sort((a, b) => flaeche(a.id) - flaeche(b.id)).slice(0, 1);
};

/** Nimmt das Ziel den Zug an? Person: Karte, Fahrzeug, frei. Karte: Abschnitt. */
export function nimmt(zug: ZiehDaten | null, ziel: ZielDaten): boolean {
  if (!zug) return false;
  if (zug.art === 'karte') return ziel.art === 'abschnitt';
  return ziel.art !== 'abschnitt';
}

export function TafelZiehen({
  aktiv,
  fahrzeugZiele,
  onZug,
  onLaeuft,
  marke,
  children,
}: {
  aktiv: boolean;
  fahrzeugZiele: boolean;
  onZug: (z: ZiehDaten, ziel: ZielDaten) => void;
  /** Ein Zug läuft: die Tafel hält (Schleuse). `daten` nennt beim Beginn, was gezogen wird. */
  onLaeuft: (laeuft: boolean, daten?: ZiehDaten) => void;
  /** Was am Zeiger hängt, statt der Vorgabe. */
  marke?: (name: string) => ReactNode;
  children: ReactNode;
}) {
  const { token, rollen } = useRollen();
  const sensoren = useSensors(
    useSensor(ZugPointerSensor, { activationConstraint: { distance: 5 } }),
  );
  const [gezogen, setGezogen] = useState<ZiehDaten | null>(null);
  const start = useCallback(
    (e: DragStartEvent) => {
      const daten = (e.active.data.current as Zug | undefined)?.daten;
      setGezogen(daten ?? null);
      onLaeuft(true, daten);
    },
    [onLaeuft],
  );
  const ende = useCallback(
    (e: DragEndEvent) => {
      setGezogen(null);
      onLaeuft(false);
      const zug = (e.active.data.current as Zug | undefined)?.daten;
      const ziel = (e.over?.data.current as ZielEintrag | undefined)?.ziel;
      // Gesperrte Ziele sind `disabled` und melden sich nie als `over`.
      if (zug && ziel) onZug(zug, ziel);
    },
    [onLaeuft, onZug],
  );
  const abbruch = useCallback(() => {
    setGezogen(null);
    onLaeuft(false);
  }, [onLaeuft]);
  return (
    <ZiehenAn.Provider value={{ aktiv, fahrzeugZiele }}>
      <DndContext
        // Immer dieselbe Liste: dnd-kit hängt die Sensoren als Abhängigkeiten an einen Effekt, eine
        // wechselnde Länge meldet React als Fehler (LLH-2682). Ob gezogen wird, sagen die
        // Ziehbaren und Ziele über `disabled` (`useZiehbar`, `useZiel`).
        sensors={sensoren}
        collisionDetection={innerstes}
        accessibility={{ announcements: ANSAGEN }}
        onDragStart={start}
        onDragEnd={ende}
        onDragCancel={abbruch}
      >
        {children}
        <DragOverlay dropAnimation={null}>
          {gezogen && marke?.(gezogen.name)}
          {gezogen && !marke && (
            <span
              data-lfh="tafel-zug"
              style={{
                display: 'inline-block',
                padding: `${token.paddingXXS}px ${token.paddingXS}px`,
                background: rollen.flaeche,
                border: `1px solid ${rollen.bedien}`,
                boxShadow: token.boxShadowSecondary,
                ...schriftStil('text'),
                fontWeight: 600,
                whiteSpace: 'nowrap',
                cursor: 'grabbing',
              }}
            >
              {gezogen.name}
            </span>
          )}
        </DragOverlay>
      </DndContext>
    </ZiehenAn.Provider>
  );
}

/** Der laufende Zug, wenn einer läuft. */
function useZug(): ZiehDaten | null {
  const { active } = useDndContext();
  return (active?.data.current as Zug | undefined)?.daten ?? null;
}

/**
 * Macht ein Element ziehbar; `daten` `null` = nicht ziehbar. Nur die Maus fasst: ein Finger rollt
 * die Tafel weiter.
 */
export function useZiehbar(daten: ZiehDaten | null): {
  ref: (el: HTMLElement | null) => void;
  griff: { onPointerDown?: (e: ReactPointerEvent) => void; style?: CSSProperties };
  zieht: boolean;
} {
  const { aktiv } = useContext(ZiehenAn);
  const id = `zieh-${useId()}`;
  const an = aktiv && daten != null;
  const { setNodeRef, setActivatorNodeRef, listeners, isDragging } = useDraggable({
    id,
    data: daten ? ({ daten } satisfies Zug) : undefined,
    disabled: !an,
  });
  const ref = useCallback(
    (el: HTMLElement | null) => {
      setNodeRef(el);
      setActivatorNodeRef(el);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  if (!an) return { ref, griff: {}, zieht: false };
  const unten = listeners?.onPointerDown as ((e: ReactPointerEvent) => void) | undefined;
  return {
    ref,
    griff: {
      onPointerDown: (e) => {
        if (e.pointerType === 'mouse') unten?.(e);
      },
      style: { cursor: isDragging ? 'grabbing' : 'grab' },
    },
    zieht: isDragging,
  };
}

/**
 * Ein Ziel der Tafel; `null` = keins. Während eines passenden Zugs gestrichelt blau, unter dem Zeiger voll; ein
 * unpassendes Ziel (Karte auf Karte, Fahrzeug ohne Recht) meldet sich nicht.
 */
export function useZiel(
  ziel: ZielDaten | null,
  zielname: string,
): {
  ref: (el: HTMLElement | null) => void;
  stil: CSSProperties;
  frei: boolean;
  /** `data-darueber`: in derselben Runde wie dnd-kits festgehaltenes Ziel (LLH-2617, e2e). */
  darueber: 'ja' | undefined;
} {
  const { aktiv, fahrzeugZiele } = useContext(ZiehenAn);
  const { rollen } = useRollen();
  const zug = useZug();
  const frei =
    aktiv && ziel != null && nimmt(zug, ziel) && (ziel.art !== 'fahrzeug' || fahrzeugZiele);
  const { setNodeRef, isOver } = useDroppable({
    id: `ziel-${useId()}`,
    data: ziel ? ({ ziel, name: zielname } satisfies ZielEintrag) : undefined,
    disabled: !frei,
  });
  const stil: CSSProperties =
    zug && frei
      ? {
          outline: `${isOver ? 2 : 1}px ${isOver ? 'solid' : 'dashed'} ${rollen.bedien}`,
          outlineOffset: -1,
          background: isOver ? rollen.auswahlFlaeche : undefined,
        }
      : {};
  return { ref: setNodeRef, stil, frei, darueber: zug && frei && isOver ? 'ja' : undefined };
}
