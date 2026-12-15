/**
 * Dialog „Ausgeben“ (LLH-2604, Entwurf LLH-2309 Bild V1, ADR-0183): Pläne, Ausschnitt (Gesamt
 * oder ein Abschnitt), „gültig ab“, die Änderungen seit der Vergleichsfassung und die offenen
 * Lücken. Lücken halten nicht auf; ihre Zahl geht mit der Fassung ins ETB.
 *
 * Der Server friert beim Ausgeben alle Quellen ein und vergibt die Nummer; die hier gezeigte
 * („wird Fassung 4“) schickt der Dialog als Erwartung mit. Hat inzwischen jemand anders
 * ausgegeben, antwortet der Server 409, die Liste lädt neu und der Dialog bleibt offen.
 *
 * Die Änderungen rechnet nur `fassungVergleich.ts` (eingefrorene Quellen der Vergleichsfassung
 * gegen die Live-Quellen, beide auf den Ausschnitt begrenzt), die Vergleichsfassung nur
 * `fassungStand.ts`. Montiert wird der Dialog nur, solange er offen ist.
 */
import { Checkbox, Form, Radio, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { ZUSTAND_GRUND, type AbrufZustand } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { FernmeldeFassung, FernmeldeFassungDokument, FernmeldePlan } from '../api/types';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { ZeitpunktEingabe } from '../anzeige/ZeitpunktEingabe';
import { anzahl } from '../anzeige/anzahl';
import { ErfassungsModal } from '../components/Erfassung';
import { Select } from '../components/Select';
import { Feld, monoStil, useRollen } from '../components/instrument';
import { serverJetzt } from '../offline/serveruhr';
import { bildeAusschnitt, type AusschnittOption } from './ausschnitt';
import { fassungQuellen } from './fassungQuellen';
import { naechsteNummer, vergleichsFassung } from './fassungStand';
import { aenderungenSeit, zeilenFuerDieFassung } from './fassungVergleich';
import { useFassungAusgeben, useFassungDokument } from './useFassungen';
import type { NetzQuellen } from './useNetzQuellen';

export const PLAN_NAME: Record<FernmeldePlan, string> = {
  kommunikationsplan: 'Kommunikationsplan',
  funkplan: 'Funkplan',
  skizze: 'Fernmeldeskizze',
};

const PLAENE: readonly FernmeldePlan[] = ['kommunikationsplan', 'funkplan', 'skizze'];

/** Aktion „Als PDF“ neben „Ausgeben und drucken“. */
export type AusgabeAktion = 'drucken' | 'pdf';

interface Werte {
  plaene: FernmeldePlan[];
  umfang: 'gesamt' | 'abschnitt';
  abschnitt?: string;
  gueltigAb?: Dayjs | null;
}

export interface FassungAusgebenDialogProps {
  einsatzId: number;
  /** Die Live-Quellen der Seite. */
  live: NetzQuellen;
  fassungen: readonly FernmeldeFassung[];
  /** Der Plan der Seite, vorgewählt. */
  plan: FernmeldePlan;
  /** Der Ausschnitt der Seite (`ab-<id>` oder `null`), vorgewählt. */
  ausschnitt: string | null;
  ausschnittOptionen: readonly AusschnittOption[];
  /** Lücken im Ausschnitt (`countLuecken` über `lueckenImAusschnitt`). */
  lueckenFuer: (kennung: string | null) => { zustand: AbrufZustand; anzahl: number | null };
  onAusgegeben: (dokument: FernmeldeFassungDokument, aktion: AusgabeAktion) => void;
  onSchliessen: () => void;
}

function lueckenGrund(z: AbrufZustand): string {
  return z === 'daten' ? '' : ZUSTAND_GRUND[z];
}

export default function FassungAusgebenDialog({
  einsatzId,
  live,
  fassungen,
  plan,
  ausschnitt,
  ausschnittOptionen,
  lueckenFuer,
  onAusgegeben,
  onSchliessen,
}: FassungAusgebenDialogProps) {
  const { token, rollen } = useRollen();
  const qc = useQueryClient();
  const [form] = Form.useForm<Werte>();
  const ausgeben = useFassungAusgeben(einsatzId);
  const abschnitte = useMemo(
    () => ausschnittOptionen.filter((o) => o.wert != null),
    [ausschnittOptionen],
  );

  const umfang = Form.useWatch('umfang', form) ?? (ausschnitt ? 'abschnitt' : 'gesamt');
  const abschnitt = Form.useWatch('abschnitt', form) ?? ausschnitt ?? abschnitte[0]?.wert;
  const kennung = umfang === 'abschnitt' ? (abschnitt ?? null) : null;

  const nummer = naechsteNummer(fassungen);
  const basis = vergleichsFassung(fassungen, kennung);
  const basisDokument = useFassungDokument(einsatzId, basis?.nummer);
  const aenderungen = useMemo(() => {
    if (!basis) return { art: 'erste' as const };
    const alt = basisDokument.data ? fassungQuellen(basisDokument.data.daten) : null;
    if (!alt) return { art: basisDokument.isError ? ('fehler' as const) : ('laden' as const) };
    const nurAlt = bildeAusschnitt(alt, kennung)?.elemente;
    const nurNeu = bildeAusschnitt(live, kennung)?.elemente;
    const zeilen = aenderungenSeit(alt, live, { alt: nurAlt, neu: nurNeu });
    return zeilen ? { art: 'zeilen' as const, zeilen } : { art: 'unvollstaendig' as const };
  }, [basis, basisDokument.data, basisDokument.isError, kennung, live]);
  const luecken = lueckenFuer(kennung);
  const bereit = luecken.anzahl != null && aenderungen.art !== 'laden';

  return (
    <ErfassungsModal<Werte>
      offen
      titel={
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: token.marginSM }}>
          Ausgeben
          <span style={{ color: rollen.gedaempft, fontWeight: 'normal' }}>
            wird Fassung <span style={monoStil('mono')}>{nummer}</span>
          </span>
        </span>
      }
      breite={640}
      form={form}
      initialValues={{
        plaene: [plan],
        umfang: ausschnitt ? 'abschnitt' : 'gesamt',
        abschnitt: ausschnitt ?? abschnitte[0]?.wert ?? undefined,
        gueltigAb: serverJetzt(),
      }}
      erfassenText="Ausgeben und drucken"
      nebenaktionen={[{ schluessel: 'pdf', text: 'Als PDF', gesperrt: !bereit }]}
      gesperrt={!bereit}
      laeuft={ausgeben.isPending}
      speicherung={ausgeben}
      zusammenfassung={`Fassung ${nummer} ins ETB`}
      onErfassen={async (w, aktion) => {
        if (luecken.anzahl == null) throw new Error(lueckenGrund(luecken.zustand));
        const zeilen = aenderungen.art === 'zeilen' ? zeilenFuerDieFassung(aenderungen.zeilen) : [];
        try {
          const dok = await ausgeben.mutateAsync({
            nummer,
            plaene: PLAENE.filter((p) => w.plaene.includes(p)),
            ausschnitt: kennung,
            gueltig_ab: w.gueltigAb ? alsBackendZeit(w.gueltigAb) : null,
            seit_nummer: basis?.nummer ?? null,
            aenderungen: zeilen,
            luecken: luecken.anzahl,
          });
          onAusgegeben(dok, aktion === 'pdf' ? 'pdf' : 'drucken');
        } catch (e) {
          // Überholt: die Liste neu, damit die nächste Nummer und der Vergleich stimmen.
          if (e instanceof ApiError && e.status === 409) {
            void qc.invalidateQueries({ queryKey: einsatzKeys.fernmeldewesenFassungen(einsatzId) });
          }
          throw e;
        }
      }}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld
        label="Pläne"
        name="plaene"
        rules={[{ required: true, type: 'array', min: 1, message: 'Mindestens ein Plan' }]}
      >
        <Checkbox.Group
          style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS }}
          options={PLAENE.map((p) => ({ value: p, label: PLAN_NAME[p] }))}
        />
      </Feld>
      <Feld label="Ausschnitt" name="umfang">
        <Radio.Group
          style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS }}
          options={[
            { value: 'gesamt', label: 'Gesamt' },
            { value: 'abschnitt', label: 'Abschnitt', disabled: abschnitte.length === 0 },
          ]}
        />
      </Feld>
      {umfang === 'abschnitt' && (
        <Feld
          label="Abschnitt"
          name="abschnitt"
          extra="mit Führungsstelle und den Sprechgruppen des Abschnitts"
        >
          <Select<string>
            aria-label="Abschnitt"
            options={abschnitte.map((o) => ({ value: o.wert!, label: o.label }))}
            popupMatchSelectWidth={false}
          />
        </Feld>
      )}
      <Feld label="Gültig ab" name="gueltigAb">
        <ZeitpunktEingabe art="frist" style={{ width: '100%' }} />
      </Feld>
      <div data-lfh="fassung-aenderungen" style={{ marginBlockEnd: token.marginMD }}>
        <Typography.Text strong>
          {basis ? `Seit Fassung ${basis.nummer}` : 'Erste Fassung'}
        </Typography.Text>
        {aenderungen.art === 'zeilen' && aenderungen.zeilen.length > 0 ? (
          <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: 'none' }}>
            {aenderungen.zeilen.map((z) => (
              <li key={z}>{z}</li>
            ))}
          </ul>
        ) : aenderungen.art === 'zeilen' ? (
          <div style={{ color: rollen.gedaempft }}>keine Änderungen</div>
        ) : aenderungen.art === 'erste' ? null : (
          <div style={{ color: rollen.gedaempft }}>
            {aenderungen.art === 'laden'
              ? ZUSTAND_GRUND.laden
              : aenderungen.art === 'fehler'
                ? ZUSTAND_GRUND.fehler
                : 'nicht vollständig geladen'}
          </div>
        )}
      </div>
      <div data-lfh="fassung-luecken" data-anzahl={luecken.anzahl ?? undefined}>
        <Typography.Text strong>Lücken</Typography.Text>
        <div
          style={{
            color: luecken.anzahl ? rollen.achtungText : rollen.gedaempft,
          }}
        >
          {luecken.anzahl == null
            ? `— ${lueckenGrund(luecken.zustand)}`
            : luecken.anzahl === 0
              ? 'keine'
              : `${anzahl(luecken.anzahl, 'Lücke', 'Lücken')} offen`}
        </div>
      </div>
    </ErfassungsModal>
  );
}
