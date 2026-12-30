import { IconChevronHoch, IconKreuz, IconPlus, IconPosteingang } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { Alert, App, Breadcrumb, Button, Spin } from 'antd';
import { Select } from '../components/Select';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { einsatzKeys } from '../api/queryKeys';
import { isNichtGeladen, ohneStand } from '../api/abrufZustand';
import { ladeEinsatz, ladeMitglieder } from '../api/einsaetze';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  darfMeldungKorrigieren,
  darfZielmodulSchreiben,
  nurErfassen,
} from '../einsatz/schreibrecht';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import BeantragtListe from '../einsatz/spiegel/BeantragtListe';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import { useAuth } from '../auth/AuthContext';
import {
  type AbschlussCursor,
  MELDUNGEN_SEITE,
  abschlussCursor,
  bestaetigeMeldung,
  erteileAuftragAusMeldung,
  korrigiereMeldung,
  loeseAuftrag,
  verknuepfeAuftrag,
  ladeMeldung,
  ladeMeldungKennzahlen,
  listeAbgeschlosseneMeldungen,
  listeErledigteBestaetigungUeberfaellig,
  listeOffeneMeldungen,
  markiereLagerelevant,
  setzeMeldungStatus,
  weiseBearbeiterZu,
} from '../api/meldungen';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import type {
  Einheit,
  Meldung,
  MeldungKorrekturPatch,
  MeldungStatus,
  NeueMeldung,
  NeuerAuftrag,
} from '../api/types';
import EinheitUebernahme from './einheit/EinheitUebernahme';
import { KennungsLink } from '../components/kennungsLink';
import {
  einheitDetailPfad,
  meldungenPfad,
  MELDUNGEN_NUR_ERLAUBT,
  RICHTUNG_ERLAUBT,
  OFFEN_ABGESCHLOSSEN_ERLAUBT,
  type MeldungenNur,
  type OffenAbgeschlossen,
  type RichtungFilter,
} from '../routing/deeplinks';
import Filterhinweis from '../components/instrument/Filterhinweis';
import FilterBereich, {
  countEinschraenkungen,
  type GesetzteWahl,
} from '../components/FilterBereich';
import FilterKnopf from '../components/FilterKnopf';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import {
  istAlarmiert,
  isDringendOffen,
  isSofortOffen,
  isUnbearbeitet,
} from '../meldungen/meldungKennzahlen';
import { useAdressWahl, useAdressWert } from '../routing/useAdressWert';
import { erfasseMeldungOfflineFaehig, erfassePersonOfflineFaehig } from '../offline/schreiben';
import { ladeVersorgendeEinheiten, registrierAnzeige } from '../api/einsatzPerson';
import PersonErfassungModal, { type AusMeldung } from '../personen/PersonErfassungModal';
import type { AufnahmeEingabe } from '../personen/AufnahmeFelder';
import { MELDUNG_STATUS, istAbgeschlossen, prioRang } from '../kommunikation';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import MeldungListe from '../meldungen/MeldungListe';
import MeldungFormular from '../meldungen/MeldungFormular';
import MeldungVorschlaege from '../meldungen/MeldungVorschlaege';
import { useStandardRufname } from '../etb/useStandardRufname';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import { meldungsFunktionsOptionen } from '../fuehrung/funktionsOptionenKern';
import AuftragErteilenModal from '../meldungen/AuftragErteilenModal';
import AuftragVerknuepfenModal from '../meldungen/AuftragVerknuepfenModal';
import LagerelevantModal, { type LagerelevantDaten } from '../meldungen/LagerelevantModal';
import { vonOptionenAus } from '../meldungen/MeldungKorrektur';
import EinsatzSeite from '../components/EinsatzSeite';
import {
  Augenbraue,
  Kennzahl,
  Kennzahlenband,
  Paneel,
  Segmentleiste,
  Stapel,
  Textstufe,
  useRollen,
  zahlenzeileAbstand,
} from '../components/instrument';
import type { Speicherung } from '../components/Erfassung';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import {
  SeitenFehler,
  SeitenSkeleton,
  SeitenStandVeraltet,
  istNichtGefunden,
} from '../components/SeitenZustand';
import { segmentLabel } from '../anzeige/anzahl';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { GewanderteGruende } from '../components/GewanderteGruende';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { useViewport } from '../components/useViewport';
import ZumKopfKnopf from '../components/ZumKopfKnopf';
import {
  LISTEN_MAX_SEITEN,
  kopfVerlassen,
  useKopfBeimVerlassen,
} from '../components/listenFenster';
import { MeldungKennzahlZeile, RichtungFilterKnopf } from '../meldungen/MeldungenSchmal';
import { modulName } from '../einsatz/modulRegistry';
import { useModulFreigaben, useSprungSperre } from '../einsatz/useSprungSperre';
import { useFunkrufnamenQuellen } from '../stammdaten/vorschlagsquellen';
import { flaeche } from '../theme/tokens';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';

/**
 * Sortierung der Meldungen: Prio (sofort→dringend→normal), dann eskaliert zuerst (Alarm oben), dann
 * Ereigniszeit absteigend. Meldungen haben keine Frist im Auftrags-Sinn; die Gruppierung nach
 * „unbearbeitet" steht in der Seite.
 */
function vergleicheMeldung(a: Meldung, b: Meldung): number {
  const prio = prioRang(a.prioritaet) - prioRang(b.prioritaet);
  if (prio !== 0) return prio;
  const eskaliert = Number(b.eskaliert) - Number(a.eskaliert);
  if (eskaliert !== 0) return eskaliert;
  return (b.ereigniszeit ?? '').localeCompare(a.ereigniszeit ?? '');
}

/** Phase einer Meldung über die gemeinsame Phasen-Semantik. */
function istErledigt(m: Meldung): boolean {
  return istAbgeschlossen(MELDUNG_STATUS[m.status]?.phase ?? 'offen');
}

/**
 * `?nur=` (LLH-2428): die Regel je Wert ist die des Modulzählers (`crates/lifeline-fachmodule/src/einsatz/zaehler.rs`), damit
 * die Liste zeigt, was die Alarmzeile zählt. Merkmal und Leertext im Wortlaut des Entwurfs.
 */
const NUR_REGEL: Record<MeldungenNur, (m: Meldung) => boolean> = {
  sofort: isSofortOffen,
  dringend: isDringendOffen,
  bestaetigung: istAlarmiert,
  unbearbeitet: isUnbearbeitet,
};
const NUR_MERKMAL: Record<MeldungenNur, string> = {
  sofort: 'Sofortmeldungen',
  dringend: 'dringend',
  bestaetigung: 'Bestätigung überfällig',
  unbearbeitet: 'unbearbeitet',
};
const NUR_LEER: Record<MeldungenNur, string> = {
  sofort: 'Keine offenen Sofortmeldungen',
  dringend: 'Keine ungesichteten dringenden Meldungen',
  bestaetigung: 'Keine Bestätigung überfällig',
  unbearbeitet: 'Keine unbearbeiteten Meldungen',
};
const RICHTUNG_MERKMAL: Record<Exclude<RichtungFilter, 'alle'>, string> = {
  intern: 'Intern',
  extern: 'Extern',
};

/** Stabile Vorgabe, damit `memo` an `MeldungKarte` bei fehlenden Mitgliedern greift. */
/** Wahlfläche am Handy im neuen Rahmen, für `aria-controls` der Taste in der Kopfzeile. */
const FILTERFLAECHE_ID = 'meldungen-wahlen';

const KEINE_MITGLIEDER: { benutzer_id: number; anzeigename: string }[] = [];

/** Meldung eines offenen Dialogs samt dem Einsatz, in dem er geöffnet wurde. */
interface DialogAuswahl {
  einsatzId: number;
  meldung: Meldung;
}

/** Schließt nach einem Erfolg nur den Dialog, aus dem er kam, keinen inzwischen geöffneten. */
const ohneDialogZu = (v: { einsatzId: number; meldungId: number }) => (a: DialogAuswahl | null) =>
  a?.einsatzId === v.einsatzId && a.meldung.id === v.meldungId ? null : a;

export default function MeldungenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { token } = useRollen();
  // Beantragte Meldungen am Spiegel (LLH-1492, D13) und auf diesem Gerät vorgemerkte, noch nicht
  // gesendete (LLH-1758): beide über der Liste, getrennt von ihren Daten und Kennzahlen.
  const meldungenAmGeraet = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'meldung');
  const beantragteMeldungen = meldungenAmGeraet.filter((v) => v.antrag != null);
  const nichtGesendeteMeldungen = meldungenAmGeraet.filter((v) => v.antrag == null);
  // Unter `md` Zeile statt Band und Filterknopf statt Auswahlfeld (LFH-974): der Wortlaut der
  // ersten Karte gehört in den ersten Schirm.
  const { istSchmal } = useViewport();
  const isHandy = useHandyRahmen() !== null;
  // Am Handy im neuen Rahmen trägt die Kopfzeile „Filter“ wie bei den Betroffenen (nj8658vv).
  const [isFilterOffen, setIsFilterOffen] = useState(false);
  const filterKnopfRef = useRef<HTMLButtonElement>(null);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const mitgliederQuery = useQuery({
    queryKey: einsatzKeys.mitglieder(einsatzId),
    queryFn: () => ladeMitglieder(einsatzId),
  });
  // Auftrags-Ziele für das Meldung→Auftrag-Formular.
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  // Empfängerfunktion der Erfassung (LLH-1214): Katalog plus lesbare Besetzung.
  const funktionsVorschlaege = useFunktionsVorschlaege(einsatzId);

  // Sicht und Richtung sind Zustand der Adresse (LLH-1826, `frontend/AGENTS.md`, „Ansicht und
  // Filter gehören in die Adresse“): sie überleben Weg und Zurück, die Vorgabe fehlt in der Adresse.
  const [ansicht, setAnsicht] = useAdressWert('sicht', OFFEN_ABGESCHLOSSEN_ERLAUBT, 'offen');
  const [richtungsKey, setRichtung] = useAdressWert('richtung', RICHTUNG_ERLAUBT, 'alle');
  const richtungFilter = richtungsKey === 'alle' ? undefined : richtungsKey;
  const setRichtungFilter = (v: RichtungFilter | undefined) => setRichtung(v ?? 'alle');
  // `?nur=` grenzt die offene Liste auf die Betroffenen eines Hinweises ein (LLH-2428, ADR-0161;
  // `frontend/AGENTS.md`, „Ansicht und Filter gehören in die Adresse“). Nur in der Sicht „Offen“;
  // wer die Sicht wechselt oder einem Einzel-Deeplink folgt, löscht ihn.
  const [nur, setNur] = useAdressWahl('nur', MELDUNGEN_NUR_ERLAUBT);
  const eingrenzung = ansicht === 'offen' ? nur : undefined;
  const selectAnsicht = (neu: OffenAbgeschlossen) => {
    setAnsicht(neu);
    setNur(undefined);
  };
  const filterZuruecksetzen = () => {
    setNur(undefined);
    setRichtung('alle');
  };
  const richtungWaehlen = (v: string) =>
    setRichtung(
      Object.prototype.hasOwnProperty.call(RICHTUNG_ERLAUBT, v) ? (v as RichtungFilter) : 'alle',
    );
  // Ein Dialog gehört zu seinem Einsatz: die Route hat keinen `key`, nach einem Wechsel schriebe
  // er sonst mit der Meldung des vorigen Einsatzes in den neuen. Der Wechsel schließt ihn.
  const [auftragAuswahl, setAuftragAuswahl] = useState<DialogAuswahl | null>(null);
  const [lageAuswahl, setLageAuswahl] = useState<DialogAuswahl | null>(null);
  const auftragMeldung = auftragAuswahl?.einsatzId === einsatzId ? auftragAuswahl.meldung : null;
  const lageMeldung = lageAuswahl?.einsatzId === einsatzId ? lageAuswahl.meldung : null;
  // „Mit Auftrag verknüpfen …“ (LLH-2411): ebenso an den Einsatz gebunden.
  const [verknuepfAuswahl, setVerknuepfAuswahl] = useState<DialogAuswahl | null>(null);
  const verknuepfMeldung =
    verknuepfAuswahl?.einsatzId === einsatzId ? verknuepfAuswahl.meldung : null;
  // „Patient anlegen“ (LLH-1567, design.md D5): dieselbe Maske wie in den Betroffenen, vorbelegt.
  const [patientAuswahl, setPatientAuswahl] = useState<DialogAuswahl | null>(null);
  const patientMeldung = patientAuswahl?.einsatzId === einsatzId ? patientAuswahl.meldung : null;
  // Die Wahl der Maske: vorbelegt wird nur eine Einheit, die dort steht (aktiv, im Einsatz).
  const versorgendeQuery = useQuery({
    queryKey: einsatzKeys.personenEinheiten(einsatzId),
    queryFn: () => ladeVersorgendeEinheiten(einsatzId),
    enabled: patientMeldung != null,
    // Jedes Öffnen fragt neu: auch ein wenige Sekunden alter Cache kann eine aufgelöste Einheit tragen.
    staleTime: 0,
  });
  // Inline-Erfassen-Formular: per Kopf-Knopf auf-/zugeklappt, kein Drawer.
  const [formOffen, setFormOffen] = useState(false);
  // Schnellaktion „Meldung erfassen“ (Sprungpalette; Spec `meldungseingang`, „Das Meldungsformular
  // öffnet sich über die Adresse“): ?neu=1 klappt das Formular auf. Muster wie `TierePage`: erst
  // nach dem Laden des Einsatzes entscheiden, den Parameter immer räumen, einmal je Verlaufseintrag
  // (`useLinkAuftrag`, LLH-1558). Das Recht ist das des Kopf-Knopfs (`darfErfassungBeantragen`).
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  const darfMeldenRoh =
    einsatzQuery.data != null && darfErfassungBeantragen(einsatzQuery.data, 'meldungen');
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    if (darfMeldenRoh) setFormOffen(true);
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, darfMeldenRoh]);
  // Absender/Empfänger aus Einsatz und Stammdaten (LLH-1144); abgerufen nur bei offenem Formular.
  // Die eigene Stelle aus dem ETB belegt die Meldung nach Art vor (LLH-1759).
  const eigeneStelle = useStandardRufname().standard;
  const vorschlagsquellen = useFunkrufnamenQuellen({
    einsatzId,
    funktionen: funktionsVorschlaege,
    uebernahme: true,
    aktiv: formOffen,
  });

  // Offene und abgeschlossene Meldungen getrennt vom Server (LFH-940, design.md D1/D6): die offenen
  // ungeblättert in der Triage-Ordnung, die abgeschlossenen seitenweise und erst in ihrer Ansicht.
  // Jeder Richtungsfilter ist ein eigener Key; beim ersten Wechsel ist er kalt, und ohne Platzhalter
  // zeigte die Seite für die Dauer des Requests „Keine Meldungen" samt „0 offen" — unter Zeitdruck
  // die Sekunde, in der man die Lage falsch abliest.
  const offeneQuery = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', richtungsKey),
    queryFn: () => listeOffeneMeldungen(einsatzId, richtungFilter),
    placeholderData: (prev) => prev,
  });
  // Zahlen über den ganzen Bestand aus einem eigenen Abruf (D3): die abgeschlossenen liegen nicht
  // mehr vollständig im Client.
  const kennzahlenQuery = useQuery({
    queryKey: einsatzKeys.meldungKennzahlen(einsatzId, richtungsKey),
    queryFn: () => ladeMeldungKennzahlen(einsatzId, richtungFilter),
    placeholderData: (prev) => prev,
  });
  // Seitenfenster (LLH-1687, `components/listenFenster.ts`): ein Ereignis lädt höchstens so viele
  // Seiten neu, wie im Fenster liegen; die Cursor rechnet TanStack dabei aus den frischen Seiten
  // nach. Fällt die neueste Seite heraus, führt „Zu den neuesten springen“ zurück.
  const abgeschlosseneQuery = useInfiniteQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'abgeschlossen', richtungsKey),
    queryFn: ({ pageParam }) => listeAbgeschlosseneMeldungen(einsatzId, richtungFilter, pageParam),
    initialPageParam: undefined as AbschlussCursor | undefined,
    maxPages: LISTEN_MAX_SEITEN,
    getNextPageParam: (letzte) =>
      letzte.length < MELDUNGEN_SEITE ? undefined : abschlussCursor(letzte[letzte.length - 1]),
    enabled: ansicht === 'abgeschlossen',
    placeholderData: (prev) => prev,
  });

  // Erledigte Meldungen mit überfälliger Bestätigung: der Zähler zählt quer zur Phase, also zeigt
  // `?nur=bestaetigung` sie neben den offenen Treffern. Nur dann wird geladen. Seitenweise wie
  // „Abgeschlossen“ (LLH-2476), aber ohne Fenster: die Gruppe ist selten länger als eine Seite.
  const erledigteUeberfaelligQuery = useInfiniteQuery({
    queryKey: einsatzKeys.meldungenBestaetigungUeberfaellig(einsatzId, richtungsKey),
    queryFn: ({ pageParam }) =>
      listeErledigteBestaetigungUeberfaellig(einsatzId, richtungFilter, pageParam),
    initialPageParam: undefined as AbschlussCursor | undefined,
    getNextPageParam: (letzte) =>
      letzte.length < MELDUNGEN_SEITE ? undefined : abschlussCursor(letzte[letzte.length - 1]),
    enabled: eingrenzung === 'bestaetigung',
    placeholderData: (prev) => prev,
  });

  // Ableitungen nur bei geändertem Bestand (D6). `offene` sortiert der Client nach: die
  // optimistische Einfügung nach dem Anlegen steht sonst vorn statt an ihrem Triage-Platz.
  const offene = useMemo(
    () => [...(offeneQuery.data ?? [])].sort(vergleicheMeldung),
    [offeneQuery.data],
  );
  const abgeschlossene = useMemo(() => {
    // Zwischen zwei Seitenabrufen kann sich der Bestand verschieben (neu erledigte oben), dann
    // steht eine Meldung kurz in zwei Seiten; die vordere gilt.
    const gesehen = new Set<number>();
    return (abgeschlosseneQuery.data?.pages ?? []).flat().filter((m) => {
      if (gesehen.has(m.id)) return false;
      gesehen.add(m.id);
      return true;
    });
  }, [abgeschlosseneQuery.data]);
  // Ohne Kopf im Fenster (LLH-1687) ist die geladene Zahl keine Position mehr: dann endet „Ältere
  // laden“ allein an `hasNextPage`, und die Zeile nennt keine Gesamtzahl.
  const abgeschlossenSchluessel = einsatzKeys.meldungenPhase(
    einsatzId,
    'abgeschlossen',
    richtungsKey,
  );
  const ohneKopf = kopfVerlassen(abgeschlosseneQuery.data);
  useKopfBeimVerlassen(abgeschlossenSchluessel, ansicht === 'abgeschlossen');
  // Zwei Gruppen in der Offen-Ansicht: die erste Frage der Triage ist „was hat noch niemand
  // angefasst", nicht „was ist am dringendsten". Eine gesichtete Sofortmeldung steht danach unter
  // einer neuen Normalmeldung; das ist gewollt. Innerhalb jeder Gruppe ordnet `vergleicheMeldung` —
  // `offene` ist sortiert, `filter` erhält die Reihenfolge.
  // Unter `?nur=` nur die Betroffenen, mit der Regel des Zählers (`NUR_REGEL`); die Gruppen bleiben.
  const offeneGezeigt = useMemo(
    () => (eingrenzung ? offene.filter(NUR_REGEL[eingrenzung]) : offene),
    [offene, eingrenzung],
  );
  const erledigteUeberfaellige = useMemo(() => {
    if (eingrenzung !== 'bestaetigung') return [];
    // Wie unter „Abgeschlossen“: verschiebt sich der Bestand zwischen zwei Seiten, gilt die vordere.
    const gesehen = new Set<number>();
    return (erledigteUeberfaelligQuery.data?.pages ?? []).flat().filter((m) => {
      if (gesehen.has(m.id)) return false;
      gesehen.add(m.id);
      return true;
    });
  }, [eingrenzung, erledigteUeberfaelligQuery.data]);
  const offeneGruppen = useMemo(() => {
    const neue = offeneGezeigt.filter(isUnbearbeitet);
    const angefasste = offeneGezeigt.filter((m) => !isUnbearbeitet(m));
    return [
      { titel: `Neu (${neue.length})`, meldungen: neue },
      { titel: `In Arbeit (${angefasste.length})`, meldungen: angefasste },
    ].filter((g) => g.meldungen.length > 0);
  }, [offeneGezeigt]);
  // Genau ein Treffer: die Seite hebt ihn selbst hervor (die Alarmzeile kennt keine Kennungen).
  // Erst mit vollständigem Stand, sonst spränge die Hervorhebung beim Nachladen um.
  const isTrefferReady =
    eingrenzung != null &&
    offeneQuery.isSuccess &&
    !offeneQuery.isPlaceholderData &&
    (eingrenzung !== 'bestaetigung' ||
      (erledigteUeberfaelligQuery.isSuccess && !erledigteUeberfaelligQuery.isPlaceholderData));
  const treffer = isTrefferReady ? [...offeneGezeigt, ...erledigteUeberfaellige] : [];
  const einzelTreffer = treffer.length === 1 ? treffer[0].id : null;

  // Cross-Modul-Deeplink ?meldung=<id> hebt die Meldung hervor. Liegt sie nicht in den offenen,
  // holt die Seite sie einzeln (D4) und zeigt sie über der abgeschlossenen Liste, bis sie in einer
  // geladenen Seite auftaucht. Kein Blättern bis zur Meldung. Jeder Deeplink zählt für sich, auch
  // ein zweiter auf dieselbe Meldung (`deeplinkNr`). Antwortet der Einzelabruf mit 404, gibt es die
  // Meldung nicht (mehr): dann steht über der Liste der Hinweis (`DeeplinkHinweis`, LLH-1827), und
  // keine Karte ist hervorgehoben. Ein Klick in eine Karte schließt ihn (Meldungen kennen keine Wahl).
  const [highlightMeldungId, setHighlightMeldungId] = useState<number | null>(null);
  const [verlinkteId, setVerlinkteId] = useState<number | null>(null);
  const [deeplinkNr, setDeeplinkNr] = useState(0);
  // Scroll einmal je Deeplink, sobald die Karte im DOM steht; nicht bei jedem späteren Nachladen.
  const [scrollZiel, setScrollZiel] = useState<number | null>(null);
  const deeplinkHinweis = useQueryParamSelektion('meldung', offeneQuery.isSuccess, (mid) => {
    setRichtungFilter(undefined);
    setNur(undefined);
    setHighlightMeldungId(mid);
    setScrollZiel(mid);
    setDeeplinkNr((n) => n + 1);
    if ((offeneQuery.data ?? []).some((x) => x.id === mid)) {
      setAnsicht('offen');
      // Kein Einzelabruf mehr beobachten: er hinge sonst an jedem Ereignis mit.
      setVerlinkteId(null);
      return;
    }
    setVerlinkteId(mid);
  });
  const verlinkteQuery = useQuery({
    queryKey: einsatzKeys.meldungEinzeln(einsatzId, verlinkteId ?? 0),
    queryFn: () => ladeMeldung(einsatzId, verlinkteId ?? 0),
    enabled: verlinkteId != null,
  });
  const verlinkte =
    verlinkteId != null && verlinkteQuery.data?.id === verlinkteId
      ? verlinkteQuery.data
      : undefined;
  const { melde: meldeUnbekannt, schliesse: schliesseHinweis } = deeplinkHinweis;
  const verlinkteFehlt = verlinkteQuery.isError && istNichtGefunden(verlinkteQuery.error);
  useEffect(() => {
    if (verlinkteId == null || !verlinkteFehlt) return;
    meldeUnbekannt(verlinkteId);
    setVerlinkteId(null);
    setHighlightMeldungId((h) => (h === verlinkteId ? null : h));
    setScrollZiel((z) => (z === verlinkteId ? null : z));
  }, [verlinkteId, verlinkteFehlt, meldeUnbekannt]);
  // Die Ansicht folgt der verlinkten Meldung einmal je Deeplink, nicht jedem späteren Abgleich:
  // sonst risse eine fremde Statusänderung die Ansicht unter der Hand um.
  const [angewandtNr, setAngewandtNr] = useState(0);
  useEffect(() => {
    if (!verlinkte || angewandtNr === deeplinkNr) return;
    setAngewandtNr(deeplinkNr);
    setAnsicht(istErledigt(verlinkte) ? 'abgeschlossen' : 'offen');
  }, [verlinkte, angewandtNr, deeplinkNr, setAnsicht]);
  const verlinkteAngeheftet =
    verlinkte && istErledigt(verlinkte) && !abgeschlossene.some((m) => m.id === verlinkte.id)
      ? verlinkte
      : null;
  useEffect(() => {
    if (scrollZiel == null) return;
    const karte = document.querySelector(`[data-meldung-id="${scrollZiel}"]`);
    if (!karte) return;
    karte.scrollIntoView?.({ block: 'center' });
    setScrollZiel(null);
  }, [scrollZiel, ansicht, verlinkteAngeheftet, offene, abgeschlossene, erledigteUeberfaellige]);
  // Der einzige Treffer rollt einmal je Ankunft in den Blick: geprüft wird, sobald der Stand da
  // ist; löst sich später ein Treffer und bleibt einer übrig, springt die Liste nicht.
  const { key: verlaufsEintrag } = useLocation();
  const ankunftGeprueft = useRef<string | null>(null);
  const hasMeldungLink = searchParams.has('meldung');
  useEffect(() => {
    // Ein Einzel-Deeplink daneben rollt selbst zu seiner Karte und hebt die Eingrenzung auf.
    if (hasMeldungLink) return;
    if (!isTrefferReady || ankunftGeprueft.current === verlaufsEintrag) return;
    ankunftGeprueft.current = verlaufsEintrag;
    if (einzelTreffer != null && highlightMeldungId == null) setScrollZiel(einzelTreffer);
  }, [hasMeldungLink, isTrefferReady, verlaufsEintrag, einzelTreffer, highlightMeldungId]);

  /** Alles Geladene samt verlinkter Meldung, für Rückrufe, die eine Meldung über ihre id
   *  brauchen. */
  const geladene = useMemo(() => {
    const karte = new Map<number, Meldung>();
    if (verlinkte) karte.set(verlinkte.id, verlinkte);
    for (const m of [...offene, ...abgeschlossene, ...erledigteUeberfaellige]) karte.set(m.id, m);
    return karte;
  }, [offene, abgeschlossene, erledigteUeberfaellige, verlinkte]);
  // Die Rückrufe lesen den Bestand über einen Ref, damit sie über Live-Abgleiche stabil bleiben
  // und `memo` an `MeldungKarte` auch dann trägt, wenn sich nur eine Meldung ändert.
  const geladeneRef = useRef(geladene);
  // Nummer jeder je gezeigten Meldung: eine gewanderte steht oft in keiner geladenen Liste mehr.
  const nummerJe = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    geladeneRef.current = geladene;
    for (const m of geladene.values()) nummerJe.current.set(m.id, m.lfd_nr);
  }, [geladene]);

  const invalidiere = useCallback(
    (eid: number) => qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(eid) }),
    [qc],
  );

  /*
   * Jede Handlung meldet ihre Ablehnung an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): Erfassen im Paneel, Status, Bearbeiter, Bestätigen und Korrektur an
   * der Karte (ein Speicher, die zuletzt begonnene Aktion zählt), Lage-Übergabe und Auftrag im Dialog,
   * Rückgängig im Seitenhinweis. Jede Aktion trägt ihren Einsatz: die Route hat keinen `key`, eine
   * Antwort nach einem Einsatzwechsel meldet nicht am neuen Ort.
   */
  const kartenFehler = useZeilenFehler<number>();
  const [seitenFehler, setSeitenFehler] = useState<{ einsatzId: number; fehler: unknown } | null>(
    null,
  );
  const einsatzJetzt = useRef(einsatzId);
  useLayoutEffect(() => {
    einsatzJetzt.current = einsatzId;
  });
  const { beginne: beginneKarte, melde: meldeKarte, leere: leereKarten } = kartenFehler;
  useEffect(() => leereKarten(), [einsatzId, leereKarten]);
  // Stabil, damit die Rückrufe an `MeldungKarte` es bleiben.
  const meldeAnKarte = useCallback(
    (eid: number, meldungId: number, e: unknown, fallback: string) => {
      if (eid === einsatzJetzt.current) meldeKarte(meldungId, e, fallback);
    },
    [meldeKarte],
  );

  // Das Inline-Formular bleibt nach dem Senden offen, damit die nächste Meldung ohne Aufklappen
  // folgt; Zuklappen ist ausdrückliche Nutzeraktion. Ein Zuklappen unmountete es samt Serienzähler
  // und Wertübernahme. Kein `onError`: den Grund zeigt das Formular (`speicherung`); Netzfehler
  // merkt die Funktion vor, nur eine fachliche Ablehnung kommt an.
  const anlegenMutation = useMutation({
    // Die Funktion merkt ohne Netz selbst vor; TanStacks Vorgabe hielte die Mutation an
    // (LFH-705, design.md D6).
    networkMode: 'always',
    mutationFn: ({ einsatzId: eid, daten }: { einsatzId: number; daten: NeueMeldung }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfasseMeldungOfflineFaehig(benutzer.id, eid, daten);
    },
    onSuccess: (ergebnis, { einsatzId: eid, daten: d }) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, `Meldung von ${d.absender}`),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      // Am Spiegel (LLH-1492): ein Antrag an die führende Instanz, noch ohne Nummer.
      if (ergebnis.zustand === 'beantragt') {
        message.info(`Beantragt: Meldung von ${d.absender}`);
        return;
      }
      const meldung = ergebnis.daten;
      // Nur in die Arrays der offenen Listen, deren Richtung passt (D6): die Seitenstruktur der
      // abgeschlossenen, die Kennzahlen und der Einzelabruf haben eine andere Form.
      qc.setQueriesData<Meldung[]>(
        {
          queryKey: einsatzKeys.meldungen(eid),
          predicate: ({ queryKey: k }) =>
            k[2] === 'offen' && (k[3] === 'alle' || k[3] === meldung.richtung),
        },
        (alt) => (alt ? [meldung, ...alt.filter((m) => m.id !== meldung.id)] : alt),
      );
      invalidiere(eid);
      message.success(`Meldung #${meldung.lfd_nr} erfasst`);
      // Fällt die neue Meldung nicht unter die Eingrenzung, hebt sie `nur` auf (LLH-2476): sonst
      // käme die Bestätigung, aber keine Karte. Die Richtung hat man selbst gewählt, sie bleibt.
      if (eid === einsatzId && eingrenzung && !NUR_REGEL[eingrenzung](meldung)) setNur(undefined);
    },
  });
  // Nur das Erfassen DIESES Einsatzes gehört ins Paneel; eines aus dem vorigen hält es nicht.
  const diesesAnlegen = anlegenMutation.variables?.einsatzId === einsatzId;
  const anlegenSpeicherung: Speicherung = {
    error: diesesAnlegen ? anlegenMutation.error : null,
    isPending: diesesAnlegen && anlegenMutation.isPending,
    reset: anlegenMutation.reset,
  };
  // Zuklappen hängt das Formular aus; beim Aufklappen räumt die Erfassungshülle den alten Grund.
  /**
   * Der Rückweg aus dem Toast: eigene Mutation, weil sein Grund im Seitenhinweis steht (die Karte
   * ist dann oft gewandert), und ohne eigenen Rückgängig-Toast, sonst schaukelte sich das Paar
   * endlos auf. Die nächste Rücknahme räumt den Grund der vorigen.
   */
  const ruecknahmeMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; status: MeldungStatus }) =>
      setzeMeldungStatus(v.einsatzId, v.meldungId, v.status),
    onMutate: () => setSeitenFehler(null),
    onSuccess: (_daten, v) => invalidiere(v.einsatzId),
    onError: (e, v) => {
      if (v.einsatzId === einsatzJetzt.current)
        setSeitenFehler({ einsatzId: v.einsatzId, fehler: e });
    },
  });
  /**
   * Triage-Schritt. `vorher` ist der Stand vor dem Klick und damit das Ziel des Rückwegs;
   * `setze_status` nimmt jeden gültigen Status an.
   */
  const statusMutation = useMutation({
    mutationFn: (v: {
      einsatzId: number;
      meldungId: number;
      status: MeldungStatus;
      vorher?: MeldungStatus;
    }) => setzeMeldungStatus(v.einsatzId, v.meldungId, v.status),
    onMutate: (v) => beginneKarte(v.meldungId),
    onSuccess: (_daten, { einsatzId: eid, meldungId, status, vorher }) => {
      invalidiere(eid);
      if (!vorher) return;
      zeigeRueckgaengig(message, `Meldung ${MELDUNG_STATUS[status]?.label ?? status}`, () =>
        ruecknahmeMutation.mutate({ einsatzId: eid, meldungId, status: vorher }),
      );
    },
    onError: (e, v) => meldeAnKarte(v.einsatzId, v.meldungId, e, 'Statuswechsel fehlgeschlagen'),
  });
  const zuweisenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; bearbeiterId: number | null }) =>
      weiseBearbeiterZu(v.einsatzId, v.meldungId, v.bearbeiterId),
    onMutate: (v) => beginneKarte(v.meldungId),
    onSuccess: (_daten, v) => invalidiere(v.einsatzId),
    onError: (e, v) => meldeAnKarte(v.einsatzId, v.meldungId, e, 'Zuweisen fehlgeschlagen'),
  });
  // Der Dialog schließt erst hier; eine Ablehnung steht in ihm (`speicherung`).
  const lageMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; daten: LagerelevantDaten }) =>
      markiereLagerelevant(v.einsatzId, v.meldungId, v.daten),
    onSuccess: (_daten, v) => {
      invalidiere(v.einsatzId);
      qc.invalidateQueries({ queryKey: einsatzKeys.lagemeldungen(v.einsatzId) });
      setLageAuswahl(ohneDialogZu(v));
      message.success('In die Lage übernommen');
    },
  });
  const bestaetigenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number }) =>
      bestaetigeMeldung(v.einsatzId, v.meldungId),
    onMutate: (v) => beginneKarte(v.meldungId),
    onSuccess: (_daten, v) => {
      invalidiere(v.einsatzId);
      message.success('Sofortmeldung bestätigt');
    },
    onError: (e, v) => meldeAnKarte(v.einsatzId, v.meldungId, e, 'Bestätigen fehlgeschlagen'),
  });
  // Der Dialog schließt erst hier; eine Ablehnung steht im Formular (`speicherung`).
  const auftragMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; daten: NeuerAuftrag }) =>
      erteileAuftragAusMeldung(v.einsatzId, v.meldungId, v.daten),
    onSuccess: (_daten, { einsatzId: eid, meldungId }) => {
      invalidiere(eid);
      qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(eid) });
      setAuftragAuswahl(ohneDialogZu({ einsatzId: eid, meldungId }));
      // Wer aus einer Meldung einen Auftrag erteilt, hat sie bearbeitet — sonst stünde sie weiter
      // auf „neu". Der Riegel auf den Ausgangsstatus ist tragend: ohne ihn schriebe die Seite bei
      // einer laufenden Meldung denselben Status noch einmal. Eine Ablehnung steht an der Karte.
      //
      // Bewusst ohne Rückgängig-Toast (`vorher` bleibt leer): ein Rückweg, der nur den
      // Meldungsstatus zurückdreht, ließe den Auftrag stehen und verspräche eine Rücknahme, die
      // keine ist.
      const quelle = geladeneRef.current.get(meldungId);
      if (
        eid === einsatzJetzt.current &&
        quelle &&
        quelle.status !== 'in_bearbeitung' &&
        quelle.status !== 'erledigt'
      ) {
        statusMutation.mutate({ einsatzId: eid, meldungId, status: 'in_bearbeitung' });
      }
      message.success('Auftrag aus Meldung erteilt');
    },
  });
  /**
   * Meldung und Auftrag verknüpfen und lösen (LLH-2411): beide Enden zeigen den Bezug, also laden
   * Meldungen und Aufträge nach. Den Meldungsstatus ändert keines von beiden (anders als „Auftrag
   * erteilen“): wer zuordnet, hat die Meldung nicht deshalb bearbeitet.
   */
  const invalidateAuftragsbezug = useCallback(
    (eid: number) => {
      invalidiere(eid);
      qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(eid) });
    },
    [invalidiere, qc],
  );
  // Der Dialog schließt erst hier; eine Ablehnung (409, 422) steht in ihm.
  const verknuepfMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; taskId: number }) =>
      verknuepfeAuftrag(v.einsatzId, v.meldungId, v.taskId),
    onSuccess: (_daten, v) => {
      invalidateAuftragsbezug(v.einsatzId);
      setVerknuepfAuswahl(ohneDialogZu(v));
      message.success('Mit Auftrag verknüpft');
    },
  });
  // Der Rückweg des Lösens: Grund im Seitenhinweis wie bei der Status-Rücknahme, kein eigener Toast.
  const wiederVerknuepfenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; taskId: number }) =>
      verknuepfeAuftrag(v.einsatzId, v.meldungId, v.taskId),
    onMutate: () => setSeitenFehler(null),
    onSuccess: (_daten, v) => invalidateAuftragsbezug(v.einsatzId),
    onError: (e, v) => {
      if (v.einsatzId === einsatzJetzt.current)
        setSeitenFehler({ einsatzId: v.einsatzId, fehler: e });
    },
  });
  // Ohne Rückfrage: der Rückweg (dieselbe Verknüpfung wieder) steht im Hinweis.
  const loesenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; taskId: number }) =>
      loeseAuftrag(v.einsatzId, v.meldungId),
    onMutate: (v) => beginneKarte(v.meldungId),
    onSuccess: (_daten, v) => {
      invalidateAuftragsbezug(v.einsatzId);
      zeigeRueckgaengig(message, 'Vom Auftrag gelöst', () => wiederVerknuepfenMutation.mutate(v));
    },
    onError: (e, v) => meldeAnKarte(v.einsatzId, v.meldungId, e, 'Lösen fehlgeschlagen'),
  });
  /**
   * Korrektur an der Karte und „Aus der Lage nehmen“ (LLH-1066): Grund an der Karte wie Status und
   * Bestätigen. Die Lage liest dieselben Spalten, ihre Liste lädt mit.
   */
  // Wie die Betroffenen: ohne Netz vorgemerkt. Der Server meldet die Meldung live neu (D6).
  const patientMutation = useMutation({
    networkMode: 'always',
    mutationFn: ({ einsatzId: eid, daten }: { einsatzId: number; daten: AufnahmeEingabe }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfassePersonOfflineFaehig(benutzer.id, eid, { ...daten, status: 'erfasst' });
    },
    onSuccess: (ergebnis, { einsatzId: eid }) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.personen(eid) });
      invalidiere(eid);
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, 'R-…', ' · '),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      if (ergebnis.zustand === 'beantragt') {
        message.info('Beantragt · R-…');
        return;
      }
      message.success(`${registrierAnzeige(ergebnis.daten.registrier_nr)} erfasst`);
    },
  });
  const korrekturMutation = useMutation({
    mutationFn: (v: { einsatzId: number; meldungId: number; aenderung: MeldungKorrekturPatch }) =>
      korrigiereMeldung(v.einsatzId, v.meldungId, v.aenderung),
    onMutate: (v) => beginneKarte(v.meldungId),
    onSuccess: (m, v) => {
      invalidiere(v.einsatzId);
      qc.invalidateQueries({ queryKey: einsatzKeys.lagemeldungen(v.einsatzId) });
      message.success(
        v.aenderung.lagerelevant === false && Object.keys(v.aenderung).length === 1
          ? 'Aus der Lage genommen'
          : `Meldung #${m.lfd_nr} korrigiert`,
      );
    },
    onError: (e, v) => meldeAnKarte(v.einsatzId, v.meldungId, e, 'Korrektur fehlgeschlagen'),
  });
  /** Nur die Mutation DIESES Einsatzes gehört in seine Dialoge. */
  const imEinsatz = (m: {
    variables?: { einsatzId: number };
    error: unknown;
    isPending: boolean;
    reset: () => void;
  }): Speicherung => {
    const dieser = m.variables?.einsatzId === einsatzId;
    return {
      error: dieser ? m.error : null,
      isPending: dieser && m.isPending,
      reset: m.reset,
    };
  };

  // Stabile Rückrufe, sonst wirkt `memo` an `MeldungKarte` nicht (D6). `mutate` ist je Mutation
  // stabil, das Mutationsobjekt nicht.
  const { mutate: statusSetzen } = statusMutation;
  const { mutate: zuweisen } = zuweisenMutation;
  const { mutate: bestaetigen } = bestaetigenMutation;
  const { mutate: korrigieren, mutateAsync: korrigierenAsync } = korrekturMutation;
  const onStatus = useCallback(
    (meldungId: number, status: MeldungStatus) =>
      statusSetzen({
        einsatzId,
        meldungId,
        status,
        vorher: geladeneRef.current.get(meldungId)?.status,
      }),
    [statusSetzen, einsatzId],
  );
  const onZuweisen = useCallback(
    (meldungId: number, bearbeiterId: number | null) =>
      zuweisen({ einsatzId, meldungId, bearbeiterId }),
    [zuweisen, einsatzId],
  );
  const onLagerelevant = useCallback(
    (meldungId: number) => {
      const meldung = geladeneRef.current.get(meldungId);
      setLageAuswahl(meldung ? { einsatzId, meldung } : null);
    },
    [einsatzId],
  );
  const onAuftragErteilen = useCallback(
    (meldung: Meldung) => setAuftragAuswahl({ einsatzId, meldung }),
    [einsatzId],
  );
  const onAuftragVerknuepfen = useCallback(
    (meldung: Meldung) => setVerknuepfAuswahl({ einsatzId, meldung }),
    [einsatzId],
  );
  const { mutate: loesen } = loesenMutation;
  const onAuftragLoesen = useCallback(
    (m: Meldung) => {
      if (m.auftrag_id != null) loesen({ einsatzId, meldungId: m.id, taskId: m.auftrag_id });
    },
    [loesen, einsatzId],
  );
  const onPatientAnlegen = useCallback(
    (meldung: Meldung) => setPatientAuswahl({ einsatzId, meldung }),
    [einsatzId],
  );
  const onBestaetigen = useCallback(
    (meldungId: number) => bestaetigen({ einsatzId, meldungId }),
    [bestaetigen, einsatzId],
  );
  const onKorrigieren = useCallback(
    (meldungId: number, aenderung: MeldungKorrekturPatch) =>
      korrigierenAsync({ einsatzId, meldungId, aenderung }),
    [korrigierenAsync, einsatzId],
  );
  const onAusDerLage = useCallback(
    (meldungId: number) =>
      korrigieren({ einsatzId, meldungId, aenderung: { lagerelevant: false } }),
    [korrigieren, einsatzId],
  );
  const vonOptionen = useMemo(
    () => vonOptionenAus(einheitenQuery.data, abschnitteQuery.data),
    [einheitenQuery.data, abschnitteQuery.data],
  );
  const funktionsOptionen = useMemo(
    () => meldungsFunktionsOptionen(funktionsVorschlaege),
    [funktionsVorschlaege],
  );
  const mitglieder = mitgliederQuery.data ?? KEINE_MITGLIEDER;
  // „Auftrag erteilen“ schreibt in die Aufträge: ohne deren Freigabe (LFH-1051) oder ohne das
  // Schreibrecht dort (LLH-2282) gesperrt sichtbar.
  const sprungGesperrt = useSprungSperre(einsatzId);
  const freigaben = useModulFreigaben(einsatzId);
  const auftragGesperrt = !darfZielmodulSchreiben(einsatzQuery.data, 'auftraege', freigaben);
  // Verknüpfen und Lösen ändern nur den Verweis: dort genügt die Freigabe (`meldung.rs`).
  const auftragZuordnenGesperrt = sprungGesperrt('auftraege');
  // „Patient anlegen“ schreibt in die Personen: ebenso. Der Verweis R-n liest nur und hängt
  // allein an der Freigabe, sonst verlören Mitarbeit und Beobachter ihn (Spec Ziel 6).
  const patientAnlegenGesperrt = !darfZielmodulSchreiben(einsatzQuery.data, 'personen', freigaben);
  const personenGesperrt = sprungGesperrt('personen');
  // Mit Netz wartet die Maske auf die frische Einheitenliste, damit kein veralteter Cache eine
  // inzwischen aufgelöste Einheit vorbelegt. Ohne Netz pausiert die Abfrage: dann öffnet sie mit
  // dem, was da ist (oder ohne Einheit), statt gar nicht. Einmal offen, bleibt sie offen, auch
  // wenn die Abfrage beim Wiederverbinden lädt: ein Wiederöffnen belegte sonst neu vor.
  const versorgendeBereit =
    versorgendeQuery.fetchStatus === 'paused' ||
    (!versorgendeQuery.isPending && versorgendeQuery.fetchStatus === 'idle');
  const [patientGeoeffnet, setPatientGeoeffnet] = useState<DialogAuswahl | null>(null);
  if (patientMeldung && versorgendeBereit && patientGeoeffnet !== patientAuswahl) {
    setPatientGeoeffnet(patientAuswahl);
  }
  const patientOffen =
    patientMeldung != null && (versorgendeBereit || patientGeoeffnet === patientAuswahl);
  const ausMeldung = useMemo<AusMeldung | null>(() => {
    if (!patientMeldung || !patientOffen) return null;
    const einheitId = patientMeldung.einheit_id;
    // Scheiterte der Abruf, ist die Liste der alte Cache: dann lieber ohne Einheit vorbelegen.
    const liste = versorgendeQuery.isError ? [] : (versorgendeQuery.data ?? []);
    const aktiv = einheitId != null && liste.some((e) => e.id === einheitId);
    return {
      id: patientMeldung.id,
      lfd_nr: patientMeldung.lfd_nr,
      einheit_id: aktiv ? einheitId : null,
      lat: patientMeldung.lat,
      lon: patientMeldung.lon,
    };
  }, [patientMeldung, patientOffen, versorgendeQuery.data, versorgendeQuery.isError]);

  /*
   * Offene Übernahme an der Meldung (LLH-1075, design.md D14): die Meldung einer unangemeldeten
   * Einheit trägt dieselben Knöpfe wie die Einheit-Ansicht, nur mit Recht Einheiten (Abweisen
   * zusätzlich Fahrzeuge). Ohne Recht bleibt der Sprung zur Einheit, sofern ihr Modul offen ist.
   * Nach der Übernahme fehlt `nicht_uebernommen_seit`, die Knöpfe verschwinden mit dem Bestand.
   */
  const offeneUebernahmen = useMemo(
    () =>
      new Map(
        (einheitenQuery.data ?? [])
          .filter((e) => e.nicht_uebernommen_seit != null)
          .map((e) => [e.id, e] as [number, Einheit]),
      ),
    [einheitenQuery.data],
  );
  const einheitenSchreiben =
    einsatzQuery.data != null &&
    darfImEinsatzSchreiben(einsatzQuery.data, 'einheiten') &&
    !sprungGesperrt('einheiten');
  const einheitenSprung = !sprungGesperrt('einheiten');
  // Abweisen entlässt die Fahrzeuge: Freigabe und Schreibrecht Fahrzeuge (LLH-2525).
  const fahrzeugeOffen = darfZielmodulSchreiben(einsatzQuery.data, 'fahrzeuge', freigaben);
  const uebernahme = useCallback(
    (m: Meldung) => {
      const e = m.einheit_id != null ? offeneUebernahmen.get(m.einheit_id) : undefined;
      if (!e) return null;
      if (!einheitenSchreiben) {
        return einheitenSprung ? (
          <KennungsLink to={einheitDetailPfad(einsatzId, e.id)}>› {e.name}</KennungsLink>
        ) : null;
      }
      return (
        <EinheitUebernahme
          kompakt
          einsatzId={einsatzId}
          einheit={e}
          einheiten={einheitenQuery.data ?? []}
          abschnitte={abschnitteQuery.data}
          canAbweisen={fahrzeugeOffen}
        />
      );
    },
    [
      offeneUebernahmen,
      einheitenSchreiben,
      einheitenSprung,
      fahrzeugeOffen,
      einsatzId,
      einheitenQuery.data,
      abschnitteQuery.data,
    ],
  );

  if (einsatzQuery.isLoading) {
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
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'meldungen');
  // „Meldung erfassen“ am Spiegel als Antrag (LLH-1492, D13); die Karten bleiben gesperrt.
  const darfMelden = darfErfassungBeantragen(einsatz, 'meldungen');

  const lageSpeicherung = imEinsatz(lageMutation);
  const auftragSpeicherung = imEinsatz(auftragMutation);
  const verknuepfSpeicherung = imEinsatz(verknuepfMutation);
  const patientSpeicherung = imEinsatz(patientMutation);

  // Mitarbeit (LLH-1817) erfasst Meldungen ohne Lagemeldung und korrigiert nur eigene, die nicht in
  // der Lage stehen; alles andere an der Karte bleibt bei `darfSchreiben`.
  const ohneLagemeldungsart = nurErfassen(einsatz, 'meldungen');
  const listenProps = {
    einsatzId,
    darfSchreiben,
    darfKorrigieren: (m: Meldung) => darfMeldungKorrigieren(einsatz, m, benutzer?.id),
    ohneLagemeldungsart,
    mitglieder,
    // Die ausdrückliche Hervorhebung eines Deeplinks gewinnt vor dem einzigen Treffer.
    highlightId: highlightMeldungId ?? einzelTreffer,
    onStatus,
    onZuweisen,
    onLagerelevant,
    onBestaetigen,
    onAuftragErteilen,
    onAuftragVerknuepfen,
    onAuftragLoesen,
    onKorrigieren,
    vonOptionen,
    funktionsOptionen,
    onAusDerLage,
    auftragGesperrt,
    auftragZuordnenGesperrt,
    onPatientAnlegen,
    patientAnlegenGesperrt,
    personenGesperrt,
    kartenFehler: kartenFehler.grund,
    uebernahme,
  };

  const auftragsZiele = {
    abschnitte: (abschnitteQuery.data ?? []).map((a) => ({ id: a.id, name: a.name })),
    einheiten: (einheitenQuery.data ?? []).map((e) => ({ id: e.id, name: e.name })),
  };

  /*
   * Zahlen nur aus einem echten Stand (LLH-1823): vor der ersten Lieferung und nach einem
   * gescheiterten Abruf ist die Menge unbekannt (`null`), nicht leer. „0 offen“ oder „Offen (0)“
   * wäre dann eine falsche Aussage über die Lage. Ohne Kennzahlen zählt die geladene Liste, die
   * abgeschlossene nur, wenn sie vollständig im Client liegt.
   */
  const kennzahlen = kennzahlenQuery.data;
  const offenZahl: number | null = kennzahlen
    ? kennzahlen.unbearbeitet + kennzahlen.in_arbeit
    : offeneQuery.data
      ? offene.length
      : null;
  const abgeschlossenZahl: number | null =
    kennzahlen?.erledigt ??
    (abgeschlosseneQuery.data && !abgeschlosseneQuery.hasNextPage && !ohneKopf
      ? abgeschlossene.length
      : null);
  // Solange noch geladen wird, hält der Platzhalter die Breite der Meta; danach steht „—“ für eine
  // Zahl, die es nicht gibt. Ein ohne Netz angehaltener Abruf ohne Stand lädt nicht: er wartet auf
  // das Netz, bis dahin ist die Zahl unbekannt (wie auf den Detailseiten, Change
  // `a12ms7g9-seitenzustaende`).
  const laedt = (q: { isPending: boolean; fetchStatus: string }) =>
    q.isPending && q.fetchStatus !== 'paused';
  const metaLaedt =
    offenZahl == null &&
    abgeschlossenZahl == null &&
    (laedt(offeneQuery) || laedt(kennzahlenQuery));
  /*
   * Leerer Bestand (LLH-2640): beide Zahlen bekannt und null, ohne Richtung gezählt. Dann steht
   * statt „0 offen · 0 abgeschlossen“ keine Zahl und in „Offen“ die Startfläche.
   */
  const leererBestand = offenZahl === 0 && abgeschlossenZahl === 0 && richtungFilter == null;
  const meta =
    metaLaedt || leererBestand
      ? undefined
      : `${offenZahl ?? '—'} offen · ${abgeschlossenZahl ?? '—'} abgeschlossen`;
  /*
   * Zustand der gezeigten Liste, Muster `ListeDetail`: die erste Lieferung läuft → Skelett; ein
   * Fehler ohne Stand (`isNichtGeladen`) tritt an die Stelle der Liste („Erneut abrufen“); mit
   * Stand, auch einem leeren, bleiben die Zeilen stehen, darüber der Hinweis auf den alten Stand.
   * `placeholderData` schützt nur den Filterwechsel, nicht den ersten Abruf (LLH-1823). Ohne Netz
   * und ohne Stand wartet der Abruf angehalten (`fetchStatus` `paused`): das ist ein Abruffehler,
   * kein endloses Skelett.
   */
  const listenQuery = ansicht === 'offen' ? offeneQuery : abgeschlosseneQuery;
  // Eine vorgehaltene leere Liste ist nach einem Verbindungsfehler ein Stand, kein Fehler (LLH-2674).
  const listenZustand: 'laden' | 'fehler' | 'veraltet' | 'daten' = isNichtGeladen(listenQuery)
    ? 'fehler'
    : listenQuery.isPending
      ? 'laden'
      : listenQuery.isError
        ? 'veraltet'
        : 'daten';
  const erneutAbrufen = () => void listenQuery.refetch();
  /*
   * Steht die Karte eines Grundes in der gezeigten Ansicht nicht (Ansicht gewechselt, Karte
   * gewandert), hätte er keinen Ort mehr: dann steht er im Seitenhinweis, schließbar. Solange die
   * Ansicht ohne eigene Daten lädt, hat kein Grund seinen Ort verloren.
   */
  const gezeigt =
    ansicht === 'offen'
      ? [...offeneGezeigt, ...erledigteUeberfaellige]
      : verlinkteAngeheftet
        ? [verlinkteAngeheftet, ...abgeschlossene]
        : abgeschlossene;
  const ansichtsQuery = ansicht === 'offen' ? offeneQuery : abgeschlosseneQuery;
  const ansichtLaedt = ansichtsQuery.isPending || ansichtsQuery.isPlaceholderData;
  const gewanderte = ansichtLaedt
    ? []
    : kartenFehler.gemeldet().flatMap((mid) => {
        const grund = kartenFehler.grund(mid);
        if (grund == null || gezeigt.some((m) => m.id === mid)) return [];
        const nr = nummerJe.current.get(mid);
        return [{ schluessel: mid, kennung: nr != null ? `Meldung #${nr}` : undefined, grund }];
      });
  const rueckFehler = seitenFehler?.einsatzId === einsatzId ? seitenFehler.fehler : null;

  // Ohne Netz angehalten und ohne Stand ist keine „0“, sondern unbekannt (LLH-2376).
  const kennzahlZustand = isNichtGeladen(kennzahlenQuery)
    ? 'fehler'
    : kennzahlenQuery.isLoading
      ? 'laden'
      : 'daten';
  // Eine Kennzahl, die etwas zählt, führt auf das Gezählte (LLH-2463, `frontend/AGENTS.md`, „Ein
  // Hinweis trägt seinen Ausweg“): `?nur=` mit der Regel der Zählung und der Richtung, unter der
  // gezählt wurde. Bei 0 bleibt sie ein Wert, eine leere gefilterte Liste wäre eine Sackgasse.
  const kennzahlZiel = (wert: number | undefined, eingrenzen: MeldungenNur) =>
    kennzahlZustand === 'daten' && (wert ?? 0) > 0
      ? meldungenPfad(einsatzId, { nur: eingrenzen, richtung: richtungsKey })
      : undefined;
  const kennzahlZiele = {
    unbearbeitet: kennzahlZiel(kennzahlen?.unbearbeitet, 'unbearbeitet'),
    alarmiert: kennzahlZiel(kennzahlen?.alarmiert, 'bestaetigung'),
  };

  const gesetzt: GesetzteWahl[] = [];
  if (ansicht !== 'offen')
    gesetzt.push({ text: 'Ansicht: Abgeschlossen', onAufheben: () => selectAnsicht('offen') });
  if (eingrenzung)
    gesetzt.push({
      text: `Nur ${NUR_MERKMAL[eingrenzung]}`,
      onAufheben: () => setNur(undefined),
    });
  if (richtungFilter)
    gesetzt.push({
      text: `Richtung: ${RICHTUNG_MERKMAL[richtungFilter]}`,
      onAufheben: () => setRichtung('alle'),
    });

  return (
    <EinsatzSeite
      titel={modulName('meldungen')}

      meta={meta}
      metaPlatzhalter="0 offen · 0 abgeschlossen"
      dataUpdatedAt={offeneQuery.dataUpdatedAt}
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (rueckFehler != null || gewanderte.length > 0) && (
          <Stapel abstand="sm">
            <SeitenHinweise
              fehler={rueckFehler}
              fehlerTitel="Nicht zurückgenommen"
              fehlerFallback="Rücknahme fehlgeschlagen"
            />
            <GewanderteGruende
              gruende={gewanderte}
              onSchliessen={() => gewanderte.forEach((g) => kartenFehler.verwirf(g.schluessel))}
            />
          </Stapel>
        )
      }
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('meldungen') },
          ]}
        />
      }
      aktionen={
        isHandy && (
          <FilterKnopf
            ref={filterKnopfRef}
            offen={isFilterOffen}
            onWechsel={setIsFilterOffen}
            zahl={countEinschraenkungen(gesetzt)}
            steuert={FILTERFLAECHE_ID}
          />
        )
      }
      haupt={
        darfMelden && (
          // Solange eine Meldung unterwegs ist, bleibt das Paneel offen: die Antwort braucht ihren
          // Ort (design.md D3).
          <Button
            type="primary"
            icon={formOffen ? <IconChevronHoch /> : <IconPlus />}
            disabled={formOffen && anlegenSpeicherung.isPending}
            onClick={() => setFormOffen(!formOffen)}
          >
            {formOffen ? 'Formular schließen' : 'Meldung erfassen'}
          </Button>
        )
      }
    >
      {/* Kennzahlen der Triage aus EINER Zählung am Server über dieselben Prädikate wie die Liste
          (LFH-940, D3); „Bestätigung überfällig" quer zur Phase. Leerer Bestand: keine Nullen,
          die Startfläche sagt es (LLH-2640). */}
      {leererBestand ? null : istSchmal && !isHandy ? (
        <div style={{ marginBottom: token.margin }}>
          <MeldungKennzahlZeile
            kennzahlen={kennzahlen}
            laedt={kennzahlZustand !== 'daten'}
            ziele={kennzahlZiele}
          />
        </div>
      ) : (
        <Kennzahlenband
          beschriftung="Meldungen in Zahlen"
          hasZiele
          style={{ marginBottom: isHandy ? zahlenzeileAbstand(token, true) : token.margin }}
        >
          <Kennzahl
            titel="Unbearbeitet"
            wort="unbearbeitet"
            groesse="klein"
            wert={kennzahlen?.unbearbeitet ?? 0}
            ton={(kennzahlen?.unbearbeitet ?? 0) > 0 ? 'achtung' : 'neutral'}
            notiz="noch nicht gesichtet"
            zustand={kennzahlZustand}
            ziel={kennzahlZiele.unbearbeitet}
          />
          <Kennzahl
            titel="In Arbeit"
            wort="in Arbeit"
            groesse="klein"
            wert={kennzahlen?.in_arbeit ?? 0}
            notiz="gesichtet oder in Bearbeitung"
            zustand={kennzahlZustand}
          />
          <Kennzahl
            titel="Bestätigung überfällig"
            groesse="klein"
            wert={kennzahlen?.alarmiert ?? 0}
            ton={(kennzahlen?.alarmiert ?? 0) > 0 ? 'alarm' : 'neutral'}
            notiz="Bestätigungsfrist verstrichen"
            zustand={kennzahlZustand}
            ziel={kennzahlZiele.alarmiert}
          />
          <Kennzahl
            titel="Erledigt"
            wort="erledigt"
            groesse="klein"
            wert={kennzahlen?.erledigt ?? 0}
            zustand={kennzahlZustand}
          />
        </Kennzahlenband>
      )}

      {/* Vorgemerkte Meldungen (LLH-1758): über der Liste, nicht in den Kennzahlen. */}
      <BeantragtListe
        titel="Nicht gesendet"
        eintraege={nichtGesendeteMeldungen.map((v) => ({
          schluessel: `vorgemerkt-${v.id}`,
          text: `${v.aktion.daten.absender} · ${v.aktion.daten.inhalt}`,
          zeit: v.erstellt_at,
        }))}
      />
      {/* Beantragte Meldungen am Spiegel (LLH-1492): über der Liste, nicht in den Kennzahlen. */}
      <BeantragtListe
        titel="Beantragte Meldungen"
        eintraege={beantragteMeldungen.map((v) => ({
          schluessel: `antrag-${v.antrag!.id}`,
          text: `${v.aktion.daten.absender} · ${v.aktion.daten.inhalt}`,
          zeit: v.erstellt_at,
        }))}
      />
      {darfMelden && formOffen && (
        <Paneel
          titel="Neue Meldung erfassen"
          koerperPolster
          style={{ marginBottom: token.margin }}
          aktion={
            <Button
              type="text"
              icon={<IconKreuz />}
              disabled={anlegenSpeicherung.isPending}
              onClick={() => setFormOffen(false)}
              aria-label="Formular schließen"
            />
          }
        >
          <MeldungFormular
            einsatzId={einsatzId}
            card={false}
            senden={anlegenSpeicherung.isPending}
            // mutateAsync, nicht mutate: die Erfassungshülle darf die Felder nur leeren, wenn der
            // Datensatz angekommen ist. Den Grund einer Ablehnung zeigt sie über `speicherung`.
            onAnlegen={(daten) => anlegenMutation.mutateAsync({ einsatzId, daten })}
            speicherung={anlegenSpeicherung}
            einheiten={einheitenQuery.data}
            abschnitte={abschnitteQuery.data}
            funktionsVorschlaege={funktionsVorschlaege}
            vorschlagsquellen={vorschlagsquellen}
            ohneLagemeldungsart={ohneLagemeldungsart}
            eigeneStelle={eigeneStelle}
          />
        </Paneel>
      )}

      {/* Vorschläge des Maschinen-Eingangs (LLH-2112): über der Liste in jeder Breite, nur solange
          offene da sind. Geräte lesen sie nicht (403); übernehmen und verwerfen darf, wer
          Meldungen bearbeitet (`darfSchreiben`), Mitarbeit sieht sie nur. */}
      {benutzer?.geraet == null && (
        <MeldungVorschlaege
          einsatzId={einsatzId}
          darfSchreiben={darfSchreiben}
          einheiten={einheitenQuery.data}
          abschnitte={abschnitteQuery.data}
          funktionsVorschlaege={funktionsVorschlaege}
          vorschlagsquellen={vorschlagsquellen}
          eigeneStelle={eigeneStelle}
        />
      )}
      <DeeplinkHinweis lage={deeplinkHinweis} sache="Meldung" />
      <FilterBereich
        name="Meldungen filtern"
        gesetzt={gesetzt}
        isOffen={isFilterOffen}
        knopfRef={filterKnopfRef}
        wahlenId={FILTERFLAECHE_ID}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: token.marginSM,
          marginBottom: token.margin,
          alignItems: 'center',
        }}
      >
        <Segmentleiste
          beschriftung="Ansicht"
          wert={ansicht}
          onWechsel={selectAnsicht}
          optionen={[
            { wert: 'offen', label: segmentLabel('Offen', offenZahl) },
            { wert: 'abgeschlossen', label: segmentLabel('Abgeschlossen', abgeschlossenZahl) },
          ]}
        />
        {istSchmal && !isHandy ? (
          <RichtungFilterKnopf wert={richtungsKey} onWechsel={richtungWaehlen} />
        ) : (
          // Eine Umschaltleiste je Ebene (Spec `bedien-umschalten`, LLH-1942): „Ansicht“ schaltet
          // die Liste, „Richtung“ schränkt sie ein und steht als Filter daneben.
          <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
            <Select
              aria-label="Richtung"
              value={richtungsKey}
              onChange={richtungWaehlen}
              options={[
                { value: 'alle', label: 'Alle Richtungen' },
                { value: 'intern', label: 'Intern' },
                { value: 'extern', label: 'Extern' },
              ]}
            />
          </div>
        )}
      </FilterBereich>
      {eingrenzung && !isHandy && (
        <div style={{ marginBottom: token.margin }}>
          <Filterhinweis
            merkmale={[
              NUR_MERKMAL[eingrenzung],
              ...(richtungFilter ? [RICHTUNG_MERKMAL[richtungFilter]] : []),
            ]}
            onZuruecksetzen={filterZuruecksetzen}
            dinge="Meldungen"
          />
        </div>
      )}
      {/* Meldungen kennen keine Wahl: ein Klick in eine Karte zählt als solche und schließt den
          Deeplink-Hinweis (LLH-1827). */}
      <div onClickCapture={schliesseHinweis}>
        {listenZustand === 'veraltet' && (
          <div style={{ marginBottom: token.marginSM }}>
            <SeitenStandVeraltet
              deckt={[einsatzKeys.meldungenPhase(einsatzId, ansicht, richtungsKey)]}
              onWiederholen={erneutAbrufen}
            />
          </div>
        )}
        {listenZustand === 'laden' ? (
          <SeitenSkeleton />
        ) : listenZustand === 'fehler' ? (
          <SeitenFehler
            text="Meldungen konnten nicht geladen werden"
            ursache={listenQuery.error}
            laedt={listenQuery.isFetching}
            onWiederholen={erneutAbrufen}
          />
        ) : ansicht === 'offen' ? (
          <>
            {offeneGruppen.map(({ titel, meldungen }) => (
              <div key={titel} style={{ marginBottom: token.margin }}>
                <Augenbraue als="h2" style={{ display: 'block', marginBottom: token.marginXS }}>
                  {titel}
                </Augenbraue>
                <MeldungListe meldungen={meldungen} ansicht="offen" {...listenProps} />
              </div>
            ))}
            {/* Ohne Netz angehalten und nie geladen ist ein Ladefehler, kein Laden (LLH-2476). */}
            {eingrenzung === 'bestaetigung' &&
              (ohneStand(erledigteUeberfaelligQuery) ? (
                <SeitenFehler
                  text="Erledigte Meldungen mit überfälliger Bestätigung konnten nicht geladen werden"
                  ursache={erledigteUeberfaelligQuery.error}
                  laedt={erledigteUeberfaelligQuery.isFetching}
                  onWiederholen={() => void erledigteUeberfaelligQuery.refetch()}
                />
              ) : erledigteUeberfaelligQuery.isPending ? (
                <SeitenSkeleton />
              ) : (
                erledigteUeberfaellige.length > 0 && (
                  <div style={{ marginBottom: token.margin }}>
                    <Augenbraue als="h2" style={{ display: 'block', marginBottom: token.marginXS }}>
                      {`Erledigt, Bestätigung überfällig (${erledigteUeberfaellige.length}${
                        erledigteUeberfaelligQuery.hasNextPage ? '+' : ''
                      })`}
                    </Augenbraue>
                    <MeldungListe
                      meldungen={erledigteUeberfaellige}
                      ansicht="abgeschlossen"
                      {...listenProps}
                    />
                    {erledigteUeberfaelligQuery.hasNextPage && (
                      <div style={{ textAlign: 'center', marginTop: token.margin }}>
                        <Button
                          onClick={() => void erledigteUeberfaelligQuery.fetchNextPage()}
                          loading={erledigteUeberfaelligQuery.isFetchingNextPage}
                        >
                          Ältere laden
                        </Button>
                      </div>
                    )}
                  </div>
                )
              ))}
            {offeneGruppen.length === 0 &&
              (eingrenzung !== 'bestaetigung' ||
                (erledigteUeberfaelligQuery.isSuccess && erledigteUeberfaellige.length === 0)) &&
              (leererBestand && !eingrenzung && !formOffen ? (
                // Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg des Kopfes.
                <SeitenAnfang
                  titel="Keine Meldungen"
                  gesperrt={darfMelden ? null : einsatzRechteGrund(einsatz, 'meldungen', 'record')}
                  einstiege={[
                    {
                      label: 'Erste Meldung erfassen',
                      icon: IconPosteingang,
                      onClick: () => setFormOffen(true),
                    },
                  ]}
                />
              ) : (
                <MeldungListe
                  meldungen={[]}
                  ansicht="offen"
                  leerTitel={eingrenzung ? NUR_LEER[eingrenzung] : undefined}
                  {...listenProps}
                />
              ))}
          </>
        ) : (
          <>
            {verlinkteAngeheftet && (
              <div style={{ marginBottom: token.margin }}>
                <Augenbraue als="h2" style={{ display: 'block', marginBottom: token.marginXS }}>
                  Verlinkte Meldung
                </Augenbraue>
                <MeldungListe
                  meldungen={[verlinkteAngeheftet]}
                  ansicht="abgeschlossen"
                  {...listenProps}
                />
              </div>
            )}
            {kopfVerlassen(abgeschlosseneQuery.data) && (
              <ZumKopfKnopf
                schluessel={abgeschlossenSchluessel}
                ladeKopf={() => listeAbgeschlosseneMeldungen(einsatzId, richtungFilter)}
              />
            )}
            <MeldungListe meldungen={abgeschlossene} ansicht="abgeschlossen" {...listenProps} />
            {/* Eine volle letzte Seite meldet noch eine Folgeseite; die Zahl der Abgeschlossenen
              sagt, dass es keine gibt. */}
            {abgeschlosseneQuery.hasNextPage &&
              (ohneKopf || kennzahlen == null || abgeschlossene.length < kennzahlen.erledigt) && (
                <div style={{ textAlign: 'center', marginTop: token.margin }}>
                  <Button
                    onClick={() => void abgeschlosseneQuery.fetchNextPage()}
                    loading={abgeschlosseneQuery.isFetchingNextPage}
                  >
                    Ältere laden
                  </Button>
                  <div style={{ marginTop: token.marginXS }}>
                    <Textstufe ton="gedaempft">
                      {abgeschlossene.length}
                      {!ohneKopf && abgeschlossenZahl != null && ` von ${abgeschlossenZahl}`}{' '}
                      geladen
                    </Textstufe>
                  </div>
                </div>
              )}
          </>
        )}
      </div>
      <LagerelevantModal
        offen={lageMeldung !== null}
        meldung={lageMeldung}
        senden={lageSpeicherung.isPending}
        einsatzId={einsatzId}
        onAbbrechen={() => setLageAuswahl(null)}
        // mutateAsync: die Erfassungshülle leert erst, wenn die Übernahme angekommen ist.
        onUebergeben={(daten) =>
          lageMeldung
            ? lageMutation.mutateAsync({ einsatzId, meldungId: lageMeldung.id, daten })
            : Promise.resolve()
        }
        speicherung={lageSpeicherung}
      />
      <AuftragErteilenModal
        einsatzId={einsatzId}
        meldung={auftragMeldung}
        abschnitte={auftragsZiele.abschnitte}
        einheiten={auftragsZiele.einheiten}
        senden={auftragSpeicherung.isPending}
        onAbbrechen={() => setAuftragAuswahl(null)}
        // mutateAsync: die Erfassungshülle darf die Felder nur leeren, wenn der Auftrag angekommen
        // ist.
        onAnlegen={(daten) =>
          auftragMeldung
            ? auftragMutation.mutateAsync({ einsatzId, meldungId: auftragMeldung.id, daten })
            : Promise.reject(new Error('Keine Quellmeldung'))
        }
        speicherung={auftragSpeicherung}
      />
      <AuftragVerknuepfenModal
        offen={verknuepfMeldung !== null}
        einsatzId={einsatzId}
        meldung={verknuepfMeldung}
        senden={verknuepfSpeicherung.isPending}
        onAbbrechen={() => setVerknuepfAuswahl(null)}
        onVerknuepfen={(taskId) =>
          verknuepfMeldung
            ? verknuepfMutation.mutateAsync({ einsatzId, meldungId: verknuepfMeldung.id, taskId })
            : Promise.reject(new Error('Keine Meldung'))
        }
        speicherung={verknuepfSpeicherung}
      />
      <PersonErfassungModal
        einsatzId={einsatzId}
        modus={ausMeldung ? 'erfassen' : null}
        ausMeldung={ausMeldung}
        isPending={patientSpeicherung.isPending}
        speicherung={patientSpeicherung}
        onCancel={() => setPatientAuswahl(null)}
        onFertig={() => setPatientAuswahl(null)}
        onErfassen={(daten) => patientMutation.mutateAsync({ einsatzId, daten })}
      />
    </EinsatzSeite>
  );
}
