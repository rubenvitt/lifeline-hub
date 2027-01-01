import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { registrierAnzeige, setzePersonStatus } from '../../api/einsatzPerson';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Person, PersonStatus, Sichtung, Sichtungskategorie } from '../../api/types';
import { useSavePersonEintrag } from '../../personen/personEintragSpeichern';
import { scheiterText } from '../bausteine';
import { sichtungKurz } from '../bausteine/sichtungText';
import { useSchritte } from '../kraefte/SchritteContext';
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

const VORGEMERKT = {
  offline: 'ohne Netz',
  serverfehler: 'der Server antwortet nicht',
} as const;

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
 * inzwischen einen anderen zeigt. Einen Rückweg gibt es nicht: Eine Sichtung nimmt der Server nicht zurück.
 *
 * Nie lädt einer davon die Person selbst: Jeder solche Abruf schriebe eine Zeile ins Zugriffsprotokoll.
 */
export function usePersonSchritte(einsatzId: number) {
  const queryClient = useQueryClient();
  const save = useSavePersonEintrag();
  const { end } = useSchritte().wege;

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
            const was = `${auf} ${ergebnis.zustand}`;
            end(
              weg,
              ergebnis.zustand === 'vorgemerkt' ? `${was}, ${VORGEMERKT[ergebnis.grund]}` : was,
            );
            if (istVerstorben) throw new StatusFehlt(`${was}. Status nicht auf verstorben gesetzt`);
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
    };
  }, [queryClient, save, end, einsatzId]);
}

export type PersonSchritte = ReturnType<typeof usePersonSchritte>;
