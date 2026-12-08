import { dauer } from '../anzeige/dauer';
import { Alert, App, Breadcrumb, Button, Space, theme } from 'antd';
import { BemerkungZelle } from '../components/BemerkungZelle';
import { useBemerkungMitAltwert } from '../components/useBemerkungMitAltwert';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { ladeEinsatz } from '../api/einsaetze';
import { PERSONAL_BEMERKUNG_MAX } from '../api/eingabegrenzen';
import { darfImEinsatzSchreiben, isEinsatzGesperrt } from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { RechteHinweis } from '../components/SpeicherHinweis';
import { listePersonalStatus } from '../api/personalStatus';
import { listeQualifikationen } from '../api/qualifikationen';
import {
  updateDisposition,
  listeEinsatzPersonal,
  listEntlassenesPersonal,
  nimmEntlassungZurueck,
  reaktiviereDisposition,
} from '../api/einsatzPersonal';
import { useEigeneRuecknahme } from '../kraefte/useEigeneRuecknahme';
import { ausgelassenSatz } from '../kraefte/ruecknahmeSatz';
import { schliesseRueckgaengig } from '../kommunikation/rueckgaengig';
import { listeEinheiten } from '../api/einheiten';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { einsatzkraftPfad, kraefteuebersichtPfad } from '../routing/deeplinks';
import Verdichtungszeile from '../kraefte/Verdichtungszeile';
import DauerMitEinstufung from '../kraefte/DauerMitEinstufung';
import { kraftDauern, stufeEin, type Einstufung, type KraftDauern } from '../kraefte/zeitachse';
import { ladeZeitachseGrenzwerte, listePersonalPerioden } from '../api/kraefteZeitachse';
import { abrufZustand, angehaltenOhneStand } from '../api/abrufZustand';
import { useUhr } from '../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { monoStil } from '../components/instrument';
import AdhocPersonModal from '../kraefte/AdhocPersonModal';
import PersonalDisponierenModal from '../kraefte/PersonalDisponierenModal';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinsatzPersonal } from '../api/types';
import StatusWahl, { type StatusOption } from '../components/StatusWahl';
import { SeitenFehler, SeitenStandVeraltet } from '../components/SeitenZustand';
import EinsatzSeite from '../components/EinsatzSeite';
import { useViewport } from '../components/useViewport';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import Datensicht, { scrolleZurZeile, spaltenFuer } from '../components/Datensicht';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../components/listenGedaechtnis';
import { KATEGORIE_WERTE, kategorieVon } from '../kraefte/statusAchse';
import { statusKategorie } from '../theme/statusFarben';
import DemoMarke from '../components/DemoMarke';
import { personalStatusDarstellung } from '../kraefte/mittelStatus';
import { useZeilenFehler } from '../components/useZeilenFehler';
import {
  katalogStatusWechsel,
  useOptimistischesZeilenUpdate,
} from '../kraefte/useOptimistischesZeilenUpdate';
import { usePersonalStatusQuittung } from '../kraefte/useStatusQuittung';
import { istKeyFreigegeben, modulName } from '../einsatz/modulRegistry';
import { useModulFreigaben } from '../einsatz/useSprungSperre';
import EntlassenBlock from '../kraefte/EntlassenBlock';
import EinsatzfunktionZelle from '../kraefte/EinsatzfunktionZelle';
import { einsatzfunktionVorschlaege, funktionText } from '../kraefte/einsatzfunktionKern';
import EinheitAngabe from '../kraefte/EinheitAngabe';
import FahrzeugAngabe from '../kraefte/FahrzeugAngabe';
import PositionAngabe from '../kraefte/PositionAngabe';
import { buildEinheitGruppen } from '../kraefte/einteilungKern';
import { abschnittDerEinheit, buildEinheitOptions } from '../kraefte/kraeftebaumKern';
import { POSITION_LABELS } from '../api/personal';
import type { StaerkePosition } from '../api/types';
import { useEinteilungSchreiben } from '../kraefte/useEinteilungSchreiben';
import { Marke } from '../components/instrument/Marke';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Die Personalliste eines Einsatzes (LLH-1060, Spec `personal-ansicht`): gruppiert nach Einheit,
 * Einheit, Fahrzeug und Position in der Zeile änderbar, der Name führt in die Personenansicht
 * (`EinsatzkraftPage`). Entlassen, Stornieren und die Zeitachse stehen nur dort (D8).
 */
type PersonalSpalteKey =
  | 'name'
  | 'funktion'
  | 'traeger'
  | 'einheit'
  | 'abschnitt'
  | 'fahrzeug'
  | 'position'
  | 'status'
  | 'einsatzdauer'
  | 'ruhe'
  | 'bemerkung';

/** Die Positionen in Stärke-Folge (Führer, Unterführer, Mannschaft): Werteliste und Sortierachse. */
const POSITION_FOLGE = Object.keys(POSITION_LABELS) as StaerkePosition[];
const POSITION_WERTE = POSITION_FOLGE.map((p) => ({ text: POSITION_LABELS[p], value: p }));

/**
 * Was das Listengedächtnis beim Aufbau der Seite prüft (LLH-1096, Herleitung in `FahrzeugePage.tsx`):
 * feste Achsen mit ihren Werten; Träger nimmt seine Werte aus den Zeilen, Einheit, Abschnitt und
 * Fahrzeug stehen hinter der Freigabe ihres Moduls (`ausDaten`). Muss zu `spalten` passen.
 */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'name', sortWert: true },
  { key: 'funktion', sortWert: true },
  { key: 'position', sortWert: true, filter: { werte: POSITION_WERTE } },
  { key: 'status', sortWert: true, filter: { werte: KATEGORIE_WERTE } },
  { key: 'einsatzdauer', sortWert: true },
  { key: 'ruhe', sortWert: true },
  // Voreingestellt aus, ohne Sortierung: gehört trotzdem in die gemerkte Spaltenwahl (LLH-1790).
  { key: 'bemerkung' },
];
const GEDAECHTNIS_AUS_DATEN: readonly PersonalSpalteKey[] = [
  'traeger',
  'einheit',
  'abschnitt',
  'fahrzeug',
];

export default function PersonalPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = theme.useToken();
  const { istSchmal } = useViewport();
  /**
   * Sortierung, Kopffilter und Suche stehen in der Adresse (LLH-1096, Muster der Schadenliste); der
   * Hook gehört der Seite und steht vor jedem frühen Ausstieg.
   */
  const gedaechtnis = useListenGedaechtnis<PersonalSpalteKey>('personal', GEDAECHTNIS_SPALTEN, {
    vorgabe: { spalte: 'name', richtung: 'auf' },
    einsatzId,
    ausDaten: GEDAECHTNIS_AUS_DATEN,
    // Ein Sprung auf eine Kraft gewinnt gegen den gemerkten Filter (LLH-2502, `frontend/AGENTS.md`,
    // „Deeplink-Muster“).
    zielParameter: 'personal',
  });
  const qc = useQueryClient();
  const [adhocOffen, setAdhocOffen] = useState(false);
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  /**
   * Das Ziel des letzten Deeplinks für die Liste (LLH-2502, Muster der Fahrzeugliste): verbirgt der
   * Filter der offenen Liste die Zeile, sagt die `Datensicht` das und bietet den Ausweg an. Jeder
   * Sprung ist ein neues Objekt.
   */
  const [sprungziel, setSprungziel] = useState<{ schluessel: number; name: string } | null>(null);
  const schreiben = useEinteilungSchreiben(einsatzId);

  // Einheit und Fahrzeug hängen am Recht ihres Moduls (D3): ohne Freigabe weder Spalte noch Abruf.
  const freigaben = useModulFreigaben(einsatzId);
  const einheitenFrei = istKeyFreigegeben('einheiten', freigaben);
  const fahrzeugeFrei = istKeyFreigegeben('fahrzeuge', freigaben);
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', freigaben);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const epQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
  });
  // Entlassene Kräfte (LLH-1079): getrennt geliefert, die Liste und ihre Zahlen kennen sie nicht.
  const entlasseneQuery = useQuery({
    queryKey: einsatzKeys.personalEntlassene(einsatzId),
    queryFn: () => listEntlassenesPersonal(einsatzId),
  });
  const statusQuery = useQuery({
    queryKey: globalKeys.personalStatus(),
    queryFn: listePersonalStatus,
  });
  // Vorschläge der Einsatzfunktion (LLH-1067, D1): fehlt der Katalog, bleiben Vorgaben und Vergebenes.
  const qualifikationenQuery = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  // Rang der Abschnitte ordnet Geschwister im Kräftebaum (LLH-1025); ohne Freigabe die Eingabefolge.
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: einheitenFrei && abschnitteFrei,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: fahrzeugeFrei,
  });
  // Kräfte-Zeitachse (LFH-552): Perioden je Person für „Einsatzdauer" und „Ruhe". Scheitert der
  // Abruf, bleiben die Zellen leer — ein „—" behauptete sonst „keine Ereignisse".
  const periodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachsePersonal(einsatzId),
    queryFn: () => listePersonalPerioden(einsatzId),
  });
  // Grenzwerte des Schichtplans für die Einstufung der Einsatzdauer (LLH-730). Scheitert der
  // Abruf, fehlt nur die Einstufung.
  const grenzwerteQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(einsatzId, 'personal'),
    queryFn: () => ladeZeitachseGrenzwerte(einsatzId, 'personal'),
  });
  const uhr = useUhr(60_000);
  const { konventionen } = useAnzeigeKonventionen();

  // `?personal=<id>` bleibt Zeilenmarke (D2): Lagekarte und Schaden springen hierher, um die Person
  // im Vergleich zu sehen; die Zeile wird hervorgehoben und ins Bild gerollt (best-effort). Steht
  // die Kraft nicht (mehr) in der Liste, meldet das die Hinweisleiste (LLH-1827), geprüft gegen den
  // frischen Stand. Eine entlassene Kraft steht im Block „Entlassen“ derselben Seite (Brotkrume
  // ihrer Personenansicht) und bekommt keinen Hinweis.
  const deeplinkHinweis = useQueryParamSelektion(
    'personal',
    deeplinkStand([epQuery], [entlasseneQuery]),
    (pid) => {
      const ziel = (epQuery.data ?? []).find((p) => p.id === pid);
      if (!ziel) {
        return (entlasseneQuery.data ?? []).some((p) => p.id === pid) ? undefined : false;
      }
      setHighlightId(pid);
      setSprungziel({ schluessel: pid, name: ziel.name });
    },
  );
  useEffect(() => {
    if (highlightId == null) return;
    scrolleZurZeile(highlightId);
  }, [highlightId]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }
  // Ablehnungen von Status, Bemerkung und „Erneut disponieren“ an der Zeile, je Disposition
  // gemerkt (`frontend/AGENTS.md`, „Rückwege und Fehler“, LFH-1077). Einheit, Fahrzeug, Position
  // und Einsatzfunktion zeigen ihren Grund selbst an der Angabe (`InlineAngabe`, D4).
  const zeilen = useZeilenFehler<number>();

  const quittiereStatus = usePersonalStatusQuittung(einsatzId, statusQuery.data);
  const statusMutation = useOptimistischesZeilenUpdate<
    EinsatzPersonal,
    { epId: number; statusId: number }
  >({
    queryKey: einsatzKeys.personal(einsatzId),
    // Den Beleg merken, die Zeile ohne ihn in den Cache; die Quittung mit Rückweg (LLH-1986).
    mutationFn: async (v) => {
      const { status_ruecknahme, ...kraft } = await updateDisposition(einsatzId, v.epId, {
        status_id: v.statusId,
      });
      if (status_ruecknahme) quittiereStatus({ ...kraft, status_ruecknahme });
      return kraft;
    },
    zeilenId: (v) => v.epId,
    ...katalogStatusWechsel<EinsatzPersonal>(statusQuery.data),
    onBeginn: (v) => zeilen.beginne(v.epId),
    onFehler: (e, v) => zeilen.melde(v.epId, e, 'Status nicht geändert'),
    onSettled: invalidate,
  });
  // Der Grund einer Ablehnung kommt aus `saveBemerkung` an die Zeile: ein 409 mit Rückfrage
  // ist keiner (LLH-1945).
  const bemerkungMutation = useMutation({
    mutationFn: (v: { epId: number; bemerkung: string; erwartet?: string | null }) =>
      updateDisposition(
        einsatzId,
        v.epId,
        { bemerkung: v.bemerkung },
        v.erwartet === undefined ? undefined : { bemerkung: v.erwartet },
      ),
    onMutate: (v) => zeilen.beginne(v.epId),
    onSuccess: invalidate,
  });
  const saveBemerkung = useBemerkungMitAltwert({
    queryKey: einsatzKeys.personal(einsatzId),
    laden: () => listeEinsatzPersonal(einsatzId),
    speichern: (epId, bemerkung, erwartet) =>
      bemerkungMutation.mutateAsync({ epId, bemerkung, erwartet }),
    melde: (epId, e) => zeilen.melde(epId, e, 'Bemerkung nicht gespeichert'),
  });
  // Erneut disponieren (LLH-1079) bleibt im Block „Entlassen“ unter der Liste; die Ablehnung steht
  // an ihrem Eintrag.
  const reaktivierenMutation = useMutation({
    mutationFn: (epId: number) => reaktiviereDisposition(einsatzId, epId),
    onMutate: (epId) => zeilen.beginne(epId),
    onSuccess: invalidate,
    onError: (e, epId) => zeilen.melde(epId, e, 'Nicht erneut disponiert'),
  });
  // „Rückgängig“ an der Zeile des Blocks „Entlassen“ (LLH-2325): die ganze Frist, die der Server
  // zurücknimmt, nicht nur solange der Hinweis nach dem Entlassen steht. Ein noch stehender Hinweis
  // schließt sich, sonst schriebe sein Knopf die Rücknahme ein zweites Mal. Die Ablehnung steht am
  // Eintrag, was ausgelassen wurde über der Seite.
  const { message } = App.useApp();
  const ruecknahmeVon = useEigeneRuecknahme(entlasseneQuery.data ?? []);
  const [ausgelassenText, setAusgelassenText] = useState<string | null>(null);
  const ruecknahmeMutation = useMutation({
    mutationFn: (ep: { id: number; name: string }) => nimmEntlassungZurueck(einsatzId, ep.id),
    onMutate: (ep) => {
      schliesseRueckgaengig(message);
      zeilen.beginne(ep.id);
      setAusgelassenText(null);
    },
    onSuccess: (antwort, ep) => {
      invalidate();
      for (const key of [
        einsatzKeys.kraefteZeitachse(einsatzId),
        einsatzKeys.einheiten(einsatzId),
        einsatzKeys.abschnitte(einsatzId),
        einsatzKeys.fahrzeuge(einsatzId),
        einsatzKeys.uhs(einsatzId),
      ]) {
        void qc.invalidateQueries({ queryKey: key });
      }
      if (antwort.ausgelassen.length > 0) setAusgelassenText(ausgelassenSatz(ep.name, antwort));
    },
    onError: (e, ep) => {
      zeilen.melde(ep.id, e, 'Nicht zurückgenommen');
      invalidate();
    },
  });

  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="personal" />;
  }
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'personal');
  // Abgeschlossen oder Spiegel: der Grund steht auf der Seite (LLH-1675).
  const nurAnsicht = isEinsatzGesperrt(einsatz);

  const eps = epQuery.data ?? [];
  const entlassene = entlasseneQuery.data ?? [];

  /**
   * Listenzustand — der Fehler allein reicht als Bedingung nicht. Ohne Zeilen im Zwischenspeicher
   * tritt der Fehler an die Stelle der Datensicht, sonst behauptete „Noch kein Personal disponiert"
   * eine leere Disposition. Mit Zeilen bleiben sie stehen und bekommen ein Banner: echt, nur
   * womöglich alt.
   *
   * Gemessen an `eps`, der ungefilterten Menge: Suche, Trägerfilter und Gruppenachse leben im
   * Primitiv; an ihrer Restmenge gemessen kippte die Seite bei jedem engen Filter in den
   * Fehlerzweig.
   *
   * Nicht zu verwechseln mit dem Statuskatalog-Banner weiter unten: das steht zusätzlich über der
   * Tabelle und tauscht nichts aus.
   */
  const listeGescheitert =
    (epQuery.isError && eps.length === 0) ||
    // Ohne Netz angehalten ist die Disposition nicht geladen, nicht leer (LLH-2376).
    angehaltenOhneStand(epQuery);
  const standVeraltet = epQuery.isError && eps.length > 0;

  const einheiten = einheitenQuery.data ?? [];
  const abschnitte = abschnitteFrei ? (abschnitteQuery.data ?? []) : [];
  const einheitOptionen = buildEinheitOptions(einheiten, abschnitte);
  // Ohne geladene Einheitenliste ungruppiert: „Einheit #12“ als Etikett gibt es nicht (D6).
  const einheitGruppen = buildEinheitGruppen(
    einheitenFrei ? einheitenQuery.data : undefined,
    abschnitte,
  );
  const fahrzeuge = fahrzeugeQuery.data ?? [];
  // Der Abschnitt einer Kraft ist der ihrer Einheit, sonst der geerbte (dieselbe Lesart wie die
  // Abschnitt-Spalte der Fahrzeugliste, LLH-1073).
  const abschnittJe = abschnittDerEinheit(einheiten);
  const abschnittName = (ep: EinsatzPersonal) => {
    const a = ep.einheit_id != null ? abschnittJe.get(ep.einheit_id) : null;
    return a ? (a.name ?? `Abschnitt ${a.id}`) : null;
  };
  const abschnittWerte = [...new Set(eps.map(abschnittName).filter((w): w is string => !!w))]
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    .map((w) => ({ text: w, value: w }));
  const stati = statusQuery.data ?? [];
  const vorschlaege = einsatzfunktionVorschlaege({
    vergeben: eps.map((ep) => ep.einsatzfunktion),
    qualifikationen: (qualifikationenQuery.data ?? []).map((q) => q.label),
  });

  /**
   * Der Katalog als Menüwerte — einmal gebaut, von Tabellen- und Kartenzweig gelesen.
   * Mandantengepflegt wie beim Fahrzeug; zu viele Werte für eine waagerechte Reihe.
   */
  const statusOptionen: StatusOption<number>[] = stati.map((s) => ({
    wert: s.id,
    label: s.label,
    darstellung: s.kategorie ? statusKategorie[s.kategorie] : undefined,
    farbe: s.farbe,
  }));

  /** Gemeinsamer Bedienweg für beide Zweige — Herleitung in `FahrzeugePage.tsx`. */
  const statusBedienungVon = (ep: EinsatzPersonal) => {
    const laeuft = statusMutation.isPending && statusMutation.variables?.epId === ep.id;
    return {
      optionen: statusOptionen,
      aktuell: laeuft ? statusMutation.variables?.statusId : ep.status_id,
      farbe: ep.status_farbe,
      kennung: ep.name,
      laeuft,
      gesperrt: statusMutation.isPending,
      onWaehlen: (wert: string | number) => {
        if (!statusMutation.isPending)
          statusMutation.mutate({ epId: ep.id, statusId: Number(wert) });
      },
    };
  };

  /**
   * Trägerfilter aus den eigenen Daten; `undefined` ohne Werte. Das Feld erscheint erst mit dem
   * ersten gepflegten Wert, nach dem Laden — gewollt: ein dauerhaft leeres Filterfeld sieht wie ein
   * Werkzeug aus und ist keins.
   */
  const traegerWerte = [
    ...new Set(eps.map((e) => e.traegerorganisation).filter((t): t is string => !!t)),
  ]
    .sort()
    .map((t) => ({ text: t, value: t }));
  const traegerFilter =
    traegerWerte.length > 0
      ? {
          werte: traegerWerte,
          trifft: (e: EinsatzPersonal, w: string) => e.traegerorganisation === w,
        }
      : undefined;

  const periodenBereit = abrufZustand(periodenQuery) === 'daten';
  const dauernJePerson = new Map<number, KraftDauern>(
    (periodenQuery.data ?? []).map((p) => [p.personal_id, kraftDauern(p.perioden, uhr.valueOf())]),
  );
  // Einstufung nur der Einsatzdauer; die Spalte „Ruhe“ bleibt neutral (LLH-730, design.md D3).
  const einstufungJePerson = new Map<number, Einstufung | null>(
    (periodenQuery.data ?? []).map((p) => [
      p.personal_id,
      stufeEin(p.perioden, grenzwerteQuery.data, uhr.valueOf()),
    ]),
  );
  const zeit = (utc: string) => zeitKurz(utc, konventionen);
  /** Dauerzelle: leer ohne Daten, „—" ohne Ereignis (keine erfundene 0). */
  const dauerZelle = (minuten: number | null | undefined) =>
    periodenBereit ? (
      <span style={{ ...monoStil('monoKlein'), whiteSpace: 'nowrap' }}>
        {minuten == null ? '—' : dauer(minuten)}
      </span>
    ) : null;

  /**
   * Spaltenregister der Personalliste (D7): Name | Funktion | Einheit | Fahrzeug | Position |
   * Status | Einsatzdauer, dazu Träger, Ruhe und Bemerkung im Spaltenschalter
   * (`spaltenAusVoreinstellung`). Durch `spaltenFuer<EinsatzPersonal>()` geführt, nicht annotiert.
   *
   * ── Einheit und Fahrzeug ohne `abBreite` ──
   *
   * Die Einteilung ist der Zweck der Liste am Fükw und am Führungs-Tablet; unter `xxl` verschwände
   * sie genau dort. Ohne Freigabe ihres Moduls entfällt die Spalte ganz, statt mit „—“ eine freie
   * Kraft zu behaupten (D3, D7).
   *
   * ── Gemessen gegen 1180 und 1440 (LFH-975) ──
   *
   * `name` fließt (`mindestBreite`, LFH-523), alle übrigen tragen eine Zahlbreite; so bricht
   * Langtext um, statt die Tabelle zu verbreitern. Einheit, Fahrzeug und Position sind so breit,
   * dass ihre Aufforderung („Fahrzeug eintragen“) in `kompakt` eine Zeile hält; ein langer
   * Einheitsname bricht um. Unter `xl` weicht `funktion`, über den Spaltenschalter und im Zähler.
   * Wer eine Breite ändert, misst neu (`e2e/gate1-ueberlauf.spec.ts`, „Kräfte-Listen“).
   */
  const spalten = spaltenFuer<EinsatzPersonal>()([
    {
      title: 'Name',
      key: 'name',
      immerSichtbar: true,
      mindestBreite: 180,
      sortWert: (ep) => ep.name,
      suchText: (ep) => ep.name,
      // Der Name ist `karte.titel.ziel` und führt in die Personenansicht (D8); das `render` trägt
      // deshalb keinen Anker. `wrap`: eine Marke darf unter einen langen Namen rutschen, statt die
      // Fließspalte über ihr Maß zu drücken (LFH-975).
      render: (_, ep) => (
        <Space wrap size={token.marginXS}>
          {ep.name}
          {ep.ist_adhoc && <Marke>ad-hoc</Marke>}
          {ep.ist_demo && <DemoMarke />}
        </Space>
      ),
    },
    // Einsatzfunktion inline mit Vorschlägen, die Qualifikation sichtbar darunter (LLH-1067).
    // Sortiert wird nach der einen Funktionsangabe, gesucht in beiden.
    {
      title: 'Funktion',
      key: 'funktion',
      width: 140,
      abBreite: 'xl',
      sortWert: (ep) => funktionText(ep),
      suchText: (ep) => [ep.einsatzfunktion, ep.funktion].filter(Boolean).join(' '),
      render: (_, ep) => (
        <EinsatzfunktionZelle
          name={ep.name}
          einsatzfunktion={ep.einsatzfunktion}
          funktion={ep.funktion}
          vorschlaege={vorschlaege}
          darfSchreiben={darfSchreiben}
          onSpeichern={(einsatzfunktion, { beimOeffnen }) =>
            schreiben.angabe(
              ep.id,
              { einsatzfunktion },
              { etikett: 'Funktion', erwartet: { einsatzfunktion: beimOeffnen } },
            )
          }
        />
      ),
    },
    {
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      width: 160,
      sortWert: (ep) => ep.traegerorganisation,
      filter: traegerFilter,
      render: (t) => t ?? '—',
    },
    ...(einheitenFrei
      ? [
          {
            // Kein Filter (LLH-1096): die Liste gliedert schon nach Einheit (`gruppen`), jede
            // Einheit steht als eigener Block mit Zähler.
            title: 'Einheit',
            key: 'einheit' as const,
            width: 150,
            sortWert: (ep: EinsatzPersonal) =>
              einheitOptionen.find((o) => o.id === ep.einheit_id)?.pfad ?? '',
            render: (_: unknown, ep: EinsatzPersonal) => (
              <EinheitAngabe
                einsatzId={einsatzId}
                darfAnlegen
                kennung={ep.name}
                wert={ep.einheit_id ?? null}
                optionen={einheitOptionen}
                darfSchreiben={darfSchreiben}
                // Wechselt der Einheitsführer die Einheit, leert der Server die Führung still
                // (D3): die Marke steht deshalb schon vor dem Wechsel am Wert.
                marke={
                  ep.einheit_id != null &&
                  einheiten.find((e) => e.id === ep.einheit_id)?.fuehrer_id === ep.id ? (
                    <Marke>Einheitsführer</Marke>
                  ) : undefined
                }
                onSpeichern={schreiben.einheit(ep.id)}
              />
            ),
          },
          {
            // Lesend und erst ab `xxl` (wie auf der Fahrzeugseite): die Einheit nennt ihn mittelbar,
            // und die Spalte nähme dem Namen bei 1440 die Breite (LFH-975). Filter Abschnitt
            // (LLH-1096) über den Spaltenschalter auch schmaler.
            title: 'Abschnitt',
            key: 'abschnitt' as const,
            width: 130,
            abBreite: 'xxl' as const,
            sortWert: (ep: EinsatzPersonal) => abschnittName(ep),
            filter:
              abschnittWerte.length > 0
                ? {
                    werte: abschnittWerte,
                    trifft: (ep: EinsatzPersonal, w: string) => abschnittName(ep) === w,
                  }
                : undefined,
            render: (_: unknown, ep: EinsatzPersonal) => abschnittName(ep) ?? '—',
          },
        ]
      : []),
    ...(fahrzeugeFrei
      ? [
          {
            // Kein Filter (LLH-1096): wer auf einem Fahrzeug sitzt, zeigt die Fahrzeugliste unter
            // „Details“; ein weiteres Auswahlfeld schöbe auf 390 px die erste Karte unter die
            // Werkzeugzeile (Kartenzweig, `e65f82a0`).
            title: 'Fahrzeug',
            key: 'fahrzeug' as const,
            width: 150,
            sortWert: (ep: EinsatzPersonal) =>
              fahrzeuge.find((f) => f.id === ep.fahrzeug_id)?.funkrufname ?? '',
            render: (_: unknown, ep: EinsatzPersonal) => (
              <FahrzeugAngabe
                einsatzId={einsatzId}
                darfAnlegen
                kennung={ep.name}
                wert={ep.fahrzeug_id ?? null}
                einheitId={ep.einheit_id ?? null}
                fahrzeuge={fahrzeuge}
                einheiten={einheiten}
                darfSchreiben={darfSchreiben}
                onSpeichern={schreiben.fahrzeug(ep.id)}
              />
            ),
          },
        ]
      : []),
    {
      title: 'Position',
      key: 'position',
      width: 140,
      sortWert: (ep) => (ep.staerke_position ? POSITION_FOLGE.indexOf(ep.staerke_position) : null),
      filter: { werte: POSITION_WERTE, trifft: (ep, w) => ep.staerke_position === w },
      render: (_, ep) => (
        <PositionAngabe
          kennung={ep.name}
          wert={ep.staerke_position ?? null}
          darfSchreiben={darfSchreiben}
          onSpeichern={(staerke_position, { beimOeffnen }) =>
            schreiben.angabe(
              ep.id,
              { staerke_position },
              { etikett: 'Position', erwartet: { staerke_position: beimOeffnen } },
            )
          }
        />
      ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 120,
      // Gefiltert wird über die Kategorie, nicht über `status_id`: die ID kommt aus dem
      // Mandantenkatalog und passte nicht zu den Gruppen.
      filter: {
        werte: KATEGORIE_WERTE,
        trifft: (ep, w) => kategorieVon(ep.status_kategorie) === w,
      },
      // Nach dem Wort des Katalogs; ohne Status ans Ende.
      sortWert: (ep) => ep.status_label,
      // Kein `Select` mit Mindestbreite (die 390-px-Karte scheiterte daran). Deskriptor ganz
      // gespreizt — Herleitung in `FahrzeugePage.tsx`.
      render: (_, ep) => (
        <StatusWahl
          darstellung={personalStatusDarstellung(ep)}
          darfSchreiben={darfSchreiben}
          {...statusBedienungVon(ep)}
        />
      ),
    },
    // Einsatzwert im Lagevortrag (LFH-552): laufende Dauer bzw. Ruhe seit der letzten Periode.
    {
      title: 'Einsatzdauer',
      key: 'einsatzdauer',
      width: 104,
      sortWert: (ep) => (periodenBereit ? dauernJePerson.get(ep.id)?.laufend?.minuten : null),
      render: (_, ep) => {
        const minuten = dauernJePerson.get(ep.id)?.laufend?.minuten;
        if (!periodenBereit || minuten == null) return dauerZelle(minuten);
        return (
          <DauerMitEinstufung
            minuten={minuten}
            einstufung={einstufungJePerson.get(ep.id) ?? null}
            grenzwerte={grenzwerteQuery.data}
            zeit={zeit}
          />
        );
      },
    },
    {
      title: 'Ruhe',
      key: 'ruhe',
      width: 88,
      sortWert: (ep) => (periodenBereit ? dauernJePerson.get(ep.id)?.ruheMinuten : null),
      render: (_, ep) => dauerZelle(dauernJePerson.get(ep.id)?.ruheMinuten),
    },
    {
      // Weder Sortierung noch Filter (LLH-1096): eine Notiz in Freitext ist kein Vergleichswert.
      title: 'Bemerkung',
      key: 'bemerkung',
      width: 200,
      render: (_, ep) => (
        <BemerkungZelle
          wert={ep.bemerkung}
          kennung={ep.name}
          darfSchreiben={darfSchreiben}
          max={PERSONAL_BEMERKUNG_MAX}
          // Die Zusage lässt die Zelle bis zur Antwort offen (`BemerkungZelle`, LFH-1077).
          onSpeichern={(val, { beimOeffnen }) => saveBemerkung(ep.id, val, beimOeffnen)}
        />
      ),
    },
  ]);

  /**
   * Höchstens drei Kartenfelder (`Datensicht`): die Einteilung zuerst; fehlt eine Spalte mangels
   * Freigabe, rückt die Funktion nach.
   */
  const kartenFelder = (
    [
      einheitenFrei ? 'einheit' : null,
      fahrzeugeFrei ? 'fahrzeug' : null,
      'position',
      'funktion',
    ] as const
  )
    .filter((k) => k != null)
    .slice(0, 3) as ['einheit' | 'fahrzeug' | 'position' | 'funktion'];

  return (
    <EinsatzSeite
      meta={epQuery.isSuccess ? `${eps.length} Kräfte` : undefined}
      metaPlatzhalter="0 Kräfte"
      // Die Stärke steht als Meta im Kopf, nicht als eigene Zeile über der Liste (LLH-1786, Change
      // `z137bgm5-seitenkopf-einzeilig` D2); sie hält ihre Breite beim Laden selbst.
      metaZusatz={
        <Verdichtungszeile
          einsatzId={einsatzId}
          pfad={kraefteuebersichtPfad(einsatzId)}
          form="meta"
        />
      }
      dataUpdatedAt={gemeinsamerDatenstand(
        epQuery.dataUpdatedAt,
        einheitenQuery.dataUpdatedAt,
        fahrzeugeQuery.dataUpdatedAt,
      )}
      titel={modulName('personal')}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('personal') },
          ]}
        />
      }
      // Der Kopf ÖFFNET nur (LFH-983): disponiert wird im Dialog, nie schon beim Auswählen.
      weitere={{
        name: 'Weitere Aktionen zum Personal',
        eintraege:
          darfSchreiben && istSchmal
            ? [{ key: 'adhoc', label: 'Ad-hoc-Person', onWahl: () => setAdhocOffen(true) }]
            : [],
      }}
      aktionen={
        darfSchreiben && (
          <>
            <Button type="primary" onClick={() => setDisponierenOffen(true)}>
              Personal disponieren
            </Button>
            {/* Am Handschirm steht genau eine Erfassung sichtbar (`frontend/AGENTS.md`,
                „Nebenwege im Kopf“); die zweite geht hinter „Weitere“ (LLH-1786). */}
            {!istSchmal && <Button onClick={() => setAdhocOffen(true)}>Ad-hoc-Person</Button>}
          </>
        )
      }
      hinweis={
        nurAnsicht || ausgelassenText != null ? (
          <>
            {nurAnsicht && (
              <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'personal')} />
            )}
            {ausgelassenText != null && (
              <Alert
                type="warning"
                showIcon
                closable
                message={ausgelassenText}
                onClose={() => setAusgelassenText(null)}
              />
            )}
          </>
        ) : null
      }
    >
      {/* Der Statuskatalog trägt die Auswahlliste jeder Statuszelle. Fällt er aus, wäre der
          Statuswechsel lautlos unmöglich; die Meldung steht deshalb über der Tabelle.

          An `darfSchreiben` gekoppelt: wer nur liest, sieht `StatusBadge` aus den Zeilendaten
          und verliert nichts. (Die Positionsangabe bleibt bedienbar — `POSITION_OPTIONEN` ist
          ein lokales Enum.) */}
      {darfSchreiben && statusQuery.isError && (
        <div style={{ marginBottom: token.margin }}>
          <SeitenFehler
            text="Statuskatalog konnte nicht geladen werden — Statuswechsel derzeit nicht möglich"
            ursache={statusQuery.error}
            onWiederholen={() => void statusQuery.refetch()}
          />
        </div>
      )}

      {/* Der Listenfehler tauscht die Datensicht aus: `Datensicht` führt den Kartenzweig an
          `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. Ohne diese Weiche behauptete
          „Noch kein Personal disponiert" eine leere Disposition, wenn bloß die Verbindung
          abgerissen ist. */}
      {listeGescheitert ? (
        <SeitenFehler
          text="Disponiertes Personal konnte nicht geladen werden"
          ursache={epQuery.error}
          onWiederholen={() => void epQuery.refetch()}
        />
      ) : (
        <>
          {standVeraltet && <SeitenStandVeraltet onWiederholen={() => void epQuery.refetch()} />}
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Einsatzkraft" />
          {/* `zufluss` bleibt `sammelbanner`: Einheitswechsel, Status und Position sind Bedienziele
              der Zeile. Wechselt eine Person unter Fokus oder Zeiger die Einheit, hält die
              Schleuse Platz und Folge, bis beide die Sicht verlassen (D6). */}
          {/* Aufforderungen in der Tabelle einzeilig (`index.css`, Gate 1 „Kräfte-Listen“). */}
          <div className="lfh-aufforderung-einzeilig" style={{ display: 'contents' }}>
            <Datensicht
              bezeichnung="Personal im Einsatz"
              spalten={spalten}
              daten={eps}
              zeilenSchluessel="id"
              ladend={epQuery.isLoading}
              leerText="Noch kein Personal disponiert"
              suche={{ platzhalter: 'Name, Funktion' }}
              mehrzahl="Kräften"
              gedaechtnis={gedaechtnis}
              spaltenAusVoreinstellung={['traeger', 'ruhe', 'bemerkung']}
              zeilenFehler={(p) => zeilen.grund(p.id)}
              gruppen={
                einheitGruppen
                  ? {
                      ...einheitGruppen,
                      // Die Gruppenköpfe stehen direkt unter dem Seitentitel (h1).
                      unterEbene: 1,
                    }
                  : undefined
              }
              zeilenKlasse={(r) => (r.id === highlightId ? 'zeile-hervorgehoben' : undefined)}
              sprungziel={sprungziel}
              karte={{
                art: 'plan',
                titel: { spalte: 'name', ziel: (ep) => einsatzkraftPfad(einsatzId, ep.id) },
                status: (ep) => personalStatusDarstellung(ep),
                statusBedienung: (ep) => (darfSchreiben ? statusBedienungVon(ep) : null),
                sekundaer: kartenFelder,
              }}
            />
          </div>
          <EntlassenBlock
            titel="Entlassen"
            endeWort="entlassen"
            eintraege={entlassene.map((ep) => ({
              id: ep.id,
              name: ep.name,
              zusatz: funktionText(ep),
              beendetAt: ep.beendet_at,
              ruecknahmeBis: darfSchreiben ? ruecknahmeVon(ep) : null,
            }))}
            ziel={(epId) => einsatzkraftPfad(einsatzId, epId)}
            ruecknahme={{
              onKlick: (epId) => {
                const ep = entlassene.find((x) => x.id === epId);
                if (ep) ruecknahmeMutation.mutate({ id: ep.id, name: ep.name });
              },
              laeuft: (epId) =>
                ruecknahmeMutation.isPending && ruecknahmeMutation.variables?.id === epId,
            }}
            aktion={
              darfSchreiben
                ? {
                    etikett: 'Erneut disponieren',
                    onKlick: (epId) => reaktivierenMutation.mutate(epId),
                    laeuft: (epId) =>
                      reaktivierenMutation.isPending && reaktivierenMutation.variables === epId,
                  }
                : undefined
            }
            fehler={(epId) => zeilen.grund(epId)}
          />
        </>
      )}

      {/* Personal aus dem Stamm disponieren: eine Gruppe in einem Absenden, optional in Einheit
          und Fahrzeug (LLH-1100), im Serienmodus wie die Ad-hoc-Kette. */}
      <PersonalDisponierenModal
        offen={disponierenOffen}
        einsatzId={einsatzId}
        einsatz={einsatz}
        serie
        onSchliessen={() => setDisponierenOffen(false)}
      />

      {/* Ad-hoc-Disposition mit Serienmodus: an der Bereitstellung wird eine Helferkette am
          Stück aufgenommen. Trägerorganisation und Stärke-Position überleben das Speichern,
          weil sie sich über eine Kette am seltensten ändern. Maske und Feldbudget liegen im
          Bauteil, das auch der Stab öffnet. */}
      <AdhocPersonModal
        offen={adhocOffen}
        einsatzId={einsatzId}
        serie
        onSchliessen={() => setAdhocOffen(false)}
      />
    </EinsatzSeite>
  );
}
