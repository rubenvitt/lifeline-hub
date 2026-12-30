import { isNichtGeladen } from '../api/abrufZustand';
import { Alert, Breadcrumb, Button, Collapse, Flex, Form, Spin } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useUhr } from '../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { Kostform, VerpflegungAusgabe, VerpflegungZeitfenster } from '../api/types';
import { ladeVerpflegung, nimmAusgabeZurueck } from '../api/verpflegung';
import { useAuth } from '../auth/AuthContext';
import EinsatzSeite from '../components/EinsatzSeite';
import { ErfassungsModal } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { SeitenFehler, SeitenNichtGefunden } from '../components/SeitenZustand';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import { UngewoehnlichHinweis, UngewoehnlichRueckfrage } from '../components/ungewoehnlich';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { SprungKnopf } from '../components/Sprung';
import {
  FOKUSABSTAND_AUSGABE_KURZZEILE,
  FOKUSABSTAND_ZAEHLTASTEN,
  useFokusabstandOben,
  useFokusabstandUnten,
} from '../components/fokusabstandUnten';
import {
  REST_KANTE_VAR,
  REST_OBEN_VAR,
  REST_UNTEN_VAR,
  useRestHoehe,
} from '../components/restHoehe';
import {
  Augenbraue,
  Aufgliederung,
  Feld,
  Kennzahl,
  Kennzahlenband,
  Sammelbanner,
  Zeitachseneintrag,
  sammelbannerKurz,
  monoStil,
  schriftStil,
  useRollen,
  zahlFarbe,
} from '../components/instrument';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { useViewport } from '../components/useViewport';
import { modulName } from '../einsatz/modulRegistry';
import { darfBeantragen, darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useGeraetDarf } from '../geraet/geraetSicht';
import { useOnline } from '../offline/useOnline';
import {
  OFFLINE_SCHREIBAKTION_GESENDET_EVENT,
  type OfflineSchreibaktionGesendet,
} from '../offline/ereignisse';
import { useVorgemerkteAusgaben } from '../offline/useVorgemerkteAusgaben';
import {
  useBelegungZufluss,
  useHalteFlaeche,
  zuflussText,
} from '../pages/bereitstellungsraum/belegungZufluss';
import { useEinsatzPfade } from '../routing/EinsatzPfade';
import { parseVerpflegungStelle } from '../routing/deeplinks';
import { Select } from '../components/Select';
import { useDichte } from '../theme/ThemeModeProvider';
import type { Dichte } from '../theme/tokens';
import { rollenFarbe, verpflegungDeckung } from '../theme/statusFarben';
import { AusgabeDialog, RuecknahmeDialog } from './VerpflegungDialoge';
import type { Buendel } from './ausgabeSammlung';
import EmpfaengerStand from './EmpfaengerStand';
import {
  LEERE_EMPFAENGER,
  OHNE_EMPFAENGER,
  empfaengerOptionen,
  empfaengerSchluessel,
  empfaengerText,
  hatWaehlbareEmpfaenger,
  isEmpfaengerWaehlbar,
  ohneEmpfaengerMenge,
  parseEmpfaengerSchluessel,
  standKopf,
  staerkeVorgabe,
  verpflegungsstand,
  type EmpfaengerWahl,
} from './empfaengerKern';
import { FEHLT_TON, deckungEinstufung, istVergangen } from './deckung';
import { useAusgabeNachtragen } from './useAusgabeNachtragen';
import { loadGemerkteStelle, saveGemerkteStelle } from './stellenGedaechtnis';
import { eigeneStelle, stellenName, stellenWahl } from './stellenKern';
import { useAusgabeSammlung } from './useAusgabeSammlung';
import { useKurzzeile } from './useKurzzeile';
import { useNachforderungWahl } from './useNachforderungWahl';
import {
  KOSTFORMEN,
  KOSTFORM_LABEL,
  sonderkostText,
  sonderkostVoll,
  uhrzeit,
  zeitraumText,
  zitat,
} from './verpflegungText';
import { zaehltasteStil, zaehltastenAbstand } from './zaehltasteStil';
import { flaeche as flaechenMass } from '../theme/tokens';
import { Kette, KopfKette, Wortlaut } from '../components/instrument/kette';
import { Status } from '../components/instrument/Status';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { pflicht } from '../components/pflichtRegel';
import { vorgemerktText } from '../offline/vorgemerktText';
import { kartenkante, stattKante } from '../theme/randkante';
import { drangVon } from '../components/instrument/Kennzahl';

/** So viele Buchungen stehen unter „Letzte Buchungen“; ältere führt ein Link zur Karte (D6). */
const LETZTE = 10;

const KEINE_AUSGABEN: readonly VerpflegungAusgabe[] = [];

/** Ziffern gespiegelt: aufsteigend sortiert ergibt das die absteigende Folge des Originals. */
const gespiegelt = (s: string) => s.replace(/\d/g, (z) => String(9 - Number(z)));

/**
 * Folge der „Letzten Buchungen“ für die Schleuse (LLH-1292): die jüngste zuerst, bei gleichem
 * Zeitpunkt die neuere Kennung. Die Schleuse sortiert aufsteigend, der Schlüssel ist deshalb
 * gespiegelt; alle Zeitpunkte haben das Format `YYYY-MM-DD HH:MM:SS`.
 */
const neuesteZuerst = (a: VerpflegungAusgabe) =>
  `${gespiegelt(a.zeitpunkt_at)}|${gespiegelt(String(a.id).padStart(16, '0'))}`;

/** Kurzgrund an „−1“ und „Buchen“, solange nichts gesammelt ist (AK 4). */
const KEINE_SAMMLUNG = 'keine Sammlung';
/**
 * Kurzgrund an allen Zähltasten eines vergangenen Zeitfensters (D7), bis die Rückfrage bestätigt
 * ist (LLH-2276): Zählen nach dem Ende ist ungewöhnlich, nicht verboten.
 */
const ZEITFENSTER_VORBEI = 'Zeitfenster vorbei';
/** Kurzgrund an allen Zähltasten eines Geräts, dessen eigene Stelle aufgelöst ist (LLH-2374). */
const STELLE_AUFGELOEST = 'Stelle aufgelöst';

/** Eine Zeile, die nie umbricht und sich mit „…“ kürzt: ein Tipp ändert so keine Höhe (D3). */
const einzeilig = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

/** „ (davon 2 vegetarisch)“ zu einem Bündel, leer ohne Sonderkost. */
function davon(b: Buendel): string {
  const sk = sonderkostText(sonderkostVoll(b.sonderkost));
  return sk ? ` (${sk})` : '';
}

/**
 * Ausgabeansicht eines Zeitfensters (LLH-1032, design.md D1–D10; Spec `kraefte-verpflegung`,
 * „Ausgabe zählen“): Portionen an der Ausgabe zählen statt ein Formular je Ausgabe.
 *
 * Gezählt wird in eine Sammlung (`useAusgabeSammlung`), die als EINE Ausgabe gebucht wird: nach
 * 3 s ohne Tipp, spätestens 15 s nach dem ersten, ab 50 Portionen, über „Buchen“ und wenn das
 * Zeitfenster vergangen wird. Beim Verlassen, beim Wechsel des Zeitfensters und beim Verbergen
 * geht sie ohne Hinweis in die Warteschlange (D5).
 *
 * Kopf (D3): Bedarf, ausgegeben und fehlt sind die Zahlen des Servers. „Sammlung“ und „ausstehend“
 * stehen daneben und zählen nie in „fehlt“ und die Einstufung; nur die Aufgliederung zeigt sie als
 * Länge. Die Sammelzeile, das Band „Offline vorgemerkt“, die Fehlerzeile und die Grundzeile des
 * Tastenfelds haben feste Plätze: ein Tipp, ein Netzwechsel oder eine Ablehnung verschiebt keine
 * Taste unter dem Finger.
 *
 * Tasten (D9): „+1“ ist die einzige Primärtaste, in jeder Dichtestufe mindestens 72 px, am
 * unteren Rand im klebenden Tastenfeld; alle übrigen folgen der Staffel (`zaehltasteStil`).
 * Gesperrte Tasten nennen ihren Grund sichtbar in der Grundzeile und per `aria-describedby`
 * (LFH-966). Ohne Schreibrecht bleibt alles gesperrt sichtbar (M16); der Grund steht zusätzlich
 * im Seitenhinweis.
 *
 * Stab und Gerät teilen die Seite; Pfade über `useEinsatzPfade` (D1).
 *
 * Stelle (LLH-1040, design.md D13 Punkt 7): Am Platz `ausgabe-stelle` im Kopf steht die Wahl der
 * Verpflegungsstelle, die zugeordneten zuerst, ohne aufgelöste, daneben das Ist der gewählten
 * Stelle aus `je_stelle`. Vorgewählt wird in dieser Folge: `?stelle=` aus einem Verweis, am Desktop die
 * gemerkte Wahl des Einsatzes (`stellenGedaechtnis`), sonst die einzige zugeordnete Stelle. Eine
 * Hand-Wahl gilt bis zum Verlassen und wird am Desktop gemerkt, am Gerät nicht (LLH-1048). Ein
 * Wechsel bucht das offene Bündel an der alten Stelle (`useAusgabeSammlung`). Ein an eine
 * Verpflegungsstelle gebundenes Gerät (LLH-1048 Teil II, `eigeneStelle`) wählt nicht: seine Stelle
 * steht fest als Text mit ihrem Ist, und jedes Bündel und jeder Nachtrag trägt sie. Ist sie
 * aufgelöst, sind die Zähltasten gesperrt („Stelle aufgelöst“, LLH-2374); nachtragen geht weiter.
 *
 * Empfänger (LLH-1055 Teil II, Entscheidung LLH-1024 F3): Am Platz `ausgabe-empfaenger` steht die
 * Wahl „ohne Empfänger“ (Vorgabe, das Zählen bleibt so schnell wie ohne), eine Einheit (Abholung)
 * oder ein Abschnitt (Zuführung), alles aus der Projektion `empfaenger` in `GET …/catering`.
 * Mit einer Einheit steht daneben die Taste „+n“: sie zählt die Ist-Stärke ihres Teilbaums in die
 * Sammlung, „−1“ und „Menge …“ (vorbelegt mit derselben Zahl) überschreiben. Gemerkt wird die Wahl
 * nirgends; sie gilt bis zum Wechsel des Zeitfensters. Ein Wechsel bucht das offene Bündel beim
 * alten Empfänger. Die Auswahl ist der einzige Ort der Wahl (LLH-2419 V4, Entscheidung
 * 03.12.2026): ihre Einheiten stehen nach dem Stand des Zeitfensters, „ohne Ausgabe“ zuerst. Unter
 * den Tasten zeigt die eingeklappte Klappe „Einheiten“ denselben Stand wie an der Karte, ohne Knöpfe.
 *
 * Sammelzeile (LLH-2419 V4): sie zeigt den Zustand, nie die Bedienung (LFH-1078): „nichts
 * gezählt“, „5 EP gezählt · noch nicht gebucht“ mit einer ablaufenden Leiste bis zum Selbstbuchen
 * (still bei reduzierter Bewegung), „5 EP gebucht 1537“ bis zum nächsten Tipp. „+ n ausstehend“
 * nur, wenn etwas vorgemerkt ist.
 */
/**
 * Mindestbreite einer Kennzahl im Kopf je Dichte: was „1840 EP“ samt Innenabstand braucht,
 * gemessen bei 320 bis 390 px (kompakt 110, komfortabel 122, Handschuh über 126), mit etwas Luft.
 * Kompakt stehen so bei 390 px alle drei in einer Zeile.
 */
const KENNZAHL_ZELLE_MIN: Record<Dichte, number> = {
  kompakt: 112,
  komfortabel: 124,
  handschuh: 160,
};

export default function AusgabeAnsicht() {
  const { id, zeitfensterId } = useParams();
  const einsatzId = Number(id);
  const zfId = Number(zeitfensterId);
  const { benutzer, geraet } = useAuth();
  const [suchParameter] = useSearchParams();
  const darf = useGeraetDarf();
  const pfade = useEinsatzPfade();
  const jetzt = useUhr();
  const online = useOnline();
  const { istSchmal } = useViewport();
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const qc = useQueryClient();
  const grundId = useId();
  const tastenRef = useFokusabstandUnten(token.marginSM, FOKUSABSTAND_ZAEHLTASTEN);
  const restHoehe = useRestHoehe<HTMLDivElement>();
  const kurzzeile = useKurzzeile();
  const kurzzeileRef = useFokusabstandOben(token.marginSM, FOKUSABSTAND_AUSGABE_KURZZEILE);
  const { dichte } = useDichte();

  /** Zeitfenster, für das „Trotzdem zählen“ nach dem Ende bestätigt ist (LLH-2276). */
  const [vorbeiBestaetigt, setVorbeiBestaetigt] = useState<number | null>(null);
  const [dialog, setDialog] = useState<
    | { art: 'nachtragen' }
    | { art: 'menge' }
    | { art: 'ruecknahme'; ausgabe: VerpflegungAusgabe }
    | null
  >(null);
  const [mengeForm] = Form.useForm<{ menge: number }>();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const verpflegungQuery = useQuery({
    queryKey: einsatzKeys.verpflegung(einsatzId),
    queryFn: () => ladeVerpflegung(einsatzId),
  });
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const nachforderung = useNachforderungWahl(einsatzId, freigabenQuery.data);

  const zf = verpflegungQuery.data?.zeitfenster.find((z) => z.id === zfId) ?? null;

  // ── Live-Zufluss „Letzte Buchungen“ (LLH-1292, Muster `belegungZufluss.ts`) ─────────────────
  // Zählt ein zweites Gerät am selben Zeitfenster, rückten seine Buchungen oben ein und schoben
  // die Zeile, auf der gerade „Zurücknehmen“ getippt wird. Fokus oder Maus-/Stiftzeiger in der
  // Liste und die offene Rückfrage halten; fremde Zugänge warten dann hinter dem Sammelbanner.
  // Eigene stehen sofort: gezählt, nachgetragen oder aus der Warteschlange gebucht (Kennung vor
  // dem Cache vorgemerkt). Kopf und Kennzahlen rechnen mit der vollen Menge.
  const { gehalten, flaeche } = useHalteFlaeche();
  const ausgabenZufluss = useBelegungZufluss(
    zf?.ausgaben ?? KEINE_AUSGABEN,
    neuesteZuerst,
    gehalten || dialog?.art === 'ruecknahme',
    zfId,
  );
  const merkeEigene = ausgabenZufluss.merkeEigene;
  const nachSync = useEffectEvent((d: OfflineSchreibaktionGesendet) => {
    if (d.art === 'ausgabe' && d.benutzerId === benutzer?.id && d.einsatzId === einsatzId) {
      merkeEigene(d.ausgabeId);
    }
  });
  useEffect(() => {
    const hoere = (e: Event) => nachSync((e as CustomEvent<OfflineSchreibaktionGesendet>).detail);
    window.addEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, hoere);
    return () => window.removeEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, hoere);
  }, []);
  const nachtrag = useAusgabeNachtragen(einsatzId, merkeEigene);

  // ── Stellenwahl (LLH-1040) ─────────────────────────────────────────────────────────────
  const stellen = verpflegungQuery.data?.stellen ?? [];
  const amDesktop = geraet == null;
  // Gebundenes Gerät (LLH-1048): die Stelle steht fest, keine Wahl, keine Vorwahl.
  const feste = eigeneStelle(geraet, stellen);
  const wahl = stellenWahl(stellen, zf);
  const waehlbar = [...wahl.zugeordnet, ...wahl.weitere];
  const isWaehlbar = (sid: number | null): sid is number =>
    sid != null && waehlbar.some((s) => s.id === sid);
  const gemerkt = useMemo(
    () => (amDesktop ? loadGemerkteStelle(einsatzId) : null),
    [amDesktop, einsatzId],
  );
  const ausKarte = parseVerpflegungStelle(suchParameter);
  const vorwahl = isWaehlbar(ausKarte)
    ? ausKarte
    : isWaehlbar(gemerkt)
      ? gemerkt
      : wahl.zugeordnet.length === 1
        ? wahl.zugeordnet[0].id
        : null;
  // Die Vorwahl gilt beim Öffnen (D13 Punkt 7): einmal festgehalten, sobald Zeitfenster und
  // Anmeldung (Gerät oder Desktop) geladen sind. Danach ändert nur eine Handlung die Wahl, keine
  // Live-Änderung der Zuordnung; sonst wechselte die Stelle mitten im Zählen und
  // `useAusgabeSammlung` buchte das Bündel ungefragt.
  const wahlSchluessel = `${zfId}:${ausKarte ?? ''}`;
  const [festeWahl, setFesteWahl] = useState<{ schluessel: string; stelle: number | null }>();
  if (zf != null && benutzer != null && festeWahl?.schluessel !== wahlSchluessel) {
    setFesteWahl({ schluessel: wahlSchluessel, stelle: vorwahl });
  }
  const festgehalten = festeWahl?.schluessel === wahlSchluessel ? festeWahl.stelle : null;
  // Eine inzwischen aufgelöste Stelle fällt aus der Wahl. Am gebundenen Gerät gilt die eigene,
  // auch aufgelöst: dann sind die Zähltasten gesperrt (LLH-2374), ein Nachtrag mit Zeitpunkt
  // davor geht weiter; der Server lehnt eine neue Ausgabe ab (409), eine vorher gezählte nicht.
  const gewaehlteStelle = feste ? feste.id : isWaehlbar(festgehalten) ? festgehalten : null;
  const selectStelle = (sid: number | null) => {
    setFesteWahl({ schluessel: wahlSchluessel, stelle: sid });
    if (amDesktop) saveGemerkteStelle(einsatzId, sid);
  };
  // ── Empfänger (LLH-1055 Teil II) ─────────────────────────────────────────────────────────
  const empfaengerListe = verpflegungQuery.data?.empfaenger ?? LEERE_EMPFAENGER;
  const hatEmpfaenger = hatWaehlbareEmpfaenger(empfaengerListe);
  // Die Wahl gilt je Zeitfenster; eine inzwischen aufgelöste Einheit oder geschlossene oder
  // stornierte Betreuungsstelle (LLH-1295) fällt aus ihr.
  const [empfaengerWahl, setEmpfaengerWahl] = useState<{
    zeitfenster: number;
    wahl: EmpfaengerWahl | null;
  }>({ zeitfenster: zfId, wahl: null });
  const roheWahl = empfaengerWahl.zeitfenster === zfId ? empfaengerWahl.wahl : null;
  const gewaehlterEmpfaenger = isEmpfaengerWaehlbar(roheWahl, empfaengerListe) ? roheWahl : null;
  const empfaengerEinheit =
    gewaehlterEmpfaenger?.art === 'einheit'
      ? empfaengerListe.einheiten.find((e) => e.id === gewaehlterEmpfaenger.id)
      : undefined;
  const staerke = empfaengerEinheit ? staerkeVorgabe(empfaengerEinheit) : null;
  const selectEmpfaenger = (wahl: EmpfaengerWahl | null) =>
    setEmpfaengerWahl({ zeitfenster: zfId, wahl });

  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'verpflegung');
  // Zählen und Nachtragen sind am Spiegel ein Antrag (LLH-1492, D13); Zurücknehmen bleibt gesperrt.
  const darfZaehlen = darfBeantragen(einsatzQuery.data, 'verpflegung');
  const vergangen = zf != null && istVergangen(zf, jetzt);
  // Nach dem Ende fragt die Ansicht einmal nach (LLH-2276, `components/ungewoehnlich.tsx`): bis zur
  // Bestätigung sind die Tasten gesperrt wie bisher, danach zählen sie mit der Uhrzeit jetzt.
  const vorbeiOffen = vergangen && vorbeiBestaetigt !== zfId;
  // Die eigene Stelle eines gebundenen Geräts ist aufgelöst (LLH-2374): jede neue Zählung läge
  // nach der Auflösung, der Server lehnte sie ab (409). Die Auflösung ist endgültig; die Sperre
  // hängt deshalb am Status, den das Gerät kennt, auch ohne Netz aus der gespeicherten Lesung.
  // Kam die Auflösung nicht an, zählt es weiter und merkt vor; der Server entscheidet beim
  // Nachsenden nach dem Zeitpunkt. Nachtragen mit Zeitpunkt davor bleibt offen.
  const stelleAufgeloest =
    feste != null && stellen.some((s) => s.id === feste.id && s.status === 'aufgeloest');

  const vorgemerkt = useVorgemerkteAusgaben(benutzer?.id, einsatzId);
  const ausstehend = useMemo(
    () =>
      vorgemerkt
        .filter((v) => v.aktion.zeitfenster_id === zfId)
        .sort((a, b) =>
          (b.aktion.daten.zeitpunkt_at ?? '').localeCompare(a.aktion.daten.zeitpunkt_at ?? ''),
        ),
    [vorgemerkt, zfId],
  );
  const ausstehendMenge = ausstehend.reduce((n, v) => n + v.aktion.daten.menge, 0);

  // Das zuletzt abgeschlossene Bündel dieses Zeitfensters für die Sammelzeile (LLH-2419 V4): es
  // steht dort, bis wieder gezählt wird; so zeigt die Zeile, dass sich die Sammlung selbst gebucht hat.
  const [letzte, setLetzte] = useState<{
    zeitfenster: number;
    art: 'gebucht' | 'vorgemerkt' | 'beantragt';
    menge: number;
    ausgabeId?: number;
  } | null>(null);
  const sammlung = useAusgabeSammlung({
    benutzerId: benutzer?.id,
    einsatzId,
    zeitfenster: zf ? { id: zf.id, bezeichnung: zf.bezeichnung } : null,
    // Wie ein vergangenes Zeitfenster (D7): neue Tipps zählen nicht, eine offene Sammlung geht
    // sofort hinaus, und ihre Ablehnung steht als „Nicht gebucht“ an den Tasten.
    vergangen: vorbeiOffen || stelleAufgeloest,
    stelleId: gewaehlteStelle,
    empfaenger: gewaehlterEmpfaenger,
    onGebucht: (ausgabeId, b) => {
      merkeEigene(ausgabeId);
      setLetzte({ zeitfenster: zfId, art: 'gebucht', menge: b.menge, ausgabeId });
      nachtrag.zeigeGebucht(
        `Gebucht: ${b.menge} EP zu ${zitat(zf?.bezeichnung ?? '')}${davon(b)}`,
        ausgabeId,
      );
    },
    onVorgemerkt: (b, grund) => {
      setLetzte({ zeitfenster: zfId, art: 'vorgemerkt', menge: b.menge });
      nachtrag.zeigeVorgemerkt(
        vorgemerktText(grund, `${b.menge} EP zu ${zitat(zf?.bezeichnung ?? '')}`),
      );
    },
    onBeantragt: (b) => {
      setLetzte({ zeitfenster: zfId, art: 'beantragt', menge: b.menge });
      nachtrag.zeigeVorgemerkt(`Beantragt: ${b.menge} EP zu ${zitat(zf?.bezeichnung ?? '')}`);
    },
  });
  // Die Ruheleiste läuft je Tipp neu ab (Ruhe 3 s, höchstens bis zur Höchstdauer): neu gesetzt
  // über `key`, Dauer bis `faellig`. Mit reduzierter Bewegung steht sie still und voll
  // (`.lfh-ruheleiste` in `theme/sprache.css`).
  const sammelZahlStil = monoStil(15, 500);
  const ruheDauer = sammlung.faellig == null ? 0 : Math.max(0, sammlung.faellig - Date.now());

  // Rücknahme aus der Liste: endgültig, mit Rückfrage; der Fehler steht im Dialog.
  const ruecknahmeMut = useMutation({
    mutationFn: (ausgabeId: number) => nimmAusgabeZurueck(einsatzId, ausgabeId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.verpflegung(einsatzId) });
      setDialog(null);
    },
  });

  // Kaltstart ohne Netz: die Abfragen warten angehalten, es gibt nichts zu zählen (Risiken).
  const angehalten = (q: { isPending: boolean; fetchStatus: string }) =>
    q.isPending && q.fetchStatus === 'paused';
  if (angehalten(einsatzQuery)) {
    return (
      <EinsatzSeite titel="Ausgabe">
        <SeitenFehler text="Zeitfenster nicht geladen" />
      </EinsatzSeite>
    );
  }
  if (einsatzQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', paddingTop: flaechenMass.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!einsatzQuery.data) {
    return <Alert type="error" title="Einsatz nicht gefunden oder kein Zugriff" showIcon />;
  }
  const einsatz = einsatzQuery.data;
  const rechteText = einsatzRechteGrund(einsatz, 'verpflegung');
  const verpflegungPfad = pfade.verpflegung(einsatzId);

  const ortspfad = (titel: string) =>
    darf('fremde-module') && (
      <Breadcrumb
        items={[
          { title: <Link to="/einsaetze">Einsätze</Link> },
          { title: einsatz.bezeichnung },
          {
            title: <ListenRueckweg to={verpflegungPfad}>{modulName('verpflegung')}</ListenRueckweg>,
          },
          { title: titel },
        ]}
      />
    );

  const nichtGeladen = isNichtGeladen(verpflegungQuery);
  if (zf == null) {
    return (
      <EinsatzSeite titel="Ausgabe" breadcrumb={ortspfad('Ausgabe')}>
        {nichtGeladen ? (
          <SeitenFehler
            text="Zeitfenster nicht geladen"
            ursache={verpflegungQuery.error}
            onWiederholen={() => void verpflegungQuery.refetch()}
          />
        ) : verpflegungQuery.isPending ? (
          <Spin />
        ) : (
          <SeitenNichtGefunden
            titel="Dieses Zeitfenster gibt es nicht (mehr)"
            rueckweg={{ label: 'Zur Verpflegung', pfad: verpflegungPfad }}
          />
        )}
      </EinsatzSeite>
    );
  }

  const stufe = deckungEinstufung(zf, jetzt);
  const darstellung = verpflegungDeckung[stufe];
  const ausgegebenFarbe = stufe === 'offen' ? rollen.text2 : rollenFarbe(darstellung.rolle, token);
  const rest = Math.max(
    0,
    zf.bedarf.gesamt - zf.ausgegeben.gesamt - sammlung.menge - ausstehendMenge,
  );

  // Gründe der Sperren; einer gilt für alle Zähltasten, „keine Sammlung“ nur für „−1“ und „Buchen“.
  const tastenGrund = !darfZaehlen
    ? rechteText
    : stelleAufgeloest
      ? STELLE_AUFGELOEST
      : vorbeiOffen
        ? ZEITFENSTER_VORBEI
        : null;
  const tastenGesperrt = tastenGrund != null;
  const zuruckGesperrt = tastenGesperrt || !sammlung.offen;
  const grundText = tastenGrund ?? (sammlung.offen ? '' : KEINE_SAMMLUNG);
  const beschrieben = (gesperrt: boolean) => (gesperrt ? grundId : undefined);

  const mitBedarf = KOSTFORMEN.filter((k) => zf.bedarf.sonderkost[k] > 0);
  const ohneBedarf = KOSTFORMEN.filter((k) => zf.bedarf.sonderkost[k] === 0);
  const hatWeitereKostform = ohneBedarf.length > 0;

  // Schon in der Folge „jüngste zuerst“; zurückgehaltene fremde fehlen, der Banner nennt sie.
  const serverAusgaben = ausgabenZufluss.sichtbar;
  const wartend = ausgabenZufluss.zurueckgehalten.length;
  const zeilenAusstehend = ausstehend.slice(0, LETZTE);
  const zeilenServer = serverAusgaben.slice(0, Math.max(0, LETZTE - zeilenAusstehend.length));
  const aeltere = ausstehend.length + serverAusgaben.length - LETZTE;

  const sammelSonderkost = sonderkostText(sammlung.sonderkost);
  // Zweite Zeile der Sammlung: ob sie noch offen ist, dann ihre Sonderkost.
  const sammelZeile =
    sammlung.menge > 0
      ? [sammlung.offen ? 'noch nicht gebucht' : 'wird gebucht', sammelSonderkost]
          .filter(Boolean)
          .join(' · ')
      : '';
  const vorgemerkteDaten = ausstehend.map((v) => v.aktion.daten);
  const stand = verpflegungsstand(zf, empfaengerListe, vorgemerkteDaten);
  const zuletzt =
    letzte?.zeitfenster === zfId && !sammlung.offen && sammlung.menge === 0 ? letzte : null;
  const zuletztZeit =
    zuletzt?.ausgabeId != null
      ? zf.ausgaben.find((a) => a.id === zuletzt.ausgabeId)?.zeitpunkt_at
      : undefined;

  const uebrige = zaehltasteStil(token, 'uebrige');
  const abstand = zaehltastenAbstand(token);

  const oeffneNachtragen = () => {
    nachtrag.zuruecksetzen();
    setDialog({ art: 'nachtragen' });
  };

  return (
    <EinsatzSeite
      titel={zf.bezeichnung}
      meta={zeitraumText(zf, konventionen)}
      dataUpdatedAt={verpflegungQuery.dataUpdatedAt}
      breadcrumb={ortspfad(zf.bezeichnung)}
      weitere={{
        name: `Weitere Aktionen zur Ausgabe ${zitat(zf.bezeichnung)}`,
        eintraege: [
          darfZaehlen
            ? { key: 'nachtragen', label: 'Ausgabe nachtragen', onWahl: oeffneNachtragen }
            : {
                key: 'nachtragen',
                label: `Ausgabe nachtragen (${rechteText})`,
                onWahl: () => {},
                gesperrt: true,
              },
        ],
      }}
      // Nur der Rechtehinweis: er steht ab dem ersten Bild. Der Grund einer abgelehnten Rücknahme
      // käme erst später und schöbe hier alle Tasten nach unten; er steht unter den
      // Sonderkost-Tasten (Spec: eine Ablehnung verschiebt keine Zähltaste).
      hinweis={
        !darfZaehlen ? (
          <SeitenHinweise rechteFehlt rechteText={rechteText} />
        ) : vergangen && !stelleAufgeloest ? (
          // Ungewöhnlich, nicht verboten (LLH-2276): einmal nachfragen, den passenderen Weg
          // „Ausgabe nachtragen“ daneben anbieten. Bestätigt bleibt der Grund als Zeile stehen.
          vorbeiOffen ? (
            <UngewoehnlichRueckfrage
              grund={`Zeitfenster vorbei seit ${zeitKurz(zf.bis_at, konventionen, jetzt)}. Gezählt wird mit der Uhrzeit jetzt.`}
              bestaetigen="Trotzdem zählen"
              onBestaetigen={() => setVorbeiBestaetigt(zf.id)}
              weiterer={{ text: 'Ausgabe nachtragen', onClick: oeffneNachtragen }}
            />
          ) : (
            <UngewoehnlichHinweis>
              {`Zeitfenster vorbei seit ${zeitKurz(zf.bis_at, konventionen, jetzt)}`}
            </UngewoehnlichHinweis>
          )
        ) : undefined
      }
    >
      <div
        ref={restHoehe}
        data-lfh="ausgabe-ansicht"
        // Mindestens bis zur Unterkante des Bildlaufs: das klebende Tastenfeld steht so immer am
        // unteren Rand, auch bei kurzer Liste (D9, Daumenreichweite). Gemessen statt `100dvh`, sonst
        // rollte die Seite um Kopfleiste und Gerätenavigation, und der Kopf ginge aus dem Bild
        // (LLH-1294).
        style={{ display: 'flex', flexDirection: 'column', gap: token.margin }}
      >
        {/* ── Kurzzeile (LLH-1504, `useKurzzeile`): rollt das Kennzahlenband unter die obere Kante,
             stehen Bedarf, ausgegeben und fehlt einzeilig an ihr, am Handy auch bis ans Ende des
             Bildlaufs. Der Anker klebt ohne eigene Höhe, die Zeile liegt über dem Inhalt: keine
             Taste verschiebt sich, und ohne Bildlauf ist nichts davon zu sehen. Vorgelesen werden
             die Zahlen im Kopf, die Zeile wiederholt sie nur. ── */}
        <div
          ref={kurzzeile.ankerRef}
          data-lfh="ausgabe-kurzzeile-anker"
          style={{
            position: 'sticky',
            // Im Dokument unter dem klebenden Rahmen, in der Gerätehülle an der Oberkante ihres
            // `main` (`useRestHoehe`).
            top: `var(${REST_OBEN_VAR}, var(--lfh-rahmen-oben, 0px))`,
            zIndex: 2,
            height: 0,
            // Ein Kind der Spalte ohne Höhe: der Abstand nach ihm fällt weg, der Kopf steht wie zuvor.
            marginBlockEnd: -token.margin,
          }}
        >
          <div
            ref={kurzzeileRef}
            aria-hidden="true"
            data-lfh="ausgabe-kurzzeile"
            data-sichtbar={kurzzeile.sichtbar ? 'true' : 'false'}
            style={{
              position: 'absolute',
              // Seitlich über die Seitenpolsterung bis an den Rand, wie das Tastenfeld unten: eine
              // Leiste unter dem Rahmen, kein abgeschnittener Kopf. Die Zahlen stehen über denen
              // im Kopf.
              insetInline: 'calc(-1 * var(--lfh-seiten-polsterung, 0px))',
              top: 0,
              visibility: kurzzeile.sichtbar ? 'visible' : 'hidden',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: token.marginXS,
              paddingBlock: token.paddingXXS,
              paddingInline: `calc(${token.padding}px + var(--lfh-seiten-polsterung, 0px))`,
              background: rollen.paneel,
              borderBlockEnd: `1px solid ${rollen.linie}`,
              borderInlineStart: kartenkante(stufe === 'offen' ? rollen.linie : ausgegebenFarbe),
              boxShadow: token.boxShadowTertiary,
            }}
          >
            {(
              [
                ['Bedarf', zf.bedarf.gesamt, rollen.text, null],
                ['ausgegeben', zf.ausgegeben.gesamt, rollen.text, null],
                [
                  'fehlt',
                  zf.fehlmenge.gesamt,
                  zahlFarbe(rollen, FEHLT_TON[stufe], 'daten'),
                  drangVon(FEHLT_TON[stufe]),
                ],
              ] as const
            ).map(([titel, wert, farbe, drang]) => (
              <div key={titel} data-lfh="kurzzeile-zahl" style={{ minWidth: 0 }}>
                <Augenbraue style={{ ...einzeilig, display: 'block' }}>{titel}</Augenbraue>
                <div
                  {...stattKante(drang)}
                  style={{ ...einzeilig, ...monoStil(15, 500), color: farbe }}
                >
                  {wert}
                  <span style={{ ...schriftStil('meta'), color: rollen.text2 }}> EP</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Kopf: Deckung ─────────────────────────────────────────────────────────── */}
        <section
          aria-label={`Deckung ${zf.bezeichnung}`}
          data-lfh="ausgabe-kopf"
          data-einstufung={stufe}
          style={{
            minWidth: 0,
            background: rollen.paneel,
            border: `1px solid ${rollen.linie}`,
            borderInlineStart: kartenkante(stufe === 'offen' ? rollen.linie : ausgegebenFarbe),
          }}
        >
          <Flex
            justify="space-between"
            align="center"
            gap={token.marginSM}
            wrap
            style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}
          >
            <Status darstellung={darstellung} />
            {/* Fester Platz: das Band erscheint ohne Netz, ohne die Zeile wachsen zu lassen. */}
            <span
              role="status"
              data-lfh="ausgabe-offline"
              style={{
                ...schriftStil('textKlein'),
                fontWeight: 500,
                color: rollen.text2,
                minHeight: 22,
              }}
            >
              {online ? '' : 'Offline vorgemerkt'}
            </span>
          </Flex>
          {/* Die Hülle misst, wann das Band unter die Kante rollt (Kurzzeile, LLH-1504). */}
          <div ref={kurzzeile.bandRef}>
            <Kennzahlenband
              alsInhalt
              beschriftung={`Deckung ${zf.bezeichnung}`}
              // Bedarf, ausgegeben und fehlt möglichst in einer Zeile: zwei Zeilen kosteten bei
              // 390 × 700 so viel Höhe, dass die Ansicht rollen müsste und der Kopf aus dem Bild
              // ginge (LLH-1294). Wo die Zelle für eine vierstellige Zahl zu schmal wird, bricht das
              // Band um, statt überzulaufen.
              zellenbreite={KENNZAHL_ZELLE_MIN[dichte]}
              isRandlos
            >
              {/* „Bedarf“ wie an der Karte und in der Erfassung (LLH-2419 V3), nie „Soll“. */}
              <Kennzahl titel="Bedarf" wert={zf.bedarf.gesamt} einheit="EP" />
              <Kennzahl titel="Ausgegeben" wert={zf.ausgegeben.gesamt} einheit="EP" />
              <Kennzahl
                titel="Fehlt"
                wert={zf.fehlmenge.gesamt}
                einheit="EP"
                ton={FEHLT_TON[stufe]}
              />
            </Kennzahlenband>
          </div>
          <div style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}>
            <Aufgliederung
              titel="Ausgabe"
              hoehe={8}
              segmente={[
                { label: 'ausgegeben', wert: zf.ausgegeben.gesamt, farbe: ausgegebenFarbe },
                { label: 'Sammlung', wert: sammlung.menge, farbe: rollen.gedaempft },
                { label: 'ausstehend', wert: ausstehendMenge, farbe: rollen.linieStark },
                { label: 'Rest', wert: rest, farbe: rollen.flaeche3 },
              ]}
              legende={
                // Feste Zeilenzahl: schmal zwei Zeilen, sonst eine; jede bricht nie um. Eine
                // Stelle mehr bei Sammlung oder Rest ändert so nie die Höhe des Kopfs.
                <>
                  <span style={{ ...einzeilig, display: istSchmal ? 'block' : 'inline' }}>
                    <Kette>
                      ausgegeben {zf.ausgegeben.gesamt} · Sammlung {sammlung.menge}
                    </Kette>
                  </span>
                  {istSchmal ? null : <Kette>{' · '}</Kette>}
                  <span style={{ ...einzeilig, display: istSchmal ? 'block' : 'inline' }}>
                    <Kette>
                      ausstehend {ausstehendMenge} · Rest {rest}
                    </Kette>
                  </span>
                </>
              }
            />
          </div>
          {/* Stellenwahl (LLH-1040); ohne wählbare Stelle bleibt der Platz leer. Die Zeile bricht
              nicht um: die Wahl nimmt den Rest, das Ist steht fest daneben. Am gebundenen Gerät
              (LLH-1048) steht statt der Wahl die eigene Stelle als Text. */}
          <div data-lfh="ausgabe-stelle">
            {(feste != null || waehlbar.length > 0) && (
              <Flex
                align="center"
                gap={token.marginSM}
                style={{
                  paddingBlock: token.paddingSM,
                  paddingInline: token.padding,
                  borderBlockStart: `1px solid ${rollen.flaeche2}`,
                }}
              >
                {feste ? (
                  <span
                    data-lfh="ausgabe-stelle-fest"
                    title={feste.bezeichnung}
                    style={{ ...einzeilig, flex: '1 1 0', minWidth: 0 }}
                  >
                    <span style={{ color: rollen.text2 }}>Stelle </span>
                    <strong>{feste.bezeichnung}</strong>
                  </span>
                ) : (
                  <Select<number | 'ohne'>
                    aria-label="Stelle"
                    value={gewaehlteStelle ?? 'ohne'}
                    disabled={tastenGesperrt}
                    onChange={(v) => selectStelle(v === 'ohne' ? null : v)}
                    options={[
                      { value: 'ohne', label: 'ohne Stelle' },
                      ...waehlbar.map((st) => ({ value: st.id, label: st.bezeichnung })),
                    ]}
                    style={{ flex: '1 1 0', minWidth: 0 }}
                  />
                )}
                {gewaehlteStelle != null && (
                  <span
                    data-lfh="ausgabe-stelle-ist"
                    style={{ ...einzeilig, flex: 'none', color: rollen.text2 }}
                  >
                    an der Stelle{' '}
                    <span style={{ ...monoStil('mono', 500), color: rollen.text }}>
                      {zf.je_stelle.find((e) => e.stelle_id === gewaehlteStelle)?.ausgegeben
                        .gesamt ?? 0}{' '}
                      EP
                    </span>
                  </span>
                )}
              </Flex>
            )}
          </div>
          {/* Empfänger (LLH-1055, LLH-1295); ohne Einheiten, Abschnitte und offene
              Betreuungsstellen bleibt der Platz leer. Die Wahl
              nimmt den Rest der Zeile, „+n“ steht fest daneben. */}
          <div data-lfh="ausgabe-empfaenger">
            {hatEmpfaenger && (
              <Flex
                align="center"
                gap={token.marginSM}
                style={{
                  paddingBlock: token.paddingSM,
                  paddingInline: token.padding,
                  borderBlockStart: `1px solid ${rollen.flaeche2}`,
                }}
              >
                <Select<string>
                  aria-label="Empfänger"
                  value={empfaengerSchluessel(gewaehlterEmpfaenger)}
                  disabled={tastenGesperrt}
                  onChange={(v) => selectEmpfaenger(parseEmpfaengerSchluessel(v))}
                  options={[
                    { value: OHNE_EMPFAENGER, label: 'ohne Empfänger' },
                    ...empfaengerOptionen(empfaengerListe, { aufgeloeste: false, stand }),
                  ]}
                  style={{ flex: '1 1 0', minWidth: 0 }}
                />
                {empfaengerEinheit && staerke != null && (
                  <Button
                    data-lfh="zaehltaste-staerke"
                    style={{ ...uebrige, flex: 'none' }}
                    aria-label={`Stärke zählen: ${staerke} EP an ${empfaengerEinheit.name}`}
                    disabled={tastenGesperrt}
                    aria-describedby={beschrieben(tastenGesperrt)}
                    onClick={() => sammlung.tippe(staerke)}
                  >
                    +{staerke}
                  </Button>
                )}
              </Flex>
            )}
          </div>
        </section>

        {/* ── Sonderkost ───────────────────────────────────────────────────────────── */}
        <section aria-label="Sonderkost" data-lfh="ausgabe-sonderkost">
          <div
            // Schmal stehen die Kostformen untereinander, gleich breit und links bündig; das Menü
            // weiterer Kostformen steht rechts neben der letzten (LLH-1504). Breit in einer Reihe.
            style={
              istSchmal
                ? {
                    display: 'grid',
                    gridTemplateColumns: hatWeitereKostform
                      ? 'minmax(0, 1fr) auto'
                      : 'minmax(0, 1fr)',
                    gap: abstand,
                    alignItems: 'center',
                  }
                : { display: 'flex', flexWrap: 'wrap', gap: abstand, alignItems: 'center' }
            }
          >
            {mitBedarf.map((k) => {
              const n = sammlung.sonderkost[k];
              const fehlt = zf.fehlmenge.sonderkost[k];
              return (
                <Button
                  key={k}
                  data-kostform={k}
                  // Der Name in einem Zug: Ist/Bedarf, Fehlmenge und Sammlung der Kostform.
                  aria-label={[
                    `${KOSTFORM_LABEL[k]} ${zf.ausgegeben.sonderkost[k]}/${zf.bedarf.sonderkost[k]}`,
                    fehlt > 0 ? `fehlt ${fehlt}` : null,
                    n > 0 ? `+ ${n}` : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    ...uebrige,
                    height: 'auto',
                    // Schmal darf ein langer Name umbrechen, statt in die Menüspalte zu ragen.
                    ...(istSchmal
                      ? {
                          gridColumn: 1,
                          justifyContent: 'flex-start',
                          whiteSpace: 'normal',
                          textAlign: 'start',
                          // Passen die Zahlen nicht neben den Namen, stehen sie in einer eigenen
                          // Zeile; ihr Platz ist fest, die Entscheidung also auch.
                          flexWrap: 'wrap',
                        }
                      : {}),
                  }}
                  disabled={tastenGesperrt}
                  aria-describedby={beschrieben(tastenGesperrt)}
                  onClick={() => sammlung.tippe(1, k)}
                >
                  <span>{KOSTFORM_LABEL[k]}</span>{' '}
                  {/* Die Zahlen stehen auf festem Platz, bemessen an den Stellen des Bedarfs: eine
                      Buchung („fehlt“ sinkt oder entfällt, ausgegeben wächst) ändert weder die
                      Breite noch, wo der Name schmal umbricht, also auch keine Höhe (LLH-1504).
                      Ausgegeben darf den Bedarf übersteigen: sein Platz hält eine Stelle mehr, also
                      bis zum Zehnfachen des Bedarfs. Reicht die Taste nicht für alle drei Plätze
                      (vierstelliger Bedarf, Handschuh, 320 px), brechen sie einzeln um. */}
                  <span
                    data-lfh="sonderkost-zahlen"
                    style={{
                      display: 'inline-flex',
                      flexWrap: 'wrap',
                      alignItems: 'baseline',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                      maxWidth: '100%',
                    }}
                  >
                    <span
                      style={{
                        ...monoStil('mono'),
                        display: 'inline-block',
                        minWidth: `${
                          Math.max(
                            ziffern(zf.bedarf.sonderkost[k]) + 1,
                            ziffern(zf.ausgegeben.sonderkost[k]),
                          ) +
                          1 +
                          ziffern(zf.bedarf.sonderkost[k])
                        }ch`,
                      }}
                    >
                      {zf.ausgegeben.sonderkost[k]}/{zf.bedarf.sonderkost[k]}
                    </span>
                    <span
                      style={{
                        // „fehlt 3“ trägt ein Wort: Textschrift (ADR-0094).
                        ...schriftStil('textKlein'),
                        fontWeight: 500,
                        fontVariantNumeric: 'tabular-nums',
                        display: 'inline-block',
                        minWidth: `${ziffern(zf.bedarf.sonderkost[k]) + 6}ch`,
                        marginInlineStart: '1ch',
                        visibility: fehlt > 0 ? 'visible' : 'hidden',
                      }}
                    >
                      fehlt {fehlt}
                    </span>
                    {/* Fester Platz für „+ n“: ein Tipp verbreitert die Taste nicht. Leer steht
                        ein unsichtbarer Platzhalter darin, damit der Platz auch allein in seiner
                        Zeile eine Zeile hoch ist und der erste Tipp die Taste nicht wachsen lässt. */}
                    <span
                      data-lfh="sonderkost-sammlung"
                      style={{
                        ...monoStil('monoKlein', 500),
                        display: 'inline-block',
                        minWidth: '5ch',
                        visibility: n > 0 ? 'visible' : 'hidden',
                      }}
                    >
                      {n > 0 ? ` + ${n}` : ' + 0'}
                    </span>
                  </span>
                </Button>
              );
            })}
            {hatWeitereKostform && (
              <div
                style={
                  istSchmal
                    ? {
                        gridColumn: mitBedarf.length > 0 ? 2 : 1,
                        gridRow: Math.max(1, mitBedarf.length),
                      }
                    : { display: 'contents' }
                }
              >
                {/* Eine Auswahl, kein Menü eines Datensatzes: der Zählschirm hat bewusst kein
                    Kontextmenü (Spec `datensatz-aktionsmenue`, „Ein Zählschirm hat kein
                    Kontextmenü“, LLH-1598). */}
                <MenueAusloeser<Kostform>
                  eintraege={ohneBedarf.map((k) => ({ key: k, label: KOSTFORM_LABEL[k] }))}
                  zugaenglicherName="Weitere Kostform …"
                  gesperrt={tastenGesperrt}
                  onWahl={(k) => sammlung.tippe(1, k)}
                />
              </div>
            )}
          </div>
        </section>

        {/* ── Ablehnungen: unter den Sonderkost-Tasten, damit sie keine Taste verschieben (D6):
             die eines Bündels bis zum nächsten Abschluss, die einer Rücknahme aus dem Hinweis
             „Rückgängig“ bis zur nächsten Rücknahme. Die Hülle trägt keine eigene Box: leer
             kostete sie sonst einen zweiten Abstand der Spalte, und am Gerät bei 390 × 700 rollte
             die Ansicht um diese Pixel (LLH-1294 mit dem festen Bannerplatz aus LLH-1292). ── */}
        <div data-lfh="ausgabe-ablehnung" style={{ display: 'contents' }}>
          <SpeicherFehler
            fehler={nachtrag.ruecknahmeFehler}
            titel="Nicht zurückgenommen"
            fallback="Rücknahme fehlgeschlagen"
          />
          {sammlung.ablehnung && (
            <SpeicherFehler
              fehler={sammlung.ablehnung.fehler}
              titel={`Nicht gebucht: ${sammlung.ablehnung.buendel.menge} EP${davon(sammlung.ablehnung.buendel)}`}
              fallback="Buchung fehlgeschlagen"
            />
          )}
        </div>

        {/* ── Stand der Einheiten (LLH-1055), eingeklappt wie an der Karte (LLH-2419 V4) ──── */}
        {empfaengerListe.einheiten.length > 0 && (
          <Collapse
            ghost
            data-lfh="ausgabe-einheiten"
            items={[
              {
                key: 'einheiten',
                label: <KopfKette>{standKopf(stand, ohneEmpfaengerMenge(zf))}</KopfKette>,
                children: (
                  <EmpfaengerStand
                    zeitfenster={zf}
                    empfaenger={empfaengerListe}
                    ausstehend={vorgemerkteDaten}
                    ueberschrift="h2"
                  />
                ),
              },
            ]}
          />
        )}

        {/* ── Letzte Buchungen (D6) ───────────────────────────────────────────────── */}
        <section aria-labelledby={`${grundId}-letzte`} style={{ flex: '1 0 auto' }}>
          <div data-lfh="ausgabe-letzte-flaeche" {...flaeche}>
            {/* Der Banner steht im Kopf, an einem Platz fester Höhe: über der Liste schöbe er selbst
              die Zeilen unter dem Finger (wie `BrDetailPage`). */}
            <Flex
              align="center"
              justify="space-between"
              gap={token.marginSM}
              style={{ minHeight: token.controlHeight }}
            >
              <Augenbraue als="h2" id={`${grundId}-letzte`}>
                Letzte Buchungen
              </Augenbraue>
              {(wartend > 0 || ausgabenZufluss.umgeordnet) && (
                <Sammelbanner
                  aktion={{ label: 'anzeigen', onKlick: ausgabenZufluss.gibFrei }}
                  kurz={sammelbannerKurz(wartend, ausgabenZufluss.umgeordnet)}
                >
                  {zuflussText(
                    wartend,
                    ['neue Buchung', 'neue Buchungen'],
                    ausgabenZufluss.umgeordnet,
                  )}
                </Sammelbanner>
              )}
            </Flex>
            <ul data-lfh="ausgabe-letzte" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {zeilenAusstehend.map((v) => {
                const d = v.aktion.daten;
                const sk = sonderkostText(sonderkostVoll(d.sonderkost));
                return (
                  <Zeitachseneintrag
                    key={v.antrag ? `antrag-${v.antrag.id}` : `ausstehend-${v.id ?? d.client_id}`}
                    als="li"
                    data-lfh="ausgabe-zeile-ausstehend"
                    zeit={d.zeitpunkt_at ? uhrzeit(d.zeitpunkt_at, konventionen) : ''}
                    // Ein Antrag am Spiegel (LLH-1492) steht wie Vorgemerktes.
                    typwort={v.antrag ? 'beantragt' : 'ausstehend'}
                  >
                    <span style={{ color: rollen.text2 }}>
                      <Kette>
                        <span style={monoStil('mono', 500)}>{d.menge} EP</span>
                        {d.verpflegungsstelle_id != null && (
                          <>
                            {' · '}
                            <Wortlaut>{stellenName(d.verpflegungsstelle_id, stellen)}</Wortlaut>
                          </>
                        )}
                        {empfaengerText(d, empfaengerListe) && (
                          <>
                            {' · '}
                            <Wortlaut>{empfaengerText(d, empfaengerListe)}</Wortlaut>
                          </>
                        )}
                        {sk ? ` · ${sk}` : ''}
                      </Kette>
                    </span>
                  </Zeitachseneintrag>
                );
              })}
              {zeilenServer.map((a) => {
                const zurueck = a.zurueckgenommen_at != null;
                const uhr = uhrzeit(a.zeitpunkt_at, konventionen);
                const sk = sonderkostText(a.sonderkost);
                return (
                  <Zeitachseneintrag
                    key={a.id}
                    als="li"
                    data-lfh="ausgabe-zeile"
                    data-zurueckgenommen={zurueck ? 'true' : undefined}
                    zeit={uhr}
                    typwort={zurueck ? 'zurückgenommen' : 'Ausgabe'}
                    aktionen={
                      darfSchreiben && !zurueck ? (
                        <Button
                          aria-label={`Zurücknehmen: Ausgabe ${a.menge} EP um ${uhr}`}
                          onClick={() => {
                            ruecknahmeMut.reset();
                            setDialog({ art: 'ruecknahme', ausgabe: a });
                          }}
                        >
                          Zurücknehmen
                        </Button>
                      ) : undefined
                    }
                  >
                    <span style={{ textDecoration: zurueck ? 'line-through' : undefined }}>
                      <Kette>
                        <span style={monoStil('mono', 500)}>{a.menge} EP</span>
                        {a.verpflegungsstelle_id != null && (
                          <>
                            {' · '}
                            <Wortlaut>{stellenName(a.verpflegungsstelle_id, stellen)}</Wortlaut>
                          </>
                        )}
                        {empfaengerText(a, empfaengerListe) && (
                          <>
                            {' · '}
                            <Wortlaut>{empfaengerText(a, empfaengerListe)}</Wortlaut>
                          </>
                        )}
                        {sk ? ` · ${sk}` : ''}
                      </Kette>
                    </span>
                  </Zeitachseneintrag>
                );
              })}
            </ul>
            {aeltere > 0 && (
              <div style={{ paddingBlock: token.paddingSM }}>
                <SprungKnopf to={verpflegungPfad}>
                  {aeltere === 1 ? '1 ältere Ausgabe' : `${aeltere} ältere Ausgaben`}
                </SprungKnopf>
              </div>
            )}
          </div>
        </section>

        {/* ── Tastenfeld am unteren Rand (D9, D10) ─────────────────────────────────── */}
        <div
          ref={tastenRef}
          data-lfh="zaehltasten"
          style={{
            position: 'sticky',
            // An der Kante des Bildlaufs, in der Gerätehülle unter der Polsterung des `main`
            // hindurch: sonst schiene die Liste in einem Streifen unter dem Feld durch (LLH-1504).
            bottom: `var(${REST_KANTE_VAR}, 0px)`,
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: token.marginXS,
            paddingBlockStart: token.paddingSM,
            // Die Ansicht reicht über die Polsterung unten bis an die Kante (`useRestHoehe`); die
            // Polsterung kommt hier zurück, die Tasten stehen nicht an der Kante.
            paddingBlockEnd: `calc(${token.paddingSM}px + var(${REST_UNTEN_VAR}, 0px))`,
            // Seitlich über die Seitenpolsterung bis an den Rand, wie die Gerätenavigation darunter;
            // die Tasten stehen so breit wie zuvor.
            marginInline: 'calc(-1 * var(--lfh-seiten-polsterung, 0px))',
            paddingInline: 'var(--lfh-seiten-polsterung, 0px)',
            background: rollen.paneel,
            borderBlockStart: `1px solid ${rollen.linie}`,
          }}
        >
          {/* Der Grund gesperrter Tasten, sichtbar und als Beschreibung (LFH-966); fester Platz:
              18 px tragen eine Zeile der festen 12-px-Schrift in jeder Dichte, so verschiebt das
              Verschwinden des Grunds beim ersten Tipp keine Taste. */}
          <div
            id={grundId}
            data-lfh="zaehltasten-grund"
            style={{ ...schriftStil('textKlein'), color: rollen.text2, minHeight: 18 }}
          >
            {grundText}
          </div>
          <Flex wrap gap={abstand} justify="flex-end" align="flex-end">
            <Flex wrap gap={abstand} style={istSchmal ? { width: '100%' } : undefined}>
              <Button
                style={uebrige}
                disabled={zuruckGesperrt}
                aria-describedby={beschrieben(zuruckGesperrt)}
                onClick={sammlung.nimmZurueck}
              >
                −1
              </Button>
              <Button
                style={uebrige}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => {
                  // Vorbelegt mit der Stärke der gewählten Einheit, überschreibbar (LLH-1055).
                  mengeForm.setFieldsValue({
                    menge: staerke != null && staerke <= sammlung.platz ? staerke : undefined,
                  });
                  setDialog({ art: 'menge' });
                }}
              >
                Menge …
              </Button>
              <Button
                style={uebrige}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => sammlung.tippe(5)}
              >
                +5
              </Button>
              <Button
                style={uebrige}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => sammlung.tippe(10)}
              >
                +10
              </Button>
            </Flex>
            {/* Die Sammelzeile steht in der Reihe von „+1“ (LLH-1794): gerollt bleiben Zählerstand
                und „Buchen“ im Bild, und die Reihe kostet keine eigene Höhe. Sie steht immer, auch
                leer: „Sammlung 0“, „Buchen“ gesperrt (D3). Links zwei feste, einzeilige Zeilen
                (Menge und ausstehend; Sonderkost der Sammlung, leer mit reservierter Höhe) in
                fester Breite: ein wachsender Text kürzt sich, statt Tasten zu schieben. */}
            <Flex
              data-lfh="zaehltasten-buchreihe"
              gap={abstand}
              align="center"
              style={istSchmal ? { width: '100%' } : undefined}
            >
              <div
                data-lfh="ausgabe-sammlung"
                style={
                  istSchmal
                    ? { flex: '1 1 0', minWidth: 0 }
                    : { flex: '0 0 auto', width: '16em', minWidth: 0 }
                }
              >
                <div data-lfh="sammlung-zustand" style={einzeilig}>
                  {sammlung.menge > 0 ? (
                    <>
                      <span data-lfh="sammlung-menge" style={sammelZahlStil}>
                        {sammlung.menge}
                      </span>{' '}
                      EP gezählt
                    </>
                  ) : zuletzt ? (
                    <span data-lfh="sammlung-zuletzt" style={{ color: rollen.text2 }}>
                      <span style={{ ...sammelZahlStil, color: rollen.text }}>{zuletzt.menge}</span>{' '}
                      EP {zuletzt.art}
                      {zuletztZeit ? ` ${uhrzeit(zuletztZeit, konventionen)}` : ''}
                    </span>
                  ) : (
                    <span style={{ color: rollen.text2 }}>nichts gezählt</span>
                  )}
                  {ausstehendMenge > 0 && (
                    <span
                      data-lfh="ausgabe-ausstehend"
                      style={{
                        ...schriftStil('textKlein'),
                        fontVariantNumeric: 'tabular-nums',
                        color: rollen.text2,
                        marginInlineStart: token.marginXS,
                      }}
                    >
                      + {ausstehendMenge} ausstehend
                    </span>
                  )}
                </div>
                {/* Ruhe bis zum Selbstbuchen: fester Platz von 2 px, sichtbar nur bei offener
                    Sammlung; ein Tipp startet sie neu (`key`). */}
                <div
                  key={sammlung.faellig ?? 'ruhe'}
                  aria-hidden="true"
                  data-lfh="sammlung-ruhe"
                  className={sammlung.faellig == null ? undefined : 'lfh-ruheleiste'}
                  style={{
                    height: 2,
                    background: rollen.bedien,
                    animationDuration: `${ruheDauer}ms`,
                    visibility: sammlung.offen ? 'visible' : 'hidden',
                  }}
                />
                <div
                  data-lfh="sammlung-sonderkost"
                  title={sammelZeile || undefined}
                  style={{
                    ...einzeilig,
                    ...schriftStil('textKlein'),
                    fontVariantNumeric: 'tabular-nums',
                    color: rollen.text2,
                  }}
                >
                  {/* Leer ein geschütztes Leerzeichen: die Zeile behält ihre Höhe. */}
                  {sammelZeile || ' '}
                </div>
              </div>
              <Button
                style={{ ...uebrige, flex: 'none' }}
                disabled={zuruckGesperrt}
                aria-describedby={beschrieben(zuruckGesperrt)}
                onClick={sammlung.buchen}
              >
                Buchen
              </Button>
              <Button
                type="primary"
                data-lfh="zaehltaste-plus1"
                style={{
                  ...zaehltasteStil(token, 'plus1'),
                  ...(istSchmal ? { flex: '1 1 0' } : {}),
                  // „+1“ ist die Haupttaste: groß wie ein Datenwert der Paneelzeilen (22 px).
                  ...schriftStil('datenwertKlein'),
                }}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => sammlung.tippe(1)}
              >
                +1
              </Button>
            </Flex>
          </Flex>
        </div>
      </div>

      {dialog?.art === 'menge' && (
        <ErfassungsModal<{ menge: number }>
          offen
          titel="Menge zählen"
          form={mengeForm}
          erfassenText="Zählen"
          onErfassen={(w) => {
            sammlung.tippe(w.menge);
            return Promise.resolve();
          }}
          onFertig={() => setDialog(null)}
          onAbbrechen={() => setDialog(null)}
        >
          <Feld<{ menge: number }>
            name="menge"
            label="Menge (EP)"
            rules={[
              pflicht('Menge'),
              {
                type: 'number',
                max: sammlung.platz,
                message: `Höchstens ${sammlung.platz} EP`,
              },
            ]}
          >
            <MengenFeld beschriftung="Menge (EP)" />
          </Feld>
        </ErfassungsModal>
      )}
      {dialog?.art === 'nachtragen' && (
        <AusgabeDialog
          einsatzId={einsatzId}
          zeitfenster={zf}
          nachforderungen={nachforderung.optionen}
          stellen={stellen}
          festeStelle={feste}
          empfaenger={empfaengerListe}
          laeuft={nachtrag.laeuft}
          fehler={nachtrag.fehler}
          onErfassen={(body) => nachtrag.nachtragen(zf as VerpflegungZeitfenster, body)}
          onSchliessen={() => setDialog(null)}
        />
      )}
      {dialog?.art === 'ruecknahme' && (
        <RuecknahmeDialog
          ausgabe={dialog.ausgabe}
          zeitfenster={zf}
          laeuft={ruecknahmeMut.isPending}
          fehler={ruecknahmeMut.error}
          onBestaetigen={() => ruecknahmeMut.mutate(dialog.ausgabe.id)}
          onSchliessen={() => setDialog(null)}
        />
      )}
    </EinsatzSeite>
  );
}

/** Anzahl der Dezimalstellen einer nicht negativen Ganzzahl (für feste Zahlenplätze). */
function ziffern(n: number): number {
  return String(Math.max(0, Math.trunc(n))).length;
}
