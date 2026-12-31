import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { ladeEinsatz } from '../../api/einsaetze';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeFuehrungskraefte } from '../../api/einsatzPersonal';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { ladeBetreuung } from '../../api/betreuung';
import { listeBr } from '../../api/einsatzBereitstellungsraum';
import { listePersonen } from '../../api/einsatzPerson';
import { listeSchadenMarker } from '../../api/einsatzSchaden';
import { listeTierMarker } from '../../api/einsatzTier';
import { listeUhs } from '../../api/einsatzUhs';
import { ladeEvakuierung } from '../../api/evakuierung';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  BetreuungUebersicht,
  BrListenEintrag,
  Einheit,
  EinsatzAnzeige,
  EinsatzFahrzeug,
  Einsatzabschnitt,
  EvakuierungUebersicht,
  FuehrungskraftKarte,
  Person,
  SchadenMarker,
  TierMarker,
  Uhs,
} from '../../api/types';

/**
 * Gespeicherter Stand eines Lageobjekts für den Feld-CAS der Lagewege (LLH-1945, Spec
 * `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche Änderung“): Wege ohne offenes Feld
 * (Platzieren, Fläche zeichnen, Zeichen wählen) schicken als `erwartet` den Stand zu Beginn der
 * Handlung, gelesen aus dem Cache der Karte. Die Werte stehen in der Wire-Form des jeweiligen
 * PATCH (`…/position`, `…/flaeche`, Stelle, Kopf); `null` = leer.
 */
export type LageTyp =
  | 'einheit'
  | 'fahrzeug'
  | 'fuehrung'
  | 'abschnitt'
  | 'betreuungsstelle'
  | 'einsatzort'
  // Die Orte der übrigen Punktarten (LLH-2745): UHS, Schaden, Betroffene, Bereitstellungsraum,
  // Tier und Sammelstelle eines Bezirks.
  | 'uhs'
  | 'schaden'
  | 'person'
  | 'bereitstellungsraum'
  | 'tier'
  | 'sammelstelle';
export type LageWerte = Partial<Record<LageFeld, string | number | null>>;
export type LageFeld =
  | 'lat'
  | 'lon'
  | 'tz_fachaufgabe'
  | 'tz_organisation'
  | 'flaeche_geojson'
  | 'einsatzort_lat'
  | 'einsatzort_lon'
  | 'antreff_lat'
  | 'antreff_lon'
  | 'sammelstelle_lat'
  | 'sammelstelle_lon';

interface Quelle<D> {
  key: (einsatzId: number) => QueryKey;
  load: (einsatzId: number) => Promise<D>;
  finde: (daten: D, id: number) => LageWerte | undefined;
}

const ort = (x: { lat?: number | null; lon?: number | null }): LageWerte => ({
  lat: x.lat ?? null,
  lon: x.lon ?? null,
});

const fundort = (x: { antreff_lat?: number | null; antreff_lon?: number | null }) => ({
  antreff_lat: x.antreff_lat ?? null,
  antreff_lon: x.antreff_lon ?? null,
});

const position = (x: {
  lat?: number | null;
  lon?: number | null;
  tz_fachaufgabe?: string | null;
  tz_organisation?: string | null;
}): LageWerte => ({
  lat: x.lat ?? null,
  lon: x.lon ?? null,
  tz_fachaufgabe: x.tz_fachaufgabe ?? null,
  tz_organisation: x.tz_organisation ?? null,
});

/**
 * Bindet eine getypte Quelle in die Tabelle (die Daten bleiben je Quelle in sich stimmig). `load`
 * greift erst beim Aufruf auf die API zu, nicht beim Laden des Moduls.
 */
const quelle = <D>(q: Quelle<D>) => q as unknown as Quelle<unknown>;

const QUELLEN: Record<LageTyp, Quelle<unknown>> = {
  einheit: quelle<Einheit[]>({
    key: einsatzKeys.einheiten,
    load: (e) => listeEinheiten(e),
    finde: (liste: Einheit[], id) => {
      const x = liste.find((e) => e.id === id);
      return x && position(x);
    },
  }),
  fahrzeug: quelle<EinsatzFahrzeug[]>({
    key: einsatzKeys.fahrzeuge,
    load: (e) => listeEinsatzFahrzeuge(e),
    finde: (liste: EinsatzFahrzeug[], id) => {
      const x = liste.find((e) => e.id === id);
      return x && position(x);
    },
  }),
  fuehrung: quelle<FuehrungskraftKarte[]>({
    key: einsatzKeys.fuehrungskraefte,
    load: (e) => listeFuehrungskraefte(e),
    finde: (liste: FuehrungskraftKarte[], id) => {
      const x = liste.find((e) => e.id === id);
      return x && position(x);
    },
  }),
  abschnitt: quelle<Einsatzabschnitt[]>({
    key: einsatzKeys.abschnitte,
    load: (e) => listeAbschnitte(e),
    finde: (liste: Einsatzabschnitt[], id) => {
      const x = liste.find((e) => e.id === id);
      return (
        x && {
          flaeche_geojson: x.flaeche_geojson ?? null,
          tz_fachaufgabe: x.tz_fachaufgabe ?? null,
          tz_organisation: x.tz_organisation ?? null,
        }
      );
    },
  }),
  betreuungsstelle: quelle<BetreuungUebersicht>({
    key: einsatzKeys.betreuung,
    load: (e) => ladeBetreuung(e),
    finde: (u: BetreuungUebersicht, id) => {
      const x = u.stellen.find((s) => s.id === id);
      return x && { lat: x.lat ?? null, lon: x.lon ?? null };
    },
  }),
  uhs: quelle<Uhs[]>({
    key: einsatzKeys.uhs,
    load: (e) => listeUhs(e),
    finde: (liste: Uhs[], id) => {
      const x = liste.find((u) => u.id === id);
      return x && ort(x);
    },
  }),
  schaden: quelle<SchadenMarker[]>({
    key: einsatzKeys.schadenMarker,
    load: (e) => listeSchadenMarker(e),
    finde: (liste: SchadenMarker[], id) => {
      const x = liste.find((s) => s.id === id);
      return x && ort(x);
    },
  }),
  person: quelle<Person[]>({
    key: einsatzKeys.personen,
    load: (e) => listePersonen(e),
    finde: (liste: Person[], id) => {
      const x = liste.find((p) => p.id === id);
      return x && fundort(x);
    },
  }),
  bereitstellungsraum: quelle<BrListenEintrag[]>({
    key: einsatzKeys.br,
    load: (e) => listeBr(e),
    finde: (liste: BrListenEintrag[], id) => {
      const x = liste.find((b) => b.id === id);
      return x && ort(x);
    },
  }),
  tier: quelle<TierMarker[]>({
    key: einsatzKeys.tierMarker,
    load: (e) => listeTierMarker(e),
    finde: (liste: TierMarker[], id) => {
      const x = liste.find((t) => t.id === id);
      return x && fundort(x);
    },
  }),
  sammelstelle: quelle<EvakuierungUebersicht>({
    key: einsatzKeys.evakuierung,
    load: (e) => ladeEvakuierung(e),
    finde: (u: EvakuierungUebersicht, id) => {
      const x = u.bezirke.find((b) => b.id === id);
      return (
        x && {
          sammelstelle_lat: x.sammelstelle_lat ?? null,
          sammelstelle_lon: x.sammelstelle_lon ?? null,
        }
      );
    },
  }),
  einsatzort: quelle<EinsatzAnzeige>({
    key: einsatzKeys.einsatz,
    load: (e) => ladeEinsatz(e),
    finde: (e: EinsatzAnzeige) => ({
      einsatzort_lat: e.einsatzort_lat ?? null,
      einsatzort_lon: e.einsatzort_lon ?? null,
    }),
  }),
};

export function istLageTyp(typ: string): typ is LageTyp {
  return typ in QUELLEN;
}

/** Der Stand im Cache; `undefined`, solange die Quelle nicht geladen ist oder das Objekt fehlt. */
export function lageStandImCache(
  qc: QueryClient,
  einsatzId: number,
  typ: LageTyp,
  id: number,
): LageWerte | undefined {
  const q = QUELLEN[typ];
  const daten = qc.getQueryData(q.key(einsatzId));
  return daten === undefined ? undefined : q.finde(daten, id);
}

/** Lädt den Stand frisch am Cache vorbei und legt ihn dort ab (nach einem 409). */
export async function loadLageStand(
  qc: QueryClient,
  einsatzId: number,
  typ: LageTyp,
  id: number,
): Promise<LageWerte | undefined> {
  const q = QUELLEN[typ];
  const daten = await qc.fetchQuery({
    queryKey: q.key(einsatzId),
    queryFn: () => q.load(einsatzId),
    staleTime: 0,
  });
  return q.finde(daten, id);
}

/** Nur die genannten Felder eines Stands, in derselben Reihenfolge. */
export function lageAusschnitt(werte: LageWerte, felder: readonly LageFeld[]): LageWerte {
  return Object.fromEntries(felder.map((f) => [f, werte[f] ?? null]));
}

/**
 * Der Ort eines Lageobjekts als Patch in der Wire-Form seines Wegs (LLH-2745): Einsatzort,
 * Fundort (Tier, Betroffene) und Sammelstelle tragen eigene Feldnamen. `null`/`null` nimmt die
 * Verortung; an einem Abschnitt geht dann die Fläche.
 */
export function lageOrt(typ: LageTyp, lat: number | null, lon: number | null): LageWerte {
  switch (typ) {
    case 'einsatzort':
      return { einsatzort_lat: lat, einsatzort_lon: lon };
    case 'tier':
    case 'person':
      return { antreff_lat: lat, antreff_lon: lon };
    case 'sammelstelle':
      return { sammelstelle_lat: lat, sammelstelle_lon: lon };
    case 'abschnitt':
      return lat == null ? { flaeche_geojson: null } : { lat, lon };
    default:
      return { lat, lon };
  }
}

/** Die Fächer, die nach einer Änderung am Ort eines Lageobjekts frisch sein müssen. */
export function lageFaecher(typ: LageTyp, einsatzId: number, id: number): QueryKey[] {
  switch (typ) {
    case 'einheit':
      return [einsatzKeys.einheiten(einsatzId)];
    case 'fahrzeug':
      return [einsatzKeys.fahrzeuge(einsatzId)];
    case 'fuehrung':
      return [einsatzKeys.fuehrungskraefte(einsatzId)];
    case 'abschnitt':
      return [einsatzKeys.abschnitte(einsatzId)];
    case 'betreuungsstelle':
      return [einsatzKeys.betreuung(einsatzId)];
    case 'einsatzort':
      return [einsatzKeys.einsatz(einsatzId)];
    case 'uhs':
      return [einsatzKeys.uhs(einsatzId)];
    case 'schaden':
      return [
        einsatzKeys.schaeden(einsatzId),
        einsatzKeys.schadenMarker(einsatzId),
        einsatzKeys.schaden(einsatzId, id),
      ];
    case 'person':
      return [einsatzKeys.personen(einsatzId), einsatzKeys.person(einsatzId, id)];
    case 'bereitstellungsraum':
      return [einsatzKeys.br(einsatzId), einsatzKeys.brDetail(einsatzId, id)];
    case 'tier':
      return [
        einsatzKeys.tiere(einsatzId),
        einsatzKeys.tierMarker(einsatzId),
        einsatzKeys.tier(einsatzId, id),
      ];
    case 'sammelstelle':
      return [einsatzKeys.evakuierung(einsatzId)];
  }
}
