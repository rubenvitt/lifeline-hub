import { App, AutoComplete, Col, Form, Input, Row, Switch, theme } from 'antd';
import DemoMarke from '../components/DemoMarke';
import { Navigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AdminPage from '../components/AdminPage';
import { Kennung } from '../components/instrument';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import StaerkeEingabe from '../anzeige/StaerkeEingabe';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  aktualisiereFahrzeug,
  ladeFahrzeugVorschlaege,
  listeFahrzeuge,
  type FahrzeugEingabe,
} from '../api/fahrzeuge';
import { globalKeys } from '../api/queryKeys';
// Die Speicherleiste wird WIEDERVERWENDET, nicht nachgebaut: `speicherLeiste` ist die eine
// Stelle, an der „sticky am unteren Rand, im Formular" begründet und geprüft ist.
import { useSpeicherLeiste } from '../components/speicherLeiste';
import SpeicherKnopf from '../components/SpeicherKnopf';
import { AenderungsstandProvider, useAenderungsstandMerken } from '../components/aenderungsstand';
import VerlassenRueckfrage from '../components/VerlassenRueckfrage';
import { useFormularVerlassenSchutz } from '../components/useFormularVerlassenSchutz';
import { leerZuNull } from '../api/patchTriState';
import { parseRouteId } from '../routing/deeplinks';
import type { Fahrzeug, Staerke } from '../api/types';
import { fahrzeugListePfad } from './stammdatenDetail';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { Feld, Formularpaneel, Stapel } from '../components/instrument';
import { useStammdatenHerkunft, VOM_HUB_TEXT } from '../instanz/herkunft';
import { teilwortSuche } from '../components/teilwortSuche';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { ZahlFeld } from '../components/ZahlFeld';
import { pflicht } from '../components/pflichtRegel';
import { FahrzeugVorlagenPaneel } from './VorlagenPaneel';

interface FormWerte {
  funkrufname: string;
  fahrzeugtyp?: string;
  traegerorganisation?: string;
  kennzeichen?: string;
  opta?: string;
  standort?: string;
  fms_issi?: string;
  sondersignal: boolean;
  tragenkapazitaet?: number;
  staerke?: Staerke | null;
  bemerkung?: string;
}

/**
 * Vollseite eines Fahrzeug-Stammdatensatzes (LFH-346, Befund H36).
 *
 * Elf Felder passen nicht in ein Modal (LFH-19); `FahrzeugFormModal` trägt nur die vier
 * Felder, ohne die ein Fahrzeug im Einsatz nicht auffindbar ist. Alles Übrige steht hier.
 *
 * **KEIN eigener Backend-Endpunkt.** `FahrzeugAnzeige` trägt bereits jedes Stammdatenfeld —
 * ein `GET /api/vehicles/{id}` läge Byte für Byte auf der Liste. Die Seite liest deshalb
 * DIESELBE Query wie `FahrzeugeTab` und selektiert die Zeile.
 *
 * **Der Schlüssel muss byte-gleich der des Tabs sein.** `globalKeys.fahrzeugeListe('alle')`
 * ist `['fahrzeuge','alle']`, `globalKeys.fahrzeuge()` dagegen `['fahrzeuge']` — ein anderes
 * Cache-Fach und ein zweiter Request; der argumentlose Accessor ist der INVALIDIERUNGS-Prefix,
 * kein Abrufschlüssel (`api/queryKeys.ts`).
 *
 * Den Nicht-gefunden-Fall erzeugt die Seite selbst: sonst zeigte ein toter Deeplink ein
 * leeres Formular, dessen Speichern einen fremden Datensatz träfe.
 */
export default function FahrzeugDetailPage() {
  const { fahrzeugId } = useParams();
  const id = parseRouteId(fahrzeugId);
  const { benutzer } = useAuth();
  const herkunft = useStammdatenHerkunft();
  // Vom Hub übernommen (LLH-1493): nur lesbar, der Hinweis nennt den Grund statt fehlender Rechte.
  const vomHub = herkunft.istVomHub('fahrzeug', id ?? '');
  const darfBearbeiten = benutzer?.system_rolle === 'admin' && !vomHub;
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const speicherLeiste = useSpeicherLeiste();
  const stand = useAenderungsstandMerken();
  // Verlassen-Schutz (LFH-979, `frontend/AGENTS.md` „Formularseiten“); `schluessel` wie `key={id}`
  // am Formular.
  const schutz = useFormularVerlassenSchutz({ aktiv: darfBearbeiten, schluessel: id });

  const fahrzeugeQuery = useQuery({
    queryKey: globalKeys.fahrzeugeListe('alle'),
    queryFn: () => listeFahrzeuge(false),
  });
  const vorschlaegeQuery = useQuery({
    queryKey: globalKeys.fahrzeugVorschlaege(),
    queryFn: ladeFahrzeugVorschlaege,
  });

  const fahrzeug = id == null ? undefined : fahrzeugeQuery.data?.find((f) => f.id === id);

  const speichern = useMutation({
    mutationFn: (werte: FormWerte) => aktualisiereFahrzeug(id!, zuEingabe(werte)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: globalKeys.fahrzeuge() });
      qc.invalidateQueries({ queryKey: globalKeys.fahrzeugVorschlaege() });
      message.success('Fahrzeug gespeichert');
    },
    // KEIN `onError`-Toast: der Fehler hängt an `mutation.error` und steht als Alert über dem
    // Formular, bis der nächste Versuch läuft.
  });

  // Eine kaputte Route-ID ist ein toter Link, kein leerer Datensatz (Regel `parseRouteId`).
  if (id == null) return <Navigate to={fahrzeugListePfad()} replace />;
  // Ohne Netz angehalten ist der Datensatz nicht geladen, nicht „nicht gefunden“ (LLH-2376).
  if (fahrzeugeQuery.isError || angehaltenOhneStand(fahrzeugeQuery)) {
    return (
      <AdminPage titel="Fahrzeug">
        <SeitenFehler
          text="Fahrzeuge konnten nicht geladen werden"
          ursache={fahrzeugeQuery.error}
          onWiederholen={() => void fahrzeugeQuery.refetch()}
        />
      </AdminPage>
    );
  }
  if (fahrzeugeQuery.isLoading) return <SeitenSkeleton />;
  if (!fahrzeug) {
    /**
     * `SeitenLeer` statt antds `Empty` und statt `components/Platzhalter.tsx` (der trägt ein
     * Emoji im Titel): antds Leer-Element zählt LFH-331 repoweit auf null. `SeitenLeer` bringt den
     * Rückweg als Knopf mit und kommt ohne Bildzeichen aus.
     */
    return (
      <AdminPage titel="Fahrzeug">
        <SeitenLeer
          titel="Fahrzeug nicht gefunden"
          hinweis="Nicht gefunden: entfernt oder nicht in dieser Organisation."
          aktion={{ label: 'Zur Fahrzeugliste', pfad: fahrzeugListePfad() }}
        />
      </AdminPage>
    );
  }

  const vorschlaege = vorschlaegeQuery.data ?? {
    fahrzeugtyp: [],
    traegerorganisation: [],
    standort: [],
  };

  return (
    <div>
      <VerlassenRueckfrage ungespeichert={schutz.ungespeichert} />
      {/* Ortspfad statt eines zweiten „Zurück"-Knopfes im Kopf: der Aktionen-Slot sichert GENAU
         EINE Primäraktion zu, und die ist hier das Speichern — das im Formular steht. Im Kopf
         der `AdminPage`, damit nicht zwei Pfade übereinander stehen (LFH-954). */}
      <AdminPage
        pfad={[
          { title: <ListenRueckweg to={fahrzeugListePfad()}>Fahrzeuge</ListenRueckweg> },
          { title: fahrzeug.funkrufname },
        ]}
        breite="schmal"
        titel={
          <Stapel als="span" richtung="zeile" abstand="sm" ausrichten="mitte">
            <Kennung stufe="monoGross" gewicht={500}>
              {fahrzeug.funkrufname}
            </Kennung>
            {fahrzeug.ist_demo && <DemoMarke />}
          </Stapel>
        }
        hinweis={
          <SeitenHinweise
            fehler={speichern.error}
            rechteFehlt={!darfBearbeiten}
            rechteText={vomHub ? `${VOM_HUB_TEXT}.` : STAMMDATEN_RECHTE_TEXT}
          />
        }
      >
        {/* `disabled` am Formular sperrt über antds DisabledContext auch den Speichern-Knopf — er
           steht gesperrt DA, statt zu verschwinden. */}
        {/* SEEDING NUR BEIM MOUNT — und `key={id}` für den Wechsel auf einen ANDEREN Datensatz: antds
           `initialValues` wird genau einmal gelesen, ohne den Schlüssel trüge das Formular die Werte
           des vorigen Satzes.

           UND DESHALB STEHT HIER KEIN `Form.useForm()`. Der Schlüssel allein reicht NICHT: eine in der
           Seite gehaltene Instanz liegt AUSSERHALB des gekeyten Teilbaums, ihr rc-field-form-Speicher
           überlebt den Remount und gewinnt gegen die neuen `initialValues` (`preserve` ist per
           Vorgabe an). Ohne die Instanz legt `<Form>` seinen Speicher je `key` selbst an.

           Wer hier `form.validateFields()` o. ä. braucht, holt mit `const [form]` den Fehler zurück —
           dann ist `key={id}` wirkungslos, und nur „trägt nach dem Wechsel auf einen anderen
           Datensatz DESSEN Werte" wird rot. Der Absende-Knopf braucht die Instanz nicht: er liegt als
           `htmlType="submit"` IM `<form>`.

           Ein Effekt, der bei jeder Query-Änderung `setFieldsValue` ruft, gehört NICHT hierher: die
           Query wird auch von FREMDEN Änderungen invalidiert und ersetzte den gerade getippten Text.
           Die Rückgaben oben stellen sicher, dass das Formular erst mit vorhandenem Datensatz montiert. */}
        <Form<FormWerte>
          key={id}
          layout="vertical"
          disabled={!darfBearbeiten}
          onValuesChange={schutz.geaendert}
          initialValues={zuFormWerten(fahrzeug)}
          onFinish={(werte) => {
            const fassung = schutz.fassung();
            // An DIESEN Datensatz gebunden: ein Wechsel per `key={id}` während des Speicherns
            // trägt sonst die Werte des vorigen in den Ausgangsstand des neuen (LLH-1829).
            const merke = stand.binde();
            speichern.mutate(werte, {
              onSuccess: () => {
                schutz.gespeichert(fassung);
                merke(werte);
              },
            });
          }}
        >
          <AenderungsstandProvider ausgangswerte={zuFormWerten(fahrzeug)} merkeRef={stand.merkeRef}>
            <Formularpaneel titel="Identität" dataUpdatedAt={fahrzeugeQuery.dataUpdatedAt}>
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld
                    label="Funkrufname"
                    name="funkrufname"
                    rules={[pflicht('Funkrufname', { whitespace: true })]}
                  >
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Fahrzeugtyp" name="fahrzeugtyp">
                    <AutoComplete
                      options={vorschlaege.fahrzeugtyp.map((t) => ({ value: t }))}
                      allowClear
                      placeholder="z. B. LF 20, RTW"
                      showSearch={teilwortSuche}
                    />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Trägerorganisation" name="traegerorganisation">
                    <AutoComplete
                      options={vorschlaege.traegerorganisation.map((t) => ({ value: t }))}
                      allowClear
                      placeholder="z. B. Feuerwehr Musterstadt"
                      showSearch={teilwortSuche}
                    />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Kennzeichen" name="kennzeichen">
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="OPTA" name="opta">
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Standort" name="standort">
                    <AutoComplete
                      options={vorschlaege.standort.map((t) => ({ value: t }))}
                      allowClear
                      placeholder="z. B. Wache Mitte"
                      showSearch={teilwortSuche}
                    />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Funk & Sonderrechte">
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld label="FMS-ISSI" name="fms_issi">
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Sonder-/Wegerecht" name="sondersignal" valuePropName="checked">
                    <Switch />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Kapazität">
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld label="Tragenkapazität" name="tragenkapazitaet" breite="schmal">
                    <ZahlFeld min={0} />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  {/* EIN `Feld` für das ganze F/UF/M-Trio — nicht drei. Das Backend prüft die Stärke gegen
                   den EFFEKTIVZUSTAND (Mehrspalten-CHECK „alle drei oder keiner"); verteilt und teilweise
                   gesendet entstünde eine Kombination, die der CHECK ablehnt. Die Regel setzt
                   `StaerkeEingabe` selbst durch (leere Felder zählen als 0), kein Satz am Label. */}
                  <Feld label="Soll-Stärke" name="staerke">
                    <StaerkeEingabe />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Freitext">
              <Feld label="Bemerkung" name="bemerkung">
                <Input.TextArea rows={3} />
              </Feld>
            </Formularpaneel>

            {/* Sticky am unteren Rand und IM `<form>`: nur dort trägt der Knopf `htmlType="submit"`, und
             Enter sendet über die eingebaute Formularübermittlung ab. Ein Knopf im Kopf-Slot von
             `AdminPage` läge außerhalb des Formulars. */}
            <div {...speicherLeiste}>
              <SpeicherKnopf loading={speichern.isPending} disabled={!darfBearbeiten} />
            </div>
          </AenderungsstandProvider>
        </Form>
        {/* Rückrichtung der Einheiten-Vorlagen (LLH-2416): nur lesend, geändert wird an der Vorlage. */}
        <FahrzeugVorlagenPaneel fahrzeugId={id} />
      </AdminPage>
    </div>
  );
}

/** Datensatz → Formularwerte (`null → undefined`, sonst zeigt antd keinen Platzhalter). */
function zuFormWerten(f: Fahrzeug): FormWerte {
  return {
    funkrufname: f.funkrufname,
    fahrzeugtyp: f.fahrzeugtyp ?? undefined,
    traegerorganisation: f.traegerorganisation ?? undefined,
    kennzeichen: f.kennzeichen ?? undefined,
    opta: f.opta ?? undefined,
    standort: f.standort ?? undefined,
    fms_issi: f.fms_issi ?? undefined,
    sondersignal: f.sondersignal,
    tragenkapazitaet: f.tragenkapazitaet ?? undefined,
    staerke: f.staerke,
    bemerkung: f.bemerkung ?? undefined,
  };
}

/**
 * Formularwerte → Wire. Diese Seite trägt ALLE elf Felder und schickt den vollen Satz; ein
 * geleertes Feld ist echt gemeint und geht als `null` raus (`leerZuNull`).
 *
 * Anders die Schnellerfassung: sie schickt beim Bearbeiten nur ihre vier sichtbaren Felder,
 * weil ein `null` für ein nicht gezeigtes Feld den Wert löschte (Teil-Patch, LFH-306).
 */
function zuEingabe(w: FormWerte): FahrzeugEingabe {
  return {
    funkrufname: w.funkrufname.trim(),
    fahrzeugtyp: leerZuNull(w.fahrzeugtyp),
    traegerorganisation: leerZuNull(w.traegerorganisation),
    kennzeichen: leerZuNull(w.kennzeichen),
    opta: leerZuNull(w.opta),
    standort: leerZuNull(w.standort),
    fms_issi: leerZuNull(w.fms_issi),
    sondersignal: w.sondersignal ?? false,
    tragenkapazitaet: w.tragenkapazitaet ?? null,
    staerke_fuehrer: w.staerke?.fuehrer ?? null,
    staerke_unterfuehrer: w.staerke?.unterfuehrer ?? null,
    staerke_mannschaft: w.staerke?.mannschaft ?? null,
    bemerkung: leerZuNull(w.bemerkung),
  };
}
