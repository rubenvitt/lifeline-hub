import { IconOrtsmarke, IconPlus } from '../icons';
import { Alert, AutoComplete, Button, Form, Input, theme } from 'antd';
import type { Dayjs } from 'dayjs';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLinkClickHandler, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isNichtGeladen } from '../api/abrufZustand';
import type { Einsatzart, EinsatzAnzeige, Einsatzvorschlag } from '../api/types';
import { legeEinsatzAn, listeEinsaetze } from '../api/einsaetze';
import { sucheOrtInOrg } from '../api/ortSuche';
import { Ortsfeld, type OrtsfeldWert } from '../anzeige/Ortsfeld';
import { listeStichwortVorschlaege } from '../api/stichwortVorschlaege';
import { fetchSchichtmodelle } from '../api/schichtmodelle';
import { listeEinsatzVorlagen } from '../api/einsatzVorlagen';
import {
  OHNE_VORLAGE,
  einsatzartDerVorlage,
  wahlNachStichwort,
  type VorlageWahl,
} from './einsatzVorlageWahlKern';
import {
  auswahlWert,
  moduleText,
  vorlageAusWert,
  vorlagenOptionen,
} from '../stammdaten/einsatzVorlageModule';
import { mitVorgabe, vorlageVorgabe } from '../components/vorgabeText';
import { OrgAnzeigeProvider, useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import { serverJetzt } from '../offline/serveruhr';
import { EINSATZ_ROLLE_LABELS } from '../einsatz/einsatzRolle';
import { EINSATZART_LABELS, EINSATZART_OPTIONEN, isUebung } from '../einsatz/einsatzart';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { Select } from '../components/Select';
import { useAuth } from '../auth/AuthContext';
import { darfVerwaltung } from '../einsatz/schreibrecht';
import { globalKeys } from '../api/queryKeys';
import { einsatzPfad } from '../routing/deeplinks';
import EinsatzSeite from '../components/EinsatzSeite';
import SektionHeader from '../components/SektionHeader';
import { SeitenFehler, SeitenLeer, SeitenStandVeraltet } from '../components/SeitenZustand';
import { flaeche } from '../theme/tokens';
import { einsatzStatus } from '../theme/statusFarben';
// Die Skelettform lebt als Klasse in der Gestaltungssprache. Der Import steht bewusst hier und
// nicht nur transitiv: ohne ihn wären die Balken 0 px hoch, und jsdom rechnet kein Layout — der
// Ausfall wäre in keinem Test sichtbar.
import '../theme/sprache.css';
import './EinsaetzePage.css';
import {
  Feld,
  monoStil,
  Sammelbanner,
  Stapel,
  UebungsMarke,
  useRollen,
  schriftStil,
} from '../components/instrument';
import {
  flachZufluss,
  useZuflussSchleuse,
  useZuflussSteuerung,
} from '../components/useZuflussSchleuse';
import { einsaetzeBannerText, einsaetzeMeta, kachelKennung } from './einsatzKachelKern';
import { einsatzleiterAusAngabe, einsatzleiterKurz } from '../einsatz/einsatzleiter';
import { adminDemoDatenPfad } from '../admin/adminNav';
import { useDemoDatenStatus } from '../admin/useDemoDaten';
import NeuigkeitenHinweis from '../neuigkeiten/NeuigkeitenHinweis';
import WillkommenKarte, { useWillkommenEntschieden } from '../hilfe/WillkommenKarte';
import { useEinstellungMerken } from '../hilfe/useEinstellungMerken';
import { useRundgangOrt } from '../hilfe/rundgang/RundgangProvider';
import { sollListeSelbstStarten } from '../hilfe/rundgang/rundgangSchluessel';
import { Status } from '../components/instrument/Status';
import { Marke } from '../components/instrument/Marke';
import MitgliederKlappteil, { type AnlageMitglied } from './MitgliederKlappteil';
import { useAdressSuche } from '../routing/useAdressWert';
import { pflicht } from '../components/pflichtRegel';
import { ereignisZukunft } from '../components/ungewoehnlich';
import { EINSATZ_ROLLE } from '../einsatz/rollenVokabular';
import { VerfuegbarkeitPaneel } from '../einsatzvorschlag/DiveraZahlen';
import EinsatzvorschlagBand from '../einsatzvorschlag/EinsatzvorschlagBand';
import EinsatzvorschlagAnsicht from '../einsatzvorschlag/EinsatzvorschlagAnsicht';
import {
  bezeichnungAus,
  bietetHelferAlarm,
  einsatzartAus,
  quelleText,
} from '../einsatzvorschlag/einsatzvorschlagText';
import { ApiError } from '../api/client';

/** Werte des Anlegedialogs (`begonnen_at` als Zeitpunkt aus der `ZeitpunktEingabe`). */
interface AnlegeWerte {
  bezeichnung: string;
  stichwort?: string;
  einsatzart: Einsatzart;
  begonnen_at: Dayjs;
  /** Einsatzort aus dem Ortsfeld (LFH-1175); die Koordinate nur nach Wahl eines Treffers. */
  einsatzort?: OrtsfeldWert;
  /** Personen, die gleich mit aufgenommen werden (LLH-1820); fehlt, solange niemand gewählt ist. */
  mitglieder?: AnlageMitglied[];
}

const NEBENAKTION_HELFER_ALARM = 'helfer-alarm';
const HELFER_ALARM_NEBENAKTION = [
  { schluessel: NEBENAKTION_HELFER_ALARM, text: 'Anlegen und Helfer alarmieren' },
] as const;

/**
 * Vorbelegung des Anlegedialogs aus einem Einsatzvorschlag (LLH-1192, Design-Doc D7): Bezeichnung
 * aus Stichwort und Ort, Alarmzeit des Absenders, Einsatzort samt Koordinate. Ein Probealarm wird
 * eine Übung. Alles bleibt änderbar; Leitstellennummer und Meldung trägt der Server beim Annehmen.
 */
function vorbelegungAus(v: Einsatzvorschlag): Partial<AnlegeWerte> {
  const ort = v.ort_zeile?.trim();
  return {
    bezeichnung: bezeichnungAus(v),
    stichwort: v.stichwort ?? undefined,
    einsatzart: v.is_test ? 'uebung' : (einsatzartAus(v) ?? START_EINSATZART),
    begonnen_at: alsZeitpunkt(v.veranstaltung?.beginn_at ?? v.alarmiert_at) ?? serverJetzt(),
    einsatzort: ort
      ? {
          text: ort,
          koordinate: v.lat != null && v.lon != null ? { lat: v.lat, lon: v.lon } : null,
        }
      : undefined,
  };
}

/** Ruft `beim` einmal, sobald der Dialoginhalt (und damit das Formular) eingehängt ist. */
function BeimEinhaengen({ beim }: { beim: () => void }) {
  const ref = useRef(beim);
  ref.current = beim;
  useEffect(() => {
    ref.current();
  }, []);
  return null;
}

/** Einsatzart, mit der der Anlegedialog öffnet; auch die Vorbelegung ohne Vorlage. */
const START_EINSATZART: Einsatzart = 'realeinsatz';

/** Höhe der Kartenvorschau im Anlegedialog: klein, sie bestätigt nur die Wahl. */
const AUSSCHNITT_ANLEGEN_PX = 120;

/** Einsatzort-Felder des Anlegerumpfs; ein leeres Feld schickt keines (Spec `ortsfeld`). */
function einsatzortFelder(ort: OrtsfeldWert | undefined): {
  einsatzort?: string;
  einsatzort_lat?: number;
  einsatzort_lon?: number;
} {
  const text = ort?.text.trim() ?? '';
  if (text === '') return {};
  return ort?.koordinate
    ? { einsatzort: text, einsatzort_lat: ort.koordinate.lat, einsatzort_lon: ort.koordinate.lon }
    : { einsatzort: text };
}

/**
 * Mindesthöhe einer Kachel, damit Skelett, Karte und Anlegen-Kachel dieselbe Höhe tragen (kein
 * Sprung beim Wechsel Laden → Daten). `flaeche` kennt Kachelbreiten, aber keine Kachel-Höhenrolle.
 */
const KACHEL_MIN_HOEHE = 120;

/**
 * Ab wie vielen aktiven Einsätzen ein Suchfeld erscheint. Acht, weil das Raster auf dem Fükw-Schirm
 * dann zwei Reihen füllt — bis dahin ist Suchen langsamer als Hinsehen.
 */
const SUCHE_AB = 8;

/**
 * Der Titel-Link der Einsatzkarte als Bedienziel auf der Dichte-Staffel (Gate 3). Ein nacktes
 * Inline-`<a>` im Kartenkopf ist nur so hoch wie seine Zeile und unterschreitet schon in `kompakt`
 * den 24-px-Boden. Die Karte ist klickbar, der Link aber ist das Tastaturziel, und Gate 3 misst
 * jedes fokussierbare Element.
 *
 * Zwei Angaben: `minHeight` aus `controlHeight` trägt den Boden (30 / 48 / 72), die Polsterung
 * zieht mit — nur senkrecht, waagerecht polstert der Kartenkopf selbst. `display: flex` statt
 * `inline-flex`, damit der Text als eigenes Flex-Item per Ellipsis abschneidet (der Kopf ist
 * `white-space: nowrap`); ein atomarer Inline-Kasten würde hart geclippt, ohne „…".
 *
 * Rein und exportiert nach dem Muster von `bedienzielStil` (`pages/lagekarte/Sidebar.tsx`): so ist
 * die Zusicherung über zwei Dichtestufen ohne Rendern prüfbar — `test/utils.tsx` montiert ein
 * nacktes `ConfigProvider` ohne unser Theme.
 */
export function kartenTitelStil(token: { controlHeight: number; paddingSM: number }) {
  return {
    display: 'flex',
    alignItems: 'center',
    minHeight: token.controlHeight,
    padding: `${token.paddingSM}px 0`,
  } as const;
}

/** Der Text im Titel-Link: schneidet als Flex-Item per Ellipsis ab (siehe {@link kartenTitelStil}). */
const kartenTitelTextStil: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/** Ein Kartenraster; die Mindestbreite kommt aus `flaeche`, der Abstand aus dem Raster der Dichte. */
function rasterStil(minBreite: number, luft: number): CSSProperties {
  return {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(${minBreite}px, 1fr))`,
    gap: luft,
  };
}

/**
 * Ladeplatzhalter in Kachelform. Bewusst nicht `SeitenSkeleton`: dessen `paddingTop:
 * flaeche.zustandOben` (80 px) ließe in einer Rasterzelle jede Kachel um 80 px wachsen, und der
 * Sprung Skelett → Karte wäre wieder da.
 */
function KachelSkelett() {
  return (
    <div className="lfh-einsatzkachel" style={{ minHeight: KACHEL_MIN_HOEHE, cursor: 'default' }}>
      <div className="lfh-skelett lfh-einsatzkachel__leib">
        <span className="lfh-skelett__balken lfh-skelett__balken--gross" />
        <span className="lfh-skelett__balken" />
        <span className="lfh-skelett__balken lfh-skelett__balken--kurz" />
      </div>
    </div>
  );
}

/** Schlüssel und Gruppe der Zuflussschleuse (LLH-1204); außerhalb, damit sie stabil bleiben. */
const einsatzSchluessel = (e: EinsatzAnzeige) => e.id;
const einsatzGruppe = (e: EinsatzAnzeige) => e.status;

/**
 * Wer keinen Einsatz sieht, ist meist in keinem Einsatz Mitglied (LLH-1819): aufnehmen kann nur
 * die Einsatzleitung des jeweiligen Einsatzes. Ohne Namen, die Liste kennt keinen Einsatz.
 */
const HINWEIS_KEINE_EINSAETZE = `In einen Einsatz aufnehmen kann nur dessen ${EINSATZ_ROLLE.einsatzleitung.name}.`;

/**
 * Die Einsatzliste liegt außerhalb jedes Einsatzes: Anzeige und „Einsatz anlegen“ nehmen die
 * Zeitzone der Organisation (LFH-692, Spec `zeiteingabe`, „Zone außerhalb eines Einsatzes“).
 */
export default function EinsaetzePage() {
  return (
    <OrgAnzeigeProvider>
      <EinsaetzeInhalt />
    </OrgAnzeigeProvider>
  );
}

function EinsaetzeInhalt() {
  const navigate = useNavigate();
  const { zeitKurz } = useAnzeigeKonventionen();
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const { benutzer } = useAuth();
  const qc = useQueryClient();
  const [dialogOffen, setDialogOffen] = useState(false);
  // Teil „Mitglieder“ im Anlegedialog (LLH-1820): zu beim Öffnen, auf bei einem Prüffehler darin.
  const [mitgliederOffen, setMitgliederOffen] = useState(false);
  const [form] = Form.useForm<AnlegeWerte>();
  // Vorlage und Handänderung der Einsatzart (LLH-1375) leben neben den Formularwerten: die Vorlage
  // steht zwar als oberstes Feld im Dialog (LLH-1816), ihre Wahl folgt aber den Vorrangregeln aus
  // `einsatzVorlageWahlKern.ts`. Deshalb setzt sie `dialogSchliessen` selbst zurück: der Reset der
  // Erfassungs-Hülle erreicht nur die Formularwerte.
  const [vorlageWahl, setVorlageWahl] = useState<VorlageWahl>(OHNE_VORLAGE);
  // Eingetippter Stichwort-Text: die Vorschläge klappen erst beim Tippen auf, sonst verdeckt die
  // volle Liste das Feld Einsatzart darunter (LLH-1816).
  const [stichwortText, setStichwortText] = useState('');
  const einsatzartVonHand = useRef(false);
  const vorlageFeldId = useId();
  // Der Einsatzvorschlag, den der offene Anlegedialog annimmt (LLH-1192); ohne: ein freier Einsatz.
  const [annahme, setAnnahme] = useState<Einsatzvorschlag | null>(null);
  // Leseansicht eines Vorschlags in der Adresse (`?vorschlag=<id>`, Deeplink des Hinweises).
  const [adresse, setAdresse] = useSearchParams();
  const ansichtId = Number(adresse.get('vorschlag')) || null;
  const setzeAnsicht = (id: number | null) =>
    setAdresse(
      (alt) => {
        const neu = new URLSearchParams(alt);
        if (id == null) neu.delete('vorschlag');
        else neu.set('vorschlag', String(id));
        return neu;
      },
      { replace: id == null },
    );

  const darfAnlegen = darfVerwaltung(benutzer);

  /**
   * Hinweis auf die Demo-Daten (LFH-690, design.md D13): nur für den System-Admin, nur bei
   * Freischaltung (Status 200) und nur, solange für die Organisation keine Lage importiert ist (LLH-1576). Ein 404
   * ist kein Fehlerbild.
   *
   * Nicht im Leerzustand: der ist aktionslos und rechnet je Benutzer, „nicht importiert" ist eine
   * Aussage über die Organisation. Der Hinweis springt in die Verwaltung — ein Direktimport hier
   * wäre eine zweite Stelle für einen unumkehrbaren Vorgang.
   *
   * Ort: unter allem, was die Einsatzliste zeichnet, nicht im `hinweis`-Slot darüber. Die
   * Status-Abfrage kommt regelmäßig nach der Liste an; über dem Raster schöbe der Hinweis es weg
   * (CLS über 0,1). Unter dem Raster liegt nichts, das springen könnte. Aus demselben Grund wartet
   * er auf die Liste (`!isPending`): unter den Skeletten schöbe ihn der Wechsel Skelett → Kacheln
   * selbst.
   */
  const demo = useDemoDatenStatus();
  const demoPfad = adminDemoDatenPfad();
  const zuDenDemoDaten = useLinkClickHandler<HTMLElement>(demoPfad);
  const demoHinweis =
    demo.freigeschaltet && demo.status?.lagen.every((l) => !l.importiert) === true ? (
      <Alert
        type="info"
        showIcon
        title="Demo-Daten nicht importiert"
        description={
          // Der Verweis ist ein eigenes Bedienziel unter dem Titel: als antd-`Button` erbt er Höhe
          // und Polsterung vom `ConfigProvider` und trägt `colorText` auf eigener Fläche. Mit
          // `href` bleibt er ein `<a>` (Strg/⌘-Klick öffnet einen Tab); `useLinkClickHandler`
          // navigiert beim schlichten Klick in der App. Nicht der `action`-Slot: dort drückte der
          // Knopf den Titel bei 390 px auf die halbe Breite. Kein Erklärsatz (LFH-1078).
          <Button href={demoPfad} onClick={zuDenDemoDaten}>
            Zu den Demo-Daten
          </Button>
        }
      />
    ) : undefined;

  // Der Inhalt wartet, bis feststeht, ob die Willkommenskarte darüber steht (LLH-1824): käme sie
  // nach dem Gerippe, schöbe sie es nach unten.
  const willkommenEntschieden = useWillkommenEntschieden();

  // `isPending` (erster Abruf), nicht `isFetching`: nach dem Anlegen invalidiert die Mutation die
  // Liste, ein Ladezweig an `isFetching` nähme den Anlegen-Knopf beim Hintergrund-Nachladen weg.
  const einsaetzeQuery = useQuery({
    queryKey: globalKeys.einsaetze(),
    queryFn: listeEinsaetze,
  });
  const {
    data: einsaetze = [],
    dataUpdatedAt: einsaetzeAktualisiertAt,
    isPending,
    refetch,
  } = einsaetzeQuery;
  // Rundgang für Erstnutzer, Teil „Liste“ (LLH-1990): erst nach dem ersten Abruf, sonst stünden
  // noch Skelette statt Kacheln und der Schritt „Einsätze“ fiele für immer weg.
  const { stand: einstellungen } = useEinstellungMerken();
  useRundgangOrt('liste', !isPending && sollListeSelbstStarten(einstellungen));

  const { data: stichwortVorschlaege = [] } = useQuery({
    queryKey: globalKeys.stichwortVorschlaege(),
    queryFn: listeStichwortVorschlaege,
  });
  const stichwortSuche = stichwortText.trim().toLocaleLowerCase('de');
  const stichwortOptionen =
    stichwortSuche === ''
      ? []
      : stichwortVorschlaege
          .filter((v) => v.text.toLocaleLowerCase('de').includes(stichwortSuche))
          .map((v) => ({ value: v.text }));
  // Das Schichtmodell der Vorlage oder die Vorgabe der Organisation geht als Kopie in den neuen
  // Einsatz (LLH-1122, LLH-1313). Kein Feld (Feldbudget): eine Zeile sagt, was der Einsatz
  // bekommt; geändert wird in den Einsatz-Einstellungen. Ohne beides keine Zeile (keine erfundene
  // Zahl).
  const { data: schichtmodelle } = useQuery({
    queryKey: globalKeys.schichtmodelle(),
    queryFn: fetchSchichtmodelle,
    enabled: dialogOffen,
  });
  const orgSchichtmodell = schichtmodelle?.find((m) => m.ist_vorgabe);
  // Einsatz-Vorlagen der Organisation (LLH-1375, Spec `einsatz-vorlagen`). Ohne Vorlage keine
  // Auswahl: „Alle Module“ allein wäre keine Wahl.
  const { data: vorlagen = [] } = useQuery({
    queryKey: globalKeys.einsatzVorlagen(),
    queryFn: listeEinsatzVorlagen,
    enabled: dialogOffen,
  });
  // Was der neue Einsatz als Schichtmodell bekommt (LLH-1313, Spec `kraefte-abloesung`,
  // „Schichtmodell in der Einsatzanlage“): das Modell der gewählten Vorlage, sonst die Vorgabe der
  // Organisation, sonst keins. Dieselbe Rangfolge rechnet der Server beim Anlegen. Kennt der Cache
  // das Modell der Vorlage (noch) nicht, keine Zeile statt der falschen Org-Vorgabe.
  const gewaehlteVorlage = vorlagen.find((v) => v.id === vorlageWahl.vorlageId);
  const vorlageAusgeblendet = gewaehlteVorlage?.ausgeblendet ?? [];
  const vorlageModellId = gewaehlteVorlage?.schichtmodell_id;
  const vorlageSchichtmodell =
    vorlageModellId == null ? undefined : schichtmodelle?.find((m) => m.id === vorlageModellId);
  const schichtmodellText =
    vorlageModellId != null
      ? vorlageSchichtmodell
        ? vorlageVorgabe(vorlageSchichtmodell.bezeichnung)
        : null
      : orgSchichtmodell
        ? mitVorgabe(orgSchichtmodell.bezeichnung)
        : null;

  /** Neue Vorlage; die Einsatzart folgt ihr, solange niemand sie von Hand geändert hat. */
  function setzeVorlage(wahl: VorlageWahl) {
    if (wahl === vorlageWahl) return;
    setVorlageWahl(wahl);
    if (!einsatzartVonHand.current) {
      form.setFieldValue(
        'einsatzart',
        einsatzartDerVorlage(wahl.vorlageId, vorlagen, START_EINSATZART),
      );
    }
  }

  /** „Einsatz anlegen“ am Einsatzvorschlag: derselbe Dialog, vorbelegt. */
  function annehmen(v: Einsatzvorschlag) {
    anlegen.reset();
    setAnnahme(v);
    // Ein Probealarm bleibt eine Übung, ein Sanitätsdienst ein Sanitätsdienst, auch wenn eine
    // Vorlage gewählt wird.
    einsatzartVonHand.current = v.is_test || einsatzartAus(v) != null;
    setzeAnsicht(null);
    setDialogOffen(true);
  }

  // Das Stichwort des Vorschlags wählt seine Vorlage wie getippt (LLH-1816), sobald die Vorlagen
  // da sind; einmal je Vorschlag, danach gilt die Hand.
  const vorlageFuerAnnahme = useRef<number | null>(null);
  useEffect(() => {
    if (!dialogOffen || annahme == null || vorlagen.length === 0) return;
    if (vorlageFuerAnnahme.current === annahme.id) return;
    vorlageFuerAnnahme.current = annahme.id;
    setzeVorlage(
      wahlNachStichwort(
        vorlageWahl,
        annahme.stichwort ?? undefined,
        stichwortVorschlaege,
        vorlagen,
      ),
    );
  });

  function dialogSchliessen() {
    setDialogOffen(false);
    setAnnahme(null);
    vorlageFuerAnnahme.current = null;
    setMitgliederOffen(false);
    setVorlageWahl(OHNE_VORLAGE);
    setStichwortText('');
    einsatzartVonHand.current = false;
  }

  const anlegen = useMutation({
    mutationFn: ({
      werte,
      vorlageId,
      vorschlagId,
    }: {
      werte: AnlegeWerte;
      vorlageId: number | null;
      vorschlagId: number | null;
      /** „Anlegen und Helfer alarmieren“ (LLH-2580): im Einsatz den Dialog öffnen. */
      helferAlarm?: boolean;
    }) =>
      legeEinsatzAn({
        bezeichnung: werte.bezeichnung,
        stichwort: werte.stichwort,
        einsatzart: werte.einsatzart,
        // `begonnen_at` ist ein UTC-Wirestring und wird auch so gelesen (`anzeige/format.ts` parst
        // mit `dayjs.utc`); `alsBackendZeit` rechnet den Zeitpunkt nach UTC um.
        begonnen_at: werte.begonnen_at ? alsBackendZeit(werte.begonnen_at) : undefined,
        ...einsatzortFelder(werte.einsatzort),
        // Ohne Vorlage fehlt das Feld: das Anlegen schreibt dann keine Modulwerte.
        ...(vorlageId != null ? { vorlage_id: vorlageId } : {}),
        // Ohne Wahl fehlt das Feld: nur die anlegende Person wird Mitglied (LLH-1820).
        ...(werte.mitglieder?.length
          ? {
              mitglieder: werte.mitglieder.map(({ benutzer_id, rolle }) => ({
                benutzer_id,
                rolle,
              })),
            }
          : {}),
        // Nimmt den Vorschlag in derselben Transaktion an (LLH-1192).
        ...(vorschlagId != null ? { einsatzvorschlag_id: vorschlagId } : {}),
      }),
    onSuccess: (neuerEinsatz, { vorschlagId, helferAlarm }) => {
      qc.invalidateQueries({ queryKey: globalKeys.einsaetze() });
      if (vorschlagId != null)
        void qc.invalidateQueries({ queryKey: globalKeys.einsatzvorschlaege() });
      navigate(einsatzPfad(neuerEinsatz.id, { helferAlarm }));
    },
    // Der Vorschlag ist inzwischen entschieden oder abgelaufen: das Band holt den Stand.
    onError: (e, { vorschlagId }) => {
      if (vorschlagId != null && e instanceof ApiError && e.status === 409)
        void qc.invalidateQueries({ queryKey: globalKeys.einsatzvorschlaege() });
    },
    // Kein `onError`-Toast (LFH-966): der Grund steht im Dialog, bis zum nächsten Absenden.
  });

  // Die Suche steht in der Adresse (LLH-1826): sie überlebt Weg und Zurück.
  const [suche, setSuche] = useAdressSuche();
  // Zuflussschleuse der Kacheln (LLH-1204), Erklärung unten bei `useZuflussSchleuse`.
  const zufluss = useZuflussSteuerung<EinsatzAnzeige>();
  const { nachBenutzeraktion } = zufluss;

  // Der jüngste Einsatz zuerst: gesucht wird meist der, der gerade läuft. Der Wirestring
  // (`YYYY-MM-DD HH:mm:ss`) ist direkt sortierbar.
  const aktive = einsaetze
    .filter((e: EinsatzAnzeige) => e.status === 'aktiv')
    .sort((a, b) => (a.begonnen_at === b.begonnen_at ? 0 : a.begonnen_at < b.begonnen_at ? 1 : -1));
  const abgeschlossene = einsaetze.filter((e: EinsatzAnzeige) => e.status === 'abgeschlossen');

  const suchbegriff = suche.trim().toLowerCase();
  const passt = (e: EinsatzAnzeige) =>
    !suchbegriff ||
    [e.bezeichnung, e.einsatzort, e.stichwort].some((f) =>
      (f ?? '').toLowerCase().includes(suchbegriff),
    );
  const sichtbareAktive = aktive.filter(passt);

  /**
   * ZUFLUSS (LLH-1204, `frontend/AGENTS.md`, „Layout und Live“): legt jemand anderes einen Einsatz
   * an, lädt das Org-Ereignis `einsatzliste` die Liste neu, und der jüngste rückt vorn ein. Ohne
   * Schleuse stünde der Zeiger danach auf der Nachbarkachel, ein Klick öffnete einen anderen
   * Einsatz. Deshalb dieselbe Schleuse wie die `Datensicht` (`components/useZuflussSchleuse.ts`):
   * Zeiger (ohne Touch) oder Fokus im Bereich halten Menge, Folge und Sektion der Kacheln, der
   * Inhalt fließt, Entfallenes fällt weg. Neues nennt der Sammelbanner; verlassen Zeiger und Fokus
   * den Bereich, sortiert es sich ein.
   *
   * Der Bereich umfasst Suchfeld, beide Raster und die Sektion „Abgeschlossen“: ein Zuwachs oben
   * schöbe sonst die abgeschlossenen Kacheln unter dem Zeiger weg, und der Weg zum Banner taute
   * nicht auf. Die Gruppe (`status`) friert mit ein: ein Einsatz, der woanders abgeschlossen wird,
   * wechselt nicht unter dem Zeiger die Sektion.
   */
  const bereichRef = useRef<HTMLDivElement>(null);
  const frisch = [...sichtbareAktive, ...abgeschlossene];
  const zuflussBereich = useZuflussSchleuse(zufluss, {
    zeilen: frisch,
    schluessel: einsatzSchluessel,
    aktiv: true,
    gruppeVon: einsatzGruppe,
    mitGerippe: false,
    wurzel: bereichRef,
  });
  const gehalten = zufluss.stand.art === 'gefroren' ? zufluss.stand : null;
  const gezeigt = gehalten
    ? flachZufluss(gehalten.folge, frisch, einsatzSchluessel).zeilen
    : frisch;
  const gruppe = (e: EinsatzAnzeige) => gehalten?.gruppeVon.get(e.id) ?? e.status;
  const gezeigteAktive = gezeigt.filter((e) => gruppe(e) === 'aktiv');
  const gezeigteAbgeschlossene = gezeigt.filter((e) => gruppe(e) === 'abgeschlossen');
  const gehalteneMenge = new Set(gehalten?.folge ?? []);
  const wartend = gehalten ? frisch.filter((e) => !gehalteneMenge.has(e.id)).length : 0;
  const bannerText = einsaetzeBannerText(wartend);
  // Höhe des Sammelbanners (Knopf `controlHeight` + Innenabstand + Rand, wie im `HaengenderBaum`);
  // um sie hält der klebende Anker Abstand zum unteren Fensterrand.
  const bannerHoehe = token.controlHeight + 2 * token.paddingXS + 2;

  /**
   * Das Suchfeld steht über dem Raster; sein Erscheinen schiebt die Kacheln um eine Zeile. Unter
   * gehaltener Schleuse gilt deshalb der Stand beim Einfrieren: steht ein Suchbegriff, stand das
   * Feld schon, sonst zählt die gehaltene Menge (ohne Suchbegriff ungefiltert). So erscheint das
   * Feld nicht, wenn der achte Einsatz unter dem Zeiger eintrifft, und es verschwindet nicht, während
   * jemand darin tippt.
   */
  const gehalteneAktive = gehalten
    ? [...gehalten.gruppeVon.values()].filter((g) => g === 'aktiv').length
    : 0;
  // Auch im Zwischenschritt `neu` (eine Benutzeraktion ordnet gerade neu) bleibt ein Feld mit
  // Suchbegriff stehen; sonst räumte der Effekt unten den Begriff mitten im Tippen.
  const sucheZeigen =
    zufluss.stand.art === 'offen'
      ? aktive.length >= SUCHE_AB
      : suche !== '' || (gehalten ? gehalteneAktive : aktive.length) >= SUCHE_AB;

  // Fällt die Zahl aktiver Einsätze unter SUCHE_AB, während ein Suchbegriff steht (etwa nach einem
  // Refetch bei Fensterfokus), verschwindet das Suchfeld samt `allowClear`. `suche` wird dann
  // zurückgesetzt, sonst wirkte der Filter weiter — leeres Raster, kein Hinweis, kein Ausweg.
  // Erst mit geladener Liste: ein Begriff aus der Adresse (LLH-1826) steht schon beim ersten Bild,
  // ohne Liste ist das Feld noch verborgen und der Begriff fiele weg.
  useEffect(() => {
    if (!isPending && !sucheZeigen && suche !== '') {
      setSuche('');
    }
  }, [isPending, sucheZeigen, suche, setSuche]);

  // Filtert die Suche alle aktiven Einsätze weg, ist `leer` weiterhin false (es gibt Einsätze);
  // ohne diesen Zweig stünde eine stumme Fläche da.
  const keineTreffer = sucheZeigen && suchbegriff !== '' && sichtbareAktive.length === 0;

  /**
   * „anzeigen“ ordnet neu, und der Knopf verschwindet mit dem Banner. Der Fokus geht danach auf
   * die vorderste Kachel, also den neuen Einsatz, statt auf `body` zu fallen (WCAG 2.4.3; Muster
   * `ErfassungsAnhaenge`). Er bleibt damit im Bereich, und die Schleuse hält mit der neuen Folge.
   */
  const fokusAufErste = useRef(false);
  const zeigeWartende = () => {
    fokusAufErste.current = true;
    nachBenutzeraktion();
  };
  useLayoutEffect(() => {
    if (!fokusAufErste.current || bannerText !== null) return;
    fokusAufErste.current = false;
    bereichRef.current
      ?.querySelector<HTMLElement>('[data-lfh="einsatzkachel"] a')
      ?.focus({ preventScroll: true });
  });

  /**
   * Die Einsatzkachel: Fläche + Haarlinie statt antd-Card. Kopf: Status-Punkt und der Titel-Link
   * als Tastaturziel. Leib: Status als Wort (zweiter Kanal zum Punkt, WCAG 1.4.1), Einsatzart,
   * Rolle, Ort und eine Mono-Zeile aus Einsatznummer, Beginn und Stichwort. Die Nummer steht nur,
   * wenn es eine gibt (`kachelKennung`) — die Datenbank-`id` ist keine.
   */
  const renderKarte = (e: EinsatzAnzeige, klein = false) => {
    const kennung = kachelKennung(e);
    const aktiv = e.status === 'aktiv';
    return (
      <div
        key={e.id}
        data-lfh="einsatzkachel"
        className={
          klein ? 'lfh-einsatzkachel lfh-einsatzkachel--abgeschlossen' : 'lfh-einsatzkachel'
        }
        style={klein ? undefined : { minHeight: KACHEL_MIN_HOEHE }}
        onClick={() => navigate(einsatzPfad(e.id))}
      >
        <div className="lfh-einsatzkachel__kopf">
          <span
            aria-hidden="true"
            data-lfh="status-punkt"
            style={{
              width: 8,
              height: 8,
              flex: '0 0 8px',
              background: aktiv ? rollen.normal : rollen.schwach,
            }}
          />
          <Link
            to={einsatzPfad(e.id)}
            onClick={(event) => event.stopPropagation()}
            className="lfh-einsatzkachel__link"
            style={{ ...kartenTitelStil(token), minWidth: 0, flex: '1 1 auto' }}
          >
            <span style={kartenTitelTextStil}>{e.bezeichnung}</span>
          </Link>
        </div>
        <div className="lfh-einsatzkachel__leib">
          <Stapel richtung="zeile" umbruch abstand="xs">
            <Status darstellung={einsatzStatus[e.status]} />
            {/* Eine Übung trägt die Übungsmarke statt des neutralen Tags (LLH-1725, Spec
                `uebungsmarke`); die übrigen Arten bleiben grau. */}
            {isUebung(e) ? (
              <UebungsMarke einsatz={e} />
            ) : (
              <Marke>{EINSATZART_LABELS[e.einsatzart]}</Marke>
            )}
            {/* Mit Kontext: allein gelesen hielte man „Einsatzleitung“ für eine Eigenschaft des
                Einsatzes, nicht für die eigene Rolle (LFH-946). */}
            {e.meine_rolle && (
              <Marke>
                Eigene Rolle: {e.meine_rolle_name ?? EINSATZ_ROLLE_LABELS[e.meine_rolle]}
              </Marke>
            )}
          </Stapel>
          {/* Ort und Beginn beantworten „welcher ist meiner?". Das Icon trägt eine
              `aria-hidden`-Hülle, sonst brächte sie ein englisches `role="img"`-Label mit. */}
          {e.einsatzort && (
            <span data-testid="einsatz-ort" style={{ color: rollen.text2 }}>
              <span aria-hidden="true">
                <IconOrtsmarke />{' '}
              </span>
              {e.einsatzort}
            </span>
          )}
          {/* Der Einsatzleiter der Führungsstelle (LLH-1168), nur über `einsatz/einsatzleiter.ts`,
              nie die eigene App-Rolle darüber. „EL“ nach FwDV 100, ausgeschrieben im `abbr`;
              ohne Unterstreichung, die trägt hier nur ein Link. */}
          <span data-lfh="einsatzleiter" style={{ color: rollen.text2, overflowWrap: 'anywhere' }}>
            <abbr title="Einsatzleiter" style={{ textDecoration: 'none' }}>
              EL
            </abbr>{' '}
            {einsatzleiterKurz(einsatzleiterAusAngabe(e.einsatzleiter))}
          </span>
          <span
            style={{
              ...schriftStil('textKlein'),
              display: 'flex',
              flexWrap: 'wrap',
              columnGap: token.marginXS,
            }}
          >
            {/* Nummer und Zeit in Mono, „seit“ und das Stichwort in der Textschrift. */}
            {kennung && (
              <span data-lfh="einsatznummer" style={monoStil('monoKlein')}>
                {kennung}
              </span>
            )}
            <span>
              seit <span style={monoStil('monoKlein')}>{zeitKurz(e.begonnen_at)}</span>
            </span>
            {e.stichwort && <span>{e.stichwort}</span>}
          </span>
        </div>
      </div>
    );
  };

  const leer = aktive.length === 0 && abgeschlossene.length === 0;

  // Ohne Netz angehalten stünde sonst ein endloses Skelett (LLH-2376).
  if (isNichtGeladen(einsaetzeQuery)) {
    return (
      <EinsatzSeite titel="Einsätze">
        <SeitenFehler
          text="Die Einsatzliste konnte nicht geladen werden."
          onWiederholen={() => void refetch()}
        />
      </EinsatzSeite>
    );
  }

  return (
    <EinsatzSeite
      titel="Einsätze"
      meta={isPending ? undefined : einsaetzeMeta(aktive.length, abgeschlossene.length)}
      dataUpdatedAt={einsaetzeAktualisiertAt}
      // Selbst gebaut: Der gemeinsame Kopfhinweis spricht nur für Abfragen eines Einsatzes.
      hinweis={
        einsaetzeQuery.isError ? (
          <SeitenStandVeraltet
            deckt={[globalKeys.einsaetze()]}
            onWiederholen={() => void refetch()}
          />
        ) : undefined
      }
    >
      {willkommenEntschieden && (
        <>
          {/* Willkommen vor Neuigkeiten (LLH-1824): für Erstnutzer das Wichtigere. */}
          <WillkommenKarte />
          <NeuigkeitenHinweis />

          {/* Leer und anlegeberechtigt schließen sich nicht aus. Keine Primäraktion am Leerknoten:
          der Weg heraus ist die Anlegen-Kachel direkt darunter; ein zweiter gleich
          beschrifteter Knopf machte jede Abfrage darauf mehrdeutig. */}
          {!isPending && leer && (
            <div style={{ marginBottom: token.marginLG }}>
              <SeitenLeer titel="Keine Einsätze" hinweis={HINWEIS_KEINE_EINSAETZE} />
            </div>
          )}

          {/* Über den Kacheln, außerhalb der Zuflussschleuse: ein neuer Alarm soll sofort stehen
              (LLH-1192, Ruben 24.12.2026). Ohne Anlegerecht gibt es keine Vorschläge. */}
          {!isPending && darfAnlegen && (
            <EinsatzvorschlagBand aktive={aktive} onAnnehmen={annehmen} onAnsehen={setzeAnsicht} />
          )}
          {/* Personalverfügbarkeit aus Divera, nur als Zahl (LLH-2739). */}
          {!isPending && darfAnlegen && <VerfuegbarkeitPaneel />}

          <div ref={bereichRef} data-lfh="einsaetze-bereich" {...zuflussBereich}>
            {!isPending && sucheZeigen && (
              <div style={{ marginBottom: token.margin, maxWidth: flaeche.kachelMin * 2 }}>
                <Input.Search
                  aria-label="Einsätze durchsuchen"
                  placeholder="Bezeichnung, Ort oder Stichwort"
                  allowClear
                  value={suche}
                  onChange={(ev) => {
                    setSuche(ev.target.value);
                    // Die eigene Suche ordnet sofort neu, sie ist kein Zufluss.
                    nachBenutzeraktion();
                  }}
                />
              </div>
            )}

            {/* Dritter Zustand neben „lädt" und „gar keine Einsätze". Keine Primäraktion: der Weg
            heraus ist das `allowClear` am Suchfeld darüber. */}
            {!isPending && keineTreffer && (
              <div style={{ marginBottom: token.marginLG }}>
                <SeitenLeer titel={`Keine Treffer für „${suche.trim()}"`} />
              </div>
            )}

            {/* Ein Rasterknoten für Skelette wie Karten — dieselben Spalten, derselbe Abstand,
            dieselbe Kachelhöhe. Der Wechsel tauscht nur die Kinder. */}
            <div
              data-testid="einsaetze-raster"
              style={rasterStil(flaeche.kachelMin, token.margin)}
              aria-busy={isPending || undefined}
              aria-label={isPending ? 'Einsätze werden geladen' : undefined}
            >
              {isPending ? (
                <>
                  <KachelSkelett />
                  <KachelSkelett />
                  <KachelSkelett />
                </>
              ) : (
                <>
                  {darfAnlegen && (
                    <Button
                      icon={<IconPlus />}
                      onClick={() => setDialogOffen(true)}
                      style={{ height: '100%', width: '100%', minHeight: KACHEL_MIN_HOEHE }}
                    >
                      Neuer Einsatz
                    </Button>
                  )}
                  {gezeigteAktive.map((e: EinsatzAnzeige) => renderKarte(e))}
                </>
              )}
            </div>

            {gezeigteAbgeschlossene.length > 0 && (
              <div style={{ marginTop: token.marginLG }}>
                <SektionHeader titel="Abgeschlossen" />
                <div style={rasterStil(flaeche.kachelMinKlein, token.margin)}>
                  {gezeigteAbgeschlossene.map((e: EinsatzAnzeige) => renderKarte(e, true))}
                </div>
              </div>
            )}

            {/* Überlagerung mit Nullhöhe am Ende des Bereichs (Muster `ErfassungsAnhaenge`,
            `InfotelefonPage`): der Banner nimmt keinen Platz im Fluss und verschiebt keine Kachel.
            Unten statt oben: oben deckte er die Titel der ersten Reihe, also genau das, worauf der
            Zeiger zielt. Passt der Bereich ins Fenster, steht der Banner unter den Kacheln und
            deckt nichts; reicht er darüber hinaus, klebt er am unteren Fensterrand. Er schließt ohne
            Lücke an: ein Spalt läge außerhalb des Bereichs, und der Weg zum Banner taute auf. */}
            <div style={{ position: 'sticky', bottom: bannerHoehe, height: 0, zIndex: 5 }}>
              {bannerText !== null && (
                <Sammelbanner
                  aktion={{ label: 'anzeigen', onKlick: zeigeWartende }}
                  style={{
                    position: 'absolute',
                    insetInline: 0,
                    height: bannerHoehe,
                    boxSizing: 'border-box',
                  }}
                >
                  {bannerText}
                </Sammelbanner>
              )}
            </div>
          </div>

          {!isPending && demoHinweis && (
            <div data-lfh="demo-hinweis" style={{ marginTop: token.marginLG }}>
              {demoHinweis}
            </div>
          )}
        </>
      )}

      {/* Sechs Felder (frontend/AGENTS.md, Feldbudget): zuerst die Einsatz-Vorlage, weil sie das
          Menü des ganzen Einsatzes bestimmt und das Stichwort sie einstellt (LLH-1816). Einsatzart
          und Alarmzeit gleich beim Anlegen, damit die Nachpflege in den Kopfdaten im Regelfall
          entfällt; der optionale Einsatzort ist die wichtigste Erstangabe (LFH-1175). Ein
          siebtes gehört in die Kopfdaten. */}
      <ErfassungsModal<AnlegeWerte>
        offen={dialogOffen}
        titel="Neuen Einsatz anlegen"
        form={form}
        erfassenText="Anlegen"
        laeuft={anlegen.isPending}
        initialValues={{ einsatzart: START_EINSATZART, begonnen_at: serverJetzt() }}
        onErfassen={async (w, aktion) => {
          await anlegen.mutateAsync({
            werte: w,
            vorlageId: vorlageWahl.vorlageId,
            vorschlagId: annahme?.id ?? null,
            helferAlarm: aktion === NEBENAKTION_HELFER_ALARM,
          });
        }}
        // Aus einer Alarmmeldung gleich weiter zu „Helfer alarmieren“ (LLH-2580): der Einsatz
        // öffnet den Dialog, alarmiert wird dort per Klick (ADR-0176).
        nebenaktionen={annahme && bietetHelferAlarm(annahme) ? HELFER_ALARM_NEBENAKTION : undefined}
        onPruefungGescheitert={(felder) => {
          // Ein Fehler im eingeklappten Teil bliebe sonst unsichtbar (LFH-974).
          if (felder.some((f) => f.startsWith('mitglieder'))) setMitgliederOffen(true);
        }}
        // Eine Alarmzeit in der Zukunft ist ungewöhnlich, nicht verboten: vorab geplant wird im
        // Planungsmodul (LLH-2468).
        ungewoehnlich={{ felder: { begonnen_at: ereignisZukunft }, verb: 'anlegen' }}
        onFertig={dialogSchliessen}
        onAbbrechen={() => {
          // Der nächste Dialog öffnet ohne den Grund des vorigen Versuchs.
          anlegen.reset();
          dialogSchliessen();
        }}
      >
        {annahme && (
          // Die Vorbelegung kommt nach dem Einhängen, nicht über `initialValues`: Die Hülle setzt
          // beim Schließen auf die Startwerte zurück, und der Speicher von rc-field-form gewönne
          // beim nächsten Öffnen gegen neue (vgl. `ErfassungsModal`). Mit festen Startwerten
          // trägt „Neuer Einsatz“ nach einem Vorschlag nichts von ihm.
          <BeimEinhaengen
            key={annahme.id}
            beim={() => form.setFieldsValue(vorbelegungAus(annahme))}
          />
        )}
        {annahme && (
          <div data-lfh="anlage-aus-vorschlag" style={{ marginBlockEnd: token.margin }}>
            <Alert
              type="info"
              showIcon
              title={`Aus Einsatzvorschlag · ${quelleText(annahme)}`}
              description={
                annahme.einsatznummer ? `Einsatznummer ${annahme.einsatznummer}` : undefined
              }
            />
          </div>
        )}
        {vorlagen.length > 0 && (
          <Feld
            label="Vorlage"
            htmlFor={vorlageFeldId}
            extra={<span data-lfh="anlage-vorlage-module">{moduleText(vorlageAusgeblendet)}</span>}
          >
            <Select<number>
              id={vorlageFeldId}
              aria-label="Vorlage"
              value={auswahlWert(vorlageWahl.vorlageId)}
              options={vorlagenOptionen(vorlagen, 'Alle Module')}
              onChange={(wert) => setzeVorlage({ vorlageId: vorlageAusWert(wert), vonHand: true })}
            />
          </Feld>
        )}
        <Feld label="Bezeichnung" name="bezeichnung" rules={[pflicht('Bezeichnung')]}>
          {/* Ausdrückliches Fokusziel: sonst fokussiert die Erfassungs-Hülle die Vorlage darüber
              (LLH-1816, Design-Doc D3). */}
          <Input data-erfassung-fokus="" />
        </Feld>
        <Feld label="Stichwort" name="stichwort">
          <AutoComplete
            options={stichwortOptionen}
            allowClear
            placeholder="z. B. H1, MANV …"
            // Form.Item ruft dieses `onChange` neben seinem eigenen (Tippen, Wahl, Leeren).
            onChange={(text?: string) => {
              setStichwortText(text ?? '');
              setzeVorlage(wahlNachStichwort(vorlageWahl, text, stichwortVorschlaege, vorlagen));
            }}
          />
        </Feld>
        <Feld label="Einsatzart" name="einsatzart" rules={[pflicht('Einsatzart')]}>
          <Select
            options={EINSATZART_OPTIONEN}
            onChange={() => {
              einsatzartVonHand.current = true;
            }}
          />
        </Feld>
        <Feld label="Alarmzeit" name="begonnen_at" rules={[pflicht('Alarmzeit')]}>
          {/* Den Abstand nennt die Hülle unter dem Feld (`ungewoehnlich`, LLH-2468). */}
          <ZeitpunktEingabe art="ereignis" ohneZukunftHinweis style={{ width: '100%' }} />
        </Feld>
        <Feld label="Einsatzort" name="einsatzort">
          <Ortsfeld
            suchen={sucheOrtInOrg}
            suchSchluessel={globalKeys.orgOrtSuche}
            karte={{ etikett: 'Einsatzort', hoehe: AUSSCHNITT_ANLEGEN_PX }}
          />
        </Feld>
        {/* Gedämpfte Zeile unter den Feldern: das Schichtmodell, das der Einsatz bekommt (LLH-1122,
            LLH-1313). Die Vorlage steht seit LLH-1816 als oberstes Feld. */}
        {schichtmodellText && (
          <div
            data-lfh="anlage-vorgaben"
            style={{ marginBlockEnd: token.margin, color: rollen.gedaempft }}
          >
            <span data-lfh="anlage-schichtmodell">{`Schichtmodell: ${schichtmodellText}`}</span>
          </div>
        )}
        {/* Eingeklappt, zählt nicht zum Feldbudget; der Kopf nennt die Wahl (LLH-1820). */}
        <MitgliederKlappteil offen={mitgliederOffen} onOffenChange={setMitgliederOffen} />
        <SpeicherFehler
          fehler={anlegen.error}
          titel="Einsatz nicht angelegt"
          fallback="Einsatz konnte nicht angelegt werden"
        />
      </ErfassungsModal>

      {darfAnlegen && (
        <EinsatzvorschlagAnsicht
          id={ansichtId}
          einsaetze={einsaetze}
          onClose={() => setzeAnsicht(null)}
          onAnnehmen={annehmen}
        />
      )}
    </EinsatzSeite>
  );
}
