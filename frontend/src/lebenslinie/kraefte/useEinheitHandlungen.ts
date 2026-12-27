import { useCallback, type ComponentProps } from 'react';
import type { Einheit, EinsatzAnzeige } from '../../api/types';
import type { ModulKey } from '../../einsatz/modulRegistry';
import { hatRecht } from '../../einsatz/schreibrecht';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';
import type { KraefteFreigaben, KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import { etbPfad } from '../../routing/deeplinks';
import { useAblehnungen } from '../bausteine';
import type { EinheitAkte } from './EinheitAkte';
import { useEntlassen } from './useEntlassen';
import { useEntlassenQuittung } from './useEntlassenQuittung';
import {
  besatzungWeg,
  einheitWeg,
  fahrzeugWeg,
  funkWeg,
  handWeg,
  materialWeg,
  personWeg,
  zeitWeg,
  type Rueckwege,
} from './useRueckwege';
import type { useVerschieben } from './useVerschieben';

/** Der Stand gehört dem Fahrzeug; nur eine Einheit ohne Fahrzeuge hat einen eigenen. */
const hasEigenenStand = ({ status, fahrzeug_mitglieder }: Einheit) =>
  fahrzeug_mitglieder.length === 0 && (status.quelle === 'hand' || status.quelle === 'ohne');

type AkteRechte = Pick<ComponentProps<typeof EinheitAkte>, 'frei' | 'ziele' | 'handlungen'>;
type Verschieben = NonNullable<AkteRechte['handlungen']['verschieben']>;

interface Umgebung {
  einsatz: EinsatzAnzeige;
  lage: KraefteLage;
  frei: KraefteFreigaben;
  freiVon: (modul: ModulKey) => boolean | undefined;
  /** Warum die Person in diesem Modul nichts ändern darf. */
  schreibGrund: (modul: ModulKey) => string | undefined;
  ohneNetz?: string;
  wege: Rueckwege;
  namen: Namen;
  verschieben: ReturnType<typeof useVerschieben>;
  /** Die Adresse der Akte einer Einheit. */
  adresse: (id: number) => string;
  /** Für diese Einheit sucht jemand ein Ziel, `null` beendet es. */
  onZielwahl: (id: number | null) => void;
  wartend: Verschieben['wartend'];
  onUntereinheit: (id: number) => void;
}

/** Was die Person in der Akte einer Einheit sehen und an ihr ändern darf. */
export function useEinheitHandlungen({
  einsatz,
  lage,
  frei,
  freiVon,
  schreibGrund,
  ohneNetz,
  wege,
  namen,
  verschieben,
  adresse,
  onZielwahl,
  wartend,
  onUntereinheit,
}: Umgebung) {
  const { einheiten, personal, fahrzeuge } = lage.roh;
  const { clear } = verschieben;
  const { raeume } = useAblehnungen();
  const clearEinheit = useCallback(
    (id: number) => {
      clear(id);
      // Auch, was an ihrem Stand und an ihren Fahrzeugen nicht ging.
      raeume(adresse(id));
    },
    [clear, raeume, adresse],
  );
  const sachenVon = useCallback(
    (id: number) => [
      einheitWeg(id),
      handWeg(id),
      besatzungWeg(id),
      materialWeg(id),
      funkWeg(id),
      zeitWeg(id),
      ...personal.filter((p) => p.einheit_id === id).map((p) => personWeg(p.id)),
      ...fahrzeuge.filter((f) => f.einheit_id === id).map((f) => fahrzeugWeg(f.id)),
    ],
    [fahrzeuge, personal],
  );
  const { entlasse, quittiere } = useEntlassen(einsatz.id, wege, {
    sachenVon,
    onEntlassen: clearEinheit,
    onZurueck: clear,
    etb: freiVon('etb') === false ? undefined : etbPfad(einsatz.id),
  });
  useEntlassenQuittung(quittiere);

  return (id: number, zeile: RasterZeile | undefined): AkteRechte => {
    const einheit = einheiten.find((e) => e.id === id);
    const isAenderbar = !schreibGrund('einheiten');
    const fahrzeugGrund = schreibGrund('fahrzeuge');
    const isHelferFrei = hatRecht(einsatz, 'incident:helpers');
    const isOhneFahrzeug =
      lage.fahrzeugeZustand === 'daten' && !fahrzeuge.some((f) => f.einheit_id === id);
    return {
      frei: {
        ...frei,
        material: frei.material === true,
        nachforderungen: freiVon('nachforderungen') === true,
        helfer: isHelferFrei,
      },
      ziele: {
        personal: frei.personal === true,
        fahrzeuge: frei.fahrzeuge === true,
        material: frei.material === true,
        auftraege: frei.auftraege === true,
        abloesung: freiVon('abloesung') === true,
        helfer: isHelferFrei,
        geraete: isAenderbar && hatRecht(einsatz, 'incident:devices'),
      },
      handlungen: {
        isAenderbar,
        ohneNetz,
        wege,
        namen,
        verschieben: isAenderbar
          ? {
              laeuft: wege.isBelegt(einheitWeg(id)),
              frage: verschieben.fragen.get(id),
              onFrageZu: () => verschieben.closeFrage(id),
              onMove: (schritt) => void verschieben.move(schritt),
              onBeginn: () => onZielwahl(id),
              onAbbruch: () => onZielwahl(null),
              wartend,
            }
          : undefined,
        isStatusOffen: !fahrzeugGrund,
        handStand:
          isAenderbar && isOhneFahrzeug && einheit && hasEigenenStand(einheit)
            ? einheit
            : undefined,
        fahrzeugGrund,
        darfFernmelden: !schreibGrund('fernmeldewesen'),
        darfMaterial: !schreibGrund('material'),
        stamm: { personal: !schreibGrund('personal'), fahrzeuge: !fahrzeugGrund },
        sachen: sachenVon(id),
        entlassen: isAenderbar
          ? (vorschau) => entlasse(id, namen.einheit(id), vorschau)
          : undefined,
        onWeg: () => clearEinheit(id),
        onUntereinheit: () => onUntereinheit(id),
        isUebernahmeStornierbar:
          isAenderbar &&
          einheit?.nachforderung_id != null &&
          freiVon('nachforderungen') === true &&
          // Trägt der Storno sie aus einem Raum aus, braucht er dessen Schreibrecht.
          (!einheit.storno_bucht_aus_raum || !schreibGrund('bereitstellungsraeume')),
        uebernahme:
          zeile?.isNichtUebernommen && isAenderbar ? { isAbweisbar: !fahrzeugGrund } : undefined,
      },
    };
  };
}
