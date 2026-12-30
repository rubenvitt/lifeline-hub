import { dauer } from '../anzeige/dauer';
import { Alert, App, Breadcrumb, Button, Flex, Spin, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  aendereSchicht,
  beginneSchicht,
  fetchEinsatzSchichtmodell,
  ladePlanVorlage,
  listeAbloesungen,
  listeAbloesungVorgaben,
  nimmVollzugZurueck,
  vollzieheAbloesung,
} from '../api/abloesungen';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { listeBr } from '../api/einsatzBereitstellungsraum';
import { listeEinheitenPerioden } from '../api/kraefteZeitachse';
import { einsatzKeys } from '../api/queryKeys';
import { fetchSchichtplan } from '../api/schichtplan';
import type { Abloesung, AbloesungStatus } from '../api/types';
import AbloesungKarte from '../abloesung/AbloesungKarte';
import {
  abloeserIds,
  abloeserOptionen,
  abloeserText,
  geplanteAbloeserOptionen,
} from '../abloesung/abloeser';
import { buildAbloeserStand, type AbloeserStand } from '../abloesung/abloeserStand';
import {
  besatzungOptionen,
  besatzungText,
  bisherigeBesatzung,
  verteilungZiele,
} from '../abloesung/besatzung';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import OhneSchichtKarte from '../abloesung/OhneSchichtKarte';
import DienstzeitPaneel from '../abloesung/DienstzeitPaneel';
import SchichtplanAnsicht from '../abloesung/schichtplan/SchichtplanAnsicht';
import { useSchichtplanAusgabe } from '../abloesung/schichtplan/ausgabe/useSchichtplanAusgabe';
import {
  AbloeserDialog,
  RhythmusDialog,
  SchichtBeginnenDialog,
  VollzugDialog,
  type EinheitAuswahl,
} from '../abloesung/AbloesungDialoge';

import { verbleibRaeume } from '../abloesung/verbleib';
import { folgtPlan } from '../abloesung/lautPlan';
import { planungAufhebenBody } from '../abloesung/taktgeber';
import { planungWarnungText } from '../abloesung/planungWarnung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { countFaellige } from '../abloesung/einstufung';
import {
  BEGINN_DER_PERIODE,
  findOhneSchicht,
  ohneSchichtZuflussText,
  type OhneSchicht,
} from '../abloesung/ohneSchicht';
import { formatRegelKurz } from '../abloesung/schichtmodellText';
import { useUhr } from '../abloesung/useUhr';
import {
  eingeordnet,
  freigegeben,
  freigegebenNach,
  LEERER_ZUFLUSSSTAND,
  nachgefuehrt,
  nachgefuehrtNach,
  teileZufluss,
  teileZuflussNach,
  zuflussText,
  type Zuflussstand,
} from '../abloesung/zufluss';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { SeitenLeer } from '../components/SeitenZustand';
import { SeitenAnfang, type SeitenAnfangEinstieg } from '../components/SeitenAnfang';
import { IconHochladen, IconPlayKreis } from '../icons';
import { zahlWort } from '../kraefte/useAnfangsWege';
import SchichtplanEinlesen from '../abloesung/schichtplan/SchichtplanEinlesen';
import { isNichtGeladen, ohneStand as abrufOhneStand } from '../api/abrufZustand';
import { Sammelbanner, sammelbannerKurz, Segmentleiste, useRollen } from '../components/instrument';
import { useViewport } from '../components/useViewport';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { freigabeVon, istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben, darfZielmodulSchreiben } from '../einsatz/schreibrecht';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import {
  einsatzRechteGrund,
  MODUL_BR_GESPERRT,
  MODUL_EINHEITEN_GESPERRT,
  MODUL_PERSONAL_GESPERRT,
  zielmodulGrund,
} from '../components/nurAnsicht';
import { abschnittVorgabe, einsatzVorgabe } from '../components/vorgabeText';
import {
  einsatzEinstellungenPfad,
  parseAbloesungAnsicht,
  parseAbloesungWechsel,
  type AbloesungAnsicht,
} from '../routing/deeplinks';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { flaeche } from '../theme/tokens';
import { useAdressWert } from '../routing/useAdressWert';
import { useAdressAenderung } from '../routing/useLinkAuftrag';

/** Grund der fehlenden Schreibberechtigung (`components/nurAnsicht.ts`). */
const abloesungRechteText = (einsatz: Parameters<typeof einsatzRechteGrund>[0]) =>
  einsatzRechteGrund(einsatz, 'abloesung');

/**
 * Die Ansichten der Seite (LLH-1128): laufende Schichten, Einheiten im Einsatz ohne Schicht und
 * die vergangenen Schichten. „Vergangen“ teilt sich in abgelöste und beendete; ein eigenes
 * Segment je Status trüge die Werkzeugzeile auf 390 px im Handschuh-Betrieb nicht neben dem
 * Sammelbanner (gemessen in `e2e/gate1-ueberlauf.spec.ts`). Die Ansicht steht in der Adresse
 * (`?ansicht=`, LLH-1312), der Status unter „Vergangen“ nur im State.
 */
type Ansicht = AbloesungAnsicht;
type Vergangen = 'abgeloest' | 'beendet';
/** Werte von `?vergangen=` (LLH-1826); exhaustiv, Vorgabe `abgeloest`. */
const VERGANGEN_ERLAUBT: Record<Vergangen, true> = { abgeloest: true, beendet: true };

/** `vorgabe`: was bei leerem Feld gilt, schon als Platzhalter (Abschnitt vor Einsatz). */
type Rhythmusziel = { art: 'schicht'; schicht: Abloesung; vorgabe: string | undefined };

/**
 * So lange trägt eine per `?schicht=` angesprungene Karte die Hervorhebung (LLH-1131 Teil II):
 * lang genug, sie nach dem Bildlauf zu finden, danach steht sie wie jede andere. Sie geht ohne
 * Übergang an und aus, einmal; nichts blinkt.
 */
export const SCHICHT_HERVORHEBUNG_MS = 8_000;

/** Leerzustand und Name der Schichtliste je Status. */
const LEER: Record<AbloesungStatus, string> = {
  laufend: 'Keine laufenden Schichten',
  abgeloest: 'Noch keine Ablösung vollzogen',
  beendet: 'Keine beendete Schicht',
};
const BEREICH: Record<AbloesungStatus, string> = {
  laufend: 'Laufende Schichten',
  abgeloest: 'Abgelöste Schichten',
  beendet: 'Beendete Schichten',
};

/**
 * Fachmodul Ablösung (LFH-635): Schichten der Einheiten, nach Fälligkeit geordnet.
 *
 * Form: eine Liste, keine Tabelle — die Frage ist „was ist mit dieser Einheit?", und die Ordnung
 * ist die Fälligkeit, die der Server festlegt. Neue Schichten landen an ihrem Fälligkeitsplatz,
 * auch oberhalb gezeigter Karten; fremde Neuzugänge warten deshalb hinter dem Sammelbanner, eigene
 * stehen sofort (LFH-647). Die Folge der gezeigten Karten ist eingefroren, ihr Inhalt frisch: eine
 * fremde Änderung von Rhythmus oder Beginn ordnet erst mit dem Banner um, eine eigene sofort
 * (LFH-660). Regeln in `abloesung/zufluss.ts`.
 *
 * Das Banner nimmt keine eigene Zeile: es steht in der immer gerenderten Segmentzeile, deren Höhe
 * es nicht ändert — sonst schöbe es die Karten weg, die es schützen soll. Kein `sticky`-Overlay: es
 * verdeckte die oberste, also dringlichste Karte. Die Höhe misst `e2e/abloesung-zufluss.spec.ts`.
 * Auf dem Handschirm (unter `md`) bleibt neben der Segmentleiste kein Platz für Satz und Knopf
 * (LFH-694: im Handschuh-Betrieb 0 px Text); dort steht die Kurzform „1 neu" als ein Knopf, der
 * volle Satz bleibt für Hilfstechnik im Status. Gemessen in `e2e/gate1-ueberlauf.spec.ts`.
 *
 * Die Uhr tickt alle 30 s (`useUhr`): Einstufung und „in x min" laufen ohne Abruf mit. Nichts
 * blinkt; der Hinweis bei Fälligkeit kommt einmalig über die AlarmZentrale.
 *
 * „Ohne Schicht“ (LLH-1128) zeigt die Einheiten im Einsatz, die weder eine eigene laufende Schicht
 * haben noch eine erben (`abloesung/ohneSchicht.ts`), mit „Schicht beginnen“ je Zeile. Die Liste
 * hat ihre eigene Schleuse nach denselben Regeln; Zähler und Kopf rechnen mit der vollen Menge.
 * Ohne das Modul Einheiten fehlen Einheiten und Zeitachse, das Segment steht dann gesperrt mit
 * Grund. Auf dem Handschirm tragen die Segmente keine Zahl, der Kopf nennt sie.
 *
 * Hinweise an die Führung (LLH-1131 Teil II): Die Karte einer laufenden Schicht nennt den Stand
 * ihrer geplanten Ablöser aus der Kräfte-Zeitachse (`abloesung/abloeserStand.ts`; der Raum aus der
 * Raumliste, nur mit Freigabe der Bereitstellungsräume) und die Warnungen zur Planung. Live kommt
 * beides über die bestehenden Ereignisse (`einheit`, `fahrzeug`, `abloesung`,
 * `bereitstellungsraum`). `?schicht=<id>` (Toasts der AlarmZentrale) wählt die Ansicht mit der
 * Schicht, gibt Zurückgehaltenes frei, rollt die Karte ins Bild und hebt sie
 * {@link SCHICHT_HERVORHEBUNG_MS} lang hervor; der Parameter wird geräumt. Steht die Schicht nicht
 * unter den laufenden, sucht die Seite sie unter den abgelösten und beendeten; eine unbekannte
 * Kennung ändert nichts.
 *
 * Die Ansicht ist Zustand der Adresse (LLH-1312, Muster `funkplanPfad`): `?ansicht=ohne-schicht`
 * bzw. `?ansicht=vergangen`, „Laufend“ ohne Parameter, geschrieben mit `replace`. So springen
 * Überblick und Sprungpalette direkt auf „Ohne Schicht“, und Browser-Zurück trifft die Ansicht.
 */
const BR_NICHT_GELADEN = 'Bereitstellungsräume konnten nicht geladen werden';

export default function AbloesungPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { message } = App.useApp();
  const { konventionen } = useAnzeigeKonventionen();
  const qc = useQueryClient();
  const { token } = useRollen();
  const jetzt = useUhr();
  const { istSchmal } = useViewport();
  const isHandy = useHandyRahmen() !== null;

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const [searchParams] = useSearchParams();
  const location = useLocation();
  // Ohne Parameter die Vorgabe der Seite: im Sanitätsdienst (Einsatz-Vorlage „Sanitätsdienst“,
  // LLH-1554) und in jedem Einsatz, dessen Schichtplan einen Block hat (LLH-2316), der
  // Schichtplan, sonst die laufenden Schichten. Der Plan kommt unter dem Key der
  // Schichtplan-Ansicht, die ihn also aus dem Cache liest. Die Seite zeigt erst etwas, wenn die
  // Vorgabe entschieden ist: mit dem Einsatz, außerhalb des Sanitätsdienstes auch mit dem ersten
  // Versuch am Plan; scheitert oder pausiert er, entscheidet die Einsatzart allein.
  const planQuery = useQuery({
    queryKey: einsatzKeys.schichtplan(einsatzId),
    queryFn: () => fetchSchichtplan(einsatzId),
  });
  // Gewartet wird nur auf den ersten Versuch: ohne Netz pausiert die Abfrage („paused“), und nach
  // einem Fehler fragt die Schichtplan-Ansicht beim Einhängen neu (der Fehlerzähler beginnt dann
  // wieder bei 0); `errorUpdatedAt` bleibt, sonst hängte die Seite die Ansicht im Kreis aus und ein.
  const planOffen =
    planQuery.isPending &&
    planQuery.fetchStatus === 'fetching' &&
    planQuery.failureCount === 0 &&
    planQuery.errorUpdatedAt === 0;
  const sanitaetsdienst = einsatzQuery.data?.einsatzart === 'sanitaetsdienst';
  const vorgabeEntschieden = einsatzQuery.data != null && (sanitaetsdienst || !planOffen);
  const berechneteVorgabe: Ansicht =
    sanitaetsdienst || (planQuery.data?.bloecke.length ?? 0) > 0 ? 'plan' : 'laufend';
  // Einmal entschieden, steht die Vorgabe je Einsatz fest: der Plan kommt bei jedem Live-Ereignis
  // der Ablösung neu, und der erste Block eines anderen oder das Löschen des letzten darf die
  // Ansicht nicht unter dem Cursor wechseln (`frontend/AGENTS.md`, Live-Updates).
  const [festeVorgabe, setFesteVorgabe] = useState<{ einsatzId: number; ansicht: Ansicht } | null>(
    null,
  );
  if (vorgabeEntschieden && festeVorgabe?.einsatzId !== einsatzId) {
    setFesteVorgabe({ einsatzId, ansicht: berechneteVorgabe });
  }
  const vorgabeAnsicht: Ansicht =
    festeVorgabe?.einsatzId === einsatzId ? festeVorgabe.ansicht : berechneteVorgabe;
  const ansicht: Ansicht = parseAbloesungAnsicht(searchParams) ?? vorgabeAnsicht;
  // Über `useAdressAenderung` (LLH-1826): baut auf anderen Schreibern im selben Zug auf
  // (`vergangen`, die Räumung von `?schicht=`), statt vom Stand des Renders zu schreiben.
  const aendereAdresse = useAdressAenderung();
  const setAnsicht = useCallback(
    (a: Ansicht) =>
      aendereAdresse((n) => {
        if (a === vorgabeAnsicht) n.delete('ansicht');
        else n.set('ansicht', a);
      }),
    [aendereAdresse, vorgabeAnsicht],
  );
  // Ein Sprung `?schicht=` wählt die Ansicht erst, wenn sein Parameter geräumt ist: das Räumen
  // (`useQueryParamSelektion`) schreibt die Adresse aus demselben Stand und überschriebe sonst
  // die gewählte Ansicht.
  const [sprungAnsicht, setSprungAnsicht] = useState<Ansicht | null>(null);
  useEffect(() => {
    if (sprungAnsicht == null || searchParams.has('schicht')) return;
    if (sprungAnsicht !== ansicht) setAnsicht(sprungAnsicht);
    setSprungAnsicht(null);
  }, [sprungAnsicht, searchParams, ansicht, setAnsicht]);
  // Abgelöst oder beendet ist Zustand der Adresse wie die Ansicht (LLH-1826).
  const [vergangen, setVergangen] = useAdressWert('vergangen', VERGANGEN_ERLAUBT, 'abgeloest');
  const [beginnenOffen, setBeginnenOffen] = useState(false);
  // „Schichtplan einlesen“ von der Startfläche (LLH-2640); im Schichtplan steht es unter „Mehr“.
  const [einlesenOffen, setEinlesenOffen] = useState(false);
  // Aus einer Zeile „Ohne Schicht“: die Einheit steht im Dialog schon gewählt.
  const [beginnenVorbelegt, setBeginnenVorbelegt] = useState<number | undefined>(undefined);
  const [vollzugSchicht, setVollzugSchicht] = useState<Abloesung | null>(null);
  const [abloeserSchicht, setAbloeserSchicht] = useState<Abloesung | null>(null);
  const [rhythmusZiel, setRhythmusZiel] = useState<Rhythmusziel | null>(null);
  // Sprung `?schicht=` (LLH-1131 Teil II): die gesuchte vergangene Schicht, die angesprungene
  // Karte (ein neues Objekt je Sprung, damit ein zweiter Sprung die Frist neu beginnt) und die
  // Karte, die noch ins Bild gerollt werden muss.
  const [sucheSchicht, setSucheSchicht] = useState<number | null>(null);
  const [hervorhebung, setHervorhebung] = useState<{ id: number } | null>(null);
  const [scrollZiel, setScrollZiel] = useState<number | null>(null);
  // An den Einsatz gebunden: wechselt die Route den Einsatz bei stehender Komponente, wären sonst
  // alle Schichten des neuen Einsatzes „fremde Neuzugänge".
  const [zuflussZustand, setZuflussZustand] = useState<{ einsatzId: number } & Zuflussstand>({
    einsatzId,
    ...LEERER_ZUFLUSSSTAND,
  });
  // Eine zweite Schleuse für „Ohne Schicht“, nach demselben Muster (`abloesung/zufluss.ts`).
  const [ohneZustand, setOhneZustand] = useState<{ einsatzId: number } & Zuflussstand>({
    einsatzId,
    ...LEERER_ZUFLUSSSTAND,
  });

  const laufendQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
  });
  const abgeloestQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'abgeloest'),
    queryFn: () => listeAbloesungen(einsatzId, 'abgeloest'),
    enabled: (ansicht === 'vergangen' && vergangen === 'abgeloest') || sucheSchicht != null,
  });
  // Beendet ohne Ablösung (LLH-1128): mit der Entlassung oder beim Auflösen der Einheit.
  const beendetQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'beendet'),
    queryFn: () => listeAbloesungen(einsatzId, 'beendet'),
    enabled: (ansicht === 'vergangen' && vergangen === 'beendet') || sucheSchicht != null,
  });
  const vorgabenQuery = useQuery({
    queryKey: einsatzKeys.abloesungVorgaben(einsatzId),
    queryFn: () => listeAbloesungVorgaben(einsatzId),
  });
  // Vorgabe des Einsatzes (LLH-1122): gesetzt wird sie in den Einsatz-Einstellungen, hier gilt sie
  // als letzte Stufe der Rangfolge (Platzhalter, leeres Rhythmusfeld) und steht im Paneel.
  const einsatzVorgabeQuery = useQuery({
    queryKey: einsatzKeys.abloesungEinsatzVorgabe(einsatzId),
    queryFn: () => fetchEinsatzSchichtmodell(einsatzId),
  });
  const einsatzModell = einsatzVorgabeQuery.data?.schichtmodell ?? null;
  const einsatzVorgabeKurz = einsatzModell
    ? formatRegelKurz(einsatzModell, konventionen)
    : undefined;
  const einsatzVorgabePfad = einsatzEinstellungenPfad(einsatzId, 'abloesung');
  const navigate = useNavigate();
  const darfSchreiben = einsatzQuery.data
    ? darfImEinsatzSchreiben(einsatzQuery.data, 'abloesung')
    : false;

  // Einheiten und ihre Zeitachse gehören dem Modul Einheiten: ohne dessen Freigabe keine Anfrage
  // (Spec `modul-freigabe`). Sie tragen „Ohne Schicht“ (LLH-1128) und den Platzhalter „Im Einsatz
  // seit“ des Beginnen-Dialogs (LFH-1078); ohne sie ist das Segment gesperrt und der Platzhalter
  // leer. Live kommen beide über `einheit`, `fahrzeug` und `abloesung` (`api/queryKeys.ts`).
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const einheitenFrei = istKeyFreigegeben('einheiten', freigabenQuery.data);
  // Gesperrt erst, wenn die Freigaben da sind: beim Laden steht das Segment offen, ohne Zahl.
  const einheitenGesperrt = freigabenQuery.data != null && !einheitenFrei;
  // Die Einheiten braucht, wer Schichten beginnen oder Ablöser wählen darf, und „Ohne Schicht“ —
  // auch beim Schreiben nur mit Freigabe (LLH-1462): ohne sie antwortete die Liste mit 403.
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  const periodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: einheitenFrei,
  });
  // Besatzungswechsel (LLH-1150): die neue Besatzung kommt aus dem Personal des Einsatzes (Modul
  // Personal), geladen erst mit offenem Vollzug- oder Planungsdialog (LLH-1319). Der Wechsel
  // schreibt die Zuordnung, die sonst das Modul Einheiten schreibt; ohne eine der beiden
  // Freigaben ist er gesperrt mit Grund.
  const personalFrei = istKeyFreigegeben('personal', freigabenQuery.data);
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei && (vollzugSchicht != null || abloeserSchicht != null),
  });
  const besatzungGesperrt =
    freigabenQuery.data == null
      ? undefined
      : !einheitenFrei
        ? MODUL_EINHEITEN_GESPERRT
        : !personalFrei
          ? MODUL_PERSONAL_GESPERRT
          : undefined;
  // Der Vollzug schreibt mit dem Besatzungswechsel, was sonst das Modul Einheiten schreibt; dafür
  // braucht er dort das Schreibrecht, nicht nur die Freigabe (Server `vollziehen`, LLH-2525). Die
  // Planung (`aendern`) verlangt es nicht und bleibt bei `besatzungGesperrt`.
  const freigaben = freigabenQuery.data;
  const vollzugBesatzungGesperrt =
    zielmodulGrund(einsatzQuery.data, 'einheiten', freigaben) ?? besatzungGesperrt;
  // Die Übernahme laut Plan disponiert Personal (LLH-1555): ohne Schreibrecht dort sperrt sie
  // „Laut Plan“, sobald die Vorlage Personen übernimmt (LLH-2525).
  const uebernahmeGesperrt = zielmodulGrund(einsatzQuery.data, 'personal', freigaben);
  // Vollzug laut Schichtplan (LLH-1555): die Vorlage rechnet der Server; sie nennt Personen und
  // wird ein Besatzungswechsel, braucht also beide Freigaben. Ohne sie oder bei einem Fehler bleibt
  // der Dialog, wie er ist.
  const planSchicht =
    vollzugSchicht != null &&
    folgtPlan(vollzugSchicht) &&
    freigabenQuery.data != null &&
    vollzugBesatzungGesperrt == null
      ? vollzugSchicht
      : null;
  const planVorlageQuery = useQuery({
    queryKey: einsatzKeys.abloesungPlanVorlage(einsatzId, planSchicht?.id ?? 0),
    queryFn: () => ladePlanVorlage(einsatzId, planSchicht?.id ?? 0),
    enabled: planSchicht != null,
    // Je Öffnen frisch: eine Vorlage aus dem Cache kennt eine Personenänderung im selben Block
    // nicht. Geschlossen hat der Schlüssel keinen Beobachter mehr und fällt sofort heraus.
    gcTime: 0,
  });
  const planVorlage =
    planSchicht == null || isNichtGeladen(planVorlageQuery)
      ? undefined
      : (planVorlageQuery.data ?? null);
  const planVorlageLaedt = planSchicht != null && planVorlageQuery.isFetching;
  // Die Felder des Besatzungswechsels, wie Vollzug und Planung sie brauchen (LLH-1319): Personen
  // `null`, solange das Personal lädt, Ziele `undefined`, solange die Einheiten fehlen. Auch ein
  // Fehler bleibt `undefined`: die Ziele eines geplanten Wechsels sind dann unbekannt, nicht leer.
  const besatzungProps = (schicht: Abloesung) => ({
    bisherigeBesatzung: bisherigeBesatzung(schicht, einheitenQuery.data),
    personen: personalQuery.data
      ? besatzungOptionen(personalQuery.data, einheitenQuery.data ?? [], schicht)
      : null,
    verteilung: einheitenQuery.data ? verteilungZiele(schicht, einheitenQuery.data) : undefined,
    besatzungGesperrt,
  });

  const laufende = useMemo(() => laufendQuery.data ?? [], [laufendQuery.data]);
  // Die Auswahl der Ablöser in Vollzug und Planung. Ohne Einheitenliste (Modul Einheiten gesperrt
  // oder noch nicht geladen) die geplanten mit ihren Namen aus der Schicht, nie nackte IDs und
  // nie eine leere Auswahl ohne Grund (LLH-1542): der Grund steht dann unter dem Feld.
  const abloeserAuswahl = (schicht: Abloesung) =>
    einheitenQuery.data
      ? abloeserOptionen(einheitenQuery.data, laufende, schicht)
      : geplanteAbloeserOptionen(schicht);
  const einheitenGrund = einheitenGesperrt ? MODUL_EINHEITEN_GESPERRT : undefined;
  // Die Abschnittsübergabe schreibt die Unterstellung im Modul Einheiten: Freigabe und
  // Schreibrecht dort (Server `vollziehen`, LLH-1512, LLH-2525).
  const uebergabeGrund = zielmodulGrund(einsatzQuery.data, 'einheiten', freigaben);

  // Stand der geplanten Ablöser (LLH-1131 Teil II): Zeitpunkte aus der Zeitachse, der Raum aus
  // `aktueller_br_id` der Einheit und dem Namen in der Raumliste, der Abruf aus deren `abrufe`
  // (LLH-1309). Die Liste der Räume gehört dem Modul Bereitstellungsräume und wird nur geholt,
  // wenn ein Ablöser oder eine seiner Untereinheiten (LLH-1509) gerade in einem Raum steht (ein
  // abgerufener steht noch im Raum) oder der Vollzug-Dialog offen ist (LLH-1308: „Danach“ bietet
  // die aktiven Räume an).
  const brFrei = istKeyFreigegeben('bereitstellungsraeume', freigabenQuery.data);
  const abloeserImBr = useMemo(() => {
    // Mit den Untereinheiten eines geplanten Verbands (LLH-1509, vom Server am Ablöser).
    const ids = new Set([
      ...laufende.flatMap(abloeserIds),
      ...laufende.flatMap((s) => s.abloeser.flatMap((a) => a.untereinheiten)),
    ]);
    return (einheitenQuery.data ?? []).some((e) => ids.has(e.id) && e.aktueller_br_id != null);
  }, [laufende, einheitenQuery.data]);
  const brQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: brFrei && (abloeserImBr || vollzugSchicht != null),
  });
  // Gesperrt erst, wenn die Freigaben da sind (wie `besatzungGesperrt`). Scheitert die Raumliste,
  // steht der Grund unter „Danach“, statt dass die Räume still fehlen. Der Eintritt in einen Raum
  // schreibt in Bereitstellungsräume: ohne Schreibrecht dort ebenso (LLH-2525).
  const raumGesperrt =
    freigabenQuery.data != null && !brFrei
      ? MODUL_BR_GESPERRT
      : (zielmodulGrund(einsatzQuery.data, 'bereitstellungsraeume', freigaben) ??
        (brFrei && isNichtGeladen(brQuery) ? BR_NICHT_GELADEN : undefined));
  const standJeSchicht = useMemo(() => {
    const m = new Map<number, AbloeserStand[]>();
    if (!periodenQuery.data) return m;
    // Ohne Freigabe des Moduls bleibt auch eine noch im Cache liegende Raumliste außen vor.
    const raeume = brFrei ? brQuery.data : undefined;
    const brNamen = raeume ? new Map(raeume.map((b) => [b.id, b.bezeichnung])) : undefined;
    // Abgerufen im Raum (LLH-1309): aus der Raumliste, die schon für den Namen geholt wird.
    const abrufe = raeume
      ? new Map(
          raeume.flatMap((b) =>
            b.abrufe.map((a) => [a.einheit_id, { br_id: b.id, seit_at: a.seit_at }] as const),
          ),
        )
      : undefined;
    for (const s of laufende) {
      const stand = buildAbloeserStand(s, {
        perioden: periodenQuery.data,
        einheiten: einheitenQuery.data,
        brNamen,
        abrufe,
      });
      if (stand) m.set(s.id, stand);
    }
    return m;
  }, [laufende, periodenQuery.data, einheitenQuery.data, brFrei, brQuery.data]);
  const vorgaben = useMemo(() => vorgabenQuery.data ?? [], [vorgabenQuery.data]);
  // Erst mit allen drei Quellen: ohne die laufenden stünde jede Einheit kurz „ohne Schicht“.
  const ohneSchicht = useMemo(
    () =>
      einheitenFrei && einheitenQuery.data && periodenQuery.data && laufendQuery.data
        ? findOhneSchicht(einheitenQuery.data, periodenQuery.data, laufendQuery.data)
        : null,
    [einheitenFrei, einheitenQuery.data, periodenQuery.data, laufendQuery.data],
  );

  // ── Live-Zufluss ── Nur die gerenderte Liste nimmt `sichtbar`. Kopfzeile, Zähler,
  // Fälligkeitszahl und freie Einheiten rechnen mit der vollen Menge: die Zahlen dürfen nicht
  // lügen, und „Schicht beginnen" für eine Einheit mit nur zurückgehaltener Schicht lehnte der
  // Server ab.
  const zufluss: Zuflussstand =
    zuflussZustand.einsatzId === einsatzId ? zuflussZustand : LEERER_ZUFLUSSSTAND;
  const { sichtbar, zurueckgehalten, umgeordnet } = teileZufluss(laufende, zufluss);
  // Nachführen im Render (Muster `EtbZeitachse`), nicht im Effekt: der ließe einen Bildaufbau mit
  // veraltetem Stand durch. `nachgefuehrt` liefert `null`, wenn nichts zu tun ist — der Riegel
  // gegen die Schleife.
  if (laufendQuery.data) {
    const neu = nachgefuehrt(zufluss, sichtbar, umgeordnet);
    if (neu || zuflussZustand.einsatzId !== einsatzId) {
      setZuflussZustand({ einsatzId, ...(neu ?? zufluss) });
    }
  }
  const merkeEigene = (id: number) =>
    setZuflussZustand((z) => {
      const basis = z.einsatzId === einsatzId ? z : { einsatzId, ...LEERER_ZUFLUSSSTAND };
      return { ...basis, eigene: new Set([...basis.eigene, id]) };
    });
  // Eine eigene Änderung ordnet ihre Karten sofort ein. Gerufen nach dem Refetch mit dessen Daten;
  // `laufende` ist dann veraltet.
  const ordneEin = (auswahl: (s: Abloesung) => boolean) => {
    const frisch =
      qc.getQueryData<Abloesung[]>(einsatzKeys.abloesungListe(einsatzId, 'laufend')) ?? [];
    setZuflussZustand((z) =>
      z.einsatzId === einsatzId ? { einsatzId, ...eingeordnet(z, frisch.filter(auswahl)) } : z,
    );
  };
  // Funktional: eine gerade eingereihte Vormerkung (`merkeEigene`) darf die Freigabe nicht
  // überschreiben.
  const gibFrei = () =>
    setZuflussZustand((z) => ({
      einsatzId,
      ...freigegeben(z.einsatzId === einsatzId ? z : LEERER_ZUFLUSSSTAND, laufende),
    }));

  // ── Zufluss „Ohne Schicht“ ── Gleiche Regeln: neue Einheiten warten hinter dem Banner, eine
  // Einheit, die eine Schicht bekommt, fällt sofort weg, die Folge bleibt eingefroren. Eigene
  // Neuzugänge gibt es nicht: die Seite legt keine Einheit an. Der Zähler rechnet mit der vollen
  // Menge.
  const ohneStand: Zuflussstand =
    ohneZustand.einsatzId === einsatzId ? ohneZustand : LEERER_ZUFLUSSSTAND;
  const ohneGeteilt = teileZuflussNach(ohneSchicht ?? [], ohneStand, BEGINN_DER_PERIODE);
  if (ohneSchicht) {
    const neu = nachgefuehrtNach(
      ohneStand,
      ohneGeteilt.sichtbar,
      ohneGeteilt.umgeordnet,
      BEGINN_DER_PERIODE,
    );
    if (neu || ohneZustand.einsatzId !== einsatzId) {
      setOhneZustand({ einsatzId, ...(neu ?? ohneStand) });
    }
  }
  const gibOhneFrei = () =>
    setOhneZustand((z) => ({
      einsatzId,
      ...freigegebenNach(
        z.einsatzId === einsatzId ? z : LEERER_ZUFLUSSSTAND,
        ohneSchicht ?? [],
        BEGINN_DER_PERIODE,
      ),
    }));

  // ── Sprung `?schicht=<id>` (LLH-1131 Teil II, `frontend/AGENTS.md` „Deeplink-Muster“) ──
  // Ein Sprung ist wie ein Ansichtswechsel die Bitte, den aktuellen Stand zu sehen: er gibt die
  // zurückgehaltenen Schichten frei, auch die gesuchte.
  const springeZu = (id: number) => {
    setHervorhebung({ id });
    setScrollZiel(id);
  };
  const deeplinkHinweis = useQueryParamSelektion(
    'schicht',
    deeplinkStand([laufendQuery, einsatzQuery]),
    (id) => {
      if (laufende.some((x) => x.id === id)) {
        gibFrei();
        gibOhneFrei();
        setSprungAnsicht('laufend');
        springeZu(id);
      } else {
        setSucheSchicht(id);
      }
    },
  );
  const { melde: meldeUnbekannt } = deeplinkHinweis;
  // Nicht unter den laufenden: die vergangenen beider Status laden, dann entscheiden. Erst wenn
  // beide frisch stehen, sonst entschiede ein alter Stand. Fehlt die Schicht in beiden, gibt es sie
  // nicht (mehr): dann steht die Hinweisleiste (LLH-1827); scheitert ein Abruf, bleibt es still.
  const vergangenBereit = (q: { isFetched: boolean; isFetching: boolean }) =>
    q.isFetched && !q.isFetching;
  const abgeloestBereit = vergangenBereit(abgeloestQuery);
  const beendetBereit = vergangenBereit(beendetQuery);
  useEffect(() => {
    if (sucheSchicht == null || !abgeloestBereit || !beendetBereit) return;
    const status: Vergangen | null = abgeloestQuery.data?.some((x) => x.id === sucheSchicht)
      ? 'abgeloest'
      : beendetQuery.data?.some((x) => x.id === sucheSchicht)
        ? 'beendet'
        : null;
    if (status) {
      setSprungAnsicht('vergangen');
      setVergangen(status);
      setHervorhebung({ id: sucheSchicht });
      setScrollZiel(sucheSchicht);
    } else if (abgeloestQuery.isSuccess && beendetQuery.isSuccess) {
      meldeUnbekannt(sucheSchicht);
    }
    setSucheSchicht(null);
  }, [
    sucheSchicht,
    abgeloestBereit,
    beendetBereit,
    abgeloestQuery.data,
    beendetQuery.data,
    abgeloestQuery.isSuccess,
    beendetQuery.isSuccess,
    meldeUnbekannt,
    setVergangen,
  ]);
  // Einmal ins Bild rollen, sobald die Karte steht (nach dem Ansichtswechsel).
  useEffect(() => {
    if (scrollZiel == null) return;
    const karte = document.querySelector(
      `[data-lfh="abloesung-karte"][data-schicht-id="${scrollZiel}"]`,
    );
    if (!karte) return;
    karte.scrollIntoView?.({ block: 'center' });
    setScrollZiel(null);
    // Die Karte erscheint mit der Ansicht, mit den Daten ihrer Liste oder mit der Freigabe.
  }, [
    scrollZiel,
    ansicht,
    vergangen,
    laufendQuery.data,
    abgeloestQuery.data,
    beendetQuery.data,
    zuflussZustand,
  ]);
  useEffect(() => {
    if (!hervorhebung) return;
    const frist = window.setTimeout(() => setHervorhebung(null), SCHICHT_HERVORHEBUNG_MS);
    return () => window.clearTimeout(frist);
  }, [hervorhebung]);

  // Einheiten ohne laufende Schicht — nur sie können beginnen oder ablösen.
  const freieEinheiten: EinheitAuswahl[] = useMemo(() => {
    const belegt = new Set(laufende.map((a) => a.einheit_id));
    return (einheitenQuery.data ?? [])
      .filter((e) => !belegt.has(e.id))
      .map((e) => ({ value: e.id, label: e.name }));
  }, [einheitenQuery.data, laufende]);
  const vorgabeJeEinheit = useMemo(() => {
    const jeAbschnitt = new Map(
      vorgaben
        .filter((v) => v.rhythmus_minuten != null)
        .map((v) => [v.abschnitt_id, v.rhythmus_minuten!]),
    );
    const m = new Map<number, number>();
    for (const e of einheitenQuery.data ?? []) {
      const v = e.abschnitt_id != null ? jeAbschnitt.get(e.abschnitt_id) : undefined;
      if (v != null) m.set(e.id, v);
    }
    return m;
  }, [einheitenQuery.data, vorgaben]);
  // Wie `offenes_eintreffen` im Server: das Eintreffen der letzten, noch offenen Periode.
  const eintreffenJeEinheit = useMemo(() => {
    if (!periodenQuery.data) return null;
    const m = new Map<number, string>();
    for (const { einheit_id, perioden } of periodenQuery.data) {
      const letzte = perioden[perioden.length - 1];
      if (letzte && !letzte.ende_at && letzte.eintreffen_at)
        m.set(einheit_id, letzte.eintreffen_at);
    }
    return m;
  }, [periodenQuery.data]);

  const invalidiere = () => qc.invalidateQueries({ queryKey: einsatzKeys.abloesungen(einsatzId) });
  // Vollzug und Rücknahme können den Abschnitt von Einheiten ändern (LLH-1132); das Ereignis
  // `einheit` kommt live, der eigene Tab gleicht sofort ab.
  const invalidiereEinheiten = () =>
    qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
  const invalidiereBesatzung = () => {
    invalidiereEinheiten();
    qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
  };

  // Fehler stehen im jeweiligen Dialog (SpeicherFehler); `mutateAsync` lehnt ab, die Hülle lässt
  // die Felder stehen.
  const beginnenMut = useMutation({
    mutationFn: (body: Parameters<typeof beginneSchicht>[1]) => beginneSchicht(einsatzId, body),
    onSuccess: (a) => {
      merkeEigene(a.id);
      invalidiere();
      message.success(`Schicht von ${a.einheit_name} begonnen`);
    },
  });
  /*
   * Die Rücknahme hat zwei Wege mit je eigenem Fehlerort (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): der Knopf an der abgelösten Karte meldet an der Karte, Rückgängig aus
   * dem Toast im Hinweis der Seite — die Karte ist dann meist nicht zu sehen. Beide Gründe kommen
   * aus den Callbacks, nicht aus `mutation.error`: der kennt nur den letzten Aufruf.
   */
  const kartenFehler = useZeilenFehler<number>();
  const [rueckgaengigFehler, setRueckgaengigFehler] = useState<unknown>(null);
  const ruecknahmeErfolg = (a: Abloesung) => {
    // Die zurückgenommene Schicht kehrt in die laufenden zurück — als eigene Handlung.
    merkeEigene(a.id);
    invalidiere();
    invalidiereBesatzung();
    message.success(`Vollzug der Ablösung ${a.einheit_name} zurückgenommen`);
  };
  const zuruecknehmenMut = useMutation({
    mutationFn: (abloesungId: number) => nimmVollzugZurueck(einsatzId, abloesungId),
    onMutate: (abloesungId) => kartenFehler.beginne(abloesungId),
    onSuccess: ruecknahmeErfolg,
    onError: (e, abloesungId) => {
      kartenFehler.melde(abloesungId, e, 'Rücknahme fehlgeschlagen');
      invalidiere();
    },
  });
  // Die nächste Rücknahme aus dem Toast räumt den Grund der vorigen.
  const rueckgaengigMut = useMutation({
    mutationFn: (abloesungId: number) => nimmVollzugZurueck(einsatzId, abloesungId),
    onMutate: () => setRueckgaengigFehler(null),
    onSuccess: ruecknahmeErfolg,
    onError: (e) => {
      setRueckgaengigFehler(e);
      invalidiere();
    },
  });
  const vollzugMut = useMutation({
    mutationFn: ({
      abloesungId,
      body,
    }: {
      abloesungId: number;
      body: Parameters<typeof vollzieheAbloesung>[2];
    }) => vollzieheAbloesung(einsatzId, abloesungId, body),
    // Der Vollzug hat einen serverseitigen Rückweg → Rückgängig-Toast statt Rückfrage. Der Dialog
    // davor erfasst Zeitpunkt und Ablöser, er ist keine Rückfrage.
    onSuccess: (v) => {
      // Je Ablöser eine Folgeschicht (LLH-1132): jede ist eine eigene Handlung.
      for (const f of v.folgeschichten) merkeEigene(f.id);
      invalidiere();
      if (v.abgeloest.abschnitt_uebergeben) invalidiereEinheiten();
      // Der Besatzungswechsel (LLH-1150) hängt Personen um: Einheiten und Personal gleichen ab.
      const wechsel = v.abgeloest.art === 'besatzung';
      if (wechsel) invalidiereBesatzung();
      const durch = abloeserText(v.abgeloest);
      const text = wechsel
        ? `Besatzungswechsel vollzogen: ${v.abgeloest.einheit_name}, neu ${besatzungText(v.abgeloest, 'neu') ?? ''}`
        : durch
          ? `Ablösung vollzogen: ${v.abgeloest.einheit_name} durch ${durch}`
          : `Ablösung vollzogen: ${v.abgeloest.einheit_name}`;
      zeigeRueckgaengig(message, text, () => rueckgaengigMut.mutate(v.abgeloest.id));
    },
  });
  // „Planung aufheben“ direkt an der Karte (LLH-2418, A1): kein Dialog, der einen Fehler zeigte,
  // also steht der Grund wie bei der Rücknahme an genau dieser Karte.
  const planungAufhebenMut = useMutation({
    mutationFn: (a: Abloesung) => aendereSchicht(einsatzId, a.id, planungAufhebenBody(a)),
    onMutate: (a) => kartenFehler.beginne(a.id),
    onSuccess: () => {
      message.success('Planung aufgehoben');
      void invalidiere();
    },
    onError: (e, a) => {
      kartenFehler.melde(a.id, e, 'Planung nicht aufgehoben');
      void invalidiere();
    },
  });
  const aendernMut = useMutation({
    mutationFn: ({
      abloesungId,
      body,
    }: {
      abloesungId: number;
      body: Parameters<typeof aendereSchicht>[2];
    }) => aendereSchicht(einsatzId, abloesungId, body),
    // Rhythmus oder Beginn verschieben die Fälligkeit: die eigene Karte rückt erst nach dem Refetch
    // an ihren Platz, sonst stünde sie mit altem Inhalt am neuen. Trifft der Live-Refetch vor der
    // eigenen Antwort ein, meldet das Banner diese eine Rundreise lang „Reihenfolge geändert".
    // Scheitert der Refetch, zeigt der nächste Abruf die Änderung wie eine fremde hinter dem
    // Banner.
    onSuccess: async (a, { body }) => {
      message.success('Schicht geändert');
      // Plausibilität beim Planen (LLH-1131): die Planung gilt, der Server warnt nur.
      // Geplant wird als Liste (LLH-1132); die Einzelangabe ist Bestand.
      if (body.abloesende_einheit_id != null || (body.abloeser_ids?.length ?? 0) > 0) {
        for (const w of a.planung_warnungen) {
          message.warning(planungWarnungText(w, konventionen));
        }
      }
      if (body.rhythmus_minuten === undefined && body.beginn_at === undefined) {
        void invalidiere();
        return;
      }
      await invalidiere();
      ordneEin((s) => s.id === a.id);
    },
  });

  // Ausgabewege des Schichtplans im Seitenkopf, solange die Ansicht Schichtplan steht (LLH-1836).
  const ausgabe = useSchichtplanAusgabe({
    einsatzId,
    einsatzBezeichnung: () => einsatzQuery.data?.bezeichnung ?? '',
    personalFrei: freigabeVon('personal', freigabenQuery.data),
  });

  if (
    einsatzQuery.isLoading ||
    (!vorgabeEntschieden && parseAbloesungAnsicht(searchParams) == null)
  ) {
    return (
      <div style={{ textAlign: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!einsatzQuery.data) {
    return <Alert type="error" title="Einsatz nicht gefunden oder kein Zugriff" showIcon />;
  }
  const einsatz = einsatzQuery.data;
  const faellig = countFaellige(laufende, jetzt);
  // Ist „Ohne Schicht“ gesperrt, gilt die Ansicht nicht, auch wenn die Sperre erst später kam.
  const wirksam: Ansicht = ansicht === 'ohne-schicht' && einheitenGesperrt ? 'laufend' : ansicht;
  const vergangenQuery = vergangen === 'abgeloest' ? abgeloestQuery : beendetQuery;
  const listenArt = wirksam === 'laufend' ? 'laufend' : vergangen;
  const listenQuery = wirksam === 'laufend' ? laufendQuery : vergangenQuery;
  const liste =
    wirksam === 'laufend' ? sichtbar : wirksam === 'vergangen' ? (vergangenQuery.data ?? []) : [];
  // Ohne Stand (gescheitert oder ohne Netz angehalten) steht der Ladefehler, kein Leerzustand
  // (LLH-2376): „Keine laufenden …“ wäre eine Aussage über eine Lage, die niemand geladen hat.
  const listeOhneStand = abrufOhneStand(listenQuery);
  const banner =
    wirksam === 'laufend'
      ? {
          zeigen: zurueckgehalten.length > 0 || umgeordnet,
          text: zuflussText(zurueckgehalten, jetzt, umgeordnet ? sichtbar : null),
          kurz: sammelbannerKurz(zurueckgehalten.length, umgeordnet),
          onKlick: gibFrei,
        }
      : wirksam === 'ohne-schicht'
        ? {
            zeigen: ohneGeteilt.zurueckgehalten.length > 0 || ohneGeteilt.umgeordnet,
            text: ohneSchichtZuflussText(
              ohneGeteilt.zurueckgehalten.length,
              ohneGeteilt.umgeordnet,
            ),
            kurz: sammelbannerKurz(ohneGeteilt.zurueckgehalten.length, ohneGeteilt.umgeordnet),
            onKlick: gibOhneFrei,
          }
        : null;
  const oeffneBeginnen = (vorbelegt?: number) => {
    beginnenMut.reset();
    setBeginnenVorbelegt(vorbelegt);
    setBeginnenOffen(true);
  };
  const ohneZahl = ohneSchicht?.length;
  // Startfläche der leeren laufenden Schichten (LLH-2640): die Wege, die eine Schicht anlegen.
  // Ohne Modul Einheiten kein „Schicht beginnen“, ohne Modul Personal kein Einlesen (der Grund
  // des fehlenden Moduls steht schon unter der Werkzeugzeile bzw. gilt für die ganze Seite).
  // „Blöcke erzeugen“ fehlt: es hängt am Editor des Schichtplans und ist nur dort erreichbar.
  // Ohne Einheit im Einsatz fehlt „Schicht beginnen“: es gäbe keine, die eine Schicht beginnt.
  const anfangsWege: SeitenAnfangEinstieg[] = [
    ...(einheitenFrei && ohneZahl !== 0
      ? [
          {
            label: 'Schicht beginnen',
            icon: IconPlayKreis,
            zahl: ohneZahl ?? null,
            zahlWort: zahlWort(ohneZahl, ['Einheit ohne Schicht', 'Einheiten ohne Schicht']),
            onClick: () => oeffneBeginnen(),
          },
        ]
      : []),
    ...(personalFrei
      ? [
          {
            label: 'Schichtplan einlesen',
            icon: IconHochladen,
            onClick: () => setEinlesenOffen(true),
            gesperrt: darfSchreiben
              ? (zielmodulGrund(einsatz, 'personal', freigabenQuery.data) ?? null)
              : null,
          },
        ]
      : []),
  ];
  const [anfangsHauptweg, ...anfangsNebenwege] = anfangsWege;
  // Jede Quelle kann scheitern, auch die Freigaben, an denen die Abrufe hängen (direkt über
  // `?ansicht=ohne-schicht` geöffnet); dann steht der Fehler statt eines ewigen Ladens.
  // Ohne Netz angehalten gilt wie gescheitert, sonst drehte der Spinner bis zum nächsten Netz
  // (LLH-2376).
  const ohneQuellen = [freigabenQuery, einheitenQuery, periodenQuery, laufendQuery] as const;
  const ohneFehler = ohneQuellen.some((q) => isNichtGeladen(q));
  const ohneNeuAbrufen = () => {
    for (const q of ohneQuellen) if (isNichtGeladen(q)) void q.refetch();
  };
  // Auf dem Handschirm tragen die Segmente keine Zahl (Platz neben dem Banner, LLH-1128); der
  // Kopf nennt sie dort wie überall. Im Handschuh-Betrieb bricht „Ohne Schicht“ zudem in zwei
  // Zeilen: das Segment ist dort 72 px hoch, und einzeilig bliebe neben drei Segmenten kein Platz
  // für „1 neu“ (gemessen in `e2e/gate1-ueberlauf.spec.ts`).
  const segmentZahl = (n: number | undefined) => (istSchmal || n == null ? '' : ` (${n})`);
  const ohneWort = istSchmal && token.controlHeight >= 72 ? 'Ohne\nSchicht' : 'Ohne Schicht';
  // Ein Ansichtswechsel ist die Bitte, den aktuellen Stand zu sehen.
  const wechsleAnsicht = (w: Ansicht) => {
    gibFrei();
    gibOhneFrei();
    setAnsicht(w);
  };

  const istAnsichtImKopf = isHandy && istSchmal;
  const ansichtWahl = istSchmal && (
    <Segmentleiste
      beschriftung="Ansicht"
      wert={wirksam === 'plan' ? 'plan' : 'schichten'}
      onWechsel={(w) => wechsleAnsicht(w === 'plan' ? 'plan' : 'laufend')}
      optionen={[
        { wert: 'schichten', label: 'Schichten' },
        { wert: 'plan', label: 'Plan' },
      ]}
      style={istAnsichtImKopf ? undefined : { marginBottom: token.margin }}
    />
  );

  return (
    <EinsatzSeite
      titel="Ablösung"
      // Zahlen nur mit Stand: ohne Netz angehalten hieße „0 laufend“ sonst „es gibt keine“
      // (LLH-2376); bis dahin hält der Platzhalter die Breite.
      // Steht die Startfläche, sagt sie das Nichts; der Kopf trägt dann keine Nullen (LLH-2640).
      meta={
        laufendQuery.data != null &&
        !(laufende.length === 0 && wirksam === 'laufend' && anfangsHauptweg)
          ? // Im Kopf am Handy ist neben der Ansicht oft nur für den ersten Teil Platz: Was drängt, vorn.
            [
              ...(istAnsichtImKopf && faellig > 0
                ? [`${faellig} fällig`, `${laufende.length} laufend`]
                : [`${laufende.length} laufend`, `${faellig} fällig`]),
              ...(ohneZahl ? [`${ohneZahl} ohne Schicht`] : []),
            ].join(' · ')
          : undefined
      }
      metaPlatzhalter="0 laufend · 0 fällig"
      dataUpdatedAt={laufendQuery.dataUpdatedAt}
      // Vorgaben (Schichtmodell, Schichtlänge je Abschnitt, Dienst und Ruhe) stehen an einem Ort,
      // in den Einstellungen des Einsatzes (LLH-2418, A4); hier nur der Sprung dorthin.
      weitere={{
        name: 'Weitere Aktionen zur Ablösung',
        eintraege: [
          ...(wirksam === 'plan' ? ausgabe.nebenwege : []),
          {
            key: 'vorgaben',
            label: 'Vorgaben',
            ziel: einsatzVorgabePfad,
            sprung: true,
            onWahl: () => void navigate(einsatzVorgabePfad),
          },
        ],
      }}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: 'Ablösung' },
          ]}
        />
      }
      // Gesperrt statt versteckt: der Hinweis darunter nennt den Grund.
      haupt={
        // Ohne Modul Einheiten gibt es keine Einheit zur Wahl (LLH-1462): gesperrt, der Grund
        // steht sichtbar unter der Werkzeugzeile. Ebenso, solange die Freigaben unbekannt sind:
        // der Dialog öffnete sonst ohne wählbare Einheit (ihr Fehler steht im Einsatzrahmen).
        // Im Schichtplan führt „Block anlegen“ (LLH-2418, A2): dort kein „Schicht beginnen“.
        wirksam === 'plan' ? undefined : (
          <Button
            type="primary"
            disabled={!darfSchreiben || !einheitenFrei}
            aria-describedby={darfSchreiben && einheitenGesperrt ? 'abloesung-sperre' : undefined}
            onClick={() => oeffneBeginnen()}
          >
            Schicht beginnen
          </Button>
        )
      }
      aktionen={istAnsichtImKopf && ansichtWahl}
      isHauptImKopf={!darfSchreiben || einheitenGesperrt}
      neueZeile={
        darfSchreiben && einheitenFrei && wirksam !== 'plan' ? () => oeffneBeginnen() : undefined
      }
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (!darfSchreiben || rueckgaengigFehler != null) && (
          <SeitenHinweise
            rechteFehlt={!darfSchreiben}
            rechteText={abloesungRechteText(einsatz)}
            fehler={rueckgaengigFehler}
            fehlerTitel="Nicht zurückgenommen"
            fehlerFallback="Rücknahme fehlgeschlagen"
          />
        )
      }
    >
      {/* Auf dem Handschirm trüge die Werkzeugzeile neben vier Segmenten kein Banner mehr (im
          Handschuh-Betrieb füllen vier allein die Zeile, LLH-1554). Dort wählt eine eigene Leiste
          darüber zwischen den Schichten und dem Plan; die Werkzeugzeile bleibt wie bisher. Im neuen
          Rahmen steht sie im Kopf, der dort nur eine Zeile ist: So beginnt die Liste höher. */}
      <DeeplinkHinweis lage={deeplinkHinweis} sache="Schicht" />
      {!istAnsichtImKopf && ansichtWahl}
      {/* Die Werkzeugzeile: immer gerendert (auf dem Handschirm außer im Plan), `nowrap`,
          Mindesthöhe = Steuerhöhe + 2 px Rahmen (Segmentleiste und Banner tragen beide einen
          1-px-Rand). Das Banner ändert ihre Höhe nicht, also verschiebt es keine Karte. */}
      {!(istSchmal && wirksam === 'plan') && (
        <Flex
          // Schmal nur `marginXS` (Muster Verpflegung, LLH-1040): die Segmente rücken in ihrer Zelle
          // um den Zielabstand ein, die Ziele stehen so weiter ≥ 16 px auseinander.
          gap={istSchmal ? token.marginXS : token.marginSM}
          align="center"
          data-lfh="abloesung-werkzeugzeile"
          style={{ marginBottom: token.margin, minHeight: token.controlHeight + 2 }}
        >
          <Segmentleiste
            beschriftung={istSchmal ? 'Schichten' : 'Ansicht'}
            wert={wirksam}
            onWechsel={wechsleAnsicht}
            optionen={[
              { wert: 'laufend', label: `Laufend${segmentZahl(laufende.length)}` },
              {
                wert: 'ohne-schicht',
                label: `${ohneWort}${segmentZahl(ohneZahl)}`,
                gesperrt: einheitenGesperrt ? MODUL_EINHEITEN_GESPERRT : undefined,
              },
              { wert: 'vergangen', label: 'Vergangen' },
              ...(istSchmal ? [] : [{ wert: 'plan' as const, label: 'Schichtplan' }]),
            ]}
            style={{ flex: 'none' }}
          />
          {banner?.zeigen && (
            <Sammelbanner
              aktion={{ label: 'anzeigen', onKlick: banner.onKlick }}
              kurz={istSchmal ? banner.kurz : undefined}
              style={{ flex: '1 1 0', minWidth: 0, flexWrap: 'nowrap', paddingBlock: 0 }}
            >
              <span
                title={banner.text}
                style={{
                  display: 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {banner.text}
              </span>
            </Sammelbanner>
          )}
        </Flex>
      )}
      {/* Der Grund des gesperrten Segments sichtbar unter der Leiste (LLH-1462, LFH-1078): der
          Tooltip des Segments erreicht kein Tablet, und im Segment selbst fehlt neben dem Banner
          der Platz. Er hängt nur an den Freigaben, verschiebt also beim Arbeiten nichts. */}
      {einheitenGesperrt && (
        <Typography.Text
          type="secondary"
          id="abloesung-sperre"
          data-lfh="abloesung-sperre"
          style={{ display: 'block', marginTop: -token.marginXS, marginBottom: token.margin }}
        >
          {`${darfSchreiben ? 'Schicht beginnen, Ohne Schicht' : 'Ohne Schicht'} · ${MODUL_EINHEITEN_GESPERRT}`}
        </Typography.Text>
      )}
      {/* Die vergangenen Schichten nach Status (LLH-1128). Eine eigene Zeile: in dieser Ansicht
          steht kein Banner, und neben der Ansichtsleiste fehlte auf dem Handschirm der Platz. */}
      {wirksam === 'vergangen' && (
        <Segmentleiste
          beschriftung="Vergangene Schichten"
          wert={vergangen}
          onWechsel={setVergangen}
          optionen={[
            { wert: 'abgeloest', label: 'Abgelöst' },
            { wert: 'beendet', label: 'Beendet' },
          ]}
          style={{ marginBottom: token.margin }}
        />
      )}

      {wirksam === 'plan' ? (
        <SchichtplanAnsicht
          einsatzId={einsatzId}
          einsatzBeginn={einsatz.begonnen_at}
          einsatz={einsatz}
          darfSchreiben={darfSchreiben}
          abschnitte={vorgaben}
          wechselSprung={parseAbloesungWechsel(searchParams)}
          wechselSprungKennung={location.key}
          onVollziehen={(id) => {
            const x = laufende.find((s) => s.id === id);
            // Die Leiste kennt die Schicht vor der Liste der laufenden (eigener Abruf): nicht
            // stumm bleiben, sondern sagen, dass die Schicht nachgeladen wird.
            if (!x) {
              message.warning('Schicht wird noch geladen');
              void laufendQuery.refetch();
              return;
            }
            vollzugMut.reset();
            setVollzugSchicht(x);
          }}
          abschnitteBereit={!vorgabenQuery.isPending}
          // Einlesen teilt Personal ein: Freigabe und Schreibrecht dort (LLH-2525).
          einlesen={
            darfSchreiben &&
            personalFrei &&
            darfZielmodulSchreiben(einsatz, 'personal', freigabenQuery.data)
          }
          werkzeuge={
            <>
              {/* „Druckansicht“ und „Excel“ stehen im Seitenkopf (LLH-1836); ihr Fehler hier. */}
              {ausgabe.fehler != null && <div style={{ flexBasis: '100%' }}>{ausgabe.fehler}</div>}
            </>
          }
        />
      ) : wirksam === 'ohne-schicht' ? (
        <>
          {ohneFehler && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginSM }}
              title="Einheiten ohne Schicht konnten nicht geladen werden"
              action={<Button onClick={ohneNeuAbrufen}>Erneut abrufen</Button>}
            />
          )}
          {ohneSchicht == null ? (
            !ohneFehler && <Spin />
          ) : ohneSchicht.length === 0 ? (
            <SeitenLeer titel="Keine Einheit ohne Schicht" />
          ) : (
            <section aria-label="Einheiten ohne Schicht">
              {ohneGeteilt.sichtbar.map((e: OhneSchicht) => (
                <OhneSchichtKarte
                  key={e.id}
                  eintrag={e}
                  darfSchreiben={darfSchreiben}
                  onBeginnen={(x) => oeffneBeginnen(x.id)}
                />
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          {(isNichtGeladen(listenQuery) || listeOhneStand) && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginSM }}
              title="Ablösungen konnten nicht geladen werden"
            />
          )}
          {/* Ohne Raumliste fehlen Raum und Abruf der Ablöser; das soll nicht wie „nicht
              abgerufen“ aussehen (LLH-1309). */}
          {wirksam === 'laufend' && brFrei && abloeserImBr && brQuery.isError && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: token.marginSM }}
              title={BR_NICHT_GELADEN}
            />
          )}
          {listenQuery.isLoading ? (
            <Spin />
          ) : listeOhneStand ? null : liste.length === 0 &&
            wirksam === 'laufend' &&
            laufende.length === 0 &&
            anfangsHauptweg ? (
            <SeitenAnfang
              titel={LEER.laufend}
              einstiege={[anfangsHauptweg, ...anfangsNebenwege]}
              gesperrt={darfSchreiben ? null : abloesungRechteText(einsatz)}
            />
          ) : liste.length === 0 ? (
            <SeitenLeer titel={LEER[listenArt]} />
          ) : (
            <section aria-label={BEREICH[listenArt]}>
              {liste.map((s) => (
                <AbloesungKarte
                  key={s.id}
                  schicht={s}
                  jetzt={jetzt}
                  darfSchreiben={darfSchreiben}
                  onVollziehen={(x) => {
                    vollzugMut.reset();
                    setVollzugSchicht(x);
                  }}
                  onAbloeserPlanen={(x) => {
                    aendernMut.reset();
                    setAbloeserSchicht(x);
                  }}
                  onRhythmusAendern={(x) => {
                    aendernMut.reset();
                    const v = vorgaben.find(
                      (g) => g.abschnitt_id === x.abschnitt_id,
                    )?.rhythmus_minuten;
                    // Rangfolge wie im Server: Abschnitt vor Einsatz (LLH-1122).
                    const vorgabe =
                      v != null
                        ? abschnittVorgabe(dauer(v))
                        : einsatzVorgabeKurz != null
                          ? einsatzVorgabe(einsatzVorgabeKurz)
                          : undefined;
                    setRhythmusZiel({ art: 'schicht', schicht: x, vorgabe });
                  }}
                  onPlanungAufheben={(x) => planungAufhebenMut.mutate(x)}
                  onZuruecknehmen={(x) => zuruecknehmenMut.mutate(x.id)}
                  einsatzWechselzeiten={einsatzModell?.typ === 'wechselzeiten'}
                  fehlerGrund={kartenFehler.grund(s.id)}
                  abloeserStand={standJeSchicht.get(s.id) ?? null}
                  hervorgehoben={hervorhebung?.id === s.id}
                />
              ))}
            </section>
          )}
          {/* Unter der Liste, damit es keine Karte verschiebt (LLH-2362). */}
          {wirksam === 'laufend' && (
            <div style={{ marginTop: token.margin }}>
              <DienstzeitPaneel
                einsatzId={einsatzId}
                einheitenFrei={einheitenFrei}
                personalFrei={personalFrei}
                jetzt={jetzt}
              />
            </div>
          )}
        </>
      )}

      {/* Dialoge werden je Ziel frisch montiert: `initialValues` greift nur beim Einhängen, und
          der Speicher von rc-field-form überlebt sonst ein Schließen. */}
      {beginnenOffen && (
        <SchichtBeginnenDialog
          offen
          einheiten={freieEinheiten}
          vorbelegt={beginnenVorbelegt}
          vorgabeJeEinheit={vorgabeJeEinheit}
          einsatzVorgabe={einsatzVorgabeKurz}
          eintreffenJeEinheit={eintreffenJeEinheit}
          laeuft={beginnenMut.isPending}
          fehler={beginnenMut.error}
          onErfassen={(body) => beginnenMut.mutateAsync(body)}
          onSchliessen={() => setBeginnenOffen(false)}
        />
      )}
      {einlesenOffen && (
        <SchichtplanEinlesen
          einsatzId={einsatzId}
          offen
          onSchliessen={() => setEinlesenOffen(false)}
        />
      )}
      {vollzugSchicht && (
        <VollzugDialog
          key={vollzugSchicht.id}
          schicht={vollzugSchicht}
          einheiten={abloeserAuswahl(vollzugSchicht)}
          einheitenGesperrt={einheitenGrund}
          // Der Abschnitt der Einheit, wie die Einheitenliste ihn führt; ohne sie (Modul gesperrt)
          // der der Schicht, damit die gesperrte Option mit Grund sichtbar bleibt.
          abschnittName={
            einheitenQuery.data
              ? (einheitenQuery.data.find((e) => e.id === vollzugSchicht.einheit_id)
                  ?.abschnitt_name ?? null)
              : (vollzugSchicht.abschnitt_name ?? null)
          }
          uebergabeGesperrt={uebergabeGrund}
          {...besatzungProps(vollzugSchicht)}
          besatzungGesperrt={vollzugBesatzungGesperrt}
          uebernahmeGesperrt={uebernahmeGesperrt}
          raeume={verbleibRaeume(brFrei ? brQuery.data : undefined)}
          raumGesperrt={raumGesperrt}
          planVorlage={planVorlage}
          planVorlageLaedt={planVorlageLaedt}
          laeuft={vollzugMut.isPending}
          fehler={vollzugMut.error}
          onErfassen={(body) => vollzugMut.mutateAsync({ abloesungId: vollzugSchicht.id, body })}
          onSchliessen={() => setVollzugSchicht(null)}
        />
      )}
      {abloeserSchicht && (
        <AbloeserDialog
          key={abloeserSchicht.id}
          schicht={abloeserSchicht}
          einheiten={abloeserAuswahl(abloeserSchicht)}
          einheitenGesperrt={einheitenGrund}
          {...besatzungProps(abloeserSchicht)}
          laeuft={aendernMut.isPending}
          fehler={aendernMut.error}
          onErfassen={(eingabe) =>
            aendernMut.mutateAsync({ abloesungId: abloeserSchicht.id, body: eingabe })
          }
          onSchliessen={() => setAbloeserSchicht(null)}
        />
      )}
      {rhythmusZiel?.art === 'schicht' && (
        <RhythmusDialog
          key={`s-${rhythmusZiel.schicht.id}`}
          offen
          titel={`Schichtlänge ${rhythmusZiel.schicht.einheit_name}`}
          // Folgt die Schicht der Vorgabe, bleibt das Feld leer — sonst machte ein unverändertes
          // Speichern aus der Vorgabe still einen eigenen Wert.
          minuten={
            rhythmusZiel.schicht.rhythmus_quelle === 'einheit'
              ? rhythmusZiel.schicht.rhythmus_minuten
              : null
          }
          leerErlaubt={rhythmusZiel.vorgabe != null}
          platzhalter={rhythmusZiel.vorgabe}
          laeuft={aendernMut.isPending}
          fehler={aendernMut.error}
          onErfassen={(minuten) =>
            aendernMut.mutateAsync({
              abloesungId: rhythmusZiel.schicht.id,
              body: { rhythmus_minuten: minuten },
            })
          }
          onSchliessen={() => setRhythmusZiel(null)}
        />
      )}
    </EinsatzSeite>
  );
}
