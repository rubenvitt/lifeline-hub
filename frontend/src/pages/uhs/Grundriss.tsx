import { Kette } from '../../components/instrument/kette';
import { dauer } from '../../anzeige/dauer';
import { fehlendesRechtGrund } from '../../components/nurAnsicht';
import { WORTUMBRUCH_STIL } from '../../anzeige/wortumbruch';
import {
  IconAbmelden,
  IconAuto,
  IconHakenKreis,
  IconKreispfeile,
  IconMuelleimer,
  IconPerson,
  IconPersonPlus,
  IconPfeilZurueckGebogen,
  IconSchloss,
  IconSchraubenschluessel,
  IconTelefon,
} from '../../icons';
import {
  App,
  Button,
  Dropdown,
  Form,
  Radio,
  Space,
  Tooltip,
  Typography,
  theme,
  type MenuProps,
} from 'antd';
import { Select } from '../../components/Select';
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDndContext,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
  KeyboardSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  aenderePersonBelegung,
  aktualisierePlatz,
  legePlaetzeAn,
  nimmUhsAustrittZurueck,
  setzePlatzVerfuegbarkeit,
  stornierePlatz,
} from '../../api/einsatzUhs';
import { zeigeRueckgaengig } from '../../kommunikation/rueckgaengig';
import GespieltMarke from '../../einsatz/GespieltMarke';
import { registrierAnzeige } from '../../api/einsatzPerson';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import VerbleibErfassung from '../../personen/VerbleibErfassung';
import { UebergabeDialog } from '../../personen/UebergabeQuittieren';
import { useNavigate } from 'react-router';
import { useAuthOptional } from '../../auth/AuthContext';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { rettungsmittelAnforderbar, rettungsmittelMarke } from '../../nachforderungen/personBezug';
import { nachforderungenPfad } from '../../routing/deeplinks';
import { useVorgemerktePersonEintraege } from '../../offline/useVorgemerkteSchreibaktionen';
import type { Person, PlatzTyp, UhsDetail, UhsPlatz, Verfuegbarkeit } from '../../api/types';
import { einsatzKeys } from '../../api/queryKeys';
import { ladePlanBild, type UhsPlan } from '../../api/uhsPlan';
import UhsPlanPaneel from './UhsPlanPaneel';
import { useUhsPersonen } from './useUhsPersonen';
import PersonDetailDrawer from '../../personen/PersonDetailDrawer';
import { ErfassungsModal } from '../../components/Erfassung';
import PrioritaetMarke from '../../personen/PrioritaetMarke';
import SichtungsTag from '../../components/SichtungsTag';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import {
  useZuflussSchleuse,
  useZuflussSteuerung,
  type ZuflussSteuerung,
} from '../../components/useZuflussSchleuse';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import {
  Augenbraue,
  FELD_KLASSE,
  Feld,
  Paneel,
  Segmentleiste,
  Stapel,
  Status,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import {
  rollenFarbe,
  uebergabeOffen,
  verfuegbarkeit as verfuegbarkeitVertrag,
} from '../../theme/statusFarben';
import { SpeicherFehler, ZeilenFehler } from '../../components/SpeicherHinweis';
import { useZeilenFehler, type ZeilenGrund } from '../../components/useZeilenFehler';
import { ZugPointerSensor } from '../../components/zugPointerSensor';
import {
  SEITENSPALTE_BREITE,
  SPALTEN_LUECKE,
  dreiSpaltenPassen,
  einpassFaktor,
  grundrissInhalt,
  markenZielStil,
  seitlicherUeberlauf,
} from './grundrissLayout';
import { gehalteneFolge, nachDringlichkeit, wartetSeit, wartezeitMinuten } from './dringlichkeit';
import {
  ausgetretenSeit,
  personenInUhs as personenInUhsVon,
  UEBERGABE_OFFEN_AB_MIN,
  unterwegsAus,
} from './uhsLage';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { WIRD_GEHOLT_WORT, isAnhangWirdGeholt } from '../../api/anhangAbruf';
import { useSpiegelAusCache } from '../../einsatz/spiegel/useSpiegelAntraege';
import { ZahlFeld } from '../../components/ZahlFeld';
import { vorgemerktDauer, vorgemerktText } from '../../offline/vorgemerktText';
import { innenkante } from '../../theme/randkante';

// Grundhöhe der Karte: unter dem Raster-Zeilenabstand (`raster_position` SCHRITT_Y=120 im Backend),
// damit absolut platzierte Karten nicht überlappen, und groß genug für den Worst Case (2-zeiliger
// Titel + Tag + Belegung + Aktionszeile). Angezeigt wird sie mit dem Einpassfaktor der Fläche
// gestreckt (LLH-1940, `einpassFaktor`); Bedienform und Aktionszeile rechnen mit der Grundgröße.
export const PLATZ_KARTE_HOEHE = 116;

// Grundbreite der Karte — dieselbe Bindung an der anderen Achse: SCHRITT_X = 160, die 20 px je Seite
// sind der Spaltengraben.
export const PLATZ_KARTE_BREITE = 140;
const PLATZ_KARTE_RAND = 2;
const PLATZ_KARTE_POLSTER = 6;

/** Innenbreite der Aktionszeile: 140 − 2×2 Rand − 2×6 Polsterung = 124 px. */
const AKTIONSZEILE_BREITE = PLATZ_KARTE_BREITE - 2 * PLATZ_KARTE_RAND - 2 * PLATZ_KARTE_POLSTER;

/** Höhe des Aktionsstreifens im 100-px-Innenraum (Rechnung an `platzBedienform`). */
const AKTIONSZEILE_HOEHE = 24;

/**
 * Überlaufregel des Kartenmenüs: umklappen und ins Fenster schieben. antds Typ `AdjustOverflow`
 * kennt nur `adjustX`/`adjustY`, zur Laufzeit reicht antd das Objekt aber an rc-trigger durch, wo
 * `shiftY` wirkt (ohne ist der e2e-Test „alle Menüeinträge liegen im Fenster" rot). Als Konstante,
 * weil die Excess-Property-Prüfung am Literal anschlägt.
 */
const MENUE_UEBERLAUF: { adjustY: 1; shiftY: true } = { adjustY: 1, shiftY: true };

/** Voll ausgebaute Zeile: Transport, zurückweisen, „als frei", Platzaktionen. */
const AKTIONEN_MAX = 4;

/**
 * Bedienform der Platzkarte: Knopfzeile oder die ganze Karte als ein Ziel.
 *
 * Die Karte hat fest 124 × 100 px Innenraum (Karte 140 × 116, weil `raster_position` im Backend die
 * Felder vergibt), die Aktionszeile davon einen 24-px-Streifen. Eine Zeile gibt es nur, wenn beides
 * passt:
 * - Höhe: die kleinen Knöpfe (`controlHeightSM`, 24 / 48 / 72) stehen im 24-px-Streifen.
 * - Breite: vier icon-only-Knöpfe plus drei Lücken von vollem `marginSM` passen in 124 px. Die
 *   Lücke ist ungedeckelt, weil „zurückweisen" als `danger`-Knopf mindestens `marginSM` Abstand
 *   braucht. Das gilt nur in `kompakt` (4 × 24 + 3 × 7 = 117 ≤ 124, 24 px ist dort der
 *   Gate-3-Boden). Ab `komfortabel` reißen Höhe und Breite; dort wird die ganze Karte (140 × 116 ≥
 *   72) das eine Bedienziel und öffnet das Aktionsmenü. Zwei 72-px-Ziele passen in keiner Achse.
 *
 * Rein und exportiert: jsdom rechnet kein Layout, und `test/utils.tsx` montiert ein
 * `ConfigProvider` ohne unser Theme. Testfalle: dort ist `marginSM` 12, also 4 × 24 + 3 × 12 = 132
 * > 124 und damit die Kartenform — wer in Vitest die Knopfzeile erwartet, rendert im App-Theme
 * `kompakt` (`antdToken(farbenDunkel, 'kompakt')`, Muster in `Grundriss.test.tsx`).
 */
type PlatzBedienform = { form: 'zeile'; abstand: number } | { form: 'karte' };
export function platzBedienform(token: {
  controlHeightSM: number;
  marginSM: number;
}): PlatzBedienform {
  const passtHoehe = token.controlHeightSM <= AKTIONSZEILE_HOEHE;
  const breite = AKTIONEN_MAX * token.controlHeightSM + (AKTIONEN_MAX - 1) * token.marginSM;
  const passtBreite = breite <= AKTIONSZEILE_BREITE;
  return passtHoehe && passtBreite ? { form: 'zeile', abstand: token.marginSM } : { form: 'karte' };
}

/**
 * Lage einer Platzkarte, aus der ihr Menü folgt. Setzt Schreibrecht voraus: ohne gibt es in keiner
 * Form ein Menü.
 */
interface PlatzMenueLage {
  form: PlatzBedienform['form'];
  belegt: boolean;
  /** Unbelegt, mit Schreibrecht, nicht im Bearbeiten-Modus — die Bedingung des Wurzelklicks. */
  zuweisbar: boolean;
  /** Der Rückweg existiert (belegt, mit Schreibrecht; s. `onZurueckInWartebereich`). */
  wartebereich: boolean;
  bearbeitbar: boolean;
  /** Eine Belegung läuft: Bewegungen der Person sperren, nichts entfernen. */
  belegungLaeuft: boolean;
  /**
   * Weder im Wartebereich noch unter „Noch nicht aufgenommen" steht jemand: „Patient zuweisen"
   * bleibt stehen, gesperrt, und nennt den Grund im Wort (LFH-1078: sichtbar, nicht im Tooltip).
   */
  niemandWartet?: boolean;
  /** Für die belegende Person darf ein Rettungsmittel angefordert werden (LLH-1573, D3). */
  rettungsmittel?: boolean;
  /**
   * Die Person am Platz bewegen (Verbleib, zurückweisen) darf nur, wer in Personen schreibt
   * (LLH-2282); fehlt das Recht, bleiben Verfügbarkeit und Platz. Vorgabe `true`.
   */
  belegen?: boolean;
}

const VERFUEGBARKEIT_EINTRAEGE = [
  { key: 'frei', label: 'als frei markieren', icon: <IconHakenKreis /> },
  { key: 'defekt', label: 'als defekt markieren', icon: <IconSchraubenschluessel /> },
  { key: 'aufbereitung', label: 'als in Aufbereitung markieren', icon: <IconKreispfeile /> },
  { key: 'gesperrt', label: 'als gesperrt markieren', icon: <IconSchloss /> },
];

/**
 * Einträge des Platzmenüs für beide Bedienformen — eine Ableitung, damit Rechte und Sperren nicht
 * auseinanderlaufen.
 *
 * Zeilenform: das „…"-Menü; Patientenaktionen und „als frei" sind Knöpfe der Zeile. „Patient
 * zuweisen" steht trotzdem im Menü: der Wurzelklick ist die Berührungsfläche, das Menü der
 * Tastaturweg. „Verbleib / Entlassung erfassen" steht zusätzlich zum Symbolknopf der Zeile im Menü:
 * in der 124-px-Zeile ist kein Platz für sein Wort, und ein Symbol allein erklärt sich auf Touch
 * nicht (LFH-970, U73).
 *
 * Kartenform: die Karte ist das einzige Ziel, also wandert alles hinein — Primäraktion oben
 * (unbelegt „Patient zuweisen", belegt „Verbleib / Entlassung erfassen"), „Person öffnen", der
 * Rückweg, die Verfügbarkeiten, und die Gefahr hinter einem Trenner (der ersetzt den Abstand, den
 * „zurückweisen" als Knopf brauchte).
 *
 * Die Icons bringen ihr englisches `aria-label` in den zugänglichen Namen mit; Tests greifen per
 * Teilstring.
 */
export function platzMenueEintraege(lage: PlatzMenueLage): NonNullable<MenuProps['items']> {
  const {
    form,
    belegt,
    zuweisbar,
    wartebereich,
    bearbeitbar,
    belegungLaeuft,
    niemandWartet,
    rettungsmittel,
    belegen = true,
  } = lage;
  const karte = form === 'karte';
  const trenner = { type: 'divider' as const };
  const zuweisen = zuweisbar
    ? [
        {
          key: 'zuweisen',
          label: niemandWartet ? 'Patient zuweisen · niemand wartet' : 'Patient zuweisen',
          icon: <IconPersonPlus />,
          disabled: belegungLaeuft || Boolean(niemandWartet),
        },
      ]
    : [];
  const verbleib =
    belegt && belegen
      ? [
          {
            key: 'verbleib',
            label: 'Verbleib / Entlassung erfassen',
            icon: <IconAuto />,
            disabled: belegungLaeuft,
          },
        ]
      : [];
  // Sprung in die Erfassung der Nachforderung mit Bezug auf die Person (LLH-1573, design.md D3).
  const anfordern =
    belegt && rettungsmittel
      ? [{ key: 'rettungsmittel', label: 'Rettungsmittel anfordern', icon: <IconTelefon /> }]
      : [];
  const person =
    karte && belegt ? [{ key: 'person', label: 'Person öffnen', icon: <IconPerson /> }] : [];
  // Rückweg in den Wartebereich: der Drag auf `drop-inbox` ist in der Reiterform strukturell weg (anderer
  // Reiter, `destroyOnHidden`).
  const rueckweg = wartebereich
    ? [
        {
          key: 'wartebereich',
          label: 'Zurück in den Wartebereich',
          icon: <IconPfeilZurueckGebogen />,
          disabled: belegungLaeuft,
        },
      ]
    : [];
  const gefahr = [
    ...(karte && belegt && belegen
      ? [
          {
            key: 'zurueckweisen',
            label: 'zurückweisen',
            icon: <IconAbmelden />,
            // Neutral: es hat ein Rückgängig (LLH-1924, ADR-0055); hinter dem Trenner zuletzt.
            disabled: belegungLaeuft,
          },
        ]
      : []),
    ...(bearbeitbar
      ? [{ key: 'storno', label: 'Platz löschen', icon: <IconMuelleimer />, danger: true }]
      : []),
  ];
  const kopf = [...zuweisen, ...verbleib, ...anfordern, ...person, ...rueckweg];
  // Zeilenform: der Trenner steht nur hinter „zuweisen", Verbleib und Rückweg gehen bündig in die
  // Verfügbarkeiten über (von den Zeilen-Tests gepinnt).
  const kopfMitTrenner = karte
    ? kopf.length > 0
      ? [...kopf, trenner]
      : []
    : [
        ...zuweisen,
        ...(zuweisen.length > 0 ? [trenner] : []),
        ...verbleib,
        ...anfordern,
        ...rueckweg,
      ];
  return [
    ...kopfMitTrenner,
    ...VERFUEGBARKEIT_EINTRAEGE,
    ...(gefahr.length > 0 ? [trenner, ...gefahr] : []),
  ];
}

// Die vier Aktionsknöpfe der Platzkarte tragen die kleine Größe und stehen deshalb in der
// Schuldliste von `components/dichte.guard.test.ts`. Das ist keine Unterschreitung: gerendert
// werden sie nur in `kompakt`, wo 24 px der Boden sind (siehe `platzBedienform`); in den
// Berührungsstufen trägt das Kartenmenü ihre Aktionen. Die Karte darf nicht wachsen, weil SCHRITT_Y
// = 120 im Backend sitzt.
//
// Prop-Literal und Token-Name stehen bewusst nicht ausgeschrieben: Gate 4 zählt beide repo-weit.

function personLabel(person: Person): string {
  const nr = registrierAnzeige(person.registrier_nr);
  return person.name ? `${nr} · ${person.name}` : `${nr} · unbekannt`;
}

/** Der Titel der Marke auf der Platzkarte: dazu die Herkunft „gespielt“ (LLH-2719). */
function personTitel(person: Person): string {
  return person.played_by
    ? `${personLabel(person)} · gespielt · ${person.played_by}`
    : personLabel(person);
}

interface PersonenkartenProps {
  person: Person | undefined;
  kompakt?: boolean;
  /**
   * Test-Marke an der gerenderten Personenmarke, nur vom DragOverlay gesetzt: ohne sie ist „der
   * Drag läuft wirklich" in Playwright nicht behauptbar.
   */
  testId?: string;
}
function Personenkarte({ person, kompakt, testId }: PersonenkartenProps) {
  const { token, rollen } = useRollen();
  if (!person) return null;
  /*
   * Personenmarke statt antd-`Tag`: Radius 0, Haarlinie, Grund `flaeche2`, Registriernummer Mono.
   * Die Höhe ist dichteunabhängig (wie antds Tag: `fontSizeSM` × `lineHeightSM` + 2 px Rahmen),
   * weil die belegte Platzkarte diesen Streifen mit 24 px einplant. Kein Bedienziel: Klick und Zug
   * trägt `PersonenkarteDrag`. `data-lfh="personenkarte"` ist die Marke der e2e-Specs.
   *
   * Vorn steht die Sichtung (LLH-1135, BBK: umrandetes Farbfeld plus Wort, `SichtungsTag` in der
   * kompakten Form, nicht höher als die Schriftzeile); sie kürzt nie. Auf der Platzkarte endet der
   * Name mit „…“; in den Listen bricht er um und steht ungekürzt (LLH-1332, Spec `uhs-grundriss`,
   * „Name in der schmalen Spalte“), die Wartezeit steht dort in der zweiten Zeile (`PersonenSpalte`).
   */
  const nr = registrierAnzeige(person.registrier_nr);
  const style: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: kompakt ? 'center' : 'flex-start',
    gap: token.paddingXS,
    maxWidth: kompakt ? 124 : '100%',
    // In Listen polstert die Hülle (`markenZielStil`); nur auf der Platzkarte trägt die Marke ihren
    // Abstand selbst.
    margin: kompakt ? 2 : 0,
    paddingInline: token.paddingXS,
    border: `1px solid ${rollen.linie}`,
    borderRadius: 0,
    background: rollen.flaeche2,
    color: rollen.text2,
    fontSize: token.fontSizeSM,
    lineHeight: `${Math.round(token.fontSizeSM * token.lineHeightSM)}px`,
    // `kompakt` (auf der Platzkarte): einzeilig mit Ellipsis, damit die absolut positionierte Karte
    // unabhängig von der Namenslänge ihre Höhe hält.
    whiteSpace: kompakt ? 'nowrap' : 'normal',
    overflow: 'hidden',
    verticalAlign: 'top',
  };
  return (
    <span
      data-lfh="personenkarte"
      data-testid={testId}
      style={style}
      title={kompakt ? personTitel(person) : undefined}
    >
      <span style={{ flex: 'none', whiteSpace: 'nowrap', display: 'inline-flex' }}>
        <SichtungsTag kategorie={person.aktuelle_sichtung ?? null} form="kompakt" />
      </span>
      {/* Leerzeichen für den zugänglichen Namen; im Flex-Behälter zeichnet es nicht. */}{' '}
      <span
        style={
          kompakt
            ? { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }
            : { minWidth: 0, overflowWrap: 'anywhere' }
        }
      >
        <span style={{ ...monoStil(token.fontSizeSM), whiteSpace: 'nowrap' }}>{nr}</span>
        {/* `||` wie in `personLabel`: ein leerer Name ist „unbekannt“, nicht „R-007 · “. */}
        <Kette>{' · '}</Kette>
        {person.name || 'unbekannt'}
      </span>
    </span>
  );
}

/**
 * „Offline vorgemerkt“ an der Person (LLH-1138, `frontend/src/offline/AGENTS.md`, „Was vorgemerkt
 * ist, kennt der Server noch nicht“): ein vorgemerkter Verbleib lässt die Person stehen, wo sie
 * steht, bis der Abgleich sendet. Ohne den Hinweis am Ort erfasste jemand ihn ein zweites Mal.
 */
function VerbleibVorgemerkt() {
  const { token, rollen } = useRollen();
  return (
    <span
      data-lfh="verbleib-vorgemerkt"
      style={{ fontSize: token.fontSizeSM, color: rollen.text2, whiteSpace: 'nowrap' }}
    >
      Offline vorgemerkt
    </span>
  );
}

/** „RTW unterwegs“ an der Person (LLH-1573, design.md D4); nichts ohne laufende Anforderung. */
function RettungsmittelMarke({ person }: { person: Person }) {
  const marke = rettungsmittelMarke(person.rettungsmittel);
  if (!marke) return null;
  return (
    <span data-lfh="rettungsmittel-marke">
      <Status
        groesse="klein"
        ton={person.rettungsmittel?.status === 'eingetroffen' ? 'normal' : 'achtung'}
        wort={marke}
      />
    </span>
  );
}

/**
 * Wartezeit „12 min“ im Takt der vollen Minute (`useMinutenTakt`), Mono; der Beginn steht als
 * taktische Zeit im Titel (LLH-1135). Eigene Komponente, damit nur sie im Minutentakt zeichnet.
 */
function Wartezeit({ seit, vorwort }: { seit: string; vorwort?: string }) {
  const jetzt = useMinutenTakt();
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const minuten = wartezeitMinuten(seit, jetzt);
  if (minuten == null) return null;
  return (
    <span
      data-lfh="wartezeit"
      title={`seit ${zeitKurz(seit, konventionen)}`}
      style={{ flex: 'none', fontSize: token.fontSizeSM, color: rollen.text2 }}
    >
      {vorwort && `${vorwort} `}
      <span style={monoStil(token.fontSizeSM)}>{dauer(minuten)}</span>
    </span>
  );
}

function PersonenkarteDrag({
  person,
  disabled,
  kompakt,
  onOeffnen,
  keinZiel,
}: {
  person: Person;
  disabled: boolean;
  kompakt?: boolean;
  onOeffnen?: (personId: number) => void;
  /**
   * Die Marke liegt in einem Auslöser, der selbst das Ziel ist (Kartenform). `useDraggable` setzt
   * `role="button"` und `tabIndex` auch bei `disabled` — ohne diese Rücknahme stünde ein
   * fokussierbarer Knopf im Knopf (axe `nested-interactive`), und Enter/Leertaste startete einen
   * Tastatur-Zug. Die Zeiger-Listener bleiben; den Tastaturweg zurück trägt der Menüeintrag „Zurück
   * in den Wartebereich".
   */
  keinZiel?: boolean;
}) {
  // Kein Inline-`transform`: die gezogene Karte rendert als DragOverlay. Ein transformierter
  // Originalknoten vergrößerte die Scroll-Region seiner overflow:auto-Spalte.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `person-${person.id}`,
    data: { kind: 'person', personId: person.id },
    disabled,
  });
  const { token } = theme.useToken();
  const nurOeffnen = disabled && onOeffnen !== undefined;
  // Ein Klick ohne 5-px-Bewegung (PointerSensor) öffnet den Detail-Drawer; ein echter Drag
  // unterdrückt den nativen Click. In Listen ist die Hülle das Bedienziel und misst die Steuerhöhe
  // der Stufe (LFH-970, U72); auf der Platzkarte (`kompakt`) bleibt sie im 24-px-Streifen.
  const style: React.CSSProperties = {
    ...(kompakt ? {} : markenZielStil(token)),
    cursor: disabled ? 'pointer' : 'grab',
    opacity: isDragging ? 0.4 : undefined,
  };
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      {...(keinZiel
        ? {
            role: undefined,
            tabIndex: -1,
            'aria-disabled': undefined,
            'aria-pressed': undefined,
            'aria-roledescription': undefined,
            'aria-describedby': undefined,
          }
        : nurOeffnen
          ? {
              // Ohne Zug (kein Schreibrecht, laufende Belegung) bleibt die Hülle das Ziel „Person
              // öffnen“: dnd-kits `aria-disabled` meldete sie der Hilfstechnik als gesperrt, und
              // ohne Zug-Listener öffnete die Tastatur nichts (LFH-970).
              'aria-disabled': undefined,
              'aria-roledescription': undefined,
              'aria-describedby': undefined,
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onOeffnen?.(person.id);
              },
            }
          : {})}
      style={style}
      onClick={onOeffnen ? () => onOeffnen(person.id) : undefined}
    >
      <Personenkarte person={person} kompakt={kompakt} />
    </div>
  );
}

interface PlatzKarteProps {
  platz: UhsPlatz;
  /** Einpassfaktor der Fläche (LLH-1940): streckt Lage und Größe, nicht den Inhalt. */
  faktor?: number;
  belegtVon: Person | undefined;
  schreibgeschuetzt: boolean;
  /**
   * Eine Belegungs-Mutation läuft. Bewusst getrennt von `schreibgeschuetzt`: das ist ein
   * dauerhafter Rechtezustand und nimmt Bedienelemente aus dem Baum; dieser hier ist transient und
   * darf das nicht — ein Portal-Overlay stirbt mit seinem Auslöser, ein offenes Platzmenü ginge
   * verloren (LFH-457). Gesperrt werden nur die Wege, die eine zweite Belegung anstoßen würden.
   */
  belegungLaeuft: boolean;
  /**
   * Ohne Schreibrecht in Personen (LLH-2282): keine Person zuweisen, ziehen, zurückweisen oder
   * ihren Verbleib erfassen. Anders als `schreibgeschuetzt` bleiben Verfügbarkeit und Platz.
   */
  belegungGesperrt?: boolean;
  bearbeitbar: boolean;
  onVerfuegbarkeit: (v: Verfuegbarkeit) => void;
  onAustritt: () => void;
  onTransport: () => void;
  onStorno: () => void;
  onOeffnen: (personId: number) => void;
  onZuweisen: () => void;
  /** Niemand ist zuweisbar: „Patient zuweisen" im Menü gesperrt mit Grund. */
  niemandWartet?: boolean;
  /** Nur gesetzt, wenn der Platz belegt ist — sonst gibt es nichts zurückzustellen. */
  onZurueckInWartebereich?: () => void;
  /**
   * Eine Aktion an diesem Platz wurde abgelehnt. Der Grund steht über der Fläche (die Karte hat
   * keinen Platz für einen Satz), die Karte trägt die Marke `data-fehler`.
   */
  abgelehnt?: boolean;
  /** Der Verbleib der belegenden Person ist ohne Netz vorgemerkt (LLH-1138). */
  verbleibVorgemerkt?: boolean;
  /** Nur gesetzt, wenn für die belegende Person angefordert werden darf (LLH-1573). */
  onRettungsmittel?: () => void;
}

function PlatzKarte({
  platz,
  belegtVon,
  schreibgeschuetzt,
  belegungLaeuft,
  belegungGesperrt = false,
  bearbeitbar,
  onVerfuegbarkeit,
  onAustritt,
  onTransport,
  onStorno,
  onOeffnen,
  onZuweisen,
  niemandWartet,
  onZurueckInWartebereich,
  abgelehnt = false,
  verbleibVorgemerkt = false,
  onRettungsmittel,
  faktor = 1,
}: PlatzKarteProps) {
  // Die Platzkarte ist Drop-Target (Personen zuweisen) und — nur im Bearbeiten-Modus — Drag-Source
  // (Layout verschieben).
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
  } = useDraggable({
    id: `platz-${platz.id}`,
    data: { kind: 'platz', platzId: platz.id },
    disabled: !bearbeitbar,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `drop-platz-${platz.id}`,
    data: { kind: 'platz', platzId: platz.id, uhsId: platz.uhs_id },
  });
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const bedienform = platzBedienform(token);
  const karte = bedienform.form === 'karte';
  // Kontrolliert, weil drei Wege öffnen (Klick, Enter/Leertaste über `aufTaste`) und die Menüwahl
  // schließt. Gemerkt wird, in welchem Belegungszustand das Menü geöffnet wurde: ändert ein
  // Live-Update die Belegung, bauten sich die Einträge unter dem Finger um — das Menü ist dann zu,
  // abgeleitet statt per Effekt. Der Kartenknopf trägt ein `aria-label`, seine Kinder sind damit
  // präsentational; Belegung und Verfügbarkeit hängen deshalb als Beschreibung daran.
  const beschreibungsId = useId();
  const belegungsSchluessel = belegtVon ? `belegt:${belegtVon.id}` : 'frei';
  const [offenBei, setOffenBei] = useState<string | null>(null);
  // Den gemerkten Zustand beim Wechsel verwerfen, nicht nur vergleichen: sonst öffnete ein
  // Rücksprung (Rollback nach 409) das Menü von selbst wieder. Zurückgesetzt während des Renderns.
  if (offenBei !== null && offenBei !== belegungsSchluessel) setOffenBei(null);
  const menueOffen = offenBei === belegungsSchluessel;
  const setMenueOffen = (offen: boolean) => setOffenBei(offen ? belegungsSchluessel : null);
  // Läuft ein Zug, gehört die Tastatur dnd-kit: es beendet den Zug an `document`, der Handler an
  // der Karte läuft vorher und öffnete sonst zusätzlich das Menü.
  const zugLaeuft = useDndContext().active !== null;
  const setRef = (n: HTMLDivElement | null) => {
    setDragRef(n);
    setDropRef(n);
  };
  // Klick-Ersatzweg für den Drag: die ganze Karte nimmt einen Patienten an. Nur unbelegt (ein
  // belegter Platz trägt eigene Klickziele) und nicht im Bearbeiten-Modus (dort gehört der Klick
  // dem Layout-Zug). Die Verfügbarkeit wird bewusst nicht geprüft — das Drop-Target tut es auch
  // nicht, und ein Ersatzweg darf nicht strenger sein als die Geste.
  const zuweisbar = !schreibgeschuetzt && !belegungGesperrt && !bearbeitbar && !belegtVon;
  // Während einer Belegung sind „Patient zuweisen" und „Zurück in den Wartebereich" gesperrt, nicht
  // entfernt: ein Eintrag, der aus dem offenen Menü verschwände, verschöbe die Liste unter dem
  // Cursor (bei `autoFocus` fiele der Fokus auf `<body>`). Der Wurzelklick hat keinen sichtbaren
  // Sperrzustand; er ruht.
  const zuweisenGesperrt = belegungLaeuft;
  // Eine abgelehnte Aktion färbt den Rand in `colorError` (eine Farbe, Gefahr gewinnt): der Grund
  // steht über der Fläche, die Karte zeigt, wo. Die Verfügbarkeit nennt dann ihr Tag.
  const randFarbe = abgelehnt
    ? token.colorError
    : rollenFarbe(verfuegbarkeitVertrag[platz.verfuegbarkeit].rolle, token);
  const style: React.CSSProperties = {
    position: 'absolute',
    // Lage und Größe mit dem Einpassfaktor gestreckt (LLH-1940); Rand, Polster und Inhalt nicht.
    left: (platz.pos_x ?? 10) * faktor,
    top: (platz.pos_y ?? 10) * faktor,
    width: PLATZ_KARTE_BREITE * faktor,
    // Feste Höhe + overflow:hidden: die Kartengröße ist invariant gegen Belegung, Titelumbruch und
    // Tag-Anzahl, alle Karten bleiben unter dem gestreckten Raster-Zeilenabstand (120 px × Faktor).
    height: PLATZ_KARTE_HOEHE * faktor,
    overflow: 'hidden',
    boxSizing: 'border-box',
    cursor: bearbeitbar ? 'grab' : zuweisbar || (karte && belegtVon) ? 'pointer' : 'default',
    // Rand und Polsterung aus den Konstanten: `AKTIONSZEILE_BREITE` rechnet mit genau diesen
    // Werten.
    border: `${PLATZ_KARTE_RAND}px solid ${randFarbe}`,
    // Belegt: Fläche `bedienFlaeche` + „belegt"-Tag; „frei" und „belegt" schließen sich aus, andere
    // Verfügbarkeiten bleiben sichtbar. Nur Farbe und Ecke kommen aus dem Neuentwurf — Höhe, Rand
    // und Polsterung bleiben an die Konstanten gebunden. Das Drop-Ziel ist die Auswahlfläche
    // (`colorPrimaryBg` = `auswahlFlaeche`, LFH-984), eine eigene Rolle neben `bedienFlaeche`.
    background: isOver ? token.colorPrimaryBg : belegtVon ? rollen.bedienFlaeche : rollen.flaeche,
    padding: PLATZ_KARTE_POLSTER,
    borderRadius: 0,
    transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
  };
  // Menüinhalt aus einer Ableitung für beide Formen (`platzMenueEintraege`). Verfügbarkeit ändern
  // steht auch außerhalb des Bearbeiten-Modus im Menü, „Platz löschen" nur darin.
  const menueEintraege = platzMenueEintraege({
    form: bedienform.form,
    belegt: Boolean(belegtVon),
    zuweisbar,
    wartebereich: Boolean(onZurueckInWartebereich),
    bearbeitbar,
    belegungLaeuft,
    niemandWartet,
    rettungsmittel: onRettungsmittel != null,
    belegen: !belegungGesperrt,
  });
  const waehle = (key: string) => {
    if (key === 'zuweisen') onZuweisen();
    else if (key === 'verbleib') onTransport();
    else if (key === 'rettungsmittel') onRettungsmittel?.();
    else if (key === 'person') {
      if (belegtVon) onOeffnen(belegtVon.id);
    } else if (key === 'wartebereich') onZurueckInWartebereich?.();
    else if (key === 'zurueckweisen') onAustritt();
    else if (key === 'storno') onStorno();
    else onVerfuegbarkeit(key as Verfuegbarkeit);
  };
  const menu = {
    items: menueEintraege,
    autoFocus: true,
    // Zeilenform: das Dropdown rendert im Portal, sein Klick steigt aber im Komponentenbaum auf und
    // erreichte den Wurzel-onClick der Karte. Ein `domEvent.stopPropagation()` hier kommt zu spät;
    // wirksam ist der `click`-Riegel an der Aktionszeile unten. Wer den Auslöser von dort
    // wegbewegt, nimmt den Riegel mit.
    onClick: ({ key }: { key: string }) => {
      setMenueOffen(false);
      waehle(key);
    },
  };
  // „frei" und „belegt" widersprechen sich; echte Sonderzustände bleiben auch belegt sichtbar.
  const zeigeVerfTag = !(belegtVon && platz.verfuegbarkeit === 'frei');
  // dnd-kit-Drag-Props nur im Bearbeiten-Modus spreizen: sonst setzt `useDraggable` (disabled)
  // `role="button"` + `aria-disabled="true"`, und der ganze Teilbaum gilt als deaktiviert.
  const dragProps = bearbeitbar ? { ...attributes, ...listeners } : {};

  // ── Kartenform: die ganze Karte ist das eine Ziel ── Ohne Schreibrecht gibt es kein Menü: belegt
  // öffnet der Tipp direkt die Person (ein Menü mit einem Eintrag wäre ein Umweg), unbelegt ist die
  // Karte kein Ziel.
  const kartenMenue = karte && !schreibgeschuetzt;
  const kartenPerson = karte && schreibgeschuetzt && belegtVon ? belegtVon : undefined;
  const kartenAktion = kartenMenue
    ? () => setMenueOffen(true)
    : kartenPerson
      ? () => onOeffnen(kartenPerson.id)
      : undefined;
  // Enter öffnet immer. Die Leertaste nur außerhalb des Bearbeiten-Modus: dort startet sie den
  // Layout-Zug (KeyboardSensor). Enter wird deshalb nicht an dnd-kit durchgereicht, sonst liefen
  // Menü und Zug gleichzeitig los.
  const aufTaste = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const oeffnet = e.key === 'Enter' || (e.key === ' ' && !bearbeitbar);
    if (kartenAktion && oeffnet && !zugLaeuft && e.target === e.currentTarget) {
      e.preventDefault();
      kartenAktion();
      return;
    }
    listeners?.onKeyDown?.(e);
  };
  const kartenZiel = kartenAktion
    ? {
        role: 'button',
        tabIndex: 0,
        'aria-label': kartenMenue
          ? `Aktionen zu ${platz.bezeichnung}`
          : `${platz.bezeichnung}: Person öffnen`,
        ...(kartenMenue ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': menueOffen } : {}),
        'aria-describedby': `${beschreibungsId}-status ${beschreibungsId}-belegung`,
        onKeyDown: aufTaste,
        // Im Menü-Fall öffnet der Dropdown-Auslöser selbst; ein eigener onClick riefe dasselbe
        // zweimal.
        onClick: kartenMenue ? undefined : kartenAktion,
      }
    : {};

  const knoten = (
    <div
      ref={setRef}
      data-testid="platz-karte"
      data-darueber={isOver ? 'ja' : undefined}
      data-fehler={abgelehnt ? 'true' : undefined}
      style={style}
      {...dragProps}
      {...(karte
        ? kartenZiel
        : { onClick: zuweisbar && !zuweisenGesperrt ? onZuweisen : undefined })}
    >
      {/* Titel: max. 2 Zeilen, dann Ellipsis. Feste maxHeight, damit ein Umbruch die Karte nicht
          vergrößert. */}
      <Typography.Text
        strong
        title={platz.bezeichnung}
        style={{
          display: '-webkit-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 2,
          overflow: 'hidden',
          ...schriftStil('textKlein'),
          lineHeight: '15px',
          maxHeight: 30,
          // Silbengrenzen statt Wortbruch ohne Trennstrich (LLH-1793).
          ...WORTUMBRUCH_STIL,
        }}
      >
        {platz.bezeichnung}
      </Typography.Text>
      {/* Status-Tags: eine Zeile, kein Umbruch (feste Höhe). */}
      <div
        id={`${beschreibungsId}-status`}
        style={{ height: 24, overflow: 'hidden', whiteSpace: 'nowrap' }}
      >
        {zeigeVerfTag && <Status darstellung={verfuegbarkeitVertrag[platz.verfuegbarkeit]} />}
        {/* Vorgemerkt statt „belegt“: beides fasst die Zeile nicht, belegt zeigen schon Fläche
            und Personenmarke. */}
        {belegtVon && verbleibVorgemerkt ? (
          <VerbleibVorgemerkt />
        ) : belegtVon && rettungsmittelMarke(belegtVon.rettungsmittel) ? (
          // Angefordertes Rettungsmittel (LLH-1573, design.md D4) statt „belegt“: belegt zeigen
          // schon Fläche und Personenmarke.
          <RettungsmittelMarke person={belegtVon} />
        ) : belegtVon?.played_by ? (
          // Von der gespielten UHS der Übung aufgenommen (LLH-2719), ebenso statt „belegt“.
          <GespieltMarke rolle={belegtVon.played_by} />
        ) : (
          belegtVon && <Status groesse="klein" ton="bedien" wort="belegt" />
        )}
      </div>
      {/* Belegung: feste Höhe, auch wenn leer. Die belegte Person ist ziehbar (→ Wartebereich
          oder Transport), im Bearbeiten-Modus nicht. In der Reiterform ist der Rückweg per Drag
          unmöglich (anderer Reiter), der Menüeintrag „Zurück in den Wartebereich" trägt ihn. In
          der Kartenform ist die Marke kein eigenes Klickziel: ihr Klick steigt zur Karte auf und
          öffnet das Menü; der Zug bleibt. */}
      <div id={`${beschreibungsId}-belegung`} style={{ height: 24, overflow: 'hidden' }}>
        {belegtVon && (
          <PersonenkarteDrag
            person={belegtVon}
            disabled={schreibgeschuetzt || belegungGesperrt || belegungLaeuft || bearbeitbar}
            kompakt
            onOeffnen={karte ? undefined : onOeffnen}
            keinZiel={karte}
          />
        )}
      </div>
      {/* Aktionszeile als direkte Icon-Buttons, nur in der Zeilenform (kompakt).

          Der `click`-Riegel der Karte sitzt hier, einmal am Container: die Knöpfe stoppen nur
          `pointerdown` (gegen den Drag-Start), das hält den `click` nicht auf. Der Container
          fängt die direkten Knöpfe und das Dropdown-Menü, dessen Portal-Klick hier durchläuft —
          sonst öffnete jeder Aktionsklick zusätzlich den Zuweisungsdialog. */}
      {bedienform.form === 'zeile' && (
        <div
          style={{ display: 'flex', gap: bedienform.abstand, height: 24, alignItems: 'center' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Gesperrt, nicht entfernt, solange eine Belegung läuft: das optimistische Update
              setzt die Person sofort auf diese Karte, beide Knöpfe gingen auf dieselbe Person
              und denselben Endpunkt wie die laufende Mutation. */}
          {belegtVon && !schreibgeschuetzt && !belegungGesperrt && (
            <>
              <Tooltip title="Verbleib / Entlassung erfassen">
                {/* stopPropagation: sonst startet eine kleine Mausbewegung beim Klick einen Drag. */}
                <Button
                  size="small"
                  aria-label="Verbleib / Entlassung erfassen"
                  icon={<IconAuto />}
                  disabled={belegungLaeuft}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onTransport}
                />
              </Tooltip>
              <Tooltip title="zurückweisen">
                <Button
                  size="small"
                  aria-label="zurückweisen"
                  icon={<IconAbmelden />}
                  disabled={belegungLaeuft}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onAustritt}
                />
              </Tooltip>
            </>
          )}
          {/* Primäraktion direkt: ein nicht-freier Platz wird per Klick frei (z. B. Aufbereitung
              abgeschlossen), auch außerhalb des Bearbeiten-Modus. */}
          {!schreibgeschuetzt && platz.verfuegbarkeit !== 'frei' && (
            <Tooltip title="als frei markieren">
              <Button
                size="small"
                aria-label="als frei markieren"
                icon={<IconHakenKreis />}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onVerfuegbarkeit('frei')}
              />
            </Tooltip>
          )}
          {/* Weitere Platz-Aktionen (Verfügbarkeit, im Bearbeiten-Modus auch Löschen). */}
          {!schreibgeschuetzt && (
            <Dropdown menu={menu} trigger={['click']}>
              {/* Zeilenkennung im Namen: sonst lieferten n Plätze n gleichnamige Knöpfe. */}
              <Button
                size="small"
                type="text"
                aria-label={`Platzaktionen zu ${platz.bezeichnung}`}
                onPointerDown={(e) => e.stopPropagation()}
              >
                …
              </Button>
            </Dropdown>
          )}
        </div>
      )}
    </div>
  );
  if (!kartenMenue) return knoten;
  // Kartenform mit Menü: die Karte selbst ist der Auslöser, die Einträge messen `controlHeight`.
  // Ein belegter Platz trägt im Handschuh-Betrieb rund 600 px Menü — mehr, als über oder unter der
  // Karte Platz hat. `shiftY` schiebt es ins Fenster (es darf die Karte überdecken), die
  // Höhengrenze mit eigenem Scroll fängt noch niedrigere Fenster ab.
  return (
    <Dropdown
      menu={{
        ...menu,
        style: { maxHeight: 'calc(100dvh - 16px)', overflowY: 'auto' },
      }}
      autoAdjustOverflow={MENUE_UEBERLAUF}
      // Fokus beim Öffnen auf den ersten Eintrag: erst `autoFocus` am Dropdown setzt ihn ins Menü,
      // `menu.autoFocus` allein ließ ihn auf der Karte.
      autoFocus
      trigger={['click']}
      open={menueOffen}
      onOpenChange={(offen) => setMenueOffen(offen)}
    >
      {knoten}
    </Dropdown>
  );
}

/** Schlüssel der Schleuse: stabil, damit `useZuflussSchleuse` nicht je Render neu friert. */
const personSchluessel = (p: Person) => p.id;

/** Schmale Personen-Liste als Spalten-Karte (links: Eingang/Wartebereich). */
function PersonenSpalte({
  titel,
  personen,
  schreibgeschuetzt,
  belegungLaeuft,
  droppableId,
  leerText,
  onOeffnen,
  onVerbleib,
  fehler,
  wartetSeitVon,
  schleuse = false,
  vorgemerkt,
}: {
  titel: string;
  personen: Person[];
  schreibgeschuetzt: boolean;
  /** Belegung läuft — sperrt den Drag, ohne Bedienelemente abzuhängen. */
  belegungLaeuft: boolean;
  droppableId?: string;
  leerText: string;
  onOeffnen: (personId: number) => void;
  /**
   * Verbleib erfassen aus der Liste heraus: `onDragEnd` nimmt `kind === 'transport'` von jeder
   * Person entgegen, `drop-transport` liegt in der Reiterform aber in einem anderen Reiter, und die
   * direkten Verbleib-Knöpfe gibt es nur an belegten Plätzen. Ohne diesen Weg bekäme eine Person im
   * Wartebereich auf schmalem Schirm keinen Verbleib.
   *
   * Nicht gesetzt heißt „kein Schreibrecht" — der Auslöser wird dann gar nicht gerendert: ein
   * Verbleib ohne Schreibrecht ist keine Aktion, ein gesperrter Knopf kostete nur Platz.
   */
  onVerbleib?: (person: Person) => void;
  /** Grund einer abgelehnten Ablage in dieser Spalte (Ziehen in den Wartebereich). */
  fehler?: ZeilenGrund | null;
  /**
   * Beginn der Wartezeit je Person (LLH-1135); gesetzt, steht „wartet 12 min“ in der zweiten
   * Zeile. Sonst steht dort die Zeit seit der Erfassung (LLH-1332).
   */
  wartetSeitVon?: (person: Person) => string | null;
  /**
   * Die Liste ist nach Dringlichkeit sortiert und hält ihre Folge, solange Zeiger oder Fokus darin
   * sind (`frontend/AGENTS.md`, „Live-Updates springen nicht unter dem Cursor“; Bedingungen aus
   * `components/useZuflussSchleuse.ts`, dieselben wie in der `Datensicht`). Danach sortiert sie neu.
   * Neue stehen solange hinten (`gehalteneFolge`), Entfallene gehen sofort.
   */
  schleuse?: boolean;
  /** Personen mit ohne Netz vorgemerktem Verbleib (LLH-1138): die Zeile sagt es. */
  vorgemerkt?: ReadonlySet<number>;
}) {
  // Optionales Drop-Target (Wartebereich nimmt Personen ohne Platz auf).
  const drop = useDroppable({
    id: droppableId ?? `nodrop-${titel}`,
    data: { kind: 'inbox' },
    disabled: !droppableId,
  });
  const { token } = theme.useToken();
  const wurzel = useRef<HTMLDivElement | null>(null);
  const zufluss: ZuflussSteuerung<Person> = useZuflussSteuerung<Person>();
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen: personen,
    schluessel: personSchluessel,
    aktiv: schleuse,
    mitGerippe: false,
    wurzel,
  });
  const gezeigt =
    zufluss.stand.art === 'gefroren'
      ? gehalteneFolge(zufluss.stand.folge, personen, personSchluessel)
      : personen;
  const { setNodeRef: setDropRef } = drop;
  const listeRef = useCallback(
    (el: HTMLDivElement | null) => {
      wurzel.current = el;
      if (droppableId) setDropRef(el);
    },
    [droppableId, setDropRef],
  );
  return (
    <Paneel
      titel={titel}
      ueberschrift="h3"
      meta={personen.length}
      koerperPolster
      style={{ background: droppableId && drop.isOver ? token.colorPrimaryBg : undefined }}
    >
      {/* Zeilen- und Knopfabstand aus der Dichte-Staffel (`marginXS`), nicht fest 4 px: neben einem
          72-px-Handschuhknopf wäre das kein Abstand. */}
      <div
        ref={listeRef}
        data-darueber={droppableId && drop.isOver ? 'ja' : undefined}
        {...(schleuse ? bereich : {})}
        style={{ minHeight: 48, display: 'flex', flexDirection: 'column', gap: token.marginXS }}
      >
        {gezeigt.map((p) => {
          const wartet = wartetSeitVon?.(p);
          return (
            /* Zwei Zeilen (LLH-1332, Spec `uhs-grundriss`, „Personenzeile“): oben die Marke über
               die volle Spaltenbreite — Sichtung, Kennung und Name lesen sich ungekürzt —, unten
               Wartezeit bzw. Zeit seit der Erfassung und „Verbleib“. Vorher teilte sich die Marke
               die 240-px-Zeile mit dem Wortknopf und endete nach der Kennung mit „…“. */
            <div
              key={p.id}
              data-testid="personen-zeile"
              style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
            >
              <PersonenkarteDrag
                person={p}
                disabled={schreibgeschuetzt || belegungLaeuft}
                onOeffnen={onOeffnen}
              />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: token.marginXS,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: token.marginXS,
                    minWidth: 0,
                  }}
                >
                  {wartet ? (
                    <Wartezeit seit={wartet} vorwort="wartet" />
                  ) : (
                    <Wartezeit seit={p.erfasst_at} vorwort="erfasst vor" />
                  )}
                  {vorgemerkt?.has(p.id) && <VerbleibVorgemerkt />}
                  <RettungsmittelMarke person={p} />
                  {/* Von der gespielten UHS der Übung aufgenommen (LLH-2719). */}
                  <GespieltMarke rolle={p.played_by} />
                </span>
                {/* Geschwisterknoten der Drag-Karte, nicht ihr Kind: so hängt der Auslöser in
                    keinem klickbaren Vorfahren und braucht keinen `stopPropagation`-Riegel. Ein
                    antd-`Button` ohne `size` erbt `controlHeight`. Das Wort steht sichtbar, kein
                    Tooltip: auf Touch gibt es keinen, und ein Auto-Symbol allein las sich als
                    Statusmarke (LFH-970, U73). Der Name trägt die Zeilenkennung und beginnt mit
                    dem sichtbaren Wort; das Icon steckt in einer `aria-hidden`-Hülle, weil
                    antd-Icons ein eigenes englisches `aria-label` mitbringen. */}
                {onVerbleib && (
                  <Button
                    aria-label={`Verbleib / Entlassung erfassen — ${personLabel(p)}`}
                    icon={
                      <span aria-hidden="true">
                        <IconAuto />
                      </span>
                    }
                    style={{ flexShrink: 0 }}
                    onClick={() => onVerbleib(p)}
                  >
                    Verbleib
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        {personen.length === 0 && <Textstufe ton="gedaempft">{leerText}</Textstufe>}
        {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
      </div>
    </Paneel>
  );
}

/**
 * Rechte Spalte „Unterwegs“ (LLH-1332, Spec `uhs-grundriss`): aus dieser UHS heraus im
 * Eigentransport, Übergabe noch nicht quittiert. Wer an ein fremdes Rettungsmittel übergeben ist,
 * ist abgeschlossen und steht hier nicht. Drop-Target: eine Person hierher ziehen öffnet die
 * Verbleib-Maske mit der Art Transport.
 */
function UnterwegsSpalte({
  personen,
  leerText,
  belegungen,
  schreibgeschuetzt,
  belegungLaeuft,
  onOeffnen,
  onUebergabe,
  vorgemerkt,
}: {
  personen: Person[];
  /** Text der leeren Liste; ohne Freigabe Personen der Grund (LLH-2247). */
  leerText: string;
  belegungen: UhsDetail['belegungen'];
  schreibgeschuetzt: boolean;
  belegungLaeuft: boolean;
  onOeffnen: (personId: number) => void;
  /** Nicht gesetzt heißt kein Schreibrecht: dann steht kein Auslöser da. */
  onUebergabe?: (person: Person) => void;
  /** Personen mit ohne Netz vorgemerktem Verbleib, etwa einer Übergabe: die Zeile sagt es. */
  vorgemerkt?: ReadonlySet<number>;
}) {
  // Das Drop-Target ruht während einer Belegung — nicht wegen derselben Mutation, sondern weil die
  // Quelle dann ohnehin nicht ziehbar ist und ein Ziel ohne Quelle eine Einladung ins Leere wäre.
  const gesperrt = schreibgeschuetzt || belegungLaeuft;
  const drop = useDroppable({
    id: 'drop-transport',
    data: { kind: 'transport' },
    disabled: gesperrt,
  });
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const jetzt = useMinutenTakt();
  return (
    <Paneel
      titel="Unterwegs"
      ueberschrift="h3"
      meta={personen.length}
      koerperPolster
      style={{ background: !gesperrt && drop.isOver ? token.colorPrimaryBg : undefined }}
    >
      <div
        ref={gesperrt ? undefined : drop.setNodeRef}
        data-darueber={!gesperrt && drop.isOver ? 'ja' : undefined}
        style={{ minHeight: 48, display: 'flex', flexDirection: 'column', gap: token.marginSM }}
      >
        {personen.map((p) => {
          const seit = ausgetretenSeit(p.id, belegungen);
          const minuten = seit ? wartezeitMinuten(seit, jetzt) : null;
          return (
            <div
              key={p.id}
              data-testid="unterwegs-zeile"
              style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
            >
              {/* Ein echter Knopf statt eines klickbaren `Tag` (`<span onClick>` ohne Rolle und
                  Tastaturweg). `type="link"` erbt die Steuerhöhe. */}
              <Button
                type="link"
                style={{
                  // Registriernummer und Name: Textschrift mit gleich breiten Ziffern.
                  ...schriftStil('textKlein'),
                  fontVariantNumeric: 'tabular-nums',
                  paddingInline: 0,
                  justifyContent: 'flex-start',
                  maxWidth: '100%',
                }}
                onClick={() => onOeffnen(p.id)}
              >
                {/* Die Sichtung auch hier (LLH-1135): jede Personenmarke im Grundriss trägt sie. */}
                <SichtungsTag kategorie={p.aktuelle_sichtung ?? null} form="kompakt" />{' '}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {personLabel(p)}
                </span>
              </Button>
              {/* Fahrzeug und Ziel aus der Kurzform des Servers („Eigentransport 1/83-1 → KH“). */}
              {p.aktueller_verbleib && (
                <Textstufe stufe="textKlein" ton="gedaempft">
                  {p.aktueller_verbleib}
                </Textstufe>
              )}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: token.marginXS,
                  color: rollen.text2,
                  fontSize: token.fontSizeSM,
                }}
              >
                {/* Die Priorität als neutrale Marke (LLH-1325, design.md D10); die Spalte
                    sortiert deshalb nicht neu. */}
                <PrioritaetMarke prioritaet={p.transport_prioritaet} />
                {seit && <Wartezeit seit={seit} vorwort="seit" />}
                {minuten != null && minuten >= UEBERGABE_OFFEN_AB_MIN && (
                  <Status darstellung={uebergabeOffen} />
                )}
                {vorgemerkt?.has(p.id) && <VerbleibVorgemerkt />}
              </div>
              {onUebergabe && (
                <Button
                  aria-label={`Übergabe quittieren — ${personLabel(p)}`}
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => onUebergabe(p)}
                >
                  Übergabe quittieren
                </Button>
              )}
            </div>
          );
        })}
        {personen.length === 0 && <Textstufe ton="gedaempft">{leerText}</Textstufe>}
      </div>
    </Paneel>
  );
}

/**
 * Rand der Fläche, hinter dem weitere Plätze liegen (LFH-970, U71): eine Kante in der Bedienfarbe
 * plus das Wort. Ohne Bedienung (`pointer-events: none`) und für Vorleser stumm: dort sind alle
 * Plätze ohnehin im Baum, der Hinweis gilt dem Auge.
 */
function UeberlaufKante({
  seite,
  abstand,
}: {
  seite: 'links' | 'rechts';
  /** Abstand zur Außenkante: der Rand der Fläche, rechts dazu eine senkrechte Bildlaufleiste. */
  abstand: number;
}) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const rechts = seite === 'rechts';
  return (
    <div
      aria-hidden="true"
      data-testid={`grundriss-ueberlauf-${seite}`}
      style={{
        position: 'absolute',
        top: 1,
        bottom: 1,
        [seite]: abstand,
        display: 'flex',
        // Oben: unten läge das Wort auf der waagerechten Bildlaufleiste.
        alignItems: 'flex-start',
        justifyContent: rechts ? 'flex-end' : 'flex-start',
        pointerEvents: 'none',
        boxShadow: innenkante(rollen.bedien, rechts ? -3 : 3),
      }}
    >
      <span
        style={{
          margin: token.marginXS,
          paddingInline: token.paddingXS,
          border: `1px solid ${rollen.linie}`,
          background: rollen.paneel,
          color: rollen.text2,
          fontSize: token.fontSizeSM,
          whiteSpace: 'nowrap',
        }}
      >
        {rechts ? 'weitere Plätze →' : '← weitere Plätze'}
      </span>
    </div>
  );
}

/** Einziges Feld des Klick-Zuweisungswegs. */
type ZuweisenWerte = { personId: number };

/** Eine Belegung: `platzId` null heißt Wartebereich. */
type Belegung = { personId: number; platzId: number | null };

/** Ort einer abgelehnten Aktion im Grundriss: ein Platz oder der Wartebereich. */
type PlatzOrt = number | 'warte';

/**
 * CSS-Filter des Plans (LFH-999, design.md D8). Im dunklen Thema mit `nacht_umkehren` erst
 * umkehren, dann dimmen: in umgekehrter Reihenfolge hellte „Helligkeit 40 %“ den Plan auf.
 * `hue-rotate(180deg)` hält die Farbtöne annähernd (Fluchtwege bleiben grün).
 */
export function planFilter(plan: UhsPlan, dunkel: boolean): string {
  const dimmen = `brightness(${plan.helligkeit}%) contrast(${plan.kontrast}%)`;
  return dunkel && plan.nacht_umkehren ? `invert(1) hue-rotate(180deg) ${dimmen}` : dimmen;
}

/** Höhe des Plans in Pixeln der Fläche: die Breite trägt das Seitenverhältnis des Bildes. */
export function planHoehe(plan: UhsPlan): number {
  return Math.round((plan.breite * plan.bild_hoehe) / plan.bild_breite);
}

/**
 * Plan unter den Platzkarten (LFH-999). Er trägt keine Information, die nicht auch in den Karten
 * steht: kein Zeiger, kein Vorlesen, nicht ziehbar. Das Bild hängt am sha256, ein Live-Ereignis
 * ohne neuen Plan lädt es nicht neu; die Object-URL gibt `erzeugeQueryClient` frei. Scheitert der
 * Abruf, bleibt die Fläche ohne Bild — die Plätze sind ohne Plan voll bedienbar.
 */
function PlanEbene({
  einsatzId,
  plan,
  faktor,
}: {
  einsatzId: number;
  plan: UhsPlan;
  /** Einpassfaktor der Fläche (LLH-1940): der Plan wächst mit den Karten. */
  faktor: number;
}) {
  const { dunkel, rollen } = useRollen();
  const bild = useQuery({
    queryKey: einsatzKeys.uhsPlanBild(einsatzId, plan.uhs_id, plan.sha256),
    queryFn: ({ signal }) => ladePlanBild(einsatzId, plan.uhs_id, plan.sha256, signal),
    staleTime: Infinity,
    retry: false,
  });
  // Am Spiegel kommt der Plan auf Abruf (LLH-1492, D8): „wird geholt“, und nach dem nächsten
  // Abgleich (neuer Stand des Kopfs) ein neuer Versuch.
  const wirdGeholt = bild.isError && isAnhangWirdGeholt(bild.error);
  const { abgleichTakt } = useSpiegelAusCache(einsatzId);
  const { refetch } = bild;
  useEffect(() => {
    if (wirdGeholt) void refetch();
  }, [abgleichTakt, wirdGeholt, refetch]);
  if (wirdGeholt) {
    return (
      <span
        data-lfh="uhs-plan-wird-geholt"
        style={{
          position: 'absolute',
          left: plan.x * faktor,
          top: plan.y * faktor,
          color: rollen.text2,
          pointerEvents: 'none',
        }}
      >
        Plan {WIRD_GEHOLT_WORT}
      </span>
    );
  }
  if (!bild.data) return null;
  return (
    <img
      data-testid="uhs-plan"
      src={bild.data}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{
        position: 'absolute',
        left: plan.x * faktor,
        top: plan.y * faktor,
        width: plan.breite * faktor,
        height: planHoehe(plan) * faktor,
        maxWidth: 'none',
        pointerEvents: 'none',
        userSelect: 'none',
        filter: planFilter(plan, dunkel),
      }}
    />
  );
}

type GrundrissReiter = 'flaeche' | 'warte' | 'transport';

/** Die Reiter des schmalen Grundrisses; die Fläche ist der Vorgabe-Reiter (siehe unten). */
const GRUNDRISS_REITER: readonly { wert: GrundrissReiter; label: string }[] = [
  { wert: 'flaeche', label: 'Fläche' },
  { wert: 'warte', label: 'Wartebereich' },
  { wert: 'transport', label: 'Unterwegs' },
];

export default function Grundriss({
  einsatzId,
  uhs,
  schreibgeschuetzt,
  platzBearbeitbar = true,
  belegungGesperrt = false,
}: {
  einsatzId: number;
  uhs: UhsDetail;
  schreibgeschuetzt: boolean;
  /**
   * Ohne Schreibrecht in Personen (LLH-2282): Belegen, Wechseln, Austragen und Verbleib ändern den
   * Aufenthalt einer Person, der Server fordert dafür `personen:write`. Diese Wege fehlen dann, der
   * Grund steht über der Fläche; Plätze und ihre Verfügbarkeit bleiben (sie gehören der UHS).
   */
  belegungGesperrt?: boolean;
  /**
   * Ob die Plätze selbst (anlegen, verschieben, löschen) bearbeitbar sind. Unabhängig vom
   * Schreibrecht: das UHS-Tablet belegt und meldet Verfügbarkeit, ändert aber den Grundriss
   * nicht (LFH-892, Scope-Matrix).
   */
  platzBearbeitbar?: boolean;
}) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  // Zeiger-Sensor mit 5-px-Aktivierungsdistanz (sonst löst jeder Klick einen Drag aus),
  // KeyboardSensor für Tastatur und Tests. `ZugPointerSensor` statt `PointerSensor`: sonst ging
  // der erste Klick nach einem Drag unter Last verloren, etwa aufs Platzmenü (LFH-519).
  const sensors = useSensors(
    useSensor(ZugPointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );
  // Gemessene Breite des Grundriss-Rahmens; ob drei Spalten passen, entscheidet sie zusammen mit
  // der Flächenbreite unten (Details am Rahmen-`div`). Keine Medienabfrage: Rail und Modulpanel
  // ziehen dem Fenster bis zu 270 px ab (LFH-970, U71). Gemessen wird im Callback-Ref, also vor dem
  // ersten Zeichnen; der Rahmen kippt nicht sichtbar um. Muster `components/FensterRahmen.tsx`.
  const [rahmenBreite, setRahmenBreite] = useState(0);
  const rahmenMessen = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const messen = () => setRahmenBreite(el.clientWidth);
    messen();
    const beobachter = new ResizeObserver(messen);
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, []);

  // Läuft die Fläche seitlich über (Reiterform am Handy, ein Platz weit rechts), zeigt ein Rand
  // mit Hinweis die Richtung; auf Touch ist der innere Bildlauf sonst kaum zu erkennen (U71).
  const [ueberlauf, setUeberlauf] = useState({ links: false, rechts: false, leiste: 0 });
  // Sicht der Bildlauffläche, aus der der Einpassfaktor folgt (LLH-1940, `einpassFaktor`).
  const [sicht, setSicht] = useState({ breite: 0, hoehe: 0 });
  const flaecheKnoten = useRef<HTMLDivElement | null>(null);
  const ueberlaufPruefen = useCallback(() => {
    const el = flaecheKnoten.current;
    if (!el) return;
    // `leiste`: Breite einer senkrechten Bildlaufleiste, damit die rechte Kante neben ihr steht
    // und nicht auf ihr (Rand 2 × 1 px abgezogen).
    const neu = {
      ...seitlicherUeberlauf(el),
      leiste: Math.max(0, el.offsetWidth - el.clientWidth - 2),
    };
    setUeberlauf((alt) =>
      alt.links === neu.links && alt.rechts === neu.rechts && alt.leiste === neu.leiste ? alt : neu,
    );
    const breite = el.clientWidth;
    const hoehe = el.clientHeight;
    setSicht((alt) => (alt.breite === breite && alt.hoehe === hoehe ? alt : { breite, hoehe }));
  }, []);
  const flaecheMessen = useCallback(
    (el: HTMLDivElement | null) => {
      flaecheKnoten.current = el;
      if (!el) return;
      ueberlaufPruefen();
      // Container und Innenfläche: die eine ändert sich mit dem Fenster, die andere mit den
      // Plätzen (ein verschobener Platz, ein neuer Plan).
      const beobachter = new ResizeObserver(ueberlaufPruefen);
      beobachter.observe(el);
      if (el.firstElementChild) beobachter.observe(el.firstElementChild);
      return () => {
        beobachter.disconnect();
        flaecheKnoten.current = null;
      };
    },
    [ueberlaufPruefen],
  );

  // Geplant → Plätze-Bearbeitung ist Primäraktion und standardmäßig an. Aktiv → Patienten zuweisen
  // steht vorn, Bearbeiten ist sekundär.
  const [platzBearbeitung, setPlatzBearbeitung] = useState(() => uhs.status === 'geplant');
  useEffect(() => {
    setPlatzBearbeitung(uhs.status === 'geplant');
  }, [uhs.status]);
  const platzEditAktiv = platzBearbeitung && !schreibgeschuetzt && platzBearbeitbar;
  // Wege, die den Aufenthalt einer Person ändern (Belegen, Wechsel, Austritt, Verbleib): dazu das
  // Schreibrecht in Personen (LLH-2282).
  const belegungZu = schreibgeschuetzt || belegungGesperrt;
  // Bedienfeld des Plans (LFH-999): nur im Bearbeiten-Modus; das Tablet sieht nur das Bild.
  const [planOffen, setPlanOffen] = useState(false);
  const planPaneelSichtbar = planOffen && platzEditAktiv;
  const planPaneelId = useId();

  // Die gezogene Person rendert im DragOverlay (Portal); Platz-Drags nutzen ihren Inline-Transform
  // innerhalb der Fläche.
  const [aktivePersonId, setAktivePersonId] = useState<number | null>(null);

  // Zielperson des „Verbleib erfassen"-Abschluss-Screens (null = geschlossen).
  const [transportPerson, setTransportPerson] = useState<Person | null>(null);
  // Zielperson von „Übergabe quittieren“ aus „Unterwegs“ (null = geschlossen).
  const [uebergabePerson, setUebergabePerson] = useState<Person | null>(null);

  // Klick auf eine Patientenkarte öffnet den Detail-Drawer (nur ansehen).
  const [detailPersonId, setDetailPersonId] = useState<number | null>(null);

  // Zielplatz des Klick-Zuweisungswegs (null = geschlossen).
  const [zuweisenPlatz, setZuweisenPlatz] = useState<UhsPlatz | null>(null);
  const [zuweisenForm] = Form.useForm<ZuweisenWerte>();
  // Folge der Kandidaten beim Öffnen: solange der Dialog offen ist, rückt keiner unter dem Finger
  // (`gehalteneFolge`, LLH-1135).
  const [zuweisenFolge, setZuweisenFolge] = useState<readonly number[] | null>(null);

  // Nur mit Freigabe Personen (LLH-2247): ohne sie stehen die Plätze ohne Patientenkarten, und die
  // Listen nennen den Grund statt „leer“.
  const { personen, zustand: personenZustand } = useUhsPersonen(einsatzId);
  // Ohne Daten (gesperrt, lädt, Fehler) nennen die Listen den Grund statt eines leeren Bestands.
  const leerOder = (text: string) =>
    personenZustand === 'daten' ? text : ZUSTAND_GRUND[personenZustand];
  const personenInUhs = personenInUhsVon(uhs, personen);
  // Beginn der Wartezeit je Person aus der Belegungsreihe (LLH-1135), einmal je Render.
  const beginnJe = new Map(personenInUhs.map((p) => [p.id, wartetSeit(p.id, uhs.belegungen)]));
  const wartetSeitVon = (p: Person) => beginnJe.get(p.id) ?? null;
  // Wartebereich nach Dringlichkeit (`dringlichkeit.ts`): ungesichtet, SK I … IV, tot,
  // unverletzt; je Kategorie die Transportpriorität, dann die längste Wartezeit zuerst.
  const wartebereichPersonen = nachDringlichkeit(
    personenInUhs.filter((p) => p.aktueller_platz_id == null),
    (p) => ({
      sichtung: p.aktuelle_sichtung,
      prioritaet: p.transport_prioritaet,
      seit: wartetSeitVon(p),
    }),
  );
  // „Noch nicht aufgenommen": in keiner UHS, nicht storniert, noch nicht final disponiert.
  // Transport/Entlassung/Verstorben leeren `aktuelle_uhs_id` (Auto-Austritt) — ohne den Filter
  // stünden sie hier und zugleich in der Transport-Spalte.
  const nichtAufgenommen = personen.filter(
    (p) => p.aktuelle_uhs_id == null && !p.storniert_at && !p.aktueller_verbleib,
  );
  function belegtAn(platzId: number): Person | undefined {
    return personenInUhs.find((p) => p.aktueller_platz_id === platzId);
  }
  // Kandidaten des Zuweisungsdialogs — dieselbe Menge, die der Drag-Weg erreicht. Der Wartebereich
  // steht vorn, weil er im Betrieb der häufigere Fall ist; „Noch nicht aufgenommen“ dahinter, in
  // sich nach derselben Reihe (ohne Wartezeit in der UHS zählt die Erfassung).
  const zuweisbarePersonen = [
    ...wartebereichPersonen,
    ...nachDringlichkeit(nichtAufgenommen, (p) => ({
      sichtung: p.aktuelle_sichtung,
      prioritaet: p.transport_prioritaet,
      seit: p.erfasst_at,
    })),
  ];
  const zuweisenKandidaten = gehalteneFolge(zuweisenFolge, zuweisbarePersonen, personSchluessel);

  // Rechte Spalte „Unterwegs“: aus dieser UHS im Eigentransport, Übergabe offen (LLH-1332).
  // Dieselbe Menge zählt die Lage der Stelle (`uhsLage.ts`, LLH-1136).
  const unterwegs = unterwegsAus(uhs, personen);

  // Innenfläche so groß, dass alle Plätze hineinpassen — sie scrollt innerhalb der Mittelspalte.
  const maxX = Math.max(0, ...uhs.plaetze.map((p) => p.pos_x ?? 0));
  const maxY = Math.max(0, ...uhs.plaetze.map((p) => p.pos_y ?? 0));
  // Der Plan (LFH-999) zählt mit: die Fläche wächst auf seine rechte und untere Kante.
  const plan = uhs.plan ?? null;
  const flaecheBreite = Math.max(700, maxX + 160, plan ? plan.x + plan.breite : 0);
  const flaecheHoehe = Math.max(420, maxY + 140, plan ? plan.y + planHoehe(plan) : 0);
  // Während eines Zugs steht die Form: ein Live-Update, das die Fläche verbreitert (ein Platz in
  // einer neuen Rasterspalte), montierte sonst Quelle und Ziel des laufenden Zugs neu.
  const [formImZug, setFormImZug] = useState<boolean | null>(null);
  const breit = formImZug ?? dreiSpaltenPassen(rahmenBreite, flaecheBreite);
  // Einpassfaktor (LLH-1940, Spec `uhs-grundriss`): Lage, Karten und Plan wachsen gemeinsam, so
  // weit die Sicht es ohne Bildlauf zulässt, höchstens aufs Doppelte. Die Drei-Spalten-Weiche oben
  // rechnet mit der ungestreckten Fläche; die Streckung füllt nur, was sie vergeben hat. Während
  // eines Zugs steht der Faktor wie die Form, sonst verschöbe ein Live-Update die Fläche unter dem
  // Zeiger; danach rastet er neu ein.
  const inhalt = grundrissInhalt(
    uhs.plaetze,
    plan ? { x: plan.x, y: plan.y, breite: plan.breite, hoehe: planHoehe(plan) } : null,
  );
  const [faktorImZug, setFaktorImZug] = useState<number | null>(null);
  const faktor =
    faktorImZug ??
    einpassFaktor({
      sichtBreite: sicht.breite,
      sichtHoehe: sicht.hoehe,
      inhaltBreite: inhalt.breite,
      inhaltHoehe: inhalt.hoehe,
    });
  // Der gewählte Reiter überdauert einen Formwechsel hin und zurück.
  const [reiter, setReiter] = useState<GrundrissReiter>('flaeche');
  const reiterflaecheId = useId();

  function invalidate() {
    // Promise zurückgeben: React Query hält die Mutation so bis zum Ende aller Refetches `pending`,
    // sonst würden Folgeaktionen freigeschaltet, während ein später Refetch ein offenes Platzmenü
    // abräumt.
    return Promise.all([
      qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) }),
      qc.invalidateQueries({ queryKey: einsatzKeys.uhsDetail(einsatzId, uhs.id) }),
      qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) }),
      qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) }),
    ]);
  }
  /*
   * Ablehnungen am Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“). Jede
   * Aktion an einem Platz (verschieben, belegen per Ziehen oder Menü, zurückweisen, Verfügbarkeit,
   * löschen) meldet je Platz; der Grund steht über der Fläche, die Karte trägt die Marke. Das
   * Ziehen in den Wartebereich meldet dort. Die Gründe kommen aus den Callbacks, nicht aus
   * `mutation.variables` (`components/useZeilenFehler.ts`): zwei Plätze schnell hintereinander,
   * und die Ablehnung des ersten ginge verloren. Alle Platz-Aktionen teilen einen Speicher, die
   * zuletzt begonnene zählt. Die Dialoge (Verbleib, Zuweisen per Auswahl) tragen ihre Mutation.
   */
  const platzFehler = useZeilenFehler<PlatzOrt>();

  const layoutMut = useMutation({
    mutationFn: ({ pid, pos_x, pos_y }: { pid: number; pos_x: number; pos_y: number }) =>
      aktualisierePlatz(einsatzId, uhs.id, pid, { pos_x, pos_y }),
    onMutate: async (v) => {
      platzFehler.beginne(v.pid);
      const queryKey = einsatzKeys.uhsDetail(einsatzId, uhs.id);
      await qc.cancelQueries({ queryKey });
      const vorher = qc
        .getQueryData<UhsDetail>(queryKey)
        ?.plaetze.find((platz) => platz.id === v.pid);
      qc.setQueryData<UhsDetail>(queryKey, (alt) =>
        alt
          ? {
              ...alt,
              plaetze: alt.plaetze.map((platz) =>
                platz.id === v.pid ? { ...platz, pos_x: v.pos_x, pos_y: v.pos_y } : platz,
              ),
            }
          : alt,
      );
      return { vorher };
    },
    onSuccess: (serverStand) => {
      qc.setQueryData<UhsDetail>(einsatzKeys.uhsDetail(einsatzId, uhs.id), (alt) =>
        alt
          ? {
              ...alt,
              plaetze: alt.plaetze.map((platz) =>
                platz.id === serverStand.id ? serverStand : platz,
              ),
            }
          : alt,
      );
    },
    onError: (e, variablen, kontext) => {
      const vorher = kontext?.vorher;
      if (vorher) {
        qc.setQueryData<UhsDetail>(einsatzKeys.uhsDetail(einsatzId, uhs.id), (alt) => {
          if (!alt) return alt;
          const aktuell = alt.plaetze.find((platz) => platz.id === variablen.pid);
          // Ein neuerer Stand derselben Karte darf nicht vom alten Fehler zurückgerollt werden;
          // andere Plätze werden nie angefasst.
          if (!aktuell || aktuell.pos_x !== variablen.pos_x || aktuell.pos_y !== variablen.pos_y)
            return alt;
          return {
            ...alt,
            plaetze: alt.plaetze.map((platz) =>
              platz.id === variablen.pid
                ? { ...platz, pos_x: vorher.pos_x, pos_y: vorher.pos_y }
                : platz,
            ),
          };
        });
      }
      platzFehler.melde(variablen.pid, e, 'Verschieben fehlgeschlagen');
    },
    onSettled: invalidate,
  });

  // Belegen hat zwei Wege mit je eigenem Ort: Ziehen und Platzmenü melden an der Fläche, die
  // Auswahl im Dialog im Dialog. Deshalb zwei Mutationen über denselben Ablauf.
  function belege({ personId, platzId }: Belegung) {
    const aktuell = personen.find((p) => p.id === personId);
    const art = aktuell?.aktuelle_uhs_id ? 'wechsel' : 'eintritt';
    return aenderePersonBelegung(einsatzId, personId, { art, uhs_id: uhs.id, platz_id: platzId });
  }
  async function belegeOptimistisch(v: Belegung) {
    const queryKey = einsatzKeys.personen(einsatzId);
    await qc.cancelQueries({ queryKey });
    const vorher = qc.getQueryData<Person[]>(queryKey)?.find((person) => person.id === v.personId);
    qc.setQueryData<Person[]>(queryKey, (alt) =>
      alt?.map((person) =>
        person.id === v.personId
          ? { ...person, aktuelle_uhs_id: uhs.id, aktueller_platz_id: v.platzId }
          : person,
      ),
    );
    return { vorher };
  }
  function uebernimmBelegung(serverStand: Awaited<ReturnType<typeof aenderePersonBelegung>>) {
    qc.setQueryData<Person[]>(einsatzKeys.personen(einsatzId), (alt) =>
      alt?.map((person) =>
        person.id === serverStand.person_id
          ? {
              ...person,
              aktuelle_uhs_id: serverStand.uhs_id,
              aktueller_platz_id: serverStand.platz_id,
            }
          : person,
      ),
    );
  }
  function rolleBelegungZurueck(variablen: Belegung, vorher: Person | undefined) {
    if (!vorher) return;
    qc.setQueryData<Person[]>(einsatzKeys.personen(einsatzId), (alt) =>
      alt?.map((person) => {
        if (person.id !== variablen.personId) return person;
        // Nur den eigenen optimistischen Stand rückgängig machen; hat ein neuerer Stand die
        // Person weiterbewegt, bleibt er.
        if (person.aktuelle_uhs_id !== uhs.id || person.aktueller_platz_id !== variablen.platzId) {
          return person;
        }
        return {
          ...person,
          aktuelle_uhs_id: vorher.aktuelle_uhs_id,
          aktueller_platz_id: vorher.aktueller_platz_id,
        };
      }),
    );
  }
  const belegMut = useMutation({
    mutationFn: (v: Belegung & { ort: PlatzOrt }) => belege(v),
    onMutate: (v) => {
      platzFehler.beginne(v.ort);
      return belegeOptimistisch(v);
    },
    onSuccess: uebernimmBelegung,
    onError: (e, variablen, kontext) => {
      rolleBelegungZurueck(variablen, kontext?.vorher);
      platzFehler.melde(variablen.ort, e, 'Belegen fehlgeschlagen');
    },
    onSettled: invalidate,
  });
  const zuweisenMut = useMutation({
    mutationFn: belege,
    onMutate: belegeOptimistisch,
    onSuccess: uebernimmBelegung,
    onError: (_e, variablen, kontext) => rolleBelegungZurueck(variablen, kontext?.vorher),
    onSettled: invalidate,
  });
  const belegungLaeuft = belegMut.isPending || zuweisenMut.isPending;
  // „zurückweisen“ bleibt Gefahrknopf, ist aber umkehrbar (LLH-1924, Spec `uhs-grundriss`,
  // „Zurückweisen rückgängig“): der Hinweis nimmt genau diesen Austritt zurück, mit Platz und
  // Wartezeit. Eine Ablehnung steht über der Fläche am Platz.
  type Zurueckweisung = { personId: number; platzId: number; kennung: string };
  const austrittZurueckMut = useMutation({
    mutationFn: (v: Zurueckweisung & { austrittId: number }) =>
      nimmUhsAustrittZurueck(einsatzId, v.personId, v.austrittId),
    onMutate: ({ platzId }) => platzFehler.beginne(platzId),
    onSuccess: (antwort, v) => {
      if (antwort.ohne_platz) {
        void message.info(`${v.kennung} wieder im Wartebereich: der Platz ist nicht frei`);
      }
      invalidate();
    },
    onError: (e, { platzId }) => platzFehler.melde(platzId, e, 'Nicht zurückgenommen'),
  });
  const austrittMut = useMutation({
    mutationFn: ({ personId }: Zurueckweisung) =>
      aenderePersonBelegung(einsatzId, personId, { art: 'austritt' }),
    onMutate: ({ platzId }) => platzFehler.beginne(platzId),
    onSuccess: (antwort, v) => {
      invalidate();
      zeigeRueckgaengig(message, `${v.kennung} zurückgewiesen`, () =>
        austrittZurueckMut.mutate({ ...v, austrittId: antwort.id }),
      );
    },
    onError: (e, { platzId }) => platzFehler.melde(platzId, e, 'Zurückweisen fehlgeschlagen'),
  });
  // Verbleib erfassen (Transport / Entlassung / vor Ort / verstorben) über DIESELBE Maske wie die
  // Betroffenenliste (`personen/VerbleibErfassung`, LLH-1332 design.md D5). Der Server trägt die
  // Person aus der UHS aus (Auto-Austritt); im Eigentransport wandert sie nach rechts in
  // „Unterwegs“. Ohne Netz merkt der Schreibweg vor (LLH-1138, design.md D8, Regel in
  // `frontend/src/offline/AGENTS.md`): die Person bleibt dann, wo sie steht, bis der Abgleich sendet.
  // Vorgemerkte Verbleibe zeigt der Ort, nicht nur die Meldung (`frontend/src/offline/AGENTS.md`).
  const auth = useAuthOptional();
  const benutzerId = auth?.benutzer?.id;
  // „Rettungsmittel anfordern“ am Platz (LLH-1573, design.md D3): nicht am gekoppelten Gerät, nur
  // mit Schreibrecht und freigegebenen Nachforderungen; der Sprung öffnet deren Erfassung.
  const navigate = useNavigate();
  const nachforderungGesperrt = useSprungSperre(einsatzId)('nachforderungen');
  const anfordernFuer = (person: Person | undefined) =>
    person &&
    !schreibgeschuetzt &&
    auth?.geraet == null &&
    !nachforderungGesperrt &&
    rettungsmittelAnforderbar(person.rettungsmittel)
      ? () => navigate(nachforderungenPfad(einsatzId, { bezugPerson: person.id }))
      : undefined;
  const vorgemerkteEintraege = useVorgemerktePersonEintraege(benutzerId, einsatzId);
  const verbleibVorgemerkt = useMemo(
    () =>
      new Set(
        vorgemerkteEintraege
          .filter((e) => e.aktion.art === 'verbleib')
          .map((e) => e.aktion.person_id),
      ),
    [vorgemerkteEintraege],
  );
  const verfMut = useMutation({
    mutationFn: ({ platzId, verf }: { platzId: number; verf: Verfuegbarkeit }) =>
      setzePlatzVerfuegbarkeit(einsatzId, uhs.id, platzId, verf, null),
    onMutate: ({ platzId }) => platzFehler.beginne(platzId),
    onSuccess: () => invalidate(),
    onError: (e, { platzId }) => platzFehler.melde(platzId, e, 'Verfügbarkeit nicht gesetzt'),
  });
  const stornoMut = useMutation({
    mutationFn: (platzId: number) => stornierePlatz(einsatzId, uhs.id, platzId),
    onMutate: (platzId) => platzFehler.beginne(platzId),
    onSuccess: () => {
      message.success('Platz gelöscht');
      invalidate();
    },
    onError: (e, platzId) => platzFehler.melde(platzId, e, 'Löschen fehlgeschlagen'),
  });
  // Gründe je Platz für den Hinweis über der Fläche. Ein Platz, den es nicht mehr gibt, zeigt
  // keinen: ohne Karte und Namen wiese der Grund auf nichts.
  const platzGruende = platzFehler.gemeldet().flatMap((pid) => {
    const platz = pid === 'warte' ? undefined : uhs.plaetze.find((p) => p.id === pid);
    const grund = platzFehler.grund(pid);
    return platz && grund ? [{ pid: platz.id, bezeichnung: platz.bezeichnung, grund }] : [];
  });

  function onDragStart(event: DragStartEvent) {
    setFormImZug(breit);
    setFaktorImZug(faktor);
    const data = event.active.data.current as { kind: string; personId?: number } | undefined;
    if (data?.kind === 'person' && data.personId != null) setAktivePersonId(data.personId);
  }

  // Overlay-State immer zuerst zurücksetzen: onDragEnd hat mehrere frühe `return`-Pfade, ein Reset
  // am Ende ließe einen Geister-Overlay stehen.
  function onDragCancel() {
    setAktivePersonId(null);
    setFormImZug(null);
    setFaktorImZug(null);
  }

  function onDragEnd(event: DragEndEvent) {
    setAktivePersonId(null);
    setFormImZug(null);
    setFaktorImZug(null);
    const { active, over, delta } = event;
    const data = active.data.current as
      { kind: string; personId?: number; platzId?: number } | undefined;
    if (!data) return;
    // Platz-Verschiebung braucht kein Drop-Target, das Delta reicht; auf >= 0 clampen.
    if (data.kind === 'platz' && data.platzId != null) {
      if (layoutMut.isPending) return;
      const platz = uhs.plaetze.find((p) => p.id === data.platzId);
      if (!platz) return;
      // Die Strecke ist in gestreckten Pixeln gemessen; gespeichert wird das Server-Raster
      // (LLH-1940). `faktor` ist hier noch der beim Zugbeginn festgehaltene.
      const nx = Math.max(0, (platz.pos_x ?? 10) + Math.round(delta.x / faktor));
      const ny = Math.max(0, (platz.pos_y ?? 10) + Math.round(delta.y / faktor));
      if (nx === (platz.pos_x ?? 10) && ny === (platz.pos_y ?? 10)) return;
      layoutMut.mutate({ pid: data.platzId, pos_x: nx, pos_y: ny });
      return;
    }
    // Person-Drop: braucht ein Drop-Target (Platz, Wartebereich oder Transport).
    if (data.kind === 'person' && data.personId != null) {
      if (belegungLaeuft) return;
      const target = over?.data.current as { kind: string; platzId?: number } | undefined;
      if (!target) return;
      if (target.kind === 'inbox') {
        belegMut.mutate({ personId: data.personId, platzId: null, ort: 'warte' });
      } else if (target.kind === 'platz' && target.platzId != null) {
        belegMut.mutate({ personId: data.personId, platzId: target.platzId, ort: target.platzId });
      } else if (target.kind === 'transport') {
        // Transport ändert Patientendaten → Abschluss-Screen öffnen statt sofort buchen.
        const person = personen.find((p) => p.id === data.personId);
        if (person) setTransportPerson(person);
      }
    }
  }

  const aktivePerson =
    aktivePersonId != null ? personen.find((p) => p.id === aktivePersonId) : undefined;

  // Die drei Bereiche stehen einmal: zwei Zweige mit eigenen Kopien wären zwei Wahrheiten, und die
  // Droppable-IDs kämen doppelt vor, sobald jemand `forceRender` setzt.
  const wartebereich = (
    // Test-Marke am Scrollcontainer: hier scrollt der Finger (`overflow: auto`), daran hängt die
    // touchAction-Entscheidung.
    <div
      data-testid="warteliste-scroll"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.margin,
        minHeight: 0,
        overflow: 'auto',
        height: '100%',
      }}
    >
      {/* `onVerbleib` an beiden Listen: `drop-transport` liegt in der Reiterform im dritten Reiter.
          Eine Person unter „Noch nicht aufgenommen" verlässt die Liste, sobald sie einen
          Verbleib trägt. */}
      <PersonenSpalte
        titel="Noch nicht aufgenommen"
        personen={nichtAufgenommen}
        schreibgeschuetzt={belegungZu}
        belegungLaeuft={belegungLaeuft}
        leerText={leerOder('keine')}
        onOeffnen={setDetailPersonId}
        onVerbleib={belegungZu ? undefined : setTransportPerson}
        vorgemerkt={verbleibVorgemerkt}
      />
      <PersonenSpalte
        titel="Wartebereich (Eingang)"
        personen={wartebereichPersonen}
        wartetSeitVon={wartetSeitVon}
        schleuse
        schreibgeschuetzt={belegungZu}
        belegungLaeuft={belegungLaeuft}
        droppableId="drop-inbox"
        leerText={leerOder('leer')}
        onOeffnen={setDetailPersonId}
        onVerbleib={belegungZu ? undefined : setTransportPerson}
        vorgemerkt={verbleibVorgemerkt}
        fehler={platzFehler.grund('warte')}
      />
    </div>
  );

  const flaeche = (
    <div style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Die Werkzeugzeile bricht um, statt die Seite seitlich zu schieben (LLH-1793): mit offenem
          „Plätze anlegen“ lief sie bei 390 px auf über 410 px. Die Fläche rollt in sich. */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: token.marginSM,
          gap: token.marginSM,
          minWidth: 0,
        }}
      >
        <Augenbraue als="h3">Unfallhilfsstelle</Augenbraue>
        {/* Benannt statt stumm (M16): die Belegungswege fehlen, die Zeile sagt warum. */}
        {belegungGesperrt && !schreibgeschuetzt && (
          <Typography.Text type="secondary" data-lfh="belegung-ohne-recht">
            Belegen · {fehlendesRechtGrund('personen')}
          </Typography.Text>
        )}
        {!schreibgeschuetzt && platzBearbeitbar && (
          <Space wrap style={{ minWidth: 0, maxWidth: '100%' }}>
            {platzEditAktiv && (
              <Button
                type="text"
                aria-expanded={planPaneelSichtbar}
                aria-controls={planPaneelId}
                onClick={() => setPlanOffen((v) => !v)}
              >
                Plan
              </Button>
            )}
            {uhs.status === 'geplant' ? (
              <NeuerPlatzKnopf
                einsatzId={einsatzId}
                uhsId={uhs.id}
                primaer
                onSuccess={invalidate}
              />
            ) : (
              <>
                <Button
                  type={platzBearbeitung ? 'primary' : 'text'}
                  onClick={() => setPlatzBearbeitung((v) => !v)}
                >
                  {platzBearbeitung ? 'Bearbeiten beenden' : 'Plätze bearbeiten'}
                </Button>
                {platzEditAktiv && (
                  <NeuerPlatzKnopf einsatzId={einsatzId} uhsId={uhs.id} onSuccess={invalidate} />
                )}
              </>
            )}
          </Space>
        )}
      </div>
      {planPaneelSichtbar && (
        <div id={planPaneelId}>
          <UhsPlanPaneel einsatzId={einsatzId} uhs={uhs} />
        </div>
      )}
      {/* Gründe abgelehnter Platz-Aktionen, je Platz eine Zeile: die Karte hat 140 × 116 px
          Grundgröße (Raster im Backend), gestreckt höchstens das Doppelte, und keinen Platz für
          einen Satz. */}
      {platzGruende.length > 0 && (
        <div style={{ marginBottom: token.marginSM }}>
          <Stapel abstand="xs">
            {platzGruende.map(({ pid, bezeichnung, grund }) => (
              <div key={pid} data-lfh="platz-fehler">
                {/* Der Platzname steht IN der Meldung: vorgelesen wird, wo abgelehnt wurde. */}
                <ZeilenFehler
                  fehler={grund.fehler}
                  fallback={grund.fallback}
                  kennung={bezeichnung}
                />
              </div>
            ))}
          </Stapel>
        </div>
      )}
      {/* Hülle für den Überlaufhinweis: er liegt über dem Bildlauf, nicht in ihm, sonst liefe er
          mit. */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>
        <div
          ref={flaecheMessen}
          data-testid="grundriss-flaeche-scroll"
          onScroll={ueberlaufPruefen}
          style={{
            flex: 1,
            minWidth: 0,
            overflow: 'auto',
            border: `1px dashed ${rollen.linieStark}`,
            background: rollen.grund,
            borderRadius: 0,
          }}
        >
          <div
            style={{
              position: 'relative',
              width: Math.max(flaecheBreite, inhalt.breite * faktor),
              height: Math.max(flaecheHoehe, inhalt.hoehe * faktor),
            }}
          >
            {plan && <PlanEbene einsatzId={einsatzId} plan={plan} faktor={faktor} />}
            {uhs.plaetze.map((p) => {
              const belegt = belegtAn(p.id);
              return (
                <PlatzKarte
                  key={p.id}
                  platz={p}
                  faktor={faktor}
                  belegtVon={belegt}
                  schreibgeschuetzt={schreibgeschuetzt}
                  belegungLaeuft={belegungLaeuft}
                  belegungGesperrt={belegungGesperrt}
                  bearbeitbar={platzEditAktiv && !layoutMut.isPending}
                  abgelehnt={platzFehler.grund(p.id) != null}
                  verbleibVorgemerkt={belegt != null && verbleibVorgemerkt.has(belegt.id)}
                  onRettungsmittel={anfordernFuer(belegt)}
                  onVerfuegbarkeit={(v) => verfMut.mutate({ platzId: p.id, verf: v })}
                  onAustritt={() => {
                    const b = belegtAn(p.id);
                    if (b) {
                      austrittMut.mutate({
                        personId: b.id,
                        platzId: p.id,
                        kennung: registrierAnzeige(b.registrier_nr),
                      });
                    }
                  }}
                  onTransport={() => {
                    const b = belegtAn(p.id);
                    if (b) setTransportPerson(b);
                  }}
                  onStorno={() => stornoMut.mutate(p.id)}
                  onOeffnen={setDetailPersonId}
                  onZuweisen={() => {
                    // Ohne Kandidaten gar nicht öffnen: der Dialog trüge einen Primär-Knopf, der
                    // nichts erfasst. Der Wurzelklick hat keinen Sperrzustand, also ein Zustandswort.
                    if (zuweisbarePersonen.length === 0) {
                      message.info('Niemand wartet');
                      return;
                    }
                    setZuweisenFolge(zuweisbarePersonen.map(personSchluessel));
                    setZuweisenPlatz(p);
                  }}
                  niemandWartet={zuweisbarePersonen.length === 0}
                  onZurueckInWartebereich={
                    // Nur bei belegtem Platz und mit Schreibrecht. `belegMut` errechnet `art` selbst
                    // — für eine Person an dieser UHS `'wechsel'`. Nicht an `belegungLaeuft`
                    // hängen: ein fehlender Callback nähme den Eintrag aus dem Menü; gesperrt wird er
                    // über `belegungLaeuft` in der Karte.
                    (() => {
                      if (!belegt || belegungZu) return undefined;
                      return () =>
                        belegMut.mutate({ personId: belegt.id, platzId: null, ort: p.id });
                    })()
                  }
                />
              );
            })}
            {uhs.plaetze.length === 0 && (
              // Nur der Zustand (LFH-1078): der Weg steht direkt darüber im Kopf — geplant „Plätze
              // anlegen", im Betrieb hinter „Plätze bearbeiten" (LFH-58), kein zweiter Knopf hier.
              <Typography.Text
                type="secondary"
                style={{ padding: token.padding, display: 'block' }}
              >
                Keine Plätze
              </Typography.Text>
            )}
          </div>
        </div>
        {ueberlauf.links && <UeberlaufKante seite="links" abstand={1} />}
        {ueberlauf.rechts && <UeberlaufKante seite="rechts" abstand={1 + ueberlauf.leiste} />}
      </div>
    </div>
  );

  // Eigener Scroll-Container wie `wartebereich`: im Reiter-Zweig steht der Knoten nackt im
  // Reiterinhalt, eine lange Liste liefe sonst über den Reiter hinaus.
  const transport = (
    <div style={{ height: '100%', minHeight: 0, overflow: 'auto' }}>
      <UnterwegsSpalte
        personen={unterwegs}
        leerText={leerOder('niemand')}
        belegungen={uhs.belegungen}
        schreibgeschuetzt={belegungZu}
        belegungLaeuft={belegungLaeuft}
        onOeffnen={setDetailPersonId}
        onUebergabe={belegungZu ? undefined : setUebergabePerson}
        vorgemerkt={verbleibVorgemerkt}
      />
    </div>
  );

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      {/* Messknoten: seine Breite hängt nicht am Zweig darin, ein Wechsel der Form misst also nicht
          um. */}
      <div ref={rahmenMessen} data-testid="grundriss-mass" style={{ height: '100%', minHeight: 0 }}>
        {breit ? (
          <div
            data-testid="grundriss-rahmen"
            style={{
              display: 'flex',
              flexDirection: 'row',
              gap: SPALTEN_LUECKE,
              height: '100%',
              minHeight: 0,
              alignItems: 'stretch',
            }}
          >
            {/* Links: Eingang / Wartebereich */}
            <div style={{ width: SEITENSPALTE_BREITE, flexShrink: 0, minHeight: 0 }}>
              {wartebereich}
            </div>
            {/* Mitte: Unfallhilfsstelle */}
            {flaeche}
            {/* Rechts: Unterwegs */}
            <div style={{ width: SEITENSPALTE_BREITE, flexShrink: 0, minHeight: 0 }}>
              {transport}
            </div>
          </div>
        ) : (
          /**
           * Gestapelt, sobald die Fläche neben zwei 240-px-Seitenspalten (506-px-Sockel samt Lücken
           * und Rand, `grundrissLayout.ts`) nicht ganz in den gemessenen Rahmen passt — nicht nach
           * der Fensterbreite: auf dem Tablet quer stand die Fläche sonst zur Hälfte im inneren
           * Bildlauf (LFH-970). Bei der Mindestfläche von 700 px sind das 1206 px Rahmen, also
           * neben Rail und Modulpanel erst rund 1500 px Fenster.
           *
           * Genau ein Zweig im Baum — ein verborgener zweiter trüge `drop-inbox` doppelt. Die
           * Reiterfläche rendert deshalb nur den gewählten Zweig.
           *
           * Folge: der Drag von der Warteliste auf einen Platz ist hier unmöglich (verschiedene
           * Reiter). Der Weg ist der Klickweg „Patient zuweisen", der Rückweg „Zurück in den
           * Wartebereich" — deshalb ist die Fläche der Default-Reiter.
           */
          <div
            data-testid="grundriss-rahmen"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: token.margin,
              height: '100%',
              minHeight: 0,
            }}
          >
            {/* Fläche umschalten: Segmentleiste als Reiter (Spec `bedien-umschalten`). Nur die
                aktive Fläche steht im Baum (siehe oben); die Reiterfläche trägt die Resthöhe
                weiter, sonst wächst die Fläche über den begrenzten Grundriss hinaus. */}
            <Segmentleiste<GrundrissReiter>
              rolle="tablist"
              beschriftung="Bereiche der Unfallhilfsstelle"
              // Im Spaltenstapel nicht auf volle Breite strecken: die Leiste ist so breit wie ihre
              // Segmente, wie an jeder anderen Stelle.
              style={{ alignSelf: 'flex-start' }}
              wert={reiter}
              onWechsel={setReiter}
              optionen={GRUNDRISS_REITER.map((r) => ({
                wert: r.wert,
                label: r.label,
                steuert: reiterflaecheId,
              }))}
            />
            <div
              role="tabpanel"
              id={reiterflaecheId}
              aria-label={GRUNDRISS_REITER.find((r) => r.wert === reiter)?.label}
              data-lfh="grundriss-reiterflaeche"
              style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
            >
              {reiter === 'warte' ? wartebereich : reiter === 'transport' ? transport : flaeche}
            </div>
          </div>
        )}
      </div>
      {/* Portal-Overlay: folgt dem Cursor auf Body-Ebene, beeinflusst keine Scroll-Region. */}
      <DragOverlay>
        {aktivePerson ? <Personenkarte person={aktivePerson} testId="drag-overlay" /> : null}
      </DragOverlay>

      {/* Abschluss-Screen „Verbleib erfassen“ — Art vorbelegt mit Transport, dieselbe Maske wie
          in der Betroffenenliste (Rettungsmittel, Betreuungsstelle, „Bestätigt von“). Kein
          Serienmodus: ein Verbleib je Patient. Montiert = offen. */}
      {transportPerson && (
        <VerbleibErfassung
          key={transportPerson.id}
          einsatzId={einsatzId}
          person={transportPerson}
          titel={`Verbleib erfassen — ${personLabel(transportPerson)}`}
          vorbelegung={{ art: 'transport' }}
          onErfasst={() => {
            message.success('Verbleib erfasst');
            void invalidate();
          }}
          onVorgemerkt={(grund) =>
            message.warning(
              vorgemerktText(grund, `Verbleib ${registrierAnzeige(transportPerson.registrier_nr)}`),
              vorgemerktDauer(grund),
            )
          }
          onSchliessen={() => setTransportPerson(null)}
        />
      )}
      {/* „Übergabe quittieren“ aus der Spalte „Unterwegs“ (LLH-1332, design.md D6). */}
      {uebergabePerson && (
        <UebergabeDialog
          key={uebergabePerson.id}
          einsatzId={einsatzId}
          person={uebergabePerson}
          onErfasst={() => {
            message.success('Übergabe quittiert');
            void invalidate();
          }}
          onVorgemerkt={(grund) =>
            message.warning(
              vorgemerktText(grund, `Übergabe ${registrierAnzeige(uebergabePerson.registrier_nr)}`),
              vorgemerktDauer(grund),
            )
          }
          onSchliessen={() => setUebergabePerson(null)}
        />
      )}

      {/* Klick-Zuweisungsweg, der Ersatz für das Ziehen auf den Platz. Ein Feld, der Platz steht
          im Titel. Kein Serienmodus: der Zielplatz ist je Vorgang ein anderer.

          Die Kandidaten stehen als Liste (LLH-1135): Sichtung, Wartezeit, Zustand, nach
          Dringlichkeit; der erste ist vorgewählt, ein Tipp auf „Zuweisen“ genügt. Optionsknöpfe
          statt `Select`: ein `Select` schluckt Enter, aus dem gewählten Optionsknopf sendet Enter
          das Formular nativ ab (Erfassungs-Norm, `frontend/AGENTS.md`). */}
      <ErfassungsModal<ZuweisenWerte>
        offen={zuweisenPlatz != null}
        titel={
          zuweisenPlatz ? `Patient zuweisen — ${zuweisenPlatz.bezeichnung}` : 'Patient zuweisen'
        }
        form={zuweisenForm}
        erfassenText="Zuweisen"
        laeuft={zuweisenMut.isPending}
        speicherung={zuweisenMut}
        speicherFehlerTitel="Nicht zugewiesen"
        speicherFehlerFallback="Zuweisen fehlgeschlagen"
        onErfassen={async (werte) => {
          // Die Vorwahl steht im Feld (`KandidatenWahl`); hier gilt nur, was der Prüfer durchließ.
          const personId = werte.personId;
          // `mutateAsync`: ein abgelehnter Serverruf lässt die Auswahl stehen.
          if (!zuweisenPlatz || personId == null) return;
          await zuweisenMut.mutateAsync({ personId, platzId: zuweisenPlatz.id });
        }}
        onFertig={() => setZuweisenPlatz(null)}
        onAbbrechen={() => setZuweisenPlatz(null)}
      >
        <Feld
          label="Patient"
          name="personId"
          rules={[
            {
              // Live: wer inzwischen nicht mehr zuweisbar ist, wird nicht still verlegt.
              validator: (_, wert: number | undefined) =>
                wert == null || zuweisenKandidaten.some((p) => p.id === wert)
                  ? Promise.resolve()
                  : Promise.reject(new Error('Nicht mehr zuweisbar')),
            },
          ]}
        >
          <KandidatenWahl
            kandidaten={zuweisenKandidaten}
            isWartend={(p) => p.aktuelle_uhs_id === uhs.id}
            wartetSeitVon={wartetSeitVon}
          />
        </Feld>
      </ErfassungsModal>

      <PersonDetailDrawer
        einsatzId={einsatzId}
        personId={detailPersonId}
        onClose={() => setDetailPersonId(null)}
      />
    </DndContext>
  );
}

/**
 * Auswahl im Dialog „Patient zuweisen“ (LLH-1135): je Kandidat ein Optionsknopf mit Sichtung,
 * Kennung, Wartezeit und Zustand; erst der Wartebereich, dann „Noch nicht aufgenommen“, beide in
 * der Folge, die der Aufrufer übergibt. Ohne Wahl zeigt sie den ersten gewählt; der Aufrufer
 * schickt dann ihn. Der Fokus der Hülle fällt auf den ersten Optionsknopf, also auf ihn.
 */
function KandidatenWahl({
  id,
  value,
  onChange,
  kandidaten,
  isWartend,
  wartetSeitVon,
}: {
  id?: string;
  value?: number;
  onChange?: (personId: number) => void;
  kandidaten: readonly Person[];
  isWartend: (p: Person) => boolean;
  wartetSeitVon: (p: Person) => string | null;
}) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  // Die Vorwahl steht im Formular, nicht nur in der Anzeige: fällt der Vorgewählte live weg,
  // meldet der Prüfer „Nicht mehr zuweisbar“, statt dass „Zuweisen“ still den Nächsten verlegt.
  // Der Dialog hängt beim Schließen aus (`destroyOnHidden`); jedes Öffnen wählt neu vor.
  const erster = kandidaten[0]?.id;
  useEffect(() => {
    if (value == null && erster != null) onChange?.(erster);
  }, [value, erster, onChange]);
  const gruppe = (titel: string, personen: readonly Person[]): ReactNode =>
    personen.length > 0 && (
      <>
        <Textstufe stufe="textKlein" ton="gedaempft">
          {titel}
        </Textstufe>
        {personen.map((p) => {
          const seit = isWartend(p) ? wartetSeitVon(p) : null;
          return (
            <Radio key={p.id} value={p.id} style={{ width: '100%', minWidth: 0 }}>
              {/* Zwei Zeilen wie die Personenzeile des Wartebereichs (LLH-1793): oben Sichtung,
                  Kennung und Name, umbrechend; unten Wartezeit und Zustand, gekürzt. Nichts läuft
                  über den rechten Rand des Dialogs. */}
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span
                  data-lfh="kandidat-zeile1"
                  style={{ minWidth: 0, whiteSpace: 'normal', ...WORTUMBRUCH_STIL }}
                >
                  <SichtungsTag kategorie={p.aktuelle_sichtung ?? null} form="kompakt" />{' '}
                  <span style={monoStil(token.fontSizeSM)}>
                    {registrierAnzeige(p.registrier_nr)}
                  </span>
                  <Kette>{' · '}</Kette>
                  {p.name || 'unbekannt'}
                </span>
                {(seit || p.zustand) && (
                  <span
                    data-lfh="kandidat-zeile2"
                    style={{
                      display: 'flex',
                      gap: token.paddingXS,
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                    }}
                  >
                    {seit && <Wartezeit seit={seit} />}
                    {p.zustand && (
                      <span
                        title={p.zustand}
                        style={{
                          minWidth: 0,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: rollen.text2,
                        }}
                      >
                        {p.zustand}
                      </span>
                    )}
                  </span>
                )}
              </span>
            </Radio>
          );
        })}
      </>
    );
  return (
    <Radio.Group
      id={id}
      aria-label="Patient"
      value={value}
      onChange={(e) => onChange?.(e.target.value as number)}
      style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
    >
      {gruppe('Wartebereich', kandidaten.filter(isWartend))}
      {gruppe(
        'Noch nicht aufgenommen',
        kandidaten.filter((p) => !isWartend(p)),
      )}
    </Radio.Group>
  );
}

const PLATZ_TYPEN: { value: PlatzTyp; label: string }[] = [
  { value: 'wartebereich', label: 'Wartebereich' },
  { value: 'behandlungsplatz', label: 'Behandlungsplatz' },
  { value: 'bett', label: 'Bett' },
  { value: 'intensivplatz', label: 'Intensivplatz' },
  { value: 'trage', label: 'Trage' },
  { value: 'transport_bereitstellung', label: 'Transport-Bereitstellung' },
  { value: 'sonstige', label: 'Sonstige' },
];

// Plätze nach Typ + Menge anlegen — die Bezeichnungen („Bett 1", „Bett 2", …) vergibt der Server.
function NeuerPlatzKnopf({
  einsatzId,
  uhsId,
  onSuccess,
  primaer,
}: {
  einsatzId: number;
  uhsId: number;
  onSuccess: () => void;
  primaer?: boolean;
}) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [typ, setTyp] = useState<PlatzTyp>('bett');
  const [menge, setMenge] = useState(1);
  const [mengenGrund, setMengenGrund] = useState<string | null>(null);
  // Die Ablehnung steht am Block, bis zum nächsten Anlegen; Öffnen und Abbrechen räumen sie
  // (LFH-1077). Solange die Anfrage läuft, ist Abbrechen gesperrt.
  const mut = useMutation({
    mutationFn: () => legePlaetzeAn(einsatzId, uhsId, { typ, menge }),
    onSuccess: (plaetze) => {
      message.success(
        plaetze.length === 1 ? 'Platz angelegt' : `${plaetze.length} Plätze angelegt`,
      );
      setMenge(1);
      setOpen(false);
      onSuccess();
    },
  });
  const umschalten = (offen: boolean) => {
    mut.reset();
    setOpen(offen);
  };
  if (!open) {
    return (
      <Button type={primaer ? 'primary' : 'default'} onClick={() => umschalten(true)}>
        Plätze anlegen
      </Button>
    );
  }
  return (
    <div data-lfh="plaetze-anlegen">
      <Stapel abstand="xs">
        <Space align="center" wrap>
          <div
            className={FELD_KLASSE}
            style={{ width: 'var(--lfh-feld-schmal)', maxWidth: '100%' }}
          >
            <Select<PlatzTyp>
              value={typ}
              onChange={setTyp}
              options={PLATZ_TYPEN}
              aria-label="Platz-Typ"
            />
          </div>
          <ZahlFeld
            min={1}
            max={50}
            ganz
            // Ohne Formular darüber: eine Menge außerhalb geht nicht hinaus und sperrt „Anlegen“.
            nurGueltig
            onGrund={setMengenGrund}
            value={menge}
            onChange={(v) => setMenge(v ?? 1)}
            aria-label="Menge"
            title={mengenGrund ?? undefined}
          />
          <Button
            type="primary"
            loading={mut.isPending}
            disabled={mengenGrund !== null}
            onClick={() => mut.mutate()}
          >
            Anlegen
          </Button>
          <Button disabled={mut.isPending} onClick={() => umschalten(false)}>
            Abbrechen
          </Button>
        </Space>
        <SpeicherFehler
          fehler={mut.error}
          titel="Nicht angelegt"
          fallback="Anlegen fehlgeschlagen"
        />
      </Stapel>
    </div>
  );
}
