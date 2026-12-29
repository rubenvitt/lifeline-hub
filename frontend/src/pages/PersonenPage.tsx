import { IconKreuz, IconLupe, IconPersonPlus } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { Alert, App, Breadcrumb, Button, Checkbox, Flex, type InputRef } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import {
  lagekartePfad,
  parseUhsAufnahmeAuftrag,
  anmeldelisteDruckPfad,
  passListeDruckPfad,
  personDetailPfad,
  personenDruckPfad,
  unfallhilfsstellenListePfad,
} from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { isNichtGeladen } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import { darfBeantragen, darfImEinsatzSchreiben, hatRecht } from '../einsatz/schreibrecht';
import { useAuth } from '../auth/AuthContext';
import {
  loadPassListeExport,
  ladePersonenExport,
  listePersonen,
  registrierAnzeige,
  schlageAbgleichVor,
  type PersonAnlegenEingabe,
} from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import { listeUhs } from '../api/einsatzUhs';
import Datensicht, { spaltenFuer } from '../components/Datensicht';
import { druckansichtNebenweg } from '../components/druck/useDruckNebenwege';
import EinsatzSeite, { useNebenwegeImMenue } from '../components/EinsatzSeite';
import { useViewport } from '../components/useViewport';
import {
  countEinschraenkungen,
  GesetzteWahlen,
  type GesetzteWahl,
} from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import FilterKnopf from '../components/FilterKnopf';
import { Segmentleiste, Stapel, useRollen } from '../components/instrument';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { SeitenFehler, SeitenSkeleton, SeitenStandVeraltet } from '../components/SeitenZustand';
import type { Person, Sichtungskategorie } from '../api/types';
import { SK_META, personSichtung } from '../personen/personMeta';
import {
  abgleichSpalten,
  nameText,
  personenKarte,
  personenSpalten,
  vorgemerktJePerson,
  zeilenMenueEintraege,
  zeilenMenueName,
  type PersonenAbschnitt,
  type PersonenSpaltenKey,
  type PersonZeilenAktion,
  type UhsZeilenAktion,
} from '../personen/personenSpalten';
import { UhsZuweisenDialog } from '../personen/ZuweisungsDialoge';
import { useUhsAustragen } from '../personen/useUhsAustragen';
import { mitSpaltenJeKontext, useListenGedaechtnis } from '../components/listenGedaechtnis';
import type { MaskenVorbelegung } from '../personen/personBefehl';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import {
  FILTER_OPTIONEN,
  filterPersonen,
  gefundenePersonen,
  sichtFilterZahl,
  sichtFuerNeuePerson,
  type PersonenAnsicht,
  type PersonenFilter,
  type PersonenSicht,
} from '../personen/personenFilter';
import { usePersonenSicht } from '../personen/usePersonenSicht';
import { istAbgeschlossen } from '../personen/personenBilanz';
import AbgleichVorschlagModal from '../personen/AbgleichVorschlagModal';
import PersonErfassungModal, { type ErfassungsModus } from '../personen/PersonErfassungModal';
import LeichterFallModal, { LEICHTER_FALL_TITEL } from '../personen/LeichterFallModal';
import BetroffeneZeile from '../personen/BetroffeneZeile';
import BetroffenenSeitenleiste from '../personen/BetroffenenSeitenleiste';
import Sichtungszeile from '../personen/Sichtungszeile';
import Sichtungsboard from '../personen/Sichtungsboard';
import AnmeldeAnsicht from '../personen/AnmeldeAnsicht';
import ListenzugriffeDrawer from '../personen/ListenzugriffeDrawer';
import PassListeDialog from '../personen/PassListeDialog';
import type { ZeilenRueckmeldung } from '../personen/ZeilenSichtung';
import VerbleibErfassung from '../personen/VerbleibErfassung';
import { UebergabeDialog } from '../personen/UebergabeQuittieren';
import SichtungDialog from '../personen/SichtungDialog';
import {
  useModulFreigaben,
  useSprungSperre,
  useSprungSperreStand,
} from '../einsatz/useSprungSperre';
import { useDichte } from '../theme/ThemeModeProvider';
import { dichten } from '../theme/tokens';
import { erfassePersonOfflineFaehig } from '../offline/schreiben';
import { useVorgemerktePersonEintraege } from '../offline/useVorgemerkteSchreibaktionen';
import {
  beobachteOfflinePersonQuittungen,
  OFFLINE_SCHREIBAKTION_GESENDET_EVENT,
  type OfflineSchreibaktionGesendet,
} from '../offline/ereignisse';
import {
  personErfassungsQuittungEntfernen,
  personErfassungsQuittungenLaden,
} from '../offline/queue';
import { useFrischAngelegt } from '../components/useFrischAngelegt';
import { useCsvExport } from '../components/useCsvExport';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { useHalteQuellen } from '../components/useHalteQuellen';
import { einsatzRechteGrund, zielmodulGrund } from '../components/nurAnsicht';
import { istKeyFreigegeben, modulName } from '../einsatz/modulRegistry';
import { vorgemerktText } from '../offline/vorgemerktText';
import { aktuelleSpeicherKennung } from '../auth/identitaet';

/**
 * Betroffene: das Formular wird zur Zeile.
 *
 * ── Aufbau ──
 *
 * - Seitenkopf: Titel „Betroffene", Mono-Meta „n gesamt", rechts die Ansicht als Segmentleiste
 *   („Zeilen" / „Sichtungsraster" / „Karte" / „Anmeldung"), die eine Maske „Betroffene
 *   erfassen" und „Vermisst melden"; Drucken, CSV und Listenzugriffe als Nebenwege (`weitere`, unter `md` gebündelt). Die Karte
 *   (`personen/BetroffeneKarte.tsx`) zeigt die Fundort-Koordinaten und nennt, wie viele ohne
 *   Koordinate fehlen; sie lädt per `React.lazy` erst bei Wahl. Ein UHS-Bezug im Meta fehlt — die
 *   Liste ist einsatzweit.
 * - Schnellerfassungszeile `/person` (`personen/BetroffeneZeile.tsx`): eine Eingabe, die per Kürzel
 *   parst und über dieselbe offlinefähige Mutation anlegt wie die Maske.
 * - Unter `xl` die Sichtungszeile (`personen/Sichtungszeile.tsx`) über dem Statusfilter: die
 *   Seitenleiste steht dort unter allen Zeilen, die Lagezahl gehört in den ersten Bildschirm.
 * - Statusfilter als zweite Leiste (Erfasst/Vermisst/Betroffen/Verstorben/Alle; „Patienten" ist im
 *   Sichtungsraster aufgegangen) und die Tabelle über `Datensicht`.
 * - Zeilenaktionen (LLH-1130, Spec `betroffene-lagedaten`): die Sichtungszelle öffnet die
 *   Nachsichtung im Popover, die leere Verbleib-Zelle „Verbleib erfassen“, das Zeilenmenü (unter
 *   `md` im Kartenfuß) „Sichten“, „Verbleib erfassen“ und „Auf Lagekarte verorten“. Offenes
 *   Popover, Menü oder Dialog hält die Liste (`halten`); ohne Schreibrecht „Nur Ansicht · Grund“.
 * - Seitenleiste 268 px ab `xl` (Sichtungsbild, Verbleib, Offene Felder), darunter gestapelt unter
 *   der Liste.
 *
 * Die Maske (`AufnahmeFelder` im Modal, Route `/personen/aufnahme`) bleibt der vollständige Weg —
 * mit Namen, Notiz, Melder und Vermisst-Meldung.
 */

const SEITENLEISTE_BREITE = 268;

/**
 * Was das Listengedächtnis beim Aufbau der Seite prüft (LLH-1096, Herleitung in `FahrzeugePage.tsx`):
 * das Register selbst, ohne Bedienung, denn Sortier- und Filterachsen hängen an keinen Daten. Nur
 * der Abschnitt nimmt seine Werte aus den Zeilen und steht hinter der Freigabe der Abschnitte
 * (`ausDaten`).
 */
const GEDAECHTNIS_SPALTEN = personenSpalten(() => undefined);
const GEDAECHTNIS_AUS_DATEN: readonly PersonenSpaltenKey[] = ['abschnitt'];
/** Ohne Abgleich: eine feste leere Menge, damit die gemerkten Spalten stehen bleiben. */
const KEINE_GEFUNDENEN: readonly Person[] = [];

/**
 * Spaltenvorgabe je Statusreiter (LLH-2420, B3): was ein Reiter zeigt, ohne Querrollen am Fükw.
 * Die Spalte „PZC“ (LLH-2550) ist überall aus; einen Reiter „transportbereit“ gibt es nicht.
 * „Spalten“ ändert sie je Reiter und merkt sich die Wahl (`mitSpaltenJeKontext`). Den Status
 * nennt die Personenzelle als Marke, sobald er nicht „betroffen“ ist.
 */
const SPALTEN_AUS_JE_REITER: Record<PersonenFilter, readonly PersonenSpaltenKey[]> = {
  alle: ['status', 'fundort', 'transport', 'pzc', 'vermerk', 'abschnitt'],
  betroffen: ['status', 'fundort', 'transport', 'pzc', 'vermerk', 'abschnitt'],
  erfasst: ['zustand', 'status', 'verbleib', 'transport', 'pzc', 'vermerk', 'abschnitt'],
  vermisst: ['sk', 'zustand', 'status', 'verbleib', 'transport', 'pzc', 'abschnitt'],
  verstorben: ['sk', 'zustand', 'status', 'transport', 'pzc', 'vermerk', 'abschnitt'],
};
/** Die Schlüssel, die eine gemerkte Spaltenwahl je Reiter tragen darf. */
const BEKANNTE_SPALTEN: ReadonlySet<string> = new Set([
  ...GEDAECHTNIS_SPALTEN.flatMap((s) => (typeof s.key === 'string' ? [s.key] : [])),
  ...GEDAECHTNIS_AUS_DATEN,
  'abgleich',
]);

/** Wahlfläche hinter „Filter (n)“ am Handschirm (`aria-controls`). */
const FILTERFLAECHE_ID = 'betroffene-wahlen';

const ANSICHT_OPTIONEN = [
  { wert: 'zeilen', label: 'Zeilen' },
  { wert: 'raster', label: 'Sichtungsraster' },
  { wert: 'karte', label: 'Karte' },
  // Die Patienten für die Leitstelle (LLH-2552), mit eigener Druckansicht „Anmeldeliste“.
  { wert: 'anmeldung', label: 'Anmeldung' },
] as const satisfies readonly { wert: PersonenAnsicht; label: string }[];

/** Eigenes Bündel: MapLibre lädt erst, wenn „Karte" gewählt ist. */
const BetroffeneKarte = lazy(() => import('../personen/BetroffeneKarte'));

type Sicht = PersonenSicht;
/** Quittung der Erfassungszeile — aus der Antwort, oder die gesendeten Werte als „vorgemerkt". */
type ZeilenQuittung =
  | { art: 'gesendet'; person: Person }
  | { art: 'vorgemerkt'; name: string | null; sichtung?: Sichtungskategorie; vermisst?: boolean };
type ErfassungsQuittung = {
  typ: 'success' | 'warning' | 'info';
  text: string;
  benutzerId: number;
  /** Erst beim expliziten Schließen in einem sichtbaren Dokument quittieren;
   * bis dahin schützt IndexedDB gegen Unmount, Reload und Cross-Tab-Rennen. */
  persistenzClientIds?: string[];
};

function ZuletztText({ q }: { q: ZeilenQuittung }) {
  if (q.art === 'vorgemerkt') {
    return (
      <>
        Zuletzt: offline vorgemerkt{q.name ? ` · ${q.name}` : ''}
        {q.sichtung ? ` · ${SK_META[q.sichtung].label}` : ''}
        {q.vermisst ? ' · vermisst' : ''}
      </>
    );
  }
  const p = q.person;
  const sk = personSichtung(p.aktuelle_sichtung);
  return (
    <>
      Zuletzt: <ZeitAnzeige wert={p.erfasst_at} rolle="kurz" /> {registrierAnzeige(p.registrier_nr)}
      {nameText(p) ? ` ${nameText(p)}` : ''}
      {sk ? ` · ${SK_META[sk].label}` : ''}
      {/* Aus `>verm` (LLH-2302): der Status sagt, dass die Zeile keine angetroffene Person ist. */}
      {p.status === 'vermisst' ? ' · vermisst' : ''}
    </>
  );
}

export default function PersonenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const navigate = useNavigate();
  const { rollen, token } = useRollen();
  const { abBreite, istSchmal } = useViewport();
  // Am Handschirm stehen Ansicht und Filter hinter „Filter (n)“ (LLH-1786, Change
  // `z137bgm5-seitenkopf-einzeilig` D5); der Zustand offen/zu ist flüchtig.
  const [filterOffen, setFilterOffen] = useState(false);
  const [listenFilterZahl, setListenFilterZahl] = useState(0);
  const isHandy = useHandyRahmen() !== null;
  /** Im neuen Rahmen auch quer: Drehen behält die offenen Wahlen, und es bleibt bei einer Taste. */
  const hasFilterKnopf = istSchmal || isHandy;
  const filterKnopfRef = useRef<HTMLButtonElement>(null);
  const mitSeitenleiste = abBreite('xl');
  /**
   * Maus und Tastatur (`kompakt` ab `md`) haben die Kurzeingabe als Kopfzeile der Liste; am Handy
   * und in den Touch-Stufen ist die Maske der eine Weg (LLH-2420, B5, freigegeben 03.12.2026).
   * Dieselbe Weiche wie die Nebenwege im Kopf.
   */
  const mitKurzeingabe = !useNebenwegeImMenue();
  /** Was „Maske“ in der Kurzeingabe mitnimmt (LLH-2420); geräumt beim Schließen der Maske. */
  const [vorbelegung, setVorbelegung] = useState<MaskenVorbelegung | null>(null);
  const feldRef = useRef<InputRef>(null);
  /**
   * Der Entwurf der Kurzeingabe (LLH-2420): die Zeile steht im Rahmen der Liste, die je Reiter neu
   * montiert; der Text gehört deshalb der Seite. Je Einsatz eigen (LLH-1154): ein später
   * eintreffendes Leeren aus Einsatz A trifft den Entwurf in B nicht.
   */
  const [kurzEntwurf, setKurzEntwurf] = useState<{ einsatzId: number; text: string }>({
    einsatzId,
    text: '',
  });
  const aktuellerEinsatz = useRef(einsatzId);
  useEffect(() => {
    aktuellerEinsatz.current = einsatzId;
  }, [einsatzId]);
  const kurzText = kurzEntwurf.einsatzId === einsatzId ? kurzEntwurf.text : '';
  const setKurzText = useCallback(
    (wert: SetStateAction<string>) => {
      if (einsatzId !== aktuellerEinsatz.current) return;
      setKurzEntwurf((alt) => {
        const vorher = alt.einsatzId === einsatzId ? alt.text : '';
        return { einsatzId, text: typeof wert === 'function' ? wert(vorher) : wert };
      });
    },
    [einsatzId],
  );
  // Die Sicht ist Zustand der Adresse (LLH-1826, Entwurf D4): sie überlebt Weg und Zurück, eine
  // Sprungmarke zeigt genau ihre Sicht, ein anderer Einsatz ist eine andere Adresse.
  const [sicht, setzeSicht] = usePersonenSicht();

  /**
   * Sortierung und Kopffilter stehen in der Adresse (LLH-1096, Muster der Schadenliste); der Hook
   * gehört der Seite und steht vor jedem frühen Ausstieg. Die Suche NICHT (`sucheInAdresse`): sie
   * trägt Namen von Betroffenen, und die Adresse landet in Verlauf, Lesezeichen und geteilten Links.
   */
  const gedaechtnis = useListenGedaechtnis<PersonenSpaltenKey | 'abgleich'>(
    'personen',
    GEDAECHTNIS_SPALTEN,
    {
      vorgabe: { spalte: 'reg', richtung: 'ab' },
      einsatzId,
      ausDaten: GEDAECHTNIS_AUS_DATEN,
      sucheInAdresse: false,
    },
  );
  /** Spaltenwahl je Statusreiter (LLH-2420, B3); Sortierung, Filter und Suche bleiben seitenweit. */
  const gedaechtnisJeReiter = useMemo(
    () => mitSpaltenJeKontext(gedaechtnis, 'personen', sicht.filter, BEKANNTE_SPALTEN),
    [gedaechtnis, sicht.filter],
  );
  /** Nur die Sicht des gezeigten Einsatzes steht in der Adresse; ein anderer beginnt mit der Vorgabe. */
  const aendereSichtFuer = (zielEinsatzId: number, aenderung: (alt: Sicht) => Sicht) => {
    if (zielEinsatzId === einsatzId) setzeSicht(aenderung);
  };
  /** Die neue Person muss in der Sicht stehen, in der sie hervorgehoben wird. */
  const zeigeNeuePerson = (zielEinsatzId: number, person: Person) =>
    aendereSichtFuer(zielEinsatzId, (alt) => sichtFuerNeuePerson(alt, person));

  // Live-Updates über useEinsatzLiveStream im EinsatzLayout.

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const personenQuery = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
  });
  /**
   * Die Unfallhilfsstellen: für `@UHS` in der Erfassungszeile und für den Namen in der
   * Verbleib-Spalte. Ein Fehler hier ist kein Seitenfehler — ohne Liste löst `@` nicht auf (die
   * Zeile sagt das), und die Verbleib-Spalte nennt „UHS" ohne Namen.
   */
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
  });
  const uhsListe = uhsQuery.data ?? [];
  /**
   * Die Abschnitte für die Spalte „Abschnitt“ (LLH-1096): der Abschnitt einer Person ist der ihrer
   * aktuellen UHS. Nur mit freiem Modul Einsatzabschnitte; sonst fehlt die Spalte.
   */
  const freigaben = useModulFreigaben(einsatzId);
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', freigaben);
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei,
  });

  const qc = useQueryClient();
  const { message } = App.useApp();
  const [modusNachEinsatz, setModusNachEinsatz] = useState<Record<number, ErfassungsModus | null>>(
    {},
  );
  const [highlightNachEinsatz, setHighlightNachEinsatz] = useState<Record<number, number | null>>(
    {},
  );
  const [quittungNachEinsatz, setQuittungNachEinsatz] = useState<
    Record<number, ErfassungsQuittung | null>
  >({});
  const [zuletztNachEinsatz, setZuletztNachEinsatz] = useState<
    Record<number, { benutzerId: number; quittung: ZeilenQuittung }>
  >({});
  const frischErfasst = useFrischAngelegt<Person>(einsatzId, einsatzKeys.personen, personenQuery);
  const merkeFrisch = frischErfasst.merke;
  // Am Einsatz festgemacht wie die Erfassungsmasken: ein Wechsel des Einsatzes schließt die
  // Listenzugriffe, statt sie für den nächsten Einsatz zu laden (LFH-916).
  const [listenzugriffeFuer, setListenzugriffeFuer] = useState<number | null>(null);
  // Dialog der PASS-Liste (LLH-1198), am Einsatz festgemacht wie die Listenzugriffe.
  const [passListeFuer, setPassListeFuer] = useState<number | null>(null);
  const [dokumentSichtbar, setDokumentSichtbar] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible',
  );
  const quittungKontextRef = useRef({ benutzerId: benutzer?.id, einsatzId });
  quittungKontextRef.current = { benutzerId: benutzer?.id, einsatzId };
  const quittungLadeFolge = useRef(0);
  const pageMontiert = useRef(true);
  const modus = modusNachEinsatz[einsatzId] ?? null;
  const highlightPersonId = highlightNachEinsatz[einsatzId] ?? null;
  const roheErfassungsQuittung = quittungNachEinsatz[einsatzId] ?? null;
  const erfassungsQuittung =
    roheErfassungsQuittung?.benutzerId === benutzer?.id ? roheErfassungsQuittung : null;
  const roheZuletzt = zuletztNachEinsatz[einsatzId];
  const zuletzt =
    roheZuletzt && roheZuletzt.benutzerId === benutzer?.id ? roheZuletzt.quittung : null;

  const setModusFuer = (zielEinsatzId: number, neuerModus: ErfassungsModus | null) => {
    setModusNachEinsatz((alt) => ({ ...alt, [zielEinsatzId]: neuerModus }));
  };
  const setHighlightFuer = (zielEinsatzId: number, personId: number | null) => {
    setHighlightNachEinsatz((alt) => ({ ...alt, [zielEinsatzId]: personId }));
  };
  const setQuittungFuer = (zielEinsatzId: number, quittung: ErfassungsQuittung | null) => {
    setQuittungNachEinsatz((alt) => ({ ...alt, [zielEinsatzId]: quittung }));
  };
  /** `null` = kein Abgleich-Dialog offen. Trägt die vermisste Person, zu der gesucht wird. */
  // Am Einsatz festgemacht wie die Listenzugriffe: ein Wechsel schließt den Dialog samt Grund, statt
  // ihn mit der Person des alten Einsatzes im neuen stehen zu lassen (LFH-1138).
  const [abgleichDialog, setAbgleichDialog] = useState<{
    einsatzId: number;
    person: Person;
    fehler: unknown;
  } | null>(null);
  const abgleichFuer = abgleichDialog?.einsatzId === einsatzId ? abgleichDialog.person : null;
  /*
   * Ablehnungen stehen am Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“).
   * Die Anlage teilt sich Maske und Zeile, der Abgleich-Vorschlag Spalte und Dialog; jeder Weg
   * merkt seinen Grund selbst, aus `onMutate`/`onError`: die Mutation verfolgt nur den letzten
   * Aufruf. Die Erfassungszeile nimmt ihren Grund aus der abgelehnten Zusage.
   */
  const [maskeFehler, setMaskeFehler] = useState<{ einsatzId: number; fehler: unknown } | null>(
    null,
  );
  /** Dialog „Versorgt und entlassen“ (LLH-1572) je Einsatz offen, mit eigenem Grund. */
  const [leichterFallFuer, setLeichterFallFuer] = useState<number | null>(null);
  const [leichtFehler, setLeichtFehler] = useState<{ einsatzId: number; fehler: unknown } | null>(
    null,
  );
  const abgleichZeilen = useZeilenFehler<number>();
  /*
   * Zeilenaktionen (LLH-1130, design.md D4/D5): die Nachsichtung aus der Zelle meldet ihren Grund an
   * die Zeile; Popover und Menü einer Zeile halten die Liste (`halten` der `Datensicht`).
   */
  const sichtungZeilen = useZeilenFehler<number>();
  const { isHolding: isZeileHolding, hold } = useHalteQuellen();
  /** „Verbleib erfassen“ aus der Zeile: der Dialog gehört zum Einsatz, in dem er aufging. */
  const [uebergabeFuer, setUebergabeFuer] = useState<{
    einsatzId: number;
    person: Person;
  } | null>(null);
  const [verbleibFuer, setVerbleibFuer] = useState<{ einsatzId: number; person: Person } | null>(
    null,
  );
  const openVerbleib = useCallback(
    (p: Person) => setVerbleibFuer({ einsatzId, person: p }),
    [einsatzId],
  );
  /** „Sichten“ aus dem Zeilenmenü: die Nachsichtung im Dialog (Fläche + „Übernehmen“). */
  const [sichtungFuer, setSichtungFuer] = useState<{ einsatzId: number; person: Person } | null>(
    null,
  );
  /**
   * Der Aufenthalt in einer UHS aus der Zeile (LLH-2414): „In UHS aufnehmen“/„Verlegen“ öffnen den
   * Dialog der Detailseite (`UhsZuweisenDialog`), „Austragen“ geht über denselben Weg wie im
   * Patientenkopf (`useUhsAustragen`), sein Grund steht an der Zeile.
   */
  const [uhsFuer, setUhsFuer] = useState<{
    einsatzId: number;
    person: Person;
    vorwahl: number | null;
  } | null>(null);
  const uhsZeilen = useZeilenFehler<number>();
  const { verwirf: verwirfUhsGrund } = uhsZeilen;
  const { verwirf: verwirfSichtungsGrund } = sichtungZeilen;
  const { austrittMutation } = useUhsAustragen(einsatzId, {
    // Die jüngste Aktion der Zeile räumt auch den Grund der anderen, sonst verdeckte ein alter
    // Sichtungsgrund den neuen (`zeilenGrund` unten, Review LLH-2414).
    beginne: (id) => {
      verwirfSichtungsGrund(id);
      uhsZeilen.beginne(id);
    },
    melde: uhsZeilen.melde,
  });
  const austragen = austrittMutation.mutate;
  const onUhs = useCallback(
    (aktion: UhsZeilenAktion, p: Person) => {
      if (aktion !== 'austragen') {
        setUhsFuer({ einsatzId, person: p, vorwahl: null });
        return;
      }
      austragen({
        personId: p.id,
        kennung: registrierAnzeige(p.registrier_nr),
        uhs: uhsQuery.data?.find((u) => u.id === p.aktuelle_uhs_id)?.bezeichnung ?? 'der UHS',
      });
    },
    [einsatzId, austragen, uhsQuery.data],
  );
  // Recht zum Anlegen einer UHS aus der Auswahl: Schreibrecht und das Modul frei (LLH-2414). „UHS
  // anlegen“ und der Rückweg-Dialog warten auf die Freigabe (LLH-2506); das Zeilenmenü folgt der
  // Lesart der Sprünge (`uhsGesperrt`).
  const uhsSperre = useSprungSperreStand(einsatzId)('unfallhilfsstellen');
  const uhsGesperrt = uhsSperre === 'gesperrt';
  // Verortungsauftrag nur in eine freie Lagekarte (LFH-888), wie auf der Detailseite.
  const karteGesperrt = useSprungSperre(einsatzId)('lagekarte');
  /**
   * Breite der Aktionsspalte: die quadratische Steuerhöhe der Dichte plus Zellpolster beidseits
   * (Muster der Fahrzeugseite); ohne Beschriftung, Fließspalten-Regel LFH-523.
   */
  const { dichte } = useDichte();
  const aktionsBreite = dichten[dichte].zeilenhoehe + 2 * dichten[dichte].abstand.md;
  const selectZeilenAktion = useCallback(
    (aktion: PersonZeilenAktion, p: Person) => {
      if (aktion === 'sichten') setSichtungFuer({ einsatzId, person: p });
      else if (aktion === 'verbleib') setVerbleibFuer({ einsatzId, person: p });
      else if (aktion === 'uebergabe') setUebergabeFuer({ einsatzId, person: p });
      else if (aktion === 'aufnehmen' || aktion === 'verlegen' || aktion === 'austragen')
        onUhs(aktion, p);
      else
        navigate(
          // Mit Herkunft: „Zurück zu R-…“ führt danach auf die Person (LLH-1125).
          lagekartePfad(einsatzId, { platzieren: { typ: 'person', id: p.id, zurueck: true } }),
        );
    },
    [einsatzId, navigate, onUhs],
  );
  /*
   * Unter „Nur Lücken zeigen“ bleibt eine Zeile stehen, deren Lücke gerade aus ihr geschlossen
   * wurde: sie zeigt den neuen Wert, statt unter dem Finger zu verschwinden (Spec
   * `betroffene-lagedaten`, „Verbleib-Lücke schließen“). Jede Änderung der Sicht räumt die Menge.
   */
  const [lueckeGeschlossen, setLueckeGeschlossen] = useState<ReadonlySet<number>>(() => new Set());
  useEffect(() => {
    setLueckeGeschlossen((alt) => (alt.size === 0 ? alt : new Set()));
  }, [einsatzId, sicht.filter, sicht.nurLuecken, sicht.ansicht]);
  const abgleichDialogFehler = abgleichFuer ? abgleichDialog?.fehler : null;
  const setzeAbgleichDialogFehler = (zielEinsatzId: number, fehler: unknown) =>
    setAbgleichDialog((alt) =>
      alt?.einsatzId === zielEinsatzId && alt.fehler !== fehler ? { ...alt, fehler } : alt,
    );

  const anlegenMutation = useMutation({
    // Die Funktion merkt ohne Netz selbst vor; TanStacks Vorgabe hielte die Mutation an
    // (LFH-705, design.md D6).
    networkMode: 'always',
    mutationFn: async (v: {
      benutzerId: number;
      einsatzId: number;
      daten: PersonAnlegenEingabe;
      folgeStatus?: 'vermisst';
      /**
       * Die Zeile quittiert an sich selbst („Zuletzt: …") und meldet Fehler an sich selbst; der
       * leichte Fall (LLH-1572) hat seinen eigenen Dialog.
       */
      quelle: 'maske' | 'zeile' | 'leicht';
    }) => {
      return erfassePersonOfflineFaehig(v.benutzerId, v.einsatzId, {
        ...v.daten,
        // Ein leichter Fall bringt `betroffen` mit (design.md D5), die Maske legt `erfasst` an.
        status: v.folgeStatus ?? v.daten.status ?? 'erfasst',
      });
    },
    onMutate: async (v) => {
      if (v.quelle === 'maske') setMaskeFehler(null);
      if (v.quelle === 'leicht') setLeichtFehler(null);
      await qc.cancelQueries({ queryKey: einsatzKeys.personen(v.einsatzId) });
    },
    // Geschlossen wird über `onFertig` des Erfassungs-Primitivs: im Serienmodus ist ein
    // erfolgreiches Speichern kein Grund zu schließen.
    onSuccess: (ergebnis, variablen) => {
      const zielEinsatzId = variablen.einsatzId;
      if (ergebnis.zustand === 'vorgemerkt') {
        setHighlightFuer(zielEinsatzId, null);
        if (variablen.quelle === 'zeile') {
          setZuletztNachEinsatz((alt) => ({
            ...alt,
            [zielEinsatzId]: {
              benutzerId: variablen.benutzerId,
              quittung: {
                art: 'vorgemerkt',
                name: nameText({
                  name: variablen.daten.name ?? null,
                  vorname: variablen.daten.vorname ?? null,
                }),
                sichtung: variablen.daten.sichtung,
                vermisst: variablen.daten.status === 'vermisst',
              },
            },
          }));
        }
        setQuittungFuer(zielEinsatzId, {
          typ: 'warning',
          text: vorgemerktText(ergebnis.grund, 'R-…', ' · '),
          benutzerId: variablen.benutzerId,
        });
        return;
      }
      // Am Spiegel (LLH-1492): ein Antrag an die führende Instanz, noch ohne Nummer. Die Quittung
      // steht über der Liste, auch für die Zeile: sie kennt nur „gesendet“ und „vorgemerkt“.
      if (ergebnis.zustand === 'beantragt') {
        setHighlightFuer(zielEinsatzId, null);
        setQuittungFuer(zielEinsatzId, {
          typ: 'info',
          text: 'Beantragt · R-…',
          benutzerId: variablen.benutzerId,
        });
        return;
      }
      const person = ergebnis.daten;
      merkeFrisch(zielEinsatzId, [person]);
      zeigeNeuePerson(zielEinsatzId, person);
      setHighlightFuer(zielEinsatzId, person.id);
      if (variablen.quelle === 'zeile') {
        // Die Zeile quittiert im Minutentakt an sich selbst; ein Alert je Person müsste jedes Mal
        // weggeklickt werden.
        setZuletztNachEinsatz((alt) => ({
          ...alt,
          [zielEinsatzId]: {
            benutzerId: variablen.benutzerId,
            quittung: { art: 'gesendet', person },
          },
        }));
      } else
        setQuittungFuer(zielEinsatzId, {
          typ: 'success',
          // Die Sichtung kommt aus der Antwort, nicht aus den gesendeten Werten: nur die Antwort
          // belegt, dass sie angekommen ist; ein 422 hätte sie verworfen.
          text:
            variablen.quelle === 'leicht'
              ? `Entlassen als ${registrierAnzeige(person.registrier_nr)}`
              : person.aktuelle_sichtung
                ? `Erfasst als ${registrierAnzeige(person.registrier_nr)} · ${SK_META[person.aktuelle_sichtung].label}`
                : `Erfasst als ${registrierAnzeige(person.registrier_nr)}`,
          benutzerId: variablen.benutzerId,
        });
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(zielEinsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(zielEinsatzId) });
    },
    onError: (e, variablen) => {
      // Die Zeile zeigt 400/422 mit dem Wortlaut des Servers an sich selbst (role=alert); die
      // Maske im Dialog, nur in ihrem Einsatz.
      if (variablen.quelle === 'maske')
        setMaskeFehler({ einsatzId: variablen.einsatzId, fehler: e });
      if (variablen.quelle === 'leicht')
        setLeichtFehler({ einsatzId: variablen.einsatzId, fehler: e });
    },
  });

  useEffect(() => {
    pageMontiert.current = true;
    return () => {
      pageMontiert.current = false;
    };
  }, []);

  const ladePersistiertePersonQuittungen = useCallback(async () => {
    const zielBenutzerId = benutzer?.id;
    if (zielBenutzerId == null || !Number.isSafeInteger(einsatzId)) return;
    const ladeFolge = ++quittungLadeFolge.current;
    try {
      const quittungen = await personErfassungsQuittungenLaden(
        zielBenutzerId,
        einsatzId,
        aktuelleSpeicherKennung(),
      );
      const kontext = quittungKontextRef.current;
      if (
        !pageMontiert.current ||
        ladeFolge !== quittungLadeFolge.current ||
        kontext.benutzerId !== zielBenutzerId ||
        kontext.einsatzId !== einsatzId ||
        quittungen.length === 0
      )
        return;

      const neueste = quittungen[quittungen.length - 1];
      // Die Quittung trägt nur Kennungen (LFH-941, design.md D6); die Person selbst kommt aus
      // dem Cache, in den der Abgleich sie gelegt hat. Fehlt sie dort, bleibt die Sicht stehen,
      // und nur die Hervorhebung wird gesetzt — die Liste lädt unten ohnehin neu.
      const bekannt = new Map(
        (qc.getQueryData<Person[]>(einsatzKeys.personen(einsatzId)) ?? []).map((p) => [p.id, p]),
      );
      const personen = quittungen.flatMap((q) => bekannt.get(q.person_id) ?? []);
      const neuestePerson = bekannt.get(neueste.person_id);
      const bestaetigenNach = qc.getQueryState(einsatzKeys.personen(einsatzId))?.dataUpdatedAt ?? 0;
      if (personen.length > 0) merkeFrisch(einsatzId, personen, bestaetigenNach);
      if (neuestePerson) setzeSicht((alt) => sichtFuerNeuePerson(alt, neuestePerson));
      setHighlightNachEinsatz((alt) => ({ ...alt, [einsatzId]: neueste.person_id }));
      setQuittungNachEinsatz((alt) => {
        const bisher = alt[einsatzId];
        const bisherigeIds =
          bisher?.benutzerId === zielBenutzerId ? (bisher.persistenzClientIds ?? []) : [];
        return {
          ...alt,
          [einsatzId]: {
            typ: 'success',
            text:
              quittungen.length === 1
                ? `Erfasst als ${registrierAnzeige(neueste.registrier_nr)}`
                : `Erfasst als ${quittungen
                    .map((quittung) => registrierAnzeige(quittung.registrier_nr))
                    .join(', ')}`,
            benutzerId: zielBenutzerId,
            persistenzClientIds: [
              ...new Set([...bisherigeIds, ...quittungen.map((quittung) => quittung.client_id)]),
            ],
          },
        };
      });
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    } catch {
      // IndexedDB bleibt bei einem Lesefehler unverändert; ein späteres Signal, visibilitychange
      // oder Mount kann dieselbe Quittung erneut laden.
    }
  }, [benutzer?.id, einsatzId, qc, merkeFrisch, setzeSicht]);

  useEffect(() => {
    void ladePersistiertePersonQuittungen();
  }, [ladePersistiertePersonQuittungen]);

  useEffect(
    () =>
      beobachteOfflinePersonQuittungen((signal) => {
        if (signal.benutzerId !== benutzer?.id || signal.einsatzId !== einsatzId) return;
        void ladePersistiertePersonQuittungen();
      }),
    [benutzer?.id, einsatzId, ladePersistiertePersonQuittungen],
  );

  useEffect(() => {
    const sichtbarkeitGeaendert = () => {
      const sichtbar = document.visibilityState === 'visible';
      setDokumentSichtbar(sichtbar);
      if (sichtbar) void ladePersistiertePersonQuittungen();
    };
    document.addEventListener('visibilitychange', sichtbarkeitGeaendert);
    return () => document.removeEventListener('visibilitychange', sichtbarkeitGeaendert);
  }, [ladePersistiertePersonQuittungen]);

  useEffect(() => {
    const erfolgreichGesendet = (event: Event) => {
      const detail = (event as CustomEvent<OfflineSchreibaktionGesendet>).detail;
      if (detail?.art !== 'person' || detail.benutzerId !== benutzer?.id) return;
      merkeFrisch(detail.einsatzId, [detail.daten]);
      // Aus der Antwort (`detail.daten`), nicht aus der vorgemerkten Sicht: mit Erst-Sichtung hebt
      // der Server `erfasst` auf `betroffen`.
      if (detail.einsatzId === einsatzId) {
        setzeSicht((alt) => sichtFuerNeuePerson(alt, detail.daten));
      }
      setHighlightFuer(detail.einsatzId, detail.daten.id);
      setQuittungNachEinsatz((alt) => {
        const bisher = alt[detail.einsatzId];
        const bisherigeIds =
          bisher?.benutzerId === detail.benutzerId ? (bisher.persistenzClientIds ?? []) : [];
        return {
          ...alt,
          [detail.einsatzId]: {
            typ: 'success',
            text: `Erfasst als ${registrierAnzeige(detail.daten.registrier_nr)}`,
            benutzerId: detail.benutzerId,
            persistenzClientIds: [...new Set([...bisherigeIds, detail.clientId])],
          },
        };
      });
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(detail.einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(detail.einsatzId) });
    };
    window.addEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, erfolgreichGesendet);
    return () =>
      window.removeEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, erfolgreichGesendet);
  }, [benutzer?.id, einsatzId, qc, merkeFrisch, setzeSicht]);

  const quittungSchliessen = () => {
    if (!erfassungsQuittung || benutzer?.id == null) return;
    const persistenzClientIds = erfassungsQuittung.persistenzClientIds ?? [];
    // Persistente Zustellung wird nur durch eine bewusste Aktion in einem sichtbaren Dokument
    // quittiert — der sendende Tab löscht nicht direkt nach dem lokalen Event, bevor andere Tabs
    // aus IDB lesen konnten.
    if (persistenzClientIds.length > 0 && document.visibilityState !== 'visible') return;
    setQuittungFuer(einsatzId, null);
    if (persistenzClientIds.length === 0) return;
    void Promise.all(
      persistenzClientIds.map((clientId) =>
        personErfassungsQuittungEntfernen(benutzer.id, einsatzId, clientId),
      ),
    ).catch(() => undefined);
  };

  // Deeplink ?person=<id> leitet auf die Detailseite um (rückwärtskompatibel, z. B. „Vollständig
  // öffnen" aus dem UHS-Drawer).
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  useEffect(() => {
    const pid = searchParams.get('person');
    if (pid) navigate(personDetailPfad(einsatzId, Number(pid)), { replace: true });
  }, [searchParams, einsatzId, navigate]);

  // Schnellaktion: ?neu=1 öffnet die eine Maske „Betroffene erfassen“ (Command-Palette). Warten bis der Einsatz
  // geladen ist; Param immer löschen, Modal nur bei Schreibrecht. Bewusst die Maske und nicht die
  // Zeile: `?neu=1` ist die Adresse, über die andere Oberflächen „eine Person anlegen" anspringen
  // (`e2e/palette-datensaetze.spec.ts`). Die Zeile erreicht die Palette über „Neue Zeile"
  // (`neueZeile` unten).
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    const e = einsatzQuery.data;
    // Erfassen ist am Spiegel ein Antrag (LLH-1492, D13).
    if (darfBeantragen(e, 'personen')) setModusFuer(einsatzId, 'erfassen');
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, einsatzQuery.data, benutzer, einsatzId]);

  /**
   * `?aufnahme_uhs=<id>&aufnahme_person=<pid>`: zurück aus „UHS anlegen“ (LLH-2414,
   * `uhsAufnahmeZurueckPfad`). Der Dialog der Person geht mit der neuen UHS wieder auf, sobald die
   * Liste sie kennt; ohne Schreibrecht oder ohne die Person verfällt der Auftrag.
   */
  const aufnahmeAuftrag = useLinkAuftrag();
  const personenFuerAuftrag = personenQuery.data;
  const einsatzFuerAuftrag = einsatzQuery.data;
  useEffect(() => {
    const auftrag = parseUhsAufnahmeAuftrag(searchParams);
    if (!auftrag || auftrag.personId == null || aufnahmeAuftrag.verbraucht()) return;
    if (!personenFuerAuftrag || !einsatzFuerAuftrag || uhsSperre === 'unbekannt') return;
    const person = personenFuerAuftrag.find((p) => p.id === auftrag.personId && !p.storniert_at);
    if (
      person &&
      darfImEinsatzSchreiben(einsatzFuerAuftrag, 'personen') &&
      // Belegen fordert das Schreibrecht in der UHS (LLH-2525, `einsatz_uhs.rs`).
      darfImEinsatzSchreiben(einsatzFuerAuftrag, 'unfallhilfsstellen') &&
      uhsSperre === 'frei'
    ) {
      setUhsFuer({ einsatzId, person, vorwahl: auftrag.uhsId });
    }
    aufnahmeAuftrag.raeume('aufnahme_uhs', 'aufnahme_person');
  }, [
    searchParams,
    aufnahmeAuftrag,
    personenFuerAuftrag,
    einsatzFuerAuftrag,
    einsatzId,
    uhsSperre,
  ]);

  const csvExport = useCsvExport(einsatzId, 'personen', ladePersonenExport);
  const passExport = useCsvExport(einsatzId, 'pass-liste', loadPassListeExport);

  const abgleichVorschlagMutation = useMutation({
    mutationFn: (v: {
      einsatzId: number;
      vermisstId: number;
      gefundenId: number;
      quelle: 'zeile' | 'dialog';
    }) => schlageAbgleichVor(v.einsatzId, v.vermisstId, v.gefundenId),
    onMutate: (v) => {
      if (v.quelle === 'zeile') abgleichZeilen.beginne(v.vermisstId);
      else setzeAbgleichDialogFehler(v.einsatzId, null);
    },
    // Der Dialog schließt erst hier (design.md D3), und nur auf seinen eigenen Vorschlag: ein
    // Zeilenvorschlag, der während des offenen Dialogs ankommt, schlösse ihn sonst mit.
    onSuccess: (_abgleich, v) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(v.einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(v.einsatzId) });
      if (v.quelle === 'dialog')
        setAbgleichDialog((alt) => (alt?.einsatzId === v.einsatzId ? null : alt));
      // Eine Antwort nach dem Einsatzwechsel quittiert im neuen nicht (LFH-1138).
      if (v.einsatzId !== quittungKontextRef.current.einsatzId) return;
      message.success('Verdachts-Abgleich angelegt');
    },
    onError: (e, v) => {
      // Der Wechsel hat die Gründe geräumt; ein später Grund des alten Einsatzes stünde sonst im
      // Seitenhinweis des neuen (LFH-1138, `frontend/AGENTS.md`, „Rückwege und Fehler“).
      if (v.einsatzId !== quittungKontextRef.current.einsatzId) return;
      if (v.quelle === 'zeile') abgleichZeilen.melde(v.vermisstId, e, 'Vorschlagen fehlgeschlagen');
      else setzeAbgleichDialogFehler(v.einsatzId, e);
    },
  });
  const abgleichVorschlagen = abgleichVorschlagMutation.mutate;
  // Die Gründe der Zeilen gehören zum Einsatz: das Layout keyt sein `Outlet` nicht, ein Wechsel
  // behält diese Seite. `leere` ist stabil, der Effekt läuft mit dem Einsatz.
  const { leere: leereAbgleichZeilen } = abgleichZeilen;
  useEffect(() => {
    leereAbgleichZeilen();
  }, [einsatzId, leereAbgleichZeilen]);
  const {
    beginne: beginneSichtung,
    melde: meldeSichtung,
    leere: leereSichtungZeilen,
  } = sichtungZeilen;
  useEffect(() => {
    leereSichtungZeilen();
  }, [einsatzId, leereSichtungZeilen]);
  const rueckmeldung = useMemo<ZeilenRueckmeldung>(
    () => ({
      beginne: (personId) => {
        verwirfUhsGrund(personId);
        beginneSichtung(personId);
      },
      melde: (personId, fehler, zielEinsatzId) => {
        // Eine Ablehnung aus dem alten Einsatz meldet sich nicht im neuen (LFH-1138).
        if (zielEinsatzId !== quittungKontextRef.current.einsatzId) return;
        meldeSichtung(personId, fehler, 'Sichtung nicht gespeichert');
      },
      hold,
    }),
    [beginneSichtung, meldeSichtung, hold, verwirfUhsGrund],
  );
  /** Öffnen und Abbrechen räumen den Grund einer früheren Ablehnung im Dialog. */
  const oeffneAbgleich = useCallback(
    (p: Person | null) => setAbgleichDialog(p ? { einsatzId, person: p, fehler: null } : null),
    [einsatzId],
  );

  /**
   * Spalten und Kartenplan GEMERKT (LFH-949, D4): `Datensicht` rendert eine Zelle nur bei
   * geändertem Datensatz oder neuen Spalten. Je Render neue Spalten zeichneten bei jedem
   * `person`-Ereignis alle Zeilen. Steht vor dem Frühausstieg, wie jeder Hook; das Schreibrecht
   * ist ohne Einsatz `false`, wie unten.
   */
  const darfSchreibenListe = darfImEinsatzSchreiben(einsatzQuery.data, 'personen');
  // Aufnehmen, Verlegen und Austragen belegen die UHS: der Server fordert dazu ihr Schreibrecht
  // (LLH-2525, `einsatz_uhs.rs`). Ohne es fehlen die Wege; eine gesperrte Freigabe steht weiter
  // gesperrt mit Grund im Menü.
  const darfUhsBelegen =
    darfSchreibenListe && darfImEinsatzSchreiben(einsatzQuery.data, 'unfallhilfsstellen');
  const darfAbgleichenListe = darfSchreibenListe && sicht.filter === 'vermisst';
  // Nur im Abgleich gebraucht; dort entsteht die Liste je Datenstand neu, die Menge ist klein.
  const gefundeneListe = darfAbgleichenListe
    ? gefundenePersonen(frischErfasst.alle)
    : KEINE_GEFUNDENEN;
  const uhsDaten = uhsQuery.data;
  // Ohne Netz Vorgemerktes je Zeile (LLH-1138, design.md D8): einmal für alle Zeilen gelesen.
  const vorgemerkteEintraege = useVorgemerktePersonEintraege(benutzer?.id, einsatzId);
  const vorgemerkt = useMemo(
    () => vorgemerktJePerson(vorgemerkteEintraege),
    [vorgemerkteEintraege],
  );
  const bedienung = useMemo(
    () => ({
      einsatzId,
      darfSchreiben: darfSchreibenListe,
      rueckmeldung,
      onVerbleib: openVerbleib,
      onUhs: darfUhsBelegen ? onUhs : undefined,
      vorgemerkt,
      // Ohne Schreibrecht entfällt die Zeilenaktionsspalte ganz (`frontend/AGENTS.md`, M45), wie
      // das Menü der Karte (`weitere` unten).
      menue: darfSchreibenListe
        ? {
            breite: aktionsBreite,
            lagekarte: karteGesperrt ? ('gesperrt' as const) : ('frei' as const),
            uhs: uhsGesperrt ? ('gesperrt' as const) : ('frei' as const),
            onWahl: selectZeilenAktion,
          }
        : undefined,
    }),
    [
      einsatzId,
      darfSchreibenListe,
      darfUhsBelegen,
      rueckmeldung,
      openVerbleib,
      onUhs,
      vorgemerkt,
      aktionsBreite,
      karteGesperrt,
      uhsGesperrt,
      selectZeilenAktion,
    ],
  );
  const abschnitteDaten = abschnitteFrei ? abschnitteQuery.data : undefined;
  /**
   * Werte sind die Abschnitte der UHS, nicht die der Zeilen: so hängt das Register an keinem
   * `person`-Ereignis, und die Zeilen bleiben gemerkt (LFH-949). Der Zähler im Kopfmenü nennt 0.
   */
  const abschnitt = useMemo((): PersonenAbschnitt | undefined => {
    if (!abschnitteDaten) return undefined;
    const abschnittNamen = new Map(abschnitteDaten.map((a) => [a.id, a.name]));
    const uhsAbschnitt = new Map(
      (uhsDaten ?? []).flatMap((u) =>
        u.abschnitt_id != null && abschnittNamen.has(u.abschnitt_id)
          ? [[u.id, abschnittNamen.get(u.abschnitt_id)!] as const]
          : [],
      ),
    );
    const name = (p: Person) =>
      p.aktuelle_uhs_id != null ? (uhsAbschnitt.get(p.aktuelle_uhs_id) ?? null) : null;
    const werte = [...new Set(uhsAbschnitt.values())]
      .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
      .map((w) => ({ text: w, value: w }));
    return { name, werte };
  }, [abschnitteDaten, uhsDaten]);
  const register = useMemo(() => {
    const namen = new Map((uhsDaten ?? []).map((u) => [u.id, u.bezeichnung]));
    return personenSpalten((id) => namen.get(id), bedienung, abschnitt);
  }, [uhsDaten, bedienung, abschnitt]);
  /**
   * Die Spaltenliste der Zeilen-Ansicht: Register plus Abgleichspalte. Durch
   * `spaltenFuer<Person>()` geführt, nicht annotiert — eine Annotation weitete die
   * Schlüsselliterale auf `string`.
   */
  const listenSpalten = useMemo(
    () =>
      spaltenFuer<Person>()([
        ...register,
        ...(darfAbgleichenListe
          ? abgleichSpalten(gefundeneListe, (vermisstId, gefundenId) =>
              abgleichVorschlagen({ einsatzId, vermisstId, gefundenId, quelle: 'zeile' }),
            )
          : []),
      ]),
    [register, darfAbgleichenListe, gefundeneListe, abgleichVorschlagen, einsatzId],
  );
  /**
   * Das Zeilenmenü unter `md` (design.md D3): dieselben Einträge über `weitere` der Karte. Es steht
   * rechts neben dem Inhalt, NICHT gestapelt darunter: die gestapelte Aktionszeile schob die erste
   * Karte am Handy aus dem ersten Bild (gemessen 0,79 bei 390 × 844, komfortabel; Spec
   * `einsatztauglichkeit-layout`, `e2e/betroffene-handy.spec.ts`). Ohne Einträge (Rechte, vermisst)
   * gibt es keinen Auslöser.
   */
  const kartenMenue = useMemo(
    () => ({
      eintraege: (p: Person) => zeilenMenueEintraege(p, bedienung),
      zugaenglicherName: zeilenMenueName,
      onWahl: (key: string, p: Person) => selectZeilenAktion(key as PersonZeilenAktion, p),
    }),
    [bedienung, selectZeilenAktion],
  );
  const listenKarte = useMemo(
    () => ({
      ...personenKarte(einsatzId),
      // Der Kartenzweig trägt das Auswahlfeld der Abgleichspalte nicht (200 px fest) —
      // der Deskriptor ersetzt es durch Knopf plus Dialog.
      aktion: darfAbgleichenListe
        ? { etikett: 'Abgleich vorschlagen …', onKlick: (p: Person) => oeffneAbgleich(p) }
        : undefined,
      weitere: darfSchreibenListe ? kartenMenue : undefined,
    }),
    [einsatzId, darfAbgleichenListe, oeffneAbgleich, darfSchreibenListe, kartenMenue],
  );

  /**
   * Die Liste baut sich bei einem Reiterwechsel neu auf (`key` mit dem Filter); steht der Reiter
   * in ihrer Werkzeugzeile, ginge der Fokus mit ihm verloren. Er kehrt auf den gewählten Reiter
   * zurück, wenn er vorher auf einem Reiter stand.
   */
  const reiterFokus = useRef(false);
  useEffect(() => {
    if (!reiterFokus.current) return;
    reiterFokus.current = false;
    document
      .querySelector<HTMLElement>(
        '[role="tablist"][aria-label="Personen nach Status filtern"] [role="tab"][aria-selected="true"]',
      )
      ?.focus();
  }, [sicht.filter]);

  /**
   * Seitenzustand — nur `einsatzQuery`: Breadcrumb, Titelzeile und `darfImEinsatzSchreiben(...)`
   * hängen an ihr. Deshalb hier ein Frühausstieg, und nur hier.
   */
  if (einsatzQuery.isLoading) {
    // Kopf sofort, damit er beim Eintreffen des Einsatzes nicht nachrutscht (LLH-1830).
    return <ModulGerippeSeite modulKey="personen" />;
  }
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'personen');
  // Betroffene erfassen, Vermisst melden und der leichte Fall: am Spiegel ein Antrag (LLH-1492,
  // D13). Die Zeilen bleiben ohne Schreibrecht Anzeige.
  const darfErfassen = darfBeantragen(einsatz, 'personen');
  // Eine Anlage mit UHS (`@UHS`, „Versorgt von“) belegt die UHS: dort fordert der Server das
  // Schreibrecht (LLH-2525). Ohne es nennen Zeile und Dialog den Grund.
  const uhsGrund = zielmodulGrund(einsatz, 'unfallhilfsstellen', freigaben);
  /*
   * Ohne Schreibrecht steht „Nur Ansicht · Grund“ über der Liste (M16; LLH-1130, Spec
   * `betroffene-lagedaten`): beim Beobachter die Rollen, die schreiben, beim abgeschlossenen Einsatz
   * der Abschluss. Die Zeilen fallen auf die Anzeige zurück (`personenSpalten` ohne Schreibrecht).
   */
  const nurAnsicht = !darfSchreiben;

  const alle = frischErfasst.alle;
  const gefundene = gefundenePersonen(alle);

  /**
   * Listenzustand — an der Stelle der Liste entschieden, nie als Frühausstieg. Ohne Stand
   * (`isNichtGeladen`) tritt der Fehler an die Stelle der Sicht — sonst behaupteten die Leertexte
   * eine leere Menge. Mit Stand bleiben die Zeilen stehen und bekommen ein Banner, auch wenn der
   * Stand „keine“ ist (LLH-2674). `alle.length` zählt die eben erfassten mit.
   *
   * Der Ladezweig liegt am Primitiv (`ladend`), nicht an der Seite.
   */
  // Ohne Netz angehalten und ohne Stand ist die Liste nicht geladen, nicht leer (LLH-2376): Karte,
  // Board, Liste und Seitenleiste zeigten sonst „Keine Personen in dieser Sicht“ und Nullen.
  const listeGescheitert = isNichtGeladen(personenQuery) && alle.length === 0;
  const standVeraltet = personenQuery.isError && !listeGescheitert;
  const zeilen = filterPersonen(alle, sicht, lueckeGeschlossen);
  /** Abgeschlossene der Statusmenge — die Zahl am Schalter „Abgeschlossene zeigen“ (LLH-1332). */
  const abgeschlosseneZahl = filterPersonen(alle, {
    ...sicht,
    nurLuecken: false,
    abgeschlossen: true,
  }).filter(istAbgeschlossen).length;
  /*
   * Der Grund eines abgelehnten Vorschlags steht an der Zeile, solange sie mit der Abgleichspalte
   * dasteht; ist sie weggefiltert oder die Ansicht gewechselt, im Seitenhinweis.
   */
  const abgleichSpalteDa = darfAbgleichenListe && sicht.ansicht === 'zeilen';
  const abgleichFort = abgleichZeilen
    .gemeldet()
    .filter((id) => !abgleichSpalteDa || !zeilen.some((p) => p.id === id))
    .map((id) => {
      const nr = alle.find((p) => p.id === id)?.registrier_nr;
      return {
        id,
        titel:
          nr != null
            ? `Abgleich für ${registrierAnzeige(nr)} nicht vorgeschlagen`
            : 'Abgleich nicht vorgeschlagen',
        ...abgleichZeilen.grund(id),
      };
    });
  /*
   * Der Grund einer abgelehnten Nachsichtung steht an der Zeile; zeigt die Seite sie nicht (Karte,
   * Statusfilter), im Seitenhinweis. Suche und Spaltenfilter fängt die `Datensicht` selbst.
   */
  const sichtungFort = sichtungZeilen
    .gemeldet()
    .filter(
      (id) =>
        // Karte und Anmeldung tragen keine Sichtungszelle (LLH-2552).
        sicht.ansicht === 'karte' ||
        sicht.ansicht === 'anmeldung' ||
        !zeilen.some((p) => p.id === id),
    )
    .map((id) => {
      const nr = alle.find((p) => p.id === id)?.registrier_nr;
      return {
        id,
        titel:
          nr != null
            ? `Sichtung für ${registrierAnzeige(nr)} nicht gespeichert`
            : 'Sichtung nicht gespeichert',
        ...sichtungZeilen.grund(id),
      };
    });
  /**
   * Die Liste hält Menge und Folge, solange ein Popover, Menü oder Dialog einer Zeile offen ist
   * (Spec `betroffene-lagedaten`, „Liste springt nicht unter dem Popover“).
   */
  const halten =
    isZeileHolding ||
    verbleibFuer?.einsatzId === einsatzId ||
    uebergabeFuer?.einsatzId === einsatzId ||
    sichtungFuer?.einsatzId === einsatzId ||
    uhsFuer?.einsatzId === einsatzId;
  /** Ein Grund je Zeile: die jüngste Aktion der Zeile räumt ihren, die Abgleichspalte ihren. */
  const zeilenGrund = (p: Person) =>
    sichtungZeilen.grund(p.id) ??
    uhsZeilen.grund(p.id) ??
    (abgleichSpalteDa ? abgleichZeilen.grund(p.id) : null);
  const uhsNamen = new Map(uhsListe.map((u) => [u.id, u.bezeichnung]));
  const uhsName = (id: number) => uhsNamen.get(id);

  /**
   * Eine Klasse für beide Zweige: nur die Hervorhebung. Die Lückentönung ist entfallen (LLH-2420,
   * B3): „Verbleib offen“ sagen das Wort in der Personenzelle und die Verbleib-Zelle.
   */
  const zeilenKlasse = (p: Person) =>
    p.id === highlightPersonId ? 'zeile-hervorgehoben' : undefined;

  const maskeLaeuft =
    anlegenMutation.isPending &&
    anlegenMutation.variables?.einsatzId === einsatzId &&
    anlegenMutation.variables?.quelle === 'maske';
  const leichtLaeuft =
    anlegenMutation.isPending &&
    anlegenMutation.variables?.einsatzId === einsatzId &&
    anlegenMutation.variables?.quelle === 'leicht';

  /*
   * Startfläche der leeren Gesamtmenge in der Ansicht „Zeilen“ (LLH-2640, Variante A): die zwei
   * Wege des Kopfes, die eine Person in den Einsatz bringen. Die Kurzeingabe bleibt darüber. Eine
   * Liste zum Einlesen gibt es nicht; die PASS-Liste geht nur hinaus.
   */
  const anfang = alle.length === 0 && (
    <SeitenAnfang
      titel="Noch keine Person erfasst"
      gesperrt={darfErfassen ? null : einsatzRechteGrund(einsatz, 'personen')}
      einstiege={[
        {
          label: 'Betroffene Person erfassen',
          icon: IconPersonPlus,
          onClick: () => setModusFuer(einsatzId, 'erfassen'),
        },
        {
          label: 'Vermisste Person melden',
          icon: IconLupe,
          onClick: () => setModusFuer(einsatzId, 'vermisst'),
        },
      ]}
    />
  );

  const leerText = sicht.nurLuecken
    ? 'Keine Datensätze mit offenen Feldern in dieser Sicht.'
    : 'Keine Personen in dieser Sicht';

  // Aus der Anmeldung führt „Drucken“ auf die Anmeldeliste für den Funktisch (LLH-2552).
  const druckPfad =
    sicht.ansicht === 'anmeldung'
      ? anmeldelisteDruckPfad(einsatzId)
      : personenDruckPfad(einsatzId, {
          filter: sicht.filter,
          nurLuecken: sicht.nurLuecken,
        });

  const seitenleiste = (
    <BetroffenenSeitenleiste
      alle={alle}
      uhsName={uhsName}
      nurLuecken={sicht.nurLuecken}
      onNurLuecken={(an) => aendereSichtFuer(einsatzId, (alt) => ({ ...alt, nurLuecken: an }))}
    />
  );

  const ansichtWahl = (
    <Segmentleiste<PersonenAnsicht>
      beschriftung="Ansicht"
      optionen={ANSICHT_OPTIONEN}
      wert={sicht.ansicht}
      onWechsel={(ansicht) => aendereSichtFuer(einsatzId, (alt) => ({ ...alt, ansicht }))}
    />
  );
  /**
   * Unter `xl` steht die Lagezahl über der Liste (LFH-963), ab `xl` in der Seitenleiste. Ihre Zeile
   * steht schon, während die Liste lädt, nur unsichtbar: erschiene sie erst mit den Daten, schöbe
   * sie Liste und Seitenleiste nach unten (Layoutsprung beim Erstaufruf, LLH-1830).
   */
  const zeigtSichtungszeile = !mitSeitenleiste;
  const sichtungszeileWartet = personenQuery.isLoading;
  /** Unter `md` steht die Wahlfläche nur offen da (LLH-1786). */
  const wahlenSichtbar = !hasFilterKnopf || filterOffen;
  /**
   * Ab `md` in der Zeilenansicht stehen die Statusreiter in der Werkzeugzeile der Liste neben Suche
   * und „Spalten“ (LLH-1786: Filter in einer Zeile); sonst mit „Abgeschlossene“ über der Ansicht.
   */
  const wahlenInListe = !hasFilterKnopf && sicht.ansicht === 'zeilen';
  const wahlenInLagezeile =
    wahlenSichtbar && (!wahlenInListe || abgeschlosseneZahl > 0 || sicht.abgeschlossen);
  const waehleStatus = (filter: PersonenFilter) => {
    // Der Suchbegriff gehört zur Menge des Reiters (meist ein Name daraus), Sortierung
    // und Kopffilter gehen mit (LLH-1096): die Sicht beginnt beim gemeldeten Stand.
    gedaechtnis.melde({ ...gedaechtnis.start, suche: '' });
    aendereSichtFuer(einsatzId, (alt) => ({ ...alt, filter }));
  };
  /**
   * Was die Seite am Handy im neuen Rahmen gesetzt hat, als Text (`FilterBereich`). „Nur Lücken“
   * gehört dazu: Der Umschalter steht dort unter der ganzen Liste.
   */
  const setzeZurueck = (teil: Partial<Sicht>) => () =>
    aendereSichtFuer(einsatzId, (alt) => ({ ...alt, ...teil }));
  const gesetzt: GesetzteWahl[] = isHandy
    ? [
        ...ANSICHT_OPTIONEN.filter((o) => o.wert === sicht.ansicht && o.wert !== 'zeilen').map(
          (o) => ({
            text: `Ansicht: ${o.label}`,
            onAufheben: setzeZurueck({ ansicht: 'zeilen' }),
            isEinschraenkung: false,
          }),
        ),
        ...FILTER_OPTIONEN.filter((o) => o.wert === sicht.filter && o.wert !== 'alle').map((o) => ({
          text: `Status: ${o.label}`,
          onAufheben: () => waehleStatus('alle'),
        })),
        ...(sicht.nurLuecken
          ? [{ text: 'Nur Lücken', onAufheben: setzeZurueck({ nurLuecken: false }) }]
          : []),
        ...(sicht.abgeschlossen
          ? [
              {
                text: 'Mit Abgeschlossenen',
                onAufheben: setzeZurueck({ abgeschlossen: false }),
                isEinschraenkung: false,
              },
            ]
          : []),
      ]
    : [];
  const statusReiter = (
    <Segmentleiste<PersonenFilter>
      rolle="tablist"
      beschriftung="Personen nach Status filtern"
      // Je Reiter die Zahl seiner Menge in der gezeigten Sicht (LLH-2420, B1).
      optionen={FILTER_OPTIONEN.map((o) => ({
        ...o,
        zahl: filterPersonen(alle, { ...sicht, filter: o.wert }, lueckeGeschlossen).length,
      }))}
      wert={sicht.filter}
      onWechsel={(filter) => {
        reiterFokus.current = document.activeElement?.getAttribute('role') === 'tab';
        waehleStatus(filter);
      }}
    />
  );
  const abgeschlossenSchalter =
    /* Abgeschlossene stehen nicht in den Standardansichten (LLH-1332, Spec
      `betroffene-lagedaten`); die Zahl sagt, wie viele fehlen. Ohne Abgeschlossene
      fehlt der Schalter: „(0)“ sagt nichts und kostet am Handy die erste Zeile. In der Lagezeile, nicht
      in der Werkzeugzeile der Liste: Fokus dort hielte die Zeilen fest (LLH-1417). */
    (abgeschlosseneZahl > 0 || sicht.abgeschlossen) && (
      <Checkbox
        checked={sicht.abgeschlossen}
        onChange={(e) =>
          aendereSichtFuer(einsatzId, (alt) => ({
            ...alt,
            abgeschlossen: e.target.checked,
          }))
        }
      >
        Abgeschlossene zeigen ({abgeschlosseneZahl})
      </Checkbox>
    );

  /**
   * Die Kurzeingabe als Kopfzeile der Liste (LLH-2420, B5): über der Tabelle bzw. der Ansicht, im
   * Rahmen der Liste statt als eigenes Band. Nur mit Maus und Tastatur ({@link mitKurzeingabe}).
   */
  const kurzeingabe = darfErfassen && mitKurzeingabe && (
    <div
      data-lfh="erfassungsband"
      style={{
        background: rollen.kopf,
        border: `1px solid ${rollen.linie}`,
        borderBlockEnd: 0,
        padding: `${token.paddingXS}px ${token.paddingSM}px`,
      }}
    >
      {/* Je Einsatz eine eigene Zeile (LLH-1154): das Layout keyt sein `Outlet` nicht, und liegt
          der Kopf von B im Cache, bliebe die Zeile über den Wechsel stehen, samt getipptem Text
          und dem Grund einer Ablehnung, die erst in B aus A eintrifft. */}
      <BetroffeneZeile
        key={einsatzId}
        feldRef={feldRef}
        entwurf={[kurzText, setKurzText]}
        uhsListe={uhsListe}
        uhsGrund={uhsGrund}
        laeuft={
          anlegenMutation.isPending &&
          anlegenMutation.variables?.einsatzId === einsatzId &&
          anlegenMutation.variables?.quelle === 'zeile'
        }
        zuletzt={zuletzt ? <ZuletztText q={zuletzt} /> : undefined}
        onMaske={(v, modus) => {
          setVorbelegung(v);
          setModusFuer(einsatzId, modus);
        }}
        onErfassen={(daten) => {
          if (!benutzer) return Promise.reject(new Error('Nicht angemeldet'));
          return anlegenMutation.mutateAsync({
            benutzerId: benutzer.id,
            einsatzId,
            daten,
            quelle: 'zeile',
          });
        }}
      />
    </div>
  );

  return (
    <EinsatzSeite
      dataUpdatedAt={personenQuery.dataUpdatedAt}
      titel={modulName('personen')}
      // „gesamt“, nicht „erfasst“: das ist ein Personenstatus (LFH-963, `personen/AGENTS.md`).
      // Leer steht keine Null: die Startfläche sagt, dass niemand erfasst ist (LLH-2640).
      meta={personenQuery.data && alle.length > 0 ? `${alle.length} gesamt` : undefined}
      // Hält die Breite der Meta vom ersten Bild an: bei 1366 px bricht die Gruppe aus Meta und
      // Datenstand unter den Titel, und kam „2 gesamt“ erst mit den Daten, rückte alles darunter.
      metaPlatzhalter="0 gesamt"
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('personen') },
          ]}
        />
      }
      // EINE Maske (LFH-963, Entscheidung 9): sie legt mit Status „erfasst" an und sagt das im
      // Dialog. Primär, weil sie der eine Erfassungsweg des Kopfes ist; die Zeile darunter ist der
      // schnelle Weg ohne Dialog. „Vermisst melden" bleibt ein eigener Weg.
      haupt={
        darfErfassen && (
          <Button type="primary" onClick={() => setModusFuer(einsatzId, 'erfassen')}>
            Betroffene erfassen
          </Button>
        )
      }
      aktionen={(haupt) => (
        <>
          {hasFilterKnopf ? (
            <FilterKnopf
              ref={filterKnopfRef}
              offen={filterOffen}
              onWechsel={setFilterOffen}
              zahl={
                (isHandy ? countEinschraenkungen(gesetzt) : sichtFilterZahl(sicht)) +
                (sicht.ansicht === 'zeilen' ? listenFilterZahl : 0)
              }
              steuert={FILTERFLAECHE_ID}
            />
          ) : (
            ansichtWahl
          )}
          {haupt}
          {/* „Vermisst melden“ ab `md` daneben, darunter hinter „Weitere“: so bleibt der Kopf am
              Handy eine Zeile (LLH-2420, B1). */}
          {darfErfassen && !istSchmal && (
            <Button onClick={() => setModusFuer(einsatzId, 'vermisst')}>Vermisst melden</Button>
          )}
        </>
      )}
      // Nebenwege: öffnen, erfassen nichts — ab `md` Knöpfe, unter `md` hinter „Weitere"
      // (`frontend/AGENTS.md`, Aktionen). CSV ohne Schreib-Riegel: der Endpunkt verlangt nur den
      // Lesezugriff, den schon die Liste braucht, und jeder Abruf ist ein `export`-Audit-Eintrag.
      // Listenzugriffe nur für die Einsatzleitung (LFH-916, der Server antwortet sonst 403).
      weitere={{
        name: 'Weitere Aktionen zu den Betroffenen',
        // Immer hinter „Weitere“ (LLH-2420, B1): fünf Knöpfe brächen den Kopf am Fükw in eine
        // zweite Zeile.
        gebuendelt: true,
        eintraege: [
          ...(darfErfassen && istSchmal
            ? [
                {
                  key: 'vermisst',
                  label: 'Vermisst melden',
                  onWahl: () => setModusFuer(einsatzId, 'vermisst'),
                },
              ]
            : []),
          // Der leichte Fall in einem Schritt (LLH-1572, design.md D2/D10): ein eigener Dialog,
          // der erst beim „Entlassen“ anlegt; wie alle Nebenwege hinter „Weitere“ (LLH-2420). Mit
          // Tastatur bleibt `>entl` in der Kurzeingabe der kurze Weg.
          ...(darfErfassen
            ? [
                {
                  key: 'leichter-fall',
                  label: LEICHTER_FALL_TITEL,
                  onWahl: () => setLeichterFallFuer(einsatzId),
                },
              ]
            : []),
          druckansichtNebenweg({ ziel: druckPfad, navigate }),
          {
            key: 'csv',
            label: 'CSV exportieren',
            laeuft: csvExport.laeuft,
            onWahl: csvExport.exportieren,
          },
          // PASS-Liste für die Personenauskunftsstelle (LLH-1198): nur mit dem Recht
          // `incident:privacy` (LLH-2282), der Server prüft dasselbe. EIN Eintrag (Entscheidung 25.11.2026, der Kopf war voll); sein
          // Dialog nennt die Zweckbindung und bietet Druckansicht und CSV.
          ...(hatRecht(einsatz, 'incident:privacy')
            ? [
                {
                  key: 'pass-liste',
                  label: 'PASS-Liste',
                  laeuft: passExport.laeuft,
                  onWahl: () => setPassListeFuer(einsatzId),
                },
                {
                  key: 'listenzugriffe',
                  label: 'Listenzugriffe',
                  onWahl: () => setListenzugriffeFuer(einsatzId),
                },
              ]
            : []),
        ],
      }}
      // Zweiter Bedienweg auf die Erfassung („Neue Zeile" in der Palette) mit demselben
      // Rechte-Riegel. Im nächsten Bild: die Palette gibt beim Schließen den Fokus zurück, ein
      // direkter Aufruf verlöre gegen sie.
      // Ohne Kurzeingabe (Touch, LLH-2420) öffnet derselbe Weg die Maske.
      neueZeile={
        darfErfassen
          ? mitKurzeingabe
            ? () => requestAnimationFrame(() => feldRef.current?.focus())
            : () => setModusFuer(einsatzId, 'erfassen')
          : undefined
      }
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (nurAnsicht ||
          csvExport.fehler != null ||
          passExport.fehler != null ||
          abgleichFort.length > 0 ||
          sichtungFort.length > 0) && (
          <Stapel abstand="sm">
            <SeitenHinweise
              rechteText={einsatzRechteGrund(einsatz, 'personen')}
              rechteFehlt={nurAnsicht}
              fehler={csvExport.fehler}
              fehlerTitel="Export fehlgeschlagen"
              fehlerFallback="Keine Verbindung zum Server — Export nicht möglich"
            />
            {passExport.fehler != null && (
              <SpeicherFehler
                fehler={passExport.fehler}
                titel="Export fehlgeschlagen"
                fallback="Keine Verbindung zum Server — Export nicht möglich"
              />
            )}
            {abgleichFort.map((g) => (
              <SpeicherFehler key={g.id} fehler={g.fehler} titel={g.titel} fallback={g.fallback} />
            ))}
            {sichtungFort.map((g) => (
              <SpeicherFehler
                key={`sichtung-${g.id}`}
                fehler={g.fehler}
                titel={g.titel}
                fallback={g.fallback}
              />
            ))}
          </Stapel>
        )
      }
    >
      {/* Die Quittung steht im Inhalt, nicht im `hinweis`-Slot: der trägt den
          Schreibrecht-Zustand, und beide verdrängten einander. Sie gilt den Masken und der
          Offline-Zustellung; die Zeile quittiert an sich selbst. */}
      {erfassungsQuittung && (
        <Alert
          style={{ marginBottom: token.marginSM }}
          type={erfassungsQuittung.typ}
          showIcon
          title={erfassungsQuittung.text}
          closable={
            dokumentSichtbar
              ? {
                  onClose: quittungSchliessen,
                  closeIcon: <IconKreuz />,
                  'aria-label': 'Bestätigung schließen',
                }
              : false
          }
        />
      )}

      {listeGescheitert ? (
        <SeitenFehler
          text="Personen konnten nicht geladen werden"
          ursache={personenQuery.error}
          onWiederholen={() => void personenQuery.refetch()}
        />
      ) : (
        <div
          data-lfh="betroffene-raster"
          style={{
            display: 'grid',
            gridTemplateColumns: mitSeitenleiste
              ? `minmax(0, 1fr) ${SEITENLEISTE_BREITE}px`
              : 'minmax(0, 1fr)',
            gap: token.margin,
            alignItems: 'start',
          }}
        >
          <div style={{ minWidth: 0 }}>
            {standVeraltet && (
              <SeitenStandVeraltet
                deckt={[einsatzKeys.personen(einsatzId)]}
                onWiederholen={() => void personenQuery.refetch()}
              />
            )}
            {/* Unter `xl` steht die Seitenleiste unter allen Zeilen; die Lagezahl bleibt hier im
                ersten Bildschirm (LFH-963). Ab `xl` steht die Seitenleiste daneben. */}
            {/* Lagezahl und Statuswahl teilen sich ab `md` EINE Zeile (LLH-1786, Change
                `z137bgm5-seitenkopf-einzeilig`): im Handschuh-Betrieb stand die erste Person sonst
                unter dem Fensterrand. Sie bricht um, wo die Breite nicht reicht. */}
            {(zeigtSichtungszeile || wahlenInLagezeile) && (
              <Flex
                data-lfh="betroffene-lagezeile"
                wrap
                align="center"
                gap={token.marginSM}
                style={{ columnGap: token.marginLG, marginBottom: token.marginSM }}
              >
                {zeigtSichtungszeile &&
                  (sichtungszeileWartet ? (
                    <span aria-hidden style={{ visibility: 'hidden', minWidth: 0 }}>
                      <Sichtungszeile alle={[]} ohneAbstand />
                    </span>
                  ) : (
                    <Sichtungszeile alle={alle} ohneAbstand />
                  ))}
                {wahlenInLagezeile && (
                  <Stapel
                    id={FILTERFLAECHE_ID}
                    richtung="zeile"
                    umbruch
                    ausrichten="mitte"
                    abstand="sm"
                  >
                    {hasFilterKnopf && ansichtWahl}
                    {!wahlenInListe && statusReiter}
                    {abgeschlossenSchalter}
                  </Stapel>
                )}
              </Flex>
            )}
            {sicht.ansicht !== 'zeilen' && (
              <GesetzteWahlen gesetzt={gesetzt} knopfRef={filterKnopfRef} />
            )}
            {sicht.ansicht === 'karte' ? (
              // Statusfilter und Lücken-Filter gelten auch hier: die Karte zeigt dieselbe Menge wie
              // die Zeilen, nur verortet.
              <Suspense fallback={<SeitenSkeleton />}>
                {kurzeingabe}
                {personenQuery.isLoading ? (
                  <SeitenSkeleton />
                ) : (
                  <BetroffeneKarte
                    einsatzId={einsatzId}
                    einsatz={einsatz}
                    personen={zeilen}
                    onPersonKlick={(pid) => navigate(personDetailPfad(einsatzId, pid))}
                  />
                )}
              </Suspense>
            ) : sicht.ansicht === 'anmeldung' ? (
              /**
               * Anmeldung (LLH-2552): wer mit Transportstand und ohne Verbleib auf die Leitstelle
               * wartet, aus derselben Menge wie die Zeilen. Ohne Kurzeingabe: eine neue Person
               * hat noch keinen Transport und erschiene hier nicht.
               */
              <AnmeldeAnsicht
                einsatzId={einsatzId}
                personen={zeilen}
                darfSchreiben={darfSchreiben}
                ladend={personenQuery.isLoading}
                onPersonKlick={(p) => navigate(personDetailPfad(einsatzId, p.id))}
              />
            ) : sicht.ansicht === 'raster' ? (
              /**
               * Sichtungsraster als Board (LLH-1332, Spec `sichtungsboard`): eine Spalte je
               * Kategorie, Karten je Person, dieselbe Menge wie die Zeilen. Innerhalb der Spalte
               * die älteste Sichtung zuerst — wer am längsten wartet, steht oben.
               */
              personenQuery.isLoading ? (
                <SeitenSkeleton />
              ) : (
                <>
                  {kurzeingabe}
                  <Sichtungsboard
                    einsatzId={einsatzId}
                    personen={zeilen}
                    uhsName={uhsName}
                    bedienung={bedienung}
                    halten={halten}
                    leerText={leerText}
                  />
                </>
              )
            ) : (
              <Datensicht
                /**
                 * Der Schlüssel trägt den Filter, nicht bloß die Ansicht: diese Stelle bedient fünf
                 * Filter mit fünf Datenmengen, und bei konstantem Schlüssel filterte ein
                 * Suchbegriff aus „Vermisst" die Menge von „Betroffen".
                 *
                 * Sortierung, Kopffilter, Suche und Spaltenwahl beginnen nach dem Wechsel beim
                 * zuletzt gemeldeten Stand (`gedaechtnis`, LLH-1096), so wie auf jeder Liste mit
                 * Gedächtnis; nur die Zeilenschleuse fällt zurück.
                 */
                key={`liste-${sicht.filter}`}
                bezeichnung="Personen"
                spalten={listenSpalten}
                spaltenAusVoreinstellung={SPALTEN_AUS_JE_REITER[sicht.filter]}
                vorDenZeilen={kurzeingabe || undefined}
                daten={zeilen}
                zeilenSchluessel="id"
                ladend={personenQuery.isLoading}
                leerText={leerText}
                anfang={anfang}
                suche={{ platzhalter: 'R-Nr., PAT-Nr., Name, Fundort' }}
                mehrzahl="Personen"
                gedaechtnis={gedaechtnisJeReiter}
                onZeileKlick={(p) => navigate(personDetailPfad(einsatzId, p.id))}
                zeilenKlasse={zeilenKlasse}
                karte={listenKarte}
                zeilenFehler={zeilenGrund}
                halten={halten}
                wahlenVerborgen={!wahlenSichtbar}
                onFilterZahl={setListenFilterZahl}
                filterKnopfRef={filterKnopfRef}
                gesetzt={gesetzt}
                werkzeuge={wahlenInListe ? statusReiter : undefined}
              />
            )}
          </div>
          {/* Seitenleiste ab `xl` rechts, darunter unter der Liste gestapelt. Sie steht im
              Datenzweig: über einem Ladefehler meldete sie Nullen, die niemand erhoben hat. Aus
              demselben Grund erst mit den Daten; unter `xl` rutschte sie sonst mit der wachsenden
              Liste nach unten (LLH-1830). */}
          {!personenQuery.isLoading && (
            <aside
              aria-label="Lagebild der Betroffenen"
              data-lfh="betroffene-seitenleiste"
              style={{
                display: 'grid',
                gap: token.margin,
                alignContent: 'start',
                gridTemplateColumns: mitSeitenleiste
                  ? 'minmax(0, 1fr)'
                  : `repeat(auto-fit, minmax(${Math.min(SEITENLEISTE_BREITE, 240)}px, 1fr))`,
              }}
            >
              {seitenleiste}
            </aside>
          )}
        </div>
      )}

      <AbgleichVorschlagModal
        vermisst={abgleichFuer}
        gefundene={gefundene}
        isPending={
          abgleichVorschlagMutation.isPending &&
          abgleichVorschlagMutation.variables?.quelle === 'dialog' &&
          abgleichVorschlagMutation.variables.einsatzId === einsatzId
        }
        fehler={abgleichDialogFehler}
        onCancel={() => oeffneAbgleich(null)}
        onFinish={(gefundenId) =>
          abgleichFuer &&
          abgleichVorschlagMutation.mutate({
            einsatzId,
            vermisstId: abgleichFuer.id,
            gefundenId,
            quelle: 'dialog',
          })
        }
      />

      {sichtungFuer?.einsatzId === einsatzId && (
        <SichtungDialog
          key={`sichten-${sichtungFuer.person.id}`}
          einsatzId={einsatzId}
          person={sichtungFuer.person}
          offen
          onErfasst={() => {
            const personId = sichtungFuer.person.id;
            void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, personId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          }}
          onSchliessen={() => setSichtungFuer(null)}
        />
      )}
      {uebergabeFuer?.einsatzId === einsatzId && (
        <UebergabeDialog
          key={`uebergabe-${uebergabeFuer.person.id}`}
          einsatzId={einsatzId}
          person={uebergabeFuer.person}
          onErfasst={() => {
            const personId = uebergabeFuer.person.id;
            void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, personId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          }}
          onSchliessen={() => setUebergabeFuer(null)}
        />
      )}
      {uhsFuer?.einsatzId === einsatzId && (
        <UhsZuweisenDialog
          key={`uhs-${uhsFuer.person.id}`}
          einsatzId={einsatzId}
          personId={uhsFuer.person.id}
          offen
          aktuell={
            uhsFuer.person.aktuelle_uhs_id != null
              ? {
                  uhsId: uhsFuer.person.aktuelle_uhs_id,
                  platzId: uhsFuer.person.aktueller_platz_id ?? null,
                }
              : null
          }
          vorwahlUhsId={uhsFuer.vorwahl}
          onUhsAnlegen={
            darfUhsBelegen && uhsSperre === 'frei'
              ? (name) =>
                  navigate(
                    unfallhilfsstellenListePfad(einsatzId, {
                      neu: true,
                      bezeichnung: name,
                      aufnahme: { personId: uhsFuer.person.id, von: 'liste' },
                    }),
                  )
              : undefined
          }
          onZugewiesen={() => {
            const personId = uhsFuer.person.id;
            uhsZeilen.verwirf(personId);
            void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, personId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          }}
          onSchliessen={() => setUhsFuer(null)}
        />
      )}
      {verbleibFuer?.einsatzId === einsatzId && (
        <VerbleibErfassung
          key={`verbleib-${verbleibFuer.person.id}`}
          einsatzId={einsatzId}
          person={verbleibFuer.person}
          onErfasst={() => {
            const personId = verbleibFuer.person.id;
            setLueckeGeschlossen((alt) => new Set(alt).add(personId));
            void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, personId) });
            void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          }}
          onSchliessen={() => setVerbleibFuer(null)}
        />
      )}

      <PersonErfassungModal
        key={einsatzId}
        einsatzId={einsatzId}
        modus={modus}
        isPending={maskeLaeuft}
        speicherung={{
          error: maskeFehler?.einsatzId === einsatzId ? maskeFehler.fehler : null,
          isPending: maskeLaeuft,
          reset: () => setMaskeFehler(null),
        }}
        vorbelegung={vorbelegung}
        onCancel={() => {
          setVorbelegung(null);
          setModusFuer(einsatzId, null);
        }}
        onFertig={() => {
          setVorbelegung(null);
          setModusFuer(einsatzId, null);
        }}
        // `mutateAsync`, nicht `mutate`: die Hülle darf die Felder nur leeren, wenn der Datensatz
        // ankam. Den Grund nennt sie im Dialog (`speicherung`).
        onErfassen={(daten) => {
          if (!benutzer) return Promise.reject(new Error('Nicht angemeldet'));
          return anlegenMutation.mutateAsync({
            benutzerId: benutzer.id,
            einsatzId,
            daten,
            quelle: 'maske',
            // Die allgemeine Maske legt immer `erfasst` an (LFH-963); mit Sichtung hebt der Server.
            folgeStatus: modus === 'vermisst' ? 'vermisst' : undefined,
          });
        }}
      />
      <LeichterFallModal
        key={`leicht-${einsatzId}`}
        einsatzId={einsatzId}
        offen={leichterFallFuer === einsatzId}
        uhsListe={uhsListe}
        uhsGrund={uhsGrund}
        laeuft={leichtLaeuft}
        speicherung={{
          error: leichtFehler?.einsatzId === einsatzId ? leichtFehler.fehler : null,
          isPending: leichtLaeuft,
          reset: () => setLeichtFehler(null),
        }}
        // Nur den eigenen Dialog schließen: eine späte Antwort aus Einsatz A darf den inzwischen
        // in Einsatz B geöffneten Dialog nicht zuklappen.
        onAbbrechen={() => setLeichterFallFuer((alt) => (alt === einsatzId ? null : alt))}
        onFertig={() => setLeichterFallFuer((alt) => (alt === einsatzId ? null : alt))}
        onErfassen={(daten) => {
          if (!benutzer) return Promise.reject(new Error('Nicht angemeldet'));
          return anlegenMutation.mutateAsync({
            benutzerId: benutzer.id,
            einsatzId,
            daten,
            quelle: 'leicht',
          });
        }}
      />
      {hatRecht(einsatz, 'incident:privacy') && (
        <PassListeDialog
          offen={passListeFuer === einsatzId}
          druckZiel={passListeDruckPfad(einsatzId)}
          onDruckansicht={() => {
            setPassListeFuer(null);
            navigate(passListeDruckPfad(einsatzId));
          }}
          onExportieren={() => {
            setPassListeFuer(null);
            passExport.exportieren();
          }}
          onAbbrechen={() => setPassListeFuer(null)}
        />
      )}
      {hatRecht(einsatz, 'incident:privacy') && (
        <ListenzugriffeDrawer
          einsatzId={einsatzId}
          offen={listenzugriffeFuer === einsatzId}
          onClose={() => setListenzugriffeFuer(null)}
        />
      )}
    </EinsatzSeite>
  );
}
