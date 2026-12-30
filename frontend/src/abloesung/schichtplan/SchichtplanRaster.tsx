import { useDroppable } from '@dnd-kit/core';
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { monoStil, schriftStil, useRollen } from '../../components/instrument';
import { KontextMenue, type KontextMenueOffen } from '../../components/KontextMenue';
import type { MenueEintrag } from '../../components/MenueAusloeser';
import { useKontextMenue, type KontextHandler } from '../../components/useKontextMenue';
import { statusFlaeche, type StatusTon } from '../../components/instrument/statusFlaeche';
import {
  griffAn,
  griffKanten,
  KANTE_PX,
  markenSchritt,
  pruefeZug,
  pxJeStunde,
  STUNDE_MS,
  stundenMarken,
  titelVon,
  xAusZeit,
  zeitAusX,
  zugStand,
  type Ampel,
  type RasterBlock,
  type RasterZeile,
  type Spanne,
  type Zug,
  type ZugPruefung,
  type ZugStand,
} from './raster';
import { kantenbreite } from '../../theme/randkante';

const KEINE_KANTEN = { anfang: false, ende: false } as const;

/**
 * Einzug über und unter einem Block in seiner Zeile (LLH-1595): die Hälfte von `marginSM`,
 * aufgerundet (4 / 6 / 8 px). Blöcke benachbarter Zeilen stehen damit `2 × Einzug + 1` px
 * auseinander (9 / 13 / 17), im Handschuh über dem Zielabstand von 16 px (`gate3-trefflaeche`).
 * Zwei Schichten an einem Posten stoßen an der Schichtgrenze bündig aneinander: das Raster bildet
 * die Uhrzeit ab, ein Spalt verfälschte sie (begründete Ausnahme vom Zielabstand).
 */
function blockEinzug(marginSM: number): number {
  return Math.ceil(marginSM / 2);
}

/**
 * Das Raster des Schichtplans (LLH-1554, Konzept LLH-1523 Abschnitt 6): Zeilen = Posten,
 * Spalten = Zeit, Jetzt-Linie, Blöcke mit Ampel und Wort. Fachneutral: Zeilen und Blöcke kommen
 * vom Aufrufer (`raster.ts`), die Vorplanung ohne Einsatz (LLH-1561) nimmt dasselbe Raster.
 *
 * Bedienung wie die Schichtplanung der Suite: in einer Zeile einen Zeitbereich aufziehen legt
 * einen Block an, einen Block ziehen verschiebt ihn (auch in eine andere Zeile), seine Kanten
 * ändern die Dauer, Raster 5 Minuten. Mit Strg oder Alt beim Loslassen wird aus dem Verschieben
 * eine Kopie (LLH-1584, `onKopieren`); die Taste darf erst während des Zugs dazukommen, wie beim
 * Kopieren im Dateimanager. Beide Tasten gelten auf jedem System: Alt/⌥ ist der Weg am Mac, wo
 * Strg-Klick das Kontextmenü öffnet. Gezogen wird nur mit Maus oder Stift: auf Touch rollt der
 * Finger die Fläche, ein Tipp auf einen Block öffnet ihn (Konzept: „Auf Touch wird nicht
 * gezeichnet“). Jeder Block ist ein Knopf; den Weg ohne Ziehen tragen der Blockdialog und „Block
 * anlegen“ der Ansicht (WCAG 2.5.7).
 *
 * Kontextmenü eines Blocks (LLH-1600): mit `blockMenue` öffnen Rechtsklick, langer Druck (Touch,
 * Stift) und Kontextmenü-Taste/Umschalt+F10 ein Menü am Block, über den Baustein `useKontextMenue`
 * und `KontextMenue` (`frontend/AGENTS.md`, „Kontextmenü nur über den Baustein“). Die Einträge
 * kommen vom Aufrufer (`blockMenue.ts`); ohne `blockMenue` oder ohne Einträge bleibt das
 * Browsermenü. Ein Druck, der noch kein Zug ist, endet mit dem Menü (Strg-Klick am Mac, Stift);
 * während eines Zugs öffnet keins.
 *
 * Personen zieht der Aufrufer mit dnd-kit (`ZugPointerSensor`) auf die Blöcke: mit
 * `personenZiel` meldet sich jeder Block als Ziel mit `{ blockId }` in seinen Daten.
 *
 * Der Zug läuft über Zeiger-Ereignisse am Dokument (nicht über dnd-kit): die Zeit unter dem Zeiger
 * rechnet `raster.ts`, die Zeile liest `elementFromPoint`. Was der Server ablehnte
 * (Überschneidung, unter 10 Minuten), sendet das Raster nicht; der Schatten nennt den Grund.
 */

/** Kontextmenü der Blöcke (LLH-1600); die Einträge baut der Aufrufer (`blockMenue.ts`). */
export interface RasterBlockMenue {
  /** Einträge eines Blocks; leer ⇒ kein Menü, das Browsermenü bleibt. */
  eintraege: (blockId: number) => readonly MenueEintrag[];
  onWahl: (blockId: number, key: string) => void;
}

export interface SchichtplanRasterProps {
  zeilen: readonly RasterZeile[];
  bloecke: readonly RasterBlock[];
  spanne: Spanne;
  /** Jetzt-Linie; ohne keine. */
  jetzt?: number;
  /** Ohne Schreibrecht nur Antippen. */
  darfSchreiben: boolean;
  /** Anzeigezone für die Stundenmarken. */
  zone: string | null | undefined;
  /** Beschriftung einer Stundenmarke. */
  formatMarke: (ms: number) => string;
  /** Uhrzeit eines einzelnen Zeitpunkts (Beginn eines kurzen Blocks). */
  formatZeit: (ms: number) => string;
  /**
   * Zeitraum eines Blocks für Kachel, Namen, Schatten und Menü (`blockZeit.ts`: ab 24 h mit dem
   * Tag des Endes, LLH-2424). Ohne: Uhrzeit–Uhrzeit aus `formatZeit`.
   */
  formatZeitraum?: (von: number, bis: number) => string;
  onAnlegen: (zeile: string, von: number, bis: number) => void;
  onAendern: (blockId: number, stand: ZugStand) => void;
  /** Ein verschobener Block mit Strg/Alt: Kopie an den Stand. Ohne gibt es keine Kopie per Zug. */
  onKopieren?: (blockId: number, stand: ZugStand) => void;
  onOeffnen: (blockId: number) => void;
  /** Blöcke nehmen gezogene Personen an (dnd-kit-Kontext beim Aufrufer). */
  personenZiel?: boolean;
  /** Zugänglicher Name der Fläche. */
  beschriftung: string;
  /**
   * Ein Zug beginnt (`true`, schon beim Druck) oder endet (`false`). Die Zeilenschleuse hält
   * damit, auch wenn der Zeiger das Raster mitten im Zug verlässt (LLH-1604, `SchichtplanSchleuse`).
   */
  onZug?: (laeuft: boolean) => void;
  /** Kontextmenü der Blöcke; ohne (etwa ohne Schreibrecht) bleibt das Browsermenü. */
  blockMenue?: RasterBlockMenue;
  /** Das Kontextmenü eines Blocks öffnet (`true`) oder schließt (`false`); die Schleuse hält. */
  onMenue?: (offen: boolean) => void;
}

/** Breite der Titelspalte. */
const TITEL_BREITE = 168;
/** Unter dieser Stundenbreite rollt das Raster waagerecht (5 min = 4 px). */
const MINDEST_JE_STUNDE = 48;
/**
 * Unter dieser Breite trägt ein Block nur Beginn und Zahl der Personen („1600 · 1“), alles andere
 * steht im Namen des Knopfs (LLH-2418, A5): nie ein abgeschnittenes „1600–170“.
 */
export const KURZ_BLOCK_PX = 136;
/** Breite eines Zeichens der Stufe `meta` (12 px Archivo), großzügig geschätzt. */
const ZEICHEN_PX = 7;

/** Passt das Wort ganz in einen Block dieser Breite (Polster und Kanten abgezogen)? */
export function wortPasst(wort: string, breite: number): boolean {
  return breite >= SCHMAL_BLOCK_PX && wort.length * ZEICHEN_PX + 16 <= breite;
}
/** Unter dieser Breite nur noch die Zahl der Personen. */
const SCHMAL_BLOCK_PX = 56;
/** Kantenbreite zum Ziehen der Dauer. */
/** Ab so vielen Pixeln Weg wird aus einem Druck ein Zug. */
const ZUG_SCHWELLE_PX = 4;
/** Marken näher am Rand stehen bündig. */
const RAND_PX = 24;
/**
 * Ebenen im Raster, von unten nach oben. Die Postenspalte steht beim waagerechten Rollen fest und
 * muss über allem liegen, was unter ihr durchrollt (LLH-2477). Das Raster isoliert seine Ebenen,
 * sie reichen nicht über Kopf oder Menüs der Seite.
 */
const EBENE = { jetzt: 1, block: 2, schatten: 3, titel: 4 } as const;
/** Linke Kante eines Blocks: die Farbe der Ampel steht breiter als die übrigen Kanten. */
const BLOCK_KANTE_LINKS = 3;

const AMPEL_TON: Record<Ampel, StatusTon> = {
  besetzt: 'normal',
  luecke: 'achtung',
  befund: 'alarm',
  'ohne-soll': 'neutral',
};

// „gesperrt“ nennt den Grund der Zielzeile (`RasterZeile.gesperrt`, LLH-2525).
const PRUEFUNG_TEXT: Record<Exclude<ZugPruefung, 'ok' | 'unveraendert' | 'gesperrt'>, string> = {
  'zu-kurz': 'unter 10 min',
  ueberschneidung: 'überschneidet',
  'keine-zeile': 'kein Posten',
};

/** Breite des Elements, mit Vorgabe vor der ersten Messung (und in jsdom). */
function useBreite<T extends HTMLElement>(vorgabe: number) {
  const ref = useRef<T | null>(null);
  const [breite, setBreite] = useState(vorgabe);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const miss = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setBreite(w);
    };
    miss();
    const ro = new ResizeObserver(miss);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, breite] as const;
}

/** Zeile unter dem Zeiger, über `data-raster-zeile`. */
function zeileAn(x: number, y: number): string | null {
  const el = document.elementFromPoint?.(x, y);
  return el?.closest('[data-raster-zeile]')?.getAttribute('data-raster-zeile') ?? null;
}

interface LaufenderZug {
  zug: Zug;
  stand: ZugStand;
  pruefung: ZugPruefung;
  /** Erst ab der Schwelle wird gezogen; vorher ist es ein Klick. */
  aktiv: boolean;
  /** Strg oder Alt gehalten: Kopie statt Verschieben (nur beim Verschieben). */
  kopie: boolean;
  startX: number;
  startY: number;
  pointerId: number;
}

export default function SchichtplanRaster({
  zeilen,
  bloecke,
  spanne,
  jetzt,
  darfSchreiben,
  zone,
  formatMarke,
  formatZeit,
  formatZeitraum: formatZeitraumProp,
  onAnlegen,
  onAendern,
  onKopieren,
  onOeffnen,
  personenZiel = false,
  beschriftung,
  onZug,
  blockMenue,
  onMenue,
}: SchichtplanRasterProps) {
  const { token, rollen } = useRollen();
  const [aussenRef, aussenBreite] = useBreite<HTMLDivElement>(960);
  const spurRef = useRef<HTMLDivElement | null>(null);
  const einzug = blockEinzug(token.marginSM);
  const zeilenHoehe = token.controlHeight + 2 * einzug;
  const pxStunde = pxJeStunde(aussenBreite - TITEL_BREITE - 2, spanne, MINDEST_JE_STUNDE);
  const zeitBreite = Math.round(((spanne.bis - spanne.von) / STUNDE_MS) * pxStunde);
  // Achse und Blöcke hängen nur an Zahlen, nicht am Objekt der Spanne: ein Aufrufer darf sie je
  // Zeichnen neu bilden (LLH-2474).
  const { von: spanneVon, bis: spanneBis } = spanne;
  const schritt = markenSchritt(pxStunde);
  // Eine Jahresplanung hat rund 4.400 Marken: nur neu rechnen, wenn sich Spanne, Zone oder
  // Maßstab ändern, nicht bei jeder Mausbewegung eines Zugs (LLH-2474).
  const marken = useMemo(
    () => stundenMarken({ von: spanneVon, bis: spanneBis }, zone, schritt),
    [spanneVon, spanneBis, zone, schritt],
  );
  const [lauf, setLaufZustand] = useState<LaufenderZug | null>(null);
  // Der Stand des Zugs gilt ab der Bewegung, nicht erst ab dem nächsten Render: kommt das Loslassen
  // vor diesem Render an (Last, schnelle Hand), läse es sonst den Stand der vorletzten Bewegung und
  // legte den Block dort ab (LLH-2617).
  const laufRef = useRef<LaufenderZug | null>(null);
  const setLauf = useCallback((neu: LaufenderZug | null) => {
    laufRef.current = neu;
    setLaufZustand(neu);
  }, []);
  // Nach einem Zug schluckt das Raster den Klick, der dem Loslassen folgt (sonst öffnete er den
  // Block).
  const klickSchlucken = useRef(false);

  const zeitAmZeiger = useCallback(
    (clientX: number) => {
      const links = spurRef.current?.getBoundingClientRect().left ?? 0;
      return zeitAusX(clientX - links, zeitBreite, spanne);
    },
    [zeitBreite, spanne],
  );

  // Kopie nur beim Verschieben und nur, wenn der Aufrufer sie annimmt.
  const kannKopieren = onKopieren != null;
  const alsKopie = useCallback(
    (zug: Zug, tasten: { ctrlKey: boolean; altKey: boolean }) =>
      kannKopieren && zug.art === 'verschieben' && (tasten.ctrlKey || tasten.altKey),
    [kannKopieren],
  );

  const starte = (e: ReactPointerEvent, zug: Zug, zeile: string) => {
    if (!darfSchreiben || e.pointerType === 'touch' || e.button !== 0) return;
    const stand = zugStand(zug, zeitAmZeiger(e.clientX), zeile);
    const kopie = alsKopie(zug, e);
    setLauf({
      zug,
      stand,
      pruefung: pruefeZug(zug, stand, zeilen, bloecke, kopie),
      aktiv: false,
      kopie,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
    });
  };

  // Der Zug folgt dem Zeiger am Dokument, damit er über Zeilen und Blöcke hinweg läuft.
  const laeuft = lauf != null;

  // Beginn und Ende des Zugs an den Aufrufer; endet er durch Abbau, zuletzt `false`.
  const onZugJetzt = useRef(onZug);
  useLayoutEffect(() => {
    onZugJetzt.current = onZug;
  });
  useLayoutEffect(() => {
    if (!laeuft) return;
    onZugJetzt.current?.(true);
    return () => onZugJetzt.current?.(false);
  }, [laeuft]);
  useEffect(() => {
    if (!laeuft) return;
    const bewegen = (e: PointerEvent) => {
      const l = laufRef.current;
      if (!l || e.pointerId !== l.pointerId) return;
      const aktiv =
        l.aktiv ||
        Math.abs(e.clientX - l.startX) >= ZUG_SCHWELLE_PX ||
        Math.abs(e.clientY - l.startY) >= ZUG_SCHWELLE_PX;
      if (!aktiv) return;
      e.preventDefault();
      // Neben dem Raster bleibt die letzte Zeile, statt den Schatten zu verlieren.
      const zeile =
        l.zug.art === 'verschieben'
          ? (zeileAn(e.clientX, e.clientY) ?? l.stand.zeile)
          : l.stand.zeile;
      const stand = zugStand(l.zug, zeitAmZeiger(e.clientX), zeile);
      const kopie = alsKopie(l.zug, e);
      setLauf({
        ...l,
        aktiv: true,
        stand,
        kopie,
        pruefung: pruefeZug(l.zug, stand, zeilen, bloecke, kopie),
      });
    };
    const loslassen = (e: PointerEvent) => {
      const l = laufRef.current;
      if (!l || e.pointerId !== l.pointerId) return;
      setLauf(null);
      // Bricht der Browser den Zeiger ab (Geste übernommen), bleibt alles, wie es war.
      if (!l.aktiv || e.type === 'pointercancel') return;
      klickSchlucken.current = true;
      // Der Klick folgt dem Loslassen unmittelbar; danach gilt wieder jeder Klick.
      window.setTimeout(() => {
        klickSchlucken.current = false;
      }, 0);
      // Die Tasten beim Loslassen entscheiden.
      const kopie = alsKopie(l.zug, e);
      if (pruefeZug(l.zug, l.stand, zeilen, bloecke, kopie) !== 'ok') return;
      if (l.zug.art === 'anlegen') onAnlegen(l.stand.zeile, l.stand.von, l.stand.bis);
      else if (kopie) onKopieren?.(l.zug.blockId, l.stand);
      else onAendern(l.zug.blockId, l.stand);
    };
    // Strg/Alt drücken oder lösen, ohne den Zeiger zu bewegen, schaltet den Schatten gleich um.
    const tasten = (e: KeyboardEvent) => {
      if (e.type === 'keydown' && e.key === 'Escape') {
        setLauf(null);
        return;
      }
      if (e.key !== 'Control' && e.key !== 'Alt') return;
      const l = laufRef.current;
      if (!l) return;
      // Alt allein holte in Firefox und unter Windows die Menüleiste nach vorn.
      e.preventDefault();
      const kopie = alsKopie(l.zug, e);
      if (kopie === l.kopie) return;
      setLauf({ ...l, kopie, pruefung: pruefeZug(l.zug, l.stand, zeilen, bloecke, kopie) });
    };
    document.addEventListener('pointermove', bewegen);
    document.addEventListener('pointerup', loslassen);
    document.addEventListener('pointercancel', loslassen);
    document.addEventListener('keydown', tasten);
    document.addEventListener('keyup', tasten);
    return () => {
      document.removeEventListener('pointermove', bewegen);
      document.removeEventListener('pointerup', loslassen);
      document.removeEventListener('pointercancel', loslassen);
      document.removeEventListener('keydown', tasten);
      document.removeEventListener('keyup', tasten);
    };
  }, [laeuft, zeitAmZeiger, zeilen, bloecke, onAnlegen, onAendern, onKopieren, alsKopie, setLauf]);

  // ── Kontextmenü eines Blocks (LLH-1600) ──
  const [menue, setMenue] = useState<{ blockId: number; offen: KontextMenueOffen } | null>(null);
  const hatEintraege = (blockId: number) =>
    blockMenue != null && blockMenue.eintraege(blockId).length > 0;
  const kontextAusloeser = useKontextMenue<number>({
    kannOeffnen: (blockId) => !laufRef.current?.aktiv && hatEintraege(blockId),
    onOeffnen: (blockId, { anker, vorherFokus }) => {
      if (laufRef.current?.aktiv || !hatEintraege(blockId)) return false;
      // Ein Druck, der noch kein Zug ist, endet hier: sonst würde er unter dem Menü zum Zug.
      setLauf(null);
      setMenue({ blockId, offen: { anker, vorherFokus } });
      return true;
    },
  });
  const menueBlock = menue == null ? undefined : bloecke.find((b) => b.id === menue.blockId);
  const menueEintraege =
    menueBlock != null && blockMenue != null ? blockMenue.eintraege(menueBlock.id) : [];
  // Verschwindet der Block oder verliert er seine Einträge, schließt das Menü (abgeleitet).
  if (menue != null && menueEintraege.length === 0) setMenue(null);
  const menueOffen = menue != null;
  const onMenueJetzt = useRef(onMenue);
  useLayoutEffect(() => {
    onMenueJetzt.current = onMenue;
  });
  useLayoutEffect(() => {
    if (!menueOffen) return;
    onMenueJetzt.current?.(true);
    return () => onMenueJetzt.current?.(false);
  }, [menueOffen]);
  // Stabil, damit die Blöcke beim Ziehen nicht neu zeichnen (LLH-2474).
  const formatZeitraumErsatz = useCallback(
    (von: number, bis: number) => `${formatZeit(von)}–${formatZeit(bis)}`,
    [formatZeit],
  );
  const formatZeitraum = formatZeitraumProp ?? formatZeitraumErsatz;
  const menueName = (() => {
    if (menueBlock == null) return '';
    const titel = zeilen.find((z) => z.schluessel === menueBlock.zeile)?.titel;
    const zeit = formatZeitraum(menueBlock.von, menueBlock.bis);
    return `Aktionen zu ${titel != null ? `${titel} ` : ''}${zeit}`;
  })();

  const schatten = lauf?.aktiv ? lauf : null;
  // Bei einer Kopie bleibt das Original voll sichtbar.
  const gezogenerBlock =
    schatten && schatten.zug.art !== 'anlegen' && !schatten.kopie ? schatten.zug.blockId : null;
  const x = (t: number) => xAusZeit(t, zeitBreite, spanne);
  const jetztX = jetzt != null && jetzt >= spanne.von && jetzt <= spanne.bis ? x(jetzt) : null;

  const titelZelle: CSSProperties = {
    position: 'sticky',
    left: 0,
    zIndex: EBENE.titel,
    width: TITEL_BREITE,
    minWidth: TITEL_BREITE,
    background: rollen.paneel,
    borderRight: `1px solid ${rollen.linie}`,
    paddingInline: token.paddingSM,
    display: 'flex',
    alignItems: 'center',
    overflow: 'hidden',
  };

  // Fläche und Schrift eines Gruppenkopfs; auch für eine Zeile, die ihr eigener Kopf ist.
  const kopfStil: CSSProperties = {
    color: rollen.gedaempft,
    fontWeight: 600,
    background: rollen.flaeche3,
  };

  const gedaempft = rollen.gedaempft;
  // Die Achse steht beim Ziehen still: neu nur mit Marken, Breite, Spanne oder Beschriftung.
  const achse = useMemo(() => {
    const xAchse = (t: number) => xAusZeit(t, zeitBreite, { von: spanneVon, bis: spanneBis });
    return marken.map((m) => {
      const xm = xAchse(m);
      return (
        <span
          key={m}
          style={{
            position: 'absolute',
            left: xm,
            // Am Rand bündig statt mittig: sonst läge die halbe Marke unter der Titelspalte.
            transform:
              xm < RAND_PX
                ? 'translateX(2px)'
                : xm > zeitBreite - RAND_PX
                  ? 'translateX(calc(-100% - 2px))'
                  : 'translateX(-50%)',
            bottom: 2,
            color: gedaempft,
            ...monoStil('monoFein'),
            whiteSpace: 'nowrap',
          }}
        >
          {formatMarke(m)}
        </span>
      );
    });
  }, [marken, zeitBreite, spanneVon, spanneBis, formatMarke, gedaempft]);

  // Rückrufe der Blöcke bleiben über Zeichnungen gleich; sie lesen den jeweils letzten Stand.
  // So zeichnet ein Zug nur den Schatten neu, nicht jeden der Blöcke (LLH-2474).
  const blockDruckJetzt = useRef<BlockDruck>(() => {});
  useLayoutEffect(() => {
    blockDruckJetzt.current = (e, art, b) => {
      const zeit = zeitAmZeiger(e.clientX);
      const zug: Zug =
        art === 'verschieben'
          ? { art, blockId: b.id, von: b.von, bis: b.bis, griff: zeit - b.von }
          : { art, blockId: b.id, zeile: b.zeile, von: b.von, bis: b.bis };
      starte(e, zug, b.zeile);
    };
  });
  const blockDruck = useCallback<BlockDruck>((e, art, b) => blockDruckJetzt.current(e, art, b), []);
  const onOeffnenJetzt = useRef(onOeffnen);
  useLayoutEffect(() => {
    onOeffnenJetzt.current = onOeffnen;
  });
  const blockKlick = useCallback((blockId: number) => {
    if (klickSchlucken.current) return;
    onOeffnenJetzt.current(blockId);
  }, []);

  let letzteGruppe: string | null | undefined;
  return (
    <>
      <div
        ref={aussenRef}
        role="region"
        aria-label={beschriftung}
        data-lfh="schichtplan-raster"
        data-zug={schatten ? (schatten.kopie ? 'kopieren' : schatten.zug.art) : undefined}
        style={{
          overflowX: 'auto',
          isolation: 'isolate',
          border: `1px solid ${rollen.linie}`,
          background: rollen.paneel,
          // Ein Zug markiert keinen Text.
          userSelect: lauf ? 'none' : undefined,
        }}
      >
        <div style={{ width: TITEL_BREITE + zeitBreite, position: 'relative' }}>
          {/* Achse */}
          <div style={{ display: 'flex', borderBottom: `1px solid ${rollen.linie}` }}>
            <div style={{ ...titelZelle, minHeight: token.controlHeightSM }} />
            <div
              aria-hidden="true"
              data-lfh="schichtplan-achse"
              style={{ position: 'relative', width: zeitBreite, height: token.controlHeightSM }}
            >
              {achse}
            </div>
          </div>
          {zeilen.map((z) => {
            const kopf = z.gruppe !== letzteGruppe && z.gruppe != null;
            letzteGruppe = z.gruppe;
            // Nur was die Spanne berührt: ein Block davor oder danach läge sonst als Streifen am Rand
            // oder machte die Rollfläche breiter als die Achse.
            const eigene = bloecke.filter(
              (b) => b.zeile === z.schluessel && b.bis > spanne.von && b.von < spanne.bis,
            );
            // Ohne Schreibrecht im Modul des Postens nur Antippen (LLH-2525).
            const zeileSchreibbar = darfSchreiben && z.gesperrt == null;
            return (
              <Fragment key={z.schluessel}>
                {kopf && (
                  <div
                    data-lfh="schichtplan-gruppe"
                    style={{
                      ...titelZelle,
                      width: TITEL_BREITE + zeitBreite,
                      position: 'relative',
                      // Sonst wäre die Zeile Rollbereich des Namens, und `sticky` griffe nie.
                      overflow: 'visible',
                      minHeight: token.controlHeightSM,
                      ...kopfStil,
                      borderBottom: `1px solid ${rollen.linie}`,
                    }}
                  >
                    <span style={{ position: 'sticky', left: token.paddingSM }}>{z.gruppe}</span>
                  </div>
                )}
                <div
                  data-raster-zeile={z.schluessel}
                  data-lfh="schichtplan-zeile"
                  data-entfallen={z.entfallen || undefined}
                  style={{ display: 'flex', borderBottom: `1px solid ${rollen.linie}` }}
                >
                  <div
                    style={{
                      ...titelZelle,
                      minHeight: zeilenHoehe,
                      color: z.entfallen ? rollen.gedaempft : undefined,
                      // Die Pause steht im Stil eines Kopfs, nicht unter dem darüber (LLH-2403).
                      ...(z.alsKopf ? kopfStil : {}),
                    }}
                    title={titelVon(z)}
                  >
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {titelVon(z)}
                    </span>
                  </div>
                  <div
                    ref={spurRef}
                    data-lfh="schichtplan-spur"
                    onPointerDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      // Den Posten gibt es nicht mehr; die Schleuse hält nur seine Zeile (LLH-1604).
                      // In einer gesperrten Zeile wird nichts angelegt (LLH-2525).
                      if (z.entfallen || z.gesperrt != null) return;
                      starte(
                        e,
                        { art: 'anlegen', zeile: z.schluessel, start: zeitAmZeiger(e.clientX) },
                        z.schluessel,
                      );
                    }}
                    style={{
                      position: 'relative',
                      width: zeitBreite,
                      height: zeilenHoehe,
                      cursor: zeileSchreibbar && !z.entfallen ? 'crosshair' : undefined,
                      backgroundImage: marken.length
                        ? `linear-gradient(to right, ${rollen.rasterLinie} 1px, transparent 1px)`
                        : undefined,
                      backgroundSize: `${pxStunde}px 100%`,
                      backgroundPositionX: x(Math.ceil(spanne.von / STUNDE_MS) * STUNDE_MS),
                    }}
                  >
                    {eigene.map((b) => {
                      const breite = Math.max(
                        2,
                        x(Math.min(b.bis, spanne.bis)) - x(Math.max(b.von, spanne.von)),
                      );
                      const kanten = zeileSchreibbar
                        ? griffKanten(b, spanne, breite)
                        : KEINE_KANTEN;
                      return (
                        <BlockKachel
                          key={b.id}
                          block={b}
                          zeileTitel={z.titel}
                          links={x(Math.max(b.von, spanne.von))}
                          breite={breite}
                          griffAnfang={kanten.anfang}
                          griffEnde={kanten.ende}
                          hoehe={zeilenHoehe}
                          laeuft={jetzt != null && b.von <= jetzt && jetzt < b.bis}
                          gezogen={gezogenerBlock === b.id}
                          darfSchreiben={zeileSchreibbar}
                          personenZiel={personenZiel && z.gesperrt == null}
                          formatZeit={formatZeit}
                          formatZeitraum={formatZeitraum}
                          kontextFabrik={blockMenue ? kontextAusloeser : undefined}
                          // Ein Block einer gesperrten Zeile wird nur geöffnet (LLH-2525).
                          onDruck={z.gesperrt != null ? undefined : blockDruck}
                          onKlick={blockKlick}
                        />
                      );
                    })}
                    {schatten && schatten.stand.zeile === z.schluessel && (
                      <div
                        data-lfh="schichtplan-schatten"
                        data-pruefung={schatten.pruefung}
                        data-kopie={schatten.kopie || undefined}
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: x(schatten.stand.von),
                          width: Math.max(2, x(schatten.stand.bis) - x(schatten.stand.von)),
                          top: einzug,
                          bottom: einzug,
                          border: `2px dashed ${schatten.pruefung === 'ok' || schatten.pruefung === 'unveraendert' ? rollen.bedien : rollen.alarm}`,
                          background: rollen.auswahlFlaeche,
                          pointerEvents: 'none',
                          zIndex: EBENE.schatten,
                          ...schriftStil('meta'),
                          color: rollen.text,
                          paddingInline: token.paddingXS,
                          whiteSpace: 'nowrap',
                          overflow: 'visible',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        {formatZeitraum(schatten.stand.von, schatten.stand.bis)}
                        {schatten.kopie ? ' · Kopie' : ''}
                        {schatten.pruefung === 'gesperrt'
                          ? ` · ${z.gesperrt ?? ''}`
                          : schatten.pruefung !== 'ok' && schatten.pruefung !== 'unveraendert'
                            ? ` · ${PRUEFUNG_TEXT[schatten.pruefung]}`
                            : ''}
                      </div>
                    )}
                  </div>
                </div>
              </Fragment>
            );
          })}
          {jetztX != null && (
            <div
              aria-hidden="true"
              data-lfh="schichtplan-jetzt"
              style={{
                position: 'absolute',
                left: TITEL_BREITE + jetztX,
                top: 0,
                bottom: 0,
                width: 2,
                background: rollen.bedien,
                pointerEvents: 'none',
                zIndex: EBENE.jetzt,
              }}
            />
          )}
        </div>
      </div>
      {menueBlock != null && blockMenue != null && (
        <KontextMenue
          offen={menue?.offen ?? null}
          eintraege={menueEintraege}
          zugaenglicherName={menueName}
          onWahl={(key) => {
            setMenue(null);
            blockMenue.onWahl(menueBlock.id, key);
          }}
          onSchliessen={() => setMenue(null)}
        />
      )}
    </>
  );
}

interface BlockKachelProps {
  block: RasterBlock;
  zeileTitel: string;
  links: number;
  /**
   * Kanten mit Griff; eine Kante außerhalb der Spanne ist der Fensterrand und hat keinen. Einzeln
   * als Wahrheitswert, damit die Kachel beim Ziehen nicht neu zeichnet (LLH-2474).
   */
  griffAnfang: boolean;
  griffEnde: boolean;
  breite: number;
  hoehe: number;
  laeuft: boolean;
  gezogen: boolean;
  darfSchreiben: boolean;
  personenZiel: boolean;
  formatZeit: (ms: number) => string;
  formatZeitraum: (von: number, bis: number) => string;
  /** Fabrik der Handler des Kontextmenüs (`useKontextMenue`); ohne bleibt das Browsermenü. */
  kontextFabrik?: (blockId: number) => KontextHandler<HTMLButtonElement>;
  /** Druck auf den Block oder eine seiner Kanten; ohne (gesperrte Zeile) wird nur geöffnet. */
  onDruck?: BlockDruck;
  onKlick: (blockId: number) => void;
}

/** Druck auf einen Block: verschieben oder eine Kante ziehen. */
type BlockDruck = (
  e: ReactPointerEvent,
  art: 'verschieben' | 'anfang' | 'ende',
  block: RasterBlock,
) => void;

/** Daten eines Blocks als Ziel gezogener Personen. */
export interface BlockZielDaten {
  blockId: number;
  name: string;
}

/**
 * Eine Kachel zeichnet nur neu, wenn sich ihre Angaben ändern: beim Ziehen eines anderen Blocks
 * bleibt sie stehen (LLH-2474). Alle Rückrufe kommen deshalb stabil vom Raster.
 */
const BlockKachel = memo(function BlockKachel({
  block,
  zeileTitel,
  links,
  griffAnfang,
  griffEnde,
  breite,
  hoehe,
  laeuft,
  gezogen,
  darfSchreiben,
  personenZiel,
  formatZeit,
  formatZeitraum,
  kontextFabrik,
  onDruck,
  onKlick,
}: BlockKachelProps) {
  const kanten = useMemo(
    () => ({ anfang: griffAnfang, ende: griffEnde }),
    [griffAnfang, griffEnde],
  );
  const kontext = useMemo(() => kontextFabrik?.(block.id), [kontextFabrik, block.id]);
  const { token, rollen } = useRollen();
  const einzug = blockEinzug(token.marginSM);
  const zeit = formatZeitraum(block.von, block.bis);
  const name = `${zeileTitel} ${zeit}`;
  const instanz = useId();
  const { setNodeRef, isOver } = useDroppable({
    id: `schichtplan-block-${block.id}${instanz}`,
    data: { blockId: block.id, name } satisfies BlockZielDaten,
    disabled: !personenZiel,
  });
  const ton = statusFlaeche(rollen, AMPEL_TON[block.ampel]);
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-lfh="schichtplan-block"
      data-block-id={block.id}
      data-ampel={block.ampel}
      data-laeuft={laeuft || undefined}
      data-darueber={isOver ? 'ja' : undefined}
      aria-label={`${name}, ${block.text}, ${block.ampelWort}`}
      title={`${zeit} · ${block.text} · ${block.ampelWort}`}
      {...kontext}
      onClick={() => onKlick(block.id)}
      onPointerDown={(e) => {
        const rand = e.currentTarget.getBoundingClientRect();
        onDruck?.(e, griffAn(e.clientX - rand.left, rand.width, kanten), block);
        kontext?.onPointerDown(e);
      }}
      style={{
        position: 'absolute',
        left: links,
        width: breite,
        top: einzug,
        height: hoehe - 2 * einzug,
        minWidth: 2,
        padding: 0,
        paddingInline: Math.min(token.paddingXS, Math.max(0, breite / 4)),
        margin: 0,
        // Ohne Kurzform: `border` neben `borderLeftWidth` warnt React beim Wechsel der Farbe.
        borderStyle: 'solid',
        borderColor: ton.kante,
        borderWidth: `1px 1px 1px ${kantenbreite(BLOCK_KANTE_LINKS)}`,
        outline: isOver ? `2px solid ${rollen.bedien}` : undefined,
        outlineOffset: 1,
        boxShadow: laeuft ? `inset 0 0 0 1px ${ton.kante}` : undefined,
        background: ton.grund,
        color: ton.text,
        opacity: gezogen ? 0.4 : 1,
        cursor: darfSchreiben ? 'grab' : 'pointer',
        // `clip` statt `hidden`: Der Block schneidet ab, ohne selbst Rollbereich zu werden. Sonst
        // bezöge sich die stehende Beschriftung auf ihn statt auf das Raster (LLH-2610).
        overflow: 'clip',
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        lineHeight: 1.2,
        fontWeight: laeuft ? 600 : 400,
        zIndex: EBENE.block,
      }}
    >
      {breite < KURZ_BLOCK_PX ? (
        <span
          data-lfh="schichtplan-block-kurz"
          style={{ ...schriftStil('meta'), whiteSpace: 'nowrap' }}
        >
          {breite < SCHMAL_BLOCK_PX
            ? (block.anzahl ?? '')
            : block.anzahl != null
              ? `${formatZeit(block.von)} · ${block.anzahl}`
              : formatZeit(block.von)}
        </span>
      ) : null}
      {breite < KURZ_BLOCK_PX && wortPasst(block.ampelWort, breite) ? (
        // Die Ampel nie nur als Farbe: das Wort steht, wo es ganz hineinpasst (LLH-2418, A5).
        <span
          data-lfh="schichtplan-block-ampel"
          style={{ ...schriftStil('meta'), whiteSpace: 'nowrap' }}
        >
          {block.ampelWort}
        </span>
      ) : null}
      {breite < KURZ_BLOCK_PX ? null : (
        // Rollt der Anfang eines langen Blocks unter die Postenspalte, bleibt die Beschriftung an
        // ihrem Rand stehen, bis das Ende des Blocks sie mitnimmt (LLH-2610). So breit wie ihr
        // Inhalt, sonst hätte sie im Block keinen Platz zum Wandern.
        <span
          data-lfh="schichtplan-block-beschriftung"
          style={{
            position: 'sticky',
            left: TITEL_BREITE + BLOCK_KANTE_LINKS + token.paddingXS,
            alignSelf: 'flex-start',
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            maxWidth: '100%',
          }}
        >
          <span style={{ ...schriftStil('meta'), whiteSpace: 'nowrap' }}>
            {zeit} · {block.ampelWort}
          </span>
          <span
            style={{
              // Das Gewicht erbt vom Block: ein laufender Block steht fett.
              ...schriftStil('textKlein'),
              fontWeight: 'inherit',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '100%',
            }}
          >
            {block.text}
          </span>
        </span>
      )}
      {kanten.anfang && <span aria-hidden="true" style={kanteStil('left')} />}
      {kanten.ende && <span aria-hidden="true" style={kanteStil('right')} />}
    </button>
  );
});

function kanteStil(seite: 'left' | 'right'): CSSProperties {
  return {
    position: 'absolute',
    [seite]: 0,
    insetBlock: 0,
    width: KANTE_PX,
    cursor: 'ew-resize',
  };
}
