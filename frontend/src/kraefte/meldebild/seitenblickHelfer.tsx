import { useQuery } from '@tanstack/react-query';
import { loadHelfer } from '../../api/helfer';
import { einsatzKeys } from '../../api/queryKeys';
import { monoStil, schriftStil, useRollen } from '../../components/instrument';

/**
 * Helfer-App im Seitenblick der Kräfteübersicht (LLH-2393, Board `Kraefte.dc.html`): eine Person
 * mit aktivem Helfer trägt neben dem Namen das Zeichen „Helfer-App“ und rechts die Telefonnummer
 * als `tel:`-Link, ohne Nummer „kein Telefon“. Die Übersicht kommt vom Leitungs-Endpunkt; wer ihn
 * nicht lesen darf, sieht nichts.
 */

export interface SeitenblickHelfer {
  phone: string | null;
}

/** Wählbare Form für `tel:`: ohne Leerzeichen, „/“ und „-“. */
export function telefonZiel(nummer: string): string {
  return `tel:${nummer.replace(/[\s/-]/g, '')}`;
}

/**
 * Aktive Helfer je `EinsatzPersonal`-Id. Fragt nur, solange `aktiv` (Seitenblick offen und
 * Einsatzleitung: der Endpunkt gibt anderen 403, und eine 403 auf eine Leseanfrage stößt im Client
 * die Sitzungsprüfung an). Ein Fehler, auch ein 403 bei veralteter Rolle, ergibt „keine Helfer“,
 * ohne Meldung und ohne Wiederholung. Gleicher Schlüssel wie die Seite Helfergeräte: der Stand
 * wird geteilt.
 */
export function useSeitenblickHelfer(
  einsatzId: number,
  aktiv: boolean,
): ReadonlyMap<number, SeitenblickHelfer> {
  const { data } = useQuery({
    queryKey: einsatzKeys.helfer(einsatzId),
    queryFn: () => loadHelfer(einsatzId),
    enabled: aktiv,
    retry: false,
  });
  const karte = new Map<number, SeitenblickHelfer>();
  for (const h of data?.helpers ?? []) {
    if (h.state !== 'aktiv' || h.person == null) continue;
    karte.set(h.person.id, { phone: h.phone?.trim() || null });
  }
  return karte;
}

/** Zeichen „Helfer-App“: Telefon als Umriss in der Bedienfarbe (Rot ist Marke, nicht Bedienung). */
export function HelferZeichen() {
  const { rollen } = useRollen();
  return (
    <svg
      role="img"
      aria-label="Helfer-App"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke={rollen.bedienText}
      strokeWidth="2"
      style={{ flexShrink: 0 }}
    >
      <rect x="6" y="2" width="12" height="20" />
      <path d="M11 18h2" />
    </svg>
  );
}

/** Rechts in der Zeile: die Nummer als Link in Mono, sonst „kein Telefon“ gedämpft. */
export function HelferTelefon({ phone }: { phone: string | null }) {
  const { rollen } = useRollen();
  if (!phone) {
    return (
      <span
        data-lfh="helfer-kein-telefon"
        style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}
      >
        kein Telefon
      </span>
    );
  }
  return (
    <a
      data-lfh="helfer-telefon"
      href={telefonZiel(phone)}
      style={{ ...monoStil('monoKlein'), color: rollen.bedienText }}
    >
      {phone}
    </a>
  );
}
