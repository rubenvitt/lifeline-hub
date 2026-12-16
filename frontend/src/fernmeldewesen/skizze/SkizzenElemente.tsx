/**
 * Die Elemente der taktischen Fernmeldeskizze als SVG (LFH-893 D12): Kasten der Führungsstelle
 * und der Abschnitte, Einheit als Zeichen ohne Kasten, externe Stelle, Komponente, Schiene,
 * Stichleitung, Verbindung, Bereich und Schriftfeld. Reine Darstellung auf den Plätzen des
 * Layouts (`fernmeldeskizzeLayout.ts`); Bedienung, Fokus und Ziehen trägt
 * `SkizzenFlaeche.tsx`.
 *
 * Farbe: Striche und Schrift in `currentColor`, Lücken und Meldungen zusätzlich als Wort mit
 * Marke (Dreieck mit „!“, Teil des Bildes, kein Icon des Iconsatzes), Hervorhebung über die
 * Strichstärke, „neu“ als Wort mit Rahmen (WCAG 1.4.1, Druck in Graustufen).
 *
 * Zurücktreten: jedes Bild nimmt seine Deckkraft selbst über `zurueckDeckkraft`, damit Lücken-
 * und Meldungszeile außerhalb davon stehen können (Prüfliste O1); die Gruppe des Elements in
 * `SkizzenFlaeche.tsx` trägt nur die Marke `data-zurueck`.
 */
import type { RenderTheme } from '@einsatzzeichen/core';
import type { CSSProperties, ReactNode } from 'react';
import { useRollen } from '../../components/instrument/index';
import EinsatzZeichen, { FunktionsZeichen } from '../../zeichen/EinsatzZeichen';
import type {
  AusstattungsZeichen,
  NetzBereich,
  NetzSchiene,
  NetzStelle,
  NetzVerbindung,
} from '../fernmeldeskizze';
import {
  AUSSTATTUNG_ABSTAND,
  AUSSTATTUNG_SCHRIFT,
  AUSSTATTUNG_ZEICHEN,
  AUSSTATTUNG_ZEILE,
  EINHEIT_BREITE,
  EINHEIT_LUECKEN_ZEILEN,
  KASTEN_POLSTER,
  KASTEN_SCHRIFT,
  KASTEN_ZEILE,
  NAME_SCHRIFT,
  LUECKE_ZEILE,
  NAME_ZEILE,
  RUFNAME_ZEILE,
  SPALTEN_ABSTAND,
  TZ_HOEHE,
  ausstattungsZeilen,
  komponentenBildHoehe,
  schienenLinieY,
  zusatzHoehe,
  type Platz,
} from '../fernmeldeskizzeLayout';
import { STELLENART_LABEL } from '../kommunikationsplan';
import {
  BereichsRahmen,
  KomponentenZeichen,
  Leitung,
  Leitungsbild,
  STRICH,
  STRICH_HERVORGEHOBEN,
  Sammelschiene,
  umbrich,
} from '../skizzenZeichen';
import type { Punkt } from './ansicht';
import { zeichenMitte } from './geometrie';
import type { SchriftfeldBlock } from './schriftfeld';

const SCHRIFT_TEXT: CSSProperties = { fontFamily: 'var(--lfh-schrift-text)' };
const SCHRIFT_MONO: CSSProperties = {
  fontFamily: 'var(--lfh-schrift-zahl)',
  fontVariantNumeric: 'tabular-nums',
};
const ZEICHEN_ABSTAND = 4;
const MARKE = 10;

/** Kantenlänge des taktischen Zeichens in px (ganzzahlig, die Bibliothek verlangt es). */
const TZ_PX = TZ_HOEHE;

/** Darstellungszustand eines Elements. */
export interface Zustand {
  hervorgehoben: boolean;
  /** Tritt zurück (Filter oder Hervorhebung eines anderen Elements). */
  zurueck: boolean;
}

/**
 * Deckkraft eines zurückgenommenen Elements: es tritt zurück, sein Text hält aber das Ziel der
 * Textstufen, hell 7,36 : 1 (Tag ≥ 7), dunkel 8,43 : 1 (Nacht ≥ 5); zurückgenommen ist nicht
 * gesperrt (Prüfliste Kriterium 5, `fernmeldewesen/AGENTS.md`, gerechnet in `zurueckKontrast.test.ts`; 0,6
 * hielt hell nur 4,83 : 1, 0,7 nur 6,84 : 1). Die Hervorhebung trägt die Strichstärke, nicht die
 * Deckkraft.
 */
export const ZURUECK_DECKKRAFT = 0.72;

/**
 * Deckkraft eines Teils an einem Element, `undefined` = voll. Lücken- und Meldungszeile (`marke`)
 * treten nie mit zurück: mit 0,6 hielten Wort und Marke in `achtungText` im hellen Modus nur
 * 3,20 : 1 (Prüfliste O1, gerechnet in `zurueckKontrast.test.ts`), und sie sind die kritische
 * Anzeige des Elements (Kriterium 9). Das übrige Bild (`bild`) tritt zurück.
 */
export function zurueckDeckkraft(zurueck: boolean, teil: 'bild' | 'marke'): number | undefined {
  return zurueck && teil === 'bild' ? ZURUECK_DECKKRAFT : undefined;
}

/** Warnmarke: Dreieck mit „!“ — Zeichen der Skizze, steht immer neben einem Wort. */
export function LueckenMarke({ x, y }: { x: number; y: number }) {
  const h = MARKE;
  return (
    <g aria-hidden="true" data-teil="lueckenmarke">
      <polygon
        points={`${x},${y + h / 2} ${x + h / 2},${y - h / 2} ${x + h},${y + h / 2}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinejoin="round"
      />
      <text
        x={x + h / 2}
        y={y + h / 2 - 1.5}
        fontSize={7}
        fontWeight={700}
        textAnchor="middle"
        fill="currentColor"
        style={SCHRIFT_TEXT}
      >
        !
      </text>
    </g>
  );
}

/** Zeile mit Marke und Wort, z. B. „keine Sprechgruppe“ (Lücke) oder eine Meldung. */
function MarkenZeile({
  x,
  y,
  text,
  teil,
  anker = 'start',
}: {
  x: number;
  y: number;
  /** Mehrere Zeilen stehen untereinander (`LUECKE_ZEILE`), die Marke vor der ersten. */
  text: string | readonly string[];
  /**
   * `meldung` blendet `skizzeDruck.css` im Druck aus (Prüfliste O4); `luecke-feld` ist eine Lücke,
   * die an ihrem Feld steht (Rufname der Einheit, LLH-2603).
   */
  teil: 'luecke' | 'luecke-feld' | 'meldung';
  anker?: 'start' | 'middle';
}) {
  const { rollen } = useRollen();
  const zeilen = typeof text === 'string' ? [text] : text;
  // Bei mittiger Ausrichtung steht die Marke links vor dem Wort.
  const breite = markenTextBreite(zeilen[0] ?? '');
  const mx = anker === 'middle' ? x - breite / 2 - MARKE - 2 : x;
  const tx = anker === 'middle' ? x + (MARKE + 2) / 2 : x + MARKE + 3;
  return (
    <g data-teil={teil} style={{ color: rollen.achtungText }}>
      <LueckenMarke x={mx} y={y} />
      <text
        x={tx}
        y={y}
        fontSize={NAME_SCHRIFT - 1}
        textAnchor={anker}
        dominantBaseline="central"
        fill="currentColor"
        style={SCHRIFT_TEXT}
      >
        {zeilen.length === 1
          ? zeilen[0]
          : zeilen.map((z, i) => (
              <tspan key={i} x={tx} dy={i === 0 ? 0 : LUECKE_ZEILE}>
                {z}
              </tspan>
            ))}
      </text>
    </g>
  );
}

/** Geschätzte Breite eines Worts der Markenzeile (Schrift `NAME_SCHRIFT - 1`). */
function markenTextBreite(text: string): number {
  return text.length * NAME_SCHRIFT * 0.55;
}

/**
 * Die Lückenzeile(n) eines Elements (LLH-2603). Kasten, externe Stelle und Schiene: eine Zeile,
 * die Lücken mit „·“ verbunden. Eine Einheit hat zwei Zeilen Platz (`EINHEIT_LUECKEN_ZEILEN`):
 * passt alles nicht in eine, steht jede Lücke in ihrer Zeile; „kein Rufname“ steht nicht hier,
 * sondern im Feld des Rufnamens ({@link rufnamenLuecke}).
 */
export function lueckenZeilen(s: NetzStelle): string[] {
  const texte = s.luecken.filter((l) => l !== rufnamenLuecke(s)).map((l) => l.text);
  if (texte.length === 0) return [];
  const eine = texte.join(' · ');
  if (s.art !== 'einheit') return [eine];
  return markenTextBreite(eine) + MARKE + 2 <= EINHEIT_BREITE + SPALTEN_ABSTAND - 4
    ? [eine]
    : texte.slice(0, EINHEIT_LUECKEN_ZEILEN);
}

/** Die Lücke „kein Rufname“ einer Einheit; sie steht im Feld des Rufnamens. */
export function rufnamenLuecke(s: NetzStelle) {
  return s.art === 'einheit' && !s.rufname
    ? s.luecken.find((l) => l.art === 'ohne-funkrufname')
    : undefined;
}

/** Mehrzeiliger, mittiger Text; bricht um, kürzt nie. */
function Zeilen({
  x,
  y,
  text,
  schrift,
  zeile,
  breite,
  fett,
}: {
  x: number;
  y: number;
  text: string;
  schrift: number;
  zeile: number;
  breite: number;
  fett?: boolean;
}) {
  return (
    <text
      x={x}
      y={y}
      fontSize={schrift}
      fontWeight={fett ? 600 : 400}
      textAnchor="middle"
      fill="currentColor"
      style={SCHRIFT_TEXT}
    >
      {umbrich(text, schrift, breite).map((z, i) => (
        <tspan key={i} x={x} dy={i === 0 ? schrift : zeile}>
          {z}
        </tspan>
      ))}
    </text>
  );
}

function zeilenHoehe(text: string, schrift: number, zeile: number, breite: number): number {
  return umbrich(text, schrift, breite).length * zeile;
}

/**
 * Das taktische Zeichen auf einem Platz (verschachteltes SVG der Bibliothek). Am Schirm im
 * Nachtbetrieb mit dem Render-Theme `dark` (LLH-1409): das Zeichen selbst hell hinterlegt, kein
 * Quadrat dahinter; Plätze, Treffläche und Abstände bleiben.
 */
function Taktisch({
  stelle,
  x,
  y,
  theme,
}: {
  stelle: NetzStelle;
  x: number;
  y: number;
  theme: RenderTheme | undefined;
}) {
  if (stelle.art === 'komponente') return null;
  const tz =
    stelle.art === 'extern'
      ? // Externe Stellen tragen das Grundzeichen der Befehlsstelle, ohne Fachaufgabe.
        { grundzeichen: 'befehlsstelle' as const }
      : stelle.tz;
  return (
    <g transform={`translate(${x - TZ_PX / 2} ${y})`} aria-hidden="true" data-teil="tz">
      <EinsatzZeichen tz={tz} size={TZ_PX} theme={theme} />
    </g>
  );
}

function AusstattungsZeichenBild({
  zeichen,
  theme,
}: {
  zeichen: AusstattungsZeichen;
  theme: RenderTheme | undefined;
}) {
  switch (zeichen.art) {
    case 'tz':
      return <EinsatzZeichen tz={zeichen.tz} size={AUSSTATTUNG_ZEICHEN} theme={theme} />;
    case 'rolle':
      return (
        <FunktionsZeichen
          funktion={{ rolle: zeichen.rolle }}
          size={AUSSTATTUNG_ZEICHEN}
          theme={theme}
        />
      );
    case 'kuerzel':
      return (
        <FunktionsZeichen
          funktion={{ kuerzel: zeichen.kuerzel }}
          size={AUSSTATTUNG_ZEICHEN}
          theme={theme}
        />
      );
  }
}

/**
 * Führungsmittel und Funktionen im Kasten (LFH-1029): je Platz Zeichen und Wort darunter, auf den
 * Plätzen aus `ausstattungsZeilen` (dieselbe Rechnung wie `stellenMasse`). `x` ist die linke
 * Innenkante, `y` die Oberkante der Ausstattung.
 */
function Ausstattung({
  stelle,
  x,
  y,
  innen,
  theme,
}: {
  stelle: NetzStelle;
  x: number;
  y: number;
  innen: number;
  theme: RenderTheme | undefined;
}) {
  if (stelle.art !== 'fuehrungsstelle' && stelle.art !== 'abschnitt') return null;
  const { plaetze } = ausstattungsZeilen(stelle.ausstattung, innen);
  if (plaetze.length === 0) return null;
  return (
    <g data-teil="ausstattung">
      {plaetze.map((p) => {
        const cx = x + p.x;
        const oben = y + p.y;
        const wortY = oben + AUSSTATTUNG_ZEICHEN + AUSSTATTUNG_ABSTAND / 2;
        return (
          <g
            key={p.ausstattung.schluessel}
            role="img"
            aria-label={p.ausstattung.titel}
            data-ausstattung={p.ausstattung.schluessel}
          >
            <title>{p.ausstattung.titel}</title>
            <g transform={`translate(${cx - AUSSTATTUNG_ZEICHEN / 2} ${oben})`} aria-hidden="true">
              <AusstattungsZeichenBild zeichen={p.ausstattung.zeichen} theme={theme} />
            </g>
            <text
              x={cx}
              y={wortY}
              fontSize={AUSSTATTUNG_SCHRIFT}
              textAnchor="middle"
              dominantBaseline="hanging"
              fill="currentColor"
              style={SCHRIFT_TEXT}
            >
              {p.worte.map((w, i) => (
                <tspan key={i} x={cx} dy={i === 0 ? 0 : AUSSTATTUNG_ZEILE}>
                  {w}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Text der Rufnamen-Zeile; nie geraten. */
export function rufnamenZeile(s: NetzStelle): string | null {
  if (s.art === 'komponente') return null;
  if (s.art === 'extern') return STELLENART_LABEL[s.stellenart];
  if (s.art === 'fuehrungsstelle' && !s.erfasst) return null;
  // Trägt die Einheit die Lücke „kein Rufname“ (LLH-2603), steht im Feld die Lücke
  // ({@link rufnamenLuecke}), nicht das neutrale Wort.
  if (rufnamenLuecke(s)) return null;
  return s.rufname ?? 'kein Rufname';
}

/** Die Bezeichnung, wie sie am Element steht (Führungsstelle ohne Gegenstelle mit Grund). */
export function anzeigeName(s: NetzStelle): string {
  return s.art === 'fuehrungsstelle' && s.hinweis
    ? `${s.bezeichnung}: ${s.hinweis}`
    : s.bezeichnung;
}

export function StelleBild({
  stelle,
  platz,
  zustand,
  meldung,
  zeichenTheme,
}: {
  stelle: NetzStelle;
  platz: Platz;
  zustand: Zustand;
  meldung?: string | null;
  /**
   * Render-Theme der Zeichen: nachts am Schirm das Theme `dark` (`zeichen/zeichenTheme.ts`,
   * LLH-1409), im Druck und in der Anlage keins.
   */
  zeichenTheme?: RenderTheme;
}) {
  const strich = zustand.hervorgehoben ? STRICH_HERVORGEHOBEN : STRICH;
  const deckkraft = zurueckDeckkraft(zustand.zurueck, 'bild');
  const cx = platz.x + platz.breite / 2;
  const luecke = lueckenZeilen(stelle);
  const feldLuecke = rufnamenLuecke(stelle);

  if (stelle.art === 'komponente') {
    const mitte = zeichenMitte(stelle, platz);
    return (
      <>
        <g data-teil="stelle" opacity={deckkraft}>
          <KomponentenZeichen
            art={stelle.komponentenart}
            x={mitte.x}
            y={mitte.y}
            bezeichnung={stelle.bezeichnung}
          />
        </g>
        {meldung ? (
          <MarkenZeile
            x={cx}
            y={platz.y + komponentenBildHoehe(stelle) + 8}
            text={meldung}
            teil="meldung"
            anker="middle"
          />
        ) : null}
      </>
    );
  }

  const kasten = stelle.art === 'fuehrungsstelle' || stelle.art === 'abschnitt';
  const name = anzeigeName(stelle);
  const ruf = rufnamenZeile(stelle);
  const innen = kasten ? platz.breite - 2 * KASTEN_POLSTER : platz.breite;
  const tzY = kasten ? platz.y + KASTEN_POLSTER : platz.y;
  const nameY = tzY + TZ_HOEHE + ZEICHEN_ABSTAND;
  const schrift = kasten ? KASTEN_SCHRIFT : NAME_SCHRIFT;
  const zeile = kasten ? KASTEN_ZEILE : NAME_ZEILE;
  // Die Bezeichnung der Führungsstelle (LFH-1181) steht unter der Überschrift „Einsatzleitung“.
  const zusatzY = nameY + zeilenHoehe(name, schrift, zeile, innen);
  const zusatz = stelle.art === 'fuehrungsstelle' ? stelle.zusatz : null;
  const rufY = zusatzY + zusatzHoehe(stelle, innen);
  // Ein langer Rufname bricht um wie die Bezeichnung (Messung 1.1); der Platz wächst in
  // `stellenMasse` um dieselben Zeilen mit.
  const rufZeilen = ruf ? umbrich(ruf, NAME_SCHRIFT, innen) : [];
  // Führungsmittel und Funktionen zwischen Rufname und Lückenzeile (LFH-1029).
  const ausstattungY = rufY + Math.max(1, rufZeilen.length) * RUFNAME_ZEILE;
  const lueckeY =
    ausstattungY +
    (stelle.art === 'fuehrungsstelle' || stelle.art === 'abschnitt'
      ? ausstattungsZeilen(stelle.ausstattung, innen).hoehe
      : 0);
  return (
    <>
      <g data-teil="stelle" opacity={deckkraft}>
        {kasten ? (
          <rect
            x={platz.x}
            y={platz.y}
            width={platz.breite}
            height={platz.hoehe}
            fill="none"
            style={{ fill: 'var(--lfh-skizze-grund, var(--lfh-flaeche))' }}
            stroke="currentColor"
            strokeWidth={strich}
            data-teil="kasten"
          />
        ) : zustand.hervorgehoben ? (
          // Ohne Kasten trägt ein Unterstrich unter dem Namen die Hervorhebung (Form, nicht Farbe).
          <line
            data-teil="unterstrich"
            x1={platz.x + 8}
            x2={platz.x + platz.breite - 8}
            y1={rufY - 1}
            y2={rufY - 1}
            stroke="currentColor"
            strokeWidth={STRICH_HERVORGEHOBEN}
          />
        ) : null}
        <Taktisch stelle={stelle} x={cx} y={tzY} theme={zeichenTheme} />
        <Zeilen
          x={cx}
          y={nameY}
          text={name}
          schrift={schrift}
          zeile={zeile}
          breite={innen}
          fett={kasten}
        />
        {zusatz ? (
          <Zeilen
            x={cx}
            y={zusatzY}
            text={zusatz}
            schrift={NAME_SCHRIFT}
            zeile={NAME_ZEILE}
            breite={innen}
            fett={false}
          />
        ) : null}
        {ruf ? (
          <text
            x={cx}
            y={rufY + RUFNAME_ZEILE / 2}
            fontSize={NAME_SCHRIFT}
            textAnchor="middle"
            dominantBaseline="central"
            // Auch „kein Rufname“ in Textfarbe: zurückgenommen (Deckkraft 0,6) hielte `gedaempft`
            // nur 3,35 : 1 (Prüfliste Kriterium 5). Das Wort und die Textschrift statt der
            // Festbreitenschrift eines Rufnamens tragen die Unterscheidung.
            fill="currentColor"
            style={stelle.art === 'extern' || !stelle.rufname ? SCHRIFT_TEXT : SCHRIFT_MONO}
          >
            {rufZeilen.length === 1
              ? ruf
              : rufZeilen.map((z, i) => (
                  <tspan key={i} x={cx} dy={i === 0 ? 0 : RUFNAME_ZEILE}>
                    {z}
                  </tspan>
                ))}
          </text>
        ) : null}
        {kasten ? (
          <Ausstattung
            stelle={stelle}
            x={platz.x + KASTEN_POLSTER}
            y={ausstattungY}
            innen={innen}
            theme={zeichenTheme}
          />
        ) : null}
      </g>
      {feldLuecke ? (
        <MarkenZeile
          x={cx}
          y={rufY + RUFNAME_ZEILE / 2}
          text={feldLuecke.text}
          teil="luecke-feld"
          anker="middle"
        />
      ) : null}
      {luecke.length > 0 ? (
        <MarkenZeile x={cx} y={lueckeY + 8} text={luecke} teil="luecke" anker="middle" />
      ) : null}
      {meldung ? (
        <MarkenZeile
          x={cx}
          y={platz.y + platz.hoehe + 10}
          text={meldung}
          teil="meldung"
          anker="middle"
        />
      ) : null}
    </>
  );
}

export function SchieneBild({
  schiene,
  platz,
  zustand,
  meldung,
}: {
  schiene: NetzSchiene;
  platz: Platz;
  zustand: Zustand;
  meldung?: string | null;
}) {
  const y = schienenLinieY(platz);
  const luecke = schiene.luecken.map((l) => l.text).join(' · ');
  return (
    <g data-teil="schiene-bild">
      <g opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}>
        <Sammelschiene
          x={platz.x}
          y={y}
          breite={platz.breite}
          betriebsart={schiene.betriebsart}
          bezeichnung={schiene.bezeichnung}
          netz={schiene.netz}
          sicherheit={schiene.sicherheit}
          hinweis={schiene.hinweis}
          zeichenX={platz.zeichenX ?? undefined}
          hervorgehoben={zustand.hervorgehoben}
        />
      </g>
      {luecke ? <MarkenZeile x={platz.x} y={y + 30} text={luecke} teil="luecke" /> : null}
      {meldung ? <MarkenZeile x={platz.x} y={y - 20} text={meldung} teil="meldung" /> : null}
    </g>
  );
}

/** Stichleitung als rechtwinkliger Linienzug; geplant gestrichelt mit dem Wort (D7). */
export function StichBild({
  punkte,
  geplant,
  zustand,
}: {
  punkte: Punkt[];
  geplant: boolean;
  zustand: Zustand;
}) {
  return (
    <g data-teil="stich" opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}>
      <Leitungsbild
        punkte={punkte}
        medium="leitung"
        status={geplant ? 'geplant' : 'bestehend'}
        strich={zustand.hervorgehoben ? STRICH_HERVORGEHOBEN : STRICH}
        linienTeil="stich-linie"
      />
    </g>
  );
}

export function VerbindungBild({
  verbindung,
  von,
  nach,
  zustand,
  bezug,
}: {
  verbindung: NetzVerbindung;
  von: Punkt;
  nach: Punkt;
  zustand: Zustand;
  bezug: string;
}) {
  return (
    <g opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}>
      <Leitung
        von={von}
        nach={nach}
        medium={verbindung.medium}
        status={verbindung.status}
        art={verbindung.art}
        bezug={bezug}
        hervorgehoben={zustand.hervorgehoben}
      />
    </g>
  );
}

export function BereichBild({ bereich, zustand }: { bereich: NetzBereich; zustand: Zustand }) {
  return (
    <g opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}>
      <BereichsRahmen
        x={bereich.x}
        y={bereich.y}
        breite={bereich.breite}
        hoehe={bereich.hoehe}
        bezeichnung={bereich.bezeichnung}
        hervorgehoben={zustand.hervorgehoben}
      />
    </g>
  );
}

/** Schriftfeld unten rechts im Bild (D13). */
export function SchriftfeldBild({
  x,
  y,
  block,
  zustand,
}: {
  x: number;
  y: number;
  block: SchriftfeldBlock;
  zustand: Zustand;
}) {
  return (
    <g
      data-teil="schriftfeld"
      transform={`translate(${x} ${y})`}
      opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}
    >
      <rect
        width={block.breite}
        height={block.hoehe}
        fill="none"
        style={{ fill: 'var(--lfh-skizze-grund, var(--lfh-flaeche))' }}
        stroke="currentColor"
        strokeWidth={zustand.hervorgehoben ? STRICH_HERVORGEHOBEN : STRICH}
      />
      {block.linien.map((ly) => (
        <line
          key={ly}
          x1={0}
          x2={block.breite}
          y1={ly}
          y2={ly}
          stroke="currentColor"
          strokeWidth={1}
        />
      ))}
      {block.zeilen.map((z, i) => (
        <text
          key={i}
          x={z.x}
          y={z.y}
          fontSize={z.schrift}
          fontWeight={z.fett ? 600 : 400}
          fill="currentColor"
          style={SCHRIFT_TEXT}
        >
          {z.text}
        </text>
      ))}
    </g>
  );
}

/** „neu“ als Wort mit Rahmen über der rechten oberen Ecke (Spec „Neue Einheit unter dem Zeiger“). */
export function NeuMarke({ platz, zustand }: { platz: Platz; zustand: Zustand }) {
  const breite = 28;
  const x = platz.x + platz.breite - breite;
  const y = platz.y - 14;
  return (
    <g data-teil="neu" aria-hidden="true" opacity={zurueckDeckkraft(zustand.zurueck, 'bild')}>
      <rect
        x={x}
        y={y}
        width={breite}
        height={12}
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
      />
      <text
        x={x + breite / 2}
        y={y + 6}
        fontSize={9}
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
        style={SCHRIFT_TEXT}
      >
        neu
      </text>
    </g>
  );
}

/** Rahmen um das gewählte bzw. fokussierte Element. Fokus in `bedien` (Fokusring), Wahl als Form. */
export function Rahmen({
  r,
  art,
  skala,
}: {
  r: { x: number; y: number; breite: number; hoehe: number };
  art: 'wahl' | 'fokus';
  skala: number;
}): ReactNode {
  const { rollen } = useRollen();
  // Pixelmaße unabhängig vom Zoom: 2 px Strich, Abstand 4 bzw. 7 px.
  const abstand = (art === 'wahl' ? 4 : 7) / skala;
  return (
    <rect
      data-teil={art === 'wahl' ? 'wahlrahmen' : 'fokusrahmen'}
      x={r.x - abstand}
      y={r.y - abstand}
      width={r.breite + 2 * abstand}
      height={r.hoehe + 2 * abstand}
      fill="none"
      stroke={art === 'fokus' ? rollen.bedien : 'currentColor'}
      strokeWidth={2 / skala}
      strokeDasharray={art === 'wahl' ? `${6 / skala} ${3 / skala}` : undefined}
      pointerEvents="none"
    />
  );
}
