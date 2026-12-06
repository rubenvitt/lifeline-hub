import { useCallback } from 'react';
import type { EmpfaengerTyp } from '../api/types';
import { istPfadGesperrt } from '../einsatz/modulRegistry';
import { useModulFreigaben } from '../einsatz/useSprungSperre';
import { useGeraetDarf } from '../geraet/geraetSicht';
import {
  einheitDetailPfad,
  einsatzabschnittePfad,
  einsatzkraftPfad,
  fahrzeugePfad,
} from '../routing/deeplinks';

/**
 * Was ein Empfänger zum Verlinken braucht: der Empfänger eines Auftrags (`AuftragEmpfaenger`) und
 * ein Verteiler-Eintrag an Befehl und Lagebericht (`VerteilerEintrag`, nur Abschnitt, Einheit,
 * Funktion und extern) erfüllen es beide.
 */
export interface EmpfaengerVerweis {
  empfaenger_typ: EmpfaengerTyp;
  einheit_id?: number | null;
  abschnitt_id?: number | null;
  fahrzeug_id?: number | null;
  person_id?: number | null;
}

/**
 * Ansicht eines Empfängers (LLH-2275, „Eine Verknüpfung steht an beiden Enden“): Einheit,
 * Abschnitt (Zeilenmarke), Fahrzeug (Zeilenmarke) und Person (Einsatzkraft, `einsatz_personal.id`).
 * Funktion und externer Empfänger haben keine Ansicht, ein gelöschtes Ziel (`… ON DELETE SET
 * NULL`) auch nicht: dann `null`, der Name bleibt Text.
 */
export function empfaengerPfad(einsatzId: number, e: EmpfaengerVerweis): string | null {
  switch (e.empfaenger_typ) {
    case 'einheit':
      return e.einheit_id != null ? einheitDetailPfad(einsatzId, e.einheit_id) : null;
    case 'abschnitt':
      return e.abschnitt_id != null
        ? einsatzabschnittePfad(einsatzId, { abschnitt: e.abschnitt_id })
        : null;
    case 'fahrzeug':
      return e.fahrzeug_id != null ? fahrzeugePfad(einsatzId, { fahrzeug: e.fahrzeug_id }) : null;
    case 'person':
      return e.person_id != null ? einsatzkraftPfad(einsatzId, e.person_id) : null;
    default:
      return null;
  }
}

/**
 * {@link empfaengerPfad} mit den Sperren der Sitzung (LLH-2437): ein Name führt nur in ein
 * freigegebenes Modul (`istPfadGesperrt`, unbekannte Freigabe heißt offen), und an einem
 * gekoppelten Gerät nirgendwohin, denn jede Empfängeransicht liegt dort in einem fremden Modul
 * (`geraet/AGENTS.md`, „Vorhandene Flächen statt eigener Seiten“). Geteilt von Auftrag, Befehl
 * und Verteiler, damit keine Fläche eine Sperre vergisst.
 */
export function useEmpfaengerPfad(einsatzId: number): (e: EmpfaengerVerweis) => string | null {
  const freigaben = useModulFreigaben(einsatzId);
  const darfSpringen = useGeraetDarf()('fremde-module');
  return useCallback(
    (e: EmpfaengerVerweis) => {
      if (!darfSpringen) return null;
      const pfad = empfaengerPfad(einsatzId, e);
      return pfad != null && !istPfadGesperrt(pfad, freigaben) ? pfad : null;
    },
    [einsatzId, freigaben, darfSpringen],
  );
}
