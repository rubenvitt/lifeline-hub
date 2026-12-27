import { useMemo } from 'react';
import { theme } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import {
  ladeEinsatz,
  ladeEinstellungen,
  ladeFuehrungsstelle,
  ladeModulFreigaben,
} from '../../api/einsaetze';
import { ApiError } from '../../api/client';
import { angehaltenOhneStand, ohneStand } from '../../api/abrufZustand';
import { listePersonen } from '../../api/einsatzPerson';
import { ladeBetreuung } from '../../api/betreuung';
import { ladeEvakuierung } from '../../api/evakuierung';
import { listeBr } from '../../api/einsatzBereitstellungsraum';
import { listeTierMarker } from '../../api/einsatzTier';
import { istKeyFreigegeben, modulRegistry } from '../../einsatz/modulRegistry';
import { personenMarker } from '../../personen/personenKarte';
import { ohneAbgeschlossene } from '../../personen/personenBilanz';
import { darfImEinsatzSchreiben, darfLeitungsaktion } from '../../einsatz/schreibrecht';
import { listeUhs } from '../../api/einsatzUhs';
import { listeSchadenMarker } from '../../api/einsatzSchaden';
import { ladeKarteConfig } from '../../api/karte';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { listeFuehrungskraefte } from '../../api/einsatzPersonal';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeZonen } from '../../api/lagezonen';
import { listeFreieZeichen } from '../../api/freieZeichen';
import { ladeGefahrengebiete } from '../../api/gefahren';
import { holeRueckmeldungen, listeLageMeldungen } from '../../api/meldungen';
import { ladeOrganisation } from '../../api/organisation';
import { ladeLageSnapshot } from '../../api/lageSnapshot';
import type { Gefahrentyp, Person, Warnstufe } from '../../api/types';
import {
  buildFuehrungsstelleMarker,
  buildMarker,
  buildTaktischeMarker,
  buildLageMeldungMarker,
  buildFreieZeichenMarker,
  buildBetreuungMarker,
  buildBrMarker,
  abschnittOhneFlaeche,
  buildAbschnittMarker,
} from './marker';
import { kreisAusZone, parsePolygon, parseGeometry, polygonZentroid } from './geo';
import {
  zoneStil,
  gefahrengebietStil,
  zonenBeschriftung,
  bezirkBeschriftung,
  kreisBeschriftung,
} from './zonenStil';
import { zonenPlakette, type ZoneFeature } from './kartenLayer';
import { rollenwerte } from '../../components/instrument';
import type { SnapshotDaten, Standquelle } from './snapshotDaten';
import { personenZugriffVon } from './personenEbene';
import { betreuungZugriffVon } from './betreuungEbene';
import { checkBrZugriff } from './brEbene';
import { checkTierZugriff } from './tierEbene';
import { parseZeitpunkt } from './positionsAlter';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { buildTierMarker } from './tierMarker';
import { buildSammelstelleMarker } from './sammelstelleMarker';
import { gemeinsamerDatenstand } from '../../components/Datenstand';
import { useOrgWortkatalog } from '../../zeichen/useOrgWortkatalog';

/**
 * Name der Personen-Quelle im Ausfallhinweis — die Seite filtert sie für Kopfzahl und „Nicht
 * verortet" heraus, die Personen nie enthalten.
 */
export const QUELLE_BETROFFENE = 'Betroffene';

/** Registry-Eintrag des Moduls „Personen" — die Frage „darf diese Ebene laden" hängt daran. */
const PERSONEN_MODUL = modulRegistry.find((m) => m.key === 'personen');
/** Registry-Eintrag des Moduls „Betreuung" — Grenze der Ebene „Betreuungsstellen". */
const BETREUUNG_MODUL = modulRegistry.find((m) => m.key === 'betreuung');
/** Registry-Eintrag des Moduls „Evakuierung" (LLH-1034) — Grenze der Bezirksangaben an Flächen. */
const EVAKUIERUNG_MODUL = modulRegistry.find((m) => m.key === 'evakuierung');
/** Leere Personenliste mit fester Identität: ohne Modul oder vor dem Abruf. */
const LEER_PERSONEN: readonly Person[] = [];

interface LagekarteDatenArgs {
  einsatzId: number;
  /** Zonen-Layer sichtbar (layer.zone, UI-State) → als Parameter, um die Grenze sauber zu halten. */
  zeigeZonen: boolean;
  /**
   * Aktive Ansicht: filtert die ansichtsgebundenen Objekte (Zonen, freie Zeichen) client-seitig auf
   * die der Ansicht plus die ansichtslosen. `undefined` = alles zeigen.
   */
  aktiveAnsichtId?: number;
  /**
   * Datenquelle: Live-Zustand (Default) oder ein eingefrorener Snapshot. Im Snapshot-Modus kommen
   * alle Objekte, der Org-TZ-Default und die Gefahrengebiet-Warnstufen aus dem Dokument, und
   * `darfSchreiben` ist hart `false`.
   */
  quelle?: Standquelle;
}

/** Gescheitert oder ohne Netz angehalten ohne Stand: die Quelle fehlt (LLH-2376). */
function ausfall(q: Parameters<typeof angehaltenOhneStand>[0] & { isError: boolean }): boolean {
  return q.isError || angehaltenOhneStand(q);
}

/**
 * Daten-Leg der Lagekarte: alle Domänen-Queries (live über EinsatzLayout, keine eigene EventSource)
 * plus die reinen Marker-/Flächen-/Zonen-Ableitungen. `zonenFeatures` hängt nur an `zeigeZonen`,
 * nicht am ganzen Layer-State.
 *
 * **Standquelle:** im Snapshot-Modus sind alle Live-Queries abgeschaltet (`enabled: liveAn`);
 * `snapQuery` liefert das Dokument, dessen rohe DTO-Listen in dieselben Ableiter fließen — die
 * Rückgabeform bleibt identisch.
 */
export function useLagekarteDaten({
  einsatzId,
  zeigeZonen,
  aktiveAnsichtId,
  quelle = { typ: 'live' },
}: LagekarteDatenArgs) {
  // Kartenstil-Module (`marker.ts`, `zonenStil.ts`) erzeugen MapLibre-`paint`-Werte und haben
  // keinen `useToken()`-Zugang; diese Ebene reicht den Token des aktiven Modus durch, statt ihn aus
  // `document.documentElement` zu raten.
  const { token } = theme.useToken();
  const istSnapshot = quelle.typ === 'snapshot';
  const liveAn = !istSnapshot;
  const snapshotId = quelle.typ === 'snapshot' ? quelle.id : undefined;

  const snapQuery = useQuery({
    queryKey: einsatzKeys.lageSnapshotDokument(einsatzId, snapshotId as number),
    queryFn: () => ladeLageSnapshot(einsatzId, snapshotId as number),
    enabled: snapshotId != null,
  });

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: liveAn,
  });
  // Die eigene Führungsstelle (LFH-1181, design.md D7) liest jeder mit dem Einsatz, ohne Modul-
  // Gate. Nur live: ein Lage-Snapshot kennt sie nicht, im Historien-Modus fehlt ihr Marker.
  const fuehrungsstelleQuery = useQuery({
    queryKey: einsatzKeys.fuehrungsstelle(einsatzId),
    queryFn: () => ladeFuehrungsstelle(einsatzId),
    enabled: liveAn,
  });
  const fuehrungsstelleRoh = liveAn ? fuehrungsstelleQuery.data : undefined;
  // Modulgrenze der Kartenquellen (LFH-669, Spec `modul-freigabe`): eine Quelle eines fremden
  // Moduls läuft nur, wenn der Server das Modul freigibt — ohne bekannte Freigaben (Laden,
  // Fehler) gar nicht. Gesperrt ist kein Ausfall: ihre Rohdaten bleiben leer, auch mit Altstand
  // im Cache. Zonen, freie Zeichen und Führungskräfte gehören der Lagekarte selbst. Die Freigaben
  // sind Render-Kontext und laden auch im Historien-Modus (Ebenen-Zeilen „Betroffene"/„Betreuung").
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const freigaben = freigabenQuery.data;
  // Ausfall nur ohne verwertbaren Stand: scheitert ein Neuabruf, bleiben die alten Freigaben gültig.
  // Ohne Netz angehalten ohne Stand ist ebenso ein Ausfall (LLH-2376).
  const hasFreigabenError = ohneStand(freigabenQuery);
  const uhsFrei = liveAn && istKeyFreigegeben('unfallhilfsstellen', freigaben);
  const schaedenFrei = liveAn && istKeyFreigegeben('schaeden', freigaben);
  const einheitenFrei = liveAn && istKeyFreigegeben('einheiten', freigaben);
  const fahrzeugeFrei = liveAn && istKeyFreigegeben('fahrzeuge', freigaben);
  const abschnitteFrei = liveAn && istKeyFreigegeben('einsatzabschnitte', freigaben);
  const gebieteFrei = liveAn && istKeyFreigegeben('gefahrenzonen', freigaben);
  const lageMeldungenFrei = liveAn && istKeyFreigegeben('lagemeldungen', freigaben);
  const rueckmeldungenFrei = liveAn && istKeyFreigegeben('meldungen', freigaben);

  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: uhsFrei,
  });
  const schaedenQuery = useQuery({
    // Marker-Projektion statt Volltextliste (LFH-931, Spec `listen-projektion`).
    queryKey: einsatzKeys.schadenMarker(einsatzId),
    queryFn: () => listeSchadenMarker(einsatzId),
    enabled: schaedenFrei,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: fahrzeugeFrei,
  });
  // Nur für den FMS-Anker im Paneel „Ausgewählt“: ein Sprechwunsch ist gelb (Spec `statusrollen`).
  const fahrzeugStatiQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
    enabled: fahrzeugeFrei,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei,
  });
  const zonenQuery = useQuery({
    queryKey: einsatzKeys.zonen(einsatzId),
    queryFn: () => listeZonen(einsatzId),
    enabled: liveAn,
  });
  const freieZeichenQuery = useQuery({
    queryKey: einsatzKeys.freieZeichen(einsatzId),
    queryFn: () => listeFreieZeichen(einsatzId),
    enabled: liveAn,
  });
  const gebieteQuery = useQuery({
    queryKey: einsatzKeys.gefahrengebiete(einsatzId),
    queryFn: () => ladeGefahrengebiete(einsatzId),
    enabled: gebieteFrei,
  });
  const lageMeldungenQuery = useQuery({
    queryKey: einsatzKeys.lagemeldungen(einsatzId),
    queryFn: () => listeLageMeldungen(einsatzId),
    enabled: lageMeldungenFrei,
  });
  // Letzte Rückmeldung je Einheit für das Paneel „Ausgewählt". Nur live: der gesicherte Stand trägt
  // keine Rückmeldungen, eine heutige Meldung neben einem eingefrorenen Lagebild wäre falsch.
  const rueckmeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: rueckmeldungenFrei,
  });
  const fkQuery = useQuery({
    queryKey: einsatzKeys.fuehrungskraefte(einsatzId),
    queryFn: () => listeFuehrungskraefte(einsatzId),
    enabled: liveAn,
  });
  // Ebene „Betroffene": die Zugriffsgrenze ist diese Query, nicht der Schalter
  // (`personenEbene.ts`). Sie läuft erst, wenn die Freigaben feststehen und das Modul „Personen"
  // frei ist; ein 403 kippt danach auf „gesperrt". Der Key ist der argumentlose
  // Bestands-Accessor, dasselbe Fach wie Personenseite, Dashboard, Chat und Palette, live
  // invalidiert vom `person`-Event (nur an Leser mit „Personen", `crates/lifeline-fachmodule/src/live/mod.rs`).
  const personenVorab = personenZugriffVon({
    istSnapshot,
    modul: PERSONEN_MODUL,
    freigaben,
    abgelehnt: false,
  });
  const personenQuery = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
    enabled: personenVorab === 'frei',
  });
  const personenZugriff = personenZugriffVon({
    istSnapshot,
    modul: PERSONEN_MODUL,
    freigaben,
    abgelehnt: personenQuery.error instanceof ApiError && personenQuery.error.status === 403,
  });
  // Nur bei freiem Modul: ein 403 ist „gesperrt" (Zustand der Zeile), kein Ausfall.
  const hasPersonenError = personenZugriff === 'frei' && ausfall(personenQuery);
  // Ebene „Betreuungsstellen": dieselbe Grenze wie bei „Betroffene"; ein 403 kippt auf „gesperrt",
  // nie auf einen Quellenfehler. Das Fach ist die Übersicht der Modulseite
  // (`einsatzKeys.betreuung`), live invalidiert vom `betreuung`-Event, das nur Leser mit Modulrecht
  // bekommen. Im Historien-Modus kommen die Stellen aus dem Dokument.
  const betreuungVorab = betreuungZugriffVon({
    modul: BETREUUNG_MODUL,
    freigaben,
    abgelehnt: false,
  });
  const betreuungQuery = useQuery({
    queryKey: einsatzKeys.betreuung(einsatzId),
    queryFn: () => ladeBetreuung(einsatzId),
    enabled: liveAn && betreuungVorab === 'frei',
  });
  const betreuungZugriff = betreuungZugriffVon({
    modul: BETREUUNG_MODUL,
    freigaben,
    abgelehnt: betreuungQuery.error instanceof ApiError && betreuungQuery.error.status === 403,
  });
  // Nur bei freiem Modul: ein 403 ist „gesperrt", kein Ausfall.
  const hasBetreuungError = liveAn && betreuungZugriff === 'frei' && ausfall(betreuungQuery);
  // Evakuierungsbezirke (LLH-1034, eigenes Modul): dieselbe Grenze, eigenes Fach
  // (`einsatzKeys.evakuierung`, live über das `evakuierung`-Event). Die Bezirke beschriften die
  // Bezirksflächen und füllen den Zonen-Inspector; ihre Sammelstellen bilden die Ebene
  // „Sammelstellen“ (LLH-1393).
  const evakuierungVorab = betreuungZugriffVon({
    modul: EVAKUIERUNG_MODUL,
    freigaben,
    abgelehnt: false,
  });
  const evakuierungQuery = useQuery({
    queryKey: einsatzKeys.evakuierung(einsatzId),
    queryFn: () => ladeEvakuierung(einsatzId),
    enabled: liveAn && evakuierungVorab === 'frei',
  });
  const evakuierungZugriff = betreuungZugriffVon({
    modul: EVAKUIERUNG_MODUL,
    freigaben,
    abgelehnt: evakuierungQuery.error instanceof ApiError && evakuierungQuery.error.status === 403,
  });
  const hasEvakuierungError = liveAn && evakuierungZugriff === 'frei' && ausfall(evakuierungQuery);
  // Ebene „Bereitstellungsräume" (LLH-1107): dieselbe Grenze wie bei den Betreuungsstellen. Das
  // Fach ist die Liste der Modulseite (`einsatzKeys.br`, mit Belegung), live invalidiert vom
  // `bereitstellungsraum`-Event, das nur Leser mit Modulrecht bekommen. Im Historien-Modus kommen
  // die Räume aus dem Dokument.
  const brVorab = checkBrZugriff({ freigaben, abgelehnt: false });
  const brQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: liveAn && brVorab === 'frei',
  });
  const brZugriff = checkBrZugriff({
    freigaben,
    abgelehnt: brQuery.error instanceof ApiError && brQuery.error.status === 403,
  });
  // Nur bei freiem Modul: ein 403 ist „gesperrt", kein Ausfall.
  const hasBrError = liveAn && brZugriff === 'frei' && ausfall(brQuery);
  // Ebene „Tiere" (LLH-1123): dieselbe Grenze. Das Fach sind die schmalen Tiermarker
  // (`einsatzKeys.tierMarker`, LLH-2492), live invalidiert vom `tier`-Event, das nur Leser mit
  // Modulrecht bekommen; sie liegen im Lagebild ohne Netz, die Liste nicht. Im Historien-Modus kommen die Tiere aus dem Dokument.
  const tierVorab = checkTierZugriff({ freigaben, abgelehnt: false });
  const tierQuery = useQuery({
    queryKey: einsatzKeys.tierMarker(einsatzId),
    queryFn: () => listeTierMarker(einsatzId),
    enabled: liveAn && tierVorab === 'frei',
  });
  const tierZugriff = checkTierZugriff({
    freigaben,
    abgelehnt: tierQuery.error instanceof ApiError && tierQuery.error.status === 403,
  });
  // Nur bei freiem Modul: ein 403 ist „gesperrt", kein Ausfall.
  const hasTierError = liveAn && tierZugriff === 'frei' && ausfall(tierQuery);
  const orgQuery = useQuery({
    queryKey: globalKeys.organisation(),
    queryFn: ladeOrganisation,
    enabled: liveAn,
  });
  // Config + Einstellungen sind Render-Kontext (Style-Katalog, Basemap-Defaults), kein Teil des
  // Lagebilds → auch im Historien-Modus live.
  const configQuery = useQuery({ queryKey: globalKeys.karteConfig(), queryFn: ladeKarteConfig });
  const einstellungenQuery = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });

  // Effektive Rohquellen: im Snapshot-Modus die DTO-Listen aus dem Dokument, sonst die Live-Daten —
  // dieselbe Form, dieselben Ableiter.
  const snap = istSnapshot ? (snapQuery.data?.daten as SnapshotDaten | undefined) : undefined;
  const einsatz = istSnapshot ? snap?.einsatz : einsatzQuery.data;
  const uhsRoh = istSnapshot ? snap?.uhs : uhsFrei ? uhsQuery.data : undefined;
  const schaedenRoh = istSnapshot ? snap?.schaeden : schaedenFrei ? schaedenQuery.data : undefined;
  const einheitenRoh = istSnapshot
    ? snap?.einheiten
    : einheitenFrei
      ? einheitenQuery.data
      : undefined;
  const fahrzeugeRoh = istSnapshot
    ? snap?.fahrzeuge
    : fahrzeugeFrei
      ? fahrzeugeQuery.data
      : undefined;
  const abschnitteRoh = istSnapshot
    ? snap?.abschnitte
    : abschnitteFrei
      ? abschnitteQuery.data
      : undefined;
  const zonenRoh = istSnapshot ? snap?.zonen : zonenQuery.data;
  const freieZeichenRoh = istSnapshot ? snap?.freie_zeichen : freieZeichenQuery.data;
  const gebieteRoh = istSnapshot
    ? snap?.gefahrengebiete
    : gebieteFrei
      ? gebieteQuery.data
      : undefined;
  const lageMeldungenRoh = istSnapshot
    ? snap?.lagemeldungen
    : lageMeldungenFrei
      ? lageMeldungenQuery.data
      : undefined;
  const fkRoh = istSnapshot ? snap?.fuehrungskraefte : fkQuery.data;
  // Ohne Modulrecht leer, auch wenn ein früherer Abruf im Cache steht. Ein Fehler mit Daten ist
  // dagegen ein Stand (`offline/AGENTS.md`, LLH-1516): die Übersicht liegt im Lagebild ohne Netz,
  // und scheitert der Abruf an der Leitung, zeichnet die Karte den letzten Stand;
  // „Betreuungsstellen“ steht dann im Ausfall. Ein 403 sperrt über `betreuungZugriff`.
  const stellenRoh =
    betreuungZugriff !== 'frei'
      ? undefined
      : istSnapshot
        ? snap?.betreuungsstellen
        : betreuungQuery.data?.stellen;
  // Bezirke hinter der Grenze des Moduls Evakuierung: Bezeichnung und Räumungszustand beschriften
  // die Bezirksflächen, die jeder Karten-Leser sieht. Nach einem Fehler ebenso der letzte Stand,
  // „Evakuierungsbezirke“ im Ausfall.
  const bezirkeRoh =
    evakuierungZugriff !== 'frei'
      ? undefined
      : istSnapshot
        ? snap?.evakuierungsbezirke
        : evakuierungQuery.data?.bezirke;
  // Räume hinter derselben Grenze und nach derselben Regel (LLH-1318): letzter Stand nach einem
  // Fehler, „Bereitstellungsräume“ im Ausfall, ein 403 sperrt über `brZugriff`.
  const raeumeRoh =
    brZugriff !== 'frei' ? undefined : istSnapshot ? snap?.bereitstellungsraeume : brQuery.data;
  // Tiere ebenso. Sie liegen nicht im Lagebild ohne Netz, aber scheitert ein Neuabruf mitten in
  // der Sitzung, bleibt der letzte Stand stehen und „Tiere“ steht im Ausfall.
  const tiereRoh = tierZugriff !== 'frei' ? undefined : istSnapshot ? snap?.tiere : tierQuery.data;
  // Org-TZ-Default aus dem Dokument, nicht aus der Live-Query — sonst schriebe eine Org-Umbenennung
  // den historischen Stand um.
  const orgDefault = (istSnapshot ? snap?.org_default : orgQuery.data?.tz_organisation) ?? null;

  // Schreibsperre im Historien-Modus: hart `false` → alle UI-Schreibpfade (prop-gegatet) fallen weg.
  const darfSchreiben = istSnapshot ? false : darfImEinsatzSchreiben(einsatz, 'lagekarte');
  // Die Drohnenquelle zuschalten (LLH-2106): Leitungsaktion wie am Server (`EinsatzLeitungszugriff`),
  // im Stand-Modus nie.
  const darfDrohneSchalten = istSnapshot ? false : darfLeitungsaktion(einsatz, 'incident:sharing');

  // Ansichts-Filter (client-seitig): Objekte der aktiven Ansicht plus die ansichtslosen. `== null`
  // fängt `null` und das per skip_serializing_if weggelassene Feld.
  const zonen = useMemo(
    () => (zonenRoh ?? []).filter((z) => z.ansicht_id == null || z.ansicht_id === aktiveAnsichtId),
    [zonenRoh, aktiveAnsichtId],
  );
  const freieZeichen = useMemo(
    () =>
      (freieZeichenRoh ?? []).filter(
        (z) => z.ansicht_id == null || z.ansicht_id === aktiveAnsichtId,
      ),
    [freieZeichenRoh, aktiveAnsichtId],
  );

  const { verortet: basisVerortet, nichtVerortet: basisNichtVerortet } = useMemo(
    () => buildMarker(einsatz, uhsRoh ?? [], schaedenRoh ?? [], token, orgDefault),
    [einsatz, uhsRoh, schaedenRoh, token, orgDefault],
  );
  const stellen = useMemo(
    () => buildBetreuungMarker(stellenRoh ?? [], token, orgDefault),
    [stellenRoh, token, orgDefault],
  );
  // Die Stärke im Raum rechnet über die Einheitenliste; ohne sie (Modul Einheiten gesperrt, noch
  // nicht geladen) fehlt sie in der Beschriftung, statt zu klein dazustehen.
  const raeume = useMemo(
    () => buildBrMarker(raeumeRoh ?? [], einheitenRoh, token),
    [raeumeRoh, einheitenRoh, token],
  );
  const tiere = useMemo(() => buildTierMarker(tiereRoh ?? [], token), [tiereRoh, token]);
  const sammelstellen = useMemo(
    () => buildSammelstelleMarker(bezirkeRoh ?? [], token),
    [bezirkeRoh, token],
  );
  const fuehrungsstelleMarker = useMemo(
    () => buildFuehrungsstelleMarker(fuehrungsstelleRoh, token),
    [fuehrungsstelleRoh, token],
  );
  const verortet = useMemo(
    () => [
      ...basisVerortet,
      ...(fuehrungsstelleMarker ? [fuehrungsstelleMarker] : []),
      ...stellen.verortet,
      ...sammelstellen.verortet,
      ...raeume.verortet,
      ...tiere.verortet,
    ],
    [
      basisVerortet,
      fuehrungsstelleMarker,
      stellen.verortet,
      sammelstellen.verortet,
      raeume.verortet,
      tiere.verortet,
    ],
  );
  const nichtVerortet = useMemo(
    () => [
      ...basisNichtVerortet,
      ...stellen.nichtVerortet,
      ...sammelstellen.nichtVerortet,
      ...raeume.nichtVerortet,
      ...tiere.nichtVerortet,
    ],
    [
      basisNichtVerortet,
      stellen.nichtVerortet,
      sammelstellen.nichtVerortet,
      raeume.nichtVerortet,
      tiere.nichtVerortet,
    ],
  );

  // Alter automatischer Positionen (Helfer-App): live im Minutentakt, damit ein Ziel ohne neue
  // Daten blass wird; im Rückblick gegen den Stand des Snapshots, nicht gegen heute.
  const takt = useMinutenTakt();
  const positionsJetzt = istSnapshot ? (parseZeitpunkt(snap?.stand_at) ?? takt) : takt;
  const taktisch = useMemo(
    () =>
      buildTaktischeMarker(
        {
          einheiten: einheitenRoh ?? [],
          fahrzeuge: fahrzeugeRoh ?? [],
          fuehrungskraefte: fkRoh ?? [],
          orgDefault,
        },
        token,
        new Date(positionsJetzt),
      ),
    [einheitenRoh, fahrzeugeRoh, fkRoh, orgDefault, token, positionsJetzt],
  );

  const flaechen = useMemo(
    () =>
      (abschnitteRoh ?? []).flatMap((a) => {
        const poly = parsePolygon(a.flaeche_geojson);
        if (!poly) return [];
        const z = polygonZentroid(poly);
        if (!z) return [];
        return [
          {
            id: a.id,
            label: a.name,
            polygon: poly,
            tzMarker: buildAbschnittMarker(a, poly, z, orgDefault, token),
          },
        ];
      }),
    [abschnitteRoh, orgDefault, token],
  );

  const gebietWarnstufe = useMemo(() => {
    const m = new Map<number, Warnstufe>();
    (gebieteRoh ?? []).forEach((g) => m.set(g.id, g.hoechste_warnstufe));
    return m;
  }, [gebieteRoh]);

  // Gefahren je Gebiet, schwerste zuerst (LLH-2306). Ein älterer Lage-Snapshot kennt das Feld nicht:
  // dann keine Gefahr statt eines Absturzes.
  const gebietGefahren = useMemo(() => {
    const m = new Map<number, readonly Gefahrentyp[]>();
    (gebieteRoh ?? []).forEach((g) =>
      m.set(g.id, (g.gefahrentypen as Gefahrentyp[] | undefined) ?? []),
    );
    return m;
  }, [gebieteRoh]);

  const bezirkNachId = useMemo(() => {
    const m = new Map<number, NonNullable<typeof bezirkeRoh>[number]>();
    (bezirkeRoh ?? []).forEach((b) => m.set(b.id, b));
    return m;
  }, [bezirkeRoh]);

  // Beschriftungsplakette aus den Rollen des aktiven Modus.
  const plakette = useMemo(() => zonenPlakette(rollenwerte(token)), [token]);

  const zonenFeatures = useMemo<ZoneFeature[]>(
    () =>
      (zeigeZonen ? zonen : []).flatMap((z) => {
        const g = parseGeometry(z.geometrie);
        if (!g) return [];
        // Eine Ableitung der Stufe für beide Kanäle, damit Farbe und Beschriftung nicht
        // auseinanderlaufen (LFH-357). Den fehlenden Nachschlag behandeln sie absichtlich
        // verschieden: `ladt` hängt nicht an der Gebiets-Query, die Zone wird also auch ohne
        // Nachschlag gezeichnet. Die Farbe rundet dann vorsichtshalber auf `keine` (Alarm), der
        // Text nicht — „keine" wäre eine Behauptung über fehlende Daten.
        const gebietId = z.typ === 'gefahrengebiet' ? z.gefahrengebiet_id : null;
        const warnstufe = gebietId != null ? gebietWarnstufe.get(gebietId) : undefined;
        const gefahren = gebietId != null ? gebietGefahren.get(gebietId) : undefined;
        // Das Zeichen nur mit Nachschlag, wie das Wort in `zonenBeschriftung`.
        const gefahr = warnstufe != null ? gefahren?.[0] : undefined;
        const stil =
          gebietId != null
            ? gefahrengebietStil(warnstufe ?? 'keine', token)
            : zoneStil(z.typ, z.farbe);
        // Bezirksfläche: Name und Räumungszustand nur, wenn der Bezirk lesbar ist.
        const grundBeschriftung =
          z.typ === 'evakuierungsbezirk'
            ? bezirkBeschriftung(
                z.label,
                z.evakuierungsbezirk_id != null
                  ? (bezirkNachId.get(z.evakuierungsbezirk_id) ?? null)
                  : null,
              )
            : zonenBeschriftung(
                z.label,
                gebietId != null ? (warnstufe ?? 'unbekannt') : null,
                gefahren,
              );
        // Kreiszone (LLH-1043): der Radius steht hinter Name und Stufe.
        const kreis = kreisAusZone(z);
        const beschriftung = kreis
          ? kreisBeschriftung(grundBeschriftung, z.typ, kreis.radiusM)
          : grundBeschriftung;
        return [
          {
            id: z.id,
            geometrie: g,
            label: beschriftung,
            rohLabel: z.label,
            ...(gebietId != null ? { warnstufe: warnstufe ?? 'unbekannt' } : {}),
            ...(gefahr ? { gefahr } : {}),
            ...(kreis ? { kreis } : {}),
            typ: z.typ,
            stil,
            // Gefahrenzonen gestrichelt — reine Darstellung am Zonentyp.
            gestrichelt: z.typ === 'gefahrengebiet',
            plakette,
          },
        ];
      }),
    [zonen, zeigeZonen, gebietWarnstufe, gebietGefahren, bezirkNachId, token, plakette],
  );

  // Benannter Quellenkatalog (LFH-331): Query-Zustand → der Name, unter dem eine Einsatzkraft die
  // Quelle kennt. Im Callback gebaut, damit die Memoisierung an den `isError`-Booleans hängt statt
  // an einem Array mit neuer Identität.
  //
  // Nicht im Katalog: `organisation`, `karte/config`, `einstellungen` und die Rückmeldungen —
  // Render-Kontext, ihr Ausfall lässt kein Objekt verschwinden. `karte/config` hat mit dem
  // Basemap-Fallback schon einen eigenen sichtbaren Ausfallpfad in der Sidebar; `organisation`
  // liefert nur den TZ-Vorgabewert; `einstellungen` trägt Anzeigekonventionen. Die Rückmeldungen
  // hängen am Leserecht auf „Meldungen": ein 403 ist für Rollen ohne das Modul normal und stünde
  // sonst dauerhaft im Banner.
  //
  // Die live/snapshot-Weiche spiegelt `ladt`: im Historien-Modus ist das Dokument die eine Quelle.
  // Ausfall je Quelle: gescheitert oder ohne Netz angehalten ohne Stand (LLH-2376). Angehalten
  // meldet TanStack weder `isError` noch `isLoading`; die Karte zeichnete sonst ohne Marker, als
  // wäre die Lage ruhig. Als Booleans vorab, damit die Memoisierung an ihnen hängt.
  const snapAusfall = ausfall(snapQuery);
  const einsatzAusfall = ausfall(einsatzQuery);
  const fuehrungsstelleAusfall = ausfall(fuehrungsstelleQuery);
  const uhsAusfall = ausfall(uhsQuery);
  const schaedenAusfall = ausfall(schaedenQuery);
  const einheitenAusfall = ausfall(einheitenQuery);
  const fahrzeugeAusfall = ausfall(fahrzeugeQuery);
  const abschnitteAusfall = ausfall(abschnitteQuery);
  const zonenAusfall = ausfall(zonenQuery);
  const freieZeichenAusfall = ausfall(freieZeichenQuery);
  const gebieteAusfall = ausfall(gebieteQuery);
  const lageMeldungenAusfall = ausfall(lageMeldungenQuery);
  const fkAusfall = ausfall(fkQuery);
  const freigabenFest = freigabenQuery.isFetched || angehaltenOhneStand(freigabenQuery);
  const fehlerhafteQuellen = useMemo<string[]>(() => {
    if (istSnapshot) return snapAusfall ? ['Gesicherter Stand'] : [];
    // Ein gesperrtes Modul ist kein Ausfall (`…Frei`); ohne Freigaben fehlt dagegen jede
    // modulgebundene Quelle, das nennt „Berechtigungen" (sonst sähe eine leere Karte wie eine
    // ruhige Lage aus).
    const katalog: [string, boolean][] = [
      ['Berechtigungen', hasFreigabenError],
      ['Einsatzdaten', einsatzAusfall],
      // Die eigene Führungsstelle (LFH-1181) steht als Anker auf der Karte; ihr Ausfall ist einer.
      ['Führungsstelle', fuehrungsstelleAusfall],
      ['Unfallhilfsstellen', uhsFrei && uhsAusfall],
      ['Schäden', schaedenFrei && schaedenAusfall],
      ['Einheiten', einheitenFrei && einheitenAusfall],
      ['Fahrzeuge', fahrzeugeFrei && fahrzeugeAusfall],
      ['Einsatzabschnitte', abschnitteFrei && abschnitteAusfall],
      ['Zonen', zonenAusfall],
      ['Taktische Zeichen', freieZeichenAusfall],
      ['Gefahrengebiete', gebieteFrei && gebieteAusfall],
      ['Lagemeldungen', lageMeldungenFrei && lageMeldungenAusfall],
      ['Personal', fkAusfall],
      // Betreuungsstellen stehen in Kopfzahl und „Nicht verortet" wie die UHS, ihr Ausfall ist ein
      // Ausfall des Lagebilds. Ein 403 ist es nicht (`hasBetreuungError`).
      ['Betreuungsstellen', hasBetreuungError],
      // Ohne Bezirke stünden die Bezirksflächen ohne Namen und Räumung da (LLH-1034).
      ['Evakuierungsbezirke', hasEvakuierungError],
      // Räume ebenso (LLH-1107); ein 403 ist kein Ausfall (`hasBrError`).
      ['Bereitstellungsräume', hasBrError],
      // Tiere ebenso (LLH-1123); ein 403 ist kein Ausfall (`hasTierError`).
      ['Tiere', hasTierError],
      [QUELLE_BETROFFENE, hasPersonenError],
    ];
    return katalog.filter(([, kaputt]) => kaputt).map(([name]) => name);
  }, [
    istSnapshot,
    snapAusfall,
    hasFreigabenError,
    einsatzAusfall,
    fuehrungsstelleAusfall,
    uhsFrei,
    uhsAusfall,
    schaedenFrei,
    schaedenAusfall,
    einheitenFrei,
    einheitenAusfall,
    fahrzeugeFrei,
    fahrzeugeAusfall,
    abschnitteFrei,
    abschnitteAusfall,
    zonenAusfall,
    freieZeichenAusfall,
    gebieteFrei,
    gebieteAusfall,
    lageMeldungenFrei,
    lageMeldungenAusfall,
    fkAusfall,
    hasBetreuungError,
    hasEvakuierungError,
    hasBrError,
    hasTierError,
    hasPersonenError,
  ]);

  // Erneuter Abruf nur der gescheiterten Quellen. Pauschales Invalidieren träfe die gesunden Listen
  // und liefe im Historien-Modus gegen abgeschaltete Queries. Die Namen leben genau einmal, oben.
  const neuLaden = () => {
    for (const q of [
      snapQuery,
      freigabenQuery,
      einsatzQuery,
      uhsQuery,
      schaedenQuery,
      einheitenQuery,
      fahrzeugeQuery,
      abschnitteQuery,
      zonenQuery,
      freieZeichenQuery,
      gebieteQuery,
      lageMeldungenQuery,
      fkQuery,
    ]) {
      if (ausfall(q)) void q.refetch();
    }
    // Personen und Betreuung nur bei freiem Modul — ein 403 ist kein Ausfall und wird nicht
    // wiederholt.
    if (hasPersonenError) void personenQuery.refetch();
    if (hasBetreuungError) void betreuungQuery.refetch();
    if (hasEvakuierungError) void evakuierungQuery.refetch();
    if (hasBrError) void brQuery.refetch();
    if (hasTierError) void tierQuery.refetch();
  };

  const lageMeldungMarker = useMemo(
    () => buildLageMeldungMarker(lageMeldungenRoh ?? [], token),
    [lageMeldungenRoh, token],
  );

  // Eigene Begriffe der Organisation beschriften Zeichen ohne Bezeichnung mit (LLH-2579).
  const orgWortkatalog = useOrgWortkatalog();
  const freieZeichenMarker = useMemo(
    () => buildFreieZeichenMarker(freieZeichen, token, orgWortkatalog),
    [freieZeichen, token, orgWortkatalog],
  );

  const alleVerortet = useMemo(
    () => [
      ...verortet,
      ...taktisch.verortet,
      ...flaechen.map((f) => f.tzMarker),
      ...lageMeldungMarker,
      ...freieZeichenMarker,
    ],
    [verortet, taktisch.verortet, flaechen, lageMeldungMarker, freieZeichenMarker],
  );

  // Betroffene als eigene Liste, nie in `alleVerortet`: das speist Startausschnitt und Kopfzahl
  // „verortet", die weder vom Schalter noch vom Modulrecht abhängen sollen. Nach einem Fehler `[]`
  // statt der stehengebliebenen Altdaten.
  const personenDaten =
    personenZugriff === 'frei' && !personenQuery.isError ? personenQuery.data : undefined;
  // Abgeschlossene Patienten stehen nicht auf der Lagekarte (LLH-1332, Spec
  // `lagekarte-betroffene`); die Kartenansicht der Betroffenen folgt dagegen ihrem Schalter.
  const personenKarte = useMemo(
    () => (personenDaten ? personenMarker(ohneAbgeschlossene(personenDaten), token) : null),
    [personenDaten, token],
  );
  const personenVerortet = useMemo(() => personenKarte?.marker ?? [], [personenKarte]);
  // Ohne Netz liegen die Fundorte nicht vor (LFH-1095): die Ebene zählt dann nicht.
  const personenNichtGeladen = (personenKarte?.nichtGeladen ?? 0) > 0;

  const nichtVerortetAlle = useMemo(
    () => [
      ...nichtVerortet,
      ...taktisch.nichtVerortet,
      ...(abschnitteRoh ?? [])
        .filter((a) => !a.flaeche_geojson)
        .map((a) => ({ typ: 'abschnitt' as const, id: a.id, label: a.name })),
    ],
    [nichtVerortet, taktisch.nichtVerortet, abschnitteRoh],
  );
  // Abschnitte ohne Fläche als Auswahl der Objektliste (LLH-1033): Inspector ohne Ort, Fokus.
  const abschnitteOhneFlaeche = useMemo(
    () =>
      (abschnitteRoh ?? [])
        .filter((a) => !a.flaeche_geojson)
        .map((a) => abschnittOhneFlaeche(a, orgDefault)),
    [abschnitteRoh, orgDefault],
  );

  return {
    abschnitteOhneFlaeche,
    // Rohdaten-/Status-Durchreichungen (für Ladegate, Basemap/Fachebenen-Hooks, Panels).
    einsatz,
    darfSchreiben,
    darfDrohneSchalten,
    // Ladegate spiegelt die aktive Quelle: im Snapshot-Modus die Dokument-Query (eine abgeschaltete
    // Live-Query meldet isLoading=false → sonst „fertig" bei leerem Dokument, Marker-Pop-in).
    ladt: istSnapshot ? snapQuery.isLoading : einsatzQuery.isLoading || configQuery.isLoading,
    // Stehen alle Quellen der Marker fest (geladen oder gescheitert)? Die Startansicht
    // (`startAnsicht.ts`) braucht das vollständige Bild; `ladt` hängt nur an Einsatz und Config.
    // Ohne Netz angehaltene Freigaben ohne Stand stehen fest wie gescheiterte (LLH-2376).
    markerLaden: istSnapshot
      ? // Auch im Rückblick hängen Stellen und Sammelstellen an den Freigaben (LLH-1393).
        snapQuery.isLoading || !freigabenFest
      : einsatzQuery.isLoading ||
        uhsQuery.isLoading ||
        schaedenQuery.isLoading ||
        einheitenQuery.isLoading ||
        fahrzeugeQuery.isLoading ||
        abschnitteQuery.isLoading ||
        freieZeichenQuery.isLoading ||
        lageMeldungenQuery.isLoading ||
        fkQuery.isLoading ||
        // Vor feststehenden Freigaben weiß niemand, welche Quellen kommen (UHS, Schäden, Stellen
        // speisen den Startausschnitt).
        !freigabenFest ||
        betreuungQuery.isLoading ||
        // Die Sammelstellen (LLH-1393) speisen ihn ebenso.
        evakuierungQuery.isLoading ||
        brQuery.isLoading ||
        tierQuery.isLoading,
    // Datenstand der Karte (LFH-723): der älteste geladene Teil der Live-Ebenen, wie beim
    // Meldebild. Im Snapshot-Modus keiner — dort nennt der Historien-Banner den Stand, und eine
    // Uhrzeit daneben widerspräche ihm.
    datenstand: istSnapshot
      ? undefined
      : // Nur, was die Karte zeigt: eine gesperrte Quelle trägt ihren Altstand im Cache weiter
        // (abgeschaltete Query), und der wäre sonst der „älteste" Stand (LFH-669).
        gemeinsamerDatenstand(
          einsatzQuery.dataUpdatedAt,
          uhsFrei ? uhsQuery.dataUpdatedAt : undefined,
          schaedenFrei ? schaedenQuery.dataUpdatedAt : undefined,
          einheitenFrei ? einheitenQuery.dataUpdatedAt : undefined,
          fahrzeugeFrei ? fahrzeugeQuery.dataUpdatedAt : undefined,
          abschnitteFrei ? abschnitteQuery.dataUpdatedAt : undefined,
          zonenQuery.dataUpdatedAt,
          freieZeichenQuery.dataUpdatedAt,
          lageMeldungenFrei ? lageMeldungenQuery.dataUpdatedAt : undefined,
          fkQuery.dataUpdatedAt,
          // Die Stellen zeichnen nach einem Fehler den letzten Stand (LLH-1516), sein Alter zählt.
          betreuungZugriff === 'frei' ? betreuungQuery.dataUpdatedAt : undefined,
          brZugriff === 'frei' ? brQuery.dataUpdatedAt : undefined,
          tierZugriff === 'frei' ? tierQuery.dataUpdatedAt : undefined,
          // Sammelstellen (LLH-1393) kommen aus der Bezirksliste.
          evakuierungZugriff === 'frei' ? evakuierungQuery.dataUpdatedAt : undefined,
        ),
    // Namen der Lagebild-Quellen, deren Abruf scheiterte (leer = vollständig). Die Kürzung für die
    // Anzeige ist Darstellung und liegt bei der Seite.
    fehlerhafteQuellen,
    /** Erneuter Abruf genau der gescheiterten Quellen. */
    neuLaden,
    config: configQuery.data,
    einstellungen: einstellungenQuery.data,
    einstellungenLaedt: einstellungenQuery.isLoading,
    // Ansichts-gefiltert: nur Objekte der aktiven Ansicht + ansichtslose.
    zonen,
    // Ungefiltert und ob die Liste feststeht: ein Deeplink auf eine Bezirksfläche muss sie auch in
    // einer anderen Ansicht finden und einen Auftrag ohne Treffer räumen können.
    zonenAlle: zonenRoh ?? [],
    zonenGeladen: istSnapshot ? !snapQuery.isLoading : zonenQuery.isFetched,
    // Stehen die Modulrechte fest? Der Platzier-Auftrag für eine Stelle wartet darauf.
    rechteBekannt: freigabenQuery.isFetched,
    gebiete: gebieteRoh ?? [],
    // Evakuierungsbezirke für den Zonen-Inspector — leer ohne Modulrecht.
    bezirke: bezirkeRoh ?? [],
    // Steht die Bezirksliste fest (geladen oder gescheitert)? Ein Zeichnen-Auftrag mit Bezirk
    // (LLH-1069) wartet darauf, statt den Bezirk beim Kaltstart als unbekannt zu verwerfen.
    bezirkeGeladen: istSnapshot ? !snapQuery.isLoading : evakuierungQuery.isFetched,
    // Modul Evakuierung frei? Der Inspector bietet Zuordnung und Sprung nur dann an (LLH-1034).
    // Zugleich die Grenze der Ebene „Sammelstellen“ (LLH-1393).
    evakuierungZugriff,
    // Ansichts-gefilterte freie Zeichen für den Inspector-Lookup.
    freieZeichen,
    // Rohlisten für das Datenraster im Paneel „Ausgewählt": die Marker tragen nur Name/Ort/Zeichen,
    // Stärke, Abschnitt oder Status stehen allein im DTO. Im Historien-Modus der eingefrorene
    // Stand.
    rohdaten: {
      einheiten: einheitenRoh ?? [],
      fahrzeuge: fahrzeugeRoh ?? [],
      fuehrungskraefte: fkRoh ?? [],
      uhs: uhsRoh ?? [],
      schaeden: schaedenRoh ?? [],
      abschnitte: abschnitteRoh ?? [],
      betreuungsstellen: stellenRoh ?? [],
      bereitstellungsraeume: raeumeRoh ?? [],
      tiere: tiereRoh ?? [],
      bezirke: bezirkeRoh ?? [],
      fuehrungsstelle: fuehrungsstelleRoh ?? null,
      fahrzeugStati: fahrzeugStatiQuery.data,
      // Nur ein erfolgreicher Live-Abruf; nach Fehler bliebe `data` als stiller Altstand stehen.
      rueckmeldungen:
        !rueckmeldungenFrei || rueckmeldungenQuery.isError ? undefined : rueckmeldungenQuery.data,
    },
    // Abgeleitete Marker/Flächen/Zonen.
    verortet,
    flaechen,
    zonenFeatures,
    alleVerortet,
    nichtVerortetAlle,
    // Ebene „Betreuungsstellen": Zugriffszustand für die Zeile; die Marker stehen in
    // `verortet`/`alleVerortet`/`nichtVerortetAlle` wie die UHS.
    betreuungZugriff,
    // Ebene „Bereitstellungsräume" (LLH-1107): ebenso nur der Zugriffszustand.
    brZugriff,
    // Ebene „Tiere" (LLH-1123): ebenso nur der Zugriffszustand.
    tierZugriff,
    // Ebene „Betroffene": Zugriffszustand für Zeile/Legende, Marker getrennt.
    personenZugriff,
    personenVerortet,
    // Rohliste nur bei freiem Modul, für die Kennung der Rückmeldung „R-… verortet“ (LLH-1125).
    personen: personenDaten ?? LEER_PERSONEN,
    personenNichtGeladen,
    /**
     * Die Personenliste scheiterte bei freiem Modul (kein 403). Steht zugleich als
     * `QUELLE_BETROFFENE` in `fehlerhafteQuellen`; die Seite trennt beides, weil Personen weder
     * Kopfzahl noch „Nicht verortet" speisen.
     */
    hasPersonenError,
  };
}
