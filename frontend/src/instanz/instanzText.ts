import type {
  InstanzGefunden,
  InstanzKopplungAnzeige,
  InstanzSpiegelEinsatz,
  InstanzKopplungZustand,
  InstanzUebersicht,
  InstanzZertifikatZustand,
  UnterschriftSchluesselAnzeige,
  UnterschriftSchluesselZustand,
  KontoKonfliktAnzeige,
} from '../api/types';
import { ORG_ROLLE, SYSTEM_ROLLE } from '../einsatz/rollenVokabular';
import { fuehrungAusText, fuehrungNurDortText, fuehrungUnbekanntText } from './fuehrungText';

/**
 * Wortlaut der Seite „Instanzkopplung“ (LLH-1490). Exhaustive `Record`s: ein neuer Wert im Backend
 * bricht hier den Typecheck, statt als Rohwert zu erscheinen. Zustände stehen als Wort; Hinweise
 * nennen, was zu tun ist, in wenigen Wörtern.
 */

export const KOPPLUNG_ZUSTAND_TEXT: Record<InstanzKopplungZustand, string> = {
  angebahnt: 'wartet auf erste Meldung',
  aktiv: 'aktiv',
  widerrufen: 'widerrufen',
  vom_gegenueber_widerrufen: 'vom Gegenüber widerrufen',
};

export const SCHLUESSEL_ZUSTAND_TEXT: Record<UnterschriftSchluesselZustand, string> = {
  wartet_auf_gegenzeichnung: 'wartet auf Gegenzeichnung',
  wartet_auf_bestaetigung: 'wartet auf Bestätigung',
  gueltig: 'gültig',
  widerrufen: 'widerrufen',
  // Von einem Admin hier zurückgewiesen; „abgelehnt“ heißt in der Spur schon das automatische
  // Verwerfen eines Schlüssels ohne gültige Gegenzeichnung.
  abgelehnt: 'zurückgewiesen',
};

/** Ab dieser Abweichung der Uhren (Sekunden) steht ein Hinweis an der Kopplung. */
export const UHR_HINWEIS_AB_S = 120;

/** Richtung aus Sicht dieser Instanz, ohne Hub und ELW zu unterscheiden (Entscheidung 13). */
export function richtungText(k: InstanzKopplungAnzeige): string {
  return k.richtung === 'meldet_sich' ? 'diese Instanz meldet sich dort' : 'meldet sich hier';
}

/** Zustandszeile einer Kopplung: Zustand, zuletzt gesehen, Stand. Rein, für den Test exportiert. */
export function kopplungZustandZeile(
  k: InstanzKopplungAnzeige,
  zeit: (wert: string) => string,
): string {
  const teile: (string | null)[] = [
    KOPPLUNG_ZUSTAND_TEXT[k.zustand],
    k.zuletzt_gesehen_at ? `zuletzt gesehen ${zeit(k.zuletzt_gesehen_at)}` : 'noch nie gesehen',
    k.gegenueber_softwarestand ? `Stand ${k.gegenueber_softwarestand}` : null,
    `Org dort: ${k.org.fremde_org_name}`,
  ];
  return teile.filter(Boolean).join(' · ');
}

/** Zeile zur Stammdaten-Verteilung (LLH-1493): an der meldenden Seite der übernommene Stand, an der
 *  erreichten, an wie viele Konten Geheimnisse gingen. `null`, wenn es nichts zu sagen gibt. */
export function stammdatenZeile(k: InstanzKopplungAnzeige): string | null {
  const s = k.org.stammdaten;
  if (k.richtung === 'meldet_sich')
    return s.stand > 0 ? `Stammdaten übernommen bis Stand ${s.stand}` : null;
  if (s.konten_mit_geheimnis > 0) {
    return `Kontogeheimnisse dort: ${s.konten_mit_geheimnis} ${s.konten_mit_geheimnis === 1 ? 'Konto' : 'Konten'}`;
  }
  return null;
}

/** Ein Konto vom Hub, das wegen eines gleichnamigen Kontos hier nicht ankam (LLH-2489). */
export function kontoKonfliktText(k: Pick<KontoKonfliktAnzeige, 'benutzername'>): string {
  return `Konto „${k.benutzername}“ ist hier schon vergeben.`;
}

/** Rollen eines Kontos in einem Konflikt, etwa „System-Admin · Führungskraft der Organisation“;
 *  ohne Rolle „Keine“. Ein unbekannter Wert erscheint roh. */
export function kontoRollenText(k: { system_rolle: string; org_rolle: string }): string {
  const namen: string[] = [];
  if (k.system_rolle !== 'keiner') {
    namen.push(SYSTEM_ROLLE[k.system_rolle as keyof typeof SYSTEM_ROLLE]?.name ?? k.system_rolle);
  }
  if (k.org_rolle !== 'keine') {
    namen.push(ORG_ROLLE[k.org_rolle as keyof typeof ORG_ROLLE]?.name ?? k.org_rolle);
  }
  return namen.length > 0 ? namen.join(' · ') : 'Keine';
}

/** Folgesatz vor dem Verknüpfen (LLH-2489, ADR-0185): was sich am Konto ändert und was bleibt. */
export const VERKNUEPFEN_FOLGE =
  'Danach kommen Name, Rollen und Passwort vom Hub, Einsätze und Einträge bleiben. Die Sitzungen des Kontos enden.';

/** Schalterstand der Führung je Einsatz an einer Kopplung (LLH-2487); `null`, wenn beide Seiten
 *  gleich stehen oder hier aus und dort unbekannt. */
export function fuehrungSchalterZeile(
  k: Pick<InstanzKopplungAnzeige, 'gegenueber_name' | 'gegenueber_fuehrung_an'>,
  fuehrungHier: boolean,
): string | null {
  const dort = k.gegenueber_fuehrung_an;
  if (fuehrungHier && dort === false) return fuehrungAusText(k.gegenueber_name);
  if (!fuehrungHier && dort === true) return fuehrungNurDortText(k.gegenueber_name);
  if (fuehrungHier && dort == null) return fuehrungUnbekanntText(k.gegenueber_name);
  return null;
}

/** Hinweise, die an einer Kopplung stehen müssen; leer, wenn alles passt. `datentraegerBestaetigt`
 *  sagt, ob diese Instanz ihre Datenträgerverschlüsselung bestätigt hat (LLH-1493). `zeit` ist
 *  Pflicht (LLH-2086): ein Vorgabewert zeigte rohes UTC, und kein Test bemerkte ihn (ADR-0012). */
export function kopplungHinweise(
  k: InstanzKopplungAnzeige,
  datentraegerBestaetigt: boolean,
  zeit: (wert: string) => string,
  fuehrungHier: boolean,
): string[] {
  const aus: string[] = [];
  const aktiv = k.zustand === 'aktiv' && k.org.widerrufen_at == null;
  // LLH-2074: Der Hub meldet, dass das Push-Relais ihn sperrt; diese Instanz pusht Hub-Konten
  // trotzdem nicht selbst (die Geräte sind am Hub angemeldet). Nach einem Widerruf meldet niemand
  // mehr, der Wert wäre veraltet.
  if (aktiv && k.gegenueber_ios_push_gesperrt_seit != null) {
    aus.push(
      'iOS-Push an Hub-Konten kommt nicht an: das Push-Relais sperrt den Hub ' +
        `(seit ${zeit(k.gegenueber_ios_push_gesperrt_seit)})`,
    );
  }
  // Über eine Direktkopplung vor Ort gehen nie Geheimnisse (LLH-1497): dort kein Hinweis dazu.
  const geheimnisse = aktiv && k.art === 'standard';
  // Ohne bestätigte Plattenverschlüsselung kommen Konten ohne Passwort an (D6): hier sagen, warum.
  if (geheimnisse && k.richtung === 'meldet_sich' && !datentraegerBestaetigt) {
    aus.push('Geheimnisse nicht verteilt: Datenträgerverschlüsselung nicht bestätigt');
  }
  if (geheimnisse && k.richtung === 'wird_gemeldet' && !k.org.stammdaten.geheimnisse_verteilt) {
    aus.push(
      'Kontogeheimnisse gehen nicht hinaus: Datenträgerverschlüsselung dort nicht bestätigt',
    );
  }
  aus.push(...k.org.stammdaten.hinweise);
  // Meldet sich diese Instanz und ist widerrufen, meldet sie nur noch den Widerruf; ein Fehler
  // heißt dann, dass er noch nicht zugestellt ist (design.md D9, wird nachgestellt).
  if (k.zustand === 'widerrufen' && k.richtung === 'meldet_sich' && k.letzter_fehler) {
    aus.push('Widerruf noch nicht beim Gegenüber, wird nachgereicht');
  }
  if (
    k.art === 'vor_ort' &&
    k.gegenueber_protokoll != null &&
    k.gegenueber_protokoll < PROTOKOLL_FUEHRUNG_VOR_ORT
  ) {
    aus.push(`Führungswechsel vor Ort erst nach Update von ${k.gegenueber_name}`);
  }
  // LLH-2487: Die Führung je Einsatz wirkt nur mit dem Schalter an beiden Seiten. Unbekannt
  // (älterer Stand) zählt nur, wenn er hier an ist; ist er hier aus, wechselt ohnehin nichts.
  const fuehrungZeile = aktiv ? fuehrungSchalterZeile(k, fuehrungHier) : null;
  if (fuehrungZeile) aus.push(fuehrungZeile);
  if (k.protokoll === 'update_hier') aus.push('Update nötig: diese Instanz ist zu alt');
  if (k.protokoll === 'update_gegenueber') aus.push('Update nötig: das Gegenüber ist zu alt');
  if (k.uhr_abweichung_s != null && Math.abs(k.uhr_abweichung_s) > UHR_HINWEIS_AB_S) {
    aus.push(`Uhr weicht um ${Math.abs(k.uhr_abweichung_s)} s ab`);
  }
  if (k.letzter_fehler) aus.push(`Letzte Meldung: ${k.letzter_fehler}`);
  if (k.hinweis) aus.push(k.hinweis);
  // Abgleich der Einsätze (LLH-1492), etwa „Gegenüber spiegelt noch nicht (Update nötig).“
  if (k.spiegel.hinweis) aus.push(k.spiegel.hinweis);
  // LLH-1605: nachgelieferte Schlüssel warten auf einen Menschen hier; ohne gültigen eigenen
  // Schlüssel (etwa nach dem Deaktivieren des letzten Halters) hilft nur neues Koppeln.
  if (k.wartende_schluessel === 1) {
    aus.push('1 neuer Unterschriftsschlüssel wartet auf Bestätigung');
  } else if (k.wartende_schluessel > 1) {
    aus.push(`${k.wartende_schluessel} neue Unterschriftsschlüssel warten auf Bestätigung`);
  }
  if (k.ohne_gueltigen_schluessel) {
    aus.push('Kein gültiger Unterschriftsschlüssel mehr: Kopplung widerrufen und neu koppeln');
  }
  return aus;
}

/**
 * Zeile eines Einsatzes im Abgleich einer Kopplung (LLH-1492, Spec `einsatz-spiegel`, „Die Seite
 * Instanzkopplung zeigt den Abgleich“): ob hier gespiegelt oder von hier geliefert, Stand, letzter
 * Abgleich, beendet. Die Bezeichnung steht davor, der Hinweis darunter.
 */
export function spiegelEinsatzZeile(
  e: InstanzSpiegelEinsatz,
  zeit: (wert: string) => string,
): string {
  const teile: (string | null)[] = [
    e.gespiegelt ? 'hier gespiegelt' : 'von hier geliefert',
    `Stand ${e.stand}`,
    e.letzter_abgleich_at
      ? `letzter Abgleich ${zeit(e.letzter_abgleich_at)}`
      : 'noch kein Abgleich',
    e.beendet ? 'Abgleich beendet' : null,
  ];
  return teile.filter(Boolean).join(' · ');
}

/** Warum „Code ausstellen“ gesperrt ist; `undefined`, wenn es geht. */
export function codeAusstellenSperre(u: InstanzUebersicht): string | undefined {
  if (!u.passkeys_eingerichtet) return 'Passkeys sind an dieser Instanz nicht eingerichtet';
  if (!u.eigener_schluessel) return 'Erst einen eigenen Unterschriftsschlüssel registrieren';
  return undefined;
}

/** Warnung, wenn das Push-Relais diese Instanz sperrt (`ios_push_relais_gesperrt_seit`, LLH-2040);
 *  `seit` ist schon in der Anzeigezone formatiert. */
export function iosPushGesperrtText(seit: string): string {
  return (
    `iOS-Push: Das Relais nimmt diesen Server nicht an (gesperrt seit ${seit}). ` +
    'Bitte den Betreiber des Relais informieren.'
  );
}

/** Titel des Bands im Einsatz, wenn das Push-Relais einen Hub sperrt, über den die Hinweise des
 *  Einsatzes reisen (`ios_push_hub_gesperrt`, LLH-2074). */
export function iosPushHubBandTitel(hubName: string): string {
  return `iOS-Push über den Hub „${hubName}“ wird nicht zugestellt`;
}

/** Text dazu: seit wann, was nicht ankommt, was bleibt und wer die Sperre aufhebt; `seit` ist
 *  schon in der Anzeigezone formatiert. Den anderen Weg nennt kein Satz: dorthin führt der Sprung
 *  „Kommunikationsplan“ am Band (LLH-2433). */
export function iosPushHubBandText(seit: string): string {
  return (
    `Das Push-Relais sperrt den Hub seit ${seit}. Alarme erreichen iPhones von Hub-Konten nicht; ` +
    'Web Push und die offene App bleiben. Den Betreiber des Hubs informieren.'
  );
}

/** Grund, warum kein Code „vor Ort“ geht; sonst `undefined` (LLH-1497, design.md D3). */
export function codeVorOrtSperre(u: InstanzUebersicht): string | undefined {
  return (
    codeAusstellenSperre(u) ??
    (u.tls_eigen ? undefined : 'Eine Direktkopplung vor Ort braucht TLS an dieser Instanz (--tls)')
  );
}

/** Erklärung der Direktkopplung vor Ort, kurz (Knopf, Code-Dialog, Kopplung). */
export const VOR_ORT_ERKLAERUNG =
  'Direktkopplung vor Ort: zwei Instanzen im selben Netz lesen einander, stellen Anträge und ' +
  'geben die Führung gleichrangig weiter. Keine Stammdaten, keine Verwahrung.';

/** Ab dieser Protokollversion der Gegenstelle wechselt die Führung vor Ort (LLH-1678). */
export const PROTOKOLL_FUEHRUNG_VOR_ORT = 4;

/** Chip einer Direktkopplung. */
export const VOR_ORT_CHIP = 'vor Ort';

export const ZERTIFIKAT_TEXT: Record<InstanzZertifikatZustand, string> = {
  bestaetigt: 'Zertifikat bestätigt',
  passt_nicht: 'Zertifikat passt nicht: es geht nichts hinaus',
  gegenstelle_kennt_aelteres: 'Gegenstelle kennt ein älteres Zertifikat dieser Instanz',
};

/** Zeile zum beglaubigten Zertifikat einer Direktkopplung; `null` an einer Standardkopplung. */
export function zertifikatZeile(k: InstanzKopplungAnzeige): string | null {
  return k.zertifikat ? ZERTIFIKAT_TEXT[k.zertifikat] : null;
}

/** Ob das Zertifikat einer Kopplung Aufmerksamkeit braucht (Farbe der Zeile). */
export function zertifikatWarnt(k: InstanzKopplungAnzeige): boolean {
  return k.zertifikat != null && k.zertifikat !== 'bestaetigt';
}

/** Hinweis, wenn die LAN-Entdeckung hier nicht läuft (Spec `instanz-entdeckung`). */
export const LAN_AUS =
  'LAN-Entdeckung ist aus. Der Betreiber schaltet sie mit --lan-entdeckung (und --tls) ein; die ' +
  'Adresse lässt sich immer von Hand eingeben.';

/** Unter einer gekürzten Liste „Im Netz gefunden“ (LLH-2341). */
export const NICHT_ALLE_GEZEIGT = 'Nicht alle gezeigt';

/** Hinweis an einer Instanz, die aus mehr als einer Quelle angekündigt ist (LLH-2181). */
export const MEHRFACH_ANGEKUENDIGT = 'Mehrfach angekündigt – Adresse vor dem Übernehmen prüfen.';

/**
 * Zeile einer im Netz gefundenen Instanz: Fingerabdruck, Protokoll, schon gekoppelt. Die Adressen
 * stehen je mit eigenem Knopf darunter (LLH-2181); nur ohne Adresse sagt die Zeile das.
 */
export function gefundenZeile(g: InstanzGefunden): string {
  const teile: (string | null)[] = [
    g.fingerabdruck,
    g.adressen.length === 0 ? 'ohne Adresse' : null,
    `Protokoll ${g.protokoll}`,
    g.gekoppelt ? 'schon gekoppelt' : null,
  ];
  return teile.filter(Boolean).join(' · ');
}

/** Zustandszeile eines Unterschriftsschlüssels. */
export function schluesselZeile(
  s: UnterschriftSchluesselAnzeige,
  zeit: (wert: string) => string,
): string {
  const teile: (string | null)[] = [
    SCHLUESSEL_ZUSTAND_TEXT[s.zustand],
    s.herkunft === 'gegenueber'
      ? `von ${s.fremde_org_name ?? 'gekoppelter Instanz'}`
      : `registriert ${zeit(s.erstellt_at)}`,
    // Fingerabdruck des Unterzeichners und Zeitpunkt zeigt der Bestätigungsdialog (LLH-1605).
    s.gegengezeichnet_von ? `gegengezeichnet von ${s.gegengezeichnet_von}` : null,
  ];
  return teile.filter(Boolean).join(' · ');
}
