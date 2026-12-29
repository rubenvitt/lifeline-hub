import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { dauer } from '../../anzeige/dauer';
import { Alert, App, Breadcrumb, Button, Space, Spin, Typography } from 'antd';
import { Liste, ListenEintrag } from '../../components/Liste';
import { Link, useNavigate, useParams } from 'react-router';
import { useEffect, useId, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ladeEinsatz, ladeModulFreigaben } from '../../api/einsaetze';
import { darfBeantragen, darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useAuth } from '../../auth/AuthContext';
import {
  parseRouteId,
  bereitstellungsraeumeListePfad,
  einsaetzePfad,
  einsatzPfad,
  geraetMaterialWeitergebenPfad,
} from '../../routing/deeplinks';
import {
  ladeBr,
  setzeBrStatus,
  storniereBr,
  belegeBr,
  nimmBrAustrittZurueck,
  hebtBrAbrufAuf,
  listeBr,
} from '../../api/einsatzBereitstellungsraum';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  BrEinheitFahrzeug,
  BrEinheitKurz,
  BrFahrzeugKurz,
  BrStatus,
  Einheit,
  Einsatzabschnitt,
  EinsatzFahrzeug,
} from '../../api/types';
import KraefteOhneBrSidebar, {
  brObjektSchluessel,
  freieKraefteOhneBr,
} from './KraefteOhneBrSidebar';
import BeendenAbschnitt from '../../components/BeendenAbschnitt';
import EinsatzSeite from '../../components/EinsatzSeite';
import {
  istNichtGefunden,
  SeitenFehler,
  SeitenNichtGefunden,
  SeitenStandVeraltet,
} from '../../components/SeitenZustand';
import SektionHeader from '../../components/SektionHeader';
import BrNachforderungen from './BrNachforderungen';
import {
  Kennzahl,
  Kennzahlenband,
  monoStil,
  Sammelbanner,
  sammelbannerKurz,
  Stapel,
  useRollen,
  Kennung,
  schriftStil,
} from '../../components/instrument';
import { useViewport } from '../../components/useViewport';
import { brAbgerufen, brStatus } from '../../theme/statusFarben';
import BrSwitcher from './BrSwitcher';
import BrRaumdaten from './BrRaumdaten';
import { merkeLetztenBr } from './brAuswahl';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import { staerkeDerEinheitImRaum, staerkeImRaum } from '../../bereitstellungsraum/brZahlen';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { useUhr } from '../../abloesung/useUhr';
import { SeitenHinweise, SpeicherFehler, ZeilenFehler } from '../../components/SpeicherHinweis';
import { zeigeRueckgaengig } from '../../kommunikation/rueckgaengig';
import { useZeilenFehler } from '../../components/useZeilenFehler';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { useAbrufHinweis } from '../../geraet/abrufHinweis';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { angehaltenOhneStand, zustandNachFreigabe } from '../../api/abrufZustand';
import { freigabeVon, istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { MODUL_EINHEITEN_GESPERRT, modulSperre } from '../../components/nurAnsicht';
import MaterialAmOrt from '../../kraefte/MaterialAmOrt';
import { materialKopfzahl } from '../../kraefte/materialVerdichtungKern';
import { useDruckModus } from '../../components/druck/useDruckModus';
import {
  einheitFolge,
  fahrzeugFolge,
  useBelegungZufluss,
  useHalteFlaeche,
  zuflussText,
} from './belegungZufluss';
import {
  ordnungsschluessel,
  seitText,
  WARTET_LANGE,
  wartetLange,
  wartezeitMinuten,
} from './brBelegungKern';
import {
  abrufAngabe,
  abrufFolge,
  abrufZeilenId,
  splitNachAbruf,
  type AbrufZeile,
} from './abrufKern';
import AbrufDialog, { type AbrufZiel } from './AbrufDialog';
import VerlegenDialog, { type VerlegenZiel } from './VerlegenDialog';
import { verlegenEintrag, zielRaeume } from './verlegenKern';
import { MenueAusloeser, type MenueEintrag } from '../../components/MenueAusloeser';
import BrVerlauf from './BrVerlauf';
import EintreffenDialog from './EintreffenDialog';
import { eintreffenSperren } from './eintreffenKern';
import NichtUebernommenMarke, { UnangemeldetMarke } from '../../kraefte/NichtUebernommenMarke';
import { useVorgemerkteEintreffen } from '../../offline/useVorgemerkteSchreibaktionen';
import { flaeche as flaechenMass } from '../../theme/tokens';
import { Kette } from '../../components/instrument/kette';
import { Status } from '../../components/instrument/Status';
import { Marke } from '../../components/instrument/Marke';
import { ListenRueckweg } from '../../components/ListenRueckweg';
import { serverJetzt } from '../../offline/serveruhr';
import { kanteneinzug, randkante, stattKante } from '../../theme/randkante';

const KEINE_EINHEITEN: BrEinheitKurz[] = [];
const KEINE_FAHRZEUGE: BrFahrzeugKurz[] = [];
const KEINE_ABSCHNITTE: Einsatzabschnitt[] = [];

/** Funkrufnamen der Fahrzeuge einer Einheit, in fester Folge, durch „ · “ getrennt. */
function funkrufnamen(fahrzeuge: readonly BrEinheitFahrzeug[]): string {
  return fahrzeuge
    .map((f) => f.funkrufname)
    .sort((a, b) => {
      const ka = ordnungsschluessel(a);
      const kb = ordnungsschluessel(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    })
    .join(' · ');
}

/**
 * Die Bezeichnung reist nur für die Quittung mit, der Server bekommt allein `daten`. `ausruecken`:
 * der Austritt einer abgerufenen Kraft ist ihr Ausrücken (LLH-1085).
 */
type BelegungMitName = {
  daten: Parameters<typeof belegeBr>[2];
  bezeichnung: string;
  ausruecken?: boolean;
};

/**
 * Quittung der Belegung mit Handlung und Objekt (LFH-948). Dieselbe Mutation weist zu, trägt aus
 * und bucht das Ausrücken; ein bloßes „Erfolgreich“ sagte nicht, was geschehen ist.
 */
export function belegungsQuittung(b: BelegungMitName): string {
  const objekt = belegungsObjekt(b);
  if (b.daten.art === 'eintritt') return `${objekt} dem BR zugewiesen`;
  return b.ausruecken ? `${objekt} ausgerückt` : `${objekt} aus dem BR ausgetragen`;
}

/** Was an der Zeile scheiterte, als Ersatztext ohne Servermeldung. */
function belegungsFallback(b: BelegungMitName): string {
  if (b.daten.art === 'eintritt') return 'Zuweisen fehlgeschlagen';
  return b.ausruecken ? 'Ausrücken fehlgeschlagen' : 'Austragen fehlgeschlagen';
}

function belegungsObjekt(b: BelegungMitName): string {
  return `${b.daten.objekt_typ === 'einheit' ? 'Einheit' : 'Fahrzeug'} „${b.bezeichnung}“`;
}

/** Überschrift einer abgelehnten Belegung, deren Zeile nicht mehr steht. */
function belegungsAblehnung(b: BelegungMitName): string {
  const nicht =
    b.daten.art === 'eintritt'
      ? 'nicht zugewiesen'
      : b.ausruecken
        ? 'nicht ausgerückt'
        : 'nicht ausgetragen';
  return `${belegungsObjekt(b)} ${nicht}`;
}

const schluesselVon = (b: BelegungMitName) =>
  brObjektSchluessel(b.daten.objekt_typ, b.daten.objekt_id);

export default function BrDetailPage() {
  const { id, brId: brIdParam } = useParams();
  const einsatzId = Number(id);
  const { geraet, benutzer, laedt: authLaedt } = useAuth();
  // Ein BR-Gerät (LFH-1042) führt nur seinen Raum: kein Umschalter, kein Bearbeiten, kein Auflösen
  // und Stornieren, keine Brotkrumen in fremde Module. In Betrieb nehmen und Belegen bleiben.
  const darf = useGeraetDarf();
  const navigate = useNavigate();
  const verwalten = darf('br-verwalten');
  // Abrufen und Zurücknehmen (LLH-1085) sind Führungsentscheidungen; das Gerät bucht nur das
  // Ausrücken (`frontend/src/geraet/AGENTS.md`, „Bereitstellungsraum“).
  const abrufen = darf('br-abrufen');
  // Verlegen in einen anderen Raum (LLH-1315) entscheidet ebenso die Führung.
  const verlegen = darf('br-verlegen');
  const { token, rollen } = useRollen();
  const brId = Number(brIdParam);
  const idGueltig = parseRouteId(brIdParam) != null;
  const listenPfad = bereitstellungsraeumeListePfad(einsatzId);
  const { abBreite } = useViewport();
  const breit = abBreite('md');

  const qc = useQueryClient();
  const { message } = App.useApp();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const detailQuery = useQuery({
    queryKey: einsatzKeys.brDetail(einsatzId, brId),
    queryFn: () => ladeBr(einsatzId, brId),
    enabled: idGueltig,
  });
  // Die Freigaben tragen Einheiten, Fahrzeuge und Material; bis `/me` feststeht kein Abruf. Ein
  // Gerät bekommt sie vom Server auf seine Ansicht verengt (`geraet::verenge_freigaben`).
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: !authLaedt,
  });
  // Einheiten und Fahrzeuge gehören ihren Modulen (LLH-1462, Spec `modul-freigabe`): ohne Freigabe
  // kein Abruf, Seitenleiste und Kennzahl nennen die Sperre statt „keine freien Kräfte“.
  const einheitenFrei = freigabeVon('einheiten', freigabenQuery.data);
  const fahrzeugeFrei = freigabeVon('fahrzeuge', freigabenQuery.data);
  const listenGesperrt = modulSperre(
    [
      einheitenFrei === false ? 'Einheiten' : null,
      fahrzeugeFrei === false ? 'Fahrzeuge' : null,
    ].filter((n): n is string => n != null),
  );
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei === true,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: fahrzeugeFrei === true,
  });
  // Unbekannte Freigaben oder eine gescheiterte freie Liste sind kein leerer Bestand (LLH-1462).
  const freigabenGescheitert = freigabenQuery.isError && freigabenQuery.data === undefined;
  const listenZustaende = [
    zustandNachFreigabe(einheitenQuery, einheitenFrei, freigabenGescheitert),
    zustandNachFreigabe(fahrzeugeQuery, fahrzeugeFrei, freigabenGescheitert),
  ];
  const listenAbruf = listenZustaende.includes('fehler')
    ? ('fehler' as const)
    : listenZustaende.includes('laden')
      ? ('laden' as const)
      : undefined;
  const listenWiederholen = () => {
    if (freigabenGescheitert) void freigabenQuery.refetch();
    if (einheitenFrei === true) void einheitenQuery.refetch();
    if (fahrzeugeFrei === true) void fahrzeugeQuery.refetch();
  };
  // Sektion „Material“ (LLH-1225, design.md D13): Posten aus der Materialliste (`br_id`), nur mit
  // Freigabe Material. Das BR-Gerät liest sie mit, vom Server auf den eigenen Raum geschnitten,
  // und bedient nichts (LLH-1252, Entscheidung 22.10.2026). Ohne Freigabe steht die Sektion
  // gesperrt mit Grund statt der unbekannten Posten (LLH-2415, M16); solange die Freigaben laden,
  // steht sie nicht.
  const canLoadMaterial = !authLaedt && (geraet == null || darf('br-material'));
  const materialFreigabe = canLoadMaterial
    ? freigabeVon('material', freigabenQuery.data)
    : undefined;
  const materialFrei = materialFreigabe === true;
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: materialFrei,
  });
  // Ziel-Abschnitt des Abrufs (LLH-1085): die Liste nur für eine Person mit Freigabe
  // Einsatzabschnitte, vorab geladen, damit der Dialog den Abschnitt des Raums mit Namen vorbelegt.
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled:
      canLoadMaterial && abrufen && istKeyFreigegeben('einsatzabschnitte', freigabenQuery.data),
  });

  // Ziele des Verlegens (LLH-1315): dieselbe Liste wie der Umschalter im Kopf, also keine zweite
  // Anfrage; ein Gerät verlegt nicht und fragt sie nicht ab.
  const raeumeQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: verlegen,
  });

  // Diesen BR als „zuletzt ausgewählt" merken — der Default-Einstieg landet wieder hier. Ein
  // Gerät merkt keine Stelle (`frontend/src/geraet/AGENTS.md`, „Ein enger Stand auf der Platte“).
  const merken = geraet == null;
  useEffect(() => {
    if (merken && detailQuery.isSuccess) merkeLetztenBr(einsatzId, brId);
  }, [merken, detailQuery.isSuccess, einsatzId, brId]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: einsatzKeys.br(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.brDetail(einsatzId, brId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.brVerlauf(einsatzId, brId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }

  // ── Live-Zufluss der Belegung (LFH-1113, `belegungZufluss.ts`) ── Nur die gerenderten Listen
  // nehmen `sichtbar`; Kennzahlen und „noch n belegt“ rechnen mit der vollen Menge, die Zahlen
  // dürfen nicht lügen. Im Druck gilt die Schleuse nicht (wie `Datensicht`).
  const { gehalten, flaeche } = useHalteFlaeche();
  const druckt = useDruckModus();
  const halten = gehalten && !druckt;
  // Die Wartezeit läuft mit der Uhr, ohne neuen Abruf (D10). Der Druck rechnet zum Druckzeitpunkt:
  // `beforeprint` rendert synchron (`useDruckModus`), die Uhr könnte bis zu einer Minute alt sein.
  const uhr = useUhr(60_000);
  const jetzt = druckt ? serverJetzt() : uhr;
  const { zeitKurz } = useAnzeigeKonventionen();
  // Abgerufene Kräfte stehen getrennt oben (LLH-1085), in derselben Halte-Fläche: wer gerade auf
  // eine Zeile zielt, dem schiebt auch ein fremder Abruf nichts darunter.
  const teilung = useMemo(
    () =>
      splitNachAbruf(
        detailQuery.data?.einheiten ?? KEINE_EINHEITEN,
        detailQuery.data?.fahrzeuge ?? KEINE_FAHRZEUGE,
      ),
    [detailQuery.data],
  );
  const abgerufenZufluss = useBelegungZufluss(teilung.abgerufen, abrufFolge, halten, brId);
  // Am Tablet des Raums meldet sich ein neuer Abruf (LLH-2277, Stelle 2b): Vibration, kurzer Ton,
  // Zeile hervorgehoben bis zum Antippen. Erst mit geladener Belegung, sonst wäre alles „neu“.
  const abrufIds = useMemo(
    () => (detailQuery.data ? teilung.abgerufen.map((z) => z.id) : undefined),
    [detailQuery.data, teilung],
  );
  const abrufHinweis = useAbrufHinweis(geraet?.ansicht === 'bereitstellungsraum', abrufIds);
  const einheitenZufluss = useBelegungZufluss(teilung.einheiten, einheitFolge, halten, brId);
  const fahrzeugeZufluss = useBelegungZufluss(teilung.fahrzeuge, fahrzeugFolge, halten, brId);

  /*
   * Jede Handlung meldet ihre Ablehnung an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`,
   * „Rückwege und Fehler“): Status und Storno im Seitenhinweis, Zuweisen und Entfernen an der Zeile
   * der Kraft (Seitenleiste bzw. Raum). Die Gründe je Zeile kommen aus den Callbacks, nicht aus
   * `mutation.variables` (`components/useZeilenFehler.ts`): zwei schnelle Klicks hintereinander,
   * und die Ablehnung des ersten ginge verloren.
   */
  const statusMut = useMutation({
    mutationFn: (status: BrStatus) => setzeBrStatus(einsatzId, brId, status),
    onSuccess: () => {
      message.success('Status gewechselt');
      invalidate();
    },
  });

  // Auflösen und Stornieren stehen im letzten Abschnitt (LLH-1722, `components/BeendenAbschnitt.tsx`):
  // dort steht auch ihre Ablehnung, nicht im Seitenhinweis.
  const loeseAuf = async () => {
    await setzeBrStatus(einsatzId, brId, 'aufgeloest');
    message.success('BR aufgelöst');
    invalidate();
  };
  const storniere = async () => {
    await storniereBr(einsatzId, brId);
    message.success('BR storniert');
    invalidate();
  };

  // „Eintreffen buchen“ (LLH-1075, design.md D14): am Gerät nur mit `br-eintreffen`.
  const [eintreffenOffen, setEintreffenOffen] = useState(false);
  // Die Kraft, die der Abruf-Dialog gerade abruft (LLH-1085); `null` = zu.
  const [abrufZiel, setAbrufZiel] = useState<AbrufZiel | null>(null);
  // Die Kraft, die der Verlegen-Dialog gerade verlegt (LLH-1315); `null` = zu.
  const [verlegenZiel, setVerlegenZiel] = useState<VerlegenZiel | null>(null);
  const nichtInBetriebId = useId();
  // Ohne Netz vorgemerkte Buchungen dieses Geräts (Teil III): die Seite zeigt die des Raums unter
  // „Vorgemerkt“, der Dialog bietet keine davon erneut an. Alle Räume des Einsatzes, weil eine
  // vorgemerkte Kraft nirgends ein zweites Mal gebucht werden soll.
  const vorgemerkt = useVorgemerkteEintreffen(benutzer?.id, einsatzId);
  const vorgemerkteDaten = useMemo(() => vorgemerkt.map((v) => v.aktion.daten), [vorgemerkt]);

  const zeilen = useZeilenFehler<string>();
  // Die zuletzt begonnene Belegung je Zeile: nennt eine Ablehnung, deren Zeile nicht mehr steht.
  const [belegungen, setBelegungen] = useState<ReadonlyMap<string, BelegungMitName>>(
    () => new Map(),
  );
  const belegungMut = useMutation({
    mutationFn: ({ daten }: BelegungMitName) => belegeBr(einsatzId, brId, daten),
    onMutate: (belegung) => {
      zeilen.beginne(schluesselVon(belegung));
      setBelegungen((alt) => new Map(alt).set(schluesselVon(belegung), belegung));
    },
    // Fester Schlüssel: ein serieller Lauf ersetzt den stehenden Toast statt ihn zu stapeln (wie
    // `kommunikation/rueckgaengig.tsx`).
    onSuccess: (antwort, belegung) => {
      // Austragen ist eine Fehlbuchung, umkehrbar: der Hinweis bietet „Rückgängig“ (LLH-1924, Spec
      // `bereitstellungsraum-belegung`, „Austragen rückgängig in der Oberfläche“). Das Ausrücken
      // nimmt seinen Verband mit und hat keinen Rückweg.
      if (belegung.daten.art === 'austritt' && !belegung.ausruecken) {
        zeigeRueckgaengig(message, belegungsQuittung(belegung), () =>
          austrittZurueckMut.mutate({ belegung, austrittId: antwort.id, brId: antwort.br_id }),
        );
      } else {
        message.success({ content: belegungsQuittung(belegung), key: 'br-belegung' });
      }
      // Die eigene Anmeldung steht sofort, auch wenn die Schleuse hält — VOR der Invalidierung.
      const { objekt_typ, objekt_id, art } = belegung.daten;
      if (art === 'eintritt') {
        (objekt_typ === 'einheit' ? einheitenZufluss : fahrzeugeZufluss).merkeEigene(objekt_id);
      }
      invalidate();
    },
    onError: (e, belegung) => zeilen.melde(schluesselVon(belegung), e, belegungsFallback(belegung)),
  });

  // „Rückgängig“ nach dem Austragen (LLH-1924): die Kraft steht mit ihrer Wartezeit wieder im
  // Raum. Ihre Zeile ist weg, also steht eine Ablehnung im Seitenhinweis.
  // Der Grund gehört zu seinem Raum: nach einem Wechsel des Raums steht er nicht am nächsten.
  const [austrittZurueckGrund, setAustrittZurueckFehler] = useState<{
    fehler: unknown;
    titel: string;
    brId: number;
  } | null>(null);
  const austrittZurueckFehler = austrittZurueckGrund?.brId === brId ? austrittZurueckGrund : null;
  const austrittZurueckMut = useMutation({
    // Raum und Austritt aus dem Austragen, nicht aus der Adresse beim Klick (Review LLH-1924).
    mutationFn: (v: { belegung: BelegungMitName; austrittId: number; brId: number }) =>
      nimmBrAustrittZurueck(einsatzId, v.brId, v.austrittId),
    onMutate: () => setAustrittZurueckFehler(null),
    onSuccess: (_antwort, { belegung }) => {
      const { objekt_typ, objekt_id } = belegung.daten;
      (objekt_typ === 'einheit' ? einheitenZufluss : fahrzeugeZufluss).merkeEigene(objekt_id);
      invalidate();
    },
    onError: (fehler, { belegung, brId: raum }) =>
      setAustrittZurueckFehler({
        fehler,
        titel: `${belegungsObjekt(belegung)} nicht zurückgenommen`,
        brId: raum,
      }),
  });

  // Abruf zurücknehmen (LLH-1085): die Kraft ist danach wieder bereitgestellt. Unterstellung und
  // Auftrag bleiben; der Grund einer Ablehnung steht an der Zeile wie beim Austragen.
  const ruecknahmeMut = useMutation({
    mutationFn: (z: Pick<AbrufZeile, 'objekt_typ' | 'objekt_id' | 'name'>) =>
      hebtBrAbrufAuf(einsatzId, brId, { objekt_typ: z.objekt_typ, objekt_id: z.objekt_id }),
    onMutate: (z) => zeilen.beginne(brObjektSchluessel(z.objekt_typ, z.objekt_id)),
    onSuccess: (_antwort, z) => {
      message.success({ content: `Abruf von ${z.name} zurückgenommen`, key: 'br-belegung' });
      // Die Kraft und die mit ihr abgerufenen Untereinheiten stehen sofort wieder bereit, auch
      // wenn die Schleuse hält.
      (z.objekt_typ === 'einheit' ? einheitenZufluss : fahrzeugeZufluss).merkeEigene(z.objekt_id);
      if (z.objekt_typ === 'einheit') {
        teilung.abgerufen
          .filter((a) => a.objekt_typ === 'einheit' && a.abruf.mit_objekt_id === z.objekt_id)
          .forEach((a) => einheitenZufluss.merkeEigene(a.objekt_id));
      }
      invalidate();
    },
    onError: (e, z) =>
      zeilen.melde(brObjektSchluessel(z.objekt_typ, z.objekt_id), e, 'Zurücknehmen fehlgeschlagen'),
  });

  // Der Statusschritt im Kopf („In Betrieb nehmen“) meldet im Seitenhinweis.
  const kopfFehler = statusMut.error;
  const setzeStatus = (status: BrStatus) => statusMut.mutate(status);

  // Die Route hat keinen `key`: der Umschalter behält diese Seite. Die Gründe des vorigen Raums
  // gehören nicht an den nächsten. `reset` und `leere` sind stabil, der Effekt läuft mit `brId`.
  const { reset: statusReset } = statusMut;
  const { leere: leereZeilen } = zeilen;
  useEffect(() => {
    statusReset();
    leereZeilen();
    setEintreffenOffen(false);
    setAbrufZiel(null);
    setVerlegenZiel(null);
  }, [brId, statusReset, leereZeilen]);

  // Gibt es nicht (mehr): ungültige Kennung in der Adresse oder 404 (LLH-1827,
  // `SeitenNichtGefunden`), ohne stille Weiterleitung. Nach allen Hooks.
  const nichtGefunden = (
    <SeitenNichtGefunden
      titel="Diesen Bereitstellungsraum gibt es nicht (mehr)"
      rueckweg={{ label: 'Zu den Bereitstellungsräumen', pfad: listenPfad }}
    />
  );
  if (!idGueltig) return nichtGefunden;
  if (einsatzQuery.isLoading || detailQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', paddingTop: flaechenMass.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }
  // Die Fehlerseite nur ohne Daten (LLH-1947): React Query setzt `error` auch, wenn nur ein
  // Neuabruf scheitert (SSE, Fokus, Reconnect) und der Stand noch im Zwischenspeicher liegt. Dann
  // bliebe sonst eine offene Bearbeitung der Raumdaten nicht stehen; der Hinweis `veraltet` sagt es.
  if (!einsatzQuery.data) {
    // Ohne Netz angehalten ist der Einsatz nicht geladen, nicht „nicht gefunden“ (LLH-2376): die
    // Gerätehülle fängt das nicht ab wie `EinsatzLayout`.
    return (
      <Alert
        type="error"
        title={
          angehaltenOhneStand(einsatzQuery)
            ? 'Einsatz konnte nicht geladen werden'
            : 'Einsatz nicht gefunden oder kein Zugriff'
        }
        showIcon
      />
    );
  }
  if (istNichtGefunden(detailQuery.error)) return nichtGefunden;
  if (!detailQuery.data) {
    return (
      <SeitenFehler
        text="Bereitstellungsraum konnte nicht geladen werden"
        ursache={detailQuery.error}
        onWiederholen={() => void detailQuery.refetch()}
      />
    );
  }

  const einsatz = einsatzQuery.data;
  const br = detailQuery.data;
  const veraltet = einsatzQuery.isError || detailQuery.isError;
  const schreibgeschuetzt =
    !darfImEinsatzSchreiben(einsatz, 'bereitstellungsraeume') ||
    br.status === 'geplant' ||
    br.status === 'aufgeloest';
  // Raumdaten ändern (LFH-1147): geplant und aktiv, nicht mehr nach dem Auflösen oder Stornieren
  // (der Server lehnt beides mit 409 ab, LLH-1304). Ein BR-Gerät führt seinen Raum, verwaltet ihn
  // aber nicht.
  const bearbeitbar =
    verwalten &&
    darfImEinsatzSchreiben(einsatz, 'bereitstellungsraeume') &&
    br.status !== 'aufgeloest' &&
    !br.storniert_at;
  const materialAmBr = (materialQuery.data ?? []).filter((em) => em.br_id === br.id);
  // Eintreffen buchen ist am Spiegel ein Antrag (LLH-1492, D13).
  const eintreffen = darf('br-eintreffen') && darfBeantragen(einsatz, 'bereitstellungsraeume');
  // Neuanlage und Nachforderungs-Bezug schreiben in Einheiten und Fahrzeuge (LLH-2525).
  const eintreffenSperre = eintreffenSperren(einsatz, freigabenQuery.data);
  const inBetrieb = br.status === 'aktiv';
  const verlegenRaeume = raeumeQuery.data ? zielRaeume(raeumeQuery.data, br.id) : null;
  // Steht die Kraft des offenen Verlegen-Dialogs noch bereitgestellt hier? Aus dem Serverstand,
  // nicht aus der gehaltenen Ansicht: eine fremde Verlegung sperrt den Dialog sofort.
  const verlegenBereit =
    verlegenZiel != null &&
    (verlegenZiel.objekt_typ === 'einheit' ? teilung.einheiten : teilung.fahrzeuge).some(
      (k) => k.id === verlegenZiel.objekt_id,
    );
  const vorgemerktHier = vorgemerkt.filter((v) => v.aktion.br_id === br.id);

  function onZuweisenEinheit(einheit: Einheit) {
    belegungMut.mutate({
      daten: { objekt_typ: 'einheit', objekt_id: einheit.id, art: 'eintritt' },
      bezeichnung: einheit.name,
    });
  }

  function onZuweisenFahrzeug(fahrzeug: EinsatzFahrzeug) {
    belegungMut.mutate({
      daten: { objekt_typ: 'fahrzeug', objekt_id: fahrzeug.id, art: 'eintritt' },
      bezeichnung: fahrzeug.funkrufname,
    });
  }

  /**
   * Austritt einer Kraft: bei einer abgerufenen ihr Ausrücken (das ETB nennt dann das Ziel des
   * Abrufs, ihr Verband geht mit), sonst das Austragen (Fehlbuchung, umkehrbar).
   */
  function austrittBuchen(
    typ: 'einheit' | 'fahrzeug',
    objektId: number,
    name: string,
    ausruecken: boolean,
  ) {
    belegungMut.mutate({
      daten: { objekt_typ: typ, objekt_id: objektId, art: 'austritt' },
      bezeichnung: name,
      ausruecken,
    });
  }

  // Typ und Stärke aus Einheiten-/Fahrzeugliste: `BrEinheitKurz` trägt nur Name, „seit“ und
  // die Funkrufnamen der Fahrzeuge.
  const einheitVon = new Map((einheitenQuery.data ?? []).map((e) => [e.id, e]));
  const fahrzeugVon = new Map((fahrzeugeQuery.data ?? []).map((f) => [f.id, f]));
  // Stärke nur über `staerkeImRaum` (dieselbe Rechnung wie die Liste, LLH-1095 D1): fehlt eine
  // Einheit des Raums in der Einheitenliste, „—“ mit Grund statt einer zu kleinen Zahl. Gezählt
  // wird nur, wer im Raum steht (LLH-1289), wie bei „Fahrzeuge“.
  const einheitIdsImRaum = br.einheiten.map((e) => e.id);
  const { staerke: summe, unvollstaendig } = staerkeImRaum(einheitIdsImRaum, einheitenQuery.data);
  // Fahrzeuge, Einheiten und längste Wartezeit: Serverwerte (Spec `bereitstellungsraum-belegung`,
  // „Kennzahlen auf der Detailseite“), nicht die Länge der Listen.
  const fahrzeugZahl = br.belegung.fahrzeuge;
  const einheitenZahl = br.belegung.einheiten;
  const laengsteSeit = br.belegung.laengste_seit_at ?? null;
  const schwelle = br.wartezeit_schwelle_min;
  const laengsteLang =
    laengsteSeit != null && wartetLange(wartezeitMinuten(laengsteSeit, jetzt), schwelle);

  /**
   * „seit 1342 · 48 min“ an einer Zeile; ohne „seit“ keine Zeitangabe (keine Schätzung). Ab der
   * Schwelle gelb mit „wartet lange“ (LLH-2277).
   */
  const seitAngabe = (seitAt: string | null | undefined) => {
    if (!seitAt) return null;
    const minuten = wartezeitMinuten(seitAt, jetzt);
    const lang = wartetLange(minuten, schwelle);
    return (
      <span
        data-lfh="br-seit"
        data-wartet-lange={lang || undefined}
        style={{
          ...schriftStil('textKlein'),
          fontVariantNumeric: 'tabular-nums',
          color: lang ? rollen.achtungText : rollen.gedaempft,
        }}
      >
        <Kette>
          {seitText(zeitKurz(seitAt), minuten)}
          {lang ? ` · ${WARTET_LANGE}` : null}
        </Kette>
      </span>
    );
  };

  /**
   * Der Banner steht im Kopf seiner Liste, in einem Platz fester Höhe: erschiene er über der
   * Liste, schöbe er selbst die Zeilen unter dem Zeiger. Kurzform („1 neu“), der volle Satz geht
   * an den Vorleser.
   */
  function bannerPlatz(
    zufluss: { zurueckgehalten: readonly unknown[]; umgeordnet: boolean; gibFrei: () => void },
    woerter: readonly [string, string],
  ) {
    const n = zufluss.zurueckgehalten.length;
    return (
      <div style={{ minHeight: token.controlHeight, display: 'flex', alignItems: 'center' }}>
        {(n > 0 || zufluss.umgeordnet) && (
          <Sammelbanner
            aktion={{ label: 'anzeigen', onKlick: zufluss.gibFrei }}
            kurz={sammelbannerKurz(n, zufluss.umgeordnet)}
          >
            {zuflussText(n, woerter, zufluss.umgeordnet)}
          </Sammelbanner>
        )}
      </div>
    );
  }
  // Wie `aktive_belegungen_tx` im Server: belegte Einheiten und einheitenlose Fahrzeuge. Die
  // Fahrzeuge der Einheiten gehen mit ihrer Einheit und sperren das Auflösen nicht (LLH-1095 D8).
  const belegt = br.einheiten.length + br.fahrzeuge.length;

  // Zeilen, die gerade stehen (Raum und Seitenleiste; was deren Suche ausblendet, zeigt die Leiste
  // selbst über der Liste). Ein Grund ohne Zeile, etwa weil die Kraft inzwischen in einem anderen
  // Raum steht, gehört in den Seitenhinweis.
  const frei = freieKraefteOhneBr({
    alleEinheiten: einheitenQuery.data ?? [],
    alleFahrzeuge: fahrzeugeQuery.data ?? [],
    brEinheiten: br.einheiten,
    brFahrzeuge: br.fahrzeuge,
  });
  const stehend = new Set([
    ...[...br.einheiten, ...frei.erwartet.einheiten, ...frei.imEinsatz.einheiten].map((e) =>
      brObjektSchluessel('einheit', e.id),
    ),
    ...[...br.fahrzeuge, ...frei.erwartet.fahrzeuge, ...frei.imEinsatz.fahrzeuge].map((f) =>
      brObjektSchluessel('fahrzeug', f.id),
    ),
  ]);
  const ohneZeile = zeilen.gemeldet().filter((k) => !stehend.has(k));
  const laeuft = (typ: 'einheit' | 'fahrzeug', objektId: number) =>
    belegungMut.isPending &&
    belegungMut.variables?.daten.objekt_typ === typ &&
    belegungMut.variables.daten.objekt_id === objektId;
  const zeilenGrund = (typ: 'einheit' | 'fahrzeug', objektId: number) => {
    const g = zeilen.grund(brObjektSchluessel(typ, objektId));
    return g && <ZeilenFehler fehler={g.fehler} fallback={g.fallback} />;
  };
  const isRuecknahmePending = (typ: 'einheit' | 'fahrzeug', objektId: number) =>
    ruecknahmeMut.isPending &&
    ruecknahmeMut.variables?.objekt_typ === typ &&
    ruecknahmeMut.variables.objekt_id === objektId;

  /**
   * Aktionen einer bereitgestellten Kraft (LLH-1085): „Abrufen“ ist die Hauptaktion; „Abrufen und
   * austragen“ (Lage ohne Einweiser), „In anderen BR verlegen …“ (LLH-1315) und „Austragen“
   * (Fehlbuchung, umkehrbar) sind Nebenwege im Aktionsmenü, kein roter Hauptknopf. Am Gerät bleibt
   * nur „Austragen“, ebenfalls im Menü: so steht es an Desktop und Tablet an derselben Stelle.
   */
  function bereitAktionen(typ: 'einheit' | 'fahrzeug', objektId: number, name: string) {
    if (schreibgeschuetzt) return [];
    type Weg = 'abrufen-austragen' | 'verlegen' | 'austragen';
    const verlegenWeg = verlegenEintrag(verlegenRaeume);
    const weitere: MenueEintrag<Weg>[] = [
      ...(abrufen ? [{ key: 'abrufen-austragen' as const, label: 'Abrufen und austragen' }] : []),
      ...(verlegen
        ? [
            {
              key: 'verlegen' as const,
              label: verlegenWeg.label,
              ...(verlegenWeg.gesperrt ? { gesperrt: true as const } : {}),
            },
          ]
        : []),
      { key: 'austragen', label: 'Austragen' },
    ];
    const ziel = { objekt_typ: typ, objekt_id: objektId, name };
    return [
      ...(abrufen
        ? [
            <Button
              key="abrufen"
              aria-label={`${name} abrufen`}
              onClick={() => setAbrufZiel({ ...ziel, austragen: false })}
            >
              Abrufen
            </Button>,
          ]
        : []),
      <MenueAusloeser<Weg>
        key="weitere"
        eintraege={weitere}
        zugaenglicherName={`Weitere Aktionen zu ${name}`}
        laeuft={laeuft(typ, objektId)}
        onWahl={(weg) => {
          if (weg === 'austragen') austrittBuchen(typ, objektId, name, false);
          else if (weg === 'verlegen') setVerlegenZiel(ziel);
          else setAbrufZiel({ ...ziel, austragen: true });
        }}
      />,
    ];
  }

  /** Aktionen einer abgerufenen Kraft: „Ausrücken buchen“ (auch am Gerät), „Abruf zurücknehmen“. */
  function abrufAktionen(z: AbrufZeile) {
    if (schreibgeschuetzt) return [];
    return [
      <Button
        key="ausruecken"
        type="primary"
        aria-label={`Ausrücken buchen für ${z.name}`}
        loading={laeuft(z.objekt_typ, z.objekt_id)}
        onClick={() => austrittBuchen(z.objekt_typ, z.objekt_id, z.name, true)}
      >
        Ausrücken buchen
      </Button>,
      ...(abrufen
        ? [
            <Button
              key="zuruecknehmen"
              aria-label={`Abruf zurücknehmen für ${z.name}`}
              loading={isRuecknahmePending(z.objekt_typ, z.objekt_id)}
              onClick={() => ruecknahmeMut.mutate(z)}
            >
              Abruf zurücknehmen
            </Button>,
          ]
        : []),
    ];
  }

  /** Name, Herkunft, Typ, Stärke und Fahrzeuge einer Einheit: in beiden Listen gleich. */
  const einheitAngaben = (e: BrEinheitKurz) => (
    <>
      <span>{e.name}</span>
      {/* Herkunft (LLH-1075): offen „nicht übernommen“, danach neutral. */}
      {e.nicht_uebernommen_seit != null ? (
        <NichtUebernommenMarke />
      ) : (
        e.unangemeldet && <UnangemeldetMarke />
      )}
      {einheitVon.get(e.id)?.typ_label && <Marke>{einheitVon.get(e.id)!.typ_label}</Marke>}
      <span style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>
        <StaerkeAnzeige
          wert={staerkeDerEinheitImRaum(e.id, einheitIdsImRaum, einheitenQuery.data)}
        />
      </span>
      {e.fahrzeuge.length > 0 && (
        <span data-lfh="br-einheit-fahrzeuge" data-schrift="kennung" style={monoStil('monoKlein')}>
          {funkrufnamen(e.fahrzeuge)}
        </span>
      )}
    </>
  );
  const fahrzeugAngaben = (f: BrFahrzeugKurz) => (
    <>
      <Kennung>{f.funkrufname}</Kennung>
      {fahrzeugVon.get(f.id)?.fahrzeugtyp && <Marke>{fahrzeugVon.get(f.id)!.fahrzeugtyp}</Marke>}
    </>
  );
  /** Name der Einheit, mit der eine Untereinheit abgerufen wurde (Verband). */
  const mitEinheit = (z: AbrufZeile) => {
    const id = z.abruf.mit_objekt_id;
    if (id == null) return undefined;
    return br.einheiten.find((e) => e.id === id)?.name ?? einheitVon.get(id)?.name;
  };
  // „Abgerufen“ steht, solange der Raum in Betrieb ist oder noch Abgerufene trägt: so hat das
  // Banner einer gehaltenen Zeile seinen Platz, und ein erster Abruf schiebt keinen Kopf ein.
  const isAbgerufenSichtbar =
    inBetrieb ||
    abgerufenZufluss.sichtbar.length > 0 ||
    abgerufenZufluss.zurueckgehalten.length > 0;

  return (
    <EinsatzSeite
      titel={
        // `wrap`: bei langem Namen rutscht der Status unter den Namen, statt auf 390 px
        // über den Rand zu ragen (gemessen 11 px, LFH-435).
        <Space wrap>
          {verwalten ? (
            <BrSwitcher einsatzId={einsatzId} aktuellerBr={br} />
          ) : (
            <span>{br.bezeichnung}</span>
          )}
          <Status darstellung={brStatus[br.status]} />
        </Space>
      }
      // Nur mit Inhalt gesetzt: ein leerer Slot rendert in `EinsatzSeite` trotzdem seinen Rahmen.
      hinweis={
        (veraltet ||
          kopfFehler != null ||
          ohneZeile.length > 0 ||
          austrittZurueckFehler != null) && (
          <Stapel abstand="sm">
            {veraltet && (
              <SeitenStandVeraltet
                deckt={[einsatzKeys.einsatz(einsatzId), einsatzKeys.brDetail(einsatzId, brId)]}
                onWiederholen={() => {
                  if (einsatzQuery.isError) void einsatzQuery.refetch();
                  if (detailQuery.isError) void detailQuery.refetch();
                }}
              />
            )}
            <SeitenHinweise
              fehler={kopfFehler}
              fehlerTitel="Status nicht geändert"
              fehlerFallback="Statuswechsel fehlgeschlagen"
            />
            {austrittZurueckFehler && (
              <SpeicherFehler
                fehler={austrittZurueckFehler.fehler}
                titel={austrittZurueckFehler.titel}
                fallback="Rückgängig fehlgeschlagen"
              />
            )}
            {ohneZeile.map((k) => {
              const g = zeilen.grund(k);
              const b = belegungen.get(k);
              return (
                g && (
                  <SpeicherFehler
                    key={k}
                    fehler={g.fehler}
                    titel={b ? belegungsAblehnung(b) : undefined}
                    fallback={g.fallback}
                  />
                )
              );
            })}
          </Stapel>
        )
      }
      breadcrumb={
        darf('fremde-module') && (
          <Breadcrumb
            items={[
              { title: <Link to={einsaetzePfad()}>Einsätze</Link> },
              { title: <Link to={einsatzPfad(einsatzId)}>{einsatz.bezeichnung}</Link> },
              { title: <ListenRueckweg to={listenPfad}>Bereitstellungsräume</ListenRueckweg> },
              { title: br.bezeichnung },
            ]}
          />
        )
      }
      // „Eintreffen buchen“ führt nur im Betrieb: im Zustand „geplant“ ist „In Betrieb nehmen“ die
      // Primäraktion.
      haupt={
        inBetrieb
          ? eintreffen && (
              <Button key="eintreffen" type="primary" onClick={() => setEintreffenOffen(true)}>
                Eintreffen buchen
              </Button>
            )
          : darfImEinsatzSchreiben(einsatz, 'bereitstellungsraeume') &&
            br.status === 'geplant' && (
              <Button
                key="betrieb"
                type="primary"
                onClick={() => setzeStatus('aktiv')}
                loading={statusMut.isPending}
              >
                In Betrieb nehmen
              </Button>
            )
      }
      aktionen={(haupt) => (
        // „Stornieren“ (rot) steht im Zustand „geplant“ neben „In Betrieb nehmen“; den Abstand trägt
        // die Kopfhülle als Knopfreihe (`frontend/AGENTS.md`, „Knopfreihen über `Knopfreihe`“).
        <>
          {haupt}
          {eintreffen && !inBetrieb && (
            <>
              <Button disabled aria-describedby={nichtInBetriebId}>
                Eintreffen buchen
              </Button>
              <Typography.Text type="secondary" id={nichtInBetriebId}>
                BR nicht in Betrieb
              </Typography.Text>
            </>
          )}
        </>
      )}
    >
      {/* „Bearbeiten“ im Paneelkopf der Raumdaten, nicht im Seitenkopf: dort stünden im Zustand
          „geplant“ drei Datensatz-Aktionen, und ab drei bündelt der Kopf (`frontend/AGENTS.md`,
          „Aktionen“). Bearbeitet wird in der Ansicht (LLH-1920). `key` am Raum: der Umschalter
          behält die Seite; liegt der nächste Raum schon im Cache, lädt sie nicht neu, und eine
          offene Bearbeitung gehörte sonst an den nächsten Raum. */}
      <div style={{ marginBottom: token.marginLG }}>
        <BrRaumdaten
          key={br.id}
          einsatzId={einsatzId}
          br={br}
          bearbeitbar={bearbeitbar}
          onNeuLaden={() => void detailQuery.refetch()}
        />
      </div>

      {/* Unter `md` stapeln statt 240-px-Sidebar daneben; sonst quetschte der Flex-Container die
          100%-Karte weiter in eine Spalte. */}
      <div
        data-testid="br-detail-rahmen"
        style={{
          display: 'flex',
          flexDirection: breit ? 'row' : 'column',
          gap: token.marginLG,
          alignItems: breit ? 'flex-start' : 'stretch',
        }}
      >
        <div style={{ flex: 1 }}>
          {/* Kennzahlen der Belegung (D9). Bei unvollständiger Einheitenliste „—" mit Grund — eine
              zu kleine Summe sähe sonst vollständig aus. Die Notiz „seit …“ kommt und geht mit der
              Belegung: das Band hält ihre Höhe fest, sonst schöbe ein Ein- oder Austritt die
              Belegung unter dem Zeiger (`frontend/AGENTS.md`, „Kennzahlenband“). Ton neutral,
              ab der Schwelle „wartet lange“ achtung (LLH-2277). */}
          <div data-testid="br-summe" style={{ marginBottom: token.margin }}>
            <Kennzahlenband
              beschriftung="Bereitgestellte Kräfte"
              notizZeilen={2}
              notizZeilenSchmal={2}
            >
              <Kennzahl
                titel="Bereitgestellt"
                wort="bereitgestellt"
                groesse="klein"
                wert={unvollstaendig ? '—' : <StaerkeAnzeige wert={summe} />}
                einheit={unvollstaendig ? undefined : <StaerkeSchreibweise />}
                // Gesperrt ist kein Ausfall (LLH-1462): neutraler Ton, das Modul als Grund.
                ton={unvollstaendig && einheitenFrei !== false ? 'achtung' : 'neutral'}
                notiz={
                  einheitenFrei === false && unvollstaendig
                    ? MODUL_EINHEITEN_GESPERRT
                    : unvollstaendig
                      ? '(Stärke unvollständig — Einheitenliste nicht geladen)'
                      : undefined
                }
                isNotizInZeile={unvollstaendig}
              />
              <Kennzahl
                titel={fahrzeugZahl === 1 ? 'Fahrzeug' : 'Fahrzeuge'}
                groesse="klein"
                wert={fahrzeugZahl}
              />
              <Kennzahl
                titel={einheitenZahl === 1 ? 'Einheit' : 'Einheiten'}
                groesse="klein"
                wert={einheitenZahl}
              />
              <Kennzahl
                titel="Längste Wartezeit"
                wort="längste Wartezeit"
                groesse="klein"
                wert={laengsteSeit ? dauer(wartezeitMinuten(laengsteSeit, jetzt)) : '—'}
                ton={laengsteLang ? 'achtung' : 'neutral'}
                notiz={
                  laengsteSeit
                    ? `seit ${zeitKurz(laengsteSeit)}${laengsteLang ? ` · ${WARTET_LANGE}` : ''}`
                    : undefined
                }
                isNotizInZeile={laengsteLang}
              />
            </Kennzahlenband>
          </div>
          {/* Die Halte-Fläche umfasst ALLE Listen: eine eingeschobene Zeile schöbe auch die Listen
              darunter. */}
          <div data-testid="br-belegung" {...flaeche}>
            {/* Abgerufen (LLH-1085): oben und mit Achtungsrand abgesetzt, damit der Einweiser
                sieht, wer ausrücken soll. Die Zeilen zählen weiter in Stärke und Kennzahlen. */}
            {isAbgerufenSichtbar && (
              <div data-testid="br-abgerufen">
                <SektionHeader
                  titel={<span {...stattKante('achtung')}>Abgerufen</span>}
                  extra={bannerPlatz(abgerufenZufluss, ['neu abgerufen', 'neu abgerufen'])}
                />
                <div
                  style={
                    abgerufenZufluss.sichtbar.length > 0
                      ? {
                          borderInlineStart: randkante(rollen.achtung),
                          paddingInlineStart: kanteneinzug(token.paddingSM),
                        }
                      : undefined
                  }
                >
                  <Liste
                    style={{ marginBottom: token.marginLG }}
                    dataSource={abgerufenZufluss.sichtbar}
                    emptyText="Keine Kraft abgerufen"
                    renderItem={(z) => (
                      // Unter `md` stehen die zwei Knöpfe unter der Angabe (LFH-978): rechts
                      // daneben ließen sie dem Ziel auf 390 px nur ein Wort je Zeile.
                      <ListenEintrag
                        actions={abrufAktionen(z)}
                        gestapelt={!breit}
                        style={
                          abrufHinweis.hervorgehoben.has(z.id)
                            ? { background: rollen.achtungFlaeche }
                            : undefined
                        }
                      >
                        {/* Antippen nimmt die Hervorhebung eines neuen Abrufs (LLH-2277). */}
                        <div
                          data-lfh={
                            abrufHinweis.hervorgehoben.has(z.id) ? 'br-abruf-neu' : undefined
                          }
                          onPointerDown={() => abrufHinweis.gesehen(z.id)}
                        >
                          <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                            {z.einheit
                              ? einheitAngaben(z.einheit)
                              : z.fahrzeug && fahrzeugAngaben(z.fahrzeug)}
                          </Stapel>
                          <div data-lfh="br-abruf">
                            <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                              <Status darstellung={brAbgerufen} />
                              <span
                                style={{
                                  ...schriftStil('textKlein'),
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {abrufAngabe(zeitKurz(z.abruf.seit_at), z.abruf, mitEinheit(z))}
                              </span>
                            </Stapel>
                          </div>
                          {zeilenGrund(z.objekt_typ, z.objekt_id)}
                        </div>
                      </ListenEintrag>
                    )}
                  />
                </div>
              </div>
            )}
            <SektionHeader
              titel="Bereitgestellte Einheiten"
              extra={bannerPlatz(einheitenZufluss, ['neue Einheit', 'neue Einheiten'])}
            />
            <Liste
              style={{ marginBottom: token.marginLG }}
              dataSource={einheitenZufluss.sichtbar}
              emptyText="Keine Einheiten bereitgestellt"
              renderItem={(e) => (
                <ListenEintrag actions={bereitAktionen('einheit', e.id, e.name)}>
                  <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                    {einheitAngaben(e)}
                    {seitAngabe(e.seit_at)}
                  </Stapel>
                  {zeilenGrund('einheit', e.id)}
                </ListenEintrag>
              )}
            />

            <SektionHeader
              titel="Bereitgestellte Fahrzeuge"
              extra={bannerPlatz(fahrzeugeZufluss, ['neues Fahrzeug', 'neue Fahrzeuge'])}
            />
            <Liste
              dataSource={fahrzeugeZufluss.sichtbar}
              emptyText="Keine Fahrzeuge bereitgestellt"
              renderItem={(f) => (
                <ListenEintrag actions={bereitAktionen('fahrzeug', f.id, f.funkrufname)}>
                  <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                    {fahrzeugAngaben(f)}
                    {seitAngabe(f.seit_at)}
                  </Stapel>
                  {zeilenGrund('fahrzeug', f.id)}
                </ListenEintrag>
              )}
            />
            {/* Ohne Netz vorgemerkt (LLH-1075 Teil III): unter den Listen, damit ihr Kommen und
                Gehen keine Zeile darüber verschiebt; nicht in den Kennzahlen, die bleiben die des
                Servers. Beim Nachsenden lädt der Abgleich erst den Raum, dann geht die Zeile. */}
            {vorgemerktHier.length > 0 && (
              <div data-testid="br-vorgemerkt" style={{ marginTop: token.marginLG }}>
                {/* Anträge am Spiegel (LLH-1492) stehen hier wie Vorgemerktes. */}
                <SektionHeader
                  titel={vorgemerktHier.every((v) => v.antrag) ? 'Beantragt' : 'Vorgemerkt'}
                  extra={vorgemerktHier.length}
                />
                <Liste
                  dataSource={vorgemerktHier}
                  rowKey={(v) =>
                    v.antrag ? `antrag-${v.antrag.id}` : (v.aktion.daten.client_id ?? String(v.id))
                  }
                  renderItem={(v) => (
                    <ListenEintrag>
                      <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
                        <span>{v.aktion.name}</span>
                        {v.aktion.daten.unangemeldet && <UnangemeldetMarke />}
                        <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
                          {v.antrag ? 'beantragt' : 'vorgemerkt'}{' '}
                          <span style={monoStil('monoKlein')}>
                            {zeitKurz(v.aktion.daten.zeitpunkt_at ?? v.erstellt_at)}
                          </span>
                        </span>
                      </Stapel>
                    </ListenEintrag>
                  )}
                />
              </div>
            )}
          </div>
          {/* Was zum Raum unterwegs ist (LLH-2412, „Eine Verknüpfung steht an beiden Enden“): unter
              der Halte-Fläche wie das Material, damit eine neue Nachforderung keine Belegungszeile
              unter dem Zeiger verschiebt. Nicht am Gerät: es liest Nachforderungen nicht und sieht
              die zugesagten in „Eintreffen buchen“. */}
          {geraet == null && !authLaedt && (
            <div style={{ marginTop: token.marginLG }}>
              <BrNachforderungen
                einsatzId={einsatzId}
                brId={br.id}
                freigaben={freigabenQuery.data}
                darfAnfordern={
                  darfImEinsatzSchreiben(einsatz, 'nachforderungen') &&
                  br.status !== 'aufgeloest' &&
                  !br.storniert_at
                }
              />
            </div>
          )}
          {/* Unter der Halte-Fläche: eingeschobenes Material verschiebt keine Belegungszeile unter
              dem Zeiger (D13). Bedienbar auch im Zustand „geplant“, anders als das Belegen. */}
          {materialFreigabe != null && (
            <div data-testid="br-material" style={{ marginTop: token.marginLG }}>
              {/* Leer sagt der Baustein „Kein Material“; „0 Posten“ daneben wäre doppelt (LLH-1255). */}
              <SektionHeader
                titel="Material"
                extra={materialAmBr.length > 0 ? materialKopfzahl(materialAmBr) : undefined}
              />
              <MaterialAmOrt
                einsatzId={einsatzId}
                ort={{ art: 'bereitstellungsraum', id: br.id }}
                posten={materialFrei ? materialAmBr : null}
                angebot={materialQuery}
                // Am Gerät nur lesen: Zuordnen und Lösen bleiben der Führungsstelle (LLH-1252).
                darfSchreiben={geraet == null && darfImEinsatzSchreiben(einsatz, 'material')}
                materialFrei={materialFrei}
                loesenText="Lösen"
                sperrgrund={
                  br.storniert_at
                    ? 'BR storniert'
                    : br.status === 'aufgeloest'
                      ? 'BR aufgelöst'
                      : null
                }
                kopfzahl={false}
                // Am BR-Gerät eine Handlung je Zeile: an eine Einheit im Raum weitergeben
                // (LLH-2537); die Seite dafür sperrt ohne Verbindung selbst.
                zeilenAktion={
                  geraet != null &&
                  darf('br-material-weitergeben') &&
                  !br.storniert_at &&
                  br.status !== 'aufgeloest'
                    ? (p) =>
                        p.menge - p.ausgegeben > 0 ? (
                          <Button
                            aria-label={`${p.bezeichnung} weitergeben`}
                            onClick={() =>
                              void navigate(geraetMaterialWeitergebenPfad(einsatzId, p.id))
                            }
                          >
                            Weitergeben
                          </Button>
                        ) : null
                    : undefined
                }
              />
            </div>
          )}
          {/* Letzter Abschnitt der Hauptspalte (D12): aufgeklappt schiebt er nichts Bedienbares
              nach unten. `key`: der Umschalter behält die Seite, der Verlauf gehört dem Raum. */}
          <BrVerlauf key={br.id} einsatzId={einsatzId} brId={br.id} bezeichnung={br.bezeichnung} />
        </div>

        <KraefteOhneBrSidebar
          alleEinheiten={einheitenQuery.data ?? []}
          alleFahrzeuge={fahrzeugeQuery.data ?? []}
          brEinheiten={br.einheiten}
          brFahrzeuge={br.fahrzeuge}
          schreibgeschuetzt={schreibgeschuetzt}
          onZuweisenEinheit={onZuweisenEinheit}
          onZuweisenFahrzeug={onZuweisenFahrzeug}
          zeilenFehler={zeilen.grund}
          gesperrt={listenGesperrt}
          alleGesperrt={einheitenFrei === false && fahrzeugeFrei === false}
          abruf={listenAbruf}
          onWiederholen={listenWiederholen}
        />
      </div>

      {/* `offen` statt `{offen && …}`: der Dialog bleibt für die Schließanimation im Baum. Er
          hängt an `verwalten`, nicht an `bearbeitbar`: löst ein anderer Arbeitsplatz den Raum
          auf, während hier geschrieben wird, verschwände sonst die Eingabe ohne Grund. */}
      {eintreffen && (
        <EintreffenDialog
          einsatzId={einsatzId}
          benutzerId={benutzer?.id}
          br={br}
          einheiten={einheitenQuery.data ?? []}
          fahrzeuge={fahrzeugeQuery.data ?? []}
          vorgemerkt={vorgemerkteDaten}
          gesperrt={listenGesperrt}
          einheitenFrei={einheitenFrei === true}
          abruf={listenAbruf}
          neuanlageGesperrt={eintreffenSperre.neuanlage}
          bezugGesperrt={eintreffenSperre.bezug}
          offen={eintreffenOffen}
          onClose={() => setEintreffenOffen(false)}
          onGebucht={(ergebnis) => {
            // Die eigene Buchung steht sofort, auch wenn die Schleuse hält (wie `belegungMut`).
            if (ergebnis.einheit_id != null) einheitenZufluss.merkeEigene(ergebnis.einheit_id);
            else ergebnis.fahrzeug_ids.forEach((f) => fahrzeugeZufluss.merkeEigene(f));
          }}
        />
      )}
      {abrufen && (
        <AbrufDialog
          einsatzId={einsatzId}
          br={br}
          ziel={abrufZiel}
          onClose={() => setAbrufZiel(null)}
          einheiten={einheitenQuery.data ?? []}
          abschnitte={abschnitteQuery.data ?? KEINE_ABSCHNITTE}
          freigaben={freigabenQuery.data}
          einsatz={einsatz}
          onAbgerufen={(ziel, ergebnis) => {
            // Die eigene Zeile steht sofort unter „Abgerufen“, auch wenn die Schleuse hält; ein
            // gleich ausgetragener Abruf hinterlässt keine.
            if (ziel.austragen) return;
            abgerufenZufluss.merkeEigene(abrufZeilenId(ziel.objekt_typ, ziel.objekt_id));
            abrufHinweis.merkeEigenen(abrufZeilenId(ziel.objekt_typ, ziel.objekt_id));
            ergebnis.mitgenommen.forEach((id) => {
              abgerufenZufluss.merkeEigene(abrufZeilenId('einheit', id));
              abrufHinweis.merkeEigenen(abrufZeilenId('einheit', id));
            });
          }}
        />
      )}
      {verlegen && (
        <VerlegenDialog
          einsatzId={einsatzId}
          brId={br.id}
          ziel={verlegenZiel}
          raeume={verlegenRaeume ?? []}
          kraftImRaum={verlegenBereit}
          onClose={() => setVerlegenZiel(null)}
        />
      )}
      {/* Endgültiges steht gebündelt im letzten Abschnitt (LLH-1722, `frontend/AGENTS.md`, „Beenden:
          Verb, Ort und Sicherung je Art“): aktiv „BR auflösen“ (belegt gesperrt, der Grund daneben,
          LFH-1078), geplant „BR stornieren“. `key`: ein anderer Raum räumt eine alte Ablehnung. */}
      {verwalten &&
        ((!schreibgeschuetzt && br.status === 'aktiv') ||
          (darfImEinsatzSchreiben(einsatz, 'bereitstellungsraeume') &&
            br.status === 'geplant' &&
            br.storniert_at == null)) && (
          <BeendenAbschnitt
            key={br.id}
            titel="Bereitstellungsraum auflösen oder stornieren"
            schritte={
              br.status === 'aktiv'
                ? [
                    {
                      key: 'aufloesen',
                      knopf: 'BR auflösen',
                      frage: 'BR auflösen?',
                      folge: 'Der Raum nimmt keine Kräfte mehr auf und bleibt im Nachweis.',
                      sperre: belegt > 0 ? `noch ${belegt} belegt` : null,
                      fehlerTitel: 'Nicht aufgelöst',
                      fehlerFallback: 'Auflösen fehlgeschlagen',
                      ausfuehren: loeseAuf,
                    },
                  ]
                : [
                    {
                      key: 'stornieren',
                      knopf: 'BR stornieren',
                      frage: 'BR stornieren?',
                      folge: 'Der geplante Raum war eine Fehlanlage und fällt aus jeder Auswahl.',
                      fehlerTitel: 'Nicht storniert',
                      fehlerFallback: 'Stornieren fehlgeschlagen',
                      ausfuehren: storniere,
                    },
                  ]
            }
          />
        )}
    </EinsatzSeite>
  );
}
