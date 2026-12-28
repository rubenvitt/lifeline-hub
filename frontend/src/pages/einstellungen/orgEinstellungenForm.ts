import type {
  Datenkategorie,
  EinheitenSystem,
  KategorieVorgabe,
  Koordinatenformat,
  OrgEinstellungen,
  OrgEinstellungenUpdate,
  Zeitdarstellung,
} from '../../api/types';
import { KATEGORIEN } from '../../aufbewahrung/kategorieText';

/**
 * Geteilte Form-Logik der Org-Einstellungs-Sektionen. KRITISCH: `PUT /api/org-settings` ist
 * Vollersatz. Jede Sektion speichert `{ ...zuUpdate(geladeneDaten), ...normalisiere<Sektion>(form)
 * }` — so nullt ein Anzeige-Save nie die Einsatz-Default-Spalten.
 *
 * **Ausnahme `aufbewahrung_kategorien`** (LFH-749, design.md D8): die Liste ist KEIN Vollersatz —
 * fehlt das Feld, bleibt sie am Server unverändert. `zuUpdate` lässt sie deshalb weg; nur die
 * Sektion „Einsatz-Defaults“ schickt sie über {@link normalisiereEinsatz} mit. Ebenso die beiden
 * Ortungs-Schalter der Helfer-App (`ortung_im_einsatz`, `ortung_personen`) und der Schalter
 * `trainingsmodus` (LLH-2715): fehlen sie, bleiben sie.
 *
 * Den Schalter `fremdebenen_lan_erlaubt` und die `geocoder_url` schreibt dieser PUT nicht: beide
 * gelten je Instanz und haben je einen eigenen Schreibweg (`setzeFremdebenenLan`, LLH-2131;
 * `setzeGeocoder`, LLH-2183). Die Sektion „Anzeige“ führt sie im selben Formular und schickt sie
 * bei Änderung über diese Wege.
 */

/** Anzeige-Sektion: Darstellungs-Defaults, PZC-Liste, Geocoder. */
export interface FormWerteAnzeige {
  zeitzone?: string;
  zeitdarstellung?: Zeitdarstellung;
  einheiten?: EinheitenSystem;
  koordinatenformat?: Koordinatenformat;
  /** Kennung der PZC-Liste (LLH-2549); leer = Vorgabe. */
  pzc_liste?: string;
  /** Geocoder-URL (LLH-2183): eigener Schreibweg, {@link normalisiereAnzeige} lässt sie weg;
   *  {@link geocoderAusForm} bereitet sie auf. */
  geocoder_url?: string;
  /** Fremdebenen der Lagekarte dürfen Ziele im eigenen Netz abrufen (LLH-2099). Eigener
   *  Schreibweg, {@link normalisiereAnzeige} lässt ihn weg (LLH-2131). */
  fremdebenen_lan_erlaubt: boolean;
}

/** Einsatz-Defaults-Sektion: Aufbewahrung, Nummernkreise, Fristen, Auto-ETB. */
export interface FormWerteEinsatz {
  retention_dauer_tage?: number;
  skelett_dauer_tage?: number;
  nachbereitung_tage?: number;
  etb_nummer_praefix?: string;
  meldung_nummer_praefix?: string;
  auftrag_nummer_praefix?: string;
  einsatz_nummer_praefix?: string;
  meldung_bestaetigung_frist_min?: number;
  auftrag_quittierung_frist_min?: number;
  rueckmeldung_frist_min?: number;
  br_wartezeit_schwelle_min?: number;
  auto_etb_eintraege: boolean;
  /** „Ortung im Einsatz“ (Helfer-App); an erst nach dem Bestätigungsdialog. */
  ortung_im_einsatz: boolean;
  /** „Auch Personen orten“; gesperrt, solange `ortung_im_einsatz` aus ist. */
  ortung_personen: boolean;
  /** Vorsichtung in der Helfer-App (LLH-2449); leer = keine Vorgabe. */
  vorsichtung_verfahren?: string;
  /** Trainingsmodus (LLH-2715): aus sperrt die Steuerung jeder Übung außer Beenden. */
  trainingsmodus?: boolean;
  /** Dauer und Rechtsgrundlage je Datenkategorie (LFH-749); leere Dauer = keine eigene Frist. */
  kategorien?: Partial<Record<Datenkategorie, KategorieFormWert>>;
}

/** Formularwert einer Datenkategorie. */
export interface KategorieFormWert {
  dauer_tage?: number | null;
  rechtsgrundlage?: string;
}

/** Voller Update-Payload aus dem geladenen Zustand — Basis für den Vollersatz-Merge-Save. Ohne
 *  `aufbewahrung_kategorien` (kein Vollersatz, siehe Dateikopf). */
export function zuUpdate(e: OrgEinstellungen): OrgEinstellungenUpdate {
  return {
    zeitzone: e.zeitzone ?? null,
    zeitdarstellung: e.zeitdarstellung ?? null,
    einheiten: e.einheiten ?? null,
    koordinatenformat: e.koordinatenformat ?? null,
    pzc_liste: e.pzc_liste ?? null,
    retention_dauer_tage: e.retention_dauer_tage ?? null,
    skelett_dauer_tage: e.skelett_dauer_tage ?? null,
    nachbereitung_tage: e.nachbereitung_tage ?? null,
    etb_nummer_praefix: e.etb_nummer_praefix ?? null,
    meldung_nummer_praefix: e.meldung_nummer_praefix ?? null,
    auftrag_nummer_praefix: e.auftrag_nummer_praefix ?? null,
    einsatz_nummer_praefix: e.einsatz_nummer_praefix ?? null,
    meldung_bestaetigung_frist_min: e.meldung_bestaetigung_frist_min ?? null,
    auftrag_quittierung_frist_min: e.auftrag_quittierung_frist_min ?? null,
    rueckmeldung_frist_min: e.rueckmeldung_frist_min ?? null,
    br_wartezeit_schwelle_min: e.br_wartezeit_schwelle_min ?? null,
    // 0 = aus; null/1 = an (Default an).
    auto_etb_eintraege: e.auto_etb_eintraege !== 0,
    vorsichtung_verfahren: e.vorsichtung_verfahren ?? null,
  };
}

/** Anzeige-Felder wire-korrekt normalisieren (Strings trimmen, leer → null). */
export function normalisiereAnzeige(
  w: FormWerteAnzeige,
): Pick<
  OrgEinstellungenUpdate,
  'zeitzone' | 'zeitdarstellung' | 'einheiten' | 'koordinatenformat' | 'pzc_liste'
> {
  return {
    zeitzone: w.zeitzone?.trim() || null,
    zeitdarstellung: w.zeitdarstellung ?? null,
    einheiten: w.einheiten ?? null,
    koordinatenformat: w.koordinatenformat ?? null,
    pzc_liste: w.pzc_liste || null,
  };
}

/** Geocoder-URL aus dem Formular für `setzeGeocoder` (LLH-2183): getrimmt, leer → null. */
export function geocoderAusForm(w: Pick<FormWerteAnzeige, 'geocoder_url'>): string | null {
  return w.geocoder_url?.trim() || null;
}

/** Einsatz-Default-Felder wire-korrekt normalisieren (Präfixe trimmen, leer → null). */
export function normalisiereEinsatz(
  w: FormWerteEinsatz,
): Pick<
  OrgEinstellungenUpdate,
  | 'retention_dauer_tage'
  | 'skelett_dauer_tage'
  | 'nachbereitung_tage'
  | 'etb_nummer_praefix'
  | 'meldung_nummer_praefix'
  | 'auftrag_nummer_praefix'
  | 'einsatz_nummer_praefix'
  | 'meldung_bestaetigung_frist_min'
  | 'auftrag_quittierung_frist_min'
  | 'rueckmeldung_frist_min'
  | 'br_wartezeit_schwelle_min'
  | 'auto_etb_eintraege'
  | 'aufbewahrung_kategorien'
  | 'ortung_im_einsatz'
  | 'ortung_personen'
  | 'vorsichtung_verfahren'
  | 'trainingsmodus'
> {
  return {
    retention_dauer_tage: w.retention_dauer_tage ?? null,
    skelett_dauer_tage: w.skelett_dauer_tage ?? null,
    nachbereitung_tage: w.nachbereitung_tage ?? null,
    etb_nummer_praefix: w.etb_nummer_praefix?.trim() || null,
    meldung_nummer_praefix: w.meldung_nummer_praefix?.trim() || null,
    auftrag_nummer_praefix: w.auftrag_nummer_praefix?.trim() || null,
    einsatz_nummer_praefix: w.einsatz_nummer_praefix?.trim() || null,
    meldung_bestaetigung_frist_min: w.meldung_bestaetigung_frist_min ?? null,
    auftrag_quittierung_frist_min: w.auftrag_quittierung_frist_min ?? null,
    rueckmeldung_frist_min: w.rueckmeldung_frist_min ?? null,
    br_wartezeit_schwelle_min: w.br_wartezeit_schwelle_min ?? null,
    auto_etb_eintraege: w.auto_etb_eintraege,
    aufbewahrung_kategorien: kategorieVorgaben(w.kategorien),
    ortung_im_einsatz: w.ortung_im_einsatz,
    // Spiegel von `routes::org_einstellungen::setzen`: Personen nur mit Ortung im Einsatz.
    ortung_personen: w.ortung_im_einsatz && w.ortung_personen,
    vorsichtung_verfahren: w.vorsichtung_verfahren || null,
    trainingsmodus: w.trainingsmodus,
  };
}

/** Die Kategorie-Vorgaben aus dem Formular: nur Kategorien mit Dauer, Rechtsgrundlage getrimmt,
 *  in fester Reihenfolge. Eine fehlende Kategorie hat am Server keine eigene Frist. */
export function kategorieVorgaben(kategorien: FormWerteEinsatz['kategorien']): KategorieVorgabe[] {
  return KATEGORIEN.flatMap((kategorie) => {
    const wert = kategorien?.[kategorie];
    if (wert?.dauer_tage == null) return [];
    return [
      {
        kategorie,
        dauer_tage: wert.dauer_tage,
        rechtsgrundlage: wert.rechtsgrundlage?.trim() ?? '',
      },
    ];
  });
}

/** Initial-Form-Werte der Anzeige-Sektion aus dem geladenen Zustand. */
export function initialAnzeige(e: OrgEinstellungen): FormWerteAnzeige {
  return {
    zeitzone: e.zeitzone ?? undefined,
    zeitdarstellung: e.zeitdarstellung ?? undefined,
    einheiten: e.einheiten ?? undefined,
    koordinatenformat: e.koordinatenformat ?? undefined,
    pzc_liste: e.pzc_liste ?? undefined,
    geocoder_url: e.geocoder_url ?? undefined,
    fremdebenen_lan_erlaubt: e.fremdebenen_lan_erlaubt === true,
  };
}

/** Initial-Form-Werte der Einsatz-Defaults-Sektion aus dem geladenen Zustand. */
export function initialEinsatz(e: OrgEinstellungen): FormWerteEinsatz {
  return {
    retention_dauer_tage: e.retention_dauer_tage ?? undefined,
    skelett_dauer_tage: e.skelett_dauer_tage ?? undefined,
    nachbereitung_tage: e.nachbereitung_tage ?? undefined,
    etb_nummer_praefix: e.etb_nummer_praefix ?? undefined,
    meldung_nummer_praefix: e.meldung_nummer_praefix ?? undefined,
    auftrag_nummer_praefix: e.auftrag_nummer_praefix ?? undefined,
    einsatz_nummer_praefix: e.einsatz_nummer_praefix ?? undefined,
    meldung_bestaetigung_frist_min: e.meldung_bestaetigung_frist_min ?? undefined,
    auftrag_quittierung_frist_min: e.auftrag_quittierung_frist_min ?? undefined,
    rueckmeldung_frist_min: e.rueckmeldung_frist_min ?? undefined,
    br_wartezeit_schwelle_min: e.br_wartezeit_schwelle_min ?? undefined,
    auto_etb_eintraege: e.auto_etb_eintraege !== 0,
    ortung_im_einsatz: e.ortung_im_einsatz,
    ortung_personen: e.ortung_im_einsatz && e.ortung_personen,
    vorsichtung_verfahren: e.vorsichtung_verfahren ?? undefined,
    trainingsmodus: e.trainingsmodus,
    kategorien: Object.fromEntries(
      (e.aufbewahrung_kategorien ?? []).map((v) => [
        v.kategorie,
        { dauer_tage: v.dauer_tage, rechtsgrundlage: v.rechtsgrundlage },
      ]),
    ),
  };
}

/**
 * Ob eine neue Skelett-Frist zu bestätigen ist (LFH-750): erstmaliges Setzen oder Verkürzen.
 * Spiegel von `routes::org_einstellungen::setzen`, das ohne Bestätigung mit 409 ablehnt — eine
 * kürzere Frist löscht im nächsten Purge-Lauf unumkehrbar jedes Skelett, das danach fällig ist.
 */
export function istSkelettVerkuerzung(
  alt: number | null | undefined,
  neu: number | null | undefined,
): boolean {
  if (neu == null) return false;
  return alt == null || neu < alt;
}
