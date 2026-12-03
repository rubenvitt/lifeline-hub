import { useQuery } from '@tanstack/react-query';
import { loadHelfer } from '../../api/helfer';
import { einsatzKeys } from '../../api/queryKeys';
import { monoStil, schriftStil, useRollen } from '../../components/instrument';
import { verbindungsVerweis } from '../../components/verbindungen';
import { IconTelefon } from '../../icons';

/**
 * Helfer-App im Seitenblick der Kräfteübersicht (LLH-2393, Board `Kraefte.dc.html`): eine Person
 * mit aktivem Helfer trägt neben dem Namen das Zeichen „Helfer-App“ und rechts die Telefonnummer
 * als `tel:`-Link, ohne Nummer „kein Telefon“. Die Übersicht kommt vom Leitungs-Endpunkt; wer ihn
 * nicht lesen darf, sieht nichts.
 */

export interface SeitenblickHelfer {
  phone: string | null;
}

/**
 * Aktive Helfer je `EinsatzPersonal`-Id. Fragt nur, solange `aktiv` (Seitenblick offen und
 * Einsatzleitung: der Endpunkt gibt anderen 403, und eine 403 auf eine Leseanfrage stößt im Client
 * die Sitzungsprüfung an). Ein Fehler, auch ein 403 bei veralteter Rolle, ergibt „keine Helfer“,
 * ohne Meldung und ohne Wiederholung. Gleicher Schlüssel wie der Bereich „Helfer“
 * (`EinsatzHelfer`) und das Band der Wartenden (`HelferWartenBand`): der Stand wird geteilt.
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

/**
 * Zeichen „Helfer-App“: das Telefon des Iconsatzes, gedämpft (Anzeige, nicht bedienbar; Rot ist
 * Marke). Das Icon selbst ist `aria-hidden`, den Namen trägt die Hülle.
 */
export function HelferZeichen() {
  const { rollen } = useRollen();
  return (
    <span
      role="img"
      aria-label="Helfer-App"
      style={{ display: 'inline-flex', flexShrink: 0, color: rollen.gedaempft }}
    >
      <IconTelefon />
    </span>
  );
}

/**
 * Rechts in der Zeile: die Nummer als Link in Mono, sonst „kein Telefon“ gedämpft. Eine Nummer
 * ohne wählbare Ziffern steht als Text da.
 */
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
  const verweis = verbindungsVerweis('mobil', phone);
  if (!verweis) {
    return (
      <span data-lfh="helfer-telefon" style={monoStil('monoKlein')}>
        {phone}
      </span>
    );
  }
  return (
    <a
      data-lfh="helfer-telefon"
      href={verweis}
      style={{ ...monoStil('monoKlein'), color: rollen.bedienText }}
    >
      {phone}
    </a>
  );
}
