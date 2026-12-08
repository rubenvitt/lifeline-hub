// Nicht aus `components/nurAnsicht`: die e2e-Specs laden dieses Modul in Node (s. dort).
import { EINSATZ_RECHT, NUR_ADMIN, SYSTEM_ROLLE } from '../einsatz/rollenVokabular';

/**
 * EIN Grund für alle Verwaltungssektionen (LFH-346, Befund M45): wer ohne Admin-Rolle eine
 * Sektion öffnet, erfährt, woran es liegt.
 *
 * Der Grund ist der ZWEITE KANAL zur Sperre (WCAG 1.4.1): „ausgegraut" allein ist eine Farbe
 * und nennt keinen Grund. Dass die Werte nur zu lesen sind, sagt die Marke „Nur Ansicht“ des
 * `RechteHinweis` (LFH-1078) — kein Satz „zum Nachlesen“.
 *
 * Eine Konstante statt elf Formulierungen: eine abweichende Fassung fiele niemandem auf, weil
 * jede Sektion für sich plausibel aussieht.
 */
export const STAMMDATEN_RECHTE_TEXT = NUR_ADMIN;

/**
 * Gesperrte Rechteänderungen (LFH-966): der Grund steht SICHTBAR neben der gesperrten Aktion,
 * nicht erst im Fehler des Servers. Wenige Wörter, kein Satz (`frontend/AGENTS.md`, „Texte:
 * zeigen statt erklären“): was fehlt, zeigt der gesperrte Knopf.
 */
/**
 * Zugriff eines Einsatzes: die einzige aktive Person, die den Zugriff verwalten darf (Server: 409,
 * `routes/einsatz.rs`). Seit LLH-2282 nach dem Recht, nicht nach der Rolle; der Name der Konstante
 * folgt dem Wire-Grund `letzte_einsatzleitung`.
 */
export const LETZTE_EINSATZLEITUNG_TEXT = `Gesperrt: letzte Person mit „${EINSATZ_RECHT['incident:members']}“`;
/**
 * Benutzerverwaltung: der Grund steht im Aktionsmenü der Zeile („Deaktivieren gesperrt: …“), wo
 * kein Grund unter den Eintrag passt; das Menü trägt die Zeile auf jeder Breite (LFH-1122).
 */
/** Das eigene Konto — Deaktivieren beendete die eigene Sitzung. */
export const EIGENES_KONTO = 'eigenes Konto';
/** Der letzte aktive Admin (Server: 409, `routes/benutzer.rs`). */
export const LETZTER_ADMIN = `letzter aktiver ${SYSTEM_ROLLE.admin.name}`;

/**
 * „Einmalpasswort vergeben“ im Bearbeiten-Dialog (LFH-1121): der Server lehnt das eigene Konto
 * (422, das Passwort wechselt man im Profil) und ein SSO-Konto ohne lokales Passwort (422) ab.
 */
export const EIGENES_PASSWORT = 'Gesperrt: eigenes Konto, Passwort im Profil ändern';
export const SSO_KONTO = 'Gesperrt: meldet sich über SSO an';
