interface Option<T> {
  value: T;
  label: string;
  disabled?: boolean;
}
type Eintrag<T> = Option<T> | { label: string; options: readonly Option<T>[] };

/**
 * Die gruppierten Auswahllisten der alten Fenster als Reihe für `Wahl`. Dort steht jeder Text einmal:
 * Den zweiten „Nord“ unterscheidet seine Gruppe. Eine gesperrte Gruppe trägt den Grund als Text.
 */
export function wahlOptionen<T>(eintraege: readonly Eintrag<T>[]) {
  const vergeben = new Set<string>();
  const add = ({ value, label, disabled }: Option<T>, gruppe?: string) => {
    if (disabled && gruppe) return { wert: value, text: gruppe, gesperrt: label };
    let text = label;
    for (let nr = gruppe ? 1 : 2; vergeben.has(text); nr++)
      text = `${label} (${[gruppe, nr > 1 && nr].filter(Boolean).join(', ')})`;
    vergeben.add(text);
    return { wert: value, text };
  };
  return eintraege.flatMap((e) =>
    'options' in e ? e.options.map((o) => add(o, e.label)) : [add(e)],
  );
}
