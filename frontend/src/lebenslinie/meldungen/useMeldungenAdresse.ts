import { createPath, useLocation, useNavigate, useSearchParams } from 'react-router';
import { HERKUNFT_ERLAUBT, ORT_ERLAUBT, type LageFilter } from '../../lagemeldungen/zeitachse';
import {
  lagemeldungenPfad,
  MELDUNGEN_NUR_ERLAUBT,
  meldungenPfad,
  OFFEN_ABGESCHLOSSEN_ERLAUBT,
  parseLageZeitraum,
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

/** Was die Haupttaste anlegt. Nur in der Sicht „Lage“ ist es gleich eine Lagemeldung. */
export type ErfassenArt = 'meldung' | 'lagemeldung';
const ERFASSEN_ERLAUBT: Record<ErfassenArt, true> = { meldung: true, lagemeldung: true };

const FRAGE_ERLAUBT: Record<Exclude<FrageKey, 'lage'>, true> = {
  neu: true,
  ohne_bearbeiter: true,
  in_arbeit: true,
  erledigt: true,
};

/** Was im Platz offen ist; höchstens eines davon gilt, in dieser Folge. */
export const PLATZ_ANGABEN = ['erfassen', 'meldung', 'eingang'] as const;

/** Grenzt nur die Sicht „Lage“ ein und geht mit ihr. */
const LAGE_ANGABEN = ['von', 'bis', 'ort', 'herkunft'] as const;

const FILTER_ANGABEN = {
  frage: ['frage', 'sicht'],
  nur: ['nur'],
  richtung: ['richtung'],
  lage: LAGE_ANGABEN,
} as const;

/**
 * Was die Seite aus ihrer Adresse liest: die Frage, was ein Link eingrenzt, und was im Platz offen ist,
 * eine Meldung, ein Eingang (`?eingang=`) oder das Formular (`?erfassen=`).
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

  const [lageOrt] = useAdressWert('ort', ORT_ERLAUBT, 'alle');
  const [herkunft] = useAdressWert('herkunft', HERKUNFT_ERLAUBT, 'alle');
  const lageFilter: LageFilter = {
    ...parseLageZeitraum(suche),
    ort: lageOrt,
    herkunft,
    suche: '',
  };

  const ohneAkte = new URLSearchParams(suche);
  for (const name of PLATZ_ANGABEN) ohneAkte.delete(name);
  const grund = createPath({ pathname: location.pathname, search: `${ohneAkte}` });
  const platz = usePlatzAdresse(grund);
  const [erfassen = null] = useAdressWahl('erfassen', ERFASSEN_ERLAUBT);
  const hasMeldung = erfassen === null && suche.has('meldung');
  const meldungId = hasMeldung ? (parseRouteId(suche.get('meldung') ?? undefined) ?? null) : null;
  const eingangId =
    erfassen !== null || hasMeldung
      ? null
      : (parseRouteId(suche.get('eingang') ?? undefined) ?? null);

  const setFrage = (neu: FrageKey | null) => {
    const naechste = new URLSearchParams(suche);
    for (const name of ['frage', 'sicht', 'nur', ...LAGE_ANGABEN]) naechste.delete(name);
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
        for (const name of ['nur', 'richtung', ...LAGE_ANGABEN]) p.delete(name);
      }),
    /** Hebt auf, was eine neue Meldung verbirgt. */
    clearFilter: (was: readonly ('frage' | 'nur' | 'richtung' | 'lage')[]) =>
      aendere((p) => {
        for (const teil of was) for (const name of FILTER_ANGABEN[teil]) p.delete(name);
      }),
    lageFilter,
    /** Ändert die genannten Angaben, die übrigen bleiben. */
    setLageFilter: (neu: Partial<Record<(typeof LAGE_ANGABEN)[number], string | undefined>>) =>
      aendere((p) => {
        for (const name of LAGE_ANGABEN) {
          if (!(name in neu)) continue;
          const wert = neu[name];
          if (wert && wert !== 'alle') p.set(name, wert);
          else p.delete(name);
        }
      }),
    platz,
    /** Die Seite ohne Akte, mit ihren Filtern. */
    grund,
    /** Öffnet es im Platz. `ersetzt`: an der Stelle dessen, was offen ist, auch im Verlauf. */
    open: (ziel: Ziel, optionen?: { ersetzt: boolean }) =>
      platz.open(`?${toAngabe(ziel)}`, optionen),
    /**
     * Woran der Rahmen eine Ablehnung hängt und wohin ihr „Öffnen“ führt. Ohne Filter: Sonst fände sie nach
     * einem Wechsel nicht mehr zu ihrer Akte. Steht die Seite noch, behält sie ihre Filter (`akteAuf`).
     */
    adresseVon: (ziel: Ziel) => `${location.pathname}?${toAngabe(ziel)}`,
    /** Das offene Formular. */
    erfassen,
    /** Öffnet es, statt dessen, was offen ist: „Zurück“ führt dann zur Liste. */
    openErfassen: (art: ErfassenArt) =>
      platz.open(`?erfassen=${art}`, {
        ersetzt: erfassen !== null || hasMeldung || eingangId !== null,
      }),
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

export type MeldungenAdresse = ReturnType<typeof useMeldungenAdresse>;
