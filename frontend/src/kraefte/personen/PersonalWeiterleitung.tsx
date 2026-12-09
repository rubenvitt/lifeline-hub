import { Navigate, useParams, useSearchParams } from 'react-router';
import { einsaetzePfad, parseRouteId, personalPfad } from '../../routing/deeplinks';

/**
 * Die alte Adresse der Personalliste (`…/personal`, LLH-2543): Lesezeichen und Verweise landen in
 * der Ansicht „Personen“ der Kräfte. Die Zeilenmarke `?personal=<id>` geht mit; `replace`, damit
 * „Zurück“ nicht erneut auf der Altadresse landet.
 *
 * Gegatet wird nach dem Ziel: `modulAusPfad` ordnet die Altadresse der Kräfteübersicht zu
 * (`ALTPFAD_MODUL`), ohne Freigabe Personal zeigt die Ansicht ihre Sperre selbst.
 */
export default function PersonalWeiterleitung() {
  const einsatzId = parseRouteId(useParams().id);
  const [params] = useSearchParams();
  if (einsatzId == null) return <Navigate to={einsaetzePfad()} replace />;
  const zeile = Number(params.get('personal'));
  return (
    <Navigate
      to={personalPfad(einsatzId, {
        personal: Number.isInteger(zeile) && zeile > 0 ? zeile : undefined,
      })}
      replace
    />
  );
}
