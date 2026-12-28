import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import { legeLageberichtAn } from '../api/lageberichte';
import { toEntlassene, toEntlasseneFahrzeuge, toHerausgenommenesMaterial } from './entlassene';
import { baueKraeftebild, rendereMeldebildMarkdown, type Rohdaten } from './kraeftebild';
import { serverJetzt } from '../offline/serveruhr';
import { lageberichtDetailPfad } from '../routing/deeplinks';
import type { BeendeteQueries } from './useBeendete';

/** Schreibt die Kräfte, wie sie jetzt stehen, in einen neuen Lagebericht und öffnet ihn. */
export function useLageberichtUebernahme(einsatzId: number, roh: Rohdaten, b: BeendeteQueries) {
  const navigate = useNavigate();
  // Der Stand landet als Text im Lagebericht (LFH-692), also ohne die Wahl am Gerät (LLH-2435).
  const { konventionenOhneGeraet: konventionen } = useAnzeigeKonventionen();
  return useMutation({
    mutationFn: async () => {
      const stand = zeitpunkt(serverJetzt(), konventionen);
      const bild = baueKraeftebild(
        roh.abschnitte,
        roh.einheiten,
        roh.personal,
        roh.fahrzeuge,
        roh.material,
      );
      const text = rendereMeldebildMarkdown(bild, stand, {
        personal: b.personal.data ? toEntlassene(b.personal.data) : null,
        fahrzeuge: b.fahrzeuge.data ? toEntlasseneFahrzeuge(b.fahrzeuge.data) : null,
        material: b.material.data ? toHerausgenommenesMaterial(b.material.data) : null,
        dtg: (iso) => zeitpunkt(iso, konventionen),
      });
      // EIN Aufruf mit Startinhalt (LFH-548): Der Bericht entsteht mit Text oder gar nicht.
      const { id } = await legeLageberichtAn(einsatzId, {
        vorlage: 'freitext',
        titel: `Kräfteübersicht ${stand}`,
        abschnitte: [{ schluessel: 'text', text }],
      });
      return id;
    },
    onSuccess: (id) => navigate(lageberichtDetailPfad(einsatzId, id)),
  });
}
