import type { LageMeldung, Meldung } from '../../api/types';
import { Verlauf, type VerlaufEintrag } from '../liste/Verlauf';
import type { Bearbeiter } from './naechsterSchritt';
import { describeHerkunft } from './vorschlaege';

interface MeldungVerlaufProps {
  meldung: Meldung;
  bearbeiter: Bearbeiter | null;
  /** Dieselbe Meldung in der Sicht der Lage, wenn sie dort steht und zu lesen ist. */
  lage?: Pick<LageMeldung, 'erstellt_at' | 'gesehen_at' | 'gesehen_von_name'>;
  /** Schreibt einen Zeitpunkt vom Server kurz. */
  zeit: (utc: string) => string;
}

const EINGANG: Record<Meldung['meldeweg'], string> = {
  funk: 'Eingegangen über Funk',
  telefon: 'Eingegangen über Telefon',
  persoenlich: 'Eingegangen, persönlich',
  sonstige: 'Eingegangen',
};

/** Woher sie kam. Aus einem Fremdsystem war sie ungeprüft, das bleibt an ihr stehen. */
function eingangVon({ maschinen_herkunft: h, meldeweg }: Meldung): string {
  if (!h) return EINGANG[meldeweg];
  const { weg, wer, signatur } = describeHerkunft(h);
  return `Übernommen aus ${weg}, ${wer}, ${signatur}`;
}

/** Was der Server belegt. Was er nicht weiß, etwa wer sie las, bleibt weg. */
function buildVerlauf({
  meldung: m,
  bearbeiter,
  lage,
}: Omit<MeldungVerlaufProps, 'zeit'>): VerlaufEintrag[] {
  return [
    { at: m.eingang_at, was: eingangVon(m) },
    {
      at: m.bestaetigt_at,
      was: ['Empfang bestätigt', m.bestaetigt_von_name].filter(Boolean).join(', '),
    },
    // Eine Lagemeldung steht mit ihrem Eingang in der Lage: Dorthin gebracht hat sie niemand.
    {
      at: m.meldungsart === 'lagemeldung' ? null : lage?.erstellt_at,
      was: 'In die Lage übernommen',
    },
    {
      at: lage?.gesehen_at,
      was: ['In die Lage eingearbeitet', lage?.gesehen_von_name].filter(Boolean).join(', '),
    },
    {
      at: bearbeiter?.seit,
      was: `Übernommen von ${bearbeiter?.isIch ? 'mir' : bearbeiter?.wer}`,
    },
    // Der Zeitpunkt bleibt am Server stehen, wenn jemand sie wieder öffnet.
    { at: m.ist_offen ? null : m.erledigt_at, was: 'Erledigt' },
  ];
}

/** Der Weg der Meldung hier im Haus. */
export function MeldungVerlauf({ zeit, ...angaben }: MeldungVerlaufProps) {
  return <Verlauf eintraege={buildVerlauf(angaben)} zeit={zeit} />;
}
