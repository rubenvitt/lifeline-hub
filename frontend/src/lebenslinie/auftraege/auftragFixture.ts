import type { Auftrag, AuftragEmpfaenger, BefehlKopf } from '../../api/types';

/** Wer den Auftrag hat, noch ohne Quittung. */
export const empfaenger = (
  id: number,
  teil: Partial<AuftragEmpfaenger> = {},
): AuftragEmpfaenger => ({
  id,
  auftrag_id: 1,
  empfaenger_typ: 'einheit',
  einheit_id: id,
  snap_anzeige: `Trupp ${id}`,
  quittiert_at: null,
  ...teil,
});
export const QUITTIERT = { quittiert_at: '2026-01-01 10:04:00' } as const;

/** Ein gewöhnlicher Auftrag an einen Trupp, der noch nicht quittiert hat; Zeiten wie vom Server in UTC. */
export const auftrag = (id: number, teil: Partial<Auftrag> = {}): Auftrag => {
  const an = teil.empfaenger ?? [empfaenger(id)];
  return {
    id,
    einsatz_id: 7,
    lfd_nr: id,
    auftrag_text: `Auftragstext ${id}`,
    absicht: null,
    lage: null,
    ort: null,
    ort_lat: null,
    ort_lon: null,
    zeit: null,
    weg: null,
    mittel: null,
    verbindung: null,
    sicherheit: null,
    prioritaet: 'normal',
    richtung: 'intern',
    frist_at: null,
    erledigungsfrist_at: null,
    erteilt_at: '2026-01-01 10:00:00',
    in_arbeit_at: null,
    vollzug_status: 'offen',
    vollzogen_at: null,
    vollzogen_von_id: null,
    vollzugsmeldung: null,
    abgenommen_at: null,
    abgenommen_von_id: null,
    aufgehoben_at: null,
    aufgehoben_von_name: null,
    aufhebungsgrund: null,
    etb_anordnung_id: 5,
    quell_etb_eintrag_id: null,
    meldung_id: null,
    meldung_lfd_nr: null,
    // Jemand anders: Selbst Erteiltes zählt nicht als neu.
    erstellt_von_id: 3,
    erstellt_at: '2026-01-01 10:00:00',
    empfaenger_anzahl: an.length,
    quittiert_anzahl: an.filter((e) => e.quittiert_at).length,
    ist_ueberfaellig: false,
    quittierfrist_ueberschritten: false,
    erledigungsfrist_ueberschritten: false,
    bearbeitungsstatus: 'offen',
    berichtigbar: false,
    fristen_aenderbar: false,
    ...teil,
    empfaenger: an,
  } as Auftrag;
};

/** Quittiert, also läuft er. */
export const LAEUFT = { empfaenger: [empfaenger(1, QUITTIERT)] };
export const VOLLZOGEN = {
  bearbeitungsstatus: 'vollzogen',
  vollzug_status: 'vollzogen',
  vollzogen_at: '2026-01-01 10:30:00',
} as const;
export const ABGENOMMEN = {
  ...VOLLZOGEN,
  bearbeitungsstatus: 'abgenommen',
  abgenommen_at: '2026-01-01 10:40:00',
} as const;
export const AUFGEHOBEN = {
  bearbeitungsstatus: 'aufgehoben',
  aufgehoben_at: '2026-01-01 10:20:00',
  aufgehoben_von_name: 'M. Beispiel',
  aufhebungsgrund: 'Lage hat sich geändert',
} as const;

/** Ein freigegebener Befehl an zwei Abschnitte, noch ohne Quittung. */
export const befehl = (id: number, teil: Partial<BefehlKopf> = {}): BefehlKopf => ({
  id,
  einsatz_id: 7,
  vorlage: 'befehl_lad',
  titel: `Befehl ${id}`,
  version: 1,
  vorgaenger_id: null,
  status: 'freigegeben',
  zeitstand: '2026-01-01 09:50:00',
  ersteller_id: 3,
  ersteller_name: 'M. Beispiel',
  erstellt_at: '2026-01-01 09:40:00',
  freigegeben_at: '2026-01-01 10:00:00',
  is_quittierbar: true,
  verteiler: [
    {
      id: 1,
      empfaenger_typ: 'abschnitt',
      abschnitt_id: 1,
      snap_anzeige: 'Nord',
      quittiert_at: null,
    },
    {
      id: 2,
      empfaenger_typ: 'abschnitt',
      abschnitt_id: 2,
      snap_anzeige: 'Süd',
      quittiert_at: null,
    },
  ],
  ...teil,
});
export const ENTWURF = {
  status: 'entwurf',
  freigegeben_at: null,
  is_quittierbar: false,
} as const;
