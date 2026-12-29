import { useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { ApiError, isVeraltet } from '../../api/client';
import {
  bucheMaterialBewegung,
  disponiereAdhoc,
  listEinsatzMaterial,
  nimmMaterialStatuswechselZurueck,
  teileAuf,
  updateDisposition,
} from '../../api/einsatzMaterial';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import { readServerStand } from '../../api/serverStand';
import type {
  Einheit,
  EinsatzFahrzeug,
  EinsatzMaterial,
  MaterialArt,
  MaterialStatus,
} from '../../api/types';
import {
  ortPatch,
  ortSpalten,
  ortText,
  ortVon,
  toOrtValue,
  type MaterialOrtRef,
} from '../../kraefte/materialPosten';
import { useAuth } from '../../auth/AuthContext';
import { neueClientId } from '../../offline/clientId';
import { materialStatus } from '../../theme/statusFarben';
import { isAbgelehnt, OhneAntwort, toOhneAntwort } from '../bausteine';
import { readFrisch } from './readFrisch';
import type { Senden } from './useFormular';
import { useHandlung } from './useHandlung';
import { useReload } from './useReload';
import { materialWeg, postenWeg, type Rueckwege } from './useRueckwege';

/** Eine Ausgabe, auf die keine Antwort kam. */
interface UngewisseAusgabe {
  menge: number;
  /** Mit ihr bucht der Server sie nur einmal. */
  clientId: string;
  /** Von wann das Material war, als sie scheiterte (`readServerStand`). */
  geladenAt: number;
  /** Nur sie sieht den Hinweis, und nur ihr zweiter Druck nimmt die Kennung. */
  person: number | undefined;
}

/** Je Posten, was ungewiss ist. Der Rahmen hält es (`SchritteProvider`). */
export type UngewisseAusgaben = ReadonlyMap<number, readonly UngewisseAusgabe[]>;

export interface MaterialAngaben {
  einsatzId: number;
  einheitId: number;
  /** Von wann das Material ist, das dasteht (`useServerStand`). */
  geladenAt: number;
  ausgaben: readonly [UngewisseAusgaben, Dispatch<SetStateAction<UngewisseAusgaben>>];
  wege: Rueckwege;
  onSenden: Senden;
}

/** Ein Ort bei der Einheit: sie selbst oder eines ihrer Fahrzeuge. */
export interface MaterialZiel {
  ort: MaterialOrtRef;
  text: string;
}

const isDort = (p: EinsatzMaterial, ort: MaterialOrtRef | null) =>
  toOrtValue(ortVon(p)) === toOrtValue(ort);

/**
 * Was sich am Material einer Einheit tun lässt. Wie an der Besatzung läuft je Einheit ein Schritt zur
 * Zeit, jeder gilt gegen den gesehenen Stand, und was nicht ging, steht in `gruende`.
 */
export function useMaterial({
  einsatzId,
  einheitId,
  geladenAt,
  ausgaben: [ausgaben, setAusgaben],
  wege,
  onSenden,
}: MaterialAngaben) {
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const person = useAuth().benutzer?.id;
  const { run, laeuftAn, gruende } = useHandlung(wege, onSenden);
  const weg = materialWeg(einheitId);
  const key = einsatzKeys.material(einsatzId);
  /** Ein gelungener Schritt steht gleich da, nicht erst nach dem nächsten Abruf. */
  const set = (...neu: EinsatzMaterial[]) => {
    replaceDaten<EinsatzMaterial[]>(queryClient, key, (alt) => [
      ...alt.map((p) => neu.find((n) => n.id === p.id) ?? p),
      ...neu.filter((n) => !alt.some((p) => p.id === n.id)),
    ]);
    void reload();
  };
  /** Nach einem Konflikt: Steht es schon, wie es sollte, ist geschehen, was gewollt war. */
  const check = async (
    e: unknown,
    id: number,
    isGewollt: (p: EinsatzMaterial) => boolean,
    text: (p: EinsatzMaterial) => string,
  ) => {
    if (!isVeraltet(e)) throw e;
    const alle = { queryKey: key, queryFn: () => listEinsatzMaterial(einsatzId) };
    const frisch = await readFrisch(queryClient, alle, e);
    const p = frisch.find((x) => x.id === id);
    if (p && isGewollt(p)) return;
    throw new ApiError(409, p ? `inzwischen ${text(p)}` : 'inzwischen nicht im Einsatz');
  };
  /** Die Einheit, bei der ein Ort liegt; auch die Beladung ihrer Fahrzeuge gehört dazu. */
  const einheitVon = (ort: MaterialOrtRef | null) => {
    if (ort?.art === 'einheit') return ort.id;
    if (ort?.art !== 'fahrzeug') return null;
    const fahrzeuge = queryClient.getQueryData<EinsatzFahrzeug[]>(einsatzKeys.fahrzeuge(einsatzId));
    return fahrzeuge?.find((f) => f.id === ort.id)?.einheit_id ?? null;
  };
  /** Wo der Posten nach der Antwort des Servers liegt: Das nennt die Quittung, nicht das gewählte Ziel. */
  const ortNach = (antwort: EinsatzMaterial) =>
    ortText(ortVon(antwort), {
      einheit: (id) =>
        queryClient
          .getQueryData<Einheit[]>(einsatzKeys.einheiten(einsatzId))
          ?.find((e) => e.id === id)?.name,
      fahrzeug: (id) =>
        queryClient
          .getQueryData<EinsatzFahrzeug[]>(einsatzKeys.fahrzeuge(einsatzId))
          ?.find((f) => f.id === id)?.funkrufname,
    });
  /** Woran ein Schritt am Posten etwas ändert, auch an der Einheit, der er ihn nimmt. */
  const sachenVon = (p: EinsatzMaterial) => {
    const von = einheitVon(ortVon(p));
    return [weg, postenWeg(p.id), ...(von === null ? [] : [materialWeg(von)])];
  };
  /** Status, Ort und Ausgabe eines Postens sind drei Sachen: Eine gelingt, die andere scheiterte. */
  const sacheVon = (p: EinsatzMaterial, was: 'status' | 'ort' | 'ausgabe') =>
    `${postenWeg(p.id)}-${was}`;
  const tu = (
    p: EinsatzMaterial,
    was: 'status' | 'ort',
    scheitert: string,
    send: () => Promise<void>,
  ) =>
    run({
      vorgang: sacheVon(p, was),
      sachen: sachenVon(p),
      betrifft: () => [sacheVon(p, was)],
      send,
      scheitert,
    });

  /** Was für diese Person am Posten ungewiss ist. */
  const ungewisseAn = (emId: number) =>
    (ausgaben.get(emId) ?? []).filter((v) => v.person === person);
  /** Setzt, was am Posten ungewiss ist, aus dem, was es war. */
  const setUngewiss = (
    emId: number,
    change: (alt: readonly UngewisseAusgabe[]) => readonly UngewisseAusgabe[],
  ) =>
    setAusgaben((alle) => {
      const neu = new Map(alle);
      const liste = change(alle.get(emId) ?? []);
      if (liste.length > 0) neu.set(emId, liste);
      else neu.delete(emId);
      return neu;
    });

  const setStatus = (p: EinsatzMaterial, status: MaterialStatus) =>
    tu(p, 'status', `${p.bezeichnung}: Status nicht geändert`, async () => {
      try {
        const antwort = await updateDisposition(
          einsatzId,
          p.id,
          { status },
          { erwartet: { status: p.status } },
        );
        set(antwort);
        const beleg = antwort.status_ruecknahme;
        if (beleg?.status !== status) return;
        wege.add(weg, {
          text: `${p.bezeichnung}: ${materialStatus[p.status].label} → ${materialStatus[status].label}`,
          gilt: ({ material }) => !material || material(p.id)?.status === status,
          davor: ({ material }) => material?.(p.id)?.status === p.status,
          sachen: sachenVon(p),
          betrifft: [sacheVon(p, 'status')],
          zuruecknehmen: async () =>
            set(await nimmMaterialStatuswechselZurueck(einsatzId, p.id, beleg)),
        });
      } catch (e) {
        await check(
          e,
          p.id,
          (x) => x.status === status,
          (x) => materialStatus[x.status].label,
        );
      }
    });

  /** Legt den ganzen Posten an einen Ort. */
  const setOrt = async (p: EinsatzMaterial, ziel: MaterialOrtRef | null) => {
    const von = ortVon(p);
    const move = (nach: MaterialOrtRef | null, gesehen: MaterialOrtRef | null) =>
      updateDisposition(einsatzId, p.id, ortPatch(nach, gesehen) ?? {}, {
        erwartet: { ort: ortSpalten(gesehen) },
      });
    let text: string;
    try {
      const antwort = await move(ziel, von);
      set(antwort);
      text = `${p.bezeichnung} → ${ortNach(antwort)}`;
      if (!isDort(antwort, ziel)) return wege.end(weg, text);
    } catch (e) {
      await check(
        e,
        p.id,
        (x) => isDort(x, ziel),
        () => 'woanders',
      );
      return;
    }
    const isAn = (x: EinsatzMaterial | undefined, ort: MaterialOrtRef | null) =>
      x !== undefined && isDort(x, ort);
    wege.add(weg, {
      text,
      // Nahm jemand einen Teil davon weg, käme nicht mehr alles zurück.
      gilt: ({ material }) =>
        !material || (isAn(material(p.id), ziel) && material(p.id)?.menge === p.menge),
      davor: ({ material }) => isAn(material?.(p.id), von),
      sachen: sachenVon(p),
      betrifft: [sacheVon(p, 'ort')],
      zuruecknehmen: async () => set(await move(von, ziel)),
    });
  };
  return {
    /** Am Material dieser Einheit läuft ein Schritt. */
    laeuft: wege.isBelegt(weg),
    /** Hält gerade etwas einen Schritt an diesem Posten auf? Damit sind seine Tasten gesperrt. */
    isBelegt: (p: EinsatzMaterial) => laeuftAn(sachenVon(p)),
    gruende,
    setStatus,
    loese: (p: EinsatzMaterial) =>
      tu(p, 'ort', `${p.bezeichnung} nicht gelöst`, () => setOrt(p, null)),
    /** Holt den Posten oder einen Teil davon an einen Ort der Einheit. */
    zuordnen: (p: EinsatzMaterial, menge: number, { ort }: MaterialZiel) => {
      // Ein Teil ist nicht der Posten: Was an ihm oder für eine andere Einheit scheiterte, bleibt stehen.
      const teil = `${sacheVon(p, 'ort')}-teil-${einheitId}`;
      const isGanz = menge === p.menge;
      let betrifft = [isGanz ? sacheVon(p, 'ort') : teil];
      return run({
        vorgang: sacheVon(p, 'ort'),
        sachen: sachenVon(p),
        betrifft: () => betrifft,
        send: async () => {
          if (isGanz) {
            await setOrt(p, ort);
            betrifft = [...betrifft, teil];
            return;
          }
          const von = ortVon(p);
          let antwort: Awaited<ReturnType<typeof teileAuf>>;
          try {
            const gesehen = ortSpalten(von);
            antwort = await teileAuf(einsatzId, p.id, menge, ortPatch(ort, von), gesehen, p.menge);
          } catch (e) {
            // Ging der Posten im Ganzen anderswohin, ist auch am Ziel nicht geschehen, was gewollt war.
            return check(
              e,
              p.id,
              () => false,
              () => 'woanders',
            );
          }
          set(...antwort);
          wege.end(weg, `${menge} ${p.bezeichnung} → ${ortNach(antwort[1])}`);
        },
        scheitert: `${p.bezeichnung} nicht zugeordnet`,
      });
    },
    create: (
      { bezeichnung, art, menge }: { bezeichnung: string; art: MaterialArt; menge: number },
      { ort }: MaterialZiel,
    ) => {
      const sache = `${weg}-neu-${bezeichnung}`;
      return run({
        vorgang: sache,
        sachen: [weg],
        betrifft: () => [sache],
        send: async () => {
          const neu = await disponiereAdhoc(einsatzId, { bezeichnung }, menge, {
            art,
            ort: ortPatch(ort, null) ?? undefined,
          });
          set(neu);
          wege.end(weg, `${bezeichnung} → ${ortNach(neu)}`);
        },
        scheitert: `${bezeichnung} nicht angelegt`,
      });
    },
    /** Welche Mengen am Posten ungewiss sind, und ob der Stand seither neu geladen ist. */
    ungewiss: (p: EinsatzMaterial) => {
      const liste = ungewisseAn(p.id);
      if (liste.length === 0) return undefined;
      return {
        mengen: liste.map((v) => v.menge),
        isNeuGeladen: liste.every((v) => v.geladenAt !== geladenAt),
      };
    },
    /** Jemand hat es gelesen: Was jetzt ausgegeben wird, ist eine neue Ausgabe. */
    dropUngewisse: (p: EinsatzMaterial) =>
      setUngewiss(p.id, (liste) => liste.filter((v) => v.person !== person)),
    /**
     * Lehnt mit dem Grund ab: Er steht am Feld der Menge. Kommt keine Antwort, bleibt die Ausgabe
     * ungewiss, und der zweite Druck bucht mit derselben `clientId` nicht noch einmal.
     */
    issue: async (p: EinsatzMaterial, menge: number) => {
      const clientId = ungewisseAn(p.id).find((v) => v.menge === menge)?.clientId ?? neueClientId();
      const ohneDiese = (liste: readonly UngewisseAusgabe[]) =>
        liste.filter((v) => v.menge !== menge || v.person !== person);
      const buche = async (kind: 'issue' | 'return', client_id: string) => {
        const body = { kind, quantity: menge, client_id };
        const { material } = await bucheMaterialBewegung(einsatzId, p.id, body);
        set(material);
      };
      const sachen = sachenVon(p);
      const betrifft = [sacheVon(p, 'ausgabe')];
      await onSenden({
        vorgang: betrifft[0],
        betrifft: () => betrifft,
        send: () =>
          wege.track(sachen, async () => {
            await buche('issue', clientId).catch((e: unknown) => {
              const grund = toOhneAntwort(e);
              if (grund instanceof OhneAntwort) {
                const versuch = {
                  menge,
                  clientId,
                  geladenAt: readServerStand(queryClient, key),
                  person,
                };
                setUngewiss(p.id, (liste) => [...ohneDiese(liste), versuch]);
                void reload(true);
              } else if (isAbgelehnt(grund)) setUngewiss(p.id, ohneDiese);
              throw grund;
            });
            setUngewiss(p.id, ohneDiese);
            const zurueckId = neueClientId();
            wege.add(weg, {
              text: `${menge} ${p.bezeichnung} ausgegeben`,
              // Zurück geht eine Menge, kein Stand: Was andere dazwischen buchen, bleibt.
              gilt: ({ material }) => !material || (material(p.id)?.ausgegeben ?? 0) >= menge,
              sachen,
              betrifft,
              zuruecknehmen: () => buche('return', zurueckId),
            });
          }),
        ablehnung: (grund, e) =>
          e instanceof OhneAntwort
            ? `${p.bezeichnung}: Ausgabe von ${menge} ungewiss: ${grund}`
            : `${p.bezeichnung} nicht ausgegeben: ${grund}`,
      });
    },
  };
}

/** Was {@link useMaterial} am Material tut. */
export type MaterialSchritte = ReturnType<typeof useMaterial>;
