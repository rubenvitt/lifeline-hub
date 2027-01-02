import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { patcheEinsatz, type KopfdatenPatch } from '../../api/einsaetze';
import { aktualisiereUhs } from '../../api/einsatzUhs';
import { aktualisiereSchaden } from '../../api/einsatzSchaden';
import { verorteEinheit, type PositionPatch } from '../../api/einheiten';
import { verorteFahrzeug } from '../../api/einsatzFahrzeuge';
import { verortePerson } from '../../api/einsatzPersonal';
import { savePersonFeld } from '../../api/einsatzPerson';
import { aendereStelle } from '../../api/betreuung';
import { aktualisiereBr } from '../../api/einsatzBereitstellungsraum';
import { aktualisiereTier } from '../../api/einsatzTier';
import { aendereBezirk } from '../../api/evakuierung';
import { zeichneAbschnitt, type FlaechePatch } from '../../api/einsatzabschnitte';
import type { ZoneErwartetEingabe, ZonePatch } from '../../api/lagezonen';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  BetreuungsstellePatch,
  LageZone,
  ZoneTyp,
  FreiesZeichen,
  FreiesZeichenPatch,
  FreiesZeichenUpdate,
} from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { formatKoordinate } from '../../anzeige/format';
import { useFeldKonflikt, VERWORFEN } from '../../components/useFeldKonflikt';
import {
  type KartenSpeicherErgebnis,
  zeichenAltwert,
  zeichenEtikett,
  zeichenLeer,
  zeichenText,
  zonenAltwert,
  zonenEtikett,
  zonenLeer,
  zonenText,
} from './zonenKonflikt';
import { FACHAUFGABE_OPTIONS, ORGANISATION_OPTIONS } from './taktischesZeichen';
import {
  istLageTyp,
  loadLageStand,
  lageAusschnitt,
  lageFaecher,
  lageOrt,
  lageStandImCache,
  type LageFeld,
  type LageTyp,
  type LageWerte,
} from './lageStand';
import type { FachebeneQuelle } from '../../api/fachebenen';
import type { KarteMarker } from './marker';
import {
  ZU_VIELE_STUETZPUNKTE,
  kreisAusZone,
  kreisPolygon,
  parseGeometry,
  radiusGueltig,
  zuVieleStuetzpunkte,
  type GeoJsonGeometry,
  type GeoJsonPolygon,
  type GeoPunkt,
} from './geo';
import {
  istGeaendert,
  starteBearbeitung,
  wendeAn,
  type BearbeitungsAktion,
  type BearbeitungsStand,
} from './zonenBearbeitung';
import type { ZeichenModus } from './zeichnen';
import type { MessForm } from './messung';
import type { PlatzierenPunktTyp } from './Sidebar';
import { merkeZuletztVerwendet } from './zuletztVerwendet';
import { stempelName, stempelQuittung, type StempelBenennung } from './stempelName';
import { useOrgWortkatalog } from '../../zeichen/useOrgWortkatalog';
import type { BeginneKartenHandlung } from './useKartenFehler';
import type { PlatzierenZielTyp, VerortungHerkunft } from '../../routing/deeplinks';
import { einsatzAblage, type ZeichnungsAblage } from './zeichnungsAblage';

/** Zwei Tipps auf dieselbe Stelle binnen dieser Zeit sind ein Doppelklick, kein zweites Zeichen. */
const DOPPELTIPP_MS = 500;

/**
 * Form des Zonen-Zeichnens: die beiden terra-draw-Modi oder der Kreis um einen Punkt (LLH-1043),
 * der ohne terra-draw auskommt (Band `KreisSteuerung`, Vorschau `kreisVorschau.ts`).
 */

export type ZonenForm = ZeichenModus | 'kreis';
/** Stand eines Kreises im Entstehen: Mitte und Radius, beide noch offen. */
export interface KreisEntwurf {
  mitte: GeoPunkt | null;
  radiusM: number | null;
}
const KEIN_KREIS: KreisEntwurf = { mitte: null, radiusM: null };
/** Der Bezirk, dem eine per Link bestellte Fläche gehört (LLH-1069). */
export type ZeichenBezirk = { id: number; bezeichnung: string };
/**
 * Kreis einer bestehenden Zone im Kreis-Modus (LLH-1344, design.md D3): Kennung und der
 * gespeicherte Stand. „Übernehmen“ schreibt dann einen PATCH statt einer neuen Zone.
 */
export interface KreisBearbeitung {
  zoneId: number;
  mitte: GeoPunkt;
  radiusM: number;
  /** Die Zone beim Start: Altwert des Feld-CAS und Name in der Rückfrage (LLH-2745). */
  gesehen?: LageZone;
}

/** Weicht der laufende Kreis vom gespeicherten ab? */
export function kreisGeaendert(kreis: KreisEntwurf, b: KreisBearbeitung): boolean {
  return (
    kreis.mitte?.lat !== b.mitte.lat ||
    kreis.mitte?.lon !== b.mitte.lon ||
    kreis.radiusM !== b.radiusM
  );
}
/**
 * `kreis`: Vorbelegung beim Start (Link, Kontextmenü); nur mit `modus: 'kreis'`.
 * `bezirk`: die Fläche gehört diesem Evakuierungsbezirk (`?zeichnen=evakuierungsbezirk&bezirk=<id>`,
 * LLH-1069) — sie geht mit seiner Bezeichnung und Zuordnung hinaus, ohne Serie.
 */
export type ZoneEntwurf = {
  typ: ZoneTyp;
  modus: ZonenForm;
  farbe?: string;
  kreis?: KreisEntwurf;
  bezirk?: ZeichenBezirk;
  /** Nur mit `modus: 'kreis'`: der Kreis einer bestehenden Zone wird bearbeitet (LLH-1344). */
  bearbeiten?: KreisBearbeitung;
};
/**
 * Punktweise Bearbeitung einer bestehenden Zone (LLH-1344, design.md D2). `kreis`: die Zone ist
 * eine Kreiszone — nach dem Speichern ist sie es nicht mehr (Hinweis im Band).
 */
export interface ZonenBearbeitung {
  zoneId: number;
  typ: ZoneTyp;
  kreis: boolean;
  stand: BearbeitungsStand;
  speichern: boolean;
}

type PlatzierZiel = { typ: PlatzierenPunktTyp | 'einsatzort'; id: number };
/**
 * Was gerade verortet wurde (LLH-1125, Spec `lagekarte-verortungsauftrag`): Stoff der Rückmeldung
 * „<Kennung> verortet“. `zurueck` = der Auftrag kam von der Seite des Datensatzes, die Rückmeldung
 * trägt dann „Zurück zu …“.
 */
export type VerortetZiel = PlatzierZiel & { zurueck: VerortungHerkunft };
type ZoneBestaetigung = ZoneEntwurf & { geometrie: GeoJsonGeometry };

/**
 * Der aktive Interaktionsmodus der Lagekarte. Die wechselseitige Exklusivität folgt aus dem
 * Datentyp: es gibt genau ein Modus-Feld, ein neuer Modus ersetzt den alten.
 *
 * `zone` trägt ihre Bestätigungs-Phase als Sub-Zustand: der Entwurf bleibt sichtbar, bis
 * gespeichert oder verworfen wird.
 */
type KartenModus =
  | { art: 'idle' }
  /**
   * `auftrag`: gesetzt, wenn der Modus aus einem Verortungsauftrag von außen kommt
   * (`?platzieren=…`, LLH-1125); `null` beim Start in der Karte selbst („Nicht verortet“,
   * Einsatzort). Nur ein Auftrag endet in der Rückmeldung „verortet“.
   */
  | {
      art: 'platzieren';
      ziel: PlatzierZiel;
      auftrag: { zurueck: VerortungHerkunft } | null;
      /**
       * Gespeicherter Stand des Ziels zu Beginn (LLH-1945), Altwert des Feld-CAS; `undefined`, wenn
       * der Cache ihn beim Start nicht kannte.
       */
      beginn: LageWerte | undefined;
    }
  /**
   * Nach erfolgreichem Verorten eines Auftrags (LLH-1125): die Rückmeldung steht, bis jemand „Auf der Karte
   * bleiben“ wählt oder einen anderen Modus beginnt. Kein exklusiver Modus — die Karte ist wieder
   * frei bedienbar.
   */
  | { art: 'verortet'; ziel: VerortetZiel }
  /** `beginn`: Fläche und Zeichen des Abschnitts beim Start (LLH-1945), wie bei `platzieren`. */
  | { art: 'abschnitt'; id: number; beginn: LageWerte | undefined }
  /** `kreis`: der laufende Kreis (nur bei `entwurf.modus === 'kreis'` von Belang). */
  | {
      art: 'zone';
      entwurf: ZoneEntwurf;
      bestaetigung: ZoneBestaetigung | null;
      speichern: boolean;
      kreis: KreisEntwurf;
    }
  /**
   * Nach dem Speichern einer Fläche mit Bezirk (LLH-1069): die Rückmeldung „Gebiet für Bezirk …
   * gespeichert“ mit „Zurück zu …“ steht, bis jemand „Auf der Karte bleiben“ wählt oder einen
   * anderen Modus beginnt. Kein exklusiver Modus, wie `verortet`.
   */
  | { art: 'gebietGezeichnet'; bezirk: ZeichenBezirk }
  | { art: 'bild'; id: number }
  | { art: 'zeichen'; spec: FreiesZeichenUpdate; benennung: StempelBenennung }
  /** Punktweise Bearbeitung einer bestehenden Zone (LLH-1344). */
  | ({ art: 'bearbeiten'; gesehen?: LageZone } & ZonenBearbeitung)
  /**
   * Messen ist exklusiv wie die anderen Modi (ein Klick darf weder ein Panel öffnen noch verorten),
   * braucht aber kein Schreibrecht: gespeichert wird nichts.
   */
  | { art: 'messen'; form: MessForm };

type ModusAktion =
  | {
      t: 'platzieren';
      ziel: PlatzierZiel;
      auftrag?: { zurueck: VerortungHerkunft };
      beginn: LageWerte | undefined;
    }
  /**
   * Erfolg des Verortens: aus einem Auftrag die Rückmeldung, sonst Modusende wie bisher (LFH-765);
   * läuft kein Platzier-Modus mehr, No-op.
   */
  | { t: 'verortet'; ziel: PlatzierZiel }
  | { t: 'abschnitt'; id: number; beginn: LageWerte | undefined }
  | { t: 'zone'; entwurf: ZoneEntwurf }
  | { t: 'bild'; id: number }
  | { t: 'zeichen'; spec: FreiesZeichenUpdate; benennung: StempelBenennung }
  | { t: 'messen'; form: MessForm }
  | { t: 'zoneGezeichnet'; geometrie: GeoJsonGeometry }
  | { t: 'zoneSpeichernStart' }
  /** Kreis-Modus: Mitte und/oder Radius setzen (LLH-1043); außerhalb wirkungslos. */
  | { t: 'kreis'; kreis: Partial<KreisEntwurf> }
  /** Kreis-Modus: die Art wechseln (nur Flächentypen, Farbe der freien Skizze mit). */
  | { t: 'zoneTyp'; typ: ZoneTyp; farbe?: string }
  /** Erfolg des Speicherns einer Fläche mit Bezirk; läuft kein Zonen-Modus mit Bezug mehr, No-op. */
  | { t: 'gebietGezeichnet' }
  /** Punktweise Bearbeitung starten (LLH-1344). */
  | {
      t: 'bearbeiten';
      zoneId: number;
      typ: ZoneTyp;
      kreis: boolean;
      geometrie: GeoJsonGeometry;
      gesehen?: LageZone;
    }
  /** Eine Bearbeitungsaktion (Griff, Band); während des Speicherns wirkungslos. */
  | { t: 'bearbeitung'; aktion: BearbeitungsAktion }
  | { t: 'bearbeitenSpeichernStart' }
  /**
   * Der Server hat eine Bearbeitung abgelehnt: die Marke `speichern` fällt, der Modus und die
   * ungespeicherte Änderung bleiben (ein zweiter Versuch verliert nichts).
   */
  | { t: 'speichernAbgelehnt' }
  /** Beenden nur, wenn der laufende Modus einer der genannten ist (sonst No-op). */
  | { t: 'beenden'; arten: KartenModus['art'][] };

type FachebeneAuswahl = {
  quelle: FachebeneQuelle;
  properties: Record<string, unknown>;
  geometrie?: { type: string; coordinates: unknown } | null;
};

/**
 * Die aktive Panel-Selektion. Auch hier ist die Exklusivität ein Datentyp: LagekartePage rendert
 * jeden Inspektor unabhängig (kein `else`), zwei gesetzte Auswahl-States ergäben zwei Panels.
 * `objekt` deckt Marker und Abschnitt (beide über den `auswahl`-String).
 */
type KartenSelektion =
  | { art: 'keine' }
  | { art: 'objekt'; schluessel: string }
  | { art: 'zone'; id: number }
  | { art: 'fachebene'; wert: FachebeneAuswahl };

function modusReducer(state: KartenModus, a: ModusAktion): KartenModus {
  switch (a.t) {
    case 'platzieren':
      return { art: 'platzieren', ziel: a.ziel, auftrag: a.auftrag ?? null, beginn: a.beginn };
    case 'verortet':
      // Die Herkunft kommt aus dem Modus, der verortet hat; ein inzwischen begonnener anderer Modus
      // bleibt stehen (wie `beenden` mit `arten`).
      if (state.art !== 'platzieren') return state;
      return state.auftrag
        ? { art: 'verortet', ziel: { ...a.ziel, zurueck: state.auftrag.zurueck } }
        : { art: 'idle' };
    case 'abschnitt':
      return { art: 'abschnitt', id: a.id, beginn: a.beginn };
    case 'bild':
      return { art: 'bild', id: a.id };
    case 'zeichen':
      return { art: 'zeichen', spec: a.spec, benennung: a.benennung };
    case 'messen':
      return { art: 'messen', form: a.form };
    case 'zone':
      return {
        art: 'zone',
        entwurf: a.entwurf,
        bestaetigung: null,
        speichern: false,
        kreis: a.entwurf.kreis ?? KEIN_KREIS,
      };
    case 'kreis':
      return state.art === 'zone' && state.entwurf.modus === 'kreis' && !state.speichern
        ? { ...state, kreis: { ...state.kreis, ...a.kreis } }
        : state;
    case 'zoneTyp':
      // Ein Auftrag mit Bezirk (LLH-1069) bleibt beim Typ `evakuierungsbezirk`; ein bearbeiteter
      // Kreis (LLH-1344) behält seine Art, die ändert der Inspector.
      return state.art === 'zone' &&
        state.entwurf.modus === 'kreis' &&
        !state.speichern &&
        !state.entwurf.bezirk &&
        !state.entwurf.bearbeiten
        ? { ...state, entwurf: { ...state.entwurf, typ: a.typ, farbe: a.farbe } }
        : state;
    case 'zoneGezeichnet':
      // Nicht sofort persistieren: erst Bestätigung, der Entwurf bleibt sichtbar.
      return state.art === 'zone'
        ? { ...state, bestaetigung: { ...state.entwurf, geometrie: a.geometrie } }
        : state;
    case 'zoneSpeichernStart':
      return state.art === 'zone' ? { ...state, speichern: true } : state;
    case 'gebietGezeichnet':
      return state.art === 'zone' && state.entwurf.bezirk
        ? { art: 'gebietGezeichnet', bezirk: state.entwurf.bezirk }
        : state;
    case 'bearbeiten':
      return {
        art: 'bearbeiten',
        zoneId: a.zoneId,
        typ: a.typ,
        kreis: a.kreis,
        stand: starteBearbeitung(a.geometrie),
        speichern: false,
        gesehen: a.gesehen,
      };
    case 'bearbeitung': {
      if (state.art !== 'bearbeiten' || state.speichern) return state;
      const stand = wendeAn(state.stand, a.aktion);
      return stand === state.stand ? state : { ...state, stand };
    }
    case 'bearbeitenSpeichernStart':
      return state.art === 'bearbeiten' ? { ...state, speichern: true } : state;
    case 'speichernAbgelehnt':
      return (state.art === 'bearbeiten' || state.art === 'zone') && state.speichern
        ? { ...state, speichern: false }
        : state;
    case 'beenden':
      return a.arten.includes(state.art) ? { art: 'idle' } : state;
  }
}

interface KartenInteraktionArgs {
  /**
   * Der Einsatz der Lagekarte. Ohne ihn (Karte der Planung, LLH-2582) gibt es nur Zeichnen, Messen
   * und Auswahl: Verorten, Abschnittsflächen und Bilder brauchen einen Einsatz und tun dann nichts.
   */
  einsatzId?: number;
  /**
   * Wohin gezeichnet wird; ohne Angabe die Lagekarte des Einsatzes (`einsatzAblage`). Ohne Einsatz
   * Pflicht (Karte der Planung: `planungAblage`).
   */
  ablage?: ZeichnungsAblage;
  darfSchreiben: boolean;
  /**
   * Alle anwählbaren Marker: `alleVerortet` plus, bei gezeichneter Ebene, die Betroffenen, die
   * bewusst nicht in `alleVerortet` stehen. Als Ref, gelesen erst beim Wählen: welche Betroffenen
   * gezeichnet werden, hängt am Vorrang `verortungsTyp` dieses Hooks (LLH-1125).
   */
  waehlbarRef: { readonly current: readonly KarteMarker[] };
  /** Aktive Ansicht: neu angelegte Objekte werden auf ihr gestempelt. */
  aktiveAnsichtId?: number;
  /**
   * Beginnt eine Handlung und liefert die Meldung ihrer Ablehnung für den Hinweis über der Karte
   * (`useKartenFehler`, LFH-1077): kein Toast. Die Schnellwahl am Punkt meldet in sich (LLH-2576).
   */
  beginneHandlung: BeginneKartenHandlung;
  /**
   * Verwirft einen Grund (`useKartenFehler().verwirf`): wer Platzieren, Zeichen-Setzen oder
   * Zonen-Zeichnen selbst beendet, gibt den Vorgang auf, und sein Grund geht mit.
   */
  verwirfHandlung: (schluessel: string) => void;
  /** Sichtbare fachliche Quittung nach serverseitig erfolgreicher Aktion. */
  erfolg: (text: string) => void;
  /**
   * Quittung mit „Rückgängig“ (LLH-2575, Stempel): ohne sie quittiert `erfolg` ohne Rücknahme.
   */
  rueckgaengig?: (text: string, aufRueckgaengig: () => void) => void;
  /**
   * Hinweis, wenn eine fertige Figur nicht gespeichert wird (LFH-937: über der Stützpunkt-Grenze
   * des Servers). Wie der Mindestpunkte-Fall der Seite (`message.warning`).
   */
  warnung?: (text: string) => void;
}

/**
 * Interaktions-Leg der Lagekarte: die exklusiven Modi (Platzieren, Abschnitt- und Zonen-Zeichnen,
 * Bild-Platzieren, Messen, Selektion) als FSM samt Start-/Reset-Handlern, dazu die Verortungs- und
 * Zonen-CRUD-Mutationen.
 */
export function useKartenInteraktion({
  einsatzId: einsatzIdVorgabe,
  ablage: ablageVorgabe,
  darfSchreiben,
  waehlbarRef,
  aktiveAnsichtId,
  beginneHandlung,
  verwirfHandlung,
  erfolg,
  rueckgaengig,
  warnung,
}: KartenInteraktionArgs) {
  const qc = useQueryClient();
  const orgWortkatalog = useOrgWortkatalog();
  const konflikt = useFeldKonflikt();
  const { konventionen } = useAnzeigeKonventionen();
  // Ohne Einsatz (Karte der Planung, LLH-2582) bleiben die Einsatzwege zu: Verorten,
  // Abschnittsfläche, Bild und Symbol beginnen nicht, also geht die Ersatzkennung 0 nie hinaus
  // (`pages/lagekarte/AGENTS.md`, „Karte ohne Einsatz“).
  const mitEinsatz = einsatzIdVorgabe != null;
  const einsatzId = einsatzIdVorgabe ?? 0;
  // Stabil je Einsatz: laufende Handlungen erkennen „ihre“ Ablage an der Identität.
  const ablageWahl = useMemo(
    () => ablageVorgabe ?? (mitEinsatz ? einsatzAblage(qc, einsatzId) : null),
    [ablageVorgabe, mitEinsatz, einsatzId, qc],
  );
  if (!ablageWahl) throw new Error('useKartenInteraktion braucht einen Einsatz oder eine Ablage');
  const ablage: ZeichnungsAblage = ablageWahl;

  /** Stand des Ziels im Cache, falls es ein Lageweg mit Feld-CAS ist (LLH-1945). */
  const standImCache = useCallback(
    (typ: string, id: number) =>
      istLageTyp(typ) ? lageStandImCache(qc, einsatzId, typ, id) : undefined,
    [qc, einsatzId],
  );

  /** Schickt eine Lageangabe über den Weg ihres Typs, mit oder ohne Altwert. */
  function sendLage(
    typ: LageTyp,
    id: number,
    patch: LageWerte,
    erwartet: LageWerte | undefined,
  ): Promise<unknown> {
    switch (typ) {
      case 'einheit':
        return verorteEinheit(einsatzId, id, patch as PositionPatch, erwartet as PositionPatch);
      case 'fahrzeug':
        return verorteFahrzeug(einsatzId, id, patch as PositionPatch, erwartet as PositionPatch);
      case 'fuehrung':
        return verortePerson(einsatzId, id, patch as PositionPatch, erwartet as PositionPatch);
      case 'abschnitt':
        return zeichneAbschnitt(einsatzId, id, patch as FlaechePatch, erwartet as FlaechePatch);
      case 'betreuungsstelle':
        return aendereStelle(
          einsatzId,
          id,
          patch as BetreuungsstellePatch,
          erwartet as BetreuungsstellePatch,
        );
      case 'einsatzort':
        // Nur das Koordinatenpaar: ein Kopf aus dem Cache überschriebe die gleichzeitige Änderung
        // einer anderen Person (Leitstellen-Nr., Stichwort …).
        return patcheEinsatz(einsatzId, patch as KopfdatenPatch, erwartet as KopfdatenPatch);
      // Die übrigen Punktarten (LLH-2745): nur das Paar, der Altwert reist als `erwartet` mit.
      // Ihr Formularstand (`basis_geaendert_at`) bleibt beim Formular.
      case 'uhs':
        return aktualisiereUhs(einsatzId, id, { ...ortPaar(patch), erwartet: ortPaar(erwartet) });
      case 'schaden':
        return aktualisiereSchaden(einsatzId, id, {
          ...ortPaar(patch),
          erwartet: ortPaar(erwartet),
        });
      case 'bereitstellungsraum':
        return aktualisiereBr(einsatzId, id, { ...ortPaar(patch), erwartet: ortPaar(erwartet) });
      case 'tier':
        // Nur das Paar: `patchBody` liest vorhandene Keys, jeder weitere wäre ein „leeren". Kein ETB.
        return aktualisiereTier(einsatzId, id, {
          ...(patch as { antreff_lat: number | null; antreff_lon: number | null }),
          erwartet: erwartet as { antreff_lat: number | null; antreff_lon: number | null },
        });
      case 'sammelstelle':
        // Nur das Paar am Bezirk; der Freitext bleibt (LLH-1393). Für eine reine Koordinate kein
        // ETB, verteilt aber live (LLH-1121 D7).
        return aendereBezirk(einsatzId, id, {
          ...(patch as { sammelstelle_lat: number | null; sammelstelle_lon: number | null }),
          erwartet: erwartet as {
            sammelstelle_lat: number | null;
            sammelstelle_lon: number | null;
          },
        });
      case 'person':
        // Betroffene: der Fundort ist EIN Feld der Personendaten (LLH-1103).
        return savePersonFeld(
          einsatzId,
          id,
          'koordinate',
          fundort(patch),
          erwartet === undefined ? undefined : fundort(erwartet),
        );
    }
  }

  /** Das Paar `lat`/`lon` eines Patches; ohne Werte `undefined` (kein Altwert). */
  function ortPaar(w: LageWerte): { lat: number | null; lon: number | null };
  function ortPaar(
    w: LageWerte | undefined,
  ): { lat: number | null; lon: number | null } | undefined;
  function ortPaar(w: LageWerte | undefined) {
    return w && { lat: (w.lat as number | null) ?? null, lon: (w.lon as number | null) ?? null };
  }

  /** Der Fundort einer betroffenen Person in der Form der Personendaten. */
  function fundort(w: LageWerte): { lat: number; lon: number } | null {
    return typeof w.antreff_lat === 'number' && typeof w.antreff_lon === 'number'
      ? { lat: w.antreff_lat, lon: w.antreff_lon }
      : null;
  }

  /** Lesbarer Wert einer Lageangabe für die Rückfrage „Zwischenzeitlich geändert“. */
  function lageText(w: LageWerte): string {
    const lat = w.lat ?? w.einsatzort_lat ?? w.antreff_lat ?? w.sammelstelle_lat;
    const lon = w.lon ?? w.einsatzort_lon ?? w.antreff_lon ?? w.sammelstelle_lon;
    if (typeof lat === 'number' && typeof lon === 'number') {
      return formatKoordinate(lat, lon, konventionen);
    }
    if (w.flaeche_geojson != null) return 'neu gezeichnet';
    const optionen = w.tz_fachaufgabe != null ? FACHAUFGABE_OPTIONS : ORGANISATION_OPTIONS;
    const wert = w.tz_fachaufgabe ?? w.tz_organisation;
    return optionen.find((o) => o.value === wert)?.label ?? String(wert ?? '');
  }

  /**
   * Schreibt eine Lageangabe ohne offenes Feld (Platzieren, Fläche, Zeichen) mit dem Stand zu Beginn
   * der Handlung als Altwert (Feld-CAS, LLH-1945). Ein 409 fragt über `useFeldKonflikt`: „Meine
   * Änderung übernehmen“ schreibt ohne Altwert; „Verwerfen und neu laden“ und Escape lassen die
   * Handlung verfallen (`false`), der frische Stand liegt dann schon im Cache. `true` = gespeichert.
   */
  async function saveLage(
    typ: LageTyp,
    id: number,
    patch: LageWerte,
    beginn: LageWerte | undefined,
    etikett: string,
  ): Promise<boolean> {
    const felder = Object.keys(patch) as LageFeld[];
    const ergebnis = await konflikt<LageWerte, LageWerte | undefined>({
      etikett,
      erwartet: beginn ? lageAusschnitt(beginn, felder) : undefined,
      speichern: async (erwartet) => {
        await sendLage(typ, id, patch, erwartet);
      },
      ladeFrisch: () => loadLageStand(qc, einsatzId, typ, id),
      aktuell: (frisch) => frisch && { wert: lageAusschnitt(frisch, felder) },
      text: lageText,
      leer: (w) => Object.values(w).every((v) => v == null),
    });
    return ergebnis === undefined;
  }

  /**
   * Schreibt eine Fläche mit dem gesehenen Stand als Altwert (Feld-CAS, LLH-2745), wie
   * {@link saveLage}: ein 409 fragt „Zwischenzeitlich geändert“. Ohne `gesehen` wie bisher.
   */
  async function saveZone(
    zoneId: number,
    patch: ZonePatch,
    gesehen: LageZone | undefined,
  ): Promise<KartenSpeicherErgebnis> {
    const imAblage = ablage;
    const ergebnis = await konflikt<ZoneErwartetEingabe, LageZone | undefined>({
      etikett: gesehen ? zonenEtikett(gesehen, patch) : 'Fläche',
      erwartet: gesehen ? zonenAltwert(gesehen, patch) : undefined,
      speichern: async (erwartet) => {
        await imAblage.zoneAendern(zoneId, erwartet ? { ...patch, erwartet } : patch);
      },
      ladeFrisch: () => imAblage.zoneLaden(zoneId),
      aktuell: (frisch) => {
        const wert = frisch && zonenAltwert(frisch, patch);
        return wert && { wert };
      },
      text: (w) => zonenText(w, konventionen),
      leer: zonenLeer,
    });
    return ergebnis === undefined ? 'gespeichert' : ergebnis === VERWORFEN ? 'verworfen' : 'offen';
  }

  /** Wie {@link saveZone}, für ein freies Zeichen (Bezeichnung, Zeichen, Ansicht). */
  async function saveZeichen(
    id: number,
    patch: FreiesZeichenPatch,
    gesehen: FreiesZeichen | undefined,
    senden: (patch: FreiesZeichenPatch) => Promise<unknown>,
  ): Promise<KartenSpeicherErgebnis> {
    const imAblage = ablage;
    type Erwartet = NonNullable<FreiesZeichenPatch['erwartet']>;
    const ergebnis = await konflikt<Erwartet, FreiesZeichen | undefined>({
      etikett: gesehen ? zeichenEtikett(gesehen, patch) : 'Zeichen',
      erwartet: gesehen ? zeichenAltwert(gesehen, patch) : undefined,
      speichern: async (erwartet) => {
        await senden(erwartet ? { ...patch, erwartet } : patch);
      },
      ladeFrisch: () => imAblage.zeichenLaden(id),
      aktuell: (frisch) => {
        const wert = frisch && zeichenAltwert(frisch, patch);
        return wert && { wert };
      },
      text: zeichenText,
      leer: zeichenLeer,
    });
    return ergebnis === undefined ? 'gespeichert' : ergebnis === VERWORFEN ? 'verworfen' : 'offen';
  }

  const [modus, dispatch] = useReducer(modusReducer, { art: 'idle' } as KartenModus);
  /**
   * Ebenen-Vorrang des Verortungsauftrags von außen (LLH-1125, design.md D1): gesetzt beim Start
   * des Auftrags, steht bis zum Verlassen der Seite (Unmount). Die Seite zeichnet die Ebene dieses
   * Typs, ohne den Schalter umzustellen; gespeichert wird er nie.
   */
  const [verortungsTyp, setVerortungsTyp] = useState<PlatzierenZielTyp | null>(null);

  // Steigt bei jedem Zonen-Zeichnen-Start und erzwingt ein Re-Fire des Zonen-Effekts in
  // Kartenflaeche auch bei gleichem Modus (z. B. Polygon → Polygon), damit starten() einen offenen,
  // unbestätigten Entwurf verwirft statt ihn als Orphan liegen zu lassen. Bewusst nicht im Modus:
  // der Zähler muss über Moduswechsel monoton bleiben.
  const [zoneZeichnenNonce, setZoneZeichnenNonce] = useState(0);
  // Stempel (LLH-2575): der Zeichen-Modus bleibt nach jedem gesetzten Zeichen stehen und endet über
  // „Fertig“ oder Esc; der Zähler trägt „n gesetzt“. Zonen haben weiter den Serien-Schalter: dort
  // zählen die Zähler „n platziert“, und ohne gespeichertes Objekt heißt Beenden „Abbrechen“.
  const [zeichenSerieAnzahl, setZeichenSerieAnzahl] = useState(0);
  const [zoneSerie, setZoneSerie] = useState(true);
  const [zoneSerieAnzahl, setZoneSerieAnzahl] = useState(0);
  // Läuft das Speichern einer Abschnittsfläche? Esc bleibt dann wirkungslos, wie beim
  // Zonen-Speichern (Marke `speichern` im Modus).
  const [abschnittSpeichern, setAbschnittSpeichern] = useState(false);

  // Spiegel von `modus` und `zoneSerie` für die asynchrone Auflösung des Zonen-Speicherns. Die
  // Zuweisung steht im Renderrumpf, nicht in einem Effekt: der liefe erst nach dem Commit, und
  // dazwischen kann die Promise auflösen. Refs statt Closure-Werten, damit ein während des
  // Speicherns umgelegter Schalter noch wirkt.
  const modusRef = useRef(modus);
  modusRef.current = modus;
  const zoneSerieRef = useRef(zoneSerie);
  zoneSerieRef.current = zoneSerie;
  // Panel-Selektion als eine Union (s. KartenSelektion). Die drei Setter sind Wrapper über ein
  // Feld: ein Setzen verdrängt jede andere Selektion, null räumt.
  const [selektion, setSelektion] = useState<KartenSelektion>({ art: 'keine' });
  const [flyToZiel, setFlyToZiel] = useState<{ lng: number; lat: number } | null>(null);
  // Ziel eines Marker-Tipps: kein Anflug, aber im Bild halten, wenn die aufgehende Leiste die
  // Karte verkleinert (LLH-1751, Review; `nachfuehrVersatz` in `kamera.ts`). Je Tipp neu.
  const [sichtZiel, setSichtZiel] = useState<{ lng: number; lat: number } | null>(null);
  const verortenLaeuft = useRef(false);
  // „Messen ab hier“ (LFH-776, D6): Startpunkt der nächsten Messung; `nr` macht jeden Start neu,
  // auch an derselben Stelle. Sichtbar nur, solange gemessen wird.
  const [messStartWert, setMessStartWert] = useState<{
    lng: number;
    lat: number;
    nr: number;
  } | null>(null);
  const messStartNr = useRef(0);
  // Zeichen am Punkt (LLH-2576, vorher LFH-776 D7): der Ref schließt zwei Aufrufe im selben Renderfenster aus,
  // bevor `isPending` den nächsten Render erreicht (`legeFreiesZeichenAn` ist nicht idempotent).
  const zeichenAnPunktLaeuftRef = useRef(false);

  const auswahl = selektion.art === 'objekt' ? selektion.schluessel : null;
  const zoneAuswahl = selektion.art === 'zone' ? selektion.id : null;
  // Angeklicktes Fachebenen-Objekt → Detail-Panel. `geometrie` ist die volle, ungeclippte Geometrie
  // aus der FeatureCollection (Fläche/Umfang).
  const fachebeneAuswahl = selektion.art === 'fachebene' ? selektion.wert : null;
  // Stabile Identität: diese Setter stehen in Effekt-Deps von LagekartePage (Reverse-Deeplink).
  // setSelektion ist stabil, daher leere Deps.
  const setAuswahl = useCallback(
    (s: string | null) =>
      setSelektion(s != null ? { art: 'objekt', schluessel: s } : { art: 'keine' }),
    [],
  );
  const setZoneAuswahl = useCallback(
    (id: number | null) => setSelektion(id != null ? { art: 'zone', id } : { art: 'keine' }),
    [],
  );
  const setFachebeneAuswahl = useCallback(
    (w: FachebeneAuswahl | null) =>
      setSelektion(w != null ? { art: 'fachebene', wert: w } : { art: 'keine' }),
    [],
  );

  // Aus dem Modus abgeleitet — die Werte können konstruktionsbedingt nicht gleichzeitig gesetzt
  // sein.
  const platzierungZiel = modus.art === 'platzieren' ? modus.ziel : null;
  const verortetZiel = modus.art === 'verortet' ? modus.ziel : null;
  const gebietGezeichnet = modus.art === 'gebietGezeichnet' ? modus.bezirk : null;
  const zeichneAbschnittId = modus.art === 'abschnitt' ? modus.id : null;
  const zoneEntwurf = modus.art === 'zone' ? modus.entwurf : null;
  const zoneBestaetigung = modus.art === 'zone' ? modus.bestaetigung : null;
  const zoneSpeichern = modus.art === 'zone' ? modus.speichern : false;
  // Der laufende Kreis (LLH-1043); `null` außerhalb des Kreis-Modus.
  const kreisEntwurf = modus.art === 'zone' && modus.entwurf.modus === 'kreis' ? modus.kreis : null;
  // Punktweise Bearbeitung (LLH-1344); `null` außerhalb.
  const zonenBearbeitung: ZonenBearbeitung | null =
    modus.art === 'bearbeiten'
      ? {
          zoneId: modus.zoneId,
          typ: modus.typ,
          kreis: modus.kreis,
          stand: modus.stand,
          speichern: modus.speichern,
        }
      : null;
  // Die Zone, die gerade bearbeitet wird (punktweise oder ihr Kreis): die Seite blendet sie in der
  // Zonenebene aus, solange die Vorschau sie zeigt.
  const bearbeiteteZoneId =
    modus.art === 'bearbeiten'
      ? modus.zoneId
      : modus.art === 'zone'
        ? (modus.entwurf.bearbeiten?.zoneId ?? null)
        : null;
  // Bearbeiteter Kreis weicht vom gespeicherten ab (Esc-Stufe, „Übernehmen“ frei).
  const kreisBearbeitungGeaendert =
    modus.art === 'zone' && modus.entwurf.bearbeiten
      ? kreisGeaendert(modus.kreis, modus.entwurf.bearbeiten)
      : false;
  const bildPlatzierenId = modus.art === 'bild' ? modus.id : null;
  const zeichenPlatzieren = modus.art === 'zeichen' ? modus.spec : null;
  const zeichenBenennung = modus.art === 'zeichen' ? modus.benennung : null;
  const messForm = modus.art === 'messen' ? modus.form : null;
  const messStart = messForm ? messStartWert : null;

  // Während eines exklusiven Modus darf ein Karten-Klick auf ein Objekt kein Auswahl-Panel öffnen
  // (sonst Doppel-Panel neben der ZeichnenSteuerung). Die Rückmeldungen „verortet“ und „Gebiet …
  // gespeichert“ sind keiner.
  const exklusiverModusAktiv =
    modus.art !== 'idle' && modus.art !== 'verortet' && modus.art !== 'gebietGezeichnet';

  // Verorten je nach Ziel-Typ, jeder Weg mit dem Stand beim Start als Altwert (Feld-CAS).
  const verortenMutation = useMutation({
    mutationFn: async (p: { lat: number | null; lon: number | null }) => {
      if (!platzierungZiel) return;
      const lauf = modusRef.current;
      if (istLageTyp(platzierungZiel.typ)) {
        // Feld-CAS (LLH-1945): Altwert ist der Stand beim Start des Platzierens; kannte der Cache
        // ihn da noch nicht (Auftrag von außen), der beim Klick.
        const typ = platzierungZiel.typ;
        const beginn =
          (lauf.art === 'platzieren' ? lauf.beginn : undefined) ??
          lageStandImCache(qc, einsatzId, typ, platzierungZiel.id);
        const patch = lageOrt(typ, p.lat, p.lon);
        const etikett = typ === 'einsatzort' ? 'Einsatzort' : 'Ort auf der Karte';
        const gespeichert = await saveLage(typ, platzierungZiel.id, patch, beginn, etikett);
        return { ziel: platzierungZiel, punkt: p, verfallen: !gespeichert };
      }
      // Jedes Platzier-Ziel ist ein Lageweg mit Feld-CAS (LLH-1945, LLH-2745); das Ziel reist als
      // Ergebnis zu `onSuccess`: dort steht fest, wem der PATCH galt, unabhängig vom inzwischen
      // laufenden Modus. Ein anderes Ziel schreibt nichts.
      return undefined;
    },
    onSuccess: (ergebnis) => {
      const ziel = ergebnis?.ziel;
      if (ergebnis?.verfallen) {
        // Verworfen oder offen gelassen (LLH-1945): die Handlung verfällt, nichts gilt als
        // verortet. Die Karte zeigt den frischen Stand, der Platzier-Modus endet.
        if (ziel && istLageTyp(ziel.typ)) {
          for (const queryKey of lageFaecher(ziel.typ, einsatzId, ziel.id)) {
            qc.invalidateQueries({ queryKey });
          }
        }
        dispatch({ t: 'beenden', arten: ['platzieren'] });
        return;
      }
      qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.schaeden(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.schadenMarker(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
      qc.invalidateQueries({ queryKey: einsatzKeys.fuehrungskraefte(einsatzId) });
      if (ziel?.typ === 'person') {
        qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
        qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, ziel.id) });
      }
      if (ziel?.typ === 'schaden') {
        // Das Detail, auf das „Zurück zu S-…“ führt (LLH-1125), zeigt sonst die alte Koordinate.
        qc.invalidateQueries({ queryKey: einsatzKeys.schaden(einsatzId, ziel.id) });
      }
      if (ziel?.typ === 'betreuungsstelle') {
        qc.invalidateQueries({ queryKey: einsatzKeys.betreuung(einsatzId) });
      }
      if (ziel?.typ === 'bereitstellungsraum') {
        qc.invalidateQueries({ queryKey: einsatzKeys.br(einsatzId) });
        qc.invalidateQueries({ queryKey: einsatzKeys.brDetail(einsatzId, ziel.id) });
      }
      if (ziel?.typ === 'tier') {
        qc.invalidateQueries({ queryKey: einsatzKeys.tiere(einsatzId) });
        qc.invalidateQueries({ queryKey: einsatzKeys.tierMarker(einsatzId) });
        qc.invalidateQueries({ queryKey: einsatzKeys.tier(einsatzId, ziel.id) });
      }
      if (ziel?.typ === 'sammelstelle') {
        qc.invalidateQueries({ queryKey: einsatzKeys.evakuierung(einsatzId) });
      }
      // Ein Auftrag von außen meldet am Ort statt per Toast (LLH-1125, design.md D2): der Modus wird
      // zu „verortet“, der neue Marker ist gewählt und angeflogen — eine Fehlplatzierung fällt so
      // auf. Ein Start in der Karte selbst endet wie bisher (LFH-765: danach gilt der Zustand davor).
      const lauf = modusRef.current;
      const isAusAuftrag = lauf.art === 'platzieren' && lauf.auftrag != null;
      if (!isAusAuftrag) erfolg('Objekt verortet');
      if (!ziel) return;
      dispatch({ t: 'verortet', ziel });
      if (isAusAuftrag) {
        setSelektion({
          art: 'objekt',
          schluessel: ziel.typ === 'einsatzort' ? 'einsatzort' : `${ziel.typ}-${ziel.id}`,
        });
        const { lat, lon } = ergebnis.punkt;
        if (lat != null && lon != null) setFlyToZiel({ lng: lon, lat });
      }
    },
    onMutate: () => ({
      melde: beginneHandlung('verorten', 'Nicht verortet', 'Verorten fehlgeschlagen'),
    }),
    onError: (e, _v, kontext) => kontext?.melde(e),
    onSettled: () => {
      verortenLaeuft.current = false;
    },
  });

  const letzterStempelTipp = useRef<{ lat: number; lon: number; zeit: number } | null>(null);
  // Ohne Schreibrecht (gesicherter Stand, Rolle entzogen) endet der Stempel; sonst stünde das Band
  // mit „Fertig“ da, und jeder Tipp täte still nichts.
  useEffect(() => {
    if (!darfSchreiben && modus.art === 'zeichen') dispatch({ t: 'beenden', arten: ['zeichen'] });
  }, [darfSchreiben, modus.art]);

  /** „Rückgängig“ der Stempel-Quittung: löscht genau das gesetzte Zeichen. */
  function undoZeichen(ablageDesAnlegens: ZeichnungsAblage, id: number) {
    const melde = beginneHandlung(
      'zeichen-rueckgaengig',
      'Zeichen nicht entfernt',
      'Rückgängig fehlgeschlagen',
    );
    ablageDesAnlegens
      .zeichenLoeschen(id)
      .then(() => {
        void ablageDesAnlegens.zeichenFrisch();
        if (modusRef.current.art === 'zeichen') setZeichenSerieAnzahl((n) => Math.max(0, n - 1));
      })
      .catch(melde);
  }

  // Freies Zeichen am Klickpunkt anlegen; die Spec kommt aus dem Platzier-Modus.
  const legeZeichenMutation = useMutation({
    mutationFn: async (p: { lat: number; lon: number }) => {
      if (!zeichenPlatzieren) return null;
      // Die Ablage reist mit: „Rückgängig“ löscht im Einsatz des Anlegens, auch nach einem Wechsel.
      const imAblage = ablage;
      const angelegt = await imAblage.zeichenAnlegen({
        lat: p.lat,
        lon: p.lon,
        ...zeichenPlatzieren,
        ansicht_id: aktiveAnsichtId ?? null,
      });
      return { gesendet: zeichenPlatzieren, benennung: zeichenBenennung, angelegt, imAblage };
    },
    onSuccess: (ergebnis) => {
      if (!ergebnis) return;
      const { gesendet, benennung, angelegt, imAblage } = ergebnis;
      const text = stempelQuittung(benennung ?? stempelName(gesendet.zeichen_spec, orgWortkatalog));
      if (rueckgaengig) rueckgaengig(text, () => undoZeichen(imAblage, angelegt.id));
      else erfolg(text);
      // „Zuletzt verwendet" erst nach dem gespeicherten Zeichen, nicht beim Wählen im Picker, sonst
      // stünden Zwischenstände in der Leiste. Gemerkt wird, was gesendet wurde: wer vor der Antwort
      // „Fertig" drückt, hat den Modus schon geleert.
      merkeZuletztVerwendet(gesendet);
      void imAblage.zeichenFrisch();
      // Stempel: der Modus überlebt den POST; beendet wird er über „Fertig“ oder Esc.
      setZeichenSerieAnzahl((n) => n + 1);
    },
    onMutate: () => ({
      melde: beginneHandlung('zeichen-setzen', 'Zeichen nicht angelegt', 'Anlegen fehlgeschlagen'),
    }),
    onError: (e, _v, kontext) => kontext?.melde(e),
  });

  // Freies Zeichen an einer Stelle aus der Schnellwahl am Punkt (LLH-2576, Tür B; vorher Dialog
  // LFH-776 D7): ohne Platzier-Modus, sonst wie `legeZeichenMutation` (Ansicht, „zuletzt
  // verwendet“, Quittung mit „Rückgängig“, Invalidierung). Eine Ablehnung steht in der Schnellwahl
  // (`zeichenAnPunktSpeicherung`), nach dem Baukasten am Kartenrand (`fehlerAmRand`). Ablage und
  // Ansicht reisen mit: die Optionen der Mutation folgen dem jüngsten Render, ein Wechsel vor der
  // Antwort verschöbe sonst beide.
  const zeichenAnPunktMutation = useMutation({
    mutationFn: async (p: {
      ablage: ZeichnungsAblage;
      ansichtId: number | null;
      spec: FreiesZeichenUpdate;
      benennung: StempelBenennung;
      lat: number;
      lon: number;
      fehlerAmRand: boolean;
    }) => {
      const angelegt = await p.ablage.zeichenAnlegen({
        lat: p.lat,
        lon: p.lon,
        ...p.spec,
        ansicht_id: p.ansichtId,
      });
      return { gesendet: p.spec, angelegt };
    },
    onSuccess: ({ gesendet, angelegt }, p) => {
      const text = stempelQuittung(p.benennung);
      if (rueckgaengig) rueckgaengig(text, () => undoZeichen(p.ablage, angelegt.id));
      else erfolg(text);
      merkeZuletztVerwendet(gesendet);
      void p.ablage.zeichenFrisch();
    },
    onMutate: (p) =>
      p.fehlerAmRand
        ? {
            melde: beginneHandlung(
              'zeichen-setzen',
              'Zeichen nicht angelegt',
              'Anlegen fehlgeschlagen',
            ),
          }
        : undefined,
    onError: (e, _v, kontext) => kontext?.melde(e),
    onSettled: () => {
      zeichenAnPunktLaeuftRef.current = false;
    },
  });
  const zeichenAnPunktDiesesEinsatzes =
    zeichenAnPunktMutation.variables?.ablage.schluessel === ablage.schluessel;
  function legeZeichenAnPunkt(
    spec: FreiesZeichenUpdate,
    punkt: { lng: number; lat: number },
    optionen: {
      /** Kürzel und Name des gewählten Katalogeintrags (RTW und KTW teilen ein Zeichen). */
      benennung?: StempelBenennung;
      nachErfolg?: () => void;
      /** Keine Schnellwahl zeigt die Ablehnung (Baukasten): sie steht am Kartenrand. */
      fehlerAmRand?: boolean;
    } = {},
  ) {
    if (!darfSchreiben || zeichenAnPunktLaeuftRef.current) return;
    zeichenAnPunktLaeuftRef.current = true;
    const { nachErfolg } = optionen;
    zeichenAnPunktMutation.mutate(
      {
        ablage,
        ansichtId: aktiveAnsichtId ?? null,
        spec,
        benennung: optionen.benennung ?? stempelName(spec.zeichen_spec),
        lat: punkt.lat,
        lon: punkt.lng,
        fehlerAmRand: optionen.fehlerAmRand ?? false,
      },
      nachErfolg ? { onSuccess: () => nachErfolg() } : undefined,
    );
  }

  function verorten(lat: number, lon: number) {
    if (!mitEinsatz || !platzierungZiel || verortenLaeuft.current) return;
    verortenLaeuft.current = true;
    verortenMutation.mutate({ lat, lon });
  }

  function onKarteKlick(lngLat: { lng: number; lat: number }) {
    if (!darfSchreiben) return;
    // Punktweise Bearbeitung (LLH-1344): ein Tipp neben die Griffe hebt nur die Wahl auf.
    if (modusRef.current.art === 'bearbeiten') {
      dispatch({ t: 'bearbeitung', aktion: { art: 'waehlen', punkt: null } });
      return;
    }
    // Kreis-Modus (LLH-1043): ein Tipp setzt oder versetzt die Mitte; der Radius bleibt.
    if (modusRef.current.art === 'zone' && modusRef.current.entwurf.modus === 'kreis') {
      dispatch({ t: 'kreis', kreis: { mitte: { lat: lngLat.lat, lon: lngLat.lng } } });
      return;
    }
    // Platzieren XOR Verorten — beides sind exklusive Modi, nie gleichzeitig aktiv.
    if (zeichenPlatzieren) {
      // Stempel: schnelle Tipps an verschiedenen Stellen setzen je ein Zeichen, auch während ein
      // POST läuft. Nur ein Doppelklick (dieselbe Stelle binnen DOPPELTIPP_MS) legte ein Duplikat
      // an — legeFreiesZeichenAn ist nicht idempotent.
      const jetzt = Date.now();
      const letzter = letzterStempelTipp.current;
      if (
        letzter &&
        jetzt - letzter.zeit < DOPPELTIPP_MS &&
        letzter.lat === lngLat.lat &&
        letzter.lon === lngLat.lng
      )
        return;
      letzterStempelTipp.current = { lat: lngLat.lat, lon: lngLat.lng, zeit: jetzt };
      legeZeichenMutation.mutate({ lat: lngLat.lat, lon: lngLat.lng });
      return;
    }
    // Mutation-State erreicht den nächsten Render asynchron. Der Ref schließt auch zwei Klicks im
    // selben Renderfenster aus; sonst entschiede die Serverreihenfolge statt der zuletzt sichtbaren
    // Nutzeraktion über die Position.
    verorten(lngLat.lat, lngLat.lng);
  }

  /**
   * Wählt ein Objekt aus. Angeflogen wird nur auf Wunsch (LLH-1751, Spec `lagekarte-klickziele`):
   * ein Tipp auf den Marker lässt die Kamera stehen — der Marker liegt ja schon unter dem Finger —
   * und hält ihn nur im Bild, falls die aufgehende Leiste ihn verdeckte (`sichtZiel`); ein Treffer
   * der Objektliste fliegt hin (`anfliegen`).
   */
  function onMarkerWaehlen(schluessel: string, optionen?: { anfliegen?: boolean }) {
    setSelektion({ art: 'objekt', schluessel });
    const m = waehlbarRef.current.find((x) => x.schluessel === schluessel);
    if (!m) return;
    if (optionen?.anfliegen) setFlyToZiel({ lng: m.lon, lat: m.lat });
    else setSichtZiel({ lng: m.lon, lat: m.lat });
  }

  /**
   * Nimmt einem Objekt seine Kartenverortung. Jeder Zweig liefert nur seinen Aufruf und die Fächer,
   * die danach frisch sein müssen; Quittung, Invalidierung und Fehler laufen in einer Kette, damit
   * kein Zweig die Rückmeldung vergisst. Die Rückfrage für den unumkehrbaren Fall
   * (Abschnittsfläche) stellt der Inspector.
   */
  function loescheVerortung(marker: KarteMarker) {
    if (!mitEinsatz) return;
    const vorgang = verortungLoeschenVorgang(marker);
    if (vorgang) {
      const melde = beginneHandlung(
        `objekt:${marker.schluessel}`,
        `Verortung nicht gelöscht · ${marker.label}`,
        'Löschen fehlgeschlagen',
      );
      vorgang.aufruf
        .then((gespeichert) => {
          // Verworfen oder offen gelassen: nichts gelöscht, die Karte zeigt den frischen Stand.
          if (gespeichert) erfolg('Verortung gelöscht');
          return Promise.all(vorgang.faecher.map((queryKey) => qc.invalidateQueries({ queryKey })));
        })
        .catch(melde);
    }
    setAuswahl(null);
  }

  function verortungLoeschenVorgang(
    marker: KarteMarker,
  ): { aufruf: Promise<boolean>; faecher: readonly (readonly unknown[])[] } | null {
    // Jede Art behält ihr Objekt, nur der Kartenpunkt (am Abschnitt die Fläche) geht; umkehrbar
    // über „Auf Karte verorten“ der jeweiligen Seite, deshalb ohne Rückfrage. Der Altwert ist der
    // Stand im Cache (Feld-CAS, LLH-2745): hat inzwischen jemand anderes verschoben, fragt
    // „Zwischenzeitlich geändert“, statt den neuen Ort still zu löschen.
    const typ = marker.typ;
    if (!istLageTyp(typ) || typ === 'einsatzort') return null;
    return {
      aufruf: saveLage(
        typ,
        marker.id,
        lageOrt(typ, null, null),
        lageStandImCache(qc, einsatzId, typ, marker.id),
        typ === 'abschnitt' ? 'Fläche' : 'Ort auf der Karte',
      ),
      faecher: lageFaecher(typ, einsatzId, marker.id),
    };
  }

  /**
   * Symbol-Override eines taktischen Markers; quittiert erst nach Erfolg. Der Altwert ist das
   * gespeicherte Zeichen im Cache bei der Wahl (Feld-CAS, LLH-1945); ein 409 fragt über
   * `useFeldKonflikt`, verworfen oder offen gelassen bleibt das frische Zeichen ohne Quittung.
   */
  function aendereSymbol(
    marker: KarteMarker,
    patch: { tz_fachaufgabe?: string | null; tz_organisation?: string | null },
  ) {
    if (!mitEinsatz) return;
    const typ = marker.typ;
    if (typ !== 'einheit' && typ !== 'fahrzeug' && typ !== 'fuehrung' && typ !== 'abschnitt') {
      return;
    }
    const fach =
      typ === 'einheit'
        ? einsatzKeys.einheiten(einsatzId)
        : typ === 'fahrzeug'
          ? einsatzKeys.fahrzeuge(einsatzId)
          : typ === 'fuehrung'
            ? einsatzKeys.fuehrungskraefte(einsatzId)
            : einsatzKeys.abschnitte(einsatzId);
    const melde = beginneHandlung(
      `objekt:${marker.schluessel}`,
      `Symbol nicht gespeichert · ${marker.label}`,
    );
    const etikett = `${'tz_fachaufgabe' in patch ? 'Fachaufgabe' : 'Organisation'} von „${marker.label}“`;
    saveLage(typ, marker.id, patch, lageStandImCache(qc, einsatzId, typ, marker.id), etikett)
      .then((gespeichert) => {
        if (gespeichert) erfolg('Symbol gespeichert');
        return qc.invalidateQueries({ queryKey: fach });
      })
      .catch(melde);
  }

  // Bestätigungs-Phase persistieren: erst hier, nicht schon bei onZoneGezeichnet.
  const bestaetigungSpeichern = () => {
    if (!zoneBestaetigung) return;
    const zu = zoneBestaetigung;
    // Die Steuerung sperrt „Speichern“ schon; dies ist der Riegel für jeden anderen Weg (LFH-937).
    if (zuVieleStuetzpunkte(zu.geometrie)) {
      warnung?.(ZU_VIELE_STUETZPUNKTE);
      return;
    }
    speichereZone(zu, null);
  };
  /**
   * „Übernehmen“ im Kreis-Modus (LLH-1043, design.md D5): legt die Zone sofort an — die Vorschau
   * hat der Mensch gesehen, eine zweite Bestätigung gibt es nicht. Das Polygon rechnet der Server;
   * die Vorschau-Geometrie geht nur in den Serienneustart.
   */
  const kreisUebernehmen = () => {
    const m = modusRef.current;
    if (m.art !== 'zone' || m.entwurf.modus !== 'kreis' || m.speichern) return;
    const { mitte, radiusM } = m.kreis;
    if (!mitte || !radiusGueltig(radiusM)) return;
    if (m.entwurf.bearbeiten) {
      speichereKreisBearbeitung(m.entwurf.bearbeiten, { mitte, radiusM });
      return;
    }
    speichereZone(
      { ...m.entwurf, geometrie: kreisPolygon(mitte, radiusM) },
      { mitte_lat: mitte.lat, mitte_lon: mitte.lon, radius_m: radiusM },
    );
  };
  const speichereZone = (
    zu: ZoneBestaetigung,
    kreis: { mitte_lat: number; mitte_lon: number; radius_m: number } | null,
  ) => {
    dispatch({ t: 'zoneSpeichernStart' });
    const melde = beginneHandlung('zone-anlegen', 'Zone nicht angelegt', 'Anlegen fehlgeschlagen');
    const farbe = zu.typ === 'freie_skizze' ? (zu.farbe ?? null) : null;
    // Fläche eines Bezirks (LLH-1069): Bezeichnung und Zuordnung im selben POST.
    const bezug = zu.bezirk
      ? { label: zu.bezirk.bezeichnung, evakuierungsbezirk_id: zu.bezirk.id }
      : {};
    ablage
      .zoneAnlegen(
        kreis
          ? { typ: zu.typ, kreis, farbe, ansicht_id: aktiveAnsichtId ?? null, ...bezug }
          : {
              typ: zu.typ,
              geometrie_typ: zu.geometrie.type,
              geometrie: JSON.stringify(zu.geometrie),
              farbe,
              ansicht_id: aktiveAnsichtId ?? null,
              ...bezug,
            },
      )
      .then(() => {
        erfolg('Zone angelegt');
        // Beide Fächer: das Anlegen einer `gefahrengebiet`-Zone legt serverseitig eine neue Gruppe
        // an. Ohne die zweite Invalidierung kennt die veraltete Gebiets-Liste die
        // `gefahrengebiet_id` der frischen Zone nicht, und die Karte beschriftet „Stufe unbekannt",
        // bis ein fremder Refetch kommt (sichtbar nur bei hängendem Live-Strom). Mit Bezirk dazu
        // die Evakuierung: der Bezirk trägt danach eine Fläche mehr.
        return ablage.zonenFrisch(zu.bezirk != null).then(() => true);
      })
      .catch((e) => {
        melde(e);
        return false;
      })
      .then((erfolg) => {
        // Serienmodus: nach erfolgreichem Speichern denselben Zonen-Typ erneut scharf schalten. Der
        // Nonce muss steigen: der Zonen-Effekt in `Kartenflaeche` hängt an [zoneZeichnen,
        // zoneZeichnenNonce], und `zoneZeichnen` bleibt bei Zone→Zone gleich. Ohne ihn liefe
        // `starten()` nicht — weder `draw.clear()` (sonst doppelte Kontur) noch `setMode()` (sonst
        // toter Zeichenmodus). Nur bei Erfolg: ein Neustart nach Fehlschlag verwürfe die
        // ungespeicherte Geometrie still.
        //
        // Zuerst die Frage, ob dieser Zug noch der laufende ist. Die Kette wartet auf POST und
        // `invalidateQueries`, die Sidebar bleibt dabei bedienbar; wer inzwischen einen anderen
        // Modus startet, bekäme ihn sonst still überschrieben. Der Reducer-Fall 'zone' ist
        // bedingungslos und kann das nicht abfangen, anders als 'beenden' mit `arten`. `speichern`
        // ist die Marke dieses Zuges: 'zoneSpeichernStart' setzt sie, jeder andere Modusstart
        // löscht sie.
        const nochUnserZug = modusRef.current.art === 'zone' && modusRef.current.speichern;
        if (!nochUnserZug) return;
        // Eine Fläche je Auftrag mit Bezirk: statt der Serie die Rückmeldung mit Rückweg.
        if (erfolg && zu.bezirk) {
          dispatch({ t: 'gebietGezeichnet' });
        } else if (erfolg && zoneSerieRef.current) {
          // Ein Kreis beginnt neu ohne Mitte, der Radius bleibt als Vorgabe stehen.
          const kreisVorgabe: Pick<ZoneEntwurf, 'kreis'> = kreis
            ? { kreis: { mitte: null, radiusM: kreis.radius_m } }
            : {};
          dispatch({
            t: 'zone',
            entwurf: { typ: zu.typ, modus: zu.modus, farbe: zu.farbe, ...kreisVorgabe },
          });
          setZoneZeichnenNonce((n) => n + 1);
          setZoneSerieAnzahl((n) => n + 1);
        } else {
          // Beendet Zeichnen → Kartenflaeche-Effekt ruft stoppen() → clear().
          dispatch({ t: 'beenden', arten: ['zone'] });
        }
      });
  };
  /**
   * „Übernehmen“ am Kreis einer bestehenden Zone (LLH-1344, design.md D3): EIN PATCH nur mit den
   * geänderten Angaben; das Polygon rechnet der Server. Danach steht die Zone wieder im Inspector.
   * Eine Ablehnung lässt den Modus samt Änderung stehen.
   */
  const speichereKreisBearbeitung = (
    b: KreisBearbeitung,
    neu: { mitte: GeoPunkt; radiusM: number },
  ) => {
    const patch: ZonePatch = {};
    if (neu.mitte.lat !== b.mitte.lat || neu.mitte.lon !== b.mitte.lon) {
      patch.kreis_mitte_lat = neu.mitte.lat;
      patch.kreis_mitte_lon = neu.mitte.lon;
    }
    if (neu.radiusM !== b.radiusM) patch.kreis_radius_m = neu.radiusM;
    if (Object.keys(patch).length === 0) return;
    dispatch({ t: 'zoneSpeichernStart' });
    speichereBearbeitung(
      b.zoneId,
      patch,
      b.gesehen,
      () => {
        const m = modusRef.current;
        return m.art === 'zone' && m.speichern && m.entwurf.bearbeiten?.zoneId === b.zoneId;
      },
      ['zone'],
    );
  };
  /**
   * „Übernehmen“ der punktweisen Bearbeitung (LLH-1344, design.md D2): genau ein PATCH mit der
   * neuen Geometrie. Der Server nimmt einer Kreiszone dabei die Kreisangaben und schreibt
   * „<Art> «Name» geändert“ ins Einsatztagebuch.
   */
  const bearbeitungUebernehmen = () => {
    const m = modusRef.current;
    if (m.art !== 'bearbeiten' || m.speichern || !istGeaendert(m.stand)) return;
    if (zuVieleStuetzpunkte(m.stand.geometrie)) {
      warnung?.(ZU_VIELE_STUETZPUNKTE);
      return;
    }
    dispatch({ t: 'bearbeitenSpeichernStart' });
    const zoneId = m.zoneId;
    speichereBearbeitung(
      zoneId,
      { geometrie: JSON.stringify(m.stand.geometrie) },
      m.gesehen,
      () => {
        const jetzt = modusRef.current;
        return jetzt.art === 'bearbeiten' && jetzt.speichern && jetzt.zoneId === zoneId;
      },
      ['bearbeiten'],
    );
  };
  /**
   * Gemeinsamer Schreibweg beider Bearbeitungen: Quittung, beide Fächer frisch, dann — nur wenn
   * dieser Zug noch läuft — Modusende und die Zone wieder gewählt. Der Grund einer Ablehnung steht
   * unter dem Schlüssel der Zone über der Karte, wie bei den Feldern des Inspectors.
   *
   * Altwert ist die Zone beim Start (LLH-2745). Nach einer fremden Änderung fragt die Rückfrage:
   * „Verwerfen und neu laden“ beendet den Modus ohne Speichern, die Zone steht frisch im
   * Inspector; Escape lässt den Modus samt Änderung stehen.
   */
  const speichereBearbeitung = (
    zoneId: number,
    patch: ZonePatch,
    gesehen: LageZone | undefined,
    nochUnserZug: () => boolean,
    arten: KartenModus['art'][],
  ) => {
    const melde = beginneHandlung(`zone:${zoneId}`, 'Zone nicht gespeichert');
    const imAblage = ablage;
    saveZone(zoneId, patch, gesehen)
      .then((ergebnis) => {
        if (ergebnis !== 'gespeichert') return ergebnis;
        erfolg('Zone gespeichert');
        return imAblage.zonenFrisch().then(() => ergebnis);
      })
      .catch((e) => {
        melde(e);
        return 'fehler' as const;
      })
      .then((ergebnis) => {
        if (!nochUnserZug()) return;
        if (ergebnis === 'fehler' || ergebnis === 'offen') {
          dispatch({ t: 'speichernAbgelehnt' });
          return;
        }
        dispatch({ t: 'beenden', arten });
        setSelektion({ art: 'zone', id: zoneId });
      });
  };
  /**
   * Beendet den Zonen-Modus von Hand (Abbrechen, Fertig, Verwerfen) und räumt den Grund eines
   * gescheiterten Anlegens: wer aufgibt, braucht ihn nicht mehr über der Karte. Die Ablehnung
   * selbst beendet den Modus über `dispatch` und lässt ihn stehen.
   */
  const beendeZone = () => {
    if (modusRef.current.art === 'zone') verwirfHandlung('zone-anlegen');
    dispatch({ t: 'beenden', arten: ['zone'] });
  };
  // Verwirft den Entwurf (stoppen() → clear()).
  const bestaetigungVerwerfen = beendeZone;
  // Erste Esc-Stufe in der Bestätigungsphase (LFH-712): die ungespeicherte Figur geht, der Modus
  // bleibt — derselbe Weg wie der Serienpfad (Fall `zone` + Nonce, damit die Karte `starten()`
  // ruft). Der Serienzähler bleibt. Während des Speicherns wirkungslos, weil die Promise-Kette
  // ihren Zug an `speichern` erkennt.
  const onBestaetigungZurueck = () => {
    const m = modusRef.current;
    if (m.art !== 'zone' || m.bestaetigung == null || m.speichern) return;
    dispatch({ t: 'zone', entwurf: m.entwurf });
    setZoneZeichnenNonce((n) => n + 1);
  };

  // --- Start-/Reset-Handler (exklusive Modi) ---
  // Ein Start setzt nur seinen Modus, der Reducer verdrängt jeden anderen.
  /**
   * `useCallback`, weil der Handler in den Deps eines Effekts von `LagekartePage` steht
   * (Platzier-Deeplink `?platzieren=<typ>:<id>`). Ohne stabile Identität lief der Effekt bei jedem
   * Render neu, und weil er selbst rendert und die URL räumt, drehte er sich mit noch veraltetem
   * `searchParams` im Kreis. `dispatch` und `setAuswahl` sind stabil, `standImCache` wechselt nur
   * mit dem Einsatz.
   */
  const onPlatzierenStart = useCallback(
    (z: { typ: PlatzierenPunktTyp; id: number }) => {
      if (!mitEinsatz) return;
      dispatch({ t: 'platzieren', ziel: z, beginn: standImCache(z.typ, z.id) });
      setAuswahl(null);
    },
    [mitEinsatz, setAuswahl, standImCache],
  );
  /**
   * Verortungsauftrag von außen (`?platzieren=…[&zurueck=1|blick]`, LLH-1125): wie `onPlatzierenStart`,
   * dazu Herkunft und Ebenen-Vorrang. Stabil aus demselben Grund (Deps des Auftrags-Effekts).
   */
  const onVerortungsauftragStart = useCallback(
    (auftrag: { typ: PlatzierenZielTyp; id: number; zurueck: VerortungHerkunft }) => {
      if (!mitEinsatz) return;
      dispatch({
        t: 'platzieren',
        ziel: { typ: auftrag.typ, id: auftrag.id },
        auftrag: { zurueck: auftrag.zurueck },
        beginn: standImCache(auftrag.typ, auftrag.id),
      });
      setVerortungsTyp(auftrag.typ);
      setAuswahl(null);
    },
    [mitEinsatz, setAuswahl, standImCache],
  );
  /** „Auf der Karte bleiben“: schließt nur die Rückmeldung; Auswahl und Ebenen-Vorrang bleiben. */
  const onVerortetSchliessen = useCallback(
    () => dispatch({ t: 'beenden', arten: ['verortet'] }),
    [],
  );
  /** „Auf der Karte bleiben“ nach dem Gebiet eines Bezirks (LLH-1069): schließt die Rückmeldung. */
  const onGebietGezeichnetSchliessen = useCallback(
    () => dispatch({ t: 'beenden', arten: ['gebietGezeichnet'] }),
    [],
  );
  const onPlatzierenAbbrechen = () => {
    if (modusRef.current.art === 'platzieren') verwirfHandlung('verorten');
    dispatch({ t: 'beenden', arten: ['platzieren'] });
  };
  const onAbschnittZeichnenStart = (id: number) => {
    if (!mitEinsatz) return;
    dispatch({ t: 'abschnitt', id, beginn: standImCache('abschnitt', id) });
    setAuswahl(null);
  };
  /**
   * `useCallback` aus demselben Grund wie `onPlatzierenStart`: der Handler steht in den Deps des
   * Zeichnen-Deeplinks `?zeichnen=<zonentyp>` (LFH-825) in `LagekartePage`. Die Setter sind stabil.
   */
  const onZoneZeichnenStart = useCallback(
    (entwurf: ZoneEntwurf) => {
      dispatch({ t: 'zone', entwurf });
      setZoneZeichnenNonce((n) => n + 1);
      setZoneSerieAnzahl(0);
      setZoneAuswahl(null);
      setAuswahl(null);
    },
    [setZoneAuswahl, setAuswahl],
  );
  /** Beendet eine laufende Zonen-Serie — Vorbild: onBildPlatzierenFertig. */
  const onZoneZeichnenFertig = beendeZone;
  // Kreis-Modus (LLH-1043): Mitte, Radius und Art setzen. Außerhalb des Modus wirkungslos
  // (Reducer). Der Radius kommt aus Zahlenfeld, Schnellwahl oder Griff, die Mitte aus Tipp,
  // Einsatzort oder Suchnadel.
  const onKreisMitte = (mitte: GeoPunkt) => dispatch({ t: 'kreis', kreis: { mitte } });
  const onKreisRadius = (radiusM: number | null) => dispatch({ t: 'kreis', kreis: { radiusM } });
  const onKreisTyp = (typ: ZoneTyp, farbe?: string) => dispatch({ t: 'zoneTyp', typ, farbe });
  /**
   * Erste Esc-Stufe im Kreis-Modus (D7): die Mitte geht, der Radius bleibt als Eingabe. Am Kreis
   * einer bestehenden Zone (LLH-1344) gehen stattdessen alle Änderungen: zurück auf den
   * gespeicherten Kreis.
   */
  const onKreisVerwerfen = () => {
    const m = modusRef.current;
    const b = m.art === 'zone' ? m.entwurf.bearbeiten : undefined;
    dispatch({
      t: 'kreis',
      kreis: b ? { mitte: b.mitte, radiusM: b.radiusM } : { mitte: null },
    });
  };
  /**
   * „Mitte verschieben“ im Inspector einer Kreiszone (LLH-1344, design.md D3): der Kreis-Modus mit
   * dem gespeicherten Kreis vorbelegt; „Übernehmen“ ändert die Zone statt eine neue anzulegen.
   */
  const onMitteVerschieben = (zone: LageZone) => {
    const kreis = kreisAusZone(zone);
    if (!darfSchreiben || !kreis) return;
    onZoneZeichnenStart({
      typ: zone.typ,
      modus: 'kreis',
      farbe: zone.farbe ?? undefined,
      kreis: { mitte: kreis.mitte, radiusM: kreis.radiusM },
      bearbeiten: { zoneId: zone.id, mitte: kreis.mitte, radiusM: kreis.radiusM, gesehen: zone },
    });
  };
  /** „Punkte bearbeiten“ im Inspector (LLH-1344, design.md D2): die Zone in den Bearbeiten-Modus. */
  const onPunkteBearbeiten = (zone: LageZone) => {
    const geometrie = parseGeometry(zone.geometrie);
    if (!darfSchreiben || !geometrie) return;
    dispatch({
      t: 'bearbeiten',
      zoneId: zone.id,
      typ: zone.typ,
      kreis: kreisAusZone(zone) != null,
      geometrie,
      gesehen: zone,
    });
    setSelektion({ art: 'keine' });
  };
  const onBearbeitung = (aktion: BearbeitungsAktion) => dispatch({ t: 'bearbeitung', aktion });
  /**
   * Beendet die punktweise Bearbeitung ohne Speichern (Abbrechen, Esc ohne Änderung): die Zone ist
   * wieder gewählt, der Grund einer gescheiterten Speicherung geht mit. Während des Speicherns
   * wirkungslos.
   */
  const onBearbeitenAbbrechen = () => {
    const m = modusRef.current;
    if (m.art !== 'bearbeiten' || m.speichern) return;
    verwirfHandlung(`zone:${m.zoneId}`);
    dispatch({ t: 'beenden', arten: ['bearbeiten'] });
    setSelektion({ art: 'zone', id: m.zoneId });
  };
  /**
   * „Kreis hier …“ aus dem Kontextmenü (D8): Kreis-Modus mit der Druckstelle als Mitte, Art
   * Absperrbereich als Vorgabe (änderbar im Band).
   */
  const onKreisHier = (punkt: { lng: number; lat: number }) =>
    onZoneZeichnenStart({
      typ: 'absperrbereich',
      modus: 'kreis',
      kreis: { mitte: { lat: punkt.lat, lon: punkt.lng }, radiusM: null },
    });
  const onKoordinateEingeben = (lat: number, lon: number) => {
    if (darfSchreiben) verorten(lat, lon);
  };
  const onEinsatzortPlatzieren = () => {
    if (!mitEinsatz) return;
    dispatch({
      t: 'platzieren',
      ziel: { typ: 'einsatzort', id: 0 },
      beginn: standImCache('einsatzort', 0),
    });
    setAuswahl(null);
  };
  // Freies-Zeichen-Platzieren starten/abbrechen.
  /**
   * Startet den Stempel. `benennung` nennt den gewählten Katalogeintrag (die Schnellwahl weiß, ob
   * RTW oder KTW gemeint war); ohne sie gilt `stempelName` des Zeichens.
   */
  const onZeichenPlatzierenStart = (spec: FreiesZeichenUpdate, benennung?: StempelBenennung) => {
    dispatch({
      t: 'zeichen',
      spec,
      benennung: benennung ?? stempelName(spec.zeichen_spec, orgWortkatalog),
    });
    setZeichenSerieAnzahl(0);
    setAuswahl(null);
  };
  const onZeichenPlatzierenAbbrechen = () => {
    if (modusRef.current.art === 'zeichen') verwirfHandlung('zeichen-setzen');
    dispatch({ t: 'beenden', arten: ['zeichen'] });
  };
  /** Beendet eine laufende Zeichen-Serie — Vorbild: onBildPlatzierenFertig. */
  const onZeichenPlatzierenFertig = onZeichenPlatzierenAbbrechen;
  const onBildPlatzieren = (id: number) => {
    if (!mitEinsatz) return;
    dispatch({ t: 'bild', id });
    setAuswahl(null);
  };
  const onBildPlatzierenFertig = () => dispatch({ t: 'beenden', arten: ['bild'] });
  /** Messen starten oder die Form wechseln; eine offene Auswahl schließt wie bei jedem Modus. */
  const onMessenStart = (form: MessForm) => {
    setMessStartWert(null);
    dispatch({ t: 'messen', form });
    setAuswahl(null);
  };
  /**
   * Beendet nur das Messen. `useCallback`, weil ein Escape-Effekt der Seite daran hängt; `dispatch`
   * ist stabil.
   */
  const onMessenBeenden = useCallback(() => dispatch({ t: 'beenden', arten: ['messen'] }), []);
  /** „Messen ab hier“ aus dem Kontextmenü: Strecke mit der Stelle als erstem Punkt (LFH-776). */
  const onMessenAb = (punkt: { lng: number; lat: number }) => {
    messStartNr.current += 1;
    setMessStartWert({ lng: punkt.lng, lat: punkt.lat, nr: messStartNr.current });
    dispatch({ t: 'messen', form: 'strecke' });
    setAuswahl(null);
  };

  // Abschnittsfläche fertig → persistieren, quittieren, dann Zeichenmodus beenden.
  const onFlaecheGezeichnet = (poly: GeoJsonPolygon) => {
    // Die Abschnittsfläche hat keine Bestätigung: über der Grenze des Servers wird sie hier
    // zurückgehalten, gemeldet und der Zeichenmodus beendet (LFH-937, design.md D8).
    if (zuVieleStuetzpunkte(poly)) {
      warnung?.(ZU_VIELE_STUETZPUNKTE);
      dispatch({ t: 'beenden', arten: ['abschnitt'] });
      return;
    }
    setAbschnittSpeichern(true);
    const melde = beginneHandlung(
      `objekt:abschnitt-${zeichneAbschnittId}`,
      'Fläche nicht gespeichert',
    );
    // Feld-CAS (LLH-1945): Altwert ist die Fläche beim Start des Zeichnens.
    const lauf = modusRef.current;
    const beginn =
      (lauf.art === 'abschnitt' ? lauf.beginn : undefined) ??
      lageStandImCache(qc, einsatzId, 'abschnitt', zeichneAbschnittId!);
    saveLage(
      'abschnitt',
      zeichneAbschnittId!,
      { flaeche_geojson: JSON.stringify(poly) },
      beginn,
      'Fläche des Abschnitts',
    )
      .then((gespeichert) => {
        if (gespeichert) erfolg('Fläche gespeichert');
        return qc.invalidateQueries({ queryKey: einsatzKeys.abschnitte(einsatzId) });
      })
      .catch(melde)
      .finally(() => {
        setAbschnittSpeichern(false);
        dispatch({ t: 'beenden', arten: ['abschnitt'] });
      });
  };
  const onFlaecheKlick = (fid: number) => {
    if (exklusiverModusAktiv) return; // kein Panel während eines exklusiven Modus
    setSelektion({ art: 'objekt', schluessel: `abschnitt-${fid}` });
  };
  const onZoneKlick = (id: number) => {
    if (exklusiverModusAktiv) return; // kein Panel während eines exklusiven Modus
    setSelektion({ art: 'zone', id });
  };
  const onZoneGezeichnet = (g: GeoJsonGeometry) => dispatch({ t: 'zoneGezeichnet', geometrie: g });
  const onFachebeneKlick = (
    properties: Record<string, unknown>,
    quelle: FachebeneQuelle,
    geometrie?: { type: string; coordinates: unknown } | null,
  ) => {
    if (exklusiverModusAktiv) return; // kein Panel während eines exklusiven Modus
    setSelektion({ art: 'fachebene', wert: { quelle, properties, geometrie } });
  };
  // ZeichnenSteuerung „Abbrechen" (Phase zeichnen): Entwurf + Abschnitt-Zeichnen verwerfen. Am
  // Kreis einer bestehenden Zone (LLH-1344) ist die Zone danach wieder gewählt.
  const onZeichnenAbbrechen = () => {
    const m = modusRef.current;
    const bearbeitet = m.art === 'zone' ? m.entwurf.bearbeiten?.zoneId : undefined;
    if (m.art === 'zone')
      verwirfHandlung(bearbeitet != null ? `zone:${bearbeitet}` : 'zone-anlegen');
    dispatch({ t: 'beenden', arten: ['zone', 'abschnitt'] });
    if (bearbeitet != null) setSelektion({ art: 'zone', id: bearbeitet });
  };

  // Zonen-Inspector-CRUD. Ändern und Aufheben teilen den Schlüssel der Zone, der letzte zählt.
  // `gesehen`: die Zone, wie der Inspector sie zeigt (Altwert des Feld-CAS, LLH-2745).
  const zoneAendern = async (
    zoneId: number,
    patch: ZonePatch,
    gesehen?: LageZone,
  ): Promise<KartenSpeicherErgebnis> => {
    const melde = beginneHandlung(`zone:${zoneId}`, 'Zone nicht gespeichert');
    const imAblage = ablage;
    try {
      const ergebnis = await saveZone(zoneId, patch, gesehen);
      if (ergebnis !== 'gespeichert') return ergebnis;
      erfolg('Zone gespeichert');
      await imAblage.zonenFrisch();
      return ergebnis;
    } catch (e) {
      melde(e);
      // Der Inspector braucht die Ablehnung, damit „speichert …" nicht fälschlich in „gespeichert"
      // umspringt. Der Grund steht im Hinweis über der Karte.
      throw e;
    }
  };
  const zoneLoeschen = (zoneId: number) => {
    const melde = beginneHandlung(
      `zone:${zoneId}`,
      'Zone nicht aufgehoben',
      'Löschen fehlgeschlagen',
    );
    return ablage
      .zoneLoeschen(zoneId)
      .then(() => {
        erfolg('Zone aufgehoben');
        setZoneAuswahl(null);
        return ablage.zonenFrisch();
      })
      .catch(melde);
  };

  // Freies-Zeichen-Inspector-CRUD, Teil-Patch (nur Bezeichnung) oder Zeichen samt Bezeichnung. Jede quittiert erst
  // nach erfolgreicher Antwort; die drei teilen den Schlüssel des Zeichens.
  // `gesehen`: das Zeichen, wie der Inspector es zeigt (Altwert des Feld-CAS, LLH-2745).
  const zeichenAendern = (
    id: number,
    spec: FreiesZeichenPatch,
    gesehen?: FreiesZeichen,
  ): Promise<KartenSpeicherErgebnis | undefined> => {
    const melde = beginneHandlung(`objekt:freies_zeichen-${id}`, 'Zeichen nicht gespeichert');
    const imAblage = ablage;
    return saveZeichen(id, spec, gesehen, (patch) => imAblage.zeichenAendern(id, patch))
      .then(async (ergebnis) => {
        if (ergebnis !== 'gespeichert') return ergebnis;
        erfolg('Taktisches Zeichen gespeichert');
        await imAblage.zeichenFrisch();
        return ergebnis;
      })
      .catch((e) => {
        melde(e);
        return undefined;
      });
  };
  // Verschieben auf eine andere Ansicht bzw. auf alle (`null`) — Teil-Patch.
  const zeichenVerschieben = (id: number, ansichtId: number | null, gesehen?: FreiesZeichen) => {
    const melde = beginneHandlung(
      `objekt:freies_zeichen-${id}`,
      'Zeichen nicht verschoben',
      'Verschieben fehlgeschlagen',
    );
    const imAblage = ablage;
    const verschieben = imAblage.zeichenVerschieben;
    if (!verschieben) return Promise.resolve(undefined);
    return saveZeichen(id, { ansicht_id: ansichtId }, gesehen, (patch) =>
      verschieben(id, ansichtId, patch.erwartet),
    )
      .then(async (ergebnis) => {
        if (ergebnis !== 'gespeichert') return ergebnis;
        erfolg('Taktisches Zeichen verschoben');
        await imAblage.zeichenFrisch();
        return ergebnis;
      })
      .catch((e) => {
        melde(e);
        return undefined;
      });
  };
  const zeichenLoeschen = (id: number) => {
    const melde = beginneHandlung(
      `objekt:freies_zeichen-${id}`,
      'Zeichen nicht gelöscht',
      'Löschen fehlgeschlagen',
    );
    return ablage
      .zeichenLoeschen(id)
      .then(() => {
        erfolg('Taktisches Zeichen gelöscht');
        setAuswahl(null);
        return ablage.zeichenFrisch();
      })
      .catch(melde);
  };

  return {
    // FSM-State (Display/Wiring).
    platzierungZiel,
    verortetZiel,
    gebietGezeichnet,
    verortungsTyp,
    zeichneAbschnittId,
    zoneEntwurf,
    zoneBestaetigung,
    zoneSpeichern,
    kreisEntwurf,
    kreisBearbeitung: zoneEntwurf?.bearbeiten ?? null,
    kreisBearbeitungGeaendert,
    zonenBearbeitung,
    bearbeiteteZoneId,
    zoneZeichnenNonce,
    zoneAuswahl,
    auswahl,
    flyToZiel,
    sichtZiel,
    fachebeneAuswahl,
    bildPlatzierenId,
    zeichenPlatzieren,
    messForm,
    messStart,
    exklusiverModusAktiv,
    // Für die Schnellwahl am Punkt (LLH-2576): Lauf und Fehler nur des laufenden Einsatzes (LFH-1077).
    zeichenAnPunktLaeuft: zeichenAnPunktDiesesEinsatzes && zeichenAnPunktMutation.isPending,
    zeichenAnPunktSpeicherung: {
      error: zeichenAnPunktDiesesEinsatzes ? zeichenAnPunktMutation.error : null,
      isPending: zeichenAnPunktDiesesEinsatzes && zeichenAnPunktMutation.isPending,
      reset: zeichenAnPunktMutation.reset,
    },
    // Serienmodus; der Stempel zählt nur (LLH-2575).
    zeichenSerieAnzahl,
    zoneSerie,
    setZoneSerie,
    zoneSerieAnzahl,
    abschnittSpeichern,
    // Panel-Schließer (onSchliessen der Inspektoren).
    setAuswahl,
    setZoneAuswahl,
    setFachebeneAuswahl,
    setFlyToZiel, // Reverse-Deeplink: Zone anfliegen

    // Handler.
    onKarteKlick,
    onMarkerWaehlen,
    loescheVerortung,
    aendereSymbol,
    bestaetigungSpeichern,
    kreisUebernehmen,
    onMitteVerschieben,
    onPunkteBearbeiten,
    onBearbeitung,
    bearbeitungUebernehmen,
    onBearbeitenAbbrechen,
    onKreisMitte,
    onKreisRadius,
    onKreisTyp,
    onKreisVerwerfen,
    onKreisHier,
    onBestaetigungZurueck,
    bestaetigungVerwerfen,
    onPlatzierenStart,
    onVerortungsauftragStart,
    onVerortetSchliessen,
    onGebietGezeichnetSchliessen,
    onPlatzierenAbbrechen,
    onAbschnittZeichnenStart,
    onZoneZeichnenStart,
    onZoneZeichnenFertig,
    onKoordinateEingeben,
    onEinsatzortPlatzieren,
    onBildPlatzieren,
    onBildPlatzierenFertig,
    onZeichenPlatzierenStart,
    zeichenBenennung,
    onZeichenPlatzierenAbbrechen,
    onZeichenPlatzierenFertig,
    onMessenStart,
    onMessenBeenden,
    onMessenAb,
    legeZeichenAnPunkt,
    onFlaecheGezeichnet,
    onFlaecheKlick,
    onZoneKlick,
    onZoneGezeichnet,
    onFachebeneKlick,
    onZeichnenAbbrechen,
    zoneAendern,
    zoneLoeschen,
    zeichenAendern,
    zeichenVerschieben,
    zeichenLoeschen,
  };
}
