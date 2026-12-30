import type { AdminAktion, AnmeldeEreignis, Anmeldeweg, ZugangsAngaben } from '../api/types';
import { scopeText } from '../api/anbindungen';
import {
  EINSATZ_RECHT,
  EINSATZ_ROLLE,
  ORG_ROLLE,
  ROLLE_IN_ORG_FELD,
  ROLLE_IN_VERWALTUNG_FELD,
  SYSTEM_ROLLE,
  type RollenBegriff,
} from '../einsatz/rollenVokabular';

/**
 * Wortlaut des Zugangsprotokolls (LFH-1097). Exhaustive `Record`s: ein neuer Wert im Backend
 * bricht hier den Typecheck, statt still als Rohwert zu erscheinen. Ereignis und Aktion sind
 * Kategorien, kein Status: sie stehen als Wort, ohne Farbe (`frontend/AGENTS.md`, Farbachsen).
 */

export const EREIGNIS_TEXT: Record<AnmeldeEreignis, string> = {
  login_ok: 'Anmeldung',
  login_fehlgeschlagen: 'Anmeldung fehlgeschlagen',
  logout: 'Abmeldung',
  passwort_geaendert: 'Passwort geändert',
  passwort_wechsel_abgewiesen: 'Passwortwechsel abgewiesen',
  sitzung_beendet: 'Sitzung beendet',
  zweitfaktor_aktiviert: 'Zweitfaktor aktiviert',
  zweitfaktor_einrichtung_abgewiesen: 'Zweitfaktor-Einrichtung abgewiesen',
  passkey_registriert: 'Passkey registriert',
  passkey_entfernt: 'Passkey entfernt',
  bestaetigung_abgewiesen: 'Bestätigung abgewiesen',
};

export const AKTION_TEXT: Record<AdminAktion, string> = {
  benutzer_angelegt: 'Konto angelegt',
  benutzer_deaktiviert: 'Konto deaktiviert',
  benutzer_reaktiviert: 'Konto reaktiviert',
  rolle_geaendert: 'Rolle geändert',
  zweitfaktor_zurueckgesetzt: 'Zweitfaktor zurückgesetzt',
  anmeldeweg_aktiviert: 'Anmeldeweg aktiviert',
  anmeldeweg_deaktiviert: 'Anmeldeweg deaktiviert',
  sitzung_beendet: 'Sitzung beendet',
  einmalpasswort_vergeben: 'Einmalpasswort vergeben',
  lesezugang_angelegt: 'Lagemonitor-Zugang angelegt',
  lesezugang_widerrufen: 'Lagemonitor-Zugang widerrufen',
  instanz_code_ausgestellt: 'Kopplungscode ausgestellt',
  instanz_code_eingeloest: 'Kopplungscode eingelöst',
  instanz_zertifikat_gewechselt: 'Zertifikat der Gegenstelle gewechselt',
  instanz_adresse_geaendert: 'Adresse der Gegenstelle geändert',
  instanz_gekoppelt: 'Instanz gekoppelt',
  instanz_kopplung_widerrufen: 'Instanzkopplung widerrufen',
  instanz_kopplung_vom_gegenueber_widerrufen: 'Instanzkopplung vom Gegenüber widerrufen',
  unterschrift_registriert: 'Unterschriftsschlüssel registriert',
  unterschrift_gegengezeichnet: 'Unterschriftsschlüssel gegengezeichnet',
  unterschrift_widerrufen: 'Unterschriftsschlüssel widerrufen',
  unterschrift_abgelehnt: 'Unterschriftsschlüssel abgelehnt',
  unterschrift_bestaetigt: 'Unterschriftsschlüssel bestätigt',
  unterschrift_zurueckgewiesen: 'Unterschriftsschlüssel zurückgewiesen',
  instanz_elw_verloren: 'ELW als verloren gemeldet',
  fuehrung_notuebernahme: 'Notübernahme der Führung',
  fuehrung_verworfen: 'Ungültige Übernahme verworfen',
  fuehrung_widerspruch: 'Notübernahme widersprochen',
  archiv_schluessel_eingetragen: 'Archiv-Schlüssel eingetragen',
  archiv_schluessel_geprueft: 'Archiv-Schlüssel geprüft',
  archiv_schluessel_entfernt: 'Archiv-Schlüssel entfernt',
  archiv_heruntergeladen: 'Archiv heruntergeladen',
  archiv_eingespielt: 'Archiv eingespielt',
  archiv_person_geschwaerzt: 'Person im Archiv geschwärzt',
  archiv_durchsucht: 'Archiv durchsucht',
  archiv_umgeschluesselt: 'Archiv umgeschlüsselt',
  maschinenzugang_angelegt: 'Anbindung angelegt',
  maschinenzugang_code_ausgestellt: 'Anbindungscode ausgestellt',
  maschinenzugang_schluessel_gebunden: 'Schlüssel einer Anbindung gebunden',
  maschinenzugang_geaendert: 'Anbindung geändert',
  maschinenzugang_widerrufen: 'Anbindung widerrufen',
  einwurf_zugang_angelegt: 'Einwurf-Zugang angelegt',
  einwurf_zugang_schluessel_gewechselt: 'Schlüssel eines Einwurf-Zugangs gewechselt',
  einwurf_zugang_widerrufen: 'Einwurf-Zugang widerrufen',
  einwurf_zugang_profil_geaendert: 'Profil eines Einwurf-Zugangs geändert',
  einwurf_zugang_freigabe_vermerkt: 'Freigabe des Aufgabenträgers vermerkt',
  einwurf_zugang_freigabe_entfernt: 'Freigabe des Aufgabenträgers entfernt',
  einwurf_zugang_probealarm: 'Probealarm ausgelöst',
  einsatzvorschlag_angenommen: 'Einsatz aus Einsatzvorschlag angelegt',
  einsatzvorschlag_verknuepft: 'Einsatzvorschlag mit Einsatz verknüpft',
  einsatzvorschlag_verworfen: 'Einsatzvorschlag verworfen',
  maschinenzugang_webhook_angelegt: 'Webhook eingerichtet',
  maschinenzugang_webhook_geaendert: 'Webhook geändert',
  maschinenzugang_webhook_entfernt: 'Webhook entfernt',
  maschinenzugang_webhook_wieder_aufgenommen: 'Webhook wieder aufgenommen',
  maschinenzugang_webhook_lan_erlaubt: 'Webhook: Ziel im lokalen Netz erlaubt',
  maschinenzugang_webhook_lan_entzogen: 'Webhook: Ziel im lokalen Netz nicht mehr erlaubt',
  maschinenzugang_webhook_pin_gesetzt: 'Webhook: Fingerabdruck hinterlegt',
  maschinenzugang_webhook_pin_entfernt: 'Webhook: Fingerabdruck entfernt',
  maschinenzugang_webhook_zertifikat_abgerufen: 'Webhook: Zertifikat vom Ziel abgerufen',
  adapter_angelegt: 'Adapter angelegt',
  adapter_geaendert: 'Adapter geändert',
  adapter_geloescht: 'Adapter gelöscht',
  adapter_geheimnis_gesetzt: 'Geheimnis eines Adapters gesetzt',
  adapter_geheimnis_entfernt: 'Geheimnis eines Adapters entfernt',
  adapter_lan_erlaubt: 'Adapter: Ziel im lokalen Netz erlaubt',
  adapter_lan_entzogen: 'Adapter: Ziel im lokalen Netz nicht mehr erlaubt',
  adapter_angehalten: 'Adapter angehalten',
  adapter_fortgesetzt: 'Adapter fortgesetzt',
  adapter_freigabe_vermerkt: 'Freigabe des Aufgabenträgers an einer Anbindung vermerkt',
  adapter_freigabe_entfernt: 'Freigabe des Aufgabenträgers an einer Anbindung entfernt',
  adapter_webhook_erzeugt: 'Webhook-Adresse einer Anbindung erzeugt',
  adapter_webhook_entfernt: 'Webhook-Adresse einer Anbindung entfernt',
  fremdebenen_lan_erlaubt: 'Fremdebenen: Ziele im lokalen Netz erlaubt',
  fremdebenen_lan_entzogen: 'Fremdebenen: Ziele im lokalen Netz nicht mehr erlaubt',
  ortung_eingeschaltet: 'Ortung im Einsatz eingeschaltet',
  ortung_ausgeschaltet: 'Ortung im Einsatz ausgeschaltet',
  ortung_personen_eingeschaltet: 'Ortung von Personen eingeschaltet',
  ortung_personen_ausgeschaltet: 'Ortung von Personen ausgeschaltet',
  aufbewahrung_frist_geaendert: 'Aufbewahrungs-Dauer geändert',
  skelett_frist_geaendert: 'Skelett-Frist geändert',
  nachbereitung_frist_geaendert: 'Nachbereitung geändert',
  sicherung_heruntergeladen: 'Sicherung heruntergeladen',
  einsatzleitung_bestimmt: `${EINSATZ_ROLLE.einsatzleitung.name} bestimmt`,
  passkeys_entfernt: 'Passkeys entfernt',
  helfergeraet_einladung_angelegt: 'Helfergeräte: Org-QR angelegt',
  helfergeraet_einladung_widerrufen: 'Helfergeräte: Org-QR widerrufen',
  helfergeraet_freigeschaltet: 'Helfergerät freigeschaltet',
  helfergeraet_abgelehnt: 'Antrag eines Helfergeräts abgelehnt',
  helfergeraet_gesperrt: 'Helfergerät gesperrt',
  helfergeraet_entsperrt: 'Helfergerät entsperrt',
  helfergeraet_entfernt: 'Helfergerät entfernt',
  helfergruppe_angelegt: 'Helfergruppe angelegt',
  helfergruppe_umbenannt: 'Helfergruppe umbenannt',
  helfergruppe_geloescht: 'Helfergruppe gelöscht',
  helfergeraet_gruppen_gesetzt: 'Gruppen eines Helfergeräts gesetzt',
  einsatzrolle_angelegt: 'Einsatzrolle angelegt',
  einsatzrolle_geaendert: 'Einsatzrolle geändert',
  einsatzrolle_geloescht: 'Einsatzrolle gelöscht',
  einsatzrolle_bestaetigt: 'Neue Rechte der Einsatzrolle bestätigt',
  instanz_identitaet_erneuert: 'Instanzidentität erneuert',
  konto_verknuepft: 'Konto mit dem Hub verknüpft',
  konto_umbenannt: 'Konto umbenannt',
};

/**
 * Aktionen, deren Ziel ein Name ist und kein Anmeldeweg: Lagemonitor-Zugang (LLH-1484, die
 * Bezeichnung), Instanzkopplung und Unterschriftsschlüssel (LLH-1490, Instanz bzw. Inhaber),
 * Führung je Einsatz (LLH-1491, die Gegenstelle), Archiv (LLH-1494, Bezeichnung des Schlüssels
 * bzw. Einsatzkennung), Anbindung eines Fremdsystems (LLH-1652, ihr Name), Einwurf-Zugang
 * (LLH-1654, sein Name), Adapter (LLH-2017, sein Name), Sicherung (LLH-2187, Dateiname),
 * Helfergerät (LLH-2391, „Helfergerät #<id>“ bzw. „Org-QR“), Helfergruppe (LLH-2573,
 * „Helfergruppe #<id>“), Einsatzrolle (LLH-2282, ihr Name).
 */
export function hasNamensziel(aktion: AdminAktion): boolean {
  return (
    aktion === 'lesezugang_angelegt' ||
    aktion === 'lesezugang_widerrufen' ||
    aktion.startsWith('instanz_') ||
    aktion.startsWith('unterschrift_') ||
    aktion.startsWith('fuehrung_') ||
    aktion.startsWith('archiv_') ||
    aktion.startsWith('maschinenzugang_') ||
    aktion.startsWith('einwurf_zugang_') ||
    aktion.startsWith('einsatzvorschlag_') ||
    aktion.startsWith('adapter_') ||
    aktion === 'sicherung_heruntergeladen' ||
    aktion.startsWith('helfergeraet_') ||
    aktion.startsWith('helfergruppe_') ||
    aktion.startsWith('einsatzrolle_')
  );
}

/**
 * Anmeldewege nach ihrer id (`auth::provider::Anmeldeweg`, LFH-1152). Exhaustiv wie Ereignis und
 * Aktion: ein neuer Weg im Backend bricht hier den Typecheck. `unbekannt` trägt eine Abmeldung
 * aus einer Sitzung, die sich ihren Weg nicht gemerkt hat.
 */
export const ANMELDEWEG_TEXT: Record<Anmeldeweg, string> = {
  passwort: 'Passwort',
  oidc: 'SSO',
  webauthn: 'Passkey',
  dev: 'Entwicklung',
  totp: 'Zweiter Faktor',
  geraetecode: 'Gerätecode',
  systembrowser: 'Lifeline-App',
  unbekannt: '—',
};

/** Klartext eines Anmeldewegs; auch das Ziel der Admin-Spur ist eine solche id. Fremdes: „—“. */
export function anmeldewegText(id: string): string {
  return Object.prototype.hasOwnProperty.call(ANMELDEWEG_TEXT, id)
    ? ANMELDEWEG_TEXT[id as Anmeldeweg]
    : ANMELDEWEG_TEXT.unbekannt;
}

/**
 * Rollen der Angaben einer Zugangsänderung (LFH-1152), beschriftet wie der Benutzer-Dialog aus dem
 * Rollen-Vokabular (LLH-1818): „Rolle in der Verwaltung: Keine, Rolle in der Organisation: Keine“
 * bei der Anlage, „Rolle in der Organisation: Keine → Führungskraft der Organisation“ beim Wechsel.
 * `undefined`, wenn die Angaben keine Rolle tragen.
 */
export function rollenText(a: ZugangsAngaben): string | undefined {
  const teile: string[] = [];
  const rolle = <R extends string>(
    feld: string,
    text: Record<R, RollenBegriff>,
    vorher: R | null | undefined,
    nachher: R | null | undefined,
  ) => {
    if (nachher == null) return;
    teile.push(`${feld}: ${vorher == null ? '' : `${text[vorher].name} → `}${text[nachher].name}`);
  };
  rolle(ROLLE_IN_VERWALTUNG_FELD, SYSTEM_ROLLE, a.system_rolle_vorher, a.system_rolle);
  rolle(ROLLE_IN_ORG_FELD, ORG_ROLLE, a.org_rolle_vorher, a.org_rolle);
  return teile.length > 0 ? teile.join(', ') : undefined;
}

/**
 * Wechsel einer Frist der Org (LLH-2140) in Tagen: „3650 → 365 Tage“, „keine → 365 Tage“ beim
 * ersten Setzen, „365 Tage → keine“ beim Leeren. `undefined`, wenn die Angaben keine Tage tragen.
 */
export function fristText(a: ZugangsAngaben): string | undefined {
  const vorher = a.tage_vorher ?? null;
  const nachher = a.tage ?? null;
  const tage = (n: number) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
  if (nachher == null) return vorher == null ? undefined : `${tage(vorher)} → keine`;
  return `${vorher ?? 'keine'} → ${tage(nachher)}`;
}

/**
 * Angaben der Instanzkopplung und der Unterschriftsschlüssel (LLH-1490): Gegenstelle mit Org,
 * Fingerabdruck, Adresse, bei `unterschrift_abgelehnt` der Grund, bei `instanz_elw_verloren` die
 * Zahl der Konten, beim Archiv-Abruf der Block und beim Einmalpasswort für einen Admin unter Passkey-Pflicht die entfernten
 * Passkeys, dazu die dabei beendeten Anmeldungen. `undefined`, wenn keine dieser Angaben steht.
 */
export function instanzText(a: ZugangsAngaben): string | undefined {
  const teile = [
    a.fremde_org ? `Org dort: ${a.fremde_org}` : null,
    a.fingerabdruck ? `Fingerabdruck ${a.fingerabdruck}` : null,
    // Schlüsselwechsel einer Anbindung (LLH-1652): der abgelöste Schlüssel.
    a.fingerabdruck_vorher ? `vorher ${a.fingerabdruck_vorher}` : null,
    // Rechte einer Anbindung (LLH-1652), bei einer Änderung vorher → nachher.
    a.scopes
      ? `Rechte: ${a.scopes_vorher ? `${a.scopes_vorher.map(scopeText).join(', ')} → ` : ''}${a.scopes.map(scopeText).join(', ')}`
      : null,
    a.adresse ?? null,
    // Adapter (LLH-2017): Code der Art und der Platz eines Geheimnisses, nie sein Wert.
    a.adapter_art ? `Art: ${a.adapter_art}` : null,
    a.platz ? `Geheimnis: ${a.platz}` : null,
    // Webhook einer Anbindung (LLH-1656) oder Adapter: nur der Host des Ziels.
    a.host ? `Ziel: ${a.host}` : null,
    a.grund ? `Grund: ${a.grund}` : null,
    // „ELW verloren“ (LLH-1493): Konten, deren Passwort und zweiter Faktor ungültig wurden.
    a.anzahl != null ? `${a.anzahl} ${a.anzahl === 1 ? 'Konto' : 'Konten'} gesperrt` : null,
    // Archiv-Abruf (LLH-1494): der heruntergeladene Block.
    a.block != null ? `Block ${a.block}` : null,
    // Einmalpasswort unter Passkey-Pflicht oder Notfallbefehl (LLH-1493).
    a.passkeys_entfernt != null
      ? `${a.passkeys_entfernt} ${a.passkeys_entfernt === 1 ? 'Passkey' : 'Passkeys'} entfernt`
      : null,
    // Passkeys eines Kontos entfernt (LLH-2174): die mit beendeten Anmeldungen, falls es welche gab.
    a.sitzungen_beendet
      ? `${a.sitzungen_beendet} ${a.sitzungen_beendet === 1 ? 'Anmeldung' : 'Anmeldungen'} beendet`
      : null,
  ].filter((t): t is string => t != null);
  return teile.length > 0 ? teile.join(' · ') : undefined;
}

/**
 * Einsätze einer Zugangsänderung: beim bestätigten Deaktivieren der letzten aktiven Person, die
 * den Zugriff verwalten darf (LLH-2247; seit LLH-2282 nach dem Recht) im Stand dieses Moments,
 * „Letzte Person mit „Zugriff verwalten“ in: #12 Hochwasser“; beim Notweg (LLH-2283,
 * `einsatzleitung_bestimmt`) der Einsatz, „Einsatz: #12 Hochwasser“. `undefined` ohne Einsatz.
 */
export function einsatzleitungText(a: ZugangsAngaben, aktion?: string | null): string | undefined {
  if (!a.einsaetze?.length) return undefined;
  const liste = a.einsaetze.map((e) => `#${e.id} ${e.name}`).join(', ');
  if (aktion === 'einsatzleitung_bestimmt') return `Einsatz: ${liste}`;
  return `Letzte Person mit „${EINSATZ_RECHT['incident:members']}“ in: ${liste}`;
}

/**
 * Name einer Helfergruppe (LLH-2573): „Name: Sanität“, beim Umbenennen „Name: Sanität →
 * Sanitäter“. `undefined`, wenn die Angaben keinen Namen tragen.
 */
export function nameText(a: ZugangsAngaben): string | undefined {
  if (a.name == null) return undefined;
  return `Name: ${a.name_vorher == null ? '' : `${a.name_vorher} → `}${a.name}`;
}

/**
 * Detail einer Zugangsänderung ohne Rollen und Sitzung: der Name einer Helfergruppe, der
 * Fristwechsel, die Einsätze und die Gegenstelle zusammen. Am Spiegel trägt eine vom Hub übernommene Frist beides (LLH-2161), etwa
 * „3650 → 365 Tage · Org dort: DRK KV“. `undefined`, wenn keins davon steht.
 */
export function aenderungText(a: ZugangsAngaben, aktion?: string | null): string | undefined {
  const teile = [nameText(a), fristText(a), einsatzleitungText(a, aktion), instanzText(a)].filter(
    (t): t is string => t != null,
  );
  return teile.length > 0 ? teile.join(' · ') : undefined;
}

export function istEreignis(wert: string | null): wert is AnmeldeEreignis {
  return wert != null && Object.prototype.hasOwnProperty.call(EREIGNIS_TEXT, wert);
}

export function istAktion(wert: string | null): wert is AdminAktion {
  return wert != null && Object.prototype.hasOwnProperty.call(AKTION_TEXT, wert);
}
