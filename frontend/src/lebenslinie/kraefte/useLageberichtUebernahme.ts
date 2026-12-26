import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitpunkt } from '../../anzeige/zeitDarstellung';
import { legeLageberichtAn } from '../../api/lageberichte';
import {
  toEntlassene,
  toEntlasseneFahrzeuge,
  toHerausgenommenesMaterial,
} from '../../kraefte/entlassene';
import {
  baueKraeftebild,
  rendereMeldebildMarkdown,
  type Rohdaten,
} from '../../kraefte/kraeftebild';
import { serverJetzt } from '../../offline/serveruhr';
import { lageberichtDetailPfad } from '../../routing/deeplinks';
import type { BeendeteQueries } from './useBeendete';

/** Schreibt die Kräfte, wie sie jetzt stehen, in einen neuen Lagebericht und öffnet ihn. */
export function useLageberichtUebernahme(einsatzId: number, roh: Rohdaten, b: BeendeteQueries) {
  const navigate = useNavigate();
  // Ohne die Wahl am Gerät: Der Text gehört dem Einsatz.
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
