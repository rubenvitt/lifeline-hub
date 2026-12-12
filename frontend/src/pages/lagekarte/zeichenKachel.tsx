/**
 * Kachel-Bausteine der Zeichenwahl (aus dem früheren `FreiesZeichenPicker`, LFH-836; seit LLH-2578
 * eigene Datei): ein Zeichen auf der Zeichenplatte, die Geometrie und Farben einer Katalog-Kachel,
 * das durchsuchbare Kachel-Raster und das Farbfeld der Palette. Schnellwahl, Baukasten und
 * Inspector teilen sie.
 */
import { IconMinus } from '../../icons';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Input } from 'antd';
import type { Drawing } from '@einsatzzeichen/schema';
import type { Farbrollen } from '../../theme/tokens';
import { Stapel, Textstufe, useRollen } from '../../components/instrument';
import { ZeichenBild } from '../../zeichen/EinsatzZeichen';

/** Kantenlänge der Zeichnung in einer Kachel. Ab 40 px bleibt die DV-102-Binnenzeichnung
 *  (Fachaufgabe im Grundzeichen) unterscheidbar. */
export const KACHEL_BILD = 40;


/**
 * Ein Zeichen auf der Zeichenplatte (Rolle `zeichenPlatte`, LFH-836): die Bibliothek zeichnet mit
 * schwarzer Tinte, nachts trüge das dunkle Paneel sie nicht. Die Platte deckt genau die Zeichenfläche
 * (keine Lageänderung); am Tag ist sie durchsichtig. Picker-Kacheln, Vorschau, „Zuletzt verwendet“
 * und die Symbolkachel des Inspectors nehmen sie, die Karte nicht (LFH-833).
 */
export function ZeichenAufPlatte({ drawing, size }: { drawing: Drawing; size: number }) {
  const { rollen } = useRollen();
  return (
    <span
      aria-hidden
      data-lfh="zeichen-platte"
      style={{ display: 'flex', width: size, height: size, background: rollen.zeichenPlatte }}
    >
      <ZeichenBild drawing={drawing} size={size} />
    </span>
  );
}

/**
 * Höhe eines Rasters, das mit der letzten GANZEN Reihe endet — rein und exportiert. `kacheln` sind
 * Ober- und Unterkante jeder Kachel relativ zum Raster. Die Reihen sind verschieden hoch (ein Name
 * bricht um); eine feste Rechnung schnitt die nächste Reihe mitten im Namen an. `undefined`, wenn
 * alle Reihen passen.
 */
export function ganzeReihenHoehe(
  kacheln: readonly { oben: number; unten: number }[],
  reihen: number,
): number | undefined {
  const oben = [...new Set(kacheln.map((k) => k.oben))].sort((a, b) => a - b);
  if (oben.length <= reihen) return undefined;
  const grenze = oben[reihen];
  return Math.max(...kacheln.filter((k) => k.oben < grenze).map((k) => k.unten));
}

/** Kachel-Höhen, bis das Raster scrollt. Die Suche ist der eigentliche Weg zum Ziel. */
const RASTER_REIHEN = 4;

/** Mindestspaltenbreite: lange Kachelnamen brechen in zwei Zeilen um, statt die Leiste (300 px)
 *  auf zwei Spalten zu drücken. */
const SPALTE_MIN = 78;

/**
 * Trefflächen-Geometrie einer Katalog-Kachel — rein und exportiert. Boden ist die Dichte-Staffel
 * (`controlHeight`) in Höhe und Breite; Radius aus dem Token.
 */
export function kachelStil(token: {
  controlHeight: number;
  paddingXS: number;
  borderRadius: number;
  fontSizeSM: number;
}): CSSProperties {
  return {
    minHeight: token.controlHeight,
    minWidth: token.controlHeight,
    padding: token.paddingXS,
    borderRadius: token.borderRadius,
    // Der Kachelname erbt die Schriftgröße von hier — kein eigenes Pixelmaß am Text.
    fontSize: token.fontSizeSM,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    cursor: 'pointer',
    borderStyle: 'solid',
    borderWidth: 1,
  };
}

/**
 * Farben einer Kachel aus den Rollen des aktiven Modus — rein und exportiert. Gewählt und
 * hervorgehoben liegen auf `flaeche3`, nicht `flaeche2` (die am Tag auf `paneel` unsichtbar ist).
 * Die Wahl trägt zusätzlich den Bedienrand; der zweite Kanal ist `aria-checked`.
 */
export function kachelFarben(
  rollen: Farbrollen,
  gewaehlt: boolean,
  hervorgehoben = false,
): CSSProperties {
  return {
    // Ruhe-Rand ist `steuerRahmen`: `linie` ist dekorativ und hält WCAG 1.4.11 nicht.
    borderColor: gewaehlt ? rollen.bedien : rollen.steuerRahmen,
    background: gewaehlt || hervorgehoben ? rollen.flaeche3 : rollen.paneel,
    color: rollen.text,
  };
}

export interface RasterEintrag {
  /** `null` ist die Leer-Kachel („Kein Grundzeichen“, „Kein Symbol“). */
  id: string | null;
  label: string;
  /** Weitere Suchbegriffe neben Name und Kennung. */
  suche?: string;
  drawing?: Drawing | null;
}

function passt(eintrag: RasterEintrag, suche: string): boolean {
  const s = suche.trim().toLowerCase();
  if (!s) return true;
  return [eintrag.label, eintrag.id ?? '', eintrag.suche ?? ''].some((t) =>
    t.toLowerCase().includes(s),
  );
}

/** `data-id` einer Kachel; `''` steht für „keins" (die Leer-Kachel eines Rasters). */
function idAus(el: HTMLElement | null): string | null | undefined {
  if (!el) return undefined;
  const roh = el.dataset.id;
  if (roh == null) return undefined;
  return roh === '' ? null : roh;
}

interface KachelProps {
  id: string | null;
  label: string;
  drawing: Drawing | null | undefined;
  gewaehlt: boolean;
  tabbar: boolean;
  stil: CSSProperties;
}

/**
 * Eine Katalog-Kachel: Zeichnung und Name — ein Piktogramm allein ist keine Beschriftung, und die
 * Namen durchsucht die Suche. Die Grafik hängt in einer `aria-hidden`-Hülle und trägt ihren eigenen
 * `idPrefix` (`ZeichenBild`), sonst kollidierten die SVG-ids der Kacheln.
 *
 * `memo` plus Klick-/Tasten-Delegation an der Gruppe: eine Pfeilfunktion je Kachel wechselte bei
 * jedem Anschlag die Identität. Das Stilobjekt kommt identitätsstabil vom Raster.
 */
const Kachel = memo(function Kachel(p: KachelProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={p.gewaehlt}
      tabIndex={p.tabbar ? 0 : -1}
      data-id={p.id ?? ''}
      style={p.stil}
    >
      <span aria-hidden style={{ display: 'flex', height: KACHEL_BILD, alignItems: 'center' }}>
        {p.id == null ? (
          <IconMinus style={{ fontSize: KACHEL_BILD / 2 }} />
        ) : p.drawing ? (
          <ZeichenAufPlatte drawing={p.drawing} size={KACHEL_BILD} />
        ) : null}
      </span>
      <span style={{ lineHeight: 1.15, textAlign: 'center', wordBreak: 'break-word' }}>
        {p.label}
      </span>
    </button>
  );
});

export interface RasterProps {
  /** Zugleich der zugängliche Name der Radiogruppe. */
  gruppenName: string;
  suchName: string;
  autoFocus?: boolean;
  eintraege: readonly RasterEintrag[];
  gewaehlt: string | null;
  onWaehle: (id: string | null) => void;
  /** Enter auf einer Kachel oder im Suchfeld: wählen UND absenden (D4). */
  onWaehleUndSende?: (id: string | null) => void;
}

const PFEILE: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Suchfeld plus Kachel-Raster. Der Suchtext ist Bedienzustand und liegt hier, nicht in der Spec —
 * sonst liefe jeder Anschlag als Entwurfsänderung durch die Kartenseite.
 */
export function Raster({
  gruppenName,
  suchName,
  autoFocus,
  eintraege,
  gewaehlt,
  onWaehle,
  onWaehleUndSende,
}: RasterProps) {
  const { token, rollen } = useRollen();
  const [suche, setSuche] = useState('');
  const [zeigerId, setZeigerId] = useState<string | null | undefined>(undefined);
  const begriff = suche.trim();
  // Die Leer-Kachel („keins") überlebt jeden Filter, zählt aber nicht als Treffer.
  const sichtbare = eintraege.filter((e) => e.id == null || passt(e, suche));
  const treffer = sichtbare.filter((e) => e.id != null);

  // Die Stilobjekte müssen über Renders identisch bleiben, sonst setzte ein frisches Objekt `memo`
  // außer Kraft. Drei Zustände, drei Objekte.
  const basis = useMemo(() => kachelStil(token), [token]);
  const stile = useMemo(
    () => ({
      gewaehlt: { ...basis, ...kachelFarben(rollen, true) },
      zeiger: { ...basis, ...kachelFarben(rollen, false, true) },
      ruhe: { ...basis, ...kachelFarben(rollen, false) },
    }),
    [basis, rollen],
  );

  // Rollender Tabstopp: die Gruppe ist ein Tabstopp. Ist die Auswahl weggefiltert, übernimmt die
  // erste sichtbare Kachel.
  const tabbarId = sichtbare.some((e) => e.id === gewaehlt) ? gewaehlt : (sichtbare[0]?.id ?? null);

  // Sichtbare Höhe auf ganze Reihen gemessen (die Reihen sind verschieden hoch); bis zur ersten
  // Messung und ohne Layout (jsdom) gilt die Schätzung.
  const rasterRef = useRef<HTMLDivElement>(null);
  const [hoehe, setHoehe] = useState<number | undefined>(
    (KACHEL_BILD + token.controlHeight) * RASTER_REIHEN,
  );
  useLayoutEffect(() => {
    const raster = rasterRef.current;
    if (!raster) return;
    const messen = () => {
      const kacheln = Array.from(raster.children as HTMLCollectionOf<HTMLElement>).map((k) => ({
        oben: k.offsetTop,
        unten: k.offsetTop + k.offsetHeight,
      }));
      if (kacheln.every((k) => k.unten === 0)) return;
      const neu = ganzeReihenHoehe(kacheln, RASTER_REIHEN);
      setHoehe((alt) => (alt === neu ? alt : neu));
    };
    messen();
    if (typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver(messen);
    beobachter.observe(raster);
    return () => beobachter.disconnect();
  }, [sichtbare.length]);

  const kachelVon = (ziel: EventTarget) =>
    (ziel as HTMLElement).closest<HTMLElement>('[role="radio"]');

  const aufKlick = (e: MouseEvent<HTMLDivElement>) => {
    const id = idAus(kachelVon(e.target));
    if (id !== undefined) onWaehle(id);
  };

  const aufZeiger = (e: MouseEvent<HTMLDivElement>) => {
    const id = idAus(kachelVon(e.target));
    setZeigerId((alt) => (alt === id ? alt : id));
  };

  const aufTaste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter') {
      const id = idAus(kachelVon(e.target));
      if (id === undefined) return;
      // Ohne `preventDefault` löste der Browser auf dem `<button>` zusätzlich einen Klick aus.
      e.preventDefault();
      if (onWaehleUndSende) onWaehleUndSende(id);
      else onWaehle(id);
      return;
    }
    const schritt = PFEILE[e.key];
    if (schritt == null) return;
    const kacheln = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
    if (kacheln.length === 0) return;
    const jetzt = kacheln.indexOf(document.activeElement as HTMLElement);
    const ziel = kacheln[((jetzt < 0 ? 0 : jetzt) + schritt + kacheln.length) % kacheln.length];
    e.preventDefault();
    ziel.focus();
    const id = idAus(ziel);
    if (id !== undefined) onWaehle(id);
  };

  /** Enter im Suchfeld (D4): ohne Begriff gilt die Auswahl; mit Begriff die Auswahl, wenn sie
   *  unter den Treffern steht, sonst der erste echte Treffer; ohne Treffer nichts. */
  const aufSuchEnter = () => {
    if (!onWaehleUndSende) return;
    if (begriff === '') {
      onWaehleUndSende(gewaehlt);
      return;
    }
    if (treffer.length === 0) return;
    onWaehleUndSende(treffer.some((e) => e.id === gewaehlt) ? gewaehlt : treffer[0].id);
  };

  return (
    <Stapel abstand="xxs">
      <Input
        aria-label={suchName}
        placeholder={suchName}
        allowClear
        autoFocus={autoFocus}
        value={suche}
        onChange={(e) => setSuche(e.target.value)}
        onPressEnter={aufSuchEnter}
      />
      <div
        ref={rasterRef}
        role="radiogroup"
        aria-label={gruppenName}
        onClick={aufKlick}
        onKeyDown={aufTaste}
        onMouseOver={aufZeiger}
        onMouseLeave={() => setZeigerId(undefined)}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(auto-fill, minmax(max(${SPALTE_MIN}px, ${
            token.controlHeight + 2 * token.paddingXS
          }px), 1fr))`,
          gap: token.marginXXS,
          maxHeight: hoehe,
          overflowY: 'auto',
          // Bezugsrahmen der Kachelkanten (`offsetTop`) für die Höhenmessung.
          position: 'relative',
        }}
      >
        {sichtbare.map((e) => (
          <Kachel
            key={e.id ?? ''}
            id={e.id}
            label={e.label}
            drawing={e.drawing}
            gewaehlt={e.id === gewaehlt}
            tabbar={e.id === tabbarId}
            stil={
              e.id === gewaehlt ? stile.gewaehlt : e.id === zeigerId ? stile.zeiger : stile.ruhe
            }
          />
        ))}
      </div>
      {treffer.length === 0 && begriff !== '' && (
        <Textstufe ton="gedaempft">Kein Treffer</Textstufe>
      )}
    </Stapel>
  );
}

/** Die Palettenfarbe als Feld neben ihrem Namen; die Farbe ist zweiter Kanal, der Name der erste. */
export function Farbfeld({ farbe, rand }: { farbe: string; rand: string }) {
  return (
    <span
      aria-hidden
      data-lfh="farbfeld"
      data-farbe={farbe}
      style={{
        display: 'inline-block',
        width: '1em',
        height: '1em',
        marginInlineEnd: '0.5em',
        verticalAlign: '-0.15em',
        background: farbe,
        border: `1px solid ${rand}`,
      }}
    />
  );
}
