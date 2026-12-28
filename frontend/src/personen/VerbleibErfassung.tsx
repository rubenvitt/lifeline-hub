import { isNichtGeladen } from '../api/abrufZustand';
import { Collapse, Form, Input, type FormInstance } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { ladeBetreuung } from '../api/betreuung';
import { ApiError } from '../api/client';
import { useAuthOptional } from '../auth/AuthContext';
import type { VerbleibEingabe } from '../api/einsatzPerson';
import { EINSATZNUMMER_MAX } from '../api/eingabegrenzen';
import { einsatzKeys } from '../api/queryKeys';
import type { Betreuungsstelle, Fachrichtung, Person, VerbleibArt } from '../api/types';
import { ErfassungsModal } from '../components/Erfassung';
import StammdatenFeld from '../components/StammdatenFeld';
import { useKrankenhausQuelle } from '../stammdaten/vorschlagsquellen';
import { Select } from '../components/Select';
import { zielmodulGrund } from '../components/nurAnsicht';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { modulRegistry } from '../einsatz/modulRegistry';
import BestaetigtVonFeld from '../geraet/BestaetigtVonFeld';
import { betreuungZugriffVon } from '../pages/lagekarte/betreuungEbene';
import {
  ENTLASSEN_AN_OPTIONEN,
  GEGEN_RAT_OPTIONEN,
  UNTERSCHRIFT_OPTIONEN,
  VERBLEIB_ART_OPTIONEN,
  sichtbareVerbleibAngaben,
  sichtbareVerbleibFelder,
  stellenOptionen,
  verbleibAusRettungsmittel,
  verbleibBody,
  verbleibStartwerte,
  zielMitZielklinik,
  zielNachArtwechsel,
  zielNachStellenwahl,
  type VerbleibFormWerte,
} from './verbleibErfassungKern';
import { useSavePersonEintrag, type PersonZiel } from './personEintragSpeichern';
import RettungsmittelFeld from './RettungsmittelFeld';
import { Feld } from '../components/instrument';
import { pflicht } from '../components/pflichtRegel';
import type { VormerkGrund } from '../offline/fehler';

/** Registry-Eintrag des Moduls „Betreuung" — Grenze der Stellen-Auswahl. */
const BETREUUNG_MODUL = modulRegistry.find((m) => m.key === 'betreuung');

interface VerbleibErfassungProps {
  einsatzId: number;
  /**
   * Mit Rettungsmittel-Stand belegt ein eingetroffenes Rettungsmittel vor (LLH-1573, D6); mit der
   * Fachrichtung des Transports stehen die passenden Krankenhäuser oben (LLH-2551), die Zielklinik
   * des Transportstands belegt das Ziel eines Transports vor (LLH-2552).
   */
  person: PersonZiel &
    Partial<
      Pick<
        Person,
        | 'aktuelle_verbleib_art'
        | 'rettungsmittel'
        | 'transport_fachrichtung'
        | 'transport_zielklinik'
      >
    >;
  /** Nach erfolgreichem POST (Invalidierung der Person); der Dialog schließt danach selbst. */
  onErfasst: () => void;
  /** Ohne Netz vorgemerkt (LLH-1138): kein Serverstand; die Zeile quittiert. */
  /** Nur vorgemerkt, mit Grund (LLH-1758): der Aufrufer bildet daraus den Wortlaut. */
  onVorgemerkt?: (grund: VormerkGrund) => void;
  onSchliessen: () => void;
  /** Titel; Vorgabe „Verbleib erfassen“ (der Grundriss nennt die Person). */
  titel?: string;
  /** Startwerte, etwa die Art Transport beim Abwurf auf „Unterwegs“ im Grundriss. */
  vorbelegung?: Partial<VerbleibFormWerte>;
}

/**
 * Felder und Body-Bau einer Verbleib-Erfassung, ohne Hülle: für den Dialog unten und das Paneel
 * im Patientenkopf (LLH-1094). Der Aufrufer hält das `<Form>`; `body` baut aus den Werten den
 * Request (die Stellen-Frage kennt nur dieser Hook).
 */
export function useVerbleibFelder(
  einsatzId: number,
  form: FormInstance<VerbleibFormWerte>,
  /**
   * Die Art steht schon fest (Grundriss): ihre Felder stehen ab dem ersten Bild, und die Eingabe
   * beginnt am Rettungsmittel. `useWatch` liefert die Startwerte erst einen Takt später; ohne
   * diesen Rückfall fokussierte die Hülle beim Öffnen die Art.
   */
  vorbelegteArt?: VerbleibArt,
  /** „Weitere Angaben“ offen, etwa weil die Einsatznummer der Leitstelle vorbelegt ist (LLH-1573). */
  weitereOffen = false,
  /** Fachrichtung des Transports der Person: passende Krankenhäuser stehen oben (LLH-2551). */
  fachrichtung?: Fachrichtung | null,
  /**
   * Zielklinik des Transportstands (LLH-2552): der Wechsel auf die Art Transport belegt ein leeres
   * Ziel mit ihr vor, der Wechsel weg nimmt die unveränderte Vorbelegung zurück. Die Startwerte
   * belegt der Aufrufer über `verbleibStartwerte`.
   */
  zielklinik?: string | null,
) {
  const art = Form.useWatch('art', form) ?? vorbelegteArt;
  const artVorbelegt = vorbelegteArt != null;
  // Das Gerät einer Betreuungsstelle bringt nur in die eigene Stelle (LFH-1041); ohne Stelle
  // lehnt der Server die Notunterkunft ab.
  const stellePflicht = useAuthOptional()?.geraet?.ansicht === 'betreuungsstelle';

  // Freigaben des Servers (LFH-669): solange sie fehlen, gilt die Betreuung als nicht frei.
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const vorab = betreuungZugriffVon({
    modul: BETREUUNG_MODUL,
    freigaben: freigabenQuery.data,
    abgelehnt: false,
  });
  const betreuungQuery = useQuery({
    queryKey: einsatzKeys.betreuung(einsatzId),
    queryFn: () => ladeBetreuung(einsatzId),
    enabled: vorab === 'frei',
  });
  const zugriff = betreuungZugriffVon({
    modul: BETREUUNG_MODUL,
    freigaben: freigabenQuery.data,
    abgelehnt: betreuungQuery.error instanceof ApiError && betreuungQuery.error.status === 403,
  });
  const stellen = betreuungQuery.data?.stellen ?? [];
  const felder = sichtbareVerbleibFelder(art, zugriff === 'frei');
  // Ziel eines Transports (LLH-2551): Vorschläge aus den Krankenhäusern des Katalogs, Freitext
  // bleibt; gespeichert wird der Text (Speicherform A). Abgerufen erst mit der Art Transport.
  const krankenhaeuser = useKrankenhausQuelle(einsatzId, fachrichtung, art === 'transport');
  // Ohne Krankenhaus im Katalog keine Quelle: dann gibt es keine Liste, und Enter sendet wie bisher.
  const zielQuellen = useMemo(
    () => (krankenhaeuser.eintraege.length > 0 ? [krankenhaeuser] : []),
    [krankenhaeuser],
  );
  // Die Aufnahme in eine Stelle belegt sie: dort fordert der Server das Schreibrecht in der
  // Betreuung (LLH-2525, `einsatz_person.rs`). Ohne es steht die Wahl gesperrt mit Grund; der
  // Verbleib geht ohne Stelle. Der Einsatz kommt aus dem Cache der Seite; fehlt er, entscheidet
  // der Server.
  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: false,
  });
  const stelleGrund = einsatz
    ? zielmodulGrund(einsatz, 'betreuung', freigabenQuery.data)
    : undefined;
  const stelleWaehlbar = felder.stelle && stelleGrund === undefined;
  // Angaben aus LLH-1568 (Spec `verbleib-angaben`, design.md D4).
  const angaben = sichtbareVerbleibAngaben(art, {
    einsatz_fahrzeug_id: Form.useWatch('einsatz_fahrzeug_id', form),
    gegen_rat: Form.useWatch('gegen_rat', form),
  });

  // Die zuletzt gewählte Stelle — nur so erkennt die Vorbelegung, ob „Ziel" noch ihren Namen
  // trägt oder eigener Text ist.
  const gewaehlt = useRef<Betreuungsstelle | undefined>(undefined);

  // `art` ist Pflicht (Regel am Feld) — ohne sie läuft `onFinish` nicht.
  const body = (werte: VerbleibFormWerte): VerbleibEingabe =>
    verbleibBody({ ...werte, art: werte.art! }, stelleWaehlbar);

  const elemente = (
    <>
      <Feld label="Art" name="art" rules={[pflicht('Art')]}>
        <Select
          options={VERBLEIB_ART_OPTIONEN}
          onChange={(neueArt: VerbleibFormWerte['art']) => {
            let ziel = form.getFieldValue('ziel') as string | undefined;
            if (neueArt !== 'notunterkunft' && gewaehlt.current) {
              ziel = zielNachArtwechsel({ art: neueArt, ziel, gewaehlt: gewaehlt.current });
              form.setFieldsValue({ ziel, betreuungsstelle_id: undefined });
              gewaehlt.current = undefined;
            }
            const mitKlinik = zielMitZielklinik({ art: neueArt, ziel, zielklinik });
            if (mitKlinik !== ziel) form.setFieldValue('ziel', mitKlinik);
          }}
        />
      </Feld>
      {felder.stelle && (
        <Feld
          label={stellePflicht ? 'Betreuungsstelle' : 'Betreuungsstelle (optional)'}
          name="betreuungsstelle_id"
          rules={stellePflicht && stelleWaehlbar ? [pflicht('Betreuungsstelle')] : undefined}
          // Nur ein 403 heißt „keine Auswahl" (dann fehlt das Feld). Jeder andere Fehler ist ein Ausfall
          // der Quelle und sagt sich.
          extra={
            stelleGrund ??
            (isNichtGeladen(betreuungQuery)
              ? 'Stellen konnten nicht geladen werden — Ziel als Freitext eintragen.'
              : undefined)
          }
        >
          <Select
            disabled={!stelleWaehlbar}
            allowClear={!stellePflicht}
            placeholder={betreuungQuery.isPending ? 'Stellen werden geladen …' : 'Stelle wählen'}
            loading={betreuungQuery.isPending}
            options={stellenOptionen(stellen)}
            onChange={(id: number | undefined) => {
              const neu = stellen.find((s) => s.id === id);
              form.setFieldValue(
                'ziel',
                zielNachStellenwahl({
                  ziel: form.getFieldValue('ziel'),
                  vorher: gewaehlt.current,
                  neu,
                }),
              );
              gewaehlt.current = neu;
            }}
          />
        </Feld>
      )}
      <Feld label="Ziel" name="ziel">
        {art === 'transport' ? (
          <StammdatenFeld nurText placeholder="z. B. Krankenhaus" quellen={zielQuellen} />
        ) : (
          <Input placeholder="Freitext" />
        )}
      </Feld>
      {/* Wer fährt (LLH-1332): Wahl aus „Im Einsatz“ heißt Eigentransport, sonst fremd. */}
      {felder.transportmittel && (
        <RettungsmittelFeld einsatzId={einsatzId} form={form} fokus={artVorbelegt} />
      )}
      {angaben.entlassenAn && (
        <Feld label="Entlassen an" name="entlassen_an">
          <Select allowClear options={ENTLASSEN_AN_OPTIONEN} />
        </Feld>
      )}
      <Collapse
        ghost
        defaultActiveKey={weitereOffen ? ['weitere'] : undefined}
        items={[
          {
            key: 'weitere',
            label: 'Weitere Angaben',
            children: (
              <>
                {/* Am UHS-Gerät (LFH-1046); hier, weil Art, Ziel und Transportmittel das Budget
                    schon füllen. */}
                <BestaetigtVonFeld einsatzId={einsatzId} />
                {angaben.einsatznummer && (
                  <Feld label="Einsatznummer Leitstelle" name="leitstelle_einsatznummer">
                    <Input maxLength={EINSATZNUMMER_MAX} />
                  </Feld>
                )}
                {angaben.gegenRat && (
                  <Feld label="Gegen Rat" name="gegen_rat">
                    <Select allowClear options={GEGEN_RAT_OPTIONEN} />
                  </Feld>
                )}
                {angaben.unterschrift && (
                  <Feld label="Unterschrift" name="unterschrift">
                    <Select allowClear options={UNTERSCHRIFT_OPTIONEN} />
                  </Feld>
                )}
                <Feld label="Notiz" name="notiz">
                  <Input.TextArea rows={2} />
                </Feld>
              </>
            ),
          },
        ]}
      />
    </>
  );
  return { elemente, body };
}

/**
 * „Verbleib erfassen" auf `ErfassungsModal`.
 *
 * Montiert = offen, jede Öffnung hat eine frische Mutation. Fehler stehen IM Dialog; die
 * Mutation hat kein `onError`, `mutateAsync` lehnt ab, die Hülle lässt die Felder stehen.
 *
 * Felder je Art halten das Budget (≤ 3): Transportmittel nur beim Transport, „Entlassen an“ nur
 * bei der Entlassung (LLH-1568), die
 * Betreuungsstelle nur bei der Notunterkunft UND mit Lesezugriff auf das Modul Betreuung — die
 * Grenze sitzt an der Datenquelle (ohne Zugriff kein Abruf, ein 403 heißt „keine Auswahl").
 * Die Notiz liegt unter „Weitere Angaben", OHNE `forceRender` (sie hat keine Vorbelegung, und
 * nur so bleibt „≤ 3 sichtbar" widerlegbar); am UHS-Gerät dort auch „Bestätigt von“ (LFH-1046),
 * dazu je Art „Einsatznummer Leitstelle“, „Gegen Rat“ und „Unterschrift“ (LLH-1568).
 *
 * Die Stellenwahl belegt „Ziel" sichtbar und änderbar mit dem Namen vor; gespeichert wird, was
 * dort steht.
 */
export default function VerbleibErfassung({
  einsatzId,
  person,
  onErfasst,
  onVorgemerkt,
  onSchliessen,
  titel = 'Verbleib erfassen',
  vorbelegung,
}: VerbleibErfassungProps) {
  const [form] = Form.useForm<VerbleibFormWerte>();
  // Ein eingetroffenes Rettungsmittel belegt vor (LLH-1573, design.md D6); die Vorbelegung des
  // Aufrufers gewinnt.
  const startwerte = verbleibStartwerte(
    { ...verbleibAusRettungsmittel(person), ...vorbelegung },
    person.transport_zielklinik,
  );
  const { elemente, body } = useVerbleibFelder(
    einsatzId,
    form,
    startwerte.art,
    startwerte.leitstelle_einsatznummer != null,
    person.transport_fachrichtung,
    person.transport_zielklinik,
  );
  const save = useSavePersonEintrag();
  const mutation = useMutation({
    // Merkt ohne Netz vor (LLH-1138, design.md D8; `frontend/src/offline/AGENTS.md`).
    networkMode: 'always',
    mutationFn: (eingabe: VerbleibEingabe) => save(einsatzId, person, 'verbleib', eingabe),
    // Vorgemerkt mit Grund (LLH-1758); beantragt (Spiegel) bleibt beim bisherigen Wortlaut.
    onSuccess: (ergebnis) =>
      ergebnis.zustand === 'gesendet'
        ? onErfasst()
        : onVorgemerkt?.(ergebnis.zustand === 'vorgemerkt' ? ergebnis.grund : 'offline'),
  });

  return (
    <ErfassungsModal<VerbleibFormWerte>
      offen
      titel={titel}
      form={form}
      initialValues={startwerte}
      laeuft={mutation.isPending}
      onErfassen={(werte) => mutation.mutateAsync(body(werte))}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      {elemente}
      <SpeicherFehler fehler={mutation.error} titel="Verbleib nicht erfasst" />
    </ErfassungsModal>
  );
}
