import { theme } from 'antd';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { tagUndUhrzeit } from '../anzeige/zeitDarstellung';
import { kopfZelleStil } from '../components/Kopfleiste';
import { useKopfFarbe } from '../components/kopfGrund';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { IconUhr } from '../icons';
import { farbenDunkel, schrift, schriftskala } from '../theme/tokens';
import { useAuth } from './AuthContext';
import { anmeldungEndetStufe, oeffneErneuern } from './anmeldungEndet';

/**
 * Kopfhinweis vor der Höchstdauer der Anmeldung (LLH-2322, D7): ab 24 h vorher steht im Kopf, wann
 * die Anmeldung endet; ein Klick öffnet „Erneuern“ (`SitzungErneuernDialog`). Ruhig, solange mehr
 * als eine Stunde bleibt, danach in Achtung-Farbe. Im Stil der `SyncZelle`, schmal nur das Symbol
 * mit demselben zugänglichen Namen.
 *
 * Nichts bei einem gekoppelten Gerät (ohne Höchstdauer) und während einer Unterbrechung: dann
 * führt `SitzungBeendetDialog`.
 */
export default function AnmeldungEndetHinweis({
  kompakt,
  zelle,
}: {
  kompakt: boolean;
  zelle?: { padding: number };
}) {
  const { benutzer, unterbrechung } = useAuth();
  const jetzt = useMinutenTakt();
  const kopfFarbe = useKopfFarbe();
  const { konventionen } = useAnzeigeKonventionen();
  const { token } = theme.useToken();
  const endet = benutzer?.geraet == null ? benutzer?.sitzung_endet_spaetestens : null;
  const stufe = anmeldungEndetStufe(endet, jetzt);
  if (!endet || stufe === 'keine' || unterbrechung) return null;

  const zeit = tagUndUhrzeit(endet, konventionen);
  const farbe = kopfFarbe(stufe === 'gleich' ? farbenDunkel.achtung : farbenDunkel.gedaempft);
  const stil = kopfZelleStil(zelle ?? (kompakt ? { padding: token.paddingXS } : token));
  return (
    <button
      type="button"
      data-lfh="kopf-anmeldung-endet"
      data-stufe={stufe}
      // Name enthält den sichtbaren Wortlaut (WCAG 2.5.3) und sagt, was der Klick tut.
      aria-label={`Anmeldung endet ${zeit} – erneuern`}
      title={`Anmeldung endet ${zeit} – erneuern`}
      onClick={oeffneErneuern}
      style={{
        ...stil,
        background: 'none',
        border: 'none',
        ...(stil.borderInlineEnd ? { borderInlineEnd: stil.borderInlineEnd } : {}),
        ...(stil.borderInlineStart ? { borderInlineStart: stil.borderInlineStart } : {}),
        color: 'inherit',
        font: 'inherit',
        cursor: 'pointer',
      }}
    >
      <span aria-hidden="true" style={{ display: 'inline-flex', color: farbe }}>
        <IconUhr size={16} />
      </span>
      {!kompakt && (
        <span
          aria-hidden="true"
          style={{
            fontFamily: schrift.zahl,
            fontSize: schriftskala.meta.groesse,
            color: farbe,
            whiteSpace: 'nowrap',
          }}
        >
          {`ANMELDUNG ENDET ${zeit}`}
        </span>
      )}
    </button>
  );
}
