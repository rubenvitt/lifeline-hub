/** Zwischen zwei Seiten kann sich der Bestand verschieben: Dann steht dasselbe Ding in beiden. */
export const vereine = <T extends { id: number }>(seiten: readonly T[][] | undefined): T[] => [
  ...new Map((seiten ?? []).flat().map((ding) => [ding.id, ding])).values(),
];
