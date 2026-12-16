import { Navigate, useLocation, useParams } from 'react-router';
import KommunikationsplanPage from '../pages/KommunikationsplanPage';
import {
  einsaetzePfad,
  funkplanPfad,
  isFruehereSprechgruppenAnsicht,
  parseFunkplanAnsicht,
  parseRouteId,
} from '../routing/deeplinks';

/**
 * Modulroute des Fernmeldewesens (LLH-2601, Entwurf LLH-2309): die Startseite ist der
 * Kommunikationsplan. Bis dahin lag hier der Funkplan, seine Darstellung stand als `?ansicht=` in
 * der Adresse; solche Lesezeichen und Verweise führen weiter auf den Funkplan, samt aller übrigen
 * Parameter und Anker. Eine unbekannte Darstellung verwirft schon der Funkplan; hier zeigt sie die
 * Startseite. `replace`, damit „Zurück“ nicht erneut auf der Altadresse landet. Die frühere
 * Darstellung „Sprechgruppen“ ist im Funkplan aufgegangen (LLH-2602): sie führt ebenfalls dorthin,
 * und der Funkplan räumt den Parameter.
 */
export default function FernmeldewesenStart() {
  const einsatzId = parseRouteId(useParams().id);
  const { search, hash } = useLocation();
  if (einsatzId == null) return <Navigate to={einsaetzePfad()} replace />;
  const params = new URLSearchParams(search);
  if (parseFunkplanAnsicht(params) != null || isFruehereSprechgruppenAnsicht(params)) {
    return <Navigate to={`${funkplanPfad(einsatzId)}${search}${hash}`} replace />;
  }
  return <KommunikationsplanPage />;
}
