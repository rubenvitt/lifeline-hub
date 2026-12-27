import { ApiError, fehlerText, isVeraltet } from '../../api/client';
import {
  gibFahrzeugFrei,
  gibPersonalFrei,
  ordneFahrzeugZu,
  ordnePersonalZu,
} from '../../api/einheiten';
import {
  disponiereAdhoc as createFahrzeug,
  disponiereFahrzeugeSammel,
  ordneBesatzungZu,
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
import {
  besatzungWeg,
  fahrzeugPlatz,
  fahrzeugWeg,
  personWeg,
  type Rueckwege,
} from './useRueckwege';
import { isEndgueltig, type Kraft } from './zuordnen';

interface BesatzungAngaben {
  einsatzId: number;
  einheitId: number;
  namen: Namen;
  wege: Rueckwege;
  onSenden: Senden;
}

const grundVon = (e: unknown) => (isVeraltet(e) ? 'inzwischen geändert' : fehlerText(e));

/** Wer nicht zurückkam, je Grund einmal genannt: „Anna, Ben: inzwischen geändert“. */
function nichtText(nicht: readonly { name: string; grund: string }[]): string {
  const gruende = new Map<string, string[]>();
  for (const { name, grund } of nicht) gruende.set(grund, [...(gruende.get(grund) ?? []), name]);
  return [...gruende].map(([grund, namen]) => `${namen.join(', ')}: ${grund}`).join('; ');
}

/**
 * Wer und was zur Einheit gehört: Jeder Schritt gilt gegen den Stand, der dastand, geht in einem
 * Aufruf hinaus und lässt sich danach zurücknehmen, wenn sich der alte Stand ganz herstellen lässt. An
 * der Besatzung einer Einheit läuft einer zur Zeit. Was nicht ging, steht in `gruende`: Die Zeile, an
 * der es begann, kann dann schon weg sein.
 */
export function useBesatzung({ einsatzId, einheitId, namen, wege, onSenden }: BesatzungAngaben) {
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const { run, laeuftAn, gruende } = useHandlung(wege, onSenden);
  const weg = besatzungWeg(einheitId);

  const stand = useBesatzungStand(einsatzId, namen);
  const { setPlatz, setFahrzeug, addPersonal, addFahrzeuge, besatzungVon } = stand;

  // Woran ein Schritt etwas ändert, auch an der Einheit, der er jemanden nimmt.
  const einheiten = (...ids: (number | null | undefined)[]) => [
    weg,
    ...ids.filter((id) => id != null).map(besatzungWeg),
  ];
  const sachenVon = {
    person: (p: EinsatzPersonal) => [...einheiten(p.einheit_id), personWeg(p.id)],
    fahrzeug: (f: EinsatzFahrzeug) => [
      ...einheiten(f.einheit_id),
      fahrzeugWeg(f.id),
      ...(besatzungVon(f.id) ?? []).map((p) => personWeg(p.id)),
    ],
    kraft: (k: Kraft) => {
      if (k.art === 'person' && k.person) return sachenVon.person(k.person);
      if (k.art === 'fahrzeug' && k.fahrzeug) return sachenVon.fahrzeug(k.fahrzeug);
      return [weg, k.key];
    },
    alle: (personen: readonly EinsatzPersonal[]) => [weg, ...personen.map((p) => personWeg(p.id))],
  };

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
    const isVonFremdem = stand.isAufFremdem(von);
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
      sachen: [...einheiten(von.unit_id, nach.unit_id), personWeg(person.id)],
      betrifft: [personWeg(person.id)],
      zuruecknehmen: async () => {
        const zuerst = isVonFremdem ? { ...von, vehicle_id: null } : von;
        if (!isGleich(zuerst, nach)) await platzierePerson(einsatzId, person.id, zuerst, nach);
        setPlatz([person.id], zuerst);
        const nicht: string[] = [];
        if (isVonFremdem)
          await ordneBesatzungZu(einsatzId, von.vehicle_id!, person.id, { nurWennFrei: true }).then(
            () => setPlatz([person.id], von),
            (e) => nicht.push(`nicht auf ${namen.fahrzeug(von.vehicle_id!)}: ${grundVon(e)}`),
          );
        // Die Führung endete mit dem Weggang; von selbst kommt sie nicht zurück.
        if (fuehrteVon !== null)
          await ordnePersonalZu(einsatzId, fuehrteVon, person.id, {
            nurWennFrei: true,
            alsFuehrer: true,
          }).catch((e) => nicht.push(`führt ${namen.einheit(fuehrteVon)} nicht: ${grundVon(e)}`));
        void reload();
        if (nicht.length > 0) return `${person.name} zurück, ${nicht.join('; ')}`;
      },
    });
  };

  const personNach = (person: EinsatzPersonal, nach: PlatzierungBody) =>
    run({
      vorgang: personWeg(person.id),
      sachen: sachenVon.person(person),
      betrifft: () => [personWeg(person.id)],
      send: () => place(person, nach),
      scheitert: `${person.name} nicht umgesetzt`,
    });

  /**
   * Das Fahrzeug ist zurück: Der Server nimmt mit ihm alle mit, die zu keiner oder zur selben Einheit
   * gehören, und lässt sie da, wenn es frei wird. Wer davor woanders war, geht einzeln dorthin; wen
   * inzwischen jemand anders umgesetzt hat, der bleibt. Liefert, wer nicht zurückkam.
   */
  const restoreBesatzung = async (efId: number, vorher: readonly EinsatzPersonal[]) => {
    const nicht: { name: string; grund: string }[] = [];
    for (const { id, name, einheit_id } of vorher) {
      const jetzt = besatzungVon(efId)?.find((p) => p.id === id);
      const soll = einheit_id ?? null;
      const ist = jetzt?.einheit_id ?? null;
      if (!jetzt || ist === soll) continue;
      try {
        if (soll === null) await gibPersonalFrei(einsatzId, ist!, id);
        else await ordnePersonalZu(einsatzId, soll, id);
        setPlatz([id], { unit_id: soll, vehicle_id: efId });
      } catch (e) {
        nicht.push({ name, grund: grundVon(e) });
      }
    }
    return nicht;
  };

  /**
   * Holt ein Fahrzeug aus dem Einsatz in die Einheit, samt seiner Besatzung. Liefert, wer mitkam.
   */
  const holeFahrzeug = async (f: EinsatzFahrzeug): Promise<number[]> => {
    const von = f.einheit_id ?? null;
    const vorher = besatzungVon(f.id);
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
      return [];
    }
    setFahrzeug(f.id, von, einheitId);
    void reload();
    const text = `${f.funkrufname} → ${namen.einheit(einheitId)}`;
    const nachher = besatzungVon(f.id) ?? [];
    const mit = nachher.filter(
      (p) => vorher?.find((v) => v.id === p.id)?.einheit_id !== p.einheit_id,
    );
    if (isEndgueltig(f, vorher)) {
      melde({ text });
      return mit.map((p) => p.id);
    }
    wege.add(weg, {
      text,
      gilt: ({ fahrzeug, person }) =>
        (!fahrzeug || fahrzeug(f.id)?.einheit_id === einheitId) &&
        (!person ||
          mit.every((p) => {
            const jetzt = person(p.id);
            return jetzt !== undefined && isGleich(platzOf(jetzt), platzOf(p));
          })),
      sachen: [...einheiten(von), fahrzeugWeg(f.id), ...nachher.map((p) => personWeg(p.id))],
      betrifft: [fahrzeugPlatz(f.id), ...mit.map((p) => personWeg(p.id))],
      zuruecknehmen: async () => {
        if (von === null) await gibFahrzeugFrei(einsatzId, einheitId, f.id);
        else await ordneFahrzeugZu(einsatzId, von, f.id, { gesehen: einheitId });
        setFahrzeug(f.id, einheitId, von);
        const nicht = await restoreBesatzung(f.id, vorher ?? []);
        void reload();
        if (nicht.length > 0) return `${f.funkrufname} zurück, außer ${nichtText(nicht)}`;
      },
    });
    return mit.map((p) => p.id);
  };

  /**
   * Führt aus, was die Suche vorschlägt. Liefert, wessen Ablehnungen damit überholt sind. Wen es noch
   * nicht gab, den meldet `onNeu`, bevor das Zuordnen ihn braucht.
   */
  const sendZuordnen = async (
    kraft: Kraft,
    efId: number | null,
    onNeu: (neu: Kraft) => void,
  ): Promise<string[]> => {
    const nach = { unit_id: einheitId, vehicle_id: efId };
    if (kraft.art === 'person') {
      if (kraft.person) {
        await place(kraft.person, nach);
        return [];
      }
      if (kraft.herkunft === 'neu') {
        const neu = await createPerson(einsatzId, { name: kraft.name });
        addPersonal([neu]);
        const key = personWeg(neu.id);
        onNeu({ ...kraft, herkunft: 'frei', key, id: neu.id, person: neu });
        await place(neu, nach);
        return [];
      }
      const neu = await disponierePersonalSammel(einsatzId, {
        personal_ids: [kraft.id!],
        einheit_id: einheitId,
        fahrzeug_id: efId,
      }).catch((e) => Promise.reject(toKraftError(e, 'personal', kraft.id!)));
      addPersonal(neu);
    } else {
      if (kraft.fahrzeug) return (await holeFahrzeug(kraft.fahrzeug)).map(personWeg);
      if (kraft.herkunft === 'neu') {
        const neu = await createFahrzeug(einsatzId, { funkrufname: kraft.name });
        addFahrzeuge([neu]);
        const key = fahrzeugWeg(neu.id);
        onNeu({ ...kraft, herkunft: 'frei', key, id: neu.id, fahrzeug: neu });
        return (await holeFahrzeug(neu)).map(personWeg);
      }
      const neu = await disponiereFahrzeugeSammel(einsatzId, {
        fahrzeug_ids: [kraft.id!],
        einheit_id: einheitId,
      }).catch((e) => Promise.reject(toKraftError(e, 'fahrzeug', kraft.id!)));
      addFahrzeuge(neu);
    }
    const ziel = efId === null ? namen.einheit(einheitId) : namen.fahrzeug(efId);
    melde({ text: `${kraft.name} → ${ziel}` });
    void reload();
    return [];
  };
  /** Unter welcher Sache eine Ablehnung an dieser Kraft steht. */
  const sacheVon = (k: Kraft) =>
    k.art === 'fahrzeug' && k.fahrzeug ? fahrzeugPlatz(k.fahrzeug.id) : k.key;

  return {
    /** An der Besatzung dieser Einheit läuft ein Schritt. */
    laeuft: wege.isBelegt(weg),
    /** Je Schritt, ob ihn gerade etwas aufhält; damit ist seine Taste gesperrt. */
    isBelegt: {
      person: (p: EinsatzPersonal) => laeuftAn(sachenVon.person(p)),
      fahrzeug: (f: EinsatzFahrzeug) => laeuftAn(sachenVon.fahrzeug(f)),
      kraft: (k: Kraft) => laeuftAn(sachenVon.kraft(k)),
      alle: (personen: readonly EinsatzPersonal[]) => laeuftAn(sachenVon.alle(personen)),
    },
    gruende,
    personNach,
    /**
     * Eine Kraft aus der Suche; `efId` nur bei einer Person. Meldet, ob es gelang. Ist sie angelegt,
     * aber noch nicht zugeordnet, nennt `onNeu` sie, wie sie jetzt im Einsatz steht.
     */
    zuordnen: (kraft: Kraft, efId: number | null, onNeu: (neu: Kraft) => void) => {
      let betrifft = [sacheVon(kraft)];
      return run({
        vorgang: kraft.key,
        sachen: sachenVon.kraft(kraft),
        betrifft: () => betrifft,
        send: async () => {
          const mit = await sendZuordnen(kraft, efId, (neu) => {
            betrifft = [sacheVon(neu)];
            onNeu(neu);
          });
          betrifft = [...betrifft, ...mit];
        },
        scheitert: `${kraft.name} nicht zugeordnet`,
      });
    },
    loeseFahrzeug: (f: EinsatzFahrzeug) =>
      run({
        vorgang: `loesen-${f.id}`,
        sachen: sachenVon.fahrzeug(f),
        betrifft: () => [fahrzeugPlatz(f.id)],
        send: async () => {
          const vorher = besatzungVon(f.id);
          await gibFahrzeugFrei(einsatzId, einheitId, f.id);
          setFahrzeug(f.id, einheitId, null);
          void reload();
          const text = `${f.funkrufname} → nicht eingeteilt`;
          // Zurück nähme das Fahrzeug auch mit, wer davor zu keiner Einheit gehörte; wer das ist, weiß
          // ohne das Personal niemand.
          if (vorher === null) return melde({ text });
          wege.add(weg, {
            text,
            gilt: ({ fahrzeug }) => !fahrzeug || fahrzeug(f.id)?.einheit_id === null,
            sachen: sachenVon.fahrzeug(f),
            betrifft: [fahrzeugPlatz(f.id)],
            zuruecknehmen: async () => {
              await ordneFahrzeugZu(einsatzId, einheitId, f.id, { nurWennFrei: true });
              setFahrzeug(f.id, null, einheitId);
              const nicht = await restoreBesatzung(f.id, vorher);
              void reload();
              if (nicht.length > 0) return `${f.funkrufname} zurück, außer ${nichtText(nicht)}`;
            },
          });
        },
        scheitert: `${f.funkrufname} nicht gelöst`,
      }),
    /** Alle ohne Fahrzeug auf eines, in einem Aufruf. */
    alleAuf: (efId: number, personen: readonly EinsatzPersonal[]) => {
      const ids = personen.map((p) => p.id);
      const von = { unit_id: einheitId, vehicle_id: null };
      const nach = { unit_id: einheitId, vehicle_id: efId };
      const sachen = sachenVon.alle(personen);
      return run({
        vorgang: `alle-${einheitId}`,
        sachen,
        betrifft: () => ids.map(personWeg),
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
            sachen,
            betrifft: ids.map(personWeg),
            zuruecknehmen: async () => {
              const nicht: { name: string; grund: string }[] = [];
              let fehler: unknown;
              for (const p of personen)
                await platzierePerson(einsatzId, p.id, von, nach).then(
                  () => setPlatz([p.id], von),
                  (e) => {
                    fehler ??= e;
                    nicht.push({ name: p.name, grund: grundVon(e) });
                  },
                );
              void reload();
              if (nicht.length === ids.length) throw fehler;
              if (nicht.length > 0) return `Zurückgenommen, außer ${nichtText(nicht)}`;
            },
          });
        },
        scheitert: `Nicht auf ${namen.fahrzeug(efId)} gesetzt`,
      });
    },
  };
}

/** Was {@link useBesatzung} an der Besatzung tut. */
export type BesatzungSchritte = ReturnType<typeof useBesatzung>;
