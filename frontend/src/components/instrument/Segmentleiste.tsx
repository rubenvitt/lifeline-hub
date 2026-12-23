import { Tooltip } from 'antd';
import { useId, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { huelleHaptics } from '../../huelle/faehigkeiten';
import { monoStil, useRollen } from './rollenwerte';
import { zielEinzug } from './zielEinzug';
import '../../theme/sprache.css';

/**
 * Segmentleiste — Umschalter im Instrumentenstil (ETB-Filter, Basiskarte, Ansicht). Ersatz für
 * antds `Segmented`, dessen Pillenform, Schatten und Gleitanimation die Formensprache (Radius 0,
 * Fugenraster) brechen.
 *
 * SPUR (LLH-2401, Feinentwurf A „Geschärft“): die Segmente stehen ohne eigenen Grund auf einer
 * Spur aus `flaeche2` mit Haarlinie; gewählt `auswahlFlaeche` + `bedienText` + 1-px-Bedienkante
 * ringsum (eine Option mit `kante` ersetzt sie, {@link kantenStil}), ungewählt `gedaempft`, unter
 * dem Zeiger `flaeche3`, optional ein 6-px-Farbpunkt (quadratisch). Farben und
 * Hover/Fokus liegen als Klassen in `theme/sprache.css` (`.lfh-segmente`, `.lfh-segment`), weil
 * `:hover` und `:focus-visible` inline nicht erreichbar sind; die GEOMETRIE steht inline aus den
 * Tokens.
 *
 * ZUGÄNGLICH als `radiogroup` (Vorgabe, eine Wahl unter mehreren) oder als `tablist` (wenn das
 * Segment eine Fläche darunter umschaltet). Tastatur nach APG: ←/→ (und ↑/↓) wandern und
 * wählen, Pos1/Ende springen; nur das gewählte Segment liegt in der Tab-Reihenfolge (roving
 * tabindex). Mit `aktivierung="manuell"` (Reiter, die die Seite wechseln) wandern die Pfeile nur,
 * gewählt wird mit Enter oder Leertaste.
 *
 * BEDIENZIEL: jedes Segment ist ein `<button>` ohne antd-Höhe und trägt die ZWEI Angaben aus
 * LFH-365 ({@link segmentStil}). Die Staffel 30 / 48 / 72 gilt, nicht die Entwurfsskizze — als
 * Mindesthöhe und Mindestbreite (LLH-1224), das Wort steht mittig.
 *
 * WORTLAUT: einzeilig. Ein Zeilenumbruch (`\n`) im `label` ist erlaubt und bricht dort
 * (`white-space: pre-line` an `.lfh-segment`), mittig in zwei Zeilen. Nur wo die Höhe zwei
 * Zeilen trägt und einzeilig neben den übrigen Segmenten kein Platz bliebe, etwa
 * „Ohne\nSchicht“ der Ablösung im Handschuh-Betrieb auf dem Handschirm (72 px, LLH-1128). Der
 * zugängliche Name bleibt „Ohne Schicht“; wo Platz ist, steht derselbe Wortlaut ohne Umbruch.
 *
 * ZIELABSTAND (LFH-865, Muster LFH-630, Bedien-Leitlinie Kriterium 2): jedes Segment steht in
 * einer eigenen Rasterzelle (`data-lfh="segment-zelle"`, ohne eigenen Grund, Teil der Spur), in
 * der es um {@link zielEinzug} (0 / 4 / 8 px) von jedem Rand abrückt — auch oben
 * und unten, weil die Leiste umbricht. Benachbarte Segmente stehen so in `komfortabel` ≥ 8 px,
 * in `handschuh` ≥ 16 px auseinander. Die waagerechte Polsterung des Segments sinkt um den
 * Einzug, die Breite bleibt; die Leiste wird um 2 × Einzug höher, die Treffhöhe bleibt
 * `controlHeight`. Die Zelle hat `role="none"`: Radiogruppe und Tabliste besitzen ihre Segmente
 * weiter unmittelbar, Pfeiltasten und roving tabindex bleiben am `<button>`. Aktiv-Fläche,
 * Hover und Fokus liegen auf dem Segment, nicht auf der Zelle: sie zeigen, wo ein Tippen wirkt,
 * der Rand bleibt still (wie die Kennzahl, LFH-630 D4).
 *
 * GESPERRT: ein Segment mit `gesperrt` bleibt SICHTBAR und nennt seinen Grund — als Tooltip und
 * als Beschreibung (`aria-describedby`). Es ist `aria-disabled`, nicht `disabled`: ein natives
 * `disabled` nähme es aus Fokus und Hilfstechnik, der Grund wäre unerreichbar. Klick und Pfeile
 * wählen es nicht, die Pfeile springen darüber hinweg. Der Grund ist der zweite Kanal neben
 * dem Grau (WCAG 1.4.1).
 */

export interface SegmentOption<W extends string | number> {
  wert: W;
  /** Sichtbarer Wortlaut — Pflicht, auch neben einem Farbpunkt. Ein `\n` bricht um (WORTLAUT). */
  label: string;
  /**
   * Zugänglicher Name, wo der Wortlaut ein Kurzwort ist („m“ → „männlich“, LLH-1612); ohne ihn
   * nennt das Segment seinen Wortlaut.
   */
  name?: string;
  /** Aufgelöste Farbe für den 6-px-Punkt (z. B. `etbTypFarbe(typ, token).kante`). */
  punkt?: string;
  /**
   * Aufgelöste Farbe einer 2-px-Kante unten am GEWÄHLTEN Segment (ETB-Typ, Change
   * `kwc2yszv-etb-neuentwurf`): Zusatzkanal neben Wort, Punkt und gewählter Fläche.
   */
  kante?: string;
  /** Nur `tablist`: Id der Fläche, die dieses Segment zeigt. */
  steuert?: string;
  /**
   * Sperrt das Segment und nennt den GRUND („Keine Offline-Karte hinterlegt"). Ohne Grund keine
   * Sperre — ein stumm gesperrtes Segment ist von „kaputt" nicht zu unterscheiden.
   */
  gesperrt?: string;
  /**
   * Zahl hinter dem Wortlaut, in Mono (ETB: Einträge je Typ, kwc2yszv D7). Sie gehört nicht zum
   * Namen: der bliebe sonst bei jeder neuen Zählung ein anderer und würde neu angesagt. Sie steht
   * als Beschreibung ({@link titel} oder die Zahl selbst).
   */
  zahl?: number;
  /** Titel und Beschreibung zur Zahl („Lagefeststellungen: 8“); nur mit {@link zahl}. */
  titel?: string;
  /**
   * Die Form der Zahl, solange die Zählung aussteht („0“), wie `metaPlatzhalter` am Seitenkopf
   * (LLH-1463): unsichtbar und nicht angesagt, hält sie die Breite. Sonst wüchse das Segment erst
   * mit der Zahl, und die Leiste bräche dann um und schöbe die Fläche darunter (ETB, LLH-2640).
   * Nur ohne {@link zahl}.
   */
  zahlPlatzhalter?: string;
}

/**
 * Geometrie eines Segments — rein und exportiert (Muster `bedienzielStil`). Die waagerechte
 * Polsterung ist `paddingSM` abzüglich des Einzugs der Zelle ({@link segmentZelleStil}): Zelle
 * und Segment zusammen sind so breit wie ein Segment ohne Einzug.
 */
export function segmentStil(token: {
  controlHeight: number;
  paddingSM: number;
  marginXS: number;
}): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: token.marginXS,
    justifyContent: 'center',
    minHeight: token.controlHeight,
    // Die Staffel auch in der Breite (LLH-1224): ein kurzes Wort bliebe sonst schmaler als hoch.
    minWidth: token.controlHeight,
    paddingInline: token.paddingSM - zielEinzug(token),
    paddingBlock: 0,
  };
}

/**
 * Das gewählte Segment einer Option mit eigener `kante` (ETB-Typ, LLH-2401): neutrale Fläche,
 * Wort in `text`, Steuerkante ringsum und die Typkante 3 px unten. So trägt die Typfarbe die Wahl
 * statt der Bedienfarbe, und zwei Blautöne (Bedienkante, Meldungstyp) stehen nicht übereinander.
 */
export function kantenStil(kante: string): CSSProperties {
  return {
    background: 'var(--lfh-flaeche)',
    color: 'var(--lfh-text)',
    boxShadow: `inset 0 0 0 1px var(--lfh-steuer-rahmen), inset 0 -3px 0 ${kante}`,
  };
}

/**
 * Rasterzelle eines Segments — rein und exportiert. Der Einzug ringsum hält den Zielabstand
 * (Dateikopf „Zielabstand“); den Grund trägt die Klasse `.lfh-segment-zelle` (`sprache.css`).
 */
export function segmentZelleStil(token: { controlHeight: number }): CSSProperties {
  return { display: 'flex', padding: zielEinzug(token) };
}

/**
 * Der Index nach einer Pfeil-/Pos1-/Ende-Taste, oder `null`, wenn die Taste nicht wandert.
 *
 * `gesperrt(i)` überspringt Segmente: Pfeile laufen zum nächsten freien (zyklisch), Pos1/Ende
 * zum ersten/letzten freien. Ist keines frei außer dem aktuellen, bleibt es beim aktuellen;
 * ist gar keines frei, wandert nichts (`null`).
 */
export function naechsterIndex(
  taste: string,
  aktuell: number,
  anzahl: number,
  gesperrt: (index: number) => boolean = () => false,
): number | null {
  if (anzahl === 0) return null;
  const frei = (i: number) => !gesperrt(i);
  const suche = (start: number, schritt: 1 | -1): number | null => {
    for (let n = 0; n < anzahl; n += 1) {
      const i = (((start + schritt * n) % anzahl) + anzahl) % anzahl;
      if (frei(i)) return i;
    }
    return null;
  };
  switch (taste) {
    case 'ArrowRight':
    case 'ArrowDown':
      return suche(aktuell + 1, 1);
    case 'ArrowLeft':
    case 'ArrowUp':
      return suche(aktuell - 1, -1);
    case 'Home':
      return suche(0, 1);
    case 'End':
      return suche(anzahl - 1, -1);
    default:
      return null;
  }
}

interface SegmentleisteProps<W extends string | number> {
  optionen: readonly SegmentOption<W>[];
  wert: W;
  onWechsel: (wert: W) => void;
  /** Zugänglicher Name der Gruppe — Pflicht („Einträge nach Typ filtern"). */
  beschriftung: string;
  rolle?: 'radiogroup' | 'tablist';
  /**
   * Volle Breite des Behälters (LLH-1642, Benutzermenü): die Leiste wird ein Block, jede Zelle
   * wächst gleich, das Wort bleibt mittig. Die Zellen TEILEN die Breite: die Mindestbreite der
   * Staffel entfällt hier, Höhe und Zielabstand bleiben (D12; fünf Helligkeitsstufen im
   * Handschuh-Betrieb am Handy, sonst überlappten sie). Ohne richtet sich die Leiste nach ihren
   * Wörtern.
   */
  hasFullWidth?: boolean;
  /** Id eines Texts, der die ganze Leiste beschreibt (`aria-describedby`, LLH-1642). */
  beschreibungId?: string;
  /** Zusätzliche Klasse, etwa um die Leiste aus dem Druck zu nehmen (`funkplan-no-print`). */
  className?: string;
  style?: CSSProperties;
  /** Id der Leiste, etwa aus `Form.Item` (Ziel des Etiketts). */
  id?: string;
  /** Prüfzustand aus `Form.Item` (`aria-invalid`, `aria-required`) für die ganze Gruppe. */
  ariaInvalid?: boolean;
  ariaRequired?: boolean;
  /**
   * Wann eine Pfeiltaste umschaltet: `sofort` (Vorgabe) wählt mit dem Fokus; `manuell` bewegt nur
   * den Fokus, gewählt wird mit Enter oder Leertaste. `manuell` für Reiter, deren Wechsel die
   * Seite verlässt (Fernmeldewesen): sonst risse jeder Pfeilschritt den Fokus mit der Seite weg.
   */
  aktivierung?: 'sofort' | 'manuell';
}

export default function Segmentleiste<W extends string | number>({
  optionen,
  wert,
  onWechsel,
  beschriftung,
  rolle = 'radiogroup',
  hasFullWidth = false,
  beschreibungId: leistenBeschreibungId,
  className,
  style,
  id,
  ariaInvalid,
  ariaRequired,
  aktivierung = 'sofort',
}: SegmentleisteProps<W>) {
  const { token } = useRollen();
  const grundId = useId();
  const knoepfe = useRef<(HTMLButtonElement | null)[]>([]);
  // Ohne passenden Wert ist kein Segment gewählt (LLH-1612: „Geschlecht“ der Registriermaske ohne
  // Angabe); den Tabulatorhalt trägt dann das erste, damit die Gruppe erreichbar bleibt.
  const gewaehltIndex = optionen.findIndex((o) => o.wert === wert);
  const aktivIndex = Math.max(0, gewaehltIndex);
  const alsTab = rolle === 'tablist';

  /**
   * Jede Wahl geht hier durch. Ein Wechsel auf ein anderes Segment gibt in der Hülle einmal die
   * Haptik `selection` (Change t39ltxxi, Spec `huellen-vertrag`) — zentral, nicht im Aufrufer.
   */
  const waehle = (neu: W) => {
    if (neu !== wert) huelleHaptics('selection');
    onWechsel(neu);
  };

  const taste = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const ziel = naechsterIndex(e.key, index, optionen.length, (i) => !!optionen[i].gesperrt);
    if (ziel == null) return;
    e.preventDefault();
    if (aktivierung === 'sofort') waehle(optionen[ziel].wert);
    knoepfe.current[ziel]?.focus();
  };

  return (
    <div
      id={id}
      role={rolle}
      aria-label={beschriftung}
      aria-describedby={leistenBeschreibungId}
      aria-invalid={ariaInvalid || undefined}
      aria-required={ariaRequired || undefined}
      className={className ? `lfh-segmente ${className}` : 'lfh-segmente'}
      data-lfh="segmentleiste"
      style={hasFullWidth ? { display: 'flex', ...style } : style}
    >
      {optionen.map((o, i) => {
        const aktiv = i === gewaehltIndex;
        const gesperrt = o.gesperrt != null && o.gesperrt !== '';
        const grundBeschreibung = gesperrt ? `${grundId}-${i}` : undefined;
        const mitZahl = o.zahl != null;
        const zahlBeschreibung = mitZahl ? `${grundId}-${i}-zahl` : undefined;
        const beschreibungId =
          [grundBeschreibung, zahlBeschreibung].filter(Boolean).join(' ') || undefined;
        const knopf = (
          <button
            ref={(el) => {
              knoepfe.current[i] = el;
            }}
            type="button"
            role={alsTab ? 'tab' : 'radio'}
            aria-checked={alsTab ? undefined : aktiv}
            aria-selected={alsTab ? aktiv : undefined}
            aria-controls={alsTab ? o.steuert : undefined}
            // Mit Zahl trüge der Inhalt sie in den Namen; der Name bleibt der Wortlaut.
            aria-label={o.name ?? (mitZahl ? o.label : undefined)}
            title={mitZahl ? o.titel : undefined}
            aria-disabled={gesperrt || undefined}
            aria-describedby={beschreibungId}
            data-gesperrt={gesperrt || undefined}
            tabIndex={i === aktivIndex ? 0 : -1}
            className={aktiv ? 'lfh-segment lfh-segment--aktiv' : 'lfh-segment'}
            onClick={() => {
              if (!gesperrt) waehle(o.wert);
            }}
            onKeyDown={(e) => taste(e, i)}
            style={{
              ...segmentStil(token),
              ...(hasFullWidth ? { flexGrow: 1, minWidth: 0 } : {}),
              ...(aktiv && o.kante != null ? kantenStil(o.kante) : {}),
            }}
          >
            {o.punkt != null && (
              <span
                aria-hidden="true"
                data-lfh="segment-punkt"
                style={{ width: 6, height: 6, flex: '0 0 6px', background: o.punkt }}
              />
            )}
            {o.label}
            {mitZahl && (
              <span data-lfh="segment-zahl" style={monoStil('monoKlein')}>
                {o.zahl}
              </span>
            )}
            {!mitZahl && o.zahlPlatzhalter != null && (
              <span
                aria-hidden="true"
                data-lfh="segment-zahl-platzhalter"
                style={{ ...monoStil('monoKlein'), visibility: 'hidden' }}
              >
                {o.zahlPlatzhalter}
              </span>
            )}
            {gesperrt && (
              // Der Grund als Beschreibung — sichtbar trägt ihn der Tooltip.
              <span id={grundBeschreibung} hidden>
                {o.gesperrt}
              </span>
            )}
          </button>
        );
        return (
          <span
            key={String(o.wert)}
            role="none"
            className="lfh-segment-zelle"
            data-lfh="segment-zelle"
            style={
              hasFullWidth
                ? {
                    ...segmentZelleStil(token),
                    flexGrow: 1,
                    flexShrink: 1,
                    flexBasis: 0,
                    minWidth: 0,
                  }
                : segmentZelleStil(token)
            }
          >
            {gesperrt ? <Tooltip title={o.gesperrt}>{knopf}</Tooltip> : knopf}
            {/* Neben dem Knopf, nicht darin: sonst stünde der Titel im Text des Segments. */}
            {mitZahl && (
              <span id={zahlBeschreibung} hidden>
                {o.titel ?? String(o.zahl)}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

interface SegmentUmschalterProps {
  /** Gedrückt = an. */
  an: boolean;
  onWechsel: (an: boolean) => void;
  /**
   * Fester zugänglicher Name („Systemeinträge zeigen“). Er ändert sich mit dem Zustand NICHT —
   * den sagt `aria-pressed`; ein wechselnder Name würde bei jedem Klick neu angesagt.
   */
  zugaenglicherName: string;
  /** Sichtbares Wort („System“). */
  label: string;
  /** Sichtbare Zahl in Mono hinter dem Wort („101“ bzw. „101 ausgeblendet“), optional. */
  zahl?: string;
  /** Unsichtbare Form der Zahl, solange sie aussteht; wie `zahlPlatzhalter` der Segmentleiste. */
  zahlPlatzhalter?: string;
  /** Id einer Beschreibung (die Zahl) für `aria-describedby`. */
  beschreibungId?: string;
  /** Aufgelöste Farbe des 6-px-Punkts; aus gestrichen (zweites Zeichen, WCAG 1.4.1). */
  punkt?: string;
  style?: CSSProperties;
}

/**
 * Die Segmentleiste als Formularfeld (Spec `bedien-umschalten`): eine kurze Wahl aus wenigen Werten
 * in einem antd-`Form`, statt einer Knopfgruppe aus `Radio.Group optionType="button"`. Nimmt antds
 * Formularschnittstelle (`value`/`onChange`, gesetzt von `Form.Item`) und gibt sie an
 * `Segmentleiste` weiter; ohne `value` ist kein Segment gewählt, die Gruppe bleibt erreichbar.
 * Prüffehler zeigt `Form.Item` darunter wie bei jedem Feld; Id, `aria-invalid`, `aria-required`
 * und `aria-describedby` aus `Form.Item` trägt die Gruppe. Ein Klick auf das gewählte Segment
 * meldet nichts.
 */
export function SegmentFeld<W extends string | number>({
  value,
  onChange,
  optionen,
  beschriftung,
  beschreibungId,
  onWahl,
  hasFullWidth,
  style,
  id,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  'aria-describedby': formBeschreibung,
}: {
  value?: W;
  onChange?: (wert: W) => void;
  /** Von `Form.Item` gesetzt: Id und Prüfzustand der Gruppe. */
  id?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-required'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
  optionen: readonly SegmentOption<W>[];
  /** Zugänglicher Name der Gruppe, auch neben dem Etikett des `Form.Item`. */
  beschriftung: string;
  /** Id eines Texts, der die ganze Wahl beschreibt (etwa den Grund einer Sperre). */
  beschreibungId?: string;
  /** Meldet eine Wahl durch die Person, zusätzlich zum Formularwert. */
  onWahl?: (wert: W) => void;
  hasFullWidth?: boolean;
  style?: CSSProperties;
}) {
  return (
    <Segmentleiste<W>
      optionen={optionen}
      // Ohne Wert passt keine Option: kein Segment gewählt (siehe `Segmentleiste`).
      wert={value as W}
      // Ein Klick auf das schon gewählte Segment ist keine Änderung: wie beim nativen Radio bleibt
      // das Feld unberührt (`isFieldTouched`), sonst überschriebe ein Speichern einen Live-Stand,
      // den der Dialog nur ins unberührte Feld übernimmt (RaeumungDialog, LFH-681).
      onWechsel={(wert) => {
        if (wert === value) return;
        onChange?.(wert);
        onWahl?.(wert);
      }}
      beschriftung={beschriftung}
      beschreibungId={[beschreibungId, formBeschreibung].filter(Boolean).join(' ') || undefined}
      id={id}
      ariaInvalid={ariaInvalid === true || ariaInvalid === 'true'}
      ariaRequired={ariaRequired === true || ariaRequired === 'true'}
      hasFullWidth={hasFullWidth}
      style={style}
    />
  );
}

/**
 * Ein Umschalter in Segment-Optik (LLH-1065, Spec `etb-zeitachse-darstellung`, „Systemeinträge
 * zeigen“): EIN Segment, das an- und ausgeht, statt antds `Switch` (iOS-Form, eigene Höhe, eigene
 * Füllung). Gleiche Zelle, gleiche Klassen, gleiche Geometrie wie {@link Segmentleiste} — er steht
 * neben ihr und liest sich als ihr Teil. Zustand über `aria-pressed`; gedrückt trägt die
 * Aktiv-Fläche, aus wird der Punkt gestrichen (Fläche UND Zeichen).
 */
export function SegmentUmschalter({
  an,
  onWechsel,
  zugaenglicherName,
  label,
  zahl,
  zahlPlatzhalter,
  beschreibungId,
  punkt,
  style,
}: SegmentUmschalterProps) {
  const { token, rollen } = useRollen();
  return (
    <div className="lfh-segmente" data-lfh="segment-umschalter" style={style}>
      <span role="none" className="lfh-segment-zelle" style={segmentZelleStil(token)}>
        <button
          type="button"
          aria-pressed={an}
          aria-label={zugaenglicherName}
          aria-describedby={beschreibungId}
          className={an ? 'lfh-segment lfh-segment--aktiv' : 'lfh-segment'}
          onClick={() => onWechsel(!an)}
          style={segmentStil(token)}
        >
          {punkt != null && (
            <span
              aria-hidden="true"
              data-lfh="segment-punkt"
              data-gestrichen={an ? undefined : 'true'}
              style={{
                width: 6,
                height: 6,
                flex: '0 0 6px',
                background: an
                  ? punkt
                  : `linear-gradient(to top right, transparent 40%, ${rollen.text} 40%, ${rollen.text} 60%, transparent 60%)`,
                outline: an ? undefined : `1px solid ${punkt}`,
              }}
            />
          )}
          {label}
          {zahl != null && <span style={monoStil('monoFein')}>{zahl}</span>}
          {zahl == null && zahlPlatzhalter != null && (
            <span aria-hidden="true" style={{ ...monoStil('monoFein'), visibility: 'hidden' }}>
              {zahlPlatzhalter}
            </span>
          )}
        </button>
      </span>
    </div>
  );
}
