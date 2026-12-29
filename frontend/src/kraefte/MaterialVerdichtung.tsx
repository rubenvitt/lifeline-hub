import { Space } from 'antd';
import { Link } from 'react-router';
import type { EinsatzMaterial } from '../api/types';
import { Kennzahl, Kennzahlenband, useRollen, zahlenzeileAbstand } from '../components/instrument';
import { modulName } from '../einsatz/modulRegistry';
import { useHandyRahmen, useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { verdichteMaterial } from './materialVerdichtungKern';
import { verdichtungsLinkStil, verdichtungsTextfarbe } from './Verdichtungszeile';

/**
 * Die Materialaussage über der Materialliste (LLH-1093, design.md D10): „7 einsatzbereit · 3 im
 * Einsatz · 2 Ausfall“, gezählt in Posten über `verdichteMaterial` (dieselbe Zählung wie die
 * Material-Gruppenzeile im Meldebild). Sie steht an der Stelle der `Verdichtungszeile`, die auf
 * der Materialseite Personal und Fahrzeuge zählte. Die Gesamtzahl steht einmal, im Seitenkopf.
 *
 * Zahl vor Wort; nur Ausfall wird getönt und nur bei mehr als null, mit der Textrolle des
 * schwersten Status im Topf (Muster `verdichtungsTextfarbe`), das Wort ist der zweite Kanal.
 * Einsatzbereit und im Einsatz sind der Normalfall und bleiben ohne Farbe.
 *
 * Gezählt wird, was der Aufrufer hereinreicht: die ganze aktive Liste, nicht die gefilterte. Ohne
 * Daten (Laden, erster Fehler) behauptet die Zeile keine Null: sie hält nur ihren Platz, unsichtbar
 * und für Hilfsmittel verborgen. Erschiene sie erst mit den Daten, schöbe sie die Liste darunter
 * nach unten (CLS 0,10–0,13 bei 1024 und 390 px, Prüfliste LLH-1093, Kriterium 12).
 *
 * Am Handy im neuen Rahmen stehen die Zahlen als eine Zeile wie jedes Band (`Kennzahl.tsx`), der
 * Ausfall vorn. Den Sprung zu den Kräften trägt dort die Kopfzeile der Seite: Neben den Zahlen
 * machte er ihre Zeile so hoch wie ein Ziel.
 */
export default function MaterialVerdichtung({
  einsatzId,
  material,
  pfad,
}: {
  einsatzId: number;
  material: readonly EinsatzMaterial[] | undefined;
  pfad: string;
}) {
  const { token, rollen } = useRollen();
  const meldebildGesperrt = useSprungSperre(einsatzId)('kraefteuebersicht');
  const isRuhig = useRuhigeGestalt();
  const platzhalter = material == null;
  const v = verdichteMaterial(material ?? []);
  if (useHandyRahmen() !== null)
    return (
      <div
        data-testid={platzhalter ? 'material-verdichtung-platz' : 'material-verdichtung'}
        aria-hidden={platzhalter || undefined}
        style={{
          marginBlockEnd: zahlenzeileAbstand(token, false),
          ...(platzhalter ? { visibility: 'hidden' as const } : {}),
        }}
      >
        <Kennzahlenband beschriftung={platzhalter ? undefined : 'Material in Zahlen'}>
          <Kennzahl titel="Einsatzbereit" wort="einsatzbereit" wert={v.einsatzbereit} />
          <Kennzahl titel="Im Einsatz" wort="im Einsatz" wert={v.imEinsatz} />
          <Kennzahl titel="Ausfall" wert={v.ausfall} ton={v.ausfallRolle ?? 'neutral'} />
        </Kennzahlenband>
      </div>
    );
  const punkt = isRuhig ? null : <span aria-hidden>·</span>;
  return (
    <Space
      wrap
      size={isRuhig ? 'middle' : 'small'}
      align="center"
      data-testid={platzhalter ? 'material-verdichtung-platz' : 'material-verdichtung'}
      data-lfh={platzhalter ? undefined : 'verdichtungszeile'}
      aria-hidden={platzhalter || undefined}
      style={{
        marginBlockEnd: token.margin,
        ...(platzhalter ? { visibility: 'hidden' as const } : {}),
      }}
    >
      <span>{v.einsatzbereit} einsatzbereit</span>
      {punkt}
      <span>{v.imEinsatz} im Einsatz</span>
      {punkt}
      <span
        data-ton={v.ausfallRolle ?? undefined}
        style={
          v.ausfallRolle ? { color: verdichtungsTextfarbe(rollen, v.ausfallRolle) } : undefined
        }
      >
        {v.ausfall} Ausfall
      </span>
      {!meldebildGesperrt && (
        <Link to={pfad} style={verdichtungsLinkStil(token)}>
          {modulName('kraefteuebersicht')}
        </Link>
      )}
    </Space>
  );
}
