import { Breadcrumb, Button, Form, Input, Space, Spin, Typography, theme } from 'antd';
import { useZumEtbEintrag } from '../etb/useZumEtbEintrag';
import dayjs, { type Dayjs } from 'dayjs';
import { useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ladeEinsatz } from '../api/einsaetze';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { parseRouteId, lageberichtePfad, lageberichtDetailPfad } from '../routing/deeplinks';
import { einsatzKeys } from '../api/queryKeys';
import {
  aktualisiereLagebericht,
  gibLageberichtFrei,
  ladeLagebericht,
  ladeSprachmodellVerfuegbar,
  pruefeAussen,
  schreibeLageberichtFort,
  vorformuliereAbschnitt,
} from '../api/lageberichte';
import { aussenSatz, namenGrund } from '../lageberichte/aussenText';
import type { LageberichtAbschnitt, LageberichtAnzeige } from '../api/types';
import { vorlage } from '../lageberichte/vorlagen';
import LageberichtText from '../lageberichte/LageberichtText';
import DokumentEntwurf, { type AbschnittAktion } from '../entwurf/DokumentEntwurf';
import { useEntwurfVerlustschutz } from '../entwurf/useEntwurfVerlustschutz';
import { useDokumentFreigabe } from '../entwurf/useDokumentFreigabe';
import FormularEingehaengt from '../components/FormularEingehaengt';
import { istNichtGefunden, SeitenFehler, SeitenNichtGefunden } from '../components/SeitenZustand';
import AbschnittUebernahme from '../lageberichte/AbschnittUebernahme';
import LeereAbschnitteFuellen from '../lageberichte/LeereAbschnitteFuellen';
import UebernahmeStand from '../lageberichte/UebernahmeStand';
import {
  UEBERNOMMEN_FIELD,
  VORFORMULIERT_FIELD,
  standFeld,
  verwerfeStandGeleerter,
  vorformuliertFeld,
  type Staende,
} from '../lageberichte/standFeld';
import VorformuliertMarke from '../lageberichte/VorformuliertMarke';
import { UEBERNAHMEN, uebernahmeFuer } from '../lageberichte/uebernahmen';
import { einstiegsAbschnitt } from '../entwurf/Einstiegsfokus';
import FreigabeDialog from '../entwurf/FreigabeDialog';
import { ereignisZukunft } from '../components/ungewoehnlich';
import EntwurfNavigationSchutz from '../entwurf/EntwurfNavigationSchutz';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { LAGEBERICHT_STATUS, StatusBadge } from '../kommunikation';
import SendenAktion from '../ausgang/SendenAktion';
import Versandliste from '../ausgang/Versandliste';
import { abschnittVorschau, externeVerteilerNamen } from '../ausgang/empfaengerVorschlag';
import EinsatzSeite from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import DokumentAnlagen from '../entwurf/DokumentAnlagen';
import {
  VerteilerAnzeige,
  VerteilerField,
  useVerteilerSources,
  useVerteilerSync,
} from '../entwurf/VerteilerField';
import {
  VERTEILER_FIELD,
  verteilerDruckzeile,
  verteilerNames,
  verteilerNamesFromForm,
  type VerteilerFormValues,
} from '../entwurf/verteilerKern';
import { Feld, Paneel, Stapel, monoStil, Knopfreihe, schriftStil } from '../components/instrument';
import './lageberichtPrint.css';
import { flaeche } from '../theme/tokens';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { pflicht } from '../components/pflichtRegel';

/**
 * Formularwerte des Entwurfs: Titel, Zeitstand (Zeitpunkt, die Anzeigezone nur im Feld, UTC erst
 * beim Senden — `anzeige/zeitEingabe.ts`), je Abschnitt der Markdown-Text unter seinem Schlüssel,
 * der Verteiler (LLH-1172) und je Abschnitt mit Quelle der Stand der Übernahme (LLH-1357). Kein
 * Abschnitt heißt `titel`, `verteiler` oder `uebernommen_at` (`entwurf/verteilerField.guard.test.ts`,
 * `lageberichte/standFeld.test.ts`).
 */
type FormWerte = {
  titel: string;
  zeitstand?: Dayjs;
  [VERTEILER_FIELD]?: VerteilerFormValues;
  [UEBERNOMMEN_FIELD]?: Staende;
  [VORFORMULIERT_FIELD]?: Staende;
} & Record<string, string | Dayjs | VerteilerFormValues | Staende | undefined>;

export default function LageberichtDetailPage() {
  const { lbId } = useParams();
  // Remount je Bericht: der Verlustschutz-Merker gehört zu einem Datensatz. Ohne den Key trüge ein
  // Routenwechsel auf dieselbe Komponente (Fortschreiben → neuer Entwurf) den Riegel des alten
  // Berichts mit und hielte den neuen Serverstand fern.
  return <LageberichtDetail key={lbId} />;
}

function LageberichtDetail() {
  const { id, lbId } = useParams();
  const einsatzId = Number(id);
  const berichtId = Number(lbId);
  const idGueltig = parseRouteId(lbId) != null;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const handy = useHandyRahmen();
  const [form] = Form.useForm<FormWerte>();
  const { token } = theme.useToken();
  /**
   * Nur die Felder beobachten, die den Druckkopf speisen (LFH-731) — nicht alle Werte: sonst
   * rendert die ganze Seite je Anschlag in einem Abschnitt neu. Die Leer-Marke der Abschnitte
   * beobachtet `DokumentEntwurf` selbst (LLH-1074, Messung `e2e/lagebericht-tippen.spec.ts`).
   */
  const titelWert = Form.useWatch('titel', form) as unknown;
  const zeitstandWert = Form.useWatch('zeitstand', form) as unknown;
  const formVerteiler = Form.useWatch(VERTEILER_FIELD, form) as VerteilerFormValues | undefined;

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const berichtQuery = useQuery({
    queryKey: einsatzKeys.lagebericht(einsatzId, berichtId),
    queryFn: () => ladeLagebericht(einsatzId, berichtId),
    enabled: idGueltig,
  });
  // Als Primitiv für die Übernahme im Abschnittskopf (Zuordnung je Vorlage, LFH-870), vor den
  // frühen Rückgaben (Hook-Reihenfolge).
  const vorlageKey = berichtQuery.data?.vorlage;
  // Ab hier gilt ein Stand der Übernahme als „aus der Vorfassung“ (LLH-1357,
  // `lageberichte/standFeld.ts:isAusVorfassung`): das Anlegen der Fortschreibung. Primitiv
  // für die `aktion` (Render-Zähler-Gate).
  const standGrenze =
    berichtQuery.data?.vorgaenger_id != null ? berichtQuery.data.erstellt_at : undefined;
  // Nebenwege des Kopfes (LFH-1079), als Hooks vor den frühen Rückgaben. Der Sprung nur am
  // freigegebenen Bericht: ein Entwurf hat noch keinen ETB-Eintrag.
  const etbSprung = useZumEtbEintrag(
    einsatzId,
    berichtQuery.data?.status === 'entwurf' ? null : berichtQuery.data?.etb_eintrag_id,
  );
  const druckWege = useDruckNebenwege();
  // Optionen des Verteilers (LLH-1172), nur im Entwurf mit Schreibrecht geladen.
  const verteilerQuellen = useVerteilerSources(
    einsatzId,
    berichtQuery.data?.status === 'entwurf' && einsatzQuery.data != null
      ? darfImEinsatzSchreiben(einsatzQuery.data, 'lageberichte')
      : false,
  );
  const verteilerSync = useVerteilerSync(verteilerQuellen);
  // Ob die Org ein Sprachmodell angebunden hat (LLH-2308, ADR-0178): nur im Entwurf eines
  // Lagevortrags zur Information mit Schreibrecht gefragt; ohne Antwort kein Knopf.
  const sprachmodell =
    useQuery({
      queryKey: einsatzKeys.sprachmodell(einsatzId),
      queryFn: () => ladeSprachmodellVerfuegbar(einsatzId),
      enabled:
        vorlageKey === 'lagebericht' &&
        berichtQuery.data?.status === 'entwurf' &&
        einsatzQuery.data != null &&
        darfImEinsatzSchreiben(einsatzQuery.data, 'lageberichte'),
    }).data?.available === true;
  // Die Zusammenfassung eines Lagevortrags zur Information geht mit der Freigabe nach außen
  // (LLH-2334): Zahl der Empfänger am Abschnitt, gelesen mit der Seite.
  const zeigtAussen =
    vorlageKey === 'lagebericht' &&
    berichtQuery.data?.status === 'entwurf' &&
    einsatzQuery.data != null &&
    darfImEinsatzSchreiben(einsatzQuery.data, 'lageberichte');
  const aussen = useQuery({
    queryKey: einsatzKeys.lageberichtAussen(einsatzId, ''),
    queryFn: () => pruefeAussen(einsatzId, ''),
    enabled: zeigtAussen,
  }).data;
  const aussenHinweis = aussen ? aussenSatz(aussen) : undefined;
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: einsatzKeys.lagebericht(einsatzId, berichtId) });
    qc.invalidateQueries({ queryKey: einsatzKeys.lageberichte(einsatzId) });
  };

  // Persistiert die Formularwerte als Entwurf (ohne Erfolgs-Toast); geteilt von „Entwurf speichern"
  // und dem Freigabe-Flow.
  const speichern = (werte: FormWerte) => {
    const v = vorlage(berichtQuery.data!.vorlage)!;
    const staende = werte[UEBERNOMMEN_FIELD];
    const vorformuliert = werte[VORFORMULIERT_FIELD];
    const abschnitte: LageberichtAbschnitt[] = v.abschnitte.map((a) => {
      const text = werte[a.schluessel];
      const stand = staende?.[a.schluessel];
      const modell = vorformuliert?.[a.schluessel];
      return {
        schluessel: a.schluessel,
        text: typeof text === 'string' ? text : '',
        // Der Stand der Übernahme reist im Abschnitt (LLH-1357); fehlt er, war es Text von Hand.
        ...(stand ? { uebernommen_at: stand } : {}),
        // Ebenso der Stand der Vorformulierung (LLH-2308).
        ...(modell ? { vorformuliert_at: modell } : {}),
      };
    });
    // Der Verteiler nur bei einer Änderung und innerhalb der Grenzen (`useVerteilerSync`, LLH-1172).
    const { verteiler, settle } = verteilerSync.forPatch(
      werte[VERTEILER_FIELD],
      berichtQuery.data!.verteiler,
    );
    // Reihenfolge und Abbruch beim Verlassen hält der Hook (`useEntwurfVerlustschutz`,
    // „SPEICHERFOLGE“, LLH-1619): er ruft `speichern` erst, wenn der vorige Auftrag zurück ist.
    return aktualisiereLagebericht(einsatzId, berichtId, {
      titel: werte.titel,
      ...(verteiler ? { verteiler } : {}),
      // Leer gelassen → Feld nicht mitschicken; das Backend behält den Bestandswert.
      ...(werte.zeitstand ? { zeitstand: alsBackendZeit(werte.zeitstand) } : {}),
      abschnitte,
    }).then(
      (antwort) => {
        settle(true);
        return antwort;
      },
      (fehler: unknown) => {
        // Die Basis des Verteilers rückt nur bei Erfolg endgültig vor (`useVerteilerSync`).
        settle(false);
        throw fehler;
      },
    );
  };

  /**
   * Riegel gegen den Fremd-Refetch, Autosave (30 s + Blur) und Reload-Warner — derselbe Hook wie in
   * `BefehlDetailPage`, Begründungen in `entwurf/useEntwurfVerlustschutz.ts`. Nicht
   * `isFieldsTouched()`: das fällt nach dem Speichern nie zurück.
   */
  const schutz = useEntwurfVerlustschutz<LageberichtAnzeige, FormWerte>({
    daten: berichtQuery.data,
    geladenAm: berichtQuery.dataUpdatedAt,
    istEntwurf: berichtQuery.data?.status === 'entwurf',
    form,
    werteAus: (b) => {
      const werte: FormWerte = {
        titel: b.titel,
        zeitstand: alsZeitpunkt(b.zeitstand),
        [VERTEILER_FIELD]: verteilerSync.fromServer(
          b.verteiler,
          form.getFieldValue(VERTEILER_FIELD),
        ),
      };
      // Jeder Schlüssel ausdrücklich, auch ohne Stand: `setFieldsValue` mischt verschachtelte
      // Werte, ein fehlender Schlüssel ließe einen alten Stand im Formular stehen.
      const staende: Staende = {};
      const vorformuliert: Staende = {};
      for (const a of b.abschnitte) {
        werte[a.schluessel] = a.text;
        staende[a.schluessel] = a.uebernommen_at ?? undefined;
        vorformuliert[a.schluessel] = a.vorformuliert_at ?? undefined;
      }
      werte[UEBERNOMMEN_FIELD] = staende;
      werte[VORFORMULIERT_FIELD] = vorformuliert;
      return werte;
    },
    speichern,
    onGespeichert: invalidate,
  });

  // Stabil (`useCallback` im Hook): die Übernahmen in Abschnitte melden ihre Änderung darüber.
  const { markiereGeaendert } = schutz;
  /**
   * Die Aktion im Kopf eines Abschnitts (LFH-870): Abschnitte des Lagevortrags aus vorhandenen
   * Lagedaten (Medienlage seit LFH-554, Eigene Lage, LFH-869). Der Baustein prüft die Freigabe
   * seiner Quelle selbst; er steht nur im Schreibzweig, denn nur dort gibt es den Editor. Darunter
   * der Stand der Übernahme (LLH-1357): nur an Abschnitten mit Quelle, als Feld eingehängt, damit
   * er mitgespeichert wird.
   * `useCallback`, nicht inline: eine neue Funktionsidentität je Render höbe die `memo`-Sperre
   * jedes Abschnitts auf — ohne Fehlerbild, nur langsam (Render-Zähler in
   * `entwurf/DokumentEntwurf.test.tsx`).
   */
  const uebernahme = useCallback<AbschnittAktion>(
    (a) => {
      const quelle = vorlageKey ? uebernahmeFuer(vorlageKey, a.schluessel) : undefined;
      // Die Zusammenfassung geht mit der Freigabe nach außen (LLH-2334).
      const hinweis =
        a.schluessel === 'zusammenfassung' && aussenHinweis ? (
          <Typography.Text type="secondary" style={{ display: 'block' }}>
            {aussenHinweis}
          </Typography.Text>
        ) : null;
      if (!quelle) return hinweis;
      return (
        <>
          {hinweis}
          <AbschnittUebernahme
            quelle={quelle}
            einsatzId={einsatzId}
            form={form}
            feld={a.schluessel}
            onGeaendert={markiereGeaendert}
            vorformulieren={
              sprachmodell
                ? (facts) =>
                    vorformuliereAbschnitt(einsatzId, berichtId, a.schluessel, facts).then(
                      (r) => r.text,
                    )
                : undefined
            }
          />
          <Feld name={standFeld(a.schluessel)} noStyle>
            <UebernahmeStand grenze={standGrenze} />
          </Feld>
          <Feld name={vorformuliertFeld(a.schluessel)} noStyle>
            <VorformuliertMarke />
          </Feld>
        </>
      );
    },
    [
      einsatzId,
      berichtId,
      form,
      markiereGeaendert,
      vorlageKey,
      standGrenze,
      sprachmodell,
      aussenHinweis,
    ],
  );

  /** Speichern → Freigeben → Dialog, gemeinsam mit dem Zwilling (`entwurf/useDokumentFreigabe.ts`). */
  const freigabe = useDokumentFreigabe<FormWerte>({
    form,
    schutz,
    gibFrei: () => gibLageberichtFrei(einsatzId, berichtId),
    erfolgText: 'Bericht freigegeben',
    onFreigegeben: invalidate,
  });
  // Beim Öffnen der Rückfrage: Empfänger frisch und Namen aus dem Einsatz im Text (LLH-2334).
  const aussenText = String(freigabe.werte?.zusammenfassung ?? '');
  const aussenPruefung = useQuery({
    queryKey: einsatzKeys.lageberichtAussen(einsatzId, aussenText),
    queryFn: () => pruefeAussen(einsatzId, aussenText),
    enabled: zeigtAussen && freigabe.dialog.offen,
  });
  const aussenDialog = aussenPruefung.data ?? aussen;
  const ungewoehnlich =
    [
      zeitstandGrund(freigabe.werte?.zeitstand),
      aussenPruefung.data && namenGrund(aussenPruefung.data.names),
      // Ohne Prüfung keine stille Freigabe: der Grund verlangt „Trotzdem freigeben“.
      zeigtAussen && aussenPruefung.isError && NAMEN_UNGEPRUEFT,
    ]
      .filter(Boolean)
      .join(' ') || null;

  /**
   * Kein `onError`: der Grund steht über dem Inhalt, im Block des Speicherfehlers (LFH-1077,
   * `frontend/AGENTS.md`, „Rückwege und Fehler“), bis zum nächsten Versuch.
   */
  const fortschreibenMutation = useMutation({
    mutationFn: () => schreibeLageberichtFort(einsatzId, berichtId),
    onSuccess: (neu: LageberichtAnzeige) => {
      qc.invalidateQueries({ queryKey: einsatzKeys.lageberichte(einsatzId) });
      navigate(lageberichtDetailPfad(einsatzId, neu.id));
    },
  });

  // Gibt es nicht (mehr): ungültige Kennung in der Adresse oder 404 (LLH-1827,
  // `SeitenNichtGefunden`), ohne stille Weiterleitung.
  const nichtGefunden = (
    <SeitenNichtGefunden
      titel="Diesen Lagebericht gibt es nicht (mehr)"
      rueckweg={{ label: 'Zu den Lageberichten', pfad: lageberichtePfad(einsatzId) }}
    />
  );
  if (!idGueltig) return nichtGefunden;
  if (einsatzQuery.isLoading || berichtQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', paddingTop: flaeche.zustandOben }}>
        <Spin size="large" />
      </div>
    );
  }
  if (istNichtGefunden(berichtQuery.error)) return nichtGefunden;
  // Ein anderer Abruffehler, auch des Einsatzes (den fängt meist schon der Rahmen), bietet den
  // neuen Versuch an.
  if (!berichtQuery.data || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text={
          !einsatzQuery.data
            ? 'Einsatz nicht gefunden oder kein Zugriff'
            : 'Lagebericht konnte nicht geladen werden'
        }
        ursache={!einsatzQuery.data ? einsatzQuery.error : berichtQuery.error}
        onWiederholen={() => {
          if (einsatzQuery.isError) void einsatzQuery.refetch();
          void berichtQuery.refetch();
        }}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const bericht = berichtQuery.data;
  const v = vorlage(bericht.vorlage);
  // Quellen der Vorlage für die Sammelfüllung (LLH-1081); ohne Quellen kein Knopf.
  const quellen = UEBERNAHMEN[bericht.vorlage];
  const istEntwurf = bericht.status === 'entwurf';
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'lageberichte');
  /**
   * Druckkopf im Entwurf aus dem Formular (LFH-731): Titel- und Zeitstand-Feld sind im Druck
   * ausgeblendet, das Papier trägt beide nur noch im Kopf. Der gespeicherte Stand verlöre dort eine
   * ungespeicherte Änderung. Kein Speichern vor dem Druck: Strg+P läuft am `DruckKnopf` vorbei,
   * und ein Druck soll keinen PATCH auslösen. Vor dem Einhängen des Formulars (Felder leer) gilt
   * der Serverstand.
   */
  const schreibtEntwurf = istEntwurf && darfSchreiben;
  const druckTitel = schreibtEntwurf && typeof titelWert === 'string' ? titelWert : bericht.titel;
  const druckZeitstand =
    schreibtEntwurf && dayjs.isDayjs(zeitstandWert)
      ? alsBackendZeit(zeitstandWert)
      : bericht.zeitstand;
  // Ebenso der Verteiler (LLH-1172): im Entwurf aus dem Formular, sonst der gespeicherte Stand.
  const druckVerteiler =
    schreibtEntwurf && formVerteiler !== undefined
      ? verteilerNamesFromForm(formVerteiler, verteilerQuellen, bericht.verteiler)
      : verteilerNames(bericht.verteiler);

  // Derselbe Träger wie in der Liste: Fachlabel und Phasenfarbe aus der geteilten Achse. `istEntwurf`
  // steuert die Knöpfe, nicht das Etikett.
  const status = (
    <StatusBadge
      phase={LAGEBERICHT_STATUS[bericht.status].phase}
      label={LAGEBERICHT_STATUS[bericht.status].label}
    />
  );

  return (
    <div className="lagebericht-print-root" data-lfh="druckwurzel">
      {/* Rückfrage vor dem Verlassen mit ungespeicherter Fassung — Zwilling in `BefehlDetailPage`
          (LLH-1351). Eine Quelle für „speichert": `speichertGerade` deckt Autosave und Knopf ab.
          Der Grund eines Fehlschlags gehört in den Dialog, hinter seiner Maske ist die Seite
          unbedienbar. */}
      <EntwurfNavigationSchutz
        ungespeichert={schutz.ungespeichert && schreibtEntwurf}
        speichert={schutz.speichertGerade}
        speicherFehler={schutz.speicherFehler}
        speichern={async () => {
          try {
            await form.validateFields();
          } catch {
            return; // Feldfehler bleiben am Formular; der Wechsel bleibt angehalten.
          }
          schutz.autosaveJetzt();
        }}
      />
      <FreigabeDialog
        titel="Lagebericht freigeben?"
        warnung="Endgültig: geht ins ETB, Korrektur nur per Fortschreibung."
        hinweis={zeigtAussen && aussenDialog ? aussenSatz(aussenDialog) : undefined}
        {...freigabe.dialog}
        // Bis die Namensprüfung da ist, geht die Freigabe nicht: sonst fiele die Warnung weg.
        prueftNoch={aussenPruefung.isFetching}
        // Ein Zeitstand in der Zukunft fragt hier nach, nicht beim Speichern: der Entwurf speichert
        // beim Verlassen des Felds, endgültig wird er erst mit der Freigabe (LLH-2468). Ebenso
        // Namen aus dem Einsatz in der Zusammenfassung (LLH-2334).
        ungewoehnlich={ungewoehnlich}
      />
      {/* Seitenkopf (`EinsatzSeite`) — Zwilling in `BefehlDetailPage`. Die Aktionsleiste bricht
          im Kopf selbst um, „Freigeben" bleibt auf 390 px erreichbar. Im Druck blendet
          `lageberichtPrint.css` den Kopf aus. */}
      {/* Der gemeinsame Druckkopf: nur auf Papier, am Schirm trägt der Seitenkopf dieselben
          Angaben. In der Druckwurzel, weil `druck/druck.css` alles außerhalb ausblendet. */}
      <Druckkopf
        dokumentart="Lagebericht"
        titel={druckTitel}
        einsatz={einsatz}
        sichtbarkeit="druck"
        zeilen={[
          {
            etikett: 'Stand',
            wert: `${LAGEBERICHT_STATUS[bericht.status].label} · Version ${bericht.version}`,
          },
          { etikett: 'Zeitstand', wert: <ZeitAnzeige wert={druckZeitstand} /> },
          ...verteilerDruckzeile(druckVerteiler),
        ]}
      />
      <EinsatzSeite
        // Editor: reine Schreibfläche, ausdrücklich in Lesebreite.
        breite="schmal"
        // Am Handy im neuen Rahmen steht der Status beim Namen wie auf den anderen Akten; neben zwei
        // Tasten fiele er aus der Zeile.
        titel={
          handy ? (
            <Stapel als="span" richtung="zeile" abstand="sm" ausrichten="mitte">
              <span>{bericht.titel}</span>
              {status}
            </Stapel>
          ) : (
            bericht.titel
          )
        }
        meta={
          handy ? (
            `${v?.label ?? bericht.vorlage} · v${bericht.version}`
          ) : (
            <Space size={token.marginSM} wrap>
              {status}
              <span>{v?.label ?? bericht.vorlage}</span>
              <span>v{bericht.version}</span>
            </Space>
          )
        }
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link to="/einsaetze">Einsätze</Link> },
              { title: einsatz.bezeichnung },
              {
                title: (
                  <ListenRueckweg to={lageberichtePfad(einsatzId)}>Lageberichte</ListenRueckweg>
                ),
              },
              { title: bericht.titel },
            ]}
          />
        }
        // Sprung und Drucken öffnen, senden nichts ab — Nebenwege im Kopf, unter `md` hinter
        // „Weitere" (LFH-1079, `frontend/AGENTS.md`, Aktionen). Beide nur mit Lesezugriff.
        weitere={{
          name: 'Weitere Aktionen zum Lagebericht',
          eintraege: [...(etbSprung ? [etbSprung] : []), ...druckWege],
        }}
        aktionen={(haupt) => (
          <div className="lagebericht-no-print">
            <Knopfreihe>
              {!istEntwurf && darfSchreiben && (
                <Button
                  onClick={() => fortschreibenMutation.mutate()}
                  loading={fortschreibenMutation.isPending}
                >
                  Fortschreiben
                </Button>
              )}
              {/* Nur die freigegebene Fassung geht hinaus (LLH-2093). */}
              {!istEntwurf && darfSchreiben && (
                <SendenAktion
                  einsatzId={einsatzId}
                  quelle={{ kind: 'lagebericht', id: berichtId }}
                  vorschlagNamen={externeVerteilerNamen(bericht.verteiler)}
                  vorschauText={abschnittVorschau(bericht.abschnitte)}
                />
              )}
              {istEntwurf && darfSchreiben && (
                <>
                  {/* Der sichtbare Beleg des stillen Autosave — ohne ihn wäre „gespeichert" von
                      „nicht gespeichert" nicht zu unterscheiden. */}
                  <Typography.Text type="secondary">
                    {schutz.ungespeichert
                      ? 'ungespeicherte Änderungen'
                      : schutz.zuletztGespeichert &&
                        `zuletzt gespeichert ${schutz.zuletztGespeichert}`}
                  </Typography.Text>
                  {/* `loading` nur am expliziten Pfad, nicht an `speichertGerade`: antds
                      Ladezustand hängt ein `<span role="img" aria-label="loading">` in den
                      Knopf und benennt ihn zu „loading Entwurf speichern" um — bei
                      `speichertGerade` bei jedem stillen Autosave. Der Riegel gegen den
                      Doppel-PATCH liegt im Hook, nicht an diesem `loading`. */}
                  <Button onClick={() => form.submit()} loading={freigabe.isSavePending}>
                    Entwurf speichern
                  </Button>
                </>
              )}
              {haupt}
            </Knopfreihe>
          </div>
        )}
        haupt={
          istEntwurf &&
          darfSchreiben && (
            <Button
              type="primary"
              onClick={freigabe.confirmFreigabe}
              loading={freigabe.isFreigabePending}
            >
              Freigeben
            </Button>
          )
        }
      >
        {/* Der Grund eines gescheiterten Speicherns oder Fortschreibens — Zwilling in
            `BefehlDetailPage`. `lagebericht-no-print`, weil ein „Nicht gespeichert"-Banner im
            ausgedruckten Bericht eine Aussage mit Außenwirkung wäre. Speichern gibt es nur im
            Entwurf, Fortschreiben nur nach der Freigabe: es steht höchstens einer da. */}
        {(schutz.speicherFehler ?? fortschreibenMutation.error) != null && (
          <div className="lagebericht-no-print" style={{ marginBottom: token.marginSM }}>
            <SpeicherFehler fehler={schutz.speicherFehler} />
            <SpeicherFehler
              fehler={fortschreibenMutation.error}
              titel="Nicht fortgeschrieben"
              fallback="Fortschreiben fehlgeschlagen"
            />
          </div>
        )}

        {/* Im Entwurf trägt das Picker-Feld den Zeitstand — eine zweite Anzeige zeigte zwei
            Uhrzeiten für denselben Wert. Der Lesezweig rendert über `ZeitAnzeige` in der
            taktischen DTG und der Anzeigezone (der Wirestring ist UTC ohne Zonenkennung). */}
        {!schreibtEntwurf && (
          <Typography.Paragraph type="secondary" style={schriftStil('textKlein')}>
            Zeitstand:{' '}
            <span style={monoStil('monoKlein')}>
              <ZeitAnzeige wert={bericht.zeitstand} />
            </span>
          </Typography.Paragraph>
        )}

        {/* Im Entwurf trägt `DokumentEntwurf` das Paneel „Entwurf“ mit Gliederung, Umschalter
            und allen Abschnitten (LLH-1074, `entwurf/AGENTS.md`, „Gegliederte Dokumente“). */}
        {schreibtEntwurf ? (
          <Form
            form={form}
            layout="vertical"
            onValuesChange={(geaendert: Record<string, unknown>) => {
              // Ein ganz geleerter Abschnitt verliert seinen Stand der Übernahme (LLH-1357).
              verwerfeStandGeleerter(form, geaendert);
              markiereGeaendert();
            }}
            // Zweiter Auslöser neben der Frist: ein verlassenes Feld. `onBlur` steigt aus den
            // Feldern auf.
            onBlur={schutz.autosaveJetzt}
            onFinish={(werte) => freigabe.speichern(werte as FormWerte)}
          >
            {/* Erst wenn das `<Form>` hängt, übernimmt der Verlustschutz den Serverstand
                (LFH-627, `entwurf/useEntwurfVerlustschutz.ts` (4)). */}
            <FormularEingehaengt onWechsel={schutz.formularEingehaengt} />
            {v && (
              <DokumentEntwurf
                form={form}
                abschnitte={v.abschnitte}
                aktion={uebernahme}
                // Alle leeren Abschnitte mit Quelle in einem Schritt (LLH-1081), ohne Rückfrage:
                // es wird nichts ersetzt.
                gliederungKopf={
                  quellen ? (
                    <LeereAbschnitteFuellen
                      quellen={quellen}
                      einsatzId={einsatzId}
                      form={form}
                      onGeaendert={markiereGeaendert}
                    />
                  ) : undefined
                }
                // Der erste LEERE Abschnitt des Serverstands; `Einstiegsfokus` friert ihn beim
                // Einhängen ein, der Remount über `key={lbId}` ist der Reset.
                einstieg={einstiegsAbschnitt(
                  v.abschnitte.map((a) => a.schluessel),
                  (schluessel) => bericht.abschnitte.find((x) => x.schluessel === schluessel)?.text,
                )}
                kopf={
                  // Titel, Zeitstand und Verteiler trägt auf Papier der Druckkopf, aus diesen
                  // Feldern gespeist (LFH-731, LLH-1172); der Kopfblock weicht im Druck
                  // (`entwurf/dokumentEntwurf.css`).
                  <>
                    <Feld label="Titel" name="titel" rules={[pflicht('Titel')]}>
                      <Input />
                    </Feld>
                    {/* Feld in der Anzeigezone, Wire in UTC — frontend/AGENTS.md, „Zeiteingabe
                        in der Anzeigezone“. Nicht löschbar: `zeitstand` ist serverseitig nicht
                        nullbar, ein leeres Feld würde beim Speichern weggelassen und zeigte
                        dauerhaft etwas anderes als die DB. */}
                    <Feld label="Zeitstand" name="zeitstand">
                      <ZeitpunktEingabe
                        art="ereignis"
                        allowClear={false}
                        style={{ width: '100%' }}
                      />
                    </Feld>
                    <VerteilerField
                      sources={verteilerQuellen}
                      ohneDruckKlasse="lagebericht-no-print"
                    />
                  </>
                }
              />
            )}
          </Form>
        ) : (
          <Paneel
            titel="Berichtstext"
            meta={`${v?.abschnitte.length ?? 0} Abschnitte`}
            koerperPolster
          >
            {/* Am Schirm; auf Papier trägt ihn der Druckkopf (LLH-1172). */}
            <VerteilerAnzeige
              einsatzId={einsatzId}
              verteiler={bericht.verteiler}
              className="lagebericht-no-print"
            />
            <div className="lagebericht-druck">
              {/* Unter dem Paneel (h2): Abschnittstitel h3, `#` im Text h4. */}
              <LageberichtText bericht={bericht} unterEbene={2} />
            </div>
          </Paneel>
        )}
        {/* Versand (LLH-2093): nur mit mindestens einem Versand, nie im Druck. */}
        {!istEntwurf && (
          <div className="lagebericht-no-print">
            <Versandliste
              einsatzId={einsatzId}
              quelle={{ kind: 'lagebericht', id: berichtId }}
              darfSchreiben={darfSchreiben}
            />
          </div>
        )}
        {/* Bild-Anlagen (LFH-1028): am Schirm ein Paneel, auf Papier je ein Blatt hinter dem Text. */}
        <DokumentAnlagen
          dokument="lageberichte"
          einsatzId={einsatzId}
          dokumentId={berichtId}
          einsatzbezeichnung={einsatz.bezeichnung}
          einsatzart={einsatz.einsatzart}
          schreibt={schreibtEntwurf}
          ohneDruckKlasse="lagebericht-no-print"
        />
      </EinsatzSeite>
    </div>
  );
}

/** Der Grund eines Zeitstands in der Zukunft für die Freigabe-Rückfrage (LLH-2468). */
function zeitstandGrund(zeitstand: Dayjs | undefined): string | null {
  const grund = ereignisZukunft(zeitstand);
  return grund && `Zeitstand ${grund}`;
}

/** Die Namensprüfung vor der Freigabe ist gescheitert (LLH-2334). */
const NAMEN_UNGEPRUEFT = 'Namen in der Zusammenfassung nicht geprüft: Prüfung fehlgeschlagen.';
