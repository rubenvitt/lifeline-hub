import type { BenoetigteRolle, EinsatzRolle, OrgRolle, SystemRolle } from '../api/types';
import type { EinsatzRecht, ModulStufe } from './rechte';

/**
 * Das Rollen-Vokabular (LLH-1818, `frontend/AGENTS.md`, „Begriffe“): EINE Quelle für den Namen
 * jeder Rolle und die Zeile, was sie darf. Zugriff, Modulsperre, Benutzerverwaltung, Gründe
 * „Nur Ansicht · …“, Zugangsprotokoll und Benutzermenü lesen hier; ein Wächter
 * (`rollenVokabular.guard.test.ts`) verbietet Rollennamen als Literal anderswo.
 *
 * Die `Record`s über die Wire-Typen brechen den Build, sobald der Typ-Codegen eine Rolle ergänzt
 * (so kam „Mitarbeit“ hinzu, LLH-1817), statt still den Rohwert zu zeigen.
 *
 * Darf-Zeilen nennen den Umfang in wenigen Wörtern, nie die Bedienung (benannte Ausnahme in
 * „Texte: zeigen statt erklären“); höchstens 90 Zeichen (LLH-2281: Platz für eine Aufzählung von
 * Rollennamen wie bei „Führung im Einsatz“).
 */
export interface RollenBegriff {
  /** Der Name, überall gleich. */
  name: string;
  /** Was die Rolle darf, als zweite Zeile in der aufgeklappten Rollenauswahl. */
  darf: string;
}

/**
 * Rolle im Einsatz (Reiter „Zugriff“). Reihenfolge = Rang, Einsatzverwaltung zuerst.
 *
 * Die oberste Stufe heißt „Einsatzverwaltung“, nicht „Einsatzleitung“ (LLH-2281): „Einsatzleitung“
 * und „Einsatzleiter“ meinen nur die Person bzw. Führungsfunktion EL, die den Einsatz führt. Der
 * Wire-Wert bleibt `einsatzleitung`.
 */
export const EINSATZ_ROLLE: Record<EinsatzRolle, RollenBegriff> = {
  einsatzleitung: {
    name: 'Einsatzverwaltung',
    darf: 'schreibt überall, verwaltet Zugriff und Geräte',
  },
  fuehrungspersonal: {
    name: 'Führungspersonal',
    darf: 'schreibt in Modulen, Kopfdaten und Einstellungen',
  },
  mitarbeit: {
    name: 'Mitarbeit',
    darf: 'erfasst Meldungen, Chat, ETB-Einträge und Dateien im Eingang, ändert sonst nichts',
  },
  beobachter: { name: 'Beobachter', darf: 'liest nur' },
};

/**
 * Namen der Rechte auf den Einsatz (LLH-2282, Entwurf §1, Katalog in `crates/lifeline-einsatz/src/einsatz/recht.rs`):
 * Gründe „Nur Ansicht“ nennen das fehlende Recht statt einer Rolle, weil eine eigene Rolle jede
 * Mischung tragen kann. Der `Record` bricht den Build, sobald `einsatz/rechte.ts` ein Recht ergänzt.
 */
export const EINSATZ_RECHT: Record<EinsatzRecht, string> = {
  'incident:edit': 'Kopfdaten und Einstellungen',
  'incident:modules': 'Module ein- und ausblenden',
  'incident:members': 'Zugriff verwalten',
  'incident:devices': 'Geräte koppeln',
  'incident:helpers': 'Helfer einladen und bestätigen',
  'incident:sharing': 'Freigaben nach außen',
  'incident:close': 'Einsatz abschließen und wieder öffnen',
  'incident:retention': 'Fristen',
  'incident:archive_read': 'Nach Ablauf der Lesefrist lesen',
  'incident:privacy': 'Personendaten-Protokolle und Exporte',
  'incident:leadership': 'Zur Führung gehören',
  'incident:command': 'Führung übergeben und übernehmen',
  'incident:exercise': 'Übung leiten',
};

/**
 * Gruppen des Rechtekatalogs (Schlüssel `PermissionGroup.key`, `katalog()` in
 * `crates/lifeline-einsatz/src/einsatz/recht.rs`): Kopf der Matrix bzw. Knoten im Rechtebaum der Seite „Einsatzrollen“.
 */
export const RECHTE_GRUPPE: Record<string, string> = {
  module: 'Module',
  incident_admin: 'Einsatz verwalten',
  closing_privacy: 'Abschluss und Datenschutz',
  leadership: 'Führung',
  exercise: 'Übung',
};

/** Spalten der Matrix: Lesen, Erfassen, Schreiben (Lesen ist seit LLH-2526 ein Recht). */
export const MODUL_STUFE_NAME: Record<ModulStufe, string> = {
  read: 'Lesen',
  record: 'Erfassen',
  write: 'Schreiben',
};

/** Wer ein Recht auf den Einsatz trägt, als Satzteil: „wer „Zugriff verwalten“ darf“. Für Texte,
 *  die früher eine Rolle nannten (LLH-2282): eine eigene Rolle kann jedes Recht tragen. */
export function werDarf(recht: EinsatzRecht): string {
  return `wer „${EINSATZ_RECHT[recht]}“ darf`;
}

/** Grund „Nur Ansicht“, wenn ein Recht auf den Einsatz fehlt: „ohne Recht „Geräte koppeln““. */
export function ohneRecht(recht: EinsatzRecht): string {
  return `ohne Recht „${EINSATZ_RECHT[recht]}“`;
}

/**
 * Grund „Nur Ansicht“, wenn das Modulrecht fehlt: „ohne Schreibrecht in Lagekarte“; ohne Modul
 * (Gate über alle Module) „ohne Schreibrecht“. `modulName` kommt aus der Modul-Registry.
 */
export function ohneModulRecht(modulName: string | null, stufe: ModulStufe = 'write'): string {
  const wort = stufe === 'write' ? 'Schreibrecht' : 'Erfassungsrecht';
  return modulName ? `ohne ${wort} in ${modulName}` : `ohne ${wort}`;
}

/** Grund „Nur Ansicht“ für wer im Modul erfasst, aber nicht schreibt (LLH-1817, LLH-2282). */
export const NUR_ERFASSEN = 'nur erfassen';

/** Rolle in der Organisation (Benutzerverwaltung). */
export const ORG_ROLLE: Record<OrgRolle, RollenBegriff> = {
  keine: { name: 'Keine', darf: 'nur Einsätze, in die sie aufgenommen ist' },
  fuehrungskraft: {
    name: 'Führungskraft der Organisation',
    darf: 'legt Einsätze an, liest jeden Einsatz der Organisation',
  },
};

/** Rolle in der Verwaltung (Benutzerverwaltung). */
export const SYSTEM_ROLLE: Record<SystemRolle, RollenBegriff> = {
  keiner: { name: 'Keine', darf: 'keine Verwaltung' },
  admin: {
    name: 'System-Admin',
    darf: 'verwaltet Benutzer, Stammdaten, Einstellungen, liest Einsätze der Organisation',
  },
};

/** Grund „Nur Ansicht“ für Verwaltungsflächen (`components/nurAnsicht.ts` reicht ihn weiter). */
export const NUR_ADMIN = `nur ${SYSTEM_ROLLE.admin.name}`;

/**
 * Grund „Nur Ansicht“ für Flächen, die für den ganzen Server gelten (LLH-2222, ADR-0135): Karten-Registry,
 * Anmeldewege. Der Betreiber wird beim Serverstart festgelegt, nicht in der Benutzerverwaltung.
 */
export const NUR_BETREIBER = 'nur Betreiber';

/**
 * Stufe der Modulsperre, von offen nach eng; `frei` steht für „keine Stufe“ (Wire: `null`). Die
 * Darf-Zeile nennt, wer das Modul öffnet (Spec `modul-freigabe`, Archiv: „Führung im Einsatz“
 * zählt das Recht „Zur Führung gehören“ mit, „Führungskraft der Organisation“ nur die Org-Rolle).
 */
export const MODUL_STUFE: Record<BenoetigteRolle | 'frei', RollenBegriff> = {
  frei: { name: 'Frei (alle)', darf: 'alle, die den Einsatz sehen' },
  einsatzfuehrung: {
    name: 'Führung im Einsatz',
    darf: `alle mit „${EINSATZ_RECHT['incident:leadership']}“, Führungskraft der Organisation, System-Admin`,
  },
  fuehrungskraft: {
    name: 'Führungskraft der Organisation',
    darf: 'nur Führungskraft der Organisation und System-Admin',
  },
  admin: { name: 'System-Admin', darf: 'nur System-Admin' },
};

/** Feldnamen: wo die Rolle gilt. */
export const ROLLE_IM_EINSATZ_FELD = 'Rolle im Einsatz';
export const ROLLE_IN_ORG_FELD = 'Rolle in der Organisation';
export const ROLLE_IN_VERWALTUNG_FELD = 'Rolle in der Verwaltung';

/** Der System-Admin der Organisation, der der Einsatz gehört (ersetzt „Org-Admin“). */
export const SYSTEM_ADMIN_DER_ORG = `${SYSTEM_ROLLE.admin.name} der Organisation`;

/** Ein Konto ohne Rolle in Verwaltung und Organisation. */
export const KEINE_ROLLE = 'Keine Rolle';

/** Die Namen der gesetzten Rollen eines Kontos, System-Admin zuerst; ohne Rolle „Keine Rolle“. */
export function kontoRollenNamen(konto: {
  system_rolle: SystemRolle;
  org_rolle: OrgRolle;
}): string[] {
  const namen: string[] = [];
  if (konto.system_rolle === 'admin') namen.push(SYSTEM_ROLLE.admin.name);
  if (konto.org_rolle === 'fuehrungskraft') namen.push(ORG_ROLLE.fuehrungskraft.name);
  return namen.length > 0 ? namen : [KEINE_ROLLE];
}
