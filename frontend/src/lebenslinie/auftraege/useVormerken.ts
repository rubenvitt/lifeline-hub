import { useAuth } from '../../auth/AuthContext';
import { baueEintrag, laengenVerstoss } from '../../etb/schnellerfassungModell';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import { queueEinreihen } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';

/**
 * Hält einen Auftrag ohne Netz als Tagebucheintrag fest, der mit dem Netz von selbst hinausgeht. Erteilt
 * ist er damit nicht: Niemand bekommt ihn, und niemand quittiert.
 */
export function useVormerken(einsatzId: number) {
  const { benutzer } = useAuth();
  const { standard } = useStandardRufname();
  return async ({ an, inhalt }: { an: string; inhalt: string }): Promise<void> => {
    if (!benutzer) throw new Error('Nicht angemeldet');
    const metadaten = { von: standard?.von || benutzer.anzeigename, an };
    const verstoss = laengenVerstoss(inhalt, metadaten);
    if (verstoss) throw new Error(verstoss);
    await queueEinreihen(
      benutzer.id,
      einsatzId,
      baueEintrag({
        inhalt,
        typ: 'anordnung',
        metadaten,
        jetztIso: serverJetzt().toISOString(),
      }),
      aktuelleSpeicherKennung(),
    );
  };
}
