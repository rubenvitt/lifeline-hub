import { Kette } from '../components/instrument/kette';
import { Button, Flex, Form, Input, Typography } from 'antd';
import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  revokeMassnahme,
  revokeVerletzung,
  type AnlassEingabe,
  type MassnahmeEingabe,
  type TransportEingabe,
  type VerbleibEingabe,
  type VerletzungEingabe,
} from '../api/einsatzPerson';
import { useAuthOptional } from '../auth/AuthContext';
import {
  useVorgemerktePersonEintraege,
  type VorgemerkterPersonEintrag,
} from '../offline/useVorgemerkteSchreibaktionen';
import type { Fachrichtung, PersonDetail } from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { vorText } from '../anzeige/dauer';
import { ErfassungsFormular } from '../components/Erfassung';
import { leerKnopfStil, wertAngabeStil } from '../components/InlineAngabe';
import { IconStift } from '../icons';
import {
  Datenfeld,
  Datenraster,
  Feld,
  Schnellerfassungszeile,
  Stapel,
  Textstufe,
  monoStil,
  useRollen,
} from '../components/instrument';
import { useViewport } from '../components/useViewport';
import { useOhneVerbindung } from '../offline/verbindung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { zeichenGrenze, zeichenRegel } from '../components/zeichenGrenze';
import { VERLAUFSNOTIZ_MAX } from '../api/eingabegrenzen';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { personSichtung, sichtung as SK_DARSTELLUNG } from '../theme/statusFarben';
import { sichtungsKante, sichtungsflaechen } from '../theme/tokens';
import {
  ANLASS_WORT,
  MASSNAHME_WORT,
  SK_WORT,
  VERLETZUNG_ART_WORT,
  VERLETZUNG_SCHWERE_WORT,
  gueltig,
  transportText,
} from './personMeta';
import { nummeriere, regionName } from './koerperschema/koerperschemaKern';
import Koerperschema, { KoerperschemaMini } from './koerperschema/Koerperschema';
import PatKennzeichen, {
  KontaminationAngabe,
  PatNummerAngabe,
  kontaminationGesetzt,
  patGesetzt,
} from './PatKennzeichen';
import { ANGABE_FELD_ATTR, OhneAngabeKnopf, OhneAngabeZeile, useAngabeOrte } from './ohneAngabe';
import { AnlassPaneel, MassnahmePaneel, TransportPaneel } from './PatientenkopfPaneele';
import { PzcZeile, usePersonPzc } from './PzcAnzeige';
import { istAngetroffen } from './personenBilanz';
import { UhsVerweis, ZustandSchreiben } from './personenSpalten';
import { SichtungFelder, useSaveSichtung, type SichtungWerte } from './SichtungDialog';
import { useSavePersonEintrag, vormerkungText } from './personEintragSpeichern';
import { useVerbleibFelder } from './VerbleibErfassung';
import { UebergabePaneel } from './UebergabeQuittieren';
import VerbleibText from './VerbleibText';
import VersorgtVon, { hatVersorgtVon } from './VersorgtVon';
import {
  verbleibAusRettungsmittel,
  verbleibStartwerte,
  type VerbleibFormWerte,
} from './verbleibErfassungKern';
import RettungsmittelZeile, { hatRettungsmittel } from './RettungsmittelZeile';
import { pflicht } from '../components/pflichtRegel';
import { kanteneinzug, randkante, stattKante } from '../theme/randkante';

export interface PatientenkopfProps {
  einsatzId: number;
  person: PersonDetail;
  /** `lesen`: nur Anzeige (Schnellansicht im Grundriss, Sprungpalette, LLH-1137). */
  modus?: 'bedienen' | 'lesen';
  /** Schreibrecht im Einsatz; an einer stornierten Person ohnehin aus. */
  darfSchreiben?: boolean;
  /**
   * Die Einträge an der Person erfassen (Sichtung, Anlass, Verbleib, Transport, Maßnahme,
   * Verletzung, Notiz), auch ohne Schreibrecht: am Spiegel werden sie zum Antrag (LLH-1492,
   * `darfBeantragen`). Ändern und Aufheben bleiben bei `darfSchreiben`. Vorgabe `darfSchreiben`.
   */
  darfErfassen?: boolean;
  /** Darf hier gesichtet werden? An der Betreuungsstelle nicht (LFH-1041). */
  darfSichten?: boolean;
  /**
   * Transport, Maßnahme und Verletzung (Change `y18v58dt-pat-kern`): am Gerät nur die UHS
   * (`geraetDarf('person-behandlung')`), an der Betreuungsstelle nicht.
   */
  darfBehandeln?: boolean;
  /** Handlungen am Aufenthalt (In UHS aufnehmen, Verlegen, Austragen) — die Seite besitzt sie. */
  aufenthaltAktionen?: ReactNode;
  /** Nach jedem erfolgreichen Schreiben (die Seite invalidiert Person, Liste und ETB). */
  onGeschrieben?: () => void;
  /**
   * Fehlt dem PZC das Alter (LLH-2550), öffnet „+ Alter“ die Angabe in den Personendaten. Ohne
   * ihn steht nur „Alter fehlt“ (Schnellansicht, ohne Schreibrecht an den Personendaten).
   */
  onAlterAngeben?: () => void;
  /**
   * Meldet, ob „Verletzung markieren“ offen ist. Die Seite lässt den Seitenkopf dann nicht kleben:
   * die Wahl der Art klebt neben der Figur unter dem Rahmen und muss samt allen Arten ins Bild
   * passen (Spec `koerperschema`, „Markieren mit höchstens zwei Tipps“), bei 1024 × 768 im
   * Handschuh reicht die Höhe unter Kopfleiste und Seitenkopf dafür nicht.
   */
  onMarkierenOffen?: (offen: boolean) => void;
}

/**
 * Der Patientenkopf (LLH-1094, Spec `personen-detail`, „Patientenkopf beantwortet die
 * Patientenfragen“): Sichtung mit DTG und „vor n min“, Zustand / Verdacht, Aufenthalt bzw.
 * Verbleib, Transport, Maßnahmen, Verletzungen und letzte Notiz, dazu in der Kopfzeile PAT-Nummer
 * und „kontaminiert“ (voller PAT-Kern, Change `y18v58dt-pat-kern` D14) — alles aus dem einen
 * Detail-GET (`aufenthalt` liefert der Server mit, LLH-1129). Ab `lg` zwei Spalten, Maßnahmen und
 * Verletzungen gekürzt auf drei mit „+ n weitere“, damit der Kopf bei 1280 × 800 ohne Bildlauf
 * steht. Sichten, Verbleib und Notiz gehen hier ohne Dialog: jede Handlung klappt ihr
 * eigenes Paneel auf, eine Ablehnung bleibt in ihm stehen. Solange Sichtung oder Verbleib
 * speichert, sperrt der Kopf den Wechsel (beide Auslöser `disabled`): hinge das Paneel mitten im
 * Speichern aus, hätte eine Ablehnung keinen Ort, und ein später Erfolg schlösse das neue Paneel.
 * Deshalb liegen beide Mutationen hier, und jedes Paneel schließt nur sich selbst.
 * Herleitung: `openspec/changes/archive/2026-10-18-y18v58dt-patientenkopf-bezuege/design.md`.
 */
export default function Patientenkopf({
  einsatzId,
  person,
  modus = 'bedienen',
  darfSchreiben = false,
  darfErfassen = darfSchreiben,
  darfSichten = true,
  darfBehandeln = true,
  aufenthaltAktionen,
  onGeschrieben,
  onAlterAngeben,
  onMarkierenOffen,
}: PatientenkopfProps) {
  const { token } = useRollen();
  const jetzt = useMinutenTakt();
  const bedienbar = modus === 'bedienen' && darfSchreiben && !person.storniert_at;
  // Erfassen ohne Ändern: am Spiegel (LLH-1492) die beantragbaren Einträge, sonst wie `bedienbar`.
  const erfassbar = modus === 'bedienen' && (darfSchreiben || darfErfassen) && !person.storniert_at;
  const angetroffen = istAngetroffen(person);
  const [offen, setOffen] = useState<Paneel | null>(null);
  const toggle = (paneel: Paneel) => setOffen((o) => (o === paneel ? null : paneel));
  const close = (paneel: Paneel) => () => setOffen((o) => (o === paneel ? null : o));
  const markierenOffen = offen === 'verletzung';
  useEffect(() => {
    if (!markierenOffen) return undefined;
    onMarkierenOffen?.(true);
    return () => onMarkierenOffen?.(false);
  }, [markierenOffen, onMarkierenOffen]);

  // Je Schreibweg EINE Mutation, hier im Kopf (Wechselsperre). Ohne Netz merkt der Schreibweg vor
  // (LLH-1138, design.md D8): deshalb `networkMode: 'always'`, sonst hielte TanStack die Mutation
  // an (`frontend/src/offline/AGENTS.md`, „Schreiben ohne Netz“). Vorgemerkt gibt es keinen neuen
  // Serverstand; die Quittung steht unten im Kopf.
  const saveSichtung = useSaveSichtung();
  const save = useSavePersonEintrag();
  const nachSpeichern = (ergebnis: { zustand: 'gesendet' | 'vorgemerkt' | 'beantragt' }) => {
    if (ergebnis.zustand === 'gesendet') onGeschrieben?.();
  };
  const sichtungMutation = useMutation({
    networkMode: 'always',
    mutationFn: (v: SichtungWerte) => saveSichtung(einsatzId, person, v),
    onSuccess: nachSpeichern,
  });
  const verbleibMutation = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: VerbleibEingabe) => save(einsatzId, person, 'verbleib', eingabe),
    onSuccess: nachSpeichern,
  });
  const anlassMutation = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: AnlassEingabe) => save(einsatzId, person, 'anlass', eingabe),
    onSuccess: nachSpeichern,
  });
  const transportMutation = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: TransportEingabe) => save(einsatzId, person, 'transport', eingabe),
    onSuccess: nachSpeichern,
  });
  const massnahmeMutation = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: MassnahmeEingabe) => save(einsatzId, person, 'massnahme', eingabe),
    onSuccess: nachSpeichern,
  });
  // Aufheben bleibt online: die Route kennt weder `client_id` noch Erfassungszeit, ein Replay
  // endete in 409, und das Aufheben stünde zur Zeit der Übertragung im Verlauf.
  const massnahmeAufhebenMutation = useMutation({
    mutationFn: (massnahmeId: number) => revokeMassnahme(einsatzId, person.id, massnahmeId),
    onSuccess: () => onGeschrieben?.(),
  });
  const verletzungMutation = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: VerletzungEingabe) => save(einsatzId, person, 'verletzung', eingabe),
    onSuccess: nachSpeichern,
  });
  const verletzungAufhebenMutation = useMutation({
    mutationFn: (verletzungId: number) => revokeVerletzung(einsatzId, person.id, verletzungId),
    onSuccess: () => onGeschrieben?.(),
  });
  const isSpeichernd =
    sichtungMutation.isPending ||
    verbleibMutation.isPending ||
    anlassMutation.isPending ||
    transportMutation.isPending ||
    massnahmeMutation.isPending ||
    massnahmeAufhebenMutation.isPending ||
    verletzungMutation.isPending ||
    verletzungAufhebenMutation.isPending;
  const behandelbar = erfassbar && darfBehandeln && angetroffen;

  const letzteSichtung = person.sichtungen?.[0];
  const letzteNotiz = person.notizen?.[0];
  const letzterVerbleib = person.verbleib?.[0];
  const letzterTransport = person.transporte?.[0];
  const transport = transportText(person);
  // Der PZC (LLH-2550) und die Zielklinik (LLH-2552) gehören zum Transportstand; ein Stand nur
  // mit einem von beiden ist ein Transport.
  const pzc = usePersonPzc(person);
  const hatTransport = transport != null || pzc != null || person.transport_zielklinik != null;
  const massnahmen = gueltig(person.massnahmen ?? []);
  const verletzungen = nummeriere(person.verletzungen ?? []).filter(
    (n) => n.verletzung.aufgehoben_at == null,
  );
  // Die Liste im Kopf zeigt die jüngsten zuerst, wie die Maßnahmen (Durchführung absteigend);
  // die Nummer bleibt die feste der Figur.
  const juengsteVerletzungen = [...verletzungen].sort(
    (a, b) =>
      b.verletzung.zeitpunkt_at.localeCompare(a.verletzung.zeitpunkt_at) ||
      b.verletzung.id - a.verletzung.id,
  );
  const viewport = useViewport();
  const zweiSpalten = viewport.abBreite('lg');
  const mitFigur = viewport.abBreite('md') && verletzungen.length > 0;
  // Ohne Verbindung heißt: Browser offline ODER der Server antwortet nicht (WLAN ohne Server,
  // `frontend/src/offline/AGENTS.md`); `navigator.onLine` allein böte das Aufheben dort an.
  const ohneVerbindung = useOhneVerbindung();
  // Am Spiegel (erfassen ja, ändern nein) ist Aufheben kein Antrag (Spec `spiegel-antraege`,
  // „Maßnahme aufheben am Spiegel“).
  const aufhebenGesperrt = ohneVerbindung
    ? AUFHEBEN_OHNE_NETZ
    : !bedienbar
      ? AUFHEBEN_AM_SPIEGEL
      : undefined;
  // Vorgemerkt an dieser Person, getrennt vom Serverstand (`frontend/src/offline/AGENTS.md`, „Was
  // vorgemerkt ist, kennt der Server noch nicht“); die Notizen quittiert die Notizzeile.
  const auth = useAuthOptional();
  const benutzerId = auth?.benutzer?.id;
  // Am gekoppelten Gerät wird die versorgende Einheit nicht gesetzt (LLH-1567, design.md D4).
  const amGeraet = auth?.geraet != null;
  const vorgemerkt = useVorgemerktePersonEintraege(benutzerId, einsatzId).filter(
    (v) => v.aktion.person_id === person.id,
  );
  const vorgemerkteNotizen = vorgemerkt.filter((v) => v.aktion.art === 'notiz');
  // Leere Angaben in EINER Zeile „Ohne Angabe“ (LLH-2420, B4), in der Folge des Rasters; ein
  // offenes Feld bleibt an seinem Ort (`useAngabeOrte`). Die Paneele stehen ohnehin unter dem Kopf.
  const orte = useAngabeOrte();
  const anlassBedienbar = erfassbar && darfSichten && angetroffen;
  const versorgtBedienbar = bedienbar && angetroffen;
  const versorgtImRaster =
    (versorgtBedienbar && !amGeraet && orte.ort('versorgt', hatVersorgtVon(person)) === 'raster') ||
    (!(versorgtBedienbar && !amGeraet) && hatVersorgtVon(person));
  const kennzeichenSchreibbar = bedienbar && !ohneVerbindung;
  const ohneAngabe: { key: string; inhalt: ReactNode }[] = [];
  if (anlassBedienbar && !person.anlass) {
    ohneAngabe.push({
      key: 'anlass',
      inhalt: (
        <OhneAngabeKnopf
          etikett="Anlass"
          name="Anlass festlegen"
          offen={offen === 'anlass'}
          disabled={isSpeichernd}
          onClick={() => toggle('anlass')}
        />
      ),
    });
  }
  if (versorgtBedienbar && !amGeraet && !versorgtImRaster) {
    ohneAngabe.push({
      key: 'versorgt',
      inhalt: (
        <VersorgtVon
          einsatzId={einsatzId}
          person={person}
          bedienbar
          onGeschrieben={onGeschrieben}
          inZeileOhneAngabe
          onOeffnen={() => orte.oeffnet('versorgt', 'zeile')}
          onSchliessen={() => orte.schliesst('versorgt')}
        />
      ),
    });
  }
  if (behandelbar && !hatTransport) {
    ohneAngabe.push({
      key: 'transport',
      inhalt: (
        <OhneAngabeKnopf
          etikett="Transport"
          name="Transport festlegen"
          offen={offen === 'transport'}
          disabled={isSpeichernd}
          onClick={() => toggle('transport')}
        />
      ),
    });
  }
  if (behandelbar && massnahmen.length === 0) {
    ohneAngabe.push({
      key: 'massnahme',
      inhalt: (
        <OhneAngabeKnopf
          etikett="Maßnahme"
          name="Maßnahme erfassen"
          offen={offen === 'massnahme'}
          disabled={isSpeichernd}
          onClick={() => toggle('massnahme')}
        />
      ),
    });
  }
  if (behandelbar && verletzungen.length === 0) {
    ohneAngabe.push({
      key: 'verletzung',
      inhalt: (
        <OhneAngabeKnopf
          etikett="Verletzung"
          name="Verletzung markieren"
          offen={offen === 'verletzung'}
          disabled={isSpeichernd}
          onClick={() => toggle('verletzung')}
        />
      ),
    });
  }
  if (kennzeichenSchreibbar && orte.ort('pat', patGesetzt(person)) === 'zeile') {
    ohneAngabe.push({
      key: 'pat',
      inhalt: (
        <PatNummerAngabe
          einsatzId={einsatzId}
          person={person}
          onGeschrieben={onGeschrieben}
          inZeileOhneAngabe
          onOeffnen={() => orte.oeffnet('pat', 'zeile')}
          onSchliessen={() => orte.schliesst('pat')}
        />
      ),
    });
  }
  if (
    kennzeichenSchreibbar &&
    orte.ort('kontamination', kontaminationGesetzt(person)) === 'zeile'
  ) {
    ohneAngabe.push({
      key: 'kontamination',
      inhalt: (
        <KontaminationAngabe
          einsatzId={einsatzId}
          person={person}
          onGeschrieben={onGeschrieben}
          inZeileOhneAngabe
          onOeffnen={() => orte.oeffnet('kontamination', 'zeile')}
          onSchliessen={() => orte.schliesst('kontamination')}
        />
      ),
    });
  }
  // Ohne jede Bedienung (Schnellansicht, nur lesen) der Satz; was nur ein anderer Platz bedient
  // (Transport an der Betreuungsstelle), bleibt ungenannt.
  const ohneAngabeLesen = erfassbar
    ? []
    : [
        !person.anlass && 'Anlass',
        !hatTransport && 'Transport',
        massnahmen.length === 0 && 'Maßnahmen',
        verletzungen.length === 0 && 'Verletzungen',
      ].filter((t): t is string => typeof t === 'string');
  // Das Körperschema öffnet unter dem Kopf: ins Bild damit, sonst stünde es außer Sicht (LLH-1769).
  // `scrollIntoView` fehlt in jsdom.
  const verletzungPaneel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (offen === 'verletzung') verletzungPaneel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [offen]);

  return (
    <section
      data-lfh="patientenkopf"
      aria-label="Patientenkopf"
      style={{ display: 'flex', flexDirection: 'column', gap: token.marginSM }}
    >
      <PatKennzeichen
        einsatzId={einsatzId}
        person={person}
        bedienbar={bedienbar}
        onGeschrieben={onGeschrieben}
        orte={orte}
      />

      {/* Zwei Spalten ab lg (design.md D14): links die Lage des Patienten, rechts wo er ist und
          was an ihm getan und gefunden ist. Darunter gestapelt, die Lage zuerst (Spec, 390 × 844).
          Jede Spalte so hoch wie ihr Inhalt (LLH-2420): leere Angaben stehen in der Zeile „Ohne
          Angabe“, nicht als Kasten mit „keine“. */}
      <div
        data-lfh="patientenkopf-raster"
        style={{
          display: 'grid',
          gridTemplateColumns: zweiSpalten ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
          alignItems: 'start',
          gap: token.marginSM,
        }}
      >
        <Datenraster spalten={1} beschriftung="Patientenangaben">
          <Datenfeld label="Sichtung">
            <Stapel abstand="xxs">
              <SichtungsAnzeige
                person={person}
                bedienbar={erfassbar && darfSichten && angetroffen}
                offen={offen === 'sichtung'}
                gesperrt={isSpeichernd}
                onUmschalten={() => toggle('sichtung')}
              />
              {person.aktuelle_sichtung_at && (
                <Typography.Text type="secondary" data-lfh="sichtung-zeit">
                  gesichtet <ZeitAnzeige wert={person.aktuelle_sichtung_at} rolle="kurz" /> ·{' '}
                  {vorText(person.aktuelle_sichtung_at, jetzt)}
                  {letzteSichtung?.bestaetigt_name &&
                    ` · bestätigt: ${letzteSichtung.bestaetigt_name}`}
                </Typography.Text>
              )}
            </Stapel>
          </Datenfeld>

          {/* Anlass der Hilfeleistung (LLH-1566): wer sichten darf, legt ihn fest; am Gerät nur
              die UHS. Ein Gesundheitsdatum, nie im ETB. */}
          {person.anlass && (
            <Datenfeld label="Anlass">
              <StandAngabe
                etikett="Anlass"
                lfh="anlass"
                bedienbar={anlassBedienbar}
                offen={offen === 'anlass'}
                gesperrt={isSpeichernd}
                onClick={() => toggle('anlass')}
                wert={ANLASS_WORT[person.anlass]}
              />
            </Datenfeld>
          )}

          <Datenfeld label="Zustand / Verdacht">
            {/* Ohne Netz sperrt `ZustandSchreiben` selbst, mit Grund am Feld (LLH-1103, D8); ein
                getippter Entwurf bleibt stehen, statt gegen den Lesetext getauscht zu werden. */}
            {bedienbar && angetroffen ? (
              <ZustandSchreiben p={person} einsatzId={einsatzId} />
            ) : (
              <span data-lfh="zustand">{person.zustand || '—'}</span>
            )}
          </Datenfeld>

          {/* Versorgende Einheit und Herkunftsmeldung (LLH-1567, design.md D4/D6): eine Zeile mit
              Stand; leer und bedienbar steht „+ Versorgt von“ in der Zeile „Ohne Angabe“. */}
          {versorgtImRaster && (
            <Datenfeld label="Versorgt von">
              <div {...{ [ANGABE_FELD_ATTR]: 'versorgt' }}>
                <VersorgtVon
                  einsatzId={einsatzId}
                  person={person}
                  bedienbar={versorgtBedienbar}
                  onGeschrieben={onGeschrieben}
                  onOeffnen={() => orte.oeffnet('versorgt', 'raster')}
                  onSchliessen={() => orte.schliesst('versorgt')}
                />
              </div>
            </Datenfeld>
          )}

          {hatTransport && (
            <Datenfeld label="Transport">
              <Stapel abstand="xxs">
                {/* Vor der Transportzeile der PZC in Mono, gruppiert zum Vorlesen (LLH-2550). */}
                {pzc && <PzcZeile anzeige={pzc} />}
                <StandAngabe
                  etikett="Transport"
                  lfh="transport"
                  bedienbar={behandelbar}
                  offen={offen === 'transport'}
                  gesperrt={isSpeichernd}
                  onClick={() => toggle('transport')}
                  wert={
                    <>
                      {transport}
                      {person.transport_at && (
                        <Typography.Text type="secondary">
                          {transport ? ' · ' : ''}
                          <ZeitAnzeige wert={person.transport_at} rolle="kurz" />
                          {letzterTransport?.bestaetigt_name &&
                            ` · bestätigt: ${letzterTransport.bestaetigt_name}`}
                        </Typography.Text>
                      )}
                    </>
                  }
                />
                {/* Die Zuweisung der Leitstelle (LLH-2552), nur lesend: eingetragen wird sie in
                    der Anmeldung der Betroffenenliste, das Paneel trägt sie unverändert weiter. */}
                {person.transport_zielklinik && (
                  <span data-lfh="transport-zielklinik">
                    <Textstufe stufe="textKlein" ton="text2">
                      Zielklinik {person.transport_zielklinik}
                    </Textstufe>
                  </span>
                )}
                {pzc?.fehlt.includes('Alter') && onAlterAngeben && (
                  <div>
                    <OhneAngabeKnopf
                      etikett="Alter"
                      name="Alter eintragen"
                      onClick={onAlterAngeben}
                    />
                  </div>
                )}
              </Stapel>
            </Datenfeld>
          )}

          {/* Angefordertes Rettungsmittel (LLH-1573, design.md D3/D4): lesend nur mit Stand; leer
              und bedienbar bleibt es der Sprung „Rettungsmittel anfordern ›“. */}
          {((bedienbar && angetroffen && !amGeraet) || hatRettungsmittel(person)) && (
            <Datenfeld label="Rettungsmittel">
              <RettungsmittelZeile
                einsatzId={einsatzId}
                person={person}
                bedienbar={bedienbar && angetroffen}
              />
            </Datenfeld>
          )}
        </Datenraster>

        <Datenraster spalten={1} beschriftung="Behandlung">
          <Datenfeld label={person.aufenthalt || !letzterVerbleib ? 'Aufenthalt' : 'Verbleib'}>
            <Stapel abstand="xs">
              <span data-lfh="aufenthalt">
                {person.aufenthalt ? (
                  <>
                    <UhsVerweis
                      einsatzId={einsatzId}
                      uhsId={person.aufenthalt.uhs_id}
                      name={person.aufenthalt.uhs_bezeichnung}
                    />{' '}
                    · {person.aufenthalt.platz_bezeichnung ?? 'Wartebereich'}
                    {person.aufenthalt.seit && (
                      <>
                        {' '}
                        · seit <ZeitAnzeige wert={person.aufenthalt.seit} rolle="kurz" />
                      </>
                    )}
                  </>
                ) : letzterVerbleib ? (
                  <>
                    <VerbleibText verbleib={letzterVerbleib} /> ·{' '}
                    <ZeitAnzeige wert={letzterVerbleib.zeitpunkt_at} rolle="kurz" />
                  </>
                ) : (
                  <Typography.Text type="secondary">ohne Aufenthalt</Typography.Text>
                )}
              </span>
              {/* Die Handlungen am Aufenthalt als Textknöpfe in einer Reihe (LLH-2420, ein
                  Aktionsstil); nur die quittierte Übergabe ist der nächste Schritt (primär). */}
              {modus === 'bedienen' && (
                <Stapel richtung="zeile" umbruch abstand="sm">
                  {/* Ein Eigentransport endet mit der quittierten Übergabe (LLH-1332). */}
                  {bedienbar && angetroffen && person.versorgung === 'unterwegs' && (
                    <Button
                      type="primary"
                      aria-expanded={offen === 'uebergabe'}
                      disabled={isSpeichernd}
                      onClick={() => toggle('uebergabe')}
                    >
                      Übergabe quittieren
                    </Button>
                  )}
                  {aufenthaltAktionen}
                  {erfassbar && angetroffen && (
                    <Button
                      type="text"
                      aria-expanded={offen === 'verbleib'}
                      disabled={isSpeichernd}
                      onClick={() => toggle('verbleib')}
                    >
                      Verbleib erfassen
                    </Button>
                  )}
                </Stapel>
              )}
            </Stapel>
          </Datenfeld>

          {massnahmen.length > 0 && (
            <Datenfeld label="Maßnahmen">
              <div data-lfh="massnahmen">
                <GekuerzteListe
                  beschriftung="Maßnahmen"
                  eintraege={massnahmen.map((m) => ({
                    key: m.id,
                    inhalt: (
                      <>
                        {MASSNAHME_WORT[m.art]} · <ZeitAnzeige wert={m.zeitpunkt_at} rolle="kurz" />
                      </>
                    ),
                  }))}
                />
              </div>
              {behandelbar && (
                <PaneelKnopf
                  name="Maßnahme erfassen"
                  offen={offen === 'massnahme'}
                  gesperrt={isSpeichernd}
                  onClick={() => toggle('massnahme')}
                >
                  + Maßnahme
                </PaneelKnopf>
              )}
            </Datenfeld>
          )}
          {verletzungen.length > 0 && (
            <Datenfeld label="Verletzungen">
              <div
                data-lfh="verletzungen"
                style={{ display: 'flex', gap: token.marginSM, alignItems: 'flex-start' }}
              >
                {/* Ab md die kleine Figur (design.md D13); den Text trägt die Liste daneben. */}
                {mitFigur && (
                  <KoerperschemaMini
                    verletzungen={person.verletzungen ?? []}
                    geschlecht={person.geschlecht}
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <GekuerzteListe
                    beschriftung="Verletzungen"
                    eintraege={juengsteVerletzungen.map(({ nummer, verletzung: v }) => ({
                      key: v.id,
                      inhalt: (
                        <>
                          <span style={monoStil('mono')}>{nummer}</span>{' '}
                          {regionName(v.ansicht, v.region)} · {VERLETZUNG_ART_WORT[v.art]}
                          {v.schwere && ` · ${VERLETZUNG_SCHWERE_WORT[v.schwere]}`} ·{' '}
                          <ZeitAnzeige wert={v.zeitpunkt_at} rolle="kurz" />
                        </>
                      ),
                    }))}
                  />
                </div>
              </div>
              {behandelbar && (
                <PaneelKnopf
                  name="Verletzung markieren"
                  offen={offen === 'verletzung'}
                  gesperrt={isSpeichernd}
                  onClick={() => toggle('verletzung')}
                >
                  + Verletzung
                </PaneelKnopf>
              )}
            </Datenfeld>
          )}
          {letzteNotiz && (
            <Datenfeld label="Letzte Notiz">
              <span data-lfh="letzte-notiz">
                {letzteNotiz.text}{' '}
                <Typography.Text type="secondary">
                  · <ZeitAnzeige wert={letzteNotiz.erfasst_at} rolle="kurz" />
                </Typography.Text>
              </span>
            </Datenfeld>
          )}
        </Datenraster>
      </div>

      <OhneAngabeZeile eintraege={ohneAngabe} lesen={ohneAngabeLesen} />

      {modus === 'bedienen' && (
        <VorgemerktBlock eintraege={vorgemerkt.filter((v) => v.aktion.art !== 'notiz')} />
      )}
      {offen === 'sichtung' && (
        <SichtungPaneel
          einsatzId={einsatzId}
          mutation={sichtungMutation}
          onSchliessen={close('sichtung')}
        />
      )}
      {offen === 'uebergabe' && (
        <UebergabePaneel
          person={person}
          mutation={verbleibMutation}
          onSchliessen={close('uebergabe')}
        />
      )}
      {offen === 'verbleib' && (
        <VerbleibPaneel
          einsatzId={einsatzId}
          vorbelegung={verbleibAusRettungsmittel(person)}
          fachrichtung={person.transport_fachrichtung}
          zielklinik={person.transport_zielklinik}
          mutation={verbleibMutation}
          onSchliessen={close('verbleib')}
        />
      )}
      {offen === 'anlass' && (
        <AnlassPaneel
          person={person}
          mutation={anlassMutation}
          onSchliessen={close('anlass')}
          vorgemerkterAnlass={vorgemerkterAnlass(vorgemerkt)}
        />
      )}
      {offen === 'transport' && (
        <TransportPaneel
          einsatzId={einsatzId}
          person={person}
          mutation={transportMutation}
          onSchliessen={close('transport')}
        />
      )}
      {offen === 'verletzung' && (
        <section
          ref={verletzungPaneel}
          aria-label="Verletzung markieren"
          data-lfh="verletzung-paneel"
        >
          <Stapel abstand="sm">
            <Koerperschema
              einsatzId={einsatzId}
              verletzungen={person.verletzungen ?? []}
              geschlecht={person.geschlecht}
              modus="markieren"
              // Markieren merkt ohne Netz vor (D8); Aufheben bleibt online.
              aufhebenGesperrt={aufhebenGesperrt}
              markierung={verletzungMutation}
              aufhebung={verletzungAufhebenMutation}
            />
            <div>
              <Button disabled={isSpeichernd} onClick={close('verletzung')}>
                Schließen
              </Button>
            </div>
          </Stapel>
        </section>
      )}
      {offen === 'massnahme' && (
        <MassnahmePaneel
          einsatzId={einsatzId}
          person={person}
          mutation={massnahmeMutation}
          aufheben={massnahmeAufhebenMutation}
          aufhebenGesperrt={aufhebenGesperrt}
          onSchliessen={close('massnahme')}
        />
      )}
      {/* Storniert, während eine Notiz in Arbeit war (LLH-1832): die Zeile bleibt mit ihrem Text
          schreibgeschützt stehen, ohne „Notiz anlegen“; leer verschwindet sie. */}
      {(erfassbar || (modus === 'bedienen' && person.storniert_at != null)) && (
        <NotizZeile
          einsatzId={einsatzId}
          person={person}
          vorgemerkt={vorgemerkteNotizen}
          onGeschrieben={onGeschrieben}
          gesperrt={!erfassbar}
        />
      )}
    </section>
  );
}

/**
 * Die aktuelle Sichtung als Fläche aus der Flächenpalette (dieselben Töne wie die Wahl,
 * LLH-1083). Bedienbar ist sie der Auslöser der Nachsichtung, sonst nur Anzeige.
 */
function SichtungsAnzeige({
  person,
  bedienbar,
  offen,
  gesperrt,
  onUmschalten,
}: {
  person: PersonDetail;
  bedienbar: boolean;
  offen: boolean;
  /** Ein Paneel des Kopfs speichert gerade: kein Wechsel. */
  gesperrt: boolean;
  onUmschalten: () => void;
}) {
  const { token, rollen } = useRollen();
  const k = personSichtung(person.aktuelle_sichtung);
  const farbe = k ? SK_DARSTELLUNG[k].farbe : null;
  const voll = farbe ? sichtungsflaechen[farbe] : null;
  const text = k ? `${SK_DARSTELLUNG[k].label} · ${SK_WORT[k]}` : 'ungesichtet';
  const stil = {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: Math.max(48, token.controlHeight),
    padding: `0 ${token.paddingSM}px`,
    fontSize: token.fontSizeLG,
    fontWeight: 700,
    borderRadius: 0,
    background: voll ? voll.flaeche : rollen.flaeche,
    color: voll ? voll.schrift : rollen.text,
    border: `1px solid ${sichtungsKante(rollen)}`,
  } as const;
  if (!bedienbar) {
    return (
      <span data-lfh="sichtung" data-sichtung={k ?? 'ohne'} style={stil}>
        {text}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="lfh-sichtungswahl__flaeche"
      data-lfh="sichtung"
      data-sichtung={k ?? 'ohne'}
      aria-expanded={offen}
      aria-label={k ? `Nachsichten, aktuell ${text}` : 'Sichten, bisher ungesichtet'}
      disabled={gesperrt}
      onClick={onUmschalten}
      style={{
        ...stil,
        cursor: gesperrt ? 'not-allowed' : 'pointer',
        font: 'inherit',
        fontWeight: 700,
      }}
    >
      {text}
    </button>
  );
}

/** Grund, warum ohne Netz nicht aufgehoben wird (LFH-966: wenige Wörter). */
export const AUFHEBEN_OHNE_NETZ = 'Aufheben ohne Netz nicht möglich';

/** Grund, warum am Spiegel nicht aufgehoben wird (LLH-1492): Aufheben ist kein Antrag. */
export const AUFHEBEN_AM_SPIEGEL = 'Aufheben nur bei der führenden Instanz';

/**
 * Der jüngste ohne Netz vorgemerkte Anlass-Stand dieser Person, `undefined` ohne Vormerkung. Die
 * Warteschlange spielt in ihrer Folge ab, also gilt der letzte Eintrag, auch eine Aufhebung (`null`).
 */
function vorgemerkterAnlass(
  vorgemerkt: readonly VorgemerkterPersonEintrag[],
): AnlassEingabe['anlass'] | undefined {
  let stand: AnlassEingabe['anlass'] | undefined;
  for (const v of vorgemerkt) if (v.aktion.art === 'anlass') stand = v.aktion.daten.anlass;
  return stand;
}

/**
 * Quittung „Offline vorgemerkt“ im Kopf (LLH-1138, Spec `personen-detail`, „Nachsichtung am
 * Tablet ohne Netz“): was an dieser Person in der Warteschlange liegt, mit Erfassungszeit. Es
 * verschwindet, sobald der Abgleich den Eintrag gesendet und das Detail neu geladen hat; eine
 * Ablehnung steht dann im Wiederherstellungsbereich.
 */
function VorgemerktBlock({ eintraege }: { eintraege: readonly VorgemerkterPersonEintrag[] }) {
  const { token, rollen } = useRollen();
  if (eintraege.length === 0) return null;
  const stil = {
    borderInlineStart: randkante(token.colorWarning),
    paddingInlineStart: kanteneinzug(token.paddingSM),
    color: rollen.text2,
  };
  // Anträge am Spiegel (LLH-1492) an derselben Stelle, eigens überschrieben.
  const offline = eintraege.filter((v) => v.antrag == null);
  const beantragt = eintraege.filter((v) => v.antrag != null);
  return (
    <>
      {offline.length > 0 && (
        <section aria-label="Offline vorgemerkt" data-lfh="vorgemerkt" style={stil}>
          <Typography.Text strong {...stattKante('achtung')}>
            Offline vorgemerkt
          </Typography.Text>
          <VorgemerktListe eintraege={offline} />
        </section>
      )}
      {beantragt.length > 0 && (
        <section aria-label="Beantragt" data-lfh="beantragt" style={stil}>
          <Typography.Text strong {...stattKante('achtung')}>
            Beantragt
          </Typography.Text>
          <VorgemerktListe eintraege={beantragt} />
        </section>
      )}
    </>
  );
}

function VorgemerktListe({ eintraege }: { eintraege: readonly VorgemerkterPersonEintrag[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {eintraege.map((v) => (
        <li key={v.antrag ? `antrag-${v.antrag.id}` : (v.id ?? v.aktion.daten.client_id)}>
          {vormerkungText(v.aktion)}
          {/* Ein Antrag trägt seine Erfassungszeit am Antrag, nicht im Körper (LLH-1492). */}
          {(v.aktion.daten.zeitpunkt_at ?? (v.antrag ? v.erstellt_at : null)) && (
            <>
              {' · '}
              <ZeitAnzeige
                wert={(v.aktion.daten.zeitpunkt_at ?? v.erstellt_at) as string}
                rolle="kurz"
              />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Wie viele Einträge einer Liste der Kopf zeigt, bevor er kürzt (design.md D14). */
export const KOPF_LISTE_MAX = 3;

/**
 * Eine Liste im Kopf, gekürzt auf {@link KOPF_LISTE_MAX} Einträge; die übrigen nennt eine Zahl
 * („+ 2 weitere“), damit der Kopf bei 1280 × 800 ohne Bildlauf steht. Leer steht „keine“.
 */
function GekuerzteListe({
  beschriftung,
  eintraege,
}: {
  beschriftung: string;
  eintraege: { key: number; inhalt: ReactNode }[];
}) {
  const { token } = useRollen();
  if (eintraege.length === 0) return <Typography.Text type="secondary">keine</Typography.Text>;
  const rest = eintraege.length - KOPF_LISTE_MAX;
  return (
    <>
      <ul
        aria-label={beschriftung}
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: token.marginXXS,
        }}
      >
        {eintraege.slice(0, KOPF_LISTE_MAX).map((e) => (
          <li key={e.key}>{e.inhalt}</li>
        ))}
      </ul>
      {rest > 0 && <Typography.Text type="secondary">{`+ ${rest} weitere`}</Typography.Text>}
    </>
  );
}

type Paneel =
  'sichtung' | 'anlass' | 'verbleib' | 'uebergabe' | 'transport' | 'massnahme' | 'verletzung';

/**
 * Ein gesetzter Stand im Kopf, der über ein Paneel geändert wird (Anlass, Transport). Eine Form für
 * „Bearbeiten“ (LLH-1769, `frontend/src/personen/AGENTS.md`, „Patientenkopf“): der Wert mit Stift
 * (Name „{Etikett} bearbeiten“), ohne Recht nur der Text. Leer steht die Angabe nicht hier, sondern
 * als „+ Etikett“ in der Zeile „Ohne Angabe“ (LLH-2420). Solange ein Paneel speichert, wechselt
 * keiner.
 */
function StandAngabe({
  etikett,
  lfh,
  bedienbar,
  offen,
  gesperrt,
  onClick,
  wert,
}: {
  etikett: string;
  lfh: string;
  bedienbar: boolean;
  offen: boolean;
  gesperrt: boolean;
  onClick: () => void;
  wert: ReactNode;
}) {
  const { token } = useRollen();
  if (!bedienbar) return <span data-lfh={lfh}>{wert}</span>;
  return (
    <Button
      type="text"
      aria-label={`${etikett} bearbeiten`}
      aria-expanded={offen}
      disabled={gesperrt}
      style={wertAngabeStil(token)}
      onClick={onClick}
    >
      <span data-lfh={lfh}>{wert}</span>
      {/* Icon ohne eigenes Vorleseziel (frontend/AGENTS.md, „Ein Emoji ist kein Icon"). */}
      <span aria-hidden="true" style={{ color: token.colorTextSecondary }}>
        <IconStift />
      </span>
    </Button>
  );
}

/**
 * Textknopf „+ Etikett“ für einen weiteren Eintrag (Maßnahme, Verletzung) unter der Liste; er
 * öffnet sein Paneel. Der zugängliche Name nennt die Handlung („Maßnahme erfassen“).
 */
function PaneelKnopf({
  name,
  offen,
  gesperrt,
  onClick,
  children,
}: {
  name: string;
  offen: boolean;
  gesperrt: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const { token, rollen } = useRollen();
  return (
    <div>
      <Button
        type="link"
        aria-label={name}
        aria-expanded={offen}
        disabled={gesperrt}
        style={leerKnopfStil(token, rollen.bedienText)}
        onClick={onClick}
      >
        {children}
      </Button>
    </div>
  );
}

/** Nachsichtung in der Ansicht: dieselben Felder wie der Dialog; die Mutation hält der Kopf. */
function SichtungPaneel({
  einsatzId,
  mutation,
  onSchliessen,
}: {
  einsatzId: number;
  mutation: UseMutationResult<unknown, Error, SichtungWerte>;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<SichtungWerte>();
  return (
    <section aria-label="Sichtung erfassen" data-lfh="sichtung-paneel">
      <ErfassungsFormular<SichtungWerte>
        form={form}
        erfassenText="Übernehmen"
        laeuft={mutation.isPending}
        speicherung={mutation}
        speicherFehlerTitel="Sichtung nicht gespeichert"
        onErfassen={(v) => mutation.mutateAsync(v)}
        onFertig={onSchliessen}
        onAbbrechen={onSchliessen}
      >
        <SichtungFelder einsatzId={einsatzId} />
      </ErfassungsFormular>
    </section>
  );
}

/** Verbleib in der Ansicht: dieselben Felder wie der Dialog (`useVerbleibFelder`). */
function VerbleibPaneel({
  einsatzId,
  vorbelegung,
  fachrichtung,
  zielklinik,
  mutation,
  onSchliessen,
}: {
  einsatzId: number;
  /** Aus dem eingetroffenen Rettungsmittel (LLH-1573, design.md D6). */
  vorbelegung?: Partial<VerbleibFormWerte>;
  /** Fachrichtung des Transports: passende Krankenhäuser oben (LLH-2551). */
  fachrichtung?: Fachrichtung | null;
  /** Zielklinik des Transportstands: belegt das Ziel eines Transports vor (LLH-2552). */
  zielklinik?: string | null;
  mutation: UseMutationResult<unknown, Error, VerbleibEingabe>;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<VerbleibFormWerte>();
  const { elemente, body } = useVerbleibFelder(
    einsatzId,
    form,
    vorbelegung?.art,
    vorbelegung?.leitstelle_einsatznummer != null,
    fachrichtung,
    zielklinik,
  );
  const [startwerte] = useState(() => verbleibStartwerte(vorbelegung, zielklinik));
  return (
    <section aria-label="Verbleib erfassen" data-lfh="verbleib-paneel">
      <ErfassungsFormular<VerbleibFormWerte>
        form={form}
        initialValues={startwerte}
        erfassenText="Erfassen"
        laeuft={mutation.isPending}
        speicherung={mutation}
        speicherFehlerTitel="Verbleib nicht erfasst"
        onErfassen={(werte) => mutation.mutateAsync(body(werte))}
        onFertig={onSchliessen}
        onAbbrechen={onSchliessen}
      >
        {elemente}
      </ErfassungsFormular>
    </section>
  );
}

/**
 * Eine Verlaufsnotiz als Eingabezeile. Die Folge („nicht änderbar, nicht im ETB“) steht als
 * Hinweis an der Zeile, nicht als Überschrift (LFH-1078: Text erklärt nie die Bedienung).
 */
function NotizZeile({
  einsatzId,
  person,
  vorgemerkt,
  onGeschrieben,
  gesperrt = false,
}: {
  einsatzId: number;
  person: PersonDetail;
  /** Ohne Netz vorgemerkte Notizen dieser Person (LLH-1138): die Zeile quittiert sie. */
  vorgemerkt: readonly VorgemerkterPersonEintrag[];
  onGeschrieben?: () => void;
  /** Die Person wurde storniert (LLH-1832): Text nur noch lesen, nichts mehr anlegen. */
  gesperrt?: boolean;
}) {
  const { token, rollen } = useRollen();
  const [form] = Form.useForm<{ text: string }>();
  const entwurf = Form.useWatch('text', form);
  const save = useSavePersonEintrag();
  const personId = person.id;
  const mutation = useMutation({
    // Merkt ohne Netz vor (design.md D8); der Text liegt dann in der Warteschlange.
    networkMode: 'always',
    mutationFn: (v: { text: string }) => save(einsatzId, person, 'notiz', { text: v.text }),
    onSuccess: (ergebnis) => {
      form.resetFields();
      if (ergebnis.zustand === 'gesendet') onGeschrieben?.();
    },
  });
  // Gesperrt ohne Entwurf gibt es nichts zu retten; die Zeile bleibt dann ganz weg. Die Form
  // bleibt dafür eingehängt (`hidden`), sonst verlöre `useWatch` ihre Instanz.
  const leerGesperrt = gesperrt && !(entwurf ?? '').trim();
  return (
    <Form
      form={form}
      onFinish={(v) => {
        if (!gesperrt) mutation.mutate(v);
      }}
      data-lfh="notiz-zeile"
      hidden={leerGesperrt}
    >
      <Schnellerfassungszeile
        praefix="Notiz"
        hinweiszeile={
          <span id={`notiz-folge-${personId}`}>
            <Kette>nicht änderbar · nicht im ETB</Kette>
          </span>
        }
      >
        <Flex gap={token.marginXS} style={{ width: '100%' }}>
          <Feld
            name="text"
            noStyle
            rules={[
              pflicht('Notiz', { whitespace: true }),
              // Grenze des Servers (LLH-1329): ein zu langer Text geht weder hinaus noch in die
              // Warteschlange; der Zähler sagt „zu lang“, gekürzt wird nie.
              zeichenRegel(VERLAUFSNOTIZ_MAX, 'Notiztext'),
            ]}
          >
            <Input
              aria-label="Verlaufsnotiz"
              aria-describedby={`notiz-folge-${personId}`}
              placeholder="Verlaufsnotiz"
              disabled={mutation.isPending}
              readOnly={gesperrt}
              count={zeichenGrenze(VERLAUFSNOTIZ_MAX)}
            />
          </Feld>
          {!gesperrt && (
            <Button type="primary" htmlType="submit" loading={mutation.isPending}>
              Erfassen
            </Button>
          )}
        </Flex>
      </Schnellerfassungszeile>
      {vorgemerkt.some((v) => v.antrag == null) && (
        <div data-lfh="notiz-vorgemerkt" style={{ marginTop: token.marginXS, color: rollen.text2 }}>
          <Typography.Text strong>Offline vorgemerkt</Typography.Text>
          <VorgemerktListe eintraege={vorgemerkt.filter((v) => v.antrag == null)} />
        </div>
      )}
      {vorgemerkt.some((v) => v.antrag != null) && (
        <div data-lfh="notiz-beantragt" style={{ marginTop: token.marginXS, color: rollen.text2 }}>
          <Typography.Text strong>Beantragt</Typography.Text>
          <VorgemerktListe eintraege={vorgemerkt.filter((v) => v.antrag != null)} />
        </div>
      )}
      {mutation.error != null && (
        <div style={{ marginTop: token.marginXS }}>
          <SpeicherFehler fehler={mutation.error} titel="Notiz nicht angelegt" />
        </div>
      )}
    </Form>
  );
}
