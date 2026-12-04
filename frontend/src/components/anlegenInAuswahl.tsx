import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { SpeicherFehler } from './SpeicherHinweis';

/**
 * Anlegen an Ort und Stelle in einer Auswahl (LLH-2275, `frontend/AGENTS.md`, „Eine Verknüpfung
 * steht an beiden Enden“, Punkt 4). Findet die Auswahl den getippten Namen nicht, steht als
 * letzter Eintrag „„‹Name›“ als ‹Sache› anlegen“. Wer ihn wählt, legt das Ziel mit dem Namen als
 * einziger Angabe an; danach ist das Neue gewählt, alles Weitere ergänzt seine eigene Seite.
 * Vorbild ist die Sprechgruppe in den Einsatzdaten (`SprechgruppenPicker`), die wegen der
 * Betriebsart ein eigenes kleines Formular braucht; hier genügt der Name.
 *
 * Bewusst ein Hook und kein eigener Select: die Auswahlen, in die er kommt, haben schon ihre
 * Werte (Zahl, „einsatz:5“), ihre Gruppen und ihre Suche (`label`, `suchtext`). Der Aufrufer
 * reicht `beiSuche` an `showSearch.onSearch`, hängt `eintrag` hinten an seine Optionen und fragt
 * in `onSelect`/`onChange` zuerst `istAnlegen`. Den Grund einer Ablehnung zeigt `AnlegenFehler`
 * unter der Auswahl (LFH-1077), bis zum nächsten Versuch.
 *
 * Ein Fehlgriff legt nichts an: der Eintrag erscheint erst nach dem Tippen eines Namens, den es
 * nicht gibt, und nennt ihn wörtlich. Ein Name, den es schon gibt (gleich bis auf Groß- und
 * Kleinschreibung und Leerraum am Rand), bietet nichts an; dann steht er ja in der Liste.
 */

/** Ein Eintrag „… anlegen“ in den Optionen; `suchtext` für Auswahlen, die darüber suchen. */
export interface AnlegenEintrag<V> {
  value: V;
  label: string;
  suchtext: string;
}

/** Vergleichsform eines Namens: Leerraum am Rand weg, Groß/Klein egal. */
function vergleichsform(name: string): string {
  return name.trim().toLocaleLowerCase('de');
}

/**
 * Der Eintrag zur Suche, oder `null`, wenn nichts anzubieten ist (leer oder schon vorhanden). Rein
 * und exportiert für Tests.
 */
export function anlegenEintrag<V>(
  suche: string,
  sache: string,
  wert: V,
  vorhandene: readonly string[],
): AnlegenEintrag<V> | null {
  const name = suche.trim();
  if (!name) return null;
  const gesucht = vergleichsform(name);
  if (vorhandene.some((v) => vergleichsform(v) === gesucht)) return null;
  const label = `„${name}“ als ${sache} anlegen`;
  return { value: wert, label, suchtext: label };
}

export interface AnlegenInAuswahlOptionen<V, T> {
  /** Die Sache im Satz „… als ‹Sache› anlegen“, etwa „Person“, „Einheit“. */
  sache: string;
  /** Wert des Eintrags; einer, den keine echte Option trägt (Zahl: negativ, Text: eigener Präfix). */
  wert: V;
  /** Ohne Recht zum Anlegen gibt es keinen Eintrag. */
  darfAnlegen: boolean;
  /** Namen der Optionen, gegen die der getippte Name verglichen wird. */
  vorhandene: readonly string[];
  /** Legt mit dem Namen an; lehnt bei Ablehnung ab, dann steht der Grund unter der Auswahl. */
  anlegen: (name: string) => Promise<T>;
  /** Nach dem Anlegen: das Neue wählen, Listen auffrischen. */
  onAngelegt?: (neu: T, name: string) => void;
}

export interface AnlegenInAuswahl<V> {
  /** An `showSearch.onSearch` der Auswahl. */
  beiSuche: (text: string) => void;
  /** Der Eintrag für die Optionen oder `null`. */
  eintrag: AnlegenEintrag<V> | null;
  /** Wählt der Wert den Eintrag? Dann legt der Aufruf an und gibt `true` zurück. */
  waehle: (wert: unknown) => boolean;
  /** Anlegen läuft (Auswahl `loading`). */
  laeuft: boolean;
  /** Grund der letzten Ablehnung oder `null`. */
  fehler: unknown;
  /** Räumt den Grund (Öffnen, Abbrechen). */
  raeume: () => void;
}

export function useAnlegenInAuswahl<V, T>({
  sache,
  wert,
  darfAnlegen,
  vorhandene,
  anlegen,
  onAngelegt,
}: AnlegenInAuswahlOptionen<V, T>): AnlegenInAuswahl<V> {
  const [suche, setSuche] = useState('');
  // Der Name, unter dem der Eintrag zuletzt stand: die Auswahl leert die Suche beim Wählen, oft
  // vor `onSelect`. Der Eintrag ist nur bei nicht leerer Suche sichtbar, also ist das sein Name.
  const nameRef = useRef('');
  const mutation = useMutation({
    mutationFn: (name: string) => anlegen(name),
    onSuccess: (neu, name) => {
      setSuche('');
      onAngelegt?.(neu, name);
    },
  });
  const eintrag = darfAnlegen ? anlegenEintrag(suche, sache, wert, vorhandene) : null;
  return {
    beiSuche: (text) => {
      setSuche(text);
      if (text.trim()) nameRef.current = text.trim();
    },
    eintrag,
    waehle: (gewaehlt) => {
      if (gewaehlt !== wert) return false;
      const name = nameRef.current;
      if (!name || mutation.isPending) return true;
      mutation.mutate(name);
      return true;
    },
    laeuft: mutation.isPending,
    fehler: mutation.isPending ? null : mutation.error,
    raeume: () => {
      if (!mutation.isPending && mutation.error != null) mutation.reset();
    },
  };
}

/** Grund einer Ablehnung unter der Auswahl: „‹Sache› nicht angelegt“. */
export function AnlegenFehler({ sache, fehler }: { sache: string; fehler: unknown }) {
  if (fehler == null) return null;
  return (
    <SpeicherFehler
      fehler={fehler}
      titel={`${sache} nicht angelegt`}
      fallback="Anlegen fehlgeschlagen"
    />
  );
}
