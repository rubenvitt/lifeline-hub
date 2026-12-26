import { useMemo } from 'react';
import type { Dayjs } from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeOffeneAuftraege } from '../../api/auftraege';
import { holeRueckmeldungen } from '../../api/meldungen';
import { listeNachforderungen } from '../../api/nachforderungen';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { ladeZeitachseGrenzwerte, listeEinheitenPerioden } from '../../api/kraefteZeitachse';
import { schlechtesterZustand, zustandNachFreigabe } from '../../api/abrufZustand';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { rueckmeldungJeEinheit, seitEintreffenJeEinheit } from '../../meldungen/rueckmeldung';
import { buildEinstufungen, type Einstufung } from '../zeitachse';
import type { Rohdaten } from '../kraeftebild';
import {
  baueMeldebildRaster,
  einheitZeilen,
  OHNE_EINHEIT_SCHLUESSEL,
  rueckmeldungDerZeile,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../meldebildRaster';
import { hinweiseDerEinheit, type Hinweis } from '../meldebild/hinweise';
import { erwarteteNachforderungen } from '../erwartet';
import { werteFragen } from './fragen';

/**
 * Freigaben der Listen, die die Seite „Kräfte“ liest (LLH-1462): `undefined`, solange die
 * Freigaben unbekannt sind (`freigabeVon`), `false` gesperrt. Eine gesperrte Liste wird nicht
 * abgefragt.
 */
export interface KraefteFreigaben {
  einheiten: boolean | undefined;
  personal: boolean | undefined;
  fahrzeuge: boolean | undefined;
  material: boolean | undefined;
  abschnitte: boolean | undefined;
  auftraege: boolean | undefined;
  meldungen: boolean | undefined;
  nachforderungen: boolean | undefined;
}

/**
 * Hinweise je Einheitenschlüssel über das Raster; Einheiten ohne Hinweis fehlen. Die Zeile
 * „Ohne Einheit“ trägt den Ausfall ihrer Mittel mit (LLH-2460): der Überblick zählt ihn in
 * „Ohne Abschnitt“, die Tafel zeigt ihn unter „Nicht eingeteilt“. Rückmeldung und Dienstzeit
 * gibt es dort nicht.
 */
function hinweiseJeEinheit(
  raster: readonly RasterZeile[],
  rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>,
  einstufungen: ReadonlyMap<number, Einstufung> | null,
): Map<string, readonly Hinweis[]> {
  const m = new Map<string, readonly Hinweis[]>();
  for (const z of einheitZeilen(raster)) {
    const h =
      z.einheitId != null
        ? hinweiseDerEinheit(z, rueckmeldung.get(z.key), einstufungen?.get(z.einheitId))
        : z.key === OHNE_EINHEIT_SCHLUESSEL
          ? hinweiseDerEinheit(z, null, null)
          : [];
    if (h.length > 0) m.set(z.key, h);
  }
  return m;
}

/**
 * Die Lage der Kräfte, aus der die Seite „Kräfte“ ihre Tafel und ihre Fragezeile baut (LLH-2540):
 * Listen, Raster, Rückmeldung, Einstufung, Hinweise, Erwartetes und die sechs Fragen. Ein Hook für
 * Tafel und Ansicht „Personen“ (LLH-2547), damit beide dieselben Zahlen zeigen; die Abfragen teilen
 * sich den Cache, ein Wechsel der Ansicht lädt nichts neu.
 */
export function useKraefteLage(
  einsatzId: number,
  frei: KraefteFreigaben,
  freigabenGescheitert: boolean,
  jetzt: Dayjs,
  konventionen: AnzeigeKonventionen,
) {
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: frei.einheiten === true,
  });
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: frei.personal === true,
  });
  const fahrzeugeQuery = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: frei.fahrzeuge === true,
  });
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: frei.material === true,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: frei.abschnitte === true,
  });
  /** Stärken nur aus einer vorliegenden Personalliste; gesperrt oder noch ohne Daten „—“, nie 0. */
  const personalBekannt = frei.personal !== false && personalQuery.data !== undefined;
  // Zusatzabrufe. Jeder darf scheitern, ohne die Seite zu nehmen.
  const statusKatalogQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
  });
  // Nur offene (LFH-1071): derselbe Cache wie die ungefilterte Offen-Ansicht des Auftragsboards.
  const auftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle'),
    queryFn: () => listeOffeneAuftraege(einsatzId),
    enabled: frei.auftraege === true,
  });
  // Liegt unter dem `meldungen`-Präfix und wird vom Live-Ereignis `meldung` mit invalidiert.
  const rueckmeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: frei.meldungen === true,
  });
  // Perioden je Einheit für „Im Einsatz“ (LFH-552) und die Grenzwerte der Einstufung (LLH-730).
  const periodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: frei.einheiten === true,
  });
  const grenzwerteQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(einsatzId, 'einheiten'),
    queryFn: () => ladeZeitachseGrenzwerte(einsatzId, 'einheiten'),
    enabled: frei.einheiten === true,
  });
  // „Erwartet“ (LLH-2295): derselbe Cache wie Board und Block, live über `nachforderung`.
  const nachforderungenQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: frei.nachforderungen === true,
  });

  const auftraegeZustand = zustandNachFreigabe(
    auftraegeQuery,
    frei.auftraege,
    freigabenGescheitert,
  );
  const rueckmeldungZustand = zustandNachFreigabe(
    rueckmeldungenQuery,
    frei.meldungen,
    freigabenGescheitert,
  );
  const einheitenZustand = zustandNachFreigabe(
    einheitenQuery,
    frei.einheiten,
    freigabenGescheitert,
  );
  const personalZustand = zustandNachFreigabe(personalQuery, frei.personal, freigabenGescheitert);
  // Dienstzeiten (LLH-2501): Perioden und Grenzwerte der Einheiten.
  const periodenZustand = zustandNachFreigabe(periodenQuery, frei.einheiten, freigabenGescheitert);
  const dienstZustand = schlechtesterZustand(
    periodenZustand,
    zustandNachFreigabe(grenzwerteQuery, frei.einheiten, freigabenGescheitert),
  );
  const erwartetZustand = zustandNachFreigabe(
    nachforderungenQuery,
    frei.nachforderungen,
    freigabenGescheitert,
  );

  const roh = useMemo<Rohdaten>(
    () => ({
      abschnitte: abschnitteQuery.data ?? [],
      einheiten: einheitenQuery.data ?? [],
      personal: personalQuery.data ?? [],
      fahrzeuge: fahrzeugeQuery.data ?? [],
      material: materialQuery.data ?? [],
    }),
    [
      abschnitteQuery.data,
      einheitenQuery.data,
      personalQuery.data,
      fahrzeugeQuery.data,
      materialQuery.data,
    ],
  );
  const raster = useMemo(
    () =>
      baueMeldebildRaster({
        ...roh,
        statusKatalog: statusKatalogQuery.data ?? [],
        auftraege: auftraegeQuery.data ?? [],
      }),
    [roh, statusKatalogQuery.data, auftraegeQuery.data],
  );

  const rueckmeldungDaten = rueckmeldungZustand === 'daten' ? rueckmeldungenQuery.data : undefined;
  /**
   * Rückmeldung je Einheitenschlüssel — nur bei lesbaren Daten. Beim Laden, bei Fehler und bei
   * 403 bleibt die Tabelle leer, statt jede Einheit zu „nie zurückgemeldet“ zu machen. Hängt an
   * `jetzt`: „überfällig“ schlägt mit der Uhr um.
   */
  const rueckmeldungJeZeile = useMemo(() => {
    const m = new Map<string, RueckmeldungAnzeige>();
    if (!rueckmeldungDaten) return m;
    const je = rueckmeldungJeEinheit(rueckmeldungDaten);
    const seit = seitEintreffenJeEinheit(rueckmeldungDaten);
    for (const z of einheitZeilen(raster)) {
      const r = rueckmeldungDerZeile(z, je, jetzt, seit);
      if (r) m.set(z.key, r);
    }
    return m;
  }, [raster, rueckmeldungDaten, jetzt]);

  /**
   * Einstufung je Einheit (LLH-2501): dieselbe Funktion wie die Alarmzeile (`useAlarmZeile`), für
   * „Im Einsatz“, die Hinweise und „Ablösung fällig“; `null`, solange eine Quelle fehlt.
   */
  const jetztMs = jetzt.valueOf();
  const einstufungen = useMemo(() => {
    const perioden = periodenQuery.data;
    const grenzwerte = grenzwerteQuery.data;
    const einheiten = einheitenQuery.data;
    return perioden && grenzwerte && einheiten
      ? buildEinstufungen(einheiten, perioden, grenzwerte, jetztMs)
      : null;
  }, [periodenQuery.data, grenzwerteQuery.data, einheitenQuery.data, jetztMs]);
  const hinweiseJeKey = useMemo(
    () => hinweiseJeEinheit(raster, rueckmeldungJeZeile, einstufungen),
    [raster, rueckmeldungJeZeile, einstufungen],
  );

  const nachforderungenDaten = erwartetZustand === 'daten' ? nachforderungenQuery.data : undefined;
  const erwartetZeilen = useMemo(
    () =>
      nachforderungenDaten
        ? erwarteteNachforderungen(
            nachforderungenDaten,
            frei.einheiten === true ? (einheitenQuery.data ?? null) : null,
            jetztMs,
          )
        : [],
    [nachforderungenDaten, frei.einheiten, einheitenQuery.data, jetztMs],
  );

  const fragen = useMemo(
    () =>
      werteFragen({
        raster,
        einheitenZustand,
        personal: { zustand: personalZustand, liste: personalQuery.data ?? [] },
        rueckmeldung: { zustand: rueckmeldungZustand, jeZeile: rueckmeldungJeZeile },
        hinweise: hinweiseJeKey,
        dienstZustand,
        erwartet: { zustand: erwartetZustand, zeilen: erwartetZeilen },
        auftraegeZustand,
        zeit: (utc) => zeitKurz(utc, konventionen),
      }),
    [
      raster,
      einheitenZustand,
      personalZustand,
      personalQuery.data,
      rueckmeldungZustand,
      rueckmeldungJeZeile,
      hinweiseJeKey,
      dienstZustand,
      erwartetZustand,
      erwartetZeilen,
      auftraegeZustand,
      konventionen,
    ],
  );

  return {
    einheitenQuery,
    personalQuery,
    fahrzeugeQuery,
    materialQuery,
    abschnitteQuery,
    statusKatalogQuery,
    auftraegeQuery,
    rueckmeldungenQuery,
    periodenQuery,
    grenzwerteQuery,
    nachforderungenQuery,
    personalBekannt,
    auftraegeZustand,
    rueckmeldungZustand,
    einheitenZustand,
    personalZustand,
    fahrzeugeZustand: zustandNachFreigabe(fahrzeugeQuery, frei.fahrzeuge, freigabenGescheitert),
    materialZustand: zustandNachFreigabe(materialQuery, frei.material, freigabenGescheitert),
    abschnitteZustand: zustandNachFreigabe(abschnitteQuery, frei.abschnitte, freigabenGescheitert),
    periodenZustand,
    dienstZustand,
    erwartetZustand,
    roh,
    raster,
    rueckmeldungJeZeile,
    jetztMs,
    einstufungen,
    hinweiseJeKey,
    nachforderungenDaten,
    erwartetZeilen,
    fragen,
  };
}

export type KraefteLage = ReturnType<typeof useKraefteLage>;
