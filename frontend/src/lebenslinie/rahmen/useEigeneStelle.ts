import { useState } from 'react';
import { fehlerText } from '../../api/client';
import type { EinsatzAnzeige } from '../../api/types';
import { standardRufnameWert } from '../../etb/standardRufname';
import type { StandardRufnameZugriff } from '../../etb/useStandardRufname';
import { anVorbelegung } from '../../fuehrung/funktionsOptionenKern';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';

/**
 * Die eigene Stelle der Person („ELW 1“), wie sie im Feld steht. Sie gilt erst, wenn der Server sie
 * hat, und füllt dann Von oder An beim Senden; im Entwurf steht sie nie. Hier gibt es einen Namen für
 * beide Seiten; ein zweiter für „An“ kommt aus dem ETB und geht mit einer Änderung hier mit.
 */
export function useEigeneStelle({
  einsatz,
  rufname: { standard, setze },
  gesperrt,
  onEingabe,
}: {
  einsatz: EinsatzAnzeige;
  rufname: StandardRufnameZugriff;
  /** Warum sie sich jetzt nicht ändern lässt. */
  gesperrt: string | null;
  onEingabe: () => void;
}) {
  /** Das Getippte, bis es übernommen oder zurückgenommen ist. */
  const [text, setText] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const gilt = standard?.von ?? '';
  const wert = text ?? (gilt || (anVorbelegung(einsatz) ?? ''));
  const setzeText = (neu: string | null) => {
    if (laeuft) return;
    onEingabe();
    setFehler(null);
    setText(neu);
  };
  return {
    wert,
    /** Getippt und noch nicht übernommen. */
    isGeaendert: text !== null && text.trim() !== gilt,
    /** Auch ein Vorschlag aus der Funktion im Einsatz gilt erst nach „Übernehmen“. */
    isOffen: wert.trim() !== gilt,
    /** Der andere Name, der für „An“ gilt. */
    anAbweichend: standard && standard.an !== standard.von ? standard.an : null,
    gesperrt,
    laeuft,
    fehler,
    change: (neu: string) => setzeText(neu),
    reset: () => setzeText(null),
    /** `true`, sobald sie gilt. */
    save: async (): Promise<boolean> => {
      if (laeuft || gesperrt !== null) return false;
      const neu = standardRufnameWert(wert, '', true);
      if (neu == null) {
        setFehler('Eigene Stelle fehlt');
        return false;
      }
      onEingabe();
      setLaeuft(true);
      setFehler(null);
      try {
        await setze(neu);
        merkeZuletzt(KONTEXT_FUNKRUFNAME, wert);
        setText(null);
        return true;
      } catch (e) {
        setText(wert);
        setFehler(`Nicht gespeichert: ${fehlerText(e, 'unbekannter Fehler')}`);
        return false;
      } finally {
        setLaeuft(false);
      }
    },
  };
}
