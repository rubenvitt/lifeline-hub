import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import {
  einheitZeilen,
  OHNE_EINHEIT_SCHLUESSEL,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../../kraefte/meldebildRaster';
import { AUSFALL, DIENST, type FrageSchluessel, type FrageWert } from '../../kraefte/tafel/fragen';
import { mangelTexte } from './kraefteText';

/** Eine Zeile über der Tafel: was offen ist, und worum es geht. */
export interface OffeneSache {
  art: 'rueckmeldung' | 'eintreffen' | 'abloesung' | 'ausfall';
  /** Die Einheit, beim Eintreffen die Nachforderung; `null` für „Nicht eingeteilt“. */
  id: number | null;
  /** `handeln` trägt nur, was jetzt fällig ist; Erwartetes bleibt ruhig, bis seine Zeit um ist. */
  stand: 'handeln' | 'beachten' | 'ruhig';
  wort: string;
  text: string;
}

interface Eingabe {
  fragen: Record<FrageSchluessel, FrageWert>;
  raster: readonly RasterZeile[];
  rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>;
  /** Frist der ersten Rückmeldung je Einheit, ab dem Eintreffen. */
  fristen: ReadonlyMap<number, { faellig_at: string }>;
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  kurznamen: ReadonlyMap<string, string>;
  erwartet: readonly ErwarteteZeile[];
  zeit: (utc: string) => string;
}

/** Mit der Zeit, nach der sortiert wird; ohne steht die Sache hinten. */
interface MitZeit {
  um: string | null;
  sache: OffeneSache;
}

const nachZeit = (a: MitZeit, b: MitZeit) =>
  a.um === b.um ? 0 : a.um === null ? 1 : b.um === null ? -1 : a.um < b.um ? -1 : 1;

/** Bis so viele ausgefallene Fahrzeuge nennt die Zeile mit Namen; danach stehen sie nur im Block. */
const NAMEN_BIS = 3;

/**
 * Was offen ist, in der Folge, in der es drängt: überfällig, dann Ablösung und Ausfall, dann was noch
 * kommt. Wer betroffen ist, kommt allein aus den Fragen, damit Zeilen und Zahlen dasselbe sagen.
 */
export function zuerstZeilen({
  fragen,
  raster,
  rueckmeldung,
  fristen,
  hinweise,
  kurznamen,
  erwartet,
  zeit,
}: Eingabe): OffeneSache[] {
  const alle = einheitZeilen(raster);
  const betroffene = (frage: FrageSchluessel) =>
    alle.flatMap((z) =>
      z.einheitId !== null && fragen[frage].einheitIds.has(z.einheitId)
        ? [{ zeile: z, id: z.einheitId }]
        : [],
    );
  const mangel = (zeile: RasterZeile, passt: (art: Hinweis['art']) => boolean) =>
    mangelTexte(
      zeile,
      (hinweise.get(zeile.key) ?? []).filter((h) => passt(h.art)),
      kurznamen,
    );
  // Die Frage zählt die Einheit einmal; wie viel an ihr fehlt, steht hier.
  const ausfallText = (zeile: RasterZeile): string => {
    const fahrzeuge = mangel(zeile, (art) => art === 'ausfall_fahrzeug');
    const uebrige = mangel(zeile, (art) => AUSFALL.has(art) && art !== 'ausfall_fahrzeug');
    const namen = fahrzeuge.map((text) => text.replace(/ nicht einsatzbereit$/, '')).join(', ');
    const menge = `${fahrzeuge.length} Fahrzeuge ausgefallen`;
    return [
      ...(fahrzeuge.length < 2
        ? fahrzeuge
        : [fahrzeuge.length > NAMEN_BIS ? menge : `${menge} (${namen})`]),
      ...uebrige,
    ].join(', ');
  };

  const meldungen = betroffene('rueckmeldung').map(({ zeile, id }): MitZeit => {
    const r = rueckmeldung.get(zeile.key);
    const um = r?.letzte?.faellig_at ?? fristen.get(id)?.faellig_at ?? null;
    const art = 'rueckmeldung';
    if (r?.zustand !== 'ueberfaellig') {
      const text = `${zeile.bezeichnung}, erste Rückmeldung${um ? ` bis ${zeit(um)}` : ''}`;
      return { um, sache: { art, id, stand: 'ruhig', wort: 'erwartet', text } };
    }
    const seit = r.letzte ? `seit ${zeit(r.letzte.ereigniszeit)} nicht` : 'noch nicht';
    const text = `${zeile.bezeichnung} hat sich ${seit} gemeldet${um ? `, fällig seit ${zeit(um)}` : ''}`;
    return { um, sache: { art, id, stand: 'handeln', wort: 'überfällig', text } };
  });

  const kommende = erwartet
    .filter((z) => fragen.erwartet.nachforderungIds.has(z.nachforderung.id))
    .map((z): MitZeit => {
      const um = z.eintreffen;
      const wann = um === null ? 'Zeit offen' : `um ${zeit(um)}`;
      const sache: OffeneSache = {
        art: 'eintreffen',
        id: z.nachforderung.id,
        stand: z.ueberfaellig ? 'handeln' : 'ruhig',
        wort: z.ueberfaellig ? 'überfällig' : 'erwartet',
        text: [z.titel, ...z.wer, z.ueberfaellig ? `erwartet ${wann}` : wann].join(', '),
      };
      return { um, sache };
    });

  const abloesungen = betroffene('abloesung').map(({ zeile, id }): OffeneSache => ({
    art: 'abloesung',
    id,
    stand: 'beachten',
    wort: 'Ablösung fällig',
    text: `${zeile.bezeichnung}: ${mangel(zeile, (art) => DIENST.has(art)).join(', ')}`,
  }));

  const ausfall = (id: number | null, name: string, mittel: string): OffeneSache => ({
    art: 'ausfall',
    id,
    stand: 'beachten',
    wort: 'Ausfall',
    text: mittel ? `${name}: ${mittel}` : `${name} nicht einsatzbereit`,
  });
  const ausfaelle = betroffene('ausfall').map(({ zeile, id }) =>
    ausfall(id, zeile.bezeichnung, ausfallText(zeile)),
  );
  const ohneEinheit = alle.find((z) => z.key === OHNE_EINHEIT_SCHLUESSEL);
  if (ohneEinheit && fragen.ausfall.mittelKeys.size > 0)
    ausfaelle.push(ausfall(null, 'Nicht eingeteilt', ausfallText(ohneEinheit)));

  const zeitliche = [...kommende, ...meldungen].sort(nachZeit).map((z) => z.sache);
  const nachStand = (stand: OffeneSache['stand']) => zeitliche.filter((s) => s.stand === stand);
  return [...nachStand('handeln'), ...abloesungen, ...ausfaelle, ...nachStand('ruhig')];
}
