import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUhr } from '../../abloesung/useUhr';
import { zustandNachFreigabe, type AbrufZustand } from '../../api/abrufZustand';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeFahrzeugStatus } from '../../api/fahrzeugStatus';
import { ladeZeitachseGrenzwerte, listeEinheitenPerioden } from '../../api/kraefteZeitachse';
import { holeRueckmeldungen } from '../../api/meldungen';
import { listeNachforderungen } from '../../api/nachforderungen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { SchichtplanGrenzwerte } from '../../api/types';
import { freigabeVon, istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import { rueckmeldungJeEinheit, seitEintreffenJeEinheit } from '../../meldungen/rueckmeldung';
import { erwarteteNachforderungen, type ErwarteteZeile } from '../erwartet';
import { abschnittDerEinheit } from '../kraeftebaumKern';
import { hinweiseDerEinheit, type Hinweis } from '../meldebild/hinweise';
import {
  baueMeldebildRaster,
  einheitZeilen,
  rueckmeldungDerZeile,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../meldebildRaster';
import { baueTafel } from '../tafel/tafelKern';
import { buildEinstufungen, kraftDauern, type Einstufung, type LaufendeDauer } from '../zeitachse';
import { baueGliederung, type GliederungGruppe } from './arbeitsplatzKern';

export interface ArbeitsplatzLage {
  /** Gliederung links in der Folge der Tafel. */
  gliederung: GliederungGruppe[];
  gliederungZustand: AbrufZustand;
  /** Hinweise je Einheitenschlüssel (`eh-<id>`), dieselben wie an der Karte der Tafel. */
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  /** Rückmeldung je Einheitenschlüssel (LLH-2559, Feld „Rückmeldung“ des Arbeitsplatzes). */
  rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>;
  /** Gesperrt, Fehler und Laden heißen nicht „keine Rückmeldung“. */
  rueckmeldungZustand: AbrufZustand;
  /** Die Einheitenzeile des Rasters (Mittel mit Namen), etwa für den Namen eines Postens. */
  zeile: (key: string) => RasterZeile | undefined;
  erwartet: { zustand: AbrufZustand; zeilen: readonly ErwarteteZeile[] };
  /** Laufende Dauer und Einstufung je Einheit („Dienst“). */
  dienst: ReadonlyMap<number, { dauer: LaufendeDauer; einstufung: Einstufung | null }>;
  dienstZustand: AbrufZustand;
  grenzwerte: SchichtplanGrenzwerte | undefined;
}

/**
 * Die Lage hinter der Gliederung links (LLH-2542): dieselben Listen und Kerne wie die Seite
 * „Kräfte“ (Raster, Tafel, Hinweise, Erwartet, Einstufung), aus denselben Caches; ein Wechsel auf
 * die Tafel und zurück fragt nichts neu ab. Jede Liste nur mit Freigabe ihres Moduls (LLH-1462).
 */
export function useArbeitsplatzLage(einsatzId: number): ArbeitsplatzLage {
  const { freigaben, gescheitert } = useModulFreigabenStand(einsatzId);
  const frei = {
    einheiten: freigabeVon('einheiten', freigaben),
    personal: freigabeVon('personal', freigaben),
    fahrzeuge: freigabeVon('fahrzeuge', freigaben),
    material: freigabeVon('material', freigaben),
    abschnitte: freigabeVon('einsatzabschnitte', freigaben),
    meldungen: freigabeVon('meldungen', freigaben),
  };
  const nachforderungenFrei = istKeyFreigegeben('nachforderungen', freigaben);
  const jetzt = useUhr();
  const jetztMs = jetzt.valueOf();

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
  const statusKatalogQuery = useQuery({
    queryKey: globalKeys.fahrzeugStatus(),
    queryFn: listeFahrzeugStatus,
  });
  const rueckmeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: frei.meldungen === true,
  });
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
  const nachforderungenQuery = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: nachforderungenFrei,
  });

  const raster = useMemo(
    () =>
      baueMeldebildRaster({
        abschnitte: abschnitteQuery.data ?? [],
        einheiten: einheitenQuery.data ?? [],
        personal: personalQuery.data ?? [],
        fahrzeuge: fahrzeugeQuery.data ?? [],
        material: materialQuery.data ?? [],
        statusKatalog: statusKatalogQuery.data ?? [],
        // Aufträge tragen weder Gliederung noch Hinweise.
        auftraege: [],
      }),
    [
      abschnitteQuery.data,
      einheitenQuery.data,
      personalQuery.data,
      fahrzeugeQuery.data,
      materialQuery.data,
      statusKatalogQuery.data,
    ],
  );

  const rueckmeldungZustand = zustandNachFreigabe(rueckmeldungenQuery, frei.meldungen, gescheitert);
  const rueckmeldungDaten = rueckmeldungZustand === 'daten' ? rueckmeldungenQuery.data : undefined;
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

  const einstufungen = useMemo(() => {
    const perioden = periodenQuery.data;
    const grenzwerte = grenzwerteQuery.data;
    const einheiten = einheitenQuery.data;
    return perioden && grenzwerte && einheiten
      ? buildEinstufungen(einheiten, perioden, grenzwerte, jetztMs)
      : null;
  }, [periodenQuery.data, grenzwerteQuery.data, einheitenQuery.data, jetztMs]);

  const hinweise = useMemo(() => {
    const m = new Map<string, readonly Hinweis[]>();
    for (const z of einheitZeilen(raster)) {
      if (z.einheitId == null) continue;
      const h = hinweiseDerEinheit(
        z,
        rueckmeldungJeZeile.get(z.key),
        einstufungen?.get(z.einheitId),
      );
      if (h.length > 0) m.set(z.key, h);
    }
    return m;
  }, [raster, rueckmeldungJeZeile, einstufungen]);

  const abschnittJe = useMemo(
    () => abschnittDerEinheit(einheitenQuery.data ?? []),
    [einheitenQuery.data],
  );
  const personalBekannt = frei.personal !== false && personalQuery.data !== undefined;
  const gliederung = useMemo(
    () =>
      baueGliederung(
        baueTafel(raster, abschnitteQuery.data ?? [], (eid) => abschnittJe.get(eid)?.id ?? null),
        hinweise,
        personalBekannt,
      ),
    [raster, abschnitteQuery.data, abschnittJe, hinweise, personalBekannt],
  );

  const dienst = useMemo(() => {
    const m = new Map<number, { dauer: LaufendeDauer; einstufung: Einstufung | null }>();
    for (const e of periodenQuery.data ?? []) {
      const d = kraftDauern(e.perioden, jetztMs).laufend;
      if (d) m.set(e.einheit_id, { dauer: d, einstufung: einstufungen?.get(e.einheit_id) ?? null });
    }
    return m;
  }, [periodenQuery.data, einstufungen, jetztMs]);

  const erwartetZustand = zustandNachFreigabe(
    nachforderungenQuery,
    freigabeVon('nachforderungen', freigaben),
    gescheitert,
  );
  const erwartetZeilen = useMemo(
    () =>
      erwartetZustand === 'daten' && nachforderungenQuery.data
        ? erwarteteNachforderungen(
            nachforderungenQuery.data,
            frei.einheiten === true ? (einheitenQuery.data ?? null) : null,
            jetztMs,
          )
        : [],
    [erwartetZustand, nachforderungenQuery.data, frei.einheiten, einheitenQuery.data, jetztMs],
  );

  return {
    gliederung,
    gliederungZustand: zustandNachFreigabe(einheitenQuery, frei.einheiten, gescheitert),
    hinweise,
    rueckmeldung: rueckmeldungJeZeile,
    rueckmeldungZustand,
    zeile: (key) => einheitZeilen(raster).find((z) => z.key === key),
    erwartet: { zustand: erwartetZustand, zeilen: erwartetZeilen },
    dienst,
    dienstZustand: zustandNachFreigabe(periodenQuery, frei.einheiten, gescheitert),
    grenzwerte: grenzwerteQuery.data,
  };
}
