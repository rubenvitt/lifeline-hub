import { useCallback, useEffect, useState } from 'react';

interface Stand {
  offen: ReadonlySet<string>;
  /** Nur die Suche hat ihn geöffnet: Zieht sie weiter, geht er wieder zu. */
  vonSuche: string | null;
  /** `vorlaeufig`: Es fehlte noch etwas, sie darf einmal neu gelten. */
  vorgabe: 'fehlt' | 'vorlaeufig' | 'fest';
  /** Der Abschnitt der Einheit im Seitenplatz, wie er zuletzt war. */
  gewaehlt: string | null;
  /** Stand die Akte beim ersten Bild offen? `null`, solange es keins gab. */
  hasAkte: boolean | null;
  /** Die Frage, nach der die Klappen zuletzt gestellt wurden. */
  frage: string | null;
  /** Wie die Klappen vor der Frage standen; „Alle zeigen“ stellt sie wieder so. */
  vorFrage: ReadonlySet<string> | null;
}

/** Die gestellte Frage und wo etwas zu ihr passt; `'unbekannt'`, solange ihre Daten fehlen. */
export type KlappenFrage = { key: string; passend: readonly string[] } | 'unbekannt' | null;

const ANFANG: Stand = {
  offen: new Set(),
  vonSuche: null,
  vorgabe: 'fehlt',
  gewaehlt: null,
  hasAkte: null,
  frage: null,
  vorFrage: null,
};

/** Ab hier hat jemand die Liste in der Hand: Die Vorgabe ändert nichts mehr. */
const hold = (s: Stand): Stand => (s.vorgabe === 'vorlaeufig' ? { ...s, vorgabe: 'fest' } : s);

const isInTafel = (ziel: EventTarget | null) =>
  ziel instanceof Element && ziel.closest('.ll-kraefte') !== null;

/** Offen, und nicht nur für die Suche. */
const withOffen = (s: Stand, key: string): Stand => ({
  ...s,
  offen: s.offen.has(key) ? s.offen : new Set([...s.offen, key]),
  vonSuche: s.vonSuche === key ? null : s.vonSuche,
});

/**
 * Welche Abschnitte am Handy offen stehen. Die Vorgabe gilt einmal, sobald sie feststeht: Was danach
 * fällig wird, sagt der Kopf, aufklappen tut es nichts, sonst rückte die Liste unter dem Daumen. Auf
 * geht einer von Hand, durch die Suche oder weil die gewählte Einheit darin steht.
 *
 * Steht die Tafel schon, während eine Liste noch lädt, gilt die Vorgabe noch einmal, sobald alles da
 * ist. Rollt, tippt, klappt, sucht, fragt oder öffnet vorher jemand etwas, bleibt es, wie es ist.
 *
 * Eine Frage klappt einmal auf, was zu ihr passt, und zu, wo „0 passen“ steht; die gewählte Einheit
 * bleibt im Bild. Danach ändert sie nichts mehr, auch wenn sich die Treffer ändern. Geht die Frage,
 * stehen die Klappen wieder wie vor ihr.
 */
export function useKlappen({
  vorgabe,
  isVollstaendig,
  gewaehlt,
  hasAkte,
  frage,
}: {
  /** `null`, solange die Tafel noch lädt. */
  vorgabe: readonly string[] | null;
  /** Alles da, woraus die Vorgabe entsteht. */
  isVollstaendig: boolean;
  /** Der Abschnitt der Einheit im Seitenplatz. */
  gewaehlt: string | null;
  /** Im Seitenplatz steht etwas. */
  hasAkte: boolean;
  /** Die gewählte Frage, etwa „ohne Auftrag“. */
  frage: KlappenFrage;
}) {
  const [stand, setStand] = useState<Stand>(ANFANG);

  // Alles in einem Stand: Verwirft React ein Zeichnen, gilt die Vorgabe beim nächsten noch.
  let neu = stand;
  if (hasAkte !== neu.hasAkte) neu = { ...(neu.hasAkte === null ? neu : hold(neu)), hasAkte };
  if (frage !== null) neu = hold(neu);
  if (vorgabe && neu.vorgabe === 'fehlt')
    neu = {
      ...neu,
      vorgabe: isVollstaendig ? 'fest' : 'vorlaeufig',
      offen: new Set([...vorgabe, ...neu.offen]),
    };
  else if (vorgabe && neu.vorgabe === 'vorlaeufig' && isVollstaendig)
    neu = {
      ...neu,
      vorgabe: 'fest',
      offen: new Set(gewaehlt === null ? vorgabe : [...vorgabe, gewaehlt]),
    };
  // Erst, wenn die Tafel steht: Die Vorgabe klappte sonst danach noch auf, was nicht passt.
  if (frage !== 'unbekannt' && (frage?.key ?? null) !== neu.frage && neu.vorgabe !== 'fehlt') {
    neu =
      frage === null
        ? { ...neu, offen: neu.vorFrage ?? neu.offen, vonSuche: null, frage: null, vorFrage: null }
        : {
            ...neu,
            offen: new Set(gewaehlt === null ? frage.passend : [...frage.passend, gewaehlt]),
            vonSuche: null,
            frage: frage.key,
            vorFrage: neu.vorFrage ?? neu.offen,
          };
  }
  if (gewaehlt !== neu.gewaehlt)
    neu = { ...(gewaehlt === null ? neu : withOffen(neu, gewaehlt)), gewaehlt };
  if (neu !== stand) setStand(neu);

  const isVorlaeufig = neu.vorgabe === 'vorlaeufig';
  useEffect(() => {
    if (!isVorlaeufig) return;
    const holdNow = () => setStand(hold);
    const holdInTafel = ({ target }: Event) => isInTafel(target) && holdNow();
    if (window.scrollY > 0 || isInTafel(document.activeElement)) return holdNow();
    window.addEventListener('scroll', holdNow, { passive: true });
    document.addEventListener('pointerdown', holdInTafel, { passive: true });
    document.addEventListener('focusin', holdInTafel);
    return () => {
      window.removeEventListener('scroll', holdNow);
      document.removeEventListener('pointerdown', holdInTafel);
      document.removeEventListener('focusin', holdInTafel);
    };
  }, [isVorlaeufig]);

  const open = useCallback((key: string) => setStand((s) => withOffen(hold(s), key)), []);
  const toggle = useCallback(
    (key: string) =>
      setStand((s) => {
        const offen = new Set(s.offen);
        if (!offen.delete(key)) offen.add(key);
        return { ...hold(s), offen, vonSuche: s.vonSuche === key ? null : s.vonSuche };
      }),
    [],
  );
  const showSuche = useCallback(
    (key: string | null) =>
      setStand((s) => {
        if (key === s.vonSuche) return s;
        const offen = new Set(s.offen);
        if (s.vonSuche !== null) offen.delete(s.vonSuche);
        const isNeu = key !== null && !offen.has(key);
        if (isNeu) offen.add(key);
        return { ...hold(s), offen, vonSuche: isNeu ? key : null };
      }),
    [],
  );

  return { offen: neu.offen, isGesetzt: neu.vorgabe !== 'fehlt', open, toggle, showSuche };
}

export type Klappen = ReturnType<typeof useKlappen>;
