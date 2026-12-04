import type { ReactNode } from 'react';
import { Button } from 'antd';
import { POSITION_KUERZEL, POSITION_LABELS } from '../api/personal';
import { kraefteText } from '../anzeige/staerke';
import { KennungsLink } from '../components/kennungsLink';
import { Augenbraue, Kennung, schriftStil, useRollen } from '../components/instrument';
import { einheitDetailPfad, fahrzeugePfad, materialPfad, personalPfad } from '../routing/deeplinks';
import EinheitZeichen, { FahrzeugZeichen } from './EinheitZeichen';
import { fremdText } from './kraeftebaumKern';
import NichtUebernommenMarke from './NichtUebernommenMarke';
import type { PersonAnzeige, RasterZeile } from './meldebildRaster';

/**
 * Die Zeilenbausteine der ersten Spalte des Kräftebaums (LLH-1025, Spec `kraeftebaum`): Einheit,
 * Fahrzeug, Person und Gruppe unterscheiden sich durch ZEICHEN, EINZUG und SCHRIFT, nicht nur
 * durch Farbe oder ein Kürzel — auch im Graustufendruck:
 *
 * | Art         | Zeichen                         | Schrift                 |
 * |-------------|---------------------------------|-------------------------|
 * | Einheit     | taktisches Zeichen 26 px        | Name 500                |
 * | Fahrzeug    | Fahrzeugzeichen 22 px           | Funkrufname Mono        |
 * | Person      | Positionsmarke F/UF/M (+ „EF“)  | Name normal             |
 * | Gruppe      | —                               | Augenbraue (Versalien)  |
 * | Material    | Wort „Material“                 | Bezeichnung normal      |
 *
 * Den Einzug zeichnet die `Datensicht` (eine Einzugsrechnung, LFH-977). `data-art` trägt die
 * Zeilenart für Druck-CSS und Prüfungen.
 *
 * EINSTIEGE STATT PFLEGEMASKE: Einheitenname, Funkrufname, Personenname und Postenname springen
 * über `KennungsLink` in ihr Modul (Einheit-Ansicht, Fahrzeug-, Personal-, Materialzeile
 * hervorgehoben). Mit `abschnitt` führt auch der Abschnitt im Nebentext der Einheit auf seine
 * Ansicht (LLH-2275, „Eine Verknüpfung steht an beiden Enden“).
 * Fehlt das Recht auf das Zielmodul, steht der Name als Text (`gesperrt`, aus `useSprungSperre`).
 * Ein Sprung ist keine Handlung (LFH-616); der Anker bedient den Klick allein (Riegel der
 * `Datensicht`). Abnehmer neben dem Meldebild: die Einheiten-Gliederung (LLH-1029).
 *
 * Mit `onName` ist der Name stattdessen ein Knopf in Link-Optik (LLH-2249): die Einheitenliste der
 * Kräfteübersicht öffnet damit den Seitenblick, wie ihr Zeilenklick. Ohne ihn hätte die Zeile per
 * Tastatur kein Ziel auf der Seite; nach Einheiten führt dort „In Einheiten öffnen“ im Seitenblick.
 * Der Knopf steht auch ohne Recht auf das Zielmodul und bei „Ohne Einheit“.
 */

/** Ein umrandetes Kurzwort (Positionsmarke, „EF“): Zeichen der Personenzeile, nie nur Farbe. */
export function Marke({ text, titel }: { text: string; titel: string }) {
  const { rollen } = useRollen();
  return (
    <span
      data-lfh="kraeftebaum-marke"
      title={titel}
      style={{
        ...schriftStil('meta'),
        display: 'inline-flex',
        justifyContent: 'center',
        minWidth: 24,
        paddingInline: 2,
        border: `1px solid ${rollen.linieStark}`,
        color: rollen.text2,
        flexShrink: 0,
        lineHeight: '16px',
      }}
    >
      {text}
    </span>
  );
}

/**
 * Positionsmarke F/UF/M der Person, ohne Position „–“ (sie zählt in der Stärke als Mannschaft,
 * die Marke erfindet aber keine Position). Der Einheitsführer trägt zusätzlich „EF“.
 */
export function PositionsMarken({ person }: { person: PersonAnzeige }) {
  const pos = person.position;
  return (
    <>
      <Marke
        text={pos ? POSITION_KUERZEL[pos] : '–'}
        titel={pos ? POSITION_LABELS[pos] : 'ohne Stärkeposition'}
      />
      {person.isFuehrer && <Marke text="EF" titel="Einheitsführer" />}
    </>
  );
}

/** Die Zeile einer Gruppe: „Material · 3 Posten · 1 Ausfall“, „Ohne Fahrzeug · 2 Kräfte“. */
export function gruppenText(z: Pick<RasterZeile, 'art' | 'gruppe'>): string[] {
  const g = z.gruppe ?? { anzahl: 0, ausfall: 0 };
  if (z.art === 'material-gruppe') {
    return [`${g.anzahl} Posten`, ...(g.ausfall > 0 ? [`${g.ausfall} Ausfall`] : [])];
  }
  return [kraefteText(g.anzahl)];
}

/** Welche Module als Sprungziel gesperrt sind (`useSprungSperre`). */
export type SprungGesperrt = (
  modul: 'einheiten' | 'fahrzeuge' | 'personal' | 'material' | 'einsatzabschnitte',
) => boolean;

/**
 * Was die Zelle zeichnet: eine Meldebild-Zeile oder eine reine Einheitzeile (Einheiten-Gliederung,
 * LLH-1029), die nur trägt, was die Einheitzelle liest.
 */
export type KraeftebaumZelleZeile =
  | RasterZeile
  | ({ art: 'einheit' } & Pick<
      RasterZeile,
      'einheitId' | 'bezeichnung' | 'zusatz' | 'tz' | 'isNichtUebernommen'
    > &
      Partial<Pick<RasterZeile, 'abgestelltAus'>>);

interface KraeftebaumZelleProps {
  zeile: KraeftebaumZelleZeile;
  einsatzId: number;
  gesperrt: SprungGesperrt;
  /** Der Name öffnet etwas auf der Seite statt in ein Modul zu springen (LLH-2249). */
  onName?: () => void;
  /**
   * Nur Einheiten: der Abschnitt als letzter Teil des Nebentexts, als Link auf ihn oder als Text
   * (LLH-2275). Der Nebentext bleibt sonst reiner Text aus `zusatz`.
   */
  abschnitt?: ReactNode;
}

export default function KraeftebaumZelle({
  zeile: z,
  einsatzId,
  gesperrt,
  onName,
  abschnitt,
}: KraeftebaumZelleProps) {
  const { token, rollen } = useRollen();
  // Umbrechend: die Einheitenspalte hat keine feste Breite, und ein nicht umbrechender Nebentext
  // höbe die Mindestbreite der ganzen Tabelle — im Druck auf A4 ragte sie aus dem Blatt
  // (`e2e/meldebild-druck.spec.ts`).
  const nebentext = (
    teile: readonly (string | null | undefined)[],
    /** Ein Teil mit eigenem Ziel (Abschnitt als Link), hinter dem Text. */
    nachsatz?: ReactNode,
  ) => {
    const text = teile.filter(Boolean).join(' · ');
    if (!text && !nachsatz) return null;
    return (
      <span
        data-lfh="kraeftebaum-nebentext"
        style={{ display: 'block', ...schriftStil('textKlein'), color: rollen.gedaempft }}
      >
        {text}
        {text && nachsatz ? ' · ' : null}
        {nachsatz}
      </span>
    );
  };
  /** Der Name als Knopf (`onName`), als Sprung oder — ohne Recht oder ohne Ziel — als Text. */
  const name = (inhalt: ReactNode, ziel: string | null) =>
    onName ? (
      <Button
        type="link"
        data-lfh="kraeftebaum-name"
        onClick={onName}
        // Wie der Name in der Abschnittssicht: Link-Optik im Fluss, umbrechend, ohne Knopfhöhe.
        style={{
          padding: 0,
          height: 'auto',
          whiteSpace: 'normal',
          textAlign: 'start',
          font: 'inherit',
        }}
      >
        {inhalt}
      </Button>
    ) : ziel ? (
      <KennungsLink to={ziel}>{inhalt}</KennungsLink>
    ) : (
      inhalt
    );
  const huelle = (zeichen: ReactNode, text: ReactNode) => (
    <span
      data-lfh="kraeftebaum-zelle"
      data-art={z.art}
      style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXS }}
    >
      {zeichen}
      <span style={{ minWidth: 0 }}>{text}</span>
    </span>
  );

  switch (z.art) {
    case 'einheit': {
      const ziel =
        z.einheitId != null && !gesperrt('einheiten')
          ? einheitDetailPfad(einsatzId, z.einheitId)
          : null;
      return huelle(
        <EinheitZeichen tz={z.tz} />,
        <>
          <span style={{ fontWeight: 500 }}>{name(z.bezeichnung, ziel)}</span>
          {z.isNichtUebernommen && (
            <>
              {' '}
              <NichtUebernommenMarke />
            </>
          )}
          {nebentext([z.zusatz, z.abgestelltAus ? `aus ${z.abgestelltAus}` : null], abschnitt)}
        </>,
      );
    }
    case 'fahrzeug': {
      const ziel =
        z.mittelId != null && !gesperrt('fahrzeuge')
          ? fahrzeugePfad(einsatzId, { fahrzeug: z.mittelId })
          : null;
      return huelle(
        z.fahrzeugTz ? <FahrzeugZeichen tz={z.fahrzeugTz} /> : null,
        <>
          <Kennung stufe="monoKlein">{name(z.bezeichnung, ziel)}</Kennung>
          {nebentext([z.zusatz, z.besatzung ? fremdText(z.besatzung) : null])}
        </>,
      );
    }
    case 'person': {
      const ziel =
        z.mittelId != null && !gesperrt('personal')
          ? personalPfad(einsatzId, { personal: z.mittelId })
          : null;
      return huelle(
        z.person ? <PositionsMarken person={z.person} /> : null,
        <>
          {name(z.bezeichnung, ziel)}
          {nebentext([z.zusatz, z.person?.faehrtAuf ? `fährt auf ${z.person.faehrtAuf}` : null])}
        </>,
      );
    }
    case 'ohne-fahrzeug':
    case 'material-gruppe': {
      const [anzahl, ausfall] = gruppenText(z);
      return huelle(
        null,
        <span
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            gap: token.marginXS,
          }}
        >
          <Augenbraue>{z.bezeichnung}</Augenbraue>
          {/* Zahl samt Zählwort: ein gemischter Knoten, also Textschrift (`meta`, LLH-2046). */}
          <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>· {anzahl}</span>
          {ausfall && (
            <span
              data-lfh="kraeftebaum-ausfall"
              style={{ ...schriftStil('meta'), color: rollen.alarmText }}
            >
              · {ausfall}
            </span>
          )}
        </span>,
      );
    }
    case 'material': {
      // Der Posten springt wie die Person in seine Zeile (Materialzeile hervorgehoben, LLH-2275).
      const ziel =
        z.mittelId != null && !gesperrt('material')
          ? materialPfad(einsatzId, { material: z.mittelId })
          : null;
      return huelle(
        // Das Wort schrumpft nicht: im Druck ließ die Zellregel `overflow-wrap: anywhere` das
        // frühere Kürzel „Mtl.“ sonst brechen (LFH-1007). Ausgeschrieben seit LLH-2279.
        <span style={{ ...schriftStil('meta'), color: rollen.schwach, flexShrink: 0 }}>
          Material
        </span>,
        <>{name(z.bezeichnung, ziel)}</>,
      );
    }
  }
}
