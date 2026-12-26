/** `id` der Stellen, zu denen ein Link in die Tafel rollt oder der Fokus zurückkehrt. */
export const ERWARTET_ID = 'kraefte-erwartet';
export const abschnittId = (id: number) => `abschnitt-${id}`;
export const einheitZeileId = (einheitId: number) => `einheit-${einheitId}`;
/** Der Block einer Einheit, der Erwarteten oder von „Nicht eingeteilt“, für Suche und „Ansehen“. */
export const blockId = (key: string) => `block-${key}`;
