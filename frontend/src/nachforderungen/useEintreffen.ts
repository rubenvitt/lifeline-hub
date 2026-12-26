import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { listeEinheiten } from '../api/einheiten';
import { listeEinheitTypen } from '../api/einheitTypen';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeBr } from '../api/einsatzBereitstellungsraum';
import { meldeEintreffen } from '../api/nachforderungen';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type {
  Einheit,
  EinheitTyp,
  Nachforderung,
  NachforderungEintreffenEingabe,
} from '../api/types';
import type { ModulKey } from '../einsatz/modulRegistry';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { hatModulrecht } from '../einsatz/schreibrecht';
import type { EintreffenKontext } from './eintreffen';

const KEINE_EINHEITEN: readonly Einheit[] = [];
const KEINE_TYPEN: readonly EinheitTyp[] = [];
const KEINE_RAEUME: EintreffenKontext['raeume'] = [];
const KEINE_ABSCHNITTE: EintreffenKontext['abschnitte'] = [];

/**
 * Rechte und Listen für „Eintreffen“: Das alte Fenster und die Akte der Kräftetafel teilen sie. Bis
 * die Freigaben da sind (`isBereit`), ist nichts vorzubelegen.
 */
export function useEintreffenKontext(einsatzId: number, offen: boolean) {
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: offen,
  });
  const freigaben = freigabenQuery.data;
  // Die Rechte des Einsatzes, wie die öffnende Seite sie geladen hat: nur aus dem Cache (Muster
  // `SprechgruppenPicker`), kein eigener Abruf.
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: false,
  });
  const einsatz = einsatzQuery.data;
  // Jede Handlung schreibt in ihr Zielmodul: Freigabe und Schreibrecht dort (LLH-2525, Server
  // `nachforderung::eintreffen`). Solange der Einsatz lädt, gilt das Recht als offen.
  const frei = (modul: ModulKey) =>
    istKeyFreigegeben(modul, freigaben) && (einsatz == null || hatModulrecht(einsatz, modul));
  const einheitenFrei = frei('einheiten');
  const materialFrei = frei('material');
  const raeumeFrei = frei('bereitstellungsraeume');
  const abschnitteFrei = frei('einsatzabschnitte');
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: offen && einheitenFrei,
  });
  const typenQuery = useQuery({
    queryKey: globalKeys.einheitTypen(),
    queryFn: listeEinheitTypen,
    enabled: offen && einheitenFrei,
  });
  const raeumeQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: offen && raeumeFrei,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: offen && abschnitteFrei,
  });
  const kontext = useMemo<EintreffenKontext>(
    () => ({
      einheitenFrei,
      materialFrei,
      raeumeFrei,
      abschnitteFrei,
      einheiten: (einheitenFrei && einheitenQuery.data) || KEINE_EINHEITEN,
      typen: (einheitenFrei && typenQuery.data) || KEINE_TYPEN,
      raeume: (raeumeFrei && raeumeQuery.data) || KEINE_RAEUME,
      abschnitte: (abschnitteFrei && abschnitteQuery.data) || KEINE_ABSCHNITTE,
    }),
    [
      einheitenFrei,
      materialFrei,
      raeumeFrei,
      abschnitteFrei,
      einheitenQuery.data,
      typenQuery.data,
      raeumeQuery.data,
      abschnitteQuery.data,
    ],
  );
  return { kontext, isBereit: freigaben != null };
}

/** Meldet das Eintreffen und lädt neu, was sich damit ändert. */
export function useEintreffenMelden(
  einsatzId: number,
  {
    onGemeldet,
    onGeladen,
  }: {
    onGemeldet: () => void;
    /** Danach, wenn der neue Stand geladen ist. */
    onGeladen?: (n: Nachforderung) => void;
  },
) {
  const qc = useQueryClient();
  const lade = (...keys: readonly (readonly unknown[])[]) =>
    Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  return useMutation({
    mutationFn: ({ id, eingabe }: { id: number; eingabe: NachforderungEintreffenEingabe }) =>
      meldeEintreffen(einsatzId, id, eingabe),
    onSuccess: async (neu) => {
      onGemeldet();
      await lade(
        einsatzKeys.nachforderungen(einsatzId),
        einsatzKeys.modulZaehler(einsatzId),
        einsatzKeys.einheiten(einsatzId),
        einsatzKeys.br(einsatzId),
        einsatzKeys.material(einsatzId),
        einsatzKeys.etb(einsatzId),
      );
      onGeladen?.(neu);
    },
    onError: () => lade(einsatzKeys.nachforderungen(einsatzId), einsatzKeys.einheiten(einsatzId)),
  });
}
