import { useRef } from 'react';
import { ApiError, fehlerText, isVeraltet } from '../../api/client';
import { gibFahrzeugFrei, ordneFahrzeugZu, ordnePersonalZu } from '../../api/einheiten';
import {
  disponiereAdhoc as createFahrzeug,
  disponiereFahrzeugeSammel,
  zuordnenBesatzungMenge,
} from '../../api/einsatzFahrzeuge';
import {
  disponiereAdhoc as createPerson,
  disponierePersonalSammel,
  platzierePerson,
  type PlatzierungBody,
} from '../../api/einsatzPersonal';
import type { EinsatzFahrzeug, EinsatzPersonal } from '../../api/types';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import { toKraftError } from '../../pages/einheit/einheitAnsichtKern';
import { useQuittung } from '../bausteine';
import { isGleich, platzOf, useBesatzungStand } from './useBesatzungStand';
import type { Senden } from './useFormular';
import { useHandlung } from './useHandlung';
import { useReload } from './useReload';
import { besatzungWeg, fahrzeugWeg, personWeg, type Rueckwege } from './useRueckwege';
import type { Kraft } from './zuordnen';

interface BesatzungAngaben {
  einsatzId: number;
  einheitId: number;
  namen: Namen;
  wege: Rueckwege;
  onSenden: Senden;
}

/**
 * Wer und was zur Einheit gehört: Jeder Schritt gilt gegen den Stand, der dastand, geht in einem
 * Aufruf hinaus und lässt sich danach zurücknehmen. An der Besatzung einer Einheit läuft einer zur
 * Zeit. Was nicht ging, steht in `gruende`: Die Zeile, an der es begann, kann dann schon weg sein.
 */
export function useBesatzung({ einsatzId, einheitId, namen, wege, onSenden }: BesatzungAngaben) {
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const { run, gruende } = useHandlung(wege, onSenden);
  const weg = besatzungWeg(einheitId);

  const stand = useBesatzungStand(einsatzId, namen);
  const { setPlatz, setFahrzeug, addPersonal, addFahrzeuge } = stand;

  /** Was die Quittung nennt: „Anna → 83-1“, „Anna → San-Zug“, „Anna → nicht eingeteilt“. */
  const zielText = (von: PlatzierungBody, nach: PlatzierungBody) => {
    if (nach.unit_id === null) return 'nicht eingeteilt';
    if (nach.vehicle_id !== null) return namen.fahrzeug(nach.vehicle_id);
    return von.unit_id === nach.unit_id ? 'ohne Fahrzeug' : namen.einheit(nach.unit_id);
  };

  /** Setzt eine Person in Einheit und Fahrzeug, in einem Aufruf. */
  const place = async (person: EinsatzPersonal, nach: PlatzierungBody) => {
    const von = platzOf(person);
    if (isGleich(von, nach)) return;
    try {
      await platzierePerson(einsatzId, person.id, nach, von);
    } catch (e) {
      await stand.checkPerson(e, person.id, nach);
      melde({ text: `${person.name} war schon dort` });
      void reload();
      return;
    }
    setPlatz([person.id], nach);
    void reload();
    const fuehrteVon =
      von.unit_id !== null &&
      von.unit_id !== nach.unit_id &&
      namen.fuehrer(von.unit_id) === person.id
        ? von.unit_id
        : null;
    wege.add(weg, {
      text:
        `${person.name} → ${zielText(von, nach)}` +
        (fuehrteVon === null ? '' : `, Führung von ${namen.einheit(fuehrteVon)} endet`),
      gilt: ({ person: get }) => {
        const p = get?.(person.id);
        return !get || (p !== undefined && isGleich(platzOf(p), nach));
      },
      zuruecknehmen: () =>
        wege.track(personWeg(person.id), async () => {
          await platzierePerson(einsatzId, person.id, von, nach);
          setPlatz([person.id], von);
          try {
            // Die Führung endete mit dem Weggang; von selbst kommt sie nicht zurück.
            if (fuehrteVon !== null)
              await ordnePersonalZu(einsatzId, fuehrteVon, person.id, {
                nurWennFrei: true,
                alsFuehrer: true,
              });
          } catch (e) {
            return `${person.name} zurück, führt ${namen.einheit(fuehrteVon!)} nicht: ${fehlerText(e)}`;
          } finally {
            void reload();
          }
        }),
    });
  };

  const personNach = (person: EinsatzPersonal, nach: PlatzierungBody) =>
    run({
      vorgang: personWeg(person.id),
      sachen: [
        weg,
        personWeg(person.id),
        ...(person.einheit_id != null ? [besatzungWeg(person.einheit_id)] : []),
      ],
      send: () => place(person, nach),
      scheitert: `${person.name} nicht umgesetzt`,
    });

  /** Holt ein Fahrzeug aus dem Einsatz in die Einheit, samt seiner Besatzung. */
  const holeFahrzeug = async (f: EinsatzFahrzeug) => {
    const von = f.einheit_id ?? null;
    try {
      await ordneFahrzeugZu(
        einsatzId,
        einheitId,
        f.id,
        von === null ? { nurWennFrei: true } : { gesehen: von },
      );
    } catch (e) {
      await stand.checkFahrzeug(e, f.id, einheitId);
      melde({ text: `${f.funkrufname} war schon dort` });
      void reload();
      return;
    }
    setFahrzeug(f.id, von, einheitId);
    void reload();
    wege.add(weg, {
      text: `${f.funkrufname} → ${namen.einheit(einheitId)}`,
      gilt: ({ fahrzeug }) => !fahrzeug || fahrzeug(f.id)?.einheit_id === einheitId,
      zuruecknehmen: () =>
        wege.track(fahrzeugWeg(f.id), async () => {
          if (von === null) await gibFahrzeugFrei(einsatzId, einheitId, f.id);
          else await ordneFahrzeugZu(einsatzId, von, f.id, { gesehen: einheitId });
          setFahrzeug(f.id, einheitId, von);
          void reload();
        }),
    });
  };

  /** Was beim Anlegen schon gelang: Ein zweiter Versuch legt niemanden doppelt an. */
  const angelegt = useRef(new Map<string, EinsatzPersonal | EinsatzFahrzeug>());
  const createOnce = async <T extends EinsatzPersonal | EinsatzFahrzeug>(
    kraft: Kraft,
    create: () => Promise<T>,
    addNeu: (neu: T[]) => void,
  ): Promise<T> => {
    const da = angelegt.current.get(kraft.key) as T | undefined;
    if (da) return da;
    const neu = await create();
    angelegt.current.set(kraft.key, neu);
    addNeu([neu]);
    return neu;
  };

  const sendZuordnen = async (kraft: Kraft, efId: number | null) => {
    const nach = { unit_id: einheitId, vehicle_id: efId };
    const ziel = efId === null ? namen.einheit(einheitId) : namen.fahrzeug(efId);
    if (kraft.art === 'person') {
      if (kraft.person) return place(kraft.person, nach);
      if (kraft.herkunft === 'neu') {
        const neu = await createOnce(
          kraft,
          () => createPerson(einsatzId, { name: kraft.name }),
          addPersonal,
        );
        return place(neu, nach);
      }
      const neu = await disponierePersonalSammel(einsatzId, {
        personal_ids: [kraft.id!],
        einheit_id: einheitId,
        fahrzeug_id: efId,
      }).catch((e) => Promise.reject(toKraftError(e, 'personal', kraft.id!)));
      addPersonal(neu);
    } else {
      if (kraft.fahrzeug) return holeFahrzeug(kraft.fahrzeug);
      if (kraft.herkunft === 'neu') {
        const neu = await createOnce(
          kraft,
          () => createFahrzeug(einsatzId, { funkrufname: kraft.name }),
          addFahrzeuge,
        );
        return holeFahrzeug(neu);
      }
      const neu = await disponiereFahrzeugeSammel(einsatzId, {
        fahrzeug_ids: [kraft.id!],
        einheit_id: einheitId,
      }).catch((e) => Promise.reject(toKraftError(e, 'fahrzeug', kraft.id!)));
      addFahrzeuge(neu);
    }
    melde({ text: `${kraft.name} → ${ziel}` });
    void reload();
  };

  return {
    laeuft: wege.isBelegt(weg),
    gruende,
    personNach,
    /** Eine Kraft aus der Suche; `efId` nur bei einer Person. Meldet, ob es gelang. */
    zuordnen: (kraft: Kraft, efId: number | null) => {
      const isImEinsatz = kraft.herkunft === 'frei' || kraft.herkunft === 'andere';
      return run({
        vorgang: isImEinsatz ? `${kraft.art}-${kraft.id}` : kraft.key,
        sachen: [
          weg,
          ...(isImEinsatz ? [`${kraft.art}-${kraft.id}`] : []),
          ...(kraft.einheitId === null ? [] : [besatzungWeg(kraft.einheitId)]),
        ],
        send: () => sendZuordnen(kraft, efId),
        scheitert: `${kraft.name} nicht zugeordnet`,
      });
    },
    loeseFahrzeug: (f: EinsatzFahrzeug) =>
      run({
        vorgang: `loesen-${f.id}`,
        sachen: [weg, fahrzeugWeg(f.id)],
        send: async () => {
          await gibFahrzeugFrei(einsatzId, einheitId, f.id);
          setFahrzeug(f.id, einheitId, null);
          void reload();
          wege.add(weg, {
            text: `${f.funkrufname} → nicht eingeteilt`,
            gilt: ({ fahrzeug }) => !fahrzeug || fahrzeug(f.id)?.einheit_id === null,
            zuruecknehmen: () =>
              wege.track(fahrzeugWeg(f.id), async () => {
                await ordneFahrzeugZu(einsatzId, einheitId, f.id, { nurWennFrei: true });
                setFahrzeug(f.id, null, einheitId);
                void reload();
              }),
          });
        },
        scheitert: `${f.funkrufname} nicht gelöst`,
      }),
    /** Alle ohne Fahrzeug auf eines, in einem Aufruf. */
    alleAuf: (efId: number, personen: readonly EinsatzPersonal[]) => {
      const ids = personen.map((p) => p.id);
      const von = { unit_id: einheitId, vehicle_id: null };
      const nach = { unit_id: einheitId, vehicle_id: efId };
      return run({
        vorgang: `alle-${einheitId}`,
        sachen: [weg, ...ids.map(personWeg)],
        send: async () => {
          try {
            await zuordnenBesatzungMenge(einsatzId, efId, ids, von);
          } catch (e) {
            if (isVeraltet(e)) void reload();
            throw isVeraltet(e) ? new ApiError(409, 'inzwischen geändert') : e;
          }
          setPlatz(ids, nach);
          void reload();
          wege.add(weg, {
            text: `${ids.length} ohne Fahrzeug → ${namen.fahrzeug(efId)}`,
            gilt: ({ person }) =>
              !person ||
              ids.every((id) => {
                const p = person(id);
                return p !== undefined && isGleich(platzOf(p), nach);
              }),
            zuruecknehmen: () =>
              wege.track(ids.map(personWeg), async () => {
                const nicht: string[] = [];
                for (const p of personen)
                  await platzierePerson(einsatzId, p.id, von, nach).then(
                    () => setPlatz([p.id], von),
                    () => nicht.push(p.name),
                  );
                void reload();
                if (nicht.length === ids.length) throw new ApiError(409, 'inzwischen geändert');
                if (nicht.length > 0) return `Zurückgenommen, außer ${nicht.join(', ')}`;
              }),
          });
        },
        scheitert: `Nicht auf ${namen.fahrzeug(efId)} gesetzt`,
      });
    },
  };
}

/** Was {@link useBesatzung} an der Besatzung tut. */
export type BesatzungSchritte = ReturnType<typeof useBesatzung>;
