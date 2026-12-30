import { Typography, theme } from 'antd';
import { useMemo, type ReactNode } from 'react';
import type { Evakuierungsbezirk, Raeumungszustand } from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import Datensicht, {
  spaltenFuer,
  type Kartenplan,
  type PrimaerAktion,
  type WeitereAktionen,
} from '../components/Datensicht';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../components/listenGedaechtnis';
import { KennungsLink } from '../components/kennungsLink';
import type { MenueEintrag } from '../components/MenueAusloeser';
import { Balken, MetaZeile, useRollen } from '../components/instrument';
import { useDruckModus } from '../components/druck/useDruckModus';
import { useViewport } from '../components/useViewport';
import { useHandyRahmen, useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { aktionsSpalte } from '../components/aktionsSpalte';
import { leseTextSchrift } from '../components/textBreite';
import { useDichte } from '../theme/ThemeModeProvider';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { evakuierungsbezirkPfad } from '../routing/deeplinks';
import { raeumungszustand } from '../theme/statusFarben';
import { evakuiertText, personenZahl, RAEUMUNG_FOLGE } from './betreuungText';
import type { FilterImKopf } from './useFilterImKopf';
import MeldeVerlauf from './MeldeVerlauf';
import { gebietZeichnenText } from './gebietZeichnen';
import { Status } from '../components/instrument/Status';

/**
 * Die Bezirkstabelle der Evakuierungsseite (LLH-1034, ersetzt die Bezirkskarten der früheren
 * Betreuungsseite).
 *
 * Tabelle in JEDER Breite: verglichen wird über Bezirke hinweg („wo läuft die Räumung, wo fehlt
 * ein Stand?"). Fixierte Kennung ist die Bezeichnung, nie die DB-`id`. Rangfolge nach der
 * Zielfrage: Räumung und Evakuiert direkt hinter der Kennung; Stand, Sammelstelle, Fläche und
 * Abschnitt weichen in schmalen Breiten (`abBreite`, zurückholbar über den Spaltenschalter).
 * Ausnahme ist das Handy im neuen Rahmen (nj8658vv): Dort steht je Bezirk eine Karte, der Vergleich
 * läuft über Sortieren und Filtern hinter „Filter“. Gedruckt wird auch vom Handy die Tabelle.
 *
 * „Evakuiert" führt mit der Zahl („N · von M geplant", „≈" bei geschätzt, „keine Meldung" statt
 * 0); der Balken darunter ist der zweite Kanal und trägt denselben Wortlaut als Namen.
 *
 * Zeilenaktionen: „Stand melden" direkt — unter `md` in der fixierten Kennung unter dem Namen,
 * sonst läge der Knopf bei 390 px hinter dem Querscrollen (wie „Belegung melden" der Stellen) —,
 * alles Weitere im Menü. „Auf Karte zeigen" steht im Menü, sobald der Bezirk eine Fläche hat,
 * auch ohne Schreibrecht (ein Sprung ist Lesen).
 *
 * „Verlauf" als Aufklappbereich je Zeile, auch ohne Schreibrecht; lädt erst beim Aufklappen. Er
 * bleibt neben der Detailseite stehen (LLH-1076, design.md D8): nach „Stand melden" in der Liste
 * gleicht man mehrere Bezirke ab und nimmt eine Fehlmeldung zurück, ohne die Liste zu verlassen.
 *
 * Die Bezeichnung ist der Kennungs-Link auf die Detailseite des Bezirks (LLH-1076); einen
 * Zeilenklick gibt es nicht, weil die Zeile Knöpfe, Menü und Aufklapper trägt, deren Klicks sonst
 * mitnavigierten (der Riegel von `onZeileKlick` kennt nur Anker). Der Link steht im `render` der Spalte und nicht als
 * `titel.ziel` der Datensicht: unter `md` reitet „Stand melden" in derselben Zelle mit, und ein
 * Knopf in einem Anker wäre ungültig. Den Plangröße-Dialog gibt es nicht mehr: die Plangröße
 * schreibt die Detailseite.
 *
 * Der Zeilenschlüssel trägt ein Präfix (`bezirk-5`).
 *
 * Sortieren und Filtern (LLH-1096, Muster der Schadenliste): Räumung, Stand („gemeldet“ / „keine
 * Meldung“) und Abschnitt filtern im Spaltenkopf, jede Spalte mit vergleichbarem Wert sortiert;
 * die Sammelstelle ist Freitext und bleibt ohne. Sortierung und Filter stehen in der Adresse.
 * Stand und Abschnitt weichen in schmalen Breiten wie bisher; ihr Filter wirkt dann nicht (Spec,
 * „was man nicht sieht, wirkt nicht“), ein Auswahlfeld kommt nicht dazu (Tabelle in jeder Breite).
 */

export type BezirkAktion = 'karte' | 'zeichnen' | 'raeumung' | 'stornieren';

const MENUE: readonly MenueEintrag<BezirkAktion>[] = [
  { key: 'raeumung', label: 'Räumung setzen' },
  { key: 'stornieren', label: 'Stornieren', gefahr: true },
];

/**
 * Menü einer Zeile: „Auf Karte zeigen" zuerst, sobald der Bezirk eine Fläche oder eine verortete
 * Sammelstelle auf der Karte hat (LLH-1393: ohne Fläche fliegt die Karte die Sammelstelle an) — auch OHNE
 * Schreibrecht. Mit Schreibrecht danach „Gebiet zeichnen“ bzw. „Weitere Teilfläche zeichnen“
 * (LLH-1069). Ist die Lagekarte gesperrt, stehen beide gesperrt mit Grund da (LFH-888).
 */
export function bezirkMenue(
  b: Pick<
    Evakuierungsbezirk,
    'flaechen' | 'sammelstelle_lat' | 'sammelstelle_lon' | 'raeumung' | 'storniert_at'
  >,
  darfSchreiben: boolean,
  karteGesperrt: boolean,
): readonly MenueEintrag<BezirkAktion>[] {
  const eintrag = (key: BezirkAktion, label: string): MenueEintrag<BezirkAktion> =>
    karteGesperrt
      ? { key, label: `${label} (${KEINE_BERECHTIGUNG})`, gesperrt: true }
      : { key, label };
  // Die Sammelstelle nur, wenn die Karte sie zeigt (gleiche Regel wie `buildSammelstelleMarker`).
  const sammelstelleAufKarte =
    b.sammelstelle_lat != null &&
    b.sammelstelle_lon != null &&
    !b.storniert_at &&
    b.raeumung !== 'aufgehoben';
  const aufKarte = b.flaechen > 0 || sammelstelleAufKarte;
  const karte = aufKarte ? [eintrag('karte', 'Auf Karte zeigen')] : [];
  if (!darfSchreiben) return karte;
  return [...karte, eintrag('zeichnen', gebietZeichnenText(b.flaechen)), ...MENUE];
}

/** Werte des Standfilters: ob für den Bezirk eine Meldung vorliegt („keine Meldung“ statt 0). */
const STAND_WERTE = [
  { text: 'Gemeldet', value: 'gemeldet' },
  { text: 'Keine Meldung', value: 'keine' },
];
const RAEUMUNG_WERTE = RAEUMUNG_FOLGE.map((r: Raeumungszustand) => ({
  text: raeumungszustand[r].label,
  value: r as string,
}));

/**
 * Was das Listengedächtnis beim Aufbau prüft (LLH-1096, Herleitung in `pages/FahrzeugePage.tsx`):
 * feste Achsen mit ihren Werten; der Abschnitt nimmt seine Werte aus den Bezirken (`ausDaten`).
 * Muss zu `bezirkSpalten` passen.
 */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'bezeichnung', sortWert: true },
  { key: 'raeumung', sortWert: true, filter: { werte: RAEUMUNG_WERTE } },
  { key: 'evakuiert', sortWert: true },
  { key: 'stand', sortWert: true, filter: { werte: STAND_WERTE } },
  { key: 'flaeche', sortWert: true },
];
// Alle Spaltenschlüssel, auch die ohne Sortierung und Filter: Die Datensicht typisiert das Gedächtnis
// über die Schlüssel ihrer Spalten.
type GedaechtnisKey =
  | 'bezeichnung'
  | 'raeumung'
  | 'evakuiert'
  | 'stand'
  | 'sammelstelle'
  | 'flaeche'
  | 'abschnitt'
  | 'aktionen'
  | 'angaben';
const GEDAECHTNIS_AUS_DATEN: readonly GedaechtnisKey[] = ['abschnitt'];

/** Breite, in der ein langer Bezirksname unter `md` umbricht (wie bei den Stellen). */
const KENNUNG_MAX_PX = 150;

const flaechenText = (zahl: number) =>
  zahl === 0 ? 'keine Fläche' : zahl === 1 ? '1 Fläche' : `${personenZahl(zahl)} Flächen`;

const leer = <Typography.Text type="secondary">—</Typography.Text>;

/** „Stand melden“ als Primäraktion der Zeile: EINE Quelle für Spalte und Kontextmenü (LLH-1598). */
function standMelden(
  /** Am Spiegel ein Antrag, auch ohne Schreibrecht (LLH-1492). */
  darfMelden: boolean,
  onStandMelden: (b: Evakuierungsbezirk) => void,
): PrimaerAktion<Evakuierungsbezirk> {
  return {
    etikett: 'Stand melden',
    zugaenglicherName: (b) => `Stand melden für Bezirk ${b.bezeichnung}`,
    sichtbar: () => darfMelden,
    onKlick: onStandMelden,
  };
}

/** Das ⋮ der Zeile, für Spalte und Kontextmenü (LLH-1598, design.md D5). */
function bezirkWeitere(
  darfSchreiben: boolean,
  karteGesperrt: boolean,
  onAktion: (aktion: BezirkAktion, b: Evakuierungsbezirk) => void,
): WeitereAktionen<Evakuierungsbezirk> {
  return {
    eintraege: (b) => bezirkMenue(b, darfSchreiben, karteGesperrt),
    zugaenglicherName: (b) => `Aktionen zu Bezirk ${b.bezeichnung}`,
    onWahl: (key, b) => onAktion(key as BezirkAktion, b),
  };
}

const bezirkSpalten = (
  einsatzId: number,
  /** Unter `md`: die Kennung bleibt schmal, Aktionen ziehen in sie (`Datensicht`, LLH-1789). */
  schmal: boolean,
  kennungAbstand: number,
  /** Die Aktionsspalte aus `aktionsSpalte()` (LLH-1789); die Karte hat keine. */
  aktionen: ReturnType<typeof aktionsSpalte<Evakuierungsbezirk>> | null,
  balkenFarbe: string,
  /** Die Abschnitte der Bezirke, für den Filter; leer heißt kein Filter. */
  abschnittWerte: readonly { text: string; value: string }[],
  /** Karte statt Tabelle: Alle Spalten bleiben, damit jede sortiert und filtert. */
  isKarte: boolean,
  isRuhig: boolean,
) => {
  /** An der Karte weicht keine Spalte; die Werte der hinteren stehen im Feld „Angaben“. */
  const weichtUnter = (breite: 'md' | 'lg' | 'xl') => (isKarte ? undefined : breite);
  return spaltenFuer<Evakuierungsbezirk>()([
    {
      key: 'bezeichnung',
      title: 'Bezirk',
      immerSichtbar: true,
      sortWert: (b) => b.bezeichnung,
      suchText: (b) => b.bezeichnung,
      render: (_, b) => (
        <KennungsLink
          to={evakuierungsbezirkPfad(einsatzId, b.id)}
          style={{ fontWeight: 600, ...(schmal && !isKarte ? { maxWidth: KENNUNG_MAX_PX } : {}) }}
        >
          {b.bezeichnung}
        </KennungsLink>
      ),
    },
    {
      key: 'raeumung',
      title: 'Räumung',
      sortWert: (b) => RAEUMUNG_FOLGE.indexOf(b.raeumung),
      filter: { werte: RAEUMUNG_WERTE, trifft: (b, w) => b.raeumung === w },
      render: (_, b) => <Status darstellung={raeumungszustand[b.raeumung]} />,
    },
    {
      key: 'evakuiert',
      title: 'Evakuiert',
      // An der Karte ein Satz: Textschrift mit festen Ziffern statt Mono (ADR-0094).
      zahl: !isKarte,
      sortWert: (b) => b.stand?.evakuiert,
      render: (_, b) => {
        const text = evakuiertText(b, isRuhig);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: kennungAbstand / 2 }}>
            <span style={isKarte ? { fontVariantNumeric: 'tabular-nums' } : undefined}>{text}</span>
            {b.stand && (
              <Balken
                wert={b.stand.evakuiert}
                max={b.plan_personen}
                farbe={balkenFarbe}
                beschriftung={`Bezirk ${b.bezeichnung}: ${text}`}
                style={{ minWidth: 96 }}
              />
            )}
          </div>
        );
      },
    },
    {
      key: 'stand',
      title: 'Stand',
      zahl: true,
      abBreite: weichtUnter('md'),
      sortWert: (b) => b.stand?.zeitpunkt_at,
      filter: { werte: STAND_WERTE, trifft: (b, w) => (b.stand ? 'gemeldet' : 'keine') === w },
      // `ZeitAnzeige` liest den Wire-String als UTC — nie `dayjs(s)`.
      render: (_, b) => (b.stand ? <ZeitAnzeige wert={b.stand.zeitpunkt_at} rolle="kurz" /> : leer),
    },
    {
      key: 'sammelstelle',
      title: 'Sammelstelle',
      abBreite: weichtUnter('lg'),
      // Weder Sortierung noch Filter (LLH-1096): Freitext, kein Vergleichswert.
      suchText: (b) => b.sammelstelle,
      render: (_, b) => b.sammelstelle ?? leer,
    },
    {
      key: 'flaeche',
      title: 'Fläche',
      abBreite: weichtUnter('lg'),
      sortWert: (b) => b.flaechen,
      // Zeichen und Wort: ohne Fläche „—“ mit „keine“, damit Farbe oder Zeichen nie allein tragen.
      render: (_, b) =>
        b.flaechen > 0 ? (
          <span>
            <span aria-hidden="true">▰ </span>
            {flaechenText(b.flaechen)}
          </span>
        ) : (
          <Typography.Text type="secondary">
            <span aria-hidden="true">— </span>keine
          </Typography.Text>
        ),
    },
    {
      key: 'abschnitt',
      title: 'Abschnitt',
      abBreite: weichtUnter('xl'),
      sortWert: (b) => b.abschnitt_name,
      filter:
        abschnittWerte.length > 0
          ? { werte: abschnittWerte, trifft: (b, w) => b.abschnitt_name === w }
          : undefined,
      suchText: (b) => b.abschnitt_name,
      render: (_, b) => b.abschnitt_name ?? leer,
    },
    ...(aktionen ? [aktionen] : []),
    ...(isKarte
      ? [
          {
            key: 'angaben' as const,
            title: 'Angaben',
            render: (_: unknown, b: Evakuierungsbezirk) => (
              <MetaZeile>
                <MetaZeile.Teil>
                  {b.sammelstelle && `Sammelstelle ${b.sammelstelle}`}
                </MetaZeile.Teil>
                <MetaZeile.Teil>{flaechenText(b.flaechen)}</MetaZeile.Teil>
                <MetaZeile.Teil>{b.abschnitt_name}</MetaZeile.Teil>
              </MetaZeile>
            ),
          },
        ]
      : []),
  ]);
};

type BezirkSpalte = ReturnType<typeof bezirkSpalten>[number]['key'];

export default function BezirkTabelle({
  einsatzId,
  bezirke,
  ladend,
  darfSchreiben,
  darfMelden = darfSchreiben,
  onStandMelden,
  onAktion,
  anfang,
  filter,
}: {
  einsatzId: number;
  bezirke: readonly Evakuierungsbezirk[];
  ladend: boolean;
  darfSchreiben: boolean;
  /** „Stand melden“ (LLH-1492: am Spiegel ein Antrag); Vorgabe `darfSchreiben`. */
  darfMelden?: boolean;
  onStandMelden: (b: Evakuierungsbezirk) => void;
  onAktion: (aktion: BezirkAktion, b: Evakuierungsbezirk) => void;
  /** Startfläche der leeren Gesamtmenge (`Datensicht`, Prop `anfang`, LLH-2640). */
  anfang?: ReactNode;
  /** Die Taste „Filter“ im Seitenkopf am Handy (`useFilterImKopf`). */
  filter?: FilterImKopf;
}) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const { istSchmal } = useViewport();
  const druckt = useDruckModus();
  const isKarte = useHandyRahmen() !== null && !druckt;
  const isRuhig = useRuhigeGestalt();
  const { dichte } = useDichte();
  const schrift = useMemo(leseTextSchrift, []);
  const karteGesperrt = useSprungSperre(einsatzId)('lagekarte');
  const gedaechtnis = useListenGedaechtnis<GedaechtnisKey>('evakuierung', GEDAECHTNIS_SPALTEN, {
    vorgabe: null,
    einsatzId,
    ausDaten: GEDAECHTNIS_AUS_DATEN,
  });
  // Die Namen als ein Schlüssel: neue Spalten nur, wenn sich die Menge der Abschnitte ändert.
  const abschnittNamen = [
    ...new Set(bezirke.map((b) => b.abschnitt_name).filter((n): n is string => !!n)),
  ]
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    .join('\n');
  const abschnittWerte = useMemo(
    () => (abschnittNamen ? abschnittNamen.split('\n').map((n) => ({ text: n, value: n })) : []),
    [abschnittNamen],
  );
  const aktion = useMemo(() => standMelden(darfMelden, onStandMelden), [darfMelden, onStandMelden]);
  const weitere = useMemo(
    () => bezirkWeitere(darfSchreiben, karteGesperrt, onAktion),
    [darfSchreiben, karteGesperrt, onAktion],
  );
  /*
   * Der Kartenplan zeichnet nur am Handy im neuen Rahmen, bei `form="tabelle"` nie. Primäraktion und ⋮ stehen trotzdem darin: aus ihnen baut die `Datensicht` das Kontextmenü der
   * Zeile (LLH-1598), und die Spalte „Aktionen“ liest dieselben Daten.
   */
  const karte = useMemo<Kartenplan<Evakuierungsbezirk, BezirkSpalte>>(
    () => ({
      art: 'plan',
      titel: { spalte: 'bezeichnung' },
      status: (b) => raeumungszustand[b.raeumung],
      sekundaer: ['evakuiert', 'stand', isKarte ? 'angaben' : 'abschnitt'],
      gestapelt: true,
      ...(isKarte ? { niedrig: { ohneEtikett: ['angaben' as const] } } : {}),
      aktion,
      weitere,
    }),
    [aktion, weitere, isKarte],
  );
  const spalten = useMemo(
    () =>
      bezirkSpalten(
        einsatzId,
        istSchmal,
        token.marginXS,
        isKarte ? null : aktionsSpalte<Evakuierungsbezirk>({ aktion, weitere, dichte, schrift }),
        rollen.gedaempft,
        abschnittWerte,
        isKarte,
        isRuhig,
      ),
    [
      einsatzId,
      aktion,
      weitere,
      istSchmal,
      token.marginXS,
      dichte,
      schrift,
      rollen.gedaempft,
      abschnittWerte,
      isKarte,
      isRuhig,
    ],
  );
  const aufklappen = useMemo(
    () => ({
      etikett: 'Verlauf',
      zugaenglicherName: (b: Evakuierungsbezirk) => `Verlauf zu Bezirk ${b.bezeichnung}`,
      inhalt: (b: Evakuierungsbezirk) => (
        <MeldeVerlauf
          einsatzId={einsatzId}
          art="bezirk"
          objektId={b.id}
          darfZuruecknehmen={darfSchreiben}
        />
      ),
    }),
    [einsatzId, darfSchreiben],
  );

  const sicht = (
    <Datensicht
      bezeichnung="Evakuierungsbezirke"
      form={isKarte ? 'karte' : 'tabelle'}
      spalten={spalten}
      daten={bezirke}
      zeilenSchluessel={(b) => `bezirk-${b.id}`}
      ladend={ladend}
      // Der Anlegen-Knopf steht im Seitenkopf (die EINE Primäraktion).
      leerText="Keine Evakuierungsbezirke"
      anfang={anfang}
      mehrzahl="Bezirken"
      gedaechtnis={gedaechtnis}
      karte={karte}
      aufklappen={aufklappen}
      {...filter?.sicht}
    />
  );
  return filter ? <div id={filter.flaecheId}>{sicht}</div> : sicht;
}
