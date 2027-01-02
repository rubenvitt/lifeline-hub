import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isVeraltet } from '../../api/client';
import {
  listePersonen,
  registrierAnzeige,
  savePersonFeld,
  schlageAbgleichVor,
  setzePersonStatus,
  type VerbleibEingabe,
} from '../../api/einsatzPerson';
import {
  aenderePersonBelegung,
  nimmUhsAustrittZurueck,
  setzeUhsStatus,
} from '../../api/einsatzUhs';
import { EINSATZ_KEYS, einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Person, PersonStatus, Sichtung, Sichtungskategorie, Uhs } from '../../api/types';
import type { OfflineSchreibErgebnis } from '../../offline/schreiben';
import { useSavePersonEintrag } from '../../personen/personEintragSpeichern';
import { AngabeKonflikt, scheiterText, useQuittung } from '../bausteine';
import { sichtungKurz } from '../bausteine/sichtungText';
import { useSchritte } from '../kraefte/SchritteContext';
import { readFrisch } from '../kraefte/readFrisch';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { buildThenReload } from '../liste/buildThenReload';

interface SichtungDazu {
  /** Die Kurzbegründung. */
  grund?: string;
  /** Danach auch den Status auf „verstorben“ setzen: Der Server tut es mit „tot“ nicht. */
  istVerstorben?: boolean;
}

/** Die Sichtung ist eingetragen, der Status dazu nicht. */
export class StatusFehlt extends Error {
  /** Was eingetragen ist; fehlt, solange es nur vorgemerkt ist. */
  readonly sichtung?: Sichtung;
  constructor(message: string, sichtung?: Sichtung) {
    super(message);
    this.name = 'StatusFehlt';
    this.sichtung = sichtung;
  }
}

/** Die geplante Hilfsstelle ist jetzt aktiv, die Person aber nicht aufgenommen. */
export class NurAktiviert extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NurAktiviert';
  }
}

interface Aufnahme {
  uhs: Pick<Uhs, 'id' | 'bezeichnung' | 'status'>;
  /** `null` ist der Wartebereich. */
  platzId: number | null;
  notiz: string | null;
}

const VORGEMERKT = {
  offline: 'ohne Netz',
  serverfehler: 'der Server antwortet nicht',
} as const;

/** „Notiz zu R-001 vorgemerkt, ohne Netz“; `null`, wenn der Server es hat. */
const offenText = (was: string, ergebnis: OfflineSchreibErgebnis<unknown>): string | null => {
  if (ergebnis.zustand === 'gesendet') return null;
  const satz = `${was} ${ergebnis.zustand}`;
  return ergebnis.zustand === 'vorgemerkt' ? `${satz}, ${VORGEMERKT[ergebnis.grund]}` : satz;
};

/** Die Person mit dieser Sichtung. Es gilt die jüngste: Eine fremde kann inzwischen schon dastehen. */
export const applySichtung = (p: Person, s: Sichtung): Person => ({
  ...p,
  status: p.status === 'erfasst' ? 'betroffen' : p.status,
  ...(!p.aktuelle_sichtung_at || p.aktuelle_sichtung_at <= s.gesichtet_at
    ? { aktuelle_sichtung: s.kategorie, aktuelle_sichtung_at: s.gesichtet_at }
    : {}),
});

/**
 * Die Schritte an einer betroffenen Person. Jeder steht mit der Antwort sofort in der Liste und quittiert;
 * scheitert er, lehnt er mit dem Fehler ab. Geschrieben wird immer in diesen Einsatz, auch wenn die Seite
 * inzwischen einen anderen zeigt. Einen Rückweg hat nur das Austragen: Sonst nimmt der Server nichts zurück.
 *
 * Nie lädt einer davon die Person selbst: Jeder solche Abruf schriebe eine Zeile ins Zugriffsprotokoll.
 */
export function usePersonSchritte(einsatzId: number) {
  const queryClient = useQueryClient();
  const save = useSavePersonEintrag();
  const { add, end } = useSchritte().wege;
  const melde = useQuittung();

  return useMemo(() => {
    const show = (id: number, change: (p: Person) => Person) => {
      replaceDaten<Person[]>(queryClient, einsatzKeys.personen(einsatzId), (alt) =>
        alt.map((p) => (p.id === id ? change(p) : p)),
      );
      // Liegt ihre Akte noch im Speicher, gilt sie als alt. Geladen wird sie erst, wenn jemand sie öffnet.
      void queryClient.invalidateQueries({
        queryKey: einsatzKeys.person(einsatzId, id),
        refetchType: 'none',
      });
    };
    const thenReload = buildThenReload(queryClient, [
      einsatzKeys.personen(einsatzId),
      einsatzKeys.personenAuswahl(einsatzId),
      einsatzKeys.modulZaehler(einsatzId),
      einsatzKeys.etb(einsatzId),
      einsatzKeys.alarme(einsatzId),
    ]);
    const thenReloadUhs = buildThenReload(queryClient, [
      einsatzKeys.uhs(einsatzId),
      [EINSATZ_KEYS.uhsDetail, einsatzId],
    ]);
    const showOrt = (id: number, uhsId: number | null, platzId: number | null) =>
      show(id, (alt) => ({ ...alt, aktuelle_uhs_id: uhsId, aktueller_platz_id: platzId }));
    const sendStatus = async (p: Person, status: PersonStatus) => {
      const neu = await setzePersonStatus(einsatzId, p.id, status);
      show(p.id, (alt) => ({ ...alt, status: neu.status }));
    };

    return {
      /**
       * Liefert, was der Server eingetragen hat; `null`, solange es nur vorgemerkt ist. Scheitert danach
       * der Status, lehnt sie mit {@link StatusFehlt} ab: Die Sichtung steht trotzdem.
       */
      sichte: thenReload(
        async (
          p: Person,
          kategorie: Sichtungskategorie,
          { grund, istVerstorben }: SichtungDazu = {},
        ): Promise<Sichtung | null> => {
          const auf = `${registrierAnzeige(p.registrier_nr)} auf ${sichtungKurz(kategorie)}`;
          const weg = betroffenWeg(p.id);
          const ergebnis = await save(einsatzId, p, 'sichtung', {
            kategorie,
            notiz: grund?.trim() || null,
          });
          if (ergebnis.zustand !== 'gesendet') {
            end(weg, offenText(auf, ergebnis)!);
            if (istVerstorben)
              throw new StatusFehlt(
                `${auf} ${ergebnis.zustand}. Status nicht auf verstorben gesetzt`,
              );
            return null;
          }
          show(p.id, (alt) => applySichtung(alt, ergebnis.daten));
          if (!istVerstorben) {
            end(weg, `${auf} gesichtet`);
            return ergebnis.daten;
          }
          try {
            await sendStatus(p, 'verstorben');
          } catch (e) {
            end(weg, `${auf} gesichtet`);
            throw new StatusFehlt(
              `${auf} gesichtet. ${scheiterText('Status nicht auf verstorben gesetzt', e)}`,
              ergebnis.daten,
            );
          }
          end(weg, `${auf} gesichtet, Status verstorben`);
          return ergebnis.daten;
        },
      ),
      setzeStatus: thenReload(async (p: Person, status: PersonStatus) => {
        await sendStatus(p, status);
        end(betroffenWeg(p.id), `${registrierAnzeige(p.registrier_nr)}: Status ${status}`);
      }),
      /**
       * Nur, solange noch `gesehen` gilt. Was inzwischen dasteht, liest sie aus der Liste, nie an der Person,
       * und lehnt damit ab ({@link AngabeKonflikt}).
       */
      setzeZustand: thenReload(async (p: Person, neu: string | null, gesehen: string | null) => {
        try {
          const antwort = await savePersonFeld(einsatzId, p.id, 'zustand', neu, gesehen);
          show(p.id, (alt) => ({ ...alt, zustand: antwort.zustand }));
        } catch (e) {
          if (!isVeraltet(e)) throw e;
          const liste = {
            queryKey: einsatzKeys.personen(einsatzId),
            queryFn: () => listePersonen(einsatzId),
          };
          const frisch = (await readFrisch(queryClient, liste, e)).find((x) => x.id === p.id);
          if (!frisch) throw e;
          const jetzt = frisch.zustand ?? null;
          if (jetzt !== neu) throw new AngabeKonflikt({ wert: jetzt });
        }
        melde({ text: `${registrierAnzeige(p.registrier_nr)}: Zustand geändert` });
      }),
      /** Lässt einen Rückweg stehen: Sie ändert an der Person nichts. */
      notiere: thenReload(async (p: Person, text: string) => {
        const was = `Notiz zu ${registrierAnzeige(p.registrier_nr)}`;
        const ergebnis = await save(einsatzId, p, 'notiz', { text });
        melde({ text: offenText(was, ergebnis) ?? `${was} eingetragen` });
      }),
      /** Auch die Übergabe. `gesendet` ist die Quittung, `was` der Gegenstand, solange der Server ihn nicht hat. */
      setzeVerbleib: thenReloadUhs(
        thenReload(
          async (p: Person, daten: VerbleibEingabe, text: { gesendet: string; was: string }) => {
            const ergebnis = await save(einsatzId, p, 'verbleib', daten);
            end(betroffenWeg(p.id), offenText(text.was, ergebnis) ?? text.gesendet);
          },
        ),
      ),
      /** Aufnehmen oder verlegen. Eine geplante Hilfsstelle wird erst aktiv; scheitert danach der Rest: {@link NurAktiviert}. */
      nimmAuf: thenReloadUhs(
        thenReload(async (p: Person, { uhs, platzId, notiz }: Aufnahme) => {
          const nr = registrierAnzeige(p.registrier_nr);
          const isWechsel = p.aktuelle_uhs_id != null;
          if (uhs.status === 'geplant') {
            await setzeUhsStatus(einsatzId, uhs.id, 'aktiv');
            replaceDaten<Uhs[]>(queryClient, einsatzKeys.uhs(einsatzId), (alt) =>
              alt.map((u) => (u.id === uhs.id ? { ...u, status: 'aktiv' } : u)),
            );
          }
          try {
            await aenderePersonBelegung(einsatzId, p.id, {
              art: isWechsel ? 'wechsel' : 'eintritt',
              uhs_id: uhs.id,
              platz_id: platzId,
              notiz,
            });
          } catch (e) {
            if (uhs.status !== 'geplant') throw e;
            const grund = scheiterText(`${nr} nicht ${isWechsel ? 'verlegt' : 'aufgenommen'}`, e);
            throw new NurAktiviert(`${uhs.bezeichnung} ist jetzt aktiv. ${grund}`);
          }
          showOrt(p.id, uhs.id, platzId);
          end(
            betroffenWeg(p.id),
            `${nr} in ${uhs.bezeichnung} ${isWechsel ? 'verlegt' : 'aufgenommen'}`,
          );
        }),
      ),
      /** Der Rückweg nimmt genau diesen Austritt zurück, mit Platz und Wartezeit. */
      trageAus: thenReloadUhs(
        thenReload(async (p: Person, uhsName: string) => {
          const nr = registrierAnzeige(p.registrier_nr);
          const davor = p.aktuelle_uhs_id;
          const austritt = await aenderePersonBelegung(einsatzId, p.id, { art: 'austritt' });
          showOrt(p.id, null, null);
          add(betroffenWeg(p.id), {
            bereich: 'betroffene',
            text: `${nr} aus ${uhsName} ausgetragen`,
            gilt: ({ person }) => {
              const jetzt = person(p.id);
              return !!jetzt && jetzt.aktuelle_uhs_id == null;
            },
            davor: ({ person }) => person(p.id)?.aktuelle_uhs_id === davor,
            betrifft: [betroffenWeg(p.id)],
            zuruecknehmen: thenReloadUhs(
              thenReload(async () => {
                const { ereignis, ohne_platz } = await nimmUhsAustrittZurueck(
                  einsatzId,
                  p.id,
                  austritt.id,
                );
                showOrt(p.id, ereignis.uhs_id ?? null, ereignis.platz_id ?? null);
                if (!ohne_platz) return;
                return {
                  text: `${nr} wieder in ${uhsName}, im Wartebereich: der Platz ist nicht frei`,
                };
              }),
            ),
          });
        }),
      ),
      schlageAbgleichVor: thenReload(async (vermisst: Person, gefunden: Person) => {
        await schlageAbgleichVor(einsatzId, vermisst.id, gefunden.id);
        const [a, b] = [vermisst, gefunden].map((p) => registrierAnzeige(p.registrier_nr));
        melde({ text: `${a}: Abgleich mit ${b} vorgeschlagen` });
      }),
    };
  }, [queryClient, save, add, end, melde, einsatzId]);
}

export type PersonSchritte = ReturnType<typeof usePersonSchritte>;
