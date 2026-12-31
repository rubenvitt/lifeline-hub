import { Taste } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';
import { Verlauf, type VerlaufEintrag } from '../liste/Verlauf';
import type { Bearbeiter } from '../meldungen/naechsterSchritt';
import type { AuftragLage, SendSchritt } from './auftragLage';
import { getan, type AuftragSchritte } from './useAuftragSchritte';

interface AuftragVerlaufProps {
  lage: AuftragLage;
  schritte: AuftragSchritte;
  send: SendSchritt;
  bearbeiter: Bearbeiter | undefined;
  /** Was oben schon mit „Zurücknehmen“ dasteht. */
  zuletzt: string | undefined;
}

/**
 * Was der Server belegt. Wer erteilte, abnahm oder einen Vollzug eintrug, liefert er nur als Kennung;
 * einen Namen erfindet der Verlauf nicht. Der letzte Schritt lässt sich von hier zurücknehmen.
 */
export function AuftragVerlauf({ lage, schritte, send, bearbeiter, zuletzt }: AuftragVerlaufProps) {
  const { auftrag: a, darf, gesperrt, laeuft, zeit } = lage;
  const renderZurueck = (text: string, vorgang: string, tu: () => Promise<void>) =>
    darf &&
    zuletzt !== text && (
      <Taste
        gesperrt={gesperrt}
        laeuft={laeuft}
        onClick={() => send(vorgang, `${text}, nicht zurückgenommen`, tu)}
      >
        Zurücknehmen
      </Taste>
    );
  const status = a.bearbeitungsstatus;
  const eintraege: VerlaufEintrag[] = [
    { at: a.erteilt_at, was: 'Erteilt' },
    ...a.empfaenger.flatMap((e) => [
      { at: e.quittiert_at, was: `Quittiert von ${e.snap_anzeige}` },
      { at: e.angenommen_at, was: `Angenommen von ${e.snap_anzeige}` },
      { at: e.abgelehnt_at, was: `Abgelehnt von ${e.snap_anzeige}` },
      { at: e.erledigt_at, was: `Erledigt gemeldet von ${e.snap_anzeige}` },
    ]),
    {
      at: bearbeiter?.seit,
      was: `Übernommen von ${bearbeiter?.isIch ? 'mir' : bearbeiter?.wer}`,
    },
    {
      at: a.in_arbeit_at,
      was: 'In Arbeit',
      neben:
        status === 'in_arbeit' &&
        renderZurueck(getan.begonnen(a), 'beginn-zurueck', () => schritte.undoBeginn(a)),
    },
    {
      at: a.vollzogen_at,
      was: 'Vollzogen',
      neben:
        status === 'vollzogen' &&
        renderZurueck(getan.vollzogen(a), 'vollzug-zurueck', () => schritte.undoVollzug(a)),
    },
    {
      at: a.abgenommen_at,
      was: 'Abgenommen',
      neben:
        status === 'abgenommen' &&
        renderZurueck(getan.abgenommen(a), 'abnahme-zurueck', () => schritte.undoAbnahme(a)),
    },
    {
      at: a.aufgehoben_at,
      was: ['Aufgehoben', a.aufgehoben_von_name].filter(Boolean).join(', '),
    },
  ];
  return (
    <AkteTeil titel="Verlauf">
      <Verlauf eintraege={eintraege} zeit={zeit} />
    </AkteTeil>
  );
}
