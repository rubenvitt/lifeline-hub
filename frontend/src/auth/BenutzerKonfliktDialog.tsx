import { Button, Flex, Modal } from 'antd';
import { useLayoutEffect } from 'react';
import { useAuth } from './AuthContext';
import { Stapel } from '../components/instrument';
import { seiteNeuLaden } from './seiteNeuLaden';

/**
 * Benutzerkonflikt (LFH-387): in einem anderen Tab dieses Browsers hat sich jemand anderes
 * angemeldet, die originweite Sitzung gehört nicht mehr dem Benutzer, den dieser Tab zeigt.
 *
 * Der Dialog blockiert — kein Kreuz, kein Escape, kein Klick auf die Maske —, weil es aus
 * diesem Zustand nur einen sinnvollen Weg gibt: Schreibanfragen dieses Tabs tragen weiter den
 * bisherigen Benutzer und scheitern am Server mit 412, bis die Person den neuen übernimmt.
 * Genau EINE Aktion: „Als <neu> weiterarbeiten“ lädt die Startseite neu. Bewusst KEIN Umstellen
 * im laufenden Baum: die Seite des bisherigen Benutzers bliebe dabei montiert, ihr
 * Navigationsschutz hielte den Seitenwechsel an, und Autosave oder „Speichern und weiter“
 * schrieben ihren Entwurf mit der Kennung des NEUEN Benutzers. Beim Neuladen trägt alles, was
 * die alte Seite noch absenden will, weiter die Kennung des bisherigen — der Server lehnt es mit
 * 412 ab. Query-Cache und Seitenzustand gehen mit dem Neuladen, der frische Tab lädt den neuen
 * Benutzer über `GET /api/auth/me`.
 *
 * Kein Erfassungsformular, deshalb nicht `components/Erfassung.tsx`. Gehört ins
 * Sitzungs-Layout neben die Sitzungswache (`App.tsx`), innerhalb von Router und QueryClient.
 */
/**
 * Undurchsichtige Abdeckung wie im `SitzungBeendetDialog` (LLH-1770). Wer sie setzt, ruft auch
 * `useSeiteVerdeckt`: die Maske allein verdeckt nur am Bildschirm.
 */
export const VERDECKT = {
  zIndex: 2100,
  classNames: { mask: 'lfh-sitzung-beendet-maske' },
  styles: { mask: { background: 'var(--lfh-grund)', opacity: 1, backdropFilter: 'none' } },
} as const;

/** Wie viele verdeckende Dialoge gerade stehen; das Merkmal fällt erst mit dem letzten. */
let verdeckende = 0;

/**
 * Merkmal `data-lfh-verdeckt` an `<html>`, solange `aktiv` (LLH-2206). Die Maske aus `VERDECKT`
 * ist ein Hintergrund und fehlt im Druck ohne „Hintergrundgrafiken“; am Merkmal blendet
 * `druck/druck.css` im Druck jeden Seiteninhalt aus, nur der verdeckende Dialog bleibt stehen.
 * Layout-Effekt: das Merkmal steht schon mit dem ersten Bild des Dialogs.
 */
export function useSeiteVerdeckt(aktiv: boolean) {
  useLayoutEffect(() => {
    if (!aktiv) return;
    verdeckende += 1;
    document.documentElement.setAttribute('data-lfh-verdeckt', '');
    return () => {
      verdeckende -= 1;
      if (verdeckende === 0) document.documentElement.removeAttribute('data-lfh-verdeckt');
    };
  }, [aktiv]);
}

export default function BenutzerKonfliktDialog() {
  const { konflikt } = useAuth();
  useSeiteVerdeckt(konflikt?.ausUnterbrechung === true);

  if (!konflikt) return null;
  const { bisher, jetzt } = konflikt;

  return (
    <Modal
      open
      title="Anderer Benutzer angemeldet"
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      // Folgt er auf „Sitzung beendet“ (LLH-1770), hat `bisher` keine gültige Sitzung mehr:
      // die Seite bleibt dann so verdeckt wie unter jenem Dialog.
      {...(konflikt.ausUnterbrechung ? VERDECKT : {})}
      footer={
        <Flex justify="end">
          <Button type="primary" onClick={() => seiteNeuLaden('/einsaetze')}>
            {`Als ${jetzt.anzeigename} weiterarbeiten`}
          </Button>
        </Flex>
      }
    >
      <Stapel abstand="sm">
        <span>
          In einem anderen Tab ist jetzt <strong>{jetzt.anzeigename}</strong> angemeldet, dieser Tab
          gehörte <strong>{bisher.anzeigename}</strong>.
        </span>
        <span>
          Unter {bisher.anzeigename} wird hier nichts mehr gespeichert. Vorgemerkte Einträge bleiben
          für {bisher.anzeigename} liegen.
        </span>
        <span>Ungesicherte Eingaben gehen verloren.</span>
      </Stapel>
    </Modal>
  );
}
