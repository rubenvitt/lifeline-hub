import { useState } from 'react';
import type { Einheit, Einsatzabschnitt, Meldung, MeldungKorrekturPatch } from '../../api/types';
import { ETB_PARTEI_MAX } from '../../api/eingabegrenzen';
import { MELDUNGSART_LABEL } from '../../meldungen/meldungKennzahlen';
import {
  istSofort,
  korrekturAenderung,
  korrekturStartwerte,
  vonWert,
  type KorrekturWerte,
} from '../../meldungen/meldungKorrekturKern';
import { Feld, Klappe, Rueckfrage } from '../bausteine';
import { wahlOptionen } from '../kraefte/wahlOptionen';
import { meldungWeg } from '../kraefte/useRueckwege';
import { GILT_SOFORT, MeldungAngabe } from './MeldungAngabe';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface MeldungAngabenProps {
  lage: TeilLage;
  darf: boolean;
  /** Wer nur erfasst, macht keine Lagemeldung daraus. */
  isOhneLagemeldung: boolean;
  /** `undefined`, solange sie laden oder nicht zu lesen sind. */
  einheiten: readonly Pick<Einheit, 'id' | 'name'>[] | undefined;
  abschnitte: readonly Pick<Einsatzabschnitt, 'id' | 'name'>[] | undefined;
  berichtige: MeldungFolgen['berichtige'];
  stelle: { offen: boolean } | undefined;
}

const PRIORITAET = [
  { wert: 'sofort', text: 'Sofort' },
  { wert: 'dringend', text: 'Dringend' },
  { wert: 'normal', text: 'Normal' },
];
const RICHTUNG = [
  { wert: 'intern', text: 'von innen' },
  { wert: 'extern', text: 'von außen' },
];
const ART = Object.entries(MELDUNGSART_LABEL).map(([wert, text]) => ({ wert, text }));
const HOCHSTUFEN = 'Auf Sofort hochstufen';
const SOFORT_DARUNTER = `„${HOCHSTUFEN}“ steht darunter, es löst den Alarm aus.`;
/** Ab so vielen steht ein Suchfeld über der Wahl. */
const SUCHE_AB = 12;

/** Nur diese Angabe, und der Bezug immer als Paar. */
const buildPatch =
  (feld: keyof KorrekturWerte) =>
  (neu: string | null, frisch: Meldung): MeldungKorrekturPatch =>
    korrekturAenderung(frisch, { ...korrekturStartwerte(frisch), [feld]: neu ?? undefined });

/** Was am Eingang falsch aufgenommen wurde. Wortlaut, Absender, Weg und Zeit bleiben, wie sie kamen. */
export function MeldungAngaben({
  lage,
  darf,
  isOhneLagemeldung,
  einheiten,
  abschnitte,
  berichtige,
  stelle,
}: MeldungAngabenProps) {
  const { meldung: m, gesperrt, laeuft, wege, senden } = lage;
  const isSofort = istSofort(m);
  const teil = { lage, darf, berichtige };
  // Was alarmiert, gilt nicht mit einem einzelnen Druck: Es steht als eigene Taste darunter.
  const art = ART.filter(
    (o) =>
      (isSofort || o.wert !== 'sofortmeldung') && !(isOhneLagemeldung && o.wert === 'lagemeldung'),
  );
  return (
    <Klappe titel={darf ? 'Berichtigen' : 'Angaben'} teil="angaben" stelle={stelle}>
      <MeldungAngabe
        {...teil}
        name="Art"
        valueOf={(x) => x.meldungsart}
        buildPatch={buildPatch('meldungsart')}
        optionen={art}
        hinweis={[
          'Gilt sofort. „Lagemeldung“ bringt sie in die Lage.',
          !isSofort && SOFORT_DARUNTER,
        ]
          .filter(Boolean)
          .join(' ')}
      />
      <MeldungAngabe
        {...teil}
        name="Priorität"
        valueOf={(x) => x.prioritaet}
        buildPatch={buildPatch('prioritaet')}
        optionen={isSofort ? PRIORITAET : PRIORITAET.slice(1)}
        hinweis={isSofort ? GILT_SOFORT : `${GILT_SOFORT} ${SOFORT_DARUNTER}`}
      />
      <MeldungAngabe
        {...teil}
        name="Richtung"
        valueOf={(x) => x.richtung}
        buildPatch={buildPatch('richtung')}
        optionen={RICHTUNG}
      />
      <Von {...teil} einheiten={einheiten} abschnitte={abschnitte} />
      <MeldungAngabe
        {...teil}
        name="Empfänger"
        valueOf={(x) => x.empfaenger?.trim() || null}
        buildPatch={buildPatch('empfaenger')}
        pruefe={(neu) =>
          neu && neu.length > ETB_PARTEI_MAX
            ? `Zu lang: ${neu.length} von höchstens ${ETB_PARTEI_MAX} Zeichen`
            : undefined
        }
      />
      {darf && !isSofort && (
        <div className="ll-akte-reihe ll-meldung-hochstufen">
          <Rueckfrage
            taste={HOCHSTUFEN}
            frage={`Nr. ${m.lfd_nr} auf Sofort hochstufen?`}
            folge="Löst den Sofortalarm für alle in den Meldungen aus, und jemand muss den Empfang bestätigen. Der Alarm lässt sich nicht zurücknehmen."
            zurueckText="Abbrechen"
            gesperrt={gesperrt}
            wartet={laeuft}
            onJa={() =>
              senden({
                vorgang: 'hochstufen',
                send: () =>
                  wege.track([meldungWeg(m.id)], () =>
                    berichtige(
                      m,
                      (x) => x.prioritaet,
                      'sofort',
                      m.prioritaet,
                      () => ({
                        prioritaet: 'sofort',
                      }),
                    ),
                  ),
                ablehnung: (grund) => `Nr. ${m.lfd_nr} nicht hochgestuft: ${grund}`,
                betrifft: () => [meldungWeg(m.id)],
              })
            }
          />
        </div>
      )}
    </Klappe>
  );
}

/** Von welcher Einheit oder welchem Abschnitt sie kam. */
function Von({
  einheiten,
  abschnitte,
  ...teil
}: Pick<MeldungAngabenProps, 'lage' | 'darf' | 'berichtige' | 'einheiten' | 'abschnitte'>) {
  const [suche, setSuche] = useState('');
  const [isOffen, setIsOffen] = useState(false);
  const eigen = vonWert(teil.lage.meldung);
  const alle = wahlOptionen<string>([
    {
      label: 'Einheit',
      options: (einheiten ?? []).map((e) => ({ value: `einheit:${e.id}`, label: e.name })),
    },
    {
      label: 'Abschnitt',
      options: (abschnitte ?? []).map((a) => ({ value: `abschnitt:${a.id}`, label: a.name })),
    },
  ]);
  if (alle.length === 0) return null;
  const begriff = suche.trim().toLowerCase();
  const getroffen = alle.filter(
    (o) => o.wert === eigen || !begriff || o.text.toLowerCase().includes(begriff),
  );
  return (
    <>
      {isOffen && alle.length > SUCHE_AB && (
        <Feld name="Einheit oder Abschnitt suchen" wert={suche} onWert={setSuche} ohneEntwurf />
      )}
      <MeldungAngabe
        {...teil}
        name="Von"
        valueOf={(m) => vonWert(m) ?? null}
        buildPatch={buildPatch('von')}
        optionen={eigen ? [...getroffen, { wert: '', text: 'nicht zugeordnet' }] : getroffen}
        leer="nicht zugeordnet"
        onOffen={(offen) => {
          setIsOffen(offen);
          setSuche('');
        }}
      />
    </>
  );
}
