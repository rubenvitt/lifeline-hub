import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { KOPPELN_PFAD } from '../routing/deeplinks';

/**
 * „Gerät abmelden“ am Gerät selbst, ein Weg für das Gerätemenü der Hülle (`GeraeteMenue`) und
 * das Großbild-Menü des Lagemonitors (LLH-2333). Die Sitzung endet; zurück kommt das Gerät nur
 * mit einem neuen Code der Einsatzleitung, deshalb fragen beide Menüs vorher zurück (LFH-363).
 *
 * `abmelden` gibt erst nach dem Serverruf zurück. Gehört die Sitzung inzwischen jemand anderem
 * (412, LFH-387), liefert `logout` `false`: dann bleibt das Gerät, wo es ist.
 */
export function useGeraetAbmelden() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [meldetAb, setMeldetAb] = useState(false);

  async function abmelden() {
    setMeldetAb(true);
    try {
      if (await logout()) void navigate(KOPPELN_PFAD, { replace: true });
    } finally {
      setMeldetAb(false);
    }
  }

  return { abmelden, meldetAb };
}
