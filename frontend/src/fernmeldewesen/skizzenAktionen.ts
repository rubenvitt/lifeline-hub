import type { SprechgruppeFelder } from '../api/sprechgruppen';
import type {
  Betriebsart,
  KommunikationsStelle,
  KommunikationsVerbindung,
  Komponentenart,
  Schriftfeld,
  Sprechgruppe,
  SkizzenBereich,
  SkizzenBezug,
  SkizzenKomponente,
  SkizzenLage,
  SkizzenVerbindung,
  Verbindungsart,
  Verbindungsmedium,
  Verbindungsstatus,
  Verkehrsart,
} from '../api/types';
import type { OFFEN_LASSEN } from '../components/InlineAngabe';
import type { VERWORFEN } from '../components/useFeldKonflikt';
import type { FesteVerbindung } from './eingabeAmOrt/kommunikationsangaben';

/**
 * Die Schreibwege der Fernmeldeskizze (LFH-893) als eine Schnittstelle zwischen Zeichenfläche
 * und Seite: `fernmeldewesen/FernmeldeskizzeBild.tsx` ruft nur diese Funktionen, `fernmeldewesen/useSkizzenAktionen.ts`
 * setzt sie gegen das API um (design.md D5, D14). Jede Funktion wirft bei Ablehnung den Fehler des
 * API-Clients; die Fläche zeigt den Grund am Element (`befehlsGrund`).
 *
 * Stellen werden über ihren Netzschlüssel angesprochen (`fs`, `ab-<id>`, `eh-<id>`, `ks-<id>`,
 * `ko-<id>`), Schienen über die Sprechgruppen-ID.
 */
export interface VerbindungsFelder {
  art: Verbindungsart;
  medium: Verbindungsmedium;
  status: Verbindungsstatus;
  verkehr?: Verkehrsart | null;
  hinweis?: string | null;
}

export interface BereichsFelder {
  bezeichnung?: string;
  x?: number;
  y?: number;
  breite?: number;
  hoehe?: number;
}

/** Externe Stellenarten des Kommunikationsplans, die in der Skizze angelegt werden dürfen. */
export type ExterneStellenart = Exclude<KommunikationsStelle['stellenart'], 'funktion'>;

export interface SkizzenAktionen {
  /** Lage speichern; `version` ist der zuletzt bekannte Stand (`null` = noch keine Zeile). 409 bei Abweichung. */
  verschiebe(
    element: string,
    lage: { x: number; y: number; breite?: number | null },
    version: number | null,
  ): Promise<SkizzenLage>;
  /**
   * Die Lage EINES Elements verwerfen, mit erwartetem Stand (409 bei Abweichung, ohne Zeile
   * nichts): Rückgängig nach dem ersten Verschieben eines auto-gelegten Elements (Review O3).
   */
  entferneLage(element: string, version: number): Promise<void>;
  /** Alle Lagen verwerfen („Neu anordnen“). */
  neuAnordnen(): Promise<void>;

  /** Eine Zuordnung setzen (idempotent). `status` nur bei externen Stellen. */
  ordneZu(stelle: string, sprechgruppeId: number, status?: Verbindungsstatus): Promise<void>;
  /** Eine Zuordnung lösen (idempotent). */
  loese(stelle: string, sprechgruppeId: number): Promise<void>;

  /** Legt eine einsatzlokale Sprechgruppe an (409 bei vorhandenem Namen). */
  legeSprechgruppeAn(bezeichnung: string, betriebsart: Betriebsart): Promise<Sprechgruppe>;
  /** Ändert nur die gesendeten Felder (409 bei vorhandenem Namen, 404 bei Katalog/fremd). */
  aendereSprechgruppe(id: number, felder: SprechgruppeFelder): Promise<Sprechgruppe>;
  /** Entfernt die Sprechgruppe; 404 gilt als erledigt, 409 (noch zugeordnet) wirft weiter. */
  entferneSprechgruppe(id: number): Promise<void>;

  legeVerbindungAn(
    von: SkizzenBezug,
    nach: SkizzenBezug,
    felder: VerbindungsFelder,
  ): Promise<SkizzenVerbindung>;
  aendereVerbindung(id: number, felder: Partial<VerbindungsFelder>): Promise<SkizzenVerbindung>;
  entferneVerbindung(id: number): Promise<void>;

  legeKomponenteAn(art: Komponentenart, bezeichnung?: string | null): Promise<SkizzenKomponente>;
  aendereKomponente(
    id: number,
    felder: { art?: Komponentenart; bezeichnung?: string | null },
  ): Promise<SkizzenKomponente>;
  entferneKomponente(id: number): Promise<void>;

  /**
   * Legt die Stelle im Kommunikationsplan an (eine Stelle, nicht zwei, D3) und gibt GENAU diese
   * zurück, wie der Server sie nennt (Review S4).
   */
  legeExterneStelleAn(
    stellenart: ExterneStellenart,
    bezeichnung: string,
  ): Promise<KommunikationsStelle>;
  /** Entfernt eine externe Stelle samt Kanälen, Verbindungen und Lage (Rückgängig des Anlegens). */
  entferneExterneStelle(id: number): Promise<void>;

  legeBereichAn(
    felder: Required<Omit<BereichsFelder, 'bezeichnung'>> & { bezeichnung?: string },
  ): Promise<SkizzenBereich>;
  aendereBereich(id: number, felder: BereichsFelder, version: number): Promise<SkizzenBereich>;
  entferneBereich(id: number): Promise<void>;

  /** Tri-State: fehlend = unverändert, `null` = leeren. */
  setzeSchriftfeld(felder: Partial<Schriftfeld>): Promise<Schriftfeld>;

  /**
   * Rufname im Datensatz der Stelle (Abschnitt, Einheit, Führungsstelle) mit Feld-CAS (LLH-1945):
   * `erwartet` ist der Rufname zu Beginn der Handlung, wie die Stelle ihn zeigte. Erfüllt mit dem
   * gespeicherten Rufnamen vor dem Schreiben (Wert der Gegenhandlung). Hat ein anderer Arbeitsplatz
   * ihn inzwischen geändert, fragt „Zwischenzeitlich geändert“; „Verwerfen“, Escape und Schließen
   * werfen {@link HandlungVerfallen}.
   */
  setzeRufname(
    stelle: string,
    rufname: string | null,
    erwartet: string | null,
  ): Promise<string | null>;

  /**
   * Festnetz, Mobil und E-Mail im Datensatz der Stelle (LLH-2600, Eingabe am Ort): je geändertem
   * Mittel die ERSTE Angabe ersetzen, entfernen (`null`) oder anfügen; weitere Angaben und Hinweise
   * bleiben. `beimOeffnen` ist die Liste zu Beginn der Handlung. Abschnitt, Einheit und
   * Führungsstelle ersetzen die Liste über ihr PATCH mit Feld-CAS (Rückfrage „Zwischenzeitlich
   * geändert“, verfallen wie bei {@link setzeRufname}); externe Stellen schreiben je Verbindung über
   * die Wege des Kommunikationsplans.
   */
  setzeVerbindungen(
    stelle: string,
    aenderung: Partial<Record<FesteVerbindung, string | null>>,
    beimOeffnen: readonly KommunikationsVerbindung[],
  ): Promise<void>;
}

/**
 * Eine Handlung ist nach der Rückfrage „Zwischenzeitlich geändert“ verfallen (LLH-1945): nichts ist
 * geschrieben, der frische Stand liegt im Cache. `ergebnis` sagt, ob die Eingabe offen bleibt
 * (`OFFEN_LASSEN`) oder schließt (`VERWORFEN`); ein Rückgängig-Schritt scheitert damit.
 */
export class HandlungVerfallen extends Error {
  readonly ergebnis: typeof OFFEN_LASSEN | typeof VERWORFEN;
  constructor(ergebnis: typeof OFFEN_LASSEN | typeof VERWORFEN) {
    super('Zwischenzeitlich geändert');
    this.name = 'HandlungVerfallen';
    this.ergebnis = ergebnis;
  }
}
