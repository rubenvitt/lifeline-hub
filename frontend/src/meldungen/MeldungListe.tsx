import type { ReactNode } from 'react';
import { SeitenLeer } from '../components/SeitenZustand';
import type { Meldung, MeldungKorrekturPatch, MeldungStatus } from '../api/types';
import MeldungKarte from './MeldungKarte';
import type { FunktionsAuswahl, VonGruppe } from './MeldungKorrektur';
import type { ZeilenGrund } from '../components/useZeilenFehler';

interface BearbeiterOption {
  benutzer_id: number;
  anzeigename: string;
}

interface MeldungListeProps {
  meldungen: Meldung[];
  /** Text der leeren Liste; eine eingegrenzte Liste nennt die leere Menge (LLH-2428). */
  leerTitel?: string;
  /** Steuert die Abschluss-Spalte (Erledigt-Zeitpunkt) der Karte. */
  ansicht?: 'offen' | 'abgeschlossen';
  /** Einsatz-id für den Backlink auf den ausgelösten Auftrag (`/einsaetze/:id/auftraege`). */
  einsatzId: number;
  darfSchreiben?: boolean;
  /** „Bearbeiten“ je Meldung (Mitarbeit korrigiert nur Eigenes, LLH-1817); ohne: `darfSchreiben`. */
  darfKorrigieren?: (m: Meldung) => boolean;
  /** Die Korrektur bietet keine Meldungsart „Lagemeldung“ an (Mitarbeit, LLH-1817). */
  ohneLagemeldungsart?: boolean;
  mitglieder?: BearbeiterOption[];
  /** Hervorzuhebende Meldung (?meldung=-Deeplink). */
  highlightId?: number | null;
  onStatus?: (meldungId: number, status: MeldungStatus) => void;
  onZuweisen?: (meldungId: number, bearbeiterId: number | null) => void;
  onLagerelevant?: (meldungId: number) => void;
  onBestaetigen?: (meldungId: number) => void;
  /** Öffnet das Auftrags-Formular zur Meldung → Auftrag-Erteilung. */
  onAuftragErteilen?: (m: Meldung) => void;
  /** „Mit Auftrag verknüpfen …“ (LLH-2411). */
  onAuftragVerknuepfen?: (m: Meldung) => void;
  /** „Vom Auftrag lösen“ an einer nachträglichen Verknüpfung (LLH-2411). */
  onAuftragLoesen?: (m: Meldung) => void;
  /** Korrektur an der Karte (LLH-1066); lehnt bei Ablehnung ab (`mutateAsync`). */
  onKorrigieren?: (meldungId: number, aenderung: MeldungKorrekturPatch) => Promise<unknown>;
  /** Von-Auswahl der Korrektur. */
  vonOptionen?: VonGruppe[];
  /** Empfängerfunktionen der Korrektur (LLH-1381). */
  funktionsOptionen?: FunktionsAuswahl;
  /** „Aus der Lage nehmen“ (LLH-1066). */
  onAusDerLage?: (meldungId: number) => void;
  /** Aufträge ohne Freigabe oder Schreibrecht: „Auftrag erteilen“ steht gesperrt mit Grund. */
  auftragGesperrt?: boolean;
  /** Aufträge ohne Freigabe: Verknüpfen und Lösen stehen gesperrt (`MeldungKarte`). */
  auftragZuordnenGesperrt?: boolean;
  /** Öffnet „Betroffene erfassen“ mit Bezug auf die Meldung (LLH-1567). */
  onPatientAnlegen?: (m: Meldung) => void;
  /** Personen ohne Freigabe oder Schreibrecht: „Patient anlegen“ gesperrt mit Grund. */
  patientAnlegenGesperrt?: boolean;
  /** Personen ohne Freigabe: „Patient anlegen“ gesperrt mit Grund, Verweise R-n nur als Text. */
  personenGesperrt?: boolean;
  /**
   * Grund der zuletzt abgelehnten Karten-Aktion je Meldung (`grund` aus `useZeilenFehler`). Jede
   * Karte bekommt nur ihren Grund, ein stabiles Objekt: die übrigen bleiben gemerkt (LFH-1077).
   */
  kartenFehler?: (meldungId: number) => ZeilenGrund | null;
  /** Übernahme der Einheit einer Meldung (LLH-1075); `null` für Karten ohne offene Übernahme. */
  uebernahme?: (m: Meldung) => ReactNode;
}

/** Meldungs-Liste: je Meldung eine MeldungKarte. */
export default function MeldungListe({
  meldungen,
  ansicht = 'offen',
  einsatzId,
  darfSchreiben,
  darfKorrigieren,
  ohneLagemeldungsart,
  mitglieder,
  highlightId,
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
  auftragGesperrt,
  auftragZuordnenGesperrt,
  onPatientAnlegen,
  patientAnlegenGesperrt,
  personenGesperrt,
  kartenFehler,
  uebernahme,
  leerTitel = 'Keine Meldungen',
}: MeldungListeProps) {
  if (meldungen.length === 0) return <SeitenLeer titel={leerTitel} />;
  return (
    <>
      {meldungen.map((m) => (
        <MeldungKarte
          key={m.id}
          meldung={m}
          ansicht={ansicht}
          einsatzId={einsatzId}
          darfSchreiben={darfSchreiben}
          darfKorrigieren={darfKorrigieren ? darfKorrigieren(m) : darfSchreiben}
          ohneLagemeldungsart={ohneLagemeldungsart}
          mitglieder={mitglieder}
          hervorgehoben={m.id === highlightId}
          onStatus={onStatus}
          onZuweisen={onZuweisen}
          onLagerelevant={onLagerelevant}
          onBestaetigen={onBestaetigen}
          onAuftragErteilen={onAuftragErteilen}
          onAuftragVerknuepfen={onAuftragVerknuepfen}
          onAuftragLoesen={onAuftragLoesen}
          onKorrigieren={onKorrigieren}
          vonOptionen={vonOptionen}
          funktionsOptionen={funktionsOptionen}
          onAusDerLage={onAusDerLage}
          auftragGesperrt={auftragGesperrt}
          auftragZuordnenGesperrt={auftragZuordnenGesperrt}
          onPatientAnlegen={onPatientAnlegen}
          patientAnlegenGesperrt={patientAnlegenGesperrt}
          personenGesperrt={personenGesperrt}
          fehlerGrund={kartenFehler?.(m.id) ?? null}
          uebernahme={uebernahme?.(m) ?? null}
        />
      ))}
    </>
  );
}
