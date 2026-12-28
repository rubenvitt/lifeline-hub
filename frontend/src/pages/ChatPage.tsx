import { Alert, App, Breadcrumb, Button, Col, Row, Spin } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { angehaltenOhneStand, ohneStand } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import {
  CHAT_SEITENGROESSE,
  bearbeiteNachricht,
  heraufstufenZuAuftrag,
  heraufstufenZuEtb,
  ladeAnhaengeHoch,
  legeKanalAn,
  listeKanaele,
  listeNachrichten,
  loescheBezug,
  NACHRICHT_CURSOR,
  loescheNachricht,
  markiereKanalGelesen,
  sendeNachricht,
  setzeBezug,
} from '../api/chat';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { listeSchadenAuswahl } from '../api/einsatzSchaden';
import { listeUhs } from '../api/einsatzUhs';
import { listePersonenAuswahl } from '../api/einsatzPerson';
import { listeLageberichte } from '../api/lageberichte';
import { listeMeldungen } from '../api/meldungen';
import { listeAuftraege } from '../api/auftraege';
import { einsatzKeys } from '../api/queryKeys';
import type {
  BezugTyp,
  ChatErwaehnung,
  ChatKanal,
  ChatNachricht,
  EtbTyp,
  NeuerAuftrag,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import {
  darfImEinsatzErfassen,
  darfImEinsatzSchreiben,
  darfZielmodulSchreiben,
  darfOriginalLaden,
} from '../einsatz/schreibrecht';
import { useModulFreigaben, useSprungSperre } from '../einsatz/useSprungSperre';
import KanalListe, { sortiereKanaele } from '../chat/KanalListe';
import KanalAnlegenDialog from '../chat/KanalAnlegenDialog';
import NachrichtenStrom from '../chat/NachrichtenStrom';
import NachrichtEingabe from '../chat/NachrichtEingabe';
import HeraufstufenModal from '../chat/HeraufstufenModal';
import HeraufstufenAuftragModal from '../chat/HeraufstufenAuftragModal';
import BearbeitenModal from '../chat/BearbeitenModal';
import BezugDialog from '../chat/BezugDialog';
import { useErwaehnungsVorschlaege } from '../chat/useErwaehnungsVorschlaege';
import {
  auftragInfo,
  auftragLabel,
  bezugLabel as loeseBezugLabel,
  lageberichtInfo,
  lageberichtLabel,
  meldungInfo,
  meldungLabel,
  personInfo,
  personLabel,
  schadenInfo,
  schadenLabel,
  uhsInfo,
  uhsLabel,
  type BezugKurzinfo,
  type BezugOptionen,
} from '../chat/bezug';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { fensterOptionen, useKopfAnnehmen } from '../components/fensterBeideRichtungen';
import { useKopfBeimVerlassen, zumKopf } from '../components/listenFenster';
import EinsatzSeite from '../components/EinsatzSeite';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { RechteHinweis } from '../components/SpeicherHinweis';
import { Segmentleiste, useRollen } from '../components/instrument';

/**
 * Mindesthöhe der Chat-Arbeitsfläche (Kanäle, Strom, Eingabe). Unter einem langen Kopf
 * oder in einem sehr niedrigen Fenster scrollt die Seite weiter, statt die Eingabe unter
 * den Strom zu quetschen. Beschreibt die Fläche, nicht eine geschätzte Kopfhöhe.
 */
const CHAT_MINDESTHOEHE = 320;
import { useViewport } from '../components/useViewport';
import type { Speicherung } from '../components/Erfassung';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { useUploadFortschritt } from '../components/useUploadFortschritt';
import { anzahl } from '../anzeige/anzahl';
import { modulName } from '../einsatz/modulRegistry';
import { parseRouteId } from '../routing/deeplinks';
import { flaeche } from '../theme/tokens';

/**
 * Der Kanal, den der Chat ohne Wahl öffnet: der oberste der Liste mit Ungelesenem
 * ({@link sortiereKanaele}), sonst der erste.
 */
function vorgabeKanal(kanaele: ChatKanal[]): number | null {
  const ungelesen = sortiereKanaele(kanaele).find((k) => k.ungelesen_anzahl > 0);
  return (ungelesen ?? kanaele[0])?.id ?? null;
}

export default function ChatPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();
  const { benutzer } = useAuth();
  // Heraufstufen schreibt in ETB bzw. Aufträge: deren Freigabe (Spec `modul-freigabe`, LFH-904)
  // und seit LLH-2282 das Schreibrecht dort (`darfZielmodulSchreiben`).
  const istGesperrt = useSprungSperre(einsatzId);
  const freigaben = useModulFreigaben(einsatzId);
  const qc = useQueryClient();
  const [kanalAuswahl, setKanalAuswahl] = useState<{
    einsatzId: number;
    kanalId: number;
  } | null>(null);
  const [heraufstufenAuswahl, setHeraufstufenAuswahl] = useState<{
    einsatzId: number;
    nachricht: ChatNachricht;
  } | null>(null);
  const [heraufstufenAuftragAuswahl, setHeraufstufenAuftragAuswahl] = useState<{
    einsatzId: number;
    nachricht: ChatNachricht;
  } | null>(null);
  const [bearbeitenAuswahl, setBearbeitenAuswahl] = useState<{
    einsatzId: number;
    nachricht: ChatNachricht;
  } | null>(null);
  const [bezugAuswahl, setBezugAuswahl] = useState<{
    einsatzId: number;
    nachricht: ChatNachricht;
  } | null>(null);
  /** Anlage-Dialog der schmalen Leiste; ab `md` führt die `KanalListe` ihren eigenen. */
  const [kanalAnlageOffen, setKanalAnlageOffen] = useState(false);
  /** Zählt die eigenen Absendungen; jede Erhöhung holt die Sicht ans Ende zurück. */
  const [eigeneSendungen, setEigeneSendungen] = useState(0);
  const [dokumentSichtbar, setDokumentSichtbar] = useState(
    () => document.visibilityState === 'visible',
  );

  useEffect(() => {
    const aktualisieren = () => setDokumentSichtbar(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', aktualisieren);
    return () => document.removeEventListener('visibilitychange', aktualisieren);
  }, []);

  /*
   * Die Höhenkette liegt im Rahmen: `EinsatzSeite` mit `fensterInhalt` (→ `FensterRahmen`) begrenzt
   * die Arbeitsfläche auf die Resthöhe des Fensters, gemessen in `dvh` per Callback-Ref und
   * ResizeObserver. `flex: 1; min-height: 0; overflow-y: auto` im Strom scrollt nur, weil dieser
   * Rahmen eine begrenzte Höhe hat.
   */
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const kanaeleQuery = useQuery({
    queryKey: einsatzKeys.chatKanaele(einsatzId),
    queryFn: () => listeKanaele(einsatzId),
  });
  // Empfänger-Optionen für die Auftrag-Heraufstufung.
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });

  const kanaele = kanaeleQuery.data ?? [];
  // `?kanal=` (Sprung einer Erwähnung, `chatPfad`) wählt den Kanal; ein neuer Sprung wählt neu,
  // auch wenn vorher von Hand ein anderer Kanal gewählt war.
  const [suchParams] = useSearchParams();
  const kanalAusUrl = parseRouteId(suchParams.get('kanal') ?? undefined);
  const [gesehenerUrlKanal, setGesehenerUrlKanal] = useState(kanalAusUrl);
  if (gesehenerUrlKanal !== kanalAusUrl) {
    setGesehenerUrlKanal(kanalAusUrl);
    setKanalAuswahl(kanalAusUrl === null ? null : { einsatzId, kanalId: kanalAusUrl });
  }
  // Ohne Wahl und ohne `?kanal=` öffnet der Chat den ersten Kanal mit Ungelesenem (LLH-2433,
  // `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): der Zähler „ungelesen“ der Navigation
  // führt so auf das Gezählte. Einmal je Einsatz festgehalten, denn mit dem Lesen fällt die Zahl,
  // und eine fortlaufend gerechnete Vorgabe spränge unter der Hand in den nächsten Kanal.
  if (kanaeleQuery.isSuccess && kanalAuswahl?.einsatzId !== einsatzId && kanalAusUrl === null) {
    const vorgabe = vorgabeKanal(kanaele);
    if (vorgabe !== null) setKanalAuswahl({ einsatzId, kanalId: vorgabe });
  }
  const ausgewaehlterKanal =
    kanalAuswahl?.einsatzId === einsatzId ? kanalAuswahl.kanalId : kanalAusUrl;
  const erwaehnungsVorschlaege = useErwaehnungsVorschlaege(
    einsatzId,
    einsatzQuery.data,
    benutzer?.id,
  );
  // Beim Routewechsel darf die Kanal-ID des vorherigen Einsatzes nicht einmal für einen
  // Zwischen-Render in die neue URL geraten. Erst die erfolgreich geladene, aktuelle Kanalliste
  // gibt eine Auswahl oder ihren ersten Kanal frei.
  const kanalId = kanaeleQuery.isSuccess
    ? kanaele.some((kanal) => kanal.id === ausgewaehlterKanal)
      ? ausgewaehlterKanal
      : (kanaele[0]?.id ?? null)
    : null;
  const heraufstufen =
    heraufstufenAuswahl?.einsatzId === einsatzId ? heraufstufenAuswahl.nachricht : null;
  const heraufstufenAuftrag =
    heraufstufenAuftragAuswahl?.einsatzId === einsatzId
      ? heraufstufenAuftragAuswahl.nachricht
      : null;
  const bearbeiten =
    bearbeitenAuswahl?.einsatzId === einsatzId ? bearbeitenAuswahl.nachricht : null;
  const bezugNachricht = bezugAuswahl?.einsatzId === einsatzId ? bezugAuswahl.nachricht : null;
  const ungelesenImAktivenKanal =
    kanaele.find((kanal) => kanal.id === kanalId)?.ungelesen_anzahl ?? 0;

  /*
   * Seitenfenster in beide Richtungen (LLH-1886, `components/fensterBeideRichtungen.ts`):
   * höchstens fünf Seiten, ein Live-Ereignis lädt nur sie neu. Der Server liefert je Seite id DESC.
   * Ohne Kopf im Fenster steht unten „Neuere laden“; wer den Kanal so verlässt, holt beim nächsten
   * Mal frisch die neueste Seite.
   */
  const nachrichtenSchluessel = einsatzKeys.chatNachrichtenKanal(einsatzId, kanalId);
  const nachrichtenQuery = useInfiniteQuery({
    queryKey: nachrichtenSchluessel,
    queryFn: ({ pageParam }) => listeNachrichten(einsatzId, kanalId as number, pageParam),
    ...fensterOptionen(NACHRICHT_CURSOR, CHAT_SEITENGROESSE),
    enabled: kanalId !== null,
  });
  const kopfImFenster = !nachrichtenQuery.hasPreviousPage;
  useKopfAnnehmen(nachrichtenSchluessel, nachrichtenQuery.data, CHAT_SEITENGROESSE);
  useKopfBeimVerlassen(nachrichtenSchluessel, kanalId !== null);

  // Erst nach einem erfolgreichen Nachrichtenabruf markieren. Der Gelesen-Stand ist je Nachricht
  // und Benutzer persistent; ein späteres SSE-Update hebt `dataUpdatedAt` an und markiert den
  // sichtbaren Kanal erneut. Der Server markiert den ganzen Kanal: ohne die neueste Seite im
  // Fenster gälte Ungesehenes als gelesen (LLH-1886). Zurück am Kopf ändern sich die Daten, und
  // der Effekt markiert.
  useEffect(() => {
    if (
      !dokumentSichtbar ||
      document.visibilityState !== 'visible' ||
      kanalId === null ||
      ungelesenImAktivenKanal === 0 ||
      !kopfImFenster ||
      !nachrichtenQuery.isSuccess ||
      nachrichtenQuery.dataUpdatedAt === 0
    )
      return;
    let aktiv = true;
    void markiereKanalGelesen(einsatzId, kanalId)
      .then(() => {
        if (!aktiv) return;
        void qc.invalidateQueries({ queryKey: einsatzKeys.chatKanaele(einsatzId) });
        // Das Lesen ist benutzereigen und erzeugt kein Live-Ereignis — der Chat-Zähler fiele sonst
        // erst beim nächsten fremden Ereignis.
        void qc.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(einsatzId) });
      })
      .catch(() => {
        // Die Kanalliste behält ihren ungelesenen Stand und macht den Fehlschlag sichtbar; keine
        // Toast-Schleife bei jedem Live-Refetch.
      });
    return () => {
      aktiv = false;
    };
  }, [
    einsatzId,
    dokumentSichtbar,
    kanalId,
    kopfImFenster,
    nachrichtenQuery.dataUpdatedAt,
    nachrichtenQuery.isSuccess,
    qc,
    ungelesenImAktivenKanal,
  ]);

  // Sachbezug-Picker/Anzeige: Listen je Typ nur laden, wenn der Dialog offen ist oder eine geladene
  // Nachricht den Typ referenziert — vermeidet sechs eager Requests bei jedem Chat-Öffnen.
  const bezugDialogOffen = bezugNachricht !== null;
  const referenzierteTypen = new Set<BezugTyp>();
  for (const n of nachrichtenQuery.data?.pages.flat() ?? []) {
    if (n.bezug_typ) referenzierteTypen.add(n.bezug_typ);
  }
  const typAktiv = (t: BezugTyp) => bezugDialogOffen || referenzierteTypen.has(t);

  // Auswahl ohne Freitexte und ohne Geschädigten-Angaben (LFH-1075).
  const schaedenQuery = useQuery({
    queryKey: einsatzKeys.schaedenAuswahl(einsatzId),
    queryFn: () => listeSchadenAuswahl(einsatzId),
    enabled: typAktiv('schaden'),
  });
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: typAktiv('uhs'),
  });
  // Auswahl ohne Freitexte (LFH-940): nur Nummer, Name, Status.
  const personenQuery = useQuery({
    queryKey: einsatzKeys.personenAuswahl(einsatzId),
    queryFn: () => listePersonenAuswahl(einsatzId),
    enabled: typAktiv('person'),
  });
  const lageberichteQuery = useQuery({
    queryKey: einsatzKeys.lageberichte(einsatzId),
    queryFn: () => listeLageberichte(einsatzId),
    enabled: typAktiv('lagebericht'),
  });
  const meldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungen(einsatzId),
    queryFn: () => listeMeldungen(einsatzId),
    enabled: typAktiv('meldung'),
  });
  const auftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraege(einsatzId),
    queryFn: () => listeAuftraege(einsatzId),
    enabled: typAktiv('auftrag'),
  });

  const invalidiereNachrichten = (eid: number) =>
    qc.invalidateQueries({ queryKey: einsatzKeys.chatNachrichten(eid) });

  /*
   * Jede Handlung meldet ihre Ablehnung an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): jeder Dialog trägt den Grund seiner Mutation, die Lösch-Rückfrage
   * wartet auf die Antwort, „Bezug lösen“ meldet an der Nachricht. Jede Aktion trägt ihren
   * Einsatz: die Route hat keinen `key`, eine Antwort nach einem Einsatzwechsel meldet nicht am
   * neuen Ort.
   */
  const nachrichtFehler = useZeilenFehler<number>();
  const einsatzJetzt = useRef(einsatzId);
  useLayoutEffect(() => {
    einsatzJetzt.current = einsatzId;
  });
  const { leere: leereNachrichtFehler } = nachrichtFehler;
  useEffect(() => leereNachrichtFehler(), [einsatzId, leereNachrichtFehler]);

  const anhangFortschritt = useUploadFortschritt();
  const sendenMutation = useMutation({
    // Zweistufig: erst Anhänge hochladen (falls vorhanden, mit Fortschritt; LFH-1021), dann
    // Nachricht mit den resultierenden anhang_ids senden.
    mutationFn: async ({
      text,
      dateien,
      erwaehnungen,
    }: {
      text: string;
      dateien: File[];
      erwaehnungen: ChatErwaehnung[];
    }) => {
      const anhaenge =
        dateien.length > 0
          ? await anhangFortschritt.begleite((onFortschritt) =>
              ladeAnhaengeHoch(einsatzId, dateien, onFortschritt),
            )
          : [];
      return sendeNachricht(
        einsatzId,
        kanalId as number,
        text,
        anhaenge.map((a) => a.id),
        erwaehnungen,
      );
    },
    onSuccess: async () => {
      // Wer selbst absendet, will seinen Satz sehen, auch wenn er gerade weiter oben las. Der
      // Zähler unterscheidet die eigene Absendung vom Live-Ereignis und hängt bewusst nicht am
      // Autor: sonst führte jede fremde Nachricht desselben Kontos zum Sprung. Er steigt VOR dem
      // Nachladen: der Strom springt mit dem Wachsen, das den eigenen Satz bringt.
      setEigeneSendungen((n) => n + 1);
      // Aus tiefem Fenster (LLH-1886) läge der eigene Satz außerhalb: das Fenster wird durch die
      // neueste Seite ersetzt, wie im ETB (`erfassenUndZeigen`). Scheitert der Abruf, bleibt es.
      if (kanalId !== null && nachrichtenQuery.hasPreviousPage) {
        const kid = kanalId;
        await zumKopf(qc, einsatzKeys.chatNachrichtenKanal(einsatzId, kid), () =>
          listeNachrichten(einsatzId, kid),
        );
        return;
      }
      invalidiereNachrichten(einsatzId);
    },
    // Kein Toast: der Fehler steht an der Eingabe (`NachrichtEingabe`), bis zum nächsten Senden.
  });
  // Die Dialoge schließen erst in `onSuccess`; eine Ablehnung steht in ihnen (`speicherung`).
  const bearbeitenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; id: number; text: string }) =>
      bearbeiteNachricht(v.einsatzId, v.id, v.text),
    onSuccess: (_daten, v) => {
      invalidiereNachrichten(v.einsatzId);
      setBearbeitenAuswahl(null);
    },
  });
  const loeschenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; nid: number }) => loescheNachricht(v.einsatzId, v.nid),
    onSuccess: (_daten, v) => invalidiereNachrichten(v.einsatzId),
  });
  const kanalMutation = useMutation({
    mutationFn: (v: { einsatzId: number; name: string; beschreibung?: string }) =>
      legeKanalAn(v.einsatzId, { name: v.name, beschreibung: v.beschreibung }),
    onSuccess: (_daten, v) =>
      qc.invalidateQueries({ queryKey: einsatzKeys.chatKanaele(v.einsatzId) }),
  });
  const heraufstufenMutation = useMutation({
    mutationFn: (v: {
      einsatzId: number;
      nid: number;
      typ: EtbTyp;
      text: string;
      anhangIds: number[];
      inMeldungseingang: boolean;
    }) => heraufstufenZuEtb(v.einsatzId, v.nid, v.typ, v.text, v.anhangIds, v.inMeldungseingang),
    onSuccess: (_daten, v) => {
      invalidiereNachrichten(v.einsatzId);
      setHeraufstufenAuswahl(null);
      message.success('Zu ETB heraufgestuft');
    },
  });
  const heraufstufenAuftragMutation = useMutation({
    mutationFn: (v: { einsatzId: number; nid: number; daten: NeuerAuftrag }) =>
      heraufstufenZuAuftrag(v.einsatzId, v.nid, v.daten),
    onSuccess: (_daten, v) => {
      invalidiereNachrichten(v.einsatzId);
      qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(v.einsatzId) });
      setHeraufstufenAuftragAuswahl(null);
      message.success('Zu Auftrag heraufgestuft');
    },
  });
  const bezugMutation = useMutation({
    mutationFn: (v: { einsatzId: number; nid: number; typ: BezugTyp; zielId: number }) =>
      setzeBezug(v.einsatzId, v.nid, v.typ, v.zielId),
    onSuccess: (_daten, v) => {
      invalidiereNachrichten(v.einsatzId);
      setBezugAuswahl(null);
      message.success('Bezug gesetzt');
    },
  });
  // Eine neue Aktion an der Nachricht räumt ihren alten Grund.
  const bezugLoeschenMutation = useMutation({
    mutationFn: (v: { einsatzId: number; nid: number }) => loescheBezug(v.einsatzId, v.nid),
    onMutate: (v) => nachrichtFehler.beginne(v.nid),
    onSuccess: (_daten, v) => {
      invalidiereNachrichten(v.einsatzId);
      message.success('Bezug entfernt');
    },
    onError: (e, v) => {
      if (v.einsatzId === einsatzJetzt.current)
        nachrichtFehler.melde(v.nid, e, 'Lösen fehlgeschlagen');
    },
  });
  /** Nur die Mutation DIESES Einsatzes gehört in seine Dialoge. */
  const imEinsatz = (m: {
    variables?: { einsatzId: number };
    error: unknown;
    isPending: boolean;
    reset: () => void;
  }): Speicherung => {
    const dieser = m.variables?.einsatzId === einsatzId;
    return { error: dieser ? m.error : null, isPending: dieser && m.isPending, reset: m.reset };
  };
  const bearbeitenSpeicherung = imEinsatz(bearbeitenMutation);
  const loeschSpeicherung = imEinsatz(loeschenMutation);
  const kanalSpeicherung = imEinsatz(kanalMutation);
  const heraufstufenSpeicherung = imEinsatz(heraufstufenMutation);
  const heraufstufenAuftragSpeicherung = imEinsatz(heraufstufenAuftragMutation);
  const bezugSpeicherung = imEinsatz(bezugMutation);
  const kanalAnlegen = (name: string, beschreibung?: string) =>
    kanalMutation.mutateAsync({ einsatzId, name, beschreibung });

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
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'chat');
  // Mitarbeit (LLH-1817) schreibt und ändert eigene Nachrichten, legt aber keinen Kanal an und
  // setzt weder Bezug noch Heraufstufung.
  const darfErfassen = darfImEinsatzErfassen(einsatz, 'chat');

  const nachrichten = [...(nachrichtenQuery.data?.pages.flat() ?? [])].sort((a, b) => a.id - b.id);
  // Nicht geladen ist nicht leer (LLH-2376): ohne Netz angehalten zählt wie gescheitert. Ohne
  // Kanalliste gibt es keinen Kanal und also keinen Nachrichtenabruf; auch dann ist der Strom
  // nicht geladen, nicht leer.
  const kanaeleNichtGeladen = ohneStand(kanaeleQuery);
  const nachrichtenNichtGeladen =
    kanaeleNichtGeladen || nachrichtenQuery.isError || angehaltenOhneStand(nachrichtenQuery);

  // Wählbare/auflösbare Bezug-Objekte je Typ aus den (lazy geladenen) Listen.
  const bezugOptionen: BezugOptionen = {
    schaden: (schaedenQuery.data ?? []).map((s) => ({ value: s.id, label: schadenLabel(s) })),
    uhs: (uhsQuery.data ?? []).map((u) => ({ value: u.id, label: uhsLabel(u) })),
    person: (personenQuery.data ?? []).map((p) => ({ value: p.id, label: personLabel(p) })),
    lagebericht: (lageberichteQuery.data ?? []).map((l) => ({
      value: l.id,
      label: lageberichtLabel(l),
    })),
    meldung: (meldungenQuery.data ?? []).map((m) => ({ value: m.id, label: meldungLabel(m) })),
    auftrag: (auftraegeQuery.data ?? []).map((a) => ({ value: a.id, label: auftragLabel(a) })),
  };

  // Kurzinfo fürs Bezug-Popover: Objekt in der passenden (lazy geladenen) Liste suchen.
  // `null`, wenn nicht (mehr) verfügbar → Tag bleibt ohne Popover.
  const bezugInfo = (typ: BezugTyp, zielId: number): BezugKurzinfo | null => {
    switch (typ) {
      case 'schaden': {
        const o = schaedenQuery.data?.find((x) => x.id === zielId);
        return o ? schadenInfo(o) : null;
      }
      case 'uhs': {
        const o = uhsQuery.data?.find((x) => x.id === zielId);
        return o ? uhsInfo(o) : null;
      }
      case 'person': {
        const o = personenQuery.data?.find((x) => x.id === zielId);
        return o ? personInfo(o) : null;
      }
      case 'lagebericht': {
        const o = lageberichteQuery.data?.find((x) => x.id === zielId);
        return o ? lageberichtInfo(o) : null;
      }
      case 'meldung': {
        const o = meldungenQuery.data?.find((x) => x.id === zielId);
        return o ? meldungInfo(o) : null;
      }
      case 'auftrag': {
        const o = auftraegeQuery.data?.find((x) => x.id === zielId);
        return o ? auftragInfo(o) : null;
      }
    }
  };

  const arbeitsflaeche = (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Unter `md` steht die Kanalauswahl als waagerechte Leiste über dem Strom, sonst bliebe
          auf 390 px für den Strom nichts. Bedingt gerendert, nicht bloß ausgeblendet: sonst
          stünden beide Navigationen im Baum und „unter md ist es die Leiste" wäre nicht
          prüfbar. Die Kanalanlage steht als eigener Knopf NEBEN der Tabliste, nicht als Segment
          (LFH-976): die Tabliste besitzt nur Kanäle. Die Segmente scrollen in ihrer Spalte, der
          Knopf bleibt stehen; `gap` hält mit dem Einzug der Segmentzellen den Zielabstand. */}
      {istSchmal && kanalId != null && (
        <div
          data-testid="kanal-leiste"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: token.marginXS,
            marginBottom: token.marginSM,
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, minWidth: 0, overflowX: 'auto' }}>
            <Segmentleiste
              beschriftung="Kanal"
              rolle="tablist"
              wert={kanalId}
              onWechsel={(neu) => setKanalAuswahl({ einsatzId, kanalId: neu })}
              optionen={sortiereKanaele(kanaele).map((k) => ({
                wert: k.id,
                // Ungelesen: Punkt in Bedienfarbe und die Zahl im Wortlaut — zweiter Kanal neben der
                // Farbe.
                label: k.ungelesen_anzahl > 0 ? `${k.name} (${k.ungelesen_anzahl})` : k.name,
                punkt: k.ungelesen_anzahl > 0 ? rollen.bedien : undefined,
              }))}
            />
          </div>
          {darfSchreiben && (
            <Button
              aria-label="Kanal anlegen"
              onClick={() => setKanalAnlageOffen(true)}
              style={{ flex: '0 0 auto' }}
            >
              <span aria-hidden>+</span> Kanal
            </Button>
          )}
        </div>
      )}
      {/* `flexWrap: 'nowrap'` ist tragend: `ant-row` bringt `flex-wrap: wrap` mit, und eine
          umbrechende Flex-Zeile bemisst sich an ihrem Inhalt, statt ihre Kinder auf die
          Containerhöhe zu strecken — die Begrenzung liefe ins Leere und die Eingabe stünde
          unter dem Bild. Unbedenklich, weil unter `md` nur ein Col in der Zeile steht. */}
      <Row
        // Unter `md` steht eine Spalte allein: Der negative Rand ragte über die Seitenrinne hinaus.
        gutter={istSchmal ? 0 : token.marginLG}
        style={{ flex: 1, minHeight: 0, flexWrap: 'nowrap', alignItems: 'stretch' }}
      >
        {!istSchmal && (
          <Col data-testid="kanal-spalte" md={6} lg={5} style={{ overflowY: 'auto' }}>
            <KanalListe
              kanaele={kanaele}
              aktiverKanalId={kanalId}
              onWechsel={(neuerKanalId) =>
                setKanalAuswahl({
                  einsatzId,
                  kanalId: neuerKanalId,
                })
              }
              darfSchreiben={darfSchreiben}
              rechteGrund={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'chat')}
              onKanalAnlegen={kanalAnlegen}
              kanalSpeicherung={kanalSpeicherung}
              ladend={kanaeleQuery.isLoading}
              fehler={kanaeleNichtGeladen}
              onNeuladen={() => void kanaeleQuery.refetch()}
            />
          </Col>
        )}
        {/* Der Strom ist selbst eine Flex-Spalte: Nachrichten wachsen (mit eigenem
            Scroll-Container), Eingabe und Hinweise bleiben als nicht scrollende
            Geschwister darunter verankert. */}
        <Col
          xs={24}
          md={istSchmal ? 24 : 18}
          lg={istSchmal ? 24 : 19}
          style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
        >
          {nachrichtenNichtGeladen && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginSM }}
              title="Nachrichten konnten nicht geladen werden"
            />
          )}
          {nachrichtenQuery.hasNextPage && (
            <div style={{ textAlign: 'center', marginBottom: token.marginSM }}>
              <Button
                onClick={() => nachrichtenQuery.fetchNextPage()}
                loading={nachrichtenQuery.isFetchingNextPage}
              >
                Ältere laden
              </Button>
            </div>
          )}
          <NachrichtenStrom
            /* Remount je Kanal: der Strom merkt sich, ob der Lesende unten steht und ab welcher
               id gezählt wird — beides gehört zu einem Kanal. Ohne den Schlüssel spränge die
               Sicht beim Wechsel nicht ans Ende, und die Pille zeigte eine Zahl aus fremden ids. */
            key={kanalId ?? 'kein-kanal'}
            nachrichten={nachrichten}
            fehler={nachrichtenNichtGeladen}
            eigeneSendungen={eigeneSendungen}
            kopfImFenster={kopfImFenster}
            eigeneBenutzerId={benutzer?.id ?? null}
            darfSchreiben={darfSchreiben}
            darfErfassen={darfErfassen}
            darfOriginal={darfOriginalLaden(einsatz, benutzer)}
            onBearbeiten={(n) => setBearbeitenAuswahl({ einsatzId, nachricht: n })}
            // mutateAsync: die Rückfrage schließt erst, wenn das Löschen angekommen ist.
            onLoeschen={(n) => loeschenMutation.mutateAsync({ einsatzId, nid: n.id })}
            loeschung={loeschSpeicherung}
            zeilenFehler={nachrichtFehler.grund}
            etbGesperrt={!darfZielmodulSchreiben(einsatz, 'etb', freigaben)}
            auftragGesperrt={!darfZielmodulSchreiben(einsatz, 'auftraege', freigaben)}
            onHeraufstufen={(n) => setHeraufstufenAuswahl({ einsatzId, nachricht: n })}
            onHeraufstufenAuftrag={(n) =>
              setHeraufstufenAuftragAuswahl({
                einsatzId,
                nachricht: n,
              })
            }
            onBezugSetzen={(n) => setBezugAuswahl({ einsatzId, nachricht: n })}
            onBezugLoeschen={(n) => bezugLoeschenMutation.mutate({ einsatzId, nid: n.id })}
            bezugLabel={(typ, zielId) => loeseBezugLabel(typ, zielId, bezugOptionen)}
            bezugInfo={bezugInfo}
          />
          {/* Das Fenster steht nicht an der neuesten Nachricht (LLH-1886): der Rückweg nach
              unten, lückenlos über den Cursor. */}
          {!kopfImFenster && (
            <div style={{ textAlign: 'center', marginBlock: token.marginSM }}>
              <Button
                onClick={() => nachrichtenQuery.fetchPreviousPage()}
                loading={nachrichtenQuery.isFetchingPreviousPage}
              >
                Neuere laden
              </Button>
            </div>
          )}
          {darfErfassen && kanalId !== null && (
            <NachrichtEingabe
              onSenden={(t, d, e) =>
                sendenMutation.mutateAsync({ text: t, dateien: d, erwaehnungen: e })
              }
              vorschlaege={erwaehnungsVorschlaege}
              senden={sendenMutation.isPending}
              fortschritt={sendenMutation.isPending ? anhangFortschritt.stand : null}
              fehler={sendenMutation.error}
            />
          )}
          {/* Statt der Eingabe: „Nur Ansicht · Grund“, kein Satz (LFH-1078). */}
          {!darfErfassen && (
            <div style={{ marginTop: token.marginSM }}>
              <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'chat', 'record')} />
            </div>
          )}
        </Col>
      </Row>
    </div>
  );

  return (
    <EinsatzSeite
      titel={modulName('chat')}

      meta={kanaeleQuery.isSuccess ? anzahl(kanaele.length, 'Kanal', 'Kanäle') : undefined}
      dataUpdatedAt={gemeinsamerDatenstand(
        kanaeleQuery.dataUpdatedAt,
        nachrichtenQuery.dataUpdatedAt,
      )}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('chat') },
          ]}
        />
      }
      fensterInhalt={{ inhalt: arbeitsflaeche, mindestHoehe: CHAT_MINDESTHOEHE }}
    >
      {istSchmal && darfSchreiben && (
        <KanalAnlegenDialog
          offen={kanalAnlageOffen}
          onSchliessen={() => setKanalAnlageOffen(false)}
          onKanalAnlegen={kanalAnlegen}
          speicherung={kanalSpeicherung}
        />
      )}
      <BezugDialog
        offen={bezugNachricht !== null}
        nachricht={bezugNachricht}
        optionen={bezugOptionen}
        senden={bezugSpeicherung.isPending}
        onAbbrechen={() => setBezugAuswahl(null)}
        // mutateAsync: die Erfassungshülle leert nur, wenn der Bezug angekommen ist.
        onBestaetigen={(typ, zielId) =>
          bezugNachricht
            ? bezugMutation.mutateAsync({ einsatzId, nid: bezugNachricht.id, typ, zielId })
            : Promise.reject(new Error('Keine Nachricht'))
        }
        speicherung={bezugSpeicherung}
      />
      <BearbeitenModal
        offen={bearbeiten !== null}
        nachricht={bearbeiten}
        senden={bearbeitenSpeicherung.isPending}
        onAbbrechen={() => setBearbeitenAuswahl(null)}
        onBestaetigen={(text) =>
          bearbeiten
            ? bearbeitenMutation.mutateAsync({ einsatzId, id: bearbeiten.id, text })
            : Promise.reject(new Error('Keine Nachricht'))
        }
        speicherung={bearbeitenSpeicherung}
      />
      <HeraufstufenModal
        offen={heraufstufen !== null}
        nachricht={heraufstufen}
        senden={heraufstufenSpeicherung.isPending}
        // Mit Meldung erfasst die Heraufstufung auch in den Meldungen (y3zh5ymv D8): deren
        // Freigabe und das Erfassungsrecht dort (LLH-2282) entscheiden, ob der Dialog es anbietet;
        // der Server prüft beides selbst (403).
        meldungenFrei={!istGesperrt('meldungen') && darfImEinsatzErfassen(einsatz, 'meldungen')}
        lageInMeldungen={darfImEinsatzSchreiben(einsatz, 'meldungen')}
        onAbbrechen={() => setHeraufstufenAuswahl(null)}
        // mutateAsync: die Erfassungshülle darf die Felder nur leeren, wenn der Eintrag angekommen
        // ist.
        onHeraufstufen={(typ, text, anhangIds, inMeldungseingang) =>
          heraufstufen
            ? heraufstufenMutation.mutateAsync({
                einsatzId,
                nid: heraufstufen.id,
                typ,
                text,
                anhangIds,
                inMeldungseingang,
              })
            : Promise.reject(new Error('Keine Quellnachricht'))
        }
        speicherung={heraufstufenSpeicherung}
      />
      <HeraufstufenAuftragModal
        einsatzId={einsatzId}
        offen={heraufstufenAuftrag !== null}
        nachricht={heraufstufenAuftrag}
        abschnitte={(abschnitteQuery.data ?? []).map((a) => ({ id: a.id, name: a.name }))}
        einheiten={(einheitenQuery.data ?? []).map((e) => ({ id: e.id, name: e.name }))}
        senden={heraufstufenAuftragSpeicherung.isPending}
        onAbbrechen={() => setHeraufstufenAuftragAuswahl(null)}
        // mutateAsync: die Erfassungshülle darf die Felder nur leeren, wenn der Auftrag angekommen
        // ist.
        onAnlegen={(daten) =>
          heraufstufenAuftrag
            ? heraufstufenAuftragMutation.mutateAsync({
                einsatzId,
                nid: heraufstufenAuftrag.id,
                daten,
              })
            : Promise.reject(new Error('Keine Quellnachricht'))
        }
        speicherung={heraufstufenAuftragSpeicherung}
      />
    </EinsatzSeite>
  );
}
