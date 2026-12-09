import type { CSSProperties } from 'react';
import { Augenbraue, schriftStil, useRollen } from '../../components/instrument';
import { kennzahlenbandStil, zahlFarbe } from '../../components/instrument/Kennzahl';
import '../../theme/sprache.css';
import { FRAGE_WORT, FRAGEN, type FrageSchluessel, type FrageWert } from './fragen';

/**
 * Die Fragezeile der Seite „Kräfte“ (LLH-2540, Entwurf LLH-2294): sechs Felder mit Wort, Zahl und
 * kurzem Zusatz. Ein Feld ist ein Schalter (`aria-pressed`); was eine Wahl bewirkt (hervorheben
 * auf der Tafel, filtern in der Ansicht „Personen“), entscheidet der Aufrufer.
 *
 * Kein Sprung (Prüfliste 12): jedes Feld hat vom ersten Bild an seine Höhe, der Zusatz steht in
 * einer Zeile und endet mit „…“, der volle Text steht im `title` und im zugänglichen Namen. Wort
 * vor Farbe (Prüfliste 6): die Zahl trägt den Ton, die Augenbraue sagt, was gezählt wird; Alarm und
 * Achtung haben dazu eine abgestufte Innenkante wie die `Kennzahl` (6 bzw. 3 px).
 */

const KANTE: Record<FrageWert['ton'], number> = { neutral: 0, normal: 0, achtung: 3, alarm: 6 };

interface FragezeileProps {
  fragen: Record<FrageSchluessel, FrageWert>;
  aktiv: ReadonlySet<FrageSchluessel>;
  onWahl: (frage: FrageSchluessel) => void;
}

function zahlZeichen(w: FrageWert): string {
  switch (w.zustand) {
    case 'laden':
      return '····';
    case 'fehler':
      return '?';
    case 'gesperrt':
      return '—';
    case 'daten':
      return w.zahlText ?? String(w.zahl ?? 0);
  }
}

function zusatzText(w: FrageWert): string | null {
  if (w.zustand === 'fehler') return 'Stand unbekannt';
  if (w.zustand === 'gesperrt') return w.grund;
  if (w.zustand === 'laden') return 'wird abgerufen';
  return w.zusatz;
}

export default function Fragezeile({ fragen, aktiv, onWahl }: FragezeileProps) {
  const { token, rollen } = useRollen();
  return (
    <div
      role="group"
      aria-label="Fragen zur Lage der Kräfte"
      data-lfh="fragezeile"
      data-fugenraster=""
      style={{
        ...kennzahlenbandStil(rollen),
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
      }}
    >
      {FRAGEN.map((f) => {
        const w = fragen[f];
        const gewaehlt = aktiv.has(f);
        const kante = w.zustand === 'daten' ? KANTE[w.ton] : 0;
        const kantenFarbe = w.ton === 'alarm' ? rollen.alarm : rollen.achtung;
        const zusatz = zusatzText(w);
        const schatten = [
          kante > 0 ? `inset ${kante}px 0 0 0 ${kantenFarbe}` : null,
          gewaehlt ? `inset 0 0 0 2px ${rollen.bedien}` : null,
        ].filter(Boolean);
        const stil: CSSProperties = {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          gap: token.marginXXS,
          minWidth: 0,
          minHeight: token.controlHeight,
          paddingBlock: token.paddingSM,
          paddingInline: token.padding,
          border: 0,
          borderRadius: 0,
          textAlign: 'start',
          font: 'inherit',
          color: rollen.text,
          background: gewaehlt ? rollen.bedienFlaeche : undefined,
          boxShadow: schatten.length > 0 ? schatten.join(', ') : undefined,
          cursor: w.zustand === 'daten' ? 'pointer' : 'default',
        };
        return (
          <button
            key={f}
            type="button"
            className="lfh-kennzahl lfh-kennzahl__ziel"
            data-lfh="frage"
            data-frage={f}
            data-zustand={w.zustand}
            data-ton={w.zustand === 'daten' ? w.ton : undefined}
            aria-pressed={gewaehlt}
            aria-busy={w.zustand === 'laden' || undefined}
            // Gesperrt ohne Grund im Tooltip: der Grund steht sichtbar als Zusatz (M16).
            disabled={w.zustand !== 'daten'}
            title={zusatz ?? undefined}
            onClick={() => onWahl(f)}
            style={stil}
          >
            <Augenbraue>{FRAGE_WORT[f]}</Augenbraue>
            <span
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: token.marginXS,
                minWidth: 0,
              }}
            >
              <span
                data-lfh="frage-zahl"
                style={{
                  ...schriftStil('datenwertKlein'),
                  color: zahlFarbe(rollen, w.ton, w.zustand === 'daten' ? 'daten' : 'laden'),
                  flex: '0 0 auto',
                }}
              >
                {zahlZeichen(w)}
              </span>
              <span
                data-lfh="frage-zusatz"
                style={{
                  ...schriftStil('textKlein'),
                  color: rollen.text2,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {zusatz ?? ' '}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
