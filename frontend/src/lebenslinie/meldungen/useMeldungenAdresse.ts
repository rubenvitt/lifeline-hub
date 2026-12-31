import { createPath, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  lagemeldungenPfad,
  MELDUNGEN_NUR_ERLAUBT,
  meldungenPfad,
  OFFEN_ABGESCHLOSSEN_ERLAUBT,
  parseRouteId,
  RICHTUNG_ERLAUBT,
} from '../../routing/deeplinks';
import { keepPlatzStand, usePlatzAdresse } from '../../routing/platzAdresse';
import { useAdressWahl, useAdressWert } from '../../routing/useAdressWert';
import { useAdressAenderung } from '../../routing/useLinkAuftrag';
import type { Eingrenzung, FrageKey } from './fragen';
import { eingangZiel, meldungZiel, toAngabe, type Ziel } from './ziel';

/** Zwei Adressen, eine Seite: „Lagemeldungen“ ist die Frage „Lage“ mit eigenem Menüpunkt. */
export type Sicht = 'meldungen' | 'lage';

const FRAGE_ERLAUBT: Record<Exclude<FrageKey, 'lage'>, true> = {
  neu: true,
  ohne_bearbeiter: true,
  in_arbeit: true,
  erledigt: true,
};

/**
 * Was die Seite aus ihrer Adresse liest: die Frage, was ein Link eingrenzt, und die offene Meldung
 * oder der offene Eingang (`?eingang=`).
 * Links der alten Seite gelten weiter; geschrieben wird nur `?frage=`.
 */
export function useMeldungenAdresse(einsatzId: number, sicht: Sicht) {
  const location = useLocation();
  const navigate = useNavigate();
  const [suche] = useSearchParams();
  const aendere = useAdressAenderung();
  const [gewaehlt] = useAdressWahl('frage', FRAGE_ERLAUBT);
  const [alteSicht] = useAdressWert('sicht', OFFEN_ABGESCHLOSSEN_ERLAUBT, 'offen');
  const [nur] = useAdressWahl('nur', MELDUNGEN_NUR_ERLAUBT);
  const [richtung] = useAdressWert('richtung', RICHTUNG_ERLAUBT, 'alle');

  const frage: FrageKey | null =
    sicht === 'lage' ? 'lage' : (gewaehlt ?? (alteSicht === 'abgeschlossen' ? 'erledigt' : null));
  // `?nur=` meint, was jetzt zu tun ist, und war schon auf der alten Seite ohne Wirkung auf Erledigtes.
  const eingrenzung: Eingrenzung = { nur: frage === 'erledigt' ? undefined : nur, richtung };

  const ohneAkte = new URLSearchParams(suche);
  for (const name of ['meldung', 'eingang']) ohneAkte.delete(name);
  const grund = createPath({ pathname: location.pathname, search: `${ohneAkte}` });
  const platz = usePlatzAdresse(grund);
  const meldungId = parseRouteId(suche.get('meldung') ?? undefined) ?? null;
  const hasMeldung = suche.has('meldung');
  const eingangId = hasMeldung ? null : (parseRouteId(suche.get('eingang') ?? undefined) ?? null);

  const setFrage = (neu: FrageKey | null) => {
    const naechste = new URLSearchParams(suche);
    for (const name of ['frage', 'sicht', 'nur']) naechste.delete(name);
    if (neu !== null && neu !== 'lage') naechste.set('frage', neu);
    const pathname = neu === 'lage' ? lagemeldungenPfad(einsatzId) : meldungenPfad(einsatzId);
    // Wie jeder Filter ersetzt sie den Eintrag: „Zurück“ führt von der Seite, nicht durch die Fragen.
    navigate(
      { pathname, search: `${naechste}` },
      { replace: true, state: keepPlatzStand(location) },
    );
  };

  return {
    frage,
    setFrage,
    eingrenzung,
    clearEingrenzung: () =>
      aendere((p) => {
        p.delete('nur');
        p.delete('richtung');
      }),
    platz,
    /** Die Seite ohne Akte, mit ihren Filtern. */
    grund,
    /** Öffnet es im Platz. `ersetzt`: an der Stelle dessen, was offen ist, auch im Verlauf. */
    open: (ziel: Ziel, optionen?: { ersetzt: boolean }) =>
      platz.open(`?${toAngabe(ziel)}`, optionen),
    /** Die Adresse, unter der es mit den Filtern von jetzt aufgeht. */
    adresseVon: (ziel: Ziel) => `${grund}${ohneAkte.size > 0 ? '&' : '?'}${toAngabe(ziel)}`,
    /** `id` aus `?meldung=`; `null` auch, wenn dort keine Nummer steht. */
    meldungId,
    hasMeldung,
    eingangId,
    /** Was offen ist; `null`: nur die Liste. */
    offen:
      meldungId !== null
        ? meldungZiel(meldungId)
        : eingangId !== null
          ? eingangZiel(eingangId)
          : null,
  };
}
