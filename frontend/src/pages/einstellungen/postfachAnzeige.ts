import type { AlarmMeldungArt, AlarmOrt, PostfachProfil } from '../../api/types';

// Anbindung „Postfach (IMAP)“ (LLH-1195, Design-Doc
// `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`): Wörter und reine
// Helfer für Einstellungen und „Beispielmail prüfen“.

/** Code der Art, wie `crates/lifeline-fachmodule/src/adapter/postfach/art.rs` `CODE`. */
export const POSTFACH = 'postfach';

/** Größte Mail, wie `crates/lifeline-fachmodule/src/adapter/postfach/mail.rs` `MAIL_MAX` (2 MiB). */
export const POSTFACH_MAIL_MAX = 2 * 1024 * 1024;

/** Wortgleich mit der Server-Absage (`routes::adapter_postfach`). */
export const POSTFACH_MAIL_ZU_GROSS = 'Die Mail ist zu groß.';

/** Klartext des Profils. Exhaustiv: ein neuer Wert bricht hier den Typecheck. */
export const POSTFACH_PROFIL_TEXT: Record<PostfachProfil, string> = {
  freitext: 'Freitext',
  normalform: 'Anhang Normalform (JSON)',
  fireboard: 'Anhang Fireboard (XML/JSON)',
  fe2: 'Anhang FE2 (JSON)',
};

/** Die Profile in der Reihenfolge der Auswahl. */
export const POSTFACH_PROFILE: readonly PostfachProfil[] = [
  'freitext',
  'normalform',
  'fireboard',
  'fe2',
];

/** Klartext der Meldungsart einer erkannten Depesche. */
export const MELDUNG_ART_TEXT: Record<AlarmMeldungArt, string> = {
  neu: 'Alarm',
  nachtrag: 'Nachtrag',
  abbruch: 'Abbruch',
  abschluss: 'Abschluss',
};

/**
 * Einstellungsfelder einer Art, die eine feste Auswahl haben; der Server führt sie als Text
 * (`FeldTyp::Text`) und prüft den Wert selbst. `undefined`, wenn das Feld frei ist.
 */
export function auswahlVon(
  art: string,
  feld: string,
): { value: string; label: string }[] | undefined {
  if (art === POSTFACH && feld === 'profil') {
    return POSTFACH_PROFILE.map((p) => ({ value: p, label: POSTFACH_PROFIL_TEXT[p] }));
  }
  // Rückmeldungen und Verfügbarkeit aus Divera zählen (LLH-2739), Vorgabe aus.
  if (art === 'divera' && feld === 'zaehlen') {
    return [
      { value: 'aus', label: 'Aus' },
      { value: 'an', label: 'An' },
    ];
  }
  return undefined;
}

/** Was ein leeres Auswahlfeld bedeutet; `undefined`, wenn es keine Vorgabe gibt. */
export function auswahlVorgabe(art: string, feld: string): string | undefined {
  return art === 'divera' && feld === 'zaehlen' ? 'aus' : undefined;
}

/** Anzeigewert eines Auswahlfelds: das Wort der Auswahl, sonst der gespeicherte Wert. */
export function auswahlText(art: string, feld: string, wert: string): string {
  return auswahlVon(art, feld)?.find((o) => o.value === wert)?.label ?? wert;
}

/**
 * Felder des Freitext-Profils (`freitext_*`): nur sichtbar, wenn das Profil Freitext ist oder
 * keins gesetzt ist.
 */
export function isFreitextFeld(feld: string): boolean {
  return feld.startsWith('freitext_');
}

/** Ort einer erkannten Depesche in einer Zeile: freier Text, sonst Straße, PLZ und Gemeinde. */
export function ortZeile(ort: AlarmOrt): string | null {
  const strasse = [ort.strasse, ort.hausnummer].filter((t) => t?.trim()).join(' ');
  const gemeinde = [ort.plz, ort.gemeinde].filter((t) => t?.trim()).join(' ');
  const teile = [strasse, gemeinde].filter(Boolean);
  if (teile.length > 0) return teile.join(', ');
  return ort.text?.trim() || null;
}

/** Bytes als Base64 (für eine Mail-Datei, die 8-Bit-Inhalt tragen darf). */
export function base64Von(bytes: Uint8Array): string {
  let binaer = '';
  const block = 0x8000;
  for (let i = 0; i < bytes.length; i += block) {
    binaer += String.fromCharCode(...bytes.subarray(i, i + block));
  }
  return btoa(binaer);
}
