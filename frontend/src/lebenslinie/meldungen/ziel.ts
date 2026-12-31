/** Was im Platz der Seite stehen kann: eine Meldung oder ein ungeprüfter Eingang. Zugleich der Key ihrer Zeile. */
export type Ziel = `${'meldung' | 'eingang'}-${number}`;

export const meldungZiel = (id: number): Ziel => `meldung-${id}`;
export const eingangZiel = (id: number): Ziel => `eingang-${id}`;

/** „meldung-5“ steht in der Adresse als `meldung=5`. */
export const toAngabe = (ziel: Ziel): string => ziel.replace('-', '=');
