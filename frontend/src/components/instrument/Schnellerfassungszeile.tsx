import type { CSSProperties, ReactNode } from 'react';
import type { Farbrollen } from '../../theme/tokens';
import { monoStil, schriftStil, useRollen } from './rollenwerte';
import '../../theme/sprache.css';
import { kantenbreite } from '../../theme/randkante';

/**
 * Schnellerfassungszeile — NUR die Hülle (ETB unten, Betroffene).
 *
 * Rahmen `bedien` 1 px, Grund `flaeche2`, Höhe ≥ 40; links eine Präfix-Zelle Mono 14 in `bedien`
 * mit Trennlinie (`/anordnung`, `/person`), in der Mitte das Feld des Aufrufers, rechts ein
 * Hinweis in `meta` (etwa ein Zeichenzähler), darunter optional eine Hinweiszeile in `meta`.
 *
 * WAS SIE NICHT IST: kein Formular. Die Erfassungs-Norm (LFH-332/B4) bleibt beim Konsumenten,
 * der seine Felder in `ErfassungsFormular` oder `SchnellAnlegen` hält. Ein `<form>` HIER wäre
 * verschachtelt und lüde beim Absenden die Seite neu. Die Hülle rendert nur `<div>`.
 *
 * Das Feld im Kind verliert Rahmen und Grund über `.lfh-schnellerfassung__feld` in
 * `theme/sprache.css` — die Zeile trägt den Rahmen. Seine HÖHE bleibt `controlHeight`, die Hülle
 * wächst mit (30 / 48 / 72). Das gilt dem EINEN Feld; wer mehrere Felder nebeneinander in die
 * Zelle legt, lässt ihnen per `felderUmrandet` den Steuerrahmen (LFH-978).
 */
export function schnellerfassungStil(
  rollen: Pick<Farbrollen, 'bedien' | 'flaeche2' | 'text'>,
  token: { controlHeight: number },
  gestapelt = false,
): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'stretch',
    minHeight: Math.max(40, token.controlHeight + 2),
    background: rollen.flaeche2,
    border: `1px solid ${rollen.bedien}`,
    color: rollen.text,
    ...(gestapelt ? { flexWrap: 'wrap' } : {}),
  };
}

/**
 * Die drei Zellen der Zeile, rein und exportiert (Prüfbarkeit ohne Layout).
 *
 * `gestapelt` (LFH-373, opt-in): das FELD steht zuerst und auf voller Breite, Präfix und Hinweis
 * folgen in einer zweiten Zeile. „Zuerst" heißt im DOM, nicht per CSS-`order` — sonst wichen
 * Tab- und Lesefolge von der Sichtfolge ab. Auf dem Handschirm bleibt dem Feld so die volle
 * Breite, und die angepinnte Leiste wächst nicht über die halbe Fensterhöhe. Die Trennlinie
 * hinter dem Präfix entfällt dann, eine Linie über der zweiten Zeile trennt Feld und Bedienung.
 */
export function zellenStile(
  rollen: Pick<Farbrollen, 'bedien' | 'linie' | 'schwach'>,
  token: { paddingSM: number },
  gestapelt: boolean,
): { praefix: CSSProperties; feld: CSSProperties; hinweis: CSSProperties } {
  const zweiteZeile: CSSProperties = gestapelt
    ? { borderBlockStart: `1px solid ${rollen.linie}` }
    : {};
  return {
    praefix: {
      ...monoStil('monoGross'),
      display: 'flex',
      alignItems: 'center',
      flex: gestapelt ? '1 1 auto' : '0 0 auto',
      paddingInline: token.paddingSM,
      ...(gestapelt ? zweiteZeile : { borderInlineEnd: `1px solid ${rollen.linie}` }),
      color: rollen.bedien,
    },
    feld: gestapelt
      ? { flex: '1 1 100%', minWidth: 0, display: 'flex', alignItems: 'center' }
      : { flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center' },
    hinweis: {
      ...schriftStil('meta'),
      display: 'flex',
      alignItems: 'center',
      flex: '0 0 auto',
      paddingInline: token.paddingSM,
      color: rollen.schwach,
      ...(gestapelt ? { ...zweiteZeile, marginInlineStart: 'auto' } : {}),
    },
  };
}

interface SchnellerfassungszeileProps {
  /** Befehlspräfix links (`/anordnung`). Ohne Präfix entfällt die Zelle. */
  praefix?: ReactNode;
  /** Das Eingabefeld (bzw. mehrere) des Konsumenten. */
  children: ReactNode;
  /** Hinweis rechts in der Zeile (etwa ein Zeichenzähler; der Tastaturvertrag steht am Knopf). */
  hinweis?: ReactNode;
  /** Hinweiszeile darunter (Zeichenzähler, „Werte behalten", „Zuletzt: …"). */
  hinweiszeile?: ReactNode;
  /**
   * Feld auf eigener Zeile, Präfix und Hinweis darunter (LFH-373). Opt-in: der Aufrufer
   * entscheidet anhand seiner Breite, die Hülle kennt keinen Breakpoint.
   */
  gestapelt?: boolean;
  /**
   * Das Kind der Feldzelle füllt die Zelle auch ungestapelt (LFH-955). Opt-in: eine Zelle mit
   * mehreren Feldern nebeneinander (Infotelefon) streckt ihre Kinder nicht; ein Kind ohne eigene
   * Breite (die Wurzel des `MarkdownEditor` im ETB) blieb sonst auf seiner Inhaltsbreite.
   */
  feldFuellt?: boolean;
  /**
   * Die Felder der Zelle behalten ihren Steuerrahmen (LFH-978). Opt-in für eine Zelle mit
   * mehreren Feldern (Informationstelefon: Anliegen, Notiz, Haken, Knopf): rahmenlos stand das
   * Textfeld neben einem umrandeten Select und las sich am Handy wie eine Beschriftung. Das
   * eine Feld (ETB, Betroffene) bleibt rahmenlos, dort trägt die Zeile den Rahmen.
   */
  felderUmrandet?: boolean;
  /**
   * Typfarbe der Zeile (LLH-1112, Opt-in): der ganze Rahmen trägt sie, am Zeilenanfang als
   * 2-px-Kante wie in der Zeitachse, und der Fokusring folgt ihr (`theme/sprache.css`). Die
   * ETB-Erfassung zeigt so den Typ, den sie gerade schreibt. Zusatzkanal — das Wort im Präfix
   * trägt die Aussage.
   */
  rahmenFarbe?: string;
  style?: CSSProperties;
}

export default function Schnellerfassungszeile({
  praefix,
  children,
  hinweis,
  hinweiszeile,
  gestapelt = false,
  feldFuellt = false,
  felderUmrandet = false,
  rahmenFarbe,
  style,
}: SchnellerfassungszeileProps) {
  const { token, rollen } = useRollen();
  const zellen = zellenStile(rollen, token, gestapelt);
  const feldZelle = (
    <div
      className={[
        'lfh-schnellerfassung__feld',
        gestapelt && 'lfh-schnellerfassung__feld--gestapelt',
        feldFuellt && 'lfh-schnellerfassung__feld--fuellt',
        felderUmrandet && 'lfh-schnellerfassung__feld--umrandet',
      ]
        .filter(Boolean)
        .join(' ')}
      style={zellen.feld}
    >
      {children}
    </div>
  );
  const istBefehl = typeof praefix === 'string' && praefix.startsWith('/');
  return (
    <div
      data-lfh="schnellerfassung"
      style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS, ...style }}
    >
      <div
        className="lfh-schnellerfassung"
        data-rahmen-farbe={rahmenFarbe != null || undefined}
        style={{
          ...schnellerfassungStil(rollen, token, gestapelt),
          ...(rahmenFarbe != null
            ? {
                border: `1px solid ${rahmenFarbe}`,
                borderInlineStart: `${kantenbreite(2)} solid ${rahmenFarbe}`,
                ['--lfh-schnellerfassung-rahmen' as string]: rahmenFarbe,
              }
            : {}),
        }}
      >
        {gestapelt && feldZelle}
        {praefix != null && (
          <span
            data-lfh="schnellerfassung-praefix"
            // Ein Befehl („/person“) ist Eingabesyntax wie eine Kennung und bleibt Mono; ein Wort
            // („Notiz“) steht in der Textschrift (ADR-0094, LLH-2084).
            data-schrift={istBefehl ? 'kennung' : undefined}
            style={istBefehl ? zellen.praefix : { ...zellen.praefix, ...schriftStil('text') }}
          >
            {praefix}
          </span>
        )}
        {!gestapelt && feldZelle}
        {hinweis != null && <span style={zellen.hinweis}>{hinweis}</span>}
      </div>
      {hinweiszeile != null && (
        <div
          style={{
            ...schriftStil('meta'),
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: token.padding,
            rowGap: token.marginXXS,
            color: rollen.schwach,
          }}
        >
          {hinweiszeile}
        </div>
      )}
    </div>
  );
}
