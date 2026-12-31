import { IconAuge, IconBueroklammer, IconKreuz, IconWarndreieck } from '../icons';
import { Alert, App, Button, Checkbox, type InputRef, type RefSelectProps } from 'antd';
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router';
import { ApiError, AusgangUnbekannt, fehlerText } from '../api/client';
import { ETB_ANHAENGE_MAX, type NeuerEintrag } from '../api/etb';
import { formatGroesse } from '../karten/formatGroesse';
import { useOnline } from '../offline/useOnline';
import type { EinsatzAnzeige, EtbBaustein, EtbEintragAnzeige, EtbTyp } from '../api/types';
import { etbTyp, etbTypFarbe } from '../theme/statusFarben';
import type { BausteinFelder } from './bausteinEinsetzen';
import MarkdownEditor, { type TextAreaRef } from '../components/MarkdownEditor';
import { Zeichenzaehler } from '../components/zeichenGrenze';
import Tastenkuerzel from '../components/Tastenkuerzel';
import { serienKuerzel } from '../components/Erfassung';
import { ETB_INHALT_MAX } from '../api/eingabegrenzen';
import UploadFortschrittAnzeige from '../components/UploadFortschritt';
import {
  Knopfreihe,
  Schnellerfassungszeile,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { useViewport } from '../components/useViewport';
import EtbFeldzeile, { FEHLT, rufnameFehltText, TypKnopf, type ParteiRef } from './EtbFeldzeile';
import { useFunkrufnamen } from './funkrufnamen';
import { anVorbelegung } from '../fuehrung/funktionsOptionenKern';
import {
  KONTEXT_FUNKRUFNAME,
  merkeZuletzt,
  useFunkrufnamenQuellen,
} from '../stammdaten/vorschlagsquellen';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import SlashMenu, { type SlashMenuHandle } from './SlashMenu';
import { useRahmenOben } from '../components/rahmenOben';
import { useEtbKopfHoehe } from './etbKopfKleben';
import RufnameAbfrage from './RufnameAbfrage';
import {
  auchInMeldungseingang,
  ausStandard,
  hatVorgabe,
  wirksameMetadaten,
} from './standardRufname';
import type { StandardRufnameZugriff } from './useStandardRufname';
import {
  addAnhaenge,
  AnhangFehler,
  releaseAnhaenge,
  uploadAnhaenge,
  type AnhangDatei,
  type AnhangFortschritt,
} from './anhaenge';
import BausteinPlatzhalterModal from './BausteinPlatzhalterModal';
import { describeNichtAngehaengt, openDateiwahl } from './dateiwahl';
import { checkEintrag, isEingangMoeglich } from './eintragPruefung';
import { describeSchonImEtb, isKennungKonflikt } from './kennungKonflikt';
import {
  baueEintrag,
  einheitAusSchluessel,
  parseTypBefehl,
  TYP_BEFEHLE,
  TYP_BEFEHLE_MITARBEIT,
  fehlendeSeiten,
  filterAtEintraege,
  findTrigger,
  hatFormatierung,
  METADATEN_FELDER,
  nachtragHinweis,
  nachtragMinuten,
  type MetadatenWerte,
  type MetaFeld,
  type SlashEintrag,
  type TextRange,
  parseZeitBefehl,
  zukunftsVerstoss,
} from './schnellerfassungModell';
import { describeDateiHalt, describeFehlende, type EntwurfWerte } from './entwuerfe/entwurfModell';
import { sendeRiegel } from './entwuerfe/unterwegs';
import type { Dayjs } from 'dayjs';
import { berichtigungTitel } from './zeitachseModell';
import { neueClientId } from '../offline/clientId';
import { serverJetzt } from '../offline/serveruhr';
import { useUngewoehnlich } from '../components/ungewoehnlich';
import { useBestaetigungsRiegel } from '../components/ungewoehnlichRiegel';
import { zukunftGrund } from '../anzeige/zukunftGrund';
import { anderesJahrGrund } from '../anzeige/anderesJahrGrund';
import { useZeitEingabe, type ZeitHinweis } from '../anzeige/ZeitpunktEingabe';
import { zeitMitTagwort } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { lageberichtePfad } from '../routing/deeplinks';
import { darfImEinsatzErfassen, nurErfassen, istSpiegel } from '../einsatz/schreibrecht';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { MODUL_MELDUNGEN_GESPERRT } from '../components/nurAnsicht';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';

interface Props {
  erfassen: (eintrag: NeuerEintrag) => Promise<void>;
  berichtigungZu: EtbEintragAnzeige | null;
  /**
   * Nummer des Grundeintrags, wenn `berichtigungZu` selbst eine Berichtigung ist und er geladen
   * ist (LLH-1099, Kette im Titel). Ohne sie nennt der Titel „einen älteren Eintrag“.
   */
  berichtigungGrundNr?: number | null;
  onBerichtigungAbbrechen: () => void;
  bausteine: EtbBaustein[];
  einsatz: EinsatzAnzeige;
  /**
   * Standard-Rufname der angemeldeten Person (LFH-894), vom Aufrufer über `useStandardRufname`
   * geführt: die Seite hält ihn einmal, Entwurfs-Reiter und Berichtigung teilen ihn.
   */
  rufname: StandardRufnameZugriff;
  initialWerte?: EntwurfWerte;
  onWerteChange?: (werte: EntwurfWerte) => void;
  /**
   * Zustand des Schalters „Werte behalten". Er liegt beim Aufrufer: `EtbEntwurfsTabs`
   * remountet nach erfolgreichem Erfassen über `key`, ein lokaler `useState` überlebte das nicht.
   */
  werteBehalten?: boolean;
  /** Fehlt der Callback, rendert die Steuerzeile den Schalter nicht (Berichtigung, Bestandsaufrufer). */
  onWerteBehaltenChange?: (behalten: boolean) => void;
  /**
   * Gewählte Anhänge, optional von außen geführt: `EtbEntwurfsTabs` montiert nur den aktiven
   * Tab und hält die Dateien je Entwurf, damit sie einen Tabwechsel überleben. Fehlt das Paar,
   * führt die Schnellerfassung die Liste selbst (Berichtigung). Dateien gehen nie in den
   * Entwurfsspeicher — der ist JSON.
   */
  dateien?: AnhangDatei[];
  onDateienChange?: (dateien: AnhangDatei[]) => void;
  /**
   * Was die Dateiwahl brachte. Der Aufrufer hängt es an den Entwurf, der beim Druck offen war; hier kann
   * inzwischen ein anderer stehen. `false`: Den gibt es nicht mehr. Fehlt er, gehört es zu dieser
   * Erfassung (Berichtigung).
   */
  onDateienGewaehlt?: (dateien: File[]) => boolean;
  /** Eine Datei ist oben, der Eintrag noch nicht: Der Entwurf merkt sich ihre Nummer. */
  onHochgeladen?: () => void;
  /** Dateien, die dem Entwurf seit einem Neuladen fehlen. Mit ihnen geht er nicht hinaus. */
  fehlen?: string[];
  onWeglassen?: () => void;
  /** Aus diesem Entwurf steht schon ein anderer Eintrag im ETB (`EtbEntwurf.schon_im_etb`). */
  schonImEtb?: boolean;
  /**
   * Idempotenzschlüssel dieses Entwurfs. `EtbEntwurfsTabs` reicht die Entwurfs-id: sie überlebt
   * den Remount beim Tabwechsel, und ein zweites Absenden desselben Entwurfs dedupliziert der
   * Server. Fehlt sie, hält die Schnellerfassung eine eigene bis zum Erfolg (Berichtigung).
   */
  clientId?: string;
  /**
   * Sendezustand, optional von außen geführt. Nur der aktive Entwurfs-Tab ist montiert; läge
   * der Zustand hier, stünde nach einem Tabwechsel während eines Uploads eine ENTSPERRTE
   * Erfassung da, deren Eingaben der laufende Versand still verwarf. Fehlt das Paar, führt die
   * Schnellerfassung ihn selbst (Berichtigung).
   */
  versand?: Versand;
  onVersandChange?: (aenderung: Partial<Versand>) => void;
  /**
   * Eingeklappt (Handschirm, LFH-955 D4; Change `kwc2yszv-etb-neuentwurf`, Aufgabe 4.1): eine Zeile
   * aus Typ-Knopf und Inhalt. Feldzeile, Fußzeile mit „Erfassen“ und Rufnamenzeile entfallen. Ob,
   * entscheiden `EtbPage` (Fokus) und `EtbEntwurfsTabs` (leerer Entwurf); das Feld behält dabei
   * seinen Platz im Baum.
   */
  eingeklappt?: boolean;
  /**
   * Fokus beim Mount. Aus unter `md`: dort klappte er die Leiste beim Laden auf und öffnete die
   * Bildschirmtastatur über der Zeitachse.
   */
  startFokus?: boolean;
  /**
   * „+ weiterer Entwurf“ in der Fußzeile (Spec „Entwurfsreiter und Vorschau nur bei Bedarf“):
   * `EtbEntwurfsTabs` legt damit einen Entwurf an. Fehlt er (Berichtigung), fehlt der Knopf.
   */
  onWeitererEntwurf?: () => void;
}

/** Sendezustand einer Erfassung: läuft ein Versand, wie weit der Upload ist, welcher Grund steht. */
export interface Versand {
  sendet: boolean;
  fortschritt: AnhangFortschritt | null;
  /** Hinweis an der Dateiliste — bleibt stehen bis zur nächsten Wahl oder zum nächsten Absenden. */
  hinweis: string | null;
  /**
   * Grund, aus dem der Server den Eintrag abgelehnt hat (LFH-1077, `frontend/AGENTS.md`, „Rückwege
   * und Fehler“). Eigenes Feld: eine Dateiwahl räumt den Dateihinweis, nicht diesen; er bleibt
   * bis zum nächsten Absenden.
   */
  ablehnung: string | null;
}

export const VERSAND_RUHE: Versand = {
  sendet: false,
  fortschritt: null,
  hinweis: null,
  ablehnung: null,
};

/**
 * Absenden ohne Netz mit Dateien in der Liste (LFH-1078): Zustand statt Anleitung; den Ausweg
 * trägt der Knopf „Anhänge entfernen“ am Hinweis, nicht ein Satz.
 */
const ANHANG_OFFLINE_SENDEN = 'Offline – Anhänge nicht sendbar';

/** Ein Feld, in dem getippt wird — der Startfokus nimmt es niemandem weg (LFH-1089). */
function istEingabefeld(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable;
}

function fehlerGrund(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'unbekannter Fehler';
}

/**
 * Hinweis zu einem gescheiterten Anhang-Upload. Nach dem letzten Byte ohne Antwort
 * (`AusgangUnbekannt`, LFH-878) ist offen, ob die DATEI angekommen ist — sicher ist nur, dass der
 * EINTRAG nicht erfasst ist: er entsteht erst nach allen Uploads. „NICHT abgeschickt“ wäre hier
 * falsch, eine Liste zum Prüfen gibt es nicht (der Anhang hängt noch an keinem Eintrag). Ein
 * erneutes Erfassen lädt die Datei noch einmal hoch; eine ungebundene Erstfassung räumt der
 * Server nach 24 h ab (`crates/lifeline-einsatz/src/anhang/repo.rs`, `sweep_verwaiste`).
 */
function uploadFehlerHinweis(datei: File, e: unknown): string {
  if (e instanceof AusgangUnbekannt) {
    return (
      `${datei.name} ist übertragen, aber ohne Antwort geblieben — ob die Datei angekommen ist, ` +
      'ist unklar. Der Eintrag ist nicht erfasst; „Erfassen“ lädt sie erneut hoch.'
    );
  }
  return `${datei.name} konnte nicht hochgeladen werden: ${fehlerGrund(e)}. Der Eintrag ist nicht erfasst.`;
}

/**
 * Platzhalter: nur, WAS in das Feld gehört (LFH-1078, `frontend/AGENTS.md`, „Texte: zeigen statt
 * erklären“). Typ und Felder zeigen die Feldzeile, die Sendetaste die Kappe an
 * „Erfassen“; ein Tastenweg im Platzhalter wäre ein Erklärsatz. Eine Form für jede Breite: kurz
 * genug, dass das mitwachsende Feld bei 390 px nicht umbricht (LFH-373).
 */
const PLATZHALTER = 'Inhalt …';

/**
 * Tastenkürzel von „Erfassen“ (LFH-955, design.md D1): mit grobem Zeiger sendet Return nicht,
 * dort gilt nur Strg/⌘+Enter der Hardware-Tastatur am Tablet.
 */
const KUERZEL_FEIN = 'Enter Control+Enter Meta+Enter';
const KUERZEL_GROB = 'Control+Enter Meta+Enter';

/**
 * Kappe im Mehrzeilenmodus (LLH-1756): dort sendet nur Strg/⌘+Enter, die Kappe ↵ versprach
 * sonst einen Weg, den es nicht gibt. Einmal je Sitzung bestimmt — die Plattform wechselt nicht.
 */
const KAPPE_MEHRZEILIG = serienKuerzel(typeof navigator === 'undefined' ? '' : navigator.userAgent);

/**
 * Ob der Inhalt als mehrzeilig gilt (LLH-1756): führende Leerzeilen zählen nicht, sonst schaltete
 * ein Umschalt+Enter vor dem ersten Zeichen den Sendeweg für den ganzen Eintrag um.
 */
function istMehrzeilig(inhalt: string): boolean {
  return inhalt.trimStart().includes('\n');
}

/**
 * Die Wiederholfelder, die ein Absenden überleben, solange „Werte behalten" an ist
 * (Von/An/Meldeweg sind das Gerüst einer Funkmeldung). Den Eintragstyp behält der Schalter
 * ebenfalls (LLH-1112); er ist kein Metadatum und geht eigens mit (`entwurfSchliessen`).
 *
 * `veranlassung` und `ereigniszeit` gehören ABSICHTLICH nicht dazu — eine stehengebliebene
 * Ereigniszeit wäre eine falsche Tatsachenbehauptung.
 *
 * Einziger Ort dieser Auswahl; `EtbEntwurfsTabs` reicht denselben Filter über die Remount-Grenze.
 */
export function nurUebernahme(
  quelle: Pick<MetadatenWerte, 'von' | 'an' | 'meldeweg'>,
): MetadatenWerte {
  return { von: quelle.von, an: quelle.an, meldeweg: quelle.meldeweg };
}

/**
 * Die Fußzeile unter dem Inhalt (Spec „Einstellungen in der Fußzeile der Erfassung“): links
 * „Auch in den Meldungseingang“ und „Werte behalten“ samt Hinweisen, rechts die Textknöpfe.
 *
 * Unter `md` EINZEILIG mit waagerechtem Bildlauf: sonst kostete jeder Knopf im Handschuh-Betrieb
 * eine eigene Reihe, und die angepinnte Leiste wüchse (LFH-373). Rein und exportiert, prüfbar
 * ohne Layout.
 */
export function fusszeileStil(
  schmal: boolean,
  token: { marginXS: number; marginSM: number },
): CSSProperties {
  return {
    display: 'flex',
    flexWrap: schmal ? 'nowrap' : 'wrap',
    alignItems: 'center',
    columnGap: token.marginSM,
    rowGap: token.marginXS,
    marginTop: token.marginXS,
    ...schriftStil('textKlein'),
    ...(schmal ? { overflowX: 'auto', minWidth: 0 } : {}),
  };
}

export default function Schnellerfassung({
  erfassen,
  berichtigungZu,
  berichtigungGrundNr,
  onBerichtigungAbbrechen,
  bausteine,
  einsatz,
  rufname,
  initialWerte,
  onWerteChange,
  werteBehalten = false,
  onWerteBehaltenChange,
  dateien: dateienVonAussen,
  onDateienChange,
  onDateienGewaehlt,
  onHochgeladen,
  fehlen = [],
  onWeglassen,
  schonImEtb,
  clientId,
  versand: versandVonAussen,
  onVersandChange,
  eingeklappt = false,
  startFokus = true,
  onWeitererEntwurf,
}: Props) {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const online = useOnline();
  // Unter `md` steht das Feld auf eigener Zeile: zwischen Typ-Präfix und „Erfassen" bliebe es
  // zu schmal, und die angepinnte Leiste wüchse über die Hälfte des Fensters (LFH-373).
  // Die Zeigerart entscheidet über den Enter-Vertrag (LFH-955), die Breite nur über das Layout.
  const { istSchmal, istBeruehrung, istNiedrigBei, screens, abBreite } = useViewport();
  // Niedriges Fenster ab `md`: Felder und Fußzeile in einer rollenden Zeile (design.md D9).
  const einzeilig = istNiedrigBei(token.controlHeight) && !istSchmal;
  const [vorschauGewaehlt, setVorschauGewaehlt] = useState(false);
  const textRef = useRef<TextAreaRef>(null);
  const [eigeneDateien, setEigeneDateien] = useState<AnhangDatei[]>([]);
  const dateien = dateienVonAussen ?? eigeneDateien;
  function setzeDateien(neu: AnhangDatei[]) {
    if (onDateienChange) onDateienChange(neu);
    else setEigeneDateien(neu);
  }
  const [eigenerVersand, setEigenerVersand] = useState<Versand>(VERSAND_RUHE);
  const {
    sendet,
    fortschritt,
    hinweis: versandHinweis,
    ablehnung,
  } = versandVonAussen ?? eigenerVersand;
  /** Funktional gemergt: der laufende Versand schreibt aus einer alten Closure heraus. */
  function aendereVersand(aenderung: Partial<Versand>) {
    if (onVersandChange) onVersandChange(aenderung);
    else setEigenerVersand((v) => ({ ...v, ...aenderung }));
  }
  const setAnhangHinweis = (hinweis: string | null) => aendereVersand({ hinweis });
  /**
   * Der Offline-Hinweis gilt nur, solange das Netz fehlt: kommt es zurück, bietet er nicht
   * weiter an, alle Anhänge zu verwerfen (LFH-1078). Abgeleitet im Rendern, kein Effekt.
   */
  const anhangHinweis = versandHinweis === ANHANG_OFFLINE_SENDEN && online ? null : versandHinweis;
  const setFortschritt = (f: Versand['fortschritt']) => aendereVersand({ fortschritt: f });
  /** Eigener Schlüssel ohne Aufrufer-id: stabil über Fehlversuche, neu nach jedem Erfolg. */
  const eigeneClientId = useRef<string>(neueClientId());
  // Ohne Entwurf (Berichtigung) merkt sie sich selbst, zu welchem Eintrag schon eine im ETB steht.
  const [konfliktZuId, setKonfliktZuId] = useState<number | null>(null);
  const isSchonImEtb = schonImEtb ?? konfliktZuId === (berichtigungZu?.id ?? 0);
  const schonRiegel = useBestaetigungsRiegel();
  const lockSchon = useEffectEvent(() => {
    if (isSchonImEtb) schonRiegel.angefragt();
  });
  useLayoutEffect(() => lockSchon(), [isSchonImEtb]);
  const [erfassenWort, trotzdemWort] = berichtigungZu
    ? ['Berichtigung erfassen', 'Trotzdem Berichtigung erfassen']
    : ['Erfassen', 'Trotzdem erfassen'];
  /** Nimmt sie noch Dateien an? Die Wahl kann enden, wenn der Eintrag schon hinausgeht oder zu ist. */
  const isOffen = useRef(false);
  useLayoutEffect(() => {
    isOffen.current = !sendet;
    return () => {
      isOffen.current = false;
    };
  }, [sendet]);
  /** Ein Absenden hielt an, weil eine Datei fehlt. */
  const [isDateiHalted, setIsDateiHalted] = useState(false);
  const menuRef = useRef<SlashMenuHandle>(null);
  // Was oben am Fenster klebt (Rahmen samt Übungsband, ETB-Köpfe): darüber geht das „/“-Menü nicht
  // hinaus (LLH-1847).
  const menuTopInset = useRahmenOben() + useEtbKopfHoehe();
  // Die Felder der Feldzeile, für Fokus (erstes leeres Pflichtfeld, Grund am Feld) und `/`-Menü.
  const zeitRef = useRef<InputRef>(null);
  const vonRef = useRef<ParteiRef>(null);
  const anRef = useRef<ParteiRef>(null);
  const meldewegRef = useRef<RefSelectProps>(null);
  const veranlassungRef = useRef<InputRef>(null);
  /** Das Feld der Rufname-Abfrage, solange sie ohne Standard offen steht (LLH-1764). */
  const rufnameRef = useRef<ParteiRef>(null);
  /** „+ Veranlassung“ hat das Feld in die Zeile geholt (auch ohne Wert, bis es leer verlassen wird). */
  const [veranlassungOffen, setVeranlassungOffen] = useState(false);

  const [inhalt, setInhalt] = useState(initialWerte?.inhalt ?? '');
  const mehrzeilig = istMehrzeilig(inhalt);
  // Mitarbeit erfasst nur Meldung und Lage (LLH-1817); der Server lehnt anderes mit 403 ab.
  const erlaubteTypen = nurErfassen(einsatz, 'etb') ? TYP_BEFEHLE_MITARBEIT : TYP_BEFEHLE;
  const [typ, setTyp] = useState<EtbTyp>(
    initialWerte?.typ && erlaubteTypen.includes(initialWerte.typ) ? initialWerte.typ : 'meldung',
  );
  /**
   * Handwahl des Schalters „Auch in den Meldungseingang“ (LLH-1037; Change
   * `kwc2yszv-etb-neuentwurf`, design.md D4), gespeichert als `nur_protokollieren`: `true` = von
   * Hand aus, `false` = von Hand an, `undefined` = Vorgabe (`auchInMeldungseingang`). Lebt im
   * Entwurf und springt nach jedem Erfassen auf die Vorgabe zurück, auch mit „Werte behalten“.
   */
  const [nurProtokollieren, setNurProtokollieren] = useState<boolean | undefined>(
    initialWerte?.nurProtokollieren,
  );
  // `metadaten` hält NUR, was die Person ausdrücklich gesetzt hat. Von/An aus dem
  // Standard-Rufnamen kommen erst über `wirksam` hinzu (LFH-894, design.md D2): so überlebt der
  // Standard das Leeren nach dem Absenden, und kein Entwurf trägt einen veralteten Wert. Die
  // Vorrangregel (Führungsstelle → erstes Sachgebiet) belegt nichts mehr vor, sie ist nur noch
  // der erste Vorschlag der Rufname-Abfrage (D3).
  // Eine Berichtigung trägt Von, An und Meldeweg des berichtigten Eintrags (Spec
  // `etb-absender-empfaenger`, „Vorbelegung neuer Einträge“), ausdrücklich gesetzt.
  const [metadaten, setMetadaten] = useState<MetadatenWerte>(
    () =>
      initialWerte?.metadaten ??
      (berichtigungZu
        ? {
            von: berichtigungZu.von ?? undefined,
            an: berichtigungZu.an ?? undefined,
            meldeweg: berichtigungZu.meldeweg ?? undefined,
          }
        : {}),
  );
  // Die Vorgabe für Von und An hängt am Typ (Change `kwc2yszv-etb-neuentwurf`, design.md D3); die
  // Berichtigung hat keine, sie trägt die Werte des berichtigten Eintrags.
  const vorgabeTyp: EtbTyp = berichtigungZu ? 'berichtigung' : typ;
  const wirksam = wirksameMetadaten(metadaten, rufname.standard, vorgabeTyp);
  /** Abfragezeile zum Ändern eines gesetzten Standards offen (ohne Standard steht sie immer). */
  const [rufnameAendern, setRufnameAendern] = useState(false);
  /** Grund, warum ein Absenden an der Von/An-Pflicht scheiterte (D7); geht beim nächsten Versuch. */
  const [pflicht, setPflicht] = useState<('von' | 'an')[]>([]);
  /**
   * „Erfassen“ (Knopf oder Strg+Enter) bei leerem Inhalt: der Grund steht am Feld, statt dass der
   * Knopf stumm bleibt (LLH-1771). Blankes Enter im leeren Feld sendet nie und meldet nichts.
   * Geht, sobald Text getippt wird, und kehrt erst mit dem nächsten Versuch zurück. Text von außen
   * (Baustein, Berichtigung) prüft die Bedingung mit.
   */
  const [inhaltFehlt, setInhaltFehlt] = useState(false);
  const inhaltFehltSichtbar = inhaltFehlt && inhalt.trim() === '';
  // Ein Pflichtgrund steht nur, solange die Seite wirklich fehlt: eine Vorgabe nach Typwechsel oder
  // ein `@` füllen sie ohne `setzeFeld` (Review E5).
  const fehltJetzt = fehlendeSeiten(wirksam);
  const pflichtSichtbar = pflicht.filter((seite) => fehltJetzt.includes(seite));
  /**
   * Ohne Standard steht die Abfrage über der Zeile (LLH-1764). Seiten, die beim Typ der Rufname
   * füllt, haben dann EINEN Grund, der auf sie verweist, und der Fokus geht in die Abfrage; eine
   * Seite ohne Vorgabe (Von einer Meldung: die Stelle draußen) bleibt ein Feld von Hand.
   */
  const ohneStandardGefragt = !berichtigungZu && rufname.geladen && rufname.standard == null;
  const ausRufname = (seite: 'von' | 'an') => ohneStandardGefragt && hatVorgabe(seite, vorgabeTyp);
  const rufnameSichtbar = pflichtSichtbar.filter(ausRufname);
  /** Kennungen der Gründe in der Fußzeile; die Felder verweisen per `aria-describedby` darauf. */
  const pflichtGrundId = useId();
  const inhaltGrundId = useId();
  const zeitGrundId = useId();
  /** Kennung des Kurzgrunds neben „Anhang“ (`aria-describedby`, LFH-1078). */
  const anhangGrundId = useId();
  /** Kennung des Grunds neben einem gesperrten „Nur protokollieren“ (LLH-1037). */
  const protokollGrundId = useId();
  /** Grund, warum ein Absenden an einer Zeichengrenze scheiterte (LFH-937, D8); wie oben. */
  const [laengenHinweis, setLaengenHinweis] = useState<string | null>(null);
  /** Ein Text nur aus einem unbekannten `/wort` wurde nicht gesendet (LLH-1754); geht beim Tippen. */
  const [befehlHinweis, setBefehlHinweis] = useState<string | null>(null);
  const { konventionen } = useAnzeigeKonventionen();
  /**
   * Ereigniszeit in der Zukunft (LLH-2276, vorher Sperre aus LLH-1088) oder in einem anderen Jahr
   * (LLH-2710: „30.12. 0600“ am 29.12. liest der Parser als Vorjahr): ungewöhnlich, nicht
   * verboten. Das erste „Erfassen“ fragt nur an, das zweite sendet mit dieser Zeit.
   */
  const ungewoehnlich = useUngewoehnlich<Dayjs | undefined>(
    metadaten.ereigniszeit,
    (zeit) =>
      zukunftGrund(zeit, serverJetzt()) ?? anderesJahrGrund(zeit, konventionen, serverJetzt()),
    (a, b) => (a == null || b == null ? a === b : a.valueOf() === b.valueOf()),
  );
  /**
   * Was das Feld Zeit zu seiner Eingabe sagt (LLH-1917): Grund oder Deutung. Es steht in der
   * Fußzeile, weil es im schmalen Feld die Eingabe verdrängte. „gestern“ am geltenden Wert nennt
   * schon der Nachtrag mit Tag (`nachtragText`).
   */
  const [zeitFeldHinweis, setZeitFeldHinweis] = useState<ZeitHinweis | null>(null);
  /**
   * Grund, den das Feld Zeit für eine beim Verlassen verworfene, unlesbare Eingabe nennt (LLH-1866).
   * Zusätzlich als Ref: das Verwerfen geschieht beim `mousedown` auf „Erfassen“, und `absenden`
   * im `click` desselben Klicks soll es sicher sehen.
   */
  const [zeitDiscarded, setZeitDiscardedState] = useState<string | null>(null);
  const zeitDiscardedRef = useRef<string | null>(null);
  /** Ein Sendeversuch wurde wegen unlesbarer Zeit angehalten; die Fußzeile nennt den Grund. */
  const [isUnlesbarHalted, setIsUnlesbarHalted] = useState(false);
  /**
   * Fassung des Felds Zeit: steigt, wenn `/zeit` eine Zeit übernimmt. Das Feld hängt dann neu ein
   * und vergisst einen Grund aus einer verworfenen Eingabe, auch bei gleichem Wert (Nach-Review 3).
   */
  const [zeitFeldKey, setZeitFeldKey] = useState(0);
  const { zone: anzeigeZone } = useZeitEingabe();
  /**
   * Unlesbare Angabe hinter `/zeit` (LLH-1088): abgeleitet aus dem Text, nicht gespeichert, damit
   * auch ein neu eingehängter Entwurf sie kennt (Nach-Review 1 zu LLH-1866).
   */
  const zeitImInhalt = parseZeitBefehl(inhalt, { zone: anzeigeZone, jetzt: serverJetzt() });
  // Am Textende ohne Leerzeichen tippt womöglich noch jemand: dort meldet sich der Grund erst mit
  // dem angehaltenen Senden (LLH-1754), nicht bei jeder Ziffer.
  const zeitBefehlGrund =
    zeitImInhalt && !zeitImInhalt.ok && (zeitImInhalt.abgeschlossen || isUnlesbarHalted)
      ? zeitImInhalt.grund
      : null;
  function handleZeitDiscard(grund: string | null) {
    zeitDiscardedRef.current = grund;
    setZeitDiscardedState(grund);
    // Ist kein Grund mehr übrig, endet der Halt: ein späterer Grund meldet sich dann wieder nur
    // höflich beim Tippen, nicht als Alarm (Review B3).
    if (grund == null && zeitBefehlGrund == null) setIsUnlesbarHalted(false);
  }
  /** `/zeit` hat eine lesbare Zeit gesetzt: ins Feld damit, ein alter Grund dort ist überholt. */
  function applyZeitFromText(zeitpunkt: Dayjs) {
    setMetadaten((m) => ({ ...m, ereigniszeit: zeitpunkt }));
    handleZeitDiscard(null);
    setZeitFeldKey((n) => n + 1);
  }
  const [menuOffen, setMenuOffen] = useState(false);
  const [menuFilter, setMenuFilter] = useState('');
  const [triggerStart, setTriggerStart] = useState(-1);
  /**
   * Welches Zeichen das Menü geöffnet hat: `/` (Typ am Zeilenanfang, Felder, Bausteine)
   * oder `@` (Funkrufname nach Von/An). Ein Menü, zwei Modi — zwei schwebende Menüs
   * übereinander wären zwei Tastaturziele für dieselben Pfeiltasten.
   */
  const [menuModus, setMenuModus] = useState<'slash' | 'at'>('slash');
  const [typenAnbieten, setTypenAnbieten] = useState(false);
  /**
   * Einklappen schließt das Menü: es hängt an der Leiste, die eingeklappt keine Feldzeile hat.
   * Abgeleitet im Rendern, kein Effekt.
   */
  if (eingeklappt && menuOffen) setMenuOffen(false);

  const [bausteinOffen, setBausteinOffen] = useState<EtbBaustein | null>(null);

  // Funkrufnamen disponierter Fahrzeuge/Einheiten als Vorschläge für von/an.
  // Freitext bleibt Fallback (AC#1).
  const funkrufnamen = useFunkrufnamen(einsatz.id);
  const funktionen = useFunktionsVorschlaege(einsatz.id);
  // Ohne Zugriff auf Lageberichte entfällt der Sprung dorthin (LFH-888, `frontend/AGENTS.md`).
  const sprungSperre = useSprungSperre(einsatz.id);
  const lageberichteGesperrt = sprungSperre('lageberichte');
  // Ohne Freigabe der Meldungen wird nur protokolliert (LLH-1037, design.md D8): Einsatz-Schreibrecht
  // hat, wer hier erfasst; es fehlt allein das Modul. Unbekannt heißt offen, der Server prüft.
  const meldungenModulGesperrt = sprungSperre('meldungen');
  // Der Eingang ist eine Erfassung in den Meldungen: ohne Erfassungsrecht dort lehnte der Server
  // mit 403 ab (LLH-2282, `src/AGENTS.md`, „Querwege prüfen das Zielrecht“).
  const meldungenGesperrt = meldungenModulGesperrt || !darfImEinsatzErfassen(einsatz, 'meldungen');
  // „Von“/„An“ über das Vorschlagsfeld (LLH-1144, Spec `stammdaten-feld`): im Einsatz Funkrufnamen
  // plus Sachgebiete (LFH-545/549), dazu Stammdaten und „Zuletzt verwendet“. Ohne „In Stammdaten
  // übernehmen“: die Leiste hat dafür kein Höhenbudget (LFH-955, design.md D4).
  const vonAnQuellen = useFunkrufnamenQuellen({
    einsatzId: einsatz.id,
    funktionen,
    uebernahme: false,
  });

  // onWerteChange in einer Ref: der Autosave-Effekt feuert NUR auf echte Wertänderungen.
  // In den Deps triggerte jede neue Callback-Referenz des Containers den Effekt erneut
  // (Endlosschleife über entwurfAktualisieren).
  const onWerteChangeRef = useRef(onWerteChange);
  useEffect(() => {
    onWerteChangeRef.current = onWerteChange;
  }, [onWerteChange]);

  const ersterRender = useRef(true);
  useEffect(() => {
    if (ersterRender.current) {
      ersterRender.current = false;
      return; // kein Write beim Mount/initialem Laden
    }
    onWerteChangeRef.current?.({ inhalt, typ, metadaten, nurProtokollieren });
  }, [inhalt, typ, metadaten, nurProtokollieren]);

  // Fokus beim Mount. State-Reset bei Tab-/Modus-Wechsel erfolgt über key-basiertes
  // Remounting im Container (EtbEntwurfsTabs / EtbPage-Berichtigung).
  // Einmal, sobald die Breite bekannt ist: auf dem ersten Render gilt sie als breit
  // (`useViewport`), und der Wechsel in die gestapelte Form montierte das Feld neu — ein früher
  // Fokus ginge verloren, und `startFokus` (unter `md` aus) stünde noch auf dem breiten Wert.
  // Danach fokussiert kein Aufklappen von selbst.
  // Kein Fokusraub (LFH-1089): die Leiste montiert erst nach dem Laden der Entwürfe. Wer bis dahin
  // schon in einem Eingabefeld tippt (Volltextsuche), behält es, sonst landeten die übrigen
  // Zeichen im Entwurf. Ein fokussierter Knopf oder Link (Sprung über die Navigation) zählt nicht.
  // Ziel ist das erste leere Pflichtfeld der Feldzeile, sonst der Inhalt (Spec „Fokus im ersten
  // leeren Pflichtfeld“); dafür wartet der Fokus auch auf den gelesenen Standard (die Vorgabe).
  const breiteBekannt = Object.keys(screens).length > 0;
  const startFokusErledigt = useRef(false);
  useEffect(() => {
    const fachEntschieden = rufname.entschieden ?? rufname.geladen;
    if (!breiteBekannt || !fachEntschieden || startFokusErledigt.current) return;
    startFokusErledigt.current = true;
    if (startFokus && !istEingabefeld(document.activeElement)) fokusStart(true);
    // `fokusStart` liest den Stand dieses Renders; er ist hier gewollt nur einmal gefragt.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [breiteBekannt, startFokus, rufname.geladen, rufname.entschieden]);

  /** Nach einem Erfolg ohne Remount (Berichtigung, Einzelaufrufer): Fokus nach derselben Regel. */
  const [fokusNachErfassen, setFokusNachErfassen] = useState(0);
  useEffect(() => {
    if (fokusNachErfassen > 0) fokusStart();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [fokusNachErfassen]);

  /**
   * Klick daneben schließt das Menü. Ausnahme ist das **Menü selbst**, weil seine Einträge über
   * `onMouseDown` wählen und `pointerdown` davor läuft — sonst wäre die Mausauswahl tot.
   */
  useEffect(() => {
    if (!menuOffen) return;
    function beiZeigerAb(ereignis: PointerEvent) {
      const ziel = ereignis.target;
      const el = ziel instanceof Element ? ziel : ((ziel as Node | null)?.parentElement ?? null);
      if (el?.closest('[data-slash-menu]')) return;
      setMenuOffen(false);
    }
    document.addEventListener('pointerdown', beiZeigerAb);
    return () => document.removeEventListener('pointerdown', beiZeigerAb);
  }, [menuOffen]);

  const gesetzteFelder = METADATEN_FELDER.map((d) => d.feld).filter((f) => wirksam[f] != null);
  // Die Abfrage steht nur, wenn das Fach gelesen ist — eine Zeile, die nach der Antwort wieder
  // verschwände, wäre ein Sprung unter dem Cursor. In der Berichtigung gilt der vorhandene
  // Standard, gefragt wird dort nicht.
  const rufnameAbfrageOffen =
    !berichtigungZu && rufname.geladen && (rufname.standard == null || rufnameAendern);

  // Der Schalter erscheint nur ausserhalb der Berichtigung und nur, wenn ein Aufrufer den
  // Zustand führt. Ohne sichtbaren Schalter wird auch nichts übernommen — eine unsichtbar
  // wirkende Übernahme wäre für den Erfasser nicht erklärbar.
  const zeigeSchalter = !berichtigungZu && onWerteBehaltenChange != null;
  const uebernahmeAktiv = zeigeSchalter && werteBehalten;
  /** Typ Meldung oder Lage, nicht in der Berichtigung: nur dann gibt es den Weg in den Eingang. */
  const eingangMoeglich = !berichtigungZu && isEingangMoeglich(typ, einsatz);
  /** Geht dieser Eintrag in den Meldungseingang? Der Client sendet es immer ausdrücklich. */
  const inMeldungseingang =
    eingangMoeglich &&
    !meldungenGesperrt &&
    auchInMeldungseingang(nurProtokollieren, wirksam, rufname.standard);

  function fokusInsFeld() {
    requestAnimationFrame(() => textRef.current?.focus());
  }

  /** Cursor in den Inhalt, den Abschnitt markiert: dort steht ein Fehler (LLH-1866). */
  function selectInText(range: TextRange) {
    requestAnimationFrame(() => {
      const feld = textRef.current?.resizableTextArea?.textArea;
      feld?.focus();
      feld?.setSelectionRange(range.start, range.end);
    });
  }

  /** Fokus in ein Feld der Feldzeile (`/`-Menü, Pflicht- und Zeitgrund). */
  function fokusFeld(feld: MetaFeld, nurOhneFremdenFokus = false) {
    if (feld === 'veranlassung') setVeranlassungOffen(true);
    requestAnimationFrame(() => {
      // Startfokus (LFH-1089): wer im selben Bild in ein anderes Feld gewechselt ist, behält es.
      if (nurOhneFremdenFokus && istEingabefeld(document.activeElement)) return;
      const ziel =
        feld === 'ereigniszeit'
          ? zeitRef.current
          : feld === 'von'
            ? vonRef.current
            : feld === 'an'
              ? anRef.current
              : feld === 'meldeweg'
                ? meldewegRef.current
                : veranlassungRef.current;
      ziel?.focus();
    });
  }

  /**
   * Erstes leeres Pflichtfeld, sonst der Inhalt (Spec „Fokus im ersten leeren Pflichtfeld“). Füllt
   * eine fehlende Seite der Rufname aus der offenen Abfrage, geht der Fokus zuerst dorthin
   * (LLH-1764): sie gilt einmal für alle Einträge.
   */
  function fokusStart(nurOhneFremdenFokus = false) {
    const fehlen = berichtigungZu ? [] : fehlendeSeiten(wirksam);
    if (fehlen.length > 0) fokusPflicht(fehlen, nurOhneFremdenFokus);
    else textRef.current?.focus();
  }

  /** Fokus auf den Weg, der die fehlenden Seiten füllt: die Abfrage, sonst das erste Feld. */
  function fokusPflicht(fehlen: readonly ('von' | 'an')[], nurOhneFremdenFokus = false) {
    if (!fehlen.some(ausRufname)) {
      fokusFeld(fehlen[0], nurOhneFremdenFokus);
      return;
    }
    requestAnimationFrame(() => {
      if (nurOhneFremdenFokus && istEingabefeld(document.activeElement)) return;
      // Eingeklappt (Handschirm) steht die Abfrage nicht: dann das Feld selbst.
      const ziel = rufnameRef.current ?? (fehlen[0] === 'von' ? vonRef : anRef).current;
      ziel?.focus();
    });
  }

  /** Nach dem Übernehmen des Rufnamens: Fokus, sobald der Standard gilt (nächstes leeres Feld). */
  const fokusNachRufname = useRef(false);
  useEffect(() => {
    if (!fokusNachRufname.current || rufname.standard == null) return;
    fokusNachRufname.current = false;
    fokusStart();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [rufname.standard]);

  function aktualisiereTrigger(text: string, caret: number) {
    // `@` gibt es im Berichtigungsmodus nicht: dort bleiben Von/An über `/von`, `/an`
    // erreichbar, aber die Zeile soll nichts still umschreiben, was das Original trug.
    const t = findTrigger(text, caret, { isNurSlash: berichtigungZu != null });
    setMenuModus(t.modus);
    setTypenAnbieten(t.isAmZeilenanfang && !berichtigungZu);
    setMenuOffen(t.aktiv);
    setMenuFilter(t.filter);
    setTriggerStart(t.start);
  }

  function onInhaltChange(neu: string) {
    setBefehlHinweis(null);
    if (neu.trim() !== '') setInhaltFehlt(false);
    // `/anordnung ` am Anfang, ausgetippt statt gewählt, setzt den Typ ohne Menü.
    const befehl = berichtigungZu ? null : parseTypBefehl(neu, erlaubteTypen);
    let text = neu;
    if (befehl) {
      setTyp(befehl.typ);
      text = befehl.rest;
    }
    // Danach `/zeit 1420 ` (LLH-1088): setzt die Ereigniszeit, der Rest bleibt Inhalt. Unlesbar
    // bleibt der Text stehen, und die Hinweiszeile nennt den Grund. Ausgelöst wird nur, wenn das
    // Leerzeichen hinter der Angabe eben getippt (Cursor genau dort) oder alles eingefügt wurde:
    // wer in „/zeit 2590 Pumpe“ eine Ziffer löscht, meint nicht 02:59.
    const caretRoh = textRef.current?.resizableTextArea?.textArea?.selectionStart ?? neu.length;
    const caretImRest = caretRoh - (neu.length - text.length);
    const zeit = parseZeitBefehl(text, { zone: anzeigeZone, jetzt: serverJetzt() });
    // Beim Tippen nur ein abgeschlossener Befehl (Leerzeichen hinter der Angabe); ein offener am
    // Textende geht erst mit Enter bzw. „Erfassen“ ins Feld (LLH-1754).
    const ausloesen =
      zeit != null &&
      zeit.abgeschlossen &&
      (befehl != null ||
        caretImRest === zeit.ende ||
        parseZeitBefehl(inhalt, { zone: anzeigeZone, jetzt: serverJetzt() }) == null);
    if (zeit?.ok && ausloesen) {
      applyZeitFromText(zeit.zeitpunkt);
      text = zeit.rest;
    }
    // Bleibt kein Grund, endet ein Halt (Review B3); der Grund selbst folgt dem Text.
    if (!(zeit && !zeit.ok) && zeitDiscardedRef.current == null) setIsUnlesbarHalted(false);
    if (befehl || (zeit?.ok && ausloesen)) {
      setInhalt(text);
      aktualisiereTrigger(text, text.length);
      return;
    }
    setInhalt(neu);
    // Caret-Position aus dem nativen textarea über die antd-Ref, sonst Textende.
    const caret = textRef.current?.resizableTextArea?.textArea?.selectionStart ?? neu.length;
    aktualisiereTrigger(neu, caret);
  }

  /**
   * Entfernt NUR den „/…"-Text, der das Menü ausgelöst hat, und schließt bewusst nicht mit —
   * das tut `waehleEintrag`.
   */
  function entferneTriggerText() {
    if (triggerStart < 0) return;
    const ta = textRef.current?.resizableTextArea?.textArea;
    const caret = ta?.selectionStart ?? inhalt.length;
    setInhalt(inhalt.slice(0, triggerStart) + inhalt.slice(caret));
  }

  /*
   * Während des Sendens nimmt die Erfassung keine Änderung an: der Eintrag ist beim Absenden
   * gebildet, spätere Änderungen gingen nicht mit und fielen nach dem Erfolg still weg. Die
   * frühen Ausstiege halten die Wege, die an keinem Knopf hängen (Menü, Modal, Tastatur).
   */
  function waehleEintrag(e: SlashEintrag) {
    if (sendet) return;
    entferneTriggerText();
    // Auf JEDEM Weg hinaus, unabhängig davon, wie das Menü aufging.
    setMenuOffen(false);
    if (e.art === 'typ') {
      setTyp(e.key as EtbTyp);
      fokusInsFeld();
    } else if (e.art === 'einheit') {
      const { feld, wert } = einheitAusSchluessel(e.key);
      setMetadaten((m) => ({ ...m, [feld]: wert }));
      fokusInsFeld();
    } else if (e.art === 'feld') {
      fokusFeld(e.key as MetaFeld);
    } else {
      const b = bausteine.find((x) => String(x.id) === e.key) ?? null;
      setBausteinOffen(b);
    }
  }

  /**
   * Ein Feld der Feldzeile hat einen Wert übernommen; er gilt sofort (Spec „Feste Felder der
   * Erfassung“). Während des Sendens nimmt die Erfassung nichts an (LFH-748). Ein übernommenes
   * Von/An merkt sich das Gerät für „Zuletzt verwendet“ (LLH-1144, D5).
   */
  function setzeFeld<F extends keyof MetadatenWerte>(feld: F, wert: MetadatenWerte[F]) {
    if (sendet) return;
    if ((feld === 'von' || feld === 'an') && typeof wert === 'string') {
      merkeZuletzt(KONTEXT_FUNKRUFNAME, wert);
      setPflicht((p) => p.filter((x) => x !== feld));
    }
    setMetadaten((m) => ({ ...m, [feld]: wert }));
  }

  function bausteinEinsetzen(felder: BausteinFelder) {
    if (sendet) return;
    setInhalt(felder.inhalt);
    if (zeitDiscardedRef.current == null) setIsUnlesbarHalted(false);
    setMetadaten((m) => ({
      ...m,
      ...(felder.meldeweg ? { meldeweg: felder.meldeweg } : {}),
      ...(felder.veranlassung ? { veranlassung: felder.veranlassung } : {}),
    }));
    if (felder.typ && erlaubteTypen.includes(felder.typ)) setTyp(felder.typ);
    setBausteinOffen(null);
    fokusInsFeld();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (menuOffen && menuRef.current?.handleKey(e.key)) {
      e.preventDefault();
      return;
    }
    const leer = inhalt.trim() === '';
    // Blankes Enter im leeren Feld tut nichts (LLH-1756): die Leerzeile, die der Browser sonst
    // einfügt, schaltete den Inhalt auf mehrzeilig, und Enter sendete danach nie mehr.
    if (
      !istBeruehrung &&
      leer &&
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      e.preventDefault();
      return;
    }
    // Grober Zeiger: nur Strg/⌘+Enter sendet, Return bricht um (LFH-955, design.md D1).
    const einzeilerSendet = !istBeruehrung && !leer && !mehrzeilig;
    const istSendeTaste =
      e.key === 'Enter' &&
      !e.repeat &&
      !e.shiftKey &&
      !e.altKey &&
      (e.ctrlKey || e.metaKey || einzeilerSendet);
    if (istSendeTaste) {
      e.preventDefault();
      void absenden();
    }
  }

  /** Dateiwahl: Was nicht geht, wird mit Grund abgewiesen (`addAnhaenge`). */
  function dateienGewaehlt(gewaehlt: File[]): boolean {
    if (!isOffen.current) return false;
    const { dateien: neu, gruende } = addAnhaenge(dateien, gewaehlt);
    setAnhangHinweis(gruende.length > 0 ? gruende.join(' · ') : null);
    setzeDateien(neu);
    return true;
  }
  const chooseDateien = () =>
    openDateiwahl((gewaehlt) => {
      if (!(onDateienGewaehlt ?? dateienGewaehlt)(gewaehlt))
        message.error(describeNichtAngehaengt(gewaehlt));
    });

  /**
   * Lädt die gewählten Dateien nacheinander hoch (eine je Anfrage) und liefert ihre IDs in
   * Wahlreihenfolge — oder `null`, wenn eine scheitert; dann steht der Grund am Hinweis und
   * es wird NICHT erfasst.
   */
  async function ladeAnhaengeHoch(): Promise<number[] | null> {
    try {
      return await uploadAnhaenge(einsatz.id, dateien, setFortschritt, onHochgeladen);
    } catch (e) {
      if (!(e instanceof AnhangFehler)) throw e;
      setAnhangHinweis(uploadFehlerHinweis(e.datei, e.cause));
      return null;
    }
  }

  async function absenden() {
    if (sendet || sendeRiegel.gesperrt()) return;
    // Alles VOR Upload und Warteschlange, in der Folge von `checkEintrag`. Text, Felder und Anhänge
    // bleiben stehen; der Grund steht am Feld bzw. in der Fußzeile, der Fokus geht dorthin.
    const halt = checkEintrag({
      inhalt,
      typen: berichtigungZu ? [] : erlaubteTypen,
      wirksam,
      zeitBefehl: zeitImInhalt,
      zeitGrund: zeitDiscardedRef.current,
    });
    setInhaltFehlt(halt?.art === 'leer');
    if (halt?.art === 'leer') {
      fokusInsFeld();
      return;
    }
    // Ein lesbares `/zeit`, das beim Tippen nicht übernommen wurde (berichtigt mitten in der
    // Angabe, dort löst LLH-1088 bewusst nicht aus): dieser Klick übernimmt die Zeit sichtbar ins
    // Feld und sendet noch nicht. Erst der nächste sendet, mit Nachtrag am Knopf (Review B1,
    // Nach-Review 2 und 4 zu LLH-1866; Spec „Abweichende Ereigniszeit bleibt sichtbar“).
    if (halt?.art === 'zeit') {
      applyZeitFromText(halt.zeitpunkt);
      setInhalt(halt.rest);
      fokusInsFeld();
      return;
    }
    // Der Befehl wirkt wie die Wahl im `/`-Menü, ein unbekannter bleibt stehen (LLH-1754).
    if (halt?.art === 'befehl') {
      const { befehl } = halt;
      if (befehl.art === 'unbekannt') {
        setBefehlHinweis(`„${befehl.befehl}“ ist kein Befehl`);
        fokusInsFeld();
        return;
      }
      setInhalt('');
      if (befehl.art === 'typ') {
        setTyp(befehl.typ);
        fokusInsFeld();
      } else {
        fokusFeld(befehl.feld);
      }
      return;
    }
    // Von/An-Pflicht (LFH-894, D7; Spec „Pflicht im Client“).
    setPflicht(halt?.art === 'pflicht' ? halt.seiten : []);
    if (halt?.art === 'pflicht') {
      fokusPflicht(halt.seiten);
      return;
    }
    // Zeichengrenzen des Servers (LFH-937, design.md D8). Das Feld kürzt nie (Zähler „zu lang“), und
    // ein Baustein oder Slash-Befehl setzt Text von außen; ein zu langer Eintrag läge sonst bis zum
    // Abgleich in der Offline-Queue und käme abgelehnt zurück.
    setLaengenHinweis(halt?.art === 'zuLang' ? halt.grund : null);
    if (halt?.art === 'zuLang') return;
    // Unlesbare Zeit (LLH-1866, Spec „Unlesbare Zeit hält das Senden an“): Der Cursor geht dorthin, wo
    // der Fehler steht, auf die Angabe im Text bzw. ins Feld Zeit.
    setIsUnlesbarHalted(halt?.art === 'zeitUnlesbar');
    if (halt?.art === 'zeitUnlesbar') {
      if (halt.angabe) selectInText(halt.angabe);
      else fokusFeld('ereigniszeit');
      return;
    }
    // Eine Datei fehlt seit dem Neuladen: Ohne sie ginge ein anderer Eintrag hinaus als der begonnene.
    setIsDateiHalted(fehlen.length > 0);
    if (fehlen.length > 0) return;
    // Ereigniszeit in der Zukunft (LLH-2276) oder in einem anderen Jahr (LLH-2710): ungewöhnlich,
    // nicht verboten. Ebenso VOR Upload und Warteschlange, nach der Serveruhr. Der erste Druck
    // sendet nicht, der Fokus geht ins Feld Zeit, der Knopf heißt dann „Trotzdem erfassen …“; der
    // zweite sendet mit dieser Zeit.
    if (!ungewoehnlich.vorAbsenden(wirksam.ereigniszeit)) {
      fokusFeld('ereigniszeit');
      return;
    }
    // Ein zweiter Eintrag aus demselben Entwurf entsteht nicht mit dem zweiten Klick eines Doppelklicks.
    if (isSchonImEtb && schonRiegel.gesperrt()) return;
    // Nur der UPLOAD braucht Netz. Mit Dateien in der Liste wird ohne Verbindung abgewiesen, ohne
    // etwas zu leeren — ein Eintrag ohne die gewählten Dateien wäre eine stille Auslassung.
    // Über der Höchstzahl gar nicht erst hochladen: das Erfassen scheiterte mit 400, und die
    // Dateien lägen bis zum Aufräumlauf verwaist oben.
    if (dateien.length > ETB_ANHAENGE_MAX) {
      setAnhangHinweis(`Zu viele Anhänge: ${dateien.length}/${ETB_ANHAENGE_MAX}`);
      return;
    }
    if (dateien.length > 0 && !online) {
      setAnhangHinweis(ANHANG_OFFLINE_SENDEN);
      return;
    }
    // Die Zeit gilt ab dem Absenden, nicht ab dem Ende des Uploads — sonst verschöbe ein langer
    // Upload Ereigniszeit und `erfasst_lokal_at`. Sie gilt nach der Serveruhr, soweit der Versatz
    // bekannt ist: eine vorgehende Geräteuhr datierte den Eintrag sonst zu spät (LFH-895,
    // `openspec/changes/archive/2026-10-04-lfh-895-ereigniszeit-serveruhr/design.md`, D1/D2).
    const jetztIso = serverJetzt().toISOString();
    sendeRiegel.angefragt();
    aendereVersand({ sendet: true, hinweis: null, ablehnung: null });
    try {
      const anhangIds = await ladeAnhaengeHoch();
      setFortschritt(null);
      if (anhangIds == null) return;
      const eintrag: NeuerEintrag = {
        ...baueEintrag({
          inhalt,
          typ,
          metadaten: wirksam,
          berichtigungZuId: berichtigungZu ? berichtigungZu.id : undefined,
          jetztIso,
        }),
        client_id: clientId ?? eigeneClientId.current,
        ...(anhangIds.length > 0 ? { anhang_ids: anhangIds } : {}),
        in_meldungseingang: inMeldungseingang,
      };
      try {
        await erfassen(eintrag);
      } catch (e) {
        releaseAnhaenge(dateien, e);
        // 409: die client_id steht schon für einen anderen Eintrag (zweiter Browser-Tab), oder der
        // Einsatz ist abgeschlossen. Der nächste Versuch nimmt einen neuen Schlüssel; mit
        // Aufrufer-id gibt `EtbEntwurfsTabs` dem Entwurf eine neue.
        if (e instanceof ApiError && e.status === 409) eigeneClientId.current = neueClientId();
        // Jede Ablehnung: der Wortlaut bleibt, der Grund steht AN der Erfassung, kein Toast
        // (LFH-1077). Netzfehler kommen hier nicht an, die nimmt die Offline-Queue.
        // Dass aus dem Entwurf schon ein Eintrag im ETB steht, trägt er selbst.
        if (isKennungKonflikt(e)) setKonfliktZuId(berichtigungZu?.id ?? 0);
        else aendereVersand({ ablehnung: fehlerText(e, 'Senden fehlgeschlagen') });
        throw e;
      }
      eigeneClientId.current = neueClientId();
      setKonfliktZuId(null);
      setInhalt('');
      // Die Dateiliste geht immer — auch mit „Werte behalten": eine Datei gehört zu genau
      // einem Eintrag (`nurUebernahme` kennt keine Dateien).
      setzeDateien([]);
      // Wertübernahme: Von/An/Meldeweg bleiben stehen, alles andere fällt weg. Im
      // Berichtigungsmodus bleibt es beim vollständigen Leeren (dort gibt es auch keinen
      // Schalter). Greift für Aufrufer OHNE Remount; `EtbEntwurfsTabs` remountet und setzt
      // dieselben Felder über `initialWerte` wieder ein.
      setMetadaten((m) => (uebernahmeAktiv ? nurUebernahme(m) : {}));
      ungewoehnlich.zuruecksetzen();
      // Der Typ bleibt mit „Werte behalten“ stehen (LLH-1112), sonst beginnt es als Meldung.
      if (!uebernahmeAktiv) setTyp('meldung');
      // „Auch in den Meldungseingang“ springt immer auf die Vorgabe zurück, auch mit „Werte
      // behalten“ (LLH-1027 D2): ein vergessener Schalter ließe sonst eine Serie am
      // Meldungseingang vorbeilaufen.
      setNurProtokollieren(undefined);
      setVeranlassungOffen(false);
      setMenuOffen(false);
      if (berichtigungZu) {
        // Jetzt erst steht an dieser Stelle der nächste Entwurf.
        sendeRiegel.angefragt();
        onBerichtigungAbbrechen();
      }
      setFokusNachErfassen((n) => n + 1);
    } catch {
      // Abgelehnt: der Grund steht schon an der Erfassung (`ablehnung`), der Wortlaut bleibt im
      // Feld (Erfassungs-Norm, `onErfassen` muss ablehnen). Weiterwerfen hieße hier nur eine
      // unbehandelte Zurückweisung aus `void absenden()`.
    } finally {
      aendereVersand({ sendet: false, fortschritt: null });
    }
  }

  /*
   * TYP UND KANTE (LLH-1112, Change `kwc2yszv-etb-neuentwurf`): ab `md` wählt die Segmentleiste der
   * Feldzeile den Typ, unter `md` der Knopf vor dem Inhalt (er steht auch eingeklappt). Die Zeile
   * des Inhalts trägt die Kante des Typs. Im Berichtigungsmodus ist der Typ fest; das Wort steht
   * dann vor dem Inhalt.
   */
  const anzeigeTyp: EtbTyp = berichtigungZu ? 'berichtigung' : typ;
  const typFarbe = etbTypFarbe(anzeigeTyp, token);
  const typWaehlen = (t: EtbTyp) => {
    if (sendet) return;
    setTyp(t);
  };
  const praefix = berichtigungZu ? (
    <span style={{ ...schriftStil('text'), color: typFarbe.wort }}>
      {etbTyp.berichtigung.label}
    </span>
  ) : istSchmal ? (
    <TypKnopf typ={typ} gesperrt={sendet} onTyp={typWaehlen} typen={erlaubteTypen} />
  ) : undefined;

  /*
   * NACHTRAG (Spec „Abweichende Ereigniszeit bleibt sichtbar“): eine Ereigniszeit ab einer Minute
   * vor „jetzt“ steht in der Achtungsrolle, die Fußzeile nennt den Abstand, der Knopf die Zeit.
   * `useMinutenTakt` hält beides mit der Uhr aktuell.
   */
  useMinutenTakt();
  const jetzt = serverJetzt();
  // Eine Zeit in der Zukunft zeigt ihren Abstand schon vor dem Senden (Review E6, LLH-2276).
  const zukunftJetzt = zukunftsVerstoss(metadaten, jetzt);
  // Ebenso ein anderes Jahr (LLH-2710); das Feld zeigt es nur als „dez25“ in der DTG.
  const anderesJahrJetzt = zukunftJetzt
    ? null
    : anderesJahrGrund(metadaten.ereigniszeit, konventionen, jetzt);
  // Der Halt zeigt den Grund, solange er besteht; ist er behoben, verschwindet auch die Meldung.
  // Der Ort steht dabei: ein Fehler im Text wird dort berichtigt, nicht im Feld.
  const unlesbarGrund = !isUnlesbarHalted
    ? null
    : zeitBefehlGrund != null
      ? `/zeit im Text: ${zeitBefehlGrund}`
      : zeitDiscarded != null
        ? `Zeit nicht übernommen: ${zeitDiscarded}`
        : null;
  const nachtragMin = zukunftJetzt ? null : nachtragMinuten(metadaten.ereigniszeit, jetzt);
  // Der Hinweis des Felds Zeit geht dem der Zukunft vor: er gilt dem, was gerade im Feld steht.
  const zeitHinweisFuss = zeitFeldHinweis?.art === 'tag' ? null : zeitFeldHinweis;
  // Heute nur die Uhrzeit, gestern/morgen mit dem Wort, sonst Tag, Monat und Jahr (LLH-2710): Was
  // der Knopf einträgt, muss dort unverwechselbar stehen; „280600“ läse jeder als diesen Monat.
  const zeitAmKnopf =
    nachtragMin != null || zukunftJetzt != null
      ? zeitMitTagwort(metadaten.ereigniszeit, konventionen, jetzt)
      : null;
  // Nach der ersten Anfrage einer ungewöhnlichen Zeit „Trotzdem …“ (LLH-2276, LLH-2710).
  const knopfWort = ungewoehnlich.bereit || isSchonImEtb ? trotzdemWort : erfassenWort;
  const knopfText = zeitAmKnopf && !berichtigungZu ? `${knopfWort} als ${zeitAmKnopf}` : knopfWort;
  /** Warum er nicht im ETB steht: abgelehnt, oder aus dem Entwurf steht dort schon ein anderer. */
  const grund =
    ablehnung ?? (isSchonImEtb ? describeSchonImEtb('Nicht erfasst', trotzdemWort) : null);
  // Schmal wüchse die Leiste mit Grund und fehlender Datei über das halbe Fenster (LFH-373): Erst der
  // Grund, der sie nennt; die Knöpfe zu ihr bringt der Halt beim nächsten Druck.
  const isEinHinweis = istSchmal && !!grund && fehlen.length > 0;

  // „Vorschau“ nur, wenn der Inhalt Formatierung trägt (Spec „Entwurfsreiter und Vorschau nur bei
  // Bedarf“); ohne Formatierung schließt sie von selbst.
  const formatiert = hatFormatierung(inhalt);
  const vorschauOffen = vorschauGewaehlt && formatiert;

  // „Werte behalten“ (Fußzeile, links). Gesperrt beim Senden: der laufende Versand hat die
  // Übernahme schon gelesen. Ohne Kästchen-Boden unter `md` (`antdKaestchen`, LFH-907): im
  // Handschuh-Betrieb höbe er die einzeilige Fußzeile auf dem Handschirm über das Höhenbudget.
  const schalter = zeigeSchalter ? (
    <Checkbox
      checked={werteBehalten}
      disabled={sendet}
      onChange={(e) => onWerteBehaltenChange?.(e.target.checked)}
      style={istSchmal ? { minHeight: 0, flexShrink: 0 } : { flexShrink: 0 }}
    >
      <Textstufe stufe="textKlein" ton="gedaempft">
        Werte behalten
      </Textstufe>
    </Checkbox>
  ) : null;

  // „Auch in den Meldungseingang“ (LLH-1037; Change `kwc2yszv-etb-neuentwurf`, D4): nur bei Meldung
  // und Lage, Vorgabe an außer bei einem eigenen Vermerk. Ohne Freigabe der Meldungen aus und
  // gesperrt, der Grund steht daneben (Wort statt Satz, LFH-1078).
  const protokollSchalter = eingangMoeglich ? (
    <span
      data-lfh="etb-einstellungen"
      style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXS, flexShrink: 0 }}
    >
      <Checkbox
        checked={inMeldungseingang}
        disabled={sendet || meldungenGesperrt}
        aria-describedby={meldungenGesperrt ? protokollGrundId : undefined}
        onChange={(e) => setNurProtokollieren(!e.target.checked)}
        style={istSchmal ? { minHeight: 0 } : undefined}
      >
        <Textstufe stufe="textKlein" ton="gedaempft">
          Auch in den Meldungseingang
        </Textstufe>
      </Checkbox>
      {meldungenGesperrt && (
        <span
          id={protokollGrundId}
          data-lfh="etb-protokoll-grund"
          style={{ color: rollen.text2, whiteSpace: 'nowrap' }}
        >
          {meldungenModulGesperrt ? MODUL_MELDUNGEN_GESPERRT : KEINE_BERECHTIGUNG}
        </span>
      )}
    </span>
  ) : null;

  /** Ein Grund in der Fußzeile: Zeichen und Wort neben der Farbe (WCAG 1.4.1). */
  const grundStil = (farbe: string): CSSProperties => ({
    color: farbe,
    display: 'inline-flex',
    alignItems: 'center',
    gap: token.marginXXS,
    whiteSpace: 'nowrap',
    flexShrink: 0,
  });
  const gruende = (
    <>
      {inhaltFehltSichtbar && (
        <span
          id={inhaltGrundId}
          role="alert"
          data-lfh="etb-inhalt-hinweis"
          style={grundStil(rollen.alarmText)}
        >
          <IconWarndreieck />
          <span>Inhalt fehlt</span>
        </span>
      )}
      {rufnameSichtbar.length > 0 && (
        <span
          id={`${pflichtGrundId}-rufname`}
          role="alert"
          data-lfh="etb-pflicht-hinweis"
          style={grundStil(rollen.alarmText)}
        >
          <IconWarndreieck />
          <span>{rufnameFehltText(rufnameSichtbar)}</span>
        </span>
      )}
      {pflichtSichtbar
        .filter((seite) => !ausRufname(seite))
        .map((seite) => (
          <span
            key={seite}
            id={`${pflichtGrundId}-${seite}`}
            role="alert"
            data-lfh="etb-pflicht-hinweis"
            style={grundStil(rollen.alarmText)}
          >
            <IconWarndreieck />
            <span>{FEHLT[seite]}</span>
          </span>
        ))}
      {/* EIN Grund zur Zeit, und zwar der, an dem der Halt hängt: `absenden` prüft die unlesbare
          Zeit vor der Zukunft (Review 3, B1). Alle tragen dieselbe `id`, also nur einer im Bild; je
          ein `key`, damit ein neuer Grund neu einhängt und ein Vorleser den Alarm ansagt. */}
      {unlesbarGrund ? (
        <span
          key="unlesbar"
          id={zeitGrundId}
          role="alert"
          data-lfh="etb-zeit-grund"
          style={grundStil(rollen.alarmText)}
        >
          <IconWarndreieck />
          <span>{unlesbarGrund}</span>
        </span>
      ) : zeitHinweisFuss ? (
        // Höflich wie `/zeit` unten: der Hinweis folgt dem Tippen. Ein Grund rot, die Deutung grau;
        // liegt sie in der Zukunft, in Achtung wie der Hinweis danach (LLH-2426).
        <span
          key={`feld-${zeitHinweisFuss.art}`}
          id={zeitGrundId}
          role="status"
          data-lfh="etb-zeit-hinweis"
          data-ungewoehnlich={zeitHinweisFuss.ungewoehnlich ? '' : undefined}
          style={grundStil(
            zeitHinweisFuss.art === 'grund'
              ? rollen.alarmText
              : zeitHinweisFuss.ungewoehnlich
                ? rollen.achtungText
                : rollen.gedaempft,
          )}
        >
          {zeitHinweisFuss.art === 'grund' && <IconWarndreieck />}
          <span>
            {zeitHinweisFuss.art === 'grund'
              ? `Zeit: ${zeitHinweisFuss.text}`
              : `Zeit ${zeitHinweisFuss.text}`}
          </span>
        </span>
      ) : zukunftJetzt ? (
        // Ungewöhnlich, kein Fehler (LLH-2276): Achtung statt Rot, höflich statt `alert`.
        <span
          key="zukunft"
          id={zeitGrundId}
          role="status"
          data-lfh="etb-zeit-hinweis"
          data-ungewoehnlich=""
          style={grundStil(rollen.achtungText)}
        >
          <IconWarndreieck />
          <span>Zeit {zukunftJetzt}</span>
        </span>
      ) : anderesJahrJetzt ? (
        // Wie die Zukunft: ungewöhnlich, kein Fehler (LLH-2710).
        <span
          key="jahr"
          id={zeitGrundId}
          role="status"
          data-lfh="etb-zeit-hinweis"
          data-ungewoehnlich=""
          style={grundStil(rollen.achtungText)}
        >
          <IconWarndreieck />
          <span>Zeit {anderesJahrJetzt}</span>
        </span>
      ) : zeitBefehlGrund ? (
        // Höflich, nicht `alert`: der Grund erscheint beim Tippen, nicht beim Absenden, und
        // unterbräche sonst die Eingabe am Vorleser.
        <span
          key="befehl"
          id={zeitGrundId}
          role="status"
          data-lfh="etb-zeit-hinweis"
          style={grundStil(rollen.alarmText)}
        >
          <IconWarndreieck />
          <span>/zeit: {zeitBefehlGrund}</span>
        </span>
      ) : null}
      {nachtragMin != null && (
        <span data-lfh="etb-nachtrag-hinweis" style={grundStil(rollen.achtungText)}>
          {nachtragHinweis(nachtragMin)}
        </span>
      )}
      {befehlHinweis && (
        <span role="alert" data-lfh="etb-befehl-hinweis" style={grundStil(rollen.alarmText)}>
          <IconWarndreieck />
          <span>{befehlHinweis}</span>
        </span>
      )}
      {laengenHinweis && (
        <span role="alert" data-lfh="etb-laengen-hinweis" style={grundStil(rollen.alarmText)}>
          <IconWarndreieck />
          <span>{laengenHinweis}</span>
        </span>
      )}
      <Zeichenzaehler wert={inhalt} max={ETB_INHALT_MAX} />
    </>
  );

  const einheitenTreffer =
    menuModus === 'at' ? filterAtEintraege(menuFilter, funkrufnamen, typ) : null;

  // „+ Anhang“: ein antd-Knopf und eine eigene Dateiwahl (`dateiwahl.ts`) statt antds `Upload` — der
  // wickelte den Knopf in ein zweites `role="button"` mit eigenem Tabstopp.
  const anGrenze = dateien.length >= ETB_ANHAENGE_MAX;
  // Zweiter Kanal neben dem Grau (WCAG 1.4.1), in wenigen Wörtern statt eines Satzes (LFH-1078):
  // ohne Netz „offline“, sonst der Zähler „3/10“, sobald Dateien gewählt sind — an der Grenze ist
  // er der Grund der Sperre.
  const anhangGrund = !online
    ? 'offline'
    : dateien.length > 0
      ? `${dateien.length}/${ETB_ANHAENGE_MAX}`
      : null;
  const textKnopf = (props: React.ComponentProps<typeof Button>) => (
    <Button type="link" {...props} style={{ paddingInline: 0, flexShrink: 0, ...props.style }} />
  );
  // Am Spiegel gehen keine Anhänge (LLH-1492, design.md D9: der Server lehnt sie mit 400 ab).
  const anhangTeil = istSpiegel(einsatz) ? null : (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXXS, flexShrink: 0 }}
    >
      {textKnopf({
        disabled: !online || sendet || anGrenze,
        'aria-describedby': anhangGrund != null ? anhangGrundId : undefined,
        icon: (
          <span aria-hidden="true" style={{ display: 'inline-flex' }}>
            <IconBueroklammer />
          </span>
        ),
        onClick: chooseDateien,
        children: 'Anhang',
      })}
      {/* In `text2`, nicht `Typography` „secondary": der hält am Tag den 7 : 1-Boden auf dem Grund
         der Erfassung nicht (e2e `etb-anhang-pruefliste`). */}
      {anhangGrund != null && (
        <span
          id={anhangGrundId}
          data-lfh="etb-anhang-grund"
          style={{
            ...(online ? monoStil('monoKlein') : {}),
            color: rollen.text2,
            whiteSpace: 'nowrap',
          }}
        >
          {anhangGrund}
        </span>
      )}
    </span>
  );

  // Mehrzeilig sendet blankes Enter nicht mehr; Kappe und Kürzel sagen das (LLH-1756).
  const enterSendet = !istBeruehrung && !mehrzeilig;
  const erfassenKnopf = (
    // Die Sendetaste als Kappe statt als Satz (LFH-1078), nur mit feinem Zeiger: mit grobem sendet
    // Return nicht (LFH-955, D1). Erst ab `lg`: darunter kostete die Kappe dem Textfeld seinen
    // Anteil an der Zeile. Die Kappe ist `aria-hidden`; die Zeit eines Nachtrags steht im Wort und
    // damit im zugänglichen Namen. Die Kürzel nennt `aria-keyshortcuts` auf jeder Breite.
    <Button
      type="primary"
      loading={sendet}
      aria-keyshortcuts={enterSendet ? KUERZEL_FEIN : KUERZEL_GROB}
      onClick={() => void absenden()}
      style={{ flexShrink: 0 }}
    >
      {fortschritt ? `Lädt hoch (${fortschritt.n}/${fortschritt.von}) …` : knopfText}
      {!istBeruehrung && !fortschritt && abBreite('lg') && (
        <Tastenkuerzel aria-hidden style={{ marginInlineStart: token.marginXS }}>
          {mehrzeilig ? KAPPE_MEHRZEILIG : '↵'}
        </Tastenkuerzel>
      )}
    </Button>
  );

  const vorschauKnopf = formatiert ? (
    <Button
      type="text"
      icon={
        <span aria-hidden="true" style={{ display: 'inline-flex' }}>
          <IconAuge />
        </span>
      }
      aria-pressed={vorschauOffen}
      onClick={() => setVorschauGewaehlt((v) => !v)}
    >
      Vorschau
    </Button>
  ) : null;

  const rechts = (
    <span
      style={{
        marginInlineStart: istSchmal ? undefined : 'auto',
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.marginSM,
        flexShrink: 0,
      }}
    >
      {!veranlassungOffen &&
        !metadaten.veranlassung &&
        textKnopf({
          disabled: sendet,
          onClick: () => fokusFeld('veranlassung'),
          children: '+ Veranlassung',
        })}
      {anhangTeil}
      {/* Nicht gesperrt beim Senden: ein langer Upload hält keinen weiteren Entwurf auf (LFH-117). */}
      {onWeitererEntwurf &&
        textKnopf({ onClick: onWeitererEntwurf, children: '+ weiterer Entwurf' })}
      {!berichtigungZu &&
        rufname.standard != null &&
        textKnopf({
          disabled: sendet,
          title: `Eigene Stelle: ${rufname.standard.von}`,
          onClick: () => setRufnameAendern(true),
          children: 'Eigene Stelle ändern',
        })}
      {!berichtigungZu &&
        typ === 'lage' &&
        !lageberichteGesperrt &&
        // Gesperrt beim Senden: der Sprung hängte die Erfassung ab, der Versand liefe unsichtbar
        // weiter und ein Upload-Fehler stünde nirgends.
        textKnopf({
          disabled: sendet,
          onClick: () => navigate(lageberichtePfad(einsatz.id)),
          children: 'Als strukturierten Lagebericht erfassen →',
        })}
    </span>
  );

  return (
    // `etb-erfassung-card` trägt keine CSS-Regel, bleibt aber: `e2e/seitenrinne.spec.ts` misst an
    // ihr, dass der Inhalt der Leiste auf der Seitenrinne steht.
    <div
      className="etb-erfassung-card"
      data-lfh="etb-erfassung"
      onInput={sendeRiegel.freigeben}
      // Das erste leere Pflichtfeld, für Fokuswege von außen (`EtbPage`, `?neu=1`).
      // Ohne Standard „rufname“, wenn die Abfrage eine fehlende Seite füllt (LLH-1764).
      data-startfeld={
        berichtigungZu
          ? undefined
          : fehltJetzt.some(ausRufname)
            ? 'rufname'
            : (fehltJetzt[0] ?? undefined)
      }
    >
      {berichtigungZu && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginSM }}
          title={berichtigungTitel(berichtigungZu, berichtigungGrundNr)}
          action={
            // Gesperrt, solange sie gesendet wird: der Versand liefe sonst trotzdem durch.
            <Button disabled={sendet} onClick={onBerichtigungAbbrechen}>
              Abbrechen
            </Button>
          }
        />
      )}

      {rufnameAbfrageOffen && !eingeklappt && (
        <RufnameAbfrage
          // Neu montiert beim Wechsel zwischen erster Abfrage und Ändern: die Felder starten
          // dann mit dem jeweils richtigen Wert.
          key={rufname.standard ? 'aendern' : 'erste'}
          quellen={vonAnQuellen}
          standard={rufname.standard}
          vorschlag={anVorbelegung(einsatz)}
          feldRef={rufname.standard ? undefined : rufnameRef}
          pflichtGrundId={rufnameSichtbar.length > 0 ? `${pflichtGrundId}-rufname` : undefined}
          onUebernehmen={async (wert) => {
            // Die erste Abfrage: weiter ins nächste leere Pflichtfeld, sobald der Standard gilt
            // (eine Meldung braucht noch ihr Von); das Ändern geht wie bisher in den Inhalt. Vor
            // `setze` gemerkt: der Standard kann schon vor dessen Antwort im Cache stehen.
            const erste = rufname.standard == null;
            fokusNachRufname.current = erste;
            try {
              await rufname.setze(wert);
            } catch (e) {
              fokusNachRufname.current = false;
              throw e;
            }
            setRufnameAendern(false);
            setPflicht([]);
            if (!erste) fokusInsFeld();
          }}
          onAbbrechen={rufname.standard ? () => setRufnameAendern(false) : undefined}
        />
      )}

      {!eingeklappt && (
        <div style={{ marginBottom: token.marginXS }}>
          <EtbFeldzeile
            typ={berichtigungZu ? null : typ}
            onTyp={typWaehlen}
            typen={erlaubteTypen}
            metadaten={metadaten}
            wirksam={wirksam}
            ausVorgabe={(seite) => ausStandard(seite, metadaten, rufname.standard, vorgabeTyp)}
            quellen={vonAnQuellen}
            onFeld={setzeFeld}
            onFertig={fokusInsFeld}
            pflicht={pflichtSichtbar}
            pflichtId={(seite) => `${pflichtGrundId}-${ausRufname(seite) ? 'rufname' : seite}`}
            zeitGrund={unlesbarGrund ?? zeitBefehlGrund}
            zeitGrundId={zeitGrundId}
            onZeitDiscard={handleZeitDiscard}
            onZeitHinweis={setZeitFeldHinweis}
            zeitBeschrieben={
              zeitHinweisFuss != null || zukunftJetzt != null || anderesJahrJetzt != null
            }
            zeitFeldKey={zeitFeldKey}
            nachtrag={nachtragMin != null || zukunftJetzt != null}
            veranlassungOffen={veranlassungOffen}
            onVeranlassungSchliessen={() => setVeranlassungOffen(false)}
            gesperrt={sendet}
            schmal={istSchmal}
            einzeilig={einzeilig}
            anhang={
              einzeilig ? (
                <>
                  {gruende}
                  {protokollSchalter}
                  {schalter}
                  {rechts}
                </>
              ) : undefined
            }
            refs={{
              zeit: zeitRef,
              von: vonRef,
              an: anRef,
              meldeweg: meldewegRef,
              veranlassung: veranlassungRef,
            }}
          />
        </div>
      )}

      <div style={{ position: 'relative' }}>
        <Schnellerfassungszeile
          // Ab `md` füllt das Textfeld die Zeile, damit ein Funkspruch am Stück gegenzulesen ist
          // (LFH-955, design.md D2). Unter `md` steht der Typ-Knopf davor, auch eingeklappt; das
          // Feld behält so beim Aufklappen seinen Platz im Baum.
          feldFuellt
          praefix={praefix}
          // „Inhalt fehlt“ färbt den Rahmen der Zeile, die das rahmenlose Feld trägt (LLH-1771).
          rahmenFarbe={inhaltFehltSichtbar ? rollen.alarm : typFarbe.kante}
          hinweis={
            istSchmal ? undefined : (
              <div style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
                {vorschauKnopf}
                {erfassenKnopf}
              </div>
            )
          }
        >
          {/* Die Schnellerfassung steht ohne eigene Überschrift unter dem Seitentitel (h1). */}
          <MarkdownEditor
            ref={textRef}
            unterEbene={1}
            variante="kompakt"
            placeholder={PLATZHALTER}
            autoSize={{ minRows: 1, maxRows: 4 }}
            umschalterAussen
            vorschauOffen={vorschauOffen}
            value={inhalt}
            onChange={onInhaltChange}
            onKeyDown={onKeyDown}
            aria-invalid={inhaltFehltSichtbar}
            aria-describedby={inhaltFehltSichtbar ? inhaltGrundId : undefined}
            // Die Bildschirmtastatur zeigt „Return“, nicht „Senden“: Return bricht dort um (D1).
            enterKeyHint="enter"
            readOnly={sendet}
            maxLength={ETB_INHALT_MAX}
            zaehlerAussen
          />
        </Schnellerfassungszeile>
        <SlashMenu
          ref={menuRef}
          offen={menuOffen}
          filter={menuFilter}
          // Berichtigung: Felder-Erfassung bleibt verfügbar, nur die Bausteine-Sektion
          // entfällt (leere Liste → SlashMenu rendert die Bausteine-Sektion nicht).
          bausteine={berichtigungZu ? [] : bausteine}
          gesetzteFelder={gesetzteFelder}
          typenAnbieten={typenAnbieten}
          erlaubteTypen={erlaubteTypen}
          einheiten={einheitenTreffer}
          richtung="oben"
          topInset={menuTopInset}
          onWahl={waehleEintrag}
          onSchliessen={() => setMenuOffen(false)}
        />
      </div>

      {/* Fußzeile (Spec „Einstellungen in der Fußzeile der Erfassung“): links Gründe und die
         beiden Schalter, rechts die Textknöpfe; unter `md` rollt sie waagerecht, nur „Erfassen“
         steht fest am Ende. */}
      {!eingeklappt && !einzeilig && (
        <div style={{ display: 'flex', alignItems: 'center', gap: token.marginSM }}>
          <div
            data-lfh="etb-fusszeile"
            // Im Handschuh-Betrieb rollt sie auch ab `md` statt umzubrechen: eine zweite Reihe
            // kostete 72 px, und die Leiste risse am Fükw die halbe Fensterhöhe (Spec „Einstellungen
            // in der Fußzeile der Erfassung“, Szenario „Fükw im Handschuh-Betrieb“).
            style={{
              ...fusszeileStil(istSchmal || token.controlHeight >= 72, token),
              flex: '1 1 auto',
            }}
          >
            {gruende}
            {protokollSchalter}
            {schalter}
            {rechts}
          </div>
          {istSchmal && erfassenKnopf}
        </div>
      )}

      {dateien.length > 0 && (
        <ul
          aria-label="Gewählte Anhänge"
          data-lfh="etb-anhang-liste"
          style={{
            listStyle: 'none',
            margin: 0,
            marginTop: token.marginXS,
            padding: 0,
            display: 'flex',
            flexWrap: 'wrap',
            gap: token.marginXS,
          }}
        >
          {dateien.map((d, i) => (
            <li
              key={`${d.name}-${i}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXXS }}
            >
              <span>
                {d.name} · {formatGroesse(d.size)}
              </span>
              <Button
                type="text"
                disabled={sendet}
                aria-label={
                  dateien.filter((x) => x.name === d.name).length > 1
                    ? `Anhang ${i + 1}, ${d.name} entfernen`
                    : `Anhang ${d.name} entfernen`
                }
                icon={
                  <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                    <IconKreuz />
                  </span>
                }
                onClick={() => setzeDateien(dateien.filter((x) => x !== d))}
              />
            </li>
          ))}
        </ul>
      )}
      {fortschritt && (
        <div style={{ marginTop: token.marginXS }}>
          <UploadFortschrittAnzeige stand={fortschritt.stand} />
        </div>
      )}
      {anhangHinweis && (
        <Alert
          type="error"
          showIcon
          style={{ marginTop: token.marginXS }}
          title={anhangHinweis}
          action={
            anhangHinweis === ANHANG_OFFLINE_SENDEN && dateien.length > 0 ? (
              <Button
                disabled={sendet}
                onClick={() => {
                  setzeDateien([]);
                  setAnhangHinweis(null);
                  fokusInsFeld();
                }}
              >
                Anhänge entfernen
              </Button>
            ) : undefined
          }
        />
      )}
      {fehlen.length > 0 && !eingeklappt && (!isEinHinweis || isDateiHalted) && (
        <Alert
          // Mit dem Halt ein neues Element, damit er vorgelesen wird.
          key={isDateiHalted ? 'halt' : 'fehlt'}
          type={isDateiHalted ? 'error' : 'warning'}
          showIcon
          data-lfh="etb-datei-fehlt"
          style={{ marginTop: token.marginXS }}
          title={
            // Schmal stehen die Knöpfe unter dem Satz; neben ihm bliebe ihm eine Wortbreite.
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: token.marginXS,
              }}
            >
              <span style={{ flex: '1 1 14em' }}>
                {isDateiHalted
                  ? describeDateiHalt('Nicht erfasst', fehlen)
                  : describeFehlende(fehlen)}
              </span>
              <Knopfreihe>
                <Button disabled={!online || sendet || anGrenze} onClick={chooseDateien}>
                  Datei wählen
                </Button>
                <Button
                  disabled={sendet}
                  onClick={() => {
                    onWeglassen?.();
                    fokusInsFeld();
                  }}
                >
                  Weglassen
                </Button>
              </Knopfreihe>
            </div>
          }
        />
      )}
      {grund && !(isEinHinweis && isDateiHalted) && (
        // Eine Zeile wie der Dateihinweis: die angepinnte Leiste hat ein Höhenbudget (≤ 50 %).
        <Alert
          type="error"
          showIcon
          data-lfh="etb-ablehnung"
          style={{ marginTop: token.marginXS }}
          title={
            isEinHinweis ? (
              <>
                {grund}
                <div>{describeFehlende(fehlen)}</div>
              </>
            ) : (
              grund
            )
          }
        />
      )}

      <BausteinPlatzhalterModal
        baustein={bausteinOffen}
        einsatz={einsatz}
        onEinsetzen={bausteinEinsetzen}
        onAbbrechenAll={() => setBausteinOffen(null)}
      />
    </div>
  );
}
