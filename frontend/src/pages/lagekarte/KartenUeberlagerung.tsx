import {
  IconFadenkreuz,
  IconKompass,
  IconLineal,
  IconMinus,
  IconOrtsmarke,
  IconPlus,
  IconSeitenleisteAuf,
  IconSeitenleisteZu,
  IconStandortZiel,
  IconStift,
} from '../../icons';
import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Popover } from 'antd';
import {
  naechsterIndex,
  monoStil,
  segmentStil,
  segmentZelleStil,
  useRollen,
  zielEinzug,
} from '../../components/instrument';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { useZeigerLage, type ZeigerQuelle } from './mausPosition';
import { blindHinweis, type GrundlageOption, type GrundlageWert } from './leistenDaten';
import '../../theme/sprache.css';
import './lagekarte.css';

/**
 * Überlagerungen der Kartenfläche: oben links Kartengrundlage und Zeigerkoordinate, oben rechts der
 * Knopfblock (Zoom, Nordung, Eigenposition, Messen, Zeichenwerkzeuge, ab `lg` der Leisten-Umschalter).
 *
 * Kein aufspannender Rahmen: jeder Block ist einzeln positioniert, sonst schluckte ein Elternteil
 * über der ganzen Karte jedes Ziehen (vgl. `KartenFuss`).
 */

/** `data-lfh` des Knopfs „Zeichenwerkzeuge“ (LLH-1038). */
export const ZEICHENWERKZEUGE_KNOPF = 'zeichenwerkzeuge-knopf';

/** `data-lfh` des Knopfs „Zeichen“ (LLH-2575): Fokus-Rückgabe und Außenklick der Schnellwahl. */
export const ZEICHEN_KNOPF = 'zeichen-knopf';

/** Abstand der Überlagerungen zum Kartenrand — derselbe wie der des Kartenfusses. */
export const UEBERLAGERUNG_RAND = 12;

/**
 * Die Fuge zwischen den Kartenknöpfen ist eine Haarlinie, kein Abstand: sie zeigt `linieStark`
 * durch und bleibt in jeder Dichte 1 px, wie die Fuge des Kennzahlenbands (LFH-703). Den
 * Zielabstand hält der Einzug der Zelle ({@link kartenKnopfZelleStil}).
 */
const KNOPF_FUGE = 1;

/**
 * Rasterzelle eines Kartenknopfs — rein und exportiert. Zielabstand (LFH-865, Muster LFH-630,
 * Bedien-Leitlinie Kriterium 2): der Knopf rückt in seiner Zelle um {@link zielEinzug}
 * (0 / 4 / 8 px) ab, benachbarte Knöpfe stehen so in `komfortabel` ≥ 8 px, in `handschuh`
 * ≥ 16 px auseinander, die Fuge bleibt 1 px. NUR IN STAPELRICHTUNG: der Block ist eine Spalte,
 * Nachbarn hat ein Knopf nur oben und unten. Ein Einzug auch links und rechts machte den Block
 * breiter, ohne einen Abstand zu gewinnen, und verschöbe die Kanten, an denen Kartenfuß und
 * linke Überlagerung enden (`fussStil`, `maxWidth` unten). Der Knopf behält seine Kante
 * (Treffhöhe), der Block wird je Knopf um 2 × Einzug höher. Grund der Zelle:
 * `.lfh-kartenknopf-zelle` (`lagekarte.css`); Hover, Fokus und „eingerastet“ bleiben am Knopf,
 * sie zeigen, wo ein Tippen wirkt.
 */
export function kartenKnopfZelleStil(token: { controlHeight: number }): CSSProperties {
  return { display: 'flex', paddingBlock: zielEinzug(token), paddingInline: 0 };
}

/**
 * Kantenlänge eines Kartenknopfs: der Entwurf zeichnet 32 px, die Dichte-Staffel verlangt
 * mindestens `controlHeight`. Es gilt das Größere — rein und exportiert.
 */
export function kartenKnopfKante(token: { controlHeight: number }): number {
  return Math.max(32, token.controlHeight);
}

/** Reserve links und rechts neben dem Wort (antds `paddingXXS`, in jeder Stufe 4 px). */
const WORT_RAND = 4;

/**
 * Breite eines Kartenknopfs und damit des ganzen Knopfblocks (LLH-1751, design.md D1 der Change
 * `openspec/changes/archive/2026-11-16-bo5wokwi-lagekarte-knoepfe-leiste-zoom/`): mindestens die Kante, und breit genug für das längste
 * Wort unter dem Symbol („Zeichnen“, „Position“: 8 Zeichen, rund 0,6 em je Zeichen). Der Block ist
 * eine Spalte, deshalb tragen alle Knöpfe diese Breite, auch die Zoomknöpfe ohne Wort. Kartenfuß
 * und linke Überlagerung enden an ihr (`fussStil`, `maxWidth`) — rein und exportiert.
 */
export function kartenKnopfBreite(token: { controlHeight: number; fontSizeSM: number }): number {
  return Math.max(kartenKnopfKante(token), Math.ceil(8 * 0.6 * token.fontSizeSM) + 2 * WORT_RAND);
}

/**
 * Höhe eines Kartenknopfs mit Wort: Symbol, darunter eine Wortzeile. In `kompakt` reicht die Kante
 * von 32 px dafür nicht, dort wächst der Knopf auf 44 px; ab `komfortabel` fasst die Kante beides.
 */
export function kartenKnopfHoeheMitWort(token: { controlHeight: number }): number {
  return Math.max(kartenKnopfKante(token), 44);
}

/**
 * Nächster WÄHLBARER Index nach einer Pfeil-/Pos1-/Ende-Taste: gesperrte Segmente werden
 * übersprungen. `null`, wenn die Taste nicht wandert oder nichts wählbar ist.
 */
export function naechsterFreierIndex(
  taste: string,
  aktuell: number,
  gesperrt: readonly boolean[],
): number | null {
  const n = gesperrt.length;
  if (n === 0 || gesperrt.every(Boolean)) return null;
  // Pos1/Ende: vom Rand aus in Gegenrichtung zum ersten freien.
  if (taste === 'Home' || taste === 'End') {
    const reihe = [...Array(n).keys()];
    const folge = taste === 'Home' ? reihe : reihe.reverse();
    return folge.find((i) => !gesperrt[i]) ?? null;
  }
  let i = naechsterIndex(taste, aktuell, n);
  for (let schritt = 0; i != null && schritt < n; schritt++) {
    if (!gesperrt[i]) return i;
    i = naechsterIndex(taste, i, n);
  }
  return null;
}

/**
 * Segmentleiste der Kartengrundlage — lokale Ergänzung zu `components/instrument/Segmentleiste`
 * (einzeilig, Hinweiszeile). Nicht konfigurierte Grundlagen stehen gesperrt da, statt zu fehlen.
 * Dieselben Klassen und dieselbe Geometrie (`segmentStil`), Tastatur nach APG mit übersprungenen
 * Sperren.
 *
 * GESPERRT wie {@link Kartenknopf} (LFH-971): `aria-disabled` statt `disabled`, der Grund als
 * Beschreibung (`aria-describedby`). Ein Tipp wählt nicht, sondern nennt den Grund als Text in der
 * Hinweiszeile unter der Leiste — auf Touch der einzige Weg, ein `title` erscheint dort nie.
 * Steht die Grundlage auf „Ohne Karte" (`blind`), trägt dieselbe Zeile dauerhaft
 * {@link blindHinweis}: sonst hielte man die schwarze Karte für defekt.
 */
export function GrundlageLeiste({
  optionen,
  wert,
  onWechsel,
  einzeilig = false,
  blindHinweisZeigen = true,
}: {
  optionen: readonly GrundlageOption[];
  wert: GrundlageWert;
  onWechsel: (wert: GrundlageWert) => void;
  /**
   * Eine Zeile, die waagerecht scrollt, statt umzubrechen: mit mehreren Online-Stilen deckte die
   * umbrechende Leiste am Tablet das obere Drittel der Karte ab. Der Fokus holt das gewählte
   * Segment in den sichtbaren Bereich.
   */
  einzeilig?: boolean;
  /**
   * `false`: der Hinweis zu „Ohne Karte" steht anderswo. Auf dem Handschirm liegt die Leiste im
   * zugeklappten Paneel, dort zeigt ihn die Karte selbst ({@link GrundlageHinweis}).
   */
  blindHinweisZeigen?: boolean;
}) {
  const { token } = useRollen();
  const grundId = useId();
  const knoepfe = useRef<(HTMLButtonElement | null)[]>([]);
  // Der zuletzt angetippte gesperrte Wert, gemerkt zur Grundlage, bei der er angetippt wurde:
  // wechselt die Grundlage (Wahl, geladene Ansicht), räumt sich der Grund ab, ein zweiter Tipp
  // auf dasselbe Segment ebenso.
  const [angetippt, setAngetippt] = useState<{ wert: GrundlageWert; bei: GrundlageWert } | null>(
    null,
  );
  const aktivIndex = optionen.findIndex((o) => o.wert === wert);
  const gesperrt = optionen.map((o) => o.gesperrt != null);
  // Roving tabindex: das gewählte Segment, ohne Wahl das erste freie.
  const tabZiel = aktivIndex >= 0 ? aktivIndex : gesperrt.findIndex((g) => !g);
  const grund =
    angetippt?.bei === wert ? optionen.find((o) => o.wert === angetippt.wert)?.gesperrt : undefined;
  const hinweise = [
    grund,
    blindHinweisZeigen && wert === 'blind' ? blindHinweis(optionen) : undefined,
  ].filter((h): h is string => h != null);

  const waehle = (o: GrundlageOption) => {
    if (o.gesperrt != null) {
      setAngetippt((vorher) =>
        vorher?.wert === o.wert && vorher.bei === wert ? null : { wert: o.wert, bei: wert },
      );
      return;
    }
    setAngetippt(null);
    onWechsel(o.wert);
  };

  const taste = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const ziel = naechsterFreierIndex(e.key, index, gesperrt);
    if (ziel == null) return;
    e.preventDefault();
    waehle(optionen[ziel]);
    knoepfe.current[ziel]?.focus();
  };

  return (
    // Die Hülle trägt Leiste und Hinweiszeile; sie ist so breit wie ihr Inhalt, höchstens wie
    // die Überlagerung, damit die einzeilige Leiste darin rollt.
    <div
      data-lfh="grundlage"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: token.marginXXS,
        maxWidth: '100%',
      }}
    >
      <div
        role="radiogroup"
        aria-label="Kartengrundlage"
        className="lfh-segmente"
        data-lfh="grundlage-leiste"
        style={{
          // Bedienbar, auch wenn die Überlagerung darüber Tipps durchreicht.
          pointerEvents: 'auto',
          ...(einzeilig
            ? { flexWrap: 'nowrap', maxWidth: '100%', overflowX: 'auto', scrollbarWidth: 'thin' }
            : {}),
        }}
      >
        {optionen.map((o, i) => {
          const aktiv = i === aktivIndex;
          const aus = o.gesperrt != null;
          const beschreibungId = aus ? `${grundId}-${i}` : undefined;
          // Zelle wie in `Segmentleiste` (Zielabstand, LFH-865); `flexShrink: 0` an der Zelle,
          // sie ist das Kind der einzeiligen Leiste.
          return (
            <span
              key={o.wert}
              role="none"
              className="lfh-segment-zelle"
              data-lfh="segment-zelle"
              style={{ ...segmentZelleStil(token), flexShrink: 0 }}
            >
              <button
                ref={(el) => {
                  knoepfe.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={aktiv}
                aria-disabled={aus || undefined}
                aria-describedby={beschreibungId}
                tabIndex={i === tabZiel ? 0 : -1}
                className={aktiv ? 'lfh-segment lfh-segment--aktiv' : 'lfh-segment'}
                onClick={() => waehle(o)}
                onKeyDown={(e) => taste(e, i)}
                // Farbe und Zeiger des Gesperrten aus `.lfh-segment[aria-disabled]`
                // (`sprache.css`) — ein Inline-Wert schlüge die Regel.
                style={{ ...segmentStil(token), whiteSpace: 'nowrap' }}
              >
                {o.label}
                {aus && (
                  // Versteckt wie in `Segmentleiste`: `aria-describedby` liest ihn trotzdem, in den
                  // Namen geht er nicht ein. Sichtbar trägt ihn nach dem Tipp die Hinweiszeile.
                  <span id={beschreibungId} hidden>
                    {o.gesperrt}
                  </span>
                )}
              </button>
            </span>
          );
        })}
      </div>
      {/* Höflich angesagt: der Grund erscheint als Antwort auf den eigenen Tipp. */}
      <div aria-live="polite">
        <GrundlageHinweis zeilen={hinweise} />
      </div>
    </div>
  );
}

/**
 * Hinweiszeile der Kartengrundlage (Sperrgrund, „Ohne Karte") — unter der Leiste und, auf dem
 * Handschirm, allein über der Karte. Ohne Zeilen nichts.
 */
export function GrundlageHinweis({ zeilen }: { zeilen: readonly string[] }) {
  const { token, rollen } = useRollen();
  if (zeilen.length === 0) return null;
  return (
    <div
      data-lfh="grundlage-hinweis"
      style={{
        // Reiner Text über der Karte: ein Tipp darauf gehört der Karte darunter (die linke
        // Überlagerung reicht durch). Auf dem kleinen Ausschnitt (Handschirm quer, Messmodus am
        // Tablet) läge sonst ein Ziel unter dem Hinweis.
        pointerEvents: 'none',
        padding: `${token.paddingXXS}px ${token.paddingSM}px`,
        background: rollen.kopf,
        border: `1px solid ${rollen.linieStark}`,
        color: rollen.text2,
        fontSize: token.fontSizeSM,
        lineHeight: token.lineHeightSM,
      }}
    >
      {zeilen.map((h) => (
        <div key={h}>{h}</div>
      ))}
    </div>
  );
}

/** Zeigerkoordinate im Format der Einsatz-Einstellungen (Mono 11, Fadenkreuz in `bedien`). */
function ZeigerKoordinate({ quelle }: { quelle: ZeigerQuelle }) {
  const { token, rollen } = useRollen();
  const { formatKoordinate } = useAnzeigeKonventionen();
  const lage = useZeigerLage(quelle);
  return (
    // Nur mit feinem Zeiger (`.lfh-nur-feiner-zeiger`, LFH-712/LFH-971): gespeist wird sie über
    // `mousemove`, auf reinem Touch bliebe sie ein „—“-Kästchen, das wie ein Fehler aussieht. Die
    // Klasse sitzt an einer Hülle ohne Inline-`display` — der schlüge die Regel.
    <div
      className="lfh-nur-feiner-zeiger"
      style={{ alignSelf: 'flex-start', pointerEvents: 'auto' }}
    >
      <div
        data-lfh="zeiger-koordinate"
        title="Position des Zeigers"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: token.marginXS,
          minHeight: 28,
          padding: `0 ${token.paddingSM}px`,
          background: rollen.kopf,
          border: `1px solid ${rollen.linieStark}`,
          color: rollen.gedaempft,
          ...monoStil('monoFein'),
        }}
      >
        <span aria-hidden="true" style={{ display: 'inline-flex', color: rollen.bedien }}>
          <IconFadenkreuz size={14} />
        </span>
        {lage ? formatKoordinate(lage.lat, lage.lon) : '—'}
      </div>
    </div>
  );
}

/** Nur für Vorlesende sichtbar — der Grund einer Sperre steht so auch ohne Antippen am Knopf. */
const NUR_VORLESEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

function Kartenknopf({
  beschriftung,
  wort,
  onClick,
  onPointerDown,
  tastenkuerzel,
  kante,
  breite,
  farbe,
  gedrueckt,
  ausgeklappt,
  steuert,
  kennung,
  sperrGrund,
  children,
}: {
  beschriftung: string;
  /**
   * Sichtbares Wort unter dem Symbol (LLH-1751): der Name steht so auch auf Touch da, wo ein
   * `title` nie erscheint. Ohne Wort (Zoom: „+“ und „−“ sind eindeutig) bleibt der Knopf so hoch
   * wie die Kante.
   */
  wort?: string;
  onClick: () => void;
  /** Woher ein Druck kommt (Maus, Finger), bevor `onClick` läuft. */
  onPointerDown?: (e: PointerEvent<HTMLButtonElement>) => void;
  /** Tastenkürzel des Knopfs, nur in `aria-keyshortcuts` (`frontend/AGENTS.md`, Tastaturvertrag). */
  tastenkuerzel?: string;
  kante: number;
  /** Breite des Knopfblocks ({@link kartenKnopfBreite}); alle Knöpfe des Blocks gleich breit. */
  breite: number;
  farbe: string;
  /** Gesetzt = Umschalter; der Zustand steht in `aria-pressed`, die Optik folgt daraus (CSS). */
  gedrueckt?: boolean;
  /** Gesetzt = Auf-/Zu-Schalter einer Fläche (`aria-expanded`), die `steuert` benennt. */
  ausgeklappt?: boolean;
  steuert?: string;
  /** `data-lfh` des Knopfs (Fokus-Rückgabe und Außenklick des Werkzeugmenüs, e2e). */
  kennung?: string;
  /**
   * Gesetzt = gesperrt. `aria-disabled` statt `disabled`: der Knopf bleibt in der Tab-Folge und
   * nimmt den Klick — der zeigt den Grund als Text am Knopf (auf Touch der einzige Weg, ein `title`
   * erscheint dort nie); Vorlesende bekommen ihn über `aria-describedby`.
   */
  sperrGrund?: string | null;
  children: ReactNode;
}) {
  const { token } = useRollen();
  const grundId = useId();
  const knopf = (
    <button
      type="button"
      aria-label={beschriftung}
      aria-pressed={gedrueckt}
      aria-keyshortcuts={tastenkuerzel}
      onPointerDown={onPointerDown}
      aria-expanded={ausgeklappt}
      aria-controls={steuert}
      data-lfh={kennung}
      aria-disabled={sperrGrund != null ? true : undefined}
      aria-describedby={sperrGrund != null ? grundId : undefined}
      // Mit Wort doppelte ein `title` nur, was dasteht; ohne Wort bleibt er für die Maus.
      title={sperrGrund ?? (wort ? undefined : beschriftung)}
      onClick={sperrGrund != null ? undefined : onClick}
      className="lfh-kartenknopf"
      style={{
        width: breite,
        height: wort ? kartenKnopfHoeheMitWort(token) : kante,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: token.marginXXS,
        paddingBlock: 0,
        paddingInline: wort ? token.paddingXXS : 0,
        margin: 0,
        border: 0,
        // Gesperrt: Farbe und Zeiger aus `.lfh-kartenknopf[aria-disabled]` (`lagekarte.css`) — ein
        // Inline-Wert schlüge die Regel.
        ...(sperrGrund != null ? {} : { color: farbe, cursor: 'pointer' }),
      }}
    >
      <span aria-hidden="true" style={{ display: 'inline-flex' }}>
        {children}
      </span>
      {wort && (
        // Für Vorlesende trägt der Knopf seinen Namen (`aria-label`), das Wort ist dessen Kurzform.
        <span
          aria-hidden="true"
          data-lfh="kartenknopf-wort"
          style={{ fontSize: token.fontSizeSM, lineHeight: 1.2, whiteSpace: 'nowrap' }}
        >
          {wort}
        </span>
      )}
    </button>
  );
  return (
    <span
      role="none"
      className="lfh-kartenknopf-zelle"
      data-lfh="kartenknopf-zelle"
      style={kartenKnopfZelleStil(token)}
    >
      {sperrGrund == null ? (
        knopf
      ) : (
        <>
          <Popover trigger={['click']} placement="left" content={sperrGrund}>
            {knopf}
          </Popover>
          <span id={grundId} style={NUR_VORLESEN}>
            {sperrGrund}
          </span>
        </>
      )}
    </span>
  );
}

interface KartenUeberlagerungProps {
  /** Wahl der Kartengrundlage (`GrundlageLeiste`); `null` = steht anderswo (Handschirm). */
  grundlage: ReactNode;
  /**
   * Livebild der Drohne (LLH-2137): steht als letztes Element im linken Block, unter der
   * Zeigerkoordinate, und liegt so nie über ihm. Nicht gesetzt → nichts.
   */
  livebild?: ReactNode;
  zeigerQuelle: ZeigerQuelle;
  onZoomRein: () => void;
  onZoomRaus: () => void;
  onNorden: () => void;
  /**
   * Knopf „Zeichenwerkzeuge“ (LLH-1038): klappt das Werkzeugmenü an der Karte auf und zu
   * (`Werkzeugmenue.tsx`, die Seite hält den Zustand). Ohne Schreibrecht nicht gesetzt → kein Knopf.
   */
  zeichenwerkzeuge?: { offen: boolean; steuert: string; onUmschalten: () => void };
  /**
   * Knopf „Zeichen“ (LLH-2575): klappt die Schnellwahl für taktische Zeichen auf und zu
   * (`Schnellwahl.tsx`), Taste Z. `quelle` sagt, ob der Druck per Maus kam (Fokus ins Suchfeld).
   * Ohne Schreibrecht nicht gesetzt → kein Knopf.
   */
  zeichen?: {
    offen: boolean;
    steuert: string;
    onUmschalten: (quelle: 'maus' | 'touch') => void;
  };
  /**
   * Messwerkzeug an/aus. Steht auch ohne Schreibrecht da: gemessen wird nur, gespeichert nichts.
   * Nicht gesetzt (z. B. `personen/BetroffeneKarte.tsx`) → kein Knopf.
   */
  onMessen?: () => void;
  messenAktiv?: boolean;
  /**
   * Eigenposition: Umschalter, auch ohne Schreibrecht. `sperrGrund` gesetzt → gesperrt mit Grund.
   * Nicht gesetzt → kein Knopf.
   */
  eigenposition?: { an: boolean; sperrGrund: string | null; onUmschalten: () => void };
  /**
   * Leiste ein-/ausblenden, nur ab `lg`: dort steht der Umschalter an der Leistenkante. Im
   * Seitenkopf hob ein 72-px-Knopf den Kopf so weit, dass die Zeitachse am Tablet über die Hälfte
   * der Karte belegte (`e2e/leisten-flaeche.spec.ts`). Unter `lg` steht er im Seitenkopf.
   */
  leiste?: { sichtbar: boolean; sperrGrund: string | null; onUmschalten: () => void };
}

export default function KartenUeberlagerung(props: KartenUeberlagerungProps) {
  const { token, rollen } = useRollen();
  const kante = kartenKnopfKante(token);
  const breite = kartenKnopfBreite(token);
  // Woher der Druck auf „Zeichen“ kam: per Finger fokussiert die Schnellwahl ihr Suchfeld nicht.
  const zeichenQuelle = useRef<'maus' | 'touch'>('maus');
  const blockStil: CSSProperties = {
    position: 'absolute',
    top: UEBERLAGERUNG_RAND,
    zIndex: 5,
  };
  return (
    <>
      <div
        data-lfh="karten-ueberlagerung-links"
        style={{
          ...blockStil,
          left: UEBERLAGERUNG_RAND,
          // Platz für den Knopfblock lassen — sonst überdeckt eine lange Stil-Liste die Zoomknöpfe.
          maxWidth: `calc(100% - ${breite + 3 * UEBERLAGERUNG_RAND}px)`,
          display: 'flex',
          flexDirection: 'column',
          // Nicht strecken: die Segmentleiste und die Koordinate sind so breit wie ihr Inhalt.
          alignItems: 'flex-start',
          // Der Block reicht Tipps durch, bedienbar sind nur seine Ziele (Muster `KartenFuss`):
          // der Hinweis unter der Leiste macht ihn so breit wie die Überlagerung (LFH-971).
          pointerEvents: 'none',
          gap: token.marginXS,
        }}
      >
        {props.grundlage}
        <ZeigerKoordinate quelle={props.zeigerQuelle} />
        {props.livebild}
      </div>
      {/* Fugenraster: Knopfzellen mit 1 px Fuge auf `linieStark`, Einzug in der Zelle (LFH-865).
          Der Block endet am unteren Kartenrand und rollt, wenn er höher wäre: im Handschuh mit
          eingeblendeter Leiste ist die Karte am Handschirm nur gut 300 px hoch, der Block mit
          sechs Knöpfen über 500 px. Ohne die Grenze lag er über der Leiste unter der Karte und
          fing deren Klicks ab (`e2e/fokus-verdeckung.spec.ts`, „Bild einpassen“ bei 390 px).
          Keine Laufleiste: sie nähme den Knöpfen Breite; der angeschnittene Knopf zeigt, dass
          es weitergeht, und der Fokus rollt ihn herein. */}
      <div
        role="group"
        aria-label="Kartensteuerung"
        data-lfh="karten-knoepfe"
        style={{
          ...blockStil,
          right: UEBERLAGERUNG_RAND,
          display: 'flex',
          flexDirection: 'column',
          gap: KNOPF_FUGE,
          maxHeight: `calc(100% - ${2 * UEBERLAGERUNG_RAND}px)`,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          scrollbarWidth: 'none',
          background: rollen.linieStark,
          border: `1px solid ${rollen.linieStark}`,
        }}
      >
        <Kartenknopf
          beschriftung="Hineinzoomen"
          onClick={props.onZoomRein}
          kante={kante}
          breite={breite}
          farbe={rollen.gedaempft}
        >
          <IconPlus size={16} />
        </Kartenknopf>
        <Kartenknopf
          beschriftung="Herauszoomen"
          onClick={props.onZoomRaus}
          kante={kante}
          breite={breite}
          farbe={rollen.gedaempft}
        >
          <IconMinus size={16} />
        </Kartenknopf>
        <Kartenknopf
          beschriftung="Nach Norden ausrichten"
          wort="Norden"
          onClick={props.onNorden}
          kante={kante}
          breite={breite}
          farbe={rollen.gedaempft}
        >
          <IconKompass size={16} />
        </Kartenknopf>
        {/* Eigenposition gehört zur Navigation (wohin schaue ich?), deshalb vor den Werkzeugen. */}
        {props.eigenposition && (
          <Kartenknopf
            beschriftung="Eigenposition"
            wort="Position"
            onClick={props.eigenposition.onUmschalten}
            kante={kante}
            breite={breite}
            farbe={props.eigenposition.an ? rollen.bedien : rollen.gedaempft}
            gedrueckt={props.eigenposition.an}
            sperrGrund={props.eigenposition.sperrGrund}
          >
            <IconStandortZiel size={16} />
          </Kartenknopf>
        )}
        {/* Reihenfolge wie im Entwurf S5: Lineal vor Stift. */}
        {props.onMessen && (
          <Kartenknopf
            beschriftung="Messen"
            wort="Messen"
            onClick={props.onMessen}
            kante={kante}
            breite={breite}
            farbe={props.messenAktiv ? rollen.bedien : rollen.gedaempft}
            gedrueckt={props.messenAktiv ?? false}
          >
            <IconLineal size={16} />
          </Kartenknopf>
        )}
        {props.zeichen && (
          <Kartenknopf
            beschriftung="Zeichen setzen"
            wort="Zeichen"
            onClick={() => {
              const quelle = zeichenQuelle.current;
              zeichenQuelle.current = 'maus';
              props.zeichen?.onUmschalten(quelle);
            }}
            onPointerDown={(e) => {
              zeichenQuelle.current = e.pointerType === 'mouse' ? 'maus' : 'touch';
            }}
            tastenkuerzel="Z"
            kante={kante}
            breite={breite}
            farbe={rollen.bedien}
            ausgeklappt={props.zeichen.offen}
            steuert={props.zeichen.offen ? props.zeichen.steuert : undefined}
            kennung={ZEICHEN_KNOPF}
          >
            <IconOrtsmarke size={16} />
          </Kartenknopf>
        )}
        {props.zeichenwerkzeuge && (
          <Kartenknopf
            beschriftung="Zeichenwerkzeuge"
            wort="Zeichnen"
            onClick={props.zeichenwerkzeuge.onUmschalten}
            kante={kante}
            breite={breite}
            farbe={rollen.bedien}
            ausgeklappt={props.zeichenwerkzeuge.offen}
            // Zugeklappt steht das Menü nicht im Baum — dann verweist der Knopf auf nichts.
            steuert={props.zeichenwerkzeuge.offen ? props.zeichenwerkzeuge.steuert : undefined}
            kennung={ZEICHENWERKZEUGE_KNOPF}
          >
            <IconStift size={16} />
          </Kartenknopf>
        )}
        {props.leiste && (
          <Kartenknopf
            beschriftung={props.leiste.sichtbar ? 'Leiste ausblenden' : 'Leiste einblenden'}
            wort="Leiste"
            onClick={props.leiste.onUmschalten}
            kante={kante}
            breite={breite}
            farbe={rollen.gedaempft}
            ausgeklappt={props.leiste.sichtbar}
            steuert="lagekarte-leiste"
            sperrGrund={props.leiste.sperrGrund}
          >
            {props.leiste.sichtbar ? (
              <IconSeitenleisteZu size={16} />
            ) : (
              <IconSeitenleisteAuf size={16} />
            )}
          </Kartenknopf>
        )}
      </div>
    </>
  );
}
