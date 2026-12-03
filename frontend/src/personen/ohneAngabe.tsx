import { Button, Typography } from 'antd';
import { useCallback, useMemo, useState, type ReactNode, type Ref } from 'react';
import { leerKnopfStil } from '../components/InlineAngabe';
import { useRollen } from '../components/instrument';

/**
 * Die Zeile „Ohne Angabe“ des Patientenkopfs (LLH-2420, B4): leere Angaben stehen nicht als
 * eigener Kasten („keine“, „kein Anlass“), sondern als Knöpfe „+ Etikett“ in EINER Zeile am Fuß
 * des Kopfs, wie bei den Personendaten (`Personendaten.tsx`, D5). Mit Inhalt steht die Angabe an
 * ihrem festen Platz im Raster.
 */

/** Wo eine Angabe steht: im Raster (bzw. der Kopfzeile) oder in der Zeile „Ohne Angabe“. */
export type AngabeOrt = 'raster' | 'zeile';

export interface AngabeOrte {
  /** Der Ort beim Öffnen gilt, solange das Feld offen ist; sonst entscheidet der Serverstand. */
  ort: (feld: string, gesetzt: boolean) => AngabeOrt;
  oeffnet: (feld: string, ort: AngabeOrt) => void;
  schliesst: (feld: string) => void;
}

/**
 * Ein offenes Feld bleibt an seinem Ort, bis es schließt (Regel aus `Personendaten`): ein neuer
 * Stand, der den Wert setzt oder leert, hinge es sonst aus, und der Entwurf wäre still weg.
 */
export function useAngabeOrte(): AngabeOrte {
  const [offen, setOffen] = useState<ReadonlyMap<string, AngabeOrt>>(() => new Map());
  const oeffnet = useCallback(
    (feld: string, ort: AngabeOrt) =>
      setOffen((m) => (m.get(feld) === ort ? m : new Map(m).set(feld, ort))),
    [],
  );
  const schliesst = useCallback(
    (feld: string) =>
      setOffen((m) => {
        if (!m.has(feld)) return m;
        const n = new Map(m);
        n.delete(feld);
        return n;
      }),
    [],
  );
  return useMemo(
    () => ({
      ort: (feld, gesetzt) => offen.get(feld) ?? (gesetzt ? 'raster' : 'zeile'),
      oeffnet,
      schliesst,
    }),
    [offen, oeffnet, schliesst],
  );
}

/**
 * Knopf „+ Etikett“: sichtbar das kurze Etikett, der zugängliche Name nennt die Handlung
 * („Maßnahme erfassen“), wie „+ Name“ / „Name eintragen“ bei den Personendaten.
 */
export function OhneAngabeKnopf({
  etikett,
  name,
  knopfRef,
  offen,
  disabled = false,
  beschreibungId,
  onClick,
}: {
  etikett: string;
  name: string;
  knopfRef?: Ref<HTMLButtonElement>;
  /** Öffnet der Knopf ein Paneel, sein Zustand (`aria-expanded`). */
  offen?: boolean;
  disabled?: boolean;
  beschreibungId?: string;
  onClick: () => void;
}) {
  const { token, rollen } = useRollen();
  return (
    <Button
      ref={knopfRef}
      type="link"
      aria-label={name}
      aria-expanded={offen}
      aria-describedby={beschreibungId}
      disabled={disabled}
      style={{ ...leerKnopfStil(token, rollen.bedienText), whiteSpace: 'nowrap' }}
      onClick={onClick}
    >
      {`+ ${etikett}`}
    </Button>
  );
}

/**
 * Die Zeile selbst. Ohne bedienbare Einträge (nur lesen) der Satz „Ohne Angabe: …“; mit ihnen die
 * Knöpfe, auch umgebrochen ≥ 8 / ≥ 16 px auseinander (Leitlinie, `e2e/gate3-trefflaeche.spec.ts`).
 */
export function OhneAngabeZeile({
  eintraege,
  lesen,
}: {
  /** Bedienbare leere Angaben, je ein Knopf oder eine `InlineAngabe` mit Auslöser. */
  eintraege: { key: string; inhalt: ReactNode }[];
  /** Leere Angaben ohne Bedienung, als Wort. */
  lesen: string[];
}) {
  const { token } = useRollen();
  if (eintraege.length > 0) {
    return (
      <div
        data-lfh="kopf-ohne-angabe"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: token.padding,
          rowGap: token.padding,
        }}
      >
        <Typography.Text type="secondary">Ohne Angabe:</Typography.Text>
        {eintraege.map((e) => (
          <div key={e.key} data-lfh="kopf-leere-angabe" style={{ minWidth: 0 }}>
            {e.inhalt}
          </div>
        ))}
      </div>
    );
  }
  if (lesen.length === 0) return null;
  return (
    <Typography.Text type="secondary" data-lfh="kopf-ohne-angabe">
      Ohne Angabe: {lesen.join(', ')}
    </Typography.Text>
  );
}
