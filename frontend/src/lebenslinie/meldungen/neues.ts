const nenne = (n: number, eins: string, viele: string): string | false =>
  n > 0 && `${n} ${n === 1 ? eins : viele}`;

/**
 * Was am unteren Rand steht: „3 neue Meldungen, 1 neuer Eingang“. `weitere` gab es schon, nur hier noch
 * nicht, etwa weil sie eben erst jemand erledigt hat.
 */
export function nenntNeues(
  neue: readonly string[],
  weitere: readonly string[],
  was: 'Meldung' | 'Lagemeldung',
): string {
  const zaehle = (keys: readonly string[], wort: string) => {
    const eingaenge = keys.filter((key) => key.startsWith('eingang-')).length;
    return [
      nenne(keys.length - eingaenge, `${wort}e ${was}`, `${wort}e ${was}en`),
      nenne(eingaenge, `${wort}er Eingang`, `${wort}e Eingänge`),
    ];
  };
  return [
    ...zaehle(neue, 'neu'),
    ...(neue.length === 0
      ? zaehle(weitere, 'weiter')
      : [weitere.length > 0 && `${weitere.length} weitere`]),
  ]
    .filter(Boolean)
    .join(', ');
}
