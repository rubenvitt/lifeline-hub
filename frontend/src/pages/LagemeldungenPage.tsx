import { IconPapierflieger, IconPlus } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { Alert, App, Breadcrumb, Button, Input, Spin } from 'antd';
import { Select } from '../components/Select';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isNichtGeladen } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import {
  LAGE_GESEHEN_MAX,
  listeLageMeldungen,
  markLageMeldungenGesehen,
  markLageMeldungGesehen,
} from '../api/meldungen';
import { einsatzKeys } from '../api/queryKeys';
import type { LageMeldung, NeueMeldung } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import KoordinatenAnzeige from '../anzeige/KoordinatenAnzeige';
import { inZone, uhrzeit, zeitKurz } from '../anzeige/zeitDarstellung';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { HERVORGEHOBEN } from '../components/Datensicht';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { SeitenHinweise, ZeilenFehler } from '../components/SpeicherHinweis';
import type { Speicherung } from '../components/Erfassung';
import { MODUL_MELDUNGEN_GESPERRT, einsatzRechteGrund } from '../components/nurAnsicht';
import { useZeilenFehler } from '../components/useZeilenFehler';
import EinsatzSeite from '../components/EinsatzSeite';
import {
  Augenbraue,
  FELD_KLASSE,
  Knopfreihe,
  monoStil,
  Stapel,
  Status,
  useRollen,
  Zeitachseneintrag,
  useTrenner,
} from '../components/instrument';
import FilterBereich, { type GesetzteWahl } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { darfBeantragen, darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useModulFreigabenStand, useSprungSperre } from '../einsatz/useSprungSperre';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import { MELDUNG_STATUS } from '../kommunikation';
import PrioBadge from '../kommunikation/PrioBadge';
import BerichtigtMarke from '../meldungen/BerichtigtMarke';
import MaschinenHerkunftMarke from '../meldungen/MaschinenHerkunftMarke';
import MeldungFormular from '../meldungen/MeldungFormular';
import { useStandardRufname } from '../etb/useStandardRufname';
import LageAngabenBearbeiten from '../meldungen/LageAngabenBearbeiten';
import { MELDUNGSART_LABEL } from '../meldungen/meldungKennzahlen';
import { erfasseMeldungOfflineFaehig } from '../offline/schreiben';
import { useOhneVerbindung } from '../offline/verbindung';
import { lagekartePfad, meldungenPfad, parseLageZeitraum } from '../routing/deeplinks';
import { useAdressSuche, useAdressWert } from '../routing/useAdressWert';
import { useAdressAenderung } from '../routing/useLinkAuftrag';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { etbTyp } from '../theme/statusFarben';
import {
  HERKUNFT_ERLAUBT,
  LEERER_FILTER,
  ORT_ERLAUBT,
  filterAktiv,
  filtereLagemeldungen,
  gruppiereNachTag,
  nachtraegeVorLb,
  type Herkunftsfilter,
  type LageFilter,
  type Ortsfilter,
  uebergabeZeit,
} from '../lagemeldungen/zeitachse';
import ZeitraumWahl, { type ZeitraumGrenzen } from '../anzeige/ZeitraumWahl';
import { zeitraumBeschriftung } from '../anzeige/zeitfenster';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { serverJetzt } from '../offline/serveruhr';
import { useLetzteLagebesprechung } from '../lagebesprechung/useLetzteLagebesprechung';
import { KennungsLink } from '../components/kennungsLink';
import { modulName } from '../einsatz/modulRegistry';
import { useFunkrufnamenQuellen } from '../stammdaten/vorschlagsquellen';
import { flaeche } from '../theme/tokens';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';
import BeantragtListe from '../einsatz/spiegel/BeantragtListe';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import { randkante, stattKante } from '../theme/randkante';

const ORT_OPTIONEN: { value: Ortsfilter; label: string }[] = [
  { value: 'alle', label: 'Alle Orte' },
  { value: 'mit', label: 'Mit Koordinaten' },
  { value: 'ohne', label: 'Ohne Koordinaten' },
];

const HERKUNFT_OPTIONEN: { value: Herkunftsfilter; label: string }[] = [
  { value: 'alle', label: 'Alle Herkünfte' },
  { value: 'geraet', label: 'Gerät' },
  { value: 'uebernommen', label: 'Übernommen' },
];

/**
 * Die Lage-Sicht auf den Meldungseingang als Zeitachse (LLH-1031: jede Lagemeldung ist eine
 * Meldung; hier stehen die Art Lagemeldung ab der Anlage und übernommene Meldungen) — wie das ETB: eine chronologische Folge wird gelesen („was
 * ist passiert?"), nicht verglichen.
 *
 * Deshalb keine `Datensicht`: keine Spalte wird verglichen, die Ordnung ist die Zeit, und die Zeile
 * braucht Zeit · Typkante · Text · Herkunft · Ort — das trägt der Baustein `Zeitachseneintrag`,
 * nicht der Kartenplan (Titel + drei Sekundärfelder).
 *
 * - Zeit, Tag, Zeitraum und Ordnung sind die Ereigniszeit der Quellmeldung (`ereigniszeit`),
 *   nicht die Übergabe (LLH-1039); die Übernahme steht als „übernommen …“ im Meta
 *   (`uebergabeZeit`).
 * - Tagesgruppen jüngster Tag zuerst, Tagesgrenze in der Anzeigezone (`lagemeldungen/zeitachse.ts`,
 *   `gruppiereNachTag` über `tagesSchluessel`/`tagesEtikett`). In der Gruppe genügt die Uhrzeit (`uhrzeit`) —
 *   der Tag steht im Kopf; „gesehen“ trägt den Tag nur, wenn er ein anderer ist.
 * - Rückweg zur Quellmeldung über `meldungenPfad`, im Meta der Zeile.
 * - Filterachsen (Zeitraum, Koordinaten, Herkunft, Freitext) als Filterleiste über der Achse,
 *   Prädikate in `filtereLagemeldungen`. Der Zeitraum ist dieselbe Schnellwahl wie im ETB
 *   (`anzeige/ZeitraumWahl.tsx`, LLH-1322): absolute, minutengenaue Grenzen in der Adresse
 *   (`lagemeldungenPfad`), „Seit letzter Lagebesprechung“ mit derselben Freigabe
 *   (`useLetzteLagebesprechung`). Die übrigen Filter bleiben im Zustand der Seite. Unter dieser
 *   Wahl stehen wie im ETB die Nachträge darüber: nach der Besprechung übernommen, davor geschehen
 *   (LLH-1514, `nachtraegeVorLb`); „anzeigen“ zieht die Grenze bis zum frühesten.
 * - „Lagemeldung erfassen“ öffnet über der Achse das Meldungsformular mit der Art Lagemeldung
 *   (`artVorgabe`) und schließt nach dem Erfassen; gesendet wie im Meldungseingang
 *   (`erfasseMeldungOfflineFaehig`). Ohne Schreibrecht im Einsatz oder ohne Modul Meldungen steht
 *   stattdessen „Nur Ansicht · Grund“ im Kopf. Später auf den Baustein „Bearbeiten in der
 *   Ansicht“ umstellen (LLH-1022).
 *
 * Typkante ist die des ETB-Typs „Lage" (`etbTyp.lage`): jede Zeile ist ein Lageeintrag, eine zweite
 * Farbe wäre erfunden. Das Typwort ist „Lage“, bei einer übernommenen Meldung anderer Art deren Wort.
 *
 * Neu und gesehen (LLH-1206, Spec `lagemeldung-kenntnisnahme`): eine neue Zeile trägt die Marke
 * „Neu“, mit Schreibrecht den Knopf „Als gesehen markieren“; der Kopf markiert die angezeigten
 * neuen (nach Filter, über ihre Kennungen). Der Stand gilt für alle; dieselbe Zahl zeigt der Modulzähler. Eine Ablehnung
 * steht an der Zeile bzw. im Seitenhinweis, nie im Toast (`frontend/AGENTS.md`, „Rückwege und
 * Fehler“).
 *
 * Lage-Text und Verortung (LLH-1066): „Bearbeiten“ an der Zeile öffnet sie an Ort und Stelle
 * (`LageAngabenBearbeiten`), mit denselben Rechten wie das Erfassen. Später auf den Baustein
 * „Bearbeiten in der Ansicht“ umstellen.
 */
const GESEHEN_FEHLER = 'Konnte nicht als gesehen markiert werden';

export default function LagemeldungenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { konventionen } = useAnzeigeKonventionen();
  const { token, rollen } = useRollen();
  const trenner = useTrenner();
  const queryClient = useQueryClient();
  const ohneVerbindung = useOhneVerbindung();
  const isHandy = useHandyRahmen() !== null;
  const [searchParams] = useSearchParams();
  // Über den Query-String, nicht das Objekt: react-router gibt bei jeder Navigation ein neues.
  const adresse = searchParams.toString();
  const zeitraum = useMemo(() => parseLageZeitraum(new URLSearchParams(adresse)), [adresse]);
  // Ort, Herkunft und Suche stehen neben dem Zeitraum in der Adresse (LLH-1826): sie überleben Weg
  // und Zurück. Alle Schreiber bauen im selben Zug aufeinander auf (`useAdressAenderung`).
  const [ort, setzeOrt] = useAdressWert('ort', ORT_ERLAUBT, LEERER_FILTER.ort);
  const [herkunft, setzeHerkunft] = useAdressWert(
    'herkunft',
    HERKUNFT_ERLAUBT,
    LEERER_FILTER.herkunft,
  );
  const [suche, setzeSuche] = useAdressSuche();
  const aendereAdresse = useAdressAenderung();
  const filter = useMemo<LageFilter>(
    () => ({ ort, herkunft, suche, von: zeitraum.von, bis: zeitraum.bis }),
    [ort, herkunft, suche, zeitraum],
  );
  const { stand: letzteLbStand, von: letzteLb } = useLetzteLagebesprechung(einsatzId);
  // `replace` wie im ETB: eine Wahl ist ein Filterstand, kein Verlaufsschritt.
  // Die übrigen Filter bleiben stehen; Kodierung wie `lagemeldungenPfad`.
  const zeitraumWaehlen = (g: ZeitraumGrenzen) =>
    aendereAdresse((p) => {
      for (const grenze of ['von', 'bis'] as const) {
        const wert = g[grenze];
        if (wert) p.set(grenze, wert);
        else p.delete(grenze);
      }
    });
  const filterZuruecksetzen = () => {
    setzeOrt(LEERER_FILTER.ort);
    setzeHerkunft(LEERER_FILTER.herkunft);
    setzeSuche(LEERER_FILTER.suche);
    zeitraumWaehlen({ von: undefined, bis: undefined });
  };
  // Offen ist der Dialog nur für den Einsatz, in dem er geöffnet wurde (Review LLH-1921): ein
  // Wechsel des Einsatzes rendert sonst einmal mit offenem Dialog, bevor ein Effekt ihn schließt.
  const [formOffenFuer, setFormOffenFuer] = useState<number | null>(null);
  const formOffen = formOffenFuer === einsatzId;
  // Schließt nur den Dialog dieses Einsatzes: eine spät ankommende Antwort aus dem vorigen
  // Einsatz (ausgehängtes Formular) schließt den Dialog des neuen nicht am Abbruch vorbei.
  const schliesseDialog = () => setFormOffenFuer((f) => (f === einsatzId ? null : f));
  // Die Zeile, deren Lage-Angaben gerade bearbeitet werden (Kennung der Meldung).
  const [bearbeitetId, setBearbeitetId] = useState<number | null>(null);
  // Die Meldung, auf die ein Sprung zeigt (`?meldung=`, LLH-2429), und ihr einmaliges Rollziel.
  const [hervorgehobenMeldungId, setHervorgehobenMeldungId] = useState<number | null>(null);
  const [scrollZiel, setScrollZiel] = useState<number | null>(null);
  const { benutzer } = useAuth();
  // Auf diesem Gerät vorgemerkte Lagemeldungen (LLH-1758): über der Zeitachse, nicht in ihr.
  const nichtGesendet = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'meldung').filter(
    (v) => v.antrag == null && v.aktion.daten.meldungsart === 'lagemeldung',
  );
  const { message } = App.useApp();
  const meldungenGesperrt = useSprungSperre(einsatzId)('meldungen');

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Schnellaktion „Lagemeldung erfassen“ (Sprungpalette; Spec `meldungseingang`, „Das
  // Meldungsformular öffnet sich über die Adresse“): ?neu=1 öffnet das Formular. Entschieden wird
  // erst mit geladenem Einsatz UND bekannten Freigaben (das Recht verlangt das Modul Meldungen),
  // geräumt wird immer, einmal je Verlaufseintrag (`useLinkAuftrag`, LLH-1558).
  const neuAuftrag = useLinkAuftrag();
  const freigabenStand = useModulFreigabenStand(einsatzId);
  const freigabenBekannt = freigabenStand.freigaben !== undefined || freigabenStand.gescheitert;
  const darfErfassenRoh =
    einsatzQuery.data != null &&
    darfBeantragen(einsatzQuery.data, 'meldungen') &&
    !meldungenGesperrt;
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading || !freigabenBekannt) return;
    if (darfErfassenRoh) setFormOffenFuer(einsatzId);
    neuAuftrag.raeume('neu');
  }, [
    searchParams,
    neuAuftrag,
    einsatzQuery.isLoading,
    freigabenBekannt,
    darfErfassenRoh,
    einsatzId,
  ]);
  const lageQuery = useQuery({
    queryKey: einsatzKeys.lagemeldungen(einsatzId),
    queryFn: () => listeLageMeldungen(einsatzId),
  });

  // Absender-Auswahl und Empfängerfunktion des Formulars: erst geladen, wenn es offen ist.
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: formOffen,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: formOffen,
  });
  const funktionsVorschlaege = useFunktionsVorschlaege(formOffen ? einsatzId : undefined);
  // Absender/Empfänger aus Einsatz und Stammdaten (LLH-1144); abgerufen nur bei offenem Formular.
  // Die eigene Stelle aus dem ETB belegt die Meldung nach Art vor (LLH-1759).
  const eigeneStelle = useStandardRufname().standard;
  const vorschlagsquellen = useFunkrufnamenQuellen({
    einsatzId,
    funktionen: funktionsVorschlaege,
    uebernahme: true,
    aktiv: formOffen,
  });

  const neuAbgleichen = () => {
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.lagemeldungen(einsatzId) });
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(einsatzId) });
  };
  const zeilenFehler = useZeilenFehler<number>();
  const gesehenMutation = useMutation({
    mutationFn: (lageId: number) => markLageMeldungGesehen(einsatzId, lageId),
    onMutate: (lageId) => zeilenFehler.beginne(lageId),
    onSuccess: neuAbgleichen,
    onError: (fehler, lageId) => zeilenFehler.melde(lageId, fehler, GESEHEN_FEHLER),
  });
  const alleGesehenMutation = useMutation({
    mutationFn: (meldungIds: number[]) => markLageMeldungenGesehen(einsatzId, meldungIds),
    onSuccess: neuAbgleichen,
  });
  // Wie im Meldungseingang (LFH-705): ohne Netz merkt die Funktion selbst vor, TanStacks Vorgabe
  // hielte die Mutation an. Den Grund einer Ablehnung zeigt das Formular (`speicherung`).
  const erfassenMutation = useMutation({
    networkMode: 'always',
    mutationFn: ({ einsatzId: eid, daten }: { einsatzId: number; daten: NeueMeldung }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfasseMeldungOfflineFaehig(benutzer.id, eid, daten);
    },
    onSuccess: (ergebnis, { einsatzId: eid, daten }) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, `Lagemeldung von ${daten.absender}`),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      // Am Spiegel (LLH-1492): ein Antrag an die führende Instanz, noch ohne Nummer.
      if (ergebnis.zustand === 'beantragt') {
        message.info(`Beantragt: Lagemeldung von ${daten.absender}`);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.lagemeldungen(eid) });
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.meldungen(eid) });
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(eid) });
      message.success(`Lagemeldung #${ergebnis.daten.lfd_nr} erfasst`);
    },
  });
  // Nur das Erfassen DIESES Einsatzes gehört in den Dialog.
  const diesesErfassen = erfassenMutation.variables?.einsatzId === einsatzId;
  const erfassenSpeicherung: Speicherung = {
    error: diesesErfassen ? erfassenMutation.error : null,
    isPending: diesesErfassen && erfassenMutation.isPending,
    reset: erfassenMutation.reset,
  };
  // Ein anderer Einsatz räumt die Gründe des vorigen.
  const { leere } = zeilenFehler;
  const { reset: alleGesehenReset } = alleGesehenMutation;
  useEffect(() => {
    leere();
    alleGesehenReset();
    // Zurück im vorigen Einsatz steht der Dialog nicht wieder offen. Einen eben über `?neu=1`
    // geöffneten Dialog DIESES Einsatzes lässt der Reset beim Einhängen stehen.
    setFormOffenFuer((f) => (f === einsatzId ? f : null));
    setBearbeitetId(null);
    setHervorgehobenMeldungId(null);
  }, [einsatzId, leere, alleGesehenReset]);

  const eintraege = useMemo(() => lageQuery.data ?? [], [lageQuery.data]);
  const angezeigt = useMemo(() => filtereLagemeldungen(eintraege, filter), [eintraege, filter]);
  const gruppen = useMemo(
    () => gruppiereNachTag(angezeigt, konventionen),
    [angezeigt, konventionen],
  );
  /*
   * Nachträge vor der Lagebesprechung (LLH-1514, wie im ETB): nur unter der Wahl „Seit letzter
   * Lagebesprechung“ — `von` ist ihre Grenze, kein `bis`. Die Menge liegt ganz im Client, gezählt
   * wird aus ihr (`nachtraegeVorLb`).
   */
  const seitLb =
    letzteLb != null &&
    filter.von != null &&
    filter.bis == null &&
    alsZeitpunkt(filter.von)?.isSame(alsZeitpunkt(letzteLb)) === true;
  const lbEnde = letzteLbStand?.abgehalten_at;
  const nachtraege = useMemo(
    () =>
      seitLb ? nachtraegeVorLb(eintraege, filter, { von: letzteLb, abgehaltenAt: lbEnde }) : [],
    [seitLb, eintraege, filter, letzteLb, lbEnde],
  );

  /*
   * Sprung aus dem Eingang „In die Lage übernommen“ (LLH-2429, ADR-0157): `?meldung=<id>` hebt die
   * Zeile der Meldung hervor und rollt sie einmal ins Bild. Verbirgt der Filter die Zeile, fällt
   * er; seine Räumung und die des Auftrags bauen im selben Zug aufeinander auf
   * (`useAdressAenderung`). Eine unbekannte Kennung steht als Hinweis über der Achse (LLH-1827).
   */
  const meldungHinweis = useQueryParamSelektion(
    'meldung',
    deeplinkStand([lageQuery, einsatzQuery]),
    (meldungId) => {
      const ziel = eintraege.find((l) => l.meldung_id === meldungId);
      if (!ziel) return false;
      if (filtereLagemeldungen([ziel], filter).length === 0) filterZuruecksetzen();
      setHervorgehobenMeldungId(meldungId);
      setScrollZiel(meldungId);
    },
  );
  useEffect(() => {
    if (scrollZiel == null) return;
    const ziel = document.querySelector(`[data-meldung-id="${scrollZiel}"]`);
    if (!ziel) return;
    ziel.scrollIntoView?.({ block: 'center' });
    setScrollZiel(null);
  }, [scrollZiel, angezeigt, einsatzQuery.data]);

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
  const gefiltert = angezeigt.length;
  // „Gesehen“ schreibt in den Lagemeldungen (`EinsatzSchreibzugriff<Lagemeldungen>`).
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'lagemeldungen');
  // Erfassen und Bearbeiten schreiben eine Meldung: Schreibrecht in den Meldungen (LLH-2282; eine
  // Lagemeldung braucht mehr als Erfassen) UND das freigegebene Modul. Am Spiegel wird das
  // Erfassen zum Antrag (LLH-1492, D13); das Bearbeiten der Lageangaben bleibt gesperrt.
  const meldungenSchreiben = darfImEinsatzSchreiben(einsatz, 'meldungen');
  const darfErfassen = darfBeantragen(einsatz, 'meldungen') && !meldungenGesperrt;
  const darfBearbeiten = meldungenSchreiben && !meldungenGesperrt;
  const rechteGrund = !meldungenSchreiben
    ? einsatzRechteGrund(einsatz, 'meldungen')
    : meldungenGesperrt
      ? MODUL_MELDUNGEN_GESPERRT
      : undefined;
  // Die angezeigten neuen: was inzwischen eingeht oder weggefiltert ist, bleibt neu.
  const angezeigteNeue = angezeigt.filter((l) => l.is_neu).map((l) => l.id);
  const zahlWort = (n: number) => (n === 1 ? 'Lagemeldung' : 'Lagemeldungen');

  const zeilenHinweis = (l: LageMeldung) => {
    if (darfBearbeiten && bearbeitetId === l.meldung_id) {
      return (
        <LageAngabenBearbeiten
          einsatzId={einsatzId}
          lage={l}
          onFertig={() => setBearbeitetId(null)}
        />
      );
    }
    // Der Ortstext steht vor der Koordinate (LLH-2307); mit Koordinate springt „Auf Karte“ an die
    // Stelle, mit Suchnadel wie im Meldungseingang.
    const punkt = l.lat != null && l.lon != null ? { lat: l.lat, lon: l.lon } : null;
    const ort =
      punkt || l.ort ? (
        <Stapel richtung="zeile" umbruch ausrichten="mitte" abstand="sm">
          {l.ort ? (
            <span>{l.ort}</span>
          ) : (
            punkt && (
              <KoordinatenAnzeige
                lat={punkt.lat}
                lon={punkt.lon}
                einsatzId={l.einsatz_id}
                exclude={`lagemeldung:${l.id}`}
              />
            )
          )}
          {punkt && (
            <KennungsLink to={lagekartePfad(l.einsatz_id, { zentrum: punkt })}>
              Auf Karte
            </KennungsLink>
          )}
        </Stapel>
      ) : null;
    const grund = zeilenFehler.grund(l.id);
    if (!grund) return ort ?? undefined;
    return (
      <Stapel abstand="xxs">
        {ort}
        <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
      </Stapel>
    );
  };

  const zeile = (l: LageMeldung) => (
    <Zeitachseneintrag
      key={l.id}
      als="li"
      // Marken der hervorgehobenen Zeile wie im ETB (`etb/EtbZeitachse.tsx`): der Baustein setzt
      // seinen Grund inline, deshalb trägt die Hervorhebung die Rollenfläche selbst.
      data-lfh="datensicht-karte"
      data-meldung-id={l.meldung_id}
      className={l.meldung_id === hervorgehobenMeldungId ? HERVORGEHOBEN : undefined}
      style={
        l.meldung_id === hervorgehobenMeldungId ? { background: rollen.bedienFlaeche } : undefined
      }
      zeit={uhrzeit(l.ereigniszeit, konventionen)}
      typ="lage"
      typwort={
        l.meldungsart === 'lagemeldung'
          ? etbTyp.lage.label
          : (MELDUNGSART_LABEL[l.meldungsart] ?? etbTyp.lage.label)
      }
      meta={
        // Deeplink zur Meldung — der Weg zum Vorgang; ihr Stand steht dabei, solange er nicht
        // „neu“ ist (die Marke „Neu“ ist die Kenntnisnahme der Lage, nicht der Meldungsstatus).
        <>
          {l.is_neu && (
            <Status
              groesse="klein"
              ton="bedien"
              wort="Neu"
              style={{ marginInlineEnd: token.marginSM }}
            />
          )}
          {l.prioritaet !== 'normal' && (
            <span style={{ marginInlineEnd: token.marginSM }}>
              <PrioBadge prio={l.prioritaet} />
            </span>
          )}
          {l.richtung === 'extern' && (
            <Status
              groesse="klein"
              ton="neutral"
              wort="Extern"
              style={{ marginInlineEnd: token.marginSM }}
            />
          )}
          {l.maschinen_herkunft && (
            <span style={{ marginInlineEnd: token.marginSM }}>
              <MaschinenHerkunftMarke herkunft={l.maschinen_herkunft} />
            </span>
          )}
          {/* Der Text bleibt Lage-Text oder Wortlaut, die Berichtigung steht im ETB (LLH-1382, D1). */}
          <BerichtigtMarke
            einsatzId={l.einsatz_id}
            berichtigungId={l.etb_berichtigung_id}
            berichtigungLfdNr={l.etb_berichtigung_lfd_nr}
            style={{ marginInlineEnd: token.marginSM }}
          />
          <KennungsLink to={meldungenPfad(l.einsatz_id, { meldung: l.meldung_id })}>
            {`Meldung #${l.meldung_lfd_nr}`}
            {l.meldung_status !== 'neu' &&
              `${trenner}${MELDUNG_STATUS[l.meldung_status]?.label ?? l.meldung_status}`}
          </KennungsLink>
          {`${trenner}übernommen ${uebergabeZeit(l.ereigniszeit, l.erstellt_at, konventionen)}`}
          {!l.is_neu && l.gesehen_at && (
            <>
              {`${trenner}gesehen ${zeitKurz(l.gesehen_at, konventionen, inZone(l.ereigniszeit, konventionen))}`}
              {l.gesehen_von_name && `${trenner}${l.gesehen_von_name}`}
            </>
          )}
        </>
      }
      aktionen={
        (l.is_neu && darfSchreiben) || (darfBearbeiten && bearbeitetId !== l.meldung_id) ? (
          <Knopfreihe>
            {l.is_neu && darfSchreiben && (
              <Button
                disabled={ohneVerbindung}
                loading={gesehenMutation.isPending && gesehenMutation.variables === l.id}
                onClick={() => gesehenMutation.mutate(l.id)}
              >
                Als gesehen markieren
              </Button>
            )}
            {darfBearbeiten && bearbeitetId !== l.meldung_id && (
              <Button
                disabled={ohneVerbindung}
                aria-label={`Lage-Angaben zu Meldung #${l.meldung_lfd_nr} bearbeiten`}
                onClick={() => setBearbeitetId(l.meldung_id)}
              >
                Bearbeiten
              </Button>
            )}
          </Knopfreihe>
        ) : undefined
      }
      hinweis={zeilenHinweis(l)}
      verfasser={l.is_von_geraet ? `${l.meldung_absender}${trenner}Gerät` : l.meldung_absender}
    >
      {l.text}
    </Zeitachseneintrag>
  );

  let inhalt;
  if (lageQuery.isLoading) {
    inhalt = <SeitenSkeleton />;
  } else if (isNichtGeladen(lageQuery)) {
    // Fehler ist nicht leer: kein Leerzustand hinter der Fehlermeldung. Ohne Netz angehalten und
    // ohne Stand ist ebenso nicht geladen (LLH-2376).
    inhalt = (
      <Alert
        type="error"
        showIcon
        title="Lagemeldungen konnten nicht geladen werden"
        action={<Button onClick={() => void lageQuery.refetch()}>Erneut laden</Button>}
      />
    );
  } else if (eintraege.length === 0) {
    // Eine Lagemeldung entsteht hier: die Kachel öffnet das Erfassen, kein Satz erklärt den Weg
    // (LFH-965, Spec `modul-benennung`). Startfläche (LLH-2640): ohne Schreibrecht in den
    // Meldungen gesperrt mit Grund; ohne deren Freigabe fehlt der Weg, dann nur der Titel.
    inhalt = meldungenGesperrt ? (
      <SeitenLeer titel="Noch keine Lagemeldungen" />
    ) : (
      <SeitenAnfang
        titel="Noch keine Lagemeldungen"
        gesperrt={darfErfassen ? null : einsatzRechteGrund(einsatz, 'meldungen')}
        einstiege={[
          {
            label: 'Erste Lagemeldung erfassen',
            icon: IconPapierflieger,
            onClick: () => setFormOffenFuer(einsatzId),
          },
        ]}
      />
    );
  } else if (gefiltert === 0) {
    inhalt = (
      <SeitenLeer
        titel="Keine Lagemeldung passt zum Filter"
        aktion={{ label: 'Filter zurücksetzen', onClick: filterZuruecksetzen }}
      />
    );
  } else {
    inhalt = gruppen.map((g) => (
      <div key={g.schluessel} role="group" aria-label={g.etikett}>
        <div
          style={{
            paddingBlock: token.paddingXS,
            paddingInline: token.padding,
            borderBlockEnd: `1px solid ${rollen.linie}`,
            background: rollen.grund,
          }}
        >
          <Augenbraue>{g.etikett}</Augenbraue>
        </div>
        <ol style={{ margin: 0, padding: 0 }}>{g.zeilen.map(zeile)}</ol>
      </div>
    ));
  }

  const gesetzt: GesetzteWahl[] = [];
  if (filter.von != null || filter.bis != null) {
    const zeit = zeitraumBeschriftung(filter, {
      jetzt: serverJetzt(),
      zone: konventionen.zeitzone,
      letzteLb,
      darstellung: konventionen.zeitdarstellung,
    });
    gesetzt.push({
      text: `Zeitraum: ${zeit}`,
      onAufheben: () => zeitraumWaehlen({ von: undefined, bis: undefined }),
    });
  }
  if (filter.ort !== LEERER_FILTER.ort)
    gesetzt.push({
      text: `Ort: ${ORT_OPTIONEN.find((o) => o.value === filter.ort)?.label}`,
      onAufheben: () => setzeOrt(LEERER_FILTER.ort),
    });
  if (filter.herkunft !== LEERER_FILTER.herkunft)
    gesetzt.push({
      text: `Herkunft: ${HERKUNFT_OPTIONEN.find((o) => o.value === filter.herkunft)?.label}`,
      onAufheben: () => setzeHerkunft(LEERER_FILTER.herkunft),
    });

  const alleGesehen = angezeigteNeue.length > 0 && darfSchreiben && (
    <Button
      disabled={ohneVerbindung}
      loading={alleGesehenMutation.isPending}
      // Höchstens so viele je Aufruf, wie der Server annimmt; der Rest bleibt neu.
      onClick={() => alleGesehenMutation.mutate(angezeigteNeue.slice(0, LAGE_GESEHEN_MAX))}
    >
      Alle als gesehen markieren
    </Button>
  );

  return (
    <EinsatzSeite
      titel={modulName('lagemeldungen')}
      // Leer keine Null: die Startfläche sagt, dass keine erfasst ist (LLH-2640).
      meta={
        lageQuery.isSuccess && eintraege.length > 0
          ? filterAktiv(filter)
            ? `${gefiltert} von ${eintraege.length} ${zahlWort(eintraege.length)}`
            : `${eintraege.length} ${zahlWort(eintraege.length)}`
          : undefined
      }
      dataUpdatedAt={lageQuery.dataUpdatedAt}
      hinweis={
        <SeitenHinweise
          fehler={alleGesehenMutation.error}
          fehlerFallback={GESEHEN_FEHLER}
          rechteFehlt={rechteGrund != null}
          rechteText={rechteGrund}
        />
      }
      aktionen={isHandy && alleGesehen}
      haupt={
        darfErfassen && (
          <Button type="primary" icon={<IconPlus />} onClick={() => setFormOffenFuer(einsatzId)}>
            Lagemeldung erfassen
          </Button>
        )
      }
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('lagemeldungen') },
          ]}
        />
      }
    >
      {/* Erfassen im Dialog, nicht im Paneel über der Zeitachse (LLH-1921, Spec `bedien-muster`,
          „Einen Datensatz anlegen“): eine einzelne Meldung, keine Serie neben der Liste. */}
      {darfErfassen && (
        <MeldungFormular
          // Das Formular bleibt bei geschlossenem Dialog eingehängt; ein anderer Einsatz beginnt
          // mit einem leeren.
          key={einsatzId}
          dialog={{
            offen: formOffen,
            titel: 'Lagemeldung erfassen',
            onAbbrechen: schliesseDialog,
          }}
          artVorgabe="lagemeldung"
          serie={false}
          onFertig={schliesseDialog}
          einsatzId={einsatzId}
          senden={erfassenSpeicherung.isPending}
          // mutateAsync: die Erfassungshülle leert nur, wenn die Meldung angekommen ist.
          onAnlegen={(daten) => erfassenMutation.mutateAsync({ einsatzId, daten })}
          speicherung={erfassenSpeicherung}
          einheiten={einheitenQuery.data}
          abschnitte={abschnitteQuery.data}
          funktionsVorschlaege={funktionsVorschlaege}
          vorschlagsquellen={vorschlagsquellen}
          eigeneStelle={eigeneStelle}
        />
      )}
      <DeeplinkHinweis lage={meldungHinweis} sache="Lagemeldung" />
      {!isHandy && alleGesehen && (
        <div
          style={{ display: 'flex', justifyContent: 'flex-end', marginBlockEnd: token.marginSM }}
        >
          {alleGesehen}
        </div>
      )}
      {eintraege.length > 0 && (
        <FilterBereich
          rolle="search"
          name="Lagemeldungen filtern"
          data-lfh="lagemeldungen-filter"
          gesetzt={gesetzt}
          onSucheLeeren={filter.suche.trim() === '' ? undefined : () => setzeSuche('')}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: token.marginSM,
            marginBlockEnd: token.margin,
          }}
          suche={
            <div
              className={FELD_KLASSE}
              style={{ flex: '1 1 220px', maxWidth: 'var(--lfh-feld-mittel)' }}
            >
              <Input.Search
                allowClear
                aria-label="Suche in Lagemeldungen"
                placeholder="Meldungstext, Absender oder Nr."
                value={filter.suche}
                onChange={(e) => setzeSuche(e.target.value)}
              />
            </div>
          }
        >
          <ZeitraumWahl
            von={filter.von}
            bis={filter.bis}
            letzteLb={letzteLb}
            onWahl={zeitraumWaehlen}
            kennung="lagemeldungen-zeitraum"
          />
          {/* Keine Segmentleiste: „Ort“ und „Herkunft“ schalten keine Sicht, sie schränken die
              Achse ein und stehen als Filter neben Suche und Zeitraum (Spec `bedien-umschalten`,
              LLH-1942). */}
          <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
            <Select
              aria-label="Ort"
              options={ORT_OPTIONEN}
              value={filter.ort}
              onChange={(wert: Ortsfilter) => setzeOrt(wert)}
            />
          </div>
          <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
            <Select
              aria-label="Herkunft"
              options={HERKUNFT_OPTIONEN}
              value={filter.herkunft}
              onChange={(wert: Herkunftsfilter) => setzeHerkunft(wert)}
            />
          </div>
        </FilterBereich>
      )}
      {nachtraege.length > 0 && letzteLb && (
        // Gestaltet wie die Zeile im Filterband des ETB: Achtung, denn die Achse zeigt nicht alles,
        // was seit der Besprechung neu ist.
        <div
          role="status"
          data-lfh="lagemeldungen-nachtraege"
          {...stattKante('achtung')}
          style={{
            background: rollen.achtungFlaeche,
            color: rollen.achtungText,
            borderInlineStart: randkante(rollen.achtung, 2),
            paddingBlock: token.paddingXXS,
            paddingInline: token.paddingSM,
            marginBlockEnd: token.margin,
          }}
        >
          +<span style={monoStil('monoKlein')}>{nachtraege.length}</span>{' '}
          {nachtraege.length === 1 ? 'Nachtrag' : 'Nachträge'} vor{' '}
          <span style={monoStil('monoKlein')}>
            {zeitKurz(letzteLb, konventionen, serverJetzt())}
          </span>{' '}
          übernommen ·{' '}
          <Button
            type="link"
            style={{ paddingInline: 0 }}
            onClick={() =>
              zeitraumWaehlen({
                // Auf die volle Minute wie jede Grenze der Schnellwahl: „seit 0810“ zeigt dann
                // auch, was um 08:10:20 geschah, wenn der früheste Nachtrag um 08:10:35 lag.
                von: alsBackendZeit(
                  alsZeitpunkt(
                    nachtraege.reduce(
                      (frueh, l) => (l.ereigniszeit < frueh ? l.ereigniszeit : frueh),
                      nachtraege[0].ereigniszeit,
                    ),
                  )!.startOf('minute'),
                ),
                bis: undefined,
              })
            }
          >
            anzeigen
          </Button>
        </div>
      )}
      <BeantragtListe
        titel="Nicht gesendet"
        eintraege={nichtGesendet.map((v) => ({
          schluessel: `vorgemerkt-${v.id}`,
          text: `${v.aktion.daten.absender} · ${v.aktion.daten.inhalt}`,
          zeit: v.erstellt_at,
        }))}
      />
      <div
        role="region"
        aria-label="Lagemeldungen"
        data-lfh="lagemeldungen-zeitachse"
        style={{ border: `1px solid ${rollen.linie}`, background: rollen.paneel }}
      >
        {inhalt}
      </div>
    </EinsatzSeite>
  );
}
