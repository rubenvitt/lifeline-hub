/**
 * Vorhersage als Tabelle aus Blöcken zu drei Stunden (LLH-2421, W1). Regeln:
 * `frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“.
 *
 * Die Einheit steht im Spaltenkopf, in der Zelle nur die Zahl. Der Tag steht als Zwischenzeile
 * über seinen Blöcken, als Kopf ihrer Zeilengruppe (`scope="rowgroup"`, je Tag ein `<tbody>`):
 * ein Vorleser nennt ihn zu den Zeilen darunter, nicht zu denen des nächsten Tags.
 *
 * Die Balken hinter Regen und Böen sind Zellschmuck auf FESTER Skala, kein Diagramm im Sinn von
 * ADR-0139: voll bei {@link REGEN_VOLL_MM} bzw. {@link BOEEN_VOLL_KMH}, damit ein Balken an
 * jedem Tag dasselbe bedeutet. Sie bewerten nichts (Textfarbe) und sind `aria-hidden`; die Zahl
 * steht daneben. Bewertet wird nur über die Marken ({@link VorhersageBlock.marken}), jede mit
 * Wort.
 *
 * Drei Fassungen derselben Tabelle. Breit: sieben Spalten, die Marken in der Spalte
 * „Warnkriterium“. Misst der Rahmen weniger als {@link BREIT_AB} (Tablet hochkant), entfällt die
 * Spalte und die Marken eines Blocks stehen in einer eigenen Zeile darunter. Unter `md` (Handy)
 * dazu sechs schmale Spalten mit kurzen Köpfen.
 */
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { useId, useRef, type CSSProperties } from 'react';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { datum, stunde } from '../anzeige/zeitDarstellung';
import {
  Augenbraue,
  NUR_VORLESER,
  Status,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { useFeldBreite } from '../components/instrument/diagramm/useFeldBreite';
import type { VorhersageBlock, VorhersageSumme } from './vorhersageBloecke';
import { himmelsrichtung } from './wetterStand';
import { zahlText } from './wetterText';

/** Voller Name der Spalte, deren sichtbarer Kopf „Wahrsch.“ bzw. nur „%“ lautet. */
const WAHRSCHEINLICHKEIT = 'Regenwahrscheinlichkeit in %';

/** Regen in drei Stunden, bei dem der Balken voll ist. */
export const REGEN_VOLL_MM = 40;
/** Böe, bei der der Balken voll ist (Orkanböen nach DWD). */
export const BOEEN_VOLL_KMH = 120;

const ABGRENZUNG =
  'Marke: ein Stundenwert der Vorhersage erreicht ein Warnkriterium des Deutschen Wetterdienstes. Das ist keine amtliche Warnung.';
const FEHLT = '—';
const STUNDE_MS = 60 * 60_000;
/** Breite der Zahl vor dem Balken: „120“ und „99,9“ stehen rechtsbündig untereinander. */
const ZAHL_BREITE = '4ch';
/**
 * Breite der Spalte „Warnkriterium“: das längste Wort („Extrem heftiger Starkregen“, 194 px)
 * samt Polster. Ohne feste Breite teilte sie sich den Rest mit Regen und Böen und lief bei
 * 1024 px über.
 */
const MARKEN_SPALTE = 226;
/**
 * Rahmenbreite, ab der die Spalte „Warnkriterium“ Platz hat: die vier festen Spalten (380), die
 * Markenspalte und je 97 px für Regen und Böen mit ihrem Balken.
 */
export const BREIT_AB = 800;
/** Ohne Markenspalte; darunter stauchten sich die Balken, der Rahmen rollt dann selbst. */
const MINDESTBREITE_OHNE_MARKEN = 560;
/** Solange nichts gemessen ist (erster Durchgang, jsdom), gilt der Rahmen als breit. */
const ERSATZ_BREITE = 1000;

interface Props {
  bloecke: readonly VorhersageBlock[];
  summe: VorhersageSumme;
  jetzt: number;
  konv: AnzeigeKonventionen;
  /** Unter `md`: sechs schmale Spalten mit kurzen Köpfen, Marken in einer Folgezeile. */
  schmal: boolean;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** „19–22“; über Mitternacht „22–01“. Rein. */
export function blockZeit(
  block: Pick<VorhersageBlock, 'beginn' | 'ende'>,
  konv: AnzeigeKonventionen,
): string {
  return `${stunde(iso(block.beginn), konv)}–${stunde(iso(block.ende), konv)}`;
}

interface Tagesgruppe {
  /** „Heute“, „Morgen“ oder nichts (nur das Datum). */
  wort: string | null;
  tag: string;
  bloecke: VorhersageBlock[];
}

/**
 * Blöcke nach dem Kalendertag ihres Beginns in der Zone der Anzeige. „Morgen“ ist der nächste
 * Tag, an dem das Datum wechselt, nicht `jetzt + 24 h`: am Tag der Zeitumstellung hat der Tag
 * 23 oder 25 Stunden. Rein.
 */
export function tagesgruppen(
  bloecke: readonly VorhersageBlock[],
  jetzt: number,
  konv: AnzeigeKonventionen,
): Tagesgruppe[] {
  const heute = datum(iso(jetzt), konv);
  let morgen: string | null = null;
  for (let i = 1; i <= 26 && morgen == null; i += 1) {
    const d = datum(iso(jetzt + i * STUNDE_MS), konv);
    if (d !== heute) morgen = d;
  }
  const gruppen: Tagesgruppe[] = [];
  for (const block of bloecke) {
    const tag = datum(iso(block.beginn), konv);
    const letzte = gruppen[gruppen.length - 1];
    if (letzte?.tag === tag) letzte.bloecke.push(block);
    else {
      const wort = tag === heute ? 'Heute' : tag === morgen ? 'Morgen' : null;
      gruppen.push({ wort, tag, bloecke: [block] });
    }
  }
  return gruppen;
}

/** „SW 18“; ohne Richtung nur die Zahl (ein Strich davor läse sich wie ein Minus). */
function windText(block: VorhersageBlock): string {
  const richtung = himmelsrichtung(block.windrichtungGrad);
  if (block.windKmh == null) return richtung ? `${richtung} ${FEHLT}` : FEHLT;
  const kmh = zahlText(block.windKmh, 0);
  return richtung ? `${richtung} ${kmh}` : kmh;
}

export default function VorhersageTabelle({ bloecke, summe, jetzt, konv, schmal }: Props) {
  const isRuhig = useRuhigeGestalt();
  const { token, rollen } = useRollen();
  /** Vorsatz der Zeilenkopf-Kennungen: zwei Tabellen auf einer Seite teilen keine. */
  const kennung = useId();
  const rahmen = useRef<HTMLDivElement>(null);
  const rahmenBreite = useFeldBreite(rahmen, ERSATZ_BREITE);
  /** Keine Spalte „Warnkriterium“: die Marken stehen in einer Zeile unter ihrem Block. */
  const markenDarunter = schmal || rahmenBreite < BREIT_AB;
  const spalten = markenDarunter ? 6 : 7;
  const polster = schmal ? token.paddingXXS : token.paddingSM;
  const zahl = schmal ? monoStil('monoKlein') : monoStil('mono');
  const zelle: CSSProperties = {
    paddingBlock: token.paddingXS,
    paddingInline: polster,
    borderBlockEnd: `1px solid ${rollen.flaeche3}`,
    textAlign: 'right',
    verticalAlign: 'middle',
    whiteSpace: 'nowrap',
    color: rollen.text,
    ...zahl,
  };
  const links: CSSProperties = { ...zelle, textAlign: 'left' };
  /** Marken tragen Wörter: Textschrift, die Zahlenschrift bleibt Zahl und Zeit (ADR-0094). */
  const markenZelle: CSSProperties = {
    ...links,
    ...schriftStil('textKlein'),
    whiteSpace: 'normal',
  };
  const kopfZelle: CSSProperties = {
    paddingBlock: token.paddingXS,
    paddingInline: polster,
    borderBlockEnd: `1px solid ${rollen.linieStark}`,
    textAlign: 'right',
    verticalAlign: 'bottom',
    fontWeight: 'inherit',
  };

  /**
   * Spaltenkopf: Name als Augenbraue, die Einheit klein und gemischt darunter. `vorlesen` ist der
   * volle Name, wo der sichtbare Kopf nur eine Einheit oder eine Abkürzung trägt („%“,
   * „Wahrsch.“): ein Vorleser nennt ihn zu jeder Zelle der Spalte.
   */
  const kopf = (name: string, einheit: string | null, stil?: CSSProperties, vorlesen?: string) => (
    <th scope="col" aria-label={vorlesen} style={{ ...kopfZelle, ...stil }}>
      <Augenbraue style={{ color: rollen.gedaempft }}>{name}</Augenbraue>
      {einheit && (
        <>
          {' '}
          <span style={{ display: 'block', ...schriftStil('meta'), color: rollen.gedaempft }}>
            {einheit}
          </span>
        </>
      )}
    </th>
  );

  /** Zahl mit Balken: breit dahinter, schmal als Strich darunter. Ohne Wert kein Balken. */
  const mitBalken = (wert: number | null, text: string, voll: number) => {
    const spur = wert != null && (
      <span
        aria-hidden="true"
        style={{
          display: 'block',
          flex: '1 1 auto',
          maxWidth: schmal ? undefined : 150,
          height: schmal ? 3 : 6,
          background: rollen.flaeche3,
        }}
      >
        <span
          data-lfh="wetter-balken"
          style={{
            display: 'block',
            height: '100%',
            width: `${Math.round(Math.min(1, Math.max(0, wert / voll)) * 100)}%`,
            background: rollen.text2,
          }}
        />
      </span>
    );
    if (schmal) {
      return (
        <span style={{ display: 'grid', gap: 2 }}>
          <span>{text}</span>
          {spur}
        </span>
      );
    }
    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
        <span style={{ minWidth: ZAHL_BREITE, textAlign: 'right' }}>{text}</span>
        {spur}
      </span>
    );
  };

  const marken = (block: VorhersageBlock) =>
    block.marken.map((m) => <Status key={m.label} darstellung={m} groesse="klein" umbrechen />);
  const markenReihe: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: token.marginXXS,
  };

  const blockZeilen = (block: VorhersageBlock) => {
    const mitFolgezeile = markenDarunter && block.marken.length > 0;
    const ohneLinie: CSSProperties = mitFolgezeile ? { borderBlockEnd: 0 } : {};
    const kopfId = `${kennung}-${block.beginn}`;
    return [
      <tr key={block.beginn} data-lfh="wetter-block">
        <th id={kopfId} scope="row" style={{ ...links, ...ohneLinie, fontWeight: 500 }}>
          {blockZeit(block, konv)}
        </th>
        <td style={{ ...zelle, ...ohneLinie }}>{zahlText(block.temperaturC, 1)}</td>
        <td style={{ ...(schmal ? zelle : links), ...ohneLinie }}>
          {mitBalken(block.regenMm, zahlText(block.regenMm, 1), REGEN_VOLL_MM)}
        </td>
        <td style={{ ...zelle, ...ohneLinie }}>{zahlText(block.wahrscheinlichkeit, 0)}</td>
        {/* „SW 18“ trägt ein Wort: Textschrift mit gleich breiten Ziffern (ADR-0094). */}
        <td
          style={{
            ...links,
            ...ohneLinie,
            ...schriftStil('textKlein'),
            fontVariantNumeric: 'tabular-nums',
            color: rollen.text2,
          }}
        >
          {windText(block)}
        </td>
        <td style={{ ...(schmal ? zelle : links), ...ohneLinie }}>
          {mitBalken(block.boeenKmh, zahlText(block.boeenKmh, 0), BOEEN_VOLL_KMH)}
        </td>
        {!markenDarunter && (
          <td style={markenZelle}>
            {block.marken.length > 0 && <span style={markenReihe}>{marken(block)}</span>}
          </td>
        )}
      </tr>,
      mitFolgezeile && (
        <tr key={`${block.beginn}-marken`} data-lfh="wetter-block-marken">
          {/* Die Folgezeile hat keinen eigenen Zeilenkopf: `headers` bindet sie an den ihres
              Blocks, das Wort davor nennt die Spalte, die hier fehlt. */}
          <td colSpan={spalten} headers={kopfId} style={{ ...markenZelle, paddingBlockStart: 0 }}>
            <span style={NUR_VORLESER}>Warnkriterium: </span>
            <span style={markenReihe}>{marken(block)}</span>
          </td>
        </tr>
      ),
    ];
  };

  const fussZelle: CSSProperties = {
    ...zelle,
    borderBlockEnd: 0,
    borderBlockStart: `1px solid ${rollen.linieStark}`,
    color: rollen.text2,
  };
  const boe = summe.staerksteBoe;

  return (
    <div data-lfh="wetter-vorhersage">
      <div ref={rahmen} data-lfh="wetter-vorhersage-rahmen" style={{ overflowX: 'auto' }}>
        <table
          aria-label="Vorhersage je drei Stunden"
          style={{
            width: '100%',
            minWidth: schmal ? undefined : markenDarunter ? MINDESTBREITE_OHNE_MARKEN : BREIT_AB,
            borderCollapse: 'collapse',
            tableLayout: schmal ? 'auto' : 'fixed',
          }}
        >
          <thead>
            {schmal ? (
              <tr>
                {kopf('Zeit', null, { textAlign: 'left' })}
                {kopf('°C', null, undefined, 'Temperatur in °C')}
                {kopf('mm', null, undefined, 'Regen in mm in 3 h')}
                {kopf('%', null, undefined, WAHRSCHEINLICHKEIT)}
                {kopf('Wind', null, { textAlign: 'left' }, 'Wind: Richtung und km/h')}
                {kopf('Böen', null, undefined, 'Stärkste Böe in km/h')}
              </tr>
            ) : (
              <tr>
                {kopf('Zeit', null, { textAlign: 'left', width: 84 })}
                {kopf('Temperatur', '°C', { width: 104 })}
                {kopf('Regen', 'mm in 3 h', { textAlign: 'left' })}
                {kopf('Wahrsch.', '%', { width: 88 }, WAHRSCHEINLICHKEIT)}
                {kopf('Wind', isRuhig ? 'aus, km/h' : 'aus · km/h', {
                  textAlign: 'left',
                  width: 104,
                })}
                {kopf('Böen', 'km/h, stärkste', { textAlign: 'left' })}
                {!markenDarunter &&
                  kopf('Warnkriterium', null, { textAlign: 'left', width: MARKEN_SPALTE })}
              </tr>
            )}
          </thead>
          {tagesgruppen(bloecke, jetzt, konv).map((gruppe) => (
            <tbody key={gruppe.tag}>
              <tr data-lfh="wetter-tag">
                <th
                  scope="rowgroup"
                  colSpan={spalten}
                  style={{
                    paddingBlock: token.paddingXXS,
                    paddingInline: polster,
                    background: rollen.flaeche2,
                    textAlign: 'left',
                    fontWeight: 'inherit',
                  }}
                >
                  {gruppe.wort && (
                    <>
                      <Augenbraue style={{ color: rollen.gedaempft }}>
                        {gruppe.wort}
                      </Augenbraue>{' '}
                    </>
                  )}
                  <span style={{ ...monoStil('monoKlein'), color: rollen.text2 }}>
                    {gruppe.tag}
                  </span>
                </th>
              </tr>
              {gruppe.bloecke.map(blockZeilen)}
            </tbody>
          ))}
          <tfoot>
            <tr data-lfh="wetter-summe">
              <th scope="row" style={{ ...fussZelle, textAlign: 'left', fontWeight: 400 }}>
                {summe.stunden} h
              </th>
              <td style={fussZelle} />
              <td style={{ ...fussZelle, textAlign: schmal ? 'right' : 'left' }}>
                {schmal ? (
                  zahlText(summe.regenMm, 1)
                ) : (
                  <span
                    style={{ display: 'inline-block', minWidth: ZAHL_BREITE, textAlign: 'right' }}
                  >
                    {zahlText(summe.regenMm, 1)}
                  </span>
                )}
              </td>
              <td style={fussZelle} />
              <td style={fussZelle} />
              <td style={{ ...fussZelle, textAlign: schmal ? 'right' : 'left' }}>
                {boe ? (
                  <>
                    <span
                      style={
                        schmal
                          ? undefined
                          : { display: 'inline-block', minWidth: ZAHL_BREITE, textAlign: 'right' }
                      }
                    >
                      {zahlText(boe.kmh, 0)}
                    </span>
                    {isRuhig ? ' um ' : ' · '}
                    {blockZeit(boe.block, konv)}
                  </>
                ) : (
                  <span
                    style={
                      schmal
                        ? undefined
                        : { display: 'inline-block', minWidth: ZAHL_BREITE, textAlign: 'right' }
                    }
                  >
                    {FEHLT}
                  </span>
                )}
              </td>
              {!markenDarunter && <td style={fussZelle} />}
            </tr>
          </tfoot>
        </table>
      </div>
      <div style={{ paddingBlock: token.paddingXS, paddingInline: token.padding }}>
        <Textstufe stufe="textKlein" ton="gedaempft">
          {ABGRENZUNG}
        </Textstufe>
      </div>
    </div>
  );
}
