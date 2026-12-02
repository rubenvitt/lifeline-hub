import { useAuth } from '../auth/AuthContext';
import AdminPage from '../components/AdminPage';
import { NUR_BETREIBER } from '../components/nurAnsicht';
import { RechteHinweis } from '../components/SpeicherHinweis';
import OfflineKartenVerwaltung from './OfflineKartenVerwaltung';
import { istBetreiber } from '../einsatz/schreibrecht';

/** Admin-Sektion `/admin/karten/offline` — Offline-Karten-Manager. Schreiben nur der Betreiber
    (LLH-2222); alle anderen sehen „Nur Ansicht · nur Betreiber“ (LFH-1078, keine Erklärung im Text). */
export default function KartenOfflineSektion() {
  const { benutzer } = useAuth();
  const betreiber = istBetreiber(benutzer);
  return (
    <AdminPage
      titel="Offline-Karten"
      // Betreiber: kein `hinweis`, sonst trüge AdminPage einen leeren Abstand.
      hinweis={betreiber ? undefined : <RechteHinweis sichtbar text={NUR_BETREIBER} />}
    >
      <OfflineKartenVerwaltung />
    </AdminPage>
  );
}
