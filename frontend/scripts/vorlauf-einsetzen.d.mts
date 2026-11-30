/** Ausgabepfad des Vorlauf-Skripts im Build, gehasht unter `assets/` (LLH-2191). */
export function vorlaufAssetPfad(hashHex: string): string;

/** Setzt das Vorlauf-Skript direkt hinter `</title>` ein (LLH-2191). */
export function vorlaufEinsetzen(html: string, src: string): string;
