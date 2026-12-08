import type { DocumentInboxItem, InboxStatus } from '../../api/types';
import type { StatusTon } from '../../components/instrument';

/**
 * Herkunft eines Eingangs (LLH-2292, Spec „Oberfläche“): die Person, die abgelegt hat, oder bei
 * einem Externen „Extern: Name, Stelle“. Name und Stelle hat der Externe selbst eingetragen;
 * ungeprüft, darum das Präfix.
 */
export function eingangHerkunft(
  e: Pick<DocumentInboxItem, 'origin' | 'sender_name' | 'sender_unit' | 'filed_by_name'>,
): string {
  if (e.origin === 'external') {
    const teile = [e.sender_name, e.sender_unit].filter((t): t is string => !!t);
    return `Extern: ${teile.join(', ') || 'unbekannt'}`;
  }
  return e.filed_by_name ?? 'Unbekannt';
}

/** Titel-Vorschlag der Übernahme: der Dateiname ohne Endung. */
export function titelAusDateiname(name: string | null | undefined): string {
  if (!name) return '';
  return name.replace(/\.[^.]+$/, '');
}

/** Stand eines eigenen Eingangs („Meine Eingänge“). */
export const EINGANG_STAND: Record<InboxStatus, { wort: string; ton: StatusTon }> = {
  open: { wort: 'offen', ton: 'bedien' },
  accepted: { wort: 'übernommen', ton: 'normal' },
  discarded: { wort: 'verworfen', ton: 'neutral' },
};
