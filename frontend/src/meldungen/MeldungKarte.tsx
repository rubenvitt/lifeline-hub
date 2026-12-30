import { Kette } from '../components/instrument/kette';
import { IconUhr } from '../icons';
import { Button, Flex, Modal, Popconfirm, Space, Typography } from 'antd';
import { MenueAusloeser } from '../components/MenueAusloeser';
import type { KartenAktion } from '../components/kartenKontext';
import { useKartenKontext } from '../components/useKartenKontext';
import { Select } from '../components/Select';
import { memo, useState, type ReactNode } from 'react';
import { auftraegePfad, lagekartePfad, personDetailPfad } from '../routing/deeplinks';
import { registrierAnzeige } from '../api/einsatzPerson';
import type { Meldung, MeldungKorrekturPatch, MeldungStatus } from '../api/types';
import {
  MELDUNG_HANDLUNG,
  MELDUNG_STATUS,
  PrioBadge,
  QuittungIndikator,
  StatusBadge,
} from '../kommunikation';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import KommKarte from '../kommunikation/KommKarte';
import { FELD_KLASSE, Status, Textstufe, schriftStil, useRollen } from '../components/instrument';
import MaschinenHerkunftMarke from './MaschinenHerkunftMarke';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { MELDUNGSART_LABEL, istAlarmiert } from './meldungKennzahlen';
import { useGeraetDarf } from '../geraet/geraetSicht';
import BerichtigtMarke from './BerichtigtMarke';
import GespieltMarke from '../einsatz/GespieltMarke';
import { KennungsLink } from '../components/kennungsLink';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import MeldungKorrektur, { type FunktionsAuswahl, type VonGruppe } from './MeldungKorrektur';
import { useBezugAnmelden, useErinnerungAnlegen } from '../erinnerung/ErinnerungAnlegen';

const { Text } = Typography;

/** Eine Aktion hinter den sichtbaren Knöpfen; `gesperrt` zeigt sie mit Grund statt bedienbar. */
interface WeitereAktion {
  key: string;
  label: string;
  onClick: () => void;
  gesperrt?: true;
}

interface BearbeiterOption {
  benutzer_id: number;
  anzeigename: string;
}

// Modul-spezifische Labels.
const WEG_LABEL: Record<string, string> = {
  funk: 'Funk',
  telefon: 'Telefon',
  persoenlich: 'Persönlich',
  sonstige: 'Sonstige',
};

interface MeldungKarteProps {
  meldung: Meldung;
  ansicht?: 'offen' | 'abgeschlossen';
  /** Einsatz-id für den Backlink auf den ausgelösten Auftrag (`/einsaetze/:id/auftraege`). */
  einsatzId: number;
  darfSchreiben?: boolean;
  /**
   * „Bearbeiten“ an DIESER Karte (LLH-1817: Mitarbeit korrigiert nur Eigenes, und nicht mehr, wenn
   * die Meldung in der Lage steht). Ohne Angabe gilt `darfSchreiben`.
   */
  darfKorrigieren?: boolean;
  /** Die Korrektur bietet keine Meldungsart „Lagemeldung“ an (Mitarbeit, LLH-1817). */
  ohneLagemeldungsart?: boolean;
  mitglieder?: BearbeiterOption[];
  /** Deeplink-Hervorhebung (?meldung=): markierte Karte, scroll-adressierbar. */
  hervorgehoben?: boolean;
  onStatus?: (meldungId: number, status: MeldungStatus) => void;
  onZuweisen?: (meldungId: number, bearbeiterId: number | null) => void;
  onLagerelevant?: (meldungId: number) => void;
  onBestaetigen?: (meldungId: number) => void;
  /** Öffnet das Auftrags-Formular zur Meldung → Auftrag-Erteilung. */
  onAuftragErteilen?: (m: Meldung) => void;
  /**
   * „Mit Auftrag verknüpfen …“ (LLH-2411): öffnet die Auswahl eines bestehenden Auftrags. Steht
   * unter denselben Bedingungen wie „Auftrag erteilen“.
   */
  onAuftragVerknuepfen?: (m: Meldung) => void;
  /**
   * „Vom Auftrag lösen“ (LLH-2411): nur an einer nachträglichen Verknüpfung; ein aus der Meldung
   * erteilter Auftrag bleibt mit ihr verbunden. Ohne Rückfrage, der Rückweg steht im Hinweis.
   */
  onAuftragLoesen?: (m: Meldung) => void;
  /**
   * Korrektur an der Karte (LLH-1066): „Bearbeiten“ öffnet Art, Priorität, Richtung, Von und
   * Empfänger an Ort und Stelle. **Muss bei Ablehnung ablehnen** (`mutateAsync`), dann bleibt die
   * Bearbeitung offen und der Grund steht an der Karte (`fehlerGrund`).
   */
  onKorrigieren?: (meldungId: number, aenderung: MeldungKorrekturPatch) => Promise<unknown>;
  /** Auswahl des Von-Bezugs für „Bearbeiten“; stabil übergeben, die Karte ist `memo`. */
  vonOptionen?: VonGruppe[];
  /** Auswahl der Empfängerfunktion für „Bearbeiten“ (LLH-1381); stabil übergeben. */
  funktionsOptionen?: FunktionsAuswahl;
  /** „Aus der Lage nehmen“ an einer übernommenen Meldung, die keine Lagemeldung ist (LLH-1066). */
  onAusDerLage?: (meldungId: number) => void;
  /**
   * Aufträge ohne Freigabe (LFH-1051, Spec `modul-freigabe`): „Auftrag erteilen“ steht gesperrt
   * mit Grund, wie „Zu Auftrag“ im Chat.
   */
  auftragGesperrt?: boolean;
  /**
   * „Mit Auftrag verknüpfen“ und „Vom Auftrag lösen“ ändern nur den Verweis: der Server fordert
   * die Freigabe der Aufträge, nicht das Schreibrecht dort (LLH-2282). Fehlt die Angabe, gilt
   * `auftragGesperrt`.
   */
  auftragZuordnenGesperrt?: boolean;
  /**
   * „Patient anlegen“ (LLH-1567, design.md D5): öffnet „Betroffene erfassen“ mit Bezug auf die
   * Meldung. Nur mit Schreibrecht; ohne Freigabe der Personen gesperrt mit Grund.
   */
  onPatientAnlegen?: (m: Meldung) => void;
  /**
   * „Patient anlegen“ schreibt in die Personen: ohne Freigabe oder ohne das Schreibrecht dort
   * gesperrt mit Grund (LLH-2282). Fehlt die Angabe, gilt `personenGesperrt`.
   */
  patientAnlegenGesperrt?: boolean;
  /** Personen ohne Freigabe: die Verweise R-n nur als Text (D6), „Patient anlegen“ gesperrt. */
  personenGesperrt?: boolean;
  /**
   * Grund der zuletzt abgelehnten Karten-Aktion (Status, Bearbeiter, Bestätigen, Korrektur), aus
   * `components/useZeilenFehler.ts`. Ein stabiles Objekt je Grund, die Karte bleibt `memo`.
   */
  fehlerGrund?: ZeilenGrund | null;
  /**
   * Offene Übernahme der Einheit dieser Meldung (LLH-1075, design.md D14): „Übernehmen“ und
   * „Abweisen“ oder, ohne Einheitenrecht, der Sprung zur Einheit. `null` an jeder anderen Karte.
   */
  uebernahme?: ReactNode;
}

/**
 * Bestätigungs-Achse der Sofortmeldung, ORTHOGONAL zum Triage-Status. Bestätigt →
 * QuittungIndikator; unbestätigt mit Frist/Eskalation → eigener Chip mit Frist. Die Uhr steht im
 * Chip „Bestätigung überfällig“, nicht als eigenes „Alarm“ daneben (LFH-959): ein Wort, wie
 * Kennzahlenband, Modulzähler und Lage-Dashboard.
 */
function bestaetigungsAchse(m: Meldung, zeitpunkt: (wire?: string | null) => string): ReactNode {
  if (!m.bestaetigung_pflicht) return null;
  if (m.ist_bestaetigt) {
    return <QuittungIndikator quittiert von={m.bestaetigt_von_name} am={m.bestaetigt_at} />;
  }
  if (m.ist_ueberfaellig || m.eskaliert) {
    return (
      <Status
        groesse="klein"
        ton="alarm"
        code={
          <span aria-hidden="true">
            <IconUhr />
          </span>
        }
        wort={`Bestätigung überfällig${m.eskaliert ? ' (eskaliert)' : ''}`}
      />
    );
  }
  return (
    <Status
      groesse="klein"
      ton="achtung"
      wort={`Bestätigung offen bis ${zeitpunkt(m.bestaetigung_frist_at)}`}
    />
  );
}

/**
 * Meldungs-Karte. Die Bestätigungs-Achse bleibt orthogonal zum Triage-Status.
 *
 * Per `memo` (LFH-940): bei unverändertem Bestand rendert keine Karte neu. Das trägt nur, wenn
 * die Seite stabile Rückrufe übergibt (`useCallback` in `MeldungenPage`).
 */
export default memo(MeldungKarte);

function MeldungKarte({
  meldung: m,
  ansicht = 'offen',
  einsatzId,
  darfSchreiben,
  darfKorrigieren = darfSchreiben,
  ohneLagemeldungsart,
  mitglieder,
  hervorgehoben,
  onStatus,
  onZuweisen,
  onLagerelevant,
  onBestaetigen,
  onAuftragErteilen,
  onAuftragVerknuepfen,
  onAuftragLoesen,
  onKorrigieren,
  vonOptionen,
  funktionsOptionen,
  onAusDerLage,
  auftragGesperrt = false,
  auftragZuordnenGesperrt = auftragGesperrt,
  onPatientAnlegen,
  personenGesperrt = false,
  patientAnlegenGesperrt = personenGesperrt,
  fehlerGrund,
  uebernahme = null,
}: MeldungKarteProps) {
  const { rollen, token } = useRollen();
  // Ein Gerät (UHS-Laptop) springt nicht in die Aufträge (LFH-892).
  const darf = useGeraetDarf();
  // Zeiten in der Anzeigezone, wie im Formular dazu (LFH-692).
  const { zeitpunkt, formatKoordinate } = useAnzeigeKonventionen();
  const status = MELDUNG_STATUS[m.status] ?? MELDUNG_STATUS.neu;
  // Hervorhebung einer unbestätigten überfälligen/eskalierten Sofortmeldung; dieselbe Regel
  // zählt das Kennzahlenband (`meldungKennzahlen.ts`).
  const alarmiert = istAlarmiert(m);
  // Eingangszustand: Akzent auf demselben linken Rand wie der Alarm; Gefahr schlägt
  // Eingangszustand. Das ETIKETT bleibt unberührt (`status.unbearbeitet` roh weitergereicht).
  const unbearbeitet = !!status.unbearbeitet && !alarmiert;

  // Aktionsbündelung: die sechs Aktionen schließen sich nicht aus. Sichtbar bleiben genau zwei:
  // „Bestätigen" (die dringlichste) und die EINE sinnvolle Vorwärtsbewegung des Triage-Status;
  // alles Weitere hängt am ⋮-Menü.
  //
  // Rückfragen nach Umkehrbarkeit:
  //  • „Sichten"/„Bearbeitung beginnen" ohne — `setze_status` nimmt jeden Status zurück.
  //  • „Als erledigt melden" mit — die Abgeschlossen-Ansicht trägt keine Aktion zurück. Als `<Modal>` mit
  //    eigenem State, kein `Popconfirm`, und derselbe Pfad, ob sichtbar oder im Menü.
  //  • „Bestätigen" behält seinen `Popconfirm` (sichtbarer Knopf, einmalig).
  const [erledigtOffen, setErledigtOffen] = useState(false);
  //  • „Aus der Lage nehmen" mit — Lage-Text und Verortung gehen dabei verloren (LLH-1066, D5).
  const [ausLageOffen, setAusLageOffen] = useState(false);
  // Korrektur an Ort und Stelle (Kartenmuster bis zum Baustein „Bearbeiten in der Ansicht“).
  const [bearbeiten, setBearbeiten] = useState(false);

  const kannBestaetigen = !!(
    darfSchreiben &&
    m.bestaetigung_pflicht &&
    !m.ist_bestaetigt &&
    onBestaetigen
  );
  // Je Status genau eine Vorwärtsbewegung; `erledigt` hat keine. Der Knopf nennt die Handlung aus
  // `MELDUNG_HANDLUNG`, nicht das Statuswort (LFH-959). Der `darfSchreiben`-Riegel steht
  // HIER: `MeldungenPage` übergibt `onStatus` auch Beobachtern, der Callback ist kein Rechtebeleg.
  const naechster: { ziel: MeldungStatus; label: string } | null = !(darfSchreiben && onStatus)
    ? null
    : m.status === 'neu'
      ? { ziel: 'gesichtet', label: MELDUNG_HANDLUNG.gesichtet }
      : m.status === 'gesichtet'
        ? { ziel: 'in_bearbeitung', label: MELDUNG_HANDLUNG.in_bearbeitung }
        : m.status === 'in_bearbeitung'
          ? { ziel: 'erledigt', label: MELDUNG_HANDLUNG.erledigt }
          : null;

  const bearbeitenAktion: WeitereAktion[] =
    darfKorrigieren && onKorrigieren
      ? [{ key: 'bk', label: 'Bearbeiten', onClick: () => setBearbeiten(true) }]
      : [];
  // Erinnerung an dieser Meldung (LLH-2312): fragt das Recht in den Erinnerungen, nicht in den
  // Meldungen, steht also auch Lesenden und an erledigten Meldungen. Ohne Einsatzrahmen fehlt sie.
  const erinnerungAnlegen = useErinnerungAnlegen();
  const bezug = { typ: 'meldung' as const, id: m.id, lfdNr: m.lfd_nr, text: m.inhalt };
  useBezugAnmelden(bezug);
  const erinnerungAktion: WeitereAktion[] = erinnerungAnlegen
    ? [{ key: 'erinnerung', label: 'Erinnerung anlegen', onClick: () => erinnerungAnlegen(bezug) }]
    : [];
  const weitere: WeitereAktion[] = darfSchreiben
    ? [
        // Was der Primär-Knopf gerade nicht zeigt, bleibt über das Menü erreichbar (z. B. der
        // Direktsprung auf „Als erledigt melden" bei einer neuen Meldung).
        ...(m.status === 'neu' && onStatus
          ? [
              {
                key: 'ib',
                label: MELDUNG_HANDLUNG.in_bearbeitung,
                onClick: () => onStatus(m.id, 'in_bearbeitung'),
              },
            ]
          : []),
        ...(m.status !== 'erledigt' && m.status !== 'in_bearbeitung' && onStatus
          ? [
              {
                key: 'er',
                label: MELDUNG_HANDLUNG.erledigt,
                onClick: () => setErledigtOffen(true),
              },
            ]
          : []),
        ...bearbeitenAktion,
        // Übernahme in die Lage und Auftrag öffnen je ein Formular-Modal und tragen ihre Bestätigung
        // selbst. Ein Wort für den Vorgang: „In die Lage übernehmen“, Etikett „In der Lage ✓“
        // (LLH-1046, `frontend/AGENTS.md`, Begriffe).
        ...(!m.lagerelevant && onLagerelevant
          ? [{ key: 'lr', label: 'In die Lage übernehmen', onClick: () => onLagerelevant(m.id) }]
          : []),
        // Eine Lagemeldung steht immer in der Lage (LLH-1031); jede andere Art lässt sich wieder
        // herausnehmen.
        ...(m.lagerelevant && m.meldungsart !== 'lagemeldung' && onAusDerLage
          ? [{ key: 'al', label: 'Aus der Lage nehmen', onClick: () => setAusLageOffen(true) }]
          : []),
        // Ein aufgehobener Auftrag gilt nicht mehr: die Meldung lässt sich erneut überführen, der
        // Server stellt den Rückverweis dann auf den neuen Auftrag um (LLH-1177).
        ...((m.auftrag_id == null || m.is_auftrag_aufgehoben) && onAuftragErteilen
          ? [
              auftragGesperrt
                ? {
                    key: 'ae',
                    label: `Auftrag erteilen (${KEINE_BERECHTIGUNG})`,
                    onClick: () => {},
                    gesperrt: true as const,
                  }
                : { key: 'ae', label: 'Auftrag erteilen', onClick: () => onAuftragErteilen(m) },
            ]
          : []),
        // Einen schon erteilten Auftrag zuordnen statt einen zweiten zu erteilen (LLH-2411); der
        // Server lehnt einen belegten Auftrag mit Grund ab.
        ...((m.auftrag_id == null || m.is_auftrag_aufgehoben) && onAuftragVerknuepfen
          ? [
              auftragZuordnenGesperrt
                ? {
                    key: 'av',
                    label: `Mit Auftrag verknüpfen … (${KEINE_BERECHTIGUNG})`,
                    onClick: () => {},
                    gesperrt: true as const,
                  }
                : {
                    key: 'av',
                    label: 'Mit Auftrag verknüpfen …',
                    onClick: () => onAuftragVerknuepfen(m),
                  },
            ]
          : []),
        // Nur eine nachträgliche Verknüpfung lässt sich lösen, auch wenn ihr Auftrag inzwischen
        // aufgehoben ist (Design §5): die Herkunft eines erteilten Auftrags bleibt.
        ...(m.auftrag_id != null && m.is_auftrag_verknuepft && onAuftragLoesen
          ? [
              auftragZuordnenGesperrt
                ? {
                    key: 'al-auftrag',
                    label: `Vom Auftrag lösen (${KEINE_BERECHTIGUNG})`,
                    onClick: () => {},
                    gesperrt: true as const,
                  }
                : {
                    key: 'al-auftrag',
                    label: 'Vom Auftrag lösen',
                    onClick: () => onAuftragLoesen(m),
                  },
            ]
          : []),
        // Ein Hilfeersuchen kann mehrere Patienten haben: der Eintrag bleibt nach der ersten Anlage.
        ...(onPatientAnlegen
          ? [
              patientAnlegenGesperrt
                ? {
                    key: 'pa',
                    label: `Patient anlegen (${KEINE_BERECHTIGUNG})`,
                    onClick: () => {},
                    gesperrt: true as const,
                  }
                : { key: 'pa', label: 'Patient anlegen', onClick: () => onPatientAnlegen(m) },
            ]
          : []),
        ...erinnerungAktion,
      ]
    : [...bearbeitenAktion, ...erinnerungAktion];
  // Patienten aus dieser Meldung (D6): die pseudonyme Registriernummer, mit Zugriff als Verweis.
  const patientenVerweis = !personenGesperrt && darf('fremde-module');

  // Gebündelt wird ERST AB DREI Aktionen, gezählt NACH Sichtbarkeits- und Rechteprüfung —
  // darunter wäre ein Menü ein Umweg.
  const gesamt = (kannBestaetigen ? 1 : 0) + (naechster ? 1 : 0) + weitere.length;
  const buendeln = gesamt >= 3;
  const zuweisbar = !!(darfSchreiben && onZuweisen);

  /*
   * Die Handlungen der Aktionszeile als Daten (LLH-1598, Spec `datensatz-aktionsmenue`, „Eine
   * Karte mit mehreren Knöpfen …“): Knöpfe und ⋮ unten lesen Etikett, Rückfrage und Wirkung von
   * hier, das Kontextmenü zeigt alle. Die Zuweisung ist eine Auswahl, keine Handlung.
   */
  const bestaetigen: KartenAktion | null = kannBestaetigen
    ? {
        key: 'bestaetigen',
        label: 'Bestätigen',
        rueckfrage: { titel: 'Sofortmeldung bestätigen?', knopf: 'Bestätigen' },
        onWahl: () => onBestaetigen?.(m.id),
      }
    : null;
  const fortschalten: KartenAktion | null =
    naechster && onStatus
      ? {
          key: 'naechster',
          label: naechster.label,
          onWahl:
            naechster.ziel === 'erledigt'
              ? () => setErledigtOffen(true)
              : () => onStatus(m.id, naechster.ziel),
        }
      : null;
  const kartenAktionen: KartenAktion[] = bearbeiten
    ? []
    : [
        ...(bestaetigen ? [bestaetigen] : []),
        ...(fortschalten ? [fortschalten] : []),
        ...weitere.map((w) => ({
          key: w.key,
          label: w.label,
          onWahl: w.onClick,
          ...(w.gesperrt ? { gesperrt: w.gesperrt } : {}),
        })),
      ];
  const { ausloeser, menue: kontextMenue } = useKartenKontext({
    aktionen: kartenAktionen,
    zugaenglicherName: `Aktionen zu Meldung ${m.lfd_nr}`,
  });

  return (
    // Die Ereigniszeit führt links in Mono, darunter die laufende Nummer; der Rand folgt dem
    // Kartenrand-Vertrag von `KommKarte`.
    <KommKarte
      {...ausloeser}
      data-meldung-id={m.id}
      alarm={alarmiert}
      unbearbeitet={unbearbeitet}
      hervorgehoben={hervorgehoben}
      zeit={m.ereigniszeit ? <ZeitAnzeige wert={m.ereigniszeit} rolle="kurz" /> : '—'}
      nr={`#${m.lfd_nr}`}
    >
      <Flex
        justify="space-between"
        align="center"
        style={{ marginBottom: token.marginSM }}
        gap={token.marginSM}
        wrap
      >
        <Space size={token.marginSM} wrap>
          <PrioBadge prio={m.prioritaet} />
          <StatusBadge
            phase={status.phase}
            label={status.label}
            unbearbeitet={!!status.unbearbeitet}
          />
          {m.richtung === 'extern' && <Status groesse="klein" ton="neutral" wort="Extern" />}
          {m.lagerelevant && <Status groesse="klein" ton="bedien" wort="In der Lage ✓" />}
          {/* Aus einem Vorschlag des Maschinen-Eingangs übernommen (LLH-2112): Herkunft, kein Zustand. */}
          <MaschinenHerkunftMarke herkunft={m.maschinen_herkunft} />
          {/* Von einer gespielten Stelle der Übung erfasst (LLH-2718). */}
          <GespieltMarke rolle={m.played_by} />
          {m.auftrag_id != null &&
            darf('fremde-module') &&
            (m.is_auftrag_aufgehoben ? (
              <Status groesse="klein" ton="neutral" wort="Auftrag aufgehoben" />
            ) : (
              <KennungsLink to={auftraegePfad(einsatzId, { auftrag: m.auftrag_id })}>
                › Auftrag
              </KennungsLink>
            ))}
          {(m.patienten ?? []).map((p) =>
            patientenVerweis ? (
              <KennungsLink
                key={p.id}
                data-lfh="meldung-patient"
                to={personDetailPfad(einsatzId, p.id)}
              >
                › {registrierAnzeige(p.registrier_nr)}
              </KennungsLink>
            ) : (
              <Text key={p.id} type="secondary" data-lfh="meldung-patient">
                {registrierAnzeige(p.registrier_nr)}
              </Text>
            ),
          )}
          {/* Eine ETB-Berichtigung des Eintrags dieser Meldung (LLH-1382): der Wortlaut unten bleibt. */}
          <BerichtigtMarke
            einsatzId={einsatzId}
            berichtigungId={m.etb_berichtigung_id}
            berichtigungLfdNr={m.etb_berichtigung_lfd_nr}
          />
        </Space>
        <Space size={token.margin} wrap>
          {bestaetigungsAchse(m, zeitpunkt)}
        </Space>
      </Flex>

      {/* Absender und Empfänger sind Metadaten, nicht Inhalt — Metazeilen-Größe. */}
      <Space size={token.marginSM} wrap style={{ marginBottom: token.marginSM }}>
        <Textstufe stufe="textKlein" ton="gedaempft">
          {m.absender}
        </Textstufe>
        {m.empfaenger && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            → {m.empfaenger}
          </Textstufe>
        )}
        {/* Standort der Meldung (Einheitengerät auf Knopfdruck, LLH-1579 F9); die Führung springt
           damit auf die Karte, ein Gerät sieht ihn nur. */}
        {m.lat != null && m.lon != null && (
          <Text type="secondary" style={schriftStil('textKlein')} data-lfh="meldung-standort">
            {darf('fremde-module') ? (
              <KennungsLink to={lagekartePfad(einsatzId, { zentrum: { lat: m.lat, lon: m.lon } })}>
                {formatKoordinate(m.lat, m.lon)}
              </KennungsLink>
            ) : (
              formatKoordinate(m.lat, m.lon)
            )}
          </Text>
        )}
      </Space>

      {/* Der Wortlaut ist der Grund der Karte und trägt ihren größten Schriftgrad, die Stufe `text`
         (Lauftext, kein Kartentitel); Zeilenhöhe 1.5, weil er regelmäßig mehrzeilig ist. Er folgt direkt auf Absender und
         Empfänger, die Verwaltung steht danach (LFH-974): am Handy liegt er so im ersten Schirm. */}
      <Textstufe als="div">{m.inhalt}</Textstufe>

      <Flex align="center" gap={token.marginSM} wrap style={{ marginTop: token.marginSM }}>
        <Text type="secondary" style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>
          <Kette>
            {WEG_LABEL[m.meldeweg]} · {MELDUNGSART_LABEL[m.meldungsart]} · Ereignis:{' '}
          </Kette>
          {zeitpunkt(m.ereigniszeit)}
        </Text>
        {ansicht === 'abgeschlossen' && m.erledigt_at && (
          <Text type="secondary" style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>
            Erledigt: {zeitpunkt(m.erledigt_at)}
          </Text>
        )}
        {m.bearbeiter_name && (
          <Textstufe stufe="textKlein" ton="gedaempft">
            Bearbeiter: {m.bearbeiter_name}
          </Textstufe>
        )}
      </Flex>

      {uebernahme != null && <div style={{ marginTop: token.marginSM }}>{uebernahme}</div>}
      {/* Grund einer abgelehnten Karten-Aktion über der Aktionszeile, bis zur nächsten Aktion an
         dieser Karte (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“). */}
      {fehlerGrund && (
        <div style={{ marginTop: token.marginSM }}>
          <ZeilenFehler fehler={fehlerGrund.fehler} fallback={fehlerGrund.fallback} />
        </div>
      )}
      {/* Aktionszeile: die Zuweisung links (ein Griff, Triage-Tempo), die Knöpfe rechts. Unter `md`
         bricht die Auswahl in eine eigene Zeile. „Bestätigen" ist der Primärknopf, nicht `danger`
         (LFH-962): die Kenntnisnahme löscht nichts, und Rot bedient nichts. Der weite Abstand
         bleibt als Trennung der Handschuh-Ziele. */}
      {bearbeiten && onKorrigieren && (
        <MeldungKorrektur
          meldung={m}
          vonOptionen={vonOptionen}
          funktionsOptionen={funktionsOptionen}
          onSpeichern={(aenderung) => onKorrigieren(m.id, aenderung)}
          onFertig={() => setBearbeiten(false)}
          ohneLagemeldungsart={ohneLagemeldungsart}
        />
      )}
      {!bearbeiten && (zuweisbar || gesamt > 0) && (
        <Flex
          justify="space-between"
          align="center"
          // Zwischen Auswahl und Knöpfen derselbe Abstand wie zwischen den Knöpfen (Handschuh).
          gap={token.padding}
          wrap
          style={{ marginTop: token.marginSM }}
        >
          {zuweisbar ? (
            // Mindestbreite über die Hülle; die Auswahl füllt sie.
            <div className={FELD_KLASSE} style={{ minWidth: 'var(--lfh-feld-schmal)' }}>
              <Select<number | null>
                allowClear
                placeholder="Bearbeiter zuweisen"
                value={m.bearbeiter_id ?? undefined}
                onChange={(v) => onZuweisen?.(m.id, v ?? null)}
                options={(mitglieder ?? []).map((mi) => ({
                  value: mi.benutzer_id,
                  label: mi.anzeigename,
                }))}
                aria-label={`Bearbeiter für Meldung ${m.lfd_nr}`}
              />
            </div>
          ) : (
            <span />
          )}
          {gesamt > 0 && (
            <Space size="middle" wrap style={{ marginLeft: 'auto', justifyContent: 'flex-end' }}>
              {bestaetigen?.rueckfrage && (
                <Popconfirm
                  title={bestaetigen.rueckfrage.titel}
                  okText={bestaetigen.rueckfrage.knopf}
                  cancelText="Abbrechen"
                  onConfirm={bestaetigen.onWahl}
                >
                  <Button type="primary">{bestaetigen.label}</Button>
                </Popconfirm>
              )}
              {fortschalten &&
                (naechster?.ziel === 'erledigt' ? (
                  <Button type="primary" ghost onClick={fortschalten.onWahl}>
                    {fortschalten.label}
                  </Button>
                ) : (
                  <Button onClick={fortschalten.onWahl}>{fortschalten.label}</Button>
                ))}
              {buendeln ? (
                // Die Zuordnung hängt am Menü: die Einträge tragen ihre Handlung, der Baustein
                // meldet nur den Schlüssel.
                <MenueAusloeser
                  eintraege={weitere}
                  zugaenglicherName={`Aktionen zu Meldung ${m.lfd_nr}`}
                  onWahl={(key) => weitere.find((w) => w.key === key)?.onClick()}
                />
              ) : (
                weitere.map((w) => (
                  <Button
                    key={w.key}
                    disabled={w.gesperrt}
                    title={w.gesperrt && KEINE_BERECHTIGUNG}
                    onClick={w.onClick}
                  >
                    {w.label}
                  </Button>
                ))
              )}
            </Space>
          )}
        </Flex>
      )}
      <Modal
        open={erledigtOffen}
        title="Meldung auf „Erledigt“ setzen?"
        okText={MELDUNG_HANDLUNG.erledigt}
        cancelText="Abbrechen"
        onOk={() => {
          setErledigtOffen(false);
          onStatus?.(m.id, 'erledigt');
        }}
        onCancel={() => setErledigtOffen(false)}
      />
      <Modal
        open={ausLageOffen}
        title={`Meldung #${m.lfd_nr} aus der Lage nehmen?`}
        okText="Aus der Lage nehmen"
        okButtonProps={{ danger: true }}
        cancelText="Abbrechen"
        onOk={() => {
          setAusLageOffen(false);
          onAusDerLage?.(m.id);
        }}
        onCancel={() => setAusLageOffen(false)}
      >
        Lage-Text und Verortung gehen verloren, der Wortlaut bleibt.
      </Modal>
      {kontextMenue}
    </KommKarte>
  );
}
