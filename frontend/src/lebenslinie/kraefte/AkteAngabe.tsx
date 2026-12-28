import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { isVeraltet } from '../../api/client';
import { listeEinheiten } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Einheit } from '../../api/types';
import { praesenzSatz, usePraesenzAnderer, type PraesenzSchluessel } from '../../live/praesenz';
import { usePraesenzMelden } from '../../live/usePraesenzMelden';
import { Angabe, AngabeKonflikt } from '../bausteine';
import { readFrisch } from './readFrisch';
import type { Senden } from './useFormular';
import { useReload } from './useReload';
import type { Rueckwege } from './useRueckwege';

/** Was alle Angaben einer Einheit gemeinsam haben. */
export interface AngabenLage {
  einsatzId: number;
  einheit: Einheit;
  /** Ohne Schreibrecht steht nur da, was eingetragen ist. */
  darf: boolean;
  /** Warum gerade niemand etwas ändern kann. */
  gesperrt?: string;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  onSenden: Senden;
}

interface AkteAngabeProps {
  lage: AngabenLage;
  name: string;
  /** Name des Felds am Server: für den Vermerk, wer es zuletzt geändert hat, und für die Präsenz. */
  feld: string;
  /** Der Wert dieser Zeile an einer Einheit, auch an einer frisch gelesenen. */
  valueOf: (einheit: Einheit) => string | null;
  /** Schickt genau dieses Feld samt dem gesehenen Wert. */
  save: (neu: string | null, gesehen: string | null) => Promise<Einheit>;
  optionen?: readonly { wert: string; text: string }[];
  /** Steht an der offenen Angabe: was danach gilt und wie es zurückgeht. Eine Wahl sagt es immer. */
  folge?: string;
  /** Der Text zum Wert, solange `optionen` ihn nicht nennt. */
  text?: string | null;
  mehrzeilig?: boolean;
  pruefe?: (neu: string | null) => string | undefined;
  gleichOffen?: boolean;
  onOffen?: () => void;
  /** Eingetragen oder abgebrochen. */
  onZu?: () => void;
  /**
   * Gehört der Wert inzwischen zu etwas anderem als beim Öffnen, nennt es das: Dann entscheidet die
   * Person, auch wenn der Wert selbst derselbe ist.
   */
  anderesOf?: (frisch: Einheit) => string | undefined;
}

/** Name und Wert, die niemand hier ändern kann. */
export function AkteWert({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="ll-akte-wert">
      <span className="ll-akte-neben">{name}</span>
      <span>{children}</span>
    </div>
  );
}

/** Eine Angabe der Einheit. Jedes Feld ist seine eigene Sache: Andere bleiben frei, solange es speichert. */
export function AkteAngabe({
  lage: { einsatzId, einheit, darf, gesperrt, zeit, wege, onSenden },
  name,
  feld,
  valueOf,
  save,
  optionen,
  folge = optionen && 'Gilt sofort. Zurück geht es nur mit einer neuen Wahl.',
  text,
  mehrzeilig,
  pruefe,
  gleichOffen,
  onOffen,
  onZu,
  anderesOf,
}: AkteAngabeProps) {
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const [isOffen, setIsOffen] = useState(false);
  const praesenz: PraesenzSchluessel = {
    einsatzId,
    objekt: 'einheit',
    einheitId: einheit.id,
    felder: [feld],
  };
  usePraesenzMelden(praesenz, isOffen);
  const { andere, eigenesKonto } = usePraesenzAnderer(praesenz);
  const wert = valueOf(einheit);
  const hinweis = [
    praesenzSatz(andere, eigenesKonto),
    // An einem Text steht der alte Wert im Feld: Er braucht den Satz nur, wo das nicht genügt.
    isOffen && folge,
  ].filter(Boolean);
  const alle =
    optionen && wert !== null && !optionen.some((o) => o.wert === wert)
      ? [{ wert, text: text ?? wert }, ...optionen]
      : optionen;

  if (!darf)
    return wert === null ? null : (
      <AkteWert name={name}>{alle?.find((o) => o.wert === wert)?.text ?? wert}</AkteWert>
    );

  const queryKey = einsatzKeys.einheiten(einsatzId);
  const send = async (neu: string | null, gesehen: string | null) => {
    try {
      const antwort = await save(neu, gesehen);
      replaceDaten<Einheit[]>(queryClient, queryKey, (alt) =>
        alt.map((e) => (e.id === antwort.id ? antwort : e)),
      );
      void reload();
    } catch (e) {
      if (!isVeraltet(e)) throw e;
      const alle = { queryKey, queryFn: () => listeEinheiten(einsatzId) };
      const frisch = (await readFrisch(queryClient, alle, e)).find((x) => x.id === einheit.id);
      if (!frisch) throw e;
      const jetzt = valueOf(frisch);
      const anderes = anderesOf?.(frisch);
      // Steht schon da, was die Person wollte, gibt es nichts zu entscheiden.
      if (jetzt === neu && !anderes) return;
      const vermerk = frisch.vermerke?.[feld];
      throw new AngabeKonflikt({
        wert: jetzt,
        text: anderes,
        von: vermerk?.von ?? undefined,
        um: vermerk && zeit(vermerk.at),
      });
    }
  };
  /** Der Server vergleicht das ganze Feld: Zwei seiner Zeilen gehen nur nacheinander hinaus. */
  const sache = `angabe-${einheit.id}-${feld}`;
  return (
    <Angabe
      name={name}
      wert={wert}
      optionen={alle}
      gesperrt={gesperrt}
      laeuft={wege.isBelegt(sache)}
      mehrzeilig={mehrzeilig}
      pruefe={pruefe}
      hinweis={hinweis.join('. ') || undefined}
      gleichOffen={gleichOffen}
      onOffen={(offen) => {
        setIsOffen(offen);
        if (offen) onOffen?.();
        else onZu?.();
      }}
      onUebernehmen={(neu, gesehen) =>
        onSenden({
          vorgang: `angabe-${einheit.id}-${name}`,
          send: () => wege.track([sache], () => send(neu, gesehen)),
          ablehnung: (grund) => `${einheit.name}, ${name}: ${grund}`,
        })
      }
    />
  );
}
