import { Popover } from 'antd';
import { useState, type CSSProperties } from 'react';
import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import { drangVon, kennzahlenbandStil, zahlFarbe } from '../../components/instrument/Kennzahl';
import { NUR_VORLESER } from '../../components/instrument/Status';
import { useOhneMittelpunkt } from '../../components/instrument/kette';
import { useRuhigeGestalt } from '../../einsatz/neuerRahmen';
import { innenkante, stattKante } from '../../theme/randkante';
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
 * Achtung haben dazu eine abgestufte Innenkante wie die `Kennzahl` (6 bzw. 3 px), im neuen Rahmen
 * an ihrer Stelle deren Zeichen vor der Zahl.
 *
 * Tablet-Form (LLH-2544, Entwurf E2): drei feste Felder, „Wer ist frei“, „Ohne Rückmeldung“ und
 * „Weitere Fragen“. Das dritte nennt die übrigen vier mit Wort und Zahl und öffnet sie als Felder
 * in einer Blase; ist eine davon gewählt, rahmt es sich blau und nennt sie vorn. Fest statt nach
 * Dringlichkeit sortiert, damit kein Feld springt.
 *
 * Zeilenform (nj8658vv, Ansicht „Personen“ am Handy im neuen Rahmen): alle sechs als „Zahl Wort“ in
 * einer rollenden Zeile wie ein Kennzahlenband. Dort sortiert die Dringlichkeit doch: Was rechts
 * verdeckt steht, sähe sonst niemand. Am Rechner stehen im neuen Rahmen dieselben Worte im Raster,
 * der Zusatz darunter (`lebenslinie/AGENTS.md`, „Ruhige Gestalt“).
 */

/** Felder der Tablet-Form vor „Weitere Fragen“. */
export const TABLET_FRAGEN: readonly FrageSchluessel[] = ['frei', 'rueckmeldung'];

/** Die übrigen Fragen, gesammelt unter „Weitere Fragen“. */
export const WEITERE_FRAGEN: readonly FrageSchluessel[] = FRAGEN.filter(
  (f) => !TABLET_FRAGEN.includes(f),
);

/** Kurzwort einer Frage in der Sammelzeile „Weitere Fragen“. */
const KURZWORT: Record<FrageSchluessel, string> = {
  da: 'Da',
  frei: 'Frei',
  ohne_auftrag: 'Ohne Auftrag',
  rueckmeldung: 'Ohne Rückmeldung',
  abloesung: 'Ablösung',
  ausfall: 'Ausfall',
  erwartet: 'Erwartet',
};

/** Das Wort hinter der Zahl in der Zeilenform. */
const ZEILENWORT: Record<FrageSchluessel, string> = {
  da: 'da',
  frei: 'frei',
  ohne_auftrag: 'ohne Auftrag',
  rueckmeldung: 'ohne Rückmeldung',
  abloesung: 'Ablösung fällig',
  ausfall: 'Ausfall',
  erwartet: 'erwartet',
};

const KANTE: Record<FrageWert['ton'], number> = { neutral: 0, normal: 0, achtung: 3, alarm: 6 };

interface FragezeileProps {
  fragen: Record<FrageSchluessel, FrageWert>;
  aktiv: ReadonlySet<FrageSchluessel>;
  onWahl: (frage: FrageSchluessel) => void;
  /** `tablet`: drei Felder, der Rest unter „Weitere Fragen“ (LLH-2544); `zeile`: am Handy. */
  form?: 'voll' | 'tablet' | 'zeile';
}

/** Eine Kante hat nur, was gezählt ist. */
const kanteVon = (w: FrageWert): number => (w.zustand === 'daten' ? KANTE[w.ton] : 0);

const drangVonFrage = (w: FrageWert) => (w.zustand === 'daten' ? drangVon(w.ton) : null);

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

const wahlrahmen = (rollen: ReturnType<typeof useRollen>['rollen']) =>
  `inset 0 0 0 2px ${rollen.bedien}`;

/** Innenkante und Wahlrahmen eines Feldes. */
function feldSchatten(
  rollen: ReturnType<typeof useRollen>['rollen'],
  kante: number,
  kantenFarbe: string,
  gewaehlt: boolean,
): string | undefined {
  const schatten = [
    kante > 0 ? innenkante(kantenFarbe, kante) : null,
    gewaehlt ? wahlrahmen(rollen) : null,
  ].filter(Boolean);
  return schatten.length > 0 ? schatten.join(', ') : undefined;
}

function useFeldStil() {
  const { token, rollen } = useRollen();
  return (gewaehlt: boolean, schatten: string | undefined, bedienbar: boolean): CSSProperties => ({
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
    boxShadow: schatten,
    cursor: bedienbar ? 'pointer' : 'default',
  });
}

function FrageFeld({
  f,
  w,
  gewaehlt,
  onWahl,
}: {
  f: FrageSchluessel;
  w: FrageWert;
  gewaehlt: boolean;
  onWahl: (frage: FrageSchluessel) => void;
}) {
  const { token, rollen } = useRollen();
  const feldStil = useFeldStil();
  const isRuhig = useRuhigeGestalt();
  const ohnePunkte = useOhneMittelpunkt();
  const kante = kanteVon(w);
  const kantenFarbe = w.ton === 'alarm' ? rollen.alarm : rollen.achtung;
  const zusatz = zusatzText(w);
  const zahl = (
    <span
      data-lfh="frage-zahl"
      {...stattKante(drangVonFrage(w))}
      style={{
        ...(isRuhig
          ? { ...schriftStil('seitentitel'), fontVariantNumeric: 'tabular-nums' }
          : schriftStil('datenwertKlein')),
        color: zahlFarbe(rollen, w.ton, w.zustand === 'daten' ? 'daten' : 'laden'),
        flex: '0 0 auto',
      }}
    >
      {zahlZeichen(w)}
    </span>
  );
  const zusatzFeld = (
    <span
      data-lfh="frage-zusatz"
      style={{
        ...schriftStil('textKlein'),
        color: isRuhig ? rollen.gedaempft : rollen.text2,
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }}
    >
      {ohnePunkte(zusatz) ?? '\u00a0'}
    </span>
  );
  return (
    <button
      type="button"
      className="lfh-kennzahl lfh-kennzahl__ziel"
      data-lfh="frage"
      data-frage={f}
      data-zustand={w.zustand}
      data-ton={w.zustand === 'daten' ? w.ton : undefined}
      data-drang={drangVonFrage(w) ?? undefined}
      aria-pressed={gewaehlt}
      aria-busy={w.zustand === 'laden' || undefined}
      // Gesperrt ohne Grund im Tooltip: der Grund steht sichtbar als Zusatz (M16).
      disabled={w.zustand !== 'daten'}
      title={zusatz ?? undefined}
      onClick={() => onWahl(f)}
      style={{
        ...feldStil(
          gewaehlt,
          feldSchatten(rollen, kante, kantenFarbe, gewaehlt),
          w.zustand === 'daten',
        ),
        ...(isRuhig ? { paddingBlock: token.paddingXS, paddingInline: token.paddingXS } : {}),
      }}
    >
      {isRuhig ? (
        <>
          <span style={{ whiteSpace: 'nowrap' }}>
            {zahl}{' '}
            <span
              style={{
                ...schriftStil('text'),
                textDecoration: w.zustand === 'daten' ? 'underline' : undefined,
                textUnderlineOffset: 3,
              }}
            >
              {ZEILENWORT[f]}
            </span>
          </span>{' '}
          {zusatzFeld}
        </>
      ) : (
        <>
          <Augenbraue>{FRAGE_WORT[f]}</Augenbraue>
          <span
            style={{ display: 'flex', alignItems: 'baseline', gap: token.marginXS, minWidth: 0 }}
          >
            {zahl}
            {zusatzFeld}
          </span>
        </>
      )}
    </button>
  );
}

function FrageKurz({
  f,
  w,
  gewaehlt,
  onWahl,
}: {
  f: FrageSchluessel;
  w: FrageWert;
  gewaehlt: boolean;
  onWahl: (frage: FrageSchluessel) => void;
}) {
  const { token, rollen } = useRollen();
  const zusatz = zusatzText(w);
  return (
    <button
      type="button"
      className="lfh-kennzahl__ziel"
      data-lfh="frage"
      data-frage={f}
      data-zustand={w.zustand}
      data-ton={w.zustand === 'daten' ? w.ton : undefined}
      aria-pressed={gewaehlt}
      aria-busy={w.zustand === 'laden' || undefined}
      disabled={w.zustand !== 'daten'}
      title={zusatz ? `${FRAGE_WORT[f]}: ${zusatz}` : FRAGE_WORT[f]}
      onClick={() => onWahl(f)}
      style={{
        ...schriftStil('textKlein'),
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.marginXXS,
        minWidth: token.controlHeight,
        minHeight: token.controlHeight,
        paddingBlock: 0,
        // Platz für den Wahlrahmen.
        paddingInline: 2 + token.marginXXS,
        border: 0,
        borderRadius: 0,
        color: rollen.text2,
        background: gewaehlt ? rollen.bedienFlaeche : 'transparent',
        boxShadow: gewaehlt ? wahlrahmen(rollen) : undefined,
        cursor: w.zustand === 'daten' ? 'pointer' : 'default',
      }}
    >
      <span
        data-lfh="frage-kurz"
        style={{ display: 'inline-flex', alignItems: 'baseline', gap: token.marginXXS }}
      >
        <span
          {...stattKante(drangVonFrage(w))}
          style={{
            ...monoStil('monoGross', 500),
            color: zahlFarbe(rollen, w.ton, w.zustand === 'daten' ? 'daten' : 'laden'),
          }}
        >
          {zahlZeichen(w)}
        </span>{' '}
        <span
          style={{
            textDecoration: w.zustand === 'daten' ? 'underline' : undefined,
            textUnderlineOffset: 3,
          }}
        >
          {ZEILENWORT[f]}
        </span>
      </span>
      {/* Warum es keine Zahl gibt, muss ohne Zeiger lesbar sein (M16). */}
      {zusatz != null && (
        <span style={w.zustand === 'gesperrt' ? { color: rollen.gedaempft } : NUR_VORLESER}>
          {zusatz}
        </span>
      )}
    </button>
  );
}

/**
 * „Weitere Fragen“ der Tablet-Form: ein Feld mit den übrigen vier als „Wort Zahl“, ein Tipp öffnet
 * sie als volle Felder in einer Blase. Die Blase bleibt nach einer Wahl offen, damit eine zweite
 * Frage dazu kommen kann; Escape oder ein Tipp daneben schließt sie.
 */
function WeitereFragen({
  fragen,
  aktiv,
  onWahl,
}: Required<Pick<FragezeileProps, 'fragen' | 'aktiv' | 'onWahl'>>) {
  const { token, rollen } = useRollen();
  const feldStil = useFeldStil();
  const [offen, setOffen] = useState(false);
  const gewaehlt = WEITERE_FRAGEN.filter((f) => aktiv.has(f));
  // Gewählte vorn: die Wahl springt erst nach einem eigenen Tipp, nie von selbst.
  const folge = [...gewaehlt, ...WEITERE_FRAGEN.filter((f) => !aktiv.has(f))];
  const ton = WEITERE_FRAGEN.map((f) => fragen[f]).some(
    (w) => w.zustand === 'daten' && w.ton === 'alarm',
  )
    ? 'alarm'
    : WEITERE_FRAGEN.map((f) => fragen[f]).some((w) => w.zustand === 'daten' && w.ton === 'achtung')
      ? 'achtung'
      : null;
  const kante = ton === 'alarm' ? KANTE.alarm : ton === 'achtung' ? KANTE.achtung : 0;
  const kantenFarbe = ton === 'alarm' ? rollen.alarm : rollen.achtung;
  const name = folge
    .map((f) => `${KURZWORT[f]} ${zahlZeichen(fragen[f])}${aktiv.has(f) ? ' (gewählt)' : ''}`)
    .join(', ');
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      open={offen}
      onOpenChange={setOffen}
      arrow={false}
      content={
        <div
          role="group"
          aria-label="Weitere Fragen"
          data-lfh="fragen-weitere-blase"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOffen(false);
          }}
          style={{
            ...kennzahlenbandStil(rollen, 1),
            width: 'min(320px, 80vw)',
          }}
        >
          {WEITERE_FRAGEN.map((f) => (
            <FrageFeld key={f} f={f} w={fragen[f]} gewaehlt={aktiv.has(f)} onWahl={onWahl} />
          ))}
        </div>
      }
    >
      <button
        type="button"
        className="lfh-kennzahl lfh-kennzahl__ziel"
        data-lfh="frage-weitere"
        data-drang={ton ?? undefined}
        aria-expanded={offen}
        aria-haspopup="true"
        aria-label={`Weitere Fragen: ${name}`}
        data-gewaehlt={gewaehlt.length > 0 || undefined}
        style={feldStil(
          gewaehlt.length > 0,
          feldSchatten(rollen, kante, kantenFarbe, gewaehlt.length > 0),
          true,
        )}
      >
        <Augenbraue>Weitere Fragen</Augenbraue>
        <span
          data-lfh="frage-weitere-zeile"
          style={{
            ...schriftStil('text'),
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {folge.map((f, i) => {
            const w = fragen[f];
            return (
              <span key={f} data-frage={f}>
                {i > 0 && <span style={{ color: rollen.text2 }}> · </span>}
                <span
                  {...stattKante(drangVonFrage(w))}
                  style={{
                    color: zahlFarbe(rollen, w.ton, w.zustand === 'daten' ? 'daten' : 'laden'),
                    fontWeight: aktiv.has(f) ? 600 : undefined,
                    textDecorationLine: aktiv.has(f) ? 'underline' : 'none',
                    textDecorationColor: rollen.bedien,
                    textUnderlineOffset: 3,
                  }}
                >
                  {KURZWORT[f]} {zahlZeichen(w)}
                </span>
              </span>
            );
          })}
        </span>
        <span
          style={{ ...schriftStil('textKlein'), color: rollen.text2, marginTop: token.marginXXS }}
        >
          {gewaehlt.length > 0 ? `${gewaehlt.length} gewählt` : '\u00a0'}
        </span>
      </button>
    </Popover>
  );
}

export default function Fragezeile({ fragen, aktiv, onWahl, form = 'voll' }: FragezeileProps) {
  const { token, rollen } = useRollen();
  const isRuhig = useRuhigeGestalt();
  const tablet = form === 'tablet';
  if (form === 'zeile') {
    const folge = [...FRAGEN].sort((a, b) => kanteVon(fragen[b]) - kanteVon(fragen[a]));
    return (
      <div
        role="group"
        aria-label="Fragen zur Lage der Kräfte"
        data-lfh="fragezeile"
        data-form={form}
        className="lfh-zahlenzeile"
        style={{ columnGap: token.marginSM }}
      >
        {folge.map((f) => (
          <FrageKurz key={f} f={f} w={fragen[f]} gewaehlt={aktiv.has(f)} onWahl={onWahl} />
        ))}
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label="Fragen zur Lage der Kräfte"
      data-lfh="fragezeile"
      data-form={form}
      data-fugenraster=""
      style={{
        ...(isRuhig
          ? { display: 'grid', gap: token.marginXXS, background: 'transparent' }
          : kennzahlenbandStil(rollen)),
        gridTemplateColumns: tablet
          ? 'repeat(3, minmax(0, 1fr))'
          : 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
      }}
    >
      {(tablet ? TABLET_FRAGEN : FRAGEN).map((f) => (
        <FrageFeld key={f} f={f} w={fragen[f]} gewaehlt={aktiv.has(f)} onWahl={onWahl} />
      ))}
      {tablet && <WeitereFragen fragen={fragen} aktiv={aktiv} onWahl={onWahl} />}
    </div>
  );
}
