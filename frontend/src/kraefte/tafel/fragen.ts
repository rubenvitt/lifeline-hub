import type { AbrufZustand } from '../../api/abrufZustand';
import { dauer } from '../../anzeige/dauer';
import type { EinsatzPersonal, StatusKategorie } from '../../api/types';
import {
  einheitZeilen,
  OHNE_EINHEIT_SCHLUESSEL,
  type RasterZeile,
  type RueckmeldungAnzeige,
} from '../meldebildRaster';
import { istFrei } from '../meldebild/einheitenliste';
import type { Hinweis } from '../meldebild/hinweise';
import type { ErwarteteZeile } from '../erwartet';
import { restMenge } from '../zulauf';

/**
 * Die Fragezeile der Seite „Kräfte“ (LLH-2540, Entwurf LLH-2294): sechs Fragen der Führung mit Zahl
 * und Wort, dazu je Frage die Treffermengen. Ob die Seite Treffer hervorhebt (Tafel) oder filtert
 * (Ansicht „Personen“, LLH-2543), entscheidet der Aufrufer. Rein; die Zahlen kommen aus denselben
 * Kernen wie die Hinweise der Karten (`hinweiseDerEinheit`, `buildEinstufungen` über die Hinweise,
 * `erwarteteNachforderungen`), damit Zahl und Tafel nie auseinanderlaufen.
 *
 * Eine unbekannte Zahl ist nie 0 (LLH-1462): ohne lesbare Quelle steht der Zustand `gesperrt`,
 * `laden` oder `fehler`, die Treffermengen sind dann leer.
 */
export type FrageSchluessel =
  'da' | 'frei' | 'ohne_auftrag' | 'rueckmeldung' | 'abloesung' | 'ausfall' | 'erwartet';

/** Die sechs Fragen der alten Seite; die neue hat ihre eigene Liste (`lebenslinie/kraefte`). */
export const FRAGEN: readonly FrageSchluessel[] = [
  'da',
  'frei',
  'rueckmeldung',
  'abloesung',
  'ausfall',
  'erwartet',
];

export const FRAGE_WORT: Record<FrageSchluessel, string> = {
  da: 'Wer ist da',
  frei: 'Wer ist frei',
  ohne_auftrag: 'Ohne Auftrag',
  rueckmeldung: 'Ohne Rückmeldung',
  abloesung: 'Ablösung fällig',
  ausfall: 'Ausfall',
  erwartet: 'Erwartet',
};

/** Ton der Zahl im Zustand `daten`, nur wenn sie nicht 0 ist. */
export type FrageTon = 'neutral' | 'normal' | 'achtung' | 'alarm';

export interface FrageTreffer {
  einheitIds: ReadonlySet<number>;
  personalIds: ReadonlySet<number>;
  nachforderungIds: ReadonlySet<number>;
  /**
   * Mittel ohne Einheit (`ef-`, `ep-`, `em-<id>`), deren Hinweis unter „Nicht eingeteilt“ trifft
   * (LLH-2460); sie haben keine Karte, die hervorgehoben werden könnte.
   */
  mittelKeys: ReadonlySet<string>;
}

export interface FrageWert extends FrageTreffer {
  zustand: AbrufZustand;
  /** Kurzgrund im Zustand `gesperrt` („Meldungen nicht freigegeben“). */
  grund: string | null;
  zahl: number | null;
  /** Die Zahl, wie sie dasteht („+2“ beim Erwarteten). */
  zahlText: string | null;
  /** Wer oder was, kurz: „1 Einheit · 1 Person“, „Logistiktrupp, 40 min“. */
  zusatz: string | null;
  ton: FrageTon;
}

export type PersonQuelle = Pick<EinsatzPersonal, 'id' | 'einheit_id'> & {
  status_kategorie?: StatusKategorie | null;
};

export interface FragenEingabe {
  /** Das ungefilterte Raster der Seite. */
  raster: readonly RasterZeile[];
  einheitenZustand: AbrufZustand;
  personal: { zustand: AbrufZustand; liste: readonly PersonQuelle[] };
  rueckmeldung: { zustand: AbrufZustand; jeZeile: ReadonlyMap<string, RueckmeldungAnzeige> };
  /** Hinweise je Einheitenschlüssel über das ungefilterte Raster (mit Einstufung). */
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  /** Perioden und Grenzwerte der Einheiten (`buildEinstufungen`). */
  dienstZustand: AbrufZustand;
  erwartet: { zustand: AbrufZustand; zeilen: readonly ErwarteteZeile[] };
  /** Der Auftrag je Einheit steht im Raster; ohne lesbare Aufträge fehlt er dort bei jeder. */
  auftraegeZustand: AbrufZustand;
  /** Uhrzeit des erwarteten Eintreffens, in der Zeitdarstellung der Seite. */
  zeit: (utc: string) => string;
}

const LEER: FrageTreffer = {
  einheitIds: new Set(),
  personalIds: new Set(),
  nachforderungIds: new Set(),
  mittelKeys: new Set(),
};

function ohneDaten(zustand: AbrufZustand, quelle: string): FrageWert {
  return {
    ...LEER,
    zustand,
    grund: zustand === 'gesperrt' ? `${quelle} nicht freigegeben` : null,
    zahl: null,
    zahlText: null,
    zusatz: null,
    ton: 'neutral',
  };
}

function wert(
  zahl: number,
  zusatz: string | null,
  ton: FrageTon,
  treffer: Partial<FrageTreffer>,
  zahlText = String(zahl),
): FrageWert {
  return {
    ...LEER,
    ...treffer,
    zustand: 'daten',
    grund: null,
    zahl,
    zahlText,
    zusatz: zahl > 0 ? zusatz : null,
    ton: zahl > 0 ? ton : 'neutral',
  };
}

function anzahl(n: number, eins: string, mehr: string): string {
  return `${n} ${n === 1 ? eins : mehr}`;
}

/** „Logistiktrupp“, bei mehreren „Logistiktrupp +1“. */
function ersterUndRest(namen: readonly string[], anhang = ''): string | null {
  if (namen.length === 0) return null;
  const rest = namen.length > 1 ? ` +${namen.length - 1}` : '';
  return `${namen[0]}${anhang}${rest}`;
}

/** Hinweise, die die Frage „Ablösung fällig“ zählt. */
export const DIENST: ReadonlySet<Hinweis['art']> = new Set(['dienst_zu_lang', 'ruhe_zu_kurz']);
/**
 * Hinweise, die die Frage „Ausfall“ zählt: Fahrzeuge, Personen und Material (LLH-2609). Der
 * Material-Hinweis entsteht nur bei Ausfall (`hinweiseDerEinheit`), einer je Posten, wie der
 * Überblick „n Ausfall Material“ zählt (`materialAusfall`).
 */
export const AUSFALL: ReadonlySet<Hinweis['art']> = new Set([
  'ausfall_fahrzeug',
  'ausfall_person',
  'material',
]);

/** Das Mittel eines Ausfall-Hinweises ohne Zustandswort: „KTW 85-2“, „Trage“. */
function ausfallMittel(h: Hinweis): string {
  if (h.art === 'material') {
    const ohne = h.text.replace(/^Material: /, '');
    const komma = ohne.lastIndexOf(', ');
    return komma > 0 ? ohne.slice(0, komma) : ohne;
  }
  return h.text.replace(/ (nicht einsatzbereit|ausgefallen)$/, '');
}

export function werteFragen(e: FragenEingabe): Record<FrageSchluessel, FrageWert> {
  const einheiten = einheitZeilen(e.raster).filter(
    (z): z is RasterZeile & { einheitId: number } => z.einheitId != null,
  );
  const alleIds = new Set(einheiten.map((z) => z.einheitId));
  const personalDa = e.personal.zustand === 'daten';

  const da = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    if (!personalDa) {
      return wert(einheiten.length, anzahl(einheiten.length, 'Einheit', 'Einheiten'), 'neutral', {
        einheitIds: alleIds,
      });
    }
    const n = e.personal.liste.length;
    return wert(
      n,
      `${n === 1 ? 'Person' : 'Personen'} in ${anzahl(einheiten.length, 'Einheit', 'Einheiten')}`,
      'neutral',
      { einheitIds: alleIds, personalIds: new Set(e.personal.liste.map((p) => p.id)) },
    );
  };

  const frei = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    const ids = new Set(einheiten.filter(istFrei).map((z) => z.einheitId));
    const personen = personalDa
      ? e.personal.liste.filter(
          (p) => p.einheit_id == null && p.status_kategorie !== 'nicht_verfuegbar',
        )
      : [];
    const teile = [
      ids.size > 0 ? anzahl(ids.size, 'Einheit', 'Einheiten') : null,
      personen.length > 0 ? anzahl(personen.length, 'Person', 'Personen') : null,
    ].filter(Boolean);
    return wert(ids.size + personen.length, teile.join(' · '), 'normal', {
      einheitIds: ids,
      personalIds: new Set(personen.map((p) => p.id)),
    });
  };

  const ohneAuftrag = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    if (e.auftraegeZustand !== 'daten') return ohneDaten(e.auftraegeZustand, 'Aufträge');
    const betroffen = einheiten.filter((z) => z.auftrag == null);
    return wert(betroffen.length, ersterUndRest(betroffen.map((z) => z.bezeichnung)), 'neutral', {
      einheitIds: new Set(betroffen.map((z) => z.einheitId)),
    });
  };

  const rueckmeldung = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    if (e.rueckmeldung.zustand !== 'daten') return ohneDaten(e.rueckmeldung.zustand, 'Meldungen');
    const betroffen = einheiten.filter((z) => {
      const r = e.rueckmeldung.jeZeile.get(z.key);
      return r?.zustand === 'keine' || r?.zustand === 'ueberfaellig';
    });
    const erste = betroffen[0];
    const seit = erste ? e.rueckmeldung.jeZeile.get(erste.key)?.seitMin : null;
    return wert(
      betroffen.length,
      ersterUndRest(
        betroffen.map((z) => z.bezeichnung),
        seit != null ? `, ${dauer(seit, { tage: true })}` : '',
      ),
      'alarm',
      { einheitIds: new Set(betroffen.map((z) => z.einheitId)) },
    );
  };

  const abloesung = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    if (e.dienstZustand !== 'daten') return ohneDaten(e.dienstZustand, 'Dienstzeiten');
    const betroffen = einheiten.filter((z) =>
      (e.hinweise.get(z.key) ?? []).some((h) => DIENST.has(h.art)),
    );
    return wert(betroffen.length, ersterUndRest(betroffen.map((z) => z.bezeichnung)), 'achtung', {
      einheitIds: new Set(betroffen.map((z) => z.einheitId)),
    });
  };

  const ausfall = (): FrageWert => {
    if (e.einheitenZustand !== 'daten') return ohneDaten(e.einheitenZustand, 'Einheiten');
    const mittel: string[] = [];
    const ids = new Set<number>();
    const personen = new Set<number>();
    for (const z of einheiten) {
      const hinweise = (e.hinweise.get(z.key) ?? []).filter((h) => AUSFALL.has(h.art));
      for (const h of hinweise) {
        mittel.push(ausfallMittel(h));
        ids.add(z.einheitId);
        if (h.art === 'ausfall_person' && h.mittelKey?.startsWith('ep-')) {
          personen.add(Number(h.mittelKey.slice(3)));
        }
      }
      // Eine Einheit ohne Fahrzeug meldet „nicht einsatzbereit“ nur über ihren Status; ihr
      // Materialausfall ersetzt diesen Grund nicht.
      const mittelAusfall = hinweise.some((h) => h.art !== 'material');
      if (!mittelAusfall && z.einheitStatus?.kategorie === 'nicht_verfuegbar') {
        mittel.push(z.bezeichnung);
        ids.add(z.einheitId);
      }
    }
    // Mittel ohne Einheit (LLH-2460, Material seit LLH-2609): der Überblick zählt ihren Ausfall in
    // „Ohne Abschnitt“ und die Alarmzeile nennt „Ohne Einheit“; die Tafel trifft ihre Hinweise unter
    // „Nicht eingeteilt“.
    const mittelKeys = new Set<string>();
    for (const h of e.hinweise.get(OHNE_EINHEIT_SCHLUESSEL) ?? []) {
      if (!AUSFALL.has(h.art) || h.mittelKey == null) continue;
      mittel.push(ausfallMittel(h));
      mittelKeys.add(h.mittelKey);
      if (h.mittelKey.startsWith('ep-')) personen.add(Number(h.mittelKey.slice(3)));
    }
    return wert(mittel.length, ersterUndRest(mittel), 'alarm', {
      einheitIds: ids,
      personalIds: personen,
      mittelKeys,
    });
  };

  const erwartet = (): FrageWert => {
    if (e.erwartet.zustand !== 'daten') return ohneDaten(e.erwartet.zustand, 'Nachforderungen');
    const zeilen = e.erwartet.zeilen;
    const n = zeilen.reduce((s, z) => s + restMenge(z.nachforderung), 0);
    const erste = zeilen[0];
    const zusatz = erste
      ? [
          ersterUndRest(zeilen.map((z) => z.art)),
          erste.eintreffen ? e.zeit(erste.eintreffen) : null,
        ]
          .filter(Boolean)
          .join(', ')
      : null;
    return wert(
      n,
      zusatz,
      'neutral',
      { nachforderungIds: new Set(zeilen.map((z) => z.nachforderung.id)) },
      n > 0 ? `+${n}` : '0',
    );
  };

  return {
    da: da(),
    frei: frei(),
    ohne_auftrag: ohneAuftrag(),
    rueckmeldung: rueckmeldung(),
    abloesung: abloesung(),
    ausfall: ausfall(),
    erwartet: erwartet(),
  };
}

/** Die vereinigten Treffer der aktiven Fragen; `null` ohne aktive Frage (nichts gedämpft). */
export function aktiveTreffer(
  werte: Record<FrageSchluessel, FrageWert>,
  aktiv: ReadonlySet<FrageSchluessel>,
): FrageTreffer | null {
  if (aktiv.size === 0) return null;
  const einheitIds = new Set<number>();
  const personalIds = new Set<number>();
  const nachforderungIds = new Set<number>();
  const mittelKeys = new Set<string>();
  for (const f of aktiv) {
    const w = werte[f];
    w.einheitIds.forEach((id) => einheitIds.add(id));
    w.personalIds.forEach((id) => personalIds.add(id));
    w.nachforderungIds.forEach((id) => nachforderungIds.add(id));
    w.mittelKeys.forEach((k) => mittelKeys.add(k));
  }
  return { einheitIds, personalIds, nachforderungIds, mittelKeys };
}

/**
 * Fragen, deren Einheiten in der Ansicht „Personen“ mit ihren Kräften treffen (LLH-2547): wer in
 * einer freien Einheit steht, ist frei; ohne Rückmeldung und mit fälliger Ablösung ist die ganze
 * Einheit. Beim Ausfall nur die ausgefallene Person, nicht die Besatzung eines ausgefallenen
 * Fahrzeugs; „Erwartet“ nennt Nachforderungen, noch keine Personen.
 */
const EINHEIT_MIT_KRAEFTEN: ReadonlySet<FrageSchluessel> = new Set([
  'da',
  'frei',
  'ohne_auftrag',
  'rueckmeldung',
  'abloesung',
]);

/**
 * Die Personen, die die aktiven Fragen treffen: ihre `personalIds` und, wo die Frage nach Einheiten
 * zählt, die Kräfte dieser Einheiten. `null` ohne aktive Frage (nichts gefiltert). Die Ansicht
 * „Personen“ filtert damit, die Tafel hebt über {@link aktiveTreffer} hervor.
 */
export function personenTreffer(
  werte: Record<FrageSchluessel, FrageWert>,
  aktiv: ReadonlySet<FrageSchluessel>,
  personen: readonly PersonQuelle[],
): ReadonlySet<number> | null {
  if (aktiv.size === 0) return null;
  const ids = new Set<number>();
  for (const f of aktiv) {
    const w = werte[f];
    w.personalIds.forEach((id) => ids.add(id));
    if (!EINHEIT_MIT_KRAEFTEN.has(f)) continue;
    for (const p of personen) {
      if (p.einheit_id != null && w.einheitIds.has(p.einheit_id)) ids.add(p.id);
    }
  }
  return ids;
}
