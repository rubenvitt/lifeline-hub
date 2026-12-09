import { Checkbox, Collapse, Form, Input } from 'antd';
import { Feld } from '../components/instrument';
import { Select } from '../components/Select';
import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErfassungsModal } from '../components/Erfassung';
import {
  createExterneStelle,
  updateExterneStelle,
  type ExterneStellePatch,
  type NeueExterneStelle,
} from '../api/externeStellen';
import type { ExterneStelle, ExterneStelleArt, Fachrichtung } from '../api/types';
import { globalKeys } from '../api/queryKeys';
import { leerZuNull } from '../api/patchTriState';
import { EXTERNE_STELLE_BEZEICHNUNG_MAX, EXTERNE_STELLE_KURZ_MAX } from '../api/eingabegrenzen';
import { EXTERNE_STELLE_ARTEN, EXTERNE_STELLE_ART_LABEL } from './externeStellenVorschlaege';
import { pflicht } from '../components/pflichtRegel';
import ExterneStelleKanaele from './ExterneStelleKanaele';
import { FACHRICHTUNG_WORT } from '../personen/personMeta';

interface FormWerte {
  bezeichnung: string;
  art: ExterneStelleArt;
  zustaendig?: boolean;
  rufnummer?: string;
  funkrufname?: string;
  /** Nur bei Art Krankenhaus (LLH-2551). */
  fachrichtungen?: Fachrichtung[];
  ort?: string;
}

const ART_OPTIONEN = EXTERNE_STELLE_ARTEN.map((art) => ({
  value: art,
  label: EXTERNE_STELLE_ART_LABEL[art],
}));

/** Dieselben acht Fachrichtungen wie am Transport, in ihrer Folge (`personMeta.ts`). */
const FACHRICHTUNG_OPTIONEN = (Object.keys(FACHRICHTUNG_WORT) as Fachrichtung[]).map((f) => ({
  value: f,
  label: FACHRICHTUNG_WORT[f],
}));

/** Gleiche Menge, unabhängig von der Folge: der Server ordnet ohnehin. */
function gleicheMenge(a: readonly Fachrichtung[], b: readonly Fachrichtung[]): boolean {
  return a.length === b.length && a.every((f) => b.includes(f));
}

/**
 * Ein nicht montiertes Feld (Klappteil zu) fehlt in den Werten: `undefined` heißt „nicht
 * angefasst“ und bleibt im PATCH weg, statt den Bestand zu leeren.
 */
function kurzfeld(wert: string | undefined): string | null | undefined {
  return wert === undefined ? undefined : leerZuNull(wert);
}

/**
 * Nur, was vom geöffneten Stand abweicht (Muster `geaenderteKopfdaten`, LFH-839): ein Modal,
 * das offen stand, während ein anderer Schirm die zuständige Leitstelle wechselte, holt sich
 * die Markierung sonst mit einer bloßen Rufnummernänderung zurück.
 */
function geaenderteFelder(bisher: ExterneStelle, neu: NeueExterneStelle): ExterneStellePatch {
  const patch: ExterneStellePatch = {};
  if (neu.bezeichnung !== bisher.bezeichnung) patch.bezeichnung = neu.bezeichnung;
  if (neu.art !== bisher.art) patch.art = neu.art;
  if (neu.zustaendig !== bisher.zustaendig) patch.zustaendig = neu.zustaendig;
  if (neu.rufnummer !== undefined && neu.rufnummer !== (bisher.rufnummer ?? null)) {
    patch.rufnummer = neu.rufnummer;
  }
  if (neu.funkrufname !== undefined && neu.funkrufname !== (bisher.funkrufname ?? null)) {
    patch.funkrufname = neu.funkrufname;
  }
  const fachrichtungen = neu.fachrichtungen ?? [];
  if (!gleicheMenge(fachrichtungen, bisher.fachrichtungen ?? [])) {
    patch.fachrichtungen = fachrichtungen;
  }
  const ort = neu.ort ?? null;
  if (ort !== (bisher.ort ?? null)) patch.ort = ort;
  return patch;
}

/** Anlegen und Bearbeiten einer externen Stelle (LFH-1194, design.md D10). */
export default function ExterneStelleFormModal({
  offen,
  stelle,
  zustaendigVomHub = false,
  onClose,
}: {
  offen: boolean;
  stelle: ExterneStelle | null; // null = neu
  /**
   * Die zuständige Leitstelle kommt vom Hub (kjezbk06, design.md D4): eine eigene Markierung höbe
   * ihre auf, und das lehnt der Server ab (409). Die Markierung folgt dem Hub.
   */
  zustaendigVomHub?: boolean;
  onClose: () => void;
}) {
  const [form] = Form.useForm<FormWerte>();
  const qc = useQueryClient();
  const art = Form.useWatch('art', form);

  // VORBELEGUNG, kein Zurücksetzen — Begründung in `FahrzeugFormModal` (LFH-346/A6).
  useEffect(() => {
    if (!offen || !stelle) return;
    form.setFieldsValue({
      bezeichnung: stelle.bezeichnung,
      art: stelle.art,
      zustaendig: stelle.zustaendig,
      rufnummer: stelle.rufnummer ?? undefined,
      funkrufname: stelle.funkrufname ?? undefined,
      fachrichtungen: stelle.fachrichtungen ?? [],
      ort: stelle.ort ?? undefined,
    });
  }, [offen, stelle, form]);

  const mutation = useMutation({
    mutationFn: (werte: FormWerte) => {
      // Die Checkbox steht nur bei Art Leitstelle; bei jeder anderen Art ist die Stelle nie
      // zuständig, auch wenn sie es vor dem Artwechsel war.
      const zustaendig = werte.art === 'leitstelle' && werte.zustaendig === true;
      // Fachrichtungen und Ort gibt es nur am Krankenhaus (LLH-2551): bei jeder anderen Art leer,
      // sonst lehnt der Server ab (422); ein Artwechsel räumt sie so mit.
      const krankenhaus = werte.art === 'krankenhaus';
      const fachrichtungen = krankenhaus ? (werte.fachrichtungen ?? []) : [];
      const ort = krankenhaus ? leerZuNull(werte.ort) : null;
      const daten: NeueExterneStelle = {
        bezeichnung: werte.bezeichnung.trim(),
        art: werte.art,
        zustaendig,
        rufnummer: kurzfeld(werte.rufnummer),
        funkrufname: kurzfeld(werte.funkrufname),
      };
      if (!stelle) {
        return createExterneStelle(
          krankenhaus ? { ...daten, fachrichtungen, ...(ort != null ? { ort } : {}) } : daten,
        );
      }
      const patch = geaenderteFelder(stelle, { ...daten, fachrichtungen, ort });
      // Nichts geändert: keine Anfrage, das Modal schließt wie nach dem Speichern.
      return Object.keys(patch).length > 0
        ? updateExterneStelle(stelle.id, patch)
        : Promise.resolve(stelle);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.externeStellen() }),
  });

  return (
    <ErfassungsModal<FormWerte>
      offen={offen}
      titel={stelle ? 'Externe Stelle bearbeiten' : 'Externe Stelle anlegen'}
      form={form}
      erfassenText={stelle ? 'Speichern' : 'Anlegen'}
      laeuft={mutation.isPending}
      speicherung={mutation}
      // `mutateAsync`: bei Ablehnung muss die Zusage brechen (LFH-332).
      onErfassen={(w) => mutation.mutateAsync(w)}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      <Feld
        label="Bezeichnung"
        name="bezeichnung"
        rules={[pflicht('Bezeichnung', { whitespace: true })]}
      >
        <Input placeholder="z. B. ILS Musterkreis" maxLength={EXTERNE_STELLE_BEZEICHNUNG_MAX} />
      </Feld>
      <Feld label="Art" name="art" rules={[pflicht('Art')]}>
        <Select<ExterneStelleArt> aria-label="Art" options={ART_OPTIONEN} />
      </Feld>
      {art === 'leitstelle' && (
        <Feld
          name="zustaendig"
          valuePropName="checked"
          extra={
            zustaendigVomHub
              ? 'Die zuständige Leitstelle kommt vom Hub und wird dort gepflegt.'
              : 'Vorgabe für den Adressaten einer Nachforderung. Ist schon eine andere Leitstelle zuständig, verliert sie die Markierung.'
          }
        >
          <Checkbox disabled={zustaendigVomHub}>Zuständige Leitstelle</Checkbox>
        </Feld>
      )}
      {/* Krankenhaus (LLH-2551): Vorschlag für das Ziel eines Transports, oben die zur
         Fachrichtung des Transports passenden. */}
      {art === 'krankenhaus' && (
        <>
          <Feld label="Fachrichtungen" name="fachrichtungen">
            <Select<Fachrichtung[]>
              aria-label="Fachrichtungen"
              mode="multiple"
              allowClear
              options={FACHRICHTUNG_OPTIONEN}
            />
          </Feld>
          <Feld label="Ort" name="ort">
            <Input placeholder="z. B. Musterstadt-Nord" maxLength={EXTERNE_STELLE_KURZ_MAX} />
          </Feld>
        </>
      )}
      {/* Feldbudget (LFH-19): Bezeichnung und Art offen (bei Leitstelle dazu die Markierung),
         Rufnummer und Funkrufname zugeklappt. Trägt die Stelle schon eines davon, steht der
         Bereich offen (je Stelle neu montiert, `key`). Nicht montierte Felder bleiben im PATCH
         weg (`kurzfeld`). Kurze Felder: natives `maxLength` aus dem Grenzspiegel. */}
      <Collapse
        key={stelle?.id ?? 'neu'}
        ghost
        style={{ marginInline: 'calc(-1 * var(--lfh-luft-2))' }}
        defaultActiveKey={stelle?.rufnummer || stelle?.funkrufname ? ['kontakt'] : []}
        items={[
          {
            key: 'kontakt',
            label: 'Rufnummer und Funkrufname',
            children: (
              <>
                <Feld label="Rufnummer" name="rufnummer">
                  <Input maxLength={EXTERNE_STELLE_KURZ_MAX} />
                </Feld>
                <Feld label="Funkrufname" name="funkrufname">
                  <Input
                    placeholder="z. B. Leitstelle Musterkreis"
                    maxLength={EXTERNE_STELLE_KURZ_MAX}
                  />
                </Feld>
              </>
            ),
          },
        ]}
      />
      {/* Adressen gibt es erst an einer bestehenden Stelle (sie hängen an ihrer Kennung). */}
      {stelle && <ExterneStelleKanaele stelle={stelle} />}
    </ErfassungsModal>
  );
}
