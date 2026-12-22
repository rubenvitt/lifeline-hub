import { Alert, App, Breadcrumb, Button, Form, Modal, Space, Typography, theme } from 'antd';
import EinsatzSeite from '../components/EinsatzSeite';
import { Select } from '../components/Select';
import { BemerkungZelle } from '../components/BemerkungZelle';
import { useBemerkungMitAltwert } from '../components/useBemerkungMitAltwert';
import { ErfassungsModal } from '../components/Erfassung';
import { MengenFeld } from '../components/MengenFeld';
import Datensicht, {
  HERVORGEHOBEN,
  scrolleZurZeile,
  spaltenFuer,
  useSpalteAusgeblendet,
} from '../components/Datensicht';
import { useListenGedaechtnis, type GedaechtnisSpalte } from '../components/listenGedaechtnis';
import {
  nichtGefundenInhalt,
  SeitenFehler,
  SeitenStandVeraltet,
} from '../components/SeitenZustand';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeNachforderungen } from '../api/nachforderungen';
import { KennungsLink } from '../components/kennungsLink';
import { darfImEinsatzSchreiben, isEinsatzGesperrt } from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { listeMaterial } from '../api/material';
import {
  bucheMaterialBewegung,
  updateDisposition,
  disponiereMaterial,
  listEinsatzMaterial,
  listEntlassenesMaterial,
  loeseNachforderung,
  nimmAusDemEinsatz,
  nimmHerausnahmeZurueck,
  reaktiviereDisposition,
  setzeMaterialStatus,
  storniereDisposition,
  verknuepfeNachforderung,
  type MaterialBewegungEingabe,
  type MaterialOrtPatch,
  type MaterialPatch,
} from '../api/einsatzMaterial';
import { MATERIAL_BEMERKUNG_MAX } from '../api/eingabegrenzen';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinsatzMaterial, MaterialArt, MaterialStatus } from '../api/types';
import { kraefteuebersichtPfad, nachforderungenPfad } from '../routing/deeplinks';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import MaterialVerdichtung from '../kraefte/MaterialVerdichtung';
import MaterialOrtAngabe, {
  ortSuchText,
  useMaterialOrtKontext,
} from '../kraefte/MaterialOrtAngabe';
import { buildOrtGruppierung, buildOrtOptions, ortFilter } from '../kraefte/materialOrtWahl';
import { useMaterialOrt } from '../kraefte/useMaterialOrt';
import {
  AUFGEBRAUCHT,
  isAufgebraucht,
  materialDarstellung,
  materialStatusOptionen,
  materialStatusWahl,
  mengeText,
  OHNE_ORT_WERT,
  ortPostFields,
  ortText,
  ortVon,
  STUECK_IM_EINSATZ,
  stueckeImEinsatz,
  type MaterialOrtRef,
} from '../kraefte/materialPosten';
import MaterialAngabenModal from '../kraefte/MaterialAngabenModal';
import MaterialAufteilenModal from '../kraefte/MaterialAufteilenModal';
import MaterialAusgabeModal, { type AusgabeModus } from '../kraefte/MaterialAusgabeModal';
import MaterialMengeModal from '../kraefte/MaterialMengeModal';
import MaterialAdhocDialog from '../kraefte/MaterialAdhocDialog';
import { Feld, Segmentleiste, Knopfreihe } from '../components/instrument';
import type { MenueEintrag } from '../components/MenueAusloeser';
import StatusWahl, { type StatusOption } from '../components/StatusWahl';
import { materialStatus } from '../theme/statusFarben';
import { useDichte } from '../theme/ThemeModeProvider';
import { menueSpaltenBreite } from '../components/menueSpalte';
import DemoMarke from '../components/DemoMarke';
import { demoGroupedOptions, type AuswahlOption } from '../stammdaten/demoAuswahl';
import { useZeilenFehler } from '../components/useZeilenFehler';
import {
  OffeneBearbeitungGrundZeile,
  OffeneBearbeitungProvider,
} from '../components/offeneBearbeitung';
import { useOptimistischesZeilenUpdate } from '../kraefte/useOptimistischesZeilenUpdate';
import { useMaterialStatusQuittung } from '../kraefte/useStatusQuittung';
import { istKeyFreigegeben, modulName } from '../einsatz/modulRegistry';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { schliesseRueckgaengig, zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { useEigeneRuecknahme } from '../kraefte/useEigeneRuecknahme';
import EntlassenBlock from '../kraefte/EntlassenBlock';
import { ausgelassenSatz } from '../kraefte/ruecknahmeSatz';
import { useNewGesture } from './einsatzabschnitte/useNewGesture';
import { nachforderungName } from '../nachforderungen/nachforderungName';
import { Marke } from '../components/instrument/Marke';
import { useAdressWert } from '../routing/useAdressWert';
import { pflicht } from '../components/pflichtRegel';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { IconHierarchie, IconLagerhalle, IconPlus } from '../icons';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import EinheitBildenDialog from '../kraefte/EinheitBildenDialog';
import { istErwartet } from '../kraefte/erwartet';
import { useSprungSperre } from '../einsatz/useSprungSperre';

/**
 * Die Farbentscheidung für den Materialstatus liegt in `theme/statusFarben.ts` (`materialStatus`).
 * Diese Datei hält nur Reihenfolge und Filterwerte, abgeleitet aus der Vertragskarte — ein
 * Behandlungsweg für dieses Enum, gemeinsam mit `kraefte/MaterialAmOrt.tsx`.
 */
const STATUS_REIHENFOLGE = Object.keys(materialStatus) as MaterialStatus[];

/**
 * Menüwerte mit `darstellung` (`materialStatusWahl`, geteilt mit Material am Ort). Je Art nur die
 * erlaubten Status (LLH-1224 D3): ein Verbrauchsgut kennt „verbraucht“ und „Desinfektion nötig“
 * nicht, es wird ausgegeben.
 */
function statusOptionen(em: EinsatzMaterial): StatusOption<MaterialStatus>[] {
  return materialStatusWahl(em.art);
}

/** Gruppe und Filterwert eines Postens: aufgebraucht vor dem Status (LLH-1224 D15). */
type StatusGruppe = MaterialStatus | typeof AUFGEBRAUCHT;
function statusGruppe(em: EinsatzMaterial): StatusGruppe {
  return isAufgebraucht(em) ? AUFGEBRAUCHT : em.status;
}
const GRUPPEN_REIHENFOLGE: StatusGruppe[] = [...STATUS_REIHENFOLGE, AUFGEBRAUCHT];
function gruppenEtikett(w: string): string {
  return w === AUFGEBRAUCHT ? AUFGEBRAUCHT : (materialStatus[w as MaterialStatus]?.label ?? w);
}
/**
 * Bezeichnung mit Marken. Ist die Spalte „Kategorie“ ausgeblendet (unter `xxl` per Breite, oder von
 * Hand), steht die Kategorie gedämpft als zweite Zeile unter der Bezeichnung, damit sie auch am
 * Fükw zu lesen ist (LLH-1093); die Marken teilen diese Zeile, statt eine dritte zu öffnen. Im
 * Kartenzweig nicht: dort trägt nur die Suche sie (design.md D13).
 */
function BezeichnungZelle({
  em,
  herkunft,
}: {
  em: EinsatzMaterial;
  herkunft?: (nachforderungId: number) => ReactNode;
}) {
  const kategorieAusgeblendet = useSpalteAusgeblendet('kategorie');
  const marken = [
    em.ist_adhoc && <Marke key="adhoc">ad-hoc</Marke>,
    em.ist_demo && <DemoMarke key="demo" />,
    // Bestandsdoppel eines bestimmten Stücks (LLH-1528): aufgelöst über „Aus dem Einsatz nehmen“
    // oder „Als Gerät führen“.
    em.is_bestandsdoppel && <Marke key="doppelt">doppelt</Marke>,
  ];
  // Herkunft aus einer Nachforderung (LLH-1226 D11) als eigene Zeile darunter, auch im Kartenmodus.
  // Dort rendert der Kartentitel diese Zelle in einem fetten `<strong>` (einem Inline-Element):
  // deshalb ein Span als Block, im normalen Gewicht (Review).
  const bezug = em.nachforderung_id != null && herkunft && (
    <span data-lfh="material-herkunft" style={{ display: 'block', fontWeight: 'normal' }}>
      {herkunft(em.nachforderung_id)}
    </span>
  );
  if (kategorieAusgeblendet && em.kategorie) {
    return (
      <>
        <div>{em.bezeichnung}</div>
        <Space wrap>
          <Typography.Text type="secondary" style={{ overflowWrap: 'anywhere' }}>
            {em.kategorie}
          </Typography.Text>
          {marken}
        </Space>
        {bezug}
      </>
    );
  }
  // `wrap`: die Marken rutschen unter die Bezeichnung, statt die Spalte zu verbreitern.
  return (
    <>
      <Space wrap>
        {em.bezeichnung}
        {marken}
      </Space>
      {bezug}
    </>
  );
}

/**
 * Filterwerte auf der eigenen Materialachse (fünf Status und „aufgebraucht“), nicht auf der
 * Kräfte-Kategorie.
 */
const STATUS_FILTER_WERTE = GRUPPEN_REIHENFOLGE.map((s) => ({
  value: s,
  text: gruppenEtikett(s),
}));

type MaterialSpalteKey =
  'bezeichnung' | 'kategorie' | 'ort' | 'menge' | 'status' | 'traeger' | 'bemerkung' | 'aktionen';

/**
 * Was das Listengedächtnis beim Aufbau der Seite prüft (LLH-1096, Herleitung in `FahrzeugePage.tsx`):
 * feste Achsen mit ihren Werten; Kategorie, Ort und Träger nehmen ihre Werte aus den Zeilen und den
 * Namen der Orte (`ausDaten`). Muss zu `spalten` passen.
 */
const GEDAECHTNIS_SPALTEN: readonly GedaechtnisSpalte[] = [
  { key: 'bezeichnung', sortWert: true },
  { key: 'menge', sortWert: true },
  { key: 'status', sortWert: true, filter: { werte: STATUS_FILTER_WERTE } },
];
const GEDAECHTNIS_AUS_DATEN: readonly MaterialSpalteKey[] = ['kategorie', 'ort', 'traeger'];

/** Werte des Disponier-Dialogs für Stamm-Material. Der Ort steht außerhalb der Werte (D7). */
interface StammDisposition {
  material_id: number;
  menge: number;
}

/** Gruppierung der Liste (LLH-1225 D4): Vorgabe Ort, die Frage des Tickets ist „was ist wo“. */
type Gruppierung = 'ort' | 'status';
/** Werte von `?gruppierung=` (LLH-1826); exhaustiv, Vorgabe `ort`. */
const GRUPPIERUNG_ERLAUBT: Record<Gruppierung, true> = { ort: true, status: true };
const GRUPPIERUNG_OPTIONEN = [
  { wert: 'ort', label: 'Nach Ort' },
  { wert: 'status', label: 'Nach Status' },
] as const satisfies readonly { wert: Gruppierung; label: string }[];

/**
 * Merker der Seite (LLH-1468, `frontend/AGENTS.md`, „Ein offenes, geändertes Einzelfeld in einer
 * Ansicht …“): eine geänderte Inline-Angabe (Ort) meldet sich selbst an und fragt vor dem Verlassen
 * nach. Solange sie einen Entwurf hat, sind die übrigen Angaben und Bemerkungen gesperrt; der Grund
 * steht EINMAL in der Werkzeugzeile der Liste (`OffeneBearbeitungGrundZeile`, LLH-1480). Die
 * Gruppierung im Kopf fragt nicht: die Zeile behält ihren Schlüssel, die Sicht ordnet nur
 * um, und die offene Angabe bleibt samt Entwurf stehen (`useWechselNachRueckfrage` gilt nur für
 * einen Wechsel, der sie aushängt). Ohne `aktiv`, weil die Seite erst darunter weiß, ob sie
 * schreiben darf; ohne Schreibrecht meldet keine Angabe einen Entwurf.
 */
export default function MaterialPage() {
  return (
    <OffeneBearbeitungProvider>
      <MaterialInhalt />
    </OffeneBearbeitungProvider>
  );
}

function MaterialInhalt() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = theme.useToken();
  /**
   * Sortierung, Kopffilter und Suche stehen in der Adresse (LLH-1096, Muster der Schadenliste); der
   * Hook gehört der Seite und steht vor jedem frühen Ausstieg.
   */
  const gedaechtnis = useListenGedaechtnis<MaterialSpalteKey>('material', GEDAECHTNIS_SPALTEN, {
    vorgabe: { spalte: 'bezeichnung', richtung: 'auf' },
    einsatzId,
    ausDaten: GEDAECHTNIS_AUS_DATEN,
    // Ein Sprung auf einen Posten gewinnt gegen den gemerkten Filter (LLH-2502, `frontend/AGENTS.md`,
    // „Deeplink-Muster“).
    zielParameter: 'material',
  });
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { dichte } = useDichte();
  const [adhocOffen, setAdhocOffen] = useState(false);
  const [disponierenOffen, setDisponierenOffen] = useState(false);
  /** „Einheit aus Vorlage bilden“ der Startfläche (LLH-2640): die Vorlage bringt ihre Beladung mit. */
  const [bildenOffen, setBildenOffen] = useState(false);
  const [stammForm] = Form.useForm<StammDisposition>();
  /**
   * Ort des Stamm-Dialogs (D7) außerhalb der Formularwerte: er bleibt im Serienlauf stehen, weil
   * eine Anlieferung an einen Ort geht, und fällt erst auf dem Weg hinaus (Fertig, Abbrechen).
   */
  const [stammOrt, setStammOrt] = useState<string>(OHNE_ORT_WERT);
  /**
   * Gruppierung als Zustand der Adresse (LLH-1826): sie überlebt Weg und Zurück, ein Einsatzwechsel
   * nimmt sie nicht mit (D4), weil ein anderer Einsatz eine andere Adresse ist.
   */
  const [gruppierung, setzeGruppierung] = useAdressWert('gruppierung', GRUPPIERUNG_ERLAUBT, 'ort');
  /** Offene Rückfrage „Stornieren“ (LLH-1079): als `<Modal>` außerhalb der Zeilen-`map`. */
  const [stornoFuer, setStornoFuer] = useState<{ id: number; name: string } | null>(null);
  const isNewGestureStorno = useNewGesture(stornoFuer !== null);
  /** Offene Dialoge „Angaben ändern“ und „Aufteilen“ (LLH-1093), je mit der Disposition. */
  // Der Posten beim Öffnen, nicht nur seine ID: entfällt die Zeile live (anderer Platz storniert,
  // nimmt heraus), bleibt der Dialog offen und die Ablehnung steht an ihm (`frontend/AGENTS.md`,
  // „Rückwege und Fehler“). Solange die Zeile da ist, gilt ihr aktueller Stand.
  const [angabenFuer, setAngabenFuer] = useState<EinsatzMaterial | null>(null);
  const [aufteilenFuer, setAufteilenFuer] = useState<EinsatzMaterial | null>(null);
  /** Offene Dialoge „Ausgeben“/„Ausgabe zurücknehmen …“ und „Menge ändern …“ (LLH-1225 D5). */
  const [ausgabeFuer, setAusgabeFuer] = useState<{
    posten: EinsatzMaterial;
    modus: AusgabeModus;
  } | null>(null);
  const [mengeFuer, setMengeFuer] = useState<EinsatzMaterial | null>(null);

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const emQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
  });
  // Aus dem Einsatz genommenes Material (LLH-1079 Teil II): getrennt geliefert, die Liste kennt es
  // nicht. Auf dem Draht heißt der Endzustand `entlassen`.
  const entlasseneQuery = useQuery({
    queryKey: einsatzKeys.materialEntlassene(einsatzId),
    queryFn: () => listEntlassenesMaterial(einsatzId),
  });
  const poolQuery = useQuery({
    queryKey: globalKeys.materialListe('im-dienst'),
    queryFn: () => listeMaterial(true),
  });
  /**
   * Startfläche der leeren Liste (LLH-2640): erst wenn feststeht, dass nichts disponiert ist,
   * lädt sie, was ihre Wege zählen (Vorlagen mit Beladung, erwartete Nachforderungen).
   */
  const leerGeladen = emQuery.isSuccess && emQuery.data.length === 0;
  const sprungGesperrt = useSprungSperre(einsatzId);
  const einheitenFrei = !sprungGesperrt('einheiten');
  const vorlagenQuery = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('aktiv'),
    queryFn: () => loadEinheitVorlagen('aktiv'),
    enabled: leerGeladen && einheitenFrei,
  });
  /**
   * `?material=<id>` ist Zeilenmarke (LLH-1260, Sprung aus der Nachforderung): der Posten wird
   * hervorgehoben und ins Bild gerollt (best-effort). Die Gruppen der Liste klappen nicht zu, die
   * Zeile steht also immer da. Ein herausgenommener Posten steht nicht in der Liste und markiert
   * nichts, er steht aber im Block darunter auf derselben Seite: kein Hinweis. Gibt es ihn auf der
   * Seite nirgends, steht über der Liste die Hinweisleiste (LLH-1827), geprüft gegen den frischen
   * Stand, nie gegen einen alten Cache.
   */
  const [highlightId, setHighlightId] = useState<number | null>(null);
  /**
   * Das Ziel des letzten Deeplinks für die Liste (LLH-2502, Muster der Fahrzeugliste): verbirgt der
   * Filter der offenen Liste den Posten, sagt die `Datensicht` das und bietet den Ausweg an. Jeder
   * Sprung ist ein neues Objekt.
   */
  const [sprungziel, setSprungziel] = useState<{ schluessel: number; name: string } | null>(null);
  const deeplinkHinweis = useQueryParamSelektion(
    'material',
    deeplinkStand([emQuery], [entlasseneQuery]),
    (mid) => {
      const ziel = (emQuery.data ?? []).find((m) => m.id === mid);
      if (!ziel) {
        return (entlasseneQuery.data ?? []).some((m) => m.id === mid) ? undefined : false;
      }
      setHighlightId(mid);
      setSprungziel({ schluessel: mid, name: ziel.bezeichnung });
    },
  );
  useEffect(() => {
    if (highlightId == null) return;
    scrolleZurZeile(highlightId);
  }, [highlightId]);
  /*
   * Herkunft aus einer Nachforderung (LLH-1226 D8/D11): der Posten trägt nur die Kennung, den Namen
   * löst die Liste der Nachforderungen auf — nur bei bedienbarem Modul (`istKeyFreigegeben` gibt
   * Unbekanntes nicht frei, Muster `VerpflegungPage`) und nur, wenn ein Posten eine trägt. Ein 403
   * bleibt still: dann „aus Nachforderung #4“ ohne Link.
   */
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const nachforderungenFrei = istKeyFreigegeben('nachforderungen', freigabenQuery.data);
  const hasHerkunft = (emQuery.data ?? []).some((m) => m.nachforderung_id != null);
  const nachforderungenQuery = useQuery({
    // Derselbe Schlüssel und Abruf wie `NachforderungenPage` — ein Cache-Fach, live.
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    // Auch für die leere Liste: die Startfläche nennt, was schon erwartet wird (LLH-2640).
    enabled: nachforderungenFrei && (hasHerkunft || leerGeladen),
  });
  const nachforderungNamen = useMemo(
    () =>
      nachforderungenFrei && !nachforderungenQuery.isError
        ? new Map((nachforderungenQuery.data ?? []).map((n) => [n.id, nachforderungName(n)]))
        : new Map<number, string>(),
    [nachforderungenFrei, nachforderungenQuery.isError, nachforderungenQuery.data],
  );
  /**
   * Der Verweis: mit lesbarer Nachforderung als Link, sonst die Kennung als Text (Muster
   * Verpflegung). Zwei Zeilen mit Auslassung (Muster `KraefteuebersichtPage`): die Spalte
   * „Bezeichnung“ steht fest und ist am Tablet gut 110 px schmal, ein langer Bedarf machte die Zeile
   * sonst sieben Zeilen hoch (Prüfliste LLH-1226). Der Volltext steht im `title`.
   */
  const herkunft = (nfId: number): ReactNode => {
    const name = nachforderungNamen.get(nfId);
    const text = `aus Nachforderung: ${name}`;
    return name != null ? (
      <KennungsLink to={nachforderungenPfad(einsatzId, { nachforderung: nfId })} title={text}>
        <span
          style={{
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {text}
        </span>
      </KennungsLink>
    ) : (
      <Typography.Text type="secondary">aus Nachforderung #{nfId}</Typography.Text>
    );
  };
  // Ein Gerät steht je Stück im Einsatz (LLH-1224 D2): ist eines gewählt, steht die Menge fest
  // auf 1 und das Feld ist gesperrt; der Server lehnte jede andere Menge ab.
  const gewaehltesMaterial = Form.useWatch('material_id', stammForm);
  const isGeraetGewaehlt =
    poolQuery.data?.find((m) => m.id === gewaehltesMaterial)?.art === 'geraet';
  useEffect(() => {
    if (isGeraetGewaehlt) stammForm.setFieldValue('menge', 1);
  }, [isGeraetGewaehlt, stammForm]);

  /**
   * Liefert die Zusage des Listenabgleichs: eine `InlineAngabe` schließt erst, wenn der neue Wert im
   * Cache steht (`onSuccess` gibt sie an `mutateAsync` weiter).
   */
  function invalidate() {
    void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    return qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) });
  }
  // Ablehnungen an der Zeile, je Disposition gemerkt; alle Zeilenaktionen teilen den Speicher, die
  // zuletzt begonnene zählt (`frontend/AGENTS.md`, „Rückwege und Fehler“, LFH-1077). Die Dialoge
  // zeigen ihren Fehler über `speicherung` selbst.
  const zeilen = useZeilenFehler<number>();
  // Die Orte für Spalte, Gruppierung und Dialoge; ohne Schreibrecht nur zum Lesen der Namen. Das
  // Schreibrecht hängt am Einsatz, der hier noch laden kann: bis dahin bedient keine Angabe.
  const { kontext: ortKontext, einheitFolge } = useMaterialOrtKontext(
    einsatzId,
    einsatzQuery.data != null && darfImEinsatzSchreiben(einsatzQuery.data, 'material'),
    emQuery.data,
  );
  // Der eine Schreibweg eines Orts (D2): derselbe PATCH aus jeder Ansicht.
  const { setOrt, teileAufNach } = useMaterialOrt(einsatzId);

  const disponiereMutation = useMutation({
    mutationFn: (v: { materialId: number; menge: number; ort?: MaterialOrtPatch }) =>
      disponiereMaterial(einsatzId, v.materialId, v.menge, { ort: v.ort }),
    // Schließen und Leeren gehören der Erfassungshülle (`onFertig`).
    onSuccess: () => {
      message.success('Material disponiert');
      invalidate();
    },
  });
  // Menge und Ausgabe in ihren Dialogen (D5); die Einheit zeigt Menge und Rest ihres Materials mit.
  const mengeMutation = useMutation({
    mutationFn: (v: { emId: number; menge: number }) =>
      updateDisposition(einsatzId, v.emId, { menge: v.menge }),
    onSuccess: () => {
      message.success('Menge gespeichert');
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      return invalidate();
    },
  });
  const ausgabeMutation = useMutation({
    mutationFn: (v: { emId: number; name: string; bewegung: MaterialBewegungEingabe }) =>
      bucheMaterialBewegung(einsatzId, v.emId, v.bewegung),
    onSuccess: (_, v) => {
      message.success(
        `${v.name}: ${v.bewegung.quantity} ${v.bewegung.kind === 'issue' ? 'ausgegeben' : 'zurückgenommen'}`,
      );
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      return invalidate();
    },
  });
  // Die Dialoge zeigen ihre Ablehnung über `speicherung` selbst.
  const angabenMutation = useMutation({
    mutationFn: (v: { emId: number; patch: MaterialPatch }) =>
      updateDisposition(einsatzId, v.emId, v.patch),
    onSuccess: (_, v) => {
      message.success('Angaben gespeichert');
      if (v.patch.bezeichnung !== undefined) {
        void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      }
      return invalidate();
    },
  });
  // Art wechseln (D6) ohne Rückfrage, umkehrbar; eine Ablehnung (422) steht an der Zeile.
  const artMutation = useMutation({
    mutationFn: (v: { emId: number; art: MaterialArt; menge?: number }) =>
      updateDisposition(einsatzId, v.emId, {
        art: v.art,
        ...(v.menge != null && { menge: v.menge }),
      }),
    onMutate: (v) => zeilen.beginne(v.emId),
    onSuccess: () => {
      message.success('Art gespeichert');
      // Die Einheit zeigt Art und Menge ihres Materials mit.
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      return invalidate();
    },
    onError: (e, v) => zeilen.melde(v.emId, e, 'Art nicht geändert'),
  });
  // Aufteilen mit dem Ort des abgeteilten Teils über den einen Schreibweg (t1hvaqzu, design.md
  // D5): er gleicht Material, alten und neuen Ort ab.
  const aufteilenMutation = useMutation({
    mutationFn: (v: { em: EinsatzMaterial; menge: number; ziel: MaterialOrtRef | null }) =>
      teileAufNach(v.em, v.menge, v.ziel),
    onSuccess: () => {
      message.success('Aufgeteilt');
      return invalidate();
    },
  });
  const quittiereStatus = useMaterialStatusQuittung(einsatzId);
  const statusMutation = useOptimistischesZeilenUpdate<
    EinsatzMaterial,
    { emId: number; status: MaterialStatus }
  >({
    queryKey: einsatzKeys.material(einsatzId),
    // Den Beleg merken, die Zeile ohne ihn in den Cache; die Quittung mit Rückweg (LLH-1986).
    mutationFn: async (v) => {
      const { status_ruecknahme, ...posten } = await setzeMaterialStatus(
        einsatzId,
        v.emId,
        v.status,
      );
      if (status_ruecknahme) quittiereStatus({ ...posten, status_ruecknahme });
      return posten;
    },
    zeilenId: (v) => v.emId,
    anwenden: (em, v) => ({ ...em, status: v.status }),
    nochOptimistisch: (em, v) => em.status === v.status,
    zuruecknehmen: (em, vorher) => ({ ...em, status: vorher.status }),
    onBeginn: (v) => zeilen.beginne(v.emId),
    onFehler: (e, v) => zeilen.melde(v.emId, e, 'Status nicht geändert'),
    onSettled: invalidate,
  });
  // Der Grund einer Ablehnung kommt aus `saveBemerkung` an die Zeile: ein 409 mit Rückfrage
  // ist keiner (LLH-1945).
  const bemerkungMutation = useMutation({
    mutationFn: (v: { emId: number; bemerkung: string; erwartet?: string | null }) =>
      updateDisposition(
        einsatzId,
        v.emId,
        { bemerkung: v.bemerkung },
        v.erwartet === undefined ? undefined : { erwartet: { bemerkung: v.erwartet } },
      ),
    onMutate: (v) => zeilen.beginne(v.emId),
    onSuccess: invalidate,
  });
  const saveBemerkung = useBemerkungMitAltwert({
    queryKey: einsatzKeys.material(einsatzId),
    laden: () => listEinsatzMaterial(einsatzId),
    speichern: (emId, bemerkung, erwartet) =>
      bemerkungMutation.mutateAsync({ emId, bemerkung, erwartet }),
    melde: (emId, e) => zeilen.melde(emId, e, 'Bemerkung nicht gespeichert'),
  });
  /*
   * Erneut disponieren (LLH-1079) hat zwei Wege mit je eigenem Fehlerort (`frontend/AGENTS.md`,
   * „Rückwege und Fehler“): die Aktion im Block meldet an ihrem Eintrag, Rückgängig aus dem Toast
   * im Seitenhinweis — die Zeile ist dann weg, der Block meist eingeklappt.
   */
  const reaktivierenMutation = useMutation({
    mutationFn: (emId: number) => reaktiviereDisposition(einsatzId, emId),
    onMutate: (emId) => zeilen.beginne(emId),
    onSuccess: () => void invalidate(),
    onError: (e, emId) => zeilen.melde(emId, e, 'Nicht erneut disponiert'),
  });
  /** Grund eines gescheiterten Rückgängig aus dem Toast, mit dem Titel seiner Handlung. */
  const [rueckgaengigFehler, setRueckgaengigFehler] = useState<{
    fehler: unknown;
    titel: string;
  } | null>(null);
  // Der Ort, den die Rücknahme ausgelassen hat (LLH-1923): ein Teilerfolg, den niemand im Toast
  // überliest.
  const [ausgelassenText, setAusgelassenText] = useState<string | null>(null);
  /** Herausnehmen und Rücknahme ändern den Ort; liegt er an einer Einheit, deren Liste mit. */
  function invalidateMitEinheiten() {
    invalidate();
    void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
  }
  // Die nächste Rücknahme räumt den Grund der vorigen. Sie bringt den Posten mit dem Vorzustand,
  // den der Server an der Zeile hält (LLH-2325), an seinen Ort zurück (Spec `kraefte-entlassung`,
  // „Herausnahme von Material zurücknehmen“). Zwei Wege: der Hinweis nach dem Herausnehmen
  // (Ablehnung im Seitenhinweis) und die Zeile im Block „Aus dem Einsatz genommen“ die ganze Frist
  // lang (Ablehnung an ihrem Eintrag; ein noch stehender Hinweis schließt sich).
  const ruecknahmeVon = useEigeneRuecknahme(entlasseneQuery.data ?? []);
  const rueckgaengigMutation = useMutation({
    mutationFn: (v: { emId: number; name: string; ausZeile?: boolean }) =>
      nimmHerausnahmeZurueck(einsatzId, v.emId),
    onMutate: (v) => {
      setRueckgaengigFehler(null);
      setAusgelassenText(null);
      if (v.ausZeile) {
        schliesseRueckgaengig(message);
        zeilen.beginne(v.emId);
      }
    },
    onSuccess: (antwort, v) => {
      invalidateMitEinheiten();
      if (antwort.ausgelassen.length > 0) {
        setAusgelassenText(ausgelassenSatz(v.name, antwort));
      }
    },
    onError: (e, v) => {
      if (v.ausZeile) zeilen.melde(v.emId, e, 'Nicht zurückgenommen');
      else setRueckgaengigFehler({ fehler: e, titel: 'Nicht zurückgenommen' });
      invalidate();
    },
  });
  // Die Karte der Nachforderung zählt den Posten mit; ihr Cache-Fach teilt die Seite (Herkunft).
  const invalidiereMitNachforderungen = () => {
    void qc.invalidateQueries({ queryKey: einsatzKeys.nachforderungen(einsatzId) });
    return invalidate();
  };
  /*
   * Rückgängig nach „Von Nachforderung lösen“ (LLH-1403, design.md D5): wieder verknüpfen, bewusst
   * als Ergänzung, falls inzwischen ein anderer Posten die Nachforderung trägt. Der Grund einer
   * Ablehnung (etwa: die Nachforderung ist nicht mehr eingetroffen) steht im Seitenhinweis.
   */
  const wiederVerknuepfenMutation = useMutation({
    mutationFn: (v: { emId: number; nachforderungId: number }) =>
      verknuepfeNachforderung(einsatzId, v.emId, v.nachforderungId, true),
    onMutate: () => setRueckgaengigFehler(null),
    onSuccess: invalidiereMitNachforderungen,
    onError: (e) => {
      setRueckgaengigFehler({ fehler: e, titel: 'Nicht wieder verknüpft' });
      void invalidiereMitNachforderungen();
    },
  });
  /*
   * Eine Fehlzuordnung lösen (LLH-1403, design.md D4/D5): nur der Bezug geht, der Posten bleibt.
   * Umkehrbar, deshalb ohne Rückfrage und mit Rückgängig; eine Ablehnung steht an der Zeile.
   */
  const loesenMutation = useMutation({
    mutationFn: (v: { emId: number; name: string; nachforderungId: number }) =>
      loeseNachforderung(einsatzId, v.emId),
    onMutate: (v) => zeilen.beginne(v.emId),
    onSuccess: (_, v) => {
      void invalidiereMitNachforderungen();
      zeigeRueckgaengig(message, `${v.name} von Nachforderung gelöst`, () =>
        wiederVerknuepfenMutation.mutate({ emId: v.emId, nachforderungId: v.nachforderungId }),
      );
    },
    onError: (e, v) => zeilen.melde(v.emId, e, 'Nicht gelöst'),
  });
  // Aus dem Einsatz nehmen ist umkehrbar: keine Rückfrage, sondern ein Rückgängig-Toast
  // (`frontend/AGENTS.md`, „Beenden: Verb, Ort und Sicherung je Art“). Rückgängig stellt den
  // Zustand davor her, samt Ort (LLH-1923). Die Einheit verliert ein Mitglied: ihre Liste mit.
  const herausnehmenMutation = useMutation({
    mutationFn: (v: { emId: number; name: string }) => nimmAusDemEinsatz(einsatzId, v.emId),
    onMutate: (v) => zeilen.beginne(v.emId),
    onSuccess: (_antwort, v) => {
      invalidateMitEinheiten();
      zeigeRueckgaengig(message, `${v.name} aus dem Einsatz genommen`, () =>
        rueckgaengigMutation.mutate(v),
      );
    },
    onError: (e, v) => zeilen.melde(v.emId, e, 'Nicht aus dem Einsatz genommen'),
  });
  // Stornieren ist unumkehrbar und nur kurz nach einer Fehldisposition möglich; der Server nennt
  // den Grund einer Ablehnung, er steht an der Zeile.
  const stornierenMutation = useMutation({
    mutationFn: (emId: number) => storniereDisposition(einsatzId, emId),
    onMutate: (emId) => zeilen.beginne(emId),
    onSuccess: invalidate,
    onError: (e, emId) => zeilen.melde(emId, e, 'Nicht storniert'),
  });

  // Seitenzustand: nur `einsatzQuery` — ohne sie tragen weder Breadcrumb noch
  // `darfImEinsatzSchreiben` etwas. Alles andere wird an Ort und Stelle entschieden, nie als
  // Frühausstieg.
  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="material" />;
  }
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'material');
  // Abgeschlossen oder Spiegel: der Grund steht auf der Seite (LLH-1675).
  const nurAnsicht = isEinsatzGesperrt(einsatz);

  const ems = emQuery.data ?? [];
  const entlassene = entlasseneQuery.data ?? [];

  /*
   * Die Wege, die die leere Liste im Einsatz füllen (LLH-2640, Variante A), je mit dem, was dafür
   * bereitsteht. Unbekannt (lädt, gescheitert) steht „—“, nie 0. Den Weg über eine Vorlage gibt es
   * nur mit freiem Modul Einheiten und, sobald bekannt, mindestens einer Vorlage mit Beladung; er
   * schreibt Einheiten und nennt deren Sperre selbst.
   */
  const vorlagenMitBeladung = vorlagenQuery.data?.filter((v) => v.material.length > 0).length;
  const erwartet =
    nachforderungenFrei && nachforderungenQuery.data
      ? nachforderungenQuery.data.filter((n) => istErwartet(n)).length
      : 0;
  const darfEinheitBilden = darfImEinsatzSchreiben(einsatz, 'einheiten');
  const anfang = (
    <SeitenAnfang
      titel="Noch kein Material im Einsatz"
      gesperrt={darfSchreiben ? null : einsatzRechteGrund(einsatz, 'material')}
      einstiege={[
        {
          label: 'Aus dem Lager disponieren',
          icon: IconLagerhalle,
          zahl: poolQuery.isSuccess ? poolQuery.data.length : null,
          zahlWort: 'Posten verfügbar',
          onClick: () => setDisponierenOffen(true),
        },
        ...(einheitenFrei && (vorlagenMitBeladung ?? 1) > 0
          ? [
              {
                label: 'Einheit aus Vorlage bilden',
                icon: IconHierarchie,
                zahl: vorlagenMitBeladung ?? null,
                zahlWort:
                  vorlagenMitBeladung === 1 ? 'Vorlage mit Beladung' : 'Vorlagen mit Beladung',
                onClick: () => setBildenOffen(true),
                gesperrt: darfEinheitBilden ? null : einsatzRechteGrund(einsatz, 'einheiten'),
              },
            ]
          : []),
        { label: 'Ad-hoc erfassen', icon: IconPlus, onClick: () => setAdhocOffen(true) },
      ]}
      unterwegs={{
        zahl: erwartet,
        wort: erwartet === 1 ? 'Nachforderung erwartet' : 'Nachforderungen erwartet',
        aktion: { label: 'Eintreffen buchen', pfad: nachforderungenPfad(einsatzId) },
      }}
    />
  );
  /** Läuft für diese Zeile eine Handlung aus Knopf oder Menü? Dann keine zweite. */
  const isZeileBusy = (emId: number) =>
    (herausnehmenMutation.isPending && herausnehmenMutation.variables?.emId === emId) ||
    (aufteilenMutation.isPending && aufteilenMutation.variables?.em.id === emId) ||
    (artMutation.isPending && artMutation.variables?.emId === emId) ||
    (loesenMutation.isPending && loesenMutation.variables?.emId === emId) ||
    (stornierenMutation.isPending && stornierenMutation.variables === emId);
  /**
   * Zeilenmenü nach Art (LLH-1225 D6, Spec `material-liste`, „Zeilenaktionen“). Verbrauchsgut:
   * „Menge ändern …“, „Ausgabe zurücknehmen …“, „Aufteilen …“, „Als Gerät führen“, „Angaben
   * ändern …“; Gerät: „Als Verbrauchsgut führen“, „Angaben ändern …“; hinter dem Trenner rot
   * „Stornieren“. Was es für die Art nicht gibt, fehlt; was es gibt, aber gerade nicht geht, steht
   * gesperrt mit dem Grund im Etikett — ein Etikett ist nur Text, ein Tooltip erscheint am
   * Touchschirm nicht. Die Art wechseln nur Ad-hoc-Posten: ein Stamm-Posten trägt die Art seines
   * Stamms (LLH-1224, Nachtrag Review). Ausnahme ist ein Bestandsdoppel als Verbrauchsgut
   * (LLH-1528): „Als Gerät führen“ macht es wieder zu dem einen Stück, mit Menge 1.
   */
  const menueEintraege = (em: EinsatzMaterial): MenueEintrag[] => {
    // Das Beenden einer Kraft steht zuerst im Menü, neutral (LLH-1722, `frontend/AGENTS.md`,
    // „Beenden: Verb, Ort und Sicherung je Art“): nie Hauptaktion einer Karte, kein roter Knopf
    // in der Zeile. Ohne Rückfrage, mit Rückgängig-Hinweis.
    const eintraege: MenueEintrag[] = [{ key: 'herausnehmen', label: 'Aus dem Einsatz nehmen' }];
    const rest = em.menge - em.ausgegeben;
    if (em.art === 'verbrauchsgut') {
      eintraege.push({ key: 'menge', label: 'Menge ändern …' });
      eintraege.push(
        em.ausgegeben > 0
          ? { key: 'zuruecknehmen', label: 'Ausgabe zurücknehmen …' }
          : {
              key: 'zuruecknehmen',
              label: 'Ausgabe zurücknehmen · nichts ausgegeben',
              gesperrt: true,
            },
      );
      // Abgeteilt wird nur aus dem Rest, die Ausgangszeile behält eins (LLH-1224 D14).
      eintraege.push(
        Math.min(em.menge - 1, rest) >= 1
          ? { key: 'aufteilen', label: 'Aufteilen …' }
          : rest <= 0
            ? { key: 'aufteilen', label: `Aufteilen · ${AUFGEBRAUCHT}`, gesperrt: true }
            : { key: 'aufteilen', label: 'Aufteilen · Rest 1', gesperrt: true },
      );
      // Zum Gerät nur mit Menge 1 ohne Ausgabe (LLH-1224 D2/D10, der Server prüft dasselbe).
      if (em.is_bestandsdoppel) {
        // Ein bestimmtes Stück ist genau eins: die Menge geht mit auf 1 (LLH-1528). Steht es noch
        // in einer zweiten Zeile, löst erst „Aus dem Einsatz nehmen“ (der Server lehnt mit 409 ab).
        const zweiteZeile = ems.some((o) => o.id !== em.id && o.material_id === em.material_id);
        eintraege.push(
          zweiteZeile
            ? { key: 'art', label: `Als Gerät führen · ${STUECK_IM_EINSATZ}`, gesperrt: true }
            : em.ausgegeben > 0
              ? { key: 'art', label: 'Als Gerät führen · Ausgabe gebucht', gesperrt: true }
              : { key: 'art', label: 'Als Gerät führen' },
        );
      } else if (em.ist_adhoc) {
        eintraege.push(
          em.menge > 1
            ? { key: 'art', label: 'Als Gerät führen · Menge über 1', gesperrt: true }
            : em.ausgegeben > 0
              ? { key: 'art', label: 'Als Gerät führen · Ausgabe gebucht', gesperrt: true }
              : { key: 'art', label: 'Als Gerät führen' },
        );
      }
    } else if (em.ist_adhoc) {
      // Zum Verbrauchsgut nicht mit einem Status, den nur ein Gerät kennt (LLH-1224 D3).
      eintraege.push(
        materialStatusOptionen('verbrauchsgut').includes(em.status)
          ? { key: 'art', label: 'Als Verbrauchsgut führen' }
          : {
              key: 'art',
              label: `Als Verbrauchsgut führen · Status ${materialStatus[em.status].label}`,
              gesperrt: true,
            },
      );
    }
    eintraege.push(
      em.ist_adhoc
        ? { key: 'angaben', label: 'Angaben ändern …' }
        : { key: 'angaben', label: 'Angaben ändern · im Stamm pflegen', gesperrt: true },
    );
    // Eine Fehlzuordnung lösen (LLH-1403, design.md D4): nur mit Bezug und bedienbaren
    // Nachforderungen; sonst fehlt der Eintrag, wie „Erfassten Posten zuordnen …“ an der Karte.
    if (em.nachforderung_id != null && nachforderungenFrei) {
      eintraege.push({ key: 'loesen', label: 'Von Nachforderung lösen' });
    }
    // Der Server lehnt das Stornieren eines Postens mit Ort sicher ab (Spec `material-liste`,
    // „Zeilenaktionen“); Frist und frühere Herausnahme prüft weiter er.
    eintraege.push(
      ortVon(em) != null
        ? { key: 'stornieren', label: 'Stornieren · zugeordnet', gefahr: true, gesperrt: true }
        : { key: 'stornieren', label: 'Stornieren', gefahr: true },
    );
    return eintraege;
  };
  const openAusgabe = (em: EinsatzMaterial, modus: AusgabeModus) => {
    ausgabeMutation.reset();
    setAusgabeFuer({ posten: em, modus });
  };
  const handleAktion = (key: string, em: EinsatzMaterial) => {
    if (key === 'herausnehmen') {
      herausnehmenMutation.mutate({ emId: em.id, name: em.bezeichnung });
    } else if (key === 'angaben') {
      angabenMutation.reset();
      setAngabenFuer(em);
    } else if (key === 'menge') {
      mengeMutation.reset();
      setMengeFuer(em);
    } else if (key === 'zuruecknehmen') {
      openAusgabe(em, 'zuruecknehmen');
    } else if (key === 'art') {
      artMutation.mutate(
        em.art === 'geraet'
          ? { emId: em.id, art: 'verbrauchsgut' }
          : { emId: em.id, art: 'geraet', ...(em.is_bestandsdoppel && { menge: 1 }) },
      );
    } else if (key === 'aufteilen') {
      aufteilenMutation.reset();
      setAufteilenFuer(em);
    } else if (key === 'loesen' && em.nachforderung_id != null) {
      loesenMutation.mutate({
        emId: em.id,
        name: em.bezeichnung,
        nachforderungId: em.nachforderung_id,
      });
    } else if (key === 'stornieren') setStornoFuer({ id: em.id, name: em.bezeichnung });
  };
  const angabenPosten = angabenFuer
    ? (ems.find((em) => em.id === angabenFuer.id) ?? angabenFuer)
    : null;
  const aufteilenPosten = aufteilenFuer
    ? (ems.find((em) => em.id === aufteilenFuer.id) ?? aufteilenFuer)
    : null;
  // Das Feld „Ort“ des Dialogs: dasselbe Angebot wie die Spalte, der Ort des Postens vorn.
  const aufteilenOrt = aufteilenPosten ? ortVon(aufteilenPosten) : null;
  const aufteilenOrtOptionen = buildOrtOptions(ortKontext.quellen, {
    ort: aufteilenOrt,
    text: ortText(aufteilenOrt, ortKontext.namen),
  });
  const ausgabePosten = ausgabeFuer
    ? (ems.find((em) => em.id === ausgabeFuer.posten.id) ?? ausgabeFuer.posten)
    : null;
  const mengePosten = mengeFuer ? (ems.find((em) => em.id === mengeFuer.id) ?? mengeFuer) : null;

  /**
   * Gemeinsamer Bedienweg für Tabellen- und Kartenzweig (Herleitung in `FahrzeugePage.tsx`). Ohne
   * `farbe`: `materialStatus` kennt keine Mandantenfarbe (nur `rolle` + `label`).
   */
  const statusBedienungVon = (em: EinsatzMaterial) => {
    const laeuft = statusMutation.isPending && statusMutation.variables?.emId === em.id;
    return {
      optionen: statusOptionen(em),
      aktuell: laeuft ? statusMutation.variables?.status : em.status,
      kennung: em.bezeichnung,
      laeuft,
      gesperrt: statusMutation.isPending,
      onWaehlen: (wert: string | number) => {
        if (!statusMutation.isPending) {
          statusMutation.mutate({ emId: em.id, status: wert as MaterialStatus });
        }
      },
    };
  };

  /**
   * Listenzustand — der Fehler allein reicht als Bedingung nicht. Ohne Zeilen im Zwischenspeicher
   * tritt der Fehler an die Stelle der Datensicht, sonst behauptete „Noch kein Material im Einsatz"
   * eine leere Disposition. Mit Zeilen bleiben sie stehen und bekommen ein Banner: echt, nur
   * womöglich alt.
   *
   * Gemessen an `ems`, der ungefilterten Menge: Suche und Filter leben im Primitiv; an ihrer
   * Restmenge gemessen kippte die Seite bei jedem engen Filter in den Fehlerzweig.
   */
  const listeGescheitert =
    (emQuery.isError && ems.length === 0) ||
    // Ohne Netz angehalten ist die Disposition nicht geladen, nicht leer (LLH-2376).
    angehaltenOhneStand(emQuery);
  const standVeraltet = emQuery.isError && ems.length > 0;

  // Kein Dedup wie bei Fahrzeugen: dieselbe Material-Art darf mehrfach als getrennte Position
  // disponiert werden (Mengen-Splitting auf Einheiten). Ausnahme ist ein Gerät mit Bestandsnummer,
  // ein bestimmtes Stück (LLH-1256): steht es schon aktiv im Einsatz, bleibt es sichtbar, ist aber
  // gesperrt und nennt den Grund — der Server lehnte es mit 409 ab.
  // LFH-733: Demo-Stammdaten bleiben wählbar, stehen aber als Gruppe hinter den echten.
  const imEinsatz = stueckeImEinsatz(poolQuery.data ?? [], ems);
  const sperre = (o: AuswahlOption) => (imEinsatz.has(o.value) ? { ...o, disabled: true } : o);
  const poolOptionen = demoGroupedOptions(
    poolQuery.data ?? [],
    (m) =>
      `${m.bezeichnung}${m.kategorie ? ` (${m.kategorie})` : ''}${
        imEinsatz.has(m.id) ? ` · ${STUECK_IM_EINSATZ}` : ''
      }`,
  ).map((e) => ('options' in e ? { ...e, options: e.options.map(sperre) } : sperre(e)));

  /**
   * Was ein leeres Auswahlfeld bedeutet, hängt daran, ob die Liste ankam. Scheitert der Abruf,
   * bleibt `poolOptionen` leer, und das Feld behauptete „Kein Material im Dienst". Ohne Fehler
   * bleibt der Bestandswortlaut.
   *
   * Kein `kein403`: die Material-Route ist org-lesbar ohne Admin-Schranke.
   */
  const poolInhalt =
    nichtGefundenInhalt(poolQuery, {
      allgemein: 'Materialliste konnte nicht geladen werden',
    }) ?? 'Kein Material im Dienst';

  /**
   * Kategoriefilter aus den eigenen Daten; `undefined` ohne Werte. Das Feld erscheint erst mit dem
   * ersten gepflegten Wert — ein dauerhaft leeres Filterfeld sieht wie ein Werkzeug aus und ist
   * keins. Weicht die Spalte unter `xxl`, steht der Filter als Feld über der Tabelle
   * (`feldOhneSpalte`, LLH-1276): am Fükw ließe sich sonst nicht nach Kategorie filtern.
   */
  const kategorieWerte = [...new Set(ems.map((m) => m.kategorie).filter((k): k is string => !!k))]
    .sort()
    .map((k) => ({ text: k, value: k }));
  const kategorieFilter =
    kategorieWerte.length > 0
      ? {
          werte: kategorieWerte,
          trifft: (m: EinsatzMaterial, w: string) => m.kategorie === w,
          feldOhneSpalte: true,
        }
      : undefined;
  // Trägerfilter nach demselben Muster (LLH-1096): ohne gepflegten Träger kein Filterfeld.
  const traegerWerte = [
    ...new Set(ems.map((m) => m.traegerorganisation).filter((t): t is string => !!t)),
  ]
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    .map((t) => ({ text: t, value: t }));
  const traegerFilter =
    traegerWerte.length > 0
      ? {
          werte: traegerWerte,
          trifft: (m: EinsatzMaterial, w: string) => m.traegerorganisation === w,
        }
      : undefined;

  /**
   * Spaltenregister der Materialseite. `EinsatzMaterialAnzeige` hat kein `status_kategorie`;
   * gruppiert und gefiltert wird auf der eigenen Fünf-Werte-Achse (`MaterialStatus`), dieselbe
   * Grenze wie in `filtereKraefte`.
   *
   * ── Gemessen gegen den Fükw (LLH-1093, Prüfliste; LLH-1225) ──
   *
   * Mit der Spalte „Ort“ wuchs die Tabelle inhaltsgetrieben auf 1326 px; am Fükw (1050 px Inhalt
   * bei 1366) lag „Aus dem Einsatz nehmen“ außerhalb des Bilds. Jetzt FLIESST der Ort
   * (`mindestBreite`, LFH-523): sein Name bricht an Wortgrenzen um. Alle übrigen tragen eine
   * Zahlbreite; die Aktionsspalte trägt Knopf, Abstand und Menü (226 px Inhalt in `kompakt`). Die
   * Menge trägt „30 von 50 übrig“ und darunter „Ausgeben“ (LLH-1225 D5). Die Kategorie weicht
   * unter `xxl` (wie Typ, Kennzeichen und Träger der Fahrzeugseite), sonst blieben dem Ort bei
   * 1366 nur 125 px und die Namen brächen Silbe für Silbe. Wer eine Breite ändert, misst neu.
   */
  const spalten = spaltenFuer<EinsatzMaterial>()([
    {
      title: 'Bezeichnung',
      key: 'bezeichnung',
      immerSichtbar: true,
      width: 170,
      sortWert: (m) => m.bezeichnung,
      suchText: (m) => m.bezeichnung,
      render: (_, em) => <BezeichnungZelle em={em} herkunft={herkunft} />,
    },
    {
      title: 'Kategorie',
      dataIndex: 'kategorie',
      key: 'kategorie',
      width: 100,
      // Lesend, darf weichen: unter `xxl` als zweite Zeile der Bezeichnung (`BezeichnungZelle`),
      // über den Spaltenschalter, im Zähler, in der Suche und mit Filterfeld (LLH-1276).
      abBreite: 'xxl',
      sortWert: (m) => m.kategorie,
      filter: kategorieFilter,
      suchText: (m) => m.kategorie,
      render: (t) => t ?? '—',
    },
    {
      // Der EINE Ort (LLH-1225 D3): eine Angabe mit ausdrücklichem Speichern über den einen
      // Schreibweg (D2); Filter „ohne Ort“, je Einheit, je Fahrzeug, je UHS, je
      // Bereitstellungsraum (Spec `material-liste`). Kein eigener Abschnittsfilter (LLH-1096): ein
      // Abschnitt hieße nur an Einheit und Fahrzeug etwas, nicht an UHS, Bereitstellungsraum oder
      // „ohne Ort“; die Ortsachse ist die Frage dieser Liste („was ist wo“).
      title: 'Ort',
      key: 'ort',
      mindestBreite: 170,
      filter: ortFilter(ems, ortKontext.namen),
      sortWert: (m) => ortSuchText(m, ortKontext),
      suchText: (m) => ortSuchText(m, ortKontext),
      render: (_, em) => (
        <MaterialOrtAngabe
          kennung={em.bezeichnung}
          ort={ortVon(em)}
          kontext={ortKontext}
          darfSchreiben={darfSchreiben}
          onSpeichern={(ziel, { beimOeffnen }) =>
            setOrt(em, ziel, {
              beimOeffnen,
              ortText: (ort) => ortText(ort, ortKontext.namen),
            })
          }
        />
      ),
    },
    {
      // Die Menge ist ein Wert ohne Feld in der Zeile (LLH-1093 D9: ein Wisch auf dem Tablet
      // schriebe sonst die Menge); die Gesamtmenge ändert „Menge ändern …“ im Menü (LLH-1225 D5).
      // Ein Gerät steht je Stück: „1“ ohne Bedienung. Ein Verbrauchsgut zeigt den Rest („30 von 50
      // übrig“) und, solange einer bleibt, „Ausgeben“ — die häufigste Handlung am Verbrauchsgut,
      // auch auf der Karte (Sekundärfeld aus dieser Zelle).
      title: 'Menge',
      key: 'menge',
      width: 130,
      sortWert: (m) => m.menge,
      render: (_, em) => (
        <span
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: token.margin,
            rowGap: token.marginXS,
          }}
        >
          {/* Eine Zahl bricht nicht um: im Kartenfeld stand „50“ sonst als „5“ über „0“. */}
          <span style={{ whiteSpace: 'nowrap' }}>{mengeText(em)}</span>
          {darfSchreiben && em.art === 'verbrauchsgut' && em.ausgegeben < em.menge && (
            <Button
              aria-label={`${em.bezeichnung} ausgeben`}
              disabled={isZeileBusy(em.id)}
              onClick={() => openAusgabe(em, 'ausgeben')}
            >
              Ausgeben
            </Button>
          )}
        </span>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 120,
      filter: { werte: STATUS_FILTER_WERTE, trifft: (m, w) => statusGruppe(m) === w },
      // In der Folge der Gruppen (Status, dann „aufgebraucht“), nicht nach dem Wort.
      sortWert: (m) => GRUPPEN_REIHENFOLGE.indexOf(statusGruppe(m)),
      // Kein `Select` mit Mindestbreite (die 390-px-Karte scheiterte daran). Deskriptor ganz
      // gespreizt — Herleitung in `FahrzeugePage.tsx`.
      render: (_, em) => (
        <StatusWahl
          darstellung={materialDarstellung(em)}
          darfSchreiben={darfSchreiben}
          {...statusBedienungVon(em)}
        />
      ),
    },
    {
      // Lesend und erst ab `xxl` wie die Kategorie (LLH-1096): am Fükw bliebe dem Ort sonst kein
      // Platz. Über den Spaltenschalter zurückzuholen, dann mit Filter.
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      width: 140,
      abBreite: 'xxl',
      sortWert: (m) => m.traegerorganisation,
      filter: traegerFilter,
      render: (t) => t ?? '—',
    },
    {
      // Weder Sortierung noch Filter (LLH-1096): eine Notiz in Freitext ist kein Vergleichswert.
      title: 'Bemerkung',
      key: 'bemerkung',
      width: 160,
      render: (_, em) => (
        <BemerkungZelle
          wert={em.bemerkung}
          kennung={em.bezeichnung}
          darfSchreiben={darfSchreiben}
          max={MATERIAL_BEMERKUNG_MAX}
          // Die Zusage lässt die Zelle bis zur Antwort offen (`BemerkungZelle`, LFH-1077).
          onSpeichern={(val, { beimOeffnen }) => saveBemerkung(em.id, val, beimOeffnen)}
        />
      ),
    },
    ...(darfSchreiben
      ? [
          {
            title: 'Aktionen',
            key: 'aktionen' as const,
            width: menueSpaltenBreite(dichte),
            immerSichtbar: true,
            // Ab `md` rechts fixiert, die Aktion bleibt ohne Querscrollen im Bild (LLH-1789).
            amEnde: true as const,
            // Alle Handlungen im Zeilenmenü (LLH-1722), zuerst „Aus dem Einsatz nehmen“; Stornieren
            // fragt nach (LLH-1079 D8, LLH-1093 D11, wie die Fahrzeugseite).
            render: (_: unknown, em: EinsatzMaterial) => (
              <Space size="middle">
                <MenueAusloeser
                  eintraege={menueEintraege(em)}
                  zugaenglicherName={`Weitere Aktionen zu ${em.bezeichnung}`}
                  gesperrt={isZeileBusy(em.id)}
                  laeuft={
                    (herausnehmenMutation.isPending &&
                      herausnehmenMutation.variables?.emId === em.id) ||
                    (stornierenMutation.isPending && stornierenMutation.variables === em.id) ||
                    (aufteilenMutation.isPending && aufteilenMutation.variables?.em.id === em.id) ||
                    (artMutation.isPending && artMutation.variables?.emId === em.id) ||
                    (loesenMutation.isPending && loesenMutation.variables?.emId === em.id)
                  }
                  onWahl={(key) => handleAktion(key, em)}
                />
              </Space>
            ),
          },
        ]
      : []),
  ]);

  return (
    <EinsatzSeite
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('material') },
          ]}
        />
      }
      titel={modulName('material')}
      // Die Gesamtzahl steht einmal, hier; die Verdichtung über der Liste teilt sie auf (D10).
      // Leer steht keine Null: die Startfläche sagt, dass nichts da ist (LLH-2640).
      meta={emQuery.isSuccess && ems.length > 0 ? `${ems.length} Posten` : undefined}
      metaPlatzhalter="0 Posten"
      dataUpdatedAt={emQuery.dataUpdatedAt}
      hinweis={
        nurAnsicht || rueckgaengigFehler != null || ausgelassenText != null ? (
          <>
            <SeitenHinweise
              rechteText={einsatzRechteGrund(einsatz, 'material')}
              rechteFehlt={nurAnsicht}
              fehler={rueckgaengigFehler?.fehler ?? null}
              fehlerTitel={rueckgaengigFehler?.titel ?? 'Nicht erneut disponiert'}
              fehlerFallback="Rückgängig fehlgeschlagen"
            />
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
      /**
       * Der Kopf ÖFFNET nur (LFH-983, `frontend/AGENTS.md`, Bedien-Leitlinie): disponiert wird im
       * Dialog mit Absende-Knopf im `<form>`. Vorher stand hier eine Maske, die direkt absendete.
       */
      aktionen={
        <>
          {/* Gruppierung (LLH-1225 D4): eine Segmentleiste darf im Kopf stehen
              (`frontend/AGENTS.md`, „Nebenwege im Kopf“); Zustand der Adresse (LLH-1826). */}
          <Segmentleiste<Gruppierung>
            beschriftung="Material gruppieren"
            wert={gruppierung}
            onWechsel={setzeGruppierung}
            optionen={GRUPPIERUNG_OPTIONEN}
          />
          {darfSchreiben && (
            <>
              <Button type="primary" onClick={() => setDisponierenOffen(true)}>
                Material disponieren
              </Button>
              <Button onClick={() => setAdhocOffen(true)}>Ad-hoc-Material</Button>
            </>
          )}
        </>
      }
    >
      {/* Der Status steht im `karte.status`-Slot mit der Vertragsrolle aus
          `theme/statusFarben.ts` (`materialStatus`), und `statusBedienung` macht das Etikett
          zum Auslöser — nur so ist der Statuswechsel auf der 390-px-Karte erreichbar.

          `titel` ohne `ziel`: Material hat keine Detailroute. */}

      {/* Kein Katalog-Banner: der Materialstatus ist das lokale Enum `MaterialStatus` (fünf
          Werte) und kann nicht ausfallen, anders als der Statuskatalog der Fahrzeug- und
          Personalseite.

          Der Listenfehler tauscht die Datensicht aus: `Datensicht` führt den Kartenzweig an
          `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. */}
      {listeGescheitert ? (
        <SeitenFehler
          text="Disponiertes Material konnte nicht geladen werden"
          ursache={emQuery.error}
          onWiederholen={() => void emQuery.refetch()}
        />
      ) : (
        <>
          {standVeraltet && <SeitenStandVeraltet onWiederholen={() => void emQuery.refetch()} />}
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Posten" />
          {!leerGeladen && (
            <MaterialVerdichtung
              einsatzId={einsatzId}
              material={emQuery.data}
              pfad={kraefteuebersichtPfad(einsatzId)}
            />
          )}
          <Datensicht
            bezeichnung="Material im Einsatz"
            spalten={spalten}
            daten={ems}
            zeilenSchluessel="id"
            ladend={emQuery.isLoading}
            // Leer steht die Startfläche, nicht ein Leertext (LLH-2640).
            anfang={anfang}
            suche={{ platzhalter: 'Bezeichnung, Kategorie, Ort' }}
            // Der EINE Sperrgrund, solange eine Angabe einen Entwurf hat (LLH-1480).
            werkzeuge={<OffeneBearbeitungGrundZeile />}
            mehrzahl="Posten"
            gedaechtnis={gedaechtnis}
            zeilenFehler={(em) => zeilen.grund(em.id)}
            zeilenKlasse={(em) => (em.id === highlightId ? HERVORGEHOBEN : undefined)}
            sprungziel={sprungziel}
            gruppen={{
              ...(gruppierung === 'ort'
                ? buildOrtGruppierung(ems, ortKontext.namen, einheitFolge ?? [])
                : {
                    schluessel: statusGruppe,
                    etikett: gruppenEtikett,
                    reihenfolge: GRUPPEN_REIHENFOLGE,
                  }),
              // Die Gruppenköpfe stehen direkt unter dem Seitentitel (h1).
              unterEbene: 1,
            }}
            karte={{
              art: 'plan',
              titel: { spalte: 'bezeichnung' },
              status: (em) => materialDarstellung(em),
              statusBedienung: (em) => (darfSchreiben ? statusBedienungVon(em) : null),
              // Zwei Sekundärfelder: `status` steht im Slot darüber und stünde sonst doppelt. Die
              // Kategorie bleibt in der Suche (LLH-1093, design.md D13).
              sekundaer: ['ort', 'menge'],
              // Keine Primäraktion: „Aus dem Einsatz nehmen“ ist nie Hauptaktion einer Karte
              // (LLH-1722, Spec `bedien-muster`); es steht zuerst im Menü.
              weitere: darfSchreiben
                ? {
                    eintraege: menueEintraege,
                    zugaenglicherName: (em) => `Weitere Aktionen zu ${em.bezeichnung}`,
                    laeuft: (em) => isZeileBusy(em.id),
                    onWahl: handleAktion,
                  }
                : undefined,
            }}
          />
          {/* Der Nachweis bleibt erreichbar (Spec `kraefte-entlassung`); Wortlaut LLH-1093. */}
          <EntlassenBlock
            titel="Aus dem Einsatz genommen"
            endeWort="aus dem Einsatz genommen"
            eintraege={entlassene.map((em) => ({
              id: em.id,
              name: em.bezeichnung,
              zusatz: `×${em.menge}`,
              beendetAt: em.beendet_at,
              ruecknahmeBis: darfSchreiben ? ruecknahmeVon(em) : null,
            }))}
            ruecknahme={{
              onKlick: (emId) => {
                const em = entlassene.find((x) => x.id === emId);
                if (em) rueckgaengigMutation.mutate({ emId, name: em.bezeichnung, ausZeile: true });
              },
              laeuft: (emId) =>
                rueckgaengigMutation.isPending && rueckgaengigMutation.variables?.emId === emId,
            }}
            aktion={
              darfSchreiben
                ? {
                    etikett: 'Erneut disponieren',
                    onKlick: (emId) => reaktivierenMutation.mutate(emId),
                    laeuft: (emId) =>
                      reaktivierenMutation.isPending && reaktivierenMutation.variables === emId,
                  }
                : undefined
            }
            fehler={(emId) => zeilen.grund(emId)}
          />
        </>
      )}

      {/* Die Rückfrage vor dem Unumkehrbaren steht als `<Modal>`, nicht im Menü (LFH-683). Sie
          nennt ihre Position und schließt, wenn die Zeile entfällt. */}
      <Modal
        open={stornoFuer !== null && ems.some((em) => em.id === stornoFuer.id)}
        title={stornoFuer ? `${stornoFuer.name} stornieren?` : undefined}
        onCancel={() => {
          if (isNewGestureStorno()) setStornoFuer(null);
        }}
        destroyOnHidden
        footer={
          <Knopfreihe fuss>
            <Button
              onClick={() => {
                if (isNewGestureStorno()) setStornoFuer(null);
              }}
            >
              Abbrechen
            </Button>
            <Button
              danger
              onClick={() => {
                if (!stornoFuer || !isNewGestureStorno()) return;
                setStornoFuer(null);
                stornierenMutation.mutate(stornoFuer.id);
              }}
            >
              Stornieren
            </Button>
          </Knopfreihe>
        }
      >
        Das Material erscheint danach in keiner Liste und keinem Nachweis.
      </Modal>

      {/* „Angaben ändern“ und „Aufteilen“ (LLH-1093, design.md D12) auf der Erfassungs-Hülle,
          außerhalb der Zeilen-`map`; entfällt die Zeile, bleiben sie offen und tragen die
          Ablehnung. */}
      <MaterialAngabenModal
        posten={angabenPosten}
        laeuft={angabenMutation.isPending}
        speicherung={angabenMutation}
        onSpeichern={(patch) => {
          if (!angabenPosten) return Promise.resolve();
          return angabenMutation.mutateAsync({ emId: angabenPosten.id, patch });
        }}
        onSchliessen={() => setAngabenFuer(null)}
      />
      <MaterialAusgabeModal
        posten={ausgabePosten}
        modus={ausgabeFuer?.modus ?? 'ausgeben'}
        laeuft={ausgabeMutation.isPending}
        speicherung={ausgabeMutation}
        onSpeichern={(bewegung) => {
          if (!ausgabePosten) return Promise.resolve();
          return ausgabeMutation.mutateAsync({
            emId: ausgabePosten.id,
            name: ausgabePosten.bezeichnung,
            bewegung,
          });
        }}
        onSchliessen={() => setAusgabeFuer(null)}
      />
      <MaterialMengeModal
        posten={mengePosten}
        laeuft={mengeMutation.isPending}
        speicherung={mengeMutation}
        onSpeichern={(menge) => {
          if (!mengePosten) return Promise.resolve();
          return mengeMutation.mutateAsync({ emId: mengePosten.id, menge });
        }}
        onSchliessen={() => setMengeFuer(null)}
      />
      <MaterialAufteilenModal
        posten={aufteilenPosten}
        ortOptionen={aufteilenOrtOptionen}
        laeuft={aufteilenMutation.isPending}
        speicherung={aufteilenMutation}
        onAufteilen={(menge, ziel) => {
          if (!aufteilenPosten) return Promise.resolve();
          return aufteilenMutation.mutateAsync({ em: aufteilenPosten, menge, ziel });
        }}
        onSchliessen={() => setAufteilenFuer(null)}
      />

      {/* Stamm-Material disponieren. Serienmodus, weil eine Anlieferung mehrere Positionen bringt.
          Die Pflichtprüfung meldet ein fehlendes Material; der Knopf ist nie grau ohne Grund. */}
      <ErfassungsModal<StammDisposition>
        offen={disponierenOffen}
        titel="Material disponieren"
        form={stammForm}
        erfassenText="Disponieren"
        serie
        initialValues={{ menge: 1 }}
        laeuft={disponiereMutation.isPending}
        speicherung={disponiereMutation}
        speicherFehlerTitel="Nicht disponiert"
        speicherFehlerFallback="Disponieren fehlgeschlagen"
        onErfassen={async (w) => {
          const geraet = poolQuery.data?.find((m) => m.id === w.material_id)?.art === 'geraet';
          await disponiereMutation.mutateAsync({
            materialId: w.material_id,
            menge: geraet ? 1 : w.menge,
            ort: ortPostFields(stammOrt),
          });
        }}
        onFertig={() => {
          setStammOrt(OHNE_ORT_WERT);
          setDisponierenOffen(false);
        }}
        onAbbrechen={() => {
          setStammOrt(OHNE_ORT_WERT);
          setDisponierenOffen(false);
        }}
      >
        <Feld label="Material" name="material_id" rules={[pflicht('Material')]}>
          <Select options={poolOptionen} notFoundContent={poolInhalt} />
        </Feld>
        <Feld
          label="Menge"
          name="menge"
          breite="kurz"
          rules={[pflicht('Menge')]}
          extra={isGeraetGewaehlt ? 'Ein Gerät steht je Stück im Einsatz' : undefined}
        >
          <MengenFeld beschriftung="Menge" disabled={isGeraetGewaehlt} />
        </Feld>
        {/* Ort (LLH-1225 D7): dieselbe Auswahl wie die Spalte, ohne Formularnamen, damit er im
            Serienlauf stehen bleibt; der Weg hinaus setzt ihn zurück. */}
        <Feld label="Ort" htmlFor="material-disponieren-ort">
          <Select<string>
            id="material-disponieren-ort"
            value={stammOrt}
            onChange={(v) => setStammOrt(v ?? OHNE_ORT_WERT)}
            options={buildOrtOptions(ortKontext.quellen)}
          />
        </Feld>
      </ErfassungsModal>

      {/* Ad-hoc-Erfassung im geteilten Dialog (LLH-1133 D4); hier mit dem Feld „Ort“. */}
      <MaterialAdhocDialog
        einsatzId={einsatzId}
        offen={adhocOffen}
        onSchliessen={() => setAdhocOffen(false)}
        ortOptionen={buildOrtOptions(ortKontext.quellen)}
      />
      {/* Weg der Startfläche (LLH-2640): mit gewählter Vorlage weiter auf „Aus Vorlage“. */}
      {einheitenFrei && darfEinheitBilden && (
        <EinheitBildenDialog
          einsatzId={einsatzId}
          einsatz={einsatz}
          offen={bildenOffen}
          onSchliessen={() => setBildenOffen(false)}
        />
      )}
    </EinsatzSeite>
  );
}
