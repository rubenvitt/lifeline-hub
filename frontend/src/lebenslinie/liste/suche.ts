import { normalisiere } from '../../command-palette/fuzzy';

/**
 * Trifft die Suche? Jedes Wort muss im Text vorkommen. Eine Zahl trifft auch die ganze Nummer, „Nr. 40“
 * nur sie: „40“ soll nicht jede Meldung mit 140 bringen.
 */
export function matchText(suche: string): (text: string, lfdNr: number) => boolean {
  const gesucht = normalisiere(suche.trim());
  const nummer = /^nr\.?\s*(\d+)$/.exec(gesucht)?.[1];
  if (nummer) return (_, lfdNr) => String(lfdNr) === nummer;
  const worte = gesucht.split(/\s+/).filter(Boolean);
  return (text, lfdNr) => {
    const ganz = normalisiere(text);
    return worte.every((wort) => ganz.includes(wort) || String(lfdNr) === wort);
  };
}
