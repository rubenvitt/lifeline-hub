import { dauer } from '../../anzeige/dauer';
import { Alert, App, Breadcrumb, Button, Space, theme } from 'antd';
import { BemerkungZelle } from '../../components/BemerkungZelle';
import { useBemerkungMitAltwert } from '../../components/useBemerkungMitAltwert';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { deeplinkStand, useQueryParamSelektion } from '../../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../../components/DeeplinkHinweis';
import { ladeEinsatz } from '../../api/einsaetze';
import { PERSONAL_BEMERKUNG_MAX } from '../../api/eingabegrenzen';
import { darfImEinsatzSchreiben, isEinsatzGesperrt } from '../../einsatz/schreibrecht';
import { einsatzRechteGrund, modulSperre } from '../../components/nurAnsicht';
import { RechteHinweis } from '../../components/SpeicherHinweis';
import { listePersonalStatus } from '../../api/personalStatus';
import { listeQualifikationen } from '../../api/qualifikationen';
import {
  updateDisposition,
  listeEinsatzPersonal,
  listEntlassenesPersonal,
  nimmEntlassungZurueck,
  reaktiviereDisposition,
} from '../../api/einsatzPersonal';
import { useEigeneRuecknahme } from '../useEigeneRuecknahme';
import { ausgelassenSatz } from '../ruecknahmeSatz';
import { schliesseRueckgaengig } from '../../kommunikation/rueckgaengig';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { einsatzkraftPfad, kraefteuebersichtPfad } from '../../routing/deeplinks';
import Fragezeile from '../tafel/Fragezeile';
import { FRAGE_WORT, FRAGEN, personenTreffer, type FrageSchluessel } from '../tafel/fragen';
import { frageZiel, useFrageAdresse } from '../tafel/useFrageAdresse';
import { useKraefteLage } from '../tafel/useKraefteLage';
import Verdichtungszeile from '../Verdichtungszeile';
import DauerMitEinstufung from '../DauerMitEinstufung';
import { kraftDauern, stufeEin, type Einstufung, type KraftDauern } from '../zeitachse';
import { ladeZeitachseGrenzwerte, listePersonalPerioden } from '../../api/kraefteZeitachse';
import { abrufZustand, isNichtGeladen } from '../../api/abrufZustand';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz, zeitpunkt } from '../../anzeige/zeitDarstellung';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import {
  Knopfreihe,
  monoStil,
  Segmentleiste,
  zahlenzeileAbstand,
} from '../../components/instrument';
import { Select } from '../../components/Select';
import AdhocPersonModal from '../AdhocPersonModal';
import PersonalDisponierenModal from '../PersonalDisponierenModal';
import EinheitBildenDialog from '../EinheitBildenDialog';
import { freiImStamm, useErwartetBand, useVorlagenWeg, zahlWort } from '../useAnfangsWege';
import { SeitenAnfang } from '../../components/SeitenAnfang';
import { IconPersonen, IconPlus } from '../../icons';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { EinsatzPersonal } from '../../api/types';
import StatusWahl, { type StatusOption } from '../../components/StatusWahl';
import { SeitenFehler, SeitenStandVeraltet } from '../../components/SeitenZustand';
import EinsatzSeite, { type Nebenweg } from '../../components/EinsatzSeite';
import Druckkopf from '../../components/druck/Druckkopf';
import { useDruckNebenwege } from '../../components/druck/useDruckNebenwege';
import { useDruckModus } from '../../components/druck/useDruckModus';
import { useAdressWert } from '../../routing/useAdressWert';
import { gemeinsamerDatenstand } from '../../components/Datenstand';
import Datensicht, { scrolleZurZeile, spaltenFuer } from '../../components/Datensicht';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../../components/listenGedaechtnis';
import { KATEGORIE_WERTE, kategorieVon } from '../statusAchse';
import { statusKategorie } from '../../theme/statusFarben';
import DemoMarke from '../../components/DemoMarke';
import { personalStatusDarstellung } from '../mittelStatus';
import { useZeilenFehler } from '../../components/useZeilenFehler';
import {
  katalogStatusWechsel,
  useOptimistischesZeilenUpdate,
} from '../useOptimistischesZeilenUpdate';
import { usePersonalStatusQuittung } from '../useStatusQuittung';
import {
  freigabeVon,
  istKeyFreigegeben,
  istSprungGesperrt,
  modulName,
} from '../../einsatz/modulRegistry';
import { useHandyRahmen } from '../../einsatz/neuerRahmen';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import EntlassenBlock from '../EntlassenBlock';
import EinsatzfunktionZelle from '../EinsatzfunktionZelle';
import { einsatzfunktionVorschlaege, funktionText } from '../einsatzfunktionKern';
import EinheitAngabe from '../EinheitAngabe';
import FahrzeugAngabe from '../FahrzeugAngabe';
import PositionAngabe from '../PositionAngabe';
import { buildEinheitGruppen } from '../einteilungKern';
import { abschnittDerEinheit, buildEinheitOptions } from '../kraeftebaumKern';
import { listePersonal, POSITION_LABELS } from '../../api/personal';
import type { StaerkePosition } from '../../api/types';
import { useEinteilungSchreiben } from '../useEinteilungSchreiben';
import { Marke } from '../../components/instrument/Marke';
import { ModulGerippeSeite } from '../../einsatz/ModulWechselGerippe';
import {
  GRUPPIERUNG_ERLAUBT,
  GRUPPIERUNG_LABEL,
  buildAbschnittGruppen,
  qualifikationenVon,
  type Gruppierungsart,
} from './personenGruppen';
import './personenPrint.css';

/** Die Ansichten der Seite „Kräfte“; „Personen“ ist diese, die anderen sind Adressen der Tafel. */
type KraefteAnsichtWahl = 'tafel' | 'personen' | 'verlauf';

/**
 * Ansicht „Personen“ der Seite „Kräfte“ (LLH-2543, Entwurf LLH-2294
 * `docs/superpowers/specs/2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`): ersetzt die
 * frühere Seite Personal (LLH-1060, Spec `personal-ansicht`) unter
 * `kraefteuebersicht?ansicht=personen`. Gruppiert nach Einheit („nicht eingeteilt“ zuerst), nach
 * Abschnitt oder gar nicht; Einsatzfunktion, Einheit, Fahrzeug, Position und Status in der Zeile
 * änderbar, der Name führt in die Personenansicht (`EinsatzkraftPage`). Entlassen, Stornieren und
 * die Zeitachse stehen nur dort (D8). Ohne Freigabe des Moduls Personal steht die Ansicht gesperrt
 * mit Grund; das Modul bleibt als Recht und Freigabe der Daten bestehen. Über der Liste steht die
 * Fragezeile der Tafel (LLH-2547); eine gewählte Frage filtert die Liste (`vorfilter`).
 */
type PersonalSpalteKey =
  | 'name'
  | 'qualifikation'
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
  'qualifikation',
  'traeger',
  'einheit',
  'abschnitt',
  'fahrzeug',
];

export default function PersonenAnsicht() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const handy = useHandyRahmen();
  /**
   * Sortierung, Kopffilter und Suche stehen in der Adresse (LLH-1096, Muster der Schadenliste); der
   * Hook gehört der Seite und steht vor jedem frühen Ausstieg. Eigener Schlüssel statt `personal`:
   * Spalten und Vorgaben sind neu (LLH-2543), eine gemerkte Wahl der alten Seite passte nicht.
   */
  const gedaechtnis = useListenGedaechtnis<PersonalSpalteKey>(
    'kraefte-personen',
    GEDAECHTNIS_SPALTEN,
    {
      vorgabe: { spalte: 'name', richtung: 'auf' },
      einsatzId,
      ausDaten: GEDAECHTNIS_AUS_DATEN,
      // Ein Sprung auf eine Kraft gewinnt gegen den gemerkten Filter (LLH-2502, `frontend/AGENTS.md`,
      // „Deeplink-Muster“).
      zielParameter: 'personal',
    },
  );
  const qc = useQueryClient();
  const [adhocOffen, setAdhocOffen] = useState(false);
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  /** „Einheit aus Vorlage bilden“ der Startfläche (LLH-2640): die Vorlage bringt ihr Personal mit. */
  const [bildenOffen, setBildenOffen] = useState(false);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  /**
   * Das Ziel des letzten Deeplinks für die Liste (LLH-2502, Muster der Fahrzeugliste): verbirgt der
   * Filter der offenen Liste die Zeile, sagt die `Datensicht` das und bietet den Ausweg an. Jeder
   * Sprung ist ein neues Objekt.
   */
  const [sprungziel, setSprungziel] = useState<{ schluessel: number; name: string } | null>(null);
  const schreiben = useEinteilungSchreiben(einsatzId);

  // Einheit und Fahrzeug hängen am Recht ihres Moduls (D3): ohne Freigabe weder Spalte noch Abruf.
  // Die Seite gatet der Rahmen nach der Kräfteübersicht; die Ansicht selbst gatet nach Personal
  // (LLH-2543): ohne Freigabe kein Abruf, sondern die Sperre mit Grund.
  const {
    freigaben,
    gescheitert: freigabenGescheitert,
    wiederholen: freigabenWiederholen,
  } = useModulFreigabenStand(einsatzId);
  const personalFrei = istKeyFreigegeben('personal', freigaben);
  const personalGesperrt = istSprungGesperrt('personal', freigaben);
  const einheitenFrei = istKeyFreigegeben('einheiten', freigaben);
  const fahrzeugeFrei = istKeyFreigegeben('fahrzeuge', freigaben);
  const abschnitteFrei = istKeyFreigegeben('einsatzabschnitte', freigaben);
  const [gruppierung, setzeGruppierung] = useAdressWert<Gruppierungsart>(
    'gruppe',
    GRUPPIERUNG_ERLAUBT,
    'einheit',
  );

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const epQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei,
  });
  // Entlassene Kräfte (LLH-1079): getrennt geliefert, die Liste und ihre Zahlen kennen sie nicht.
  const entlasseneQuery = useQuery({
    queryKey: einsatzKeys.personalEntlassene(einsatzId),
    queryFn: () => listEntlassenesPersonal(einsatzId),
    enabled: personalFrei,
  });
  const statusQuery = useQuery({
    queryKey: globalKeys.personalStatus(),
    queryFn: listePersonalStatus,
    enabled: personalFrei,
  });
  // Vorschläge der Einsatzfunktion (LLH-1067, D1): fehlt der Katalog, bleiben Vorgaben und Vergebenes.
  const qualifikationenQuery = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
    enabled: personalFrei,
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
    enabled: personalFrei,
  });
  // Grenzwerte des Schichtplans für die Einstufung der Einsatzdauer (LLH-730). Scheitert der
  // Abruf, fehlt nur die Einstufung.
  const grenzwerteQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(einsatzId, 'personal'),
    queryFn: () => ladeZeitachseGrenzwerte(einsatzId, 'personal'),
    enabled: personalFrei,
  });
  const uhr = useUhr(60_000);
  const { konventionen } = useAnzeigeKonventionen();

  /**
   * Startfläche der leeren Liste (LLH-2640): erst wenn feststeht, dass niemand disponiert ist,
   * lädt sie, was ihre Wege zählen (Stamm im Dienst, Vorlagen mit Personal, Erwartetes).
   */
  const leerGeladen = personalFrei && epQuery.isSuccess && epQuery.data.length === 0;
  const stammQuery = useQuery({
    // Derselbe Schlüssel wie der Dialog „Personal disponieren“: ein Cache-Fach.
    queryKey: globalKeys.personalListe('im-dienst'),
    queryFn: () => listePersonal(true),
    enabled: leerGeladen,
  });
  const vorlagenWeg = useVorlagenWeg({
    einsatzId,
    einsatz: einsatzQuery.data,
    aktiv: leerGeladen,
    inhalt: 'personal',
    onBilden: () => setBildenOffen(true),
  });
  const erwartetBand = useErwartetBand(einsatzId, leerGeladen);

  /**
   * Die Fragezeile der Seite (LLH-2547): dieselben Fragen und Zahlen wie auf der Tafel, aus
   * demselben Hook und Cache; eine gewählte Frage FILTERT hier die Liste (die Tafel hebt hervor).
   * `?frage=` bleibt beim Wechsel der Ansicht stehen.
   */
  const lage = useKraefteLage(
    einsatzId,
    {
      einheiten: freigabeVon('einheiten', freigaben),
      personal: freigabeVon('personal', freigaben),
      fahrzeuge: freigabeVon('fahrzeuge', freigaben),
      material: freigabeVon('material', freigaben),
      abschnitte: freigabeVon('einsatzabschnitte', freigaben),
      auftraege: freigabeVon('auftraege', freigaben),
      meldungen: freigabeVon('meldungen', freigaben),
      nachforderungen: freigabeVon('nachforderungen', freigaben),
    },
    freigabenGescheitert,
    uhr,
    konventionen,
  );
  // `q` ist hier die Suche der Liste und bleibt bei einer Wahl stehen.
  const [aktiveFragen, setzeFrage] = useFrageAdresse({ behalte: ['q'] });
  /** Eine Frage wählen; die gewählte noch einmal hebt auf (wie auf der Tafel). */
  const waehleFrage = (f: FrageSchluessel) =>
    setzeFrage(aktiveFragen.size === 1 && aktiveFragen.has(f) ? null : f);
  const trefferIds = useMemo(
    () => personenTreffer(lage.fragen, aktiveFragen, epQuery.data ?? []),
    [lage.fragen, aktiveFragen, epQuery.data],
  );
  /** Solange eine gewählte Frage ihre Quellen lädt, lädt die Liste mit, statt „keine“ zu zeigen. */
  const frageLaedt = [...aktiveFragen].some((f) => lage.fragen[f].zustand === 'laden');
  const vorfilter = useMemo(
    () =>
      trefferIds
        ? {
            merkmal: FRAGEN.filter((f) => aktiveFragen.has(f))
              .map((f) => FRAGE_WORT[f])
              .join(' · '),
            trifft: (ep: EinsatzPersonal) => trefferIds.has(ep.id),
            onAufheben: () => setzeFrage(null),
          }
        : null,
    [trefferIds, aktiveFragen, setzeFrage],
  );

  // `?personal=<id>` bleibt Zeilenmarke (D2): Lagekarte und Schaden springen hierher, um die Person
  // im Vergleich zu sehen; die Zeile wird hervorgehoben und ins Bild gerollt (best-effort). Steht
  // die Kraft nicht (mehr) in der Liste, meldet das die Hinweisleiste (LLH-1827), geprüft gegen den
  // frischen Stand. Eine entlassene Kraft steht im Block „Entlassen“ derselben Seite (Brotkrume
  // ihrer Personenansicht) und bekommt keinen Hinweis.
  const deeplinkHinweis = useQueryParamSelektion(
    'personal',
    // Vor der Freigabe ruht die Abfrage: ein Stand im Cache wäre „frisch“, ist es aber nicht.
    personalFrei ? deeplinkStand([epQuery], [entlasseneQuery]) : { bereit: false, sicher: false },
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

  // Die Ansicht druckt sich selbst (LLH-2543, `druck/AGENTS.md`, „Wortlaut und Platz“): Liste
  // samt Druckkopf, wie sie am Schirm steht.
  const druckWege = useDruckNebenwege();
  // Im Druck stehen die Zellen als Text, ohne Stift und Auswahl (`useDruckModus`, LFH-71).
  const druckt = useDruckModus();

  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="kraefteuebersicht" />;
  }
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'personal');
  const zellenBearbeitbar = darfSchreiben && !druckt;
  // Abgeschlossen oder Spiegel: der Grund steht auf der Seite (LLH-1675).
  const nurAnsicht = isEinsatzGesperrt(einsatz);

  const eps = epQuery.data ?? [];
  const entlassene = entlasseneQuery.data ?? [];

  /**
   * Listenzustand — der Fehler allein reicht als Bedingung nicht. Ohne Stand (`isNichtGeladen`)
   * tritt der Fehler an die Stelle der Datensicht, sonst behauptete „Noch kein Personal im Einsatz"
   * eine leere Disposition. Mit Stand bleiben die Zeilen stehen und bekommen ein Banner: echt, nur
   * womöglich alt. Das gilt auch für einen Stand ohne Zeilen (LLH-2674).
   *
   * Nicht zu verwechseln mit dem Statuskatalog-Banner weiter unten: das steht zusätzlich über der
   * Tabelle und tauscht nichts aus.
   */
  // Ohne Netz angehalten ist die Disposition nicht geladen, nicht leer (LLH-2376).
  const listeGescheitert = isNichtGeladen(epQuery);
  const standVeraltet = epQuery.isError && !listeGescheitert;

  const einheiten = einheitenQuery.data ?? [];
  const abschnitte = abschnitteFrei ? (abschnitteQuery.data ?? []) : [];
  const einheitOptionen = buildEinheitOptions(einheiten, abschnitte);
  // Ohne geladene Einheitenliste ungruppiert: „Einheit #12“ als Etikett gibt es nicht (D6).
  // Ohne Einheiten gibt es auch keine Abschnitte einer Person: dann bleibt nur „keine“.
  const gruppenWahl: readonly Gruppierungsart[] = einheitenFrei
    ? ['einheit', 'abschnitt', 'keine']
    : ['keine'];
  const gruppierungWirksam: Gruppierungsart = gruppenWahl.includes(gruppierung)
    ? gruppierung
    : 'keine';
  const zeilenGruppen =
    gruppierungWirksam === 'einheit'
      ? buildEinheitGruppen(einheitenQuery.data, abschnitte)
      : gruppierungWirksam === 'abschnitt'
        ? buildAbschnittGruppen(einheitenQuery.data, abschnitte)
        : null;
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

  /** Filter „Qualifikation“ aus den eigenen Daten, je einzelne Qualifikation (wie Träger). */
  const qualifikationWerte = [...new Set(eps.flatMap(qualifikationenVon))]
    .sort((a, b) => a.localeCompare(b, 'de'))
    .map((q) => ({ text: q, value: q }));
  const qualifikationFilter =
    qualifikationWerte.length > 0
      ? {
          werte: qualifikationWerte,
          trifft: (e: EinsatzPersonal, w: string) => qualifikationenVon(e).includes(w),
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
   * Spaltenregister der Ansicht „Personen“ (LLH-2543, Entwurf LLH-2294): sichtbar Name |
   * Qualifikation | Einsatzfunktion | Fahrzeug | Status | Im Einsatz (ab `xxl`, s. u.); im Spaltenschalter dazu
   * Einheit, Abschnitt, Position, Ruhe, Träger und Bemerkung (`spaltenAusVoreinstellung`). Einheit
   * und Position bleiben in der Zeile änderbar (Entscheidung Ruben 09.12.2026); die Einheit trägt
   * sonst der Gruppenkopf. Durch `spaltenFuer<EinsatzPersonal>()` geführt, nicht annotiert.
   *
   * ── Ohne Freigabe kein Weg ──
   *
   * Einheit, Abschnitt und Fahrzeug hängen an der Freigabe ihres Moduls; ohne sie entfällt die
   * Spalte ganz, statt mit „—“ eine freie Kraft zu behaupten (D3, D7).
   *
   * ── Gemessen gegen 1180 und 1440 (LFH-975) ──
   *
   * `name` fließt (`mindestBreite`, LFH-523), alle übrigen tragen eine Zahlbreite; so bricht
   * Langtext um, statt die Tabelle zu verbreitern. Damit auch mit eingeblendeter Einheit und
   * Position nichts quer läuft, weichen die Einsatzfunktion unter `xxl` und die Qualifikation unter
   * `xl` (wie früher Abschnitt und Funktion); der Spaltenschalter holt sie zurück. Wer eine Breite
   * ändert, misst neu (`e2e/gate1-ueberlauf.spec.ts`, „Kräfte-Listen“).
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
    // Qualifikation aus dem Stamm (live) oder bei der Ad-hoc-Erfassung, nur lesend; gefiltert je
    // einzelne Qualifikation (LLH-2543).
    {
      title: 'Qualifikation',
      key: 'qualifikation',
      width: 176,
      abBreite: 'xl',
      sortWert: (ep) => ep.funktion,
      suchText: (ep) => ep.funktion,
      filter: qualifikationFilter,
      render: (_, ep) => <span style={{ overflowWrap: 'anywhere' }}>{ep.funktion || '—'}</span>,
    },
    // Einsatzfunktion inline mit Vorschlägen (LLH-1067); die Qualifikation hat ihre eigene Spalte.
    {
      title: 'Einsatzfunktion',
      key: 'funktion',
      width: 168,
      abBreite: 'xxl',
      sortWert: (ep) => ep.einsatzfunktion,
      suchText: (ep) => ep.einsatzfunktion,
      render: (_, ep) => (
        <EinsatzfunktionZelle
          name={ep.name}
          einsatzfunktion={ep.einsatzfunktion}
          funktion={null}
          leerAlsStift
          vorschlaege={vorschlaege}
          darfSchreiben={zellenBearbeitbar}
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
    ...(einheitenFrei
      ? [
          {
            // Kein Filter (LLH-1096): die Liste gliedert schon nach Einheit (`gruppen`). Gesucht
            // wird im Pfad der Einheit, auch wenn die Spalte ausgeblendet ist.
            title: 'Einheit',
            key: 'einheit' as const,
            width: 150,
            sortWert: (ep: EinsatzPersonal) =>
              einheitOptionen.find((o) => o.id === ep.einheit_id)?.pfad ?? '',
            suchText: (ep: EinsatzPersonal) =>
              einheitOptionen.find((o) => o.id === ep.einheit_id)?.pfad ?? null,
            render: (_: unknown, ep: EinsatzPersonal) => (
              <EinheitAngabe
                einsatzId={einsatzId}
                darfAnlegen
                kennung={ep.name}
                wert={ep.einheit_id ?? null}
                optionen={einheitOptionen}
                darfSchreiben={zellenBearbeitbar}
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
            // Lesend; die Einheit nennt ihn mittelbar. Filter Abschnitt (LLH-1096).
            title: 'Abschnitt',
            key: 'abschnitt' as const,
            width: 130,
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
                darfSchreiben={zellenBearbeitbar}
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
          darfSchreiben={zellenBearbeitbar}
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
          darfSchreiben={zellenBearbeitbar}
          {...statusBedienungVon(ep)}
        />
      ),
    },
    // Einsatzwert im Lagevortrag (LFH-552): laufende Dauer, eingestuft in Wort (LLH-730), wie in
    // der Spalte „Im Einsatz“ der Kräfte.
    {
      title: 'Im Einsatz',
      key: 'einsatzdauer',
      width: 120,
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
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      width: 160,
      sortWert: (ep) => ep.traegerorganisation,
      filter: traegerFilter,
      render: (t) => t ?? '—',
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
          darfSchreiben={zellenBearbeitbar}
          max={PERSONAL_BEMERKUNG_MAX}
          // Die Zusage lässt die Zelle bis zur Antwort offen (`BemerkungZelle`, LFH-1077).
          onSpeichern={(val, { beimOeffnen }) => saveBemerkung(ep.id, val, beimOeffnen)}
        />
      ),
    },
  ]);

  /**
   * Höchstens drei Kartenfelder (`Datensicht`): am Handschirm die Einteilung (Einheit, Fahrzeug,
   * Position), bearbeitbar wie bisher; die Qualifikation steht nicht als Feld, sie ist lesbar in der
   * Ansicht der Kraft. Fehlt eine Spalte mangels Freigabe, rückt die Qualifikation nach.
   */
  const kartenFelder = (
    [
      einheitenFrei ? 'einheit' : null,
      fahrzeugeFrei ? 'fahrzeug' : null,
      'position',
      'qualifikation',
    ] as const
  )
    .filter((k) => k != null)
    .slice(0, 3) as ['einheit' | 'fahrzeug' | 'position' | 'qualifikation'];

  /*
   * Die Wege, die die leere Liste im Einsatz füllen (LLH-2640, Variante A). Der Stamm zählt, was
   * der Dialog „Personal disponieren“ anbietet: im Dienst und weder aktiv noch entlassen in diesem
   * Einsatz. Unbekannt steht „—“, nie 0.
   */
  const imStamm = freiImStamm(stammQuery.data, [
    epQuery.data?.map((ep) => ep.personal_id),
    entlasseneQuery.data?.map((ep) => ep.personal_id),
  ]);
  const anfang = (
    <SeitenAnfang
      titel="Noch kein Personal im Einsatz"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'personal')}
      einstiege={[
        {
          label: 'Aus dem Stamm disponieren',
          icon: IconPersonen,
          zahl: imStamm,
          zahlWort: zahlWort(imStamm, ['Kraft verfügbar', 'Kräfte verfügbar']),
          onClick: () => setDisponierenOffen(true),
        },
        ...vorlagenWeg.einstiege,
        { label: 'Ad-hoc erfassen', icon: IconPlus, onClick: () => setAdhocOffen(true) },
      ]}
      unterwegs={erwartetBand}
    />
  );

  const titel = modulName('kraefteuebersicht');
  const datenstand = gemeinsamerDatenstand(
    epQuery.dataUpdatedAt,
    einheitenQuery.dataUpdatedAt,
    fahrzeugeQuery.dataUpdatedAt,
  );
  const darfDisponieren = darfSchreiben && personalFrei;
  const nebenwege: Nebenweg[] = [
    ...(darfDisponieren
      ? [{ key: 'adhoc', label: 'Ad-hoc-Person', onWahl: () => setAdhocOffen(true) }]
      : []),
    ...(personalFrei ? druckWege : []),
  ];
  const ladend =
    epQuery.isLoading || (freigaben === undefined && !freigabenGescheitert) || frageLaedt;
  const trefferZahl = vorfilter ? eps.filter(vorfilter.trifft).length : null;
  const umfang =
    vorfilter && trefferZahl != null
      ? `${trefferZahl} von ${eps.length} Kräften · ${vorfilter.merkmal}`
      : `${eps.length} Kräfte`;

  return (
    // Druckwurzel (`druck/druck.css`): gedruckt wird die Liste samt Druckkopf, wie sie am Schirm
    // steht.
    <div className="personen-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        // Leer steht keine Null: die Startfläche sagt, dass nichts da ist (LLH-2640).
        meta={epQuery.isSuccess && eps.length > 0 ? `${eps.length} Kräfte` : undefined}
        metaPlatzhalter="0 Kräfte"
        // Die Stärke steht als Meta im Kopf, nicht als eigene Zeile über der Liste (LLH-1786, Change
        // `z137bgm5-seitenkopf-einzeilig` D2); sie hält ihre Breite beim Laden selbst und führt zur
        // Tafel.
        metaZusatz={
          personalFrei ? (
            <Verdichtungszeile
              einsatzId={einsatzId}
              pfad={kraefteuebersichtPfad(einsatzId)}
              form={handy ? 'kurz' : 'meta'}
            />
          ) : undefined
        }
        dataUpdatedAt={datenstand}
        titel={titel}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link to="/einsaetze">Einsätze</Link> },
              { title: einsatz.bezeichnung },
              { title: titel },
            ]}
          />
        }
        weitere={{ name: 'Weitere Aktionen zu den Personen', eintraege: nebenwege }}
        aktionen={(haupt) => (
          <Knopfreihe className="kraefte-no-print">
            {/* Dieselbe Ansichtswahl wie auf der Tafel (LLH-2540): Tafel und Verlauf sind Adressen
                der Seite, „Personen“ ist diese Ansicht. */}
            <Segmentleiste<KraefteAnsichtWahl>
              beschriftung="Ansicht"
              wert="personen"
              onWechsel={(a) => {
                if (a === 'personen') return;
                // Die gewählte Frage geht mit (LLH-2547): die Tafel hebt dieselben Treffer hervor.
                void navigate(
                  kraefteuebersichtPfad(einsatzId, {
                    ...frageZiel(aktiveFragen),
                    ...(a === 'verlauf' ? { ansicht: 'verlauf' as const } : {}),
                  }),
                );
              }}
              optionen={[
                { wert: 'tafel', label: 'Tafel' },
                { wert: 'personen', label: 'Personen' },
                { wert: 'verlauf', label: 'Verlauf' },
              ]}
            />
            {haupt}
          </Knopfreihe>
        )}
        // Der Kopf ÖFFNET nur (LFH-983): disponiert wird im Dialog, nie schon beim Auswählen.
        // Ad-hoc steht hinter „Weitere“ (`frontend/AGENTS.md`, „Nebenwege im Kopf“).
        haupt={
          darfDisponieren && (
            <Button type="primary" onClick={() => setDisponierenOffen(true)}>
              Personal disponieren
            </Button>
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
                  title={ausgelassenText}
                  onClose={() => setAusgelassenText(null)}
                />
              )}
            </>
          ) : null
        }
      >
        {/* ── Druckkopf ── Einsatz, Stand und Umfang; am Schirm verborgen. */}
        <Druckkopf
          dokumentart={`${titel} · Personen`}
          einsatz={einsatz}
          sichtbarkeit="druck"
          zeilen={[
            { etikett: 'Stand', wert: zeitpunkt(datenstandAufServeruhr(datenstand), konventionen) },
            { etikett: 'Umfang', wert: umfang },
          ]}
        />

        {freigabenGescheitert ? (
          <SeitenFehler
            text="Freigaben konnten nicht geladen werden"
            onWiederholen={freigabenWiederholen}
          />
        ) : personalGesperrt ? (
          // Ohne Freigabe Personal (LLH-2543): gesperrt mit Grund, die Ansichtswahl bleibt.
          <Alert
            type="info"
            showIcon
            data-lfh="personen-gesperrt"
            title={modulSperre(['Personal'])}
          />
        ) : (
          <>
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
                „Noch kein Personal im Einsatz" eine leere Disposition, wenn bloß die Verbindung
                abgerissen ist. */}
            {listeGescheitert ? (
              <SeitenFehler
                text="Disponiertes Personal konnte nicht geladen werden"
                ursache={epQuery.error}
                onWiederholen={() => void epQuery.refetch()}
              />
            ) : (
              <>
                {standVeraltet && (
                  <SeitenStandVeraltet
                    deckt={[einsatzKeys.personal(einsatzId)]}
                    onWiederholen={() => void epQuery.refetch()}
                  />
                )}
                <div
                  className="kraefte-no-print"
                  style={{ marginBlockEnd: handy ? zahlenzeileAbstand(token, true) : token.margin }}
                >
                  <Fragezeile
                    form={handy ? 'zeile' : 'voll'}
                    fragen={lage.fragen}
                    aktiv={aktiveFragen}
                    onWahl={waehleFrage}
                  />
                </div>
                <DeeplinkHinweis lage={deeplinkHinweis} sache="Einsatzkraft" />
                {/* `zufluss` bleibt `sammelbanner`: Einheitswechsel, Status und Position sind
                    Bedienziele der Zeile. Wechselt eine Person unter Fokus oder Zeiger die Einheit,
                    hält die Schleuse Platz und Folge, bis beide die Sicht verlassen (D6). */}
                {/* Aufforderungen in der Tabelle einzeilig (`index.css`, Gate 1 „Kräfte-Listen“). */}
                <div className="lfh-aufforderung-einzeilig" style={{ display: 'contents' }}>
                  <Datensicht
                    bezeichnung="Personen im Einsatz"
                    spalten={spalten}
                    daten={eps}
                    zeilenSchluessel="id"
                    ladend={ladend}
                    // Leer steht die Startfläche, nicht ein Leertext (LLH-2640).
                    anfang={anfang}
                    suche={{ platzhalter: 'Name, Qualifikation, Einheit' }}
                    mehrzahl="Kräften"
                    vorfilter={vorfilter}
                    gedaechtnis={gedaechtnis}
                    spaltenAusVoreinstellung={[
                      'einheit',
                      'abschnitt',
                      'position',
                      'ruhe',
                      'traeger',
                      'bemerkung',
                    ]}
                    zeilenFehler={(p) => zeilen.grund(p.id)}
                    wahlen={
                      gruppenWahl.length > 1 ? (
                        <Select<Gruppierungsart>
                          aria-label="Gruppieren"
                          prefix={
                            <span aria-hidden="true" style={{ color: token.colorTextDescription }}>
                              Gruppieren:
                            </span>
                          }
                          value={gruppierungWirksam}
                          onChange={setzeGruppierung}
                          options={gruppenWahl.map((g) => ({
                            value: g,
                            label: GRUPPIERUNG_LABEL[g],
                          }))}
                          popupMatchSelectWidth={false}
                        />
                      ) : undefined
                    }
                    gruppen={
                      zeilenGruppen
                        ? {
                            ...zeilenGruppen,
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
                      statusBedienung: (ep) => (zellenBearbeitbar ? statusBedienungVon(ep) : null),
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
                            reaktivierenMutation.isPending &&
                            reaktivierenMutation.variables === epId,
                        }
                      : undefined
                  }
                  fehler={(epId) => zeilen.grund(epId)}
                />
              </>
            )}
          </>
        )}

        {/* Personal aus dem Stamm disponieren: eine Gruppe in einem Absenden, optional in Einheit
            und Fahrzeug (LLH-1100), im Serienmodus wie die Ad-hoc-Kette. */}
        {darfDisponieren && (
          <PersonalDisponierenModal
            offen={disponierenOffen}
            einsatzId={einsatzId}
            einsatz={einsatz}
            serie
            onSchliessen={() => setDisponierenOffen(false)}
          />
        )}

        {/* Weg der Startfläche (LLH-2640): mit gewählter Vorlage weiter auf „Aus Vorlage“. */}
        {vorlagenWeg.bildbar && (
          <EinheitBildenDialog
            einsatzId={einsatzId}
            einsatz={einsatz}
            offen={bildenOffen}
            onSchliessen={() => setBildenOffen(false)}
          />
        )}

        {/* Ad-hoc-Disposition mit Serienmodus: an der Bereitstellung wird eine Helferkette am
            Stück aufgenommen. Trägerorganisation und Stärke-Position überleben das Speichern,
            weil sie sich über eine Kette am seltensten ändern. Maske und Feldbudget liegen im
            Bauteil, das auch der Stab öffnet. */}
        {darfDisponieren && (
          <AdhocPersonModal
            offen={adhocOffen}
            einsatzId={einsatzId}
            serie
            onSchliessen={() => setAdhocOffen(false)}
          />
        )}
      </EinsatzSeite>
    </div>
  );
}
