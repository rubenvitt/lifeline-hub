/**
 * Zentrale, typsichere Deeplink-/URL-Builder für den Einsatz-Workspace (LFH-25) — Routen,
 * Param-Namen und Query-Konventionen an EINER Stelle, statt inline Template-Literals.
 *
 * Bare `/einsaetze/:id`-Breadcrumbs und dynamische Modul-Navigation (`modulZielRoute`) bleiben
 * inline; bei Routenänderungen auch nach Inline-Literalen suchen.
 *
 * Muster:
 *  - **Item-Route** `/einsaetze/:id/<modul>/:<modul>Id` → Vollseiten-Detail.
 *  - **Query-Param** `?<modul>=<id>` → Selektion auf der Listenseite, wenn es keine
 *    Detail-Route gibt bzw. ein Eintrag einer Liste adressiert wird (etb).
 *  - **`?neu=1`** → Schnellerfassung auf der Listenseite fokussieren.
 *
 * Die Builder gehen von gültigen, positiven Integer-IDs aus; URL-Parameter validiert
 * `parseRouteId`, Render-Stellen mit möglicherweise fehlender ID guarden vor dem Aufruf.
 */
import type { EtbFilterWerte } from '../api/etb';
import {
  AUSWAHL_PARAM,
  auswahlParam,
  parseBerichtAuswahl,
  type BlockSchluessel,
} from '../druck/einsatzbericht/auswahl';
import type { EtbTyp, SchadenStatus, Spezies, ZoneTyp } from '../api/types';
import { schreibweiseQuery, type Schreibweise } from '../anzeige/schreibweise';
import { ETB_INHALT_MAX, KREIS_RADIUS_M_MAX } from '../api/eingabegrenzen';
import type { PersonenAnsicht, PersonenFilter } from '../personen/personenFilter';
import type { FrageSchluessel } from '../kraefte/tafel/fragen';
import type { TiereSicht } from '../pages/tiere/tierHelfer';
import type { SchaedenSicht } from '../pages/schaeden/schadenHelfer';
import { istGruppe, type Gruppe } from '../hilfe/gruppen';

/** Zentrale Route zur Einsatzliste. */
export function einsaetzePfad(opts: { vorschlag?: number } = {}): string {
  // Ein Einsatzvorschlag aus einer Alarmmeldung (LLH-1192) öffnet über der Liste, wie der
  // Server-Pfad `benachrichtigung::einsatzvorschlag::pfad`.
  return opts.vorschlag != null ? `/einsaetze?vorschlag=${opts.vorschlag}` : '/einsaetze';
}

/** Reiter einer Planung (LLH-1586): Raster, Posten, Helfer. */
export type PlanungReiter = 'plan' | 'posten' | 'helfer' | 'ablauf';

/** Karte ohne Einsatz (LLH-2574, Ebene 1): Grundkarte, Ortssuche, Fachebenen, Messen. */
export function kartePfad(): string {
  return '/karte';
}

/** Eine Skizze an der Karte ohne Einsatz (LLH-2583). */
export function skizzePfad(skizzeId: number): string {
  return `/karte/skizzen/${skizzeId}`;
}

/** Liste der Planungen ohne Einsatz (LLH-1561, Ebene 1). */
export function planungenPfad(): string {
  return '/planungen';
}

/** Eine Planung; der Reiter `plan` ist die Vorgabe und steht nicht in der Adresse. */
export function planungPfad(planungId: number, reiter?: PlanungReiter): string {
  const basis = `/planungen/${planungId}`;
  return reiter && reiter !== 'plan' ? `${basis}?reiter=${reiter}` : basis;
}

/** Karte einer Planung (LLH-2582): Karte ohne Einsatz mit den Zeichnungen der Planung. */
export function planungKartePfad(planungId: number): string {
  return `/planungen/${planungId}/karte`;
}

/**
 * Druckansicht einer Planung (LLH-1593): Aushang je Posten oder Zettel je Person, Auswahl wie
 * beim Schichtplan eines Einsatzes ({@link schichtplanDruckPfad}, gelesen mit
 * {@link parseSchichtplanDruckAuswahl}). Ein Posten der Planung heißt dort `einheit:<posten_id>`.
 */
export function planungDruckPfad(
  planungId: number,
  opts: Partial<SchichtplanDruckAuswahl> = {},
): string {
  return mitQuery(`/planungen/${planungId}/druck`, {
    sicht: opts.sicht === 'person' ? 'person' : undefined,
    auswahl: opts.auswahl ?? undefined,
  });
}

/** Reiter aus `?reiter=`; Unbekanntes ist `plan`. */
export function parsePlanungReiter(params: URLSearchParams): PlanungReiter {
  const r = params.get('reiter');
  return r === 'posten' || r === 'helfer' || r === 'ablauf' ? r : 'plan';
}

/**
 * Zentrale Route zum Einsatz-Workspace. Die Index-Route leitet weiter (`DefaultModulRedirect`);
 * `modul` ist ein Hinweis an diese Weiche (LLH-1821, Change `frgky8qr-einsatzwechsel-modul`, D1):
 * der Einsatzwechsel bleibt im Modul, wenn es im Ziel frei ist, sonst gilt das Standardmodul.
 */
export function einsatzPfad(
  einsatzId: number,
  opts: { modul?: string | null; helferAlarm?: boolean } = {},
): string {
  return mitQuery(`/einsaetze/${einsatzId}`, {
    modul: opts.modul ?? undefined,
    [HELFER_ALARM_PARAM]: opts.helferAlarm ? '1' : undefined,
  });
}

/**
 * Die Wand (LLH-2730, Epic LLH-2726): die Fläche des Lagemonitors in einem Fenster ohne Rahmen für
 * den Fernseher am Arbeitsplatz (`arbeitsplatz/WandPage.tsx`). Liegt unter `/einsaetze/<id>`,
 * damit das Fenster als eines im Einsatz gilt und dem Einsatz des Arbeitsplatzes folgt.
 */
export function wandPfad(einsatzId: number): string {
  return `/einsaetze/${einsatzId}/wand`;
}

/** Steht `pfad` (ohne Suchteil) auf der Wand eines Einsatzes? */
export function istWandPfad(pfad: string): boolean {
  return /^\/einsaetze\/\d+\/wand\/?$/.test(pfad);
}

/**
 * Link-Auftrag „Helfer alarmieren“ (LLH-2580): Der Rahmen des Einsatzes öffnet damit den Dialog
 * „Helfer alarmieren“, wenn man dort Helfer alarmieren darf, und räumt den Parameter weg
 * (`einsatz/HelferAlarmLinkAuftrag.tsx`). Er öffnet nur den Dialog; ausgelöst wird per Klick
 * (ADR-0176). Die Weiche der Index-Route reicht ihn an das Modul weiter ({@link mitHelferAlarm}).
 */
export const HELFER_ALARM_PARAM = 'helfer-alarm';

/** Trägt den Link-Auftrag „Helfer alarmieren“ aus `params` an `pfad`, sonst `pfad` unverändert. */
export function mitHelferAlarm(pfad: string, params: URLSearchParams): string {
  if (!params.has(HELFER_ALARM_PARAM)) return pfad;
  return `${pfad}${pfad.includes('?') ? '&' : '?'}${HELFER_ALARM_PARAM}=1`;
}

/** Form eines Modulschlüssels der Registry (`fahrzeuge`, `einsatz-einstellungen`). */
const MODUL_SCHLUESSEL = /^[a-z][a-z0-9-]*$/;

/**
 * Umkehr des Modul-Hinweises aus {@link einsatzPfad}: ein Wert in der Form eines Modulschlüssels,
 * sonst `undefined` (leer oder manipuliert). Ob der Schlüssel in der Registry steht und das Modul
 * im Ziel frei ist, entscheidet die Weiche (`einsatz/DefaultModulRedirect.tsx`). Diese Datei
 * importiert die Registry bewusst nicht: sie zöge Komponenten und Icon-CSS nach, und die e2e-Specs,
 * die die Pfad-Builder importieren, liefen in Playwright nicht mehr (Wächter in
 * `deeplinks.test.ts`).
 */
export function parseModulHinweis(params: URLSearchParams): string | undefined {
  const modul = params.get('modul');
  return modul && MODUL_SCHLUESSEL.test(modul) ? modul : undefined;
}

/** Basis-Pfad eines Einsatz-Moduls: `/einsaetze/<einsatzId>/<modulRoute>`. */
export function einsatzModulPfad(einsatzId: number, modulRoute: string): string {
  return `/einsaetze/${einsatzId}/${modulRoute}`;
}

/**
 * Einstieg in den Arbeitsmodus (LLH-2305): hängt `arbeitsmodus=1` an einen Modulpfad. Der Rahmen
 * liest ihn, merkt den Modus im Tab und räumt den Parameter weg (`einsatz/arbeitsmodus.ts`).
 */
export function mitArbeitsmodus(pfad: string): string {
  return `${pfad}${pfad.includes('?') ? '&' : '?'}arbeitsmodus=1`;
}

function mitQuery(pfad: string, params: Record<string, string | number | undefined>): string {
  const qs = Object.entries(params)
    // Leere Strings fallen heraus: `?q=` wäre ein gesetzter Filter auf nichts.
    .filter(([, v]) => v !== undefined && v !== '')
    /*
     * Kodiert, weil der ETB-Suchbegriff Freitext mit `&`, `=` und Leerzeichen sein darf. Für
     * Zahlen und Schlüssel ist die Kodierung die Identität.
     */
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
  return qs ? `${pfad}?${qs}` : pfad;
}

// ── Item-Routes (Vollseiten-Detail) ──────────────────────────────────────────

/**
 * Bereiche der UHS-Detailseite (LLH-1133, Spec `uhs-grundriss`, „Die UHS-Seite gliedert sich in
 * Bereiche“). Wie der Reiter bei {@link auftraegePfad} ist der Bereich ZUSTAND, kein Auftrag: er
 * bleibt in der Adresse stehen, damit ein Link ihn direkt öffnet. Die Vorgabe „Belegung“ (der
 * Grundriss) steht ohne Parameter.
 */
/** `angaben`: Stammdaten der UHS, in der Ansicht bearbeitet (LLH-1920). */
export type UhsBereich = 'belegung' | 'material' | 'kraefte' | 'bewegungen' | 'dateien' | 'angaben';

/** Exhaustiver Record aus demselben Grund wie {@link ETB_TYP_ERLAUBT}. */
const UHS_BEREICH_ERLAUBT: Record<UhsBereich, true> = {
  belegung: true,
  material: true,
  kraefte: true,
  bewegungen: true,
  dateien: true,
  angaben: true,
};

/** Der Query-Teil eines Bereichs (`?bereich=material`), für die Vorgabe leer. */
export function uhsBereichSuche(bereich: UhsBereich): string {
  return mitQuery('', { bereich: bereich === 'belegung' ? undefined : bereich });
}

export function uhsDetailPfad(
  einsatzId: number,
  uhsId: number,
  opts: { bereich?: UhsBereich } = {},
): string {
  return `${einsatzModulPfad(einsatzId, 'unfallhilfsstellen')}/${uhsId}${uhsBereichSuche(opts.bereich ?? 'belegung')}`;
}

/** Umkehr von {@link uhsBereichSuche}: ein unbekannter oder fehlender Wert ergibt die Belegung. */
export function parseUhsBereich(params: URLSearchParams): UhsBereich {
  const bereich = params.get('bereich');
  return bereich &&
    bereich !== 'belegung' &&
    Object.prototype.hasOwnProperty.call(UHS_BEREICH_ERLAUBT, bereich)
    ? (bereich as UhsBereich)
    : 'belegung';
}

export function bereitstellungsraumDetailPfad(einsatzId: number, brId: number): string {
  return `${einsatzModulPfad(einsatzId, 'bereitstellungsraeume')}/${brId}`;
}

export function lageberichtDetailPfad(einsatzId: number, lageberichtId: number): string {
  return `${einsatzModulPfad(einsatzId, 'lageberichte')}/${lageberichtId}`;
}

export function befehlDetailPfad(einsatzId: number, befehlId: number): string {
  return `${einsatzModulPfad(einsatzId, 'auftraege')}/befehle/${befehlId}`;
}

/**
 * Druckansicht eines Einzelauftrags (LLH-1171): eine eigene Seite wie die Vollseite des Befehls, auf
 * die das Detailpaneel führt. Unter `auftraege/` erbt sie Sperre und Sichtbarkeit des Moduls.
 */
export function auftragDruckPfad(einsatzId: number, auftragId: number): string {
  return `${einsatzModulPfad(einsatzId, 'auftraege')}/${auftragId}/druck`;
}

export function personDetailPfad(einsatzId: number, personId: number): string {
  return `${einsatzModulPfad(einsatzId, 'personen')}/${personId}`;
}

/**
 * Druckansicht einer Person (LLH-1120): eigene Seite neben dem Detail, unter `personen/` mit
 * Sperre und Sichtbarkeit des Moduls; nicht am Gerät.
 */
export function personDruckPfad(einsatzId: number, personId: number): string {
  return `${personDetailPfad(einsatzId, personId)}/druck`;
}

export function tiereDetailPfad(einsatzId: number, tierId: number): string {
  return `${einsatzModulPfad(einsatzId, 'tiere')}/${tierId}`;
}

export function schadenDetailPfad(einsatzId: number, schadenId: number): string {
  return `${einsatzModulPfad(einsatzId, 'schaeden')}/${schadenId}`;
}

// ── Listen-Routes (auch NaN-Redirect-Ziele) ──────────────────────────────────

/**
 * Die UHS-Listenroute; `UnfallhilfsstellenPage` liest `?neu=1`.
 * Die Liste liegt unter `/unfallhilfsstellen/liste`; der bare Modulpfad zeigt auf
 * `UnfallhilfsstellenDefault`, das `?neu=1` nicht liest.
 */
export function unfallhilfsstellenListePfad(
  einsatzId: number,
  opts: {
    neu?: boolean;
    /** Vorbelegte Bezeichnung des Anlegedialogs (der in der Auswahl getippte Name). */
    bezeichnung?: string;
    /** „UHS anlegen“ aus der Aufnahme einer Person: nach dem Anlegen zurück (LLH-2414). */
    aufnahme?: UhsAufnahmeRueckweg;
  } = {},
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'unfallhilfsstellen')}/liste`, {
    neu: opts.neu ? 1 : undefined,
    bezeichnung: opts.bezeichnung?.trim() || undefined,
    aufnahme: opts.aufnahme?.personId,
    aufnahme_von: opts.aufnahme?.von,
  });
}

/**
 * Rückweg von „UHS anlegen“ aus dem Dialog „In UHS aufnehmen“/„Verlegen“ (LLH-2414, Paket G aus
 * LLH-2275; `frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“, Punkt 4: ein schweres
 * Ziel entsteht in seiner Erfassung, danach geht es zurück). `von` ist die Seite, auf der der
 * Dialog aufging: die Person oder die Betroffenenliste.
 */
export interface UhsAufnahmeRueckweg {
  personId: number;
  von: 'person' | 'liste';
}

/** Liest den Rückweg aus der UHS-Liste; Unbrauchbares verwirft ihn ganz. */
export function parseUhsAufnahmeRueckweg(params: URLSearchParams): UhsAufnahmeRueckweg | null {
  const personId = parseRouteId(params.get('aufnahme') ?? undefined);
  const von = params.get('aufnahme_von');
  if (personId == null || (von !== 'person' && von !== 'liste')) return null;
  return { personId, von };
}

/**
 * Wohin es nach der UHS-Erfassung geht: mit `uhsId` (angelegt) öffnet die Seite den Dialog wieder
 * mit dieser UHS, ohne (abgebrochen) nur zurück.
 */
export function uhsAufnahmeZurueckPfad(
  einsatzId: number,
  rueckweg: UhsAufnahmeRueckweg,
  uhsId?: number,
): string {
  if (rueckweg.von === 'person') {
    return mitQuery(personDetailPfad(einsatzId, rueckweg.personId), { aufnahme_uhs: uhsId });
  }
  return mitQuery(einsatzModulPfad(einsatzId, 'personen'), {
    aufnahme_uhs: uhsId,
    aufnahme_person: uhsId != null ? rueckweg.personId : undefined,
  });
}

/** Der Auftrag des Rückwegs auf der Personen-Seite (`personId` `null`) oder in der Liste. */
export function parseUhsAufnahmeAuftrag(
  params: URLSearchParams,
): { uhsId: number; personId: number | null } | null {
  const uhsId = parseRouteId(params.get('aufnahme_uhs') ?? undefined);
  if (uhsId == null) return null;
  return { uhsId, personId: parseRouteId(params.get('aufnahme_person') ?? undefined) };
}

export function bereitstellungsraeumePfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'bereitstellungsraeume');
}

/**
 * Tabellenansicht aller Bereitstellungsräume; der Modul-Index springt direkt in den zuletzt
 * gewählten BR (wie `unfallhilfsstellen/liste`). `BereitstellungsraeumePage` liest `?neu=1` —
 * die Schnellerfassung zeigt deshalb hierher, nicht auf {@link bereitstellungsraeumePfad}
 * (`BereitstellungsraeumeDefault` liest den Parameter nicht, LFH-506).
 */
export function bereitstellungsraeumeListePfad(
  einsatzId: number,
  opts: { neu?: boolean } = {},
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'bereitstellungsraeume')}/liste`, {
    neu: opts.neu ? 1 : undefined,
  });
}

export function lageberichtePfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'lageberichte');
}

/**
 * Führungsüberblick eines Einsatzes — die Startseite, auf die `/einsaetze/:id` umleitet
 * (`redirectZiel` in `einsatz/modulRegistry.ts`).
 */
export function ueberblickPfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'ueberblick');
}

/**
 * Seite „Kräfte“ (LLH-2540; früher Kräfteübersicht, davor „Meldebild“). Der Routenschlüssel
 * `kraefteuebersicht` bleibt, damit bestehende Deeplinks tragen. `einheit` ist ein AUFTRAG
 * (apply-then-clean, LLH-1049): die Seite leitet in den Arbeitsplatz der Einheit weiter (LLH-2559;
 * vorher der Seitenblick), der Server-Pfad der Benachrichtigungen nutzt ihn. `frage` ist ZUSTAND der
 * Seite (`useFrageAdresse`): die gewählte Frage der Fragezeile hebt ihre Treffer auf der Tafel
 * hervor (in der Ansicht „Personen“ filtert sie, {@link personalPfad}). `hinweise` wählt die drei Fragen nach Hinweisen zusammen (Ohne Rückmeldung, Ablösung
 * fällig, Ausfall; in der Adresse wie früher `sicht=aufmerksamkeit`). `abschnitt` ist ein AUFTRAG
 * (LLH-2430; in der Adresse `filter_abschnitt`, weil `abschnitt` ein Deeplink-Ziel ist): die Tafel
 * rollt zur Spalte des Abschnitts.
 */
export function kraefteuebersichtPfad(
  einsatzId: number,
  opts: {
    einheit?: number;
    /** Gewählte Frage der Fragezeile (LLH-2540). */
    frage?: FrageSchluessel;
    /** Die drei Fragen nach Hinweisen zusammen (`sicht=aufmerksamkeit`). */
    hinweise?: boolean;
    /** AUFTRAG: zur Spalte des Abschnitts rollen (`filter_abschnitt`). */
    abschnitt?: number | null;
    /** AUFTRAG: zu „Erwartet“ rollen (LLH-2295 D5, Kachel „Zulauf“). */
    erwartet?: boolean;
    /** Ansicht „Verlauf“ (LLH-2297); ohne Angabe die Tafel. */
    ansicht?: 'verlauf';
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'kraefteuebersicht'), {
    ansicht: opts.ansicht,
    einheit: opts.einheit,
    erwartet: opts.erwartet ? 1 : undefined,
    filter_abschnitt: opts.abschnitt ?? undefined,
    frage: opts.frage,
    sicht: opts.frage == null && opts.hinweise ? 'aufmerksamkeit' : undefined,
  });
}

/** Tier-Liste; `?neu=1` öffnet „Tier erfassen“ (`TierePage`). */
export function tierePfad(einsatzId: number, opts: { neu?: boolean } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'tiere'), { neu: opts.neu ? 1 : undefined });
}

/**
 * Sprungaufträge der Einsatzdaten: `fuehrung` aus dem Hinweisband „Führung zurückholen“ (LLH-1850),
 * `einsatzort` und `fuehrungsstelle` aus der Startliste im Überblick (LLH-1815).
 */
export type EinsatzdatenPaneel = 'fuehrung' | 'einsatzort' | 'fuehrungsstelle';

/**
 * Seite Einsatzdaten. `?paneel=` ist ein AUFTRAG (apply-then-clean): die Seite rollt zum genannten
 * Paneel, sobald es steht, und nimmt den Parameter aus der Adresse („Führung“, LLH-1850;
 * „Einsatzort“ und „Eigene Führungsstelle“, LLH-1815). `?nicht_uebernommen=1` ist ebenfalls ein
 * Auftrag, an das Hinweisband am Spiegel: es klappt „Nicht übernommen“ auf (LLH-2486, Sprung der
 * Benachrichtigung „Änderungen nicht übernommen“, wie `benachrichtigung::text`).
 */
export function einsatzdatenPfad(
  einsatzId: number,
  opts: { paneel?: EinsatzdatenPaneel; nichtUebernommen?: boolean } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'einsatzdaten'), {
    paneel: opts.paneel,
    [NICHT_UEBERNOMMEN_PARAM]: opts.nichtUebernommen ? 1 : undefined,
  });
}

/** Auftrag an das Hinweisband am Spiegel: „Nicht übernommen“ aufklappen (LLH-2486). */
export const NICHT_UEBERNOMMEN_PARAM = 'nicht_uebernommen';

/**
 * Material des Einsatzes (`MaterialPage`); Sprungziel des Sperrgrunds im UHS-Materialreiter.
 * `?material=<id>` ist Zeilenmarke (LLH-1260, Sprung aus der Nachforderung): die Seite hebt den
 * Posten hervor, rollt ihn ins Bild und räumt den Parameter.
 */
export function materialPfad(einsatzId: number, opts: { material?: number } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'material'), { material: opts.material });
}

/**
 * Druckansicht des Einsatzberichts (LFH-726): Unterroute der Einsatzdaten, erbt deren Freigabe.
 * Die Auswahl der Blöcke reist als `?bloecke=` (LFH-902); der Standardumfang schreibt nichts.
 */
export function einsatzberichtPfad(
  einsatzId: number,
  auswahl?: readonly BlockSchluessel[],
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'einsatzdaten')}/bericht`, {
    [AUSWAHL_PARAM]: auswahl ? auswahlParam(auswahl) : undefined,
  });
}

/**
 * Druckansicht der Einsatzakte (LLH-1835): Unterroute der Einsatzdaten wie der Bericht; ohne
 * Parameter, die Akte hat einen festen Umfang.
 */
export function einsatzaktePfad(einsatzId: number): string {
  return `${einsatzModulPfad(einsatzId, 'einsatzdaten')}/akte`;
}

/**
 * Regie der Übung (LLH-2717): Unterroute der Einsatzdaten. Übungsuhr, Einlagen und Stellen für
 * die, die die Übung leiten; die Rechte prüft der Server je Route.
 */
export function regiePfad(einsatzId: number): string {
  return `${einsatzModulPfad(einsatzId, 'einsatzdaten')}/regie`;
}

/** Regieplan – Druckansicht (LLH-2717): alle Einlagen der Übung mit Kästchen zum Abhaken. */
export function regieplanPfad(einsatzId: number): string {
  return `${regiePfad(einsatzId)}/druck`;
}

/**
 * Auswertung der Übung (LLH-2724): ohne `uebung` die neueste Übung des Einsatzes, sonst die
 * genannte (Query `uebung`).
 */
export function auswertungPfad(einsatzId: number, uebung?: number): string {
  const basis = `${regiePfad(einsatzId)}/auswertung`;
  return uebung == null ? basis : `${basis}?uebung=${uebung}`;
}

/** Auswertung – Druckansicht (LLH-2724) einer Übung. */
export function auswertungDruckPfad(einsatzId: number, uebung: number): string {
  return `${regiePfad(einsatzId)}/auswertung/druck?uebung=${uebung}`;
}

/**
 * Pfad des ZIP mit Anhängen und Tabellen der Einsatzakte (LLH-1835, `src/routes/einsatzakte.rs`).
 * Die Zeiten der Tabellen folgen der Schreibweise der Akte (LLH-2435), Vorgabe Einsatz.
 */
export function einsatzakteZipPfad(
  einsatzId: number,
  schreibweise: Schreibweise = 'einsatz',
): string {
  return `/api/incidents/${einsatzId}/case-file/attachments.zip${schreibweiseQuery(schreibweise)}`;
}

/** Umkehr von {@link einsatzberichtPfad}: unbekannte Schlüssel fallen weg, leer = Standardumfang. */
export { parseBerichtAuswahl };

/**
 * Erinnerungsseite. `?erinnerung=<id>` steuert eine Erinnerung an (LLH-1429): die Seite wählt
 * ihre Ansicht (offen oder abgeschlossen), rollt die Karte ins Bild und hebt sie hervor (Spec
 * `deeplink-hervorhebung`); der Parameter wird nach dem Lesen geräumt.
 */
export function erinnerungenPfad(
  einsatzId: number,
  opts: { erinnerung?: number; nur?: ErinnerungenNur } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'erinnerungen'), {
    erinnerung: opts.erinnerung,
    nur: opts.nur,
  });
}

/**
 * `?nur=` grenzt eine Liste auf die Betroffenen eines Hinweises ein (LLH-2428, ADR-0161; Regel
 * `frontend/AGENTS.md`, „Ansicht und Filter gehören in die Adresse“): die Alarmzeile hängt den
 * Wert an, die Zielseite wendet die Regel des Zählers auf ihren offenen Bestand an. Ein Filter,
 * kein Deeplink-Ziel: er steht nicht in `ZIEL_PARAMETER`. Je Seite ein exhaustiver Record aus
 * demselben Grund wie {@link ETB_TYP_ERLAUBT}.
 *
 * Erinnerungen: `faellig` = offen, fällig und nicht am offenen Bezug getragen (`amBezugGetragen`).
 */
export type ErinnerungenNur = 'faellig';
export const ERINNERUNGEN_NUR_ERLAUBT: Record<ErinnerungenNur, true> = { faellig: true };

// ── Listen mit Query-Selektion / Schnellerfassung ────────────────────────────

export function personenPfad(
  einsatzId: number,
  opts: {
    /** Öffnet ihre Akte: Der Server hält jeden Aufruf fest. */
    person?: number;
    /** Der Seitenblick neben der neuen Liste, aus deren Stand: Er lädt nichts und schreibt nichts ins Protokoll. */
    blick?: number;
    neu?: boolean;
    /**
     * Die Sicht ist Zustand der Adresse (LLH-1826, `personen/usePersonenSicht.ts`): sie bleibt
     * stehen und überlebt Weg und Zurück. Was ein Link nicht nennt, gilt als Vorgabe. Anspringer
     * sind die Sprungmarken „Patienten" und „Vermisste" (`einsatz/sprungmarken.ts`).
     */
    filter?: PersonenFilter;
    ansicht?: PersonenAnsicht;
    /**
     * Auch im neuen Rahmen die alte Seite, für Abgleich, Export und Listenzugriffe, die es nur dort
     * gibt ({@link isBisherigeListe}). Ein eigener Parameter: Sie schreibt `ansicht` bei jeder Wahl
     * neu, diesen lässt sie stehen. Geht mit ihr.
     */
    bisher?: boolean;
    /** „Abgeschlossene zeigen“ (LLH-1332). */
    abgeschlossen?: boolean;
    /**
     * Die Angetroffenen ohne Verbleib, wie die Kennzahl „Verbleib offen“ sie zählt (LLH-2433,
     * `personen/personenBilanz.ts:versorgungsBilanz`): „Nur Lücken zeigen“ hält die Angetroffenen,
     * der Spaltenfilter „Verbleib: Offen“ lässt die mit bloß offenem Fundort weg.
     */
    verbleibOffen?: boolean;
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'personen'), {
    person: opts.person,
    blick: opts.blick,
    neu: opts.neu ? 1 : undefined,
    filter: opts.filter,
    ansicht: opts.ansicht,
    liste: opts.bisher ? 'bisher' : undefined,
    abgeschlossen: opts.abgeschlossen ? 1 : undefined,
    luecken: opts.verbleibOffen ? 1 : undefined,
    [`${FILTER_PRAEFIX}verbleib`]: opts.verbleibOffen ? 'offen' : undefined,
  });
}

/** Verlangt die Adresse die alte Seite der Betroffenen (`bisher` in {@link personenPfad})? */
export const isBisherigeListe = (params: URLSearchParams): boolean =>
  params.get('liste') === 'bisher';

/** Nennt die Adresse genau die Angetroffenen ohne Verbleib (`verbleibOffen` in {@link personenPfad})? */
export const isVerbleibOffen = (params: URLSearchParams): boolean =>
  params.get(`${FILTER_PRAEFIX}verbleib`) === 'offen';

/**
 * Erlaubte Werte der Personen-Sichtvorgabe — exhaustive Records wie {@link ETB_TYP_ERLAUBT}.
 * Bewusst KEIN `'patienten'`: „Patient" ist eine Darstellung (`ansicht: 'raster'`), kein Status.
 */
const PERSONEN_FILTER_ERLAUBT: Record<PersonenFilter, true> = {
  alle: true,
  erfasst: true,
  vermisst: true,
  betroffen: true,
  verstorben: true,
};
const PERSONEN_ANSICHT_ERLAUBT: Record<PersonenAnsicht, true> = {
  zeilen: true,
  raster: true,
  karte: true,
  anmeldung: true,
};

/**
 * Umkehr der Sichtvorgabe von {@link personenPfad}. Je Achse wird ein unbekannter Wert GANZ
 * verworfen; die andere Achse bleibt unberührt.
 */
export function parsePersonenSicht(params: URLSearchParams): {
  filter?: PersonenFilter;
  ansicht?: PersonenAnsicht;
  abgeschlossen?: boolean;
} {
  const werte: { filter?: PersonenFilter; ansicht?: PersonenAnsicht; abgeschlossen?: boolean } = {};
  const filter = params.get('filter');
  if (filter && Object.prototype.hasOwnProperty.call(PERSONEN_FILTER_ERLAUBT, filter)) {
    werte.filter = filter as PersonenFilter;
  }
  const ansicht = params.get('ansicht');
  if (ansicht && Object.prototype.hasOwnProperty.call(PERSONEN_ANSICHT_ERLAUBT, ansicht)) {
    werte.ansicht = ansicht as PersonenAnsicht;
  }
  if (params.get('abgeschlossen') === '1') werte.abgeschlossen = true;
  return werte;
}

/**
 * Vollseiten-Aufnahme für Personen — die ANSPRING-Adresse für andere Module (ein Modal hat
 * keine); beide Wege tragen dasselbe Bauteil `personen/AufnahmeFelder`.
 * Der optionale `uhs`-Auftrag (von der UHS-Kopfzeile) reist im Query-Param und überlebt damit
 * einen Neuladen; die Aufnahmeseite bucht nach dem Anlegen den Eintritt in den Wartebereich.
 */
export function personenAufnahmePfad(einsatzId: number, opts: { uhs?: number } = {}): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'personen')}/aufnahme`, { uhs: opts.uhs });
}

/** Schadensliste. `sicht` ist Zustand der Adresse (`SchaedenPage`); ohne Angabe gilt „Offen“. */
export function schaedenPfad(
  einsatzId: number,
  opts: { neu?: boolean; sicht?: SchaedenSicht } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'schaeden'), {
    neu: opts.neu ? 1 : undefined,
    sicht: opts.sicht,
  });
}

/** Dokumentenablage: Listenseite, `?neu=1` fokussiert die Ablage-Erfassung. */
export function dokumentePfad(
  einsatzId: number,
  opts: { neu?: boolean; dokument?: number } = {},
): string {
  // `dokument` hebt ein Dokument hervor (LLH-2459, Sprung aus der Sektion „Speicher“).
  return mitQuery(einsatzModulPfad(einsatzId, 'dokumente'), {
    neu: opts.neu ? 1 : undefined,
    dokument: opts.dokument,
  });
}

/**
 * Ablösungs-Modul: Schichten und fällige Ablösungen je Einheit. `?schicht=` springt zu einer
 * Schicht (LLH-1131 Teil II): die Seite wählt ihre Ansicht, rollt sie ins Bild und hebt sie kurz
 * hervor. Gebaut wie der Pfad in `crates/lifeline-einsatz/src/benachrichtigung/text.rs` (Bezüge der Ablösung).
 * `?ansicht=` ist ZUSTAND wie bei {@link funkplanPfad} (LLH-1312): er bleibt in der Adresse,
 * damit Browser-Zurück und Lesezeichen die Ansicht treffen. Ohne Parameter öffnet die Seite ihre
 * Vorgabe: „laufend“, im Sanitätsdienst oder mit Schichtplan den Plan (`pages/AbloesungPage.tsx`).
 * Wer zu fälligen Schichten führt, nennt „laufend“ deshalb ausdrücklich.
 */
export function abloesungPfad(
  einsatzId: number,
  opts: { schicht?: number; ansicht?: AbloesungAnsicht; wechsel?: number } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'abloesung'), {
    schicht: opts.schicht,
    ansicht: opts.ansicht,
    wechsel: opts.wechsel,
  });
}

/**
 * Umkehr des Parameters `wechsel` von {@link abloesungPfad}: ein Wechselzeitpunkt des
 * Schichtplans in Minuten seit 1970 (LLH-1555 Welle 3, Bezug `schichtplan_wechsel`). Alles
 * andere als eine ganze Zahl ≥ 0 wird verworfen.
 */
export function parseAbloesungWechsel(params: URLSearchParams): number | undefined {
  const roh = params.get('wechsel');
  if (roh === null || !/^\d+$/.test(roh)) return undefined;
  const minute = Number(roh);
  return Number.isSafeInteger(minute) ? minute : undefined;
}

/** Ansichten der Seite Ablösung (LLH-1128, LLH-1312, Schichtplan LLH-1554). */
export type AbloesungAnsicht = 'laufend' | 'ohne-schicht' | 'vergangen' | 'plan';

const ABLOESUNG_ANSICHT_ERLAUBT: Record<AbloesungAnsicht, true> = {
  laufend: true,
  'ohne-schicht': true,
  vergangen: true,
  plan: true,
};

/** Umkehr von {@link abloesungPfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseAbloesungAnsicht(params: URLSearchParams): AbloesungAnsicht | undefined {
  const ansicht = params.get('ansicht');
  return ansicht && Object.prototype.hasOwnProperty.call(ABLOESUNG_ANSICHT_ERLAUBT, ansicht)
    ? (ansicht as AbloesungAnsicht)
    : undefined;
}

/**
 * Druckansicht des Schichtplans (LLH-1557, Change `jwqanxja-schichtplan-ausgeben` D2): Aushang je
 * Posten (`sicht=posten`, Vorgabe) oder Zettel je Person, für alle Blätter oder eines
 * (`auswahl=<schluessel>` wie `uhs:3` oder `helfer:4`). Unterroute der Ablösung, `modulAusPfad`
 * gatet sie über das Segment `abloesung`.
 */
export interface SchichtplanDruckAuswahl {
  sicht: 'posten' | 'person';
  auswahl: string | null;
}

export function schichtplanDruckPfad(
  einsatzId: number,
  opts: Partial<SchichtplanDruckAuswahl> = {},
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'abloesung')}/schichtplan/druck`, {
    sicht: opts.sicht === 'person' ? 'person' : undefined,
    auswahl: opts.auswahl ?? undefined,
  });
}

/** Umkehr von {@link schichtplanDruckPfad}: unbekannte Sicht ist „posten“; ob es die Auswahl
 *  gibt, entscheidet die Seite (unbekannt = alle). */
export function parseSchichtplanDruckAuswahl(params: URLSearchParams): SchichtplanDruckAuswahl {
  const auswahl = params.get('auswahl');
  return {
    sicht: params.get('sicht') === 'person' ? 'person' : 'posten',
    auswahl: auswahl && /^(einheit|uhs|stamm|einsatz|helfer):\d+$/.test(auswahl) ? auswahl : null,
  };
}

/** Verpflegungs-Modul: Zeitfenster mit Bedarf, Ausgaben und Deckung. */
export function verpflegungPfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'verpflegung');
}

/**
 * Ausgabeansicht eines Zeitfensters (LLH-1032, design.md D1): Portionen zählen mit Soll/Ist.
 * Unterroute des Moduls, `modulAusPfad` gatet sie über das Segment `verpflegung`.
 */
export function verpflegungAusgabePfad(
  einsatzId: number,
  zeitfensterId: number,
  opts: { stelle?: number } = {},
): string {
  return mitQuery(`${verpflegungPfad(einsatzId)}/${zeitfensterId}/ausgabe`, {
    stelle: opts.stelle,
  });
}

/**
 * Gewählte Verpflegungsstelle der Ausgabeansicht (LLH-1040, design.md D13 Punkt 7): `?stelle=<sid>`
 * aus einem Verweis (die Karte springt seit LLH-2419 ohne Stelle). Vorrang vor der gemerkten Wahl; eine Kennung,
 * die keine wählbare Stelle trifft, verwirft die Ansicht.
 */
export function parseVerpflegungStelle(params: URLSearchParams): number | null {
  return parseRouteId(params.get('stelle') ?? undefined);
}

/**
 * „Tag aus Vorlage anlegen“ (LLH-1058): Unterroute des Moduls, `modulAusPfad` gatet sie über das
 * Segment `verpflegung`. `?tag=YYYY-MM-DD` ist der Kalendertag der Anzeigezone; ohne gilt heute.
 */
export function verpflegungAusVorlagePfad(einsatzId: number, opts: { tag?: string } = {}): string {
  return mitQuery(`${verpflegungPfad(einsatzId)}/aus-vorlage`, { tag: opts.tag });
}

/** Der Kalendertag aus `?tag=`; alles, was kein gültiges Datum `YYYY-MM-DD` ist, wird verworfen. */
export function parseVerpflegungTag(params: URLSearchParams): string | null {
  const roh = params.get('tag');
  const m = roh == null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(roh);
  if (!m) return null;
  const [jahr, monat, tag] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Über `Date.UTC` zurückgerechnet: der 30.02. wäre sonst der 02.03.
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  return d.getUTCFullYear() === jahr && d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag
    ? roh
    : null;
}

/** Fachmodul „Wetter & Pegel": Pegel mit Verlauf, DWD-Warnungen, Vorhersage. */
export function wetterPegelPfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'wetter-pegel');
}

/**
 * Ziel eines Pegel-Verweises: die Modulseite, wenn sie für die Person frei ist, sonst
 * Einstellungen › Pegel. „Frei?" beantwortet der Aufrufer (`istKeyFreigegeben`).
 */
export function pegelZielPfad(einsatzId: number, modulFrei: boolean): string {
  return modulFrei ? wetterPegelPfad(einsatzId) : einsatzEinstellungenPfad(einsatzId, 'pegel');
}

/**
 * Betreuungs-Modul. `?stelle=<id>` ist seit LLH-1044 eine Altadresse: die Betreuungsseite leitet
 * auf die Detailseite der Stelle um ({@link betreuungsstellePfad}). Bezirke liegen seit LLH-1034 im
 * Modul Evakuierung ({@link evakuierungPfad}); ein alter Link `…/betreuung?bezirk=<id>` leitet die
 * Betreuungsseite dorthin um.
 */
export function betreuungPfad(
  einsatzId: number,
  opts: { stelle?: number; nur?: BetreuungNur } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'betreuung'), {
    stelle: opts.stelle,
    nur: opts.nur,
  });
}

/**
 * `?nur=voll`: die Übersicht zeigt nur Stellen, die voll oder überbelegt sind (LLH-2464,
 * ADR-0161) — das Ziel der Kennzahlen „Voll/überbelegt“ und „Frei“ 0.
 */
export type BetreuungNur = 'voll';
export const BETREUUNG_NUR_ERLAUBT: Record<BetreuungNur, true> = { voll: true };

/** Detailseite einer Betreuungsstelle (LLH-1044), unter dem Modul Betreuung. */
export function betreuungsstellePfad(einsatzId: number, stelleId: number): string {
  return `${einsatzModulPfad(einsatzId, 'betreuung')}/${stelleId}`;
}

/** Wahl der Druckansicht „Registrierliste“: Unverträglichkeiten nur, wenn bewusst gewählt. */
export interface RegistrierlisteDruckWahl {
  unvertraeglichkeiten?: boolean;
}

/**
 * Druckansicht der Registrierliste einer Betreuungsstelle (LLH-1616, Change
 * `iw8hjb93-registrierliste-drucken` design.md D4): unter der Stelle, gegatet über das Segment
 * `betreuung`. Die Wahl „Unverträglichkeiten“ reist in der Adresse, fehlend = ohne.
 */
export function registrierlisteDruckPfad(
  einsatzId: number,
  stelleId: number,
  wahl: RegistrierlisteDruckWahl = {},
): string {
  return mitQuery(`${betreuungsstellePfad(einsatzId, stelleId)}/registrierliste/druck`, {
    unvertraeglichkeiten: wahl.unvertraeglichkeiten ? 1 : undefined,
  });
}

/** Rechner „Unterkunft planen“ einer Betreuungsstelle (LLH-1520), Unterroute der Detailseite. */
export function unterkunftPlanenPfad(einsatzId: number, stelleId: number): string {
  return `${betreuungsstellePfad(einsatzId, stelleId)}/unterkunft`;
}

/**
 * Evakuierungs-Modul (LLH-1034). `?bezirk=<id>` ist seit LLH-1076 nur noch Altadresse: die Seite
 * leitet auf die Detailseite des Bezirks um ({@link evakuierungsbezirkPfad}). Neue Sprünge auf einen
 * Bezirk nehmen die Item-Route.
 */
export function evakuierungPfad(einsatzId: number, opts: { bezirk?: number } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'evakuierung'), { bezirk: opts.bezirk });
}

/** Detailseite eines Evakuierungsbezirks (LLH-1076), Item-Route unter dem Modul. */
export function evakuierungsbezirkPfad(einsatzId: number, bezirkId: number): string {
  return `${einsatzModulPfad(einsatzId, 'evakuierung')}/${bezirkId}`;
}

/**
 * Modul Lagebesprechung (LLH-1111). `?neu=1` liest und räumt die Seite (Abschluss der
 * Lagebesprechung, Schnellaktion der Palette).
 */
export function lagebesprechungPfad(einsatzId: number, opts: { neu?: boolean } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'lagebesprechung'), {
    neu: opts.neu ? 1 : undefined,
  });
}

/** Unterroute des Funkplans unter dem Modul Fernmeldewesen (LLH-2601). */
export const FUNKPLAN_UNTERPFAD = 'funkplan';

/**
 * Funkplan des Sachgebiets S6 (LFH-548): Unterroute `…/fernmeldewesen/funkplan` des Moduls
 * Fernmeldewesen (seit LLH-2601; Startseite ist der Kommunikationsplan), Sperre und Sichtbarkeit
 * erbt die Seite vom Modul. Die Altadressen `…/stab/funkplan` und `…/fernmeldewesen?ansicht=…`
 * leiten hierher (`einsatz/AltpfadWeiterleitung.tsx`, `fernmeldewesen/FernmeldewesenStart.tsx`).
 */
export function funkplanPfad(einsatzId: number, opts: { ansicht?: FunkplanAnsicht } = {}): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'fernmeldewesen')}/${FUNKPLAN_UNTERPFAD}`, {
    ansicht: opts.ansicht,
  });
}

/**
 * Darstellung des Funkplans: Tabelle je Sprechgruppe oder Fernmeldeskizze (LFH-625). Anders als
 * bei {@link einsatzabschnittePfad} ist `ansicht` hier ZUSTAND wie der Reiter bei
 * {@link auftraegePfad} (LLH-1432): er bleibt in der Adresse, damit Browser-Zurück aus einem
 * Teilnehmer im selben Reiter landet. Die Vorgabe „tabelle“ steht ohne Parameter. Die frühere
 * Darstellung `sprechgruppen` (LFH-848 D8) ist mit LLH-2602 im Funkplan aufgegangen: sie gilt als
 * unbekannt, die Seite räumt sie und zeigt den Funkplan.
 */
export type FunkplanAnsicht = 'tabelle' | 'skizze';

const FUNKPLAN_ANSICHT_ERLAUBT: Record<FunkplanAnsicht, true> = {
  tabelle: true,
  skizze: true,
};

/** Umkehr von {@link funkplanPfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseFunkplanAnsicht(params: URLSearchParams): FunkplanAnsicht | undefined {
  const ansicht = params.get('ansicht');
  return ansicht && Object.prototype.hasOwnProperty.call(FUNKPLAN_ANSICHT_ERLAUBT, ansicht)
    ? (ansicht as FunkplanAnsicht)
    : undefined;
}

/**
 * Die frühere Darstellung „Sprechgruppen“ (`?ansicht=sprechgruppen`) ist im Funkplan aufgegangen
 * (LLH-2602); alte Adressen leiten auf den Funkplan, der den Parameter räumt.
 */
export function isFruehereSprechgruppenAnsicht(params: URLSearchParams): boolean {
  return params.get('ansicht') === 'sprechgruppen';
}

/**
 * Kommunikationsplan des Sachgebiets S6 (LFH-848): das Organigramm aller Wege nach FwDV 800 und
 * seit LLH-2601 die Startseite des Moduls Fernmeldewesen. Die Altadressen
 * `…/stab/kommunikationsplan` und `…/fernmeldewesen/kommunikationsplan` leiten hierher.
 */
export function kommunikationsplanPfad(einsatzId: number): string {
  return einsatzModulPfad(einsatzId, 'fernmeldewesen');
}

/**
 * Anrufprotokoll des Informationstelefons (LFH-554), seit i6k6mzed ein eigenes Modul (design.md
 * D3; die Altadresse `…/stab/infotelefon` leitet um). `?anruf=<id>` rollt zu einem Anruf;
 * `?neu=1` setzt den Fokus in die Anruferfassung (Schnellaktion „Anruf erfassen“, LLH-1127;
 * apply-then-clean). `?sicht=offen` zeigt nur die offenen Rückrufe (Zustand der Adresse).
 */
export function infotelefonPfad(
  einsatzId: number,
  opts: { anruf?: number; neu?: boolean; sicht?: 'offen' } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'infotelefon'), {
    anruf: opts.anruf,
    sicht: opts.sicht,
    neu: opts.neu ? 1 : undefined,
  });
}

/**
 * Erlaubte Werte des ETB-Typfilters.
 *
 * Ein **exhaustiver Record**, kein Array: fehlt eine Variante von `EtbTyp`, bricht der
 * Typcheck, statt dass `parseEtbFilter` sie still verwirft. Bewusst nicht aus
 * `theme/statusFarben` abgeleitet: das zöge die Theme-Schicht in ein reines String-Modul.
 */
const ETB_TYP_ERLAUBT: Record<EtbTyp, true> = {
  meldung: true,
  anordnung: true,
  lage: true,
  entscheidung: true,
  system: true,
  berichtigung: true,
};

/** Wert des Merkmals `system` für eingeblendete Systemeinträge (kwc2yszv D6). */
const SYSTEM_EINGEBLENDET = 'an';

export function etbPfad(
  einsatzId: number,
  opts: {
    eintrag?: number;
    neu?: boolean;
    /** Filterachse. Leere Werte fallen in `mitQuery` heraus. */
    q?: string;
    typ?: EtbTyp;
    von?: string;
    bis?: string;
    /** „Betrifft Einheit" — der Knopf „ETB ›" an der Einheit auf der Lagekarte. */
    einheit_id?: number;
    /**
     * Systemeinträge eingeblendet (`system=an`, kwc2yszv D6). Ohne Merkmal sind sie
     * ausgeblendet — die Vorgabe jeder Adresse, die nichts dazu sagt.
     */
    system?: true;
    /**
     * Nie hier: der Filter der Seite trägt den Ausschluss als `ohne_system`, die Adresse das
     * Gegenteil. Wer einen Filter in eine Adresse schreibt, nimmt {@link etbFilterPfad}; sonst
     * fiele ein eingeblendetes `system=an` still heraus.
     */
    ohne_system?: never;
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'etb'), {
    eintrag: opts.eintrag,
    neu: opts.neu ? 1 : undefined,
    q: opts.q,
    typ: opts.typ,
    von: opts.von,
    bis: opts.bis,
    einheit_id: opts.einheit_id,
    system: opts.system ? SYSTEM_EINGEBLENDET : undefined,
  });
}

/** Steht der Filter für eingeblendete Systemeinträge? Neben `typ=system` sagt die Adresse nichts. */
function systemEingeblendet(filter: Pick<EtbFilterWerte, 'typ' | 'ohne_system'>): boolean {
  return !filter.ohne_system && filter.typ !== 'system';
}

/**
 * Der Filter der Seite als Adresse — die Umkehr von {@link parseEtbFilter}. Der Ausschluss der
 * Systemeinträge ist die Vorgabe und steht nicht da; ohne ihn steht `system=an`.
 */
export function etbFilterPfad(
  einsatzId: number,
  filter: Pick<EtbFilterWerte, 'q' | 'typ' | 'von' | 'bis' | 'einheit_id' | 'ohne_system'>,
  extra: { eintrag?: number } = {},
): string {
  return etbPfad(einsatzId, {
    eintrag: extra.eintrag,
    q: filter.q,
    typ: filter.typ,
    von: filter.von,
    bis: filter.bis,
    einheit_id: filter.einheit_id,
    system: systemEingeblendet(filter) ? true : undefined,
  });
}

/** Merkmal `system=aus` der Druckadresse: die Seite druckt ohne Systemeinträge (Review S7). */
const SYSTEM_AUSGEBLENDET = 'aus';

/**
 * Druckansicht des Tagebuchs mit derselben Filterachse wie {@link etbPfad}, damit genau die
 * gezeigte Auswahl gedruckt wird. Anders als die Seite ist ohne Merkmal NICHTS ausgeschlossen
 * (Spec `etb-druck`, „Ungefiltert“: „vollständiges Tagebuch“; Regel der Druckansichten unten):
 * die Seite übergibt ihren Ausschluss deshalb ausdrücklich als `system=aus`. Umkehr:
 * {@link parseEtbDruckFilter}.
 */
export function etbDruckPfad(
  einsatzId: number,
  filter: Pick<EtbFilterWerte, 'q' | 'typ' | 'von' | 'bis' | 'einheit_id' | 'ohne_system'>,
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'etb')}/druck`, {
    q: filter.q,
    typ: filter.typ,
    von: filter.von,
    bis: filter.bis,
    einheit_id: filter.einheit_id,
    system: filter.ohne_system ? SYSTEM_AUSGEBLENDET : undefined,
  });
}

/**
 * Umkehr von {@link etbDruckPfad}: dieselbe Achse wie {@link parseEtbFilter}, aber ausgeschlossen
 * wird nur auf `system=aus` (oder ein alter Link mit `ohne_system=true`) und nie neben
 * `typ=system` (der Server wiese die Kombination mit 422 ab).
 */
export function parseEtbDruckFilter(params: URLSearchParams): EtbFilterWerte {
  const { ohne_system: _vorgabe, ...werte } = parseEtbFilter(params);
  void _vorgabe;
  const aus = params.get('system') === SYSTEM_AUSGEBLENDET || params.get('ohne_system') === 'true';
  return aus && werte.typ !== 'system' ? { ...werte, ohne_system: true } : werte;
}

/**
 * Lagemeldungen mit Zeitraum (LLH-1322): dieselben absoluten, minutengenauen Grenzen wie
 * {@link etbPfad} (Schnellwahl `anzeige/ZeitraumWahl.tsx`), damit ein Link beim Empfänger dieselbe
 * Menge zeigt. Die übrigen Filter der Seite reisen nicht mit. `?meldung=<id>` ist Zeilenmarke
 * (LLH-2429, Sprung aus „In die Lage übernommen“): die Seite hebt die Lagemeldung dieser Meldung
 * hervor, rollt sie ins Bild und räumt den Parameter.
 */
export function lagemeldungenPfad(
  einsatzId: number,
  /** `neu` öffnet das Formular mit der Art Lagemeldung (Schnellaktion, Leser `LagemeldungenPage`). */
  opts: { von?: string; bis?: string; neu?: boolean; meldung?: number } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'lagemeldungen'), {
    meldung: opts.meldung,
    von: opts.von,
    bis: opts.bis,
    neu: opts.neu ? 1 : undefined,
  });
}

/** Umkehr von {@link lagemeldungenPfad}; die Zeitwerte gehen ungeprüft durch wie im ETB. */
export function parseLageZeitraum(params: URLSearchParams): { von?: string; bis?: string } {
  const werte: { von?: string; bis?: string } = {};
  const von = params.get('von');
  if (von) werte.von = von;
  const bis = params.get('bis');
  if (bis) werte.bis = bis;
  return werte;
}

/**
 * Umkehr der Filterachse von {@link etbPfad}.
 *
 * Verwirft Unbrauchbares GANZ: ein unbekannter Typ ergibt gar keinen Filter, sonst entstünde
 * ein Query-Key, den der Server mit 400 quittiert, während die Leiste einen gültigen Stand
 * zeigt. Die Zeitwerte gehen ungeprüft durch; ihre Umkehr macht `anzeige/zeitEingabe.ts`.
 */
export function parseEtbFilter(params: URLSearchParams): EtbFilterWerte {
  const werte: EtbFilterWerte = {};
  const q = params.get('q');
  if (q) werte.q = q;
  const typ = params.get('typ');
  if (typ && Object.prototype.hasOwnProperty.call(ETB_TYP_ERLAUBT, typ)) {
    werte.typ = typ as EtbTyp;
  }
  const von = params.get('von');
  if (von) werte.von = von;
  const bis = params.get('bis');
  if (bis) werte.bis = bis;
  // Wie `parseRouteId`: `abc` oder `0` ergäben am Server 400 bzw. einen Filter auf nichts.
  const einheit = parseRouteId(params.get('einheit_id') ?? undefined);
  if (einheit != null) werte.einheit_id = einheit;
  // Systemeinträge sind in der Vorgabe aus (kwc2yszv D6): nur `system=an` blendet sie ein. Ein
  // alter Link mit `ohne_system=true` gilt deshalb wie die Vorgabe, einer ohne Merkmal blendet
  // jetzt ebenfalls aus. Neben `typ=system` fällt der Ausschluss weg: der Server wiese die
  // Kombination mit 422 ab, und der gewählte Typ ist die engere Absicht.
  if (params.get('system') !== SYSTEM_EINGEBLENDET && werte.typ !== 'system') {
    werte.ohne_system = true;
  }
  return werte;
}

// ── Druckansichten der Modul-Listen (LFH-727, design.md D5) ──────────────────────────
//
// Die Adresse trägt den Seitenfilter der Liste, damit genau die gezeigte Auswahl gedruckt wird
// und ein Neuladen sie behält. Ein fehlender Wert heißt „alle“, NICHT die Vorgabe der Liste —
// die Liste übergibt ihre Sicht deshalb immer ausdrücklich. Ein unbekannter Wert fällt je Achse
// ganz weg (exhaustive Records wie {@link ETB_TYP_ERLAUBT}).

/** Auswahl der Personen-Druckansicht: Statusfilter und Schalter „nur offene Felder“. */
export interface PersonenDruckAuswahl {
  filter: PersonenFilter;
  nurLuecken: boolean;
}

export function personenDruckPfad(einsatzId: number, auswahl: PersonenDruckAuswahl): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'personen')}/druck`, {
    filter: auswahl.filter === 'alle' ? undefined : auswahl.filter,
    luecken: auswahl.nurLuecken ? 1 : undefined,
  });
}

/** Druckansicht der PASS-Liste (LLH-1198): ohne Auswahl, die PASS braucht alle Betroffenen. */
export function passListeDruckPfad(einsatzId: number): string {
  return `${einsatzModulPfad(einsatzId, 'personen')}/pass-druck`;
}

/**
 * Druckansicht der Anmeldeliste (LLH-2552): ohne Auswahl, auf dem Funktisch liegen alle Patienten,
 * die auf ihre Anmeldung bei der Leitstelle warten.
 */
export function anmeldelisteDruckPfad(einsatzId: number): string {
  return `${einsatzModulPfad(einsatzId, 'personen')}/anmeldung-druck`;
}

/** Umkehr von {@link personenDruckPfad}. */
export function parsePersonenDruckAuswahl(params: URLSearchParams): PersonenDruckAuswahl {
  const filter = params.get('filter');
  return {
    filter:
      filter && Object.prototype.hasOwnProperty.call(PERSONEN_FILTER_ERLAUBT, filter)
        ? (filter as PersonenFilter)
        : 'alle',
    nurLuecken: params.get('luecken') === '1',
  };
}

/**
 * Auswahl der Tiere-Druckansicht: Statussicht und optional Spezies (seit LLH-1096 mehrere, wie der
 * Kopffilter der Liste; `spezies=hund,katze`).
 */
export interface TiereDruckAuswahl {
  sicht: TiereSicht;
  spezies?: readonly Spezies[];
}

const TIERE_SICHT_ERLAUBT: Record<TiereSicht, true> = {
  aktiv: true,
  vermisst: true,
  abgeschlossen: true,
  alle: true,
};
const SPEZIES_ERLAUBT: Record<Spezies, true> = {
  hund: true,
  katze: true,
  grosstier: true,
  nutzgefluegel: true,
  kleintier: true,
  wildtier: true,
  sonstige: true,
};

export function tiereDruckPfad(einsatzId: number, auswahl: TiereDruckAuswahl): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'tiere')}/druck`, {
    sicht: auswahl.sicht === 'alle' ? undefined : auswahl.sicht,
    spezies: auswahl.spezies?.length ? auswahl.spezies.join(',') : undefined,
  });
}

/** Umkehr von {@link tiereDruckPfad}. */
export function parseTiereDruckAuswahl(params: URLSearchParams): TiereDruckAuswahl {
  const sicht = params.get('sicht');
  const spezies = params.get('spezies');
  const auswahl: TiereDruckAuswahl = {
    sicht:
      sicht && Object.prototype.hasOwnProperty.call(TIERE_SICHT_ERLAUBT, sicht)
        ? (sicht as TiereSicht)
        : 'alle',
  };
  const bekannt = (spezies ?? '')
    .split(',')
    .filter((s): s is Spezies => Object.prototype.hasOwnProperty.call(SPEZIES_ERLAUBT, s));
  if (bekannt.length > 0) auswahl.spezies = bekannt;
  return auswahl;
}

/** Auswahl der Schäden-Druckansicht: die Statussicht der Liste. */
export interface SchaedenDruckAuswahl {
  sicht: SchaedenSicht;
}

const SCHAEDEN_SICHT_ERLAUBT: Record<SchadenStatus | 'alle', true> = {
  offen: true,
  uebergeben: true,
  abgeschlossen: true,
  alle: true,
};

export function schaedenDruckPfad(einsatzId: number, auswahl: SchaedenDruckAuswahl): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'schaeden')}/druck`, {
    sicht: auswahl.sicht === 'alle' ? undefined : auswahl.sicht,
  });
}

/** Umkehr von {@link schaedenDruckPfad}. */
export function parseSchaedenDruckAuswahl(params: URLSearchParams): SchaedenDruckAuswahl {
  const sicht = params.get('sicht');
  return {
    sicht:
      sicht && Object.prototype.hasOwnProperty.call(SCHAEDEN_SICHT_ERLAUBT, sicht)
        ? (sicht as SchaedenSicht)
        : 'alle',
  };
}

/**
 * Personenliste: die Ansicht „Personen“ der Kräfte (LLH-2543, bis dahin die Seite `personal`).
 * `?personal=<id>` ist die ZEILENMARKE (hebt die Zeile hervor, LLH-1060 D2): Lagekarte, Schaden
 * und die Brotkrume der Personenansicht springen hierher. `frage` ist ZUSTAND wie auf der Tafel
 * (`useFrageAdresse`), filtert hier aber die Liste (LLH-2547). Die Ansicht einer Kraft öffnet
 * {@link einsatzkraftPfad}. Die alte Adresse `personal` leitet hierher (`PersonalWeiterleitung`).
 */
export function personalPfad(
  einsatzId: number,
  opts: {
    personal?: number;
    /** Gewählte Frage der Fragezeile (LLH-2547): filtert die Liste. */
    frage?: FrageSchluessel;
    /** Die drei Fragen nach Hinweisen zusammen (`sicht=aufmerksamkeit`). */
    hinweise?: boolean;
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'kraefteuebersicht'), {
    ansicht: 'personen',
    personal: opts.personal,
    frage: opts.frage,
    sicht: opts.frage == null && opts.hinweise ? 'aufmerksamkeit' : undefined,
  });
}

/**
 * Personenansicht einer Einsatzkraft (LLH-1060, Spec `personal-ansicht`): Vollseite mit Einteilung,
 * Person, Zeitachse und „Aus dem Einsatz“. Das Segment bleibt `personal`, damit `modulAusPfad` die
 * Seite nach dem Modul Personal gatet. `epId` ist `einsatz_personal.id`.
 */
export function einsatzkraftPfad(einsatzId: number, epId: number): string {
  return `${einsatzModulPfad(einsatzId, 'personal')}/${epId}`;
}

export function einheitenPfad(einsatzId: number, opts: { einheit?: number } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'einheiten'), { einheit: opts.einheit });
}

/**
 * Arbeitsplatz einer Einheit (Vollseite, LLH-2542). `einheitenPfad(id, { einheit })` bleibt für
 * Bestands-Deeplinks; die Listenseite leitet sie hierher weiter. `mittel` ist ein AUFTRAG
 * (LLH-2559, `kraefte/arbeitsplatz/mittelMarke.tsx`): der Reiter der Zeile wird gewählt, die Zeile
 * (`ef-`, `ep-`, `em-<id>`) und ihr Hinweis hervorgehoben.
 */
export function einheitDetailPfad(
  einsatzId: number,
  einheitId: number,
  opts: {
    feld?: EinheitFeld;
    mittel?: string;
  } = {},
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'einheiten')}/${einheitId}`, {
    feld: opts.feld,
    mittel: opts.mittel,
  });
}

/**
 * Felder der Einheit-Ansicht, auf die eine Feldmarke `?feld=` springt (LLH-2432, ADR „Feldmarke“;
 * `frontend/AGENTS.md`, „Deeplink-Muster“). Ein Auftrag: die Seite rollt zum Feld, hebt es hervor
 * und räumt den Parameter (`routing/useFeldmarke.ts`).
 */
/** `fuehrer`: Ausweg von „n Einheiten ohne Führer“ im Organigramm (LLH-2467). */
export type EinheitFeld = 'sprechgruppen' | 'funkrufname' | 'telefon' | 'fuehrer';

/** Exhaustiver Record aus demselben Grund wie {@link ETB_TYP_ERLAUBT}. */
const EINHEIT_FELD_ERLAUBT: Record<EinheitFeld, true> = {
  sprechgruppen: true,
  funkrufname: true,
  telefon: true,
  fuehrer: true,
};

/** Umkehr der Feldmarke an {@link einheitDetailPfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseEinheitFeld(params: URLSearchParams): EinheitFeld | undefined {
  const feld = params.get('feld');
  return feld && Object.prototype.hasOwnProperty.call(EINHEIT_FELD_ERLAUBT, feld)
    ? (feld as EinheitFeld)
    : undefined;
}

/**
 * Seite „Einheit aus Vorlage bilden“ (LLH-1049): statisches Segment unter den Einheiten, damit sie
 * nicht mit der Detail-ID kollidiert. Erreicht über den Dialog „Einheit bilden“; dessen Abschnitt
 * geht als `?abschnitt=<id>` mit und belegt das Feld der Seite vor (LLH-2410).
 */
export function einheitAusVorlagePfad(
  einsatzId: number,
  vorlageId: number,
  abschnittId?: number | null,
): string {
  const pfad = `${einsatzModulPfad(einsatzId, 'einheiten')}/aus-vorlage/${vorlageId}`;
  return abschnittId != null ? `${pfad}?abschnitt=${abschnittId}` : pfad;
}

/**
 * Darstellung der Fahrzeugseite: Tabelle oder FMS-Tableau. Das Tableau ist eine ANSICHT dieses
 * Moduls, kein eigenes: Endpunkte und Live-Ereignis hängen am Schlüssel `fahrzeuge`, ein eigener
 * Schlüssel endete in 403 ohne Live-Updates. Anspringer ist die Sprungmarke „FMS-Tableau".
 */
export type FahrzeugeAnsicht = 'liste' | 'tableau';

/**
 * Kopffilter der Fahrzeugliste, mit denen ein Sprung sie eingrenzt (LLH-2431): die Spalten
 * `status` (Kategorie), `abschnitt` und `traeger` der Seite, je ein Wert.
 */
export type FahrzeugeFilter = Partial<
  Record<'status' | 'abschnitt' | 'traeger', string | readonly string[] | null>
>;

/**
 * `ansicht` ist Zustand der Adresse wie bei {@link personenPfad} (LLH-1826). `besatzung` ist ein
 * AUFTRAG zu `fahrzeug` (LLH-2431): der Bereich „Details“ der Zeile klappt auf, dort steht die
 * Besatzung. `nur` grenzt die Liste ein: es schreibt den Listenzustand der Seite
 * ({@link listenZustandParams}), damit eine Zahl auf genau die gezählten Fahrzeuge führt; die
 * Sortierung bleibt die Vorgabe der Liste.
 */
export function fahrzeugePfad(
  einsatzId: number,
  opts: {
    fahrzeug?: number;
    ansicht?: FahrzeugeAnsicht;
    besatzung?: boolean;
    nur?: FahrzeugeFilter;
  } = {},
): string {
  const pfad = mitQuery(einsatzModulPfad(einsatzId, 'fahrzeuge'), {
    fahrzeug: opts.fahrzeug,
    ansicht: opts.ansicht,
    besatzung: opts.besatzung ? 1 : undefined,
  });
  const filter: Record<string, string[]> = {};
  for (const [spalte, wert] of Object.entries(opts.nur ?? {})) {
    // Mehrere Werte je Spalte: ein Abschnitt samt Unterabschnitten (LLH-2430).
    const werte = (typeof wert === 'string' ? [wert] : (wert ?? [])).filter((w) => w !== '');
    if (werte.length > 0) filter[spalte] = werte;
  }
  const liste = listenZustandParams(new URLSearchParams(), {
    sortierung: undefined,
    filter,
    suche: '',
  }).toString();
  if (liste === '') return pfad;
  return `${pfad}${pfad.includes('?') ? '&' : '?'}${liste}`;
}

/** Exhaustiver Record aus demselben Grund wie {@link ETB_TYP_ERLAUBT}. */
export const FAHRZEUGE_ANSICHT_ERLAUBT: Record<FahrzeugeAnsicht, true> = {
  liste: true,
  tableau: true,
};

/** Umkehr von {@link fahrzeugePfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseFahrzeugeAnsicht(params: URLSearchParams): FahrzeugeAnsicht | undefined {
  const ansicht = params.get('ansicht');
  return ansicht && Object.prototype.hasOwnProperty.call(FAHRZEUGE_ANSICHT_ERLAUBT, ansicht)
    ? (ansicht as FahrzeugeAnsicht)
    : undefined;
}

/**
 * Darstellung der Seite Einsatzabschnitte: Gliederung (Baum + Detail) oder Organigramm der
 * Führungsorganisation (LFH-626). Das Organigramm ist eine ANSICHT dieses Moduls, kein eigenes —
 * Daten, Freigabe und Live-Ereignis hängen am Schlüssel `einsatzabschnitte` (Muster FMS-Tableau).
 */
export type AbschnitteAnsicht = 'gliederung' | 'organigramm';

/** Felder im Detail eines Abschnitts, auf die eine Feldmarke springt (wie {@link EinheitFeld}). */
export type AbschnittFeld = 'sprechgruppen';

const ABSCHNITT_FELD_ERLAUBT: Record<AbschnittFeld, true> = { sprechgruppen: true };

/** Umkehr der Feldmarke an {@link einsatzabschnittePfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseAbschnittFeld(params: URLSearchParams): AbschnittFeld | undefined {
  const feld = params.get('feld');
  return feld && Object.prototype.hasOwnProperty.call(ABSCHNITT_FELD_ERLAUBT, feld)
    ? (feld as AbschnittFeld)
    : undefined;
}

/**
 * Einsatzabschnitte; `?abschnitt=` selektiert, `?neu=1` öffnet den Entwurf eines neuen.
 * `ansicht` ist Zustand der Adresse wie bei {@link fahrzeugePfad} (LLH-1826). `feld` ist die
 * Feldmarke am gewählten Abschnitt (LLH-2432) und wirkt nur zusammen mit `abschnitt`.
 */
export function einsatzabschnittePfad(
  einsatzId: number,
  opts: {
    abschnitt?: number;
    neu?: boolean;
    ansicht?: AbschnitteAnsicht;
    feld?: AbschnittFeld;
    nur?: AbschnitteNur;
    /**
     * Auftrag zu `abschnitt` (LLH-2431): das Feld „Abschnittsleiter“ steht nach dem Sprung offen.
     * Ausweg des Hinweises „ohne Leiter“; die Seite räumt ihn mit dem Ziel.
     */
    leiter?: boolean;
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'einsatzabschnitte'), {
    abschnitt: opts.abschnitt,
    leiter: opts.leiter ? 1 : undefined,
    neu: opts.neu ? 1 : undefined,
    ansicht: opts.ansicht,
    feld: opts.feld,
    nur: opts.nur,
  });
}

/** `?nur=kritisch`: die Gliederung zeigt nur Abschnitte im Lagezustand „kritisch“ (LLH-2428). */
export type AbschnitteNur = 'kritisch';
export const ABSCHNITTE_NUR_ERLAUBT: Record<AbschnitteNur, true> = { kritisch: true };

/** Exhaustiver Record aus demselben Grund wie {@link ETB_TYP_ERLAUBT}. */
export const ABSCHNITTE_ANSICHT_ERLAUBT: Record<AbschnitteAnsicht, true> = {
  gliederung: true,
  organigramm: true,
};

/** Umkehr von {@link einsatzabschnittePfad}: ein unbekannter Wert wird GANZ verworfen. */
export function parseAbschnitteAnsicht(params: URLSearchParams): AbschnitteAnsicht | undefined {
  const ansicht = params.get('ansicht');
  return ansicht && Object.prototype.hasOwnProperty.call(ABSCHNITTE_ANSICHT_ERLAUBT, ansicht)
    ? (ansicht as AbschnitteAnsicht)
    : undefined;
}

/**
 * Sicht „offen“/„abgeschlossen“ der Meldungen und Einzelaufträge, Zustand der Adresse `?sicht=`
 * (LLH-1826); Vorgabe `offen`.
 */
export type OffenAbgeschlossen = 'offen' | 'abgeschlossen';
export const OFFEN_ABGESCHLOSSEN_ERLAUBT: Record<OffenAbgeschlossen, true> = {
  offen: true,
  abgeschlossen: true,
};

/**
 * Sicht der Einzelaufträge: „offen“, „abgeschlossen“ oder der Vorgangs-Wasserfall „verlauf“
 * (LLH-2360); die Meldungen behalten {@link OFFEN_ABGESCHLOSSEN_ERLAUBT}.
 */
export type AuftraegeSicht = OffenAbgeschlossen | 'verlauf';
export const AUFTRAEGE_SICHT_ERLAUBT: Record<AuftraegeSicht, true> = {
  ...OFFEN_ABGESCHLOSSEN_ERLAUBT,
  verlauf: true,
};

/**
 * Richtungsfilter der Meldungen und Einzelaufträge, Zustand der Adresse `?richtung=` (LLH-1826);
 * Vorgabe `alle`.
 */
export type RichtungFilter = 'alle' | 'intern' | 'extern';
export const RICHTUNG_ERLAUBT: Record<RichtungFilter, true> = {
  alle: true,
  intern: true,
  extern: true,
};

/**
 * `neu` öffnet das Meldungsformular (Schnellaktion „Meldung erfassen“, Leser `MeldungenPage`).
 * `richtung` trägt den Richtungsfilter einer Kennzahl mit, die unter ihm gezählt hat (LLH-2463);
 * die Vorgabe `alle` steht nicht in der Adresse.
 */
export function meldungenPfad(
  einsatzId: number,
  opts: { meldung?: number; neu?: boolean; nur?: MeldungenNur; richtung?: RichtungFilter } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'meldungen'), {
    meldung: opts.meldung,
    neu: opts.neu ? 1 : undefined,
    nur: opts.nur,
    richtung: opts.richtung === 'alle' ? undefined : opts.richtung,
  });
}

/**
 * `?nur=` der Meldungen (LLH-2428): `sofort` und `dringend` = offen und unbestätigt
 * (`isSofortOffen`, `isDringendOffen`), `bestaetigung` = Bestätigung überfällig
 * (`istAlarmiert`), über offene und erledigte Meldungen. `unbearbeitet` = offen und noch von
 * niemandem angefasst, die Kennzahl „Unbearbeitet“ (LLH-2463).
 */
export type MeldungenNur = 'sofort' | 'dringend' | 'bestaetigung' | 'unbearbeitet';
export const MELDUNGEN_NUR_ERLAUBT: Record<MeldungenNur, true> = {
  sofort: true,
  dringend: true,
  bestaetigung: true,
  unbearbeitet: true,
};

/**
 * Chat; `?kanal=` wählt den Kanal (Sprung einer Erwähnung, LLH-1220). Gebaut wie der Pfad in
 * `crates/lifeline-einsatz/src/benachrichtigung/text.rs` (Bezug `chat_nachricht`).
 */
export function chatPfad(einsatzId: number, opts: { kanal?: number } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'chat'), { kanal: opts.kanal });
}

/**
 * Vorbelegung der Nachforderungs-Erfassung (z. B. „Nachfordern" aus der Verpflegung). Keine
 * Personenangaben: nur Bezeichnungen und Zahlen. Bezeichnung und Anzahl dürfen fehlen
 * („Fehlmenge melden“ an der UHS, LLH-1133): dann trägt die Person sie selbst ein.
 */
export interface NachforderungVorbelegung {
  art: string;
  bezeichnung?: string;
  /** Positive Ganzzahl. */
  anzahl?: number;
  begruendung?: string;
}

/**
 * Nachforderungsseite. `?neu=1` öffnet die Erfassung; eine `vorbelegung` setzt `neu=1` selbst
 * und hängt `art`, `bezeichnung`, `anzahl` und `begruendung` kodiert an. `?nachforderung=<id>`
 * steuert eine Nachforderung an: die Seite wählt ihre Ansicht und hebt die Karte hervor (LLH-1226
 * D10, Sprung aus der Materialzeile). Die Seite räumt alles nach dem Lesen.
 *
 * Stellenbezug (LLH-1082, design.md D7): `bezugStelle` setzt `neu=1` und
 * `?betreuungsstelle=<id>` — ein Auftrag, die neue Nachforderung für diese Betreuungsstelle
 * anzufordern; die Seite räumt ihn wie die Vorbelegung. `stelle` setzt `?stelle=<id>`, den
 * Filter „für Stelle“: Zustand, er bleibt in der Adresse.
 *
 * Personenbezug (LLH-1573, design.md D3): `bezugPerson` setzt `neu=1` und `?person=<id>` — ein
 * Rettungsmittel für diesen Patienten anfordern; geräumt wie der Stellenbezug.
 *
 * Zielraum (LLH-2412): `zielBr` setzt `neu=1` und `?ziel_br=<id>` — „Nachforderung für diesen
 * BR“; die Seite belegt „Wohin“ mit dem Namen des Raums vor und räumt den Parameter wie den
 * Stellenbezug. Die Kennung statt des Namens: sie übersteht ein Umbenennen.
 */
export function nachforderungenPfad(
  einsatzId: number,
  opts: {
    neu?: boolean;
    vorbelegung?: NachforderungVorbelegung;
    nachforderung?: number;
    bezugStelle?: number;
    bezugPerson?: number;
    zielBr?: number;
    stelle?: number;
    nur?: NachforderungenNur;
  } = {},
): string {
  const v = opts.vorbelegung;
  const auftrag = opts.bezugStelle != null || opts.bezugPerson != null || opts.zielBr != null;
  return mitQuery(einsatzModulPfad(einsatzId, 'nachforderungen'), {
    nachforderung: opts.nachforderung,
    neu: opts.neu || v || auftrag ? 1 : undefined,
    art: v?.art,
    bezeichnung: v?.bezeichnung,
    anzahl: v?.anzahl,
    begruendung: v?.begruendung,
    betreuungsstelle: opts.bezugStelle,
    person: opts.bezugPerson,
    ziel_br: opts.zielBr,
    stelle: opts.stelle,
    nur: opts.nur,
  });
}

/** `?nur=ueberfaellig`: Nachforderungen über ihrer Frist (`istUeberfaellig`, LLH-2428). */
export type NachforderungenNur = 'ueberfaellig';
export const NACHFORDERUNGEN_NUR_ERLAUBT: Record<NachforderungenNur, true> = {
  ueberfaellig: true,
};

/** `?sicht=verlauf`: Vorgangs-Wasserfall statt Board (LLH-2360); ohne Parameter das Board. */
export type NachforderungenSicht = 'board' | 'verlauf';
export const NACHFORDERUNGEN_SICHT_ERLAUBT: Record<NachforderungenSicht, true> = {
  board: true,
  verlauf: true,
};

/** Der Query-Schlüssel des Stellenbezugs einer neuen Nachforderung (LLH-1082) — die Seite räumt ihn. */
export const NACHFORDERUNG_BEZUG_PARAM = 'betreuungsstelle';

/**
 * Liest den Stellenbezug einer neuen Nachforderung aus `?betreuungsstelle=<id>` (LLH-1082). Nur
 * eine positive Ganzzahl gilt, sonst kein Bezug: die Nachforderung entsteht dann einsatzweit, und
 * der Server prüft die Stelle ohnehin (404/409).
 */
export function parseNachforderungBezug(params: URLSearchParams): number | null {
  return parseRouteId(params.get(NACHFORDERUNG_BEZUG_PARAM) ?? undefined);
}

/** Der Query-Schlüssel des Personenbezugs einer neuen Nachforderung (LLH-1573) — die Seite räumt ihn. */
export const NACHFORDERUNG_PERSON_PARAM = 'person';

/**
 * Liest den Personenbezug einer neuen Nachforderung aus `?person=<id>` (LLH-1573). Nur eine
 * positive Ganzzahl gilt, sonst kein Bezug; der Server prüft die Person ohnehin (403/404/409).
 */
export function parseNachforderungPerson(params: URLSearchParams): number | null {
  return parseRouteId(params.get(NACHFORDERUNG_PERSON_PARAM) ?? undefined);
}

/** Der Query-Schlüssel des Zielraums einer neuen Nachforderung (LLH-2412) — die Seite räumt ihn. */
export const NACHFORDERUNG_ZIEL_BR_PARAM = 'ziel_br';

/**
 * Liest den Zielraum einer neuen Nachforderung aus `?ziel_br=<id>` (LLH-2412). Nur eine positive
 * Ganzzahl gilt; kennt die Seite den Raum nicht (aufgelöst, ohne Freigabe), bleibt „Wohin“ leer.
 */
export function parseNachforderungZielBr(params: URLSearchParams): number | null {
  return parseRouteId(params.get(NACHFORDERUNG_ZIEL_BR_PARAM) ?? undefined);
}

/** Liest den Filter „für Stelle“ aus `?stelle=<id>` (LLH-1082); Unlesbares heißt kein Filter. */
export function parseNachforderungStelle(params: URLSearchParams): number | null {
  return parseRouteId(params.get('stelle') ?? undefined);
}

/** Die Query-Schlüssel der Vorbelegung — die Seite räumt genau diese (plus `neu`). */
export const NACHFORDERUNG_VORBELEGUNG_PARAMS = [
  'art',
  'bezeichnung',
  'anzahl',
  'begruendung',
] as const;

/**
 * Liest die Vorbelegung aus `?art=…&bezeichnung=…&anzahl=…&begruendung=…` zurück.
 *
 * Unbrauchbares wird GANZ verworfen: eine falsch vorbelegte Fehlmenge forderte das Falsche nach.
 * `art` ist Pflicht und nicht leer; eine gesetzte `anzahl` muss eine positive Ganzzahl in
 * Dezimalschreibweise sein (`Number()` nähme auch `1e2`), eine gesetzte `bezeichnung` nicht leer.
 * Fehlen beide, ist es eine Teil-Vorbelegung (LLH-1133): die Felder bleiben leer, und die Person
 * füllt sie. `begruendung` ist optional.
 *
 * `neu` liest dieser Parser bewusst NICHT: ein `get('neu')`-Leser in dieser Datei wäre für
 * `schnellaktionen.guard.test.ts` keinem Modul zuordenbar.
 */
export function parseNachforderungVorbelegung(
  params: URLSearchParams,
): NachforderungVorbelegung | null {
  const art = params.get('art')?.trim();
  if (!art) return null;
  const vorbelegung: NachforderungVorbelegung = { art };
  if (params.has('bezeichnung')) {
    const bezeichnung = params.get('bezeichnung')?.trim();
    if (!bezeichnung) return null;
    vorbelegung.bezeichnung = bezeichnung;
  }
  const roheAnzahl = params.get('anzahl');
  if (roheAnzahl != null) {
    if (!/^[1-9]\d*$/.test(roheAnzahl)) return null;
    const anzahl = Number(roheAnzahl);
    if (!Number.isSafeInteger(anzahl)) return null;
    vorbelegung.anzahl = anzahl;
  }
  const begruendung = params.get('begruendung')?.trim();
  if (begruendung) vorbelegung.begruendung = begruendung;
  return vorbelegung;
}

/**
 * Reiter der Seite Aufträge/Befehle (LFH-972): Einzelaufträge oder schriftliche Einsatzbefehle.
 * Anders als `ansicht` bei {@link fahrzeugePfad} ist der Reiter ZUSTAND, kein Auftrag: er bleibt
 * in der Adresse stehen, damit Brotkrume und Browser-Zurück aus einem Befehl auf „Befehle"
 * landen und die Befehlsliste als Lesezeichen taugt. Die Vorgabe „Aufträge" steht ohne Parameter.
 */
export type AuftraegeReiter = 'auftraege' | 'befehle';

/**
 * Woraus „Neuer Auftrag“ wird (`?erteilen=`, LLH-2773): frei, aus der Meldung mit dieser Kennung oder
 * aus dem Tagebucheintrag `etb-<id>`. Die Meldung steht ohne Wort davor, wie in älteren Links.
 */
export type Erteilen = 'frei' | number | `etb-${number}`;

/** Liest `?erteilen=`. Unlesbares ist `null`: Ein Formular mit falschem Bezug wäre schlimmer als keins. */
export function parseErteilen(wert: string | null): Erteilen | null {
  if (wert === 'frei') return 'frei';
  const [, etb, ziffern] = /^(etb-)?([1-9]\d*)$/.exec(wert ?? '') ?? [];
  const id = Number(ziffern);
  if (!Number.isSafeInteger(id)) return null;
  return etb ? `etb-${id}` : id;
}

/** Die Kennung des Tagebucheintrags; `null`, wenn er nicht aus einem wird. */
export const getErteilenEintrag = (aus: Erteilen | null): number | null =>
  typeof aus === 'string' && aus !== 'frei' ? Number(aus.slice('etb-'.length)) : null;

export function auftraegePfad(
  einsatzId: number,
  /** `neu` öffnet „Auftrag erteilen“ (Schnellaktion, Leser `AuftraegePage`). */
  opts: {
    auftrag?: number;
    befehl?: number;
    /** Öffnet das Formular „Neuer Auftrag“ der neuen Seite (Leser {@link parseErteilen}). */
    erteilen?: Erteilen;
    reiter?: AuftraegeReiter;
    neu?: boolean;
    nur?: AuftraegeNur;
    /**
     * Empfängerfilter der Auftragsliste, `einheit:<id>` oder `abschnitt:<id>` (Leser
     * `AuftraegeListe`, `useAdressText('empf', …)`, LLH-2411). Nur im Reiter Aufträge.
     */
    empf?: string;
  } = {},
): string {
  // `?befehl=` wählt einen Befehl in der Liste (oxgob5gk D6) und meint immer den Reiter Befehle.
  const befehl = opts.auftrag === undefined ? opts.befehl : undefined;
  return mitQuery(einsatzModulPfad(einsatzId, 'auftraege'), {
    erteilen: opts.erteilen,
    auftrag: opts.auftrag,
    befehl,
    // Ein `?auftrag=`-Sprung meint immer den Reiter Aufträge: im Reiter Befehle hinge die
    // Auftragsliste nicht ein, und der Parameter würde nie angewendet und geräumt.
    reiter:
      (opts.reiter === 'befehle' || befehl !== undefined) && opts.auftrag === undefined
        ? 'befehle'
        : undefined,
    neu: opts.neu ? 1 : undefined,
    // Die Eingrenzung gilt der Auftragsliste; im Reiter Befehle gibt es sie nicht.
    nur: opts.reiter === 'befehle' || befehl !== undefined ? undefined : opts.nur,
    empf: opts.reiter === 'befehle' || befehl !== undefined ? undefined : opts.empf,
  });
}

/** `?nur=ueberfaellig`: offene Aufträge mit abgelaufener Frist (`ist_ueberfaellig`, LLH-2428). */
export type AuftraegeNur = 'ueberfaellig';
export const AUFTRAEGE_NUR_ERLAUBT: Record<AuftraegeNur, true> = { ueberfaellig: true };

/** Exhaustiver Record aus demselben Grund wie {@link ETB_TYP_ERLAUBT}. */
const AUFTRAEGE_REITER_ERLAUBT: Record<AuftraegeReiter, true> = {
  auftraege: true,
  befehle: true,
};

/** Umkehr von {@link auftraegePfad}: ein unbekannter oder fehlender Wert ergibt die Vorgabe. */
export function parseAuftraegeReiter(params: URLSearchParams): AuftraegeReiter {
  const reiter = params.get('reiter');
  return reiter && Object.prototype.hasOwnProperty.call(AUFTRAEGE_REITER_ERLAUBT, reiter)
    ? (reiter as AuftraegeReiter)
    : 'auftraege';
}

export function gefahrenPfad(einsatzId: number, opts: { gefahrengebiet?: number } = {}): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'gefahren'), { gefahrengebiet: opts.gefahrengebiet });
}

/**
 * Lagekarte, optional mit vorselektiertem Gefahrengebiet: die Karte selektiert das Gebiet und
 * fliegt es an (keine Detailseite je Gebiet).
 */
export function lagekartePfad(
  einsatzId: number,
  opts: {
    gefahrengebiet?: number;
    ansicht?: number;
    snapshot?: number;
    /**
     * `zurueck`: der Auftrag kommt von der Seite des Datensatzes oder aus dem Seitenblick der
     * Betroffenen, die Karte bietet danach „Zurück zu …“ an (LLH-1125). Das Ziel leitet
     * `rueckwegPfad` aus Typ, Kennung und diesem Merker ab.
     */
    platzieren?: { typ: PlatzierenZielTyp; id: number; zurueck?: VerortungHerkunft };
    zeichnen?: ZeichnenAuftrag;
    zentrum?: Kartenzentrum;
    /** Adresssuche (LFH-638): die Karte übernimmt den Text ins Suchfeld und sucht ihn. */
    ort?: string;
    evakuierungsbezirk?: number;
    /** Fokus auf einen Einsatzabschnitt (LLH-1057): die Karte fokussiert ihn und räumt den Parameter. */
    abschnitt?: number;
  } = {},
): string {
  return mitQuery(einsatzModulPfad(einsatzId, 'lagekarte'), {
    gefahrengebiet: opts.gefahrengebiet,
    // Bezirksfläche: die Karte wählt eine Zone des Bezirks, fliegt hin und räumt den Parameter.
    evakuierungsbezirk: opts.evakuierungsbezirk,
    ansicht: opts.ansicht,
    // Historien-Modus: ?snapshot=<id> zeigt den eingefrorenen Stand (schreibgeschützt).
    snapshot: opts.snapshot,
    // Platzier-Auftrag: der nächste Klick auf die Karte setzt die Koordinate dieses Objekts.
    platzieren: opts.platzieren ? `${opts.platzieren.typ}:${opts.platzieren.id}` : undefined,
    // Herkunft des Auftrags (LLH-1125): nur ein Merker, nie ein Pfad — kein offener Weiterleiter.
    zurueck:
      opts.platzieren?.zurueck === 'blick' ? 'blick' : opts.platzieren?.zurueck ? 1 : undefined,
    // Zeichnen-Auftrag (LFH-825): die Karte betritt den Zonen-Zeichenmodus dieses Typs und räumt.
    zeichnen: opts.zeichnen
      ? opts.zeichnen.form
        ? `${opts.zeichnen.typ}:${opts.zeichnen.form}`
        : opts.zeichnen.typ
      : undefined,
    // Vorbelegung eines Kreises (LLH-1043): nur mit der Form `kreis`, sonst ohne Bedeutung.
    radius:
      opts.zeichnen?.form === 'kreis' && opts.zeichnen.radius != null
        ? String(opts.zeichnen.radius)
        : undefined,
    mitte:
      opts.zeichnen?.form === 'kreis' && opts.zeichnen.mitte
        ? `${runde5(opts.zeichnen.mitte.lat)},${runde5(opts.zeichnen.mitte.lon)}`
        : undefined,
    // Bezug des Zeichnen-Auftrags (LLH-1069): die neue Fläche gehört diesem Evakuierungsbezirk.
    bezirk: opts.zeichnen?.bezirk,
    // Kartenmittelpunkt (Koordinatensprung der Sprungpalette): die Karte fliegt hin und räumt den
    // Parameter. Fünf Nachkommastellen ≙ rund 1 m.
    zentrum: opts.zentrum ? `${runde5(opts.zentrum.lat)},${runde5(opts.zentrum.lon)}` : undefined,
    // Adresssuche der Sprungpalette (LFH-638): Suchfeld der Leiste vorbelegen, suchen, räumen.
    ort: opts.ort,
    // Abschnittsfokus (LLH-1057): Darstellung, nicht gespeichert — die Karte fokussiert und räumt.
    abschnitt: opts.abschnitt,
  });
}

/** Ein WGS84-Punkt, auf den die Lagekarte springen soll. */
interface Kartenzentrum {
  lat: number;
  lon: number;
}

/** Rundet auf fünf Nachkommastellen, ohne abschliessende Nullen in die URL zu schreiben. */
function runde5(x: number): string {
  return String(Number(x.toFixed(5)));
}

/**
 * Liest den Kartenmittelpunkt aus `?zentrum=<lat>,<lon>` zurück.
 * Unbrauchbares wird GANZ verworfen — eine halbe Koordinate schickte die Karte auf den
 * Nullmeridian. Der Wertebereich wird mitgeprüft, weil der Parameter ein Fremd-Link sein kann.
 */
export function parseKartenzentrum(wert: string | null | undefined): Kartenzentrum | null {
  if (!wert) return null;
  const teile = wert.split(',');
  if (teile.length !== 2 || teile.some((t) => t.trim() === '')) return null;
  const [lat, lon] = teile.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/**
 * Objekttypen, die von außen zum Verorten auf die Karte geschickt werden können — bewusst
 * enger als der karteninterne `PlatzierenPunktTyp`. Wer erweitert, prüft
 * `pages/LagekartePage.tsx` mit.
 */
export type PlatzierenZielTyp =
  | 'schaden'
  | 'uhs'
  | 'person'
  | 'betreuungsstelle'
  | 'bereitstellungsraum'
  | 'tier'
  | 'sammelstelle';

/** Exhaustiv: ein neuer Zieltyp bricht den Typcheck, statt im Parser still zu fehlen. */
const PLATZIEREN_ZIEL_ERLAUBT: Record<PlatzierenZielTyp, true> = {
  schaden: true,
  uhs: true,
  // Fundort-Koordinate einer Person („Auf Lagekarte verorten" der Detailseite).
  person: true,
  // Betreuungsstelle („Auf Karte verorten" der Betreuungsseite).
  betreuungsstelle: true,
  // Bereitstellungsraum („Auf Karte verorten" der BR-Detailseite, LLH-1107).
  bereitstellungsraum: true,
  // Fundort eines Tiers („Auf Karte verorten" der Tier-Detailseite, LLH-1123).
  tier: true,
  // Sammelstelle eines Evakuierungsbezirks (LLH-1393), die Kennung ist die des Bezirks.
  sammelstelle: true,
};

/**
 * Liest den Platzier-Auftrag aus `?platzieren=<typ>:<id>` zurück: ein unbekannter Typ oder eine
 * unbrauchbare Id liefern `null`, kein halb gefülltes Objekt. Der Aufrufer räumt den Parameter,
 * sonst ginge die Karte bei jedem Neuladen erneut in den Modus.
 */
export function parsePlatzierenAuftrag(
  wert: string | null | undefined,
): { typ: PlatzierenZielTyp; id: number } | null {
  if (!wert) return null;
  const [typ, roheId] = wert.split(':');
  if (!typ || !Object.prototype.hasOwnProperty.call(PLATZIEREN_ZIEL_ERLAUBT, typ)) return null;
  const id = parseRouteId(roheId);
  return id == null ? null : { typ: typ as PlatzierenZielTyp, id };
}

/**
 * Woher ein Verortungsauftrag kam: `true` von der Seite des Datensatzes, `'blick'` aus dem
 * Seitenblick neben der Liste der Betroffenen, `false` ohne Rückweg.
 */
export type VerortungHerkunft = boolean | 'blick';

/**
 * Liest den Merker `?zurueck=1` oder `?zurueck=blick` eines Verortungsauftrags (LLH-1125). Nur
 * genau diese beiden zählen: der Wert ist nie ein Pfad oder eine Adresse, sonst wäre die Karte ein
 * offener Weiterleiter.
 */
export function parseZurueck(wert: string | null | undefined): VerortungHerkunft {
  return wert === 'blick' ? 'blick' : wert === '1';
}

/**
 * Rückweg nach dem Verorten: die Seite, von der der Auftrag kam, allein aus Typ und Kennung
 * (LLH-1125, Spec `lagekarte-verortungsauftrag`). Exhaustiv: ein neuer Zieltyp bricht den
 * Typcheck, bis er hier sein Ziel bekommt.
 */
const RUECKWEG: Record<PlatzierenZielTyp, ((einsatzId: number, id: number) => string) | null> = {
  person: personDetailPfad,
  schaden: schadenDetailPfad,
  betreuungsstelle: betreuungsstellePfad,
  bereitstellungsraum: bereitstellungsraumDetailPfad,
  tier: tiereDetailPfad,
  sammelstelle: evakuierungsbezirkPfad,
  // Die UHS hat keinen äußeren Verortungseinstieg: sie wird auf der Karte über „Nicht verortet“
  // verortet, es gibt keine Seite, zu der man zurückwollte.
  uhs: null,
};

/** `blick`: neben die Liste statt auf die Seite, denn deren Aufruf wird protokolliert. Nur Personen. */
export function rueckwegPfad(
  einsatzId: number,
  typ: PlatzierenZielTyp,
  id: number,
  herkunft: VerortungHerkunft = true,
): string | null {
  if (herkunft === 'blick') return typ === 'person' ? personenPfad(einsatzId, { blick: id }) : null;
  if (!Object.prototype.hasOwnProperty.call(RUECKWEG, typ)) return null;
  const ziel = RUECKWEG[typ];
  return ziel ? ziel(einsatzId, id) : null;
}

/**
 * Form eines Zeichnen-Auftrags. Deutsch und sprechend, weil der Link ein äußerer Vertrag ist; die
 * Übersetzung in den Kartenmodus steht in `pages/lagekarte/zeichenAuftrag.ts`. `kreis` (LLH-1043)
 * gilt nur für Flächentypen.
 */
export type ZeichnenForm = 'flaeche' | 'linie' | 'kreis';

/**
 * Ein Zeichnen-Auftrag `?zeichnen=<zonentyp>[:flaeche|:linie|:kreis]` (LFH-825, LLH-1043).
 *
 * Mit der Form `kreis` belegen `&radius=<m>` und `&mitte=<lat>,<lon>` den Kreis vor
 * ({@link parseKreisVorbelegung}); die Bestätigung bleibt beim Menschen. Ein äußerer, stabiler
 * Vertrag (Spec `lagekarte-zeichnen`, „Zeichnen per Link“): das Anlegen eines
 * Evakuierungsbezirks verlinkt `?zeichnen=evakuierungsbezirk:kreis&radius=…&mitte=…`.
 */
export interface ZeichnenAuftrag {
  typ: ZoneTyp;
  form?: ZeichnenForm;
  /** Vorbelegter Radius in Metern; nur mit `form: 'kreis'`. */
  radius?: number;
  /** Vorbelegte Mitte; nur mit `form: 'kreis'`. */
  mitte?: Kartenzentrum;
  /**
   * `&bezirk=<id>` (LLH-1069): die Fläche gehört diesem Evakuierungsbezirk; nur am Typ
   * `evakuierungsbezirk` ({@link parseZeichnenBezug}). Ob es den Bezirk gibt, prüft die Lagekarte.
   */
  bezirk?: number;
}

/**
 * Exhaustiv über die Zonentypen der API: ein neuer Typ bricht den Typcheck, statt im Parser still
 * zu fehlen. Ob die Karte ihn zeichnen kann und in welcher Geometrie, entscheidet erst die
 * Lagekarte über `ZONE_TYPEN` — das Routing-Modul bleibt frei von Seitenbezügen.
 */
const ZEICHNEN_TYP_ERLAUBT: Record<ZoneTyp, true> = {
  gefahrengebiet: true,
  absperrbereich: true,
  absperrgrenze: true,
  sperrgebiet: true,
  freie_skizze: true,
  evakuierungsbezirk: true,
};

const ZEICHNEN_FORM_ERLAUBT: Record<ZeichnenForm, true> = {
  flaeche: true,
  linie: true,
  kreis: true,
};

const istEigenerSchluessel = (o: object, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, k);

/**
 * Liest den Zeichnen-Auftrag aus `?zeichnen=<zonentyp>[:flaeche|:linie]` zurück (LFH-825):
 * unbekannter Typ, unbekannte Form oder überzählige Teile liefern `null`, kein halb gefülltes
 * Objekt. Ob die Form zur Geometrie des Typs passt, prüft die Lagekarte. Der Aufrufer räumt den
 * Parameter, sonst ginge die Karte bei jedem Neuladen erneut in den Modus.
 */
export function parseZeichnenAuftrag(wert: string | null | undefined): ZeichnenAuftrag | null {
  if (!wert) return null;
  const teile = wert.split(':');
  if (teile.length > 2) return null;
  const [typ, form] = teile;
  if (!typ || !istEigenerSchluessel(ZEICHNEN_TYP_ERLAUBT, typ)) return null;
  if (form === undefined) return { typ: typ as ZoneTyp };
  if (!istEigenerSchluessel(ZEICHNEN_FORM_ERLAUBT, form)) return null;
  return { typ: typ as ZoneTyp, form: form as ZeichnenForm };
}

/**
 * Liest die Vorbelegung eines Kreis-Auftrags aus `?radius=<m>` und `?mitte=<lat>,<lon>` (LLH-1043).
 * Jeder Teil steht für sich: ein unbrauchbarer fällt weg, der andere bleibt, und der Kreis-Modus
 * startet trotzdem — gespeichert wird erst, wenn der Mensch übernimmt. Der Radius ist eine Zahl in
 * Dezimalschreibweise, größer 0 und höchstens `KREIS_RADIUS_M_MAX`; die Mitte wie `?zentrum=`.
 */
export function parseKreisVorbelegung(
  radius: string | null | undefined,
  mitte: string | null | undefined,
): { radius?: number; mitte?: Kartenzentrum } {
  const aus: { radius?: number; mitte?: Kartenzentrum } = {};
  if (radius != null && /^\d+(\.\d+)?$/.test(radius.trim())) {
    const r = Number(radius.trim());
    if (r > 0 && r <= KREIS_RADIUS_M_MAX) aus.radius = r;
  }
  const m = parseKartenzentrum(mitte);
  if (m) aus.mitte = m;
  return aus;
}

/**
 * Ergänzt einen Zeichnen-Auftrag um seinen Bezug `?bezirk=<id>` (LLH-1069). Ohne `bezirk` bleibt der
 * Auftrag, wie er ist. Ein Bezug gilt nur am Typ `evakuierungsbezirk` und nur mit gültiger Kennung;
 * sonst liefert die Funktion `null` und verwirft damit den GANZEN Auftrag — eine Fläche ohne den
 * verlangten Bezug zu zeichnen, wäre still etwas anderes als bestellt. Ein Bezug ohne Auftrag ist
 * keiner. Getrennt von {@link parseZeichnenAuftrag}, damit dessen Vertrag unberührt bleibt.
 */
export function parseZeichnenBezug(
  auftrag: ZeichnenAuftrag | null,
  bezirk: string | null | undefined,
): ZeichnenAuftrag | null {
  if (!auftrag) return null;
  if (bezirk == null) return auftrag;
  if (auftrag.typ !== 'evakuierungsbezirk') return null;
  const id = parseRouteId(bezirk);
  return id == null ? null : { ...auftrag, bezirk: id };
}

// ── Route-Param-Robustheit ───────────────────────────────────────────────────

/**
 * Parst einen Route-Parameter zu einer gültigen Entitäts-ID oder `null`: nur positive
 * Ganzzahlen (`''`, Dezimal-, Negativ- und Nicht-Zahl-Werte fallen weg).
 */
export function parseRouteId(param: string | undefined): number | null {
  if (param == null || param.trim() === '') return null;
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// ── Sektions-Routen der Einsatz-Einstellungen ────────────────────────────────

/** Die Sektionen von `/einsaetze/:id/einstellungen`. */
export type EinstellungenSektion =
  | 'allgemein'
  | 'verhalten'
  | 'aufbewahrung'
  | 'module'
  | 'pegel'
  | 'kennzahlen'
  | 'abloesung'
  | 'unterkunft'
  | 'benachrichtigungen'
  | 'geraete'
  | 'zugriff'
  | 'speicher'
  | 'anzeige';

/**
 * Sektionen in Bedienreihenfolge — EINE Wahrheit für Tab-Band, Routentabelle und das Ziel des
 * baren Modulpfades: ein Tab ohne Route wäre ein toter Klick, eine Route ohne Tab unerreichbar.
 * Die **erste** Sektion ist das Redirect-Ziel; die Reihenfolge ist deshalb gepinnt.
 */
export const EINSTELLUNGEN_SEKTIONEN: readonly { key: EinstellungenSektion; label: string }[] = [
  { key: 'allgemein', label: 'Allgemein' },
  { key: 'verhalten', label: 'Verhalten & Automatik' },
  { key: 'aufbewahrung', label: 'Aufbewahrung' },
  { key: 'module', label: 'Module' },
  // Hinten angehängt: die erste Sektion ist das Redirect-Ziel.
  { key: 'pegel', label: 'Pegel' },
  // Wahl der Lagekennzahlen im Kennzahlenband (LLH-1371): neben dem Pegel, der die andere
  // Lageplatz-Entscheidung in den Einstellungen ist.
  { key: 'kennzahlen', label: 'Kennzahlen' },
  // Vorgabe des Einsatzes für die Ablösung (LLH-1122): Schichtmodell, Rechte wie die
  // Abschnittsvorgabe.
  { key: 'abloesung', label: 'Ablösung' },
  // Richtwerte des Unterkunftsrechners (LLH-1520): überschreiben die der Organisation.
  { key: 'unterkunft', label: 'Unterkunft' },
  // Vorgabe je Funktion (LLH-1421): wer welche Eingänge still bekommt; Rechte wie die übrigen
  // Einstellungen.
  { key: 'benachrichtigungen', label: 'Benachrichtigungen' },
  // Gerätekopplung (LFH-892): nur die Einsatzleitung koppelt, die Sektion erklärt das selbst.
  { key: 'geraete', label: 'Geräte' },
  // Mitglieder und Rollen (LFH-1170): von den Einsatzdaten hierher, dieselbe Rechtegrenze wie
  // die Gerätekopplung.
  { key: 'zugriff', label: 'Zugriff' },
  // Belegung der Dateien des Einsatzes (LLH-2459): Ziel des Hinweises „Viel Speicher belegt“;
  // nur lesend, aufgeräumt wird am Ort der Ablage. Vor „Anzeige“, die gerätebezogen zuletzt steht.
  { key: 'speicher', label: 'Speicher' },
  // Licht, Hand, Helligkeit dieses Geräts (LLH-1730, Wörter LLH-2688): dort, wo man Einstellungen
  // sucht. Keine Einstellung des Einsatzes, deshalb ohne Recht und zuletzt. Im neuen Rahmen fehlt
  // der Reiter (`EinsatzEinstellungenPage`), dort stehen sie unter „Umstände“ im Kopf.
  { key: 'anzeige', label: 'Umstände' },
];

/**
 * Sektions-Route der Einsatz-Einstellungen. Ohne Sektion der bare Modulpfad, der auf die erste
 * Sektion umleitet. `neu` ist der Auftrag der Schnellaktion „Mitglied aufnehmen“ (LFH-1170): die
 * Sektion „Zugriff“ öffnet damit die Personenauswahl. `einheit` ist der Auftrag „Gerät koppeln“
 * aus dem Einheiten-Detail (LLH-1579): die Sektion „Geräte“ öffnet die Kopplung vorbelegt.
 * `kopplung` ist der Auftrag „Verlängern“ aus „Kopplung läuft ab“ (LLH-2429): die Sektion
 * „Geräte“ hebt die Kopplung hervor und öffnet „Verlängern“, solange sie läuft.
 */
export function einsatzEinstellungenPfad(
  einsatzId: number,
  sektion: EinstellungenSektion = 'allgemein',
  opts: { neu?: boolean; einheit?: number; kopplung?: number } = {},
): string {
  return mitQuery(`${einsatzModulPfad(einsatzId, 'einstellungen')}/${sektion}`, {
    neu: opts.neu ? 1 : undefined,
    einheit: opts.einheit,
    kopplung: opts.kopplung,
  });
}

// ── Gerätekopplung (LFH-892) ─────────────────────────────────────────────────

/** Einlöseseite eines Kopplungscodes. Ohne Einsatz-Präfix: das Gerät kennt seinen Einsatz erst
 *  nach dem Einlösen. */
// ── Benachrichtigungen (kcjecn9e D6) ─────────────────────────────────────────────

/** Einstellungen der eigenen Benachrichtigungen, im Benutzermenü. */
export const BENACHRICHTIGUNGEN_PFAD = '/benachrichtigungen';

// ── Hilfe (LFH-1096) ─────────────────────────────────────────────────────────

/** Hilfe-Seite; offen ohne Anmeldung, auch für gekoppelte Geräte. */
export const HILFE_PFAD = '/hilfe';

/**
 * Ohne Kapitel zeigt die Hilfe alle Kapitel der Gruppe hintereinander (Einweisungsmappe), mit
 * Kapitel nur dieses. Die Gruppe reist in der Adresse; die Vorgabe `alle` steht nicht darin.
 *
 * `von` ist die Herkunft für den Rückmeldeweg, nur für eine Hilfe im neuen Tab, der den
 * History-State nicht erbt (LLH-1731 D5). Die Hilfe nimmt sie beim Öffnen aus der Adresse.
 */
export function hilfePfad(opts: { kapitel?: string; gruppe?: Gruppe; von?: string } = {}): string {
  const pfad = opts.kapitel ? `${HILFE_PFAD}/${opts.kapitel}` : HILFE_PFAD;
  return mitQuery(pfad, {
    gruppe: opts.gruppe === 'alle' ? undefined : opts.gruppe,
    von: opts.von,
  });
}

/** Gruppe aus der Adresse; Fehlendes oder Unbekanntes ist `alle`. */
export function parseHilfeGruppe(params: URLSearchParams): Gruppe {
  const wert = params.get('gruppe') ?? '';
  return istGruppe(wert) ? wert : 'alle';
}

export const KOPPELN_PFAD = '/koppeln';

/**
 * Adresse im QR-Code einer Kopplung: der Code steht im **Fragment** (`#…`), das der Browser nie
 * an den Server schickt — so landet er in keinem Zugriffslog (design.md D3).
 */
export function koppelnAdresse(origin: string, code: string): string {
  return `${origin}${KOPPELN_PFAD}#${encodeURIComponent(code)}`;
}

/** Weiche der Helfer-App im Browser (Helfer-App): ohne Sitzung, der Code steht im Fragment. */
export const HELFER_PFAD = '/helfer';

/**
 * Adresse im QR-Code einer Helfer-Einladung: `https://<server>/helfer#<CODE>`. Der Code steht im
 * Fragment, das der Browser nie an den Server schickt (wie {@link koppelnAdresse}); die Kamera
 * öffnet damit die Weiche, die App liest dieselbe Adresse direkt.
 */
export function helferAdresse(origin: string, code: string): string {
  return `${origin}${HELFER_PFAD}#${encodeURIComponent(code)}`;
}

/**
 * Deeplink in die App „Lageline Helfer“: `lifeline-helfer://anmelden?server=<origin>#<CODE>`. Der
 * Server steht als Abfrage, der Code wieder nur im Fragment. Ein Origin trägt weder `?` noch `#`
 * noch `&`, `:` und `/` sind in der Abfrage erlaubt (RFC 3986): er steht unkodiert, so wie die
 * App ihn als Serveradresse prüft.
 */
export function helferAppLink(origin: string, code: string): string {
  return `lifeline-helfer://anmelden?server=${origin}#${encodeURIComponent(code)}`;
}

/**
 * Deeplink des Org-QR in die App „Lageline Helfer“ (LLH-2456):
 * `lifeline-helfer://heimat?server=<origin>#<CODE>`. Aufbau wie {@link helferAppLink}; die App
 * liest ihn wie den Org-QR `https://<server>/helfer-org#<CODE>` (Heimat und Antrag auf Freischaltung).
 */
export function helferOrgAppLink(origin: string, code: string): string {
  return `lifeline-helfer://heimat?server=${origin}#${encodeURIComponent(code)}`;
}

/** Bereich „Helfer“ der Geräte-Sektion (Ziel des Hinweises im Einsatzkopf). */
export function einsatzHelferPfad(einsatzId: number): string {
  return `${einsatzEinstellungenPfad(einsatzId, 'geraete')}#helfer`;
}

/** Seite des Lagebilds für Externe (LLH-1496), ohne Sitzung. */
export const EXTERN_PFAD = '/extern';

/** Seite für Externe, die Dateien in den Dokumenten-Eingang laden (LLH-2292), ohne Sitzung. */
export const EINGANG_PFAD = '/eingang';

/**
 * Adresse im QR-Code der Anzeige (LLH-2292, ADR-0173): der Code steht im Fragment, das der
 * Browser nie an den Server schickt (wie {@link lagebildExternAdresse}).
 */
export function dokumentEingangAdresse(origin: string, code: string): string {
  return `${origin}${EINGANG_PFAD}#${encodeURIComponent(code)}`;
}

/**
 * Link auf das Lagebild für Externe (LLH-1496, design.md D1): der Schlüssel steht im Fragment,
 * das der Browser nie an den Server schickt (wie {@link koppelnAdresse}).
 */
export function lagebildExternAdresse(origin: string, schluessel: string): string {
  return `${origin}${EXTERN_PFAD}#${encodeURIComponent(schluessel)}`;
}

/** Startseite eines gekoppelten Geräts; die Hülle wählt darunter die Ansicht. */
export const GERAET_START_PFAD = '/geraet';

/*
 * Pfade der Gerätehülle (LFH-892, design.md D9). Die Einsatz-ID steht wie unter `/einsaetze` als
 * Segment `:id`, die Detailkennungen tragen dieselben Namen (`:personId`, `:uhsId`): die geteilten
 * Seiten lesen sie unverändert über `useParams`.
 */

/** Patientenliste der UHS eines Geräts, Startseite von Tablet und Laptop. */
export function geraetPatientenPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/patienten`;
}

export function geraetPersonPfad(einsatzId: number, personId: number): string {
  return `${geraetPatientenPfad(einsatzId)}/${personId}`;
}

export function geraetAufnahmePfad(einsatzId: number, opts: { uhs?: number } = {}): string {
  return mitQuery(`${GERAET_START_PFAD}/${einsatzId}/aufnahme`, { uhs: opts.uhs });
}

/** Grundriss der eigenen UHS. */
export function geraetUhsPfad(einsatzId: number, uhsId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/uhs/${uhsId}`;
}

/** Großbild des Lagemonitors. */
export function geraetMonitorPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/monitor`;
}

/** Bereich „UHS“ des UHS-Laptops: Plätze, Material, Meldungen, Dateien der eigenen UHS. */
export function geraetStellePfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/stelle`;
}

/** Reiter „Material“ der eigenen Stelle (LLH-2536): die Posten am eigenen Ort. */
export function geraetMaterialPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/material`;
}

/** Ein Posten im Reiter „Material“ (LLH-2536): Zählseite eines Verbrauchsguts, Status eines Geräts. */
export function geraetMaterialPostenPfad(einsatzId: number, emId: number): string {
  return `${geraetMaterialPfad(einsatzId)}/${emId}`;
}

/** Betroffene der eigenen Betreuungsstelle, Startseite ihres Geräts (LFH-1041). */
export function geraetBetroffenePfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/betroffene`;
}

export function geraetBetroffenerPfad(einsatzId: number, personId: number): string {
  return `${geraetBetroffenePfad(einsatzId)}/${personId}`;
}

/** Aufnahme in die eigene Betreuungsstelle; die Stelle setzt der Server. */
export function geraetBetroffenAufnahmePfad(einsatzId: number): string {
  return `${geraetBetroffenePfad(einsatzId)}/aufnahme`;
}

/** Bereich „Stelle“ der Betreuungsstelle: Belegung, Meldeverlauf, Meldungen. */
export function geraetBetreuungPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/betreuung`;
}

/**
 * Registrierliste drucken am Gerät „Betreuungsstelle“ (LLH-1616): ohne Stelle in der Adresse,
 * es gilt die gebundene. Wahl wie {@link registrierlisteDruckPfad}.
 */
export function geraetRegistrierlisteDruckPfad(
  einsatzId: number,
  wahl: RegistrierlisteDruckWahl = {},
): string {
  return mitQuery(`${geraetBetreuungPfad(einsatzId)}/registrierliste/druck`, {
    unvertraeglichkeiten: wahl.unvertraeglichkeiten ? 1 : undefined,
  });
}

/** Eigener Bereitstellungsraum eines BR-Geräts (LFH-1042), Startseite der Ansicht. */
export function geraetBrPfad(einsatzId: number, brId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/br/${brId}`;
}

/** „Weitergeben“ eines Postens am BR-Gerät an eine Einheit im Raum (LLH-2537). */
export function geraetMaterialWeitergebenPfad(einsatzId: number, emId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/material/${emId}/weitergeben`;
}

/**
 * Meldungen an die Einsatzleitung eines Geräts ohne eigenen Stellenbereich (Bereitstellungsraum,
 * Verpflegung). `inhalt` belegt das Formular vor; die Seite nimmt ihn danach aus der Adresse.
 */
export function geraetMeldungenPfad(einsatzId: number, opts: { inhalt?: string } = {}): string {
  return mitQuery(`${GERAET_START_PFAD}/${einsatzId}/meldungen`, { inhalt: opts.inhalt });
}

/**
 * Vorbelegter Inhalt aus `?inhalt=` ({@link geraetMeldungenPfad}): getrimmt, auf die Grenze des
 * Inhalts gekappt (das Feld kappt beim Vorbelegen nicht selbst); leer heißt `null`.
 */
export function parseMeldungInhalt(params: URLSearchParams): string | null {
  const inhalt = params.get('inhalt')?.trim().slice(0, ETB_INHALT_MAX).trim();
  return inhalt ? inhalt : null;
}

/**
 * „Nachschub melden“ am Material-Gerät (LLH-2538): UHS-Tablet, UHS-Laptop und Bereitstellungsraum.
 * Mit `ausfall` die Ausfall-Meldung eines Geräts (Kennung des Postens). Liegt neben den
 * Postenseiten unter `material/`, damit das Navigationsziel „Material“ aktiv bleibt.
 */
export function geraetNachschubPfad(einsatzId: number, opts: { ausfall?: number } = {}): string {
  return mitQuery(`${GERAET_START_PFAD}/${einsatzId}/material/nachschub`, {
    ausfall: opts.ausfall,
  });
}

/** Verpflegung des Verpflegungsgeräts (LFH-1044), Startseite der Ansicht. */
export function geraetVerpflegungPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/verpflegung`;
}

/** Ausgabeansicht eines Zeitfensters am Verpflegungsgerät (LLH-1032); die Startseite bleibt die Liste. */
export function geraetVerpflegungAusgabePfad(
  einsatzId: number,
  zeitfensterId: number,
  opts: { stelle?: number } = {},
): string {
  return mitQuery(`${geraetVerpflegungPfad(einsatzId)}/${zeitfensterId}/ausgabe`, {
    stelle: opts.stelle,
  });
}

/** Startseite des Abschnittsgeräts (LFH-1043): der eigene Abschnitt mit seinen Einheiten. */
export function geraetAbschnittPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/abschnitt`;
}

/** Aufträge an den Bereich des Abschnittsgeräts; beim Einheitengerät die Startseite (LLH-1579). */
export function geraetAuftraegePfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/auftraege`;
}

/** Meldung des Abschnitts- oder Einheitengeräts an die Einsatzleitung. */
export function geraetMeldenPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/melden`;
}

/** Kontakte der eigenen Einheit am Einheitengerät (LLH-1580). */
export function geraetKontaktePfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/kontakte`;
}

/** Status der eigenen Einheit am Einheitengerät (LLH-1579). */
export function geraetStatusPfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/status`;
}

/** Karte des Abschnittsgeräts. */
export function geraetKartePfad(einsatzId: number): string {
  return `${GERAET_START_PFAD}/${einsatzId}/karte`;
}

/** Seite nach dem Ende einer Kopplung (Widerruf, Ablauf, Einsatzabschluss): statt der Anmeldung. */
export const KOPPLUNG_BEENDET_PFAD = '/kopplung-beendet';

// ── Listenzustand (LLH-1086) ─────────────────────────────────────────────────

/**
 * Sortierung, Spaltenfilter und Suchbegriff einer Liste, wie sie in der Adresse stehen (LLH-1086,
 * Spec `tabellen-sortieren-filtern`). `sortierung`: `undefined` = Vorgabe der Seite (steht nicht in
 * der Adresse), `null` = bewusst unsortiert (`sort=aus`). Spalten und Werte sind hier noch
 * ungeprüfte Zeichenketten; gegen das Spaltenregister prüft `components/listenGedaechtnis.ts`.
 */
export interface ListenZustandAdresse {
  sortierung: { spalte: string; richtung: 'auf' | 'ab' } | null | undefined;
  filter: Readonly<Record<string, readonly string[]>>;
  suche: string;
}

const SORT_PARAM = 'sort';
const SUCHE_PARAM = 'q';
const FILTER_PRAEFIX = 'f.';
/** Kein Filtername: als Schlüssel eines Objektliterals verbiegt er den Prototyp (LLH-2090). */
const PROTO = '__proto__';
const SORT_AUS = 'aus';

function istListenParam(name: string): boolean {
  return name === SORT_PARAM || name === SUCHE_PARAM || name.startsWith(FILTER_PRAEFIX);
}

/** Kopie der Adresse ohne Suchbegriff (Liste mit `sucheInAdresse: false`, LLH-1096). */
export function ohneListenSuche(params: URLSearchParams): URLSearchParams {
  const kopie = new URLSearchParams(params);
  kopie.delete(SUCHE_PARAM);
  return kopie;
}

/** Trägt die Adresse einen Listenzustand? Sonst gilt der gemerkte Stand der Seite. */
export function hatListenZustand(params: URLSearchParams): boolean {
  return [...params.keys()].some(istListenParam);
}

/**
 * Schreibt den Listenzustand in eine KOPIE von `params` (`?sort=frist:auf&f.ausmass=gross,mittel&q=…`):
 * alte Listenparameter gehen, fremde (`?neu=1`, `?einheit=`) bleiben. Leere Filter und eine Suche
 * aus Leerraum fallen heraus. Die Werte eines Filters stehen kommagetrennt, jeder einzeln kodiert,
 * damit ein Komma im Wert die Liste nicht zerbricht.
 */
export function listenZustandParams(
  params: URLSearchParams,
  zustand: ListenZustandAdresse,
): URLSearchParams {
  const neu = new URLSearchParams();
  for (const [name, wert] of params) if (!istListenParam(name)) neu.append(name, wert);
  const { sortierung } = zustand;
  if (sortierung === null) neu.set(SORT_PARAM, SORT_AUS);
  else if (sortierung) neu.set(SORT_PARAM, `${sortierung.spalte}:${sortierung.richtung}`);
  for (const [spalte, werte] of Object.entries(zustand.filter)) {
    if (werte.length === 0 || spalte === PROTO) continue;
    neu.set(`${FILTER_PRAEFIX}${spalte}`, werte.map(encodeURIComponent).join(','));
  }
  const suche = zustand.suche.trim();
  if (suche !== '') neu.set(SUCHE_PARAM, zustand.suche);
  return neu;
}

/**
 * Umkehr von {@link listenZustandParams}. Eine kaputte Sortierung (ohne Richtung, unbekannte
 * Richtung) wird GANZ verworfen und gilt als Vorgabe, wie ein unbekannter Typ bei
 * {@link parseEtbFilter}.
 */
export function parseListenZustand(params: URLSearchParams): ListenZustandAdresse {
  let sortierung: ListenZustandAdresse['sortierung'];
  const sort = params.get(SORT_PARAM);
  if (sort === SORT_AUS) sortierung = null;
  else if (sort) {
    const trenner = sort.lastIndexOf(':');
    const spalte = sort.slice(0, trenner);
    const richtung = sort.slice(trenner + 1);
    if (trenner > 0 && (richtung === 'auf' || richtung === 'ab')) sortierung = { spalte, richtung };
  }
  const filter: Record<string, string[]> = {};
  for (const [name, wert] of params) {
    if (!name.startsWith(FILTER_PRAEFIX) || wert === '') continue;
    const spalte = name.slice(FILTER_PRAEFIX.length);
    // `filter['__proto__'] = …` setzte den Prototyp statt eines Schlüssels (LLH-2090); eine
    // Spalte dieses Namens gibt es nicht.
    if (spalte === '' || spalte === PROTO) continue;
    try {
      filter[spalte] = wert.split(',').map(decodeURIComponent);
    } catch {
      // Ein kaputtes `%` verwirft nur diesen Filter.
    }
  }
  return { sortierung, filter, suche: params.get(SUCHE_PARAM) ?? '' };
}
