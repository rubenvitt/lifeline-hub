import { useEffect } from 'react';
import { createPath, useLocation, useNavigate, useSearchParams } from 'react-router';
import { istEmpfaengerFilter } from '../../auftraege/empfaengerFilterKern';
import {
  auftraegePfad,
  AUFTRAEGE_NUR_ERLAUBT,
  parseRouteId,
  RICHTUNG_ERLAUBT,
} from '../../routing/deeplinks';
import { keepPlatzStand, usePlatzAdresse } from '../../routing/platzAdresse';
import { liesErlaubt, useAdressSuche } from '../../routing/useAdressWert';
import { useAdressAenderung } from '../../routing/useLinkAuftrag';
import { toNeueAngaben } from './auftraegeWeiche';
import type { Eingrenzung, FrageKey, Verbirgt } from './fragen';
import { auftragZiel, befehlZiel, type Ziel } from './gruppen';

const FRAGE_ERLAUBT: Record<FrageKey, true> = {
  auftrag_fehlt: true,
  quittung: true,
  abnahme: true,
  laeuft: true,
  entwurf: true,
  abgeschlossen: true,
};
const ART_ERLAUBT = { befehle: true } as const;

/** „Neuer Auftrag“: frei oder aus einer Sofortmeldung. */
export type Erteilen = 'frei' | number;

/** Was im Platz steht: ein Formular, ein Auftrag oder ein Befehl. Steht mehr als eins in der Adresse, gilt das erste. */
export const PLATZ_ANGABEN = ['erteilen', 'entwerfen', 'auftrag', 'befehl'] as const;

/** Unter welchen Namen ein Teil des Filters in der Adresse steht. */
const FILTER_ANGABE: Record<Exclude<Verbirgt, 'suche'>, string> = {
  frage: 'frage',
  nur: 'nur',
  empf: 'empf',
  richtung: 'richtung',
  art: 'art',
};

/**
 * Was die Seite aus ihrer Adresse liest: die Frage, die Suche, was ein Link eingrenzt und was offen
 * ist. Eine Adresse der alten Seite gilt sofort und wird umgeschrieben (`toNeueAngaben`).
 */
export function useAuftraegeAdresse(einsatzId: number) {
  const location = useLocation();
  const navigate = useNavigate();
  const [roh] = useSearchParams();
  const aendere = useAdressAenderung();
  const [suchtext, setSuchtext] = useAdressSuche();

  const suche = new URLSearchParams(roh);
  toNeueAngaben(suche);
  const isAlt = `${suche}` !== `${roh}`;
  // Als Effekt danach: Beim ersten Bild nimmt der Router noch keinen Wechsel an.
  useEffect(() => {
    if (isAlt) aendere(toNeueAngaben);
  }, [isAlt, aendere]);

  const frage = liesErlaubt(suche, 'frage', FRAGE_ERLAUBT) ?? null;
  const empf = suche.get('empf');
  const eingrenzung: Eingrenzung = {
    // `?nur=` meint, was jetzt zu tun ist: Abgeschlossenes ist nie überfällig.
    nur: frage === 'abgeschlossen' ? undefined : liesErlaubt(suche, 'nur', AUFTRAEGE_NUR_ERLAUBT),
    empf: empf && istEmpfaengerFilter(empf) ? empf : undefined,
    richtung: liesErlaubt(suche, 'richtung', RICHTUNG_ERLAUBT) ?? 'alle',
    isNurBefehle: liesErlaubt(suche, 'art', ART_ERLAUBT) !== undefined,
  };

  const ohneAkte = new URLSearchParams(suche);
  for (const name of PLATZ_ANGABEN) ohneAkte.delete(name);
  const grund = createPath({ pathname: location.pathname, search: `${ohneAkte}` });
  const platz = usePlatzAdresse(grund);
  const readId = (name: (typeof PLATZ_ANGABEN)[number]) =>
    parseRouteId(suche.get(name) ?? undefined) ?? null;
  const erteilen: Erteilen | null = suche.get('erteilen') === 'frei' ? 'frei' : readId('erteilen');
  /** „Neuer Befehl“. */
  const isEntwerfen = erteilen === null && suche.get('entwerfen') === '1';
  const isFormular = erteilen !== null || isEntwerfen;
  const hasAuftrag = !isFormular && suche.has('auftrag');
  const hasBefehl = !isFormular && !hasAuftrag && suche.has('befehl');
  /** Ein Formular steht statt dessen da, was offen ist: „Zurück“ führt dann zur Liste. */
  const openFormular = (angabe: string) =>
    platz.open(angabe, { ersetzt: isFormular || hasAuftrag || hasBefehl });
  const auftragId = hasAuftrag ? readId('auftrag') : null;
  const befehlId = hasBefehl ? readId('befehl') : null;

  return {
    frage,
    /** Eine neue Frage hebt „nur überfällige“ auf: Ihre Zahl meint alle. */
    setFrage: (neu: FrageKey | null) => {
      const naechste = new URLSearchParams(suche);
      for (const name of ['frage', 'nur']) naechste.delete(name);
      if (neu !== null) naechste.set('frage', neu);
      // Wie jeder Filter ersetzt sie den Eintrag: „Zurück“ führt von der Seite, nicht durch die Fragen.
      navigate(
        { pathname: auftraegePfad(einsatzId), search: `${naechste}` },
        { replace: true, state: keepPlatzStand(location) },
      );
    },
    suchtext,
    setSuchtext,
    /** Der Suchbegriff, wie er in der Adresse steht, also erst nach einer Pause beim Tippen. */
    begriff: suche.get('q') ?? '',
    eingrenzung,
    clearEingrenzung: () =>
      aendere((p) => {
        for (const name of ['nur', 'empf', 'richtung', 'art']) p.delete(name);
      }),
    /** Hebt auf, was einen neuen Auftrag verbirgt. */
    clearFilter: (was: readonly Exclude<Verbirgt, 'suche'>[]) =>
      aendere((p) => {
        for (const teil of was) p.delete(FILTER_ANGABE[teil]);
      }),
    platz,
    /** Öffnet ihn im Platz. */
    openAuftrag: (id: number, wie?: Parameters<typeof platz.open>[1]) =>
      platz.open(`?auftrag=${id}`, wie),
    openBefehl: (id: number, wie?: Parameters<typeof platz.open>[1]) =>
      platz.open(`?befehl=${id}`, wie),
    erteilen,
    openErteilen: (woraus: Erteilen) => openFormular(`?erteilen=${woraus}`),
    isEntwerfen,
    openEntwerfen: () => openFormular('?entwerfen=1'),
    /** `id` aus `?auftrag=`; `null` auch, wenn dort keine Nummer steht. */
    auftragId,
    hasAuftrag,
    befehlId,
    hasBefehl,
    /** Die Zeile, die gemeint ist; `null`: nur die Liste. */
    offen: ((): Ziel | null => {
      if (auftragId !== null) return auftragZiel(auftragId);
      return befehlId !== null ? befehlZiel(befehlId) : null;
    })(),
  };
}

export type AuftraegeAdresse = ReturnType<typeof useAuftraegeAdresse>;
