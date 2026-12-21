import { useQuery } from '@tanstack/react-query';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import { listeNachforderungen } from '../api/nachforderungen';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import type { EinsatzAnzeige } from '../api/types';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import type { SeitenAnfangEinstieg, SeitenAnfangUnterwegs } from '../components/SeitenAnfang';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useModulFreigaben, useSprungSperre } from '../einsatz/useSprungSperre';
import { IconHierarchie } from '../icons';
import { nachforderungenPfad } from '../routing/deeplinks';
import { istErwartet } from './erwartet';

/**
 * Gemeinsame Wege der Startfläche leerer Kräftelisten (LLH-2640, `components/SeitenAnfang.tsx`):
 * Material, Fahrzeuge, Personen und die Kräfte-Tafel bieten „Einheit aus Vorlage bilden“ und das
 * Band „erwartet“ nach denselben Regeln an. Beide Quellen laden erst, wenn die Seite `aktiv`
 * meldet (die Liste ist geladen und leer), und teilen den Cache mit Dialog und Nachforderungen.
 */

/** Was eine Vorlage für diesen Weg mitbringen muss; `alle` zählt jede aktive Vorlage. */
export type VorlagenInhalt = 'material' | 'fahrzeuge' | 'personal' | 'alle';

const VORLAGEN_WORT: Record<VorlagenInhalt, readonly [string, string]> = {
  material: ['Vorlage mit Beladung', 'Vorlagen mit Beladung'],
  fahrzeuge: ['Vorlage mit Fahrzeugen', 'Vorlagen mit Fahrzeugen'],
  personal: ['Vorlage mit Personal', 'Vorlagen mit Personal'],
  alle: ['Vorlage', 'Vorlagen'],
};

/** Ein- oder Mehrzahl zur Zahl; unbekannt (`null`) nimmt die Mehrzahl. */
export function zahlWort(zahl: number | null | undefined, [eins, mehr]: readonly [string, string]) {
  return zahl === 1 ? eins : mehr;
}

/**
 * Was aus dem Stamm noch zu disponieren ist: der Stamm im Dienst ohne das, was dieser Einsatz
 * schon führt oder entlassen hat (dieselbe Regel wie die Dialoge „… disponieren“). Unbekannt,
 * solange eine der Listen fehlt.
 */
export function freiImStamm(
  stamm: readonly { id: number }[] | undefined,
  belegt: readonly (readonly (number | null | undefined)[] | undefined)[],
): number | null {
  if (stamm === undefined || belegt.some((b) => b === undefined)) return null;
  const vergeben = new Set(belegt.flatMap((b) => b ?? []).filter((x) => x != null));
  return stamm.filter((s) => !vergeben.has(s.id)).length;
}

interface VorlagenWeg {
  /** Die Kachel, oder keine: Modul Einheiten gesperrt oder keine passende Vorlage. */
  einstiege: SeitenAnfangEinstieg[];
  /** Darf die Seite „Einheit bilden“ öffnen (Freigabe und Schreibrecht Einheiten)? */
  bildbar: boolean;
}

/**
 * „Einheit aus Vorlage bilden“ (öffnet `EinheitBildenDialog`): nur mit freiem Modul Einheiten und,
 * sobald bekannt, mindestens einer passenden Vorlage; solange die Zahl lädt, steht die Kachel mit
 * „—“. Der Weg schreibt Einheiten und nennt deren Sperre selbst.
 */
export function useVorlagenWeg({
  einsatzId,
  einsatz,
  aktiv,
  inhalt,
  onBilden,
  ohneVorlage = false,
}: {
  einsatzId: number;
  einsatz: EinsatzAnzeige | undefined;
  aktiv: boolean;
  inhalt: VorlagenInhalt;
  onBilden: () => void;
  /**
   * Ohne passende Vorlage steht statt der Kachel „Einheit ohne Vorlage bilden“ (der Dialog bildet
   * auch ohne Vorlage; „Einheit bilden“ allein hieße wie der Kopfknopf). Für die Kräfte-Tafel, deren leerer Zustand diesen Weg schon vor LLH-2640 bot.
   */
  ohneVorlage?: boolean;
}): VorlagenWeg {
  const sprungGesperrt = useSprungSperre(einsatzId);
  const frei = !sprungGesperrt('einheiten');
  const vorlagenQuery = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('aktiv'),
    queryFn: () => loadEinheitVorlagen('aktiv'),
    enabled: aktiv && frei,
  });
  const darf = darfImEinsatzSchreiben(einsatz, 'einheiten');
  const zahl = vorlagenQuery.data?.filter((v) => inhalt === 'alle' || v[inhalt].length > 0).length;
  const mitVorlage = (zahl ?? 1) > 0;
  const steht = frei && (mitVorlage || ohneVorlage);
  const gesperrt = darf || !einsatz ? null : einsatzRechteGrund(einsatz, 'einheiten');
  return {
    bildbar: frei && darf,
    einstiege: !steht
      ? []
      : mitVorlage
        ? [
            {
              label: 'Einheit aus Vorlage bilden',
              icon: IconHierarchie,
              zahl: zahl ?? null,
              zahlWort: zahlWort(zahl, VORLAGEN_WORT[inhalt]),
              onClick: onBilden,
              gesperrt,
            },
          ]
        : [
            {
              label: 'Einheit ohne Vorlage bilden',
              icon: IconHierarchie,
              onClick: onBilden,
              gesperrt,
            },
          ],
  };
}

/**
 * Das Band „n Nachforderungen erwartet“ mit „Eintreffen buchen“ (Nachträge des Entwurfs): alle
 * zugesagten und unterwegs befindlichen Nachforderungen mit Restmenge, wie der Block „Erwartet“.
 * Ohne Freigabe Nachforderungen kein Abruf und kein Band.
 */
export function useErwartetBand(einsatzId: number, aktiv: boolean): SeitenAnfangUnterwegs | null {
  const freigaben = useModulFreigaben(einsatzId);
  const frei = istKeyFreigegeben('nachforderungen', freigaben);
  const nfQuery = useQuery({
    // Derselbe Schlüssel und Abruf wie `NachforderungenPage`: ein Cache-Fach, live.
    queryKey: einsatzKeys.nachforderungen(einsatzId),
    queryFn: () => listeNachforderungen(einsatzId, {}),
    enabled: aktiv && frei,
  });
  if (!frei || !nfQuery.data) return null;
  const zahl = nfQuery.data.filter((n) => istErwartet(n)).length;
  return {
    zahl,
    wort: zahlWort(zahl, ['Nachforderung erwartet', 'Nachforderungen erwartet']),
    aktion: { label: 'Eintreffen buchen', pfad: nachforderungenPfad(einsatzId) },
  };
}
