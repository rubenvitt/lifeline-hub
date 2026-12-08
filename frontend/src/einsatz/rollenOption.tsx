import type { SelectProps } from 'antd';
import type { RollenWahl } from '../api/einsaetze';
import type { IncidentRole, MitgliedAnzeige } from '../api/types';
import { Textstufe } from '../components/instrument';
import { EINSATZ_ROLLE, type RollenBegriff } from './rollenVokabular';

/** Eine Option einer Rollenauswahl: `label` ist der Name, `darf` die zweite Zeile der Liste. */
export interface RollenOption<K extends string> {
  value: K;
  label: string;
  darf: string;
}

/**
 * Optionen einer Rollenauswahl aus dem Vokabular (LLH-1818), in der Reihenfolge des Records oder
 * der übergebenen. Das geschlossene Feld zeigt `label`, also nur den Namen: schmale Spalten
 * (Modul-Einstellungen) wachsen nicht.
 */
export function rollenOptionen<K extends string>(
  record: Record<K, RollenBegriff>,
  reihenfolge: readonly K[] = Object.keys(record) as K[],
): RollenOption<K>[] {
  return reihenfolge.map((k) => ({ value: k, label: record[k].name, darf: record[k].darf }));
}

/** Wert einer eigenen Rolle in einer Einsatzrollen-Auswahl: `eigene:<id>`, getrennt von den
 *  Schlüsseln der mitgelieferten. */
const EIGENE = 'eigene:';

/**
 * Eine wählbare Einsatzrolle (LLH-2282): mitgeliefert oder eigen. `wahl` geht an den Server,
 * `rechte` sagt vor dem Speichern, was die Rolle trägt (`null`, solange die Rollen nicht geladen
 * sind: dann fragt die Auswahl vorsichtshalber nach).
 */
export interface EinsatzRollenOption extends RollenOption<string> {
  wahl: RollenWahl;
  rechte: readonly string[] | null;
  /** In dieser Auswahl nicht wählbar (etwa über der Grenze der eigenen Rechte, LLH-2282). */
  disabled?: boolean;
}

/**
 * Die Rollen einer Einsatzrollen-Auswahl (Reiter „Zugriff“): die mitgelieferten mit Namen und
 * Darf-Zeile aus dem Vokabular, die eigenen mit ihrem Namen und der Zusammenfassung des Servers,
 * in der Folge von `GET /api/incident-roles`. Ohne geladene Rollen die vier mitgelieferten.
 */
export function einsatzRollenOptionen(rollen: readonly IncidentRole[] | undefined) {
  if (!rollen) {
    return (Object.keys(EINSATZ_ROLLE) as (keyof typeof EINSATZ_ROLLE)[]).map(
      (k): EinsatzRollenOption => ({
        value: k,
        label: EINSATZ_ROLLE[k].name,
        darf: EINSATZ_ROLLE[k].darf,
        wahl: { einsatz_rolle: k },
        rechte: null,
      }),
    );
  }
  return rollen.flatMap((r): EinsatzRollenOption[] => {
    if (r.builtin) {
      const begriff = EINSATZ_ROLLE[r.builtin];
      return [
        {
          value: r.builtin,
          label: begriff.name,
          darf: begriff.darf,
          wahl: { einsatz_rolle: r.builtin },
          rechte: r.permissions,
        },
      ];
    }
    if (r.id == null) return [];
    return [
      {
        value: `${EIGENE}${r.id}`,
        label: r.name,
        darf: r.summary,
        wahl: { rolle_id: r.id },
        rechte: r.permissions,
      },
    ];
  });
}

/** Der Wert der Rolle eines Mitglieds in dieser Auswahl. */
export function einsatzRollenWert(m: Pick<MitgliedAnzeige, 'rolle_id' | 'einsatz_rolle'>): string {
  return m.rolle_id != null ? `${EIGENE}${m.rolle_id}` : m.einsatz_rolle;
}

/**
 * Liste einer Rollenauswahl in einer schmalen Spalte (Reiter Zugriff, Modul-Einstellungen): breit
 * genug, dass die Darf-Zeile höchstens zweizeilig umbricht, und hoch genug für alle Stufen ohne
 * Scrollen. Breite Felder (Benutzerdialog) behalten die Breite des Felds.
 */
export const ROLLEN_LISTE_SCHMAL = { popupMatchSelectWidth: 340, listHeight: 400 } as const;

/**
 * `optionRender` jeder Rollenauswahl: in der aufgeklappten Liste unter dem Namen klein, was die
 * Rolle darf (`frontend/AGENTS.md`, „Begriffe“, und die Ausnahme in „Texte: zeigen statt
 * erklären“). Muster wie die Zeit unter dem Stand der Lagekarte (`SnapshotLeiste.tsx`).
 */
export const rollenOptionRender: NonNullable<SelectProps['optionRender']> = ({ data }) => {
  const darf = (data as Partial<RollenOption<string>>).darf;
  return (
    <div style={{ whiteSpace: 'normal' }}>
      <div>{data.label}</div>
      {darf && (
        <Textstufe stufe="textKlein" ton="gedaempft">
          {darf}
        </Textstufe>
      )}
    </div>
  );
};
