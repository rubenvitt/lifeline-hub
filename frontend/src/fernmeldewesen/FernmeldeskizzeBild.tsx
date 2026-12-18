/**
 * Die taktische Fernmeldeskizze des S6 (LFH-893) — Zeichenfläche, Palette, Werkzeugleiste und
 * Eigenschaftspaneel. Herleitung: `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/design.md`
 * (D1 Fläche, D4 Lage und ruhige Fläche, D6 Bedienung, D8 Rechte, D10 Hervorheben und Filter,
 * D13 Druck). Die Logik steht rein und getestet in `fernmeldewesen/skizze/` (`ansicht.ts` Zoom,
 * `ebenen.ts` Filter und Hervorheben, `geometrie.ts` Treffer, `bedienung.ts` Fokusfolge, Tasten
 * und Rechte, `wirkung.ts` was Ziehen und Tasten schreiben, `schriftfeld.ts`); diese Datei
 * verbindet sie. Die Fläche ruft nie selbst das API: jede Änderung geht über `aktionen`.
 *
 * ── Props ────────────────────────────────────────────────────────────────────────────────────
 * - `netz` — das Modell aus `baueFernmeldenetz` (`fernmeldewesen/fernmeldeskizze.ts`), live von der Seite.
 * - `aktionen` — die Schreibwege (`fernmeldewesen/skizzenAktionen.ts`, umgesetzt in
 *   `fernmeldewesen/useSkizzenAktionen.ts`); `null` = ohne Schreibrecht im Einsatz: schreibgeschützt,
 *   Hervorheben, Filtern und Zoomen gehen weiter.
 * - `einsatzbezeichnung` — für Titel und Herausgeber-Vorgabe des Schriftfelds.
 * - `gewaehlt?` / `onWahl?` — das gewählte Element (Schlüssel aus dem Netz, z. B. `eh-10`,
 *   `sg-2`, `sg-2~eh-10`, `vb-8`, `be-4`, `schriftfeld`). Mit `gewaehlt` gesteuert (z. B. Sprung
 *   ‹ › im Kopf der Pläne): die Fläche holt das Element in den sichtbaren Ausschnitt. Ohne `gewaehlt`
 *   hält die Fläche die Wahl selbst und meldet sie nur über `onWahl`.
 * - `druckFormat?` / `onDruckFormat?` — Papierformat (`'a3'` Vorgabe, `'a4'`). Nur mit
 *   `onDruckFormat` steht die Segmentleiste „Papierformat“ in der Werkzeugleiste.
 * - `druckt?` — steht die Seite im Druck? Vorgabe `useDruckModus()`. Im Druck: keine
 *   Bedienelemente, keine Hervorhebung, kein Filter, keine Wahl; die `viewBox` umfasst die ganze
 *   Skizze samt Schriftfeld.
 * - `befehle?` — der Befehlsstapel für Rückgängig/Wiederholen; Vorgabe ein eigener je Montage.
 *   Die Seite reicht einen, wenn er einen Wechsel der Darstellung überleben soll.
 * - `onHalten?` — meldet, ob die Fläche gerade hält (ruhige Fläche, LFH-1037): die Seite hält dann
 *   die Höhe dessen, was über der Fläche steht (Quellenzeilen).
 *
 * ── Ruhige Fläche (LFH-893 D4, LFH-1037) ─────────────────────────────────────────────────────
 * Solange Zeiger (ohne Touch) oder Fokus in der Fläche liegen, ändert nichts, was ein anderer
 * Arbeitsplatz tut, den Ort eines Elements am Schirm: auto-gelegte Plätze sind eingefroren
 * (`gehalten`), gespeicherte Lagen und Bereiche warten (`skizze/ruhigeFlaeche.ts`), der Maßstab
 * der eingepassten Ansicht steht, und der Bildlauf gleicht aus, was darüber wächst
 * (`skizze/useAmSchirmHalten.ts`). Eigenes gilt sofort; nach dem eigenen Schreiben folgt das
 * Element dem Stand.
 *
 * ── Druck (Schnittstelle zur Seite) ──────────────────────────────────────────────────────────
 * Die Seite setzt `skizzenDruckKlasse(druckFormat)` (`fernmeldewesen/skizze/druckformat.ts`) an das Element
 * in der Druckwurzel, das Druckkopf, Plankopf und diese Komponente trägt; daraus macht
 * `fernmeldewesen/skizze/skizzeDruck.css` die benannte Druckseite A3 bzw. A4 quer. Die Funkplan-Tabelle als
 * Anlage folgt mit der Umbruchmechanik von `druck/druck.css` auf einer neuen Seite. Bedienung
 * trägt `lfh-skizze-bedienung` und fehlt im Druck.
 *
 * ── `data-lfh` für e2e ───────────────────────────────────────────────────────────────────────
 * `fernmeldeskizze` (Wurzel), `skizze-flaeche`, `skizze-element` (mit `data-key`,
 * `data-gewaehlt`), `skizze-griff` (`data-griff` kreis/ecke), `skizze-werkzeugleiste`,
 * `skizze-zoom-ein`, `skizze-zoom-aus`, `skizze-einpassen`, `skizze-rueckgaengig`,
 * `skizze-wiederholen`, `skizze-neu-anordnen`, `skizze-palette`, `skizze-palette-knopf`,
 * `skizze-palette-eintrag` (`data-key`), `skizze-palette-setzen`, `skizze-anlegen-extern`,
 * `skizze-anlegen-komponente`, `skizze-anlegen-bereich`, `skizze-paneel`, `skizze-paneel-titel`,
 * `skizze-paneel-leer`, `skizze-rechte-grund`, `skizze-meldung`, `skizze-kanaele`,
 * `skizze-verbinden`, `skizze-verbinden-dialog`, `skizze-verbinden-suche`, `skizze-verbinden-ziel`
 * (Eintrag jedes Auswahlschritts), `skizze-artwahl`, `skizze-betriebsartwahl`,
 * `skizze-kontextmenue`, `skizze-status`, `skizze-fehlend`, `inspector-sprung`.
 */
import { DndContext, DragOverlay, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Flex, Typography } from 'antd';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { Verbindungsart } from '../api/fernmeldeskizzeVertrag';
import type { Betriebsart, SkizzenLage } from '../api/types';
import { useDruckModus } from '../components/druck/useDruckModus';
import { useRollen } from '../components/instrument/index';
import Tastenkuerzel from '../components/Tastenkuerzel';
import { useViewport } from '../components/useViewport';
import { ZugPointerSensor } from '../components/zugPointerSensor';
import PunktankerMenue from '../components/PunktankerMenue';
import type { ElementLueckeArt, Fernmeldenetz } from './fernmeldeskizze';
import { useEingabeAmOrt } from './eingabeAmOrt/EingabeAmOrt';
import type { AngabenFeld } from './eingabeAmOrt/kommunikationsangaben';
import { layoutFernmeldenetz, type Platz } from './fernmeldeskizzeLayout';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import type { SkizzenAktionen } from './skizzenAktionen';
import SprechgruppeEntfernenDialog from './SprechgruppeEntfernenDialog';
import SprechgruppeZuordnenDialog from './SprechgruppeZuordnenDialog';
import type { SprechgruppenZeile, TeilnehmerAngabe } from './sprechgruppenplan';
import { KEIN_SCHREIBRECHT_IM_EINSATZ } from './skizze/bedienung';
import { Befehlsstapel } from './skizzenBefehle';
import { VERBINDUNGSARTEN, bedingungszeichenText, verbindungsartWort } from './skizzenZeichen';
import {
  ZOOM_SCHRITT,
  eingepasst,
  zeige,
  zoome,
  type Ansicht,
  type Groesse,
  type Punkt,
} from './skizze/ansicht';
import {
  fokusfolge,
  flaechenGrund,
  griffGrund,
  lageGrund,
  type Bedienkontext,
  type TastenBefehl,
  tastenBefehl,
} from './skizze/bedienung';
import { DRUCKFORMAT_VORGABE, type Druckformat } from './skizze/druckformat';
import {
  hervorhebung,
  schneideVoll,
  sichtbarImAusschnitt,
  sichtbarImFilter,
  teileStichSchluessel,
  type Ebenenfilter,
} from './skizze/ebenen';
import Eigenschaftspaneel from './skizze/Eigenschaftspaneel';
import { elementRechteck, flaechenAusdehnung } from './skizze/geometrie';
import { schriftfeldAngaben, schriftfeldBlock } from './skizze/schriftfeld';
import {
  AnlegenDialog,
  ArtDialog,
  Rueckfrage,
  VerbindenDialog,
  type AnlegenArt,
} from './skizze/SkizzenDialoge';
import { SkizzenLueckenKontext, type SkizzenLueckenBedienung } from './skizze/SkizzenElemente';
import SkizzenFlaeche, { FLAECHE_VORGABE, type FlaechenApi } from './skizze/SkizzenFlaeche';
import SkizzenPalette from './skizze/SkizzenPalette';
import SkizzenWerkzeugleiste from './skizze/SkizzenWerkzeugleiste';
import { gehaltenesNetz, gibFrei, halteAn, type Halt } from './skizze/ruhigeFlaeche';
import { useAmSchirmHalten } from './skizze/useAmSchirmHalten';
import { useSkizzenHandlungen } from './skizze/useSkizzenHandlungen';
import {
  ablageWirkung,
  neueVerbindung,
  tastenWirkung,
  type Wirkung,
  type ZiehDaten,
} from './skizze/wirkung';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import './skizze/skizzeDruck.css';

export interface FernmeldeskizzeBildProps {
  netz: Fernmeldenetz;
  aktionen: SkizzenAktionen | null;
  einsatzbezeichnung: string;
  /** Der Einsatz ist eine Übung: das Schriftfeld trägt „ÜBUNG“ (LLH-1725). */
  uebung?: boolean;
  gewaehlt?: string | null;
  onWahl?: (key: string | null) => void;
  druckFormat?: Druckformat;
  onDruckFormat?: (format: Druckformat) => void;
  druckt?: boolean;
  befehle?: Befehlsstapel;
  onHalten?: (halten: boolean) => void;
  /**
   * Die Kanalbelegung des Funkplans (`baueSprechgruppenplan`, dieselben Quellen): aus ihr kommt, ob
   * die Teilnehmer einer Sprechgruppe vollständig bekannt sind, bevor „Entfernen“ sie löst
   * (LLH-2413). Fehlt sie, ist „Entfernen“ gesperrt.
   */
  sprechgruppenplan?: readonly SprechgruppenZeile[];
  /**
   * Warum `aktionen` fehlt (ohne Verbindung, Schreibrecht entzogen); steht in den Dialogen
   * „Teilnehmer hinzufügen“ und „Entfernen“, solange der Weg fehlt. Fehlt auch er, der Wortlaut
   * für fehlendes Schreibrecht.
   */
  schreibGrund?: string | null;
  /**
   * „Nur Lücken“ aus dem gemeinsamen Kopf der Pläne (LLH-2603): was keine Lücke trägt, tritt
   * zurück, zusätzlich zur Ebene der Werkzeugleiste.
   */
  nurLuecken?: boolean;
  /**
   * Elemente des Ausschnitts (`fernmeldewesen/ausschnitt.ts`, `elemente`); `null` = Gesamt. Was
   * außerhalb steht, tritt zurück (Ruben 15.12.2026), Lückenzeilen nie (LFH-1039).
   */
  ausschnitt?: ReadonlySet<string> | null;
}

/**
 * Welches Feld der Eingabe am Ort eine Lücke an einer Stelle öffnet (LLH-2603 Teil B). Die Lücken
 * der Schiene öffnen „Teilnehmer hinzufügen“, „keine Leitstelle“ am Kasten der Einsatzleitung
 * „Externe Stelle anlegen“ mit Art Leitstelle.
 */
const FELD_DER_LUECKE: Partial<Record<ElementLueckeArt, AngabenFeld>> = {
  'ohne-sprechgruppe': 'sprechgruppe',
  'keine-gemeinsame': 'sprechgruppe',
  'ohne-funkrufname': 'rufname',
  'ohne-telefon': 'telefon',
  leitstelle: 'telefon',
};

/** Größe eines neuen Bereichs in Skizzeneinheiten. */
const BEREICH_NEU = { breite: 320, hoehe: 192 };

type Dialog =
  | { art: 'anlegen'; was: AnlegenArt }
  | { art: 'verbinden'; quelle: string }
  | { art: 'artwahl'; von: string; nach: string }
  | { art: 'komponente-entfernen'; key: string }
  | { art: 'sprechgruppe-zuordnen'; id: number }
  | { art: 'sprechgruppe-entfernen'; id: number }
  | { art: 'neu-anordnen' };

interface Kontextmenue {
  key: string;
  anker: Punkt;
}

/** Wo die Meldung eines Elements steht: die einer Stichleitung an ihrer Stelle. */
function meldungsElement(key: string): string {
  return teileStichSchluessel(key)?.stelle ?? key;
}

function istEingabe(ziel: EventTarget | null): boolean {
  const el = ziel as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return (
    el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    el.closest('.ant-modal, .ant-dropdown, .ant-select-dropdown, .ant-picker-dropdown') != null
  );
}

/** Die Fläche nach Zustand der Quellen: ohne Abschnitte keine Fläche, nur der Grund. */
export default function FernmeldeskizzeBild(props: FernmeldeskizzeBildProps) {
  const { netz } = props;
  const { rollen } = useRollen();
  if (!netz.darstellbar) {
    const gruende = netz.fehlend.map((f) => `${f.name}: ${ZUSTAND_GRUND[f.zustand]}`).join(' · ');
    return (
      <Typography.Paragraph style={{ color: rollen.gedaempft }} data-lfh="skizze-fehlend">
        {`Keine Skizze darstellbar — ${gruende || 'Abschnitte: nicht geladen'}`}
      </Typography.Paragraph>
    );
  }
  // Je Einsatz eine eigene Fläche (Review O6): die Seite bleibt beim Einsatzwechsel montiert
  // (Outlet ohne Schlüssel), eigene Lagen, bestätigte Versionen, Status, eigener Stapel und Wahl
  // gehören aber zum alten Einsatz — `ab-1` ist dort ein anderer Abschnitt.
  return <Skizze key={netz.einsatzId} {...props} />;
}

function Skizze({
  netz: netzDerSeite,
  aktionen,
  einsatzbezeichnung,
  uebung = false,
  gewaehlt: gewaehltVonAussen,
  onWahl,
  druckFormat = DRUCKFORMAT_VORGABE,
  onDruckFormat,
  druckt: druckVonAussen,
  befehle: befehleVonAussen,
  onHalten: onHaltenVonAussen,
  sprechgruppenplan,
  schreibGrund,
  nurLuecken = false,
  ausschnitt = null,
}: FernmeldeskizzeBildProps) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const { istSchmal, istBeruehrung, abBreite } = useViewport();
  const druckModus = useDruckModus();
  const druck = druckVonAussen ?? druckModus;
  const navigate = useNavigate();
  const [eigenerStapel] = useState(() => new Befehlsstapel());
  // „Neu anordnen“ gilt sofort (LLH-2524): Der Cache trägt den verworfenen Stand mit der Antwort,
  // das Netz der Seite aber erst nach der Meldung des Query-Clients (`setQueryData` meldet über
  // `setTimeout`). Bis dahin steht die Fläche schon ohne Lagen; sonst hielte ein Halten, das in
  // dieser Lücke beginnt (der Dialog verschwindet unter dem stehenden Zeiger), die verworfenen
  // Lagen fest, und mit `gehalten` die alten Plätze, bis der Zeiger die Fläche verlässt.
  const [verworfen, setVerworfen] = useState<Fernmeldenetz['lage'] | null>(null);
  const netz = useMemo(
    () =>
      verworfen != null && netzDerSeite.lage === verworfen
        ? { ...netzDerSeite, lage: new Map<string, SkizzenLage>() }
        : netzDerSeite,
    [netzDerSeite, verworfen],
  );
  // Ruhige Fläche, Teil Netz (LFH-1037 D1): Fremdes wartet, eigenes Schreiben gibt frei.
  const [halt, setHalt] = useState<Halt | null>(null);
  const gibEigenesFrei = useCallback(
    (key: string) => setHalt((alt) => (alt ? gibFrei(alt, key) : alt)),
    [],
  );
  const gezeigt = useMemo(() => gehaltenesNetz(netz, halt), [netz, halt]);
  const h = useSkizzenHandlungen(
    gezeigt,
    aktionen,
    befehleVonAussen ?? eigenerStapel,
    gibEigenesFrei,
  );
  const angezeigt = h.angezeigt;
  const kontext: Bedienkontext = useMemo(
    () => ({ aktionen: aktionen != null, mobil: istSchmal }),
    [aktionen, istSchmal],
  );
  const lageFrei = lageGrund(angezeigt, kontext) == null;
  const paletteId = useId();
  const wurzel = useRef<HTMLDivElement | null>(null);
  const paneelTitel = useRef<HTMLHeadingElement | null>(null);
  const api = useRef<FlaechenApi | null>(null);
  const flaechenHuelle = useRef<HTMLDivElement | null>(null);

  // ── Wahl, Fokus, Zeiger ───────────────────────────────────────────────────────────────────
  const gesteuert = gewaehltVonAussen !== undefined;
  const [eigeneWahl, setEigeneWahl] = useState<string | null>(null);
  const gewaehlt = gesteuert ? gewaehltVonAussen : eigeneWahl;
  const waehle = useCallback(
    (key: string | null) => {
      if (!gesteuert) setEigeneWahl(key);
      onWahl?.(key);
    },
    [gesteuert, onWahl],
  );
  const folge = useMemo(() => fokusfolge(angezeigt), [angezeigt]);
  const [fokusWunsch, setFokus] = useState<string | null>(null);
  const fokus =
    fokusWunsch != null && folge.includes(fokusWunsch)
      ? fokusWunsch
      : gewaehlt != null && folge.includes(gewaehlt)
        ? gewaehlt
        : (folge[0] ?? null);
  const [zeiger, setZeiger] = useState<string | null>(null);
  const [filter, setFilter] = useState<Ebenenfilter>('alle');

  // ── Layout mit ruhiger Fläche (D4) ────────────────────────────────────────────────────────
  const [gehalten, setGehalten] = useState<ReadonlyMap<string, Platz> | null>(null);
  const layout = useMemo(
    () => layoutFernmeldenetz(angezeigt, gehalten ? { gehalten } : {}),
    [angezeigt, gehalten],
  );
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  const netzRef = useRef(netz);
  const netzDerSeiteRef = useRef(netzDerSeite);
  const effektivRef = useRef<Ansicht | null>(null);
  const haltenVonAussen = useRef(onHaltenVonAussen);
  useLayoutEffect(() => {
    netzRef.current = netz;
    netzDerSeiteRef.current = netzDerSeite;
    haltenVonAussen.current = onHaltenVonAussen;
  }, [netz, netzDerSeite, onHaltenVonAussen]);
  const onHalten = useCallback((halten: boolean) => {
    setGehalten((alt) => (halten ? (alt ?? layoutRef.current.plaetze) : null));
    setHalt((alt) => (halten ? (alt ?? halteAn(netzRef.current)) : null));
    setGehalteneAnsicht((alt) => (halten ? (alt ?? effektivRef.current) : null));
    haltenVonAussen.current?.(halten);
  }, []);

  // ── Schriftfeld und Ausdehnung ────────────────────────────────────────────────────────────
  const block = useMemo(
    () =>
      schriftfeldBlock(
        schriftfeldAngaben(
          angezeigt.schriftfeld,
          einsatzbezeichnung,
          angezeigt.stand,
          (z) => zeitpunkt(z, konventionen),
          uebung,
        ),
      ),
    [angezeigt.schriftfeld, angezeigt.stand, einsatzbezeichnung, konventionen, uebung],
  );
  const { inhalt, schriftfeld } = useMemo(
    () => flaechenAusdehnung(layout, angezeigt.bereiche, block),
    [layout, angezeigt.bereiche, block],
  );
  const sfRechteck = { ...schriftfeld, breite: block.breite, hoehe: block.hoehe };

  // ── Ansicht ───────────────────────────────────────────────────────────────────────────────
  const [flaeche, setFlaeche] = useState<Groesse>(FLAECHE_VORGABE);
  const [ansicht, setAnsicht] = useState<Ansicht | null>(null);
  // LFH-1037 D3: beim Halten steht der Maßstab, auch wenn die Ausdehnung wächst.
  const [gehalteneAnsicht, setGehalteneAnsicht] = useState<Ansicht | null>(null);
  const effektiv = ansicht ?? gehalteneAnsicht ?? eingepasst(inhalt, flaeche);
  useLayoutEffect(() => {
    effektivRef.current = effektiv;
  }, [effektiv]);
  const einpassen = () => {
    setAnsicht(null);
    setGehalteneAnsicht((alt) => (alt ? eingepasst(inhalt, flaeche) : null));
  };
  const onFlaeche = useCallback((g: Groesse) => {
    setFlaeche((alt) => (alt.breite === g.breite && alt.hoehe === g.hoehe ? alt : g));
  }, []);
  const zoom = (richtung: 1 | -1) =>
    setAnsicht(zoome(effektiv, ZOOM_SCHRITT ** richtung, flaeche, inhalt));

  // Neue Wahl (von außen wie der Sprung im Plankopf, oder per Tab, der wählt): Fokus dorthin und in den
  // sichtbaren Ausschnitt holen — Fokus nie verdeckt (Prüfliste Kriterium 13).
  const [letzteWahl, setLetzteWahl] = useState(gewaehlt);
  if (gewaehlt !== letzteWahl) {
    setLetzteWahl(gewaehlt);
    if (gewaehlt != null) {
      setFokus(gewaehlt);
      const r = elementRechteck(angezeigt, layout.plaetze, sfRechteck, gewaehlt);
      if (r && ansicht) setAnsicht(zeige(ansicht, flaeche, r));
    }
  }

  // ── Rechte je Element (D8) ────────────────────────────────────────────────────────────────
  const griff = useCallback(
    (key: string) => !druck && griffGrund(angezeigt, key, kontext) == null,
    [druck, angezeigt, kontext],
  );
  const ziehbar = useCallback(
    (key: string) => {
      if (druck) return false;
      if (angezeigt.stellen.some((s) => s.key === key)) {
        return lageFrei || griffGrund(angezeigt, key, kontext) == null;
      }
      return (
        lageFrei &&
        (angezeigt.schienen.some((s) => s.key === key) ||
          angezeigt.bereiche.some((b) => b.key === key))
      );
    },
    [druck, angezeigt, kontext, lageFrei],
  );

  // ── Dialoge, Kontextmenü ──────────────────────────────────────────────────────────────────
  const [dialog, setDialog] = useState<Dialog | null>(null);
  /**
   * Stelle, die nach dem Schließen eines Dialogs den Fokus bekommt (LLH-2310). Erst wenn der
   * Dialog ausgehängt ist: solange er steht, hält seine Fokusfalle den Fokus fest, und mit dem
   * Aushängen fiele er sonst auf `body` – das nächste V ginge ins Leere.
   */
  const fokusNachDialog = useRef<string | null>(null);
  useEffect(() => {
    if (dialog !== null || fokusNachDialog.current === null) return;
    const key = fokusNachDialog.current;
    fokusNachDialog.current = null;
    api.current?.fokussiere(key);
  }, [dialog]);
  const [menue, setMenue] = useState<Kontextmenue | null>(null);
  const [artMenue, setArtMenue] = useState<{ von: string; nach: string; anker: Punkt } | null>(
    null,
  );
  const relativ = (p: Punkt): Punkt => {
    const r = wurzel.current?.getBoundingClientRect();
    return { x: p.x - (r?.left ?? 0), y: p.y - (r?.top ?? 0) };
  };

  const verbindenErlaubt = (key: string) =>
    angezeigt.stellen.some((s) => s.key === key) &&
    (griffGrund(angezeigt, key, kontext) == null || lageFrei);

  const ohneFehler = (p: Promise<unknown>) => void p.catch(() => {});

  /** Führt eine Wirkung aus; ein Scheitern steht schon am Element (Handlungen). */
  const fuehreAus = (w: Wirkung, anker?: Punkt) => {
    switch (w.art) {
      case 'nichts':
        return;
      case 'abgelehnt':
        h.melde(w.element, w.grund);
        return;
      case 'verschiebe':
        ohneFehler(h.verschieben(w.key, w.ziel, w.vorher));
        return;
      case 'schieneSetzen':
        ohneFehler(h.setzeSchiene(w.key, w.ziel));
        waehle(w.key);
        return;
      case 'bereich': {
        const b = angezeigt.bereiche.find((x) => x.key === w.key);
        if (b) ohneFehler(h.aendereBereich(b, w.felder));
        return;
      }
      case 'zuordnen':
        ohneFehler(h.zuordnen(w.stelle, w.sprechgruppeId));
        return;
      case 'loese':
        ohneFehler(h.loesen(w.stelle, w.sprechgruppeId));
        return;
      case 'verbinden':
        if (anker && !istBeruehrung)
          setArtMenue({ von: w.von, nach: w.nach, anker: relativ(anker) });
        else setDialog({ art: 'artwahl', von: w.von, nach: w.nach });
        return;
      case 'entferneVerbindung': {
        const v = angezeigt.verbindungen.find((x) => x.key === w.key);
        if (v) {
          ohneFehler(h.entferneVerbindung(v));
          waehle(null);
        }
        return;
      }
      case 'entferneBereich': {
        const b = angezeigt.bereiche.find((x) => x.key === w.key);
        if (b) {
          ohneFehler(h.entferneBereich(b));
          waehle(null);
        }
        return;
      }
      case 'frage':
        setDialog({ art: 'komponente-entfernen', key: w.key });
        return;
    }
  };

  /** Wie viel über die Teilnehmer feststeht: die Rechnung der Kanalbelegung, nie eine eigene. */
  const entfernenAngabe = (id: number): TeilnehmerAngabe =>
    sprechgruppenplan?.find((z) => z.id === id)?.teilnehmer ?? { art: 'unbekannt', fehlend: [] };

  const verbinde = (von: string, nach: string, art: Verbindungsart) =>
    h.verbinden(von, nach, neueVerbindung(art));

  const oeffneVerbinden = (key: string) => {
    const grund = verbindenErlaubt(key)
      ? null
      : (griffGrund(angezeigt, key, kontext) ?? 'nicht möglich');
    if (grund) h.melde(key, grund);
    else setDialog({ art: 'verbinden', quelle: key });
  };

  const entfernenFrage = (key: string) =>
    fuehreAus(
      angezeigt.bereiche.some((b) => b.key === key)
        ? { art: 'entferneBereich', key }
        : { art: 'frage', key },
    );

  // ── Tasten ────────────────────────────────────────────────────────────────────────────────
  const onTaste = (befehl: TastenBefehl, key: string | null) => {
    switch (befehl.art) {
      case 'rueckgaengig':
        if (aktionen) void h.rueckgaengig();
        return;
      case 'wiederholen':
        if (aktionen) void h.wiederholen();
        return;
      case 'abwaehlen': {
        // Escape quittiert erst die Meldung am Element, erst das nächste wählt ab (Prüfliste O4).
        const melder = key == null ? null : meldungsElement(key);
        if (melder != null && h.meldungen.has(melder)) h.quittiere(melder);
        else waehle(null);
        return;
      }
      case 'zoom':
        zoom(befehl.richtung);
        return;
      case 'einpassen':
        setAnsicht(null);
        return;
      default:
        break;
    }
    if (key == null) return;
    switch (befehl.art) {
      case 'oeffne':
        waehle(key);
        // Erst nach dem Rendern steht das Paneel des Elements.
        requestAnimationFrame(() => paneelTitel.current?.focus());
        return;
      case 'verbinden':
        oeffneVerbinden(key);
        return;
      case 'menue': {
        const anker = api.current?.ankerVon(key);
        waehle(key);
        setMenue({ key, anker: relativ(anker ?? { x: 0, y: 0 }) });
        return;
      }
      case 'verschiebe':
      case 'groesse':
      case 'entferne':
        fuehreAus(tastenWirkung(angezeigt, layout.plaetze, kontext, befehl, key));
        return;
      default:
        return;
    }
  };

  /** Strg+Z/Strg+Y auch, wenn der Fokus auf Werkzeugleiste oder Paneel steht, nie in Feldern. */
  const wurzelTaste = (e: KeyboardEvent<HTMLDivElement>) => {
    if (istEingabe(e.target)) return;
    const befehl = tastenBefehl(e);
    if (befehl?.art === 'rueckgaengig' || befehl?.art === 'wiederholen') {
      e.preventDefault();
      onTaste(befehl, null);
    }
  };

  // ── Ziehen ────────────────────────────────────────────────────────────────────────────────
  const sensoren = useSensors(
    useSensor(ZugPointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const [aktivDaten, setAktivDaten] = useState<ZiehDaten | null>(null);
  const zugEnde = (e: DragEndEvent) => {
    setAktivDaten(null);
    const daten = e.active.data.current as ZiehDaten | undefined;
    if (!daten) return;
    const start = e.activatorEvent as PointerEvent | null;
    const client =
      start && typeof start.clientX === 'number'
        ? { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y }
        : null;
    const ende = client ? (api.current?.zuSkizze(client.x, client.y) ?? null) : null;
    const s = effektiv.skala;
    fuehreAus(
      ablageWirkung(angezeigt, layout.plaetze, kontext, {
        daten,
        ende,
        weg: { x: e.delta.x / s, y: e.delta.y / s },
      }),
      client ?? undefined,
    );
  };

  /** Palette per Knopf: die Schiene in die Mitte des sichtbaren Ausschnitts. */
  const aufFlaeche = (sprechgruppeId: number) => {
    const mitte = {
      x: effektiv.x + flaeche.breite / effektiv.skala / 2,
      y: effektiv.y + flaeche.hoehe / effektiv.skala / 2,
    };
    fuehreAus(
      ablageWirkung(angezeigt, layout.plaetze, kontext, {
        daten: { art: 'palette', sprechgruppeId },
        ende: mitte,
        weg: { x: 0, y: 0 },
      }),
    );
  };

  /**
   * Legt die einsatzlokale Sprechgruppe an und setzt ihre Schiene in die Mitte des Ausschnitts
   * (wie der Palettenknopf „Setzen“). Gibt es Betriebsart und Bezeichnung schon, entsteht kein
   * Rückgängig-Eintrag (`useSkizzenHandlungen.legeSprechgruppeAn`).
   */
  const sprechgruppeAnlegen = async (bezeichnung: string, betriebsart: Betriebsart) => {
    const name = bezeichnung.trim();
    const vorhanden = angezeigt.sprechgruppen.some(
      (s) => s.betriebsart === betriebsart && s.bezeichnung.trim() === name,
    );
    const id = await h.legeSprechgruppeAn(name, betriebsart, vorhanden);
    aufFlaeche(id);
  };

  /**
   * „Verbinden mit …“ › „‹Name› als Sprechgruppe anlegen“ (LLH-2413, R2): legt an, ohne eigenen
   * Rückgängig-Eintrag, und ordnet mit der vorhandenen Handlung zu; deren Rückgängig löst nur die
   * Zuordnung, die Sprechgruppe bleibt. Scheitert das Zuordnen, steht die Sprechgruppe schon im
   * Netz und ist dann ein Ziel der Liste.
   */
  const sprechgruppeAnlegenUndZuordnen = async (
    quelle: string,
    bezeichnung: string,
    betriebsart: Betriebsart,
  ) => {
    if (!aktionen) throw new Error('Die Skizze ist schreibgeschützt.');
    const neu = await aktionen.legeSprechgruppeAn(bezeichnung.trim(), betriebsart);
    await h.zuordnen(quelle, neu.id);
  };

  const bereichAnlegen = (bezeichnung: string) => {
    const x = Math.max(
      0,
      Math.round(effektiv.x + flaeche.breite / effektiv.skala / 2 - BEREICH_NEU.breite / 2),
    );
    const y = Math.max(
      0,
      Math.round(effektiv.y + flaeche.hoehe / effektiv.skala / 2 - BEREICH_NEU.hoehe / 2),
    );
    return h.legeBereichAn({ x: x - (x % 8), y: y - (y % 8), ...BEREICH_NEU, bezeichnung });
  };

  // ── Darstellung ───────────────────────────────────────────────────────────────────────────
  const breit = abBreite('xl');
  const paletteDa = lageFrei && !druck;
  const [paletteOffen, setPaletteOffen] = useState<boolean | null>(null);
  // Offen erst ab `xxl`: am Fükw (1366 px mit Modulpanel) gehört die Breite der Fläche.
  const paletteZeigen = paletteDa && (paletteOffen ?? abBreite('xxl'));
  const hervor = druck ? null : hervorhebung(angezeigt, zeiger ?? gewaehlt);
  const voll = druck
    ? null
    : schneideVoll(
        sichtbarImFilter(angezeigt, filter),
        nurLuecken ? sichtbarImFilter(angezeigt, 'luecken') : null,
        ausschnitt ? sichtbarImAusschnitt(angezeigt, ausschnitt) : null,
      );
  const schreibt = aktionen != null && !istSchmal;
  const meldungsKey = gewaehlt ? meldungsElement(gewaehlt) : null;
  const meldung = meldungsKey ? (h.meldungen.get(meldungsKey) ?? null) : null;

  const menueStelle = menue ? angezeigt.stellen.find((s) => s.key === menue.key) : undefined;
  const menueStich = menue ? teileStichSchluessel(menue.key) : null;
  const menueItems = menue
    ? [
        // Das Kürzel steht am Eintrag (Bedien-Leitlinie: keine Tastenlegende als Satz).
        {
          key: 'eigenschaften',
          label: 'Eigenschaften',
          extra: <Tastenkuerzel>Enter</Tastenkuerzel>,
        },
        ...(menueStelle && verbindenErlaubt(menueStelle.key)
          ? [
              {
                key: 'verbinden',
                label: 'Verbinden mit …',
                extra: <Tastenkuerzel>V</Tastenkuerzel>,
              },
            ]
          : []),
        ...(menueStelle?.ziel
          ? [
              {
                key: 'datensatz',
                // Derselbe Wortlaut wie im Eigenschaftspaneel.
                label:
                  menueStelle.art === 'extern' ? 'zum Kommunikationsplan ›' : 'zum Datensatz ›',
              },
            ]
          : []),
        ...(menueStich && griffGrund(angezeigt, menueStich.stelle, kontext) == null
          ? [
              {
                key: 'loesen',
                label: 'Lösen',
                danger: true,
                extra: <Tastenkuerzel>Entf</Tastenkuerzel>,
              },
            ]
          : []),
        ...(lageFrei &&
        (angezeigt.verbindungen.some((v) => v.key === menue.key) ||
          angezeigt.bereiche.some((b) => b.key === menue.key) ||
          menueStelle?.art === 'komponente')
          ? [
              {
                key: 'entfernen',
                label: 'Entfernen',
                danger: true,
                extra: <Tastenkuerzel>Entf</Tastenkuerzel>,
              },
            ]
          : []),
      ]
    : [];
  const menueWahl = (wahl: string) => {
    const key = menue?.key;
    setMenue(null);
    if (!key) return;
    if (wahl === 'eigenschaften') onTaste({ art: 'oeffne' }, key);
    else if (wahl === 'verbinden') oeffneVerbinden(key);
    else if (wahl === 'datensatz' && menueStelle?.ziel) void navigate(menueStelle.ziel);
    else if (wahl === 'loesen' || wahl === 'entfernen') {
      if (angezeigt.bereiche.some((b) => b.key === key) || menueStelle) entfernenFrage(key);
      else onTaste({ art: 'entferne' }, key);
    }
  };

  // LFH-1037 D2: beim Halten bleibt die Fläche am Schirm, was darüber wächst, gleicht der Bildlauf aus.
  useAmSchirmHalten(flaechenHuelle, halt != null && !druck);

  const flaechenHoehe = druck ? undefined : istSchmal ? '60vh' : 'clamp(360px, 68vh, 960px)';
  const spalten = [
    paletteZeigen ? 'auto' : null,
    'minmax(0, 1fr)',
    !druck && breit ? 'minmax(280px, 340px)' : null,
  ].filter(Boolean);

  const statusText = h.laeuft ? `${h.laeuft} …` : (h.letzte?.text ?? '');

  // ── Lückenfelder am Element (LLH-2603 Teil B) ───────────────────────────────────────────────
  const amOrt = useEingabeAmOrt();
  const lueckenBedienung: SkizzenLueckenBedienung | null = druck
    ? null
    : {
        sperre: (element, art) => {
          if (element.startsWith('sg-')) return flaechenGrund(kontext);
          if (element === 'fs' && art === 'leitstelle') return lageGrund(angezeigt, kontext);
          const feld = FELD_DER_LUECKE[art];
          if (!feld) return KEIN_SCHREIBRECHT_IM_EINSATZ;
          const r = amOrt.recht(element, feld);
          return r.darf ? null : r.grund;
        },
        oeffne: (element, art, anker) => {
          if (element.startsWith('sg-')) {
            setDialog({ art: 'sprechgruppe-zuordnen', id: Number(element.slice(3)) });
            return;
          }
          if (element === 'fs' && art === 'leitstelle') {
            setDialog({ art: 'anlegen', was: 'extern' });
            return;
          }
          const feld = FELD_DER_LUECKE[art];
          if (feld) amOrt.oeffne({ stelle: element, feld, anker });
        },
      };

  return (
    <SkizzenLueckenKontext.Provider value={lueckenBedienung}>
      <div
        ref={wurzel}
        data-lfh="fernmeldeskizze"
        className="lfh-skizze"
        style={{ position: 'relative' }}
        onKeyDown={wurzelTaste}
      >
        {!druck ? (
          <SkizzenWerkzeugleiste
            palette={
              paletteDa
                ? {
                    offen: paletteZeigen,
                    onUmschalten: () => setPaletteOffen(!paletteZeigen),
                    steuert: paletteId,
                  }
                : null
            }
            onZoom={zoom}
            onEinpassen={einpassen}
            eingepasst={ansicht == null}
            filter={filter}
            onFilter={setFilter}
            befehle={
              schreibt
                ? {
                    stand: h.stand,
                    onRueckgaengig: () => void h.rueckgaengig(),
                    onWiederholen: () => void h.wiederholen(),
                  }
                : null
            }
            onNeuAnordnen={lageFrei ? () => setDialog({ art: 'neu-anordnen' }) : null}
            druck={onDruckFormat ? { format: druckFormat, onFormat: onDruckFormat } : null}
          />
        ) : null}
        {netz.fehlend.length > 0 ? (
          <div
            style={{ color: rollen.gedaempft, marginBlockEnd: token.marginSM }}
            data-lfh="skizze-fehlend"
          >
            {netz.fehlend.map((f) => `${f.name}: ${ZUSTAND_GRUND[f.zustand]}`).join(' · ')}
          </div>
        ) : null}
        <DndContext
          sensors={sensoren}
          onDragStart={(e) =>
            setAktivDaten((e.active.data.current as ZiehDaten | undefined) ?? null)
          }
          onDragCancel={() => setAktivDaten(null)}
          onDragEnd={zugEnde}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: spalten.join(' '),
              gap: token.marginMD,
              alignItems: 'start',
            }}
          >
            {paletteZeigen ? (
              <div id={paletteId} style={{ maxHeight: flaechenHoehe, overflowY: 'auto' }}>
                <SkizzenPalette
                  netz={angezeigt}
                  onAufFlaeche={aufFlaeche}
                  onZeige={(key) => {
                    waehle(key);
                    api.current?.fokussiere(key);
                  }}
                  onAnlegen={(was) => setDialog({ art: 'anlegen', was })}
                />
              </div>
            ) : null}
            <div ref={flaechenHuelle} style={{ height: flaechenHoehe, minWidth: 0 }}>
              <SkizzenFlaeche
                netz={angezeigt}
                layout={layout}
                inhalt={inhalt}
                schriftfeld={{ x: schriftfeld.x, y: schriftfeld.y, block }}
                ansicht={ansicht}
                effektiv={effektiv}
                onAnsicht={setAnsicht}
                flaeche={flaeche}
                onFlaeche={onFlaeche}
                druck={druck}
                folge={folge}
                gewaehlt={gewaehlt}
                fokus={fokus}
                onFokus={(key) => {
                  setFokus(key);
                  if (key !== gewaehlt) waehle(key);
                }}
                onWahl={waehle}
                onZeiger={setZeiger}
                hervor={hervor}
                voll={voll}
                meldungen={h.meldungen}
                ziehbar={ziehbar}
                griff={griff}
                onTaste={onTaste}
                onKontext={(key, px) => {
                  waehle(key);
                  setMenue({ key, anker: relativ(px) });
                }}
                onHalten={onHalten}
                api={api}
              />
            </div>
            {!druck ? (
              <div style={breit ? undefined : { gridColumn: '1 / -1' }}>
                <Eigenschaftspaneel
                  ref={paneelTitel}
                  netz={angezeigt}
                  gewaehlt={gewaehlt}
                  einsatzbezeichnung={einsatzbezeichnung}
                  kontext={kontext}
                  handlungen={h}
                  meldung={meldung}
                  onQuittieren={() => {
                    if (meldungsKey) h.quittiere(meldungsKey);
                  }}
                  onVerbinden={oeffneVerbinden}
                  onEntfernenFrage={entfernenFrage}
                  onWahl={waehle}
                  onZuordnen={(id) => setDialog({ art: 'sprechgruppe-zuordnen', id })}
                  onEntfernenSprechgruppe={(id) => setDialog({ art: 'sprechgruppe-entfernen', id })}
                  sprechgruppenplan={sprechgruppenplan}
                />
              </div>
            ) : null}
          </div>
          <DragOverlay>
            {aktivDaten?.art === 'palette' ? (
              <PaletteSchatten netz={angezeigt} id={aktivDaten.sprechgruppeId} />
            ) : null}
          </DragOverlay>
        </DndContext>
        {!druck ? (
          <Flex
            wrap
            gap={token.marginSM}
            className="lfh-skizze-bedienung"
            style={{ marginBlockStart: token.marginSM, color: rollen.gedaempft }}
          >
            <span
              role="status"
              aria-live="polite"
              data-lfh="skizze-status"
              style={{ color: rollen.text }}
            >
              {statusText}
            </span>
          </Flex>
        ) : null}

        {menue ? (
          <PunktankerMenue
            anker={menue.anker}
            ariaLabel="Kontextmenü"
            ankerKennung="skizze-kontextmenue"
            items={menueItems}
            onWaehlen={menueWahl}
            onSchliessen={() => setMenue(null)}
            fokusZiel={() =>
              wurzel.current?.querySelector<HTMLElement>(
                '[data-lfh="skizze-element"][tabindex="0"]',
              ) ?? null
            }
          />
        ) : null}
        {artMenue ? (
          <PunktankerMenue
            anker={artMenue.anker}
            ariaLabel="Art der Verbindung"
            ankerKennung="skizze-artwahl"
            kopf="Art der Verbindung"
            items={ART_ITEMS}
            onWaehlen={(art) =>
              ohneFehler(verbinde(artMenue.von, artMenue.nach, art as Verbindungsart))
            }
            onSchliessen={() => setArtMenue(null)}
          />
        ) : null}
        {dialog?.art === 'anlegen' ? (
          <AnlegenDialog
            art={dialog.was}
            onExtern={(art, bezeichnung) => h.legeExterneStelleAn(art, bezeichnung)}
            onKomponente={(art, bezeichnung) => h.legeKomponenteAn(art, bezeichnung)}
            onBereich={bereichAnlegen}
            onSprechgruppe={sprechgruppeAnlegen}
            onSchliessen={() => setDialog(null)}
          />
        ) : null}
        {dialog?.art === 'verbinden' ? (
          <VerbindenDialog
            netz={angezeigt}
            quelle={dialog.quelle}
            radial={istBeruehrung}
            onZuordnen={(sg) => h.zuordnen(dialog.quelle, sg)}
            onAnlegenUndZuordnen={(bezeichnung, betriebsart) =>
              sprechgruppeAnlegenUndZuordnen(dialog.quelle, bezeichnung, betriebsart)
            }
            onVerbinden={(nach, art) => verbinde(dialog.quelle, nach, art)}
            onSchliessen={() => {
              fokusNachDialog.current = dialog.quelle;
              setDialog(null);
            }}
          />
        ) : null}
        {dialog?.art === 'artwahl' ? (
          <ArtDialog
            von={angezeigt.stellen.find((s) => s.key === dialog.von)?.bezeichnung ?? dialog.von}
            nach={angezeigt.stellen.find((s) => s.key === dialog.nach)?.bezeichnung ?? dialog.nach}
            radial={istBeruehrung}
            onWahl={(art) => verbinde(dialog.von, dialog.nach, art)}
            onSchliessen={() => setDialog(null)}
          />
        ) : null}
        {dialog?.art === 'komponente-entfernen'
          ? (() => {
              const k = angezeigt.stellen.find((s) => s.key === dialog.key);
              if (!k || k.art !== 'komponente') return null;
              const kanaele = angezeigt.schienen
                .filter((s) => s.teilnehmer.some((t) => t.element === k.key))
                .map((s) => s.id);
              return (
                <Rueckfrage
                  titel={`${k.bezeichnung} entfernen?`}
                  text="Entfernt auch Kanäle und Verbindungen; die Verbindungen sind endgültig weg."
                  okText="Entfernen"
                  onOk={async () => {
                    await h.entferneKomponente(
                      k.key,
                      k.id,
                      k.komponentenart,
                      k.bezeichnung,
                      kanaele,
                    );
                    waehle(null);
                  }}
                  onSchliessen={() => setDialog(null)}
                />
              );
            })()
          : null}
        {/* Montiert nur, solange offen; beide lesen das aktuelle Netz und schließen selbst, wenn die
          Sprechgruppe verschwindet. Ohne Schreibweg stehen sie gesperrt mit Grund da. */}
        {dialog?.art === 'sprechgruppe-zuordnen' ? (
          <SprechgruppeZuordnenDialog
            einsatzId={netz.einsatzId}
            netz={angezeigt}
            sprechgruppeId={dialog.id}
            aktionen={aktionen}
            gesperrtGrund={schreibGrund ?? KEIN_SCHREIBRECHT_IM_EINSATZ}
            onSchliessen={() => setDialog(null)}
          />
        ) : null}
        {dialog?.art === 'sprechgruppe-entfernen' ? (
          <SprechgruppeEntfernenDialog
            einsatzId={netz.einsatzId}
            netz={angezeigt}
            sprechgruppeId={dialog.id}
            angabe={entfernenAngabe(dialog.id)}
            aktionen={aktionen}
            gesperrtGrund={schreibGrund ?? KEIN_SCHREIBRECHT_IM_EINSATZ}
            // Abgewählt wird erst, wenn entfernt ist: „Abbrechen“ lässt die Wahl stehen.
            onSchliessen={() => setDialog(null)}
            onEntfernt={() => waehle(null)}
          />
        ) : null}
        {dialog?.art === 'neu-anordnen' ? (
          <Rueckfrage
            titel="Neu anordnen?"
            text="Alle gespeicherten Lagen gehen an allen Arbeitsplätzen verloren, ohne Rückgängig."
            okText="Neu anordnen"
            onOk={async () => {
              await h.neuAnordnen();
              // Das Netz, das die Seite gerade zeigt: zieht sie nach, gilt wieder ihres.
              setVerworfen(netzDerSeiteRef.current.lage);
              setGehalten(null);
              setHalt(null);
              setGehalteneAnsicht(null);
              setAnsicht(null);
            }}
            onSchliessen={() => setDialog(null)}
          />
        ) : null}
      </div>
    </SkizzenLueckenKontext.Provider>
  );
}

const ART_ITEMS = VERBINDUNGSARTEN.map((a) => ({ key: a, label: verbindungsartWort(a) }));

function PaletteSchatten({ netz, id }: { netz: Fernmeldenetz; id: number }) {
  const { token, rollen } = useRollen();
  const sg = netz.sprechgruppen.find((s) => s.id === id);
  if (!sg) return null;
  return (
    <div
      style={{
        display: 'inline-block',
        paddingInline: token.paddingSM,
        paddingBlock: token.paddingXXS,
        border: `1px solid ${rollen.linie}`,
        background: rollen.paneel,
        color: rollen.text,
        fontFamily: token.fontFamilyCode,
        boxShadow: token.boxShadowSecondary,
      }}
    >
      {bedingungszeichenText(sg.betriebsart, sg.bezeichnung)}
    </div>
  );
}
