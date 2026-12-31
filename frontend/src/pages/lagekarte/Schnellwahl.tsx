import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button, Input, Tooltip, Typography, type InputRef } from 'antd';
import { IconKreuz } from '../../icons';
import {
  Augenbraue,
  Marke,
  Textstufe,
  monoStil,
  useRollen,
  zielEinzug,
} from '../../components/instrument';
import type { FreiesZeichenUpdate } from '../../api/types';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { searchZeichen, type KatalogEintrag } from '../../zeichen/wortkatalog';
import { useOrgWortkatalog } from '../../zeichen/useOrgWortkatalog';
import { KACHEL_BILD, ZeichenAufPlatte, kachelFarben, kachelStil } from './zeichenKachel';
import { werkzeugEintragStil } from './Werkzeugmenue';
import { SCHNELLWAHL_KENNUNG } from './werkzeugZeilen';
import { stempelName, type StempelBenennung } from './stempelName';
import { abonniereZuletztVerwendet, leseZuletztVerwendet } from './zuletztVerwendet';
import { ANGEHEFTET_MAX, loadAngeheftet, subscribeAngeheftet } from './angeheftet';

export { SCHNELLWAHL_KENNUNG };

/** Kacheln unter „Zuletzt“; Ziffern 1–4 nehmen sie, 5–8 die Reihe „Angeheftet“ (LLH-2577). */
export const ZULETZT_KACHELN = 4;

/** Breite wie das Werkzeugmenü; schmaler nimmt sie die ganze Fuß-Breite. */
const BREITE = 320;

/**
 * Breite der Fläche: wie das Werkzeugmenü, aber nie schmaler als vier Kacheln in der Steuerhöhe der
 * Stufe (Handschuh: 72er Treffflächen, LLH-2576); sonst liefen die Kacheln über den Rand.
 */
export function schnellwahlBreite(token: {
  controlHeight: number;
  marginXS: number;
  paddingSM: number;
}): number {
  const abstand = Math.max(token.marginXS, 2 * zielEinzug(token));
  const kacheln = ZULETZT_KACHELN * token.controlHeight + (ZULETZT_KACHELN - 1) * abstand;
  // Innenabstand und Rahmen der Fläche.
  return Math.max(BREITE, kacheln + 2 * token.paddingSM + 2);
}
const TREFFER_BILD = 32;

export interface SchnellwahlProps {
  /** Kennung der Fläche — der Knopf nennt sie in `aria-controls`. */
  id: string;
  /** Woher das Öffnen kam: per Finger kein Fokus ins Suchfeld (die Tastatur klappte über die Karte). */
  quelle: 'maus' | 'touch';
  /**
   * `setzen` (Vorgabe): eine Wahl startet den Stempel. `tauschen` (LLH-2577, „Zeichen tauschen …“
   * in der Auswahl): eine Wahl ersetzt das Zeichen des gewählten Zeichens; nur der Kopf ändert sich.
   */
  zweck?: 'setzen' | 'tauschen';
  /**
   * In der Auswahl aufgeklappt (LLH-2577) statt im Kartenfuß: ohne die Lage im Fuß-Rahmen, volle
   * Breite des Paneels. Esc und ein Druck außerhalb schließen wie im Fuß.
   */
  eingebettet?: boolean;
  /** Ein Zeichen ist gewählt: der Stempel beginnt, mit Kürzel und Name des gewählten Eintrags. */
  onWahl: (spec: FreiesZeichenUpdate, benennung: StempelBenennung) => void;
  /**
   * „Eigenes Zeichen zusammensetzen …“ öffnet den Baukasten (LLH-2578); `quelle` ist die dieses
   * Drucks, nicht die des Öffnens. `vorlage` ist der hervorgehobene Treffer, wenn ein Begriff
   * getippt war, sonst `null`.
   */
  onEigenes: (quelle: 'maus' | 'touch', vorlage: string | null) => void;
  onSchliessen: () => void;
  /** Der Knopf „Zeichen“ (Tür A): Fokus zurück, und ein Druck darauf ist kein Außenklick. */
  knopf?: () => HTMLElement | null;
  /** Wohin der Fokus ohne Knopf zurückgeht (Tür B: die Karte). */
  fokusZiel?: () => HTMLElement | null;
  /**
   * Tür B (LLH-2576): die Stelle eines langen Drucks oder Rechtsklicks. Kopf „Hier setzen“ mit der
   * Koordinate; eine Wahl legt dort an, ohne Stempel, und die Fläche bleibt offen, bis die Seite sie
   * nach dem Anlegen schließt (eine Ablehnung steht in `fehler`).
   */
  ort?: OrtDerWahl;
  /** Wo die Fläche steht: oben im Kartenfuß (Tür A) oder frei in einer Hülle an der Stelle (Tür B). */
  lage?: 'fuss' | 'frei';
}

/** Die Stelle der Schnellwahl am Punkt (Tür B, LLH-2576). */
export interface OrtDerWahl {
  /** Koordinate im aktiven System, wie der Kopf des Kontextmenüs. */
  koordinate: string;
  /** Das Anlegen läuft: Kacheln und Treffer nehmen nichts (ein zweites Zeichen entstünde). */
  laeuft: boolean;
  /** Ablehnung des Anlegens (LFH-1077), unter der Wahl. */
  fehler?: ReactNode;
  /** Die übrigen Handlungen an der Stelle (Koordinate kopieren, Messen ab hier, Kreis hier …). */
  aktionen: readonly { key: string; label: string }[];
  /** Eine der `aktionen`: die Fläche ist dann schon zu. */
  onAktion: (key: string) => void;
}

/**
 * Schnellwahl für taktische Zeichen (LLH-2575, Entwurf
 * `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, „Schnellwahl“): Wort statt
 * Form. Steht wie das Werkzeugmenü als oberstes Kind im Kartenfuß neben der Knopfspalte, also über
 * den Bändern und nie über dem Knopfblock; kein Popover, keine Klickebene.
 *
 * Ohne Begriff „Zuletzt“ als Kacheln (Ziffern nehmen sie), mit Begriff die Treffer des Wortkatalogs,
 * der erste vorgewählt (Pfeile wählen, Enter nimmt). Esc und ein Druck außerhalb schließen.
 *
 * Zweite Tür (LLH-2576, `ort`): langer Druck oder Rechtsklick öffnet sie an der Stelle (ab `md`,
 * `SchnellwahlAnker`) bzw. im Kartenfuß; Kopf „Hier setzen“ mit Koordinate, die Wahl legt dort an
 * statt den Stempel zu starten, darunter die übrigen Ortsaktionen des Kontextmenüs.
 */
export default function Schnellwahl({
  id,
  quelle,
  zweck = 'setzen',
  eingebettet = false,
  onWahl,
  onEigenes,
  onSchliessen,
  knopf,
  fokusZiel,
  ort,
  lage = 'fuss',
}: SchnellwahlProps) {
  const { token, rollen } = useRollen();
  const listeId = useId();
  const zuletztId = useId();
  const angeheftetId = useId();
  const flaecheRef = useRef<HTMLDivElement>(null);
  const feldRef = useRef<InputRef>(null);
  const [begriff, setBegriff] = useState('');
  const [aktiv, setAktiv] = useState(0);
  const [zuletzt, setZuletzt] = useState(leseZuletztVerwendet);
  useEffect(() => abonniereZuletztVerwendet(() => setZuletzt(leseZuletztVerwendet())), []);
  const [angeheftet, setAngeheftet] = useState(loadAngeheftet);
  useEffect(() => subscribeAngeheftet(() => setAngeheftet(loadAngeheftet())), []);

  // Eigene Begriffe der Organisation (LLH-2579) stehen bei gleichem Rang vor den festen.
  const org = useOrgWortkatalog();
  const treffer = searchZeichen(begriff, org);
  const eigenesQuelle = useRef<'maus' | 'touch'>('maus');
  // Ein angeheftetes Zeichen steht nicht zusätzlich unter „Zuletzt“: die vier Plätze dort bleiben
  // anderen Zeichen (Entwurf LLH-2577).
  const kacheln = zuletzt.filter((z) => !angeheftet.includes(z)).slice(0, ZULETZT_KACHELN);
  const kachelnAngeheftet = angeheftet.slice(0, ANGEHEFTET_MAX);
  /** Ziffer 1–4 die Kacheln unter „Zuletzt“, 5–8 die angehefteten — auch wenn „Zuletzt“ kürzer ist. */
  const kachelZuZiffer = (nummer: number): string | undefined =>
    nummer <= ZULETZT_KACHELN
      ? kacheln[nummer - 1]
      : kachelnAngeheftet[nummer - ZULETZT_KACHELN - 1];
  const mitBegriff = begriff.trim() !== '';
  const mitTreffern = mitBegriff && treffer.length > 0;

  // Die Zuhörer hängen am Öffnen, nicht an den Handlern der Seite (die sind je Render neu).
  const schliessenRef = useRef(onSchliessen);
  schliessenRef.current = onSchliessen;
  const knopfRef = useRef(knopf);
  knopfRef.current = knopf;
  const fokusZielRef = useRef(fokusZiel);
  fokusZielRef.current = fokusZiel;
  // Fokus zurück an den Knopf (Tür A) oder an die Karte (Tür B).
  const rueckfokus = () =>
    (knopfRef.current ?? fokusZielRef.current)?.()?.focus({ preventScroll: true });

  useEffect(() => {
    if (quelle === 'maus') feldRef.current?.focus({ preventScroll: true });
    const taste = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Die Taste gehört der Schnellwahl: kein Stempel-, Auswahl- oder Fokus-Esc dahinter.
      e.preventDefault();
      rueckfokus();
      schliessenRef.current();
    };
    const druck = (e: PointerEvent) => {
      const ziel = e.target instanceof Node ? e.target : null;
      if (!ziel) return;
      if (flaecheRef.current?.contains(ziel) || knopfRef.current?.()?.contains(ziel)) return;
      schliessenRef.current();
      // Ein Tipp auf die Karte schließt nur: der folgende Klick erreichte sonst die Karte und setzte
      // bei laufendem Stempel ein Zeichen. Andere Ziele (Knöpfe) bekommen ihren Klick.
      if (ziel instanceof Element && ziel.closest('.maplibregl-canvas')) {
        // Der Abfänger überdauert das Schließen (die Fläche ist dann weg). Darum hält er sein Fenster
        // selbst fest, statt beim Ablauf das globale `window` zu suchen: Das gibt es nach dem Ende
        // einer Testumgebung nicht mehr. Kommt der Klick, ist auch die Frist erledigt.
        const fenster = ziel.ownerDocument.defaultView ?? window;
        const schlucke = (k: MouseEvent) => {
          k.stopPropagation();
          k.preventDefault();
          fenster.clearTimeout(frist);
        };
        fenster.addEventListener('click', schlucke, { capture: true, once: true });
        const frist = fenster.setTimeout(
          () => fenster.removeEventListener('click', schlucke, true),
          600,
        );
      }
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
  const closeThen = (start: () => void) => {
    rueckfokus();
    onSchliessen();
    start();
  };
  const gesperrt = ort?.laeuft === true;
  const select = (
    zeichenSpec: string,
    benennung: StempelBenennung = stempelName(zeichenSpec, org),
  ) => {
    if (gesperrt) return;
    // Am Ort bleibt die Fläche stehen, bis das Zeichen angelegt ist: eine Ablehnung steht darin.
    if (ort) onWahl({ zeichen_spec: zeichenSpec }, benennung);
    else closeThen(() => onWahl({ zeichen_spec: zeichenSpec }, benennung));
  };
  const selectEintrag = (t: KatalogEintrag) =>
    select(t.zeichenSpec, { kuerzel: t.kuerzel, name: t.name });

  const handleFeldKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (mitBegriff) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (treffer.length === 0) return;
        const schritt = e.key === 'ArrowDown' ? 1 : -1;
        setAktiv((i) => (i + schritt + treffer.length) % treffer.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const t = treffer[Math.min(aktiv, treffer.length - 1)];
        if (t) selectEintrag(t);
      }
      return;
    }
    // Ohne Begriff nimmt eine Ziffer ihre Kachel; sonst wäre sie der Anfang eines Begriffs.
    const nummer = /^[1-8]$/.test(e.key) ? Number(e.key) : null;
    const kachel = nummer != null ? kachelZuZiffer(nummer) : undefined;
    if (kachel && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      select(kachel);
    }
  };

  const abstand = Math.max(token.marginXS, 2 * zielEinzug(token));
  const kopf = ort ? 'Hier setzen' : zweck === 'tauschen' ? 'Zeichen tauschen' : 'Zeichen setzen';
  const optionId = (i: number) => `${listeId}-${i}`;
  const aktivIndex = Math.min(aktiv, treffer.length - 1);

  /** Eine Kachelreihe („Zuletzt“, „Angeheftet“); ohne Einträge entfällt sie samt Augenbraue. */
  const kachelGruppe = (
    gruppenId: string,
    titel: string,
    liste: readonly string[],
    ersteZiffer: number,
  ) =>
    liste.length > 0 && (
      <div role="group" aria-labelledby={gruppenId} style={{ display: 'grid', gap: abstand }}>
        <Augenbraue als="div" id={gruppenId}>
          {titel}
        </Augenbraue>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${ZULETZT_KACHELN}, minmax(0, 1fr))`,
            gap: abstand,
          }}
        >
          {liste.map((z, i) => {
            const { kuerzel, name } = stempelName(z, org);
            return (
              <Tooltip key={z} title={name}>
                <button
                  type="button"
                  aria-label={name}
                  aria-keyshortcuts={String(ersteZiffer + i)}
                  disabled={gesperrt}
                  onClick={() => select(z)}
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
    );

  return (
    <div
      ref={flaecheRef}
      id={id}
      role="dialog"
      aria-label={kopf}
      data-lfh={SCHNELLWAHL_KENNUNG}
      data-zweck={zweck}
      data-lage={lage}
      style={{
        ...(eingebettet
          ? {}
          : {
              // Wie das Werkzeugmenü: oberstes Element im Fuß-Rahmen, holt die Ereignisse zurück,
              // rollt in sich, wenn die Karte niedrig ist. Frei füllt sie ihre Hülle an der Stelle
              // (`SchnellwahlAnker`) und rollt darin.
              pointerEvents: 'auto' as const,
              ...(lage === 'frei'
                ? { maxHeight: '100%' }
                : { alignSelf: 'flex-end' as const, marginBlockEnd: 'auto' }),
              width: schnellwahlBreite(token),
              maxWidth: '100%',
              flex: '0 1000 auto',
              minHeight: token.controlHeight + 2 * token.paddingSM,
              overflowY: 'auto' as const,
              overscrollBehavior: 'contain' as const,
            }),
        display: 'flex',
        flexDirection: 'column',
        gap: abstand,
        padding: token.paddingSM,
        background: rollen.paneel,
        color: rollen.text,
        border: `1px solid ${rollen.linieStark}`,
      }}
    >
      {ort ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
          <Typography.Text strong style={{ flex: 'none' }}>
            {kopf}
          </Typography.Text>
          {/* Volle Textfarbe wie im Kontextmenü: die Koordinate wird abgelesen (Funk). */}
          <span
            data-lfh="schnellwahl-koordinate"
            style={{
              ...monoStil(token.fontSizeSM),
              flex: 1,
              minWidth: 0,
              textAlign: 'end',
              overflowWrap: 'anywhere',
            }}
          >
            {ort.koordinate}
          </span>
          {/* Am Touchschirm gibt es kein Esc: der Weg hinaus ohne Tipp auf die Karte. */}
          <Button
            type="text"
            aria-label="Schließen"
            onClick={() => {
              rueckfokus();
              onSchliessen();
            }}
            icon={
              <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                <IconKreuz size={16} />
              </span>
            }
          />
        </div>
      ) : (
        <Typography.Text strong>{kopf}</Typography.Text>
      )}
      <Input
        ref={feldRef}
        role="combobox"
        aria-label="Zeichen suchen"
        aria-expanded={mitTreffern}
        aria-controls={mitTreffern ? listeId : undefined}
        aria-activedescendant={mitTreffern ? optionId(aktivIndex) : undefined}
        aria-autocomplete="list"
        placeholder="Wort suchen: Rettungswagen, Brand …"
        value={begriff}
        onChange={(e) => {
          setBegriff(e.target.value);
          setAktiv(0);
        }}
        onKeyDown={handleFeldKey}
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
                  aria-disabled={gesperrt || undefined}
                  // Ein Druck auf die Zeile nimmt sie; der Fokus bleibt im Suchfeld.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectEintrag(t)}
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
                    cursor: gesperrt ? 'not-allowed' : 'pointer',
                    opacity: gesperrt ? 0.6 : undefined,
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
                        <span
                          style={{
                            ...monoStil(token.fontSizeSM),
                            marginInlineStart: token.marginXS,
                          }}
                        >
                          {t.kuerzel}
                        </span>
                      )}
                    </span>
                    <span style={{ fontSize: token.fontSizeSM, color: rollen.gedaempft }}>
                      {t.beschreibung}
                    </span>
                  </span>
                  {t.org && (
                    // Ein eigener Begriff der Organisation (LLH-2579), nicht aus dem festen Katalog.
                    <Marke
                      data-lfh="zeichen-org-marke"
                      title="Eigener Begriff der Organisation"
                      style={{
                        ...monoStil(token.fontSizeSM),
                        marginInlineStart: 'auto',
                        flex: 'none',
                      }}
                    >
                      ORG
                    </Marke>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <>
          {kachelGruppe(zuletztId, 'Zuletzt', kacheln, 1)}
          {kachelGruppe(angeheftetId, 'Angeheftet', kachelnAngeheftet, ZULETZT_KACHELN + 1)}
        </>
      )}
      {ort?.fehler}
      <Button
        disabled={gesperrt}
        onPointerDown={(e) => {
          eigenesQuelle.current = e.pointerType === 'mouse' ? 'maus' : 'touch';
        }}
        onClick={() => {
          const q = eigenesQuelle.current;
          eigenesQuelle.current = 'maus';
          const vorlage = mitTreffern
            ? treffer[Math.min(aktiv, treffer.length - 1)].zeichenSpec
            : null;
          closeThen(() => onEigenes(q, vorlage));
        }}
        // Bricht in der schmalen Auswahl (zweck „tauschen“) um; ohne Polster stieße der Text an den Rand.
        style={{
          ...werkzeugEintragStil(token),
          justifyContent: 'flex-start',
          paddingBlock: token.paddingXXS,
        }}
      >
        Eigenes Zeichen zusammensetzen …
      </Button>
      {ort && ort.aktionen.length > 0 && (
        // Die übrigen Einträge des Kontextmenüs: der lange Druck öffnet mit Schreibrecht diese
        // Fläche statt des Menüs (LLH-2576), also stehen sie hier.
        <div
          role="group"
          aria-label="An dieser Stelle"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: abstand,
            borderTop: `1px solid ${rollen.linie}`,
            paddingTop: abstand,
          }}
        >
          {ort.aktionen.map((a) => (
            <Button
              key={a.key}
              disabled={gesperrt}
              onClick={() => closeThen(() => ort.onAktion(a.key))}
              style={{ ...werkzeugEintragStil(token), flex: '1 1 auto' }}
            >
              {a.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
