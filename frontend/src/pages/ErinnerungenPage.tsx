import { IconChevronHoch, IconKreuz, IconPlus } from '../icons';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Alert, App, Breadcrumb, Button, Spin } from 'antd';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeOffeneMeldungen } from '../api/meldungen';
import { listeOffeneAuftraege } from '../api/auftraege';
import { bezugTraeger, isFaelligUngetragen } from '../erinnerung/amBezug';
import Filterhinweis from '../components/instrument/Filterhinweis';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { einsatzKeys } from '../api/queryKeys';
import { ApiError } from '../api/client';
import {
  ERINNERUNGEN_SEITE,
  erinnerungCursor,
  ladeErinnerungKennzahlen,
  legeErinnerungAn,
  listeAbgeschlosseneErinnerungen,
  listeOffeneErinnerungen,
  oeffneErinnerung,
} from '../api/erinnerungen';
import { useAuth } from '../auth/AuthContext';
import { saveErinnerungAbschlussOfflineCapable } from '../offline/schreiben';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';
import type { AbschlussCursor } from '../api/meldungen';
import type { Erinnerung, NeueErinnerung } from '../api/types';
import { GRUPPE_ORDNUNG, faelligGruppe, type FaelligGruppe } from '../kommunikation';
import { ERINNERUNG_GRUPPE_LABEL, istFaellig } from '../erinnerung/erinnerungZustand';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import ErinnerungListe from '../erinnerung/ErinnerungListe';
import ErinnerungFormular from '../erinnerung/ErinnerungFormular';
import EinsatzSeite from '../components/EinsatzSeite';
import {
  Augenbraue,
  Paneel,
  Segmentleiste,
  Stapel,
  Textstufe,
  useRollen,
} from '../components/instrument';
import type { Speicherung } from '../components/Erfassung';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { GewanderteGruende } from '../components/GewanderteGruende';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { freigabeVon, modulName } from '../einsatz/modulRegistry';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import ZumKopfKnopf from '../components/ZumKopfKnopf';
import {
  LISTEN_MAX_SEITEN,
  kopfVerlassen,
  useKopfBeimVerlassen,
  zumKopf,
} from '../components/listenFenster';
import { flaeche } from '../theme/tokens';
import {
  ERINNERUNGEN_NUR_ERLAUBT,
  OFFEN_ABGESCHLOSSEN_ERLAUBT,
  type OffenAbgeschlossen,
} from '../routing/deeplinks';
import { useAdressWahl, useAdressWert } from '../routing/useAdressWert';
import { SeitenFehler, SeitenSkeleton, SeitenStandVeraltet } from '../components/SeitenZustand';
import { segmentLabel } from '../anzeige/anzahl';

export default function ErinnerungenPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { token } = useRollen();

  // Die Ansicht ist Zustand der Adresse (LLH-1826): sie überlebt Weg und Zurück.
  const [ansicht, setAnsicht] = useAdressWert('sicht', OFFEN_ABGESCHLOSSEN_ERLAUBT, 'offen');
  // `?nur=faellig` grenzt die offene Liste auf das ein, was der Zähler „fällig“ zählt (LLH-2428,
  // ADR-0161). Nur in der Sicht „Offen“; Sichtwechsel und Einzel-Deeplink löschen ihn.
  const [nur, setNur] = useAdressWahl('nur', ERINNERUNGEN_NUR_ERLAUBT);
  const eingrenzung = ansicht === 'offen' ? nur : undefined;
  const selectAnsicht = (neu: OffenAbgeschlossen) => {
    setAnsicht(neu);
    setNur(undefined);
  };
  // Inline-Anlegen-Formular: per Kopf-Button auf-/zugeklappt, kein Drawer.
  const [formOffen, setFormOffen] = useState(false);
  // Sprung `?erinnerung=` (LLH-1429): die angesprungene Karte, die noch ins Bild zu rollende und
  // die gesuchte, die nicht unter den offenen steht.
  const [hervorgehobenId, setHervorgehobenId] = useState<number | null>(null);
  const [scrollZiel, setScrollZiel] = useState<number | null>(null);
  const [sucheErinnerung, setSucheErinnerung] = useState<number | null>(null);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Offene ungeblättert, abgeschlossene seitenweise erst in ihrer Ansicht, Zahlen aus einem
  // eigenen Abruf (LFH-940, design.md D7). Ordnung der abgeschlossenen am Server: zuletzt
  // abgeschlossen zuerst.
  const offeneQuery = useQuery({
    queryKey: einsatzKeys.erinnerungenPhase(einsatzId, 'offen'),
    queryFn: () => listeOffeneErinnerungen(einsatzId),
  });
  /*
   * Der Zähler lässt automatische Fristen aus, die ihr offener Bezug selbst zeigt (LLH-1908,
   * `src/AGENTS.md`, „Automatische Fristen stehen am Bezug“). Für dieselbe Menge braucht die Seite
   * unter `?nur=faellig` die Freigaben und die offenen Meldungen und Aufträge, mit den Schlüsseln
   * der Modulseiten (ein Abruf, ein Cache). Ohne `nur` lädt sie nichts davon.
   */
  const mitBezug = eingrenzung === 'faellig';
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: mitBezug,
  });
  const meldungenFrei = freigabeVon('meldungen', freigabenQuery.data);
  const auftraegeFrei = freigabeVon('auftraege', freigabenQuery.data);
  const bezugMeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
    queryFn: () => listeOffeneMeldungen(einsatzId),
    enabled: mitBezug && meldungenFrei === true,
  });
  const bezugAuftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle'),
    queryFn: () => listeOffeneAuftraege(einsatzId),
    enabled: mitBezug && auftraegeFrei === true,
  });
  const kennzahlenQuery = useQuery({
    queryKey: einsatzKeys.erinnerungKennzahlen(einsatzId),
    queryFn: () => ladeErinnerungKennzahlen(einsatzId),
  });
  const abgeschlosseneQuery = useInfiniteQuery({
    queryKey: einsatzKeys.erinnerungenPhase(einsatzId, 'abgeschlossen'),
    queryFn: ({ pageParam }) => listeAbgeschlosseneErinnerungen(einsatzId, pageParam),
    initialPageParam: undefined as AbschlussCursor | undefined,
    // Seitenfenster (LLH-1687, `components/listenFenster.ts`): ein Live-Ereignis lädt höchstens
    // so viele Seiten neu, wie im Fenster liegen.
    maxPages: LISTEN_MAX_SEITEN,
    getNextPageParam: (letzte) =>
      letzte.length < ERINNERUNGEN_SEITE ? undefined : erinnerungCursor(letzte[letzte.length - 1]),
    // Auch für einen Sprung auf eine Erinnerung, die nicht unter den offenen steht.
    enabled: ansicht === 'abgeschlossen' || sucheErinnerung != null,
  });
  const abgeschlossene = useMemo(() => {
    const gesehen = new Set<number>();
    return (abgeschlosseneQuery.data?.pages ?? []).flat().filter((e) => {
      if (gesehen.has(e.id)) return false;
      gesehen.add(e.id);
      return true;
    });
  }, [abgeschlosseneQuery.data]);
  // Ohne Kopf im Fenster (LLH-1687) ist die geladene Zahl keine Position mehr: dann endet „Ältere
  // laden“ allein an `hasNextPage`, und die Zeile nennt keine Gesamtzahl.
  const abgeschlossenSchluessel = einsatzKeys.erinnerungenPhase(einsatzId, 'abgeschlossen');
  const ohneKopf = kopfVerlassen(abgeschlosseneQuery.data);
  useKopfBeimVerlassen(abgeschlossenSchluessel, ansicht === 'abgeschlossen');

  /*
   * Sprung `?erinnerung=<id>` (LLH-1429, Spec `deeplink-hervorhebung`, `frontend/AGENTS.md`
   * „Deeplink-Muster“): steht die Erinnerung unter den offenen, zeigt die Seite die Offen-Ansicht,
   * sonst sucht sie in der geladenen Seite der abgeschlossenen. Gefunden, rollt die Karte einmal
   * ins Bild und bleibt hervorgehoben; eine unbekannte Kennung ändert nichts an der Ansicht. Kein
   * Blättern bis zur Erinnerung. Der Parameter wird geräumt (`useQueryParamSelektion`). Erst wenn
   * auch der Einsatz da ist: vorher steht statt der Karten der Ladekreis.
   *
   * Fehlt sie unter den offenen und in der vollständig geladenen Liste der abgeschlossenen, gibt es
   * sie nicht (mehr): dann steht über der Liste die Hinweisleiste (LLH-1827). Hat die Liste weitere
   * Seiten oder scheitert ihr Abruf, ist das nicht entschieden, und die Suche endet still.
   */
  const springeZu = useCallback(
    (eid: number, ziel: 'offen' | 'abgeschlossen') => {
      setAnsicht(ziel);
      setHervorgehobenId(eid);
      setScrollZiel(eid);
    },
    [setAnsicht],
  );
  const deeplinkHinweis = useQueryParamSelektion(
    'erinnerung',
    deeplinkStand([offeneQuery, einsatzQuery]),
    (eid) => {
      setNur(undefined);
      if ((offeneQuery.data ?? []).some((e) => e.id === eid)) {
        setSucheErinnerung(null);
        springeZu(eid, 'offen');
      } else {
        setSucheErinnerung(eid);
      }
    },
  );
  const { melde: meldeUnbekannt } = deeplinkHinweis;
  const abgeschlosseneVollstaendig =
    abgeschlosseneQuery.isSuccess && !abgeschlosseneQuery.hasNextPage;
  // Erst entscheiden, wenn die abgeschlossenen frisch stehen, sonst entschiede ein alter Stand.
  const abgeschlosseneBereit = abgeschlosseneQuery.isFetched && !abgeschlosseneQuery.isFetching;
  useEffect(() => {
    if (sucheErinnerung == null || !abgeschlosseneBereit) return;
    // Ohne Kopf im Fenster (LLH-1687) läge eine eben erledigte Erinnerung außerhalb: erst den Kopf
    // holen, dann sucht der nächste Lauf darin. Scheitert der Abruf, endet die Suche still wie bei
    // einer unbekannten Kennung.
    if (ohneKopf) {
      void zumKopf(qc, einsatzKeys.erinnerungenPhase(einsatzId, 'abgeschlossen'), () =>
        listeAbgeschlosseneErinnerungen(einsatzId),
      ).then((ersetzt) => {
        if (!ersetzt) setSucheErinnerung(null);
      });
      return;
    }
    if (abgeschlossene.some((e) => e.id === sucheErinnerung)) {
      springeZu(sucheErinnerung, 'abgeschlossen');
    } else if (abgeschlosseneVollstaendig) {
      meldeUnbekannt(sucheErinnerung);
    }
    setSucheErinnerung(null);
  }, [
    sucheErinnerung,
    abgeschlosseneBereit,
    abgeschlossene,
    abgeschlosseneVollstaendig,
    ohneKopf,
    qc,
    einsatzId,
    meldeUnbekannt,
    springeZu,
  ]);
  // Einmal ins Bild rollen, sobald die Karte steht (nach dem Ansichtswechsel, den Daten oder dem
  // Ende der Eingrenzung: ein Einzel-Deeplink neben `?nur=` hebt sie erst im nächsten Zug auf).
  useEffect(() => {
    if (scrollZiel == null) return;
    const karte = document.querySelector(`[data-erinnerung-id="${scrollZiel}"]`);
    if (!karte) return;
    karte.scrollIntoView?.({ block: 'center' });
    setScrollZiel(null);
  }, [scrollZiel, ansicht, eingrenzung, offeneQuery.data, abgeschlossene, einsatzQuery.data]);

  /*
   * Die Betroffenen unter `?nur=faellig`: offen, fällig und nicht am offenen Bezug getragen, wie
   * `repo::faellige_offene` am Server. Solange Freigaben oder eine Bezugsliste laden, gilt die
   * Frist als getragen (sonst blitzte sie auf); scheitert ein Abruf, trägt das Modul nichts: eine
   * fällige Frist zu viel ist besser als eine verschwiegene.
   */
  // Ohne Stand und ohne Aussicht darauf: gescheitert, oder ohne Netz angehalten (`paused`).
  type BezugAbruf = Pick<UseQueryResult<unknown>, 'data' | 'isError' | 'isPending' | 'fetchStatus'>;
  const hasNoStand = (q: BezugAbruf) =>
    q.data === undefined && (q.isError || (q.isPending && q.fetchStatus === 'paused'));
  const bezugListe = <T extends { id: number }>(
    frei: boolean | undefined,
    q: BezugAbruf & { data: T[] | undefined },
  ) => {
    if (hasNoStand(freigabenQuery)) return null;
    if (frei === undefined) return undefined;
    if (!frei || hasNoStand(q)) return null;
    return q.data;
  };
  const traegt = bezugTraeger({
    meldungen: bezugListe(meldungenFrei, bezugMeldungenQuery),
    auftraege: bezugListe(auftraegeFrei, bezugAuftraegeQuery),
    abloesung: freigabeVon('abloesung', freigabenQuery.data) ?? !hasNoStand(freigabenQuery),
  });
  const offeneGezeigt = mitBezug
    ? (offeneQuery.data ?? []).filter((e) => isFaelligUngetragen(e, traegt))
    : (offeneQuery.data ?? []);
  // Genau ein Treffer: hervorgehoben und einmal je Ankunft in den Blick gerollt. Geprüft wird erst
  // mit vollständigem Stand; löst sich später ein Treffer, springt die Liste nicht.
  const isBezugLoading =
    (freigabenQuery.isPending && !hasNoStand(freigabenQuery)) ||
    (meldungenFrei === true && bezugMeldungenQuery.isPending && !hasNoStand(bezugMeldungenQuery)) ||
    (auftraegeFrei === true && bezugAuftraegeQuery.isPending && !hasNoStand(bezugAuftraegeQuery));
  const isTrefferReady =
    mitBezug && offeneQuery.isSuccess && einsatzQuery.isSuccess && !isBezugLoading;
  const einzelTreffer = isTrefferReady && offeneGezeigt.length === 1 ? offeneGezeigt[0].id : null;
  const { key: verlaufsEintrag } = useLocation();
  const ankunftGeprueft = useRef<string | null>(null);
  const [searchParams] = useSearchParams();
  const hasErinnerungLink = searchParams.has('erinnerung');
  useEffect(() => {
    // Ein Einzel-Deeplink daneben rollt selbst zu seiner Karte und hebt die Eingrenzung auf.
    if (hasErinnerungLink) return;
    if (!isTrefferReady || ankunftGeprueft.current === verlaufsEintrag) return;
    ankunftGeprueft.current = verlaufsEintrag;
    if (einzelTreffer != null && hervorgehobenId == null) setScrollZiel(einzelTreffer);
  }, [hasErinnerungLink, isTrefferReady, verlaufsEintrag, einzelTreffer, hervorgehobenId]);

  // „Heute fällig“ nach dem Kalendertag der Anzeigezone (LFH-692).
  const { konventionen } = useAnzeigeKonventionen();
  // Seitenuhr für „fällig“ (LLH-2491): ohne Netz kommt kein neues Flag vom Server.
  const jetzt = useMinutenTakt();
  const invalidiere = (eid: number) =>
    qc.invalidateQueries({ queryKey: einsatzKeys.erinnerungen(eid) });
  /**
   * Erledigt, Erübrigt und Rückgängig gibt es nur aus dem passenden Status (LLH-1874). Eine 422
   * heißt, dass eine andere Stelle oder das System (Auto-Frist) die Erinnerung inzwischen
   * umgeschaltet hat: neu laden, statt die veraltete Karte stehen zu lassen.
   */
  const ladeNachZustandsfehler = (fehler: unknown, eid: number) => {
    if (fehler instanceof ApiError && fehler.status === 422) void invalidiere(eid);
  };

  /*
   * Jede Handlung meldet ihre Ablehnung an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): Anlegen im Paneel, Erledigt und Erübrigt an der Karte (ein Speicher,
   * die zuletzt begonnene Aktion zählt), Rückgängig aus dem Toast im Seitenhinweis. Jede Aktion
   * trägt ihren Einsatz: die Route hat keinen `key`, eine Antwort nach einem Einsatzwechsel meldet
   * nicht am neuen Ort.
   */
  const kartenFehler = useZeilenFehler<number>();
  const [seitenFehler, setSeitenFehler] = useState<{ einsatzId: number; fehler: unknown } | null>(
    null,
  );
  const einsatzJetzt = useRef(einsatzId);
  useLayoutEffect(() => {
    einsatzJetzt.current = einsatzId;
  });
  const nochDa = (eid: number) => eid === einsatzJetzt.current;
  const { leere: leereKarten } = kartenFehler;
  useEffect(() => leereKarten(), [einsatzId, leereKarten]);
  // Titel jeder je gezeigten Karte: eine gewanderte steht oft in keiner geladenen Liste mehr.
  const titelJe = useRef(new Map<number, string>());
  useLayoutEffect(() => {
    for (const e of [...(offeneQuery.data ?? []), ...abgeschlossene]) {
      titelJe.current.set(e.id, e.titel);
    }
  }, [offeneQuery.data, abgeschlossene]);

  const anlegenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; daten: NeueErinnerung }) =>
      legeErinnerungAn(v.einsatzId, v.daten),
    // Das Inline-Formular bleibt nach dem Anlegen offen, damit die nächste Erinnerung ohne
    // Aufklappen folgt; ein Schließen unmountete es samt Serienzähler und Wertübernahme.
    onSuccess: (_daten, v) => {
      invalidiere(v.einsatzId);
      message.success('Erinnerung angelegt');
    },
  });
  // Nur das Anlegen DIESES Einsatzes gehört ins Paneel; eines aus dem vorigen hält es nicht.
  const diesesAnlegen = anlegenMutation.variables?.einsatzId === einsatzId;
  const anlegenSpeicherung: Speicherung = {
    error: diesesAnlegen ? anlegenMutation.error : null,
    isPending: diesesAnlegen && anlegenMutation.isPending,
    reset: anlegenMutation.reset,
  };
  // Zuklappen hängt das Formular aus; beim Aufklappen räumt die Erfassungshülle den alten Grund.
  /**
   * Der Rückweg beider Abschluss-Aktionen: „Erledigt" und „Erübrigt" schalten mit einem Klick
   * statt mit Rückfrage; `POST …/reminders/{eid}/reopen` räumt dafür alle drei Achsen (Status,
   * Vollzug, Quittung). Die nächste Rücknahme räumt den Grund der vorigen.
   */
  const oeffnenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; eid: number }) => oeffneErinnerung(v.einsatzId, v.eid),
    onMutate: () => setSeitenFehler(null),
    onSuccess: (_daten, v) => invalidiere(v.einsatzId),
    onError: (e, v) => {
      ladeNachZustandsfehler(e, v.einsatzId);
      if (nochDa(v.einsatzId)) setSeitenFehler({ einsatzId: v.einsatzId, fehler: e });
    },
  });
  /*
   * Erledigt und Erübrigt ohne Netz (LLH-2495, ADR-0166): vorgemerkt mit der Zeit des Klicks. Die
   * Karte bleibt unter „Offen“ und trägt den vorgemerkten Abschluss; ein Rückgängig gibt es dann
   * nicht, der Server kennt den Wechsel noch nicht. `networkMode: 'always'`, sonst hielte TanStack
   * die Mutation ohne Netz an, statt vorzumerken.
   */
  const { benutzer } = useAuth();
  const vorgemerkteAbschluesse = useVorgemerkteSchreibaktionen(
    benutzer?.id,
    einsatzId,
    'erinnerung_abschluss',
  );
  const vorgemerktJe = new Map(
    vorgemerkteAbschluesse.map((v) => [v.aktion.erinnerung_id, v.aktion.daten.ziel] as const),
  );
  const schliesseAb = (v: { einsatzId: number; eid: number }, ziel: 'erledigt' | 'quittiert') => {
    if (!benutzer) throw new Error('Nicht angemeldet');
    const titel = titelJe.current.get(v.eid) ?? '';
    return saveErinnerungAbschlussOfflineCapable(
      benutzer.id,
      v.einsatzId,
      { id: v.eid, titel },
      ziel,
    );
  };
  const erledigenMutation = useMutation({
    networkMode: 'always',
    mutationFn: (v: { einsatzId: number; eid: number }) => schliesseAb(v, 'erledigt'),
    onMutate: (v) => kartenFehler.beginne(v.eid),
    onSuccess: (ergebnis, v) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, 'Erinnerung erledigt'),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      invalidiere(v.einsatzId);
      zeigeRueckgaengig(message, 'Erinnerung erledigt', () => oeffnenMutation.mutate(v));
    },
    onError: (e, v) => {
      ladeNachZustandsfehler(e, v.einsatzId);
      if (nochDa(v.einsatzId)) kartenFehler.melde(v.eid, e, 'Erledigen fehlgeschlagen');
    },
  });
  const quittierenMutation = useMutation({
    networkMode: 'always',
    mutationFn: (v: { einsatzId: number; eid: number }) => schliesseAb(v, 'quittiert'),
    onMutate: (v) => kartenFehler.beginne(v.eid),
    onSuccess: (ergebnis, v) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, 'Erinnerung erübrigt'),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      invalidiere(v.einsatzId);
      zeigeRueckgaengig(message, 'Erinnerung erübrigt', () => oeffnenMutation.mutate(v));
    },
    onError: (e, v) => {
      ladeNachZustandsfehler(e, v.einsatzId);
      if (nochDa(v.einsatzId)) kartenFehler.melde(v.eid, e, 'Erübrigen fehlgeschlagen');
    },
  });

  if (einsatzQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return <Alert type="error" title="Einsatz nicht gefunden oder kein Zugriff" showIcon />;
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'erinnerungen');
  const offene = offeneQuery.data ?? [];
  /*
   * Zahlen nur aus einem echten Stand (LLH-1959, Muster LLH-1823 aus `MeldungenPage`): vor der
   * ersten Lieferung und nach einem gescheiterten Abruf ist die Menge unbekannt (`null`), nicht
   * leer. „0 offen“ oder „Offen (0)“ wäre dann eine falsche Aussage über die Lage. Ohne Kennzahlen
   * zählt die geladene Liste, die abgeschlossene nur, wenn sie vollständig im Client liegt.
   */
  const kennzahlen = kennzahlenQuery.data;
  const offenZahl: number | null = kennzahlen?.offen ?? (offeneQuery.data ? offene.length : null);
  const abgeschlossenZahl: number | null =
    kennzahlen?.abgeschlossen ??
    (abgeschlosseneQuery.data && !abgeschlosseneQuery.hasNextPage && !ohneKopf
      ? abgeschlossene.length
      : null);
  // Solange noch geladen wird, hält der Platzhalter die Breite der Meta; danach steht „—“ für eine
  // Zahl, die es nicht gibt. Ein ohne Netz angehaltener Abruf ohne Stand lädt nicht: er wartet auf
  // das Netz, bis dahin ist die Zahl unbekannt.
  const laedt = (q: { isPending: boolean; fetchStatus: string }) =>
    q.isPending && q.fetchStatus !== 'paused';
  const metaLaedt =
    offenZahl == null &&
    abgeschlossenZahl == null &&
    (laedt(offeneQuery) || laedt(kennzahlenQuery));
  const meta = metaLaedt
    ? undefined
    : `${offenZahl ?? '—'} offen · ${abgeschlossenZahl ?? '—'} abgeschlossen`;
  /*
   * Zustand der gezeigten Liste, Muster `ListeDetail`: die erste Lieferung läuft → Skelett; ein
   * Fehler ohne Bestand tritt an die Stelle der Liste („Erneut abrufen“); mit Bestand bleiben die
   * Karten stehen, darüber der Hinweis auf den alten Stand. Ohne Netz und ohne Stand wartet der
   * Abruf angehalten (`fetchStatus` `paused`): das ist ein Abruffehler, kein endloses Skelett.
   */
  const listenQuery = ansicht === 'offen' ? offeneQuery : abgeschlosseneQuery;
  const listenBestand = ansicht === 'offen' ? offene.length : abgeschlossene.length;
  const listenAngehalten = listenQuery.isPending && listenQuery.fetchStatus === 'paused';
  const listenZustand: 'laden' | 'fehler' | 'veraltet' | 'daten' = listenAngehalten
    ? 'fehler'
    : listenQuery.isPending
      ? 'laden'
      : listenQuery.isError
        ? listenBestand > 0
          ? 'veraltet'
          : 'fehler'
        : 'daten';
  const erneutAbrufen = () => void listenQuery.refetch();

  // Offen-Ansicht: nach Fälligkeit gruppieren, je Gruppe nach faellig_at aufsteigend.
  const offeneGruppen: { gruppe: FaelligGruppe; erinnerungen: Erinnerung[] }[] = GRUPPE_ORDNUNG.map(
    (gruppe) => ({
      gruppe,
      erinnerungen: offeneGezeigt
        .filter(
          (e) =>
            faelligGruppe(e.faellig_at, istFaellig(e, jetzt), konventionen.zeitzone) === gruppe,
        )
        .sort((a, b) => (a.faellig_at ?? '￿').localeCompare(b.faellig_at ?? '￿')),
    }),
  ).filter(({ erinnerungen }) => erinnerungen.length > 0);

  const listenProps = {
    darfSchreiben,
    onErledigen: (eid: number) => erledigenMutation.mutate({ einsatzId, eid }),
    onQuittieren: (eid: number) => quittierenMutation.mutate({ einsatzId, eid }),
    zeilenFehler: kartenFehler.grund,
    vorgemerkt: (eid: number) => vorgemerktJe.get(eid),
    // Die ausdrückliche Hervorhebung eines Deeplinks gewinnt vor dem einzigen Treffer.
    hervorgehobenId: hervorgehobenId ?? einzelTreffer,
  };
  /*
   * Steht die Karte eines Grundes in der gezeigten Ansicht nicht (Ansicht gewechselt, Karte
   * gewandert), hätte er keinen Ort mehr: dann steht er im Seitenhinweis, schließbar. Solange die
   * Ansicht noch lädt, hat kein Grund seinen Ort verloren.
   */
  const gezeigt = ansicht === 'offen' ? offeneGezeigt : abgeschlossene;
  const ansichtLaedt = ansicht === 'offen' ? offeneQuery.isPending : abgeschlosseneQuery.isPending;
  const gewanderte = ansichtLaedt
    ? []
    : kartenFehler.gemeldet().flatMap((eid) => {
        const grund = kartenFehler.grund(eid);
        if (grund == null || gezeigt.some((e) => e.id === eid)) return [];
        const titel = titelJe.current.get(eid);
        return [{ schluessel: eid, kennung: titel ? `„${titel}“` : undefined, grund }];
      });
  const rueckFehler = seitenFehler?.einsatzId === einsatzId ? seitenFehler.fehler : null;

  return (
    <EinsatzSeite
      titel={modulName('erinnerungen')}

      meta={meta}
      metaPlatzhalter="0 offen · 0 abgeschlossen"
      dataUpdatedAt={offeneQuery.dataUpdatedAt}
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (rueckFehler != null || gewanderte.length > 0) && (
          <Stapel abstand="sm">
            <SeitenHinweise
              fehler={rueckFehler}
              fehlerTitel="Nicht wieder geöffnet"
              fehlerFallback="Öffnen fehlgeschlagen"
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
            { title: modulName('erinnerungen') },
          ]}
        />
      }
      aktionen={
        darfSchreiben && (
          // Solange eine Erinnerung unterwegs ist, bleibt das Paneel offen: die Antwort braucht
          // ihren Ort (design.md D3).
          <Button
            type="primary"
            icon={formOffen ? <IconChevronHoch /> : <IconPlus />}
            disabled={formOffen && anlegenSpeicherung.isPending}
            onClick={() => setFormOffen(!formOffen)}
          >
            {formOffen ? 'Formular schließen' : 'Erinnerung anlegen'}
          </Button>
        )
      }
    >
      {darfSchreiben && formOffen && (
        <Paneel
          titel="Neue Erinnerung"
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
          {/* mutateAsync: die Erfassungshülle darf die Felder nur leeren, wenn die Erinnerung
              angekommen ist. */}
          <ErinnerungFormular
            einsatzId={einsatzId}
            card={false}
            senden={anlegenSpeicherung.isPending}
            onAnlegen={(daten) => anlegenMutation.mutateAsync({ einsatzId, daten })}
            speicherung={anlegenSpeicherung}
          />
        </Paneel>
      )}

      <DeeplinkHinweis lage={deeplinkHinweis} sache="Erinnerung" />
      <div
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
      </div>
      {eingrenzung && (
        <div style={{ marginBottom: token.margin }}>
          <Filterhinweis
            merkmale={['fällig']}
            onZuruecksetzen={() => setNur(undefined)}
            dinge="Erinnerungen"
          />
        </div>
      )}
      {listenZustand === 'veraltet' && (
        <div style={{ marginBottom: token.marginSM }}>
          <SeitenStandVeraltet onWiederholen={erneutAbrufen} />
        </div>
      )}
      {listenZustand === 'laden' ? (
        <SeitenSkeleton />
      ) : listenZustand === 'fehler' ? (
        <SeitenFehler
          text="Erinnerungen konnten nicht geladen werden"
          ursache={listenQuery.error}
          laedt={listenQuery.isFetching}
          onWiederholen={erneutAbrufen}
        />
      ) : ansicht === 'offen' ? (
        mitBezug && isBezugLoading && offeneGruppen.length === 0 ? (
          // Solange ein Bezug lädt, gilt seine Frist als getragen: „keine“ wäre voreilig.
          <SeitenSkeleton />
        ) : offeneGruppen.length === 0 ? (
          <ErinnerungListe
            erinnerungen={[]}
            ansicht="offen"
            leerTitel={eingrenzung ? 'Keine fälligen Erinnerungen' : undefined}
            {...listenProps}
          />
        ) : (
          <Stapel abstand="md">
            {offeneGruppen.map(({ gruppe, erinnerungen }) => (
              <Stapel key={gruppe} abstand="xs">
                <Augenbraue als="h2">
                  {ERINNERUNG_GRUPPE_LABEL[gruppe]} ({erinnerungen.length})
                </Augenbraue>
                <ErinnerungListe erinnerungen={erinnerungen} ansicht="offen" {...listenProps} />
              </Stapel>
            ))}
          </Stapel>
        )
      ) : (
        <>
          {kopfVerlassen(abgeschlosseneQuery.data) && (
            <ZumKopfKnopf
              schluessel={abgeschlossenSchluessel}
              ladeKopf={() => listeAbgeschlosseneErinnerungen(einsatzId)}
            />
          )}
          <ErinnerungListe erinnerungen={abgeschlossene} ansicht="abgeschlossen" {...listenProps} />
          {abgeschlosseneQuery.hasNextPage &&
            (ohneKopf ||
              kennzahlenQuery.data == null ||
              abgeschlossene.length < kennzahlenQuery.data.abgeschlossen) && (
              <div style={{ marginTop: token.margin }}>
                <Stapel abstand="xs" ausrichten="mitte">
                  <Button
                    onClick={() => void abgeschlosseneQuery.fetchNextPage()}
                    loading={abgeschlosseneQuery.isFetchingNextPage}
                  >
                    Ältere laden
                  </Button>
                  <Textstufe ton="gedaempft">
                    {abgeschlossene.length}
                    {!ohneKopf && abgeschlossenZahl != null && ` von ${abgeschlossenZahl}`} geladen
                  </Textstufe>
                </Stapel>
              </div>
            )}
        </>
      )}
    </EinsatzSeite>
  );
}
