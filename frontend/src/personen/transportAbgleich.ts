import type { TransportEingabe, TransportErwartetEingabe } from '../api/einsatzPerson';
import type { Person } from '../api/types';
import { FACHRICHTUNG_WORT, TRANSPORT_ART_WORT } from './personMeta';
import { isPzcDringlichkeit, PZC_DRINGLICHKEIT_WORT } from './pzc';

/**
 * Abgleich je Angabe beim Transportstand (LLH-2744, Entwurf `/mnt/project-files/LLH-2744/`):
 * „Transport festlegen“ und „Ziel eintragen“ senden einen vollen Stand und dazu den Stand beim
 * Öffnen als `erwartet`. Der Server übernimmt jede Angabe, die die Oberfläche nicht geändert hat,
 * aus dem aktuellen Stand; ändern zwei dieselbe Angabe, antwortet er 409. Die Angaben hier sind
 * dieselben wie am Server (`transport_repo::abgleichen`).
 */

type Stand = TransportErwartetEingabe;

/** Was der Abgleich von einer Person liest. */
export type TransportCache = Pick<
  Person,
  | 'transport_prioritaet'
  | 'transport_art'
  | 'transport_fachrichtung'
  | 'transport_pzc_indikation'
  | 'transport_pzc_liste'
  | 'transport_pzc_dringlichkeit'
  | 'transport_pzc_dringlichkeit_aus_sk'
  | 'transport_zielklinik'
>;

/** Der aktuelle Stand einer Person in Wire-Form: das `erwartet` beim Öffnen. */
export function transportErwartet(p: TransportCache): TransportErwartetEingabe {
  const indikation = p.transport_pzc_indikation ?? null;
  const dringlichkeit = isPzcDringlichkeit(p.transport_pzc_dringlichkeit)
    ? p.transport_pzc_dringlichkeit
    : null;
  return {
    prioritaet: p.transport_prioritaet ?? null,
    art: p.transport_art ?? null,
    fachrichtung: p.transport_fachrichtung ?? null,
    pzc_indikation: indikation,
    pzc_liste: indikation != null ? (p.transport_pzc_liste ?? null) : null,
    pzc_dringlichkeit: dringlichkeit,
    pzc_dringlichkeit_aus_sk:
      dringlichkeit != null && p.transport_pzc_dringlichkeit_aus_sk === true,
    zielklinik: p.transport_zielklinik?.trim() || null,
  };
}

function stand(e: TransportErwartetEingabe | TransportEingabe): Stand {
  const indikation = e.pzc_indikation ?? null;
  const dringlichkeit = e.pzc_dringlichkeit ?? null;
  return {
    prioritaet: e.prioritaet ?? null,
    art: e.art ?? null,
    fachrichtung: e.fachrichtung ?? null,
    pzc_indikation: indikation,
    pzc_liste: indikation != null ? (e.pzc_liste ?? null) : null,
    pzc_dringlichkeit: dringlichkeit,
    pzc_dringlichkeit_aus_sk: dringlichkeit != null && e.pzc_dringlichkeit_aus_sk === true,
    zielklinik: e.zielklinik?.trim() || null,
  };
}

interface Angabe {
  etikett: string;
  felder: readonly (keyof Stand)[];
  text: (s: Stand) => string | null;
}

/** Die Angaben in der Folge des Paneels; jede ändert eine Oberfläche für sich. */
const ANGABEN: readonly Angabe[] = [
  { etikett: 'Priorität', felder: ['prioritaet'], text: (s) => s.prioritaet },
  {
    etikett: 'Art',
    felder: ['art'],
    text: (s) => (s.art ? TRANSPORT_ART_WORT[s.art] : null),
  },
  {
    etikett: 'Fachrichtung',
    felder: ['fachrichtung'],
    text: (s) => (s.fachrichtung ? FACHRICHTUNG_WORT[s.fachrichtung] : null),
  },
  {
    etikett: 'Indikation',
    felder: ['pzc_indikation', 'pzc_liste'],
    text: (s) => s.pzc_indikation,
  },
  {
    etikett: 'Dringlichkeit',
    felder: ['pzc_dringlichkeit', 'pzc_dringlichkeit_aus_sk'],
    text: (s) =>
      s.pzc_dringlichkeit != null
        ? `${s.pzc_dringlichkeit} ${PZC_DRINGLICHKEIT_WORT[s.pzc_dringlichkeit]}`
        : null,
  },
  { etikett: 'Zielklinik', felder: ['zielklinik'], text: (s) => s.zielklinik },
];

function uebernimm<K extends keyof Stand>(ziel: Stand, quelle: Stand, feld: K) {
  ziel[feld] = quelle[feld];
}

const gleich = (a: Stand, b: Stand, angabe: Angabe) => angabe.felder.every((f) => a[f] === b[f]);

/**
 * Die Angaben, um die gestritten wird: selbst geändert, und am Server steht inzwischen ein
 * anderer Wert als beim Öffnen und als der eigene. Leer heißt: kein Streit um eine Angabe (ein
 * 409 hat dann einen anderen Grund).
 */
export function strittigeAngaben(
  eingabe: TransportEingabe,
  erwartet: TransportErwartetEingabe,
  frisch: TransportErwartetEingabe,
): { etikett: string; anzeige: string | null }[] {
  const [g, e, a] = [stand(eingabe), stand(erwartet), stand(frisch)];
  return ANGABEN.filter((x) => !gleich(g, e, x) && !gleich(a, e, x) && !gleich(a, g, x)).map(
    (x) => ({ etikett: x.etikett, anzeige: x.text(a) }),
  );
}

/** „Priorität sofort · Zielklinik ohne Angabe“: die Angaben für die Rückfrage. */
export function strittigText(strittig: readonly { etikett: string; anzeige: string | null }[]) {
  return strittig.map((s) => `${s.etikett} ${s.anzeige ?? 'ohne Angabe'}`).join(' · ');
}

/**
 * „Meine Änderung übernehmen“: der Stand neu aufgesetzt auf den frischen. Was die Oberfläche
 * nicht geändert hat, nimmt den frischen Wert, und `erwartet` ist der frische Stand. So gilt die
 * eigene Änderung, ohne die übrigen Angaben des anderen zurückzusetzen.
 */
export function aufFrischenStand(
  eingabe: TransportEingabe,
  erwartet: TransportErwartetEingabe,
  frisch: TransportErwartetEingabe,
): TransportEingabe {
  const [g, e, a] = [stand(eingabe), stand(erwartet), stand(frisch)];
  const neu: Stand = { ...g };
  for (const x of ANGABEN) {
    if (!gleich(g, e, x)) continue;
    for (const f of x.felder) uebernimm(neu, a, f);
  }
  const { pzc_indikation, pzc_liste, pzc_dringlichkeit, pzc_dringlichkeit_aus_sk, zielklinik } =
    neu;
  const rest: TransportEingabe = { ...eingabe };
  for (const f of ANGABEN.flatMap((x) => x.felder)) delete (rest as Partial<Stand>)[f];
  return {
    ...rest,
    prioritaet: neu.prioritaet,
    art: neu.art,
    fachrichtung: neu.fachrichtung,
    // Dieselbe Form wie `transportEingabe`: ohne PZC und ohne Zielklinik fehlen die Felder.
    ...(pzc_indikation != null || pzc_dringlichkeit != null
      ? { pzc_indikation, pzc_liste, pzc_dringlichkeit, pzc_dringlichkeit_aus_sk }
      : {}),
    ...(zielklinik ? { zielklinik } : {}),
    erwartet: frisch,
  };
}
