import { Navigate, useParams, useSearchParams } from 'react-router';
import { einheitDetailPfad, kraefteuebersichtPfad, parseRouteId } from '../routing/deeplinks';

/**
 * Die Route des Moduls „Einheiten“ (`/einsaetze/:id/einheiten`) seit LLH-2542: Die Gliederung
 * steht auf der Tafel der Seite „Kräfte“, jede Einheit hat ihren Arbeitsplatz
 * (`EinheitDetailPage`). Der Navigationseintrag „Einheiten“ bleibt und führt zur Tafel; das Modul
 * bleibt der Schlüssel der Freigaben und Rechte. Die Tafel öffnet auch, wo „Kräfte“ selbst zu ist:
 * Der Server gibt sie mit „Einheiten“ frei (`modul_freigabe`, LLH-2689).
 *
 * Bestands-Deeplinks `?einheit=<id>` (Lagekarte, Benachrichtigungen, alte Lesezeichen) öffnen den
 * Arbeitsplatz der Einheit. Ob es sie gibt, entscheidet dort die Seite: eine unbekannte zeigt
 * „nicht gefunden“ mit dem Weg zur Tafel, eine aufgelöste ihre lesende Ansicht (LLH-1266).
 * `replace`, damit der Zurück-Knopf nicht in der Weiterleitung hängen bleibt.
 */
export default function EinheitenWeiterleitung() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const [searchParams] = useSearchParams();
  const einheit = parseRouteId(searchParams.get('einheit') ?? undefined);
  return (
    <Navigate
      to={
        einheit != null ? einheitDetailPfad(einsatzId, einheit) : kraefteuebersichtPfad(einsatzId)
      }
      replace
    />
  );
}
