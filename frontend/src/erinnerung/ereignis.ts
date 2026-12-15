/**
 * Fensterereignis der Sprungpalette (LLH-2312): sie lebt über dem Einsatzrahmen und öffnet den
 * Dialog „Neue Erinnerung“ darüber. `detail.einsatzId` muss der Einsatz des Rahmens sein. Eigene
 * Datei, damit die Palette den Dialog nicht mitlädt.
 */
export const ERINNERUNG_ANLEGEN_EVENT = 'lfh:erinnerung-anlegen';
