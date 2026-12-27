import { useQueryClient } from '@tanstack/react-query';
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
import type {
  EinsatzFahrzeug,
  EinsatzMaterial,
  MaterialArt,
  MaterialStatus,
} from '../../api/types';
import {
  ortPatch,
  ortSpalten,
  ortVon,
  toOrtValue,
  type MaterialOrtRef,
} from '../../kraefte/materialPosten';
import { neueClientId } from '../../offline/clientId';
import { materialStatus } from '../../theme/statusFarben';
import { useQuittung } from '../bausteine';
import type { Senden } from './useFormular';
import { useHandlung } from './useHandlung';
import { useReload } from './useReload';
import { materialWeg, postenWeg, type Rueckwege } from './useRueckwege';

interface MaterialAngaben {
  einsatzId: number;
  einheitId: number;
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
export function useMaterial({ einsatzId, einheitId, wege, onSenden }: MaterialAngaben) {
  const queryClient = useQueryClient();
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const { run, laeuftAn, gruende } = useHandlung(wege, onSenden);
  const weg = materialWeg(einheitId);
  const key = einsatzKeys.material(einsatzId);
  /** Ein gelungener Schritt steht gleich da, nicht erst nach dem nächsten Abruf. */
  const set = (...neu: EinsatzMaterial[]) => {
    queryClient.setQueryData<EinsatzMaterial[]>(
      key,
      (alt) =>
        alt && [
          ...alt.map((p) => neu.find((n) => n.id === p.id) ?? p),
          ...neu.filter((n) => !alt.some((p) => p.id === n.id)),
        ],
    );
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
    const frisch = await queryClient.fetchQuery({
      queryKey: key,
      queryFn: () => listEinsatzMaterial(einsatzId),
      staleTime: 0,
    });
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
        if (!beleg) return;
        wege.add(weg, {
          text: `${p.bezeichnung}: ${materialStatus[p.status].label} → ${materialStatus[status].label}`,
          gilt: ({ material }) => !material || material(p.id)?.status === status,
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

  /** Legt den ganzen Posten an einen Ort; `zielText` nennt ihn in der Quittung. */
  const setOrt = async (p: EinsatzMaterial, ziel: MaterialOrtRef | null, zielText: string) => {
    const von = ortVon(p);
    const move = (nach: MaterialOrtRef | null, gesehen: MaterialOrtRef | null) =>
      updateDisposition(einsatzId, p.id, ortPatch(nach, gesehen) ?? {}, {
        erwartet: { ort: ortSpalten(gesehen) },
      });
    try {
      set(await move(ziel, von));
    } catch (e) {
      await check(
        e,
        p.id,
        (x) => isDort(x, ziel),
        () => 'woanders',
      );
      return;
    }
    wege.add(weg, {
      text: `${p.bezeichnung} → ${zielText}`,
      gilt: ({ material }) => {
        const jetzt = material?.(p.id);
        return !material || (jetzt !== undefined && isDort(jetzt, ziel));
      },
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
      tu(p, 'ort', `${p.bezeichnung} nicht gelöst`, () => setOrt(p, null, 'ohne Ort')),
    /** Holt den Posten oder einen Teil davon an einen Ort der Einheit. */
    zuordnen: (p: EinsatzMaterial, menge: number, { ort, text }: MaterialZiel) =>
      tu(p, 'ort', `${p.bezeichnung} nicht zugeordnet`, async () => {
        if (menge === p.menge) return setOrt(p, ort, text);
        set(...(await teileAuf(einsatzId, p.id, menge, ortPatch(ort, ortVon(p)))));
        melde({ text: `${menge} ${p.bezeichnung} → ${text}` });
      }),
    create: (
      { bezeichnung, art, menge }: { bezeichnung: string; art: MaterialArt; menge: number },
      { ort, text }: MaterialZiel,
    ) => {
      const sache = `${weg}-neu-${bezeichnung}`;
      return run({
        vorgang: sache,
        sachen: [weg],
        betrifft: () => [sache],
        send: async () => {
          set(
            await disponiereAdhoc(einsatzId, { bezeichnung }, menge, {
              art,
              ort: ortPatch(ort, null) ?? undefined,
            }),
          );
          melde({ text: `${bezeichnung} → ${text}` });
        },
        scheitert: `${bezeichnung} nicht angelegt`,
      });
    },
    /**
     * Lehnt mit dem Grund ab: Er steht am Feld der Menge. Ging nur die Antwort verloren, bucht der
     * zweite Druck mit derselben `clientId` nicht noch einmal; der Server erkennt sie wieder.
     */
    issue: async (p: EinsatzMaterial, menge: number, clientId: string) => {
      const buche = (kind: 'issue' | 'return', client_id: string) =>
        bucheMaterialBewegung(einsatzId, p.id, { kind, quantity: menge, client_id });
      const sachen = sachenVon(p);
      const betrifft = [sacheVon(p, 'ausgabe')];
      await onSenden({
        vorgang: betrifft[0],
        betrifft: () => betrifft,
        send: () =>
          wege.track(sachen, async () => {
            await buche('issue', clientId);
            await reload();
            const zurueckId = neueClientId();
            wege.add(weg, {
              text: `${menge} ${p.bezeichnung} ausgegeben`,
              // Zurück geht eine Menge, kein Stand: Was andere dazwischen buchen, bleibt.
              gilt: () => true,
              sachen,
              betrifft,
              zuruecknehmen: async () => {
                await buche('return', zurueckId);
                void reload();
              },
            });
          }),
        ablehnung: (grund) => `${p.bezeichnung} nicht ausgegeben: ${grund}`,
      });
    },
  };
}

/** Was {@link useMaterial} am Material tut. */
export type MaterialSchritte = ReturnType<typeof useMaterial>;
