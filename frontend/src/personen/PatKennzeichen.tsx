import { Input } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ladePerson, savePersonFeld } from '../api/einsatzPerson';
import { PAT_NUMMER_MAX } from '../api/eingabegrenzen';
import { einsatzKeys } from '../api/queryKeys';
import type { PersonDetail } from '../api/types';
import { InlineAngabe } from '../components/InlineAngabe';
import { useFeldKonflikt } from '../components/useFeldKonflikt';
import { monoStil, useRollen } from '../components/instrument';
import { Select } from '../components/Select';
import { istZuLang, zeichenGrenze } from '../components/zeichenGrenze';
import { useOhneVerbindung } from '../offline/verbindung';
import { kontamination as KONTAMINATION } from '../theme/statusFarben';
import { Status } from '../components/instrument/Status';
import { ANGABE_FELD_ATTR, OhneAngabeKnopf, type AngabeOrte } from './ohneAngabe';

/**
 * Die Kopfzeile des Patientenkopfs (LLH-1326, design.md D3/D14): PAT-Nummer und Kontamination.
 * Beide sind Stammdaten der Person und gehen einzeln über den PATCH (ein Feld je Anfrage, nie ein
 * Formular), inline über `InlineAngabe`. Sie bleiben online (D8): ohne Netz stehen sie nur lesend,
 * mit Grund. Der Wert beim Öffnen geht als Altwert mit (Feld-CAS, LLH-1945); hat ein anderer die
 * Angabe inzwischen geändert, fragt `useFeldKonflikt` „Zwischenzeitlich geändert“.
 *
 * Lesend erscheint die Zeile nur, wenn es etwas zu nennen gibt: eine PAT-Nummer oder
 * „kontaminiert“. „nicht kontaminiert“ trägt keine Marke (Spec `personen-detail`), steht aber
 * bedienbar als Wert, damit man sieht, was gilt.
 */

type KontaminationWert = 'ja' | 'nein' | null;

const KONTAMINATION_OPTIONEN = [
  { value: 'ja' as const, label: KONTAMINATION.label },
  { value: 'nein' as const, label: 'nicht kontaminiert' },
];

function kontaminationWert(k: boolean | null | undefined): KontaminationWert {
  return k == null ? null : k ? 'ja' : 'nein';
}

function kontaminationWire(w: KontaminationWert): boolean | null {
  return w == null ? null : w === 'ja';
}

/** Die PAT-Nummer, wie der Server sie hält: leer ist `null`. */
function patWire(w: string | null | undefined): string | null {
  return w?.trim() || null;
}

/** Der Grund der Sperre ohne Netz, in wenigen Wörtern (LFH-966). */
export const PAT_OHNE_NETZ = 'PAT-Nummer und Kontamination ohne Netz nicht änderbar';

export function hatKennzeichen(person: Pick<PersonDetail, 'pat_nummer' | 'kontamination'>) {
  return !!person.pat_nummer || person.kontamination === true;
}

/** Schreibweg beider Angaben: ein Feld je PATCH, Altwert beim Öffnen als `erwartet`. */
function useKennzeichenSchreiben(
  einsatzId: number,
  person: PersonDetail,
  onGeschrieben?: () => void,
) {
  const qc = useQueryClient();
  const konflikt = useFeldKonflikt();
  const mutation = useMutation({
    mutationFn: (
      v:
        | { feld: 'pat_nummer'; wert: string | null; erwartet?: string | null }
        | { feld: 'kontamination'; wert: boolean | null; erwartet?: boolean | null },
    ) =>
      v.feld === 'pat_nummer'
        ? savePersonFeld(einsatzId, person.id, 'pat_nummer', v.wert, v.erwartet)
        : savePersonFeld(einsatzId, person.id, 'kontamination', v.wert, v.erwartet),
    onSuccess: () => onGeschrieben?.(),
  });
  const ladeFrisch = () =>
    qc.fetchQuery({
      queryKey: einsatzKeys.person(einsatzId, person.id),
      queryFn: () => ladePerson(einsatzId, person.id),
      staleTime: 0,
    });
  const savePat = (wert: string | null, beimOeffnen: string) =>
    konflikt({
      etikett: 'PAT-Nummer',
      erwartet: patWire(beimOeffnen),
      speichern: async (erwartet) => {
        await mutation.mutateAsync({ feld: 'pat_nummer', wert, erwartet });
      },
      ladeFrisch,
      aktuell: (frisch) => ({ wert: patWire(frisch.pat_nummer) }),
      text: (w) => w ?? '',
    });
  const saveKontamination = (wert: boolean | null, beimOeffnen: KontaminationWert) =>
    konflikt({
      etikett: 'Kontamination',
      erwartet: kontaminationWire(beimOeffnen),
      speichern: async (erwartet) => {
        await mutation.mutateAsync({ feld: 'kontamination', wert, erwartet });
      },
      ladeFrisch,
      aktuell: (frisch) => ({ wert: frisch.kontamination ?? null }),
      text: (w) => (w ? KONTAMINATION.label : 'nicht kontaminiert'),
    });
  return { savePat, saveKontamination };
}

interface AngabeProps {
  einsatzId: number;
  person: PersonDetail;
  onGeschrieben?: () => void;
  /** In der Zeile „Ohne Angabe“ des Patientenkopfs (LLH-2420): Knopf „+ Etikett“. */
  inZeileOhneAngabe?: boolean;
  onOeffnen?: () => void;
  onSchliessen?: () => void;
}

/** Die PAT-Nummer als Einzelangabe (nur mit Schreibweg; lesend steht sie als Text). */
export function PatNummerAngabe({
  einsatzId,
  person,
  onGeschrieben,
  inZeileOhneAngabe = false,
  onOeffnen,
  onSchliessen,
}: AngabeProps) {
  const { savePat } = useKennzeichenSchreiben(einsatzId, person, onGeschrieben);
  const pat = person.pat_nummer ?? '';
  return (
    <InlineAngabe<string>
      etikett="PAT-Nummer"
      wert={pat}
      anzeige={<span style={monoStil('mono')}>{`PAT ${pat}`}</span>}
      leer={(w) => w.trim() === ''}
      gleich={(a, b) => a.trim() === b.trim()}
      isValid={(w) => !istZuLang(w, PAT_NUMMER_MAX)}
      darfSchreiben
      onOeffnen={onOeffnen}
      onSchliessen={onSchliessen}
      onSpeichern={(w, { beimOeffnen }) => savePat(patWire(w), beimOeffnen)}
      ausloeser={
        inZeileOhneAngabe
          ? ({ ref, onClick, disabled }) => (
              <OhneAngabeKnopf
                etikett="PAT-Nummer"
                name="PAT-Nummer eintragen"
                knopfRef={ref}
                disabled={disabled}
                onClick={onClick}
              />
            )
          : undefined
      }
      eingabe={({ feld, value, onChange }) => (
        <div style={{ width: 'var(--lfh-feld-schmal)', maxWidth: '100%' }}>
          <Input
            {...feld}
            value={value}
            count={zeichenGrenze(PAT_NUMMER_MAX)}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}
    />
  );
}

/** Die Kontamination als Einzelangabe; „nicht kontaminiert“ ist ein Wert, keine Marke. */
export function KontaminationAngabe({
  einsatzId,
  person,
  onGeschrieben,
  inZeileOhneAngabe = false,
  onOeffnen,
  onSchliessen,
}: AngabeProps) {
  const { saveKontamination } = useKennzeichenSchreiben(einsatzId, person, onGeschrieben);
  const k = kontaminationWert(person.kontamination);
  return (
    <InlineAngabe<KontaminationWert>
      etikett="Kontamination"
      wert={k}
      anzeige={
        k === 'ja' ? <Status darstellung={KONTAMINATION} /> : <span>nicht kontaminiert</span>
      }
      leer={(w) => w == null}
      darfSchreiben
      onOeffnen={onOeffnen}
      onSchliessen={onSchliessen}
      onSpeichern={(w, { beimOeffnen }) => saveKontamination(kontaminationWire(w), beimOeffnen)}
      ausloeser={
        inZeileOhneAngabe
          ? ({ ref, onClick, disabled }) => (
              <OhneAngabeKnopf
                etikett="Kontamination"
                name="Kontamination eintragen"
                knopfRef={ref}
                disabled={disabled}
                onClick={onClick}
              />
            )
          : undefined
      }
      eingabe={({ feld, value, onChange, popup }) => (
        <div style={{ display: 'grid', minWidth: 'var(--lfh-feld-schmal)' }}>
          <Select<'ja' | 'nein'>
            {...feld}
            {...popup}
            allowClear
            value={value ?? undefined}
            onChange={(w) => onChange(w ?? null)}
            options={KONTAMINATION_OPTIONEN}
          />
        </div>
      )}
    />
  );
}

/** Steht die Angabe gesetzt in der Kopfzeile (sonst in der Zeile „Ohne Angabe“)? */
export function patGesetzt(person: Pick<PersonDetail, 'pat_nummer'>): boolean {
  return patWire(person.pat_nummer) != null;
}

export function kontaminationGesetzt(person: Pick<PersonDetail, 'kontamination'>): boolean {
  return person.kontamination != null;
}

export default function PatKennzeichen({
  einsatzId,
  person,
  bedienbar,
  onGeschrieben,
  orte,
}: {
  einsatzId: number;
  person: PersonDetail;
  /** Schreibrecht, Bedienfassung und nicht storniert; die Netzfrage stellt die Zeile selbst. */
  bedienbar: boolean;
  onGeschrieben?: () => void;
  /**
   * Im Patientenkopf (LLH-2420): die Kopfzeile trägt nur, was hier steht (`raster`); leere
   * Angaben stehen bedienbar in der Zeile „Ohne Angabe“. Ohne: beide Angaben immer hier.
   */
  orte?: AngabeOrte;
}) {
  const { token, rollen } = useRollen();
  // Ohne Verbindung: Browser offline oder Server unerreichbar (`useOhneVerbindung`).
  const ohneVerbindung = useOhneVerbindung();
  const schreibt = bedienbar && !ohneVerbindung;

  if (!bedienbar && !hatKennzeichen(person)) return null;

  const pat = person.pat_nummer ?? '';
  const k = kontaminationWert(person.kontamination);
  const patHier = !orte || orte.ort('pat', patGesetzt(person)) === 'raster';
  const kontHier = !orte || orte.ort('kontamination', kontaminationGesetzt(person)) === 'raster';
  if (schreibt && !patHier && !kontHier) return null;

  return (
    <div
      data-lfh="patientenkopf-zeile"
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: token.marginSM }}
    >
      {schreibt
        ? patHier && (
            <span {...{ [ANGABE_FELD_ATTR]: 'pat' }} style={{ display: 'contents' }}>
              <PatNummerAngabe
                einsatzId={einsatzId}
                person={person}
                onGeschrieben={onGeschrieben}
                onOeffnen={() => orte?.oeffnet('pat', 'raster')}
                onSchliessen={() => orte?.schliesst('pat')}
              />
            </span>
          )
        : pat && (
            <span data-lfh="pat-nummer" style={{ ...monoStil('mono'), color: rollen.text }}>
              {`PAT ${pat}`}
            </span>
          )}
      {schreibt
        ? kontHier && (
            <span {...{ [ANGABE_FELD_ATTR]: 'kontamination' }} style={{ display: 'contents' }}>
              <KontaminationAngabe
                einsatzId={einsatzId}
                person={person}
                onGeschrieben={onGeschrieben}
                onOeffnen={() => orte?.oeffnet('kontamination', 'raster')}
                onSchliessen={() => orte?.schliesst('kontamination')}
              />
            </span>
          )
        : k === 'ja' && <Status darstellung={KONTAMINATION} />}
      {bedienbar && ohneVerbindung && (
        <span role="status" style={{ color: rollen.text2 }}>
          {PAT_OHNE_NETZ}
        </span>
      )}
    </div>
  );
}
