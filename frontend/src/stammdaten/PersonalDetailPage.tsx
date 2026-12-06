import { App, AutoComplete, Col, Form, Input, Row, theme } from 'antd';
import DemoMarke from '../components/DemoMarke';
import { Navigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AdminPage from '../components/AdminPage';
import { Select } from '../components/Select';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  aktualisierePerson,
  ladePersonalVorschlaege,
  listePersonal,
  POSITION_OPTIONEN,
  type PersonalEingabe,
} from '../api/personal';
import { listeQualifikationen } from '../api/qualifikationen';
import { listeBenutzer } from '../api/benutzer';
import { globalKeys } from '../api/queryKeys';
// Wiederverwendet statt nachgebaut — siehe Kopf von `FahrzeugDetailPage`.
import { useSpeicherLeiste } from '../components/speicherLeiste';
import SpeicherKnopf from '../components/SpeicherKnopf';
import { AenderungsstandProvider, useAenderungsstandMerken } from '../components/aenderungsstand';
import VerlassenRueckfrage from '../components/VerlassenRueckfrage';
import { useFormularVerlassenSchutz } from '../components/useFormularVerlassenSchutz';
import { leerZuNull } from '../api/patchTriState';
import { parseRouteId } from '../routing/deeplinks';
import type { Personal, StaerkePosition } from '../api/types';
import { personalListePfad } from './stammdatenDetail';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { Feld, Formularpaneel, Stapel } from '../components/instrument';
import { useStammdatenHerkunft, VOM_HUB_TEXT } from '../instanz/herkunft';
import { teilwortSuche } from '../components/teilwortSuche';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { pflicht } from '../components/pflichtRegel';
import { PersonVorlagenPaneel } from './VorlagenPaneel';

interface FormWerte {
  name: string;
  personalnummer?: string;
  traegerorganisation?: string;
  telefon?: string;
  staerke_position?: StaerkePosition;
  qualifikation_ids: number[];
  benutzer_id?: number;
  bemerkung?: string;
}

/**
 * Vollseite eines Personal-Stammdatensatzes (LFH-346) — Gegenstück zu `FahrzeugDetailPage`,
 * mit denselben zwei Festlegungen:
 *
 * **Kein eigener Endpunkt.** `PersonalAnzeige` trägt jedes editierbare Feld von
 * `PersonalEingabe` (Qualifikationen als `QualifikationRef` mit id); ein Einzel-GET wäre eine
 * Kopie der Liste.
 *
 * **Derselbe Query-Key wie die Liste** (`personalListe('alle')`, nicht `personal()`) — nur
 * dann führt TanStack die beiden Abrufe zusammen; siehe `FahrzeugDetailPage`.
 */
export default function PersonalDetailPage() {
  const { personalId } = useParams();
  const id = parseRouteId(personalId);
  const { benutzer } = useAuth();
  const herkunft = useStammdatenHerkunft();
  // Vom Hub übernommen (LLH-1493): nur lesbar, der Hinweis nennt den Grund statt fehlender Rechte.
  const vomHub = herkunft.istVomHub('personal', id ?? '');
  const darfBearbeiten = benutzer?.system_rolle === 'admin' && !vomHub;
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const speicherLeiste = useSpeicherLeiste();
  const stand = useAenderungsstandMerken();
  // Verlassen-Schutz (LFH-979, `frontend/AGENTS.md` „Formularseiten“); `schluessel` wie `key={id}`
  // am Formular.
  const schutz = useFormularVerlassenSchutz({ aktiv: darfBearbeiten, schluessel: id });

  const personalQuery = useQuery({
    queryKey: globalKeys.personalListe('alle'),
    queryFn: () => listePersonal(false),
  });
  const vorschlaegeQuery = useQuery({
    queryKey: globalKeys.personalVorschlaege(),
    queryFn: ladePersonalVorschlaege,
  });
  const qualQuery = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
  });
  const benutzerQuery = useQuery({ queryKey: globalKeys.benutzer(), queryFn: listeBenutzer });

  const person = id == null ? undefined : personalQuery.data?.find((p) => p.id === id);

  const speichern = useMutation({
    mutationFn: (werte: FormWerte) => aktualisierePerson(id!, zuEingabe(werte)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: globalKeys.personal() });
      qc.invalidateQueries({ queryKey: globalKeys.personalVorschlaege() });
      message.success('Person gespeichert');
    },
  });

  if (id == null) return <Navigate to={personalListePfad()} replace />;
  // Ohne Netz angehalten ist der Datensatz nicht geladen, nicht „nicht gefunden“ (LLH-2376).
  if (personalQuery.isError || angehaltenOhneStand(personalQuery)) {
    return (
      <AdminPage titel="Person">
        <SeitenFehler
          text="Personal konnte nicht geladen werden"
          ursache={personalQuery.error}
          onWiederholen={() => void personalQuery.refetch()}
        />
      </AdminPage>
    );
  }
  if (personalQuery.isLoading) return <SeitenSkeleton />;
  if (!person) {
    return (
      <AdminPage titel="Person">
        <SeitenLeer
          titel="Person nicht gefunden"
          hinweis="Nicht gefunden: entfernt oder nicht in dieser Organisation."
          aktion={{ label: 'Zur Personalliste', pfad: personalListePfad() }}
        />
      </AdminPage>
    );
  }

  const vorschlaege = vorschlaegeQuery.data ?? { traegerorganisation: [] };
  // Aktive Qualifikationen + bereits zugeordnete (auch deaktivierte), damit eine deaktivierte
  // Zuordnung sichtbar und erhaltbar bleibt.
  const aktive = qualQuery.data ?? [];
  const qualOptionen = [
    ...aktive.map((q) => ({ value: q.id, label: q.label })),
    ...person.qualifikationen
      .filter((z) => !aktive.some((a) => a.id === z.id))
      .map((z) => ({ value: z.id, label: `${z.label} (deaktiviert)` })),
  ];
  const benutzerOptionen = (benutzerQuery.data ?? []).map((b) => ({
    value: b.id,
    label: `${b.anzeigename} (${b.benutzername})`,
  }));

  return (
    <div>
      <VerlassenRueckfrage ungespeichert={schutz.ungespeichert} />
      {/* Der Pfad steht im Kopf der `AdminPage`, nicht als zweite Zeile darüber (LFH-954). */}
      <AdminPage
        pfad={[
          { title: <ListenRueckweg to={personalListePfad()}>Personal</ListenRueckweg> },
          { title: person.name },
        ]}
        breite="schmal"
        titel={
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" als="span">
            {person.name}
            {person.ist_demo && <DemoMarke />}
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
          initialValues={zuFormWerten(person)}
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
          <AenderungsstandProvider ausgangswerte={zuFormWerten(person)} merkeRef={stand.merkeRef}>
            <Formularpaneel titel="Identität" dataUpdatedAt={personalQuery.dataUpdatedAt}>
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld label="Name" name="name" rules={[pflicht('Name', { whitespace: true })]}>
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Personalnummer" name="personalnummer">
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Trägerorganisation" name="traegerorganisation">
                    <AutoComplete
                      options={vorschlaege.traegerorganisation.map((t) => ({ value: t }))}
                      allowClear
                      placeholder="z. B. DRK Musterstadt"
                      showSearch={teilwortSuche}
                    />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Kontakt & Konto">
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld label="Telefon" name="telefon">
                    <Input />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Benutzer-Konto (optional)" name="benutzer_id">
                    <Select
                      allowClear
                      options={benutzerOptionen}
                      placeholder="kein Konto verknüpft"
                    />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Einsatzrolle">
              <Row gutter={token.margin}>
                <Col xs={24} lg={12}>
                  <Feld label="Stärke-Position" name="staerke_position">
                    <Select allowClear placeholder="optional" options={POSITION_OPTIONEN} />
                  </Feld>
                </Col>
                <Col xs={24} lg={12}>
                  <Feld label="Qualifikationen" name="qualifikation_ids">
                    <Select
                      mode="multiple"
                      allowClear
                      options={qualOptionen}
                      placeholder="Qualifikationen wählen"
                    />
                  </Feld>
                </Col>
              </Row>
            </Formularpaneel>

            <Formularpaneel titel="Freitext">
              <Feld label="Bemerkung" name="bemerkung">
                <Input.TextArea rows={3} />
              </Feld>
            </Formularpaneel>

            <div {...speicherLeiste}>
              <SpeicherKnopf loading={speichern.isPending} disabled={!darfBearbeiten} />
            </div>
          </AenderungsstandProvider>
        </Form>
        {/* Rückrichtung der Einheiten-Vorlagen (LLH-2416): nur lesend, geändert wird an der Vorlage. */}
        <PersonVorlagenPaneel personalId={id} />
      </AdminPage>
    </div>
  );
}

/** Datensatz → Formularwerte (`null → undefined`, sonst zeigt antd keinen Platzhalter). */
function zuFormWerten(p: Personal): FormWerte {
  return {
    name: p.name,
    personalnummer: p.personalnummer ?? undefined,
    traegerorganisation: p.traegerorganisation ?? undefined,
    telefon: p.telefon ?? undefined,
    staerke_position: p.staerke_position ?? undefined,
    qualifikation_ids: p.qualifikationen.map((q) => q.id),
    benutzer_id: p.benutzer_id ?? undefined,
    bemerkung: p.bemerkung ?? undefined,
  };
}

/** Formularwerte → Wire. Volle Feldmenge — diese Seite zeigt jedes Feld (siehe Fahrzeug). */
function zuEingabe(w: FormWerte): PersonalEingabe {
  return {
    name: w.name.trim(),
    benutzer_id: w.benutzer_id ?? null,
    personalnummer: leerZuNull(w.personalnummer),
    traegerorganisation: leerZuNull(w.traegerorganisation),
    telefon: leerZuNull(w.telefon),
    staerke_position: w.staerke_position ?? null,
    bemerkung: leerZuNull(w.bemerkung),
    qualifikation_ids: w.qualifikation_ids ?? [],
  };
}
