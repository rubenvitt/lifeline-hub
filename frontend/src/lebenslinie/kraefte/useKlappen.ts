import { useCallback, useState } from 'react';

interface Stand {
  offen: ReadonlySet<string>;
  /** Nur die Suche hat ihn geöffnet: Zieht sie weiter, geht er wieder zu. */
  vonSuche: string | null;
  /** Die Vorgabe gilt schon. */
  isGesetzt: boolean;
  /** Der Abschnitt der Einheit im Seitenplatz, wie er zuletzt war. */
  gewaehlt: string | null;
}

const ANFANG: Stand = { offen: new Set(), vonSuche: null, isGesetzt: false, gewaehlt: null };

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
 */
export function useKlappen({
  vorgabe,
  gewaehlt,
}: {
  /** `null`, solange die Tafel noch lädt. */
  vorgabe: readonly string[] | null;
  /** Der Abschnitt der Einheit im Seitenplatz. */
  gewaehlt: string | null;
}) {
  const [stand, setStand] = useState<Stand>(ANFANG);

  // Alles in einem Stand: Verwirft React ein Zeichnen, gilt die Vorgabe beim nächsten noch.
  let neu = stand;
  if (vorgabe && !neu.isGesetzt)
    neu = { ...neu, isGesetzt: true, offen: new Set([...vorgabe, ...neu.offen]) };
  if (gewaehlt !== neu.gewaehlt)
    neu = { ...(gewaehlt === null ? neu : withOffen(neu, gewaehlt)), gewaehlt };
  if (neu !== stand) setStand(neu);

  const open = useCallback((key: string) => setStand((s) => withOffen(s, key)), []);
  const toggle = useCallback(
    (key: string) =>
      setStand((s) => {
        const offen = new Set(s.offen);
        if (!offen.delete(key)) offen.add(key);
        return { ...s, offen, vonSuche: s.vonSuche === key ? null : s.vonSuche };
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
        return { ...s, offen, vonSuche: isNeu ? key : null };
      }),
    [],
  );

  return { offen: neu.offen, isGesetzt: neu.isGesetzt, open, toggle, showSuche };
}

export type Klappen = ReturnType<typeof useKlappen>;
