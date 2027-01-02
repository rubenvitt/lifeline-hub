import { useQuery } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useMemo } from 'react';
import { findOhneSchicht } from '../../abloesung/ohneSchicht';
import {
  geladeneDaten,
  isStandVeraltet,
  schlechtesterZustand,
  zustandNachFreigabe,
} from '../../api/abrufZustand';
import { ladeEinsatz } from '../../api/einsaetze';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { listePersonen } from '../../api/einsatzPerson';
import { listeEinsatzPersonal } from '../../api/einsatzPersonal';
import { listeEtb } from '../../api/etb';
import { ladeGefahrengebiete } from '../../api/gefahren';
import { listeEinheitenPerioden } from '../../api/kraefteZeitachse';
import { holeRueckmeldungen, listeOffeneMeldungen } from '../../api/meldungen';
import { ladeModulZaehler } from '../../api/modulZaehler';
import { listeNachforderungen } from '../../api/nachforderungen';
import { einsatzKeys } from '../../api/queryKeys';
import { loadUebernahmen } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { fehlendesRechtGrund } from '../../components/nurAnsicht';
import { freigabeVon, modulName } from '../../einsatz/modulRegistry';
import {
  darfEinsatzVerwalten,
  darfImEinsatzErfassen,
  darfImEinsatzSchreiben,
} from '../../einsatz/schreibrecht';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import { zeitpunkt } from '../../fuehrung/naechsteMarken';
import { useNaechsteMarken } from '../../fuehrung/useNaechsteMarken';
import { useAlarmZeile } from '../../lage/useAlarmZeile';
import {
  auftragsStand,
  erinnerungsStand,
  meldungsStand,
  nachforderungsStand,
} from '../../pages/lage-dashboard/fuehrungsZahlen';
import { meineStelle, type VorgangsSicht } from '../../pages/fuehrung/offeneVorgaenge';
import {
  startliste,
  startlisteOffen,
  startQuelle,
  type StartPunkt,
} from '../../pages/fuehrung/startliste';
import {
  abschnittZeilen,
  entscheidungenAuswahl,
  warnstufeKennzahlVon,
} from '../../pages/fuehrung/ueberblickDaten';
import { buildRuhe, buildSachen } from './sachen';

const ENTSCHEIDUNGEN = { typ: 'entscheidung' as const, limit: 50 };
const ERSTE_LAGE = { typ: 'lage' as const, limit: 1 };
/** So viele Marken werden geholt; die Seite klappt auf, was sie nicht gleich zeigt. */
const MARKEN_MAX = 50;

type Abfrage = Parameters<typeof isStandVeraltet>[0] & {
  dataUpdatedAt: number;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
};

/** Alles, was der Überblick zeigt, aus den Fächern der Modulseiten. Gesperrtes wird nicht gefragt. */
export function useSachen(
  einsatzId: number,
  {
    sicht,
    jetzt,
    isStartlisteAus,
  }: { sicht: VorgangsSicht; jetzt: Dayjs; isStartlisteAus: boolean },
) {
  const { benutzer } = useAuth();
  const { freigaben, gescheitert, wiederholen: loadFreigaben } = useModulFreigabenStand(einsatzId);
  const alarm = useAlarmZeile(einsatzId, jetzt);
  const frei = (modul: string) => freigabeVon(modul, freigaben);

  const einsatzQ = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const einsatz = einsatzQ.data;
  const marken = useNaechsteMarken({
    einsatzId,
    freigaben,
    naechsteLagebesprechung: einsatz?.naechste_lagebesprechung_at,
    jetzt: jetzt.valueOf(),
    max: MARKEN_MAX,
  });
  const zaehlerQ = useQuery({
    queryKey: einsatzKeys.modulZaehler(einsatzId),
    queryFn: () => ladeModulZaehler(einsatzId),
  });
  const uebernahmenQ = useQuery({
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  const meldungenQ = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
    queryFn: () => listeOffeneMeldungen(einsatzId),
    enabled: frei('meldungen') === true,
  });
  const rueckmeldungenQ = useQuery({
    queryKey: einsatzKeys.meldungenRueckmeldungen(einsatzId),
    queryFn: () => holeRueckmeldungen(einsatzId),
    enabled: frei('meldungen') === true,
  });
  const nachforderungenQ = useQuery({
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: frei('nachforderungen') === true,
  });
  const personenQ = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
    enabled: frei('personen') === true,
  });
  const abschnitteQ = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: frei('einsatzabschnitte') === true,
  });
  const einheitenQ = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: frei('einheiten') === true,
  });
  const personalQ = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: frei('personal') === true,
  });
  const fahrzeugeQ = useQuery({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    queryFn: () => listeEinsatzFahrzeuge(einsatzId),
    enabled: frei('fahrzeuge') === true,
  });
  const materialQ = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: frei('material') === true,
  });
  const gefahrenQ = useQuery({
    queryKey: einsatzKeys.gefahrengebiete(einsatzId),
    queryFn: () => ladeGefahrengebiete(einsatzId),
    enabled: frei('gefahrenzonen') === true,
  });
  const isAbloesungFrei = marken.frei.abloesungen;
  const isSchichtFrei = isAbloesungFrei && frei('einheiten') === true;
  const periodenQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: isSchichtFrei,
  });
  const entscheidungenQ = useQuery({
    queryKey: einsatzKeys.etbListe(einsatzId, ENTSCHEIDUNGEN),
    queryFn: () => listeEtb(einsatzId, ENTSCHEIDUNGEN),
    enabled: frei('etb') === true,
  });
  const isStartlisteMoeglich = darfImEinsatzSchreiben(einsatz, null) && !isStartlisteAus;
  const ersteLageQ = useQuery({
    queryKey: einsatzKeys.etbListe(einsatzId, ERSTE_LAGE),
    queryFn: () => listeEtb(einsatzId, ERSTE_LAGE),
    enabled: isStartlisteMoeglich && frei('etb') === true,
  });

  const zustandVon = (q: Abfrage, modul: string) =>
    zustandNachFreigabe(q, frei(modul), gescheitert);
  /** Ein gesperrtes Modul ist `null`, auch wenn sein Fach noch einen alten Stand hält. */
  const readListe = <T>(q: Abfrage & { data: T | undefined }, modul: string) =>
    frei(modul) === false ? null : frei(modul) ? geladeneDaten(q) : undefined;

  const {
    auftraege: auftraegeQ,
    erinnerungen: erinnerungenQ,
    abloesungen: abloesungenQ,
  } = marken.quellen;
  const auftraege = readListe(auftraegeQ, 'auftraege');
  const abschnitte = readListe(abschnitteQ, 'einsatzabschnitte');
  const einheiten = readListe(einheitenQ, 'einheiten');
  const abloesungen = freigaben && !isAbloesungFrei ? null : geladeneDaten(abloesungenQ);
  const perioden = isSchichtFrei ? geladeneDaten(periodenQ) : undefined;
  const ohneSchicht = useMemo(
    () =>
      einheiten && perioden && abloesungen
        ? findOhneSchicht(einheiten, perioden, abloesungen).length
        : null,
    [einheiten, perioden, abloesungen],
  );

  const m = meldungsStand(zaehlerQ);
  const a = auftragsStand(zaehlerQ);
  const e = erinnerungsStand(zaehlerQ);
  const n = nachforderungsStand(zaehlerQ);
  const stelle = useMemo(() => meineStelle(einsatz, benutzer?.id), [einsatz, benutzer?.id]);
  const sachen = buildSachen({
    alarme: alarm.eintraege,
    zaehler: {
      ...(m.zustand === 'daten' && {
        sofort: m.zahl.sofort_offen,
        bestaetigung: m.zahl.bestaetigung_ueberfaellig,
        dringend: m.zahl.dringend_offen,
      }),
      ...(a.zustand === 'daten' && { auftrag: a.zahl.ueberfaellig }),
      ...(e.zustand === 'daten' && { erinnerung: e.zahl.faellig }),
      ...(n.zustand === 'daten' && { nachforderung: n.zahl.ueberfaellig }),
    },
    listen: {
      meldungen: readListe(meldungenQ, 'meldungen'),
      auftraege,
      nachforderungen: readListe(nachforderungenQ, 'nachforderungen'),
      erinnerungen: readListe(erinnerungenQ, 'erinnerungen'),
      abloesungen,
      personen: readListe(personenQ, 'personen'),
      abschnitte,
      ohneSchicht,
    },
    uebernahmen: isStandVeraltet(uebernahmenQ) ? undefined : geladeneDaten(uebernahmenQ),
    sicht,
    stelle,
    jetzt,
  });

  const ruhe = buildRuhe(alarm, [
    ...(
      [
        ['meldungen', 'Meldungen', meldungenQ],
        ['auftraege', 'Aufträge', auftraegeQ],
        ['nachforderungen', 'Nachforderungen', nachforderungenQ],
        ['erinnerungen', 'Erinnerungen', erinnerungenQ],
        ['abloesung', 'Ablösung', abloesungenQ],
      ] as const
    ).map(([modul, name, q]) => ({
      name,
      zustand:
        modul === 'abloesung' && freigaben && !isAbloesungFrei
          ? ('gesperrt' as const)
          : zustandVon(q, modul),
      veraltet: isStandVeraltet(q),
    })),
    {
      name: 'Übernahmen',
      zustand: zustandNachFreigabe(uebernahmenQ, true),
      veraltet: isStandVeraltet(uebernahmenQ),
    },
  ]);

  const personal = readListe(personalQ, 'personal');
  const fahrzeuge = readListe(fahrzeugeQ, 'fahrzeuge');
  const material = readListe(materialQ, 'material');
  const rueckmeldungen = readListe(rueckmeldungenQ, 'meldungen') ?? undefined;
  const abschnittsZeilen = useMemo(
    () =>
      abschnittZeilen({
        abschnitte: abschnitte ?? [],
        einheiten: einheiten ?? [],
        personal: personal ?? [],
        fahrzeuge: fahrzeuge ?? [],
        material: material ?? [],
        auftraege: auftraege ?? [],
        rueckmeldungen,
      }),
    [abschnitte, einheiten, personal, fahrzeuge, material, auftraege, rueckmeldungen],
  );
  const abschnitteZustand = schlechtesterZustand(
    zustandVon(abschnitteQ, 'einsatzabschnitte'),
    zustandVon(einheitenQ, 'einheiten'),
    zustandVon(personalQ, 'personal'),
    // Gesperrt fehlen sie nur im Ausfall; die Stärke stimmt trotzdem.
    ...[zustandVon(fahrzeugeQ, 'fahrzeuge'), zustandVon(materialQ, 'material')].filter(
      (z) => z !== 'gesperrt',
    ),
  );

  const startPunkte = ((): StartPunkt[] => {
    if (!isStartlisteMoeglich || (!freigaben && !gescheitert)) return [];
    const quelle = <T>(q: { data: T | undefined; isError: boolean }, modul: string) =>
      startQuelle(q, frei(modul) !== false);
    const grund = (
      darf: boolean,
      punkte: readonly StartPunkt['schluessel'][],
      text: string,
    ): Partial<Record<StartPunkt['schluessel'], string>> =>
      darf ? {} : Object.fromEntries(punkte.map((p) => [p, text]));
    const punkte = startliste({
      einsatzId,
      einsatz: einsatz ? { zustand: 'daten', daten: einsatz } : { zustand: 'laden' },
      abschnitte: quelle(abschnitteQ, 'einsatzabschnitte'),
      einheiten: quelle(einheitenQ, 'einheiten'),
      personal: quelle(personalQ, 'personal'),
      lage: quelle(ersteLageQ, 'etb'),
      freigaben,
      ohneRecht: {
        ...grund(
          darfEinsatzVerwalten(einsatz, benutzer),
          ['einsatzort', 'einsatzleiter'],
          fehlendesRechtGrund('einsatzdaten'),
        ),
        ...grund(
          darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte'),
          ['einsatzabschnitte'],
          fehlendesRechtGrund('einsatzabschnitte'),
        ),
        ...grund(
          darfImEinsatzSchreiben(einsatz, 'einheiten'),
          ['kraefte'],
          fehlendesRechtGrund('einheiten'),
        ),
        ...grund(
          darfImEinsatzErfassen(einsatz, 'etb'),
          ['lage'],
          fehlendesRechtGrund('etb', 'record'),
        ),
      },
    });
    return startlisteOffen(punkte) ? punkte : [];
  })();
  const isStartlisteLadend =
    isStartlisteMoeglich &&
    [abschnitteQ, einheitenQ, personalQ, ersteLageQ].some((q) => q.isLoading);

  const da = new Set([...sachen.offen, ...sachen.inArbeit].map((s) => s.key));
  /**
   * Was vorbei ist, steht schon unter „Offen“; nur die Lagebesprechung hat dort keine Zeile, und die
   * Frist eines Auftrags gilt erst, wenn der Server sie überfällig nennt: Bis dahin bleibt sie hier. Die
   * Frist einer Meldung steht an ihrer Zeile.
   */
  const termine = marken.auswahl.marken.filter((t) => {
    if (t.art === 'bestaetigung') return !da.has(`meldung-${t.id}`);
    if (t.art === 'auftrag' && !da.has(`auftrag-${t.id}`)) return true;
    return t.art === 'lagebesprechung' || zeitpunkt(t.zeit)!.valueOf() > jetzt.valueOf();
  });
  /** Ohne sie hieße „kein Termin“ mehr, als jemand weiß. */
  const termineFehlend = (
    [
      ['Aufträge', marken.quellen.auftraege, marken.frei.auftraege],
      ['Erinnerungen', marken.quellen.erinnerungen, marken.frei.erinnerungen],
      ['Ablösung', marken.quellen.abloesungen, isAbloesungFrei],
      ['Programm', marken.quellen.programm, true],
      ['Pegel', marken.quellen.pegel, true],
      ['Wetter', marken.quellen.wetter, marken.frei.wetter],
    ] as const
  ).flatMap(([name, q, isFrei]) =>
    isFrei && geladeneDaten<unknown>(q) === undefined ? [name] : [],
  );

  const freie: [Abfrage, boolean][] = [
    [einsatzQ, true],
    [zaehlerQ, true],
    [uebernahmenQ, true],
    [meldungenQ, frei('meldungen') === true],
    [rueckmeldungenQ, frei('meldungen') === true],
    [auftraegeQ, marken.frei.auftraege],
    [erinnerungenQ, marken.frei.erinnerungen],
    [abloesungenQ, isAbloesungFrei],
    [nachforderungenQ, frei('nachforderungen') === true],
    [personenQ, frei('personen') === true],
    [abschnitteQ, frei('einsatzabschnitte') === true],
    [einheitenQ, frei('einheiten') === true],
    [personalQ, frei('personal') === true],
    [fahrzeugeQ, frei('fahrzeuge') === true],
    [materialQ, frei('material') === true],
    [gefahrenQ, frei('gefahrenzonen') === true],
    [periodenQ, isSchichtFrei],
    [entscheidungenQ, frei('etb') === true],
    [ersteLageQ, isStartlisteMoeglich && frei('etb') === true],
    [marken.quellen.programm, true],
  ];
  const abfragen = freie.filter(([, f]) => f).map(([q]) => q);
  const staende = abfragen.map((q) => q.dataUpdatedAt).filter((at) => at > 0);

  const quellModule = [
    'meldungen',
    'auftraege',
    'nachforderungen',
    'erinnerungen',
    'abloesung',
    'personen',
    'einsatzabschnitte',
    'einheiten',
    'personal',
    'fahrzeuge',
    'material',
    'gefahrenzonen',
    'etb',
    'wetter-pegel',
  ];
  return {
    einsatz,
    freigaben,
    ...sachen,
    ruhe,
    termine,
    termineFehlend,
    terminQuellen: marken.quellen,
    uebernahmen: geladeneDaten(uebernahmenQ),
    abschnitte: { zustand: abschnitteZustand, zeilen: abschnittsZeilen },
    entscheidungen: {
      zustand: zustandVon(entscheidungenQ, 'etb'),
      ...entscheidungenAuswahl(readListe(entscheidungenQ, 'etb') ?? [], jetzt),
    },
    warnung: {
      zustand: zustandVon(gefahrenQ, 'gefahrenzonen'),
      ...warnstufeKennzahlVon(readListe(gefahrenQ, 'gefahrenzonen') ?? []),
    },
    startPunkte,
    isLadend: einsatzQ.isLoading || isStartlisteLadend,
    /** Was die Person im Einsatz sähe, wenn es für sie freigegeben wäre. */
    gesperrt: quellModule
      .filter((key) => freigaben?.[key]?.sichtbar && frei(key) === false)
      .map((key) => modulName(key)),
    isAlt: abfragen.some(isStandVeraltet),
    /** Der älteste Stand; `null`, solange nichts geladen ist. */
    standAt: staende.length > 0 ? Math.min(...staende) : null,
    isErneutLadend: abfragen.some((q) => q.isFetching),
    erneut: () => {
      if (gescheitert) loadFreigaben();
      return Promise.all(abfragen.map((q) => q.refetch()));
    },
  };
}

export type SachenDaten = ReturnType<typeof useSachen>;
