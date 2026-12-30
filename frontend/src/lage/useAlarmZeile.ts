/**
 * Die Alarmzeile „Handlungsbedarf“ für Überblick und Lagebild (LLH-1743, design.md D1): EIN Hook, damit
 * beide Seiten zur selben Minute dieselbe Zeile zeigen. Er lädt seine Quellen über dieselben
 * Query-Keys wie die Seiten (kein Doppelabruf) und fragt eine gesperrte Liste gar nicht erst ab
 * (`zustandNachFreigabe`, Spec `modul-freigabe`). Das Urteil über Fristen fällt gegen die Uhr
 * der Seite (`jetzt`), damit eine Rückmeldung auch ohne neue Daten überfällig wird.
 */
import { useTrenner } from '../components/instrument/kette';
import { useQuery } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useMemo } from 'react';
import {
  abrufZustand,
  isStandVeraltet,
  schlechtesterZustand,
  zustandNachFreigabe,
  type AbrufZustand,
} from '../api/abrufZustand';
import { ladeModulFreigaben } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listEinsatzMaterial } from '../api/einsatzMaterial';
import { listePersonen } from '../api/einsatzPerson';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { holeRueckmeldungen } from '../api/meldungen';
import { ladeModulZaehler } from '../api/modulZaehler';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { freigabeVon } from '../einsatz/modulRegistry';
import { rueckmeldungUeberfaelligSeit, rueckmeldungZustand } from '../meldungen/rueckmeldung';
import { isKritisch } from '../pages/einsatzabschnitte/nurKritische';
import { verdichtePersonen } from '../pages/lage-dashboard/lageVerdichtung';
import {
  auftragsStand,
  erinnerungsStand,
  meldungsStand,
  nachforderungsStand,
  type Zaehlstand,
} from '../pages/lage-dashboard/fuehrungsZahlen';
import { einheitenMitAusfall } from './ausfallJeEinheit';
import { listeEinheitenPerioden, ladeZeitachseGrenzwerte } from '../api/kraefteZeitachse';
import { buildEinstufungen } from '../kraefte/zeitachse';
import { useLiveUnterbrochen } from '../live/liveStatusStore';
import {
  buildDienstQuelle,
  buildAlarmZeile,
  type QuellStand,
  type AlarmZeilenInhalt,
  type AlarmQuellen,
} from './alarmZeile';

function ausZaehler<T>(s: Zaehlstand<T>, veraltet: boolean): QuellStand<T> {
  return s.zustand === 'daten'
    ? { zustand: 'daten', wert: s.zahl, veraltet }
    : { zustand: s.zustand };
}

function ausListe<T, W>(
  zustand: AbrufZustand,
  daten: T | undefined,
  veraltet: boolean,
  wert: (t: T) => W,
): QuellStand<W> {
  if (zustand !== 'daten') return { zustand };
  return daten === undefined
    ? { zustand: 'laden' }
    : { zustand: 'daten', wert: wert(daten), veraltet };
}

/** Abruftakt des Modulzählers für die Alarmzeile. */
export const ZAEHLER_TAKT_MS = 60_000;

export interface AlarmZeilenDaten extends AlarmZeilenInhalt {
  /** Freigaben für die Sprungziele (`lage/alarmZiel.ts`). */
  freigaben: ModulFreigaben | undefined;
}

export function useAlarmZeile(einsatzId: number, jetzt: Dayjs): AlarmZeilenDaten {
  const trenner = useTrenner();
  const liveUnterbrochen = useLiveUnterbrochen();
  const freigabenQ = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const freigaben = freigabenQ.data;
  const freigabenGescheitert = freigaben === undefined && freigabenQ.isError;
  const frei = (key: string) => freigabeVon(key, freigaben);

  // Überfällig urteilt der Server beim Abruf; für das Verstreichen einer Nachforderungsfrist gibt
  // es kein Live-Ereignis. Deshalb holt die Zeile den Zähler auch ohne neue Daten jede Minute
  // (Spec `lage-alarmzeile`, „Zeit läuft ohne neue Daten weiter“; Review LLH-1743).
  const zaehlerQ = useQuery({
    queryKey: einsatzKeys.modulZaehler(einsatzId),
    queryFn: () => ladeModulZaehler(einsatzId),
    refetchInterval: ZAEHLER_TAKT_MS,
  });
  const personenFrei = frei('personen');
  const personenQ = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
    enabled: personenFrei === true,
  });
  const abschnitteFrei = frei('einsatzabschnitte');
  const abschnitteQ = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei === true,
  });
  const einheitenFrei = frei('einheiten');
  const einheitenQ = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei === true,
  });
  const personalFrei = frei('personal');
  const personalQ = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei === true,
  });
  const fahrzeugeFrei = frei('fahrzeuge');
  const fahrzeugeQ = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: fahrzeugeFrei === true,
  });
  const materialFrei = frei('material');
  const materialQ = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: materialFrei === true,
  });
  // Einstufung der Dienststrecken (LLH-2277): dieselben Abfragen wie die Kräfteübersicht.
  const periodenQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: einheitenFrei === true,
  });
  const grenzwerteQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(einsatzId, 'einheiten'),
    queryFn: () => ladeZeitachseGrenzwerte(einsatzId, 'einheiten'),
    enabled: einheitenFrei === true,
  });
  const rueckmeldungenFrei = frei('meldungen');
  const rueckmeldungenQ = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: rueckmeldungenFrei === true,
  });

  const z = (q: Parameters<typeof abrufZustand>[0], f: boolean | undefined) =>
    zustandNachFreigabe(q, f, freigabenGescheitert);
  const personenZ = z(personenQ, personenFrei);
  const abschnitteZ = z(abschnitteQ, abschnitteFrei);
  const einheitenZ = z(einheitenQ, einheitenFrei);
  const personalZ = z(personalQ, personalFrei);
  const fahrzeugeZ = z(fahrzeugeQ, fahrzeugeFrei);
  const materialZ = z(materialQ, materialFrei);
  const rueckmeldungenZ = z(rueckmeldungenQ, rueckmeldungenFrei);

  // Ausfall wie im Meldebild (LLH-1743, Review): ohne Einheiten keine Aussage; eine gesperrte
  // Mittel-Liste zählt dort als leer (`?? []`), also auch hier, nie mit einem Altstand aus dem
  // Cache. Lädt oder scheitert eine Liste, hält die Quelle den Ausfall zurück, sonst wiche die Zahl
  // vom Meldebild ab.
  const mittelZ = [abschnitteZ, personalZ, fahrzeugeZ, materialZ];
  const ausfallZ: AbrufZustand =
    einheitenZ === 'gesperrt'
      ? 'gesperrt'
      : schlechtesterZustand(einheitenZ, ...mittelZ.filter((m) => m !== 'gesperrt'));
  const leerWennGesperrt = <T>(zustand: AbrufZustand, daten: T[] | undefined): T[] | undefined =>
    zustand === 'gesperrt' ? [] : daten;
  const ausfall = useMemo(() => {
    if (ausfallZ !== 'daten') return null;
    const einheiten = einheitenQ.data;
    const abschnitte = leerWennGesperrt(abschnitteZ, abschnitteQ.data);
    const personal = leerWennGesperrt(personalZ, personalQ.data);
    const fahrzeuge = leerWennGesperrt(fahrzeugeZ, fahrzeugeQ.data);
    const material = leerWennGesperrt(materialZ, materialQ.data);
    if (!einheiten || !abschnitte || !personal || !fahrzeuge || !material) return null;
    // Folge der Einheitenliste wie der Server für den Lagemonitor (LLH-1929).
    return einheitenMitAusfall({ abschnitte, einheiten, personal, fahrzeuge, material });
  }, [
    ausfallZ,
    abschnitteZ,
    personalZ,
    fahrzeugeZ,
    materialZ,
    einheitenQ.data,
    abschnitteQ.data,
    personalQ.data,
    fahrzeugeQ.data,
    materialQ.data,
  ]);

  // Ein vorgehaltener Stand, dessen Abruf nicht durchkam, trägt seine Einträge weiter, die Quelle
  // fehlt aber zusätzlich: Ruhe aus altem Stand wäre eine Behauptung, die niemand geprüft hat.
  const zaehlerAlt = isStandVeraltet(zaehlerQ);
  const personenAlt = isStandVeraltet(personenQ);
  const abschnitteAlt = isStandVeraltet(abschnitteQ);
  const einheitenAlt = isStandVeraltet(einheitenQ);
  // Eine gesperrte Mittel-Liste zählt als leer, also auch nicht als veraltet.
  const ausfallAlt =
    einheitenAlt ||
    (abschnitteZ !== 'gesperrt' && abschnitteAlt) ||
    (personalZ !== 'gesperrt' && isStandVeraltet(personalQ)) ||
    (fahrzeugeZ !== 'gesperrt' && isStandVeraltet(fahrzeugeQ)) ||
    (materialZ !== 'gesperrt' && isStandVeraltet(materialQ));

  const quellen: AlarmQuellen = {
    meldungen: ausZaehler(meldungsStand(zaehlerQ), zaehlerAlt),
    auftraege: ausZaehler(auftragsStand(zaehlerQ), zaehlerAlt),
    erinnerungen: ausZaehler(erinnerungsStand(zaehlerQ), zaehlerAlt),
    nachforderungen: ausZaehler(nachforderungsStand(zaehlerQ), zaehlerAlt),
    vermisst: ausListe(
      personenZ,
      personenQ.data,
      personenAlt,
      (p) => verdichtePersonen(p).vermisst,
    ),
    kritisch: ausListe(abschnitteZ, abschnitteQ.data, abschnitteAlt, (abschnitte) =>
      [...abschnitte]
        .sort((a, b) => a.sortier - b.sortier || a.id - b.id)
        .filter(isKritisch)
        .map((a) => ({ id: a.id, name: a.name })),
    ),
    // Wie der Server (`meldung::rueckmeldung`) je Einheit, nur Einheiten des Einsatzes.
    rueckmeldung: ausListe(
      schlechtesterZustand(rueckmeldungenZ, einheitenZ),
      rueckmeldungenQ.data && einheitenQ.data
        ? { daten: rueckmeldungenQ.data, einheiten: einheitenQ.data }
        : undefined,
      einheitenAlt || isStandVeraltet(rueckmeldungenQ),
      ({ daten, einheiten }) => {
        const name = new Map(einheiten.map((e) => [e.id, e.name]));
        const ueberfaellig = daten.einheiten.flatMap((r) => {
          const n = name.get(r.bezug_id);
          if (n == null || rueckmeldungZustand(r, jetzt) !== 'ueberfaellig') return [];
          return [
            { id: r.bezug_id, name: n, seitMin: rueckmeldungUeberfaelligSeit(r, jetzt) ?? 0 },
          ];
        });
        // Ohne jede Rückmeldung ab dem Eintreffen (LLH-2277), wie der Server.
        const seitEintreffen = (daten.seit_eintreffen ?? []).flatMap((s) => {
          const n = name.get(s.einheit_id);
          if (n == null || rueckmeldungZustand(null, jetzt, s) !== 'ueberfaellig') return [];
          return [
            {
              id: s.einheit_id,
              name: n,
              seitMin: rueckmeldungUeberfaelligSeit(null, jetzt, s) ?? 0,
            },
          ];
        });
        return [...ueberfaellig, ...seitEintreffen];
      },
    ),
    ausfall:
      ausfallZ === 'daten'
        ? ausfall
          ? { zustand: 'daten', wert: ausfall, veraltet: ausfallAlt }
          : { zustand: 'laden' }
        : { zustand: ausfallZ },
    dienst: ausListe(
      schlechtesterZustand(z(periodenQ, einheitenFrei), z(grenzwerteQ, einheitenFrei), einheitenZ),
      periodenQ.data && grenzwerteQ.data && einheitenQ.data
        ? { perioden: periodenQ.data, grenzwerte: grenzwerteQ.data, einheiten: einheitenQ.data }
        : undefined,
      einheitenAlt || isStandVeraltet(periodenQ) || isStandVeraltet(grenzwerteQ),
      ({ perioden, grenzwerte, einheiten }) =>
        buildDienstQuelle(
          einheiten,
          buildEinstufungen(einheiten, perioden, grenzwerte, jetzt.valueOf()),
        ),
    ),
  };
  return { ...buildAlarmZeile(quellen, jetzt, { liveUnterbrochen, trenner }), freigaben };
}
