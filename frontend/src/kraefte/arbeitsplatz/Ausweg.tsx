import { Button } from 'antd';
import { schriftStil, useRollen } from '../../components/instrument';
import type { ZeilenGrund } from '../../components/useZeilenFehler';

/**
 * Die Knöpfe, mit denen ein Hinweis der Einheit seinen Ausweg trägt (LLH-2274, LLH-2431,
 * `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“). Seit LLH-2559 im Arbeitsplatz der
 * Einheit (vorher im Seitenblick der Seite „Kräfte“).
 */
export type RueckmeldungErfassen = { onOeffnen: () => void } | { gesperrt: string };
export type DesinfektionErfassen =
  | {
      onErfassen: () => void;
      laeuft?: boolean;
      /** Ein anderer Statuswechsel läuft: der Knopf wartet sichtbar, statt den Klick zu schlucken. */
      wartet?: boolean;
      /** Grund der letzten Ablehnung, am Hinweis: dort wurde gehandelt. */
      fehler?: ZeilenGrund | null;
    }
  | { gesperrt: string };

/** Der Knopf eines Auswegs; gesperrt steht der Grund sichtbar daneben (M16). */
export function AuswegKnopf({
  lfh,
  text,
  name,
  onClick,
  gesperrt,
  laeuft,
  wartet = false,
}: {
  lfh: string;
  text: string;
  /** Zugänglicher Name mit der Kennung der Zeile, wenn der Knopf mehrfach stehen kann. */
  name?: string;
  onClick?: () => void;
  gesperrt: string | null;
  laeuft?: boolean;
  /** Kurz gesperrt ohne Grundtext, solange ein anderer Schreibweg derselben Art läuft. */
  wartet?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <span
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: token.marginXS,
      }}
    >
      <Button
        data-lfh={lfh}
        aria-label={name}
        disabled={gesperrt != null || wartet}
        loading={laeuft}
        onClick={onClick}
      >
        {text}
      </Button>
      {gesperrt && (
        <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>{gesperrt}</span>
      )}
    </span>
  );
}

export function RueckmeldungKnopf({ erfassen }: { erfassen: RueckmeldungErfassen }) {
  return (
    <AuswegKnopf
      lfh="rueckmeldung-erfassen"
      text="Rückmeldung erfassen"
      onClick={'onOeffnen' in erfassen ? erfassen.onOeffnen : undefined}
      gesperrt={'gesperrt' in erfassen ? erfassen.gesperrt : null}
    />
  );
}

/** „Desinfektion erfassen“ setzt den Posten wieder einsatzbereit, mit Quittung und Rückweg. */
export function DesinfektionKnopf({
  erfassen,
  posten,
}: {
  erfassen: DesinfektionErfassen;
  posten: string | null;
}) {
  return (
    <AuswegKnopf
      lfh="desinfektion-erfassen"
      text="Desinfektion erfassen"
      name={posten ? `Desinfektion erfassen für ${posten}` : undefined}
      onClick={'onErfassen' in erfassen ? erfassen.onErfassen : undefined}
      gesperrt={'gesperrt' in erfassen ? erfassen.gesperrt : null}
      laeuft={'onErfassen' in erfassen ? erfassen.laeuft : undefined}
      wartet={'onErfassen' in erfassen ? erfassen.wartet : undefined}
    />
  );
}
