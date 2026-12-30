import { IconChevronRechts, IconPfeileAuswaerts } from '../icons';
import { Button, ConfigProvider, Space, Typography, theme } from 'antd';
import {
  Children,
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { useTastaturEbene } from '../command-palette/CommandPaletteProvider';
import { dichten, flaeche, schrift, schriftskala, type Farbrollen } from '../theme/tokens';
// Seiten unter diesem Primitiv benutzen die `.lfh-*`-Klassen aus `sprache.css`. Alle Selektoren
// dort sind klassengebunden, sie färben nichts ein, was sie nicht anfassen.
import '../theme/sprache.css';
import './EinsatzSeite.css';
import Datenstand from './Datenstand';
import FensterRahmen from './FensterRahmen';
import { StandVeraltetBalken } from './SeitenZustand';
import { EigenerHinweisProvider, useKopfStandHinweis } from './standHinweis';
import { MenueAusloeser } from './MenueAusloeser';
import HauptPlatz from './HauptPlatz';
import { useViewport } from './useViewport';
import { SEITENKOPF_KLEBT, useSeitenkopfKleben } from './seitenkopfKleben';
import { useOhneMittelpunkt, useTrenner } from './instrument/kette';
import { useRollen } from './instrument/rollenwerte';
import {
  useArbeitsmodus,
  useRahmenEinsatz,
  useImEinsatzRahmen,
} from '../einsatz/EinsatzRahmenKontext';
import { einsatzStatus } from '../theme/statusFarben';
import type { EinsatzAnzeige } from '../api/types';
import { NUR_VORLESER, Status } from './instrument/Status';
import Knopfreihe from './instrument/Knopfreihe';

/** Höhe der Seitenkopfleiste (Neuentwurf: 44 px). Layoutmaß und Boden — in
 *  `komfortabel`/`handschuh` wächst sie mit der Staffel (48/72, {@link titelblockStil}), eine
 *  höhere Aktion (Segmentleiste) lässt sie nach unten weiter wachsen. */
const SEITENKOPF_HOEHE = 44;

/** Haarlinie unter der Seitenkopfleiste; sie zählt zur Höhe (`boxSizing: 'border-box'`). */
const SEITENKOPF_LINIE = 1;

/**
 * Stil der Seitenkopfleiste — rein und exportiert.
 *
 * `vollbreit`: die Leiste zieht über die Seitenrinne bis an die Ränder des Inhaltsbereichs
 * (negativer Rand um `--lfh-seiten-polsterung`, Innenrand wieder dieselbe Rinne), wie die
 * ETB-Erfassungsleiste. Nur `EinsatzSeite` setzt das, weil sie direkt im `<Content>` sitzt;
 * `AdminPage` steht neben der Verwaltungs-Seitenleiste und bleibt in ihrer Spalte.
 */
export function seitenkopfStil(
  token: { margin: number; marginLG: number; paddingXS: number },
  farben: Pick<Farbrollen, 'linie'>,
  vollbreit: boolean,
): CSSProperties {
  return {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: token.margin,
    rowGap: token.paddingXS,
    minHeight: SEITENKOPF_HOEHE,
    paddingBlock: token.paddingXS,
    borderBottom: `${SEITENKOPF_LINIE}px solid ${farben.linie}`,
    marginBottom: token.marginLG,
    boxSizing: 'border-box',
    ...(vollbreit
      ? {
          marginInline: 'calc(-1 * var(--lfh-seiten-polsterung))',
          marginTop: 'calc(-1 * var(--lfh-seiten-polsterung))',
          paddingInline: 'var(--lfh-seiten-polsterung)',
        }
      : {}),
  };
}

/**
 * Titelblock im Seitenkopf — rein und exportiert (LLH-1278). Der Block hängt OBEN in der Leiste
 * und ist mindestens eine Zeile der Stufe hoch: der Boden der Leiste ohne Polster und Haarlinie
 * (44 − 2 · 3 − 1 = 37 px in `kompakt`) bzw. der `controlHeight` der Stufe (30 / 48 / 72), was
 * größer ist. Darin steht der Titel mittig.
 *
 * Vorher mittete die Leiste beide Seiten gegeneinander. Eine Segmentleiste im Aktionen-Slot ist
 * um zwei Zielabstände und ihren Rahmen höher als ein Knopf (Material, Fahrzeuge); die Leiste
 * wuchs, und der Titel rutschte gegenüber Personal um die halbe Differenz nach unten. Jetzt
 * wächst die Leiste nach unten, der Titel bleibt stehen, auf jeder Seite und in jeder Rolle
 * (ohne Aktionen hält derselbe Boden ihn auf der Höhe der Seiten mit Knöpfen).
 */
export function titelblockStil(token: {
  controlHeight: number;
  paddingXS: number;
  marginXS: number;
}): CSSProperties {
  const zeile = Math.max(
    token.controlHeight,
    SEITENKOPF_HOEHE - 2 * token.paddingXS - SEITENKOPF_LINIE,
  );
  return {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    // Wie die Zeilen stehen, sagt `EinsatzSeite.css`: unter `md` mittig beisammen (Ortspfad, Titel,
    // Meta), ab `md` oben gestapelt, die Titelzeile so hoch wie `--lfh-titelzeile` (LLH-1786).
    alignSelf: 'flex-start',
    minHeight: zeile,
    columnGap: token.marginXS * 3,
    rowGap: 2,
    // Keine Mindestbreite im Stil: ein Inline-`minWidth` überstimmte die Regel ab `md` in
    // `EinsatzSeite.css` (20rem), und der Titel brach bei vielen Aktionen Buchstabe für Buchstabe.
    ['--lfh-titelzeile' as string]: `${zeile}px`,
  };
}

/** Titel im Seitenkopf: 16/600 (`schriftskala.seitentitel`, LLH-2044). SEMANTISCH ist er das `h1` der
 *  Seite, optisch bleibt er klein — die Ebene folgt der Gliederung, der Satz dem Entwurf. */
export function seitentitelStil(farben: Pick<Farbrollen, 'text'>): CSSProperties {
  return {
    margin: 0,
    fontFamily: schrift[schriftskala.seitentitel.familie],
    fontSize: schriftskala.seitentitel.groesse,
    fontWeight: schriftskala.seitentitel.gewicht,
    // Ganze Pixel (16 × 1,375): mit 1,4 stand die Zeile bei 22,4 px, und alles darunter auf
    // Bruchteilen; eine klebende Leiste sprang beim Wechsel zwischen Fluss und Kleben (LLH-2044).
    lineHeight: '22px',
    color: farben.text,
  };
}

const isMetaTeile = (meta: ReactNode | readonly string[]): meta is readonly string[] =>
  Array.isArray(meta) && meta.every((teil) => typeof teil === 'string');

/** Meta neben dem Titel (`schriftskala.meta`: Textschrift, gleich breite Ziffern, LLH-2046). */
export function seitenMetaStil(farben: Pick<Farbrollen, 'gedaempft'>): CSSProperties {
  return {
    fontFamily: schrift[schriftskala.meta.familie],
    fontSize: schriftskala.meta.groesse,
    fontVariantNumeric: 'tabular-nums',
    color: farben.gedaempft,
    whiteSpace: 'nowrap',
  };
}

/**
 * Boden der Pfad-Links — rein und exportiert (Muster `bedienzielStil`): der aufgelöste
 * `controlHeight` der Stufe als Variable am Wrapper, gelesen von `EinsatzSeite.css`. Die Brotkrume
 * hat keine Dichte-Ausnahme (LFH-909, `frontend/AGENTS.md`, Handgebautes Bedienziel): antd setzt
 * den Link auf die Zeilenhöhe der 12-px-Schrift (20 px), die Trefffläche wächst über einen
 * durchsichtigen Rand, nicht über die Schrift.
 *
 * Dazu die Mindestbreite eines Knopfs der Stufe (`controlHeightSM`, wie `antdKnopf`, LLH-1798): ein
 * kurzes Wort wie „ETB“ war sonst 32 px breit, auch in `handschuh`.
 */
export function ortspfadStil(token: {
  controlHeight: number;
  controlHeightSM: number;
}): CSSProperties {
  return {
    '--lfh-ortspfad-ziel': `${token.controlHeight}px`,
    '--lfh-ortspfad-breite': `${token.controlHeightSM}px`,
  } as CSSProperties;
}

/**
 * Der Ortspfad im Seitenkopf: 12 px, `schwach`, Chevron als Trenner, letzter Teil `text2`. Jeder
 * Link hält die Dichte-Staffel ({@link ortspfadStil}).
 *
 * Über einen verschachtelten `ConfigProvider`, nicht über Props: der Breadcrumb ist ein
 * `ReactNode` der Seite, Trenner und Farben lassen sich nur so einheitlich setzen. Der letzte
 * Eintrag nennt die Seite selbst und wird ausgeblendet (`EinsatzSeite.css`), sonst stünde
 * „Schäden › Schäden" da.
 */
export function Ortspfad({
  children,
  farben,
  className,
}: {
  children: ReactNode;
  farben: Farbrollen;
  /** Zusatzklasse, etwa `lfh-ortspfad--ab-md` (`EinsatzSeite.css`). */
  className?: string;
}) {
  // Der Token der umgebenden Stufe, nicht der des verschachtelten Providers unten (der setzt nur
  // Schrift und Farben).
  const { token } = theme.useToken();
  const wurzel = useRef<HTMLDivElement>(null);
  // Der volle Wortlaut jedes Eintrags im `title` (LFH-954, design.md D2): unter `md` kürzt der
  // Einsatzname mit Auslassung. Hier zentral statt in den `items` der Seiten; antd setzt am `li`
  // kein eigenes `title`. Ohne Abhängigkeiten, weil ein `ReactNode` keinen stabilen Vergleich hat.
  useLayoutEffect(() => {
    wurzel.current
      ?.querySelectorAll<HTMLElement>('li:not(.ant-breadcrumb-separator)')
      .forEach((li) => {
        const text = li.textContent?.trim() ?? '';
        if (li.title !== text) li.title = text;
      });
  });
  return (
    <ConfigProvider
      breadcrumb={{
        separator: (
          <span aria-hidden="true" style={{ display: 'inline-flex', verticalAlign: 'middle' }}>
            <IconChevronRechts size={13} />
          </span>
        ),
      }}
      theme={{
        token: { fontSize: schriftskala.textKlein.groesse },
        components: {
          Breadcrumb: {
            itemColor: farben.schwach,
            linkColor: farben.schwach,
            separatorColor: farben.schwach,
            lastItemColor: farben.text2,
          },
        },
      }}
    >
      <div
        ref={wurzel}
        className={className ? `lfh-seitenkopf__pfad ${className}` : 'lfh-seitenkopf__pfad'}
        style={ortspfadStil(token)}
      >
        {children}
      </div>
    </ConfigProvider>
  );
}

/**
 * „Einsatzstatus <Etikett>“ neben dem Titel, nur wenn der Einsatz nicht aktiv ist (LFH-954,
 * design.md D3; `frontend/AGENTS.md`, Seitenkopf). Nie im h1: unbeschriftet las man „Tiere Aktiv“
 * als Filter. Neben dem Titel statt im `hinweis`, wo oft schon „Nur Ansicht · Einsatz
 * abgeschlossen“ steht. Exportiert für die Lagekarte, die ihren Kopf selbst baut.
 */
export function EinsatzstatusMarke({ einsatz }: { einsatz: EinsatzAnzeige | undefined }) {
  // Rollen aus dem antd-Theme (wie jeder Baustein): in der App derselbe Modus wie
  // `useThemeMode`, in den Vorschauen des Design Systems das Thema der Karte.
  const { token, rollen: farben } = useRollen();
  if (!einsatz || einsatz.status === 'aktiv') return null;
  return (
    <span
      data-testid="einsatzstatus"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.marginSM,
        fontSize: schriftskala.textKlein.groesse,
        color: farben.gedaempft,
        whiteSpace: 'nowrap',
      }}
    >
      Einsatzstatus
      <Status darstellung={einsatzStatus[einsatz.status]} />
    </span>
  );
}

/**
 * Ein Nebenweg des Seitenkopfs (LFH-963, design.md D1): was ÖFFNET, aber nicht erfasst —
 * Drucken, CSV-Export, Listenzugriffe. Strukturiert statt als `ReactNode`, weil dieselbe Stelle
 * ab `md` einen Knopf und unter `md` einen Menüeintrag braucht.
 */
export interface Nebenweg {
  key: string;
  /** Nur Text: er steht als Knopf UND als Menüeintrag da. */
  label: string;
  onWahl: () => void;
  /**
   * Das Ziel als Adresse, wenn der Nebenweg eine Seite öffnet (Druckansicht): ab `md` ein Link mit
   * Knopfgestalt, Strg/⌘+Klick öffnet einen Tab; ein einfacher Klick ruft `onWahl`.
   */
  ziel?: string;
  /** Läuft gerade (CSV-Abruf); zeigt sich am Knopf bzw. am Auslöser. */
  laeuft?: boolean;
  /**
   * Gerade nicht möglich (Zielmodul gesperrt, Organisation nicht geladen): gesperrter Knopf bzw.
   * Eintrag. Den Grund trägt das `label` im sichtbaren Text (LFH-1079), ein `title` erscheint auf
   * Touch nie.
   */
  gesperrt?: true;
  /**
   * Ein Sprung in ein anderes Modul (LFH-616): ab `md` trägt der Knopf „›“ wie `SprungKnopf`. Im
   * Menü bleibt das Zeichen weg, es stünde sonst im vorgelesenen Namen.
   */
  sprung?: true;
  /**
   * Spielarten desselben Wegs, etwa eine andere Schreibweise der Zeiten einer Ausgabe (LLH-2435).
   * Der Weg selbst bleibt EIN Klick mit der Vorgabe; ab `md` öffnet ein Winkel neben dem Knopf die
   * Spielarten, hinter „Weitere“ steht jede als eigener Eintrag „{label} · {Spielart}“.
   */
  varianten?: NebenwegVarianten;
}

/** Spielarten eines Nebenwegs ({@link Nebenweg.varianten}). */
export interface NebenwegVarianten {
  /** Zugänglicher Name des Winkels, nennt den Weg („Excel: Schreibweise“). */
  name: string;
  eintraege: readonly { key: string; label: string; onWahl: () => void }[];
}

/** Schlüssel eines Spielart-Eintrags hinter „Weitere“: eindeutig neben den Wegen selbst. */
function variantenSchluessel(weg: string, variante: string): string {
  return `${weg}\u0000${variante}`;
}

/** Nebenwege samt dem zugänglichen Namen des Auslösers „Weitere“ (nennt die Seite). */
export interface SeitenNebenwege {
  /** z. B. „Weitere Aktionen zu den Betroffenen“ — beginnt mit „Weitere“, nennt die Seite. */
  name: string;
  /** Nach Rechteprüfung. Leer ⇒ weder Knopf noch Auslöser. */
  eintraege: readonly Nebenweg[];
  /**
   * Immer hinter „Weitere“, auch in `kompakt` ab `md` (LLH-2420): für Seiten, deren Kopf mit
   * Knöpfen je Nebenweg in eine zweite Zeile bräche (Betroffene, fünf Nebenwege).
   */
  gebuendelt?: boolean;
}

/**
 * Steuerhöhe der Stufe `komfortabel`; ab ihr (48 / 72) bündelt der Kopf seine Nebenwege. Als
 * Untergrenze statt „über `kompakt`“: ohne Thema setzt antd 32 px (Tests, fremde Hüllen), und das
 * ist keine Touch-Stufe.
 */
const BUENDELN_AB_STEUERHOEHE = dichten.komfortabel.zeilenhoehe;

/**
 * Stehen die Nebenwege hinter „Weitere“? Unter `md` immer (LFH-963), ab `md` in den Stufen 48 und
 * 72 (LLH-1786, Change `z137bgm5-seitenkopf-einzeilig` D1): dort brachen bis zu vier Knöpfe den
 * Kopf in eine zweite Zeile. Entschieden am Token der Stufe, nicht an `useDichte`, damit auch die
 * Karte im Design System dem Thema der Karte folgt. Rein und exportiert.
 */
export function nebenwegeImMenue(istSchmal: boolean, controlHeight: number): boolean {
  return istSchmal || controlHeight >= BUENDELN_AB_STEUERHOEHE;
}

/** Die Weiche für Kopf und Seiten mit eigenem Kopf (Lagekarte): Breite und Stufe zusammen. */
export function useNebenwegeImMenue(): boolean {
  const { istSchmal } = useViewport();
  const { token } = theme.useToken();
  return nebenwegeImMenue(istSchmal, token.controlHeight);
}

/**
 * Die Nebenwege im Kopf (LFH-963, LLH-1786): in `kompakt` ab `md` je Eintrag ein sekundärer Knopf,
 * unter `md` und in den Stufen 48 / 72 EIN Auslöser „Weitere“ ({@link nebenwegeImMenue}) — Regel
 * `frontend/AGENTS.md`, Aktionen. Der Dreipunkt ist derselbe Baustein wie im ETB-Kopf
 * (`MenueAusloeser`), damit der Weg auf jeder Seite gleich aussieht. Exportiert für Seiten mit
 * eigenem Kopf (Lagekarte, LLH-1051).
 */
export function NebenwegeImKopf({ name, eintraege, gebuendelt = false }: SeitenNebenwege) {
  const imMenue = useNebenwegeImMenue() || gebuendelt;
  if (eintraege.length === 0) return null;
  if (imMenue) {
    return (
      <MenueAusloeser
        // Ein laufender Nebenweg sperrt nur seinen Eintrag, nicht den Auslöser: ein Knopf im
        // Ladezustand schluckt Klicks, und Drucken wäre bis zum Ende des Exports unerreichbar.
        // Seine Spielarten stehen gleich dahinter und teilen seine Sperre.
        eintraege={eintraege.flatMap((e) => [
          e.laeuft
            ? { key: e.key, label: `${e.label} (läuft …)`, gesperrt: true as const }
            : { key: e.key, label: e.label, ...(e.gesperrt ? { gesperrt: e.gesperrt } : {}) },
          ...(e.varianten?.eintraege ?? []).map((v) => ({
            key: variantenSchluessel(e.key, v.key),
            label: `${e.label} · ${v.label}`,
            ...(e.laeuft || e.gesperrt ? { gesperrt: true as const } : {}),
          })),
        ])}
        zugaenglicherName={name}
        onWahl={(key) => {
          for (const e of eintraege) {
            if (e.key === key) return e.onWahl();
            const v = e.varianten?.eintraege.find((x) => variantenSchluessel(e.key, x.key) === key);
            if (v) return v.onWahl();
          }
        }}
      />
    );
  }
  return (
    <>
      {eintraege.map((e) => {
        const knopf = (
          <Button
            key={e.key}
            href={e.gesperrt ? undefined : e.ziel}
            disabled={e.gesperrt}
            loading={e.laeuft}
            onClick={(ereignis) => {
              if (e.ziel != null) {
                // Strg/⌘/Umschalt oder mittlere Taste: der Browser öffnet den Link selbst.
                if (
                  ereignis.metaKey ||
                  ereignis.ctrlKey ||
                  ereignis.shiftKey ||
                  ereignis.button !== 0
                )
                  return;
                ereignis.preventDefault();
              }
              e.onWahl();
            }}
          >
            {e.label}
            {e.sprung && !e.gesperrt && (
              <span aria-hidden="true" className="lfh-sprung-zeichen">
                {' '}
                ›
              </span>
            )}
          </Button>
        );
        if (!e.varianten || e.varianten.eintraege.length === 0) return knopf;
        const varianten = e.varianten.eintraege;
        return (
          // Geteilter Knopf: der Weg mit Vorgabe, daneben der Winkel mit den Spielarten.
          <Space.Compact key={e.key}>
            {knopf}
            <MenueAusloeser
              winkel
              eintraege={varianten.map((v) => ({ key: v.key, label: v.label }))}
              zugaenglicherName={e.varianten.name}
              gesperrt={e.gesperrt || e.laeuft}
              onWahl={(key) => varianten.find((v) => v.key === key)?.onWahl()}
            />
          </Space.Compact>
        );
      })}
    </>
  );
}

interface EinsatzSeiteProps {
  titel: ReactNode;
  /** Einzeilige, gedämpfte Beschreibung unter dem Titel. */
  beschreibung?: ReactNode;
  /** Ortsangabe vor dem Titel (z. B. eine `Breadcrumb` aus `routing/deeplinks`). */
  breadcrumb?: ReactNode;
  /**
   * Den Ortspfad erst ab `md` zeigen (`lfh-ortspfad--ab-md`): für Seiten, deren erster Bildschirm
   * auf dem Handy der Zeitachse gehört (Informationstelefon, LFH-1067). Den Einsatz nennt dort der
   * Wechsler, den Rückweg die Navigation. Ohne diese Angabe zeigt eine Seite im Einsatzrahmen unter
   * `md` nur den Rückweg zum nächsten verlinkten Eintrag (`lfh-ortspfad--einsatz`, LLH-1728).
   */
  ortspfadAbMd?: boolean;
  /**
   * Optionales Mono-Meta neben dem Titel, z. B. eine Nummer oder ein Zählerstand. Zahlen und
   * Zeiten laufen in Mono.
   */
  /**
   * Zahlen und Angaben neben dem Titel. Stehen Worte eines Menschen darin (Name, Ort, Titel), kommt sie
   * als Liste ihrer Teile: Der Kopf setzt den Trenner und lässt jeden Teil, wie er ist.
   */
  meta?: ReactNode | readonly string[];
  /**
   * Die Form der Meta, solange sie noch lädt (LLH-1463), z. B. `0 Tiere` für „12 Tiere“. Fehlt
   * `meta`, steht dieser Text unsichtbar und stumm an ihrer Stelle und hält ihre Breite wie der
   * Platzhalter des Datenstands. Sonst kam die Meta erst mit den Daten, der Titelblock wurde
   * breiter, und die Aktionen brachen in eine eigene Zeile (`e2e/rahmen-cls-dichte.spec.ts`).
   * Zahlen als `0`: Mono mit Tabellenziffern, eine Ziffer ist so breit wie jede andere.
   */
  metaPlatzhalter?: string;
  /**
   * Zusatz in der Meta-Gruppe hinter der Meta, in eigener Schrift (keine Mono): die Stärke der
   * Kräfteseiten (LLH-1786, `kraefte/Verdichtungszeile` in der Form `meta`). Er hält seine Breite
   * beim Laden selbst; unter `md` bricht er mit der Gruppe in ihre eigene Zeile.
   */
  metaZusatz?: ReactNode;
  /**
   * Die eine Primäraktion der Seite, mit allem, was zu ihr gehört (Grund einer Sperre, Winkel mit
   * Varianten). Sie steht hinter `aktionen`; steht sie davor, dazwischen oder in einer Hülle, setzt
   * `aktionen` sie als Funktion selbst.
   *
   * Sie wird AUSSERHALB jedes `<Form>` gerendert. Ein Speichern-Button hier darf KEIN
   * `htmlType="submit"` tragen, er submittete nichts. Verdrahtung: Seite hält `Form.useForm()`,
   * gibt `<Button type="primary" onClick={() => form.submit()}>` hier hinein und legt
   * `<Form form={form}>` in `children`.
   */
  haupt?: ReactNode;
  /**
   * Am Handy im neuen Rahmen bleibt `haupt` im Kopf, unten steht „Als Nächstes“. Für eine Taste, die
   * mangels Recht oder Modul auf Dauer gesperrt ist: Sie steht dann beim Grund. Lädt etwas oder sperrt
   * ein Zustand sie vorübergehend, gehört das nicht hierher, sie spränge.
   */
  isHauptImKopf?: boolean;
  /**
   * Rechter Header-Slot ohne die Primäraktion. Als Funktion bekommt er sie als `haupt` und stellt
   * sie an ihren Platz; `haupt` ist leer, wo sie nicht im Kopf steht (am Handy im neuen Rahmen,
   * `HauptPlatz.tsx`).
   */
  aktionen?: ReactNode | ((haupt: ReactNode) => ReactNode);
  /**
   * Nebenwege des Kopfes (Drucken, CSV, Listenzugriffe): ab `md` als sekundäre Knöpfe hinter
   * `aktionen`, unter `md` gebündelt hinter „Weitere“ (LFH-963, `frontend/AGENTS.md`, Aktionen).
   * In `aktionen` und `haupt` bleibt, was unter `md` sichtbar stehen muss: Segmentleiste und genau
   * eine Erfassung.
   */
  weitere?: SeitenNebenwege;
  /**
   * Anlegen-Aktion der Seite für die Kommandopalette („Neue Zeile", LFH-391 · B5).
   *
   * Ein CALLBACK, weil sich aus dem `ReactNode` in `haupt` kein Aufruf ziehen lässt. Die Seite
   * gibt **denselben** Callback hinein wie ihrem Anlegen-Knopf, **samt Rechte-Riegel**
   * (`darfSchreiben ? cb : undefined`): die Palette ist ein zweiter Bedienweg und darf keinen
   * anderen Riegel haben.
   *
   * Fehlt sie, wird **gar keine** Ebene registriert (siehe `aktiv` unten).
   */
  neueZeile?: () => void;
  /** Optionaler Hinweis unter dem Header (z. B. `RechteHinweis` „Nur Ansicht · Grund“). */
  hinweis?: ReactNode;
  /**
   * Vorgabe, ob der Seitenkopf klebt (zjt7c073 D3, `components/seitenkopfKleben.ts`). Fehlt sie,
   * klebt er ab `md` unter der Kopfleiste, solange er mit ihr höchstens ein Drittel der Fensterhöhe
   * nimmt. Das ETB setzt sie (kwc2yszv D8): dort kleben Seitenkopf, Filterleiste und Spaltenkopf
   * nur gemeinsam, gemessen über {@link EinsatzSeiteProps.kopfRef}.
   */
  kopfKlebt?: boolean;
  /** Callback-Ref auf die Seitenkopfleiste, zum Messen (`etb/etbKopfKleben.ts`). */
  kopfRef?: (el: HTMLDivElement | null) => void;
  /** Letzter erfolgreicher Listenabruf (`query.dataUpdatedAt`). */
  dataUpdatedAt?: number;
  /**
   * Den Datenstand mit Alter zeigen („Stand 1731 · vor 2 min“), nur auf Lageflächen (LLH-1750,
   * Spec `zeitdarstellung`, „Eine Form für den Datenstand“).
   */
  datenstandAlter?: boolean;
  /**
   * Breite des Inhalts unter der Kopfleiste. Vorgabe `'voll'`: die Instrumententafel füllt die
   * Inhaltsbreite. `'schmal'` (`flaeche.seiteSchmal`) ist die Lesebreite reiner
   * Formular-/Editor-/Leseseiten — die begründete Ausnahme, AUSDRÜCKLICH gesetzt, nie geerbt.
   * Eine freie Pixelzahl gibt es nicht.
   */
  breite?: SeitenBreite;
  /** Arbeitsfläche bis zum Fensterende; children folgen darunter im Dokumentfluss. */
  fensterInhalt?: { inhalt: ReactNode; mindestHoehe?: number };
  /**
   * Bereichsleiste unter Kopf und Hinweis (LLH-1133, UHS-Seite): eine `Segmentleiste`, deren
   * Bereich die Arbeitsfläche (`fensterInhalt`) füllt. Sie gehört zum Kopf, den `FensterRahmen`
   * misst; so behält jeder Bereich die Mindesthöhe, und die Leiste steht ohne Bildlauf im Bild.
   */
  bereiche?: ReactNode;
  /**
   * Angepinnter Seitenfuß (LFH-373). Steht als LETZTES Kind der Seitenwurzel, nicht im Inhalt:
   * ein `position: sticky; bottom: 0` steigt nie über die Oberkante seines Elternblocks, im
   * Inhalt hinge er unter einem hohen Kopf fest und ragte unter das Fenster. Die Polsterung trägt
   * der Fuß selbst.
   */
  fuss?: ReactNode;
  children: ReactNode;
}

/** Breite des Seiteninhalts — siehe `EinsatzSeiteProps.breite`. */
export type SeitenBreite = 'voll' | 'schmal';

/**
 * Löst `breite` in ein `maxWidth` auf — rein und exportiert. `'voll'` ergibt KEINE Grenze
 * (`undefined`, nicht `'100%'`), die sonst einem Aufrufer im Weg stünde, der per `style`
 * nachsteuert.
 */
export function seitenBreiteMax(breite: SeitenBreite): number | undefined {
  return breite === 'schmal' ? flaeche.seiteSchmal : undefined;
}

/**
 * Zählt die Primär-Buttons im Aktionen-Slot. Erkannt über das Klassen-Suffix, weil der
 * antd-Prefix am `ConfigProvider` konfigurierbar ist.
 */
function primaeraktionen(wurzel: HTMLElement): number {
  const primaer = Array.from(wurzel.querySelectorAll('button')).filter((knopf) =>
    Array.from(knopf.classList).some((klasse) => klasse.endsWith('-btn-primary')),
  );
  // Ein geteilter Knopf (Primärteil + Pfeil für Varianten derselben Handlung,
  // `lageberichte/NeuerLagevortragKnopf.tsx`) ist EINE Aktion.
  return new Set(primaer.map((knopf) => knopf.closest('[data-lfh="geteilter-knopf"]') ?? knopf))
    .size;
}

/**
 * Einstieg in den Arbeitsmodus (LLH-2305) als letztes Kind der Knopfreihe; auch im eigenen Kopf
 * der Lagekarte. Nur ab `lg` und wenn das Modul das Merkmal trägt.
 */
export function ArbeitsmodusEinstieg() {
  const { abBreite } = useViewport();
  const { aktiv, verfuegbar, einschalten } = useArbeitsmodus();
  if (!verfuegbar || aktiv || !abBreite('lg')) return null;
  return (
    <Button data-lfh="arbeitsmodus-einstieg" icon={<IconPfeileAuswaerts />} onClick={einschalten}>
      Arbeitsmodus
    </Button>
  );
}

/**
 * Geteilter Seiten-Rahmen + Kopf für die Einsatz-Modulseiten (LFH-328/A2), nach dem Muster von
 * `AdminPage`. Abstände und Farben kommen aus `theme.useToken()` bzw. `theme/tokens.ts`.
 *
 * Der Seitenkopf ist eine 44-px-Leiste mit Titel 14/600, Mono-Meta und Aktionen; der Inhalt
 * füllt per Vorgabe die ganze Breite (`breite`).
 *
 * **Überschriftenebene:** der Titel ist das `h1` der Seite (Satz bleibt 14/600), Paneele und
 * Abschnitte darunter `h2`, Unterabschnitte `h3`. Genau EIN `h1` je Seite: die Lagekarte baut
 * ihren Kopf selbst mit `level={1}`, die Anmeldeseite ist eine eigene Route ohne diesen Rahmen.
 */
export default function EinsatzSeite({
  titel,
  beschreibung,
  breadcrumb,
  ortspfadAbMd = false,
  meta,
  metaPlatzhalter,
  metaZusatz,
  aktionen,
  haupt,
  isHauptImKopf = false,
  weitere,
  neueZeile,
  hinweis,
  kopfKlebt,
  kopfRef,
  dataUpdatedAt,
  datenstandAlter = false,
  breite = 'voll',
  fensterInhalt,
  bereiche,
  fuss,
  children,
}: EinsatzSeiteProps) {
  const { token, rollen: farben } = useRollen();
  const aktionenRef = useRef<HTMLDivElement>(null);
  // „Stand womöglich veraltet“ für alle Seiten hier, statt in jeder einzeln (`standHinweis.ts`).
  const standHinweis = useKopfStandHinweis();
  // Klebt der Seitenkopf, zählt er zum Rahmen über dem Inhalt (zjt7c073 D2/D3). Mit
  // `fensterInhalt` steckt er in `FensterRahmen` in einem eigenen Wrapper, der sein Containing
  // Block ist: kleben kann er dort nicht, also meldet er sich auch nicht als Rahmenquelle.
  const kleben = useSeitenkopfKleben<HTMLDivElement>(fensterInhalt != null ? false : kopfKlebt);
  const klebeRef = kleben.ref;
  // Eine Ref-Funktion für alle Abnehmer; stabil, sonst hängte React sie bei jedem Render um.
  const kopfLeiste = useCallback(
    (el: HTMLDivElement | null) => {
      klebeRef(el);
      kopfRef?.(el);
    },
    [klebeRef, kopfRef],
  );
  const { istSchmal, abBreite } = useViewport();
  const seitenWurzel = useRef<HTMLDivElement>(null);
  // Arbeitsmodus (LLH-2305): im Modus ohne Ortspfad; der Einstieg erst ab `lg`, darunter stehen
  // Rail und Panel ohnehin im Drawer.
  const arbeitsmodus = useArbeitsmodus();
  const einstieg = arbeitsmodus.verfuegbar && !arbeitsmodus.aktiv && abBreite('lg');
  const rahmenEinsatz = useRahmenEinsatz();
  // Im Einsatzrahmen unter `md` nur der Rückweg (LLH-1728, D6); `ortspfadAbMd` geht vor.
  const imEinsatzRahmen = useImEinsatzRahmen();
  const ortspfadKlasse = ortspfadAbMd
    ? 'lfh-ortspfad--ab-md'
    : imEinsatzRahmen
      ? 'lfh-ortspfad--einsatz'
      : undefined;

  /*
   * Seitenweite Tastatur-Ebene (LFH-391 · B5): sie liegt in der Ebenen-KETTE ÜBER den tiefen
   * Werkzeugleisten, statt sie zu verdrängen.
   *
   * `name` ist eine KONSTANTE, nicht aus `titel` abgeleitet: er steht in den Effekt-Deps, und ein
   * `ReactNode` hätte bei jedem Render eine neue Identität.
   *
   * `aktiv` hängt an der Prop: eine LEERE Ebene verdrängte im Anzeige-Fallback (der die flachste
   * Ebene greift) die nützliche Werkzeugleiste darunter.
   */
  useTastaturEbene({
    name: 'Seitenaktionen',
    wurzel: seitenWurzel,
    aktionen: { 'neue-zeile': neueZeile },
    aktiv: neueZeile != null,
  });

  // Im Platz am unteren Rand läge der Fokus außerhalb der Seitenwurzel, und ihr Kürzel ginge nicht.
  const handy = useHandyRahmen();
  const hauptPlatz = handy?.hauptPlatz ?? null;
  const platzWurzel = useMemo(() => ({ current: hauptPlatz }), [hauptPlatz]);
  useTastaturEbene({
    name: 'Haupttaste',
    wurzel: platzWurzel,
    aktionen: { 'neue-zeile': neueZeile },
    aktiv: neueZeile != null && hauptPlatz != null,
    nurMitFokus: true,
  });

  const isHauptUnten = handy !== null && !isHauptImKopf;
  const hauptImKopf = isHauptUnten ? null : haupt;
  const aktionenImKopf =
    typeof aktionen === 'function' ? (
      aktionen(hauptImKopf)
    ) : aktionen || hauptImKopf ? (
      <>
        {aktionen}
        {hauptImKopf}
      </>
    ) : null;

  // „Genau eine Primäraktion, rechts, in `haupt`" — als Dev-Warnung, nicht als Typsignatur: TypeScript sieht
  // durch einen `ReactNode` nicht hindurch (Tooltip-Hülle, Fragment mit zwei Knöpfen, bedingte
  // zweite Primäraktion). Geprüft wird, was im DOM steht. Kein Dep-Array: die Prüfung ist eine
  // reine Abfrage.
  useEffect(() => {
    if (!import.meta.env.DEV || !aktionenRef.current) return;
    const anzahl = primaeraktionen(aktionenRef.current);
    if (anzahl > (hauptImKopf ? 1 : 0)) {
      console.warn(
        `EinsatzSeite („${typeof titel === 'string' ? titel : 'ohne Titel'}"): ${anzahl} Primäraktionen ` +
          'im Kopf. Erlaubt ist genau eine, übergeben als `haupt` — die weiteren als sekundäre ' +
          'Buttons führen (LFH-328/A2).',
      );
    }
  });

  const tasten = (aktionenImKopf || (weitere && weitere.eintraege.length > 0) || einstieg) && (
    // Eine Knopfreihe (LLH-1973): Abstand `md` je Dichte; ab `md` stehen Nebenwege hier als
    // Geschwister der Aktionen. Ein `<Space>` in `aktionen` wäre ein zweiter Abstand, die
    // Seiten reichen ihre Knöpfe deshalb als Fragment.
    <Knopfreihe ref={aktionenRef} data-lfh="seitenkopf-aktionen" umbruch={!handy}>
      {/* Unter `md` steht der Auslöser „Weitere“ VORN (LFH-963): hinten bräche er bei 390 px in
          eine eigene Zeile und kostete die erste Personenzeile ihren Platz; vorn teilt er die
          Zeile mit der Segmentleiste. Ab `md` folgen Knöpfe bzw. Auslöser (Stufen 48 / 72)
          den Aktionen. Umgestellt wird im Baum, nicht per CSS-`order`: Lese- und Tabfolge
          bleiben die sichtbare Folge. Am Handy im neuen Rahmen bricht nichts, dort steht er
          hinten am Rand. */}
      {weitere && istSchmal && !handy && <NebenwegeImKopf {...weitere} />}
      {aktionenImKopf}
      {weitere && (!istSchmal || handy) && <NebenwegeImKopf {...weitere} />}
      {einstieg && <ArbeitsmodusEinstieg />}
    </Knopfreihe>
  );

  const koerperStil: CSSProperties = { maxWidth: seitenBreiteMax(breite) };
  const ohnePunkte = useOhneMittelpunkt();
  const trenner = useTrenner();

  // Am Handy im neuen Rahmen nennt die Ortszeile schon Bereich und Seite (nj8658vv): Auf der ersten
  // Ebene bleibt vom Kopf höchstens eine Zeile, auf einer Akte kommen Rückweg und Name dazu.
  const isErsteEbene = handy !== null && titel === handy.titel;
  const isNichtAktiv = rahmenEinsatz !== undefined && rahmenEinsatz.status !== 'aktiv';
  const hasStand = dataUpdatedAt !== undefined;
  const hasMeta = Boolean(meta || metaPlatzhalter || metaZusatz) || hasStand || isNichtAktiv;
  // Teile der Meta: ein Text an seinen Mittelpunkten geteilt, eine Liste je Eintrag. Den festen Platz des
  // ersten nimmt nie der Zusatz ein: Er käme oft vor der Meta und müsste dann weichen.
  const metaTeile = [
    ...(isNichtAktiv
      ? [
          <span key="einsatzstatus">
            <EinsatzstatusMarke einsatz={rahmenEinsatz} />
          </span>,
        ]
      : []),
    ...(typeof meta === 'string' || isMetaTeile(meta)
      ? (typeof meta === 'string' ? meta.split(' · ') : meta).map((teil, i) => (
          // Das Komma gehört zum folgenden Teil: Fällt der weg, hängt keines am Ende.
          <span key={i} className={i > 0 ? 'lfh-handykopf__folge' : undefined}>
            {i > 0 ? `, ${teil}` : teil}
          </span>
        ))
      : Children.toArray(ohnePunkte(meta)).map((teil, i) => <span key={i}>{teil}</span>)),
  ];
  const isFolge = (teil: ReactElement<{ className?: string }>) =>
    teil.props.className !== undefined;
  const [metaErster] = metaTeile;
  const metaRest = [
    ...metaTeile.slice(1),
    ...(metaZusatz ? [<Fragment key="zusatz">{metaZusatz}</Fragment>] : []),
  ];
  const handyZeile = (hasMeta || tasten) && (
    <div className="lfh-handykopf__zeile">
      {/* Meta und Stand haben ihren festen Platz, auch leer: Trifft die Meta spät ein, rückt keine
          Taste. Was nicht in die Zeile passt, fällt als ganzer Teil weg (`EinsatzSeite.css`), damit
          keine Zahl halb dasteht: erst die hinteren Teile, dann der Stand, dann der erste. */}
      <span className="lfh-seitenkopf__meta" style={seitenMetaStil(farben)}>
        <span className="lfh-handykopf__teil">{metaErster}</span>
        {metaRest.length > 0 && !isFolge(metaRest[0]) && ' '}
        {/* Ein neuer Knoten erscheint, statt neben dem ersten Teil zu rücken. */}
        <span key={metaErster ? 'teile' : 'leer'} className="lfh-handykopf__rest">
          {metaRest.flatMap((teil, i) => (i > 0 && !isFolge(teil) ? [' ', teil] : [teil]))}
        </span>
      </span>
      {hasStand && (
        <span
          className="lfh-handykopf__teil lfh-handykopf__stand"
          style={{ color: farben.gedaempft }}
        >
          <span key={dataUpdatedAt ? 'stand' : 'platzhalter'}>
            <Datenstand dataUpdatedAt={dataUpdatedAt} platzHalten alter={datenstandAlter} />
          </span>
        </span>
      )}
      {tasten}
    </div>
  );
  const handyKopf = handy && (
    <>
      {isErsteEbene && <h1 style={NUR_VORLESER}>{titel}</h1>}
      {(!isErsteEbene || handyZeile) && (
        <div
          ref={kopfLeiste}
          data-lfh="seitenkopf"
          className="lfh-handykopf"
          style={
            {
              ...seitenkopfStil(token, farben, true),
              '--lfh-handykopf-luecke': `${token.marginSM}px`,
              columnGap: 0,
              rowGap: 0,
              minHeight: 0,
              marginBottom: token.marginSM,
              ...(kleben.klebt ? { ...SEITENKOPF_KLEBT, background: farben.grund } : {}),
            } as CSSProperties
          }
        >
          {!isErsteEbene && (
            <>
              {breadcrumb && (
                <Ortspfad farben={farben} className="lfh-ortspfad--rueckweg">
                  {breadcrumb}
                </Ortspfad>
              )}
              <Typography.Title level={1} style={seitentitelStil(farben)}>
                {titel}
              </Typography.Title>
            </>
          )}
          {handyZeile}
        </div>
      )}
    </>
  );

  // Wie der Kopf: Eine leere Hülle fällt mit seinem Rand zusammen und darf ihn nicht vergrößern.
  const hinweisAbstand = handy ? token.marginSM : token.marginLG;

  const breiterKopf = (
    <>
      {/**
       * DIE SEITENKOPFLEISTE: 44 px, Haarlinie unten, bis an die Ränder des Inhaltsbereichs. Links
       * Ortspfad und Titel 14/600 mit Mono-Meta, rechts der Aktionen-Slot.
       *
       * `wrap` ist keine Kosmetik (LFH-339 · C4): ohne es sprengte ein Knopf mit langer Beschriftung
       * den schmalen Schirm. `minWidth: 0` an beiden Kindern, weil ein Flex-Kind sonst nicht unter
       * seine Inhaltsbreite schrumpft.
       */}
      <div
        ref={kopfLeiste}
        data-lfh="seitenkopf"
        style={
          kleben.klebt
            ? {
                ...seitenkopfStil(token, farben, true),
                // Unter der Kopfleiste (`frontend/AGENTS.md`, Rahmen), über dem Inhalt samt
                // klebender Filterleiste der Seite, mit Grund: darunter rollt der Inhalt durch.
                ...SEITENKOPF_KLEBT,
                background: farben.grund,
              }
            : seitenkopfStil(token, farben, true)
        }
      >
        <div className="lfh-seitenkopf__titelblock" style={titelblockStil(token)}>
          {breadcrumb && !arbeitsmodus.aktiv && (
            <Ortspfad farben={farben} className={ortspfadKlasse}>
              {breadcrumb}
            </Ortspfad>
          )}
          <Typography.Title level={1} style={seitentitelStil(farben)}>
            {titel}
          </Typography.Title>
          <EinsatzstatusMarke einsatz={rahmenEinsatz} />
          {/* Meta und Datenstand sind EINE Gruppe mit eigener Zeile unter `md` (`EinsatzSeite.css`,
              LFH-373): in der Titelzeile schöbe eine spät eintreffende Meta alles darunter nach unten.
              Per CSS, nicht per `useViewport`, dessen erstes Bild bewusst breit ist. */}
          {(meta || metaPlatzhalter || metaZusatz || dataUpdatedAt !== undefined) && (
            <span
              className="lfh-seitenkopf__meta"
              style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                alignItems: 'baseline',
                columnGap: token.marginXS * 3,
                rowGap: 2,
                minWidth: 0,
                // Ganze Pixel: die geerbte Zeilenhöhe der Grundschrift (13,5 × 1,5714 = 21,5 px)
                // stellte alles darunter auf Bruchteile, und eine klebende Leiste sprang beim
                // Wechsel zwischen Fluss und Kleben um diesen Rest (LLH-2044).
                lineHeight: '22px',
              }}
            >
              {/* Die Gruppe bricht um, ihre Teile nicht — eine lange Meta liefe bei 390 px sonst quer
                  über die Seite. */}
              {/* Platzhalter und Meta sind zwei Knoten (`key`), wie beim Datenstand unten. */}
              {meta ? (
                <span key="meta" style={seitenMetaStil(farben)}>
                  {isMetaTeile(meta) ? meta.join(trenner) : ohnePunkte(meta)}
                </span>
              ) : (
                metaPlatzhalter && (
                  <span
                    key="meta-platzhalter"
                    data-lfh="meta-platzhalter"
                    aria-hidden="true"
                    style={{ ...seitenMetaStil(farben), visibility: 'hidden' }}
                  >
                    {metaPlatzhalter}
                  </span>
                )
              )}
              {metaZusatz}
              {/* Führt die Seite einen Datenstand (auch `0` vor dem ersten Abruf), hält der Kopf seinen
                  Platz frei, in jeder Breite (LLH-1463) — sonst bräche er beim Eintreffen um. Der
                  `key` macht aus Platzhalter und Stand zwei Knoten: kommt die Meta mit den Daten,
                  rückte derselbe Knoten sonst seitwärts und zählte als Sprung (`EinsatzSeite.css`). */}
              <span
                key={dataUpdatedAt ? 'stand' : 'platzhalter'}
                style={{ color: farben.gedaempft, whiteSpace: 'nowrap' }}
              >
                <Datenstand
                  dataUpdatedAt={dataUpdatedAt}
                  platzHalten={dataUpdatedAt !== undefined}
                  alter={datenstandAlter}
                />
              </span>
            </span>
          )}
        </div>
        {/* Die Marke macht „genau eine Primäraktion IM KOPF" von außen prüfbar (LFH-340 · C5);
            global gezählt fiele eine Seite mit Formular im Inhalt zu Unrecht durch. Die
            Dev-Warnung oben zählt denselben Teilbaum. */}
        {tasten}
      </div>
    </>
  );

  const kopf = (
    <>
      {handyKopf ?? breiterKopf}
      {(beschreibung || hinweis || standHinweis.grund) && (
        // Haken für den Druck: `druck/druck.css` blendet Beschreibung und Hinweis samt Hülle in jeder
        // Druckwurzel aus — schon eine leere Hülle vor einem benannten Blatt erzwingt eine eigene
        // Seite (LFH-893).
        <div data-lfh="seiten-beschreibung" style={koerperStil}>
          {beschreibung && (
            <div style={{ marginBottom: token.margin }}>
              <Typography.Text type="secondary">{beschreibung}</Typography.Text>
            </div>
          )}
          {hinweis && <div style={{ marginBottom: hinweisAbstand }}>{hinweis}</div>}
          {standHinweis.grund && (
            <div style={{ marginBottom: hinweisAbstand }}>
              <StandVeraltetBalken
                onWiederholen={standHinweis.nachladen}
                serverStand={standHinweis.grund === 'server' ? standHinweis.stand : undefined}
              />
            </div>
          )}
        </div>
      )}
      {bereiche && (
        <div data-lfh="seiten-bereiche" style={{ ...koerperStil, marginBottom: token.marginSM }}>
          {bereiche}
        </div>
      )}
    </>
  );

  // Die WURZEL ist vollbreit (sonst reichte die Kopfleiste nur so weit wie die Lesebreite);
  // `breite` gilt nur dem Inhalt darunter. Linksbündig: Seiten sind an der Navigation verankert.
  return (
    <EigenerHinweisProvider value={standHinweis.anmelden}>
      <div ref={seitenWurzel}>
        {fensterInhalt != null ? (
          <FensterRahmen kopf={kopf} mindestHoehe={fensterInhalt.mindestHoehe}>
            <div style={{ ...koerperStil, height: '100%' }}>{fensterInhalt.inhalt}</div>
          </FensterRahmen>
        ) : (
          kopf
        )}
        {/* Unter einer Arbeitsfläche ohne Inhalt keine leere Hülle: endet die Seite mit ihr
          (UHS-Bereiche, LLH-1133), fielen Ränder durch den leeren Block, und ein Dichtewechsel
          lief in die ResizeObserver-Schleife des Fensterrahmens (`e2e/uhs-hoehe.spec.ts`). */}
        {(fensterInhalt == null || (children != null && children !== false)) && (
          <div data-lfh="seiten-inhalt" style={koerperStil}>
            {children}
          </div>
        )}
        {fuss}
      </div>
      {isHauptUnten && <HauptPlatz>{haupt}</HauptPlatz>}
    </EigenerHinweisProvider>
  );
}
