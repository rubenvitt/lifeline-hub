import { StaerkeSchreibweise } from '../anzeige/KuerzelErklaerung';
import { App, Breadcrumb, Button, Modal, Tree, type TreeDataNode } from 'antd';
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ladeEinsatz } from '../api/einsaetze';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { einsatzKeys } from '../api/queryKeys';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import { listeEinheiten, patcheEinheit } from '../api/einheiten';
import {
  listeAbschnitte,
  loeseAbschnittAuf,
  patcheAbschnitt,
  loeseAbschnittSprechgruppe,
  ordneAbschnittSprechgruppeZu,
  type AbschnittPatch,
} from '../api/einsatzabschnitte';
import type { Einheit, Einsatzabschnitt } from '../api/types';
import {
  SeitenFehler,
  SeitenLeer,
  SeitenSkeleton,
  StandVeraltetHinweis,
} from '../components/SeitenZustand';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconOrganigramm } from '../icons';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import EinsatzSeite from '../components/EinsatzSeite';
import { Paneel, Segmentleiste, Textstufe, Knopfreihe, useRollen } from '../components/instrument';
import { useViewport } from '../components/useViewport';
import { abschnittStaerken, einheitenImAbschnitt } from './einsatzabschnitte/abschnittStaerke';
import AbschnittKnoten from './einsatzabschnitte/AbschnittKnoten';
import AbschnittEinheiten from './einsatzabschnitte/AbschnittEinheiten';
import {
  schreibeSprechgruppen,
  type SprechgruppenAenderung,
  type SprechgruppenHandler,
  type SprechgruppenSchritt,
} from '../components/SprechgruppenAngabe';
import AbschnittDetail, { type AbschnittPatchHandler } from './einsatzabschnitte/AbschnittDetail';
import AbschnittAnlegenModal from './einsatzabschnitte/AbschnittAnlegenModal';
import { useFeldKonflikt } from '../components/useFeldKonflikt';
import { ausschnitt, ausschnittLeer, ausschnittText } from '../components/feldVermerk';
import {
  alsEingabe as alsVerbindungsEingabe,
  bereinigeVerbindungen,
} from '../components/verbindungen';
import { abrufZustand, isNichtGeladen } from '../api/abrufZustand';
import {
  lagekartePfad,
  parseAbschnittFeld,
  ABSCHNITTE_ANSICHT_ERLAUBT,
  ABSCHNITTE_NUR_ERLAUBT,
  type AbschnitteAnsicht,
} from '../routing/deeplinks';
import { useAdressWahl, useAdressWert } from '../routing/useAdressWert';
import { useFeldmarke } from '../routing/useFeldmarke';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { SprungKnopf } from '../components/Sprung';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { AuftraegeAmAbschnitt } from '../auftraege/AuftraegeDesEmpfaengers';
import type { Quelle } from '../api/abrufZustand';
import Organigramm from './einsatzabschnitte/Organigramm';
import { modulName } from '../einsatz/modulRegistry';
import { ZugPointerSensor } from '../components/zugPointerSensor';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { Filterhinweis, Sammelbanner } from '../components/instrument';
import { GesetzteWahlen } from '../components/FilterBereich';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { useGehaltenerBaum } from '../components/organigramm/useGehaltenerBaum';
import { wartendText } from '../components/organigramm/baumSchleuse';
import {
  einheitLoesText,
  einheitVerschiebeText,
  elternKeys,
  buildGliederungKnoten,
  removeEntfallenes,
  verschiebeText,
  type GliederungKnoten,
} from './einsatzabschnitte/gliederungDragKern';
import { ersterKritischer, isKritisch, nurKritische } from './einsatzabschnitte/nurKritische';
import {
  ObersteEbeneDropZone,
  DRAG_ANSAGEN,
  DropKnoten,
  DragHandle,
  DragMarke,
  useActiveDrag,
  type DropDaten,
  type DragDaten,
} from './einsatzabschnitte/GliederungDrag';
import VerschiebenDialog from './einsatzabschnitte/VerschiebenDialog';
import { useNewGesture } from './einsatzabschnitte/useNewGesture';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Der Abschnitt in der Wire-Form des PATCH (LLH-1945): Altwert und Vergleichswert des Feld-CAS
 * nach einem 409; Verbindungen ohne Kennung, wie die Zeile sie schickt.
 */
function abschnittWire(a: Einsatzabschnitt): Record<string, unknown> {
  return {
    name: a.name,
    kurzbezeichnung: a.kurzbezeichnung ?? null,
    leiter_id: a.leiter_id ?? null,
    ueber_abschnitt_id: a.ueber_abschnitt_id ?? null,
    bemerkung: a.bemerkung ?? null,
    rufname: a.rufname ?? null,
    abschnittsauftrag: a.abschnittsauftrag ?? null,
    verbindungen: bereinigeVerbindungen(alsVerbindungsEingabe(a.verbindungen)),
  };
}

/** Der aktuelle Wert lesbar für die Rückfrage: Namen statt Kennungen, Verbindungen als Werte. */
function abschnittAnzeige(a: Einsatzabschnitt, patch: AbschnittPatch): string | undefined {
  if ('leiter_id' in patch) return a.leiter_name ?? undefined;
  if ('verbindungen' in patch) return a.verbindungen.map((v) => v.wert).join(', ');
  return undefined;
}

/**
 * Zwei Ansichten derselben Daten (LFH-626): die Gliederung bearbeitet, das Organigramm liest,
 * druckt und übernimmt. Kein Nutzerschalter Tabelle ↔ Karte — das hier sind zwei Fragen.
 */
const ANSICHT_OPTIONEN = [
  { wert: 'gliederung', label: 'Gliederung' },
  { wert: 'organigramm', label: 'Organigramm' },
] as const satisfies readonly { wert: AbschnitteAnsicht; label: string }[];

/**
 * Der gezeigte Stand der Gliederung als antd-Baum. Die Struktur kommt aus der Schleuse
 * (`gezeigt`), Stärke und Einheitenzahl aus den frischen Listen: der Inhalt fließt.
 */
function buildBaum(
  gezeigt: readonly GliederungKnoten[],
  abschnitte: Einsatzabschnitt[],
  einheiten: Einheit[],
  ziehbar: boolean,
  onLeiterEintragen: ((abschnittId: number) => void) | undefined,
): TreeDataNode[] {
  return gezeigt.map(({ abschnitt: a, kinder }) => {
    const inhalt = (
      <AbschnittKnoten
        abschnitt={a}
        staerke={abschnittStaerken(abschnitte, einheiten, a.id).inklUnter}
        anzahlEinheiten={einheitenImAbschnitt(einheiten, a.id).length}
        onLeiterEintragen={onLeiterEintragen && (() => onLeiterEintragen(a.id))}
      />
    );
    return {
      key: a.id,
      title: ziehbar ? (
        <DropKnoten
          abschnitt={a}
          abschnitte={abschnitte}
          griff={<DragHandle daten={{ art: 'abschnitt', id: a.id, name: a.name }} />}
        >
          {inhalt}
        </DropKnoten>
      ) : (
        inhalt
      ),
      children: buildBaum(kinder, abschnitte, einheiten, ziehbar, onLeiterEintragen),
    };
  });
}

/**
 * Ein Umhang (LFH-1212): ein Abschnitt unter einen anderen (`nach` = `null`: oberste Ebene) oder
 * eine Einheit in einen Abschnitt. `quelle` sagt, wo der Grund einer Ablehnung steht: am Baum, im
 * Dialog oder — für das Rückgängig aus dem Toast — im Seitenhinweis.
 */
interface Verschiebung {
  /** Der Einsatz beim Auslösen: ein Rückgängig nach einem Einsatzwechsel trifft den alten. */
  einsatzId: number;
  art: DragDaten['art'];
  id: number;
  name: string;
  von: number | null;
  nach: number | null;
  /** `detail`: Hinzufügen und Lösen in „Zugeordnete Einheiten“ (LLH-2410). */
  quelle: 'drag' | 'menue' | 'rueckgaengig' | 'detail';
  /**
   * Nach dem Erfolg, VOR dem Abgleich des Zwischenspeichers: die gelöste Zeile hält ihre Stelle
   * (`useHoldGeloest`), bevor die Liste sie verliert.
   */
  beiErfolg?: () => void;
}

/** Was am Zeiger hängt, solange gezogen wird. */
function ActiveDragMarke() {
  const drag = useActiveDrag();
  return drag ? <DragMarke drag={drag} /> : null;
}

export default function EinsatzabschnittePage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  /** Der Abschnitt, den der zuletzt angewandte Link `?abschnitt=` nannte; `null`, wenn es ihn nicht gibt. */
  const [linkAbschnitt, setLinkAbschnitt] = useState<number | null>(null);
  /**
   * Auftrag des Hinweises „ohne Leiter“ (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen
   * Ausweg“): im Detail DIESES Abschnitts öffnet sich das Feld „Abschnittsleiter“. Gesetzt vom Knopf
   * am Knoten und vom Deeplink `?abschnitt=<id>&leiter=1`; das Feld nimmt ihn beim Öffnen zurück,
   * eine andere Wahl in der Gliederung auch.
   */
  const [leiterAuftrag, setLeiterAuftrag] = useState<{ id: number } | null>(null);
  // „Abschnitt anlegen“ ist eine Erfassung (LFH-1208, design.md D6): kein lokaler Entwurf mehr in
  // der Gliederung, den Datensatz gibt es erst nach dem Absenden.
  const [isAnlegenOpen, setIsAnlegenOpen] = useState(false);
  /**
   * Offener Dialog „Verschieben unter …“ (Abschnitts-ID) und offene Rückfrage „Auflösen“. Beide
   * halten IHREN Abschnitt fest: wechselt das Detail darunter (die Vorwahl nach einem fremden
   * Umhang), träfe die Bestätigung sonst einen anderen.
   */
  const [verschiebenFuer, setVerschiebenFuer] = useState<number | null>(null);
  /**
   * Altwert (Feld-CAS, LLH-1945) für Zug und Dialog: der gespeicherte Ort zu Beginn der Handlung
   * (`frontend/AGENTS.md`, Bedien-Leitlinie Punkt 4), festgehalten beim Greifen bzw. Öffnen. Der
   * Zwischenspeicher lädt währenddessen weiter; läse das Loslassen ihn erst dann, passte der
   * Vergleich auf einen fremden Umhang und überschriebe ihn still.
   */
  const zugVonRef = useRef<number | null>(null);
  const verschiebenVonRef = useRef<number | null>(null);
  const [aufloesenFuer, setAufloesenFuer] = useState<{ id: number; name: string } | null>(null);
  /** Gründe abgelehnter Umhänge, je Ort (LFH-1077): Baum, Dialog, Seitenhinweis. */
  const [dragFehler, setDragFehler] = useState<unknown>(null);
  const [dialogFehler, setDialogFehler] = useState<unknown>(null);
  const [rueckFehler, setRueckFehler] = useState<unknown>(null);
  /** Grund aus „Zugeordnete Einheiten“ (Hinzufügen, Lösen), unter der Liste (LLH-2410). */
  const [einheitenFehler, setEinheitenFehler] = useState<{
    fehler: unknown;
    titel: string;
  } | null>(null);
  /** Zugeklappte Abschnitte; alles andere steht offen, auch ein Abschnitt, der eben Kinder bekam. */
  const [zugeklappt, setZugeklappt] = useState<ReadonlySet<number>>(() => new Set());
  const weitereRef = useRef<HTMLSpanElement>(null);
  const { abBreite } = useViewport();
  const breit = abBreite('md');
  const { token } = useRollen();
  // Je Einsatz, damit ein Einsatzwechsel in derselben Instanz nicht die Ansicht des vorigen
  // mitnimmt (Muster `FahrzeugePage`).
  // Die Ansicht ist Zustand der Adresse (LLH-1826): sie überlebt Weg und Zurück, ein anderer Einsatz
  // ist eine andere Adresse. `?neu=1` gewinnt: der neue Abschnitt steht in der Gliederung (Review
  // LFH-626), auch solange der Auftrag noch auf den Einsatz wartet.
  const [searchParams] = useSearchParams();
  const [adressAnsicht, setzeAnsicht] = useAdressWert(
    'ansicht',
    ABSCHNITTE_ANSICHT_ERLAUBT,
    'gliederung',
  );
  const ansicht: AbschnitteAnsicht = searchParams.get('neu') === '1' ? 'gliederung' : adressAnsicht;
  // `?nur=kritisch` grenzt die Gliederung auf die kritischen Abschnitte ein (LLH-2428, ADR-0161):
  // das Ziel des Hinweises „n Abschnitte kritisch“. Nur in der Gliederung; jeder Wechsel der
  // Ansicht, ein Einzel-Deeplink und ein neu angelegter Abschnitt heben die Eingrenzung auf.
  const [nur, setNur] = useAdressWahl('nur', ABSCHNITTE_NUR_ERLAUBT);
  const eingrenzung = ansicht === 'gliederung' ? nur : undefined;
  const isHandy = useHandyRahmen() !== null;
  const selectAnsicht = (neu: AbschnitteAnsicht) => {
    setzeAnsicht(neu);
    setNur(undefined);
  };
  // Klappzustand des Organigramms hier, weil sein Druck im Seitenkopf steht (LLH-1836): vor dem
  // Druck alles aufklappen, im selben Zug (`useDrucken` öffnet den Dialog nach dem Commit).
  const [orgZugeklappt, setOrgZugeklappt] = useState<ReadonlySet<string>>(new Set());
  const druckWege = useDruckNebenwege({ vorDemDruck: () => setOrgZugeklappt(new Set()) });

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });

  // Cross-Modul-Deeplink: ?abschnitt=<id> selektiert den Abschnitt, sofern vorhanden; sonst steht
  // die Hinweisleiste (LLH-1827), bis ein Abschnitt gewählt wird.
  const deeplinkHinweis = useQueryParamSelektion(
    'abschnitt',
    deeplinkStand([abschnitteQuery]),
    (zid, params) => {
      const vorhanden = (abschnitteQuery.data ?? []).some((a) => a.id === zid);
      // Für die Feldmarke desselben Links: sie gilt nur dem Abschnitt, den der Link nennt.
      setLinkAbschnitt(vorhanden ? zid : null);
      if (!vorhanden) return false;
      setGewaehlt(zid);
      // Der Auftrag am Ziel (LLH-2431); ohne Schreibrecht öffnet er nichts und verfällt.
      setLeiterAuftrag(params.get('leiter') === '1' ? { id: zid } : null);
      // Aus dem Organigramm: das Detail steht in der Gliederung (LFH-626, D7).
      setzeAnsicht('gliederung');
      // Der einzelne Abschnitt gewinnt vor der Eingrenzung: er steht in der ganzen Gliederung.
      setNur(undefined);
    },
    ['leiter'],
  );

  // Schnellaktion: ?neu=1 öffnet die Erfassung eines neuen Abschnitts (Sprungpalette, LFH-506) —
  // dieselben Schritte wie `openAnlegen`, hier ausgeschrieben, weil die Funktion je Render neu
  // entsteht. Warten bis der Einsatz geladen ist; Param immer löschen, Erfassung nur bei
  // Schreibrecht. Beide Aufträge gelten einmal je Verlaufseintrag (`useLinkAuftrag`, LLH-1530): Bis
  // der Router die Räumung committet, steht der Parameter noch in `searchParams`, und ein neues
  // Recht (Einsatz lädt neu) öffnete die geschlossene Erfassung sonst ein zweites Mal.
  const neuAuftrag = useLinkAuftrag();
  const darfSchreibenRoh = darfImEinsatzSchreiben(einsatzQuery.data, 'einsatzabschnitte');
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    if (darfSchreibenRoh) {
      setIsAnlegenOpen(true);
      // Der neue Abschnitt steht danach gewählt in der Gliederung, nicht im Organigramm.
      setzeAnsicht('gliederung');
    }
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, darfSchreibenRoh, setzeAnsicht]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: einsatzKeys.abschnitte(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }

  const abschnitte = useMemo(() => abschnitteQuery.data ?? [], [abschnitteQuery.data]);
  /**
   * Live-Zufluss der Gliederung über die Schleuse (LFH-1212, `frontend/AGENTS.md`, „Zufluss der
   * `Datensicht`“): Zeiger, Fokus oder ein Zug in der Gliederung halten Menge, Ort und Folge der
   * Abschnitte; was ein anderer Arbeitsplatz umhängt, wartet im Sammelbanner. Entfallenes fällt
   * sofort weg (`removeEntfallenes`).
   */
  const frischerBaum = useMemo(() => buildGliederungKnoten(abschnitte), [abschnitte]);
  const zufluss = useGehaltenerBaum(frischerBaum);
  const gezeigterBaum = useMemo(
    () => removeEntfallenes(zufluss.stand.gezeigt, zufluss.stand.entfallen),
    [zufluss.stand],
  );
  // Die Regel des Zählers (`isKritisch`, auch in `useAlarmZeile`), aus dem frischen Bestand.
  const kritischIds = useMemo(
    () => new Set(abschnitte.filter(isKritisch).map((a) => a.id)),
    [abschnitte],
  );
  const baumGezeigt = useMemo(
    () => (eingrenzung != null ? nurKritische(gezeigterBaum, kritischIds) : gezeigterBaum),
    [eingrenzung, gezeigterBaum, kritischIds],
  );
  const wartet = wartendText({ ...zufluss.stand.wartend, entfallen: 0 });
  const sensoren = useSensors(
    // 5 px Weg, sonst begänne jeder Klick auf den Griff einen Zug (Muster UHS-Grundriss).
    useSensor(ZugPointerSensor, { activationConstraint: { distance: 5 } }),
  );
  const istGesperrt = useSprungSperre(einsatzId);
  // Für das Organigramm: eine fehlende Liste ist kein leerer Bestand (Stärke „—“ mit Grund).
  const einheitenZustand =
    einheitenQuery.data != null ? ('daten' as const) : abrufZustand(einheitenQuery);
  const einheitenQuelle: Quelle<Einheit> = useMemo(
    () => ({ zustand: einheitenZustand, daten: einheitenQuery.data ?? [] }),
    [einheitenZustand, einheitenQuery.data],
  );
  /**
   * Ohne Wahl steht der erste Abschnitt der Gliederung im Detail (LFH-1078): statt einer
   * Aufforderung „Wähle einen Abschnitt im Baum“ zeigt die Seite gleich einen. `gewaehlt` bleibt
   * die Wahl der Person; die Vorwahl ist nur ihr Rückfall.
   */
  const aktuell =
    gewaehlt != null
      ? (abschnitte.find((a) => a.id === gewaehlt) ?? null)
      : (abschnitte.find((a) => a.ueber_abschnitt_id == null) ?? null);
  /*
   * Ankunft unter `?nur=kritisch`, einmal je Verlaufseintrag und erst mit dem geladenen Bestand:
   * alles aufgeklappt, gewählt der erste kritische Abschnitt in Gliederungsfolge, wenn die
   * bisherige Wahl nicht kritisch ist. Eine Vorgabe, kein Zwang: die Wahl steht danach fest, auch
   * wenn ihr Abschnitt nicht mehr kritisch ist — das Detail springt niemandem unter der Hand weg.
   */
  const { key: verlaufsEintrag } = useLocation();
  const ankunftGeprueft = useRef<string | null>(null);
  const isAbschnitteLoaded = abschnitteQuery.isSuccess;
  const aktuellId0 = aktuell?.id ?? null;
  const hasAbschnittLink = searchParams.has('abschnitt');
  useEffect(() => {
    if (eingrenzung == null || !isAbschnitteLoaded) return;
    // Ein Einzel-Deeplink daneben wählt selbst und hebt die Eingrenzung auf.
    if (hasAbschnittLink) return;
    if (ankunftGeprueft.current === verlaufsEintrag) return;
    ankunftGeprueft.current = verlaufsEintrag;
    setZugeklappt(new Set());
    if (gewaehlt != null && kritischIds.has(gewaehlt)) return;
    setGewaehlt(ersterKritischer(frischerBaum, kritischIds) ?? aktuellId0);
  }, [
    eingrenzung,
    isAbschnitteLoaded,
    hasAbschnittLink,
    verlaufsEintrag,
    gewaehlt,
    kritischIds,
    frischerBaum,
    aktuellId0,
  ]);

  // Feldmarke `?feld=` (LLH-2432, `routing/useFeldmarke.ts`): der zweite Auftrag desselben Links.
  // Sie wartet, bis `?abschnitt=` angewandt und geräumt ist und der Einsatz geladen ist (bis dahin
  // zeichnet die Seite nur das Gerippe), und wirkt nur, wenn dessen Abschnitt gewählt im Detail der
  // Gliederung steht. Sonst (Abschnitt gibt es nicht, nur die Vorwahl steht, Link ohne Abschnitt)
  // verschwindet sie still.
  const feldmarke = useFeldmarke(
    parseAbschnittFeld,
    searchParams.has('abschnitt') || einsatzQuery.isLoading
      ? 'warten'
      : linkAbschnitt != null &&
          linkAbschnitt === gewaehlt &&
          aktuell?.id === gewaehlt &&
          ansicht === 'gliederung'
        ? 'bereit'
        : 'verwerfen',
    aktuell?.id ?? null,
  );

  // Zeilenweg (LFH-1208, design.md D2): EIN Feld je PATCH, nie der Stand vom Öffnen — so
  // überschreibt keine Zeile, was ein anderer Arbeitsplatz inzwischen geändert hat. Der Fehler
  // geht an die Zeile (`mutateAsync` lehnt ab), deshalb kein `onError`-Toast.
  const patch = useMutation({
    mutationFn: ({
      aid,
      patch: p,
      erwartet,
    }: {
      aid: number;
      etikett: string;
      patch: AbschnittPatch;
      erwartet?: Partial<AbschnittPatch>;
    }) => patcheAbschnitt(einsatzId, aid, p, erwartet),
    onSuccess: (aktualisiert, { etikett }) => {
      // Erst in den Cache, dann erfüllen: die Zeile zeigt den neuen Wert in derselben Runde, in der
      // sie die Eingabe schließt (Muster Einsatzdaten).
      qc.setQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(einsatzId), (alt) =>
        alt?.map((a) => (a.id === aktualisiert.id ? aktualisiert : a)),
      );
      invalidate();
      message.success(`${etikett} gespeichert`);
    },
  });
  /*
   * Feld-CAS mit dem einen Konfliktablauf (LLH-1945, `components/useFeldKonflikt`): die Schlüssel
   * des Patches gehen mit ihrem Wert beim Öffnen als `erwartet` mit; nach einem 409 vergleicht die
   * Seite mit der Wire-Form des frisch geladenen Abschnitts.
   */
  const konflikt = useFeldKonflikt();
  const loadAbschnittFrisch = async (aid: number) => {
    const liste = await qc.fetchQuery({
      queryKey: einsatzKeys.abschnitte(einsatzId),
      queryFn: () => listeAbschnitte(einsatzId),
      staleTime: 0,
    });
    return liste.find((a) => a.id === aid);
  };
  const patchHandler =
    (aid: number): AbschnittPatchHandler =>
    (etikett, p, alt) =>
      konflikt({
        etikett,
        erwartet: alt ? ausschnitt(alt, p) : undefined,
        speichern: async (erwartet) => {
          await patch.mutateAsync({ aid, etikett, patch: p, erwartet });
        },
        ladeFrisch: () => loadAbschnittFrisch(aid),
        // Ein inzwischen aufgelöster Abschnitt fehlt in der Liste: dann kein Feldkonflikt, der
        // Grund des Servers steht an der Angabe.
        aktuell: (frisch) =>
          frisch && {
            wert: ausschnitt(abschnittWire(frisch), p),
            anzeige: abschnittAnzeige(frisch, p),
          },
        text: ausschnittText,
        leer: ausschnittLeer,
      });
  /*
   * Sprechgruppen über die Einzelwege (LLH-1456, D1/D5): erst lösen, dann zuordnen, eine Anfrage
   * nach der anderen; die erste Ablehnung hält an und steht an der Zeile. Die Wege antworten ohne
   * Körper, deshalb wartet die Seite in jedem Fall auf den neu geladenen Stand. Jede wirksame
   * Änderung schreibt der Server ins Tagebuch, deshalb auch `etb`.
   */
  const sprechgruppen = useMutation({
    mutationFn: (v: {
      aid: number;
      aenderung: SprechgruppenAenderung;
      onSchritt: (schritt: SprechgruppenSchritt) => void;
    }) =>
      schreibeSprechgruppen({
        aenderung: v.aenderung,
        onSchritt: v.onSchritt,
        loesen: (id) => loeseAbschnittSprechgruppe(einsatzId, v.aid, id),
        zuordnen: (id) => ordneAbschnittSprechgruppeZu(einsatzId, v.aid, id),
        nachladen: () => {
          qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
          return qc.invalidateQueries({ queryKey: einsatzKeys.abschnitte(einsatzId) });
        },
      }),
    onSuccess: () => message.success('Sprechgruppen gespeichert'),
  });
  const sprechgruppenHandler =
    (aid: number): SprechgruppenHandler =>
    (aenderung, onSchritt) =>
      sprechgruppen.mutateAsync({ aid, aenderung, onSchritt });
  const aufloesen = useMutation({
    mutationFn: (aid: number) => loeseAbschnittAuf(einsatzId, aid),
    onSuccess: (_, aid) => {
      // Sofort aus der Liste: bis zum Neuabruf stünde der aufgelöste Abschnitt sonst als Vorwahl
      // mit bearbeitbaren Zeilen im Detail, und ein Speichern liefe ins Leere. Unterabschnitte
      // rücken serverseitig hoch; das bringt der Neuabruf.
      qc.setQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(einsatzId), (alt) =>
        alt?.filter((a) => a.id !== aid),
      );
      invalidate();
      setGewaehlt(null);
    },
  });

  const einsatzRef = useRef(einsatzId);
  einsatzRef.current = einsatzId;
  const setzeFehler = (v: Verschiebung, fehler: unknown) => {
    if (v.quelle === 'detail') {
      setEinheitenFehler(
        fehler == null
          ? null
          : { fehler, titel: v.nach === null ? 'Nicht gelöst' : 'Nicht zugeordnet' },
      );
      return;
    }
    (v.quelle === 'drag' ? setDragFehler : v.quelle === 'menue' ? setDialogFehler : setRueckFehler)(
      fehler,
    );
  };
  // Ein Einsatzwechsel in derselben Instanz räumt die Gründe: ihr Ort ist ein anderer Einsatz.
  useEffect(() => {
    setDragFehler(null);
    setDialogFehler(null);
    setRueckFehler(null);
    setEinheitenFehler(null);
    setVerschiebenFuer(null);
    setAufloesenFuer(null);
  }, [einsatzId]);

  /**
   * Umhängen per Zug oder Menü (LFH-1212): genau EIN Feld geht hinaus (`patcheAbschnitt` bzw.
   * `patcheEinheit`, Tri-State), ein mitgeschickter Name aus älterem Stand überschriebe sonst eine
   * gleichzeitige Umbenennung. Der Rückweg ist serverseitig derselbe PATCH, deshalb Rückgängig im
   * Toast statt Rückfrage (LFH-343). Der Zwischenspeicher zieht sofort nach, und die Schleuse
   * übernimmt das Ergebnis: die eigene Handlung wartet nicht hinter dem Banner.
   *
   * Feld-CAS (LLH-1945): `von` ist der gespeicherte Wert zu Beginn der Handlung (beim Rückgängig der
   * zuletzt gesetzte) und geht als `erwartet` mit. Hat ein anderer Arbeitsplatz inzwischen umgehängt,
   * fragt `useFeldKonflikt`; „Verwerfen und neu laden“ und Escape lassen die Handlung verfallen, die
   * Gliederung zeigt den frischen Stand, nichts wird als verschoben gemeldet.
   */
  const verschieben = useMutation({
    mutationFn: async (v: Verschiebung): Promise<'verschoben' | 'verfallen'> => {
      const ergebnis =
        v.art === 'abschnitt'
          ? await konflikt({
              etikett: `Über-Abschnitt von „${v.name}“`,
              erwartet: { ueber_abschnitt_id: v.von },
              speichern: async (erwartet) => {
                await patcheAbschnitt(v.einsatzId, v.id, { ueber_abschnitt_id: v.nach }, erwartet);
              },
              ladeFrisch: () =>
                qc.fetchQuery({
                  queryKey: einsatzKeys.abschnitte(v.einsatzId),
                  queryFn: () => listeAbschnitte(v.einsatzId),
                  staleTime: 0,
                }),
              aktuell: (liste) => {
                const a = liste.find((x) => x.id === v.id);
                if (!a) return undefined;
                const ueber = a.ueber_abschnitt_id ?? null;
                return {
                  wert: { ueber_abschnitt_id: ueber },
                  anzeige: liste.find((x) => x.id === ueber)?.name,
                };
              },
              text: (w) => String(w.ueber_abschnitt_id),
              leer: (w) => w.ueber_abschnitt_id == null,
            })
          : await konflikt({
              etikett: `Abschnitt von „${v.name}“`,
              erwartet: { abschnitt_id: v.von },
              speichern: async (erwartet) => {
                await patcheEinheit(v.einsatzId, v.id, { abschnitt_id: v.nach }, erwartet);
              },
              ladeFrisch: async () =>
                (
                  await qc.fetchQuery({
                    queryKey: einsatzKeys.einheiten(v.einsatzId),
                    queryFn: () => listeEinheiten(v.einsatzId),
                    staleTime: 0,
                  })
                ).find((x) => x.id === v.id),
              aktuell: (e) =>
                e && {
                  wert: { abschnitt_id: e.abschnitt_id ?? null },
                  anzeige: e.abschnitt_name ?? undefined,
                },
              text: (w) => String(w.abschnitt_id),
              leer: (w) => w.abschnitt_id == null,
            });
      return ergebnis === undefined ? 'verschoben' : 'verfallen';
    },
    // Jede Quelle räumt nur ihren eigenen Grund: ein Rückgängig aus dem Toast nimmt dem offenen
    // Dialog seinen nicht.
    onMutate: (v) => setzeFehler(v, null),
    onSuccess: (ergebnis, v) => {
      // Nach einem Einsatzwechsel gehört die Antwort nicht mehr zu dieser Ansicht.
      if (v.einsatzId !== einsatzRef.current) return;
      if (ergebnis === 'verfallen') {
        // Der frische Stand liegt schon im Cache (`ladeFrisch`); die Gliederung übernimmt ihn,
        // statt ihn hinter dem Banner warten zu lassen.
        const frisch = qc.getQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(v.einsatzId));
        if (v.art === 'abschnitt' && frisch) zufluss.uebernehmen(buildGliederungKnoten(frisch));
        invalidate();
        if (v.quelle === 'menue') setVerschiebenFuer(null);
        return;
      }
      // Die gelöste Zeile hält, bevor die Liste sie verliert (LLH-2410).
      v.beiErfolg?.();
      if (v.art === 'abschnitt') {
        const neu = (
          qc.getQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(v.einsatzId)) ?? []
        ).map((a) => (a.id === v.id ? { ...a, ueber_abschnitt_id: v.nach } : a));
        qc.setQueryData(einsatzKeys.abschnitte(v.einsatzId), neu);
        zufluss.uebernehmen(buildGliederungKnoten(neu));
        // Der neue Über-Abschnitt steht offen, sonst verschwände der Abschnitt im Zuklappen.
        if (v.nach !== null) {
          const nach = v.nach;
          setZugeklappt((alt) => {
            if (!alt.has(nach)) return alt;
            const rest = new Set(alt);
            rest.delete(nach);
            return rest;
          });
        }
      } else {
        qc.setQueryData<Einheit[]>(einsatzKeys.einheiten(v.einsatzId), (alt) =>
          alt?.map((e) => (e.id === v.id ? { ...e, abschnitt_id: v.nach } : e)),
        );
      }
      invalidate();
      // Nur der eigene Weg schließt den Dialog; ein Zug oder Rückgängig daneben lässt ihn offen.
      if (v.quelle === 'menue') setVerschiebenFuer(null);
      if (v.quelle === 'rueckgaengig') return;
      const nameVon = (aid: number | null) => abschnitte.find((a) => a.id === aid)?.name ?? '';
      const ziel = v.nach === null ? null : nameVon(v.nach);
      zeigeRueckgaengig(
        message,
        v.art === 'abschnitt'
          ? verschiebeText(v.name, ziel)
          : ziel === null
            ? einheitLoesText(v.name, nameVon(v.von))
            : einheitVerschiebeText(v.name, ziel),
        () =>
          verschieben.mutate({
            ...v,
            von: v.nach,
            nach: v.von,
            quelle: 'rueckgaengig',
            beiErfolg: undefined,
          }),
      );
    },
    onError: (fehler, v) => {
      if (v.einsatzId === einsatzRef.current) setzeFehler(v, fehler);
    },
  });

  function handleDragStart(e: DragStartEvent) {
    setDragFehler(null);
    zufluss.holdDrag(true);
    // Der Rückweg kommt aus dem gespeicherten Wert, nicht aus dem Griff: der Griff einer Einheit
    // trägt den wirksamen Abschnitt nur für die Sperre (LLH-1744), ein geerbter ist `null`.
    const drag = e.active.data.current as DragDaten | undefined;
    zugVonRef.current = !drag
      ? null
      : drag.art === 'abschnitt'
        ? (abschnitte.find((a) => a.id === drag.id)?.ueber_abschnitt_id ?? null)
        : (einheitenQuery.data?.find((x) => x.id === drag.id)?.abschnitt_id ?? null);
  }

  function handleDragCancel() {
    zufluss.holdDrag(false);
    zugVonRef.current = null;
  }

  function handleDragEnd(e: DragEndEvent) {
    zufluss.holdDrag(false);
    const von = zugVonRef.current;
    zugVonRef.current = null;
    const drag = e.active.data.current as DragDaten | undefined;
    const ziel = e.over?.data.current as DropDaten | undefined;
    // Gesperrte Ziele sind `disabled` und melden sich nie als `over`.
    if (!drag || !ziel) return;
    verschieben.mutate({
      einsatzId,
      art: drag.art,
      id: drag.id,
      name: drag.name,
      von,
      nach: ziel.zielId,
      quelle: 'drag',
    });
  }

  /**
   * Der Fokus kehrt nach dem Dialog zum Abschnitt zurück, an „Weitere Aktionen“ (LFH-1212). Sofort
   * beim Schließen; `nachDemSchliessen` holt ihn im Browser nach der Animation ein zweites Mal
   * (Muster `betreuung/MeldeVerlauf.tsx`).
   */
  const focusAbschnitt = useCallback(
    () => weitereRef.current?.querySelector('button')?.focus(),
    [],
  );
  const dialogOffen = verschiebenFuer !== null || aufloesenFuer !== null;
  const warOffen = useRef(false);
  useEffect(() => {
    if (warOffen.current && !dialogOffen) focusAbschnitt();
    warOffen.current = dialogOffen;
  }, [dialogOffen, focusAbschnitt]);
  // Erst eine neue Geste handelt im Dialog (`useNewGesture`): nicht das Enter aus dem Menü.
  const isNewGestureAufloesen = useNewGesture(aufloesenFuer !== null);

  function openVerschieben(aid: number) {
    setDialogFehler(null);
    verschiebenVonRef.current = abschnitte.find((a) => a.id === aid)?.ueber_abschnitt_id ?? null;
    setVerschiebenFuer(aid);
  }

  /*
   * Auflösen meldet seine Ablehnung im Detailpaneel, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“); die Zeilen melden ihre selbst. Der Grund gehört zum gezeigten
   * Abschnitt: ein neuer Versuch und der Wechsel des Abschnitts räumen ihn. Eine laufende Mutation
   * bleibt unberührt, `reset()` hängte ihr Ergebnis ab. Ref, damit der Effekt beim Wechsel die
   * AKTUELLE Mutation räumt, ohne je Render neu zu laufen.
   */
  const aufloesenMutationRef = useRef(aufloesen);
  aufloesenMutationRef.current = aufloesen;
  const clearDetailError = useCallback(() => {
    const m = aufloesenMutationRef.current;
    if (!m.isPending && m.error != null) m.reset();
  }, []);

  // Beim Wechsel des angezeigten Abschnitts räumen — auch wenn die Vorwahl wechselt, weil ein
  // anderer Arbeitsplatz den Abschnitt aufgelöst hat. Offene Zeilen räumt `key` am Detail.
  const aktuellId = aktuell?.id;
  useEffect(() => {
    clearDetailError();
  }, [aktuellId, clearDetailError]);

  function openAnlegen() {
    clearDetailError();
    setIsAnlegenOpen(true);
    setzeAnsicht('gliederung');
  }

  const baumDaten = useMemo(
    () =>
      buildBaum(
        baumGezeigt,
        abschnitte,
        einheitenQuery.data ?? [],
        darfSchreibenRoh,
        // Nur mit Schreibrecht: ohne nennt die Seite den Grund über dem Block (M16, M45).
        darfSchreibenRoh
          ? (abschnittId) => {
              setGewaehlt(abschnittId);
              // Ein neues Objekt je Klick: auch der zweite Klick am selben Knoten zählt.
              setLeiterAuftrag({ id: abschnittId });
              deeplinkHinweis.schliesse();
            }
          : undefined,
      ),
    [baumGezeigt, abschnitte, einheitenQuery.data, darfSchreibenRoh, deeplinkHinweis],
  );
  const aufgeklappt = useMemo(
    () => elternKeys(baumGezeigt).filter((k) => !zugeklappt.has(k)),
    [baumGezeigt, zugeklappt],
  );
  const verschiebenAbschnitt =
    verschiebenFuer != null ? (abschnitte.find((a) => a.id === verschiebenFuer) ?? null) : null;
  const personal = personalQuery.data ?? [];
  const alleEinheiten = einheitenQuery.data ?? [];

  // Zwei Werte, getrennt beschriftet: „eigene" (Bedeutung der Bestandszeile) und „inkl.
  // Unterabschnitte".
  const staerken = aktuell
    ? abschnittStaerken(abschnitte, einheitenQuery.data ?? [], aktuell.id)
    : { eigene: null, inklUnter: null };

  // Zwei Ebenen, getrennt gehalten:
  //
  // Seitenzustand — nur `einsatzQuery`. Ohne sie rendern weder Breadcrumb noch
  // `darfImEinsatzSchreiben(...)`; nur diese Query rechtfertigt einen Frühausstieg.
  //
  // Listenzustand — `abschnitteQuery` und alles Weitere entscheidet an der Stelle der Daten, nie
  // als Frühausstieg: sonst risse ein gescheiterter Nebenabruf die ganze Seite weg.
  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="einsatzabschnitte" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte');

  /**
   * Listenzustand der Gliederungs-Karte — der Fehler allein reicht als Bedingung nicht. Ohne Stand
   * (`isNichtGeladen`) tritt der Fehler an die Stelle des Baums; mit Stand bleibt der Baum stehen und
   * bekommt ein Banner: er ist echt, nur womöglich alt. Das gilt auch für einen Stand ohne
   * Abschnitte (LLH-2674).
   */
  // Ohne Netz angehalten sind die Abschnitte nicht geladen, nicht leer (LLH-2376).
  const listeGescheitert = isNichtGeladen(abschnitteQuery);
  const standVeraltet = abschnitteQuery.isError && !listeGescheitert;
  /**
   * Startfläche statt leerer Liste (LLH-2640): im Organigramm nur, wenn auch keine Einheit da ist
   * (sonst trägt es die Einheiten), in der Gliederung schon ohne Abschnitt. Solange sie steht, steht
   * im Kopf keine Null.
   */
  const startflaeche =
    abschnitteQuery.isSuccess &&
    !listeGescheitert &&
    abschnitte.length === 0 &&
    (ansicht !== 'organigramm' ||
      (einheitenQuelle.zustand === 'daten' && einheitenQuelle.daten.length === 0));
  const anfang = (
    <SeitenAnfang
      titel="Noch keine Abschnitte"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'einsatzabschnitte')}
      einstiege={[
        { label: 'Ersten Abschnitt anlegen', icon: IconOrganigramm, onClick: openAnlegen },
      ]}
    />
  );
  const wiederholeAbschnitte = () => void abschnitteQuery.refetch();

  // Hinzufügen, Lösen und Ziehen einer Einheit schreiben die Einheit: Freigabe Einheiten (LLH-2410)
  // und Schreibrecht dort (LLH-2282).
  const darfZuordnen =
    darfSchreiben && !istGesperrt('einheiten') && darfImEinsatzSchreiben(einsatz, 'einheiten');
  const einheitenListe = aktuell && (
    <AbschnittEinheiten
      einsatzId={einsatzId}
      abschnitt={aktuell}
      einheiten={alleEinheiten}
      abschnitte={abschnitte}
      darfZuordnen={darfZuordnen}
      laeuft={verschieben.isPending}
      fehler={einheitenFehler}
      onZuordnen={(e) =>
        verschieben.mutate({
          einsatzId,
          art: 'einheit',
          id: e.id,
          name: e.name,
          von: e.abschnitt_id ?? null,
          nach: aktuell.id,
          quelle: 'detail',
        })
      }
      onLoesen={(e, beiErfolg) =>
        verschieben.mutate({
          einsatzId,
          art: 'einheit',
          id: e.id,
          name: e.name,
          von: aktuell.id,
          nach: null,
          quelle: 'detail',
          beiErfolg,
        })
      }
      onRueckgaengig={(e, beiErfolg) =>
        verschieben.mutate({
          einsatzId,
          art: 'einheit',
          id: e.id,
          name: e.name,
          von: null,
          nach: aktuell.id,
          quelle: 'rueckgaengig',
          beiErfolg,
        })
      }
    />
  );

  return (
    <EinsatzSeite
      titel={modulName('einsatzabschnitte')}

      meta={
        abschnitteQuery.isSuccess && !startflaeche ? `${abschnitte.length} Abschnitte` : undefined
      }
      metaPlatzhalter="0 Abschnitte"
      // Gedruckt wird nur das Organigramm; die Gliederung hat keine Druckwurzel.
      weitere={
        ansicht === 'organigramm'
          ? { name: 'Weitere Aktionen zu den Einsatzabschnitten', eintraege: druckWege }
          : undefined
      }
      dataUpdatedAt={gemeinsamerDatenstand(
        abschnitteQuery.dataUpdatedAt,
        einheitenQuery.dataUpdatedAt,
        personalQuery.dataUpdatedAt,
      )}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('einsatzabschnitte') },
          ]}
        />
      }
      aktionen={
        <>
          {/* Der Umschalter steht auch ohne Schreibrecht: lesen kann jeder beide Ansichten. */}
          <Segmentleiste<AbschnitteAnsicht>
            beschriftung="Ansicht"
            optionen={ANSICHT_OPTIONEN}
            wert={ansicht}
            onWechsel={selectAnsicht}
          />
        </>
      }
      haupt={
        darfSchreiben && (
          <Button type="primary" onClick={openAnlegen}>
            Abschnitt anlegen
          </Button>
        )
      }
      hinweis={
        // Nur gesetzt, wenn er Inhalt hat: ein leerer Slot hielte Abstand frei. Das Rückgängig aus
        // dem Toast meldet seine Ablehnung hier: sein Ort ist kein Teil der Seite (LFH-1077).
        darfSchreiben && rueckFehler == null ? undefined : (
          <SeitenHinweise
            rechteFehlt={!darfSchreiben}
            rechteText={einsatzRechteGrund(einsatz, 'einsatzabschnitte')}
            fehler={rueckFehler}
            fehlerTitel="Nicht zurückgenommen"
            fehlerFallback="Rückgängig fehlgeschlagen"
          />
        )
      }
    >
      <DeeplinkHinweis lage={deeplinkHinweis} sache="Abschnitt" />
      {eingrenzung != null && (
        <div style={{ marginBottom: token.marginSM }}>
          {isHandy ? (
            <GesetzteWahlen
              gesetzt={[{ text: 'Nur kritisch', onAufheben: () => setNur(undefined) }]}
            />
          ) : (
            <Filterhinweis
              merkmale={['kritisch']}
              onZuruecksetzen={() => setNur(undefined)}
              dinge="Abschnitten"
            />
          )}
        </div>
      )}
      {ansicht === 'organigramm' ? (
        abschnitteQuery.isLoading ? (
          <SeitenSkeleton />
        ) : listeGescheitert ? (
          <SeitenFehler
            text="Abschnitte konnten nicht geladen werden"
            ursache={abschnitteQuery.error}
            onWiederholen={() => void abschnitteQuery.refetch()}
          />
        ) : abschnitte.length === 0 &&
          einheitenQuelle.zustand === 'daten' &&
          einheitenQuelle.daten.length === 0 ? (
          // Leer nur, wenn BEIDE Quellen da sind: ohne Einheiten wäre „keine Abschnitte“ eine
          // Aussage über eine Lage, die niemand geprüft hat.
          anfang
        ) : (
          // Ein veralteter Stand steht in der Standzeile des Organigramms, nicht als Balken
          // darüber: sein Wechsel schöbe den Baum unter dem Zeiger (LLH-1927).
          <Organigramm
            zugeklappt={orgZugeklappt}
            onZugeklappt={setOrgZugeklappt}
            einsatz={einsatz}
            abschnitte={abschnitte}
            einheiten={einheitenQuelle}
            datenstand={gemeinsamerDatenstand(
              abschnitteQuery.dataUpdatedAt,
              einheitenQuery.dataUpdatedAt,
            )}
            veraltet={
              standVeraltet
                ? {
                    deckt: [einsatzKeys.abschnitte(einsatzId)],
                    onWiederholen: wiederholeAbschnitte,
                  }
                : undefined
            }
          />
        )
      ) : (
        /* Unter `md` stapeln statt einer 360-px-Spalte neben dem Detail. Kein Collapse:
          gestapelt trägt die Gliederung dieselbe Bedienung wie breit. Der Zugkontext umfasst
          beide Spalten: eine Einheit wird aus dem Detail in den Baum gezogen. */
        <DndContext
          sensors={sensoren}
          collisionDetection={pointerWithin}
          // Die Griffe sind keine Tastaturziele: keine Anleitung, nur deutsche Ansagen beim Ziehen.
          accessibility={{
            announcements: DRAG_ANSAGEN,
            screenReaderInstructions: { draggable: '' },
          }}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div
            data-testid="abschnitte-rahmen"
            style={{
              display: 'flex',
              flexDirection: breit ? 'row' : 'column',
              gap: token.margin,
              alignItems: breit ? 'flex-start' : 'stretch',
            }}
          >
            <div
              data-testid="abschnitte-gliederung"
              style={breit ? { flex: '0 0 360px', minWidth: 0 } : { width: '100%' }}
            >
              <Paneel
                titel="Gliederung"
                // Die Schreibweise der Stärke steht einmal sichtbar (LLH-1750).
                meta={
                  abschnitteQuery.isSuccess && !startflaeche ? (
                    <>
                      {abschnitte.length} · Stärke <StaerkeSchreibweise />
                    </>
                  ) : undefined
                }
                koerperPolster
              >
                {/* Drei Zustände in dieser Reihenfolge: eine Weiche auf die Länge der Liste wäre
                auch beim Laden und im Fehlerfall wahr. Solange geladen wird, wird über die
                Menge nichts behauptet.

                Der Fehlerzweig trägt zusätzlich die Mengenbedingung (`listeGescheitert`): er
                verdrängt den Baum nur, wenn es keinen gibt. */}
                {abschnitteQuery.isLoading ? (
                  <SeitenSkeleton />
                ) : listeGescheitert ? (
                  <SeitenFehler
                    text="Abschnitte konnten nicht geladen werden"
                    ursache={abschnitteQuery.error}
                    onWiederholen={() => void abschnitteQuery.refetch()}
                  />
                ) : abschnitte.length === 0 ? (
                  anfang
                ) : (
                  <>
                    {/* Der Bereich der Schleuse: Standzeile, Baum und Wurzelzone. Der Weg zum
                      Banner taut nicht auf. */}
                    <div data-lfh="gliederung-bereich" {...zufluss.bereich}>
                      {/* Feste Höhe wie im Gerüst des Organigramms: der Wechsel zwischen „Live“,
                        „Live pausiert“ und dem Banner verschiebt den Baum nicht. */}
                      <div
                        ref={zufluss.standRef}
                        tabIndex={-1}
                        data-lfh="gliederung-stand"
                        style={{
                          height: token.controlHeight + 2 * token.paddingXS + 2,
                          // Die Höhe ist am Handy Luft genug: ohne Polster darüber und Abstand darunter
                          // steht der erste Abschnitt unter 300 px. Der Rahmen des Banners fällt auf
                          // die Linie des Kopfs.
                          marginTop: isHandy ? -token.padding - 1 : undefined,
                          marginBottom: isHandy ? 0 : token.marginXS,
                          display: 'flex',
                        }}
                      >
                        {wartet !== null ? (
                          <Sammelbanner
                            aktion={{ label: 'anzeigen', onKlick: zufluss.anzeigen }}
                            style={{
                              flex: '1 1 auto',
                              minWidth: 0,
                              flexWrap: 'nowrap',
                              boxSizing: 'border-box',
                            }}
                          >
                            {wartet}
                          </Sammelbanner>
                        ) : (
                          !standVeraltet && (
                            <span style={{ alignSelf: 'center' }}>
                              <Textstufe stufe="textKlein" ton="gedaempft">
                                {zufluss.offen ? 'Live' : 'Live pausiert'}
                              </Textstufe>
                            </span>
                          )
                        )}
                        {/* Ein veralteter Stand steht hier statt „Live“, nicht als Balken über
                          dem Baum: die Zeile hält ihre Höhe (LLH-1927). */}
                        {standVeraltet && (
                          <span
                            style={{
                              alignSelf: 'center',
                              marginInlineStart: wartet !== null ? token.marginXS : 0,
                            }}
                          >
                            <StandVeraltetHinweis
                              deckt={[einsatzKeys.abschnitte(einsatzId)]}
                              onWiederholen={() => {
                                // Glückt der Abruf, geht der Knopf; der Fokus bleibt im Bereich.
                                zufluss.standRef.current?.focus({ preventScroll: true });
                                wiederholeAbschnitte();
                              }}
                            />
                          </span>
                        )}
                      </div>
                      {dragFehler != null && (
                        <div style={{ marginBottom: token.marginSM }}>
                          <SpeicherFehler
                            fehler={dragFehler}
                            titel="Nicht verschoben"
                            fallback="Verschieben fehlgeschlagen"
                          />
                        </div>
                      )}
                      {eingrenzung != null && baumGezeigt.length === 0 ? (
                        // Kein Weg hinaus hier: das Band darüber trägt „Filter zurücksetzen“.
                        <SeitenLeer titel="Kein Abschnitt kritisch" />
                      ) : (
                        <Tree
                          treeData={baumDaten}
                          selectedKeys={aktuell ? [aktuell.id] : []}
                          expandedKeys={aufgeklappt}
                          onExpand={(_keys, { node, expanded }) => {
                            const key = Number(node.key);
                            setZugeklappt((alt) => {
                              const neu = new Set(alt);
                              if (expanded) neu.delete(key);
                              else neu.add(key);
                              return neu;
                            });
                          }}
                          onSelect={(keys) => {
                            setGewaehlt(keys.length ? Number(keys[0]) : null);
                            setLeiterAuftrag(null);
                            deeplinkHinweis.schliesse();
                          }}
                        />
                      )}
                      {darfSchreiben && <ObersteEbeneDropZone abschnitte={abschnitte} />}
                    </div>
                  </>
                )}
              </Paneel>
            </div>

            <Paneel
              style={{ flex: 1, width: breit ? undefined : '100%' }}
              koerperPolster
              titel={aktuell ? `Abschnitt: ${aktuell.name}` : 'Kein Abschnitt gewählt'}
              // Sprung in die Lagekarte mit Fokus auf diesen Abschnitt (LLH-1349): kein Eintrag im
              // Menü der Handlungen (LFH-616), steht auch ohne Schreibrecht; ohne Freigabe der
              // Lagekarte gesperrt mit Grund (LFH-888). Die Karte fokussiert und räumt `?abschnitt=`.
              aktion={
                aktuell ? (
                  <SprungKnopf
                    to={lagekartePfad(einsatzId, { abschnitt: aktuell.id })}
                    gesperrt={istGesperrt('lagekarte')}
                  >
                    Auf Karte zeigen
                  </SprungKnopf>
                ) : undefined
              }
            >
              {/* Ohne Abschnitt (leere Gliederung, Ladefehler) trägt der Titel den Zustand; den
                Weg hinaus zeigt der Leerzustand der Gliederung. */}
              {aktuell && (
                <>
                  {/* `key`: ein Wechsel des Abschnitts schließt jede offene Zeile, sonst
                      speicherte ihr Entwurf in den nächsten. Den Über-Abschnitt ändert das
                      Umhängen (Ziehen, „Verschieben unter …“, LFH-1212), keine Zeile. */}
                  <AbschnittDetail
                    key={aktuell.id}
                    abschnitt={aktuell}
                    abschnitte={abschnitte}
                    personal={personal}
                    einsatzId={einsatzId}
                    staerken={staerken}
                    darfSchreiben={darfSchreiben}
                    onPatch={patchHandler(aktuell.id)}
                    onSprechgruppen={sprechgruppenHandler(aktuell.id)}
                    feldmarke={feldmarke}
                    // Erst mit geladenem Einsatz: vorher ist das Recht unbekannt, und der
                    // Auftrag verfiele an einem Feld, das gleich schreibbar wird.
                    leiterOeffnen={
                      einsatz != null && leiterAuftrag?.id === aktuell.id ? leiterAuftrag : null
                    }
                    onLeiterAuftragErledigt={() => setLeiterAuftrag(null)}
                    personalGesperrt={istGesperrt('personal')}
                  />

                  {darfSchreiben && (
                    <div style={{ marginTop: token.marginLG }}>
                      <DetailError error={aufloesen.error} />
                      {/* „Verschieben unter …“ ist der Weg ohne Ziehen (LFH-1212); „Auflösen“
                          steht rot im Menü und fragt nach (LFH-683). */}
                      <span ref={weitereRef} style={{ display: 'inline-flex' }}>
                        <MenueAusloeser
                          eintraege={[
                            { key: 'verschieben', label: 'Verschieben unter …' },
                            { key: 'aufloesen', label: 'Auflösen', gefahr: true },
                          ]}
                          zugaenglicherName={`Weitere Aktionen zu Abschnitt ${aktuell.name}`}
                          onWahl={(key) => {
                            clearDetailError();
                            if (key === 'verschieben') openVerschieben(aktuell.id);
                            else setAufloesenFuer({ id: aktuell.id, name: aktuell.name });
                          }}
                        />
                      </span>
                    </div>
                  )}

                  {einheitenListe}
                  <AuftraegeAmAbschnitt einsatzId={einsatzId} abschnittId={aktuell.id} />
                </>
              )}
            </Paneel>
          </div>
          <DragOverlay dropAnimation={null}>
            <ActiveDragMarke />
          </DragOverlay>
        </DndContext>
      )}
      <VerschiebenDialog
        abschnitt={verschiebenAbschnitt}
        abschnitte={abschnitte}
        laeuft={verschieben.isPending && verschieben.variables?.quelle === 'menue'}
        fehler={dialogFehler}
        onWahl={(nach) => {
          if (!verschiebenAbschnitt) return;
          verschieben.mutate({
            einsatzId,
            art: 'abschnitt',
            id: verschiebenAbschnitt.id,
            name: verschiebenAbschnitt.name,
            von: verschiebenVonRef.current,
            nach,
            quelle: 'menue',
          });
        }}
        onAbbrechen={() => setVerschiebenFuer(null)}
        nachDemSchliessen={focusAbschnitt}
      />
      {/* Die Rückfrage vor dem Unumkehrbaren steht als `<Modal>`, nicht im Menü (LFH-683). Sie
          nennt ihren Abschnitt und schließt, wenn er entfällt. */}
      <Modal
        open={aufloesenFuer !== null && abschnitte.some((a) => a.id === aufloesenFuer.id)}
        title={aufloesenFuer ? `Abschnitt „${aufloesenFuer.name}“ auflösen?` : undefined}
        onCancel={() => {
          if (isNewGestureAufloesen()) setAufloesenFuer(null);
        }}
        focusable={{ focusTriggerAfterClose: false }}
        afterClose={focusAbschnitt}
        destroyOnHidden
        footer={
          <Knopfreihe fuss>
            <Button
              onClick={() => {
                if (isNewGestureAufloesen()) setAufloesenFuer(null);
              }}
            >
              Abbrechen
            </Button>
            <Button
              danger
              onClick={() => {
                if (!aufloesenFuer || !isNewGestureAufloesen()) return;
                setAufloesenFuer(null);
                clearDetailError();
                aufloesen.mutate(aufloesenFuer.id);
              }}
            >
              Abschnitt auflösen
            </Button>
          </Knopfreihe>
        }
      >
        Unter-Abschnitte rücken hoch, zugeordnete Einheiten werden „nicht zugeordnet“.
      </Modal>
      {darfSchreiben && (
        <AbschnittAnlegenModal
          open={isAnlegenOpen}
          einsatzId={einsatzId}
          abschnitte={abschnitte}
          onAngelegt={(neuId) => {
            // Die eigene Handlung wartet nicht hinter dem Banner der Schleuse (LFH-1212).
            zufluss.uebernehmen(
              buildGliederungKnoten(
                qc.getQueryData<Einsatzabschnitt[]>(einsatzKeys.abschnitte(einsatzId)) ?? [],
              ),
            );
            setGewaehlt(neuId);
            setzeAnsicht('gliederung');
            // Der neue Abschnitt ist nicht kritisch: unter der Eingrenzung stünde er nicht da.
            setNur(undefined);
          }}
          onClose={() => setIsAnlegenOpen(false)}
        />
      )}
    </EinsatzSeite>
  );
}

/** Grund eines abgelehnten Auflösens im Detailpaneel, über dem Menü (LFH-1077). */
function DetailError({ error }: { error: unknown }) {
  const { token } = useRollen();
  if (error == null) return null;
  return (
    <div style={{ marginBottom: token.marginSM }}>
      <SpeicherFehler fehler={error} titel="Nicht aufgelöst" fallback="Auflösen fehlgeschlagen" />
    </div>
  );
}
