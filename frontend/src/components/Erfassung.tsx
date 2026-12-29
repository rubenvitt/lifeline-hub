import { Button, Checkbox, ConfigProvider, Form, Modal, Typography, theme } from 'antd';
import { useTrenner } from './instrument/kette';
import Knopfreihe from './instrument/Knopfreihe';
import type { FormInstance, FormProps, GlobalToken } from 'antd';
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useTastaturEbene } from '../command-palette/CommandPaletteProvider';
import { huelleHaptics } from '../huelle/faehigkeiten';
import type { OfflineSchreibErgebnis } from '../offline/schreiben';
import {
  FOKUSABSTAND_ERFASSUNG,
  FOKUSABSTAND_ERFASSUNG_SEITE,
  RESERVE_HANDY_LEISTE,
  useFokusabstandUnten,
} from './fokusabstandUnten';
import { gleichFuerStand } from './aenderungsstand';
import { SpeicherFehler } from './SpeicherHinweis';
import { MASKE_HAELT_FOKUS } from './maskeHaeltFokus';
import { RAHMEN_UNTEN } from './rahmenUnten';
import { VerwerfenDialog } from './VerlassenRueckfrage';
import { useTastaturVersatz } from './tastaturVersatz';
import { useViewport } from './useViewport';
import { useRollen } from './instrument/rollenwerte';
import {
  UngewoehnlichFelderProvider,
  trotzdemText,
  useUngewoehnlichFelder,
  type UngewoehnlichPruefungen,
} from './ungewoehnlich';
import './Erfassung.css';

export { MASKE_HAELT_FOKUS };

/**
 * Schnellerfassungs-Primitive (LFH-332 · B4) — Formularhülle, Serienmodus, Wertübernahme.
 *
 * ── DREI ZUSICHERUNGEN ─────────────────────────────────────────────
 *
 * 1. **Der Absende-Knopf liegt im Formular.** Deshalb sendet Enter in einem Eingabefeld ab —
 *    die eingebaute Formularübermittlung des Browsers, kein nachgebauter Tastaturbehandler. In
 *    einer `Input.TextArea` bleibt Enter ein Zeilenumbruch.
 * 2. **Der Fokus steht beim Öffnen im ersten Feld** und kehrt nach jedem Serien-Speichern
 *    dorthin zurück.
 * 3. **Zurückgesetzt wird auf JEDEM Weg hinaus** — nach dem Erfassen, über Abbrechen,
 *    Schliesskreuz und Escape; die Maske schließt nie. Warum `destroyOnHidden` das NICHT
 *    erledigt, steht am `ErfassungsModal`. **Geänderte Eingaben gehen nie ohne Rückfrage
 *    verloren** (LLH-1755): weicht ein angefasstes Feld (`onValuesChange`, nie `setFieldsValue`)
 *    von `initialValues` ab, fragt jeder Weg hinaus erst „Eingaben verwerfen?“.
 *
 * Die Fusszeile rendert die Hülle **selbst und innerhalb** des Formulars (`footer={null}`):
 * der sichtbare Knopf ist damit schon der Übermittlungsknopf, ein versteckter Zwilling wäre
 * überflüssig.
 *
 * Der Zähler heisst **„Erfasst: n"**, nicht „heute erfasst": er zählt seit dem Öffnen dieses
 * Dialogs, eine Tagesangabe behauptete Daten, die die Hülle nicht kennt. Er zählt nur, was der
 * Server angenommen hat; nur Vorgemerktes steht daneben als **„nicht gesendet: m"** in der
 * Achtung-Farbe (LLH-1758, `offline/AGENTS.md`, „Vorgemerkt heißt nicht offline“).
 *
 * ── EINE FALLE ─────────────────────────────────────────────────────
 *
 * Nur der Primär-Knopf ist ein Übermittlungsknopf; „Speichern und nächste" ruft `form.submit()`
 * von Hand. Enter löst den **ersten** Übermittlungsknopf im Baum aus, bei zweien entschiede
 * die DOM-Anordnung darüber.
 *
 * ── DER FUSS HAT ZWEI ZEILEN ───────────────────────────────────────
 *
 * „Werte behalten" wirkt nur auf „Speichern und nächste"; mitten in der Knopfreihe wäre der
 * Schalter von „wirkungslos" nicht zu unterscheiden. Die **Einstellung** steht deshalb in einer
 * eigenen, sekundär gesetzten Zeile über der **Aktion**, der Tooltip nennt die Bedingung.
 *
 * Der Schalter startet **AUS**: ein Vorgabewert AN wäre benutzt, ohne gewählt zu sein. Er hält
 * für die Lebensdauer des Dialogs.
 *
 * Die Knöpfe der Aktion stehen in einer `Knopfreihe fuss` (LLH-1973): Abstand `md` = 12 / 20 /
 * 24 px (LFH-653), denn der Primärknopf kann rot sein (`unumkehrbar`), und im Handschuh-Betrieb
 * verlangt die Leitlinie ≥ 16 px zwischen zwei Zielen.
 *
 * **Unter `md` stehen die Knöpfe untereinander** (LFH-953), in voller Breite: oben „Abbrechen“,
 * unten, dem Daumen am nächsten, der Primärknopf. Nebeneinander waren die drei Knöpfe der Serie
 * auf 390 px breiter als der Dialog und liefen links hinaus („Abbrechen“ bei x = −75). Ab `md`
 * bleibt die Reihe rechtsbündig und bricht im Notfall um (`wrap`), statt hinauszulaufen.
 *
 * **Der Fuß klebt am unteren Rand** (`klebenderFuss`), solange das Formular höher ist als der
 * Schirm: im Dialog (LLH-1274, `fussKlebt="dialog"`, der Dialogkopf hält das 72-px-Schließkreuz
 * des Handschuhs vom ersten Feld fern, `kopfBoden`) und auf einer Seite mit langer Maske
 * (LLH-1761, `fussKlebt="seite"`: Aufnahme, Meldung erfassen; in der Gerätehülle auch Melden,
 * dort bündig an der Navigation, LLH-1760, `seitenfussKante`). Steht der Fokus im Formular und
 * verdeckt die Bildschirmtastatur den Rand, rückt er über sie (`useTastaturVersatz`). Kurze
 * Inline-Formulare in Paneelen kleben nicht: ihr Knopf steht ohnehin bei den Feldern.
 *
 * **Am Handy klebt im Dialog nur der Abschluss** (LLH-1763): der Primärknopf, die Nebenaktionen
 * (gleichrangige Abschlüsse wie „RTW nötig“) und die Zusammenfassung. Gestapelt fraß der Fuß der
 * Serie 271 von 844 px. „Abbrechen“ steht dort im Kopf, als Text im Schließknopf
 * (`abbrechenImKopf`); die Einstellungszeile und „Speichern und nächste“ stehen am Formularende
 * (`erfassung-serie`), nicht klebend. Auf einer Seite (`fussKlebt="seite"`, LLH-1761) gilt dasselbe
 * für Einstellung und Serie; „Abbrechen“ bleibt dort im Fuß, weil es keinen Dialogkopf gibt. Ab
 * `md` und ohne `fussKlebt` gilt das obige unverändert.
 *
 * **Strg/⌘ + Enter** löst „Speichern und nächste" aus (blankes Enter bleibt der Primär-Knopf).
 * Das Kürzel hängt am Wurzel-`div`, unabhängig davon, ob antd unbekannte Props ans `form`
 * durchreicht. Der Riegel gegen doppeltes Absenden sitzt in `abschicken` (`sendetRef`): ein
 * `loading`-Knopf ignoriert Klicks, eine Tastenwiederholung erreicht ihn nie.
 */

/**
 * Erstes bedienbares Feld im Formular. Deckt auch antds `Select`, `AutoComplete` und
 * die Zeiteingabe ab — die rendern alle ein echtes `<input>`.
 */
const FOKUSSIERBAR = [
  'input:not([type="hidden"]):not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  // Eine Wahl als `SegmentFeld` (Spec `bedien-umschalten`): ihr Tabulatorhalt, wie bei einer
  // Radiogruppe das gewählte bzw. erste Feld.
  '[role="radiogroup"] [role="radio"][tabindex="0"]:not([aria-disabled="true"])',
].join(', ');

/**
 * Wohin der Fokus beim Öffnen und nach jedem Serien-Speichern geht:
 *
 * 1. ein ausdrückliches Fokusziel `[data-erfassung-fokus]` — für Felder, deren `<input>` nicht
 *    bedienbar ist (rc-upload rendert `<input type="file">` mit `display: none`, `focus()` darauf
 *    verpufft still). jsdom fokussiert es trotzdem; den Beleg trägt
 *    `e2e/schaden-anhaenge.spec.ts`.
 * 2. sonst das erste GERENDERTE Feld (`getClientRects().length > 0`).
 * 3. sonst das erste Feld überhaupt: jsdom rechnet kein Layout, ohne diesen Rückfall fokussierte
 *    die Hülle in Tests nichts.
 */
function fokussiereErstesFeld(wurzel: HTMLElement | null) {
  if (!wurzel) return;
  const ausdruecklich = wurzel.querySelector<HTMLElement>('[data-erfassung-fokus]');
  if (ausdruecklich) {
    ausdruecklich.focus();
    return;
  }
  const kandidaten = Array.from(wurzel.querySelectorAll<HTMLElement>(FOKUSSIERBAR));
  (kandidaten.find((k) => k.getClientRects().length > 0) ?? kandidaten[0])?.focus();
}

/**
 * Beschriftung des Serien-Kürzels: ⌘ auf dem Mac, sonst Strg; der Handler akzeptiert beide.
 * Exportiert und mit Parameter, damit BEIDE Zweige prüfbar sind (jsdom meldet keinen Mac).
 */
export function serienKuerzel(userAgent: string) {
  return /Mac|iPhone|iPad|iPod/.test(userAgent) ? '⌘ ↵' : 'Strg + ↵';
}

// Einmal je Sitzung bestimmt — die Plattform wechselt nicht.
const SERIEN_KUERZEL = serienKuerzel(typeof navigator === 'undefined' ? '' : navigator.userAgent);

/**
 * Die Aktionsknöpfe laufen ohne antds Bewegung (LFH-1142). Das Lade-Symbol eines Knopfs blendet
 * antd mit einem Übergang aus und entfernt es erst bei dessen `transitionend`; nach einigen
 * Serien-Speicherungen blieb das Ereignis aus. Das leere Symbol (Breite 0, Deckkraft 0) blieb dann
 * im Knopf stehen, mit `aria-label="loading"`: der Knopf hieß „loading Erfassen“, 30 s bis über
 * 3 min lang, obwohl er längst wieder bediente. Ohne Bewegung kommt und geht das Symbol mit dem
 * Ladezustand. Nachweis: `e2e/personen-aufnahme.spec.ts`, Fall LFH-1142.
 */
const AKTION_OHNE_BEWEGUNG = { token: { motion: false } } as const;

/**
 * Klasse des Kürzels im Serienknopf: sichtbar nur bei feinem Zeiger mit Hover (`Erfassung.css`,
 * LFH-953). Eine Medienabfrage statt eines Zuhörers auf die Zeigerart; auf dem Touchgerät
 * verwirrte „Strg + ↵“ und machte den Knopf breiter.
 */
export const SERIEN_KUERZEL_KLASSE = 'lfh-serien-kuerzel';

export interface ErfassungsFormularSteuerung {
  /** Bricht über denselben Reset-Pfad wie Knopf und Tastatur-Registry ab. */
  abbrechen: () => void;
}

/**
 * Nur vorgemerkt statt angenommen? Die offline-fähigen Erfassungen geben ihr
 * {@link OfflineSchreibErgebnis} über `mutateAsync` durch; jede andere Antwort gilt als angenommen.
 */
function istVorgemerkt(ergebnis: unknown): boolean {
  return (ergebnis as Partial<OfflineSchreibErgebnis<unknown>> | null)?.zustand === 'vorgemerkt';
}

interface ErfassungsFormularProps<T> {
  /** Die Formularinstanz des Aufrufers (`Form.useForm()`). Die Hülle setzt sie zurück. */
  form: FormInstance<T>;
  /**
   * Speichern. **Muss bei Ablehnung ablehnen** (`mutateAsync`, nicht `mutate`) —
   * sonst leert die Hülle die Felder, obwohl der Datensatz nie ankam. Jede Ablehnung gilt als
   * Fehler (Fehler-Haptik in den Hüllen): eine Rückfrage hält nie über eine Ablehnung zurück,
   * sondern über `ungewoehnlich` oder `vorAbsenden` (LLH-2478).
   */
  onErfassen: (werte: T, aktion?: string) => Promise<unknown>;
  /**
   * Rückfrage vor dem Absenden (LLH-2423, `components/ungewoehnlich.tsx`): läuft nach bestandener
   * Feldprüfung auf jedem Sendeweg (Primär-Knopf, Enter, Serie, Nebenaktion). `false` hält das
   * Absenden zurück: kein `onErfassen`, nichts wird geleert oder geschlossen. Der Aufrufer zeigt
   * den Grund am Feld und benennt den Knopf um (`useUngewoehnlich`, `trotzdemText`); der nächste
   * Druck fragt erneut. Eine gehaltene Enter-Taste zählt nicht als nächster Druck (`aufTaste`).
   */
  vorAbsenden?: (werte: T) => boolean;
  /**
   * Weitere Abschlüsse neben dem Primär-Knopf (LLH-1580: „Zur UHS“ und „RTW nötig“ neben
   * „Entlassen“). Jeder prüft das Formular wie der Primär-Knopf und reicht seinen `schluessel` als
   * zweites Argument an `onErfassen`; der Primär-Knopf und das Tastenkürzel reichen keinen.
   */
  nebenaktionen?: readonly Nebenaktion[];
  /**
   * Nach erfolgreichem Speichern und bestandener Abbruchprüfung. Geeignet für
   * lokale Folgewirkungen, die ein Abbruch während der Mutation nicht auslösen darf.
   */
  onErfasst?: (werte: T) => void | Promise<void>;
  /** Einzel-Erfassen erfolgreich. Der Aufrufer schliesst; die Hülle hat bereits geleert. */
  onFertig: () => void;
  /** Abbrechen. Die Hülle leert vorher — der Aufrufer setzt nur seinen Offen-Zustand. */
  onAbbrechen?: () => void;
  /** Läuft die Mutation? Setzt beide Speicher-Knöpfe auf Ladeanzeige. */
  laeuft?: boolean;
  /** Beschriftung des Primär-Knopfes. Default `'Erfassen'`. */
  erfassenText?: string;
  /**
   * Ungewöhnliches mit Rückfrage (LLH-2425, `frontend/AGENTS.md`, „Drei Sorten Grenze“): je Feld
   * eine Prüfung, die den Grund liefert. Der Grund steht am Feld (`Feld` zeigt ihn selbst); der
   * erste Druck auf einen Abschluss (Hauptknopf, „Speichern und nächste“, Nebenaktion) sendet
   * nicht und setzt den Fokus aufs Feld, der Hauptknopf heißt danach „Trotzdem <verb>“. `verb`
   * ist das kleingeschriebene Verb von `erfassenText` („anlegen“).
   */
  ungewoehnlich?: { felder: UngewoehnlichPruefungen<T>; verb: string };
  /**
   * Der Primär-Knopf bestätigt eine UNUMKEHRBARE Handlung (LFH-363): rot (`danger`). Nur für
   * Rückfragen mit Pflichtangabe (z. B. Streichgrund), nie für ein gewöhnliches Erfassen.
   */
  unumkehrbar?: boolean;
  /**
   * Sperrt den Primär-Knopf, solange eine Voraussetzung fehlt, die die Feldregeln nicht
   * ausdrücken (LFH-751: die eingetippte Kennung stimmt noch nicht). Nur zusätzlich zu den
   * Feldregeln, nie statt ihrer — die Prüfung beim Absenden bleibt.
   */
  gesperrt?: boolean;
  /**
   * Kein Primär-Knopf: der Schritt sendet nur über eigene Knöpfe im Inhalt (Bestätigung mit
   * vorhandenem Passkey oder über die Organisation, LLH-2174). Statt eines gesperrten Knopfs ohne
   * Grund steht keiner da (LFH-370); das Kürzel ruht wie bei `gesperrt`.
   */
  ohneErfassenKnopf?: boolean;
  /**
   * Serienmodus: zeigt „Speichern und nächste" und den Zähler. Für Masken, an
   * denen im Minutentakt erfasst wird.
   */
  serie?: boolean;
  /**
   * Wiederholfelder, die ein Serien-Speichern überleben (Trägerorganisation,
   * Meldeweg, Fundort …). Nicht leer → die Hülle zeigt „Werte behalten".
   */
  uebernahme?: (keyof T & string)[];
  /** Startwerte. Werden bei jedem Zurücksetzen wieder wirksam. */
  initialValues?: FormProps<T>['initialValues'];
  /** Steuerung für äußere Dialoghüllen (Drawer-Kreuz, Maske und Escape). */
  steuerungRef?: Ref<ErfassungsFormularSteuerung>;
  /**
   * Die Prüfung ist gescheitert, oder ein Druck wurde wegen Ungewöhnlichem zurückgehalten
   * (`ungewoehnlich`, mit dem ersten ungewöhnlichen Feld, LLH-2468). Für Masken mit eingeklapptem
   * Teil: ein Fehler oder Grund dort bliebe sonst unsichtbar (LFH-974).
   */
  onPruefungGescheitert?: (fehlerFelder: string[]) => void;
  /**
   * Die Speicher-Mutation des Aufrufers (LFH-1077). Die Hülle zeigt ihren Fehler über der
   * Aktionszeile, bis zum nächsten Absenden, und räumt ihn beim Einhängen und beim Abbrechen;
   * ein Dialog öffnet so nie mit dem Grund der letzten Ablehnung. Kein `onError`-Toast
   * (`frontend/AGENTS.md`, „Rückwege und Fehler“). Teilt sich eine Mutation mehrere Wege, reicht
   * der Aufrufer nur den Fehler dieses Weges durch. Solange sie läuft, ist Abbrechen gesperrt.
   */
  speicherung?: Speicherung;
  /** Überschrift des Fehlers; Vorgabe „Nicht gespeichert“. */
  speicherFehlerTitel?: string;
  /** Text für einen Fehler ohne Servermeldung; Vorgabe „Speichern fehlgeschlagen“. */
  speicherFehlerFallback?: string;
  /**
   * Was das Absenden umfasst, in einer Zeile am Primärknopf („1 Zug, 1 Staffel, 3 Fahrzeuge“,
   * LLH-1049): ab `md` links in der Aktionszeile, darunter über den gestapelten Knöpfen; der
   * Knopf trägt sie als Beschreibung (`aria-describedby`).
   */
  zusammenfassung?: ReactNode;
  /**
   * Der Fuß klebt am unteren Rand, solange das Formular höher ist als der Schirm, und rückt über
   * die Bildschirmtastatur. `dialog` setzt `ErfassungsModal` (LLH-1274); `seite` für ein langes
   * Formular im Seitenfluss (LLH-1761). Ohne Angabe klebt nichts (kurze Formulare in Paneelen).
   */
  fussKlebt?: 'dialog' | 'seite';
  /**
   * Titel des umgebenden Dialogs; die Rückfrage vor dem Verwerfen nennt ihn („Die Eingaben in
   * „Vermisst melden“ gehen verloren.“, LLH-1755). `ErfassungsModal` reicht seinen Titel.
   */
  rueckfrageTitel?: ReactNode;
  /**
   * Kein Knopf „Abbrechen“ im Fuß, obwohl `onAbbrechen` steht: der Dialog bricht nur über Kreuz
   * und Escape ab (Auftragsdialoge, LLH-1755). `onAbbrechen` ruft dann der Abbruch über
   * `steuerungRef` nach „Verwerfen“ bzw. ohne Änderung.
   */
  ohneAbbrechenKnopf?: boolean;
  /** Die `Form.Item`-Felder. */
  children: ReactNode;
}

/** Ein weiterer Abschluss eines Erfassungsformulars ({@link ErfassungsFormularProps.nebenaktionen}). */
export interface Nebenaktion {
  schluessel: string;
  text: string;
  /** Rot wie ein Alarm (etwa „RTW nötig“). */
  danger?: boolean;
  gesperrt?: boolean;
}

/** Was die Hülle von einer Mutation braucht (`useMutation` erfüllt es). */
export interface Speicherung {
  error: unknown;
  isPending: boolean;
  reset: () => void;
}

/**
 * Die Formularhülle. Steht allein für Inline-Erfassung (Kommunikationsmodule)
 * und steckt in `ErfassungsModal` für Dialoge.
 */
export function ErfassungsFormular<T extends object>({
  form,
  onErfassen,
  vorAbsenden,
  onErfasst,
  onFertig,
  onAbbrechen,
  laeuft = false,
  erfassenText = 'Erfassen',
  ungewoehnlich,
  unumkehrbar = false,
  gesperrt = false,
  ohneErfassenKnopf = false,
  serie = false,
  uebernahme,
  initialValues,
  steuerungRef,
  onPruefungGescheitert,
  speicherung,
  speicherFehlerTitel,
  speicherFehlerFallback,
  zusammenfassung,
  fussKlebt,
  nebenaktionen,
  rueckfrageTitel,
  ohneAbbrechenKnopf = false,
  children,
}: ErfassungsFormularProps<T>) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const trenner = useTrenner();
  const fussRefDialog = useFokusabstandUnten(token.marginSM, FOKUSABSTAND_ERFASSUNG);
  const fussRefSeite = useFokusabstandUnten(token.marginSM, FOKUSABSTAND_ERFASSUNG_SEITE);
  const zusammenfassungId = useId();
  const pruefungId = useId();
  /**
   * Die Fehlertexte der letzten gescheiterten Prüfung, am Knopf genannt (LLH-1759): am Handy
   * stehen die Felder oft über dem Bildrand, ohne die Zeile wirkte der Knopf tot. Leer = keine
   * Zeile. Sie folgt den Feldern (`onFieldsChange`) und geht auf jedem Weg hinaus.
   */
  const [pruefFehler, setPruefFehler] = useState<string[]>([]);
  /** Das erste fehlerhafte Feld und ein Zähler, der das Rollen nach dem Commit auslöst. */
  const rollZielRef = useRef<(string | number)[] | null>(null);
  const [rollTick, setRollTick] = useState(0);
  // Ungewöhnliches (LLH-2425). Beobachtet werden die Werte nur mit Prüfungen: ein Formular ohne
  // sie rendert nicht bei jedem Tastendruck neu.
  const hatUngewoehnlich = ungewoehnlich !== undefined;
  const beobachtet = Form.useWatch((werte: T) => (hatUngewoehnlich ? werte : undefined), form) as
    Partial<T> | undefined;
  const ungew = useUngewoehnlichFelder<T>(beobachtet, ungewoehnlich?.felder);
  const ungewVorAbsenden = ungew.vorAbsenden;
  const ungewZuruecksetzen = ungew.zuruecksetzen;
  const ungewErstesFeldVon = ungew.erstesFeldVon;
  const { istSchmal } = useViewport();
  // Unter `md` klebt nur der Abschluss (LLH-1763), im Dialog wie auf der Seite (LLH-1761):
  // Einstellung und Serienknopf stehen am Formularende. „Abbrechen“ wandert nur im Dialog in den
  // Kopf; eine Seite hat keinen, dort bleibt es im Fuß beim Abschluss.
  const serieAmEnde = fussKlebt != null && istSchmal;
  const abbruchImKopf = fussKlebt === 'dialog' && istSchmal;
  const wurzel = useRef<HTMLDivElement>(null);
  const tastaturVersatz = useTastaturVersatz(wurzel);
  // Der Grund des Seitenfußes ist der der Fläche dahinter (Seite oder Paneel): ein fester Token
  // stand auf der Aufnahme als hellerer Balken auf dem Seitengrund. Neu gelesen beim Themewechsel.
  const [seitenGrund, setSeitenGrund] = useState<string>();
  useLayoutEffect(() => {
    if (fussKlebt !== 'seite') return;
    setSeitenGrund(deckenderGrund(wurzel.current?.parentElement ?? null));
  }, [fussKlebt, token.colorBgLayout, token.colorBgContainer]);
  const [zaehler, setZaehler] = useState(0);
  // Nur vorgemerkt, nicht angenommen (LLH-1758): eigener Zähler, nie in „Erfasst: n“.
  const [nichtGesendet, setNichtGesendet] = useState(0);
  // Vorgabe AUS — siehe Dateikopf.
  const [behalten, setBehalten] = useState(false);
  // Ref statt State: der Wert wird zwischen Klick und `onFinish` im selben Zug gelesen.
  const serienlaufRef = useRef(false);
  // Die gewählte Nebenaktion, wie `serienlaufRef`: gesetzt beim Klick, gelesen und geräumt in
  // `abschicken`, geräumt auch bei gescheiterter Prüfung (sonst trüge der nächste Primär-Klick sie).
  const nebenaktionRef = useRef<string | undefined>(undefined);
  // „Ein Absenden ist unterwegs." Ref, weil der Riegel im selben Zug greifen muss.
  const sendetRef = useRef(false);
  // Jeder Abbruch macht einen bereits laufenden Abschluss ungültig. Die Mutation
  // darf serverseitig zu Ende laufen, aber danach weder schließen noch navigieren.
  const abbruchGenerationRef = useRef(0);
  /*
   * Änderungsstand für die Rückfrage vor dem Verwerfen (LLH-1755): oberste Feldnamen, die die
   * Person angefasst hat. `onValuesChange` ruft antd nur bei Bedienung, nie bei `setFieldsValue`;
   * Vorbelegen allein fragt deshalb nicht. Jedes Zurücksetzen leert die Menge.
   */
  const touchedFieldsRef = useRef(new Set<string>());
  const [rueckfrageOffen, setRueckfrageOffen] = useState(false);
  const rueckfrageOffenRef = useRef(false);
  const fokusVorRueckfrageRef = useRef<HTMLElement | null>(null);
  const initialValuesRef = useRef(initialValues);
  initialValuesRef.current = initialValues;

  /**
   * Der Fokus läuft über **Effekte, nicht über eine Zeitangabe**. Ein direkter `focus()` im
   * Absende-Handler verpufft (React flusht danach noch einmal, der Fokus landet auf `<body>`).
   * `requestAnimationFrame` wäre lastabhängig: am Mount spränge der Cursor notfalls mitten im
   * Tippen zurück, und nach dem Serien-Speichern käme der Fokus zu spät.
   *
   * Ein Effekt läuft nach dem Commit, an einem festen Punkt. `fokusTick` ist nur die
   * Auslöse-Abhängigkeit und zählt Serien-Speicherungen.
   */
  const [fokusTick, setFokusTick] = useState(0);

  useEffect(() => {
    fokussiereErstesFeld(wurzel.current);
  }, []);

  // Ref, damit Einhängen und Abbrechen die AKTUELLE Mutation räumen, ohne dass ein neues
  // Mutationsobjekt je Render den Effekt erneut auslöst.
  const speicherungRef = useRef(speicherung);
  speicherungRef.current = speicherung;
  /*
   * Solange die `speicherung` läuft, ist Abbrechen auf allen Wegen wirkungslos (Knopf gesperrt,
   * Escape, Steuerung von außen): der Dialog bleibt bis zur Antwort offen, sonst hätte ihre
   * Ablehnung keinen Ort mehr (LFH-1077, design.md D3). `laeuft` allein sperrt nicht: ein Upload
   * darf abgebrochen werden (`ErfassungsAnhangAblegenModal`, LFH-878). Ref, weil Escape und
   * Steuerung ihn außerhalb des Renders lesen.
   */
  const sperrtAbbruch = speicherung?.isPending === true;
  const sperrtAbbruchRef = useRef(sperrtAbbruch);
  sperrtAbbruchRef.current = sperrtAbbruch;
  const raeumeSpeicherFehler = useCallback(() => {
    const s = speicherungRef.current;
    // Eine laufende Mutation bleibt unberührt: `reset()` hängte ihr Ergebnis ab.
    if (s && !s.isPending && s.error != null) s.reset();
  }, []);
  useEffect(() => {
    raeumeSpeicherFehler();
  }, [raeumeSpeicherFehler]);

  useEffect(() => {
    if (fokusTick > 0) fokussiereErstesFeld(wurzel.current);
  }, [fokusTick]);

  // Gerollt wird NACH dem Commit, aus demselben Grund wie beim Fokus oben: ein Klappteil, den
  // `onPruefungGescheitert` im selben Zug öffnet, steht erst dann im Fluss (LLH-1759).
  useEffect(() => {
    const ziel = rollZielRef.current;
    if (rollTick === 0 || !ziel) return;
    rollZielRef.current = null;
    form.scrollToField(ziel, { block: 'center', focus: true });
  }, [rollTick, form]);

  const abschicken = useCallback(
    async (werte: T) => {
      // Der Riegel liegt HIER und nicht am Knopf: eine gehaltene Taste erreicht den Knopf nie, und
      // `loading` blockiert nur Klicks.
      if (sendetRef.current) return;
      if (vorAbsenden && !vorAbsenden(werte)) {
        // Zurückgehalten: die Marken dieses Laufs gelten nicht für den nächsten Druck.
        serienlaufRef.current = false;
        nebenaktionRef.current = undefined;
        return;
      }
      const serienlauf = serienlaufRef.current;
      serienlaufRef.current = false;
      const aktion = nebenaktionRef.current;
      nebenaktionRef.current = undefined;
      // Ungewöhnliches fragt einmal nach (LLH-2425): der erste Druck sendet nicht, der Fokus geht
      // aufs Feld. Die Marken oben sind schon geräumt, damit der nächste Druck auf den Hauptknopf
      // weder Serie noch Nebenaktion dieses Drucks trägt.
      if (!ungewVorAbsenden(werte)) {
        // Aus den Werten dieses Drucks, nicht aus dem letzten Render (der hinkt nach, wenn ein
        // Feld seinen Wert erst in diesem Zug gemeldet hat).
        const feld = ungewErstesFeldVon(werte);
        if (feld !== null) {
          // Ein Klappteil öffnet wie bei einem Prüffehler, sonst stünde der Grund unsichtbar
          // (LLH-2468).
          onPruefungGescheitert?.([feld]);
          rollZielRef.current = [feld];
          setRollTick((n) => n + 1);
        }
        return;
      }
      sendetRef.current = true;
      setPruefFehler([]);
      const abbruchGeneration = abbruchGenerationRef.current;
      // Werte VOR dem Zurücksetzen sichern — danach sind sie weg.
      const behaltene = Object.fromEntries(
        (uebernahme ?? []).map((feld) => [feld, werte[feld]]),
      ) as Partial<T>;
      let serverErfolg = false;
      let vorgemerkt = false;
      try {
        try {
          const ergebnis = await (aktion === undefined
            ? onErfassen(werte)
            : onErfassen(werte, aktion));
          serverErfolg = true;
          vorgemerkt = istVorgemerkt(ergebnis);
          // Haptik der Hülle (Spec `huellen-vertrag`): angenommen `success`, ohne Netz nur
          // vorgemerkt `tap` — kein „gespeichert“-Gefühl für etwas, das der Server nicht kennt.
          huelleHaptics(vorgemerkt ? 'tap' : 'success');
        } catch {
          // Abgelehnt: nichts leeren, nichts schliessen. Den Fehler meldet die
          // Mutation des Aufrufers; hier bleibt der Wortlaut stehen.
          huelleHaptics('error');
        }
        if (!serverErfolg || abbruchGenerationRef.current !== abbruchGeneration) return;

        try {
          await onErfasst?.(werte);
        } catch {
          // Der Server hat bereits erfolgreich gespeichert. Ein lokaler Folgefehler
          // darf den Satz nicht offen und damit versehentlich wiederholbar lassen.
        }
        // Der Hook ist awaitbar: ein Abbruch währenddessen bleibt maßgeblich und
        // hat Reset/Callback bereits selbst ausgeführt.
        if (abbruchGenerationRef.current !== abbruchGeneration) return;

        if (vorgemerkt) setNichtGesendet((n) => n + 1);
        else setZaehler((n) => n + 1);
        touchedFieldsRef.current.clear();
        // Gespeichert ist nichts mehr zu verwerfen: eine offene Rückfrage geht mit (LLH-1755).
        rueckfrageOffenRef.current = false;
        setRueckfrageOffen(false);
        // Die Bestätigung galt diesem Satz; der nächste mit demselben Wert fragt wieder.
        ungewZuruecksetzen();
        if (!serienlauf) {
          form.resetFields();
          onFertig();
          return;
        }
        form.resetFields();
        if (behalten && uebernahme?.length) form.setFieldsValue(behaltene);
        setFokusTick((n) => n + 1);
      } finally {
        sendetRef.current = false;
      }
    },
    [
      behalten,
      form,
      onErfassen,
      onErfasst,
      onFertig,
      onPruefungGescheitert,
      uebernahme,
      ungewErstesFeldVon,
      ungewVorAbsenden,
      ungewZuruecksetzen,
      vorAbsenden,
    ],
  );

  /**
   * Der Serienlauf — eine Funktion für Knopf UND Tastenkürzel, damit keine Kopie die Marke
   * vergisst.
   */
  const serienSpeichern = useCallback(() => {
    // Erspart einem Druck WÄHREND eines laufenden Absendens die Prüfrunde; der wirksame Riegel steht
    // in `abschicken`.
    if (sendetRef.current) return;
    serienlaufRef.current = true;
    form.submit();
  }, [form]);

  function aufTaste(e: KeyboardEvent<HTMLDivElement>) {
    // Eine gehaltene Enter-Taste bestätigt keine Rückfrage (LLH-2423): die Tastenwiederholung
    // sendete sonst als „zweiter Druck“, bevor jemand den Hinweis lesen konnte. Im Textfeld
    // bleibt die Wiederholung der Zeilenumbruch. Dasselbe gilt für die Rückfrage je Feld
    // (`ungewoehnlich`, LLH-2425).
    if (
      (vorAbsenden || ungewoehnlich) &&
      e.key === 'Enter' &&
      e.repeat &&
      !(e.target instanceof HTMLTextAreaElement)
    ) {
      e.preventDefault();
      return;
    }
    // Ohne Serienmodus gibt es den Knopf nicht, also darf das Kürzel keine Serien-Marke setzen
    // (s. `onFinishFailed` unten).
    // Ein Feld, das den Tastendruck selbst verbraucht hat (die Zeiteingabe bei unlesbarem Text),
    // sperrt auch das Kürzel.
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.repeat ||
      e.shiftKey ||
      e.altKey ||
      !serie ||
      e.key !== 'Enter' ||
      !(e.metaKey || e.ctrlKey)
    )
      return;
    e.preventDefault();
    serienSpeichern();
  }

  const verwerfen = useCallback(() => {
    if (sperrtAbbruchRef.current) return;
    rueckfrageOffenRef.current = false;
    setRueckfrageOffen(false);
    abbruchGenerationRef.current += 1;
    serienlaufRef.current = false;
    touchedFieldsRef.current.clear();
    form.resetFields();
    setPruefFehler([]);
    ungewZuruecksetzen();
    raeumeSpeicherFehler();
    onAbbrechen?.();
  }, [form, onAbbrechen, raeumeSpeicherFehler, ungewZuruecksetzen]);

  /** Weicht ein angefasstes Feld vom Startwert ab? (leer ≙ `null` ≙ nie gesetzt) */
  const hasAenderungen = useCallback(() => {
    const start = (initialValuesRef.current ?? {}) as Record<string, unknown>;
    const jetzt = form.getFieldsValue(true) as Record<string, unknown>;
    for (const name of touchedFieldsRef.current) {
      if (!gleichFuerStand(jetzt[name], start[name])) return true;
    }
    return false;
  }, [form]);

  /**
   * Der eine Abbruch aller Wege hinaus (Knopf, Escape, Kreuz über `steuerungRef`). Mit Änderung
   * fragt er erst nach (LLH-1755); gesperrt während des Speicherns wie bisher.
   */
  const abbrechen = useCallback(() => {
    if (sperrtAbbruchRef.current || rueckfrageOffenRef.current) return;
    if (!hasAenderungen()) {
      verwerfen();
      return;
    }
    fokusVorRueckfrageRef.current =
      document.activeElement instanceof HTMLElement &&
      wurzel.current?.contains(document.activeElement)
        ? document.activeElement
        : null;
    rueckfrageOffenRef.current = true;
    setRueckfrageOffen(true);
  }, [hasAenderungen, verwerfen]);

  const weiterBearbeiten = useCallback(() => {
    rueckfrageOffenRef.current = false;
    setRueckfrageOffen(false);
    const ziel = fokusVorRueckfrageRef.current;
    fokusVorRueckfrageRef.current = null;
    // Nach dem Schließen der Rückfrage: antd gibt den Fokus sonst an seinen eigenen Auslöser.
    requestAnimationFrame(() => {
      if (ziel?.isConnected) ziel.focus();
      else fokussiereErstesFeld(wurzel.current);
    });
  }, []);

  useImperativeHandle(steuerungRef, () => ({ abbrechen }), [abbrechen]);

  useTastaturEbene({
    name: 'Erfassungsformular',
    wurzel,
    aktionen: {
      // Ein gesperrter Primär-Knopf sperrt auch sein Kürzel.
      speichern: () => {
        if (!gesperrt && !ohneErfassenKnopf) form.submit();
      },
      verwerfen: abbrechen,
    },
  });

  // EINSTELLUNG — eigene Zeile über der Aktion (siehe Dateikopf). Sie steht im Serienmodus
  // IMMER, weil sie die Ansage-Region trägt: eine `aria-live`-Region meldet nur Änderungen an
  // bereits vorhandenem Inhalt, sonst bliebe die erste Speicherung unangesagt.
  const einstellung = serie && (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: token.marginXS,
        flexWrap: 'wrap',
        // Zielabstand von „Werte behalten“ zu den Knöpfen darunter (LLH-1595): 8 / 12 / 16 px.
        marginBottom: token.marginSM,
      }}
    >
      {uebernahme != null && uebernahme.length > 0 && (
        <Checkbox checked={behalten} onChange={(e) => setBehalten(e.target.checked)}>
          <Typography.Text type="secondary">Werte behalten</Typography.Text>
        </Checkbox>
      )}
      <Typography.Text type="secondary" aria-live="polite" style={{ marginLeft: 'auto' }}>
        {zaehler > 0 && <span>Erfasst: {zaehler}</span>}
        {zaehler > 0 && nichtGesendet > 0 && <span aria-hidden="true">{trenner}</span>}
        {nichtGesendet > 0 && (
          <span style={{ color: rollen.achtungText }}>nicht gesendet: {nichtGesendet}</span>
        )}
      </Typography.Text>
    </div>
  );

  const serienKnopf = serie && (
    // htmlType="button": siehe „EINE FALLE" im Dateikopf. Das Kürzel steht `aria-hidden` im
    // Knopf, damit der zugängliche Name „Speichern und nächste" bleibt; zu sehen ist es nur
    // mit feinem Zeiger (`Erfassung.css`), auf dem Touchgerät gibt es keine Tastatur dafür.
    <Button block={istSchmal} loading={laeuft} onClick={serienSpeichern}>
      Speichern und nächste
      <span
        aria-hidden
        className={SERIEN_KUERZEL_KLASSE}
        style={{ marginLeft: token.marginXS, color: token.colorTextTertiary }}
      >
        {SERIEN_KUERZEL}
      </span>
    </Button>
  );

  return (
    <div ref={wurzel} onKeyDown={aufTaste}>
      {/* `onFinishFailed` ist die zweite Hälfte von `serienlaufRef`: scheitert die Prüfung, läuft
          `onFinish` NIE, die Marke bliebe auf „Serie", und das nächste reguläre Absenden hielte den
          Dialog offen — ein zweiter Druck legte den Datensatz doppelt an. */}
      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={abschicken}
        onValuesChange={(geaendert: Partial<T>) => {
          for (const name of Object.keys(geaendert)) touchedFieldsRef.current.add(name);
        }}
        onFinishFailed={({ errorFields }) => {
          serienlaufRef.current = false;
          nebenaktionRef.current = undefined;
          onPruefungGescheitert?.(errorFields.map((f) => f.name.join('.')));
          setPruefFehler(errorFields.flatMap((f) => f.errors));
          if (errorFields.length > 0) {
            rollZielRef.current = errorFields[0].name;
            setRollTick((n) => n + 1);
          }
        }}
        onFieldsChange={() => {
          // Nur eine stehende Zeile folgt den Feldern; vor der ersten Prüfung bleibt sie aus.
          if (pruefFehler.length === 0) return;
          setPruefFehler(form.getFieldsError().flatMap((f) => f.errors));
        }}
      >
        <UngewoehnlichFelderProvider
          gruende={ungew.gruende}
          hinweisId={ungew.hinweisId}
          felder={ungew.felder}
        >
          {children}
        </UngewoehnlichFelderProvider>
        {speicherung && (
          <SpeicherFehler
            fehler={speicherung.error}
            titel={speicherFehlerTitel}
            fallback={speicherFehlerFallback}
          />
        )}
        {/* Unter `md` im Dialog stehen Einstellung und Serienknopf am Formularende, nicht klebend:
            klebend bleibt nur der Abschluss (LLH-1763, siehe Dateikopf). */}
        {serieAmEnde && serie && (
          <div data-lfh="erfassung-serie" style={{ marginTop: token.margin }}>
            {einstellung}
            <ConfigProvider theme={AKTION_OHNE_BEWEGUNG}>
              <Knopfreihe fuss>{serienKnopf}</Knopfreihe>
            </ConfigProvider>
          </div>
        )}
        <div
          ref={
            fussKlebt === 'dialog'
              ? fussRefDialog
              : fussKlebt === 'seite'
                ? fussRefSeite
                : undefined
          }
          data-lfh={
            fussKlebt === 'dialog'
              ? 'erfassung-fuss'
              : fussKlebt === 'seite'
                ? 'erfassung-fuss-seite'
                : undefined
          }
          style={{
            // Auf einer Seite: Platz am Seitenende für die Leiste am Handschirm (LLH-2614).
            marginTop:
              fussKlebt === 'seite'
                ? `calc(${token.margin}px + ${RESERVE_HANDY_LEISTE})`
                : token.margin,
            paddingTop: token.paddingSM,
            borderTop: `1px solid ${token.colorBorderSecondary}`,
            ...(fussKlebt
              ? klebenderFuss(token, fussKlebt, tastaturVersatz, seitenGrund)
              : undefined),
          }}
        >
          {!serieAmEnde && einstellung}
          {/* PRÜFUNG — was fehlt, in Worten über den Knöpfen (LLH-1759). Steht in einem stets
              vorhandenen `aria-live`-Halter, sonst bliebe die erste Meldung unangesagt. */}
          <div aria-live="polite">
            {pruefFehler.length > 0 && (
              <Typography.Text
                type="danger"
                id={pruefungId}
                data-lfh="erfassung-pruefung"
                style={{ display: 'block', marginBottom: token.marginSM }}
              >
                {pruefFehler.join(trenner)}
              </Typography.Text>
            )}
          </div>
          {/* AKTION — unter `md` gestapelt, siehe Dateikopf. Ohne antds Bewegung: siehe
              `AKTION_OHNE_BEWEGUNG`. Eine Zusammenfassung steht links daneben bzw. darüber. */}
          <div
            data-lfh="erfassung-aktion"
            style={
              zusammenfassung == null
                ? undefined
                : {
                    display: 'flex',
                    flexDirection: istSchmal ? 'column' : 'row',
                    alignItems: istSchmal ? 'stretch' : 'center',
                    gap: token.marginSM,
                  }
            }
          >
            {zusammenfassung != null && (
              <Typography.Text
                id={zusammenfassungId}
                data-lfh="erfassung-zusammenfassung"
                style={{ flex: '1 1 auto', minWidth: 0 }}
              >
                {zusammenfassung}
              </Typography.Text>
            )}
            <ConfigProvider theme={AKTION_OHNE_BEWEGUNG}>
              <Knopfreihe fuss>
                {onAbbrechen && !ohneAbbrechenKnopf && !abbruchImKopf && (
                  <Button block={istSchmal} onClick={abbrechen} disabled={sperrtAbbruch}>
                    Abbrechen
                  </Button>
                )}
                {!serieAmEnde && serienKnopf}
                {nebenaktionen?.map((a) => (
                  // htmlType="button" wie „Speichern und nächste“: der Klick setzt erst die Aktion,
                  // dann prüft und sendet `form.submit()`.
                  <Button
                    key={a.schluessel}
                    block={istSchmal}
                    danger={a.danger}
                    loading={laeuft}
                    disabled={a.gesperrt}
                    onClick={() => {
                      if (sendetRef.current) return;
                      nebenaktionRef.current = a.schluessel;
                      form.submit();
                    }}
                  >
                    {a.text}
                  </Button>
                ))}
                {!ohneErfassenKnopf && (
                  <Button
                    type="primary"
                    htmlType="submit"
                    block={istSchmal}
                    loading={laeuft}
                    danger={unumkehrbar}
                    disabled={gesperrt}
                    aria-describedby={
                      [
                        zusammenfassung != null ? zusammenfassungId : undefined,
                        pruefFehler.length > 0 ? pruefungId : undefined,
                        ungew.bereit && ungew.erstesFeld !== null
                          ? ungew.hinweisId(ungew.erstesFeld)
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                  >
                    {ungewoehnlich
                      ? trotzdemText(ungew, erfassenText, ungewoehnlich.verb)
                      : erfassenText}
                  </Button>
                )}
              </Knopfreihe>
            </ConfigProvider>
          </div>
        </div>
      </Form>
      <VerwerfenDialog
        offen={rueckfrageOffen}
        titel={rueckfrageTitel}
        onWeiter={weiterBearbeiten}
        onVerwerfen={verwerfen}
      />
    </div>
  );
}

interface ErfassungsModalProps<T> extends ErfassungsFormularProps<T> {
  /** Modal offen? */
  offen: boolean;
  /** Titel des Dialogs. */
  titel: ReactNode;
  /** Abbrechen ist im Dialog Pflicht — sonst gäbe es keinen Weg heraus. */
  onAbbrechen: () => void;
  /**
   * Breite des Dialogs; Vorgabe antds 520 px. Breiter nur für eine Maske, deren Zeilen nebeneinander
   * stehen müssen (Registrierung, LLH-1612: je Person eine Zeile).
   */
  breite?: string | number;
}

/**
 * Der klebende Fuß der Dialoghülle (LLH-1274). Auf 390 px im Handschuh ist der Dialog höher als der
 * Schirm, „Übernehmen“ lag 6 px unter dem Rand und war erst nach Rollen zu erreichen. Klebend
 * steht die Knopfleiste unten im Schirm, solange der Dialog darüber hinausreicht; reicht er nicht,
 * steht sie wie zuvor unter dem letzten Feld (`sticky` ändert dann nichts).
 *
 * Im Dialog reicht der Fuß über dessen unteres Polster (`paddingMD`, negativer Rand), damit er
 * geklebt nicht bündig am Schirmrand endet und ungeklebt aussieht wie bisher. Auf der Seite
 * (LLH-1761) gibt es kein solches Polster; der Fuß bekommt sein eigenes. Der Grund deckt die
 * Felder, die darunter durchrollen: im Dialog der des Dialogs, auf der Seite der des Behälters.
 * `versatz` hebt ihn über die Bildschirmtastatur (`useTastaturVersatz`).
 */
function klebenderFuss(
  token: GlobalToken,
  ort: 'dialog' | 'seite',
  versatz: number,
  seitenGrund: string | undefined,
) {
  return {
    position: 'sticky',
    bottom: ort === 'seite' ? seitenfussKante(versatz) : versatz,
    // Über antds `Space.Compact`, das seine Glieder auf z-index 2 hebt: das Fundort-Feld der
    // Aufnahme lag sonst über „Speichern und nächste“ (LLH-1761).
    zIndex: 3,
    paddingBottom: ort === 'dialog' ? token.paddingMD : token.paddingSM,
    ...(ort === 'dialog'
      ? { backgroundColor: token.colorBgElevated, marginBottom: -token.paddingMD }
      : { backgroundColor: seitenGrund ?? 'Canvas' }),
  } as const;
}

/**
 * Klebekante des Seitenfußes (LLH-1760): rollt die Seite in einem Behälter mit Polster (die
 * Gerätehülle rollt nur in `main`), zieht der Browser dieses Polster vom Scrollport ab, und in
 * der Lücke rollten die Felder sichtbar unter der Knopfleiste durch (gemessen in Chromium, 24 px).
 * Der Behälter nennt sein Polster in `--lfh-fuss-kante`; der Fuß klebt um so viel tiefer und
 * endet bündig an der Navigation. Im Dokument fehlt die Variable, dort gilt `versatz` oder, wenn
 * sie höher ist, die Leiste des Rahmens (`rahmenUnten.ts`): Die Bildschirmtastatur verdeckt sie.
 */
export function seitenfussKante(versatz: number): string {
  return `calc(max(${versatz}px, ${RAHMEN_UNTEN}) - var(--lfh-fuss-kante, 0px))`;
}

/**
 * Erster nicht durchsichtiger Hintergrund ab `el` aufwärts; ohne Treffer `undefined`, dann deckt
 * der Fuß mit `Canvas`: die Leinwand des Dokuments, die dann sichtbar ist (Gerätehülle, LLH-1760;
 * ein fester Token stand dort als grauer Balken), in hell und dunkel über `color-scheme`.
 */
function deckenderGrund(el: Element | null): string | undefined {
  for (let e = el; e; e = e.parentElement) {
    const farbe = getComputedStyle(e).backgroundColor;
    if (farbe && farbe !== 'transparent' && farbe !== 'rgba(0, 0, 0, 0)') return farbe;
  }
  return undefined;
}

/**
 * Unter `md` trägt der Kopf „Abbrechen“ statt des Schließkreuzes (LLH-1763): es ist antds
 * Schließknopf selbst, nur mit Text. So bleibt es derselbe Ausweg wie Kreuz und Escape
 * (`onCancel` → `schliessen`), dieselbe Sperre beim Speichern und dieselbe Lage im Kopf, deren
 * Höhe {@link kopfBoden} rechnet; die Höhe des Knopfs bleibt antds Kreuzgröße (= Steuerhöhe).
 * Der Rahmen macht ihn als Knopf erkennbar, ein nacktes Wort im Kopf läse sich als Titelteil.
 */
function abbrechenImKopf(token: GlobalToken) {
  return {
    width: 'auto',
    paddingInline: token.paddingSM,
    fontSize: token.fontSize,
    fontWeight: 'normal',
    color: token.colorText,
    border: `${token.lineWidth}px solid ${token.colorBorder}`,
  } as const;
}

/**
 * Der Kopfknopf liegt wie das Kreuz absolut über dem Kopf; der Titel muss vor ihm umbrechen.
 * `10ch` in der Schrift des Kopfs deckt „Abbrechen“ (9 Zeichen proportional, schmaler als 9
 * Ziffern) samt Rahmen, dazu beide Polster des Knopfs und der Abstand des Knopfs zum Rand
 * (`padding`, großzügig gegen antds `(Kopfhöhe − Kreuz) / 2`) und ein Zielabstand `marginXS`.
 * Nachweis: `e2e/dialoge-handy.spec.ts`, Titel und Knopf schneiden sich nicht.
 */
function kopfMitAbbrechen(token: GlobalToken) {
  return {
    paddingInlineEnd: `calc(10ch + ${2 * token.paddingSM + token.padding + token.marginXS}px)`,
  } as const;
}

/** Was {@link kopfBoden} vom Theme braucht; `theme.useToken()` erfüllt es. */
type KopfToken = Pick<
  GlobalToken,
  | 'fontSizeHeading5'
  | 'lineHeightHeading5'
  | 'padding'
  | 'paddingMD'
  | 'paddingSM'
  | 'marginXS'
  | 'controlHeight'
>;

/** Höhe der Titelzeile; antd tippt `fontSizeHeading5` auch als Text („16px“). */
export function titelzeilenHoehe(
  token: Pick<KopfToken, 'fontSizeHeading5' | 'lineHeightHeading5'>,
) {
  return Number.parseFloat(String(token.fontSizeHeading5)) * token.lineHeightHeading5;
}

/**
 * Mindesthöhe des Dialogkopfs, damit das Schließkreuz `paddingSM` (8 / 12 / 16 px) über dem
 * Körper endet und damit über dem ersten Feld (LLH-1274; Leitlinie ≥ 8 / ≥ 16 px zwischen zwei
 * Zielen, `kompakt` die Spacing-Ausnahme). antd macht das Kreuz so groß wie die Steuerhöhe
 * (`modalCloseBtnSize`, 72 px im Handschuh) und mittelt es nur auf seinen gedachten Kopf
 * (`modalHeaderHeight` = Titelzeile + 2 × `padding`), der Körper beginnt aber schon nach der
 * Titelzeile: im Handschuh stand das Kreuz 22 px in den Körper hinein, 9 px über dem ersten Feld.
 *
 * Gerechnet mit antds Formeln (`antd/es/modal/style`): Unterkante des Kreuzes ab Oberkante des
 * Dialogs = (Kopf + Kreuz) / 2, der Körper beginnt bei `paddingMD` + Kopf + `marginXS`. Ein
 * Boden, keine feste Höhe: ein umbrechender Titel wächst weiter. In `kompakt` hebt er den Kopf
 * um 3 px (27 gegen die Titelzeile von 24 px); der Körper beginnt dort wie vor dem Abstandsraster
 * bei 47 px, weil `paddingMD` um 4 px sank. Nachweis: C17 in `e2e/trefflaeche-pruefflaechen.spec.ts`.
 */
export function kopfBoden(token: KopfToken): number {
  const titelzeile = titelzeilenHoehe(token);
  const kreuzUnten = (titelzeile + 2 * token.padding + token.controlHeight) / 2;
  return kreuzUnten + token.paddingSM - token.paddingMD - token.marginXS;
}

/**
 * Dieselbe Hülle als Dialog. `footer={null}`, weil die Knöpfe **im** Formular liegen;
 * `destroyOnHidden`, damit ein geschlossener Dialog keine Felder im Baum stehen lässt.
 *
 * **`onCancel` wird umschlossen, nicht durchgereicht.** Von den drei Auswegen (Abbrechen,
 * Schließkreuz, Escape; die Maske schließt seit LLH-1755 nie) läuft nur der erste durch das
 * Formular, und `destroyOnHidden` fängt die übrigen **nicht** auf: der Speicher von rc-field-form überlebt das Abhängen
 * (`preserve` per Vorgabe an) und gewinnt beim nächsten Öffnen gegen `initialValues`. Ein
 * Anlegen-Dialog trüge sonst die Werte des zuletzt bearbeiteten Datensatzes und legte ihn als
 * Dublette an.
 *
 * Deshalb besitzen alle drei Wege denselben zentralen Abbruch: Knopf und Escape gehen direkt
 * durch `ErfassungsFormular.abbrechen`, das Kreuz über `ErfassungsFormularSteuerung`. Dort fragt
 * er bei geänderten Feldern erst nach („Eingaben verwerfen?“, LLH-1755). Während die Mutation
 * läuft, ist das Kreuz zusätzlich sichtbar gesperrt.
 */
export function ErfassungsModal<T extends object>({
  offen,
  titel,
  onAbbrechen,
  breite,
  ...rest
}: ErfassungsModalProps<T>) {
  const { form } = rest;
  const { token } = theme.useToken();
  const { istSchmal } = useViewport();
  const sperrtAbbruch = rest.speicherung?.isPending === true;
  const formularSteuerung = useRef<ErfassungsFormularSteuerung>(null);
  const schliessen = useCallback(() => {
    if (formularSteuerung.current) formularSteuerung.current.abbrechen();
    else if (!sperrtAbbruch) {
      form.resetFields();
      onAbbrechen();
    }
  }, [form, onAbbrechen, sperrtAbbruch]);

  return (
    <Modal
      open={offen}
      title={titel}
      onCancel={schliessen}
      closable={
        istSchmal
          ? { closeIcon: 'Abbrechen', 'aria-label': 'Abbrechen', disabled: sperrtAbbruch }
          : sperrtAbbruch
            ? { disabled: true }
            : true
      }
      // Die Maske schließt nie (LLH-1755): ein Tap neben den Dialog ist kein Abbruch.
      mask={{ closable: false }}
      wrapProps={MASKE_HAELT_FOKUS}
      footer={null}
      destroyOnHidden
      keyboard={false}
      width={breite}
      styles={
        istSchmal
          ? {
              header: { minHeight: kopfBoden(token), ...kopfMitAbbrechen(token) },
              close: abbrechenImKopf(token),
            }
          : { header: { minHeight: kopfBoden(token) } }
      }
    >
      <ErfassungsFormular<T>
        onAbbrechen={onAbbrechen}
        {...rest}
        steuerungRef={formularSteuerung}
        rueckfrageTitel={titel}
        fussKlebt="dialog"
      />
    </Modal>
  );
}
