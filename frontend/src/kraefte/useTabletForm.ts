import { useViewport } from '../components/useViewport';
import { useDichte } from '../theme/ThemeModeProvider';

/**
 * Tablet-Form der Kräfte-Tafel und des Arbeitsplatzes (LLH-2544, Entwurf E1): sie gilt, sobald die
 * Dichte `komfortabel` oder `handschuh` ist, also bei Bedienung mit dem Finger (die Dichte belegt
 * sich bei grobem Zeiger selbst mit `komfortabel` vor, `useViewport`). Der Fükw mit Maus
 * (`kompakt`) behält die volle Form in jeder Breite; nach Breite allein ließe sich das Tablet
 * (1280 px) nicht vom Fükw-Laptop trennen. Unter `md` bleibt die Handy-Form.
 */
export function useTabletForm(): boolean {
  const { dichte } = useDichte();
  const { abBreite } = useViewport();
  return dichte !== 'kompakt' && abBreite('md');
}
