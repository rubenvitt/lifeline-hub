import type { EtbEintragAnzeige } from '../../api/types';
import type { AbgelehnterEintrag, AusstehenderEintrag } from '../../offline/queue';

/** Ein Eintrag, wie der Server ihn liefert; Nummer und Kennung sind gleich. */
export const eintrag = (nr: number, teil: Partial<EtbEintragAnzeige> = {}): EtbEintragAnzeige => ({
  id: nr,
  lfd_nr: nr,
  client_id: `c-${nr}`,
  typ: 'meldung',
  von: 'Deichwache Nord',
  an: 'Einsatzleitung',
  meldeweg: 'funk',
  inhalt: `Text ${nr}`,
  erfasser_id: 3,
  erfasser_name: 'Vitt',
  erfasser_funktion: 'S2',
  ereigniszeit: '2026-01-01 11:00:00',
  received_at: '2026-01-01 11:00:00',
  folgeauftraege: [],
  berichtigt_durch: [],
  einheiten: [],
  anhaenge: [],
  ...teil,
});

export const system = (nr: number, teil: Partial<EtbEintragAnzeige> = {}): EtbEintragAnzeige =>
  eintrag(nr, { typ: 'system', von: 'System', an: 'System', client_id: undefined, ...teil });

export const vorgemerkt = (id: number, client_id: string | undefined): AusstehenderEintrag => ({
  id,
  benutzer_id: 1,
  einsatz_id: 7,
  eintrag: { typ: 'meldung', inhalt: `Vorgemerkt ${id}`, von: 'EL', an: 'UA 1', client_id },
  erstellt_at: '2026-01-01 11:30:00',
});

export const abgelehnt = (id: number, client_id?: string): AbgelehnterEintrag => ({
  ...vorgemerkt(id, client_id),
  grund: 'Einsatz ist abgeschlossen',
  abgelehnt_at: '2026-01-01 11:31:00',
});
