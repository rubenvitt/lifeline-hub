import { serverJetztMs } from '../../offline/serveruhr';
import type { Meldung, ReportSuggestion } from '../../api/types';

/** Eine gewöhnliche, neue Meldung an die Einsatzleitung; Zeiten wie vom Server in UTC. */
export const meldung = (id: number, teil: Partial<Meldung> = {}): Meldung => ({
  id,
  einsatz_id: 7,
  lfd_nr: 100 + id,
  absender: `Trupp ${id}`,
  empfaenger: 'EL',
  meldeweg: 'funk',
  inhalt: `Wortlaut ${id}`,
  meldungsart: 'lagemeldung',
  prioritaet: 'normal',
  richtung: 'intern',
  status: 'neu',
  bearbeiter_id: null,
  bearbeiter_name: null,
  lagerelevant: false,
  ereigniszeit: '2026-01-01 10:00:00',
  eingang_at: '2026-01-01 10:01:00',
  etb_meldung_id: id,
  auftrag_id: null,
  is_auftrag_aufgehoben: false,
  is_auftrag_verknuepft: false,
  // Jemand anders: Selbst Erfasstes zählt nicht als neu.
  erfasst_von_id: 3,
  erstellt_at: '2026-01-01 10:01:00',
  ist_offen: true,
  erledigt_at: null,
  bestaetigung_pflicht: false,
  bestaetigung_frist_at: null,
  eskaliert: false,
  bestaetigt_at: null,
  bestaetigt_von_id: null,
  bestaetigt_von_name: null,
  ist_bestaetigt: false,
  ist_ueberfaellig: false,
  ...teil,
});

export const SOFORT = { meldungsart: 'sofortmeldung', prioritaet: 'sofort' } as const;
export const BESTAETIGT = { bestaetigung_pflicht: true, ist_bestaetigt: true } as const;
export const IN_ARBEIT = {
  status: 'in_bearbeitung',
  bearbeiter_id: 3,
  bearbeiter_name: 'M. Beispiel',
} as const;
/** Bei der Person, die in den Tests angemeldet ist. */
export const BEI_MIR = {
  status: 'in_bearbeitung',
  bearbeiter_id: 1,
  bearbeiter_name: 'Nutzer',
} as const;
export const PFLICHT_OFFEN = {
  ...SOFORT,
  bestaetigung_pflicht: true,
  bestaetigung_frist_at: '2099-01-01 10:10:00',
} as const;
/** Aus ihr wurde ein Auftrag, niemand hat sie selbst übernommen. */
export const MIT_AUFTRAG = { status: 'in_bearbeitung', auftrag_id: 40 } as const;
export const erledigt = (um: string) =>
  ({ status: 'erledigt', ist_offen: false, erledigt_at: `2026-01-01 ${um}:00` }) as const;

/** Ein Zeitpunkt vor so vielen Minuten, wie ihn der Server schreibt. Ein Eingang verfällt nach der Uhr. */
export const vor = (minuten: number): string =>
  new Date(serverJetztMs() - minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

/** Ein ungeprüfter Eingang von einer Mesh-Brücke. */
export const vorschlag = (id: number, teil: Partial<ReportSuggestion> = {}): ReportSuggestion => ({
  id,
  text: `Funktext ${id}`,
  source: {
    adapter: 'meshtastic',
    sender_id: `!a1b2c3d${id}`,
    sender_name: `Nord-${id}`,
    signed: false,
  },
  sent_at: vor(30 - id),
  received_at: vor(29 - id),
  access: { id: 'zugang-1', name: 'Brücke Nord' },
  ...teil,
});
