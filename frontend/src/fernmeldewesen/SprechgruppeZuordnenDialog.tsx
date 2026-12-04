/**
 * Dialog „Sprechgruppe zuordnen“ (LLH-2432): die Handlung an den Lücken „Einsatzlokale
 * Sprechgruppen ohne Zuordnung“ und „Sprechgruppen mit nur einem Teilnehmer“ des Funkplans
 * (`frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“). Er zeigt, wer die Sprechgruppe heute
 * trägt, und nimmt mehrere Stellen in einem Zug: erst zwei Teilnehmer schließen die Lücke.
 *
 * Geschrieben wird je Stelle über den Einzelweg der Skizze (`SkizzenAktionen.ordneZu`), was er
 * anbietet, rechnet `sprechgruppeZuordnen.ts` aus dem aktuellen Netz. Lehnt der Server eine
 * Stelle ab, bleibt der Dialog offen: Angekommenes fällt aus der Auswahl, der Rest bleibt gewählt.
 * Solange er zuordnet, ist Abbrechen gesperrt (`speicherung` der Erfassungshülle): sonst liefe die
 * Folge ohne Dialog weiter, und eine Ablehnung hätte keinen Ort.
 *
 * Montiert wird er nur, solange er offen ist (wie die Dialoge der Skizze). Fällt der Schreibweg
 * weg, während er offen ist (Verbindung, Schreibrecht), bleibt er mit seiner Auswahl stehen:
 * „Zuordnen“ ist gesperrt, und `gesperrtGrund` sagt, warum (`offline/AGENTS.md`, „Mutationen
 * pausieren nie“).
 */
import { Form, Typography, type SelectProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Feld, Textstufe } from '../components/instrument/index';
import { KennungsLink } from '../components/kennungsLink';
import { pflicht } from '../components/pflichtRegel';
import { Select } from '../components/Select';
import type { Fernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import { ordneStellenZu, teilnehmerZiel, zuordnenLage } from './sprechgruppeZuordnen';

interface ZuordnenWerte {
  stellen?: string[];
}

/** Eine Option der Auswahl: `label` ist die Bezeichnung, die zweite Zeile Rufname und Sperrgrund. */
interface StellenOption {
  value: string;
  label: string;
  disabled: boolean;
  rufname: string | null;
  gesperrt: string | null;
}

/** Zweite Zeile wie in der Rollenauswahl (`einsatz/rollenOption.tsx`). */
const stellenOptionRender: NonNullable<SelectProps['optionRender']> = ({ data }) => {
  const { rufname, gesperrt } = data as Partial<StellenOption>;
  const zweite = [rufname, gesperrt].filter(Boolean).join(' · ');
  return (
    <div style={{ whiteSpace: 'normal' }}>
      <div>{data.label}</div>
      {zweite && (
        <Textstufe stufe="textKlein" ton="gedaempft">
          {zweite}
        </Textstufe>
      )}
    </div>
  );
};

export default function SprechgruppeZuordnenDialog({
  einsatzId,
  netz,
  sprechgruppeId,
  aktionen,
  gesperrtGrund = null,
  onSchliessen,
}: {
  einsatzId: number;
  netz: Fernmeldenetz;
  sprechgruppeId: number;
  /** Der Schreibweg; `null`, wenn er gerade fehlt (ohne Verbindung, Schreibrecht entzogen). */
  aktionen: SkizzenAktionen | null;
  /** Warum der Schreibweg fehlt; steht im Dialog, solange `aktionen` fehlt. */
  gesperrtGrund?: string | null;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<ZuordnenWerte>();
  const [fehler, setFehler] = useState<unknown>(null);
  const [laeuft, setLaeuft] = useState(false);
  // Die Folge der Einzelaufrufe als EINE Speicherung: die Hülle sperrt Abbrechen, solange sie
  // läuft, und zeigt die Ablehnung über der Aktionszeile.
  const speicherung = useMemo<Speicherung>(
    () => ({ error: fehler, isPending: laeuft, reset: () => setFehler(null) }),
    [fehler, laeuft],
  );
  const lage = useMemo(() => zuordnenLage(netz, sprechgruppeId), [netz, sprechgruppeId]);
  const gewaehlt = Form.useWatch('stellen', form);

  // Die Sprechgruppe gibt es nicht mehr (gelöscht, während der Dialog offen ist): schließen.
  const verschwunden = lage === null;
  useEffect(() => {
    if (verschwunden) onSchliessen();
  }, [verschwunden, onSchliessen]);

  // Live: eine gewählte Stelle, die die Sprechgruppe inzwischen trägt oder das Netz verlassen
  // hat, fällt aus der Auswahl. Sonst sendete „Zuordnen“ eine Stelle, die niemand mehr sieht.
  const waehlbar = useMemo(
    () => new Set(lage?.gruppen.flatMap((g) => g.stellen.map((s) => s.key)) ?? []),
    [lage],
  );
  useEffect(() => {
    if (!gewaehlt?.some((k) => !waehlbar.has(k))) return;
    form.setFieldsValue({ stellen: gewaehlt.filter((k) => waehlbar.has(k)) });
  }, [form, gewaehlt, waehlbar]);

  if (lage === null) return null;

  return (
    <ErfassungsModal<ZuordnenWerte>
      offen
      titel={`${lage.zeichen} zuordnen`}
      form={form}
      erfassenText="Zuordnen"
      laeuft={laeuft}
      gesperrt={aktionen === null}
      speicherung={speicherung}
      onErfassen={async (w) => {
        // Der Weg von jetzt: fällt er während der Folge weg, scheitert die laufende Anfrage selbst.
        const ordneZu = aktionen?.ordneZu;
        if (!ordneZu) throw new Error(gesperrtGrund ?? 'Nicht änderbar');
        setFehler(null);
        setLaeuft(true);
        try {
          const stellen = w.stellen ?? [];
          const ergebnis = await ordneStellenZu({ stellen, sprechgruppeId, ordneZu });
          if (ergebnis.fehler !== null) {
            const angekommen = new Set(ergebnis.angekommen);
            form.setFieldsValue({ stellen: stellen.filter((k) => !angekommen.has(k)) });
            setFehler(ergebnis.fehler);
            throw ergebnis.fehler;
          }
        } finally {
          setLaeuft(false);
        }
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {aktionen === null && gesperrtGrund !== null && (
        <Typography.Paragraph type="secondary">{gesperrtGrund}</Typography.Paragraph>
      )}
      <Feld label="Teilnehmer">
        {lage.teilnehmer.length === 0 ? (
          <Textstufe ton="gedaempft">keine</Textstufe>
        ) : (
          lage.teilnehmer.map((s, i) => {
            const ziel = teilnehmerZiel(einsatzId, s);
            return (
              <span key={s.key}>
                {i > 0 ? ' · ' : null}
                {ziel ? <KennungsLink to={ziel}>{s.bezeichnung}</KennungsLink> : s.bezeichnung}
              </span>
            );
          })
        )}
      </Feld>
      <Feld label="Stellen" name="stellen" rules={[pflicht('Stellen')]}>
        <Select<string[], StellenOption | { label: string; options: StellenOption[] }>
          mode="multiple"
          placeholder="Stellen wählen"
          options={lage.gruppen.map((g) => ({
            label: g.titel,
            options: g.stellen.map((s) => ({
              value: s.key,
              label: s.bezeichnung,
              disabled: s.gesperrt !== null,
              rufname: s.rufname,
              gesperrt: s.gesperrt,
            })),
          }))}
          optionRender={stellenOptionRender}
          notFoundContent="Alle Stellen zugeordnet"
        />
      </Feld>
    </ErfassungsModal>
  );
}
