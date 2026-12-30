import { App, Button, Space } from 'antd';
import { originalDateiname, originalPfad } from '../api/anhangFassung';
import { ladeAnhangHerunter } from '../components/anhangHerunterladen';
import { useSpiegelAusCache } from '../einsatz/spiegel/useSpiegelAntraege';
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router';
import type { EtbOrdnung } from '../api/etb';
import type { EtbEintragAnzeige, EtbLesemarke, MeldeWeg } from '../api/types';
import { HERVORGEHOBEN, scrolleZurZeile } from '../components/Datensicht';
import { funkprotokollFolge } from '../components/useFunkprotokollLauf';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { KontextMenue, type KontextMenueOffen } from '../components/KontextMenue';
import { useKontextMenue, type KontextHandler } from '../components/useKontextMenue';
import { FOKUSABSTAND_HANDY_LEISTE } from '../components/fokusabstandUnten';
import { useAlsUntereLeiste } from '../components/untereLeiste';
import { useViewport } from '../components/useViewport';
import Markdown from '../components/Markdown';
import Fundstellen from '../components/Fundstellen';
import { fundstellen as fundstellenIn, suchphrasen } from '../components/volltextFundstellen';
import { SeitenSkeleton } from '../components/SeitenZustand';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import {
  Augenbraue,
  Sammelbanner,
  Status,
  useRollen,
  Zeitachseneintrag,
  useTrenner,
} from '../components/instrument';
import { zeitachsenAufbau } from '../components/instrument/Zeitachseneintrag';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { inZone } from '../anzeige/format';
import { uhrzeit, zeitKurz } from '../anzeige/zeitDarstellung';
import type { AbgelehnterEintrag } from '../offline/queue';
import { etbPfad } from '../routing/deeplinks';
import { etbTyp } from '../theme/statusFarben';
import { IconPfeilHoch } from '../icons';
import EtbAnhaenge from './EtbAnhaenge';
import BerichtigtMarke from './BerichtigtMarke';
import { berichtigtDurch } from './berichtigung';
import EtbBacklinkBadges from './EtbBacklinkBadges';
import EtbDokumente, { type EtbDokument } from './EtbDokumente';
import EtbHandschirmzeile from './EtbHandschirmzeile';
import { EtbInhalt } from './EtbInhalt';
import EtbSpaltenzeile, { EtbSpaltenkopf } from './EtbSpaltenzeile';
import { EtbVermerkListe } from './EtbVermerke';
import {
  etbZeilenform,
  vonAnAnzeige,
  zeitSpalteBreite,
  type EtbZeilenform,
  type VonAnAnzeige,
} from './etbSpalten';
import { vermerkeVon, type Vermerk } from './vermerke';
import { AnhangGrossansicht } from '../components/AnhangVorschau';
import {
  SCHWEBEND_ABSTAND,
  scrollNachOben,
  useNachObenPasst,
  useSchwebendAbstand,
  useWeitGerollt,
} from './nachOben';
import type { EtbZeile } from './etbZeile';
import { eigeneZeileZiel } from './ordnungSprung';
import { MELDEWEG_OPTIONEN } from './schnellerfassungModell';
import { istNachgetragen } from './typFarben';
import { verfasserText } from './verfasser';
import {
  fuehreZeilenWahlAus,
  zeilenAktionen,
  zeilenMenue,
  zeilenMenueName,
  type ZeilenAufrufe,
  type ZeilenRechte,
  type ZeilenZusatz,
} from './zeilenAktionen';
import {
  type Berichtigungsindex,
  berichtigungsindex,
  buendleSystemfolgen,
  einfrieren,
  type Einfrierstand,
  gruppiereNachStunde,
  stundenKopf,
  teileZufluss,
  hatVerknuepfung,
  nachtraegeOberhalb,
  nachtragHinweisText,
  nachtragText,
  verweisStil,
  zuflussText,
} from './zeitachseModell';
import { useDarfOriginalLaden } from '../einsatz/useDarfOriginalLaden';
import GespieltMarke from '../einsatz/GespieltMarke';

interface Props {
  /** Gesendete und gepufferte Einträge als EINE Chronologie (`etb/etbZeile.ts`). */
  zeilen: readonly EtbZeile[];
  /** Einsatz-id für Rückverweise und Sprünge innerhalb des Tagebuchs. */
  einsatzId: number;
  /** Per ?eintrag=<id> adressierter Eintrag — wird hervorgehoben (LFH-25). */
  highlightId?: number | null;
  /**
   * Begriff der Volltextsuche (`?q=`): seine Fundstellen in Inhalt, Von, An und Veranlassung
   * gesendeter Einträge werden markiert (LFH-1056). Gepufferte Zeilen hat der Server nicht
   * gefunden, sie bleiben unmarkiert.
   */
  fundstellen?: string;
  /**
   * Folgen von Systemeinträgen bündeln (LLH-1106, `buendleSystemfolgen`)? Vorgabe `true`; die
   * Seite schaltet es unter `typ=system` ab, die Achse selbst unter einer Volltextsuche.
   */
  buendeln?: boolean;
  /**
   * Kleben Seitenkopf und Filterleiste (`etb/etbKopfKleben.ts`)? Nur dann klebt auch der
   * Spaltenkopf: der Fokusabstand oben rechnet ihn nur dann ein (Review L4).
   */
  kopfKlebt?: boolean;
  /**
   * Zählt je Sprung über `?eintrag=` hoch (auch auf denselben Eintrag). Ein Sprung hebt das
   * Einfrieren auf: das Ziel könnte sonst hinter dem Sammelbanner stehen.
   */
  sprungMarke?: number;
  /**
   * Die client_ids, die DIESES Gerät vergab (Warteschlange und Direktversand,
   * `offline/useEtbErfassung.ts`): solche Einträge werden nie zurückgehalten. Das Konto zählt
   * nicht — derselbe Benutzer auf einem anderen Gerät schreibt fremd (LLH-1833).
   */
  eigeneClientIds?: ReadonlySet<string>;
  /** Die angemeldete Person: ihre Folgeeinträge ohne client_id gelten als hier geschrieben. */
  eigeneBenutzerId?: number | null;
  /**
   * Steht die Seite am Ende (LLH-1149, `components/useFunkprotokollLauf.ts`)? Wer hochgerollt
   * hat, liest: dann hält die Zeitachse neue fremde Einträge zurück wie bei Fokus darin. Vorgabe
   * `true` (kein Bildlauf bekannt).
   */
  amEnde?: boolean;
  /** „anzeigen“ am Sammelbanner: die Seite rollt ans Ende, wo die neuen Einträge stehen. */
  onZumEnde?: () => void;
  /**
   * Meldet die Ränder der GEZEIGTEN Zeilen (`gezeigteRaender`), nach jedem Commit, in dem sie sich
   * ändern — für `useFunkprotokollLauf`: erst wenn zurückgehaltene Zeilen erscheinen (Auftauen,
   * „anzeigen“), läuft die Seite ihnen nach.
   */
  onGezeigt?: (raender: GezeigteRaender) => void;
  /**
   * Kennung der geladenen Menge (Filter). Wechselt sie, taut die Achse auf: eine Wassermarke aus
   * der alten Menge hielte sonst Treffer der neuen als „neu“ zurück.
   */
  fensterSchluessel?: string;
  /**
   * Lesemarke als Trennlinie (LLH-1149): `knoten` (ein `<li>`) steht direkt unter dem Eintrag mit
   * `nachLfdNr`. Ob sie in der Achse steht oder als Banner darüber, entscheidet die Seite.
   */
  lesemarke?: { nachLfdNr: number; knoten: ReactNode };
  /**
   * Ordnung der Liste (LLH-2289, `etb/ordnungStore.ts`), Vorgabe `'nr'`. Nach Ereigniszeit gibt es
   * keine Trennlinie (`lesemarke` bleibt ungenutzt): ungelesene Zeilen tragen „Neu“ (`ungelesen`),
   * und ein fremder Nachtrag, der still weiter oben landet, meldet sich unten (O1).
   */
  ordnung?: EtbOrdnung;
  /**
   * Trägt der Eintrag die Marke „Neu“ (`istUngelesen`)? Nur in der Zeit-Ordnung gelesen. Fehlt sie,
   * trägt keine Zeile die Marke, und der Hinweis auf Nachträge fragt nicht nach der Sichtung.
   */
  ungelesen?: (e: EtbEintragAnzeige) => boolean;
  /**
   * Lesestand der Lesemarke (`useEtbLesemarke`), nur in der Zeit-Ordnung gelesen:
   * `hoechste_lfd_nr` ist die Wassermarke beim Einfrieren und der Höchststand des Hinweises auf
   * Nachträge (der Höchststand des Fensters hielte eine ältere Seite voller Nachträge als „neu“
   * zurück, `einfrieren`); `gesichtet_lfd_nr` räumt den Hinweis, sobald seine Zeilen gesichtet
   * sind. Ohne Marke gibt es keinen Sichtungsfilter.
   */
  lesestand?: Pick<EtbLesemarke, 'gesichtet_lfd_nr' | 'hoechste_lfd_nr'>;
  /**
   * Wenn gesetzt, bietet jeder gesendete Eintrag „Berichtigen" an — auch eine Berichtigung
   * (LLH-1099): eine fehlerhafte Berichtigung bliebe sonst unkorrigierbar stehen.
   */
  onBerichtigen?: (eintrag: EtbEintragAnzeige) => void;
  /**
   * Grund, aus dem „Berichtigen" gerade gesperrt ist (ein Entwurf sendet noch). Der Punkt
   * bleibt sichtbar und nennt den Grund — ein fehlender Punkt sagte nicht, warum.
   */
  berichtigenGesperrt?: string;
  /**
   * „Berichtigen" nur an Einträgen von `eigeneBenutzerId` (Mitarbeit, LLH-1817: berichtigt nur
   * Eigenes) und nicht an Einträgen mit `meldung_in_lage` (LLH-2008). Ohne bekannte Benutzer-id
   * an keinem.
   */
  berichtigenNurEigene?: boolean;
  /** Wenn gesetzt, bietet jeder Eintrag „Wiedervorlage" an (ETB→Erinnerung, LFH-106). */
  onWiedervorlage?: (eintrag: EtbEintragAnzeige) => void;
  /** Wenn gesetzt, bietet jeder Eintrag „Auftrag erteilen" an (ETB→Auftrag, LFH-112). */
  onAuftragErteilen?: (eintrag: EtbEintragAnzeige) => void;
  /** Aufträge ohne Freigabe (LFH-1051): „Auftrag erteilen“ steht gesperrt mit Grund im Menü. */
  auftragGesperrt?: boolean;
  /** Abgelehnten Eintrag erneut in die Warteschlange geben (LFH-342 · C7). */
  onErneutSenden?: (puffer: AbgelehnterEintrag) => void;
  /** Abgelehnten Eintrag endgültig verwerfen. */
  onVerwerfen?: (puffer: AbgelehnterEintrag) => void;
  /**
   * Abgelehnten Eintrag, der in den Meldungseingang sollte, ohne Meldung erneut senden (LLH-1037,
   * design.md D9): der Weg hinaus, wenn das Modul Meldungen inzwischen gesperrt ist.
   */
  onNurProtokollieren?: (puffer: AbgelehnterEintrag) => void;
  /**
   * Grund, aus dem „Erneut senden“ an dieser Zeile scheiterte, je Zeilenschlüssel (LFH-1077,
   * `components/useZeilenFehler.ts`). Er steht an der Zeile, nicht im Toast.
   */
  zeilenFehler?: (schluessel: string) => ZeilenGrund | null;
  /** Der Abruf läuft noch — über die Menge wird dann nichts behauptet (LFH-331 · B3). */
  ladend?: boolean;
  /** Der Abruf ist gescheitert. Die Meldung gehört der Seite; hier nur die Unterdrückung. */
  fehler?: boolean;
  /** Was anstelle der Zeilen steht, wenn keine da sind (die Seite kennt Filter und Rechte). */
  leerText?: ReactNode;
  /**
   * Dokumente der Ablage je ETB-Eintrag (LFH-743, `dokumenteJeEintrag`). Fehlt ohne
   * Modulrecht `dokumente` — dann steht an keinem Eintrag ein Dokument-Verweis.
   */
  dokumente?: ReadonlyMap<number, readonly EtbDokument[]>;
}

/** Ohne Gerät keine eigenen Kennungen (`nachtraegeOberhalb`). */
const KEINE_SCHLUESSEL: ReadonlySet<string> = new Set();

/** Anzeigewort je Meldeweg — auch die Palettenvorschau liest es von hier (LFH-664). */
export const MELDEWEG_LABEL = Object.fromEntries(
  MELDEWEG_OPTIONEN.map((o) => [o.value, o.label]),
) as Record<MeldeWeg, string>;

/**
 * Von → An im gemeinsamen `Zeitachseneintrag`. Dieselbe Lesart wie die Spaltenzeile
 * (`vonAnAnzeige`): „System → System“ fällt weg (LLH-1106), gleiche Seiten stehen als
 * „Vermerk <Stelle>“ (Spec, „Eigener Vermerk statt Von → An“).
 */
function vonAn(von?: string | null, an?: string | null, begriff?: string): ReactNode {
  const anzeige = vonAnAnzeige(von, an);
  if (anzeige == null) return null;
  if (anzeige.art === 'vermerk') {
    return (
      <>
        Vermerk <Fundstellen text={anzeige.stelle} begriff={begriff} />
      </>
    );
  }
  return (
    <>
      <Fundstellen text={anzeige.von || '—'} begriff={begriff} /> →{' '}
      <Fundstellen text={anzeige.an || '—'} begriff={begriff} />
    </>
  );
}

/** Trifft die Volltextsuche den Inhalt? Dann steht ein langer Eintrag aufgeklappt (Spec). */
function inhaltGetroffen(inhalt: string, begriff?: string): boolean {
  if (!begriff) return false;
  return fundstellenIn(inhalt, suchphrasen(begriff)).length > 0;
}

/**
 * Was das Menü einer Zeile zusätzlich nennt (`ZeilenZusatz`): in der Spaltenzeile Vermerke und
 * Verfasser, in der Handschirm-Zeile den Verfasser; der `Zeitachseneintrag` zeigt beides selbst.
 * Rein, damit ⋮ und Kontextmenü dieselbe Liste bauen.
 */
function zeilenZusatz(
  z: EtbZeile,
  form: EtbZeilenform,
  vermerke: () => readonly Vermerk[],
  darfOriginal: boolean,
): ZeilenZusatz | undefined {
  if (z.art !== 'eintrag' || form === 'zeitachse') return undefined;
  return {
    verfasser: verfasserText(z.eintrag),
    ...(form === 'spalten' ? { vermerke: vermerke(), darfOriginal } : {}),
  };
}

/** Trifft die Volltextsuche die Veranlassung? Nur dann steht sie in der Hinweiszeile. */
function veranlassungGetroffen(veranlassung: string | null | undefined, begriff?: string): boolean {
  if (!begriff || !veranlassung) return false;
  return fundstellenIn(veranlassung, suchphrasen(begriff)).length > 0;
}

/** „1 Anhang" / „n Anhänge" an einer gepufferten Zeile (LFH-117); ohne Anhang nichts. */
function anhangZahl(ids: readonly number[] | undefined): string | null {
  const n = ids?.length ?? 0;
  if (n === 0) return null;
  return n === 1 ? '1 Anhang' : `${n} Anhänge`;
}

/** Teile einer Hinweiszeile mit Mittelpunkt dazwischen — der Punkt ist Satz, kein Inhalt. */
function hinweisZeile(teile: ReactNode[], luft: number): ReactNode {
  const da = teile.filter((t) => t != null && t !== false);
  if (da.length === 0) return undefined;
  return (
    <span
      style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', columnGap: luft }}
    >
      {da.map((t, i) => (
        <span key={i} style={{ display: 'inline-flex', alignItems: 'center', columnGap: luft }}>
          {i > 0 && <span aria-hidden="true">·</span>}
          {t}
        </span>
      ))}
    </span>
  );
}

/**
 * Das Einsatztagebuch als ZEITACHSE auf allen Breiten (Neuentwurf S4).
 *
 * ── WARUM KEINE `Datensicht` ─────────────────────────────────────────────────────────
 *
 * Ein Tagebuch wird GELESEN, in Zeitfolge, auf jedem Schirm. Es gibt keine Spaltensortierung,
 * keinen Spaltenfilter, keine Spaltenauswahl. Die Ordnung — nach Nummer oder nach Ereigniszeit —
 * wählt das Gerät (`ordnungStore.ts`), der Server ordnet (LLH-2289).
 * Stundengruppen, Zeilenschleuse, Sammelbanner und Lade-/Leerweiche stehen als reine
 * Funktionen in `zeitachseModell.ts` und sind dort ohne Render geprüft.
 *
 * ── WAS JEDE ZEILE SELBST TRÄGT ──────────────────────────────────────────────────────
 *
 * `data-lfh="datensicht-karte"` und die Zeilenklasse ({@link HERVORGEHOBEN}): daran findet
 * `scrolleZurZeile` die Zeile, und daran hängt die Hervorhebung des Deeplinks `?eintrag=`
 * (`index.css`, e2e `palette-datensaetze`). Der Markenname stammt aus der Datensicht; ein
 * zweiter Selektor wäre eine zweite Wahrheit.
 *
 * ── FUNKPROTOKOLL-ORDNUNG (LLH-1149) ────────────────────────────────────────────────
 *
 * Älteste oben, neueste unten direkt über der Erfassung: der eigene Eintrag erscheint dort, wo
 * man tippt. Die Zeilen kommen in Serverordnung und werden erst nach dem Zufluss gekehrt
 * (`funkprotokollFolge`). Den Bildlauf (Öffnen am Ende, Mitlaufen, Anker beim Nachladen oben)
 * trägt die Seite über `components/useFunkprotokollLauf.ts`.
 *
 * ── LIVE-ZUFLUSS SPRINGT NICHT UNTER DEM CURSOR ─────────────────────────────────────
 *
 * Solange der Fokus in der Zeitachse liegt (Aktionsmenü, Verweis) oder die Seite nicht am Ende
 * steht (`amEnde`), ist die Menge der gesendeten Einträge eingefroren; NEUES, das nicht auf
 * diesem Gerät entstand (s. `teileZufluss`), wird als Sammelbanner am unteren Rand gezählt und erst auf „anzeigen"
 * eingefügt — nachgeladene ältere und hier geschriebene Einträge stehen sofort, ein Sprung taut auf
 * (Bedien-Leitlinie Festlegung 6, WCAG 3.2.5). Am Ende ohne Fokus steht unter der Lesestelle
 * nichts mehr: dort läuft die Seite neuen Einträgen nach. Das Banner liegt als Überlagerung über
 * der Liste, nicht in ihrem Fluss — sonst schöbe es genau die Zeilen weg, die es schützen soll.
 * Gepufferte Einträge stehen immer.
 */
export default function EtbZeitachse({
  zeilen,
  einsatzId,
  highlightId,
  fundstellen,
  buendeln = true,
  kopfKlebt = false,
  sprungMarke,
  eigeneClientIds,
  eigeneBenutzerId,
  amEnde = true,
  onZumEnde,
  onGezeigt,
  fensterSchluessel,
  lesemarke: lesemarkeProp,
  ordnung = 'nr',
  ungelesen,
  lesestand,
  onBerichtigen,
  berichtigenGesperrt,
  berichtigenNurEigene = false,
  onWiedervorlage,
  onAuftragErteilen,
  auftragGesperrt = false,
  onErneutSenden,
  onVerwerfen,
  onNurProtokollieren,
  zeilenFehler,
  ladend,
  fehler,
  leerText,
  dokumente,
}: Props) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const darfOriginal = useDarfOriginalLaden(einsatzId);
  const { istSchmal, abBreite } = useViewport();
  // Welche Zeilenform (Change `kwc2yszv-etb-neuentwurf`, D1): Spalten in kompakter Dichte ab `lg`,
  // Handschirm-Zeile unter `md`, sonst der gemeinsame `Zeitachseneintrag`.
  const form = etbZeilenform({
    schmal: istSchmal,
    abLg: abBreite('lg'),
    kompakt: zeitachsenAufbau(token) === 'zeile',
  });
  const navigate = useNavigate();
  /*
   * Zeit-Ordnung (LLH-2289, design.md „Client: Zeitachse“, D4): keine Trennlinie, dafür die Marke
   * „Neu“ an jeder ungelesenen Zeile, wo sie auch steht.
   */
  const nachZeit = ordnung === 'zeit';
  const lesemarke = nachZeit ? undefined : lesemarkeProp;
  const istNeu = useCallback(
    (z: EtbZeile) => nachZeit && z.art === 'eintrag' && (ungelesen?.(z.eintrag) ?? false),
    [nachZeit, ungelesen],
  );
  /*
   * Höchste Nummer des Buchs (Zeit-Ordnung, I2): Wassermarke beim Einfrieren und Höchststand des
   * Hinweises auf Nachträge, damit eine ältere Seite mit Nachträgen nicht als „neu“ gilt
   * (`einfrieren`). Nach Nummer rechnet beides weiter am Fenster.
   */
  const buchHoechststand = nachZeit ? lesestand?.hoechste_lfd_nr : undefined;
  const gesichtetBis = nachZeit ? lesestand?.gesichtet_lfd_nr : undefined;
  const wurzel = useRef<HTMLDivElement>(null);
  const kopfIdBasis = useId();
  /*
   * Abseits des Endes beginnt die Achse eingefroren (I3): Umschalten der Ordnung montiert sie neu
   * (`key={ordnung}` in der Seite), und eine Achse, die erst beim nächsten Wechsel von `amEnde`
   * einfröre, ließe Zufluss und Nachträge bis dahin ungeschützt einspringen.
   */
  const [gefroren, setGefroren] = useState<Einfrierstand | null>(() =>
    amEnde ? null : einfrieren(zeilen, buchHoechststand),
  );
  /** Liegt der Fokus in der Zeitachse? Zweiter Grund zum Einfrieren neben „nicht am Ende“. */
  const [fokusDrin, setFokusDrin] = useState(false);
  const weitGerollt = useWeitGerollt();
  const [nachObenPasst, nachObenMessen] = useNachObenPasst();
  /*
   * „Nach oben“ und das Sammelbanner schweben über der Erfassung; das Eingangsband rückt über
   * die Erfassung und muss beiden ebenso ausweichen (LLH-1478, `components/untereLeiste.ts`).
   * Der Knopf meldet sich nur, solange er sichtbar steht.
   */
  const nachObenMelden = useAlsUntereLeiste(nachObenPasst);
  const nachObenRef = useCallback(
    (el: HTMLElement | null) => {
      nachObenMessen(el);
      nachObenMelden(el);
    },
    [nachObenMessen, nachObenMelden],
  );
  const bannerRef = useAlsUntereLeiste();
  /*
   * Was über der Erfassung schwebt, hält der Fokusabstand der Zeitachse frei (LLH-2615): „Nach
   * oben“ immer, ein stehendes Sammelbanner des Zuflusses gemessen dazu (`nachOben.ts`,
   * `index.css`).
   */
  const schwebendMessen = useSchwebendAbstand({
    knopfHoehe: token.controlHeight,
    luft: token.marginSM,
    spalt: token.marginXS,
  });
  /*
   * Hochgerollt friert ein, zurück am Ende taut auf — sofern kein Fokus darin liegt (LLH-1149,
   * design.md D2). Im Render angeglichen wie der Sprung unten: ein Effekt käme einen Commit zu
   * spät, und eine eben eingetroffene Zeile stünde schon unter der Lesestelle.
   */
  const [gesehenAmEnde, setGesehenAmEnde] = useState(amEnde);
  if (amEnde !== gesehenAmEnde) {
    setGesehenAmEnde(amEnde);
    if (!amEnde) setGefroren((vorher) => vorher ?? einfrieren(zeilen, buchHoechststand));
    else if (!fokusDrin) setGefroren(null);
  }
  /*
   * Ein Sprung taut auf, und zwar IM RENDER (Zustandsangleich an eine Prop), nicht in
   * einem Effekt: der Scroll-Effekt der Seite läuft im selben Commit und fände das Ziel
   * sonst noch hinter dem Banner.
   */
  const [gesehenerSprung, setGesehenerSprung] = useState(sprungMarke);
  /*
   * Eine Zeile, zu der die Achse selbst rollt (LLH-2289, V6/O1): „zeigen“ am Hinweis auf Nachträge
   * und „anzeigen“, wenn die freigegebene Zeile nicht am Ende steht. Wie der Sprung der Seite
   * hervorgehoben, damit `scrolleZurZeile` sie findet; ein Sprung der Seite löst sie ab.
   */
  const [zeigeZiel, setZeigeZiel] = useState<{ id: number; marke: number } | null>(null);
  if (sprungMarke !== gesehenerSprung) {
    setGesehenerSprung(sprungMarke);
    setGefroren(null);
    setZeigeZiel(null);
  }
  const hervorId = zeigeZiel?.id ?? highlightId;
  useEffect(() => {
    if (zeigeZiel != null) scrolleZurZeile(`eintrag-${zeigeZiel.id}`);
  }, [zeigeZiel]);
  const [gesehenesFenster, setGesehenesFenster] = useState(fensterSchluessel);
  if (fensterSchluessel !== gesehenesFenster) {
    setGesehenesFenster(fensterSchluessel);
    setGefroren(null);
  }

  const eintraege = useMemo(
    () => zeilen.flatMap((z) => (z.art === 'eintrag' ? [z.eintrag] : [])),
    [zeilen],
  );
  const index = useMemo(() => berichtigungsindex(eintraege), [eintraege]);
  const { sichtbar, zurueckgehalten } = useMemo(
    () => teileZufluss(zeilen, gefroren, eigeneClientIds, eigeneBenutzerId),
    [zeilen, gefroren, eigeneClientIds, eigeneBenutzerId],
  );
  // Funkprotokoll-Ordnung (LLH-1149): erst nach dem Zufluss gekehrt, damit Einfrieren und
  // Wassermarke weiter auf der Serverordnung rechnen (`funkprotokollFolge`).
  const lesefolge = useMemo(() => funkprotokollFolge(sichtbar), [sichtbar]);
  const gruppen = useMemo(
    () =>
      gruppiereNachStunde(
        lesefolge,
        (utc) => inZone(utc, konventionen).format('YYYY-MM-DD HH'),
        (utc) => stundenKopf(utc, konventionen),
      ),
    [lesefolge, konventionen],
  );
  // Bündel nach dem Gruppieren, je Stundengruppe (LLH-1106, design.md D8): ein Bündel reicht nie
  // über einen Stundenkopf. Die Lesemarke bricht eine Folge, sonst verschwände die Linie darin;
  // eine Zeile mit der Marke „Neu“ steht allein, sonst verschwände die Marke (LLH-2289).
  const lesemarkeNr = lesemarke?.nachLfdNr;
  const neuEinzeln = nachZeit && ungelesen != null;
  const gebuendelt = useMemo(
    () =>
      gruppen.map((g) => ({
        ...g,
        posten: buendleSystemfolgen(g.zeilen, {
          aus: !buendeln || !!fundstellen,
          hatDokument: (id) => (dokumente?.get(id)?.length ?? 0) > 0,
          brichtNach:
            lesemarkeNr == null
              ? undefined
              : (z) => z.art === 'eintrag' && z.eintrag.lfd_nr === lesemarkeNr,
          einzeln: neuEinzeln ? istNeu : undefined,
        }),
      })),
    [gruppen, buendeln, fundstellen, dokumente, lesemarkeNr, neuEinzeln, istNeu],
  );
  /*
   * Offene Bündel nach Schlüssel (dem ältesten Eintrag): wächst ein offenes Bündel unten, bleibt
   * es offen. Ein Sprung in ein Bündel klappt es IM RENDER auf (wie der Sprung oben), damit der
   * Scroll-Effekt der Seite die Zielzeile im selben Commit findet.
   */
  const [offen, setOffen] = useState<ReadonlySet<string>>(() => new Set());
  const zielBuendel = useMemo(() => {
    if (hervorId == null) return null;
    for (const g of gebuendelt) {
      for (const p of g.posten) {
        if (p.art === 'buendel' && p.zeilen.some((z) => z.eintrag.id === hervorId)) {
          return p.schluessel;
        }
      }
    }
    return null;
  }, [gebuendelt, hervorId]);
  const [gesehenesZiel, setGesehenesZiel] = useState<string | null>(null);
  const zielSchluessel =
    zielBuendel == null
      ? null
      : `${zielBuendel}|${hervorId}|${sprungMarke}|${zeigeZiel?.marke ?? ''}`;
  if (zielSchluessel !== gesehenesZiel) {
    setGesehenesZiel(zielSchluessel);
    if (zielBuendel != null && !offen.has(zielBuendel)) {
      setOffen((vorher) => new Set(vorher).add(zielBuendel));
    }
  }
  const umschalten = useCallback((schluessel: string) => {
    setOffen((vorher) => {
      const neu = new Set(vorher);
      if (!neu.delete(schluessel)) neu.add(schluessel);
      return neu;
    });
  }, []);

  /*
   * Fremder Nachtrag weiter oben (LLH-2289, O1, `nachtraegeOberhalb`): nur in der Zeit-Ordnung, am
   * Ende und nicht eingefroren — sonst hält der Zufluss Neues ohnehin zurück. `gezeigt` sind die
   * gesendeten Zeilen des letzten Commits, solange die Achse am Ende stand; was dabei weiter oben
   * neu auftauchte, merkt `offeneNachtraege`, bis „zeigen“ es aufnimmt. Ein Sprung und ein neues
   * Fenster beginnen ohne gezeigten Stand (beim nächsten Commit gilt alles als gezeigt).
   */
  const nachtragAktiv = nachZeit && amEnde && gefroren == null;
  /*
   * Mit den gezeigten Schlüsseln merkt sich die Achse den Höchststand des Buchs von damals (I2):
   * was er schon zählte, ist kein Nachtrag, auch wenn es erst mit einer älteren Seite ins Bild kam.
   * Der aktuelle Stand kommt über eine Ref, kein Effektlauf je neuer Lesemarke: ein Höchststand,
   * der schon den eben eingetroffenen Nachtrag zählt, verschluckte ihn.
   */
  const gezeigt = useRef<{ schluessel: ReadonlySet<string>; hoechststand?: number | null }>({
    schluessel: new Set(),
  });
  const buchHoechststandRef = useRef(buchHoechststand);
  useLayoutEffect(() => {
    buchHoechststandRef.current = buchHoechststand;
  });
  const [offeneNachtraege, setOffeneNachtraege] = useState<ReadonlySet<string>>(() => new Set());
  useLayoutEffect(() => {
    gezeigt.current = { schluessel: new Set() };
    setOffeneNachtraege((v) => (v.size === 0 ? v : new Set()));
  }, [sprungMarke, fensterSchluessel]);
  useLayoutEffect(() => {
    if (!nachtragAktiv) return;
    const neu = nachtraegeOberhalb(
      lesefolge,
      gezeigt.current.schluessel,
      eigeneClientIds ?? KEINE_SCHLUESSEL,
      eigeneBenutzerId,
      gezeigt.current.hoechststand,
    );
    gezeigt.current = {
      schluessel: new Set(lesefolge.flatMap((z) => (z.art === 'eintrag' ? [z.schluessel] : []))),
      hoechststand: buchHoechststandRef.current,
    };
    if (neu.length === 0) return;
    setOffeneNachtraege((v) => {
      const alle = new Set(v);
      for (const e of neu) alle.add(`eintrag-${e.id}`);
      return alle;
    });
  }, [nachtragAktiv, lesefolge, eigeneClientIds, eigeneBenutzerId]);
  /*
   * Gesichtete fallen heraus, ebenso Zeilen, die das Fenster verließen, und die Zeile, zu der die
   * Achse eben selbst gerollt ist („anzeigen“). Gesichtet heißt nur: bis zur Lesemarke (M3,
   * entschieden 07.12.2026). Der Hinweis folgt dem Zufluss, nicht der Marke „Neu“: ein Eintrag des
   * eigenen Kontos von einem anderen Gerät meldet sich, mit oder ohne Marke.
   */
  const nachtraege =
    nachtragAktiv && offeneNachtraege.size > 0
      ? lesefolge.flatMap((z) =>
          z.art === 'eintrag' &&
          offeneNachtraege.has(z.schluessel) &&
          z.eintrag.id !== zeigeZiel?.id &&
          (gesichtetBis == null || z.eintrag.lfd_nr > gesichtetBis)
            ? [z.eintrag]
            : [],
        )
      : [];

  /*
   * „anzeigen“ am Sammelbanner (LLH-2289, V6): nach Ereigniszeit kann die jüngste freigegebene
   * Zeile mitten in der Achse stehen. Dann rollt die Achse zu ihr, statt ans Ende.
   */
  const anzeigenZiel = (): number | null => {
    if (!nachZeit) return null;
    const gezeigteSchluessel = new Set(sichtbar.map((z) => z.schluessel));
    let juengste: EtbEintragAnzeige | null = null;
    for (const z of zeilen) {
      if (z.art !== 'eintrag' || gezeigteSchluessel.has(z.schluessel)) continue;
      if (juengste == null || z.eintrag.lfd_nr > juengste.lfd_nr) juengste = z.eintrag;
    }
    if (juengste == null) return null;
    const gesendet = funkprotokollFolge(zeilen).filter((z) => z.art === 'eintrag');
    return eigeneZeileZiel(gesendet, `eintrag-${juengste.id}`) === 'zeile' ? juengste.id : null;
  };
  const zeigeZeile = (id: number) => setZeigeZiel((v) => ({ id, marke: (v?.marke ?? 0) + 1 }));

  const raender = gezeigteRaender(sichtbar);
  const meldeGezeigt = useRef(onGezeigt);
  useLayoutEffect(() => {
    meldeGezeigt.current = onGezeigt;
  });
  useLayoutEffect(() => {
    meldeGezeigt.current?.({
      juengste: raender.juengste,
      aelteste: raender.aelteste,
      anzahl: raender.anzahl,
    });
  }, [raender.juengste, raender.aelteste, raender.anzahl]);

  /*
   * Der Hinweis auf Nachträge lebt nur, solange die Achse nicht eingefroren ist. Fröre schon der
   * Fokus auf seinem Knopf ein (Mausdruck vor dem Klick, Tab), verschwände er samt Knopf, und der
   * Klick ginge ins Leere. Sein Fokus ist deshalb kein Betreten.
   */
  const nachtragHinweis = useRef<HTMLDivElement>(null);
  const betreten = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      if (nachtragHinweis.current?.contains(e.target as Node)) return;
      setFokusDrin(true);
      setGefroren((vorher) => vorher ?? einfrieren(zeilen, buchHoechststand));
    },
    [zeilen, buchHoechststand],
  );

  const verlassen = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      const ziel = e.relatedTarget as Node | null;
      if (ziel != null && wurzel.current?.contains(ziel)) return;
      // Ein Menü im Portal ist kein Verlassen: antds `autoFocus` schiebt den Fokus an
      // `document.body`, und die Zeile unter dem offenen Menü soll stehen bleiben.
      if (ziel instanceof Element && ziel.closest('.ant-dropdown')) return;
      setFokusDrin(false);
      // Hochgerollt bleibt sie eingefroren: dort liest jemand.
      if (amEnde) setGefroren(null);
    },
    [amEnde],
  );

  /*
   * Die Handler über einen Ref (LFH-947): die Zeile ist gemerkt, und eine neue Handler-Identität
   * des Aufrufers (Pfeilfunktion je Render) renderte sonst jede Zeile neu. Die Zeile ruft über
   * die stabilen Aufrufer immer den aktuellen Handler.
   */
  const handler = useRef({
    onBerichtigen,
    onWiedervorlage,
    onAuftragErteilen,
    onErneutSenden,
    onVerwerfen,
    onNurProtokollieren,
  });
  // Auch `navigate` über die Ref: seine Identität folgt dem Pfad, die Aufrufer bleiben stabil.
  const navigateRef = useRef(navigate);
  // Downloads aus dem Zeilenmenü (Review L2): am Spiegel erst laden, das Ergebnis als Meldung.
  const { message } = App.useApp();
  const { spiegel } = useSpiegelAusCache(einsatzId);
  const ladeOptionen = useRef({
    spiegel,
    melde: (art: 'info' | 'error', text: string) => void message[art](text),
  });
  // Großansicht eines Bild-Anhangs aus dem Zeilenmenü (Review L1); `null`: zu.
  const [menueVorschau, setMenueVorschau] = useState<NonNullable<Vermerk['datei']> | null>(null);
  useLayoutEffect(() => {
    navigateRef.current = navigate;
    ladeOptionen.current = {
      spiegel,
      melde: (art, text) => void message[art](text),
    };
    handler.current = {
      onBerichtigen,
      onWiedervorlage,
      onAuftragErteilen,
      onErneutSenden,
      onVerwerfen,
      onNurProtokollieren,
    };
  });
  const aufrufe = useMemo<ZeilenAufrufe>(
    () => ({
      berichtigen: (e) => handler.current.onBerichtigen?.(e),
      wiedervorlage: (e) => handler.current.onWiedervorlage?.(e),
      auftragErteilen: (e) => handler.current.onAuftragErteilen?.(e),
      erneutSenden: (p) => handler.current.onErneutSenden?.(p),
      verwerfen: (p) => handler.current.onVerwerfen?.(p),
      // Immer gesetzt: ob der Weg angeboten wird, sagt `rechte` (aktuelle Prop). Ein beim
      // Einhängen eingefrorenes `undefined` stünde sonst als Eintrag ohne Wirkung da.
      nurProtokollieren: (p) => handler.current.onNurProtokollieren?.(p),
      oeffne: (pfad) => navigateRef.current(pfad),
      // Wie ein Klick auf den Verweis, am Spiegel mit „wird geholt“ als Meldung (Review L2).
      herunterladen: (d) => void ladeAnhangHerunter(d.href, d.dateiname, ladeOptionen.current),
      original: (d) =>
        void ladeAnhangHerunter(
          originalPfad(d.href),
          originalDateiname(d.dateiname),
          ladeOptionen.current,
        ),
      vorschau: (d) => setMenueVorschau(d),
    }),
    [],
  );
  const kannBerichtigen = onBerichtigen != null;
  const kannWiedervorlage = onWiedervorlage != null;
  const kannAuftrag = onAuftragErteilen != null;
  const nurProtokollierenAngeboten = onNurProtokollieren != null;
  const berichtigenNurErfasserId = berichtigenNurEigene ? (eigeneBenutzerId ?? -1) : undefined;
  const rechte = useMemo<ZeilenRechte>(
    () => ({
      kannBerichtigen,
      ...(berichtigenGesperrt ? { berichtigenGesperrt } : {}),
      ...(berichtigenNurErfasserId !== undefined ? { berichtigenNurErfasserId } : {}),
      kannWiedervorlage,
      kannAuftrag,
      auftragGesperrt,
      nurProtokollierenAngeboten,
    }),
    [
      kannBerichtigen,
      berichtigenGesperrt,
      berichtigenNurErfasserId,
      kannWiedervorlage,
      kannAuftrag,
      auftragGesperrt,
      nurProtokollierenAngeboten,
    ],
  );

  /*
   * Kontextmenü (LLH-1597, Spec `datensatz-aktionsmenue`,
   * `openspec/changes/archive/2026-11-09-j161rpsm-kontextmenue-etb/design.md` D3/D4): ein Hook und ein Menü je
   * Zeitachse, die Einträge aus derselben Liste wie ⋮ und Knöpfe. Kein langer Druck: am Tablet
   * bleibt Text markierbar (abgestimmt mit Ruben am 09.11.2026).
   */
  const sichtbarNachSchluessel = useMemo(
    () => new Map(sichtbar.map((z) => [z.schluessel, z])),
    [sichtbar],
  );
  const [kontext, setKontext] = useState<{
    schluessel: string;
    offen: KontextMenueOffen;
    /** Geht der Fokus beim Schließen in die Achse zurück? Beim Öffnen bestimmt (Ref im Handler). */
    zurueckInAchse: boolean;
  } | null>(null);
  const kontextAusloeser = useKontextMenue<string>({
    langerDruck: false,
    onOeffnen: (schluessel, { anker, vorherFokus }) => {
      const z = sichtbarNachSchluessel.get(schluessel);
      if (z == null || zeilenAktionen(z, rechte).length === 0) return false;
      // Sofort einfrieren: der Fokus kommt erst einen Commit später ins Menü (`betreten`), und ein
      // Eintrag dazwischen verschöbe die Zeile unter dem Menü (D4).
      setGefroren((vorher) => vorher ?? einfrieren(zeilen, buchHoechststand));
      const zurueckInAchse =
        vorherFokus instanceof HTMLElement &&
        vorherFokus !== document.body &&
        (wurzel.current?.contains(vorherFokus) ?? false);
      setKontext({ schluessel, offen: { anker, vorherFokus }, zurueckInAchse });
      return true;
    },
  });
  const kontextZeile = kontext == null ? undefined : sichtbarNachSchluessel.get(kontext.schluessel);
  // Ob das Menü offen bleibt, sagen die Handlungen; gezeigt wird dieselbe Liste wie am ⋮.
  const kontextAktionen = kontextZeile == null ? [] : zeilenAktionen(kontextZeile, rechte);
  const kontextZusatz =
    kontextZeile == null
      ? undefined
      : zeilenZusatz(
          kontextZeile,
          form,
          () =>
            kontextZeile.art === 'eintrag'
              ? vermerkeVon(kontextZeile.eintrag, {
                  einsatzId,
                  grundeintrag: index.grundeintrag(kontextZeile.eintrag),
                  konventionen,
                  dokumente: dokumente?.get(kontextZeile.eintrag.id),
                })
              : [],
          darfOriginal,
        );
  const kontextListe = kontextZeile == null ? [] : zeilenMenue(kontextZeile, rechte, kontextZusatz);
  /*
   * Schließen taut auf, wenn der Fokus nicht in die Achse zurückkehrt. Auf `verlassen` ist dabei
   * kein Verlass: kam der Rechtsklick ohne Fokus in der Achse (Fokus auf `body`), fällt der Fokus
   * mit dem ausgehängten Menü heraus, und dabei feuert kein `blur` (Firefox, Safari). `fokusDrin`
   * bliebe wahr und die Achse eingefroren, auch nach dem Zurückrollen ans Ende.
   */
  const kontextZu = (k: { zurueckInAchse: boolean }) => {
    setKontext(null);
    if (k.zurueckInAchse) return;
    setFokusDrin(false);
    if (amEnde) setGefroren(null);
  };
  // Verschwindet die Zeile oder verliert sie alle Einträge, schließt das Menü (abgeleiteter
  // Zustand wie in `Datensicht`).
  if (kontext != null && kontextAktionen.length === 0) kontextZu(kontext);
  const kontextSchliessen = () => {
    if (kontext != null) kontextZu(kontext);
  };
  /*
   * Kehrt der Fokus in die Achse zurück, prüft das erst der Commit: verlor die Zeile ihre
   * Aktionen, ist ihr ⋮ (das Fokusziel) mit dem Menü ausgehängt, und der Fokus fällt heraus,
   * ebenfalls ohne `blur`.
   */
  const letzterKontext = useRef(kontext);
  useLayoutEffect(() => {
    const vorher = letzterKontext.current;
    letzterKontext.current = kontext;
    if (kontext != null || vorher == null || !vorher.zurueckInAchse) return;
    if (vorher.offen.vorherFokus?.isConnected) return;
    setFokusDrin(false);
    if (amEnde) setGefroren(null);
  }, [kontext, amEnde]);

  const zeile = (z: EtbZeile) => (
    <EtbZeitachsenZeile
      key={z.schluessel}
      z={z}
      einsatzId={einsatzId}
      hervorgehoben={z.art === 'eintrag' && z.eintrag.id === hervorId}
      neu={istNeu(z)}
      fundstellen={z.art === 'eintrag' ? fundstellen || undefined : undefined}
      index={index}
      dokumente={z.art === 'eintrag' ? dokumente?.get(z.eintrag.id) : undefined}
      darfOriginal={darfOriginal}
      rechte={rechte}
      aufrufe={aufrufe}
      kontext={kontextAusloeser}
      fehler={z.art === 'abgelehnt' ? (zeilenFehler?.(z.schluessel) ?? null) : null}
      form={form}
    />
  );

  /**
   * Laden und Fehler behaupten nichts über die Menge (LFH-331): sonst blitzte „Noch keine
   * Einträge." hinter dem Ladebalken auf. Im Fehlerfall bleibt die Liste montiert, bereits
   * geladene Einträge bleiben lesbar.
   */
  let inhalt: ReactNode;
  if (sichtbar.length === 0) {
    inhalt = ladend ? <SeitenSkeleton /> : fehler ? null : leerText;
  } else {
    // Schlüssel: Stunde plus wievielte Gruppe dieser Stunde (dieselbe Stunde kann bei Nachträgen
    // zweimal vorkommen). NICHT die erste Zeile: ein neuer Eintrag oben hängte sonst die ganze
    // Gruppe neu ein und parste jeden Text darin neu (LFH-947).
    const vorkommen = new Map<string, number>();
    const mitLesemarke = (z: EtbZeile) =>
      lesemarke && z.art === 'eintrag' && z.eintrag.lfd_nr === lesemarke.nachLfdNr ? (
        <Fragment key={z.schluessel}>
          {zeile(z)}
          {lesemarke.knoten}
        </Fragment>
      ) : (
        zeile(z)
      );
    inhalt = gebuendelt.map((g, i) => {
      const n = vorkommen.get(g.schluessel) ?? 0;
      vorkommen.set(g.schluessel, n + 1);
      return (
        <div
          key={`${g.schluessel}#${n}`}
          className="etb-stundengruppe"
          role="group"
          // Benannt ÜBER den Kopf, nicht per eigenem `aria-label`: sonst sagte der Vorleser die
          // Stunde doppelt an — einmal als Gruppe, einmal als Überschrift (LFH-621).
          aria-labelledby={`${kopfIdBasis}-kopf-${i}`}
        >
          <div
            style={{
              paddingBlock: token.paddingXS,
              paddingInline: token.padding,
              borderBlockEnd: `1px solid ${rollen.linie}`,
              background: rollen.grund,
            }}
          >
            {/* Der Stundenkopf ist eine echte Überschrift (h2): er gliedert die Zeitachse, und
              die Überschriften IN den Einträgen hängen darunter (LFH-621). */}
            <Augenbraue als="h2" id={`${kopfIdBasis}-kopf-${i}`}>
              {g.etikett}
            </Augenbraue>
          </div>
          <ol style={{ margin: 0, padding: 0 }}>
            {g.posten.map((p) => {
              if (p.art !== 'buendel') return mitLesemarke(p);
              const auf = offen.has(p.schluessel);
              const letzte = p.zeilen[p.zeilen.length - 1];
              return (
                <Fragment key={p.schluessel}>
                  <EtbBuendelzeile
                    form={form}
                    schluessel={p.schluessel}
                    anzahl={p.zeilen.length}
                    von={uhrzeit(p.zeilen[0].eintrag.ereigniszeit, konventionen)}
                    bis={uhrzeit(letzte.eintrag.ereigniszeit, konventionen)}
                    offen={auf}
                    onUmschalten={umschalten}
                  />
                  {auf
                    ? p.zeilen.map(mitLesemarke)
                    : lesemarke &&
                      letzte.eintrag.lfd_nr === lesemarke.nachLfdNr && (
                        <Fragment key="lesemarke">{lesemarke.knoten}</Fragment>
                      )}
                </Fragment>
              );
            })}
          </ol>
        </div>
      );
    });
  }

  return (
    <div
      ref={wurzel}
      // Eine benannte Region: Vorleser springen hinein, und die e2e-Messungen greifen die Sicht darüber.
      role="region"
      aria-label="Einsatztagebuch"
      data-lfh="etb-zeitachse"
      data-lfh-form={form}
      className={form === 'spalten' ? 'etb-zeitachse--spalten' : undefined}
      onFocus={betreten}
      onBlur={verlassen}
      style={{
        position: 'relative',
        // Spuren der Spaltenzeile, die an Darstellung und Dichte hängen (`etb/etbSpalten.ts`).
        ...(form === 'spalten'
          ? ({
              '--etb-spalte-zeit': `${zeitSpalteBreite(konventionen)}px`,
              '--etb-spalte-menue': `${token.controlHeight}px`,
            } as CSSProperties)
          : {}),
      }}
    >
      {form === 'spalten' && sichtbar.length > 0 && (
        <EtbSpaltenkopf klebt={kopfKlebt} ordnung={ordnung} />
      )}
      {inhalt}
      {/* In der Wurzel: der Fokus im Menü (Portal) steigt im React-Baum zu `betreten` auf und
          hält die Achse wie jeder Fokus in ihr (D4). */}
      {kontextZeile != null && (
        <KontextMenue
          offen={kontext?.offen ?? null}
          eintraege={kontextListe}
          zugaenglicherName={zeilenMenueName(kontextZeile)}
          onWahl={(key) => fuehreZeilenWahlAus(kontextZeile, key, aufrufe, kontextZusatz)}
          onSchliessen={kontextSchliessen}
        />
      )}
      {/* Großansicht aus dem Zeilenmenü (Review L1): dieselbe Überlagerung wie am Vorschaubild
          (`AnhangVorschauGruppe`), ohne eigenes Bild im Fluss; ein HEIC dekodiert das Gerät
          (LLH-1887). */}
      {menueVorschau != null && (
        <AnhangGrossansicht
          href={menueVorschau.href}
          mime={menueVorschau.mime}
          dateiname={menueVorschau.dateiname}
          onSchliessen={() => setMenueVorschau(null)}
          melde={(text) => ladeOptionen.current.melde('error', text)}
        />
      )}
      {/* Die Achse hält unten den Platz der Überlagerung frei: in der Funkprotokoll-Ordnung steht
          „Nach oben“ fast immer, und rechts unten läge er sonst auf dem ⋮ der jüngsten Zeile
          (Review S11). IMMER, nicht erst mit dem Knopf: der erscheint nach dem Sprung ans Ende, ein
          dann wachsender Platz läge unter dem Bild und die Zeile bliebe verdeckt. Ein stehendes
          Sammelbanner des Zuflusses kommt dazu (LLH-2615): dieselbe Höhe wie der Fokusabstand,
          sonst blieben die letzten Ziele am Seitenende dahinter. Bis zur ersten Messung der Platz
          des Knopfs. */}
      {sichtbar.length > 0 && (
        <div
          aria-hidden="true"
          data-lfh="etb-nach-oben-platz"
          style={{
            height: `var(${SCHWEBEND_ABSTAND}, ${token.controlHeight + token.marginSM}px)`,
          }}
        />
      )}
      {/* Überlagerung mit Nullhöhe am UNTEREN Rand (LLH-1149): neue Einträge kommen unten an,
          das Banner klebt dort über der angepinnten Erfassung (`--lfh-etb-fokusabstand`, ihre
          gemessene Höhe) und nimmt keinen Platz im Fluss. „Nach oben“ steht rechts darüber,
          gestapelt statt überlagert, damit es das Banner nie verdeckt, und nur, wenn es ganz unter
          den klebenden Kopf passt (LLH-1386, `useNachObenPasst`). Die Schale lässt Zeiger durch. */}
      <div
        data-lfh="etb-schwebend"
        style={{
          position: 'sticky',
          // Am Handschirm steht die Leiste „Alarme und Eingänge“ über der Erfassung; „Nach oben“
          // und das Banner rücken über sie, mit derselben Luft wie über der Erfassung (LLH-2614).
          // Rückte umgekehrt die Leiste, hinge ihre Lage am Rollen und mit ihr der Fokusabstand.
          bottom: `max(calc(var(--lfh-etb-fokusabstand, 0px) + var(--lfh-rahmen-unten, 0px)), calc(var(${FOKUSABSTAND_HANDY_LEISTE}, 0px) + ${token.marginSM}px))`,
          height: 0,
          zIndex: 5,
        }}
      >
        <div
          ref={sichtbar.length > 0 ? schwebendMessen : undefined}
          style={{
            position: 'absolute',
            insetInline: 0,
            bottom: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: token.marginXS,
            pointerEvents: 'none',
          }}
        >
          {weitGerollt && (
            <Button
              ref={nachObenRef}
              data-lfh="etb-nach-oben"
              icon={<IconPfeilHoch />}
              style={{
                // Unsichtbar statt ausgehängt: der Beobachter misst weiter und holt ihn zurück.
                visibility: nachObenPasst ? undefined : 'hidden',
                pointerEvents: nachObenPasst ? 'auto' : 'none',
                marginInlineEnd: token.marginSM,
                // Kein eigener Abstand nach unten: die Luft über der Erfassung trägt schon
                // `--lfh-etb-fokusabstand` (Leiste + marginSM), zum Banner trennt `gap`. Ein
                // zweiter Rand hob den Knopf bei 1366 × 520 im Handschuh-Betrieb unter den Kopf
                // (LLH-1386).
              }}
              onClick={() => {
                // Der Knopf verschwindet oben, und mit ihm der Fokus — ohne Blur-Ereignis (wie
                // beim Banner): stünde `fokusDrin` weiter, bliebe die Achse eingefroren.
                setFokusDrin(false);
                scrollNachOben();
              }}
            >
              Nach oben
            </Button>
          )}
          {zurueckgehalten > 0 ? (
            <Sammelbanner
              ref={bannerRef}
              aktion={{
                label: 'anzeigen',
                onKlick: () => {
                  // Der Knopf verschwindet mit dem Banner, und mit ihm der Fokus — ohne Blur-Ereignis.
                  // Stünde `fokusDrin` weiter, bliebe die Achse am Ende eingefroren.
                  setFokusDrin(false);
                  setGefroren(amEnde ? null : einfrieren(zeilen, buchHoechststand));
                  const ziel = anzeigenZiel();
                  if (ziel != null) zeigeZeile(ziel);
                  else onZumEnde?.();
                },
              }}
              style={{ alignSelf: 'stretch', pointerEvents: 'auto' }}
            >
              {zuflussText(zurueckgehalten)}
            </Sammelbanner>
          ) : (
            // An derselben Stelle, nie neben dem Zufluss: der Zufluss gewinnt (LLH-2289, O1).
            nachtraege.length > 0 && (
              <div ref={nachtragHinweis} style={{ display: 'contents' }}>
                <Sammelbanner
                  ref={bannerRef}
                  aktion={{
                    label: 'zeigen',
                    onKlick: () => {
                      // Wie „anzeigen“: der Knopf verschwindet ohne Blur-Ereignis.
                      setFokusDrin(false);
                      setOffeneNachtraege(new Set());
                      zeigeZeile(nachtraege[0].id);
                    },
                  }}
                  style={{ alignSelf: 'stretch', pointerEvents: 'auto' }}
                >
                  {nachtragHinweisText(nachtraege.length)}
                </Sammelbanner>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/** Handler-Fabrik des Kontextmenüs, je Zeitachse eine (stabil, `useKontextMenue`). */
type KontextFabrik = <E extends Element = Element>(schluessel: string) => KontextHandler<E>;

interface ZeilenProps {
  z: EtbZeile;
  einsatzId: number;
  hervorgehoben: boolean;
  /** Marke „Neu“ (Zeit-Ordnung, LLH-2289): ungelesen nach `istUngelesen`. */
  neu: boolean;
  /** Begriff der Volltextsuche, nur an gesendeten Einträgen (s. `EtbZeitachse fundstellen`). */
  fundstellen?: string;
  index: Berichtigungsindex;
  dokumente?: readonly EtbDokument[];
  darfOriginal: boolean;
  /** Welche Wege die Seite anbietet (gemerkt, je Zeitachse gleich). */
  rechte: ZeilenRechte;
  aufrufe: ZeilenAufrufe;
  /** Rechtsklick und Tasten öffnen das Kontextmenü der Zeitachse (LLH-1597). */
  kontext: KontextFabrik;
  /** Grund eines gescheiterten „Erneut senden“; derselbe Wert, solange er steht (`memo`). */
  fehler: ZeilenGrund | null;
  /** Zeilenform der Fläche (`etbZeilenform`), je Zeitachse gleich. */
  form: EtbZeilenform;
}

/**
 * Eine Zeile der Zeitachse, gemerkt (LFH-947, Spec `etb-zeitachse-fenster`): sie bekommt nur
 * Werte, die sich je Zeile ändern, und stabile Aufrufer. Ein Rerender der Seite ohne geänderte
 * Einträge (Einsatzkopf, Einheiten, Fokus) rendert keine Zeile und parst kein Markdown.
 *
 * Drei Formen (`etbZeilenform`): die Spaltenzeile (kompakt ab `lg`), die Handschirm-Zeile (unter
 * `md`) und sonst der gemeinsame `Zeitachseneintrag`. Alle drei tragen dieselben Marken
 * (`data-lfh="datensicht-karte"`, Zeilenklasse, `data-zeile`), dieselbe Liste für ⋮ und
 * Kontextmenü und denselben eingeklappten Inhalt.
 */
const EtbZeitachsenZeile = memo(function EtbZeitachsenZeile({
  z,
  einsatzId,
  hervorgehoben,
  neu,
  fundstellen,
  index,
  dokumente,
  darfOriginal,
  rechte,
  aufrufe,
  kontext,
  fehler,
  form,
}: ZeilenProps) {
  const { token, rollen } = useRollen();
  const trenner = useTrenner();
  const { konventionen, serverText } = useAnzeigeKonventionen();
  // EINE Liste für ⋮, Knöpfe und Kontextmenü (LLH-1597, `etb/zeilenAktionen.ts`); was die Zeile
  // nicht zeigt (Vermerke, Verfasser), steht dahinter (`zeilenZusatz`).
  const liste = zeilenAktionen(z, rechte);
  const e = z.art === 'eintrag' ? z.eintrag : null;
  const vermerke = useMemo(
    () =>
      e == null || form === 'zeitachse'
        ? []
        : vermerkeVon(e, {
            einsatzId,
            grundeintrag: index.grundeintrag(e),
            konventionen,
            dokumente,
          }),
    [e, form, einsatzId, index, konventionen, dokumente],
  );
  const zusatz = zeilenZusatz(z, form, () => vermerke, darfOriginal);
  const menueListe = zeilenMenue(z, rechte, zusatz);

  function knoepfe(): ReactNode {
    // Eine Entscheidung, kein Menü: das Verwerfen ist unumkehrbar, das erneute Senden
    // der wahrscheinlichere Griff — beide stehen offen da, mit Abstand zum Roten.
    return (
      <Space size="middle" wrap style={{ justifyContent: 'flex-end' }}>
        {liste.map((a) => (
          <Button
            key={a.key}
            danger={a.gefahr}
            onClick={() => fuehreZeilenWahlAus(z, a.key, aufrufe)}
          >
            {a.label}
          </Button>
        ))}
      </Space>
    );
  }

  function menue(): ReactNode {
    // Ausstehend hat keine Einträge (`zeilenAktionen`). Auch hier, nicht nur im Baustein:
    // `Zeitachseneintrag` zeigt seine Fußzeile, sobald `aktionen` nicht `null` ist.
    if (z.art !== 'eintrag' || menueListe.length === 0) return null;
    // Der Name trägt die laufende Nummer: n gleichnamige Knöpfe wären per Rolle nicht
    // auseinanderzuhalten.
    return (
      <MenueAusloeser
        eintraege={menueListe}
        zugaenglicherName={zeilenMenueName(z)}
        onWahl={(key) => fuehreZeilenWahlAus(z, key, aufrufe, zusatz)}
      />
    );
  }

  /** Veranlassung, wenn die Volltextsuche sie trifft — sonst steht sie nicht in der Zeile. */
  function veranlassung(eintrag: EtbEintragAnzeige): ReactNode {
    // Die Veranlassung steht sonst nicht in der Zeile; trifft die Suche sie, sagt erst sie, warum
    // der Eintrag dasteht (LFH-1056).
    if (!veranlassungGetroffen(eintrag.veranlassung, fundstellen)) return null;
    return (
      <span key="veranlassung">
        Veranlassung: <Fundstellen text={eintrag.veranlassung!} begriff={fundstellen} />
      </span>
    );
  }

  /** Anhänge und Dokumente vollständig (Vorschaubild, Original) — wo die Zeile Platz hat. */
  function dateien(eintrag: EtbEintragAnzeige): ReactNode {
    const doks = dokumente;
    if (eintrag.anhaenge.length === 0 && !(doks && doks.length > 0)) return null;
    return (
      <>
        {eintrag.anhaenge.length > 0 && (
          <EtbAnhaenge eintrag={eintrag} einsatzId={einsatzId} darfOriginal={darfOriginal} />
        )}
        {doks && doks.length > 0 && (
          <EtbDokumente
            einsatzId={einsatzId}
            lfdNr={eintrag.lfd_nr}
            dokumente={doks}
            darfOriginal={darfOriginal}
          />
        )}
      </>
    );
  }

  function eintragsHinweis(e: EtbEintragAnzeige): ReactNode {
    const grund = index.grundeintrag(e);
    // Die erste (jüngste) Berichtigung steht als Marke in der Kopfzeile (`kopfMeta`), die übrigen
    // hier.
    const weitere = berichtigtDurch(e).slice(1);
    const doks = dokumente;
    const stil = verweisStil(token);
    return hinweisZeile(
      [
        veranlassung(e),
        istNachgetragen(e.ereigniszeit, e.received_at) && (
          <span key="nachtrag">
            <span aria-hidden="true">⧖ </span>
            {nachtragText(e.ereigniszeit, e.received_at, konventionen)}
          </span>
        ),
        /*
         * Der Verweis ist blau, nicht rot wie im Entwurf: Rot bedient nichts. Das Signal
         * „Berichtigung" tragen Kante, Typwort und Zeilentönung.
         *
         * Der Sprung führt über `?eintrag=` OHNE den aktiven Filter: der Grundeintrag passt selten zu
         * dem Filter, unter dem man seine Berichtigung fand, und die Seite lädt ältere Seiten nach,
         * bis er da ist (LFH-25).
         */
        grund && (
          <span key="grund">
            berichtigt {grund.lfd_nr != null ? `Nr. ${grund.lfd_nr}` : 'einen älteren Eintrag'} —{' '}
            <Link to={etbPfad(einsatzId, { eintrag: grund.id })} style={stil}>
              Grundeintrag anzeigen
              <span aria-hidden="true" className="lfh-sprung-zeichen">
                {' '}
                ›
              </span>
            </Link>
          </span>
        ),
        ...weitere.map((b) => (
          <Link key={`durch-${b.id}`} to={etbPfad(einsatzId, { eintrag: b.id })} style={stil}>
            auch berichtigt durch Nr. {b.lfd_nr}
            <span aria-hidden="true" className="lfh-sprung-zeichen">
              {' '}
              ›
            </span>
          </Link>
        )),
        hatVerknuepfung(e) && <EtbBacklinkBadges key="rueck" eintrag={e} einsatzId={einsatzId} />,
        // Anhänge sind KEINE Kopplung: eigene Bedingung, nicht über `hatVerknuepfung` — die steuert
        // die Rückverweise.
        e.anhaenge.length > 0 && (
          <EtbAnhaenge
            key="anhaenge"
            eintrag={e}
            einsatzId={einsatzId}
            darfOriginal={darfOriginal}
          />
        ),
        // Dokumente der Ablage mit Bezug auf diesen Eintrag (LFH-743) — eigene Datei, eigene Route.
        doks && doks.length > 0 && (
          <EtbDokumente
            key="dokumente"
            einsatzId={einsatzId}
            lfdNr={e.lfd_nr}
            dokumente={doks}
            darfOriginal={darfOriginal}
          />
        ),
      ],
      token.marginXS,
    );
  }

  /*
   * Kopfzeile eines gesendeten Eintrags: Von → An, bei einem berichtigten Eintrag davor die Marke
   * „berichtigt“ und der Sprung auf die jüngste Berichtigung (`BerichtigtMarke`, LLH-1099, Spec
   * `etb-zeitachse-darstellung`, „Berichtigt unabhängig vom Fenster“). Gelesen wird das Wire-Feld
   * `berichtigt_durch` — der Server liefert es unabhängig von Seite und Filter (Spec
   * `etb-berichtigung`); aus dem Fenster gebildet fehlte es genau unter dem Typfilter, unter dem
   * man die falsche Meldung liest. Der Text bleibt lesbar (durchgestrichen): der Eintrag ist ein
   * Beleg.
   */
  function kopfMeta(e: EtbEintragAnzeige): ReactNode {
    return (
      <>
        {/* Von einer gespielten Stelle der Übung erfasst (LLH-2718). */}
        <GespieltMarke rolle={e.played_by} style={{ marginInlineEnd: 'var(--lfh-luft-2)' }} />
        <BerichtigtMarke einsatzId={einsatzId} eintrag={e}>
          {vonAn(e.von, e.an, fundstellen)}
        </BerichtigtMarke>
      </>
    );
  }

  /** Sendezustand einer gepufferten Zeile als Chip. */
  function pufferChip(): ReactNode {
    if (z.art === 'eintrag') return null;
    return z.art === 'ausstehend' ? (
      // Ein Antrag am Spiegel (LLH-1492) steht wie ein vorgemerkter Eintrag.
      <Status groesse="klein" ton="achtung" wort={z.puffer.antrag ? 'beantragt' : 'vorgemerkt'} />
    ) : (
      <Status groesse="klein" ton="alarm" wort="abgelehnt" />
    );
  }

  /** Die Marke „Neu“ wie in den Lagemeldungen (LLH-1206), hier nur in der Zeit-Ordnung (LLH-2289). */
  function neuMarke(abstand = false): ReactNode {
    if (!neu) return null;
    return (
      <Status
        groesse="klein"
        ton="bedien"
        wort="Neu"
        style={abstand ? { marginInlineEnd: token.marginSM } : undefined}
      />
    );
  }

  /** Grund, Fehler und Anhangzahl einer gepufferten Zeile. */
  function pufferHinweis(): ReactNode {
    if (z.art === 'eintrag') return undefined;
    const p = z.puffer;
    return hinweisZeile(
      [
        // Ausstehend sagt der Chip „vorgemerkt“; ein Satz darunter wiederholte ihn (LFH-1078).
        z.art === 'abgelehnt' ? `Vom Server abgelehnt: ${z.puffer.grund}` : null,
        fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />,
        // Die Dateien liegen schon auf dem Server und gehen per `anhang_ids` mit — die Zahl macht
        // sichtbar, DASS sie mitgehen.
        anhangZahl(p.eintrag.anhang_ids),
      ],
      token.marginXS,
    );
  }

  // Die `etb-*`-Klassen tragen keine Regel (die Tönung macht der Baustein über `toenung`); sie
  // bleiben als Sortenmarke für Tests und Sichtprüfung im DOM.
  const klassen = [
    z.art === 'eintrag' && z.eintrag.typ === 'berichtigung' ? 'etb-berichtigung' : '',
    z.art === 'ausstehend' ? 'etb-ausstehend' : '',
    z.art === 'abgelehnt' ? 'etb-abgelehnt' : '',
    hervorgehoben ? HERVORGEHOBEN : '',
  ]
    .filter(Boolean)
    .join(' ');
  const marken = {
    'data-lfh': 'datensicht-karte',
    'data-testid': 'etb-ereigniszeile',
    'data-zeile': z.schluessel,
    className: klassen || undefined,
    // Ohne Handlungen keine Handler: das Browsermenü bleibt (vorgemerkt, Lesende).
    ...(liste.length > 0 ? kontext<HTMLLIElement>(z.schluessel) : {}),
    // Die Hervorhebung als Rollenfläche: der Baustein setzt seinen Grund inline, eine
    // Klassenregel käme dagegen nicht an.
    style: hervorgehoben ? { background: rollen.bedienFlaeche } : undefined,
  };

  if (form !== 'zeitachse') {
    const typ = e ? e.typ : z.art !== 'eintrag' ? z.puffer.eintrag.typ : 'meldung';
    const quelle = e ?? (z.art !== 'eintrag' ? z.puffer.eintrag : null)!;
    const anzeige: VonAnAnzeige = vonAnAnzeige(quelle.von, quelle.an);
    const weg = quelle.meldeweg ? MELDEWEG_LABEL[quelle.meldeweg] : undefined;
    // Ein Systemeintrag steht ungekürzt (Spec, „Systemeinträge leise“): leise, aber ganz.
    const offenErzwungen =
      e != null && (e.typ === 'system' || hervorgehoben || inhaltGetroffen(e.inhalt, fundstellen));
    const inhaltKnoten = (
      // Unter dem Stundenkopf (h2) — `#` im Eintrag wird h3 (LFH-621).
      <Markdown variante="kompakt" unterEbene={2} fundstellen={e ? fundstellen : undefined}>
        {e ? serverText(e.inhalt, e.zeitstellen) : quelle.inhalt}
      </Markdown>
    );
    const gemeinsam = {
      ...marken,
      zeit: zeitKurz(
        e ? e.ereigniszeit : z.art !== 'eintrag' ? z.puffer.erstellt_at : '',
        konventionen,
      ),
      nr: e?.lfd_nr,
      typ,
      typwort: etbTyp[typ].label,
      vonAn: anzeige,
      weg,
      fundstellen: e ? fundstellen : undefined,
      inhalt: inhaltKnoten,
      offenErzwungen,
      berichtigt: e != null && berichtigtDurch(e).length > 0,
      leise: e?.typ === 'system',
      toenung:
        z.art === 'abgelehnt'
          ? ('problem' as const)
          : e?.typ === 'berichtigung'
            ? ('berichtigung' as const)
            : undefined,
      titel: e ? `Verfasser: ${verfasserText(e)}` : undefined,
      menue: menue(),
    };
    const entscheidung = z.art === 'abgelehnt' ? knoepfe() : null;
    // Von einer gespielten Stelle der Übung erfasst (LLH-2718): vor Vermerk bzw. Kopfmarke.
    const vorne = (marke: ReactNode) =>
      e?.played_by ? (
        <>
          <GespieltMarke rolle={e.played_by} style={{ marginInlineEnd: 'var(--lfh-luft-2)' }} />
          {marke}
        </>
      ) : (
        marke
      );
    if (form === 'spalten') {
      const unter = e ? veranlassung(e) : pufferHinweis();
      return (
        <EtbSpaltenzeile
          {...gemeinsam}
          vermerke={vermerke}
          vermerkVor={vorne(pufferChip() ?? neuMarke())}
          vermerkeVoll={
            e ? <EtbVermerkListe vermerke={vermerke} ohneDateien nach={dateien(e)} /> : undefined
          }
          unterzeile={
            unter != null || entscheidung != null ? (
              <>
                {unter}
                {entscheidung}
              </>
            ) : undefined
          }
        />
      );
    }
    return (
      <EtbHandschirmzeile
        {...gemeinsam}
        meta={vorne(pufferChip() ?? neuMarke())}
        unten={
          <>
            {e ? veranlassung(e) : pufferHinweis()}
            {e && <EtbVermerkListe vermerke={vermerke} ohneDateien nach={dateien(e)} />}
            {entscheidung}
          </>
        }
      />
    );
  }

  const gemeinsam = {
    als: 'li' as const,
    ...marken,
    // Das Menü steht in `kompakt` in der Kopfzeile; die Entscheidung einer abgelehnten Zeile
    // bleibt rechts (LFH-958, `Zeitachseneintrag`).
    ...(z.art === 'abgelehnt' ? { aktionen: knoepfe() } : { menue: menue() }),
  };

  if (z.art !== 'eintrag') {
    const p = z.puffer;
    return (
      <Zeitachseneintrag
        {...gemeinsam}
        zeit={zeitKurz(p.erstellt_at, konventionen)}
        // Keine Nummer, und das ist die Aussage: die vergibt erst der Server. Der Sendezustand steht
        // als Chip in der Meta-Zeile, NICHT in der inhaltsbreiten Nummernspalte — dort machte ein
        // `nowrap`-Chip die Zeitspalte dieser Zeile breiter als die der Nachbarn.
        typ={p.eintrag.typ}
        typwort={etbTyp[p.eintrag.typ].label}
        meta={
          <span
            style={{
              display: 'inline-flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: token.marginXS,
            }}
          >
            {pufferChip()}
            {vonAn(p.eintrag.von, p.eintrag.an)}
          </span>
        }
        toenung={z.art === 'abgelehnt' ? 'problem' : undefined}
        hinweis={pufferHinweis()}
        hinweisTon={z.art === 'abgelehnt' ? 'alarm' : 'schwach'}
      >
        <EtbInhalt offenErzwungen={false}>
          <Markdown variante="kompakt" unterEbene={2}>
            {p.eintrag.inhalt}
          </Markdown>
        </EtbInhalt>
      </Zeitachseneintrag>
    );
  }

  const ei = z.eintrag;
  return (
    <Zeitachseneintrag
      {...gemeinsam}
      zeit={zeitKurz(ei.ereigniszeit, konventionen)}
      nr={`Nr. ${ei.lfd_nr}`}
      typ={ei.typ}
      typwort={etbTyp[ei.typ].label}
      meta={
        neu ? (
          <>
            {neuMarke(true)}
            {kopfMeta(ei)}
          </>
        ) : (
          kopfMeta(ei)
        )
      }
      toenung={ei.typ === 'berichtigung' ? 'berichtigung' : undefined}
      leise={ei.typ === 'system'}
      hinweis={eintragsHinweis(ei)}
      verfasser={verfasserText(ei, trenner)}
      weg={ei.meldeweg ? MELDEWEG_LABEL[ei.meldeweg] : undefined}
    >
      <EtbInhalt
        offenErzwungen={
          ei.typ === 'system' || hervorgehoben || inhaltGetroffen(ei.inhalt, fundstellen)
        }
      >
        <div className={berichtigtDurch(ei).length > 0 ? 'etb-inhalt--berichtigt' : undefined}>
          {/* Unter dem Stundenkopf (h2, s. u.) — `#` im Eintrag wird h3 (LFH-621). */}
          <Markdown variante="kompakt" unterEbene={2} fundstellen={fundstellen}>
            {serverText(ei.inhalt, ei.zeitstellen)}
          </Markdown>
        </div>
      </EtbInhalt>
    </Zeitachseneintrag>
  );
});

interface BuendelzeileProps {
  schluessel: string;
  anzahl: number;
  /** Ereigniszeit des ältesten und des jüngsten Eintrags, in der Anzeigekonvention. */
  von: string;
  bis: string;
  offen: boolean;
  onUmschalten: (schluessel: string) => void;
  /** In der Spaltenzeile fluchtet die Bündelzeile mit den Spalten (`EtbSpaltenzeile`). */
  form: EtbZeilenform;
}

/**
 * Die Bündelzeile einer Folge von Systemeinträgen (LLH-1106, Spec `etb-zeitachse-darstellung`,
 * „Folgen von Systemeinträgen gebündelt“): leise wie ihre Einträge, an deren Platz in der Ordnung,
 * per Tastatur aufklappbar (`aria-expanded`). Aufgeklappt bleibt sie über den Einträgen stehen und
 * klappt sie wieder zu. `data-zeile` trägt den Bündelschlüssel: der Bildlaufanker der Seite
 * (`useFunkprotokollLauf`) hält auch an ihr.
 */
const EtbBuendelzeile = memo(function EtbBuendelzeile({
  schluessel,
  anzahl,
  von,
  bis,
  offen,
  onUmschalten,
  form,
}: BuendelzeileProps) {
  const { token } = useRollen();
  // In `kompakt` ragt der Knopf wie das Zeilenmenü in die Polsterung (`Zeitachseneintrag`): die
  // Trefffläche bleibt ganz, die Zeile hält aber die Höhe einer Textzeile (≤ 56 px, e2e
  // `etb-zeilenhoehe`). In den dichteren Stufen wächst sie mit, dort gibt es keine Höhengrenze.
  const ueberstand =
    zeitachsenAufbau(token) === 'zeile' ? Math.max(0, (token.controlHeight - 20) / 2) : 0;
  const knopf = (
    <button
      type="button"
      className="lfh-etb-buendel"
      aria-expanded={offen}
      onClick={() => onUmschalten(schluessel)}
      style={{
        ...verweisStil(token),
        marginBlock: -ueberstand,
        font: 'inherit',
        color: 'inherit',
        background: 'none',
        border: 0,
        padding: 0,
        cursor: 'pointer',
        textAlign: 'start',
      }}
    >
      {anzahl} Systemeinträge <span aria-hidden="true">·</span> {von}–{bis}{' '}
      <span aria-hidden="true">·</span> {offen ? 'zuklappen' : 'anzeigen'}
    </button>
  );
  const marken = {
    'data-lfh': 'etb-buendel',
    'data-testid': 'etb-buendelzeile',
    'data-zeile': schluessel,
  };
  if (form === 'spalten') {
    return (
      <EtbSpaltenzeile
        {...marken}
        zeit={von}
        typ="system"
        typwort={etbTyp.system.label}
        vonAn={null}
        inhalt={knopf}
        leise
      />
    );
  }
  return (
    <Zeitachseneintrag
      als="li"
      {...marken}
      zeit={von}
      typ="system"
      typwort={etbTyp.system.label}
      leise
    >
      {knopf}
    </Zeitachseneintrag>
  );
});

/** Die Ränder der gezeigten Zeilen für den Bildlauf (`useFunkprotokollLauf`). */
export interface GezeigteRaender {
  juengste: string | undefined;
  aelteste: string | undefined;
  /**
   * Zahl der gezeigten Zeilen: ändert sich auch, wenn mitten in der Achse eine Zeile dazukommt
   * (Zeit-Ordnung, ein Nachtrag), ohne dass ein Rand wechselt (`useFunkprotokollLauf`, `bestand`).
   */
  anzahl: number;
}

/**
 * Ränder der gezeigten Zeilen in Serverordnung (neueste zuerst, gepufferte am Kopf). Der untere
 * Rand nennt die gepufferten Zeilen UND den jüngsten gesendeten Eintrag: eine stehende abgelehnte
 * Zeile bliebe sonst die „jüngste“, und neue Einträge darüber liefen nicht mehr mit.
 */
export function gezeigteRaender(sichtbar: readonly EtbZeile[]): GezeigteRaender {
  const puffer = sichtbar.filter((z) => z.art !== 'eintrag').map((z) => z.schluessel);
  const ersterEintrag = sichtbar.find((z) => z.art === 'eintrag');
  return {
    juengste:
      sichtbar.length === 0 ? undefined : `${puffer.join(',')}|${ersterEintrag?.schluessel ?? ''}`,
    aelteste: sichtbar[sichtbar.length - 1]?.schluessel,
    anzahl: sichtbar.length,
  };
}
