import { useState } from 'react';
import type { Meldung, MeldungKorrekturPatch } from '../../api/types';
import { Angabe } from '../bausteine';
import { AkteWert } from '../kraefte/AkteAngabe';
import { meldungWeg } from '../kraefte/useRueckwege';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

/** Was an jeder Angabe steht, die mit dem Antippen gilt. */
export const GILT_SOFORT = 'Gilt sofort. Zurück geht es nur mit einer neuen Wahl.';

interface MeldungAngabeProps {
  lage: TeilLage;
  name: string;
  /** Ohne Recht steht nur da, was eingetragen ist. */
  darf: boolean;
  /** Der Wert dieser Zeile, auch an einer frisch gelesenen Meldung. */
  valueOf: (m: Meldung) => string | null;
  /** Was dafür hinausgeht, gerechnet an der frisch gelesenen Meldung. */
  buildPatch: (neu: string | null, frisch: Meldung) => MeldungKorrekturPatch;
  berichtige: MeldungFolgen['berichtige'];
  optionen?: readonly { wert: string; text: string }[];
  /** Was geschlossen dasteht, solange nichts gewählt ist. */
  leer?: string;
  hinweis?: string;
  pruefe?: (neu: string | null) => string | undefined;
  gleichOffen?: boolean;
  onOffen?: (isOffen: boolean) => void;
}

/**
 * Eine Angabe der Meldung, änderbar am Wort. Sie schickt nur sich selbst: Was jemand anders an der
 * Meldung ändert, bleibt. Dieselbe Angabe überschreibt sie nicht still (`useMeldungFolgen`).
 */
export function MeldungAngabe({
  lage: { meldung: m, gesperrt, laeuft, wege, senden },
  name,
  darf,
  valueOf,
  buildPatch,
  berichtige,
  optionen,
  leer,
  hinweis = optionen && GILT_SOFORT,
  pruefe,
  gleichOffen,
  onOffen,
}: MeldungAngabeProps) {
  // Erst beim Ändern: Unter jeder geschlossenen Zeile stünde sonst derselbe Satz.
  const [isOffen, setIsOffen] = useState(gleichOffen ?? false);
  const wert = valueOf(m);
  const text = optionen?.find((o) => o.wert === wert)?.text ?? wert;
  if (!darf) return wert === null ? null : <AkteWert name={name}>{text}</AkteWert>;
  // Was eingetragen ist, aber nicht zur Wahl steht, bleibt lesbar.
  const alle =
    optionen && wert !== null && !optionen.some((o) => o.wert === wert)
      ? [{ wert, text: wert }, ...optionen]
      : optionen;
  return (
    <Angabe
      name={name}
      wert={wert}
      anzeige={wert === null ? leer : undefined}
      optionen={alle}
      gesperrt={gesperrt}
      laeuft={laeuft}
      hinweis={isOffen ? hinweis : undefined}
      pruefe={pruefe}
      gleichOffen={gleichOffen}
      onOffen={(offen) => {
        setIsOffen(offen);
        onOffen?.(offen);
      }}
      onUebernehmen={(neu, gesehen) =>
        senden({
          vorgang: `angabe-${name}`,
          send: () =>
            wege.track([meldungWeg(m.id)], () =>
              berichtige(m, valueOf, neu, gesehen, (frisch) => buildPatch(neu, frisch)),
            ),
          ablehnung: (grund) => `Nr. ${m.lfd_nr}, ${name}: ${grund}`,
        })
      }
    />
  );
}
