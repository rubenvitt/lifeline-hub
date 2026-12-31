import { IconKlemmbrettListe, IconPlus } from '../icons';
import HauptPlatz from '../components/HauptPlatz';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { segmentLabel } from '../anzeige/anzahl';
import { App, Button, Input } from 'antd';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { einsatzKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';
import { useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import {
  AUFTRAEGE_SEITE,
  auftragAbschlussCursor,
  hebeAuf,
  ladeAuftrag,
  ladeAuftragKennzahlen,
  legeAuftragAn,
  listeAbgeschlosseneAuftraege,
  listeOffeneAuftraege,
  nimmAb,
  patcheAuftrag,
  quittiereEmpfaenger,
  setzeVollzug,
} from '../api/auftraege';
import type { AbschlussCursor } from '../api/meldungen';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import type { Auftrag, AuftragPatch, NeuerAuftrag } from '../api/types';
import {
  AUFTRAG_STATUS,
  GRUPPE_LABEL,
  GRUPPE_ORDNUNG,
  faelligGruppe,
  istAbgeschlossen,
  prioRang,
  type FaelligGruppe,
} from '../kommunikation';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { ersetzeAuftraege, findeAuftrag } from './auftragCache';
import AuftragErteilenDialog from './AuftragErteilenDialog';
import EmpfaengerFilter from './EmpfaengerFilter';
import {
  empfaengerFilterName,
  istEmpfaengerFilter,
  parseEmpfaengerFilter,
} from './empfaengerFilterKern';
import FilterBereich, { type GesetzteWahl } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import {
  AUFTRAEGE_NUR_ERLAUBT,
  AUFTRAEGE_SICHT_ERLAUBT,
  RICHTUNG_ERLAUBT,
  type AuftraegeSicht,
  type RichtungFilter,
} from '../routing/deeplinks';
import {
  useAdressSuche,
  useAdressText,
  useAdressWahl,
  useAdressWert,
} from '../routing/useAdressWert';
import Filterhinweis from '../components/instrument/Filterhinweis';
import { useSearchParams } from 'react-router';
import { Select } from '../components/Select';
import AuftragListenKarte from './AuftragListenKarte';
import AuftragDetail from './AuftragDetail';
import VollzugMeldenModal from './VollzugMeldenModal';
import AuftragAufhebenDialog from './AuftragAufhebenDialog';
import Bereichskopf from '../kommunikation/Bereichskopf';
import { FELD_KLASSE, Segmentleiste, useRollen } from '../components/instrument';
import { useZeilenFehler } from '../components/useZeilenFehler';
import ListeDetail, { type ListeDetailGruppen } from '../components/ListeDetail';
import {
  SeitenFehler,
  SeitenLeer,
  SeitenSkeleton,
  istNichtGefunden,
} from '../components/SeitenZustand';
import { FACHZEILE } from './fachzeile';
import { angehaltenOhneStand, isNichtGeladen } from '../api/abrufZustand';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import ZumKopfKnopf from '../components/ZumKopfKnopf';
import {
  LISTEN_MAX_SEITEN,
  kopfVerlassen,
  useKopfBeimVerlassen,
} from '../components/listenFenster';
import { serverJetzt } from '../offline/serveruhr';
import { useMinutenTakt } from '../components/useMinutenTakt';
import AuftragVerlauf from './AuftragVerlauf';
import { imVerlaufsFenster } from './auftragVerlaufKern';

/** Abgeschlossen nach der gemeinsamen Phasen-Semantik. */
function istAuftragAbgeschlossen(a: Auftrag): boolean {
  return istAbgeschlossen(AUFTRAG_STATUS[a.bearbeitungsstatus]?.phase ?? 'offen');
}

/** Offene Aufträge: nach Prio (sofort→dringend→normal), dann Frist (früheste zuerst). */
function vergleicheOffen(a: Auftrag, b: Auftrag): number {
  const prio = prioRang(a.prioritaet) - prioRang(b.prioritaet);
  if (prio !== 0) return prio;
  return (a.frist_at ?? '￿').localeCompare(b.frist_at ?? '￿');
}

export default function AuftraegeListe({
  einsatzId,
  darfSchreiben,
  isSichtbar = true,
  rechteGrund = null,
  onSeitenFehler,
  erteilenAngefordert = false,
  onErteilenAngenommen,
}: {
  einsatzId: number;
  darfSchreiben: boolean;
  /** Der Reiter bleibt verborgen montiert: Unten am Handy steht nur die Taste des sichtbaren. */
  isSichtbar?: boolean;
  /** Warum nicht geschrieben werden darf; steht an der gesperrten Startfläche (LLH-2640). */
  rechteGrund?: string | null;
  /**
   * Die Seite hat „Auftrag erteilen“ über die Adresse angefordert (`?neu=1`, Schnellaktion der
   * Sprungpalette). Die Liste öffnet den Dialog und quittiert mit `onErteilenAngenommen`.
   */
  erteilenAngefordert?: boolean;
  onErteilenAngenommen?: () => void;
  /**
   * Grund einer abgelehnten Rücknahme für den Hinweis der Seite, `null` räumt ihn. Rückgängig kommt
   * aus dem Toast, die Karte ist dann oft nicht mehr zu sehen (`frontend/AGENTS.md`, „Rückwege und
   * Fehler“).
   */
  onSeitenFehler?: (fehler: unknown) => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { benutzer } = useAuth();
  const { token } = useRollen();
  const isHandy = useHandyRahmen() !== null;

  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });

  // Ansicht und Filter sind Zustand der Adresse (LLH-1826, `frontend/AGENTS.md`, „Ansicht und
  // Filter gehören in die Adresse“). Die Befehle derselben Seite tragen `befehle_…`.
  const [ansicht, setAnsicht] = useAdressWert('sicht', AUFTRAEGE_SICHT_ERLAUBT, 'offen');
  const [richtungsKey, setRichtung] = useAdressWert('richtung', RICHTUNG_ERLAUBT, 'alle');
  const richtungFilter = richtungsKey === 'alle' ? undefined : richtungsKey;
  // `?nur=ueberfaellig` grenzt die offene Liste auf Aufträge über ihrer Frist ein (LLH-2428,
  // ADR-0161): dieselbe Regel wie der Modulzähler (`ist_ueberfaellig`), nicht die Tagesgruppe
  // „Überfällig“. Nur in der Sicht „Offen“; Sichtwechsel und Einzel-Deeplink löschen ihn.
  const [nur, setNur] = useAdressWahl('nur', AUFTRAEGE_NUR_ERLAUBT);
  const eingrenzung = ansicht === 'offen' ? nur : undefined;
  // Empfänger-Filter: kodiert als "abschnitt:<id>" bzw. "einheit:<id>" (`EmpfaengerFilter`).
  const [empfFilter, setEmpfFilter] = useAdressText('empf', istEmpfaengerFilter);
  const { abschnittId, einheitId } = parseEmpfaengerFilter(empfFilter);

  // Suche am Server (`q`, oxgob5gk D9): das Feld zeigt sofort, abgefragt wird entprellt.
  // Das Feld hält den Text, die Adresse (`q`) den entprellten Begriff, der an den Server geht.
  const [suchEingabe, setSuchEingabe] = useAdressSuche();
  const [searchParams] = useSearchParams();
  const suche = (searchParams.get('q') ?? '').trim();

  const empfaengerKey = empfFilter ?? 'alle';
  const filter = useMemo(
    () => ({ richtung: richtungFilter, abschnittId, einheitId, suche }),
    [richtungFilter, abschnittId, einheitId, suche],
  );

  // Offene und abgeschlossene Aufträge getrennt vom Server (LFH-1071, design.md D1/D5): die offenen
  // ungeblättert, die abgeschlossenen seitenweise und erst in ihrer Ansicht. Ohne Platzhalter
  // zeigte ein Filterwechsel für die Dauer des Requests „Keine Aufträge“.
  const phasenKey = (phase: 'offen' | 'abgeschlossen') =>
    einsatzKeys.auftraegePhase(einsatzId, phase, richtungsKey, empfaengerKey, suche);
  const offeneQuery = useQuery({
    queryKey: phasenKey('offen'),
    queryFn: () => listeOffeneAuftraege(einsatzId, filter),
    placeholderData: (prev) => prev,
  });
  // Zahlen über den ganzen Bestand aus einem eigenen Abruf (D3).
  const kennzahlenQuery = useQuery({
    queryKey: einsatzKeys.auftragKennzahlen(einsatzId, richtungsKey, empfaengerKey, suche),
    queryFn: () => ladeAuftragKennzahlen(einsatzId, filter),
    placeholderData: (prev) => prev,
  });
  // Ein Ereignis lädt nur die schon geladenen Seiten neu; die Cursor rechnet TanStack dabei aus
  // den frischen Seiten nach.
  const abgeschlosseneQuery = useInfiniteQuery({
    queryKey: phasenKey('abgeschlossen'),
    queryFn: ({ pageParam }) => listeAbgeschlosseneAuftraege(einsatzId, filter, pageParam),
    initialPageParam: undefined as AbschlussCursor | undefined,
    // Seitenfenster (LLH-1687, `components/listenFenster.ts`): ein Live-Ereignis lädt höchstens
    // so viele Seiten neu, wie im Fenster liegen.
    maxPages: LISTEN_MAX_SEITEN,
    getNextPageParam: (letzte) =>
      letzte.length < AUFTRAEGE_SEITE
        ? undefined
        : auftragAbschlussCursor(letzte[letzte.length - 1]),
    // Der Verlauf braucht die in den letzten 12 h abgeschlossenen (LLH-2360).
    enabled: ansicht !== 'offen',
    placeholderData: (prev) => prev,
  });

  /*
   * Wahl und Sprung (Muster „Liste + Detailpaneel“, Spec `liste-detail`): die Wahl hält diese
   * Komponente, `ListeDetail` wählt vor und meldet jede Wahl. Eine Wahl räumt die Markierung.
   *
   * Deeplink ?auftrag=<id> wählt den Auftrag und markiert ihn. Ansicht, Filter und Suche werden
   * zurückgesetzt, damit das Ziel sichtbar ist. Liegt er nicht in den offenen, holt das Board ihn
   * einzeln (D4) und zeigt ihn über der abgeschlossenen Liste, bis er in einer geladenen Seite
   * auftaucht. Jeder Deeplink zählt für sich, auch ein zweiter auf denselben Auftrag (`nr`).
   * Antwortet der Einzelabruf mit 404, gibt es den Auftrag nicht (mehr): dann steht über der Liste
   * der Hinweis (`DeeplinkHinweis`, LLH-1827), und nichts ist gewählt; eine Wahl schließt ihn.
   */
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [sprung, setSprung] = useState<{ id: number; nr: number } | null>(null);
  const [verlinkteId, setVerlinkteId] = useState<number | null>(null);
  // Zählt jeden Deeplink, unabhängig vom Sprung: eine Wahl von Hand räumt den Sprung, nicht die Zahl.
  const [deeplinkNr, setDeeplinkNr] = useState(0);
  const deeplinkHinweis = useQueryParamSelektion('auftrag', offeneQuery.isSuccess, (aid) => {
    setRichtung('alle');
    setEmpfFilter(undefined);
    setSuchEingabe('');
    setNur(undefined);
    const nr = deeplinkNr + 1;
    setDeeplinkNr(nr);
    setGewaehlt(aid);
    setSprung({ id: aid, nr });
    if ((offeneQuery.data ?? []).some((x) => x.id === aid)) {
      setAnsicht('offen');
      // Kein Einzelabruf mehr beobachten: er hinge sonst an jedem Ereignis mit.
      setVerlinkteId(null);
      return;
    }
    setVerlinkteId(aid);
  });
  const { melde: meldeUnbekannt, schliesse: schliesseHinweis } = deeplinkHinweis;
  const select = useCallback(
    (id: number | null) => {
      setGewaehlt(id);
      setSprung(null);
      schliesseHinweis();
    },
    [schliesseHinweis],
  );
  // Ein Wechsel der Ansicht löst die Wahl (Spec `liste-detail`, „Gewähltes Objekt entfällt“). Die
  // Ansicht steht in der Adresse und kommt erst mit der Navigation an (LLH-1826); bis dahin ruht
  // die Vorauswahl, sonst wählte sie noch in der alten Ansicht, und die Wahl entfiele danach.
  const [ansichtZiel, setAnsichtZiel] = useState<AuftraegeSicht | null>(null);
  if (ansichtZiel !== null && ansicht === ansichtZiel) setAnsichtZiel(null);
  const changeAnsicht = (neu: AuftraegeSicht) => {
    setAnsicht(neu);
    setNur(undefined);
    setAnsichtZiel(neu === ansicht ? null : neu);
    select(null);
  };
  const filterZuruecksetzen = () => {
    setNur(undefined);
    setRichtung('alle');
    setEmpfFilter(undefined);
    setSuchEingabe('');
  };
  const verlinkteQuery = useQuery({
    queryKey: einsatzKeys.auftragEinzeln(einsatzId, verlinkteId ?? 0),
    queryFn: () => ladeAuftrag(einsatzId, verlinkteId ?? 0),
    enabled: verlinkteId != null,
  });
  const verlinkte =
    verlinkteId != null && verlinkteQuery.data?.id === verlinkteId
      ? verlinkteQuery.data
      : undefined;
  const verlinkterFehlt = verlinkteQuery.isError && istNichtGefunden(verlinkteQuery.error);
  useEffect(() => {
    if (verlinkteId == null || !verlinkterFehlt) return;
    meldeUnbekannt(verlinkteId);
    setVerlinkteId(null);
    setGewaehlt((g) => (g === verlinkteId ? null : g));
    setSprung((s) => (s?.id === verlinkteId ? null : s));
  }, [verlinkteId, verlinkterFehlt, meldeUnbekannt]);
  // Die Ansicht folgt dem verlinkten Auftrag einmal je Deeplink, nicht jedem späteren Abgleich.
  const [angewandtNr, setAngewandtNr] = useState(0);
  useEffect(() => {
    if (!verlinkte || angewandtNr === deeplinkNr) return;
    setAngewandtNr(deeplinkNr);
    setAnsicht(istAuftragAbgeschlossen(verlinkte) ? 'abgeschlossen' : 'offen');
  }, [verlinkte, angewandtNr, deeplinkNr, setAnsicht]);

  // „Auftrag erteilen“ als Dialog mit Serie (Spec `auftraege-befehle`, „Erfassen per Dialog“).
  const [erteilenOffen, setErteilenOffen] = useState(false);

  /*
   * Jede Handlung meldet ihre Ablehnung an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): Anlegen im Dialog, Quittieren an der Empfängerzeile, Statuswechsel und
   * Abnahme im Detail über den Handlungen, Vollzug melden im Dialog. Die Gründe je Karte kommen aus den Callbacks
   * der Mutationen, nicht aus `mutation.variables` (`components/useZeilenFehler.ts`).
   */
  const kartenFehler = useZeilenFehler<number>();
  const quittierFehler = useZeilenFehler<number>();
  /*
   * Der Stand aus der jüngsten Antwort einer Handlung: schiebt sie den gewählten Auftrag aus der
   * Ansicht (Vollzug, Abnahme), zeigt das Detail diesen Stand statt des letzten Listenstands
   * (`ListeDetail`, `resolve`; Spec `liste-detail`, „Gewähltes Objekt entfällt“).
   */
  const [frisch, setFrisch] = useState<Auftrag | null>(null);
  const resolve = (id: number) => (frisch?.id === id ? frisch : undefined);
  const invalidiere = () => qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(einsatzId) });
  // Optimistische Updates treffen jede Form unter dem Prefix, nie die Kennzahlen (D5).
  const aendere = (fn: (a: Auftrag) => Auftrag) =>
    qc.setQueriesData<unknown>({ queryKey: einsatzKeys.auftraege(einsatzId) }, (alt: unknown) =>
      ersetzeAuftraege(alt, fn),
    );

  // Den Dialog schließt `onFertig` des Formulars; „Speichern und nächste“ hält ihn offen.
  const anlegenMutation = useMutation({
    mutationFn: (d: NeuerAuftrag) => legeAuftragAn(einsatzId, d),
    onSuccess: (neu) => {
      invalidiere();
      message.success('Auftrag erteilt');
      // Ein neuer Auftrag, der nicht überfällig ist, hebt `nur` auf (LLH-2476): sonst käme die
      // Bestätigung, aber keine Karte. Richtung, Empfänger und Suche bleiben.
      if (eingrenzung === 'ueberfaellig' && !neu.ist_ueberfaellig) setNur(undefined);
    },
  });
  const quittierenMutation = useMutation({
    mutationFn: ({ auftragId, empfaengerId }: { auftragId: number; empfaengerId: number }) =>
      quittiereEmpfaenger(einsatzId, auftragId, empfaengerId),
    onMutate: async ({ auftragId, empfaengerId }) => {
      quittierFehler.beginne(auftragId);
      const queryKey = einsatzKeys.auftraege(einsatzId);
      await qc.cancelQueries({ queryKey });
      const vorher = qc.getQueriesData<unknown>({ queryKey }).flatMap(([cacheKey, daten]) => {
        const auftrag = findeAuftrag(daten, auftragId);
        const empfaenger = auftrag?.empfaenger.find((eintrag) => eintrag.id === empfaengerId);
        return auftrag && empfaenger
          ? [
              {
                cacheKey,
                quittiertAnzahl: auftrag.quittiert_anzahl,
                istUeberfaellig: auftrag.ist_ueberfaellig,
                empfaenger,
              },
            ]
          : [];
      });
      // Vorläufig bis zur Antwort, nach der Serveruhr wie jeder gesendete Zeitpunkt (LFH-1031).
      const quittiertAt = serverJetzt().toISOString();
      aendere((auftrag) => {
        if (auftrag.id !== auftragId) return auftrag;
        const ziel = auftrag.empfaenger.find((empfaenger) => empfaenger.id === empfaengerId);
        if (!ziel || ziel.quittiert_at) return auftrag;
        const quittiertAnzahl = Math.min(auftrag.empfaenger_anzahl, auftrag.quittiert_anzahl + 1);
        return {
          ...auftrag,
          quittiert_anzahl: quittiertAnzahl,
          ist_ueberfaellig:
            quittiertAnzahl === auftrag.empfaenger_anzahl ? false : auftrag.ist_ueberfaellig,
          empfaenger: auftrag.empfaenger.map((empfaenger) =>
            empfaenger.id === empfaengerId
              ? {
                  ...empfaenger,
                  quittiert_at: quittiertAt,
                  quittiert_von_id: benutzer?.id ?? null,
                }
              : empfaenger,
          ),
        };
      });
      return { vorher, quittiertAt };
    },
    onSuccess: (serverStand) => {
      setFrisch(serverStand);
      aendere((auftrag) => (auftrag.id === serverStand.id ? serverStand : auftrag));
      message.success('Empfang quittiert');
    },
    onError: (e, variablen, kontext) => {
      for (const stand of kontext?.vorher ?? []) {
        qc.setQueryData<unknown>(stand.cacheKey, (aktuell: unknown) =>
          ersetzeAuftraege(aktuell, (auftrag) => {
            if (auftrag.id !== variablen.auftragId) return auftrag;
            const ziel = auftrag.empfaenger.find(
              (empfaenger) => empfaenger.id === variablen.empfaengerId,
            );
            // Ein inzwischen neuerer Stand darf nicht durch den fehlgeschlagenen Request
            // überschrieben werden. Zurückgerollt wird nur unser eigener Optimismus.
            if (!ziel || ziel.quittiert_at !== kontext?.quittiertAt) return auftrag;
            return {
              ...auftrag,
              quittiert_anzahl: stand.quittiertAnzahl,
              ist_ueberfaellig: stand.istUeberfaellig,
              empfaenger: auftrag.empfaenger.map((empfaenger) =>
                empfaenger.id === variablen.empfaengerId ? stand.empfaenger : empfaenger,
              ),
            };
          }),
        );
      }
      quittierFehler.melde(variablen.auftragId, e, 'Quittieren fehlgeschlagen');
    },
    onSettled: invalidiere,
  });
  const [vollzugFuer, setVollzugFuer] = useState<number | null>(null);
  /**
   * Der Rückgängig-Toast erscheint nur bei `in_arbeit`: „Vollzogen" geht ins ETB (append-only) und
   * ist über diese Achse nicht rücknehmbar — ein Knopf dafür liefe in ein 422. Fortschalten,
   * Rücknahme und „Vollzogen“ haben je eine Mutation, weil ihr Fehler an verschiedenen Orten steht:
   * an der Karte, im Seitenhinweis, im Dialog.
   */
  // „Heute fällig“ nach dem Kalendertag der Anzeigezone (LFH-692).
  const { konventionen } = useAnzeigeKonventionen();
  // Die nächste Rücknahme räumt den Grund der vorigen.
  const ruecknahmeMutation = useMutation({
    mutationFn: (auftragId: number) => setzeVollzug(einsatzId, auftragId, 'offen'),
    onMutate: () => onSeitenFehler?.(null),
    onSuccess: (stand) => {
      setFrisch(stand);
      invalidiere();
    },
    onError: (e) => onSeitenFehler?.(e),
  });
  const inArbeitMutation = useMutation({
    mutationFn: (auftragId: number) => setzeVollzug(einsatzId, auftragId, 'in_arbeit'),
    onMutate: (auftragId) => kartenFehler.beginne(auftragId),
    onSuccess: (stand, auftragId) => {
      setFrisch(stand);
      invalidiere();
      zeigeRueckgaengig(message, 'Auftrag in Bearbeitung', () =>
        ruecknahmeMutation.mutate(auftragId),
      );
    },
    onError: (e, auftragId) => kartenFehler.melde(auftragId, e, 'Statuswechsel fehlgeschlagen'),
  });
  const vollzugMeldenMutation = useMutation({
    mutationFn: ({ auftragId, text }: { auftragId: number; text: string }) =>
      setzeVollzug(einsatzId, auftragId, 'vollzogen', text),
    // Eine neue Handlung an der Karte räumt deren alten Grund.
    onMutate: ({ auftragId }) => kartenFehler.beginne(auftragId),
    // Nur den eigenen Dialog schließen: steht er inzwischen für einen anderen Auftrag, bleibt er.
    onSuccess: (stand, { auftragId }) => {
      setFrisch(stand);
      invalidiere();
      setVollzugFuer((f) => (f === auftragId ? null : f));
    },
  });
  const abnahmeMutation = useMutation({
    mutationFn: (auftragId: number) => nimmAb(einsatzId, auftragId),
    onMutate: (auftragId) => kartenFehler.beginne(auftragId),
    onSuccess: (stand) => {
      setFrisch(stand);
      invalidiere();
    },
    onError: (e, auftragId) => kartenFehler.melde(auftragId, e, 'Abnahme fehlgeschlagen'),
  });

  // Aufheben (LLH-1098): EIN Dialog außerhalb der Karten-`map` (LFH-365/683); er schließt erst
  // beim Erfolg, eine Ablehnung steht in ihm (LFH-1077). Unumkehrbar, also kein Rückgängig.
  const [aufhebenFuer, setAufhebenFuer] = useState<number | null>(null);
  const aufhebenMutation = useMutation({
    mutationFn: ({ auftragId, grund }: { auftragId: number; grund: string }) =>
      hebeAuf(einsatzId, auftragId, grund),
    onMutate: ({ auftragId }) => kartenFehler.beginne(auftragId),
    // Aufgehoben fällt aus „Offen“: das Detail zeigt den Stand der Antwort (Spec `liste-detail`).
    onSuccess: (stand) => {
      setFrisch(stand);
      invalidiere();
      message.success('Auftrag aufgehoben');
    },
  });

  // Berichtigen (LLH-1098, design.md D9): dasselbe Formular wie beim Erteilen, im selben Dialog
  // (Change oxgob5gk, D10: Erfassen per Dialog statt Paneel über der Liste), vorbelegt mit dem
  // Stand beim Öffnen. Es schließt erst beim Erfolg.
  const [berichtigenFuer, setBerichtigenFuer] = useState<Auftrag | null>(null);
  const berichtigenMutation = useMutation({
    mutationFn: ({ auftragId, patch }: { auftragId: number; patch: AuftragPatch }) =>
      patcheAuftrag(einsatzId, auftragId, patch),
    onSuccess: (stand) => {
      setFrisch(stand);
      invalidiere();
      message.success('Auftrag berichtigt');
    },
  });

  /*
   * Gemerkt über den Datenstand (LFH-949, D6): die Karten sind `memo`, und eine je Render neu
   * gefilterte Liste gäbe ihnen nichts zu vergleichen. Die Aufträge selbst bleiben die Objekte aus
   * TanStack Query; dessen `structuralSharing` hält unveränderte identisch.
   */
  const offene = useMemo(
    () =>
      // Die Phase trennt der Server; der Filter hält eine optimistisch oder per Abgleich
      // abgeschlossene Karte bis zum nächsten Abruf aus der Offen-Ansicht heraus. Offen nach Prio,
      // dann Frist; die Fälligkeitsgruppen ordnet `ListeDetail` (stabil innerhalb der Gruppe).
      (offeneQuery.data ?? []).filter((a) => !istAuftragAbgeschlossen(a)).sort(vergleicheOffen),
    [offeneQuery.data],
  );
  // Unter `?nur=ueberfaellig` nur die Betroffenen; die Zahl im Segment „Offen“ bleibt der Bestand.
  const offeneGezeigt = useMemo(
    () => (eingrenzung ? offene.filter((a) => a.ist_ueberfaellig) : offene),
    [offene, eingrenzung],
  );
  const offeneGruppen = useMemo<ListeDetailGruppen<Auftrag>>(
    () => ({
      von: (a) => faelligGruppe(a.frist_at, a.ist_ueberfaellig, konventionen.zeitzone),
      etikett: (g, n) => `${GRUPPE_LABEL[g as FaelligGruppe]} (${n})`,
      reihenfolge: GRUPPE_ORDNUNG,
    }),
    [konventionen.zeitzone],
  );
  // Abgeschlossen-Ansicht: flach in der Ordnung des Servers, zuletzt abgeschlossen zuerst (D2).
  // Zwischen zwei Seitenabrufen kann sich der Bestand verschieben (neu abgeschlossene oben), dann
  // steht ein Auftrag kurz in zwei Seiten; der vordere gilt.
  const abgeschlossene = useMemo(() => {
    const gesehen = new Set<number>();
    return (abgeschlosseneQuery.data?.pages ?? []).flat().filter((a) => {
      if (gesehen.has(a.id)) return false;
      gesehen.add(a.id);
      return true;
    });
  }, [abgeschlosseneQuery.data]);
  /*
   * Verlauf (LLH-2360): die offenen und die in den letzten 12 h abgeschlossenen. Die
   * abgeschlossenen kommen zuletzt abgeschlossen zuerst; liegt die letzte geladene noch im
   * Fenster, holt die Ansicht die nächste Seite, bis eine älter ist.
   */
  const jetzt = useMinutenTakt();
  const imVerlauf = ansicht === 'verlauf';
  const letzteAbgeschlossene = abgeschlossene[abgeschlossene.length - 1];
  const verlaufBrauchtMehr =
    imVerlauf &&
    abgeschlosseneQuery.hasNextPage &&
    !abgeschlosseneQuery.isFetchingNextPage &&
    !abgeschlosseneQuery.isError &&
    // Im Seitenfenster: eine weitere Seite verwürfe sonst die neueste (LLH-1687).
    (abgeschlosseneQuery.data?.pages.length ?? 0) < LISTEN_MAX_SEITEN &&
    letzteAbgeschlossene != null &&
    imVerlaufsFenster(letzteAbgeschlossene, jetzt);
  const { fetchNextPage: ladeAeltere } = abgeschlosseneQuery;
  useEffect(() => {
    if (verlaufBrauchtMehr) void ladeAeltere();
  }, [verlaufBrauchtMehr, ladeAeltere]);
  const verlaufListe = useMemo(() => [...offene, ...abgeschlossene], [offene, abgeschlossene]);
  const verlinkteAngeheftet =
    verlinkte &&
    istAuftragAbgeschlossen(verlinkte) &&
    !abgeschlossene.some((a) => a.id === verlinkte.id)
      ? verlinkte
      : null;
  // Der verlinkte, noch nicht geladene Auftrag steht in einer eigenen Gruppe über der Liste.
  const abgeschlosseneEintraege = useMemo(
    () => (verlinkteAngeheftet ? [verlinkteAngeheftet, ...abgeschlossene] : abgeschlossene),
    [verlinkteAngeheftet, abgeschlossene],
  );
  const verlinktGruppen = useMemo<ListeDetailGruppen<Auftrag> | undefined>(
    () =>
      verlinkteAngeheftet
        ? {
            von: (a) => (a.id === verlinkteAngeheftet.id ? 'verlinkt' : 'abgeschlossen'),
            etikett: (g, n) => (g === 'verlinkt' ? 'Verlinkter Auftrag' : `Abgeschlossen (${n})`),
            reihenfolge: ['verlinkt', 'abgeschlossen'],
          }
        : undefined,
    [verlinkteAngeheftet],
  );
  const kennzahlen = kennzahlenQuery.data;
  // Vor der ersten Lieferung keine Zahl: „Offen (0)“ wäre eine falsche Aussage über die Lage.
  const offenZahl = kennzahlen?.offen ?? (offeneQuery.data ? offene.length : null);
  // Ohne Kopf im Fenster (LLH-1687) ist die geladene Zahl keine Position mehr: dann endet „Ältere
  // laden“ allein an `hasNextPage`, und die Zeile nennt keine Gesamtzahl.
  const abgeschlossenSchluessel = phasenKey('abgeschlossen');
  const ohneKopf = kopfVerlassen(abgeschlosseneQuery.data);
  useKopfBeimVerlassen(abgeschlossenSchluessel, ansicht === 'abgeschlossen');
  const abgeschlossenZahl =
    kennzahlen?.abgeschlossen ??
    // Ohne Kopf im Fenster ist die geladene Zahl nicht mehr die ganze Menge.
    (abgeschlosseneQuery.data &&
    !abgeschlosseneQuery.hasNextPage &&
    !kopfVerlassen(abgeschlosseneQuery.data)
      ? abgeschlossene.length
      : null);

  // Leerer Bestand ohne jede Einschränkung (LLH-2640): keine Nullen im Kopf, die Startfläche.
  const leererBestand =
    offenZahl === 0 &&
    abgeschlossenZahl === 0 &&
    richtungFilter == null &&
    empfFilter == null &&
    suche === '' &&
    !kennzahlenQuery.isPlaceholderData;

  const abschnitte = (abschnitteQuery.data ?? []).map((a) => ({ id: a.id, name: a.name }));
  const einheiten = (einheitenQuery.data ?? []).map((e) => ({ id: e.id, name: e.name }));

  /*
   * Stabile Handler über einen Ref-Bündel (LFH-949, D6): ein je Render neuer Pfeil machte jede
   * `memo`-Karte bei jedem Render neu. Der Bündel trägt die jüngsten Mutationen.
   */
  const mutationen = useRef({ quittierenMutation, inArbeitMutation, abnahmeMutation });
  useLayoutEffect(() => {
    mutationen.current = { quittierenMutation, inArbeitMutation, abnahmeMutation };
  });
  const onQuittieren = useCallback((auftragId: number, empfaengerId: number) => {
    const m = mutationen.current.quittierenMutation;
    if (!m.isPending) m.mutate({ auftragId, empfaengerId });
  }, []);
  const onInArbeit = useCallback(
    (auftragId: number) => mutationen.current.inArbeitMutation.mutate(auftragId),
    [],
  );
  const onAbnehmen = useCallback(
    (auftragId: number) => mutationen.current.abnahmeMutation.mutate(auftragId),
    [],
  );
  // Der Setter ist stabil; den Grund einer früheren Ablehnung räumt die Erfassungshülle beim Öffnen.
  const onAufheben = setAufhebenFuer;
  // Den Auftrag aus dem geladenen Stand, eingefroren für die Vorbelegung (design.md D9). Der Ref
  // hält den Handler stabil wie die übrigen (LFH-949).
  const geladeneListe = useMemo(
    () => [...(offeneQuery.data ?? []), ...abgeschlossene, ...(verlinkte ? [verlinkte] : [])],
    [offeneQuery.data, abgeschlossene, verlinkte],
  );
  const geladene = useRef<Auftrag[]>([]);
  useLayoutEffect(() => {
    geladene.current = geladeneListe;
  });
  const onBerichtigen = useCallback((auftragId: number) => {
    const a = geladene.current.find((x) => x.id === auftragId);
    if (a) setBerichtigenFuer(a);
  }, []);
  // Nummer für Titel und Satz der Rückfrage, aus dem geladenen Stand.
  const aufhebenNummer =
    aufhebenFuer == null
      ? null
      : (geladeneListe.find((a) => a.id === aufhebenFuer)?.lfd_nr ?? null);

  const imOffenen = ansicht === 'offen';
  const listenQuery = imOffenen ? offeneQuery : abgeschlosseneQuery;
  // Ohne Netz angehalten lädt nichts: Ladefehler statt endlosem Skelett (LLH-2376).
  const listeAngehalten = angehaltenOhneStand(listenQuery);
  // Der Verlauf braucht beide Listen; es gilt die, die noch fehlt oder scheiterte.
  const verlaufQuery =
    offeneQuery.isError || offeneQuery.isPending || angehaltenOhneStand(offeneQuery)
      ? offeneQuery
      : abgeschlosseneQuery;
  const verlaufAngehalten = angehaltenOhneStand(verlaufQuery);
  const openErteilen = () => {
    if (!anlegenMutation.isPending && anlegenMutation.error != null) anlegenMutation.reset();
    setErteilenOffen(true);
  };
  useEffect(() => {
    if (!erteilenAngefordert) return;
    if (darfSchreiben) setErteilenOffen(true);
    onErteilenAngenommen?.();
  }, [erteilenAngefordert, darfSchreiben, onErteilenAngenommen]);

  const ansichtWahl = (
    <Segmentleiste
      beschriftung="Ansicht"
      wert={ansicht}
      onWechsel={changeAnsicht}
      optionen={[
        { wert: 'offen', label: segmentLabel('Offen', offenZahl) },
        { wert: 'abgeschlossen', label: segmentLabel('Abgeschlossen', abgeschlossenZahl) },
        { wert: 'verlauf', label: 'Verlauf' },
      ]}
    />
  );
  const gesetzt: GesetzteWahl[] = [];
  if (!imOffenen)
    gesetzt.push({
      text: `Ansicht: ${imVerlauf ? 'Verlauf' : 'Abgeschlossen'}`,
      onAufheben: () => changeAnsicht('offen'),
      isEinschraenkung: !imVerlauf,
    });
  if (eingrenzung) gesetzt.push({ text: 'Nur überfällig', onAufheben: () => setNur(undefined) });
  if (richtungFilter)
    gesetzt.push({
      text: `Richtung: ${richtungFilter === 'intern' ? 'Intern' : 'Extern'}`,
      onAufheben: () => setRichtung('alle'),
    });
  if (empfFilter)
    gesetzt.push({
      text: `Empfänger: ${empfaengerFilterName(empfFilter, abschnitte, einheiten) ?? 'gewählt'}`,
      onAufheben: () => setEmpfFilter(undefined),
    });

  return (
    <>
      <Bereichskopf
        titel="Aufträge"
        isEng={isHandy}
        meta={
          (offenZahl == null && abgeschlossenZahl == null) || leererBestand
            ? undefined
            : [
                offenZahl != null && `${offenZahl} offen`,
                abgeschlossenZahl != null && `${abgeschlossenZahl} abgeschlossen`,
              ]
                .filter(Boolean)
                .join(' · ')
        }
        dataUpdatedAt={offeneQuery.dataUpdatedAt}
        aktion={
          darfSchreiben && (
            <HauptPlatz isSichtbar={isSichtbar}>
              <Button type="primary" icon={<IconPlus />} onClick={openErteilen}>
                Auftrag erteilen
              </Button>
            </HauptPlatz>
          )
        }
      />
      <FilterBereich
        name="Aufträge filtern"
        gesetzt={gesetzt}
        onSucheLeeren={suchEingabe.trim() === '' ? undefined : () => setSuchEingabe('')}
        davor={!isHandy && ansichtWahl}
        suche={
          // Die Suche gibt nach, nicht die Zeile (LLH-2005): Kommen die Mengen in „Offen (n)“ und
          // „Abgeschlossen (n)“ an, wird die Ansicht breiter. Mit 320 px als Basis brach die Zeile
          // bei 1024 px dann um, und der Empfängerfilter samt Liste rückte eine Zeile tiefer (CLS
          // 0,14 beim Erstaufruf). Basis „schmal“, wachsen bis „mittel“.
          <div
            className={FELD_KLASSE}
            style={{ flex: '1 1 var(--lfh-feld-schmal)', maxWidth: 'var(--lfh-feld-mittel)' }}
          >
            <Input
              allowClear
              aria-label="Aufträge durchsuchen"
              placeholder="Kennung, Text oder Empfänger"
              value={suchEingabe}
              onChange={(e) => setSuchEingabe(e.target.value)}
            />
          </div>
        }
        data-lfh="auftraege-filter"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: token.marginSM,
          // Am Handy steht so der erste Auftrag unter 300 px (`lebenslinie/AGENTS.md`, „Am Handy“).
          marginBottom: isHandy ? token.marginSM : token.margin,
          alignItems: 'center',
        }}
      >
        {isHandy && ansichtWahl}
        {/* Eine Umschaltleiste je Ebene (Spec `bedien-umschalten`): „Ansicht“ schaltet die Liste,
            „Richtung“ und „Empfänger“ schränken sie ein und stehen als Filter nebeneinander. */}
        <div className={FELD_KLASSE} style={{ width: '100%', maxWidth: 'var(--lfh-feld-schmal)' }}>
          <Select
            aria-label="Richtung"
            value={richtungFilter ?? 'alle'}
            onChange={(v: RichtungFilter) => setRichtung(v)}
            options={[
              { value: 'alle', label: 'Alle Richtungen' },
              { value: 'intern', label: 'Intern' },
              { value: 'extern', label: 'Extern' },
            ]}
          />
        </div>
        <EmpfaengerFilter
          abschnitte={abschnitte}
          einheiten={einheiten}
          value={empfFilter}
          onChange={setEmpfFilter}
        />
      </FilterBereich>

      {eingrenzung && !isHandy && (
        <div style={{ marginBottom: token.margin }}>
          <Filterhinweis
            merkmale={[
              'überfällig',
              ...(richtungFilter ? [richtungFilter === 'intern' ? 'Intern' : 'Extern'] : []),
              ...(empfFilter
                ? [
                    `Empfänger ${
                      empfaengerFilterName(empfFilter, abschnitte, einheiten) ?? 'gewählt'
                    }`,
                  ]
                : []),
              ...(suche ? [`„${suche}“`] : []),
            ]}
            onZuruecksetzen={filterZuruecksetzen}
            dinge="Aufträgen"
          />
        </div>
      )}
      <DeeplinkHinweis lage={deeplinkHinweis} sache="Auftrag" />
      {imVerlauf ? (
        verlaufQuery.isPending && !verlaufAngehalten ? (
          <SeitenSkeleton />
        ) : // Scheitert nur eine weitere Seite, bleibt der Verlauf aus dem Geladenen stehen.
        (verlaufQuery.isError && !verlaufQuery.data) || verlaufAngehalten ? (
          <SeitenFehler
            text="Aufträge konnten nicht geladen werden"
            ursache={verlaufQuery.error}
            onWiederholen={() => void verlaufQuery.refetch()}
          />
        ) : (
          <AuftragVerlauf einsatzId={einsatzId} liste={verlaufListe} jetzt={jetzt} />
        )
      ) : (
        <>
          {!imOffenen && kopfVerlassen(abgeschlosseneQuery.data) && (
            <ZumKopfKnopf
              schluessel={abgeschlossenSchluessel}
              ladeKopf={() => listeAbgeschlosseneAuftraege(einsatzId, filter)}
            />
          )}
          <ListeDetail<Auftrag>
            bezeichnung={imOffenen ? 'Offene Aufträge' : 'Abgeschlossene Aufträge'}
            eintraege={imOffenen ? offeneGezeigt : abgeschlosseneEintraege}
            schluessel={auftragSchluessel}
            gewaehlt={gewaehlt}
            onWahl={select}
            sprung={sprung}
            resolve={resolve}
            gruppen={imOffenen ? offeneGruppen : verlinktGruppen}
            fenster={!imOffenen}
            // Zeigt der Deeplink ins Leere, ist nichts gewählt (Spec `liste-detail`).
            vorauswahl={deeplinkHinweis.unbekannt == null && ansichtZiel === null}
            ladend={listenQuery.isPending && !listeAngehalten}
            fehler={
              // Auch mit altem Stand: Dann spricht der Hinweis über der Liste, nicht der Kopf.
              listenQuery.isError || isNichtGeladen(listenQuery)
                ? {
                    nichtGeladen: isNichtGeladen(listenQuery),
                    text: 'Aufträge konnten nicht geladen werden',
                    ursache: listenQuery.error,
                    deckt: [phasenKey(imOffenen ? 'offen' : 'abgeschlossen')],
                    onWiederholen: () => void listenQuery.refetch(),
                  }
                : null
            }
            leer={
              leererBestand && !eingrenzung ? (
                // Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg des Kopfes.
                <SeitenAnfang
                  titel="Keine Aufträge"
                  gesperrt={darfSchreiben ? null : (rechteGrund ?? null)}
                  einstiege={[
                    {
                      label: 'Ersten Auftrag erteilen',
                      icon: IconKlemmbrettListe,
                      onClick: openErteilen,
                    },
                  ]}
                />
              ) : (
                <SeitenLeer
                  titel={eingrenzung ? 'Keine überfälligen Aufträge' : 'Keine Aufträge'}
                  hinweis={eingrenzung ? undefined : FACHZEILE.auftraege}
                  aktion={
                    darfSchreiben && !eingrenzung
                      ? { label: 'Auftrag erteilen', onClick: openErteilen }
                      : undefined
                  }
                />
              )
            }
            karte={(a, z) => (
              <AuftragListenKarte
                auftrag={a}
                gewaehlt={z.gewaehlt}
                hervorgehoben={z.hervorgehoben}
                auswahl={z.auswahl}
              />
            )}
            detail={(a, { entfallen }) => (
              <AuftragDetail
                auftrag={a}
                einsatzId={einsatzId}
                darfSchreiben={darfSchreiben}
                entfallen={entfallen}
                quittierungLaeuft={quittierenMutation.isPending}
                quittierungZiel={quittierenMutation.variables ?? null}
                onQuittieren={onQuittieren}
                onInArbeit={onInArbeit}
                onVollzugMelden={setVollzugFuer}
                onAbnehmen={onAbnehmen}
                onBerichtigen={onBerichtigen}
                onAufheben={onAufheben}
                fehlerGrund={kartenFehler.grund(a.id)}
                quittierFehlerGrund={quittierFehler.grund(a.id)}
              />
            )}
            fuss={
              // Eine volle letzte Seite meldet noch eine Folgeseite; die Zahl der Abgeschlossenen
              // sagt, dass es keine gibt.
              !imOffenen &&
              abgeschlosseneQuery.hasNextPage &&
              (ohneKopf ||
                kennzahlen == null ||
                abgeschlossene.length < kennzahlen.abgeschlossen) && (
                <div style={{ textAlign: 'center', marginTop: token.margin }}>
                  <Button
                    onClick={() => void abgeschlosseneQuery.fetchNextPage()}
                    loading={abgeschlosseneQuery.isFetchingNextPage}
                  >
                    Ältere laden
                  </Button>
                  <div style={{ marginTop: token.marginXS, color: token.colorTextSecondary }}>
                    {abgeschlossene.length}
                    {!ohneKopf && abgeschlossenZahl != null && ` von ${abgeschlossenZahl}`} geladen
                  </div>
                </div>
              )
            }
          />
        </>
      )}

      <AuftragErteilenDialog
        offen={darfSchreiben && erteilenOffen}
        onSchliessen={() => setErteilenOffen(false)}
        abschnitte={abschnitte}
        einheiten={einheiten}
        einsatzId={einsatzId}
        senden={anlegenMutation.isPending}
        // mutateAsync: die Hülle darf die Felder nur leeren, wenn der Auftrag angekommen ist.
        onAnlegen={(d) => anlegenMutation.mutateAsync(d)}
        speicherung={anlegenMutation}
      />
      <AuftragErteilenDialog
        offen={darfSchreiben && berichtigenFuer != null}
        onSchliessen={() => setBerichtigenFuer(null)}
        abschnitte={abschnitte}
        einheiten={einheiten}
        einsatzId={einsatzId}
        senden={berichtigenMutation.isPending}
        onAnlegen={() => Promise.resolve()}
        berichtigen={
          berichtigenFuer
            ? {
                auftrag: berichtigenFuer,
                onSpeichern: (patch) =>
                  berichtigenMutation.mutateAsync({ auftragId: berichtigenFuer.id, patch }),
              }
            : undefined
        }
        speicherung={berichtigenMutation}
      />
      <AuftragAufhebenDialog
        offen={aufhebenFuer !== null}
        nummer={aufhebenNummer}
        speicherung={aufhebenMutation}
        onSchliessen={() => setAufhebenFuer(null)}
        onAufheben={(grund) =>
          aufhebenFuer == null
            ? Promise.resolve()
            : aufhebenMutation.mutateAsync({ auftragId: aufhebenFuer, grund })
        }
      />
      <VollzugMeldenModal
        offen={vollzugFuer !== null}
        onAbbrechen={() => setVollzugFuer(null)}
        speicherung={vollzugMeldenMutation}
        // mutateAsync: der Dialog leert seinen Text erst, wenn die Meldung angekommen ist.
        onBestaetigen={(text) =>
          vollzugFuer == null
            ? Promise.resolve()
            : vollzugMeldenMutation.mutateAsync({ auftragId: vollzugFuer, text })
        }
      />
    </>
  );
}

const auftragSchluessel = (a: Auftrag) => a.id;
