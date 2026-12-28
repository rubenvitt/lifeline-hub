import { isNichtGeladen } from '../api/abrufZustand';
import { Alert, Button, Form, Modal, Popconfirm, Space } from 'antd';
import { Select } from '../components/Select';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type Key } from 'react';
import type { EinsatzRolle, MitgliedAnzeige } from '../api/types';
import {
  entferneMitglied,
  ladeMitgliedAuswahl,
  ladeMitglieder,
  setzeMitglied,
  type FuehrungsstelleUpdate,
  type RollenWahl,
} from '../api/einsaetze';
import { loadEinsatzrollen } from '../api/einsatzrollen';
import { EinWertAuswahl, letzterWert } from '../fuehrung/EinWertAuswahl';
import { dekodiere, kodiere } from '../fuehrung/funktionsOptionenKern';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import { useViewport } from '../components/useViewport';
import { nachText, nachZahl } from '../components/katalogVergleich';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import Datenstand from '../components/Datenstand';
import {
  FELD_KLASSE,
  Feld,
  Paneel,
  Stapel,
  Status,
  Textstufe,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { SeitenFehler } from '../components/SeitenZustand';
import { useFehlerOhneDaten } from '../api/useFehlerOhneDaten';
import { useAuth } from '../auth/AuthContext';
import { LETZTE_EINSATZLEITUNG_TEXT } from '../stammdaten/rechteText';
import { EINSATZ_ROLLE_LABELS, EINSATZ_ROLLE_OPTIONEN } from '../einsatz/einsatzRolle';
import {
  ROLLEN_LISTE_SCHMAL,
  einsatzRollenOptionen,
  einsatzRollenWert,
  rollenOptionRender,
  type EinsatzRollenOption,
} from '../einsatz/rollenOption';
import { EINSATZ_RECHT, ROLLE_IM_EINSATZ_FELD } from '../einsatz/rollenVokabular';
import {
  liegtInRechtegrenze,
  mitgliedFuehrt,
  mitgliedVerwaltetZugriff,
} from '../einsatz/schreibrecht';
import { anzahl } from '../anzeige/anzahl';

/** Rang einer Einsatzrolle: kleiner ist stärker. Herabstufen heißt, der Rang wächst. */
const RANG: Record<EinsatzRolle, number> = {
  einsatzleitung: 0,
  fuehrungspersonal: 1,
  mitarbeit: 2,
  beobachter: 3,
};

/**
 * Ein gewählter, noch nicht bestätigter Rollenwechsel: die eigene Herabstufung (LFH-966) und/oder
 * das Ende einer Führungsfunktion (LLH-2064). `rolle` ist der Name der gewählten Rolle für die
 * Texte, `funktion` die Anzeige der Funktion, `name` die Person.
 */
type Herabstufung = {
  benutzerId: number;
  wahl: RollenWahl;
  rolle: string;
  eigene: boolean;
  funktion?: string;
  name: string;
  /** Was die Rolle darf, ist nicht geladen (LLH-2282): die Frage behauptet dann nichts. */
  ungewiss: boolean;
};

/** Der Name der Rolle eines Mitglieds: eine eigene mit ihrem Namen, sonst die mitgelieferte. */
const rollenName = (m: MitgliedAnzeige): string =>
  m.rolle_name ?? EINSATZ_ROLLE_LABELS[m.einsatz_rolle];

/** Grund, wenn eine Rolle mehr Rechte trägt als die eigenen (Wortlaut des Servers, LLH-2282). */
const UEBER_GRENZE_TEXT = 'Die Rolle hat mehr Rechte als die eigene Rolle im Einsatz.';

/** Die Rolle, die ein Mitglied hat, als Wahl für den Server (Führungsstelle ändern, LLH-2282). */
const bisherigeWahl = (m: MitgliedAnzeige): RollenWahl =>
  m.rolle_id != null ? { rolle_id: m.rolle_id } : { einsatz_rolle: m.einsatz_rolle };

/** Der Filterwert der Rolle eines Mitglieds: eine eigene Rolle mit ihrem Namen (LLH-2282), sonst
 *  der Schlüssel der mitgelieferten. */
const rolleFilterwert = (m: MitgliedAnzeige): string => m.rolle_name ?? m.einsatz_rolle;

interface Props {
  einsatzId: number;
  darfVerwalten: boolean;
  darfFuehrungsstelleVerwalten: boolean;
  /**
   * Grenze der wählbaren Rollen (LLH-2282, ADR-0170, `rechtegrenze` in `einsatz/schreibrecht.ts`):
   * angeboten wird nur, was die Person selbst darf; `null` (Vorgabe) ohne Grenze.
   */
  rechtegrenze?: readonly string[] | null;
  /**
   * Personenauswahl beim Einhängen aufgeklappt und fokussiert (Schnellaktion „Mitglied aufnehmen“,
   * LFH-1170). Wirkt nur beim Einhängen der Auswahl; ein späterer Wechsel schließt sie nicht.
   */
  openAuswahl?: boolean;
}

/**
 * Spaltenbreiten unter `md` (LFH-964), gegen 390 px gewählt: die Spalte Rolle · Aktion hält
 * „Führungspersonal“ ungekürzt, der Name fließt im Rest (≈ 190 px bei 390).
 */
const SCHMAL_ROLLE = 172;
const SCHMAL_NAME_MIN = 96;

type StellenZiel = MitgliedAnzeige & { einsatzId: number };
/** Höchstens EIN Wert: Katalogwahl `funktion:<code>[:<Bezeichnung>]` oder Freitext (LFH-549). */
type StellenWerte = { fuehrungsstelle: string[] };

/** Der gespeicherte Stand eines Mitglieds als Feldwert. */
function stellenWert(m: MitgliedAnzeige): string | undefined {
  return kodiere({
    funktion: m.fuehrungsfunktion ?? undefined,
    text: m.fuehrungsstelle ?? undefined,
  });
}

function FuehrungsstelleModal({
  mitglied,
  speichern,
  schliessen,
  laeuft,
  fehler,
}: {
  mitglied: StellenZiel;
  speichern: (werte: StellenWerte) => Promise<unknown>;
  schliessen: () => void;
  laeuft: boolean;
  fehler: Error | null;
}) {
  const [form] = Form.useForm<StellenWerte>();
  const alleFunktionen = useFunktionsVorschlaege(mitglied.einsatzId);
  // Außerhalb der Führung nur Freitext (LLH-2064): der Katalog fehlt in der Auswahl. Zur Führung
  // gehört, wer `incident:leadership` trägt (LLH-2282; Regel in `src/AGENTS.md`,
  // Benachrichtigungen), sonst lehnt der Server die Funktion ab (422).
  const fuehrt = mitgliedFuehrt(mitglied);
  const funktionen = fuehrt ? alleFunktionen : { ...alleFunktionen, katalog: [] };
  const bisher = stellenWert(mitglied);
  // Der gespeicherte Wert trägt seine Anzeige selbst — auch bevor der Katalog geladen ist.
  const zusatz = bisher
    ? [{ value: bisher, label: mitglied.fuehrungsstelle_anzeige ?? bisher }]
    : [];
  return (
    <ErfassungsModal
      offen
      titel={`Führungsstelle für ${mitglied.anzeigename}`}
      form={form}
      initialValues={{ fuehrungsstelle: bisher ? [bisher] : [] }}
      onErfassen={speichern}
      onFertig={schliessen}
      onAbbrechen={schliessen}
      erfassenText="Speichern"
      laeuft={laeuft}
    >
      <Feld
        name="fuehrungsstelle"
        label="Führungsstelle"
        // EIN Wert: eine neue Wahl ersetzt die alte, statt sich daneben zu stellen.
        getValueFromEvent={letzterWert}
        // Vorrangregel (Spec `fuehrungsfunktionen`): nur der erste Vorschlag der Rufname-Abfrage,
        // kein vorbelegter Eintrag (LFH-894). Kein „Leer lassen …“ (LFH-1078).
        extra={
          fuehrt
            ? 'Führungsfunktion im Einsatz und erster Vorschlag für den ETB-Rufnamen'
            : `Ohne das Recht „${EINSATZ_RECHT['incident:leadership']}“ keine Führungsfunktion. Die Angabe ist nur der erste Vorschlag für den ETB-Rufnamen.`
        }
      >
        <EinWertAuswahl
          vorschlaege={funktionen}
          zusatz={zusatz}
          aria-label="Führungsstelle"
          placeholder={fuehrt ? 'Funktion (z. B. S2) oder Freitext' : 'Freitext, z. B. Funk ELW 2'}
          disabled={laeuft}
        />
      </Feld>
      {fehler && <Alert type="error" title={fehler.message} showIcon />}
    </ErfassungsModal>
  );
}

/**
 * Zugriffsverwaltung eines Einsatzes (gemountet in der Einstellungs-Sektion „Zugriff“,
 * `einstellungen/EinsatzZugriff.tsx`, LFH-1170).
 *
 * ── Keine Karten unter `md` ──
 *
 * Träger ist `KatalogTabelle`, und für die gilt: auf schmalem Schirm wird eine Tabelle angepasst,
 * nicht in Karten aufgelöst. Das Primitiv bringt Scrollcontainer, stehende Kopfzeile und fixierte
 * Kennungsspalte mit. Ab `md` vier Spalten (Name · Führungsstelle · Rolle · Aktion). Unter `md`
 * zwei (LFH-964): die Führungsstelle steht als zweite Zeile in der Namenszelle, „Entfernen“ unter
 * dem Rollenfeld — vier Spalten reichten bei 390 px bis 606 px, „Entfernen“ lag außerhalb. Die
 * Breiten folgen dann der Regel „Fließende Spalte“ (LFH-523): der Name fließt, Rolle · Aktion
 * trägt eine Zahlbreite gegen 390 px ({@link SCHMAL_ROLLE}).
 */
export default function MitgliederAbschnitt({
  einsatzId,
  darfVerwalten,
  darfFuehrungsstelleVerwalten,
  rechtegrenze = null,
  openAuswahl = false,
}: Props) {
  const qc = useQueryClient();
  const { benutzer: ich } = useAuth();
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();
  const grundPraefix = useId();
  const [herabstufung, setHerabstufung] = useState<Herabstufung | null>(null);
  const [neuerBenutzer, setNeuerBenutzer] = useState<number | undefined>();
  // Eigene Wahl beim Hinzufügen; ohne sie gilt die Vorgabe (`rolleBeimHinzufuegen`).
  const [neueRolle, setNeueRolle] = useState<string | undefined>();
  const [stelleZiel, setStelleZiel] = useState<StellenZiel | null>(null);

  const stelleSetzen = useMutation({
    mutationFn: ({ mitglied, wert }: { mitglied: StellenZiel; wert: FuehrungsstelleUpdate }) =>
      setzeMitglied(mitglied.einsatzId, mitglied.benutzer_id, bisherigeWahl(mitglied), wert),
    onSuccess: (liste, { mitglied }) => {
      qc.setQueryData(einsatzKeys.mitglieder(mitglied.einsatzId), liste);
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(mitglied.einsatzId) });
    },
  });

  const katalog = useFunktionsVorschlaege(stelleZiel?.einsatzId).katalog;
  const stelleSpeichern = async ({ fuehrungsstelle }: StellenWerte) => {
    if (
      !stelleZiel ||
      stelleZiel.einsatzId !== einsatzId ||
      !darfFuehrungsstelleVerwalten ||
      stelleSetzen.isPending
    )
      return;
    const roh = fuehrungsstelle?.[0] ?? '';
    if (roh === (stellenWert(stelleZiel) ?? '')) return;
    // Eine neue Katalogwahl stammt aus den Optionen, also aus dem geladenen Katalog; der
    // unveränderte gespeicherte Wert ist oben schon ausgestiegen.
    const angabe = dekodiere(roh, katalog);
    await stelleSetzen.mutateAsync({
      mitglied: stelleZiel,
      wert: {
        fuehrungsfunktion: angabe.funktion ?? null,
        fuehrungsstelle: angabe.text ?? null,
      },
    });
  };

  const mitgliederQuery = useQuery({
    queryKey: einsatzKeys.mitglieder(einsatzId),
    queryFn: () => ladeMitglieder(einsatzId),
  });
  // Gescheitert oder ohne Netz angehalten, ohne Stand: die Tabelle behauptete sonst „Keine Daten“
  // (LLH-2376).
  const mitgliederFehler = useFehlerOhneDaten(mitgliederQuery);
  /*
   * Die Auswahl kommt vom Einsatz, nicht aus der Benutzerverwaltung (LFH-1141, Spec
   * `einsatz-zugriff`): dieselbe Tür wie das Aufnehmen, also auch für eine Einsatzleitung ohne
   * Systemrolle, und nur Personen der Organisation des Einsatzes.
   */
  const auswahlQuery = useQuery({
    queryKey: einsatzKeys.mitgliedAuswahl(einsatzId),
    queryFn: () => ladeMitgliedAuswahl(einsatzId),
    enabled: darfVerwalten,
  });
  /*
   * Wer aufgenommen ist, fällt aus der Auswahl; wer entfernt ist, kommt zurück. Ein bloßer
   * Rollenwechsel ändert die Menge nicht, und nach der eigenen Herabstufung oder Entfernung
   * fehlt das Recht: dort liefe der Abruf in ein 403.
   */
  const auswahlNeuLaden = () =>
    void qc.invalidateQueries({ queryKey: einsatzKeys.mitgliedAuswahl(einsatzId) });

  /*
   * Die wählbaren Rollen (LLH-2282): mitgelieferte und eigene der Organisation, mit ihren Rechten.
   * Nur wer den Zugriff verwaltet, wählt; sonst steht die Rolle des Mitglieds als Name da.
   */
  const rollenQuery = useQuery({
    queryKey: globalKeys.einsatzrollen(),
    queryFn: loadEinsatzrollen,
    enabled: darfVerwalten,
  });
  // Solange die Rollen laden, steht die Auswahl gesperrt: ohne ihre Rechte fragte sie sonst mit
  // falschem Text nach (LLH-2282).
  const rollenLaden = darfVerwalten && rollenQuery.isPending;
  const alleRollen = einsatzRollenOptionen(rollenQuery.data);
  // Nie mehr Rechte vergeben, als man selbst hat (LLH-2282, ADR-0170; der Server lehnt mit 403
  // ab). Ohne geladene Rechte entscheidet der Server.
  const rollenOptionen = alleRollen.filter(
    (o) => o.rechte === null || liegtInRechtegrenze(o.rechte, rechtegrenze),
  );
  const optionZu = (wert: string): EinsatzRollenOption | undefined =>
    alleRollen.find((o) => o.value === wert);
  /*
   * „Hinzufügen“ wählt nur aus den angebotenen Rollen (LLH-2282): Vorgabe ist Führungspersonal wie
   * bisher, liegt es über der Grenze, die stärkste angebotene Rolle (meiste Rechte), ohne Angebot
   * keine. Eine Wahl, die nach dem Laden der Rechte über der Grenze liegt, fällt auf die Vorgabe.
   */
  const angeboten = (wert: string | undefined) =>
    wert == null ? undefined : rollenOptionen.find((o) => o.value === wert);
  const vorgabe =
    angeboten('fuehrungspersonal') ??
    rollenOptionen.reduce<EinsatzRollenOption | undefined>(
      (best, o) => (!best || (o.rechte?.length ?? 0) > (best.rechte?.length ?? 0) ? o : best),
      undefined,
    );
  const rolleBeimHinzufuegen = angeboten(neueRolle) ?? vorgabe;

  const setzen = useMutation({
    mutationFn: (v: { benutzerId: number; wahl: RollenWahl }) =>
      setzeMitglied(einsatzId, v.benutzerId, v.wahl),
    onSuccess: (liste, v) => {
      const warMitglied = qc
        .getQueryData<MitgliedAnzeige[]>(einsatzKeys.mitglieder(einsatzId))
        ?.some((m) => m.benutzer_id === v.benutzerId);
      qc.setQueryData(einsatzKeys.mitglieder(einsatzId), liste);
      setNeuerBenutzer(undefined);
      if (!warMitglied) auswahlNeuLaden();
    },
  });
  const entfernen = useMutation({
    mutationFn: (benutzerId: number) => entferneMitglied(einsatzId, benutzerId),
    onSuccess: (liste, benutzerId) => {
      qc.setQueryData(einsatzKeys.mitglieder(einsatzId), liste);
      if (benutzerId !== ich?.id) auswahlNeuLaden();
    },
  });
  /*
   * Kein `onError`-Toast (LFH-966, `frontend/AGENTS.md`, „Speicherfehler an die Seite“): der
   * Grund steht im Paneel über der Tabelle, bis zum nächsten Absenden. Beide Mutationen teilen
   * diesen einen Hinweis, deshalb räumt jede beim Absenden den Fehler der anderen.
   */
  const rolleSetzen = (v: { benutzerId: number; wahl: RollenWahl }) => {
    entfernen.reset();
    setzen.mutate(v);
  };
  const mitgliedEntfernen = (benutzerId: number) => {
    setzen.reset();
    entfernen.mutate(benutzerId);
  };

  const mitglieder = mitgliederQuery.data ?? [];
  /**
   * Die einzige Person, die den Zugriff verwaltet (LFH-966; seit LLH-2282 nach dem Recht
   * `incident:members`, nicht nach der Rolle): Entfernen und Herabstufen lehnte der Server mit 409
   * ab (`routes/einsatz.rs`). Statt einer Aktion, die nie gelingt, steht sie gesperrt mit Grund da.
   * Abgeleitet aus der Liste, die die Tabelle zeigt.
   */
  // Nur aktive Konten zählen (LLH-2198, wie der Server): ein deaktiviertes Konto und ein
  // Stellvertreter halten den Einsatz nicht.
  const leitungen = mitglieder.filter((m) => mitgliedVerwaltetZugriff(m) && m.aktiv).length;
  const istLetzteLeitung = (m: MitgliedAnzeige) =>
    mitgliedVerwaltetZugriff(m) && m.aktiv && leitungen <= 1;
  const grundId = (m: MitgliedAnzeige) => `${grundPraefix}-leitung-${m.benutzer_id}`;
  /**
   * Die eigene Herabstufung fragt nach (LFH-966, Linie aus LFH-343): verliert man mit der neuen
   * Rolle das Recht, den Zugriff zu verwalten (`incident:members`, LLH-2282), kann man sie nicht
   * selbst zurückholen, auch kein System-Admin (der Server fragt allein die Mitgliedschaft,
   * LFH-1118). Kein Rückfragebedarf, wenn das Recht bleibt, oder in fremden Zeilen. Was die
   * gewählte Rolle trägt, sagen ihre Rechte aus `GET /api/incident-roles`; sind sie (noch) nicht
   * geladen, fragt die Auswahl vorsichtshalber nach.
   */
  const rolleWaehlen = (m: MitgliedAnzeige, wert: string) => {
    const option = optionZu(wert);
    if (!option) return;
    // Nicht geladen (Abruf gescheitert): vorsichtshalber fragen, aber ohne Behauptung.
    const ungewiss = option.rechte === null;
    const rechte = { rechte: option.rechte ?? [] };
    const eigene =
      m.benutzer_id === ich?.id && mitgliedVerwaltetZugriff(m) && !mitgliedVerwaltetZugriff(rechte);
    // Verlässt ein Mitglied mit Funktion die Führung, wird sie zur Bezeichnung (LLH-2064): vorher
    // fragen, in EINER Bestätigung mit der eigenen Herabstufung.
    const funktionEndet = m.fuehrungsfunktion != null && !mitgliedFuehrt(rechte);
    if (eigene || funktionEndet)
      setHerabstufung({
        benutzerId: m.benutzer_id,
        wahl: option.wahl,
        rolle: option.label,
        eigene,
        funktion: funktionEndet
          ? (m.fuehrungsstelle_anzeige ?? m.fuehrungsfunktion ?? undefined)
          : undefined,
        name: m.anzeigename,
        ungewiss,
      });
    else rolleSetzen({ benutzerId: m.benutzer_id, wahl: option.wahl });
  };
  // Der Server lässt Mitglieder schon weg; der Filter deckt den Moment bis zum Neuladen.
  const mitgliedIds = new Set(mitglieder.map((m) => m.benutzer_id));
  const verfuegbar = (auswahlQuery.data ?? []).filter((p) => !mitgliedIds.has(p.benutzer_id));

  /*
   * Die Führungsstelle schickt die bisherige Rolle mit, und der Server prüft auch sie gegen die
   * Grenze (LLH-2282, ADR-0170): über der Grenze bleibt der Knopf gesperrt, mit dem Grund des
   * Servers.
   */
  const stelleUeberGrenze = (m: MitgliedAnzeige) => !liegtInRechtegrenze(m.rechte, rechtegrenze);

  const fuehrungsstelle = (m: MitgliedAnzeige) =>
    darfFuehrungsstelleVerwalten ? (
      <Button
        type="link"
        disabled={stelleSetzen.isPending || stelleUeberGrenze(m)}
        title={stelleUeberGrenze(m) ? UEBER_GRENZE_TEXT : undefined}
        aria-label={`Führungsstelle für ${m.anzeigename} bearbeiten`}
        // Darf umbrechen: unter `md` steht der Knopf in der schmalen Namenszelle. `minHeight`
        // hält die Trefffläche auf der Dichte-Staffel, die `height: auto` sonst aufgibt.
        style={{
          height: 'auto',
          minHeight: token.controlHeight,
          maxWidth: '100%',
          whiteSpace: 'normal',
          textAlign: 'start',
          overflowWrap: 'anywhere',
          ...(istSchmal ? { paddingInline: 0 } : {}),
        }}
        onClick={() => {
          stelleSetzen.reset();
          setStelleZiel({ ...m, einsatzId });
        }}
      >
        {m.fuehrungsstelle_anzeige || m.fuehrungsstelle || 'Führungsstelle festlegen'}
      </Button>
    ) : (
      m.fuehrungsstelle_anzeige || m.fuehrungsstelle || '—'
    );

  /**
   * Die Optionen der Rollenauswahl eines Mitglieds. Seine Rolle steht immer darin, auch wenn sie
   * (noch) nicht in der Liste ist: geschlossen zeigt das Feld so ihren Namen, nie ihren Wert. An der
   * letzten Person, die den Zugriff verwaltet, ist jede Rolle ohne dieses Recht gesperrt (Grund
   * unter der Aktion); ohne geladene Rechte jede andere.
   */
  const optionenFuer = (m: MitgliedAnzeige) => {
    const wert = einsatzRollenWert(m);
    // Die eigene Rolle steht auch dann darin, wenn sie über der Grenze liegt (gesperrt): das Feld
    // zeigt sonst ihren Wert statt ihres Namens.
    const bisher = optionZu(wert);
    const liste: EinsatzRollenOption[] = rollenOptionen.some((o) => o.value === wert)
      ? rollenOptionen
      : [
          ...rollenOptionen,
          bisher
            ? { ...bisher, disabled: true }
            : {
                value: wert,
                label: rollenName(m),
                darf: '',
                wahl: bisherigeWahl(m),
                rechte: m.rechte,
              },
        ];
    if (!istLetzteLeitung(m)) return liste;
    return liste.map((o) => ({
      ...o,
      disabled:
        o.disabled || (o.value !== wert && !mitgliedVerwaltetZugriff({ rechte: o.rechte ?? [] })),
    }));
  };

  const rolleFeld = (m: MitgliedAnzeige) => (
    // Untergrenze statt fester Breite: eine feste Breite drückt die Zelle am schmalen Schirm auf.
    // Der Boden (Feldbreite `schmal`) bleibt, damit „Führungspersonal" nicht abgeschnitten wird;
    // unter `md` füllt das Feld die Zahlbreite der Spalte.
    <div
      className={FELD_KLASSE}
      style={
        istSchmal ? { width: '100%' } : { minWidth: 'var(--lfh-feld-schmal)', maxWidth: '100%' }
      }
    >
      <Select
        value={einsatzRollenWert(m)}
        disabled={!darfVerwalten || rollenLaden}
        loading={rollenLaden}
        aria-label={`Rolle von ${m.anzeigename}`}
        aria-describedby={darfVerwalten && istLetzteLeitung(m) ? grundId(m) : undefined}
        options={optionenFuer(m)}
        optionRender={rollenOptionRender}
        {...ROLLEN_LISTE_SCHMAL}
        onChange={(wert: string) => rolleWaehlen(m, wert)}
      />
    </div>
  );
  const aktion = (m: MitgliedAnzeige) => {
    if (!darfVerwalten) return null;
    if (istLetzteLeitung(m)) {
      return (
        <Stapel abstand="xxs" ausrichten="start">
          <Button danger disabled aria-describedby={grundId(m)}>
            Entfernen
          </Button>
          <Textstufe id={grundId(m)} stufe="textKlein" ton="text2">
            {LETZTE_EINSATZLEITUNG_TEXT}
          </Textstufe>
        </Stapel>
      );
    }
    return (
      <Popconfirm
        title="Mitglied entfernen?"
        okText="Entfernen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true }}
        onConfirm={() => mitgliedEntfernen(m.benutzer_id)}
      >
        {/* Regulärer Knopf statt `type="link"`: ein Textlink sieht aus wie Fließtext,
            obwohl er die einzige destruktive Handlung der Zeile auslöst. `danger` bleibt,
            die Rückfrage ist der zweite Handgriff. */}
        <Button danger>Entfernen</Button>
      </Popconfirm>
    );
  };

  /**
   * Sortieren und Filtern im Kopf (LLH-1096): Name und Führungsstelle sortieren, die Rolle nach dem
   * Rang ihrer Grundstufe (Einsatzleitung zuerst) und filtert nach ihrem Namen, auch dem einer
   * eigenen Rolle (LLH-2282). Beide Bauformen tragen dieselben Schlüssel, damit der Stand beim
   * Wechsel der Breite bleibt.
   */
  const nameSortierung = nachText((m: MitgliedAnzeige) => m.anzeigename);
  const stelleSortierung = nachText(
    (m: MitgliedAnzeige) => m.fuehrungsstelle_anzeige || m.fuehrungsstelle,
  );
  // Die vergebenen Rollen: erst die mitgelieferten in ihrer Folge (Wert der Schlüssel, wie bisher in
  // der Adresse), dann die eigenen (Wert der Name).
  const eigeneRollen = [
    ...new Set(mitglieder.flatMap((m) => (m.rolle_name ? [m.rolle_name] : []))),
  ];
  const nachRang = nachZahl((m: MitgliedAnzeige) => RANG[m.einsatz_rolle]);
  const nachRollenName = nachText(rollenName);
  const rolleOrdnung = {
    // Erst der Rang der Grundstufe, darin nach Namen: eigene Rollen derselben Stufe stehen
    // alphabetisch.
    sorter: (a: MitgliedAnzeige, b: MitgliedAnzeige, richtung?: Parameters<typeof nachRang>[2]) =>
      nachRang(a, b, richtung) || nachRollenName(a, b, richtung),
    filters: [
      ...EINSATZ_ROLLE_OPTIONEN.map((r) => ({ text: r.label, value: r.value as string })),
      ...eigeneRollen.map((n) => ({ text: n, value: n })),
    ],
    onFilter: (wert: Key | boolean, m: MitgliedAnzeige) => rolleFilterwert(m) === wert,
  };

  /**
   * Der Name, bei einem inaktiven Konto mit Etikett (LLH-2198): deaktiviert oder Stellvertreter
   * eines gespiegelten Einsatzes. „inaktiv“ statt „deaktiviert“, weil beides gemeint ist.
   */
  const name = (m: MitgliedAnzeige) =>
    m.aktiv ? (
      m.anzeigename
    ) : (
      <Space size={token.marginXXS} wrap>
        {m.anzeigename}
        <Status groesse="klein" ton="neutral" wort="inaktiv" />
      </Space>
    );

  const spalten: KatalogSpalte<MitgliedAnzeige>[] = istSchmal
    ? [
        {
          title: 'Name',
          key: 'name',
          mindestBreite: SCHMAL_NAME_MIN,
          sorter: nameSortierung,
          render: (_, m) => (
            <div style={{ minWidth: 0, overflowWrap: 'break-word' }}>
              <div>{name(m)}</div>
              <div
                data-lfh="mitglied-fuehrungsstelle"
                style={{ ...schriftStil('textKlein'), color: rollen.text2 }}
              >
                {fuehrungsstelle(m)}
              </div>
            </div>
          ),
        },
        {
          // Rolle und Aktion teilen sich eine Spalte: zwei Zahlbreiten nebeneinander ließen dem
          // Namen bei 390 px keine 90 px. Schmal bleibt „Rolle“ ohne „im Einsatz“: der Kopf hat die
          // Zahlbreite der Spalte, und im Reiter „Zugriff“ ist keine andere Rolle gemeint (LLH-1818).
          title: darfVerwalten ? 'Rolle · Aktion' : 'Rolle',
          key: 'rolle',
          width: SCHMAL_ROLLE,
          ...rolleOrdnung,
          render: (_, m) => (
            <Stapel abstand="xs" ausrichten="start">
              {rolleFeld(m)}
              {aktion(m)}
            </Stapel>
          ),
        },
      ]
    : [
        {
          title: 'Name',
          dataIndex: 'anzeigename',
          key: 'name',
          sorter: nameSortierung,
          render: (_, m) => name(m),
        },
        {
          title: 'Führungsstelle',
          key: 'fuehrungsstelle',
          sorter: stelleSortierung,
          render: (_, m) => fuehrungsstelle(m),
        },
        {
          title: ROLLE_IM_EINSATZ_FELD,
          key: 'rolle',
          ...rolleOrdnung,
          render: (_, m) => rolleFeld(m),
        },
        {
          // Beschriftet: eine namenlose Spalte ist für einen Screenreader eine Zelle ohne
          // Zugehörigkeit.
          title: 'Aktion',
          key: 'aktion',
          render: (_, m) => aktion(m),
        },
      ];

  const gedaechtnis = useListenGedaechtnis('einsatz-mitglieder', spalten, { einsatzId });

  return (
    // Ein Paneel mit Augenbraue: Zählung und Datenstand stehen im Kopf rechts, die Hinzufügen-Zeile
    // ist die erste Paneelzeile.
    <Paneel
      titel="Zugriff"
      meta={
        mitgliederQuery.isSuccess ? (
          <>
            {anzahl(mitglieder.length, 'Mitglied', 'Mitglieder')}{' '}
            <Datenstand dataUpdatedAt={mitgliederQuery.dataUpdatedAt} />
          </>
        ) : undefined
      }
    >
      {darfVerwalten && (
        <Space style={{ padding: token.padding }} wrap>
          <div
            className={FELD_KLASSE}
            style={{ width: 'var(--lfh-feld-schmal)', maxWidth: '100%' }}
          >
            <Select
              placeholder="Benutzer …"
              aria-label="Person zum Aufnehmen"
              autoFocus={openAuswahl}
              defaultOpen={openAuswahl}
              value={neuerBenutzer}
              options={verfuegbar.map((p) => ({ value: p.benutzer_id, label: p.anzeigename }))}
              onChange={(v) => setNeuerBenutzer(v)}
              // „Keine weitere Person“ nur, wenn wirklich niemand übrig ist; eine Suche ohne
              // Treffer behält den Leerhinweis von antd.
              notFoundContent={
                isNichtGeladen(auswahlQuery)
                  ? 'Personenauswahl nicht verfügbar'
                  : auswahlQuery.isSuccess && verfuegbar.length === 0
                    ? 'Keine weitere Person der Organisation'
                    : undefined
              }
            />
          </div>
          <div
            className={FELD_KLASSE}
            style={{ width: 'var(--lfh-feld-schmal)', maxWidth: '100%' }}
          >
            <Select
              value={rolleBeimHinzufuegen?.value}
              aria-label={ROLLE_IM_EINSATZ_FELD}
              options={rollenOptionen}
              optionRender={rollenOptionRender}
              {...ROLLEN_LISTE_SCHMAL}
              onChange={(wert: string) => setNeueRolle(wert)}
            />
          </div>
          <Button
            type="primary"
            disabled={neuerBenutzer == null || rolleBeimHinzufuegen == null}
            loading={setzen.isPending}
            onClick={() => {
              const wahl = rolleBeimHinzufuegen?.wahl;
              if (neuerBenutzer != null && wahl) rolleSetzen({ benutzerId: neuerBenutzer, wahl });
            }}
          >
            Hinzufügen
          </Button>
        </Space>
      )}
      {(setzen.isError || entfernen.isError) && (
        <div data-fehler style={{ paddingInline: token.padding, paddingBottom: token.padding }}>
          <SpeicherFehler
            fehler={setzen.error ?? entfernen.error}
            titel={setzen.isError ? 'Rolle nicht gespeichert' : 'Mitglied nicht entfernt'}
          />
        </div>
      )}
      {/* Der Ladefehler tritt an die Stelle der Tabelle, wie auf der Benutzerseite (LLH-2376). */}
      {mitgliederFehler.gescheitert ? (
        <div style={{ padding: token.padding }}>
          <SeitenFehler
            text="Mitglieder konnten nicht geladen werden"
            ursache={mitgliederFehler.fehler}
            laedt={mitgliederFehler.laedt}
            onWiederholen={() => void mitgliederQuery.refetch()}
          />
        </div>
      ) : (
        <KatalogTabelle<MitgliedAnzeige>
          rowKey="benutzer_id"
          size="small"
          pagination={false}
          loading={mitgliederQuery.isLoading}
          columns={spalten}
          dataSource={mitglieder}
          gedaechtnis={gedaechtnis}
          mehrzahl="Mitgliedern"
        />
      )}
      {stelleZiel !== null &&
        stelleZiel.einsatzId === einsatzId &&
        darfFuehrungsstelleVerwalten && (
          <FuehrungsstelleModal
            key={`${stelleZiel.einsatzId}:${stelleZiel.benutzer_id}`}
            mitglied={stelleZiel}
            speichern={stelleSpeichern}
            schliessen={() => setStelleZiel((aktuell) => (aktuell === stelleZiel ? null : aktuell))}
            laeuft={stelleSetzen.isPending}
            fehler={stelleSetzen.error}
          />
        )}
      {/* Rückfrage vor der eigenen Herabstufung. Der Knopf nennt die Handlung, nicht „Ja“.
          Nur bei offener Frage im Baum: ein geschlossener Dialog trüge keinen Inhalt. */}
      {herabstufung !== null && (
        <Modal
          open
          title={
            herabstufung.ungewiss
              ? 'Rolle ändern?'
              : herabstufung.eigene
                ? 'Eigene Rolle herabstufen?'
                : 'Führungsfunktion beenden?'
          }
          okText={herabstufung.eigene ? 'Rolle herabstufen' : 'Rolle ändern'}
          cancelText="Abbrechen"
          okButtonProps={{ danger: true }}
          onOk={() => {
            rolleSetzen({ benutzerId: herabstufung.benutzerId, wahl: herabstufung.wahl });
            setHerabstufung(null);
          }}
          onCancel={() => setHerabstufung(null)}
        >
          {herabstufung.ungewiss && (
            <p>{`Was „${herabstufung.rolle}“ darf, ließ sich nicht laden.`}</p>
          )}
          {herabstufung.eigene && (
            <p>
              {herabstufung.ungewiss
                ? 'Fehlt ihr das Recht, den Zugriff dieses Einsatzes zu verwalten, endet es für das eigene Konto.'
                : `Mit „${herabstufung.rolle}“ endet das Recht, den Zugriff dieses Einsatzes zu verwalten.`}
            </p>
          )}
          {herabstufung.funktion && (
            <p>
              {herabstufung.ungewiss
                ? `Gehört sie nicht zur Führung, endet die Führungsfunktion „${herabstufung.funktion}“ von ${herabstufung.name}; die Angabe bleibt als Bezeichnung stehen.`
                : `Mit „${herabstufung.rolle}“ endet die Führungsfunktion „${herabstufung.funktion}“ von ${herabstufung.name}. Die Angabe bleibt als Bezeichnung stehen; Hinweise an die Funktion erreichen ${herabstufung.name} nicht mehr.`}
            </p>
          )}
        </Modal>
      )}
    </Paneel>
  );
}
