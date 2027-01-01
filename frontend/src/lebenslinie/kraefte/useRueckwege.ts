import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, isVeraltet } from '../../api/client';
import type {
  Auftrag,
  BefehlKopf,
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Meldung,
  Person,
} from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import {
  isAbgelehnt,
  OhneAntwort,
  toOhneAntwort,
  useAblehnungen,
  useHoldQuittung,
  useIsBelegt,
  useIsUeberholt,
  useQuittung,
  useWithdrawQuittung,
  type SachenMarke,
} from '../bausteine';

/** So lange steht der Rückweg am Eintrag; so lange nimmt ihn auch der Server an. */
export const RUECKWEG_MS = 10 * 60_000;

/** Der Eintrag einer Einheit: wo sie steht, und ob sie noch da ist. */
export const einheitWeg = (einheitId: number) => `einheit-${einheitId}`;
/** Der eigene Stand einer Einheit ohne Fahrzeuge. */
export const handWeg = (einheitId: number) => `stand-${einheitId}`;
/** Der Stand aller Fahrzeuge einer Einheit, in einem Schritt gesetzt (LLH-2693). */
export const alleFahrzeugeWeg = (einheitId: number) => `fahrzeuge-${einheitId}`;
/** Der Stand eines Fahrzeugs. */
export const fahrzeugWeg = (efId: number) => `fahrzeug-${efId}`;
/** Wer und was zur Einheit gehört und auf welchem Fahrzeug jemand sitzt. */
export const besatzungWeg = (einheitId: number) => `besatzung-${einheitId}`;
/** Was an Material bei einer Einheit und auf ihren Fahrzeugen liegt. */
export const materialWeg = (einheitId: number) => `material-${einheitId}`;
/** Die Zeitachse einer Einheit. */
export const zeitWeg = (einheitId: number) => `zeitachse-${einheitId}`;
/** Die Sprechgruppen einer Einheit. */
export const funkWeg = (einheitId: number) => `funk-${einheitId}`;
/** Ein Posten Material: sein Status, sein Ort, seine Menge. */
export const postenWeg = (emId: number) => `posten-${emId}`;
/** Der Platz einer Person. */
export const personWeg = (epId: number) => `person-${epId}`;
/** Zu welcher Einheit ein Fahrzeug gehört, für Ablehnungen; sein Stand ist eine andere Sache. */
export const fahrzeugPlatz = (efId: number) => `platz-fahrzeug-${efId}`;
/** Eine Meldung: ihr Status und wer sie bearbeitet. */
export const meldungWeg = (meldungId: number) => `meldung-${meldungId}`;
/** Ein Auftrag: seine Quittungen, sein Vollzug und seine Abnahme. */
export const auftragWeg = (auftragId: number) => `auftrag-${auftragId}`;
/** Ein Befehl: die Quittungen in seinem Verteiler. */
export const befehlWeg = (befehlId: number) => `befehl-${befehlId}`;
/** Eine betroffene Person: ihre Sichtung und ihr Status. {@link personWeg} meint die eigenen Kräfte. */
export const betroffenWeg = (personId: number) => `betroffen-${personId}`;
/** Ein ungeprüfter Eingang von einem Fremdsystem. */
export const eingangWeg = (vorschlagId: number) => `eingang-${vorschlagId}`;

export interface Rueckweg {
  /** Was geschah: „83-1: S2 → S3“. */
  text: string;
  /** Lehnt mit dem Grund ab. Quittung und Eintrag rufen dasselbe: Es läuft nur einmal. */
  zuruecknehmen: () => Promise<void>;
  /** Ruft `tu`, wenn es nach einem Fehler doch gelingt, gleich von wo. */
  onGelungen: (tu: () => void) => void;
  /** Woran das Zurücknehmen etwas ändert: Läuft an einer davon ein Schritt, wartet es. */
  sachen: readonly string[];
  /** Was mit seinem Gelingen überholt ist (`useFormular`). */
  betrifft: readonly string[];
}

/** Was nach einem Zurücknehmen offenblieb: was der Server ausließ oder niemand weiß. */
export interface Vorbehalt {
  text: string;
  /** Wo im Einsatztagebuch steht, was geschah; fehlt, wo es die Person nicht lesen darf. */
  etb?: string;
}

/** Ein Stand, gegen den ein Rückweg geprüft wird; `undefined`, was es darin nicht gibt. */
export interface GezeigterStand {
  /** Von wann der älteste Teil davon ist, gerechnet nach dem, was der Server sagte (`useServerStand`). */
  geladenAt: number;
  einheit: (id: number) => Einheit | undefined;
  /** Wer die Einheit jetzt führt, auch solange die Tafel einen älteren Stand zeigt. */
  fuehrer: (einheitId: number) => number | null;
  /** `null`, solange die Fahrzeuge nicht geladen sind. */
  fahrzeug: ((id: number) => EinsatzFahrzeug | undefined) | null;
  /** `null`, solange das Personal nicht geladen ist. */
  personal: readonly EinsatzPersonal[] | null;
  /** `null`, solange das Material nicht geladen oder nicht zu lesen ist. */
  material: ((id: number) => EinsatzMaterial | undefined) | null;
}

/** Derselbe Stand für die Meldungen: die offenen; `undefined` heißt erledigt. */
export interface MeldungenStand {
  geladenAt: number;
  offene: (id: number) => Meldung | undefined;
}

/** Derselbe Stand für die Aufträge: die laufenden und der offene; `undefined`, was in keinem steht. */
export interface AuftraegeStand {
  geladenAt: number;
  auftrag: (id: number) => Auftrag | undefined;
}

/** Derselbe Stand für die Befehle, alle Fassungen. */
export interface BefehleStand {
  geladenAt: number;
  befehl: (id: number) => BefehlKopf | undefined;
}

/** Derselbe Stand für die Betroffenen: alle der Liste. */
export interface BetroffeneStand {
  geladenAt: number;
  person: (id: number) => Person | undefined;
}

/** Jede Seite prüft nur die Rückwege ihres Bereichs: Von den anderen weiß sie nichts. */
interface Staende {
  kraefte: GezeigterStand;
  meldungen: MeldungenStand;
  auftraege: AuftraegeStand;
  befehle: BefehleStand;
  betroffene: BetroffeneStand;
}

interface NeuerRueckwegIn<B extends keyof Staende> {
  text: string;
  /** Was daneben geschah und nicht zum Rückweg gehört: Es steht nur in der Quittung. */
  dazu?: string;
  /**
   * Steht noch alles, was der Schritt gesetzt hat und das Zurücknehmen mitbewegte? Sonst gibt es nichts
   * mehr zurückzunehmen.
   */
  gilt: (stand: Staende[B]) => boolean;
  /**
   * Steht wieder da, was vor dem Schritt war? Danach fragt es, wenn nur die Antwort verloren ging. Fehlt
   * bei Mengen: Dieselbe Zahl kann auch jemand anders hergestellt haben.
   */
  davor?: (stand: Staende[B]) => boolean;
  /** Was dann trotzdem offenbleibt, wenn der Server beim Zurücknehmen etwas auslassen kann. */
  ohneAntwort?: Vorbehalt;
  /**
   * Stellt den Stand davor in einem Aufruf her; ginge das nicht, gäbe es keinen Rückweg. Liefert,
   * was der Server dabei ausließ.
   */
  zuruecknehmen: () => Promise<Vorbehalt | void>;
  /** Woran es außer am Eintrag etwas ändert, auch an der anderen Einheit. */
  sachen?: readonly string[];
  betrifft?: readonly string[];
}

type NeuerRueckweg =
  | ({ bereich?: 'kraefte' } & NeuerRueckwegIn<'kraefte'>)
  | ({ bereich: 'meldungen' } & NeuerRueckwegIn<'meldungen'>)
  | ({ bereich: 'auftraege' } & NeuerRueckwegIn<'auftraege'>)
  | ({ bereich: 'befehle' } & NeuerRueckwegIn<'befehle'>)
  | ({ bereich: 'betroffene' } & NeuerRueckwegIn<'betroffene'>);

interface Eintrag extends Rueckweg {
  person: number | undefined;
  /** Stand der Schritt schon einmal da? Gleich nach der Antwort kann noch der Stand davor kommen. */
  isGesehen: boolean;
  /** Wann der Schritt fertig war. Was danach neu geladen ist, zeigt ihn, oder es gab ihn so nicht. */
  seit: number;
  bereich: keyof Staende;
  // Als Methoden: Welcher Stand dazugehört, sagt `bereich`.
  gilt(stand: Staende[keyof Staende]): boolean;
  davor?(stand: Staende[keyof Staende]): boolean;
  ohneAntwort: NeuerRueckweg['ohneAntwort'];
  /** Seit wann offen ist, ob ein Zurücknehmen ankam. Der erste Stand, der danach kommt, entscheidet. */
  ungewissSeit: number | null;
  /** Die zehn Minuten sind um. Er wartet nur noch auf den Stand, der entscheidet, ob es ankam. */
  isAbgelaufen: boolean;
  remove: () => void;
  /** Es ist zurückgenommen. */
  finish: (vorbehalt?: Vorbehalt | void) => void;
}

/** Ein Zurücknehmen, auf das keine Antwort kam. */
interface Ungewiss {
  /** Der Schritt: „83-1: S2 → S3“. */
  text: string;
  marke: SachenMarke;
  person: number | undefined;
}

export interface Rueckwege {
  get: (key: string) => Rueckweg | undefined;
  /** Quittiert, was gerade geschah, und hält den Rückweg am Eintrag `key`; der letzte zählt. */
  add: (key: string, weg: NeuerRueckweg) => void;
  /** Quittiert einen Schritt ohne Rückweg. Der Rückweg davor geht: Er gehört nicht zum letzten Schritt. */
  end: (key: string, text: string) => void;
  /** Der wievielte Schritt an `key` der letzte ist. Mit dem nächsten ist überholt, was am alten stand. */
  schritt: (key: string) => number;
  /** Was nach dem Zurücknehmen an `key` offenblieb, bis es jemand schließt. */
  vorbehalt: (key: string) => Vorbehalt | undefined;
  closeVorbehalt: (key: string) => void;
  /**
   * An welchem Schritt an `key` ungewiss ist, ob er zurückgenommen ist, gleich von wo jemand drückte.
   * Bleibt auch ohne Rückweg stehen, bis ihn der nächste Schritt, der Server oder jemand beendet.
   */
  ungewiss: (key: string) => string | undefined;
  closeUngewiss: (key: string) => void;
  /**
   * Führt einen eigenen Schritt an einem oder mehreren Einträgen aus. Bis er zu Ende ist, sagt die
   * vorauseilende Anzeige nichts über den Rückweg davor: Er kann noch scheitern. So lange ist der
   * gesperrt, auch in der Quittung.
   */
  track: <T>(keys: string | readonly string[], send: () => Promise<T>) => Promise<T>;
  /**
   * Läuft am Eintrag `key` ein eigener Schritt oder sein Zurücknehmen? Dann wartet der nächste: Was
   * gelingt, nimmt die Ablehnung davor mit und träfe sonst auch eine, die erst danach kam.
   */
  isBelegt: (key: string) => boolean;
  /** Wie oft an `key` ein Zurücknehmen gelang. Danach ist überholt, was davor scheiterte. */
  zurueckgenommen: (key: string) => number;
  /**
   * Nach jeder Änderung, zuerst mit dem Stand von jetzt, dann mit dem, der dasteht: Steht das Ergebnis
   * in keinem mehr, geht der Rückweg samt seiner Quittung, ohne neue Meldung.
   */
  check: (...staende: GezeigterStand[]) => void;
  /** Dasselbe für die Rückwege an Meldungen. */
  checkMeldungen: (stand: MeldungenStand) => void;
  /** Dasselbe für die Rückwege an Aufträgen. */
  checkAuftraege: (stand: AuftraegeStand) => void;
  /** Dasselbe für die Rückwege an Befehlen. */
  checkBefehle: (stand: BefehleStand) => void;
  /** Dasselbe für die Rückwege an Betroffenen. */
  checkBetroffene: (stand: BetroffeneStand) => void;
}

const without = <T>(alle: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> => {
  if (!alle.has(key)) return alle;
  const ohne = new Map(alle);
  ohne.delete(key);
  return ohne;
};

/**
 * Was sich noch zurücknehmen lässt, je Eintrag und nur für die Person, die es getan hat. Der Rahmen
 * ruft es einmal (`SchritteProvider`), eine Seite nie: So gilt es auch nach ihrem Wechsel, bis zum
 * Neuladen, denn den Beleg nennt der Server nur einmal. `reload` holt den Stand neu, wenn offenblieb,
 * ob ein Zurücknehmen ankam.
 */
export function useRueckwege(reload?: (isUngewiss: true) => unknown): Rueckwege {
  const melde = useQuittung();
  const withdraw = useWithdrawQuittung();
  const hold = useHoldQuittung();
  const { meldeGelungen, merke } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  // Als neue Funktion nach jedem Schritt: Nach dem letzten prüft die Seite neu.
  const isBelegt = useIsBelegt();
  const person = useAuth().benutzer?.id;
  const [wege, setWege] = useState<ReadonlyMap<string, Eintrag>>(new Map());
  const [erfolge, setErfolge] = useState<ReadonlyMap<string, number>>(new Map());
  const [schritte, setSchritte] = useState<ReadonlyMap<string, number>>(new Map());
  const [vorbehalte, setVorbehalte] = useState<
    ReadonlyMap<string, Vorbehalt & { person: number | undefined }>
  >(new Map());
  const [ungewisse, setUngewisse] = useState<ReadonlyMap<string, Ungewiss>>(new Map());
  const uhren = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const laufende = uhren.current;
    return () => laufende.forEach(clearTimeout);
  }, []);

  const closeUngewiss = useCallback(
    (key: string) => setUngewisse((alle) => without(alle, key)),
    [],
  );
  const countSchritt = useCallback(
    (key: string) => {
      setSchritte((alle) => new Map(alle).set(key, (alle.get(key) ?? 0) + 1));
      closeUngewiss(key);
    },
    [closeUngewiss],
  );
  const end = useCallback(
    (key: string, text: string) => {
      setWege((alle) => without(alle, key));
      countSchritt(key);
      melde({ text });
    },
    [countSchritt, melde],
  );
  const closeVorbehalt = useCallback(
    (key: string) => setVorbehalte((alle) => without(alle, key)),
    [],
  );

  const add = useCallback(
    (
      key: string,
      {
        bereich = 'kraefte',
        text,
        dazu,
        gilt,
        davor,
        ohneAntwort,
        zuruecknehmen,
        sachen = [],
        betrifft = [],
      }: NeuerRueckweg,
    ) => {
      const gehalten = [...new Set([key, ...sachen])];
      const remove = () =>
        setWege((alle) => (alle.get(key) === eintrag ? without(alle, key) : alle));
      let lauf: Promise<void> | null = null;
      const danach = new Set<() => void>();
      const finish: Eintrag['finish'] = (vorbehalt) => {
        remove();
        closeUngewiss(key);
        setErfolge((alle) => new Map(alle).set(key, (alle.get(key) ?? 0) + 1));
        meldeGelungen(betrifft);
        danach.forEach((tu) => tu());
        // Ersetzt die Quittung mit dem Rückweg, wenn sie noch steht.
        melde({ text: vorbehalt?.text ?? `Zurückgenommen: ${text}` });
        if (vorbehalt) setVorbehalte((alle) => new Map(alle).set(key, { ...vorbehalt, person }));
      };
      const run = async () => {
        const release = hold(...gehalten);
        try {
          finish(await zuruecknehmen());
        } catch (fehler) {
          lauf = null;
          const e = toOhneAntwort(fehler);
          if (e instanceof OhneAntwort) {
            eintrag.ungewissSeit = Date.now();
            setUngewisse((alle) =>
              new Map(alle).set(key, { text, marke: merke(betrifft), person }),
            );
            void reload?.(true);
          }
          // Eine Menge bucht mit derselben Kennung: Die Ablehnung gilt auch dem Versuch davor. Sonst
          // kann sie gerade daher kommen, dass er gelang; das entscheidet der neue Stand (`davor`).
          else if (!davor && isAbgelehnt(e)) closeUngewiss(key);
          throw isVeraltet(e) ? new ApiError(409, 'inzwischen geändert') : e;
        } finally {
          release();
        }
      };
      const eintrag: Eintrag = {
        text,
        person,
        zuruecknehmen: () => (lauf ??= run()),
        onGelungen: (tu) => void danach.add(tu),
        sachen: gehalten,
        betrifft,
        isGesehen: false,
        seit: Date.now(),
        bereich,
        gilt,
        davor,
        ohneAntwort,
        ungewissSeit: null,
        isAbgelaufen: false,
        remove,
        finish,
      };
      setWege((alle) => new Map(alle).set(key, eintrag));
      countSchritt(key);
      melde({
        text: dazu ? `${text}. ${dazu}` : text,
        zuruecknehmen: eintrag.zuruecknehmen,
        sache: gehalten,
      });
      const uhr = setTimeout(() => {
        uhren.current.delete(uhr);
        if (eintrag.ungewissSeit === null) return remove();
        eintrag.isAbgelaufen = true;
        setWege((alle) => new Map(alle));
      }, RUECKWEG_MS);
      uhren.current.add(uhr);
    },
    [melde, person, hold, meldeGelungen, merke, reload, countSchritt, closeUngewiss],
  );

  const track = useCallback(
    async <T>(keys: string | readonly string[], send: () => Promise<T>) => {
      const release = hold(...[keys].flat());
      try {
        return await send();
      } finally {
        release();
      }
    },
    [hold],
  );

  const checkBereich = useCallback(
    <B extends keyof Staende>(bereich: B, staende: readonly Staende[B][]) =>
      wege.forEach((eintrag, key) => {
        if (eintrag.bereich !== bereich) return;
        // Auch das eigene Zurücknehmen ändert den Stand, bevor es fertig ist.
        if (isBelegt(key) || eintrag.person !== person) return;
        const { ungewissSeit } = eintrag;
        if (ungewissSeit !== null && staende[0].geladenAt <= ungewissSeit) return;
        eintrag.ungewissSeit = null;
        if (ungewissSeit !== null && eintrag.davor?.(staende[0]))
          eintrag.finish(eintrag.ohneAntwort);
        else if (eintrag.isAbgelaufen) eintrag.remove();
        else if (staende.some((stand) => eintrag.gilt(stand))) eintrag.isGesehen = true;
        else if (eintrag.isGesehen || staende[0].geladenAt > eintrag.seit) {
          eintrag.remove();
          withdraw(eintrag);
        }
      }),
    [wege, isBelegt, person, withdraw],
  );
  const check = useCallback(
    (...staende: GezeigterStand[]) => checkBereich('kraefte', staende),
    [checkBereich],
  );
  const checkMeldungen = useCallback(
    (stand: MeldungenStand) => checkBereich('meldungen', [stand]),
    [checkBereich],
  );
  const checkAuftraege = useCallback(
    (stand: AuftraegeStand) => checkBereich('auftraege', [stand]),
    [checkBereich],
  );
  const checkBefehle = useCallback(
    (stand: BefehleStand) => checkBereich('befehle', [stand]),
    [checkBereich],
  );
  const checkBetroffene = useCallback(
    (stand: BetroffeneStand) => checkBereich('betroffene', [stand]),
    [checkBereich],
  );

  return useMemo(
    () => ({
      get: (key) => {
        const weg = wege.get(key);
        return weg && weg.person === person && !weg.isAbgelaufen ? weg : undefined;
      },
      add,
      end,
      schritt: (key) => schritte.get(key) ?? 0,
      vorbehalt: (key) => {
        const vorbehalt = vorbehalte.get(key);
        return vorbehalt?.person === person ? vorbehalt : undefined;
      },
      closeVorbehalt,
      ungewiss: (key) => {
        const eines = ungewisse.get(key);
        return eines && eines.person === person && !isUeberholt(eines.marke)
          ? eines.text
          : undefined;
      },
      closeUngewiss,
      track,
      isBelegt,
      zurueckgenommen: (key) => erfolge.get(key) ?? 0,
      check,
      checkMeldungen,
      checkAuftraege,
      checkBefehle,
      checkBetroffene,
    }),
    [
      wege,
      schritte,
      vorbehalte,
      ungewisse,
      person,
      isBelegt,
      isUeberholt,
      erfolge,
      add,
      end,
      closeVorbehalt,
      closeUngewiss,
      track,
      check,
      checkMeldungen,
      checkAuftraege,
      checkBefehle,
      checkBetroffene,
    ],
  );
}
