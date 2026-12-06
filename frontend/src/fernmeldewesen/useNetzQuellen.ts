import { useQuery, type FetchStatus } from '@tanstack/react-query';
import { useMemo } from 'react';
import { abrufZustand, type AbrufZustand } from '../api/abrufZustand';
import { ladeFuehrungsstelle } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { ladeFernmeldeskizze } from '../api/fernmeldeskizze';
import { ladeKommunikationsplan } from '../api/kommunikationsplan';
import { einsatzKeys } from '../api/queryKeys';
import { listeEinsatzSprechgruppen } from '../api/sprechgruppen';
import type { EinsatzFahrzeug, MitgliedAnzeige, ModulFreigaben } from '../api/types';
import { mitgliederAbfrage } from '../fuehrung/besetzungAusMitgliedern';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import type { FuehrungsstelleQuelle } from '../einsatz/fuehrungsstelle';
import type { KanalQuellen, SkizzenQuelle } from './luecken';
import type { Quelle } from '../api/abrufZustand';
import type { ModulFreigabe } from '../einsatz/useModulFreigabe';

/**
 * Eine Liste als Quelle des Funkplans, identitätsstabil je Daten und Zustand. Ein Fehler MIT
 * Daten ist ein Stand, kein Ausfall (der Datenstand im Kopf zeigt sein Alter). Ohne Freigabe ihres
 * Moduls (`frei: false`) ist sie `gesperrt` wie bei einem 403 und trägt keine Daten, auch keinen
 * Altstand aus dem Cache (LFH-669).
 */
export function useQuelle<T>(
  q: {
    data: T[] | undefined;
    error: unknown;
    isError: boolean;
    isPending: boolean;
    fetchStatus: FetchStatus;
  },
  frei = true,
  ohneVerbindung = false,
): Quelle<T> {
  // `ohneVerbindung`: ein ohne Netz pausierter Abruf ohne Stand ist „nicht geladen“, nicht „lädt“.
  const zustand: AbrufZustand = !frei
    ? 'gesperrt'
    : q.data != null
      ? 'daten'
      : ohneVerbindung
        ? 'fehler'
        : abrufZustand(q);
  const data = frei ? q.data : undefined;
  return useMemo(() => ({ zustand, daten: data ?? [] }), [zustand, data]);
}

/** Die eigene Führungsstelle als Quelle (LFH-849), mit derselben Weiche wie die Listen. */
function useFuehrungsstelleQuelle(q: {
  data: FuehrungsstelleQuelle['daten'] | undefined;
  error: unknown;
  isError: boolean;
  isPending: boolean;
  fetchStatus: FetchStatus;
}): FuehrungsstelleQuelle {
  const zustand: AbrufZustand = q.data != null ? 'daten' : abrufZustand(q);
  const data = q.data ?? null;
  return useMemo(() => ({ zustand, daten: data }), [zustand, data]);
}

/** Die Quelle „Daten der Skizze“: wie eine Liste, aber eine Angabe (`fernmeldewesen/luecken.ts`). */
function useSkizzenQuelle(
  q: {
    data: SkizzenQuelle['daten'] | undefined;
    error: unknown;
    isError: boolean;
    isPending: boolean;
    fetchStatus: FetchStatus;
  },
  frei: boolean,
  ohneVerbindung: boolean,
): SkizzenQuelle {
  // Ohne Netz pausiert der Abruf und stünde für immer „lädt“: ohne vorgehaltenen Stand der Skizze
  // (`LAGEBILD_OFFLINE`, seit LLH-2315) also „nicht geladen“ — wie auf dem Kommunikationsplan.
  const zustand: AbrufZustand = !frei
    ? 'gesperrt'
    : q.data != null
      ? 'daten'
      : ohneVerbindung
        ? 'fehler'
        : abrufZustand(q);
  const data = frei ? (q.data ?? null) : null;
  return useMemo(() => ({ zustand, daten: data }), [zustand, data]);
}

export interface NetzQuellen extends KanalQuellen {
  /** Disponierte Fahrzeuge: die Führungsfahrzeuge stehen im Kasten (LFH-1029). */
  fahrzeuge: Quelle<EinsatzFahrzeug>;
  /** Mitglieder: die Sachgebiete ihrer Führungsfunktionen im Kasten der Einsatzleitung (D7). */
  mitglieder: Quelle<MitgliedAnzeige>;
  /** Die Modul-Freigaben, solange das Fernmeldewesen frei ist. */
  freigaben: ModulFreigaben | undefined;
  /** Cache-Zeitstempel der gezeigten Quellen, für `gemeinsamerDatenstand`. */
  zeitstempel: readonly (number | undefined)[];
}

/**
 * Die Quellen des Fernmeldenetzes (LFH-893): Abschnitte, Einheiten, Fahrzeuge, Sprechgruppen,
 * eigene Führungsstelle, Mitglieder, Stellen des Kommunikationsplans und Daten der Skizze,
 * jede mit eigener Weiche.
 * Der Funkplan liest sie für Tabelle, Skizze und Sprechgruppen, Lagebericht und Befehl für die
 * Skizze als Anlage (LFH-1028). Die Sperre des Fernmeldewesens gilt für alle (LLH-1180): eine
 * Liste läuft erst, wenn das Fernmeldewesen frei ist UND der Server ihr Modul freigibt (LFH-669,
 * Keys nach `PFAD_KEY`). Die Mitglieder (Sachgebiete im Kasten) brauchen kein eigenes Modulrecht
 * (i6k6mzed, D7); fehlen sie, fehlen nur die Sachgebiete im Kasten, mit Grund.
 */
export function useNetzQuellen(
  einsatzId: number,
  freigabe: ModulFreigabe,
  ohneVerbindung: boolean,
): NetzQuellen {
  const modulFrei = freigabe.zustand === 'frei';
  const freigaben = modulFrei ? freigabe.freigaben : undefined;
  const frei = (key: string) => modulFrei && istKeyFreigegeben(key, freigabe.freigaben);
  const abschnitteFrei = frei('einsatzabschnitte');
  const einheitenFrei = frei('einheiten');
  const fahrzeugeFrei = frei('fahrzeuge');
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: fahrzeugeFrei,
  });
  // Nicht live (`NICHT_LIVE_KEYS`): eine fremd angelegte lokale Sprechgruppe erscheint erst beim
  // nächsten Abruf. Die Zuordnungen selbst kommen live über Abschnitte und Einheiten (D10).
  const sprechgruppenQuery = useQuery({
    queryKey: einsatzKeys.sprechgruppen(einsatzId),
    queryFn: () => listeEinsatzSprechgruppen(einsatzId),
  });
  // Die eigene Führungsstelle (LFH-849): Teil der Kopfdaten, kein Modul; live über `einsatz`.
  const fuehrungsstelleQuery = useQuery({
    queryKey: einsatzKeys.fuehrungsstelle(einsatzId),
    queryFn: () => ladeFuehrungsstelle(einsatzId),
  });
  // LFH-893: die Stellen des Kommunikationsplans und die Daten der Skizze (beide offline lesbar,
  // die Skizze seit LLH-2315), am Fernmeldewesen (LLH-1180), live über `fernmeldewesen`.
  const stellenQuery = useQuery({
    queryKey: einsatzKeys.fernmeldewesenKommunikationsplan(einsatzId),
    queryFn: () => ladeKommunikationsplan(einsatzId),
    enabled: modulFrei,
  });
  const skizzeQuery = useQuery({
    queryKey: einsatzKeys.fernmeldewesenSkizze(einsatzId),
    queryFn: () => ladeFernmeldeskizze(einsatzId),
    enabled: modulFrei,
  });
  // LFH-1029, i6k6mzed (D7): die Mitglieder für die Sachgebiete im Kasten der Einsatzleitung, live
  // über `mitglieder`. Kein eigenes Modulrecht, nur die Sperre des Fernmeldewesens.
  const mitgliederQuery = useQuery({ ...mitgliederAbfrage(einsatzId), enabled: modulFrei });

  const abschnitte = useQuelle(abschnitteQuery, abschnitteFrei);
  const einheiten = useQuelle(einheitenQuery, einheitenFrei);
  const fahrzeuge = useQuelle(fahrzeugeQuery, fahrzeugeFrei);
  const sprechgruppen = useQuelle(sprechgruppenQuery);
  const fuehrungsstelle = useFuehrungsstelleQuelle(fuehrungsstelleQuery);
  const stellen = useQuelle(stellenQuery, modulFrei, ohneVerbindung);
  const skizze = useSkizzenQuelle(skizzeQuery, modulFrei, ohneVerbindung);
  const mitglieder = useQuelle(mitgliederQuery, modulFrei, ohneVerbindung);

  return {
    abschnitte,
    einheiten,
    fahrzeuge,
    mitglieder,
    sprechgruppen,
    fuehrungsstelle,
    stellen,
    skizze,
    freigaben,
    // Ein gesperrtes Modul zählt nicht zum Stand: sein Cache-Zeitstempel gehört zu nichts Gezeigtem.
    zeitstempel: [
      abschnitteFrei ? abschnitteQuery.dataUpdatedAt : undefined,
      einheitenFrei ? einheitenQuery.dataUpdatedAt : undefined,
      fahrzeugeFrei ? fahrzeugeQuery.dataUpdatedAt : undefined,
      sprechgruppenQuery.dataUpdatedAt,
      fuehrungsstelleQuery.dataUpdatedAt,
      stellenQuery.dataUpdatedAt,
      skizzeQuery.dataUpdatedAt,
      mitgliederQuery.dataUpdatedAt,
    ],
  };
}
