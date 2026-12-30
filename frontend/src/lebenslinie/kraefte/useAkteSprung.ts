import { useEffect, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { istTelefon, VERBINDUNGSMITTEL_OPTIONEN } from '../../components/verbindungen';
import { parseMittelMarke } from '../../kraefte/arbeitsplatz/mittelMarke';
import { parseEinheitFeld, type EinheitFeld } from '../../routing/deeplinks';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';

/** Die Klappen der Akte und ihr Teil „Fahrzeuge und Besatzung“. */
export type AkteTeilName = 'besatzung' | 'material' | 'funk' | 'zeitachse' | 'angaben';

interface AkteSprung {
  teil: AkteTeilName;
  /** Was genau gemeint ist, als Auswahl in der Akte, das Genaueste zuerst. */
  ziele: readonly string[];
}

/** Angaben alter Links in die Seite einer Einheit. Sie gelten einmal. */
export const SPRUNG_ANGABEN = ['reiter', 'feld', 'mittel'] as const;

const REITER = new Map<string, AkteTeilName>([
  ['besatzung', 'besatzung'],
  ['material', 'material'],
  ['zeitachse', 'zeitachse'],
  ['angaben', 'angaben'],
]);
/** Festnetz oder Mobil; eine Einheit nur mit E-Mail hat kein Telefon. */
const TELEFON = VERBINDUNGSMITTEL_OPTIONEN.filter((o) => istTelefon(o.value))
  .map((o) => `[data-angabe="${o.label}"]`)
  .join(', ');
const FELDER: Record<EinheitFeld, AkteSprung> = {
  funkrufname: { teil: 'funk', ziele: ['[data-angabe="Funkrufname"]'] },
  sprechgruppen: { teil: 'funk', ziele: ['.ll-funk-gruppe'] },
  telefon: { teil: 'funk', ziele: [TELEFON, '.ll-funk-neu', '.ll-funk-verbindungen'] },
  fuehrer: { teil: 'angaben', ziele: ['[data-angabe="Einheitsführer"]'] },
};
const MITTEL = {
  ep: ['besatzung', 'person'],
  ef: ['besatzung', 'fahrzeug'],
  em: ['material', 'posten'],
} as const;

/** Das Genaueste gewinnt; Unbekanntes öffnet nichts. */
function parseSprung(suche: URLSearchParams): AkteSprung | null {
  const mittel = parseMittelMarke(suche);
  if (mittel) {
    const [art, id] = mittel.split('-') as [keyof typeof MITTEL, string];
    const [teil, name] = MITTEL[art];
    return { teil, ziele: [`[data-${name}="${id}"]`] };
  }
  const feld = parseEinheitFeld(suche);
  if (feld) return FELDER[feld];
  const teil = REITER.get(suche.get('reiter') ?? '');
  return teil ? { teil, ziele: [] } : null;
}

const BEDIENBAR = 'summary, button, a[href]';

function focus(ziel: HTMLElement) {
  // Eine große Besatzung steht zugeklappt; in ihr ist nichts zu sehen und nichts zu fokussieren.
  for (
    let um = ziel.parentElement?.closest('details');
    um;
    um = um.parentElement?.closest('details')
  )
    um.open = true;
  const wo = ziel.matches(`${BEDIENBAR}, [tabindex]`)
    ? ziel
    : (ziel.querySelector<HTMLElement>(BEDIENBAR) ?? ziel);
  // Wer nur liest, hat dort nichts zu bedienen; der Fokus zeigt trotzdem, was gemeint war.
  if (wo === ziel && !ziel.matches(`${BEDIENBAR}, [tabindex]`)) ziel.tabIndex = -1;
  ziel.scrollIntoView?.({ block: 'center' });
  // Auch nach einem Druck mit der Maus zu sehen: Sonst wüsste niemand, welche Zeile gemeint ist.
  wo.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
}

/**
 * Ein alter Link (`?reiter=material`, `?feld=telefon`, `?mittel=ef-3`) öffnet den Teil der Akte und
 * stellt den Fokus dorthin. Kommt die Zeile erst mit ihrer Liste, geht er zuerst auf den Teil und
 * danach auf sie, außer die Person ist inzwischen woanders. Liefert den Teil, der dafür offen steht.
 */
export function useAkteSprung(
  flaeche: RefObject<HTMLElement | null>,
  /** Steht in der Akte schon, was sie zu zeigen hat? */
  isDa: boolean,
): AkteTeilName | null {
  const [suche] = useSearchParams();
  const auftrag = useLinkAuftrag();
  const [sprung, setSprung] = useState<AkteSprung | null>(null);
  /** Wohin er schon führte und wo der Fokus danach stand. */
  const halt = useRef<{ ziel?: HTMLElement; fokus: Element | null } | null>(null);

  useEffect(() => {
    if (!isDa || !SPRUNG_ANGABEN.some((name) => suche.has(name)) || auftrag.verbraucht()) return;
    halt.current = null;
    setSprung(parseSprung(suche));
    auftrag.raeume(...SPRUNG_ANGABEN);
  }, [isDa, suche, auftrag]);

  // Ohne Abhängigkeiten: Der Teil und die Zeile kommen mit irgendeinem der nächsten Bilder. Mit `null`
  // ist Schluss.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sprung || !flaeche.current) return;
    const vorher = halt.current;
    // Die Akte nimmt sich den Fokus beim Öffnen selbst.
    const akte = flaeche.current.closest('.ll-akte');
    if (vorher && ![vorher.fokus, akte, document.body].includes(document.activeElement))
      return setSprung(null);
    const finde = (auswahl: string) => flaeche.current!.querySelector<HTMLElement>(auswahl);
    const genau = sprung.ziele.map(finde).find((e) => e !== null);
    const teil = finde(`[data-teil="${sprung.teil}"]`);
    const ziel = genau ?? teil ?? undefined;
    if (ziel && ziel !== vorher?.ziel) focus(ziel);
    if (genau || (teil && sprung.ziele.length === 0)) setSprung(null);
    else halt.current = { ziel, fokus: document.activeElement };
  });

  return sprung?.teil ?? null;
}
