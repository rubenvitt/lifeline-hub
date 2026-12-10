import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { theme } from 'antd';
import type { Gefahrengebiet, Gefahrentyp, Warnstufe } from '../../api/types';
import EinsatzZeichen from '../../zeichen/EinsatzZeichen';
import { useZeichenTheme } from '../../zeichen/useZeichenTheme';
import { gefahrTz } from '../lagekarte/taktischesZeichen';
import { GEFAHR_LABEL } from '../schaeden/gefahrWorte';
import { Augenbraue, Datenfeld, Datenraster, Stapel } from '../../components/instrument';
import { warnstufeKarte } from '../../theme/statusFarben';
import { datensatzAbfrage } from '../../command-palette/datensatzAbfrage';
import { VorschauZustand } from '../../command-palette/VorschauZustand';
import { gefahrenMatrixAbfrage } from './gefahrenMatrixAbfrage';
import GefahrenMatrixAuszug from './GefahrenMatrixAuszug';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { beurteilungText } from './beurteilung';
import { Status } from '../../components/instrument/Status';

/**
 * Höchste Warnstufe als Etikett wie auf der Gefahrenseite, aber mit „keine Stufe gesetzt" statt
 * „keine" — das läse sich hier als „nicht bewertet", und im Severity-MAX des Backends sind beide
 * Fälle nicht trennbar (LFH-357). Rolle und Farbe bleiben die der Karte.
 */
function hoechsteStufe(w: Warnstufe) {
  return w === 'keine'
    ? { ...warnstufeKarte.keine, label: 'keine Stufe gesetzt' }
    : warnstufeKarte[w];
}

/**
 * Lese-Vorschau eines Gefahrengebiets in der Sprungpalette. Das Gebiet kommt aus der Gebietsliste
 * (Name steht schon im Palettenkopf). Darunter der Matrixauszug aus demselben Fach wie die
 * Gefahrenseite (`gefahrenMatrixAbfrage`) — die einzige zusätzliche Abfrage dieser Sorte, mit
 * eigenem Lade- und Fehlerzustand.
 */
export default function GefahrengebietVorschau({
  einsatzId,
  id,
}: {
  einsatzId: number;
  id: number;
}) {
  const select = useCallback((liste: Gefahrengebiet[]) => liste.find((g) => g.id === id), [id]);
  const abfrage = useQuery({ ...datensatzAbfrage.gefahrengebiete(einsatzId), select });
  const { zeitpunkt } = useAnzeigeKonventionen();

  return (
    <VorschauZustand abfrage={abfrage} sorte="Das Gefahrengebiet">
      {(g) => (
        <Stapel abstand="md">
          <Datenraster spalten={2} beschriftung="Gebietsdaten">
            <Datenfeld label="Höchste Warnstufe">
              <Status darstellung={hoechsteStufe(g.hoechste_warnstufe)} />
            </Datenfeld>
            <Datenfeld label="Zonen" mono>
              {g.zonen_ids.length}
            </Datenfeld>
            {/* Statt der Zellzählung (LLH-1090): ob jemand die Matrix angesehen hat. */}
            <Datenfeld label="Beurteilung">{beurteilungText(g, zeitpunkt)}</Datenfeld>
            {/* Die Gefahren mit Zeichen und Wort, schwerste zuerst (LLH-2306). */}
            <Datenfeld label="Gefahren" breit>
              <GefahrenMitZeichen gefahren={g.gefahrentypen ?? []} />
            </Datenfeld>
          </Datenraster>
          {/* Erst mit vorhandenem Gebiet: für ein verschwundenes gäbe es keine Matrix. */}
          <MatrixAuszug einsatzId={einsatzId} gebietId={g.id} />
        </Stapel>
      )}
    </VorschauZustand>
  );
}

function GefahrenMitZeichen({ gefahren }: { gefahren: readonly Gefahrentyp[] }) {
  const zeichenTheme = useZeichenTheme();
  if (gefahren.length === 0) return <span data-testid="vorschau-gefahren">—</span>;
  return (
    <span data-testid="vorschau-gefahren">
      <Stapel als="span" richtung="zeile" umbruch abstand="sm">
        {gefahren.map((typ) => (
          <Stapel key={typ} als="span" richtung="zeile" abstand="xs" ausrichten="mitte">
            <span aria-hidden="true" style={{ display: 'inline-flex' }}>
              <EinsatzZeichen tz={gefahrTz(typ)} size={20} theme={zeichenTheme} />
            </span>
            <span>{GEFAHR_LABEL[typ]}</span>
          </Stapel>
        ))}
      </Stapel>
    </span>
  );
}

function MatrixAuszug({ einsatzId, gebietId }: { einsatzId: number; gebietId: number }) {
  const matrix = useQuery(gefahrenMatrixAbfrage(einsatzId, gebietId));
  const { token } = theme.useToken();
  return (
    <div>
      <Augenbraue style={{ display: 'block', marginBottom: token.marginSM }}>
        Bewertete Gefahren
      </Augenbraue>
      <VorschauZustand abfrage={matrix} sorte="Die Gefahrenmatrix">
        {(m) => <GefahrenMatrixAuszug matrix={m} />}
      </VorschauZustand>
    </div>
  );
}
