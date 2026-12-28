import { ApiError, isVeraltet } from '../../api/client';
import { gibFahrzeugFrei, ordneFahrzeugZu } from '../../api/einheiten';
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
import {
  besatzungWeg,
  fahrzeugPlatz,
  fahrzeugWeg,
  personWeg,
  type Rueckwege,
} from './useRueckwege';
import { besatzungAuf, isFahrzeugEndgueltig, isPersonEndgueltig, type Kraft } from './zuordnen';

interface BesatzungAngaben {
  einsatzId: number;
  einheitId: number;
  namen: Namen;
  wege: Rueckwege;
  onSenden: Senden;
}

/**
 * Wer und was zur Einheit gehört: Jeder Schritt gilt gegen den Stand, der dastand, geht in einem
 * Aufruf hinaus und lässt sich danach zurücknehmen, wenn ein Aufruf den alten Stand ganz herstellt. An
 * der Besatzung einer Einheit läuft einer zur Zeit. Was nicht ging, steht in `gruende`: Die Zeile, an
 * der es begann, kann dann schon weg sein.
 */
export function useBesatzung({ einsatzId, einheitId, namen, wege, onSenden }: BesatzungAngaben) {
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const { run, laeuftAn, gruende } = useHandlung(wege, onSenden);
  const weg = besatzungWeg(einheitId);

  const stand = useBesatzungStand(einsatzId, namen);
  const { setPlatz, setFahrzeug, addPersonal, addFahrzeuge } = stand;
  const besatzungVon = (efId: number) => besatzungAuf(stand.personal() ?? [], efId);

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
      ...besatzungVon(f.id).map((p) => personWeg(p.id)),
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

  /**
   * Setzt eine Person in Einheit und Fahrzeug, in einem Aufruf. Ist sie eben erst angelegt (`isNeu`),
   * führt kein Weg zu dem Stand davor.
   */
  const place = async (person: EinsatzPersonal, nach: PlatzierungBody, isNeu = false) => {
    const von = platzOf(person);
    if (isGleich(von, nach)) return;
    const quellen = { fahrzeuge: stand.fahrzeuge(), namen };
    const isEndgueltig = isNeu || isPersonEndgueltig(person, nach.unit_id, quellen);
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
    const isGewechselt = von.unit_id !== nach.unit_id;
    const isFuehrungZuEnde =
      von.unit_id !== null && isGewechselt && namen.fuehrer(von.unit_id) === person.id;
    const text =
      `${person.name} → ${zielText(von, nach)}` +
      (isFuehrungZuEnde ? `, Führung von ${namen.einheit(von.unit_id!)} endet` : '');
    if (isEndgueltig) return wege.end(weg, text);
    const isDort = (personal: readonly EinsatzPersonal[], platz: PlatzierungBody) =>
      personal.some((p) => p.id === person.id && isGleich(platzOf(p), platz));
    wege.add(weg, {
      text,
      gilt: ({ personal, fuehrer }) =>
        !personal ||
        (isDort(personal, nach) &&
          // Führt sie die neue Einheit inzwischen, endete auch das.
          !(nach.unit_id !== null && isGewechselt && fuehrer(nach.unit_id) === person.id)),
      davor: ({ personal }) => personal !== null && isDort(personal, von),
      sachen: [...einheiten(von.unit_id, nach.unit_id), personWeg(person.id)],
      betrifft: [personWeg(person.id)],
      zuruecknehmen: async () => {
        await platzierePerson(einsatzId, person.id, von, nach);
        setPlatz([person.id], von);
        void reload();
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
   * Setzt ein Fahrzeug aus dem Einsatz in eine Einheit oder, mit `null`, aus seiner heraus. Hinein nimmt
   * es seine Besatzung mit. Liefert die Sachen aller, die mitkamen.
   */
  const moveFahrzeug = async (
    f: EinsatzFahrzeug,
    nach: number | null,
    isNeu = false,
  ): Promise<string[]> => {
    const von = f.einheit_id ?? null;
    const vorher = besatzungVon(f.id);
    const isEndgueltig = isNeu || isFahrzeugEndgueltig(f, nach, stand.personal());
    const send = (
      aus: number | null,
      zu: number | null,
      ausKeiner: { nurWennFrei: true } | { gesehen: null },
    ) =>
      zu === null
        ? gibFahrzeugFrei(einsatzId, aus!, f.id)
        : ordneFahrzeugZu(einsatzId, zu, f.id, aus === null ? ausKeiner : { gesehen: aus });
    try {
      await send(von, nach, { gesehen: null });
    } catch (e) {
      await stand.checkFahrzeug(e, f.id, nach);
      melde({ text: `${f.funkrufname} war schon dort` });
      void reload();
      return [];
    }
    setFahrzeug(f.id, von, nach);
    void reload();
    const nachher = besatzungVon(f.id);
    const mit = nachher
      .filter((p) => vorher.find((v) => v.id === p.id)?.einheit_id !== p.einheit_id)
      .map((p) => personWeg(p.id));
    const text = `${f.funkrufname} → ${nach === null ? 'nicht eingeteilt' : namen.einheit(nach)}`;
    if (isEndgueltig) {
      wege.end(weg, text);
      return mit;
    }
    const isBei = (jetzt: EinsatzFahrzeug | undefined, einheit: number | null) =>
      jetzt !== undefined && (jetzt.einheit_id ?? null) === einheit;
    wege.add(weg, {
      text,
      // Zurück ginge mit, wer inzwischen aufstieg, und einen Raum verließe es. Ging es von einer Einheit
      // in die andere, bliebe da, wer die neue inzwischen führt.
      gilt: ({ fahrzeug, personal, fuehrer }) => {
        const jetzt = fahrzeug?.(f.id);
        const besatzung = personal && besatzungAuf(personal, f.id);
        return (
          (!fahrzeug || (isBei(jetzt, nach) && jetzt?.aktueller_br_id == null)) &&
          (!besatzung ||
            (besatzung.length === nachher.length &&
              besatzung.every(
                (p) =>
                  nachher.some((n) => n.id === p.id && isGleich(platzOf(n), platzOf(p))) &&
                  (von === null || nach === null || fuehrer(nach) !== p.id),
              )))
        );
      },
      davor: ({ fahrzeug }) => isBei(fahrzeug?.(f.id), von),
      sachen: sachenVon.fahrzeug(f),
      betrifft: [fahrzeugPlatz(f.id), ...mit],
      zuruecknehmen: async () => {
        await send(nach, von, { nurWennFrei: true });
        setFahrzeug(f.id, nach, von);
        void reload();
      },
    });
    return mit;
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
        await place(neu, nach, true);
        return [];
      }
      const neu = await disponierePersonalSammel(einsatzId, {
        personal_ids: [kraft.id!],
        einheit_id: einheitId,
        fahrzeug_id: efId,
      }).catch((e) => Promise.reject(toKraftError(e, 'personal', kraft.id!)));
      addPersonal(neu);
    } else {
      if (kraft.fahrzeug) return moveFahrzeug(kraft.fahrzeug, einheitId);
      if (kraft.herkunft === 'neu') {
        const neu = await createFahrzeug(einsatzId, { funkrufname: kraft.name });
        addFahrzeuge([neu]);
        const key = fahrzeugWeg(neu.id);
        onNeu({ ...kraft, herkunft: 'frei', key, id: neu.id, fahrzeug: neu });
        return moveFahrzeug(neu, einheitId, true);
      }
      const neu = await disponiereFahrzeugeSammel(einsatzId, {
        fahrzeug_ids: [kraft.id!],
        einheit_id: einheitId,
      }).catch((e) => Promise.reject(toKraftError(e, 'fahrzeug', kraft.id!)));
      addFahrzeuge(neu);
    }
    const ziel = efId === null ? namen.einheit(einheitId) : namen.fahrzeug(efId);
    wege.end(weg, `${kraft.name} → ${ziel}`);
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
        send: async () => void (await moveFahrzeug(f, null)),
        scheitert: `${f.funkrufname} nicht gelöst`,
      }),
    /** Alle ohne Fahrzeug auf eines, in einem Aufruf. */
    alleAuf: (efId: number, personen: readonly EinsatzPersonal[]) => {
      const ids = personen.map((p) => p.id);
      const von = { unit_id: einheitId, vehicle_id: null };
      const nach = { unit_id: einheitId, vehicle_id: efId };
      return run({
        vorgang: `alle-${einheitId}`,
        sachen: sachenVon.alle(personen),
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
          wege.end(weg, `${ids.length} ohne Fahrzeug → ${namen.fahrzeug(efId)}`);
        },
        scheitert: `Nicht auf ${namen.fahrzeug(efId)} gesetzt`,
      });
    },
  };
}

/** Was {@link useBesatzung} an der Besatzung tut. */
export type BesatzungSchritte = ReturnType<typeof useBesatzung>;
