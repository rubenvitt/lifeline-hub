import { Marke, useRollen } from '../../components/instrument';

/**
 * Marke „neu“ an einem Recht, einer Zeile oder Gruppe, die seit dem Katalogstand der Rolle
 * dazukam (LLH-2528, Server `new_permissions`). `aufFlaeche2`: auf einer Zeile mit `flaeche2`
 * (Kategoriekopf der Matrix) hebt sie sich mit `flaeche3` ab.
 */
export default function NeuMarke({ aufFlaeche2 = false }: { aufFlaeche2?: boolean }) {
  const { token, rollen } = useRollen();
  return (
    <Marke
      data-lfh="neues-recht"
      style={{
        marginInlineStart: token.marginXS,
        ...(aufFlaeche2 ? { background: rollen.flaeche3 } : {}),
      }}
    >
      neu
    </Marke>
  );
}
