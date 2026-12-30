import { App, Breadcrumb, Button, Drawer, Popconfirm, Space } from 'antd';
import EinsatzSeite from '../components/EinsatzSeite';
import { Paneel, Stapel, Textstufe } from '../components/instrument';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useEffect, useId, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ladeEinsatz } from '../api/einsaetze';
import {
  darfErfassungBeantragen,
  darfImEinsatzSchreiben,
  darfZielmodulSchreiben,
  hatRecht,
  nurErfassen,
} from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { useMaterialStatusWechsel } from '../kraefte/useMaterialStatusWechsel';
import RueckmeldungDialog from '../kraefte/meldebild/RueckmeldungDialog';
import EinheitHinweise, { istRueckmeldungHinweis } from '../kraefte/arbeitsplatz/EinheitHinweise';
import type { DesinfektionErfassen, RueckmeldungErfassen } from '../kraefte/arbeitsplatz/Ausweg';
import {
  MittelMarkeAnbieter,
  parseMittelMarke,
  reiterDesMittels,
} from '../kraefte/arbeitsplatz/mittelMarke';
import {
  useModulFreigaben,
  useModulFreigabenStand,
  useSprungSperre,
} from '../einsatz/useSprungSperre';
import AuftraegeDesEmpfaengers from '../auftraege/AuftraegeDesEmpfaengers';
import KraftZeitachse from '../kraefte/KraftZeitachse';
import { useEinheitStatusQuittung } from '../kraefte/useStatusQuittung';
import { listeFahrzeugStatus } from '../api/fahrzeugStatus';
import { listeEinheitTypen } from '../api/einheitTypen';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEinsatzMaterial } from '../api/einsatzMaterial';
import {
  listAufgeloesteEinheiten,
  listeEinheiten,
  loeseEinheitAuf,
  loeseEinheitSprechgruppe,
  ordneEinheitSprechgruppeZu,
  patchEinheitZeichen,
  patcheEinheit,
  setzeEinheitStatus,
  storniereEinheit,
  storniereUebernahme,
  type EinheitPatch,
  type EinheitZeichenPatch,
} from '../api/einheiten';
import { ladeOrganisation } from '../api/organisation';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { Einheit, EinsatzAnzeige } from '../api/types';
import type { RasterZeile } from '../kraefte/meldebildRaster';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { GewanderteGruende } from '../components/GewanderteGruende';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import {
  einsatzEinstellungenPfad,
  kraefteuebersichtPfad,
  materialPfad,
  nachforderungenPfad,
  parseEinheitFeld,
  parseRouteId,
  type EinheitFeld,
} from '../routing/deeplinks';
import { useFeldmarke } from '../routing/useFeldmarke';
import {
  freigabeVon,
  istKeyFreigegeben,
  KEINE_BERECHTIGUNG,
  modulName,
} from '../einsatz/modulRegistry';
import {
  SeitenFehler,
  SeitenNichtGefunden,
  SeitenStandVeraltet,
} from '../components/SeitenZustand';
import {
  schreibeSprechgruppen,
  type SprechgruppenAenderung,
  type SprechgruppenSchritt,
} from '../components/SprechgruppenAngabe';
import {
  buildBesatzungMittel,
  buildEinheitRechte,
  mitGehaltenenFahrzeugen,
  visibleBesatzungRows,
} from './einheit/einheitAnsichtKern';
import EinheitKopf, { StatusZeile, type EinheitPatchHandler } from './einheit/EinheitKopf';
import { useFeldKonflikt } from '../components/useFeldKonflikt';
import { ausschnitt, ausschnittLeer, ausschnittText, vermerkFuer } from '../components/feldVermerk';
import {
  alsEingabe as alsVerbindungsEingabe,
  bereinigeVerbindungen,
} from '../components/verbindungen';
import { qualiSollEingabe, qualiSollText } from '../kraefte/qualiSoll';
import { staerkeText } from '../anzeige/staerke';
import { vollstaendig } from '../kraefte/QualiSollFeld';
import EinheitFunk from './einheit/EinheitFunk';
import EinheitZeichenPaneel, {
  labelOf,
  type EinheitZeichenHandler,
} from './einheit/EinheitZeichenPaneel';
import { FACHAUFGABE_OPTIONS, ORGANISATION_OPTIONS } from './lagekarte/taktischesZeichen';
import EinheitAufgeloestAnsicht from './einheit/EinheitAufgeloestAnsicht';
import EinheitAufloesen from './einheit/EinheitAufloesen';
import EinheitUebernahme from './einheit/EinheitUebernahme';
import EinheitUebernahmeStorno from './einheit/EinheitUebernahmeStorno';
import EinheitMaterial from './einheit/EinheitMaterial';
import FahrzeugeBesatzung from './einheit/FahrzeugeBesatzung';
import { useBesatzungErrors } from './einheit/useBesatzungErrors';
import ZuordnenAuswahl from './einheit/ZuordnenAuswahl';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import Segmentleiste from '../components/instrument/Segmentleiste';
import { useAdressWert } from '../routing/useAdressWert';
import { isNichtGeladen, zustandNachFreigabe } from '../api/abrufZustand';
import { listeAbloesungen } from '../api/abloesungen';
import { abloesungZiel, type AbloesungPlanen } from '../kraefte/meldebild/abloesungAusweg';
import { lagewort } from '../kraefte/meldebild/lagewort';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';
import PersonalDisponierenModal from '../kraefte/PersonalDisponierenModal';
import ArbeitsplatzGliederung from '../kraefte/arbeitsplatz/ArbeitsplatzGliederung';
import EinheitFelder from '../kraefte/arbeitsplatz/EinheitFelder';
import PersonenPool, { PERSON_ZIEHEN_TYP } from '../kraefte/arbeitsplatz/PersonenPool';
import QualiZeile, { QualiDeckung } from '../kraefte/arbeitsplatz/QualiZeile';
import { useArbeitsplatzLage } from '../kraefte/arbeitsplatz/useArbeitsplatzLage';
import { useArbeitsplatzPersonen } from '../kraefte/arbeitsplatz/useArbeitsplatzPersonen';
import '../kraefte/arbeitsplatz/arbeitsplatz.css';
import { useTabletForm } from '../kraefte/useTabletForm';
import EinheitEntlassen, { type TafelRueckkehr } from '../kraefte/tafel/EinheitEntlassen';

/**
 * Vollseiten-Ansicht einer Einheit (LFH-339, seit LLH-1036 Spec `einheit-ansicht`): eigene Route,
 * deeplink-würdig. Jede Angabe wird an ihrem Wert geändert und schickt genau ihr Feld
 * (`frontend/AGENTS.md`, „Inline-Bearbeitung und Status“); es gibt kein Formular und keine
 * Speichern-Leiste mehr, also auch keinen Vollersatz, der fremde Änderungen überschriebe.
 *
 * Die Seite lädt die Einheit und reicht sie an {@link EinheitAnsicht} mit `key={einheitId}`: der
 * Wechsel zu einer anderen Einheit baut den Inhalt neu, und kein Grund einer abgelehnten Zeile
 * und keine offene Eingabe gehört dann noch zur vorigen.
 *
 * Steht die Einheit nicht unter den aktiven, fragt die Seite die aufgelösten und zeigt eine
 * gefundene nur lesend (LLH-1266, `EinheitAufgeloestAnsicht`). Wird die geöffnete Einheit
 * anderswo aufgelöst, verliert die aktive Liste sie, und die Seite fällt von selbst dorthin.
 */
/**
 * Die Einheit in der Wire-Form des PATCH (LLH-1831): Vergleichswert des Feld-CAS nach einem 409.
 * Soll-Stärke und Qualifikationssoll wirksam (eigener oder vom Typ), wie die Zeilen sie zeigen und
 * der Server sie prüft; Verbindungen ohne Kennung.
 */
function einheitWire(e: Einheit): Record<string, unknown> {
  return {
    name: e.name,
    typ_id: e.typ_id ?? null,
    abschnitt_id: e.abschnitt_id ?? null,
    ueber_einheit_id: e.ueber_einheit_id ?? null,
    fuehrer_id: e.fuehrer_id ?? null,
    soll_fuehrer: e.soll?.fuehrer ?? null,
    soll_unterfuehrer: e.soll?.unterfuehrer ?? null,
    soll_mannschaft: e.soll?.mannschaft ?? null,
    quali_soll: vollstaendig(qualiSollEingabe(e.quali_soll)),
    bemerkung: e.bemerkung ?? null,
    funkrufname: e.funkrufname ?? null,
    verbindungen: bereinigeVerbindungen(alsVerbindungsEingabe(e.verbindungen)),
  };
}

/**
 * Der aktuelle Wert einer Angabe lesbar für die Rückfrage (Review LLH-1831): Namen statt
 * Kennungen, Soll-Stärke und Qualifikationssoll als Text; sonst die Wire-Werte.
 */
function einheitAnzeige(
  e: Einheit,
  patch: EinheitPatch,
  alle: readonly Einheit[],
): string | undefined {
  if ('fuehrer_id' in patch) return e.fuehrer_name ?? undefined;
  if ('abschnitt_id' in patch) return e.abschnitt_name ?? undefined;
  if ('typ_id' in patch) return e.typ_label ?? undefined;
  if ('ueber_einheit_id' in patch) {
    return alle.find((x) => x.id === e.ueber_einheit_id)?.name ?? undefined;
  }
  if ('soll_fuehrer' in patch) return staerkeText(e.soll);
  if ('quali_soll' in patch) return qualiSollText(e.quali_soll);
  if ('verbindungen' in patch) return e.verbindungen.map((v) => v.wert).join(', ');
  return undefined;
}

/** Breite der Seitenblätter des Arbeitsplatzes am Tablet (LLH-2544 E5). */
const ARBEITSPLATZ_BLATT = 'min(400px, 90vw)';

export default function EinheitDetailPage() {
  const { id, einheitId: einheitIdParam } = useParams();
  const einsatzId = Number(id);
  const einheitId = Number(einheitIdParam);
  const idGueltig = parseRouteId(einheitIdParam) != null;

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: idGueltig,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: idGueltig,
  });
  const einheiten = useMemo(() => einheitenQuery.data ?? [], [einheitenQuery.data]);
  const aktuell = einheiten.find((e) => e.id === einheitId) ?? null;
  // Die aufgelösten erst, wenn die aktive Liste da ist und die Einheit nicht nennt (LLH-1266).
  // Immer frisch: die Gliederung hält sie im Cache, vielleicht noch aus der Zeit, als diese
  // Einheit aktiv war.
  const aufgeloesteQuery = useQuery({
    queryKey: einsatzKeys.einheitenAufgeloeste(einsatzId),
    queryFn: () => listAufgeloesteEinheiten(einsatzId),
    enabled: idGueltig && einheitenQuery.isSuccess && aktuell == null,
    refetchOnMount: 'always',
  });
  const aufgeloest = aufgeloesteQuery.data?.find((e) => e.id === einheitId) ?? null;
  const freigaben = useModulFreigaben(einsatzId);
  // Feldmarke `?feld=` (LLH-2432): wirkt, sobald die Ansicht der Einheit steht. Jede andere
  // fertige Seite (Fehler, aufgelöst, nicht gefunden) zeichnet das Feld nicht; dort verschwindet
  // die Marke still.
  const feldmarke = useFeldmarke(
    parseEinheitFeld,
    idGueltig &&
      (einsatzQuery.isLoading ||
        einheitenQuery.isLoading ||
        (!aktuell && (aufgeloesteQuery.isPending || aufgeloesteQuery.isFetching)))
      ? 'warten'
      : 'bereit',
    einheitId,
  );

  // Gibt es nicht (mehr), eine ungültige Kennung in der Adresse eingeschlossen (LLH-1827): das
  // Muster statt einer stillen Weiterleitung, die Adresse bleibt.
  const nichtGefunden = (
    <SeitenNichtGefunden
      titel="Diese Einheit gibt es nicht (mehr)"
      rueckweg={{ label: 'Zur Tafel', pfad: kraefteuebersichtPfad(einsatzId) }}
    />
  );
  if (!idGueltig) return nichtGefunden;

  if (einsatzQuery.isLoading || einheitenQuery.isLoading)
    return <ModulGerippeSeite modulKey="einheiten" />;
  // Die Fehlerseite nur ohne Daten (LLH-1975, wie LLH-1947): React Query setzt `error` auch, wenn
  // nur ein Neuabruf scheitert (SSE, Fokus, Reconnect) und der Stand noch im Zwischenspeicher
  // liegt. Dann bleibt die Seite stehen; der Hinweis `veraltet` sagt es.
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  // Mit altem Stand bleibt die Seite stehen, solange er die Einheit nennt. Nennt er sie nicht, folgt
  // daraus kein „gibt es nicht (mehr)“, und die aufgelösten fragt erst eine gelungene Liste ab.
  if (!einheitenQuery.data || (einheitenQuery.isError && !aktuell)) {
    return (
      <SeitenFehler
        text="Gliederung konnte nicht geladen werden"
        ursache={einheitenQuery.error}
        onWiederholen={() => void einheitenQuery.refetch()}
      />
    );
  }

  /** Hinweis über einem Stand, dessen Neuabruf scheiterte (LLH-1975); `null` ohne Anlass. */
  const standVeraltet = (
    listenKey: QueryKey,
    ...queries: { isError: boolean; refetch: () => unknown }[]
  ) =>
    queries.some((q) => q.isError) ? (
      <SeitenStandVeraltet
        deckt={[einsatzKeys.einsatz(einsatzId), listenKey]}
        onWiederholen={() => {
          for (const q of queries) if (q.isError) void q.refetch();
        }}
      />
    ) : null;

  if (!aktuell && aufgeloest) {
    return (
      <EinheitAufgeloestAnsicht
        key={einheitId}
        einsatzId={einsatzId}
        einsatz={einsatzQuery.data}
        einheit={aufgeloest}
        rechte={buildEinheitRechte(false, freigaben, einsatzQuery.data)}
        stand={aufgeloesteQuery.dataUpdatedAt}
        hinweis={standVeraltet(
          einsatzKeys.einheitenAufgeloeste(einsatzId),
          einsatzQuery,
          aufgeloesteQuery,
        )}
      />
    );
  }
  // Auch während ein veralteter Stand nachlädt: er kennt die eben aufgelöste Einheit noch nicht.
  if (!aktuell && (aufgeloesteQuery.isPending || aufgeloesteQuery.isFetching)) {
    return <ModulGerippeSeite modulKey="einheiten" />;
  }
  if (!aktuell && aufgeloesteQuery.isError) {
    return (
      <SeitenFehler
        text="Aufgelöste Einheiten konnten nicht geladen werden"
        ursache={aufgeloesteQuery.error}
        onWiederholen={() => void aufgeloesteQuery.refetch()}
      />
    );
  }

  /**
   * Die Listen kamen an, die Einheit ist in keiner (gelöscht oder erfundene ID). Ein anderer Fall
   * als „Abruf gescheitert" und deshalb ein eigener Wortlaut samt Weg zurück.
   */
  if (!aktuell) return nichtGefunden;

  return (
    <EinheitAnsicht
      key={einheitId}
      einsatzId={einsatzId}
      einsatz={einsatzQuery.data}
      einheit={aktuell}
      einheiten={einheiten}
      einheitenStand={einheitenQuery.dataUpdatedAt}
      standVeraltet={standVeraltet(einsatzKeys.einheiten(einsatzId), einsatzQuery, einheitenQuery)}
      feldmarke={feldmarke}
    />
  );
}

interface EinheitAnsichtProps {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  einheit: Einheit;
  einheiten: readonly Einheit[];
  /** `dataUpdatedAt` der Einheitenliste, für den gemeinsamen Datenstand. */
  einheitenStand: number;
  /** Hinweis, dass ein Neuabruf scheiterte und der Stand alt sein kann (LLH-1975). */
  standVeraltet: ReactNode;
  /** Das Feld, auf das eine Feldmarke `?feld=` gesprungen ist (LLH-2432). */
  feldmarke: EinheitFeld | null;
}

/**
 * Der Inhalt einer geladenen Einheit: oben die Gliederung (LLH-1797), eine offene Übernahme,
 * dann Fahrzeuge und Besatzung (mit „Person zuordnen …“ und „Fahrzeug zuordnen …“) vor den
 * Kopfdaten — wer die Seite öffnet, will meist die Besatzung sehen (LLH-1797, vorher D2: Kopf
 * zuerst) —, Zeitachse, Material, Funk und Kommunikation, Taktisches Zeichen, zuletzt abgesetzt
 * „Einheit auflösen“. Was bedienbar ist, sagt allein `buildEinheitRechte` (D6).
 */
function EinheitAnsicht({
  einsatzId,
  einsatz,
  einheit: aktuell,
  einheiten,
  einheitenStand,
  standVeraltet,
  feldmarke,
}: EinheitAnsichtProps) {
  const einheitId = aktuell.id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'einheiten');
  const freigaben = useModulFreigaben(einsatzId);
  const rechte = buildEinheitRechte(darfSchreiben, freigaben, einsatz);

  const typenQuery = useQuery({ queryKey: globalKeys.einheitTypen(), queryFn: listeEinheitTypen });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  /*
   * Die Listen nur mit Freigabe ihres Moduls (D5): ein gesperrtes Modul erzeugt keinen 403-Abruf.
   * Gefragt wird erst, wenn die Freigaben da sind; „unbekannt heißt offen“ gilt für Bedienelemente,
   * nicht für Abrufe.
   */
  const freigabenDa = freigaben != null;
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: freigabenDa && rechte.hasPersonalLink,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: freigabenDa && rechte.hasFahrzeugLink,
  });
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: freigabenDa && rechte.hasMaterialListe,
  });
  const besatzungPersonal = rechte.hasBesatzung ? personalQuery.data : undefined;
  const besatzungFahrzeuge = rechte.hasBesatzung ? fahrzeugeQuery.data : undefined;
  const besatzungListState =
    isNichtGeladen(personalQuery) || isNichtGeladen(fahrzeugeQuery)
      ? 'fehler'
      : personalQuery.data && fahrzeugeQuery.data
        ? 'daten'
        : 'laden';
  /*
   * Die Gründe des Paneels „Fahrzeuge und Besatzung“ hält die Seite (LLH-1269): entfernt ein
   * Live-Ereignis die Zeile nach der Ablehnung, steht der Grund im Seitenhinweis. Solange die
   * Besatzung lädt, zeigt das Paneel keine Zeile, und kein Grund hat seinen Ort verloren.
   */
  const besatzungMittel = buildBesatzungMittel(
    aktuell,
    einheiten,
    besatzungPersonal,
    besatzungFahrzeuge,
    rechte,
  );
  // Gelöste Fahrzeuge, deren Zeile das Paneel noch hält (LLH-1722): ihr Grund steht an ihr.
  const [gehalteneFahrzeuge, setGehalteneFahrzeuge] = useState<ReadonlyMap<number, string>>(
    () => new Map(),
  );
  const besatzungErrors = useBesatzungErrors(
    rechte.hasBesatzung && besatzungListState === 'laden'
      ? null
      : mitGehaltenenFahrzeugen(visibleBesatzungRows(aktuell, besatzungMittel), gehalteneFahrzeuge),
  );

  // Die Vorgabe der Organisation füllt ein Zeichen ohne eigene Organisation, wie auf der Karte.
  const orgQuery = useQuery({ queryKey: globalKeys.organisation(), queryFn: ladeOrganisation });
  const orgDefault = orgQuery.data?.tz_organisation ?? null;

  function invalidate() {
    qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }
  /**
   * Die Antwort eines Schreibwegs ist die ganze Einheit: sie steht sofort im Cache, damit die Zeile
   * nach dem Speichern den neuen Wert zeigt und nicht kurz den alten bis zum Neuladen.
   */
  function setInCache(neu: Einheit) {
    qc.setQueryData<Einheit[]>(einsatzKeys.einheiten(einsatzId), (alt) =>
      alt?.map((x) => (x.id === neu.id ? neu : x)),
    );
  }

  /*
   * Eine Zeile, ein Feld (D1). Die Ablehnung steht an der Zeile (InlineAngabe), kein Toast
   * (LFH-1077); der Erfolg nennt die Angabe. Der Server schreibt einen Wechsel des
   * Einheitsführers und der Abschnittszuordnung ins Tagebuch, deshalb auch `etb`.
   */
  const patch = useMutation({
    mutationFn: (v: { etikett: string; patch: EinheitPatch; erwartet?: Partial<EinheitPatch> }) =>
      patcheEinheit(einsatzId, einheitId, v.patch, v.erwartet),
    onSuccess: (neu, v) => {
      setInCache(neu);
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      message.success(`${v.etikett} gespeichert`);
    },
  });
  /*
   * Sprechgruppen über die Einzelwege (LLH-1265, D2): erst lösen, dann zuordnen, eine Anfrage nach
   * der anderen; jeder angekommene Schritt geht an `onSchritt`, die erste Ablehnung hält an und
   * steht an der Zeile. Die Wege antworten ohne Körper, deshalb wartet die Seite in jedem Fall auf
   * den neu geladenen Stand, auch nach einer Teilablehnung. Jede wirksame Änderung schreibt der
   * Server ins Tagebuch, deshalb auch `etb`.
   */
  const sprechgruppen = useMutation({
    mutationFn: (v: {
      aenderung: SprechgruppenAenderung;
      onSchritt: (schritt: SprechgruppenSchritt) => void;
    }) =>
      schreibeSprechgruppen({
        ...v,
        loesen: (id) => loeseEinheitSprechgruppe(einsatzId, einheitId, id),
        zuordnen: (id) => ordneEinheitSprechgruppeZu(einsatzId, einheitId, id),
        nachladen: () => {
          qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          return qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
        },
      }),
    onSuccess: () => message.success('Sprechgruppen gespeichert'),
  });
  // Das Zeichen geht über den Lageweg, ohne Tagebuch-Eintrag (D4).
  const patchZeichen = useMutation({
    mutationFn: (v: { etikett: string; patch: EinheitZeichenPatch; erwartet?: string | null }) =>
      patchEinheitZeichen(einsatzId, einheitId, v.patch, v.erwartet),
    onSuccess: (neu, v) => {
      setInCache(neu);
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      message.success(`${v.etikett} gespeichert`);
    },
  });
  // Der Katalog für die Quittung „S2 → S3“ (LLH-1986); derselbe Cache wie das Statusmenü.
  const statusKatalogQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
  });
  const quittiereHandStatus = useEinheitStatusQuittung(einsatzId, statusKatalogQuery.data);
  const handStatus = useMutation({
    mutationFn: (statusId: number | null) => setzeEinheitStatus(einsatzId, einheitId, statusId),
    // Die Einheit ohne Beleg in den Cache, dann die Quittung mit Rückweg (LLH-1986).
    onSuccess: ({ status_ruecknahme, ...neu }) => {
      setInCache(neu);
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      quittiereHandStatus({ ...neu, status_ruecknahme });
    },
    // Lehnt der Server ab (etwa weil inzwischen ein Fahrzeug zugeordnet ist), holt die Seite den
    // Stand, der die Ablehnung erklärt.
    onError: () => qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
  });
  // Zurück zur Tafel (LLH-2542; vorher die Gliederung): die Einheit ist aufgelöst und steht nur
  // noch im Block „Aufgelöst“ (LLH-1079), oder sie ist gelöscht (ohne Spur aufgelöst oder storniert,
  // LLH-1881). Aus dem Cache fällt sie sofort, sonst zeigte die Tafel sie bis zum Neuladen noch.
  const zurTafelOhneEinheit = (rueckkehr?: TafelRueckkehr) => {
    void navigate(kraefteuebersichtPfad(einsatzId), rueckkehr ? { state: rueckkehr } : undefined);
    qc.setQueryData<Einheit[]>(einsatzKeys.einheiten(einsatzId), (alt) =>
      alt?.filter((x) => x.id !== einheitId),
    );
    invalidate();
  };
  const aufloesen = useMutation({
    mutationFn: () => loeseEinheitAuf(einsatzId, einheitId),
    onSuccess: () => zurTafelOhneEinheit(),
  });
  // Derselbe Weg aus der Knopfzeile unter den Reitern (LLH-2542): eigener Zustand, damit eine
  // Ablehnung an ihrem Knopf steht und nicht zugleich im Paneel der Angaben.
  const aufloesenFuss = useMutation({
    mutationFn: () => loeseEinheitAuf(einsatzId, einheitId),
    onSuccess: () => zurTafelOhneEinheit(),
  });
  // Storno einer Fehlanlage (LLH-1881): nur ohne Spur, sonst nennt der Server den Grund (422), der
  // im Paneel steht.
  const stornieren = useMutation({
    mutationFn: () => storniereEinheit(einsatzId, einheitId),
    onSuccess: () => zurTafelOhneEinheit(),
  });

  // Storno einer Fehlübernahme (LLH-1388, D7): danach ins Board mit der hervorgehobenen Karte, wo
  // die Rücknahme von „Eingetroffen“ der nächste Schritt ist — für angelegte wie verknüpfte gleich.
  const uebernahmeStorno = useMutation({
    mutationFn: () => storniereUebernahme(einsatzId, einheitId),
    onSuccess: (n) => {
      void navigate(nachforderungenPfad(einsatzId, { nachforderung: n.id }));
      invalidate();
      qc.invalidateQueries({ queryKey: einsatzKeys.nachforderungen(einsatzId) });
    },
  });

  /*
   * Feld-CAS mit dem einen Konfliktablauf (LLH-1831, `components/useFeldKonflikt`): die Schlüssel des
   * Patches gehen mit ihrem Wert beim Öffnen als `erwartet` mit; nach einem 409 vergleicht die Seite
   * mit der Wire-Form des frisch geladenen Stands.
   */
  const konflikt = useFeldKonflikt();
  const onPatch: EinheitPatchHandler = (etikett, p, alt) =>
    konflikt({
      etikett,
      erwartet: alt ? ausschnitt(alt, p) : undefined,
      speichern: async (erwartet) => {
        await patch.mutateAsync({ etikett, patch: p, erwartet });
      },
      ladeFrisch: async () => {
        const liste = await qc.fetchQuery({
          queryKey: einsatzKeys.einheiten(einsatzId),
          queryFn: () => listeEinheiten(einsatzId),
          staleTime: 0,
        });
        return liste.find((x) => x.id === einheitId);
      },
      // Eine inzwischen aufgelöste Einheit fehlt in der Liste: dann kein Feldkonflikt, der Grund
      // des Servers steht an der Angabe (Review LLH-1831).
      aktuell: (frisch) =>
        frisch && {
          wert: ausschnitt(einheitWire(frisch), p),
          vermerk: vermerkFuer(frisch.vermerke, p),
          anzeige: einheitAnzeige(frisch, p, einheiten),
        },
      text: ausschnittText,
      leer: ausschnittLeer,
    });
  /*
   * Das Zeichen mit demselben Ablauf (LLH-1945): der Wert beim Öffnen der Zeile geht als `erwartet`
   * mit, ein 409 fragt mit dem frisch geladenen Zeichen.
   */
  const onPatchZeichen: EinheitZeichenHandler = (etikett, p, alt) => {
    const feld = 'tz_fachaufgabe' in p ? 'tz_fachaufgabe' : 'tz_organisation';
    const optionen = feld === 'tz_fachaufgabe' ? FACHAUFGABE_OPTIONS : ORGANISATION_OPTIONS;
    return konflikt({
      etikett,
      erwartet: alt,
      speichern: async (erwartet) => {
        await patchZeichen.mutateAsync({ etikett, patch: p, erwartet });
      },
      ladeFrisch: async () => {
        const liste = await qc.fetchQuery({
          queryKey: einsatzKeys.einheiten(einsatzId),
          queryFn: () => listeEinheiten(einsatzId),
          staleTime: 0,
        });
        return liste.find((x) => x.id === einheitId);
      },
      aktuell: (frisch) => frisch && { wert: frisch[feld] ?? null },
      text: (w) => labelOf(optionen, w) ?? '',
      leer: (w) => w == null,
    });
  };

  /**
   * „Als Einheitsführer“ im Menü einer Person: derselbe Weg wie die Kopfzeile (D1). Ohne Öffnen ist
   * der Altwert der gezeigte Führer.
   */
  const setFuehrer = (epId: number) =>
    onPatch('Einheitsführer', { fuehrer_id: epId }, { fuehrer_id: aktuell?.fuehrer_id ?? null });

  /* ── Arbeitsplatz (LLH-2542) ─────────────────────────────────────────────────────────────── */
  const { gescheitert: freigabenGescheitert } = useModulFreigabenStand(einsatzId);
  const sprungGesperrt = useSprungSperre(einsatzId);
  const lage = useArbeitsplatzLage(einsatzId);
  const personen = useArbeitsplatzPersonen({
    einsatzId,
    einheit: aktuell,
    einheiten,
    personalQuery,
    personalZustand: zustandNachFreigabe(
      personalQuery,
      freigabeVon('personal', freigaben),
      freigabenGescheitert,
    ),
    darfZuordnen: freigabenDa && rechte.canZuordnenPersonalEinsatz,
    darfStamm: freigabenDa && rechte.canZuordnenPersonalStamm,
  });
  const andereEinheiten = useMemo(
    () =>
      einheiten
        .filter((e) => e.id !== einheitId)
        .map((e) => ({ key: String(e.id), label: e.name })),
    [einheiten, einheitId],
  );
  const [bilden, setBilden] = useState<'neu' | 'unter' | null>(null);
  const [entlassenOffen, setEntlassenOffen] = useState(false);
  const [disponieren, setDisponieren] = useState(false);

  // „Ablösen“ und der Ausweg der Dienstzeit (LLH-2501): die laufenden Schichten aus demselben
  // Cache wie Seite Ablösung und Tafel.
  const abloesungFrei = freigabeVon('abloesung', freigaben);
  const abloesungenQuery = useQuery({
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: abloesungFrei === true,
  });
  const abloesungZustand = zustandNachFreigabe(
    abloesungenQuery,
    abloesungFrei,
    freigabenGescheitert,
  );
  const abloesen: AbloesungPlanen =
    abloesungZustand === 'gesperrt'
      ? { gesperrt: KEINE_BERECHTIGUNG }
      : abloesungZustand === 'fehler'
        ? { gesperrt: 'Ablösungen nicht abrufbar' }
        : abloesungenQuery.data
          ? { ziel: abloesungZiel(einsatzId, einheitId, abloesungenQuery.data) }
          : { wartet: true };
  const dienstHinweis = (lage.hinweise.get(`eh-${einheitId}`) ?? []).some(
    (h) => h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz',
  );

  // Reiter: in der Adresse (`?reiter=`), Vorgabe Besatzung. Eine Feldmarke (LLH-2432) zeigt auf
  // eine Angabe, also gilt dann „Angaben“, bis die Person selbst einen Reiter wählt. Ein einmal
  // gezeigter Reiter bleibt eingehängt: eine offene Angabe überlebt den Wechsel (Muster
  // `useWechselNachRueckfrage` nicht nötig).
  const [searchParams] = useSearchParams();
  const [reiterAdresse, setReiterAdresse] = useAdressWert<Reiter>('reiter', REITER, 'besatzung');
  const [eigeneWahl, setEigeneWahl] = useState(false);
  const reiter: Reiter =
    !eigeneWahl && (feldmarke != null || searchParams.has('feld')) ? 'angaben' : reiterAdresse;
  const [besucht, setBesucht] = useState<ReadonlySet<Reiter>>(() => new Set([reiter]));
  if (!besucht.has(reiter)) setBesucht(new Set(besucht).add(reiter));
  const reiterBasis = useId();
  const reiterId = (r: Reiter) => `${reiterBasis}-${r}`;
  const panel = (r: Reiter, inhalt: ReactNode) =>
    besucht.has(r) ? (
      <div
        id={reiterId(r)}
        role="tabpanel"
        aria-label={REITER_LABEL[r]}
        data-lfh={`einheit-reiter-${r}`}
        hidden={reiter !== r}
      >
        {inhalt}
      </div>
    ) : null;

  /*
   * Markiertes Mittel (LLH-2559, `kraefte/arbeitsplatz/mittelMarke.tsx`): „Ansehen“ an einem
   * Ausfall- oder Material-Hinweis, auf der Tafel (`?mittel=`, ein Auftrag je Verlaufseintrag) wie
   * hier im Block „Hinweise“. Der Reiter der Zeile wird gewählt, Zeile und Hinweis hervorgehoben.
   */
  const [markiert, setMarkiert] = useState<string | null>(null);
  const eigenesMaterial = useMemo(
    () => aktuell.material_mitglieder.map((m) => m.em_id),
    [aktuell.material_mitglieder],
  );
  const mittelAuftrag = useLinkAuftrag();
  useEffect(() => {
    if (!searchParams.has('mittel') || mittelAuftrag.verbraucht()) return;
    const mittel = parseMittelMarke(searchParams);
    const ziel = mittel ? reiterDesMittels(mittel, eigenesMaterial) : null;
    mittelAuftrag.weiter((naechste) => {
      naechste.delete('mittel');
      if (ziel) naechste.set('reiter', ziel);
    });
    if (!mittel) return;
    if (ziel) setEigeneWahl(true);
    setMarkiert(mittel);
  }, [searchParams, mittelAuftrag, eigenesMaterial]);
  useEffect(() => {
    if (!markiert) return;
    // Die Zeile steht erst im DOM, wenn der Reiter gezeichnet und seine Listen geladen sind (kalt
    // aus einem Eingang oder nach Neuladen): kurz nachsehen, bis sie da ist; bleibt sie aus (etwa
    // Material auf einem Fahrzeug), der Hinweis.
    let versuche = 0;
    const t = window.setInterval(() => {
      versuche += 1;
      const zeile = document.querySelector(`[data-mittel="${markiert}"]`);
      const ziel =
        zeile ??
        (versuche >= 20 ? document.querySelector(`[data-mittel="hinweis-${markiert}"]`) : null);
      if (ziel || versuche >= 20) {
        ziel?.scrollIntoView?.({ block: 'center' });
        window.clearInterval(t);
      }
    }, 150);
    return () => window.clearInterval(t);
  }, [markiert, reiter]);
  const zeigeMittel = (mittel: string) => {
    const schluessel = parseMittelMarke(new URLSearchParams({ mittel }));
    if (!schluessel) return;
    const ziel = reiterDesMittels(schluessel, eigenesMaterial);
    // Material auf einem Fahrzeug hat hier keine Zeile: dann die Materialliste mit dem Posten.
    if (ziel == null && freigabeVon('material', freigaben) === true) {
      void navigate(materialPfad(einsatzId, { material: Number(schluessel.slice(3)) }));
      return;
    }
    if (ziel) {
      setEigeneWahl(true);
      setReiterAdresse(ziel);
    }
    setMarkiert(schluessel);
  };

  /*
   * Hinweise der Einheit mit ihren Auswegen (LLH-2559, vorher im Seitenblick der Seite „Kräfte“):
   * dieselben wie an der Karte der Tafel. „Rückmeldung erfassen“ steht ohne Recht gesperrt mit
   * Kurzgrund (M16); ohne lesbare Meldungen gibt es weder Feld noch Knopf.
   */
  const hinweise = lage.hinweise.get(`eh-${einheitId}`) ?? [];
  const [rueckmeldungOffen, setRueckmeldungOffen] = useState(false);
  const rueckmeldungErfassen: RueckmeldungErfassen | null =
    lage.rueckmeldungZustand !== 'daten'
      ? null
      : darfErfassungBeantragen(einsatz, 'meldungen')
        ? { onOeffnen: () => setRueckmeldungOffen(true) }
        : { gesperrt: einsatzRechteGrund(einsatz, 'meldungen', 'record') };
  // „Desinfektion erfassen“ (LLH-2431): setzt den Posten wieder einsatzbereit, mit Quittung.
  const darfMaterial = darfImEinsatzSchreiben(einsatz, 'material');
  const materialFehler = useZeilenFehler<number>();
  const materialWechsel = useMaterialStatusWechsel(einsatzId, materialFehler);
  const desinfektionErfassen = (mittelKey: string): DesinfektionErfassen | null => {
    const em = mittelKey.startsWith('em-')
      ? materialQuery.data?.find((x) => x.id === Number(mittelKey.slice(3)))
      : undefined;
    if (!em || em.status !== 'desinfektion_noetig') return null;
    if (!darfMaterial) return { gesperrt: einsatzRechteGrund(einsatz, 'material') };
    const laeuft = materialWechsel.laeuftFuer(em.id);
    return {
      onErfassen: () => materialWechsel.setze(em, 'einsatzbereit'),
      laeuft,
      wartet: materialWechsel.beschaeftigt && !laeuft,
      fehler: materialFehler.grund(em.id),
    };
  };
  /** Name des Postens zu einem Hinweis, auch aus der Beladung eines Fahrzeugs. */
  const postenName = (mittelKey: string): string | null => {
    const suche = (zeilen: readonly RasterZeile[] | undefined): string | null => {
      for (const z of zeilen ?? []) {
        if (z.key === mittelKey) return z.bezeichnung;
        const tiefer = z.art === 'einheit' ? null : suche(z.children);
        if (tiefer) return tiefer;
      }
      return null;
    };
    return suche(lage.zeile(`eh-${einheitId}`)?.children);
  };

  // Ablage für eine gezogene Person (Zusatzweg neben „→ <Einheit>“).
  const [ablageZiel, setAblageZiel] = useState(false);
  /**
   * Tablet-Form (LLH-2544, Entwurf E5): nur die Einheit, Gliederung und Personen als Seitenblätter.
   * Das Personenblatt bleibt nach „→ Einheit“ offen und nennt die letzte Zuordnung.
   */
  const tabletForm = useTabletForm();
  const [blatt, setBlatt] = useState<'gliederung' | 'personen' | null>(null);
  const [zuletzt, setZuletzt] = useState<string | null>(null);
  const zuordnen = personen.zuordnen;
  const ablage = zuordnen
    ? {
        onDragOver: (e: DragEvent<HTMLDivElement>) => {
          if (!e.dataTransfer.types.includes(PERSON_ZIEHEN_TYP)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (!ablageZiel) setAblageZiel(true);
        },
        onDragLeave: () => setAblageZiel(false),
        onDrop: (e: DragEvent<HTMLDivElement>) => {
          setAblageZiel(false);
          const epId = Number(e.dataTransfer.getData(PERSON_ZIEHEN_TYP));
          if (!Number.isInteger(epId) || epId <= 0) return;
          e.preventDefault();
          zuordnen(epId);
        },
      }
    : {};

  const kraefteGesperrt = sprungGesperrt('kraefteuebersicht');
  const zurTafel = kraefteuebersichtPfad(einsatzId);

  const freiZahl = personen.pool.chips.find((c) => c.filter === 'frei')?.zahl ?? 0;
  const zuordneMitQuittung = (epId: number) => {
    if (!zuordnen) return;
    const name = personen.pool.frei.find((p) => p.id === epId)?.name;
    zuordnen(epId);
    if (tabletForm && name) setZuletzt(`${name} → ${aktuell.name}`);
  };
  const gliederungBereich = (
    <div data-bereich="gliederung">
      <ArbeitsplatzGliederung
        einsatzId={einsatzId}
        einheitId={einheitId}
        gruppen={lage.gliederung}
        zustand={lage.gliederungZustand}
        erwartet={lage.erwartet}
        onBilden={rechte.canEditEinheit ? () => setBilden('neu') : undefined}
      />
    </div>
  );
  const personenBereich = (
    <div data-bereich="personen">
      <PersonenPool
        pool={personen.pool}
        zustand={personen.zustand}
        filter={personen.filter}
        onFilter={personen.setFilter}
        suche={personen.suche}
        onSuche={personen.setSuche}
        einheitName={aktuell.name}
        onZuordnen={zuordnen ? (epId) => zuordneMitQuittung(epId) : null}
        andere={andereEinheiten}
        onZuordnenAndere={zuordnen}
        laeuft={personen.laeuft}
        fehler={personen.fehler}
        onDisponieren={
          freigabenDa && rechte.canZuordnenPersonalStamm ? () => setDisponieren(true) : null
        }
      />
    </div>
  );

  return (
    <EinsatzSeite
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            {
              title: kraefteGesperrt ? (
                modulName('kraefteuebersicht')
              ) : (
                <ListenRueckweg to={zurTafel}>{modulName('kraefteuebersicht')}</ListenRueckweg>
              ),
            },
            { title: aktuell.name },
          ]}
        />
      }
      titel={aktuell.name}
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (standVeraltet != null || besatzungErrors.orphaned.length > 0) && (
          <Space orientation="vertical" style={{ width: '100%' }}>
            {standVeraltet}
            {besatzungErrors.orphaned.length > 0 && (
              <GewanderteGruende
                gruende={besatzungErrors.orphaned}
                onSchliessen={besatzungErrors.dismissOrphaned}
              />
            )}
          </Space>
        )
      }
      // Typ und Lage im Mono-Meta des Seitenkopfs; die Stärke steht im Feld darunter.
      meta={
        aktuell.typ_label
          ? [aktuell.typ_label, lagewort(aktuell.status).wort]
          : lagewort(aktuell.status).wort
      }
      /* Der älteste erfolgreiche Stand über alle dargestellten Bestände, nicht der jüngste:
         sonst behauptete der Datenstand Aktualität für ältere Zahlen. */
      dataUpdatedAt={gemeinsamerDatenstand(
        einheitenStand,
        abschnitteQuery.dataUpdatedAt,
        personalQuery.dataUpdatedAt,
        fahrzeugeQuery.dataUpdatedAt,
        materialQuery.dataUpdatedAt,
      )}
    >
      <MittelMarkeAnbieter value={markiert}>
        <div
          className="arbeitsplatz"
          data-lfh="einheit-arbeitsplatz"
          data-form={tabletForm ? 'tablet' : 'voll'}
        >
          {!tabletForm && gliederungBereich}

          <div data-bereich="mitte">
            <Stapel abstand="md">
              {tabletForm && (
                <div data-lfh="arbeitsplatz-blaetter" className="arbeitsplatz-blaetter">
                  <Button onClick={() => setBlatt('gliederung')} aria-haspopup="dialog">
                    Gliederung
                  </Button>
                  <Button onClick={() => setBlatt('personen')} aria-haspopup="dialog">
                    Personen · {freiZahl} frei
                  </Button>
                </div>
              )}
              <EinheitFelder
                einheit={aktuell}
                einheiten={einheiten}
                abschnitte={abschnitteQuery.data}
                canEdit={rechte.canEditEinheit}
                onPatch={onPatch}
                dienst={lage.dienst.get(einheitId) ?? null}
                grenzwerte={lage.grenzwerte}
                abloesung={dienstHinweis ? abloesen : null}
                rueckmeldung={{
                  zustand: lage.rueckmeldungZustand,
                  anzeige: lage.rueckmeldung.get(`eh-${einheitId}`) ?? null,
                  erfassen: rueckmeldungErfassen,
                  imHinweis: hinweise.some(istRueckmeldungHinweis),
                }}
                status={
                  aktuell.fahrzeug_mitglieder.length === 0 ? (
                    <StatusZeile
                      einheit={aktuell}
                      canEdit={rechte.canEditEinheit}
                      onSetHandStatus={(statusId) => handStatus.mutateAsync(statusId)}
                    />
                  ) : null
                }
              />
              <EinheitHinweise
                hinweise={hinweise}
                markiert={markiert}
                rueckmeldungErfassen={rueckmeldungErfassen}
                abloesungPlanen={dienstHinweis ? abloesen : null}
                desinfektionErfassen={desinfektionErfassen}
                postenName={postenName}
                onAnsehen={zeigeMittel}
              />

              {/* Offene Übernahme (LLH-1075, D14): über den Reitern, nur mit Recht Einheiten;
                Abweisen entlässt die Fahrzeuge und braucht deren Freigabe und Schreibrecht
                (LLH-2525). Ohne Recht bleibt das Kennzeichen in den Angaben. */}
              {aktuell.nicht_uebernommen_seit != null && rechte.canEditEinheit && (
                <EinheitUebernahme
                  key={aktuell.id}
                  einsatzId={einsatzId}
                  einheit={aktuell}
                  einheiten={einheiten}
                  abschnitte={abschnitteQuery.data}
                  canAbweisen={darfZielmodulSchreiben(einsatz, 'fahrzeuge', freigaben)}
                  onAbgewiesen={zurTafelOhneEinheit}
                />
              )}

              <Segmentleiste<Reiter>
                rolle="tablist"
                beschriftung="Bereich der Einheit"
                optionen={REITER_FOLGE.map((r) => ({
                  wert: r,
                  label: REITER_LABEL[r],
                  steuert: reiterId(r),
                }))}
                wert={reiter}
                onWechsel={(r) => {
                  setEigeneWahl(true);
                  setReiterAdresse(r);
                }}
              />

              {panel(
                'besatzung',
                <div
                  data-lfh="besatzung-ablage"
                  data-ziel={ablageZiel ? 'ja' : undefined}
                  {...ablage}
                >
                  {/* Jede Handlung hier wirkt mit dem Klick: die Zeile erscheint, wandert oder
                    verschwindet, das quittiert ohne Satz (LFH-1078). */}
                  <FahrzeugeBesatzung
                    einsatzId={einsatzId}
                    einheit={aktuell}
                    mittel={besatzungMittel}
                    personal={besatzungPersonal}
                    rechte={rechte}
                    listState={besatzungListState}
                    onReload={() => {
                      void personalQuery.refetch();
                      void fahrzeugeQuery.refetch();
                    }}
                    onSetFuehrer={setFuehrer}
                    errors={besatzungErrors}
                    onGehalten={setGehalteneFahrzeuge}
                    helferLesbar={hatRecht(einsatz, 'incident:helpers')}
                  >
                    {/* Erst mit den Freigaben: die Auswahl fragt den Stamm nur mit Freigabe ab,
                      und ein Feld, das kurz offen und dann gesperrt stünde, spränge unter dem
                      Zeiger. */}
                    {freigabenDa && (
                      <>
                        <ZuordnenAuswahl
                          art="personal"
                          einsatzId={einsatzId}
                          einheitId={einheitId}
                          rechte={rechte}
                          einsatzList={personalQuery}
                        />
                        <ZuordnenAuswahl
                          art="fahrzeug"
                          einsatzId={einsatzId}
                          einheitId={einheitId}
                          rechte={rechte}
                          einsatzList={fahrzeugeQuery}
                        />
                      </>
                    )}
                  </FahrzeugeBesatzung>
                  <QualiZeile quali={personen.quali} kumuliert={personen.qualiKumuliert} />
                </div>,
              )}

              {panel(
                'angaben',
                <Stapel abstand="md">
                  <EinheitKopf
                    einheit={aktuell}
                    einheiten={einheiten}
                    typen={typenQuery}
                    abschnitte={abschnitteQuery}
                    canEdit={rechte.canEditEinheit}
                    canAnlegenAbschnitt={rechte.canAnlegenAbschnitt}
                    orgDefault={orgDefault}
                    onPatch={onPatch}
                    feldmarke={feldmarke}
                    onSetHandStatus={(statusId) => handStatus.mutateAsync(statusId)}
                    qualiDeckung={
                      <QualiDeckung quali={personen.quali} kumuliert={personen.qualiKumuliert} />
                    }
                    nachforderungPfad={
                      aktuell.nachforderung_id != null &&
                      istKeyFreigegeben('nachforderungen', freigaben)
                        ? nachforderungenPfad(einsatzId, {
                            nachforderung: aktuell.nachforderung_id,
                          })
                        : null
                    }
                  />
                  {/* Aufträge an die Einheit (LLH-2411): das andere Ende von „Empfänger“. */}
                  <AuftraegeDesEmpfaengers
                    einsatzId={einsatzId}
                    empf={`einheit:${einheitId}`}
                    name="Einheit"
                    freigaben={freigaben}
                  />
                  <EinheitFunk
                    einheit={aktuell}
                    einsatzId={einsatzId}
                    canEdit={rechte.canEditEinheit}
                    onPatch={onPatch}
                    feldmarke={feldmarke}
                    onSprechgruppen={(aenderung, onSchritt) =>
                      sprechgruppen.mutateAsync({ aenderung, onSchritt })
                    }
                  />
                  <EinheitZeichenPaneel
                    einheit={aktuell}
                    canEdit={rechte.canEditEinheit}
                    orgDefault={orgDefault}
                    onPatchZeichen={onPatchZeichen}
                  />
                  {/* Bucht der Storno aus einem Raum aus, braucht er dessen Schreibrecht
                    (LLH-2525). */}
                  {rechte.canEditEinheit &&
                    aktuell.nachforderung_id != null &&
                    istKeyFreigegeben('nachforderungen', freigaben) &&
                    (!aktuell.storno_bucht_aus_raum ||
                      darfZielmodulSchreiben(einsatz, 'bereitstellungsraeume', freigaben)) && (
                      <EinheitUebernahmeStorno
                        nachforderungId={aktuell.nachforderung_id}
                        onStornieren={() => uebernahmeStorno.mutateAsync()}
                      />
                    )}
                  {/* Koppeln nur mit `incident:devices` (`EinsatzLeitungszugriff`), LLH-1579,
                    LLH-2282. */}
                  {darfSchreiben && hatRecht(einsatz, 'incident:devices') && (
                    <Paneel titel="Gerät" koerperPolster>
                      <Button
                        onClick={() =>
                          void navigate(
                            einsatzEinstellungenPfad(einsatzId, 'geraete', { einheit: einheitId }),
                          )
                        }
                      >
                        Gerät koppeln
                      </Button>
                    </Paneel>
                  )}
                  {rechte.canEditEinheit && (
                    <EinheitAufloesen
                      onAufloesen={() => aufloesen.mutateAsync()}
                      onStornieren={() => stornieren.mutateAsync()}
                    />
                  )}
                </Stapel>,
              )}

              {panel(
                'material',
                <EinheitMaterial
                  einsatzId={einsatzId}
                  einheit={aktuell}
                  rechte={rechte}
                  materialList={materialQuery}
                />,
              )}

              {panel(
                'zeitachse',
                // Kräfte-Zeitachse (LFH-552): Einsatzdauer und Ereignisse der Einheit; ein Nachtrag
                // gilt per Fan-out auch für ihre Personen.
                <Paneel titel="Zeitachse" koerperPolster>
                  <KraftZeitachse
                    einsatzId={einsatzId}
                    art="einheit"
                    id={einheitId}
                    kennung={aktuell.name}
                    darfSchreiben={darfSchreiben}
                  />
                </Paneel>,
              )}

              <div className="arbeitsplatz-fuss" data-lfh="einheit-fuss">
                {rechte.canEditEinheit && (
                  <Button onClick={() => setBilden('unter')}>Untereinheit bilden</Button>
                )}
                <AbloesenKnopf abloesen={abloesen} />
                {rechte.canEditEinheit && (
                  <Button onClick={() => setEntlassenOffen(true)}>Entlassen</Button>
                )}
                {rechte.canEditEinheit && (
                  <Popconfirm
                    title="Einheit auflösen?"
                    description="Mitglieder werden frei, Unter-Einheiten rücken eine Ebene hoch, gekoppelte Geräte enden."
                    okText="Einheit auflösen"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => aufloesenFuss.mutate()}
                  >
                    <Button danger loading={aufloesenFuss.isPending}>
                      Auflösen
                    </Button>
                  </Popconfirm>
                )}
                {!kraefteGesperrt && (
                  <Button onClick={() => void navigate(zurTafel)}>Zur Tafel</Button>
                )}
              </div>
              <EinheitEntlassen
                einsatzId={einsatzId}
                einheit={entlassenOffen ? { id: einheitId, name: aktuell.name } : null}
                onSchliessen={() => setEntlassenOffen(false)}
                onEntlassen={(eid, name) => {
                  setEntlassenOffen(false);
                  zurTafelOhneEinheit({ einheitEntlassen: { eid, name } });
                }}
              />
              {aufloesenFuss.isError && (
                <ZeilenFehler fehler={aufloesenFuss.error} fallback="Auflösen fehlgeschlagen" />
              )}
            </Stapel>
          </div>

          {!tabletForm && personenBereich}
        </div>
      </MittelMarkeAnbieter>

      {tabletForm && (
        <>
          <Drawer
            open={blatt === 'gliederung'}
            onClose={() => setBlatt(null)}
            placement="left"
            size={ARBEITSPLATZ_BLATT}
            title="Gliederung"
          >
            {/* Ein Tipp auf eine Einheit wechselt sie und schließt das Blatt. */}
            <div
              data-lfh="arbeitsplatz-blatt-gliederung"
              onClick={(e) => {
                if ((e.target as Element).closest('a')) setBlatt(null);
              }}
            >
              {gliederungBereich}
            </div>
          </Drawer>
          <Drawer
            open={blatt === 'personen'}
            onClose={() => {
              setBlatt(null);
              setZuletzt(null);
            }}
            placement="right"
            size={ARBEITSPLATZ_BLATT}
            title={`Personen für ${aktuell.name}`}
          >
            <div data-lfh="arbeitsplatz-blatt-personen">
              <Stapel abstand="sm">
                <div role="status" data-lfh="arbeitsplatz-zuletzt">
                  {zuletzt && <Textstufe stufe="textKlein">Zugeordnet: {zuletzt}</Textstufe>}
                </div>
                {personenBereich}
              </Stapel>
            </div>
          </Drawer>
        </>
      )}

      <EinheitBildenDialog
        einsatzId={einsatzId}
        einsatz={einsatz}
        offen={bilden != null}
        onSchliessen={() => setBilden(null)}
        unter={
          bilden === 'unter'
            ? { einheitId, name: aktuell.name, abschnittId: aktuell.abschnitt_id ?? null }
            : null
        }
      />
      <RueckmeldungDialog
        einsatzId={einsatzId}
        einheit={
          rueckmeldungOffen
            ? {
                einheitId,
                bezeichnung: aktuell.name,
                funkrufname: aktuell.funkrufname ?? null,
              }
            : null
        }
        einheiten={[...einheiten]}
        abschnitte={abschnitteQuery.data ?? []}
        ohneLagemeldungsart={nurErfassen(einsatz, 'meldungen')}
        onSchliessen={() => setRueckmeldungOffen(false)}
      />
      <PersonalDisponierenModal
        offen={disponieren}
        einsatzId={einsatzId}
        einsatz={einsatz}
        onSchliessen={() => setDisponieren(false)}
      />
    </EinsatzSeite>
  );
}

const REITER = { besatzung: true, angaben: true, material: true, zeitachse: true } as const;
type Reiter = keyof typeof REITER;
const REITER_FOLGE: readonly Reiter[] = ['besatzung', 'angaben', 'material', 'zeitachse'];
const REITER_LABEL: Record<Reiter, string> = {
  besatzung: 'Besatzung',
  angaben: 'Angaben',
  material: 'Material',
  zeitachse: 'Zeitachse',
};

/**
 * „Ablösen“: springt auf die Schicht der Einheit (oder „Ohne Schicht“, wo „Schicht beginnen“
 * steht). Gesperrt mit Kurzgrund, wartend, solange die Schichten laden.
 */
function AbloesenKnopf({ abloesen }: { abloesen: AbloesungPlanen }) {
  const navigate = useNavigate();
  if ('ziel' in abloesen) {
    return <Button onClick={() => void navigate(abloesen.ziel)}>Ablösen</Button>;
  }
  if ('gesperrt' in abloesen) {
    return (
      <Button disabled title={abloesen.gesperrt}>
        Ablösen
      </Button>
    );
  }
  return <Button loading>Ablösen</Button>;
}
