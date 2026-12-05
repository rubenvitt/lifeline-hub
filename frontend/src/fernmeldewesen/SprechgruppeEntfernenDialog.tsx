/**
 * Dialog „Sprechgruppe entfernen“ (LLH-2413): die Rückfrage vor dem Entfernen einer einsatzlokalen
 * Sprechgruppe. Tragen Stellen sie noch, nennt er sie (als Weg zum jeweiligen Datensatz) und löst
 * ihre Zuordnungen mit dem Entfernen in einem Zug: je Stelle über den Einzelweg der Skizze
 * (`SkizzenAktionen.loese`), dann `entferneSprechgruppe` (Kern: `sprechgruppeEntfernen.ts`).
 *
 * Er sperrt mit Grund, wenn die Teilnehmer nicht vollständig bekannt sind oder einer davon nicht
 * schreibbar ist: nichts wird gelöst, was er nicht sieht. Lehnt der Server ab (auch mit 409, weil
 * ein anderer Arbeitsplatz zwischen Lösen und Entfernen neu zugeordnet hat), bleibt der Dialog
 * offen und zeigt die neue Lage aus dem Netz. Solange er schreibt, ist Abbrechen gesperrt (wie
 * `SprechgruppeZuordnenDialog`). Montiert wird er nur, solange er offen ist.
 */
import { Form, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { KennungsLink } from '../components/kennungsLink';
import type { Fernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import { entferneSprechgruppeFolge, entfernenLage, entfernenSatz } from './sprechgruppeEntfernen';
import type { TeilnehmerAngabe } from './sprechgruppenplan';
import { teilnehmerZiel } from './sprechgruppeZuordnen';

export default function SprechgruppeEntfernenDialog({
  einsatzId,
  netz,
  sprechgruppeId,
  angabe,
  aktionen,
  gesperrtGrund = null,
  onSchliessen,
  onEntfernt,
}: {
  einsatzId: number;
  netz: Fernmeldenetz;
  sprechgruppeId: number;
  /** Vollständigkeit der Teilnehmer (`sprechgruppenplan.ts`); nur eine vollständige Angabe löst. */
  angabe: TeilnehmerAngabe;
  /** Der Schreibweg; `null`, wenn er gerade fehlt (ohne Verbindung, Schreibrecht entzogen). */
  aktionen: SkizzenAktionen | null;
  /** Warum der Schreibweg fehlt; steht im Dialog, solange `aktionen` fehlt. */
  gesperrtGrund?: string | null;
  onSchliessen: () => void;
  /** Läuft nur, wenn die Sprechgruppe entfernt ist (nicht bei „Abbrechen“), vor `onSchliessen`. */
  onEntfernt?: () => void;
}) {
  const [form] = Form.useForm();
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  const speicherung = useMemo<Speicherung>(
    () => ({ error: fehler, isPending: laeuft, reset: () => setFehler(null) }),
    [fehler, laeuft],
  );
  const lage = useMemo(
    () => entfernenLage(netz, sprechgruppeId, angabe, aktionen !== null),
    [netz, sprechgruppeId, angabe, aktionen],
  );

  // Die Sprechgruppe gibt es nicht mehr (von einem anderen Arbeitsplatz entfernt): schließen.
  const isGone = lage === null;
  useEffect(() => {
    if (isGone) onSchliessen();
  }, [isGone, onSchliessen]);

  if (lage === null) return null;

  const namen = lage.teilnehmer.map((s) => s.bezeichnung);
  const satz = entfernenSatz(lage.zeichen, namen);
  const namenText = namen.join(', ');
  const vorNamen = satz.slice(0, satz.indexOf(namenText));
  const nachNamen = satz.slice(vorNamen.length + namenText.length);

  return (
    <ErfassungsModal
      offen
      titel={`${lage.zeichen} entfernen?`}
      form={form}
      erfassenText={lage.teilnehmer.length > 0 ? 'Lösen und entfernen' : 'Entfernen'}
      unumkehrbar
      laeuft={laeuft}
      gesperrt={aktionen === null || lage.gesperrt !== null}
      speicherung={speicherung}
      onErfassen={async () => {
        // Der Weg von jetzt: fällt er während der Folge weg, scheitert die laufende Anfrage selbst.
        if (!aktionen) throw new Error(gesperrtGrund ?? 'Nicht änderbar');
        setFehler(null);
        setLaeuft(true);
        try {
          const ergebnis = await entferneSprechgruppeFolge({
            teilnehmer: lage.teilnehmer.map((s) => s.key),
            sprechgruppeId,
            loese: aktionen.loese,
            entferne: aktionen.entferneSprechgruppe,
          });
          if (ergebnis.fehler !== null) {
            setFehler(ergebnis.fehler);
            throw ergebnis.fehler;
          }
        } finally {
          setLaeuft(false);
        }
      }}
      onFertig={() => {
        onEntfernt?.();
        onSchliessen();
      }}
      onAbbrechen={onSchliessen}
    >
      {aktionen === null && gesperrtGrund !== null && (
        <Typography.Paragraph type="secondary">{gesperrtGrund}</Typography.Paragraph>
      )}
      {lage.gesperrt !== null && (
        <Typography.Paragraph type="secondary">{lage.gesperrt}</Typography.Paragraph>
      )}
      {lage.teilnehmer.length === 0 ? (
        <Typography.Paragraph>Die Sprechgruppe wird aus dem Einsatz entfernt.</Typography.Paragraph>
      ) : (
        <Typography.Paragraph>
          {vorNamen}
          {lage.teilnehmer.map((s, i) => {
            const ziel = teilnehmerZiel(einsatzId, s);
            return (
              <span key={s.key}>
                {i > 0 ? ', ' : null}
                {ziel ? <KennungsLink to={ziel}>{s.bezeichnung}</KennungsLink> : s.bezeichnung}
              </span>
            );
          })}
          {nachNamen}
        </Typography.Paragraph>
      )}
    </ErfassungsModal>
  );
}
