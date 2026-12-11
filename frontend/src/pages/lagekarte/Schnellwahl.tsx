import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Button, Input, Tooltip, Typography, type InputRef } from 'antd';
import {
  Augenbraue,
  Textstufe,
  monoStil,
  useRollen,
  zielEinzug,
} from '../../components/instrument';
import type { FreiesZeichenUpdate } from '../../api/types';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { katalogEintragZu, sucheZeichen } from '../../zeichen/wortkatalog';
import { KACHEL_BILD, ZeichenAufPlatte, kachelFarben, kachelStil } from './FreiesZeichenPicker';
import { werkzeugEintragStil } from './Werkzeugmenue';
import { SCHNELLWAHL_KENNUNG } from './werkzeugZeilen';
import { leseEntwurf, zeichenName } from './zeichenWahl';
import { abonniereZuletztVerwendet, leseZuletztVerwendet } from './zuletztVerwendet';

export { SCHNELLWAHL_KENNUNG };

/** Kacheln unter „Zuletzt“; Ziffern 1–4 nehmen sie (5–8 folgen mit „Angeheftet“, LLH-2577). */
export const ZULETZT_KACHELN = 4;

/** Breite wie das Werkzeugmenü; schmaler nimmt sie die ganze Fuß-Breite. */
const BREITE = 320;
const TREFFER_BILD = 32;

/**
 * Kürzel und Name eines Zeichens für Kachel, Stempel-Band und Quittung: aus dem Wortkatalog, sonst
 * (ein Zeichen aus dem Baukasten) der Name des Zeichens für beides.
 */
export function stempelName(zeichenSpec: string): { kuerzel: string; name: string } {
  const eintrag = katalogEintragZu(zeichenSpec);
  if (eintrag) return { kuerzel: eintrag.kuerzel, name: eintrag.name };
  const name = zeichenName(leseEntwurf(zeichenSpec));
  return { kuerzel: name, name };
}

export interface SchnellwahlProps {
  /** Kennung der Fläche — der Knopf nennt sie in `aria-controls`. */
  id: string;
  /** Woher das Öffnen kam: per Finger kein Fokus ins Suchfeld (die Tastatur klappte über die Karte). */
  quelle: 'maus' | 'touch';
  /** Ein Zeichen ist gewählt: der Stempel beginnt. */
  onWahl: (spec: FreiesZeichenUpdate) => void;
  /** „Eigenes Zeichen zusammensetzen …“ (bis LLH-2578 der Zeichen-Picker als Dialog). */
  onEigenes: () => void;
  onSchliessen: () => void;
  /** Der Knopf „Zeichen“: Fokus zurück, und ein Druck darauf ist kein Außenklick. */
  knopf: () => HTMLElement | null;
}

/**
 * Schnellwahl für taktische Zeichen (LLH-2575, Entwurf
 * `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, „Schnellwahl“): Wort statt
 * Form. Steht wie das Werkzeugmenü als oberstes Kind im Kartenfuß neben der Knopfspalte, also über
 * den Bändern und nie über dem Knopfblock; kein Popover, keine Klickebene.
 *
 * Ohne Begriff „Zuletzt“ als Kacheln (Ziffern nehmen sie), mit Begriff die Treffer des Wortkatalogs,
 * der erste vorgewählt (Pfeile wählen, Enter nimmt). Esc und ein Druck außerhalb schließen.
 */
export default function Schnellwahl({
  id,
  quelle,
  onWahl,
  onEigenes,
  onSchliessen,
  knopf,
}: SchnellwahlProps) {
  const { token, rollen } = useRollen();
  const listeId = useId();
  const zuletztId = useId();
  const flaecheRef = useRef<HTMLDivElement>(null);
  const feldRef = useRef<InputRef>(null);
  const [begriff, setBegriff] = useState('');
  const [aktiv, setAktiv] = useState(0);
  const [zuletzt, setZuletzt] = useState(leseZuletztVerwendet);
  useEffect(() => abonniereZuletztVerwendet(() => setZuletzt(leseZuletztVerwendet())), []);

  const treffer = sucheZeichen(begriff);
  const kacheln = zuletzt.slice(0, ZULETZT_KACHELN);
  const mitBegriff = begriff.trim() !== '';

  // Die Zuhörer hängen am Öffnen, nicht an den Handlern der Seite (die sind je Render neu).
  const schliessenRef = useRef(onSchliessen);
  schliessenRef.current = onSchliessen;
  const knopfRef = useRef(knopf);
  knopfRef.current = knopf;

  useEffect(() => {
    if (quelle === 'maus') feldRef.current?.focus({ preventScroll: true });
    const taste = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Die Taste gehört der Schnellwahl: kein Stempel-, Auswahl- oder Fokus-Esc dahinter.
      e.preventDefault();
      knopfRef.current()?.focus({ preventScroll: true });
      schliessenRef.current();
    };
    const druck = (e: PointerEvent) => {
      const ziel = e.target instanceof Node ? e.target : null;
      if (!ziel) return;
      if (flaecheRef.current?.contains(ziel) || knopfRef.current()?.contains(ziel)) return;
      schliessenRef.current();
    };
    window.addEventListener('keydown', taste);
    document.addEventListener('pointerdown', druck, true);
    return () => {
      window.removeEventListener('keydown', taste);
      document.removeEventListener('pointerdown', druck, true);
    };
    // Nur beim Öffnen: die Quelle ändert sich nicht, solange die Fläche steht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Schließen vor dem Start: der Fokus steht am Knopf, wenn der Stempel die Karte übernimmt. */
  const nimm = (start: () => void) => {
    knopf()?.focus({ preventScroll: true });
    onSchliessen();
    start();
  };
  const waehle = (zeichenSpec: string) => nimm(() => onWahl({ zeichen_spec: zeichenSpec }));

  const tasteImFeld = (e: KeyboardEvent<HTMLInputElement>) => {
    if (mitBegriff) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (treffer.length === 0) return;
        const schritt = e.key === 'ArrowDown' ? 1 : -1;
        setAktiv((i) => (i + schritt + treffer.length) % treffer.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const t = treffer[Math.min(aktiv, treffer.length - 1)];
        if (t) waehle(t.zeichenSpec);
      }
      return;
    }
    // Ohne Begriff nimmt eine Ziffer ihre Kachel; sonst wäre sie der Anfang eines Begriffs.
    const nummer = /^[1-8]$/.test(e.key) ? Number(e.key) : null;
    if (nummer != null && kacheln[nummer - 1] && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      waehle(kacheln[nummer - 1]);
    }
  };

  const abstand = Math.max(token.marginXS, 2 * zielEinzug(token));
  const optionId = (i: number) => `${listeId}-${i}`;
  const aktivIndex = Math.min(aktiv, treffer.length - 1);

  return (
    <div
      ref={flaecheRef}
      id={id}
      role="dialog"
      aria-label="Zeichen setzen"
      data-lfh={SCHNELLWAHL_KENNUNG}
      style={{
        // Wie das Werkzeugmenü: oberstes Element im Fuß-Rahmen, holt die Ereignisse zurück, rollt
        // in sich, wenn die Karte niedrig ist.
        pointerEvents: 'auto',
        alignSelf: 'flex-end',
        marginBlockEnd: 'auto',
        width: BREITE,
        maxWidth: '100%',
        flex: '0 1000 auto',
        minHeight: token.controlHeight + 2 * token.paddingSM,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        display: 'flex',
        flexDirection: 'column',
        gap: abstand,
        padding: token.paddingSM,
        background: rollen.paneel,
        color: rollen.text,
        border: `1px solid ${rollen.linieStark}`,
      }}
    >
      <Typography.Text strong>Zeichen setzen</Typography.Text>
      <Input
        ref={feldRef}
        role="combobox"
        aria-label="Zeichen suchen"
        aria-expanded={mitBegriff}
        aria-controls={mitBegriff ? listeId : undefined}
        aria-activedescendant={mitBegriff && aktivIndex >= 0 ? optionId(aktivIndex) : undefined}
        aria-autocomplete="list"
        placeholder="Wort suchen: Rettungswagen, Brand …"
        value={begriff}
        onChange={(e) => {
          setBegriff(e.target.value);
          setAktiv(0);
        }}
        onKeyDown={tasteImFeld}
        allowClear
      />
      {mitBegriff ? (
        treffer.length === 0 ? (
          <Textstufe ton="gedaempft">{`Kein Zeichen zu „${begriff.trim()}“`}</Textstufe>
        ) : (
          <div
            id={listeId}
            role="listbox"
            aria-label="Treffer"
            style={{ display: 'flex', flexDirection: 'column', gap: 1 }}
          >
            {treffer.map((t, i) => {
              const gewaehlt = i === aktivIndex;
              return (
                <div
                  key={t.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={gewaehlt}
                  // Ein Druck auf die Zeile nimmt sie; der Fokus bleibt im Suchfeld.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => waehle(t.zeichenSpec)}
                  style={{
                    ...kachelFarben(rollen, gewaehlt),
                    borderStyle: 'solid',
                    borderWidth: 1,
                    borderColor: gewaehlt ? rollen.bedien : 'transparent',
                    minHeight: token.controlHeight,
                    padding: token.paddingXS,
                    display: 'flex',
                    alignItems: 'center',
                    gap: token.marginSM,
                    cursor: 'pointer',
                  }}
                >
                  <ZeichenAufPlatte
                    drawing={freiesZeichen({ zeichen_spec: t.zeichenSpec }).drawing}
                    size={TREFFER_BILD}
                  />
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span>
                      <strong>{t.name}</strong>
                      {t.kuerzel !== t.name && (
                        <span style={{ ...monoStil(token.fontSizeSM), marginInlineStart: 6 }}>
                          {t.kuerzel}
                        </span>
                      )}
                    </span>
                    <span style={{ fontSize: token.fontSizeSM, color: rollen.gedaempft }}>
                      {t.beschreibung}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )
      ) : (
        kacheln.length > 0 && (
          <div role="group" aria-labelledby={zuletztId} style={{ display: 'grid', gap: abstand }}>
            <Augenbraue als="div" id={zuletztId}>
              Zuletzt
            </Augenbraue>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${ZULETZT_KACHELN}, minmax(0, 1fr))`,
                gap: abstand,
              }}
            >
              {kacheln.map((z, i) => {
                const { kuerzel, name } = stempelName(z);
                return (
                  <Tooltip key={z} title={name}>
                    <button
                      type="button"
                      aria-label={name}
                      aria-keyshortcuts={String(i + 1)}
                      onClick={() => waehle(z)}
                      style={{ ...kachelStil(token), ...kachelFarben(rollen, false) }}
                    >
                      <ZeichenAufPlatte
                        drawing={freiesZeichen({ zeichen_spec: z }).drawing}
                        size={KACHEL_BILD}
                      />
                      <span
                        aria-hidden
                        style={{
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {kuerzel}
                      </span>
                    </button>
                  </Tooltip>
                );
              })}
            </div>
          </div>
        )
      )}
      <Button
        onClick={() => nimm(onEigenes)}
        style={{ ...werkzeugEintragStil(token), justifyContent: 'flex-start' }}
      >
        Eigenes Zeichen zusammensetzen …
      </Button>
    </div>
  );
}
