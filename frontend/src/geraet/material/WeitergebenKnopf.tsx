import { Button } from 'antd';
import { useNavigate } from 'react-router';
import type { EinsatzMaterial } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { geraetMaterialWeitergebenPfad } from '../../routing/deeplinks';
import { geraetDarf } from '../geraetSicht';
import { AUS_DEM_REITER } from './MaterialWeitergebenSeite';
import { weitergebbar } from './weitergebenKern';

/**
 * „Weitergeben“ im Kopf der Zählseite und des Gerätestatus am BR-Tablet (LLH-2555): derselbe Weg
 * wie an der Materialzeile der Raum-Seite (LLH-2537), nur im Reiter „Material“. Die Liste behält
 * ihren einen Knopf je Zeile (Entwurf LLH-2298, Board 1); deshalb steht das Weitergeben erst auf
 * der Seite des Postens. Ohne Fähigkeit (UHS-Geräte) und ohne Rest im Raum fehlt der Knopf; ohne
 * Verbindung sperrt die Weitergeben-Seite selbst.
 */
export function WeitergebenKnopf({ em }: { em: EinsatzMaterial }) {
  const { geraet } = useAuth();
  const navigate = useNavigate();
  if (!geraet || !geraetDarf(geraet, 'br-material-weitergeben') || weitergebbar(em) === 0) {
    return null;
  }
  return (
    <Button
      aria-label={`${em.bezeichnung} weitergeben`}
      onClick={() =>
        void navigate(geraetMaterialWeitergebenPfad(geraet.einsatz_id, em.id), {
          state: AUS_DEM_REITER,
        })
      }
    >
      Weitergeben
    </Button>
  );
}
