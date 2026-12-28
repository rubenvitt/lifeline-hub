import type { CSSProperties } from 'react';
import type { Einsatzart } from '../../api/types';
import { isUebung } from '../../einsatz/einsatzart';
import type { Farbrollen } from '../../theme/tokens';
import { grossMass } from '../grossbild/grossMass';
import { RAHMEN_EBENE, RAHMEN_RANG, useRahmenObenStapel } from '../rahmenOben';
import { schriftStil, useRollen } from './rollenwerte';

/**
 * Übungsmarke (LLH-1725, Spec `uebungsmarke`; `frontend/AGENTS.md`, Rahmen, „Übung“): der EINE
 * Baustein, an dem man eine Übung erkennt, ohne den Namen zu lesen. Zwei Formen:
 *
 * - {@link UebungsMarke}: kompakter Chip vor einem Einsatznamen (Kopf, Liste, Wechsler,
 *   Lagemonitor).
 * - {@link UebungsBand}: Band über die volle Breite unter dem Kopf (Einsatzrahmen, Gerätehülle),
 *   schräg schraffiert, klebt in jeder Breite.
 *
 * Beide entscheiden selbst über {@link isUebung} und rendern sonst nichts, auch keinen
 * Platzhalter: Aufrufer reichen den Einsatz durch und prüfen nicht. Das Wort steht immer dabei
 * (WCAG 1.4.1); die Farbe allein zeigt nichts an. Erkennbar an Form und Wort, nicht am Farbton allein
 * (Violett tragen auch ETB-Entscheidung und Abschnittsflächen der Lagekarte).
 * Still: kein Ton, kein Blinken (`geraet/AGENTS.md`).
 */

type MitArt = { einsatzart?: Einsatzart | null } | null | undefined;

/** Das Wort; Versalien per CSS, im DOM „Übung“, damit Vorleser es nicht buchstabieren. */
const WORT = 'Übung';

/**
 * Größen der Marke: Kopf, Liste und Wechsler `klein`; der Lagemonitor liest aus Metern. `grossbild`
 * ist die Monitorgröße als mitwachsende Länge (LLH-1747, `components/grossbild/grossMass.ts`).
 */
const MARKE_SCHRIFT = { klein: 11, monitor: 28, grossbild: 28 } as const;

/** Länge einer Markengröße: im Großbild mit dem Fenster, sonst feste Pixel. */
function markenMass(groesse: keyof typeof MARKE_SCHRIFT, px: number): number | string {
  return groesse === 'grossbild' ? grossMass(px) : px;
}

function wortStil(rollen: Pick<Farbrollen, 'uebungText'>, groesse: number | string): CSSProperties {
  return {
    ...schriftStil('augenbraue'),
    fontSize: groesse,
    fontWeight: 700,
    lineHeight: 1.2,
    color: rollen.uebungText,
    whiteSpace: 'nowrap',
  };
}

export function UebungsMarke({
  einsatz,
  groesse = 'klein',
  style,
}: {
  einsatz: MitArt;
  groesse?: keyof typeof MARKE_SCHRIFT;
  style?: CSSProperties;
}) {
  const { rollen } = useRollen();
  if (!isUebung(einsatz)) return null;
  const px = MARKE_SCHRIFT[groesse];
  return (
    <span
      data-lfh="uebung-marke"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        paddingBlock: markenMass(groesse, Math.round(px * 0.2)),
        paddingInline: markenMass(groesse, Math.round(px * 0.5)),
        background: rollen.uebungFuellung,
        // Kante gegen dunkle Flächen; gegen helle trägt die Füllung den Umriss (D2).
        boxShadow: `inset 0 0 0 1px ${rollen.uebungKante}`,
        ...style,
      }}
    >
      <span style={wortStil(rollen, markenMass(groesse, px))}>{WORT}</span>
    </span>
  );
}

/** Hinweis, wenn der Einsatzkopf fehlt; auch die Statusleiste des Lagemonitors nennt ihn so. */
export const UNBEKANNT = 'Einsatzart nicht geladen';

/** Takt, in dem eine Hülle ohne Einsatzkopf ihn erneut lädt (Gerät, Lagemonitor). */
export const EINSATZKOPF_REFETCH_MS = 30_000;

/**
 * Höhe des flachen Bands in jeder Dichte. Am Handy Wort und beide Kanten, sonst nichts: Mehr nähme der
 * Seite quer mit Handschuh und Alarm ihre zwei Fünftel.
 */
const BAND_FLACH = { handy: 18, breit: 24 } as const;

/** Schriftgröße des Worts im Band: eine Stufe über dem Lauftext, damit es aus dem Augenwinkel trägt. */
const BAND_SCHRIFT = 13;

/**
 * `klebend` (Vorgabe): das Band klebt im Dokument-Scroll unter den übrigen Rahmenquellen und meldet
 * seine Höhe (Einsatzrahmen, D4). `false` in einer Hülle fester Höhe, die nur innen rollt
 * (Gerätehülle, D7): dort steht es im Fluss, und eine gemeldete Höhe versetzte stehende
 * Tabellenköpfe im inneren Scrollbereich.
 *
 * `flach`: in jeder Dichte gleich niedrig, am Handy noch etwas niedriger. Der neue Einsatzrahmen lässt
 * der Seite auch mit Handschuh drei Viertel der Höhe, mit Alarm zwei Drittel (`lebenslinie/AGENTS.md`).
 *
 * `unbekannt`: der Einsatzkopf ließ sich nicht laden (Gerätehülle, Server startet neu). Dann steht
 * statt nichts ein neutraler Hinweis „Einsatzart nicht geladen“, denn ohne ihn sähe eine Übung
 * still aus wie ein Realeinsatz (Review vor dem PR, LLH-1725). Liegt die Art vor, zählt nur sie.
 */
export function UebungsBand({
  einsatz,
  klebend = true,
  flach,
  unbekannt = false,
}: {
  einsatz: MitArt;
  klebend?: boolean;
  flach?: keyof typeof BAND_FLACH;
  unbekannt?: boolean;
}) {
  const aktiv = isUebung(einsatz);
  const { token, rollen } = useRollen();
  // Die Quelle meldet sich nur bei einer klebenden Übung; sonst bleibt die Summe, wie sie war.
  const { ref, oben } = useRahmenObenStapel<HTMLDivElement>(
    aktiv && klebend,
    RAHMEN_RANG.uebungsband,
  );
  if (!aktiv && unbekannt && !einsatz?.einsatzart) {
    return (
      <div
        data-lfh="uebung-unbekannt"
        style={{
          flexShrink: 0,
          paddingBlock: token.paddingXS,
          paddingInline: 'var(--lfh-seiten-polsterung)',
          textAlign: 'center',
          background: rollen.flaeche3,
          borderBlockEnd: `1px solid ${rollen.linie}`,
          color: rollen.text2,
          fontSize: BAND_SCHRIFT,
        }}
      >
        {UNBEKANNT}
      </div>
    );
  }
  if (!aktiv) return null;
  return (
    <div
      ref={ref}
      data-lfh="uebung-band"
      // Kein `role`: das Band ist Kennzeichnung, keine Meldung; Vorleser lesen das Wort im Fluss.
      style={{
        ...(klebend ? { position: 'sticky' as const, top: oben, zIndex: RAHMEN_EBENE } : {}),
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.75em',
        ...(flach
          ? { boxSizing: 'border-box' as const, height: BAND_FLACH[flach] }
          : { paddingBlock: token.paddingXS }),
        paddingInline: 'var(--lfh-seiten-polsterung)',
        background: `repeating-linear-gradient(135deg, ${rollen.uebungFuellung} 0 12px, ${rollen.uebungSchraffur} 12px 24px)`,
        borderBlock: `1px solid ${rollen.uebungKante}`,
      }}
    >
      <span style={wortStil(rollen, BAND_SCHRIFT)}>{WORT}</span>
    </div>
  );
}
