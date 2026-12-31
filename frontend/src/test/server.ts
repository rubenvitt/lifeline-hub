import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { SitzungsBenutzer } from '../auth/identitaet';
import { freigabenFixture } from './fixtures';
import { mitgelieferteRollen } from './rechte';
import { PZC_LISTEN } from './pzcListen';

/** `/api/auth/me` mit einem angemeldeten Benutzer — für `server.use(...)`. */
export function meHandler(benutzer: SitzungsBenutzer) {
  return http.get('/api/auth/me', () => HttpResponse.json(benutzer));
}

/**
 * Geteilte MSW-Server-Instanz; Handler werden pro Test via server.use() gesetzt.
 *
 * Die Default-Handler überleben `server.resetHandlers()`. `renderMitProviders` rendert einen
 * `<AuthProvider>`, der `/api/auth/me` abruft: 401 → anonym. Tests mit konkretem Benutzer
 * überschreiben per `server.use(http.get('/api/auth/me', …))`.
 */
export const server = setupServer(
  http.get('/api/auth/me', () => new HttpResponse(null, { status: 401 })),
  /**
   * Präferenzen des angemeldeten Benutzers — leeres Fach als Default. `CommandPaletteProvider`
   * fragt sie app-weit beim Mount ab; ohne Default bräuchte jede Testfläche mit angemeldetem
   * Benutzer den Handler. `{ eintraege: {} }` ist der echte Vorgabezustand des Servers.
   */
  http.get('/api/user-settings', () => HttpResponse.json({ eintraege: {} })),
  /**
   * Offene Benachrichtigungen — keine als Default. Jede Zentrale (Einsatz- und Org-Layout) reicht
   * beim Mount nach (design.md D5); Tests mit Benachrichtigungen überschreiben per `server.use()`.
   */
  http.get('/api/notifications', () => HttpResponse.json([])),
  /**
   * Helfergeräte der Org (LLH-2393) — keine als Default. Die Verwaltung fragt sie für die Menüzahl
   * „beantragt“ beim Mount ab; Tests mit Geräten überschreiben per `server.use()`.
   */
  http.get('/api/helper-devices', () => HttpResponse.json([])),
  /**
   * Fassungen der Fernmeldepläne (LLH-2604) — keine als Default. Kommunikationsplan, Funkplan und
   * Skizze fragen sie beim Mount ab; Tests mit Fassungen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/staff/comms-editions', () => HttpResponse.json([])),
  /**
   * Eigene Zeichenbegriffe der Org (LLH-2579) — keine als Default. Die Lagekarte und die
   * Schnellwahl fragen sie beim Mount ab; Tests mit Begriffen überschreiben per `server.use()`.
   */
  http.get('/api/symbol-terms', () => HttpResponse.json([])),
  /**
   * Halter des letzten Unterschriftsschlüssels (LLH-1605) — keiner als Default. Die
   * Benutzerverwaltung fragt sie für ihre Warnung beim Mount ab; Tests mit Halter überschreiben.
   */
  http.get('/api/admin/instance/last-keys', () => HttpResponse.json([])),
  /**
   * Adapter der Org (LLH-2018) — keine Art, kein Adapter als Default, der Stand jedes Servers bis
   * zur ersten produktiven Art. Die Seite Anbindungen fragt sie beim Mount ab; Tests mit Adaptern
   * überschreiben per `server.use()`.
   */
  http.get('/api/admin/adapter', () =>
    HttpResponse.json({ adapter: [], arten: [], speicher: 'bereit' }),
  ),
  /**
   * Verlauf der Eingänge eines Einsatzes (LLH-1143) — leer als Default. Der Knopf „Eingänge“ im
   * Einsatz-Rahmen fragt ihn beim Mount ab; Tests mit Einträgen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/notifications', () =>
    HttpResponse.json({ eintraege: [], ungelesen: 0 }),
  ),
  http.post('/api/incidents/:id/notifications/read', () => new HttpResponse(null, { status: 204 })),
  /**
   * Offene Alarme und laufende Übernahmen (Lebenslinie) — keine als Default. Der neue Rahmen fragt
   * sie beim Mount ab; Tests mit Alarmen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/alarms', () =>
    HttpResponse.json({ entries: [], total: 0, unseen: 0 }),
  ),
  http.get('/api/incidents/:id/takeovers', () => HttpResponse.json([])),
  /**
   * Zeitlinie des neuen Rahmens: keine Einträge, keine Termine als Default. Sie fragt auf jeder Seite
   * des Einsatzes; Tests mit Marken überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/tasks', () => HttpResponse.json([])),
  http.get('/api/incidents/:id/reminders', () => HttpResponse.json([])),
  http.get('/api/incidents/:id/reliefs', () => HttpResponse.json([])),
  http.get('/api/incidents/:id/gauges', () => HttpResponse.json([])),
  http.get('/api/incidents/:id/etb/timeline', ({ request }) =>
    HttpResponse.json({
      from: new URL(request.url).searchParams.get('from')!.slice(0, 19).replace('T', ' '),
      step_minutes: 5,
      counts: [],
    }),
  ),
  /**
   * Eigene Führungsstelle (LFH-849/LFH-1181) — nicht erfasst als Default, der echte Zustand eines
   * neuen Einsatzes. Checkliste, Organigramm und Lagekarte lesen sie mit; Tests mit Angaben
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/command-post', () =>
    HttpResponse.json({ art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] }),
  ),
  /**
   * Programmpunkte der Veranstaltung (LLH-1570) — keine als Default. Überblick und Einsatzdaten
   * lesen sie mit; Tests mit Ablauf überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:id/agenda-items', () => HttpResponse.json([])),
  /**
   * Katalog-Sprechgruppen mit gleichnamiger Einsatz-Sprechgruppe (LLH-1645) — keine als Default.
   * Der Sprechgruppen-Tab fragt sie für Admins mit ab; Tests mit Paaren überschreiben.
   */
  http.get('/api/talk-groups/also-local', () => HttpResponse.json([])),
  /**
   * Versionsstand der Instanz — „nichts Neues" als Default (Lesestand gleich laufende Version,
   * also keine Hinweiskarte und kein Punkt). Tests der Neuigkeiten überschreiben per `server.use()`.
   */
  http.get('/api/release-notes', () =>
    HttpResponse.json({ laufend: '1.0.0-alpha.106', gelesen_bis: '1.0.0-alpha.106' }),
  ),
  http.post('/api/release-notes/read', () =>
    HttpResponse.json({ laufend: '1.0.0-alpha.106', gelesen_bis: '1.0.0-alpha.106' }),
  ),
  /**
   * Eigene Sitzungen (LFH-1092) — nur die aktuelle als Default (echter Zustand einer frischen
   * Anmeldung). Das Profil fragt sie beim Mount ab; Tests der Liste überschreiben per
   * `server.use()`.
   */
  http.get('/api/auth/sessions', () =>
    HttpResponse.json([
      {
        kennung: '0'.repeat(32),
        angemeldet_at: '2026-10-09 08:00:00',
        zuletzt_gesehen_at: '2026-10-09 08:00:00',
        aktuell: true,
      },
    ]),
  ),
  /**
   * Eigene ETB-Lesemarke — „nichts Neues" als Default (echter Serverzustand); die ETB-Seite
   * fragt sie beim Mount ab. Tests des Banners überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/etb/read-marker', () =>
    HttpResponse.json({ neue_anzahl: 0 }),
  ),
  /**
   * Modulzähler des Navigationsrahmens — `{}` als Default („kein gezähltes Modul erlaubt", ein
   * echter Serverzustand). Tests der Zähler überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/module-counts', () => HttpResponse.json({})),
  // PZC-Listen (LLH-2549): Fachdaten aus dem Binary, auf jedem Server da. Die Einstellungsseiten
  // bieten sie zur Wahl; ein Test mit anderen Listen überschreibt per `server.use`.
  http.get('/api/pzc-lists', () => HttpResponse.json(PZC_LISTEN)),
  // Herkunft der Stammdaten (LLH-1493): ohne Kopplung keine Quelle, nichts gesperrt. Jeder
  // Stammdaten-Reiter fragt sie ab; ein Test mit Hub-Zeilen überschreibt per `server.use`.
  http.get('/api/instance/master-data/origin', () =>
    HttpResponse.json({ vom_hub: {}, admins_ohne_passkey: [] }),
  ),
  /**
   * Stammdaten-Quellen des Vorschlagsfelds (LLH-1144, `stammdaten/vorschlagsquellen.ts`) —
   * leere Kataloge als Default. Die ETB-Erfassung und die Meldungsseiten fragen Fahrzeuge im
   * Dienst und externe Stellen für Von/An bzw. Absender/Empfänger ab; Tests mit Vorschlägen
   * überschreiben per `server.use()`.
   */
  http.get('/api/vehicles', () => HttpResponse.json([])),
  /**
   * Fahrzeuge im Einsatz — keine als Default. Das ETB fragt sie für Von/An ab und lädt sie nach
   * einem eigenen Eintrag neu; kam die Antwort erst nach dem Test, lief sie ohne Handler in den
   * nächsten und stellte ihn auf „offline“ (LLH-1412). Tests mit Fahrzeugen überschreiben per
   * `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/vehicles', () => HttpResponse.json([])),
  http.get('/api/external-agencies', () => HttpResponse.json([])),
  http.get('/api/external-agencies/channels', () => HttpResponse.json([])),
  /**
   * Aufbewahrung je Datenkategorie (LFH-749) — alle drei Kategorien ohne eigene Frist und ohne
   * Org-Vorgabe als Default (echter Zustand eines aktiven Einsatzes ohne Vorgaben). Das
   * Frist-Paneel fragt sie ab; Tests der Kategorien überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/retention-categories', () =>
    HttpResponse.json([
      { kategorie: 'behandlung' },
      { kategorie: 'personenauskunft' },
      { kategorie: 'anhaenge' },
    ]),
  ),
  /**
   * Modulfreigaben (LFH-669) — jedes Modul sichtbar und frei als Default: der echte Zustand eines
   * Einsatzes ohne Overrides und ohne Org-Vorgaben. Rahmen und jede Seite, die Daten eines
   * fremden Moduls lädt, fragen sie ab; Tests mit Sperren überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/module-access', () => HttpResponse.json(freigabenFixture())),
  /**
   * Gefahrengebiete — leere Liste als Default (LFH-397). Der Rahmen fragt sie für die
   * Warnsperre des Helligkeitsreglers beim Mount ab (`einsatz/useAktiveWarnung.ts`); `[]`
   * ist ein echter Serverzustand (kein Gebiet, keine Warnung). Tests mit Gebieten
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/hazard-areas', () => HttpResponse.json([])),
  /**
   * Schichtmodelle der Organisation (LLH-1122) — keine als Default, der echte Zustand einer
   * Organisation ohne Stammdaten dazu. Die Einsatzanlage fragt sie für die Zeile „Schichtmodell“
   * ab; Tests mit Modellen überschreiben per `server.use()`.
   */
  http.get('/api/shift-models', () => HttpResponse.json([])),
  /**
   * Einsatz-Vorlagen der Organisation (LLH-1375) — keine als Default. Anlegedialog und
   * Stichwort-Katalog fragen sie ab; Tests mit Vorlagen überschreiben per `server.use()`.
   */
  http.get('/api/incident-templates', () => HttpResponse.json([])),
  /**
   * Einsatzvorschläge aus Alarmmeldungen (LLH-1192) — keiner als Default. „Einsätze“ fragt sie für
   * Anlegeberechtigte ab; Tests mit Vorschlägen überschreiben per `server.use()`.
   */
  http.get('/api/incident-suggestions', () => HttpResponse.json({ items: [] })),
  /**
   * Personalverfügbarkeit und Alarmrückmeldungen aus Divera (LLH-2739) — keine als Default, so
   * wie ohne Adapter mit eingeschalteter Zählung.
   */
  http.get('/api/availability', () => HttpResponse.json({ items: [] })),
  http.get('/api/incidents/:einsatzId/alarm-responses', () => HttpResponse.json([])),
  /**
   * Stand der Lagebesprechung (LLH-1111) — noch keine abgehalten als Default, der echte Zustand
   * eines neuen Einsatzes. ETB und Lagemeldungen fragen ihn für „Seit letzter Lagebesprechung“
   * beim Mount ab; ohne Handler scheiterte der Abruf an der Leitung und die Seite stünde kurz auf
   * „offline“ (LLH-1412). Tests mit Besprechung überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/briefing', () =>
    HttpResponse.json({ anzahl_lagebesprechungen: 0 }),
  ),
  /**
   * Dokumentenablage — leere Liste als Default (LFH-743). Die ETB-Seite fragt sie mit Freigabe
   * `dokumente` beim Mount ab, um Dokumente mit ETB-Bezug am Eintrag zu zeigen; `[]` ist ein
   * echter Serverzustand. Tests mit Dokumenten überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/documents', () => HttpResponse.json([])),
  /**
   * Dokumenten-Eingang — leer, Instanz ohne HTTPS als Default (LLH-2292). Die Dokumente-Seite
   * fragt ihn für Führung und Mitarbeit ab. Tests mit Eingängen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/document-inbox', () =>
    HttpResponse.json({ items: [], qr_ready: false }),
  ),
  /**
   * Wetter — „kein Ort" als Default (LFH-663). Der Rahmen fragt es für Modulzähler und
   * Unwetterhinweis ab (`einsatz/useModulZaehler.ts`, `wetter/useUnwetterHinweis.ts`); „kein
   * Ort" ist ein echter Serverzustand ohne Zahl und ohne Hinweis. Tests mit Warnungen
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/weather', () =>
    HttpResponse.json({
      warnungen: { zustand: 'kein_ort' },
      vorhersage: { zustand: 'kein_ort' },
    }),
  ),
  /**
   * Stammdaten der eigenen Organisation ohne Logo als Default; der Druckkopf fragt sie beim
   * Mount ab.
   */
  http.get('/api/organization', () =>
    HttpResponse.json({ id: 1, name: 'Testorganisation', tz_organisation: null }),
  ),
  /**
   * Kräfte-Zeitachse (LFH-552) — „keine Ereignisse" als Default, ein echter Serverzustand.
   * Meldebild, Einheit-Detail und Personal-Seite fragen sie beim Mount ab; Tests mit Perioden
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/units/timeline', () => HttpResponse.json([])),
  http.get('/api/incidents/:einsatzId/personnel/timeline', () => HttpResponse.json([])),
  /**
   * Helferstunden (LLH-2115): niemand mit Zeitachse. Das Paneel fragt sie auf der Seite
   * „Einsatzdaten“ nach dem Abschluss ab; Tests mit Zeilen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/personnel/volunteer-hours', () =>
    HttpResponse.json({
      closed_at: '2026-12-01 18:00:00',
      minutes: 0,
      persons: [],
      without_timeline: 0,
    }),
  ),
  // Grenzwerte der Einstufung (LLH-730): die Vorgaben des Schichtplans, wie ohne eigenen Wert.
  http.get('/api/incidents/:einsatzId/:modul/timeline/limits', () =>
    HttpResponse.json({
      max_dienst_minuten: 720,
      min_ruhe_minuten: 480,
      max_dienst_eigen: false,
      min_ruhe_eigen: false,
    }),
  ),
  http.get('/api/incidents/:einsatzId/:modul/:kraftId/timeline', () =>
    HttpResponse.json({ ereignisse: [], perioden: [] }),
  ),
  /**
   * Helfer der Einsatzleitung (Helfer-App) — keine Einladung, kein Helfer als Default. Geräte-Sektion
   * und Einsatzkopf (Hinweis auf wartende Helfer) fragen sie für die Einsatzleitung beim Mount ab.
   */
  http.get('/api/incidents/:einsatzId/helpers', () => HttpResponse.json({ helpers: [] })),
  // Helfer-Alarm (LLH-2567): ohne Alarm.
  http.get('/api/incidents/:einsatzId/helper-alarms', () => HttpResponse.json([])),
  /**
   * Org-Einstellungen: 403 als Default — der echte Zustand für Rollen ohne Leserecht. Der
   * `OrgAnzeigeProvider` (LFH-692) fragt sie außerhalb eines Einsatzes ab („Einsatz anlegen“,
   * Archivakte) und bleibt dann bei der Browserzone. Tests mit Zone überschreiben per
   * `server.use()`.
   */
  http.get('/api/org-settings', () =>
    HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 }),
  ),
  /**
   * Einsatz-Einstellungen: 403 als Default. Die Archivakte (LFH-692) fragt sie für ihre
   * Anzeigezone ab und fällt ohne Leserecht auf die Org-Zone zurück; Tests mit Einstellungen
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/settings', () =>
    HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
  ),
  /**
   * Demo-Daten: 404 als Default — der echte Zustand ohne `--demo-daten`, aus dem das Frontend
   * „nicht freigeschaltet“ liest. Einsatzliste und Verwaltung fragen ihn für jeden System-Admin ab.
   */
  http.get('/api/demo-data', () => HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 })),
  /**
   * Archiv einspielen (LLH-1711): verfügbar als Default, wie an einer Installation ohne Kopplung,
   * bei der sich eine andere meldet. Tests des Hubs überschreiben per `server.use()`.
   */
  http.get('/api/admin/archive/import', () => HttpResponse.json({ verfuegbar: true })),
  /**
   * Datenträgerprüfung (LFH-1100): alles verschlüsselt als Default, damit die Verwaltung keine
   * Warnleiste zeigt. Tests der Warnung überschreiben per `server.use()`.
   */
  http.get('/api/system/storage', () =>
    HttpResponse.json({
      gesamt: 'verschluesselt',
      warnung: false,
      extern_zugesichert: false,
      geprueft_um: '2026-10-09 12:00:00',
      orte: [{ art: 'datenbank', pfad: '/var/lib/lifeline', wert: 'verschluesselt' }],
    }),
  ),
  /**
   * Funktionskatalog (LFH-549) — leer als Default; Empfängerfelder und ETB-Vorschläge fragen ihn
   * beim Mount ab. Tests mit Katalog überschreiben per `server.use()` oder ersetzen den Hook.
   */
  http.get('/api/command-roles', () => HttpResponse.json([])),
  /**
   * Einsatzrollen der Organisation (LLH-2282) — die vier mitgelieferten als Default; die
   * Rollenauswahl im Reiter „Zugriff“ liest sie. Tests mit eigenen Rollen überschreiben per
   * `server.use()`.
   */
  http.get('/api/incident-roles', () => HttpResponse.json(mitgelieferteRollen())),
  /**
   * Mitglieder eines Einsatzes — leer als Default. Die Erwähnungsvorschläge im Chat-Eingabefeld
   * fragen sie beim Mount ab; ohne Handler scheitert der Abruf an der Leitung, und die Seite
   * steht auf „offline“. Tests mit Mitgliedern überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/members', () => HttpResponse.json([])),
  /**
   * Stab eines Einsatzes — 403 als Default: der echte Zustand ohne Stab-Freigabe, aus dem die
   * Vorschläge „keine Besetzung lesbar“ machen. Tests des Stabs überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/stab', () =>
    HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 }),
  ),
  /**
   * Abschnitte, Einheiten und externe Stellen — leer als Default. Der Verteiler im Entwurf von
   * Befehl und Lagebericht (LLH-1172) fragt sie als Optionen ab; Tests mit Optionen überschreiben
   * per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/sectors', () => HttpResponse.json([])),
  http.get('/api/incidents/:einsatzId/units', () => HttpResponse.json([])),
  /**
   * Bereitstellungsräume — leer als Default, ein echter Serverzustand. Die Lagekarte fragt sie mit
   * Freigabe `bereitstellungsraeume` ab (Ebene „Bereitstellungsräume", LLH-1107); Tests mit Räumen
   * überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/staging-areas', () => HttpResponse.json([])),
  /**
   * Erwartete Kräfte eines Raums aus Nachforderungen (LLH-1387) — keine als Default. Der Dialog
   * „Eintreffen buchen“ fragt sie beim Öffnen ab; Tests mit Nachforderungen überschreiben per
   * `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/staging-areas/:brId/expected', () => HttpResponse.json([])),
  /**
   * Nachforderungen des Einsatzes — keine als Default. Die BR-Detailseite fragt sie für „Erwartet
   * aus Nachforderungen“ ab (LLH-2412), die BR-Liste für die Spalte „Erwartet“; Tests mit
   * Nachforderungen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/resource-requests', () => HttpResponse.json([])),
  /**
   * Stamm-Treffer eines Raums (LLH-1300) — keine als Default. Der Dialog „Eintreffen buchen“ fragt
   * sie ab drei Zeichen ab; Tests mit Vorlagen überschreiben per `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/staging-areas/:brId/master-data-matches', () =>
    HttpResponse.json([]),
  ),
  /**
   * Tiere — leer als Default. Die Lagekarte fragt sie mit Freigabe `tiere` ab (Ebene „Tiere",
   * LLH-1123, seit LLH-2492 aus der Marker-Route); Tests mit Tieren überschreiben per
   * `server.use()`.
   */
  http.get('/api/incidents/:einsatzId/animals', () => HttpResponse.json([])),
  http.get('/api/incidents/:einsatzId/animals/marker', () => HttpResponse.json([])),
  http.get('/api/external-agencies', () => HttpResponse.json([])),
);
