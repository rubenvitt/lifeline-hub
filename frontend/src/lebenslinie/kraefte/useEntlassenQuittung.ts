import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { TafelRueckkehr } from '../../kraefte/tafel/EinheitEntlassen';

/** Wer auf der alten Seite eine Einheit entlässt, kommt mit ihr im `state` hierher zurück. */
export function useEntlassenQuittung(quittiere: (einheitId: number, name: string) => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const entlassen = (location.state as TafelRueckkehr | null)?.einheitEntlassen;
  const erledigt = useRef<string | null>(null);
  useEffect(() => {
    if (!entlassen || erledigt.current === location.key) return;
    erledigt.current = location.key;
    quittiere(entlassen.eid, entlassen.name);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [entlassen, location, navigate, quittiere]);
}
