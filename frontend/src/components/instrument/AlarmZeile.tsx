import { useOhneMittelpunkt } from './kette';
import { Popover } from 'antd';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Link } from 'react-router';
import { schrift } from '../../theme/tokens';
import { GROSS_BEZUG, grossMass } from '../grossbild/grossMass';
import type { AlarmEintrag, AlarmZeilenInhalt } from '../../lage/alarmZeile';
import { useRollen } from './rollenwerte';
import { statusFlaeche } from './statusFlaeche';
import { randkante, stattKante } from '../../theme/randkante';

/**
 * AlarmZeile „Handlungsbedarf“ (LLH-1743, Spec `lage-alarmzeile`, design.md D3; Regel
 * „Dashboard-Baukasten“, `frontend/AGENTS.md`): das erste Element unter dem Seitenkopf von
 * Überblick, Lagebild und Lagemonitor. Der Baustein ordnet nur an; Einträge, Folge und Wortlaut
 * kommen aus `lage/alarmZeile.ts`.
 *
 * - **Feste Höhe** in jeder Lage (Spec „Feste Höhe ohne Sprung“): eine Zeile, was nicht passt,
 *   steht als „+n“; der Knopf zeigt alle Einträge als Liste. Kein Ton, kein Blinken, kein
 *   Verschieben des Inhalts darunter (Alarmbudget, „Live-Updates springen nicht“).
 * - **Ruhe nur bei vollständigen Quellen:** „Kein akuter Handlungsbedarf“ nur bei `stand: 'vollstaendig'`;
 *   beim Laden „—“, mit gescheiterter Quelle „Stand unvollständig“ samt Grund.
 * - **Der erste Eintrag steht immer da:** Passt er nicht neben den ganzen Hinweis, steht dieser kurz,
 *   und ein Druck darauf zeigt Grund und Liste.
 * - **Rolle und Wort:** Alarm- und Achtungsfläche aus {@link statusFlaeche}; das Wort im Eintrag ist
 *   der zweite Kanal zur Farbe. `role="status"` (höflich), denn `alert` gehört der Alarmzone.
 * - **`gross`** für den Lagemonitor: 28 px, ohne Bedienung und ohne Links.
 * - **`grossbild`** für das Großbild des Lagebilds (LLH-1931, Spec `grossbild-ansicht`, design.md
 *   D2 der Change `t14j0wpt-alarmzeile-grossbild`): wie `gross`, aber jedes Maß über `grossMass`,
 *   also 28 px bei 1920 × 1080 und mit dem Fenster wachsend.
 */

export type AlarmGroesse = 'normal' | 'gross' | 'grossbild';

/**
 * Schriftgröße der Zeile: mindestens 16 px (Spec), am Monitor die Großbild-Stufe 28 px, im Großbild
 * des Lagebilds 28 Bezugspixel über `grossMass`.
 */
export const ALARMZEILE_SCHRIFT = {
  normal: 16,
  gross: 28,
  grossbild: grossMass(GROSS_BEZUG.text),
} as const;
/**
 * Höhe eines Eintrags: am Monitor fest, sonst die Steuerhöhe der Dichtestufe (30 / 48 / 72 px,
 * Spec `einsatztauglichkeit-layout`, „Trefffläche folgt der Dichtestufe“), nie unter 28 px. Die
 * Zeile ist um den Abstand oben und unten höher; in einer Stufe bleibt sie fest.
 */
export function alarmEintragHoehe(groesse: 'normal' | 'gross', steuerHoehe: number): number {
  return groesse === 'gross' ? 40 : Math.max(28, steuerHoehe);
}

/** Eine Länge: Zahl in px (React hängt `px` an) oder eine CSS-Länge wie `grossMass(…)`. */
type Laenge = number | string;

const css = (l: Laenge) => (typeof l === 'number' ? `${l}px` : l);

/**
 * Maße einer Größe an einer Stelle. Bei `grossbild` sind es Bezugspixel bei 1920 × 1080 über
 * `grossMass`: Eintrag 56 wie die Knöpfe im Kopf der Fläche, Abstand 8, Zeile 56 + 2 · 8.
 */
interface AlarmMass {
  eintrag: Laenge;
  abstand: Laenge;
  hoehe: Laenge;
  luecke: Laenge;
  innen: Laenge;
  kante: Laenge;
}

function alarmMass(groesse: AlarmGroesse, steuerHoehe: number): AlarmMass {
  if (groesse === 'grossbild') {
    return {
      eintrag: grossMass(56),
      abstand: grossMass(GROSS_BEZUG.eng),
      hoehe: grossMass(56 + 2 * GROSS_BEZUG.eng),
      luecke: grossMass(2 * GROSS_BEZUG.eng),
      innen: grossMass(16),
      kante: grossMass(6),
    };
  }
  const eintrag = alarmEintragHoehe(groesse, steuerHoehe);
  const abstand = 6;
  const gross = groesse === 'gross';
  return {
    eintrag,
    abstand,
    hoehe: eintrag + 2 * abstand,
    luecke: abstand * 2,
    innen: gross ? 16 : 10,
    kante: gross ? 6 : 3,
  };
}

interface AlarmZeileProps {
  daten: Pick<AlarmZeilenInhalt, 'eintraege' | 'stand' | 'fehlend'> &
    Partial<Pick<AlarmZeilenInhalt, 'gesperrt'>>;
  /** Sprungziel je Eintrag; `undefined` = ohne Link. Am Monitor weggelassen. */
  ziel?: (e: AlarmEintrag) => string | undefined;
  groesse?: AlarmGroesse;
}

/**
 * Wie viele Einträge passen neben „+n“ und den Hinweis in die Breite? Gemessen, nie gerechnet.
 * `reserviert` ist der Platz des Hinweises („Stand unvollständig …“): er muss lesbar bleiben
 * (Spec „Ruhe nur bei vollständigen Quellen“), also weichen ihm Einträge, nie der erste.
 */
export function passend(
  breite: number,
  eintragsBreiten: number[],
  plusBreite: number,
  abstand: number,
  reserviert = 0,
) {
  const alle = eintragsBreiten.reduce((n, b) => n + b + abstand, 0);
  if (breite <= 0 || alle + reserviert <= breite) return eintragsBreiten.length;
  let belegt = plusBreite + reserviert;
  let anzahl = 0;
  for (const b of eintragsBreiten) {
    if (belegt + b + abstand > breite) break;
    belegt += b + abstand;
    anzahl += 1;
  }
  return anzahl;
}

/** Was fehlt, steht im ganzen Hinweis dahinter. */
const HINWEIS_KURZ = 'Stand unvollständig';

export default function AlarmZeile({ daten, ziel, groesse = 'normal' }: AlarmZeileProps) {
  const { rollen, token } = useRollen();
  const ohnePunkte = useOhneMittelpunkt();
  // Ohne Bedienung: Lagemonitor und Großbild zeigen nur.
  const gross = groesse !== 'normal';
  const fontSize = ALARMZEILE_SCHRIFT[groesse];
  const mass = alarmMass(groesse, token.controlHeight);
  const eintragHoehe = mass.eintrag;
  const abstand = mass.abstand;
  const { eintraege, stand, fehlend } = daten;
  // Gesperrte Module gedämpft nennen (LLH-2277), nicht am Lagemonitor (`gross`): dort sind
  // Quellen bewusst ausgeblendet.
  const ohne =
    groesse !== 'gross' && daten.gesperrt && daten.gesperrt.length > 0
      ? `ohne ${daten.gesperrt.join(', ')}`
      : null;

  const reiheRef = useRef<HTMLDivElement>(null);
  const messRef = useRef<HTMLDivElement>(null);
  const [{ sichtbar, isKurz }, setPlatz] = useState({
    sichtbar: eintraege.length,
    isKurz: false,
  });
  const schluessel = eintraege.map((e) => e.text).join('|');
  const fehlendSchluessel = fehlend.join('|');

  useLayoutEffect(() => {
    const reihe = reiheRef.current;
    const mess = messRef.current;
    if (!reihe || !mess) return;
    const messen = () => {
      const breiten = (art: string) =>
        Array.from(mess.querySelectorAll<HTMLElement>(`:scope > [data-mess="${art}"]`)).map(
          (k) => k.offsetWidth,
        );
      // Eine CSS-Länge (Großbild) wird gemessen, nie gerechnet: sie hängt am Fenster.
      const luft = typeof abstand === 'number' ? abstand : (breiten('abstand')[0] ?? 0);
      const eintragsBreiten = breiten('eintrag');
      const count = (hinweisBreite: number | undefined) =>
        passend(
          reihe.clientWidth,
          eintragsBreiten,
          (breiten('plus')[0] ?? 0) + luft,
          luft,
          hinweisBreite != null ? hinweisBreite + luft : 0,
        );
      const mitGanzem = count(breiten('hinweis')[0]);
      setPlatz(
        mitGanzem > 0 || eintragsBreiten.length === 0
          ? { sichtbar: mitGanzem, isKurz: false }
          : { sichtbar: Math.max(1, count(breiten('hinweis-kurz')[0])), isKurz: true },
      );
    };
    messen();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(messen);
    ro.observe(reihe);
    return () => ro.disconnect();
  }, [schluessel, abstand, stand, fehlendSchluessel]);

  const eintragStil = (e: AlarmEintrag): CSSProperties => {
    const f = statusFlaeche(rollen, e.rolle);
    return {
      display: 'inline-flex',
      alignItems: 'center',
      // Kürzer wird nur der eine, der allein nicht passt.
      flex: '0 1 auto',
      minWidth: 0,
      height: eintragHoehe,
      padding: `0 ${css(mass.innen)}`,
      background: f.grund,
      color: f.text,
      borderLeft: randkante(f.kante, css(mass.kante)),
      // Auch in der Liste hinter „+n“ (Portal am body, erbt nichts): mindestens 16 px.
      fontSize,
      fontWeight: 600,
      whiteSpace: 'nowrap',
      textDecoration: 'none',
    };
  };

  const eintrag = (e: AlarmEintrag, mitLink: boolean, gemessen = false) => {
    const pfad = mitLink ? ziel?.(e) : undefined;
    if (gemessen) {
      return (
        <span
          key={e.art}
          data-mess="eintrag"
          {...stattKante(e.rolle)}
          style={{ ...eintragStil(e), flex: '0 0 auto' }}
        >
          {ohnePunkte(e.text)}
        </span>
      );
    }
    const inhalt = (
      <span
        data-lfh="alarm-eintrag"
        data-art={e.art}
        data-ton={e.rolle}
        title={e.voll}
        style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {ohnePunkte(e.text)}
      </span>
    );
    return pfad ? (
      <Link
        key={e.art}
        to={pfad}
        {...stattKante(e.rolle)}
        style={eintragStil(e)}
        aria-label={e.voll}
      >
        {inhalt}
      </Link>
    ) : (
      <span key={e.art} {...stattKante(e.rolle)} style={eintragStil(e)}>
        {inhalt}
      </span>
    );
  };

  const rest = eintraege.length - sichtbar;
  const hinweis =
    stand === 'unvollstaendig'
      ? `${HINWEIS_KURZ}: ${fehlend.join(', ')} nicht geladen`
      : stand === 'laedt' && eintraege.length === 0
        ? '—'
        : stand === 'vollstaendig' && eintraege.length === 0
          ? 'Kein akuter Handlungsbedarf'
          : null;

  const hinweisStil: CSSProperties = {
    color: rollen.text2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minWidth: 0,
  };
  /** Kurz am Handy, zweizeilig: So bleibt dem Eintrag daneben am meisten Platz. */
  const kurzStil: CSSProperties = {
    flex: '0 0 auto',
    minHeight: eintragHoehe,
    padding: 0,
    border: 0,
    background: 'transparent',
    color: rollen.text2,
    font: 'inherit',
    lineHeight: 1.1,
    textAlign: 'start',
    ...(gross ? { whiteSpace: 'nowrap' } : { width: 'min-content', cursor: 'pointer' }),
  };
  const isHinweisKurz = isKurz && stand === 'unvollstaendig';
  const plusStil: CSSProperties = {
    flex: '0 0 auto',
    height: eintragHoehe,
    padding: `0 ${css(mass.innen)}`,
    border: `1px solid ${rollen.steuerRahmen}`,
    background: 'transparent',
    color: rollen.text,
    font: 'inherit',
    fontWeight: 600,
    cursor: gross ? 'default' : 'pointer',
    whiteSpace: 'nowrap',
  };
  /** Alle Einträge und der ganze Hinweis, hinter „+n“ und hinter dem kurzen Hinweis. */
  const mitListe = (knopf: ReactElement) => (
    <Popover
      trigger="click"
      placement="bottomLeft"
      // Am Handy ist die Liste breiter als der Rest rechts vom Knopf: Sie rückt ins Fenster, statt
      // umzuklappen und links hinauszuragen. Ihr Pfeil zeigte dann auf etwas anderes.
      arrow={false}
      align={{ overflow: { adjustX: false, adjustY: true, shiftX: true } }}
      content={
        <ul
          data-lfh="alarm-liste"
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'grid',
            gap: token.marginXS,
          }}
        >
          {eintraege.map((e) => (
            <li key={e.art}>{eintrag({ ...e, text: e.voll }, true)}</li>
          ))}
          {stand === 'unvollstaendig' && hinweis && (
            <li style={{ ...hinweisStil, whiteSpace: 'normal', fontSize }}>{hinweis}</li>
          )}
        </ul>
      }
    >
      {knopf}
    </Popover>
  );
  const plus =
    rest > 0 ? (
      gross ? (
        <span
          data-lfh="alarm-mehr"
          style={{ ...plusStil, display: 'inline-flex', alignItems: 'center' }}
        >
          +{rest}
        </span>
      ) : (
        mitListe(
          <button
            type="button"
            data-lfh="alarm-mehr"
            style={plusStil}
            aria-label={`Alle ${eintraege.length} zeigen`}
          >
            +{rest}
          </button>,
        )
      )
    ) : null;

  return (
    <section
      data-lfh="alarm-zeile"
      data-stand={stand}
      role="status"
      aria-live="polite"
      aria-label="Handlungsbedarf"
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: mass.luecke,
        height: mass.hoehe,
        padding: `0 ${css(abstand)}`,
        background: rollen.paneel,
        borderBottom: `1px solid ${rollen.linie}`,
        fontFamily: schrift.text,
        fontSize,
        lineHeight: 1.2,
        overflow: 'hidden',
      }}
    >
      <div
        ref={reiheRef}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: abstand,
          flex: '1 1 auto',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        {eintraege.slice(0, sichtbar).map((e) => eintrag(e, !gross))}
        {plus}
        {hinweis &&
          (!isHinweisKurz ? (
            <span data-lfh="alarm-hinweis" title={hinweis} style={hinweisStil}>
              {hinweis}
            </span>
          ) : gross ? (
            <span data-lfh="alarm-hinweis" title={hinweis} style={kurzStil}>
              {HINWEIS_KURZ}
            </span>
          ) : (
            mitListe(
              <button type="button" data-lfh="alarm-hinweis" style={kurzStil} aria-label={hinweis}>
                {HINWEIS_KURZ}
              </button>,
            )
          ))}
        {ohne && (
          <span
            data-lfh="alarm-gesperrt"
            title={ohne}
            style={{ ...hinweisStil, color: rollen.gedaempft, flex: '0 1 auto' }}
          >
            {ohne}
          </span>
        )}
      </div>
      {/* Messreihe: alle Einträge, „+n“ und der Hinweis eines unvollständigen Stands unsichtbar,
        außerhalb des Flusses (keine Höhe). */}
      <div
        ref={messRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          visibility: 'hidden',
          pointerEvents: 'none',
          display: 'flex',
          gap: abstand,
          left: 0,
          top: 0,
          whiteSpace: 'nowrap',
        }}
      >
        {eintraege.map((e) => eintrag(e, false, true))}
        <span data-mess="plus" style={plusStil}>
          +{eintraege.length}
        </span>
        {stand === 'unvollstaendig' && hinweis && (
          <>
            <span data-mess="hinweis" style={{ ...hinweisStil, overflow: 'visible' }}>
              {hinweis}
            </span>
            <span data-mess="hinweis-kurz" style={kurzStil}>
              {HINWEIS_KURZ}
            </span>
          </>
        )}
        {typeof abstand !== 'number' && (
          <span data-mess="abstand" style={{ flex: '0 0 auto', width: abstand }} />
        )}
      </div>
    </section>
  );
}
