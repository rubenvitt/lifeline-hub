import { Alert, App, Form, Input, Typography, theme } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { stelleSchwaerzungsantrag } from '../api/aufbewahrung';
import { globalKeys } from '../api/queryKeys';
import type { AntragZielArt, NeuerSchwaerzungsantrag } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { ZIEL_ART } from './archivText';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import { serverJetzt } from '../offline/serveruhr';

/**
 * Rückfrage vor einem Löschersuchen nach Art. 17 (LFH-751, Spec `aufbewahrung-loeschersuchen`,
 * „Rückfrage vor dem Antrag“).
 *
 * Das Ziel steht nur pseudonym im Dialog (Einsatznummer bzw. `R-042`, `EK-17` …). Pflicht sind
 * das Aktenzeichen und das Eintippen der Kennung; erst wenn beides passt, lässt sich absenden
 * (`gesperrt`). Rot (`unumkehrbar`): nach 24 Stunden vollzieht der Purge-Lauf ohne Rückweg.
 * Beim Personen-Antrag nennt der Dialog, was bleibt — Erwähnungen in Freitexten und im ETB —
 * und den Einsatz-Antrag als Weg zur vollständigen Entfernung.
 *
 * Fehler (409, 422) stehen mit dem Wortlaut des Servers im Dialog; `mutateAsync` lehnt ab, die
 * Hülle lässt die Felder stehen.
 */

/** Ziel des Antrags, wie Akte bzw. Personensuche es kennen. */
export interface AntragZielWahl {
  art: AntragZielArt;
  /** Fehlt beim Einsatz. */
  id?: number;
  /** Einsatznummer bzw. Kennung der Person — einzutippen. */
  kennung: string;
}

interface AntragWerte {
  aktenzeichen?: string;
  bestaetigung?: string;
}

/** Frühester Vollzug, gerechnet ab dem Öffnen der Rückfrage (UTC, DB-Format). Der Server
 *  rechnet ab dem Antrag; die Anzeige liegt also höchstens um die Bedenkzeit davor. */
export function vollzugAb(jetzt: Date): string {
  return new Date(jetzt.getTime() + 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

/** Ob die eingetippte Kennung passt — wie der Server: getrimmt, exakt. */
export function kennungPasst(eingabe: string | undefined, kennung: string): boolean {
  return (eingabe ?? '').trim() === kennung;
}

/** Was der Vollzug eines Personen-Antrags entfernt. Bei Betroffenen auch ihre Fotos und Dateien
 *  samt Datei (LFH-757, `PERSONENANHAENGE` im Backend). */
export function personenUmfang(art: AntragZielArt): string {
  return art === 'betroffene'
    ? 'Name, Kontakt, Adresse und Notizen dieser Person sowie ihre Fotos und Dateien'
    : 'Name, Kontakt, Adresse und Notizen dieser Person';
}

/** Reiner Body-Bau — ohne Render prüfbar. */
export function antragBody(ziel: AntragZielWahl, werte: AntragWerte): NeuerSchwaerzungsantrag {
  return {
    ziel: ziel.id == null ? { art: ziel.art } : { art: ziel.art, id: ziel.id },
    aktenzeichen: (werte.aktenzeichen ?? '').trim(),
    bestaetigung: (werte.bestaetigung ?? '').trim(),
  };
}

interface SchwaerzungsantragDialogProps {
  einsatzId: number;
  ziel: AntragZielWahl;
  /** Der Einsatz ist archiviert (LLH-1712): der Einsatz-Antrag löscht das Archiv. */
  archiv?: boolean;
  /** Der Einsatz ist archiviert, aber noch in der Karenz (LLH-2635): der Einsatz-Antrag schwärzt
   *  und löscht das Archiv. */
  archivInKarenz?: boolean;
  onSchliessen: () => void;
}

export default function SchwaerzungsantragDialog({
  einsatzId,
  ziel,
  archiv = false,
  archivInKarenz = false,
  onSchliessen,
}: SchwaerzungsantragDialogProps) {
  const qc = useQueryClient();
  const { token } = theme.useToken();
  const [faellig] = useState(() => vollzugAb(serverJetzt().toDate()));
  const { message } = App.useApp();
  const [form] = Form.useForm<AntragWerte>();
  const aktenzeichen = Form.useWatch('aktenzeichen', form);
  const bestaetigung = Form.useWatch('bestaetigung', form);
  const istEinsatz = ziel.art === 'einsatz';
  const zielText = `${ZIEL_ART[ziel.art]} ${ziel.kennung}`;
  const bereit = (aktenzeichen ?? '').trim().length > 0 && kennungPasst(bestaetigung, ziel.kennung);

  const mutation = useMutation({
    mutationFn: (body: NeuerSchwaerzungsantrag) => stelleSchwaerzungsantrag(einsatzId, body),
    onSuccess: () => {
      // Präfix: Übersicht, Akte (Zustand, Register) und Antragsliste.
      void qc.invalidateQueries({ queryKey: globalKeys.aufbewahrung() });
      message.success('Löschersuchen erfasst — Vollzug in 24 Stunden');
    },
  });

  return (
    <ErfassungsModal<AntragWerte>
      offen
      titel={`Löschersuchen: ${zielText}`}
      form={form}
      initialValues={{ aktenzeichen: '', bestaetigung: '' }}
      erfassenText={istEinsatz ? 'Einsatz schwärzen lassen' : 'Person schwärzen lassen'}
      unumkehrbar
      gesperrt={!bereit}
      laeuft={mutation.isPending}
      onErfassen={async (werte) => {
        await mutation.mutateAsync(antragBody(ziel, werte));
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: token.margin }}
        title={
          <span data-lfh="antrag-faellig">
            Nach 24 Stunden unwiderruflich — Vollzug ab etwa <ZeitAnzeige wert={faellig} />
          </span>
        }
        description={
          istEinsatz && archiv
            ? 'Löscht alle Blöcke des Archivs unwiderruflich. Heruntergeladene Blöcke erreicht das nicht. Bis zum Vollzug zurücknehmbar.'
            : istEinsatz && archivInKarenz
              ? 'Schwärzt alle personenbezogenen Angaben und löscht alle Blöcke des Archivs unwiderruflich. Heruntergeladene Blöcke erreicht das nicht. Bis zum Vollzug zurücknehmbar.'
              : istEinsatz
                ? 'Schwärzt alle personenbezogenen Angaben, unabhängig von Frist und Karenz. Das Einsatztagebuch bleibt im Wortlaut. Bis zum Vollzug zurücknehmbar.'
                : `Entfernt ${personenUmfang(ziel.art)}. Bis zum Vollzug zurücknehmbar.`
        }
      />
      {!istEinsatz && (
        <Typography.Paragraph type="secondary" data-lfh="antrag-freitext-hinweis">
          Erwähnungen in Freitexten (Einsatztagebuch, Chat, Führungsmodule) bleiben stehen.
        </Typography.Paragraph>
      )}
      <Feld
        label="Aktenzeichen des Löschersuchens"
        name="aktenzeichen"
        extra="Ohne Namen; bleibt im Einsatztagebuch stehen"
        rules={[
          pflicht('Aktenzeichen', { whitespace: true }),
          { max: 64, message: 'Höchstens 64 Zeichen' },
        ]}
      >
        <Input autoComplete="off" />
      </Feld>
      <Feld
        label={`Zur Bestätigung „${ziel.kennung}“ eintippen`}
        name="bestaetigung"
        rules={[
          {
            validator: (_, wert: string | undefined) =>
              kennungPasst(wert, ziel.kennung)
                ? Promise.resolve()
                : Promise.reject(new Error(`Die Kennung lautet ${ziel.kennung}`)),
          },
        ]}
      >
        <Input autoComplete="off" />
      </Feld>
      <SpeicherFehler fehler={mutation.error} titel="Löschersuchen nicht erfasst" />
    </ErfassungsModal>
  );
}
