import { Typography } from 'antd';
import AnzeigeLeisten, { ANZEIGE_LEISTEN_BREITE } from '../../components/AnzeigeLeisten';
import { Paneel } from '../../components/instrument';

/**
 * Reiter „Umstände“ der Einsatz-Einstellungen (LLH-1730, Spec `benutzermenue`, „Anzeige auch in den
 * Einsatz-Einstellungen und im Profil“): Licht, Hand und Helligkeit, dort, wo man Einstellungen
 * sucht, nicht nur hinter den Initialen. Im neuen Rahmen fehlt der Reiter (LLH-2688): dort stehen
 * sie allein unter „Umstände“ im Kopf.
 *
 * EINE GERÄTEEINSTELLUNG, KEINE DES EINSATZES: kein Formular, kein Speichern-Knopf, kein Recht, auch
 * im abgeschlossenen Einsatz bedienbar (der Rahmen zeigt hier keinen Rechtehinweis). Dieselben
 * Leisten wie im Benutzermenü, also derselbe Wert.
 */
export default function EinsatzAnzeige() {
  return (
    <Paneel titel="Umstände dieses Geräts" koerperPolster>
      <Typography.Paragraph type="secondary">
        Gilt nur auf diesem Gerät, nicht für den Einsatz.
      </Typography.Paragraph>
      <div style={{ maxWidth: ANZEIGE_LEISTEN_BREITE }}>
        <AnzeigeLeisten hasTitel={false} />
      </div>
    </Paneel>
  );
}
