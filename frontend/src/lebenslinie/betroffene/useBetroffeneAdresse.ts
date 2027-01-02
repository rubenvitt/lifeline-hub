import { useEffect } from 'react';
import { createPath, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  parseRouteId,
  parseUhsAufnahmeAuftrag,
  personDetailPfad,
  uhsAufnahmeZurueckPfad,
} from '../../routing/deeplinks';
import { usePlatzAdresse } from '../../routing/platzAdresse';
import { useAdressAenderung, useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { EINGRENZUNG_ANGABEN, readEingrenzung } from './fragen';
import { saveGliederung, useGliederung } from './gliederungStore';
import type { Gliederung } from './gruppen';

/**
 * Was die Liste aus ihrer Adresse liest. Die Suche steht dort nie: Sie ist meist ein Name.
 * `?ansicht=raster` der alten Seite heißt hier „nach Sichtung gegliedert“, ohne dass das Gerät es sich merkt.
 */
export function useBetroffeneAdresse(einsatzId: number) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const aendere = useAdressAenderung();
  const gemerkt = useGliederung();

  // Alte Links auf eine Person meinen ihre Akte; auch „Hilfsstelle anlegen“ kehrt dorthin zurück.
  const auftrag = useLinkAuftrag();
  useEffect(() => {
    if (auftrag.verbraucht()) return;
    const personId = parseRouteId(params.get('person') ?? undefined);
    if (personId != null)
      return void navigate(personDetailPfad(einsatzId, personId), { replace: true });
    const uhs = parseUhsAufnahmeAuftrag(params);
    if (uhs?.personId != null)
      return void navigate(
        uhsAufnahmeZurueckPfad(einsatzId, { von: 'person', personId: uhs.personId }, uhs.uhsId),
        { replace: true },
      );
    const reste = ['person', 'aufnahme_uhs', 'aufnahme_person'].filter((name) => params.has(name));
    if (reste.length > 0) auftrag.raeume(...reste);
  }, [params, auftrag, navigate, einsatzId]);

  const ohneBlick = new URLSearchParams(params);
  ohneBlick.delete('blick');
  const platz = usePlatzAdresse(
    createPath({ pathname: location.pathname, search: `${ohneBlick}` }),
  );

  const clear = (p: URLSearchParams) => {
    for (const name of EINGRENZUNG_ANGABEN) p.delete(name);
  };
  return {
    platz,
    /** Die Person im Seitenblick; `null` auch, wenn in der Adresse keine Nummer steht. */
    blickId: parseRouteId(params.get('blick') ?? undefined) ?? null,
    hasBlick: params.has('blick'),
    openBlick: (id: number, wie?: Parameters<typeof platz.open>[1]) =>
      platz.open(`?blick=${id}`, wie),
    eingrenzung: readEingrenzung(params),
    clearEingrenzung: () => aendere(clear),
    /** Die gewählte Kategorie, `OHNE_SICHTUNG` oder `null`. */
    sichtung: params.get('sichtung') || null,
    /** Hebt auf, was ein Link eingrenzt: Die Zahl der Leiste meint alle. */
    setSichtung: (neu: string | null) =>
      aendere((p) => {
        clear(p);
        if (neu === null) p.delete('sichtung');
        else p.set('sichtung', neu);
      }),
    setMitAbgeschlossenen: (isMit: boolean) =>
      aendere((p) => {
        if (isMit) p.set('abgeschlossen', '1');
        else p.delete('abgeschlossen');
      }),
    gliederung: params.get('ansicht') === 'raster' ? 'sichtung' : gemerkt,
    setGliederung: (neu: Gliederung) => {
      saveGliederung(neu);
      aendere((p) => p.delete('ansicht'));
    },
  };
}
