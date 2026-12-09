import { App, Button, Flex, Form } from 'antd';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { uhrzeit } from '../../anzeige/zeitDarstellung';
import { fehlerText } from '../../api/client';
import { ladeMaterialBewegungen } from '../../api/einsatzMaterial';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzMaterial, MaterialMovementKind } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import EinsatzSeite from '../../components/EinsatzSeite';
import { ErfassungsModal } from '../../components/Erfassung';
import { MengenFeld } from '../../components/MengenFeld';
import { FOKUSABSTAND_ZAEHLTASTEN, useFokusabstandUnten } from '../../components/fokusabstandUnten';
import {
  Aufgliederung,
  Augenbraue,
  Feld,
  Kennzahl,
  Kennzahlenband,
  Segmentleiste,
  Zeitachseneintrag,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import { pflicht } from '../../components/pflichtRegel';
import { REST_KANTE_VAR, REST_UNTEN_VAR, useRestHoehe } from '../../components/restHoehe';
import { useViewport } from '../../components/useViewport';
import { restVon } from '../../kraefte/materialPosten';
import { useVorgemerkteSchreibaktionen } from '../../offline/useVorgemerkteSchreibaktionen';
import { vorgemerktDauer, vorgemerktText } from '../../offline/vorgemerktText';
import { zaehltasteStil, zaehltastenAbstand } from '../../verpflegung/zaehltasteStil';
import {
  BEWEGUNG_LABEL,
  NICHTS_AUSSTEHEND,
  ausstehendJePosten,
  bestandsTeile,
  bewegungMenge,
  zaehlPlatz,
} from './materialFeldKern';
import { useMaterialSammlung, type Zaehlbuendel } from './useMaterialSammlung';

const ARTEN: readonly MaterialMovementKind[] = ['issue', 'return'];

/** Was die Sammelzeile nach einem Abschluss zeigt, bis zum nächsten Tipp. */
interface Zuletzt {
  buendel: Zaehlbuendel;
  wie: 'gebucht' | 'vorgemerkt' | 'beantragt';
}

const einzeilig = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

/**
 * Zählseite eines Verbrauchsguts am Gerät (LLH-2536, Entwurf LLH-2298 Board 2 „Entnehmen
 * zählen“): oben Bestand · Entnommen · Rest danach als große Zahlen, darunter der Restbalken mit
 * der laufenden Zählung in Blau, die Segmentleiste „Entnehmen | Zurücklegen“ und „Letzte
 * Buchungen“ (Zeit, Menge, wer gebucht hat). Unten klebt die Zählleiste der Verpflegungsausgabe
 * (LLH-1032): „−1“, „Menge …“, „+5“, „+10“, die Sammelzeile mit ablaufender Leiste, „Buchen“ und
 * „+1“ (in jeder Dichte ≥ 72 px, `zaehltasteStil`).
 *
 * Gezählt wird in eine Sammlung (`useMaterialSammlung`): eine Bewegung nach 3 s ohne Tipp,
 * spätestens 15 s nach dem ersten, sofort über „Buchen“ und beim Wechsel der Art; beim Verlassen
 * und Verbergen geht sie ohne Hinweis in die Warteschlange. Gezählt wird höchstens, was der Posten
 * hergibt: beim Entnehmen der Rest, beim Zurücklegen das Entnommene, je abzüglich des hier
 * Vorgemerkten. „Rest danach“ rechnet die laufende Zählung ein, nie das Vorgemerkte (das kennt
 * der Server noch nicht); Vorgemerktes steht im Balken als „ausstehend“ und oben in der Liste.
 *
 * Feste Plätze: die Grundzeile über den Tasten und die Sammelzeile halten ihre Höhe, ein Tipp,
 * ein Netzwechsel oder eine Ablehnung verschiebt keine Taste unter dem Finger.
 */
export default function MaterialZaehlSeite({
  em,
  breadcrumb,
  kopfAktion,
}: {
  em: EinsatzMaterial;
  breadcrumb?: ReactNode;
  kopfAktion?: ReactNode;
}) {
  const { benutzer, geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? em.einsatz_id;
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const { istSchmal } = useViewport();
  const grundId = useId();
  const letzteId = useId();
  const tastenRef = useFokusabstandUnten(token.marginSM, FOKUSABSTAND_ZAEHLTASTEN);
  const restHoehe = useRestHoehe<HTMLDivElement>();
  const [mengeForm] = Form.useForm<{ menge: number }>();
  const [mengeOffen, setMengeOffen] = useState(false);

  const rest = restVon(em);
  // Aufgebraucht: zurücklegen ist das Einzige, was noch geht.
  const [art, setArt] = useState<MaterialMovementKind>(rest > 0 ? 'issue' : 'return');
  const [zuletzt, setZuletzt] = useState<Zuletzt | null>(null);

  const vorgemerkt = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'materialbewegung');
  const eigene = vorgemerkt.filter((v) => v.aktion.material_id === em.id);
  const ausstehend =
    ausstehendJePosten(eigene.map((v) => v.aktion)).get(em.id) ?? NICHTS_AUSSTEHEND;

  const sammlung = useMaterialSammlung({
    benutzerId: benutzer?.id,
    einsatzId,
    posten: { id: em.id, bezeichnung: em.bezeichnung },
    art,
    platz: zaehlPlatz(em, art, ausstehend[art]),
    onGebucht: (b) => setZuletzt({ buendel: b, wie: 'gebucht' }),
    onVorgemerkt: (b, grund) => {
      setZuletzt({ buendel: b, wie: 'vorgemerkt' });
      void message.info(
        vorgemerktText(grund, `${b.menge} × ${em.bezeichnung}`),
        vorgemerktDauer(grund),
      );
    },
    onBeantragt: (b) => setZuletzt({ buendel: b, wie: 'beantragt' }),
  });

  const bewegungen = useQuery({
    queryKey: einsatzKeys.materialBewegungen(einsatzId, em.id),
    queryFn: () => ladeMaterialBewegungen(einsatzId, em.id),
  });

  const gezaehlt = sammlung.menge;
  const restDanach = art === 'issue' ? rest - gezaehlt : rest + gezaehlt;
  const entnommenDanach = art === 'issue' ? em.ausgegeben + gezaehlt : em.ausgegeben - gezaehlt;
  const teile = bestandsTeile(em, art, gezaehlt, ausstehend.issue);

  const tastenGesperrt = sammlung.frei < 1;
  const zuruckGesperrt = !sammlung.offen;
  const grundText = sammlung.ablehnung
    ? fehlerText(sammlung.ablehnung.fehler, 'Nicht gebucht')
    : tastenGesperrt && !sammlung.offen
      ? art === 'issue'
        ? 'Nichts mehr übrig'
        : 'Nichts entnommen'
      : '';
  const beschrieben = (gesperrt: boolean) => (gesperrt ? grundId : undefined);
  const uebrige = zaehltasteStil(token, 'uebrige');
  const abstand = zaehltastenAbstand(token);
  const ruheDauer = sammlung.faellig == null ? 0 : Math.max(0, sammlung.faellig - Date.now());
  const sammelZahl = monoStil('monoGross', 500);
  const verb = art === 'issue' ? 'entnommen' : 'zurückgelegt';

  return (
    <EinsatzSeite
      titel={em.bezeichnung}
      beschreibung={em.kategorie ?? undefined}
      breadcrumb={breadcrumb}
      dataUpdatedAt={bewegungen.dataUpdatedAt || undefined}
      aktionen={kopfAktion}
    >
      <div
        ref={restHoehe}
        data-lfh="material-zaehlseite"
        style={{ display: 'flex', flexDirection: 'column', gap: token.margin }}
      >
        <Segmentleiste
          beschriftung="Art der Buchung"
          wert={art}
          onWechsel={(neu) => {
            setZuletzt(null);
            setArt(neu);
          }}
          optionen={ARTEN.map((a) => ({ wert: a, label: BEWEGUNG_LABEL[a] }))}
          hasFullWidth={istSchmal}
        />
        <div>
          <Kennzahlenband beschriftung={`Bestand ${em.bezeichnung}`}>
            <Kennzahl titel="Bestand" wert={em.menge} groesse="gross" />
            <Kennzahl titel="Entnommen" wert={entnommenDanach} groesse="gross" />
            <Kennzahl
              titel="Rest danach"
              wert={restDanach}
              groesse="gross"
              ton={restDanach <= 0 ? 'achtung' : 'neutral'}
            />
          </Kennzahlenband>
          <div style={{ paddingBlock: token.paddingSM, paddingInline: token.padding }}>
            <Aufgliederung
              titel="Bestand"
              hoehe={8}
              segmente={[
                { label: 'entnommen', wert: teile.entnommen, farbe: rollen.gedaempft },
                { label: 'ausstehend', wert: teile.ausstehend, farbe: rollen.linieStark },
                { label: 'Zählung', wert: teile.zaehlung, farbe: rollen.bedien },
                { label: 'Rest', wert: teile.rest, farbe: rollen.flaeche3 },
              ]}
              legende={
                <span style={einzeilig}>
                  entnommen {teile.entnommen} · ausstehend {teile.ausstehend} · Zählung{' '}
                  {teile.zaehlung} · Rest {teile.rest}
                </span>
              }
            />
          </div>
        </div>

        {/* ── Letzte Buchungen ─────────────────────────────────────────────────────── */}
        <section aria-labelledby={letzteId} style={{ flex: '1 0 auto' }}>
          <Flex align="center" style={{ minHeight: token.controlHeight }}>
            <Augenbraue als="h2" id={letzteId}>
              Letzte Buchungen
            </Augenbraue>
          </Flex>
          <ul data-lfh="material-letzte" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {eigene.map((v) => (
              <Zeitachseneintrag
                key={`ausstehend-${v.id ?? v.aktion.daten.client_id}`}
                als="li"
                data-lfh="material-zeile-ausstehend"
                zeit={
                  v.aktion.daten.recorded_at
                    ? uhrzeit(v.aktion.daten.recorded_at, konventionen)
                    : ''
                }
                typwort={v.antrag ? 'beantragt' : 'ausstehend'}
              >
                <span style={{ color: rollen.text2 }}>
                  <span style={monoStil('mono', 500)}>{bewegungMenge(v.aktion.daten)}</span>
                  {' · '}
                  {BEWEGUNG_LABEL[v.aktion.daten.kind]}
                </span>
              </Zeitachseneintrag>
            ))}
            {(bewegungen.data ?? []).map((b) => (
              <Zeitachseneintrag
                key={b.id}
                als="li"
                data-lfh="material-zeile"
                zeit={uhrzeit(b.recorded_at, konventionen)}
                typwort={b.kind === 'issue' ? 'Entnahme' : 'Zurückgelegt'}
                // Als Knoten in die Metaspalte, nicht als Text in den Kopf: dort deckelt der
                // Eintrag auf 24ch, und „Turnhalle Musterstadt · Tablet Eingang“ verlöre das
                // Gerät, um das es geht (Titel allein trägt auf Touch nicht).
                verfasser={<>{b.booked_by}</>}
              >
                <span style={monoStil('mono', 500)}>{bewegungMenge(b)}</span>
              </Zeitachseneintrag>
            ))}
          </ul>
          {bewegungen.data?.length === 0 && eigene.length === 0 && (
            <div style={{ ...schriftStil('textKlein'), color: rollen.text2 }}>
              Noch keine Buchung
            </div>
          )}
        </section>

        {/* ── Zählleiste am unteren Rand ───────────────────────────────────────────── */}
        <div
          ref={tastenRef}
          data-lfh="zaehltasten"
          style={{
            position: 'sticky',
            bottom: `var(${REST_KANTE_VAR}, 0px)`,
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: token.marginXS,
            paddingBlockStart: token.paddingSM,
            paddingBlockEnd: `calc(${token.paddingSM}px + var(${REST_UNTEN_VAR}, 0px))`,
            marginInline: 'calc(-1 * var(--lfh-seiten-polsterung, 0px))',
            paddingInline: 'var(--lfh-seiten-polsterung, 0px)',
            background: rollen.paneel,
            borderBlockStart: `1px solid ${rollen.linie}`,
          }}
        >
          {/* Fester Platz für den Grund gesperrter Tasten und eine Ablehnung (LFH-966). */}
          <div
            id={grundId}
            data-lfh="zaehltasten-grund"
            role={sammlung.ablehnung ? 'alert' : undefined}
            style={{
              ...schriftStil('textKlein'),
              color: sammlung.ablehnung ? rollen.alarm : rollen.text2,
              minHeight: 18,
            }}
          >
            {grundText}
          </div>
          <Flex wrap gap={abstand} justify="flex-end" align="flex-end">
            <Flex wrap gap={abstand} style={istSchmal ? { width: '100%' } : undefined}>
              <Button
                style={uebrige}
                disabled={zuruckGesperrt}
                aria-describedby={beschrieben(zuruckGesperrt)}
                onClick={sammlung.nimmZurueck}
              >
                −1
              </Button>
              <Button
                style={uebrige}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => {
                  mengeForm.resetFields();
                  setMengeOffen(true);
                }}
              >
                Menge …
              </Button>
              <Button
                style={uebrige}
                disabled={sammlung.frei < 5}
                aria-describedby={beschrieben(sammlung.frei < 5)}
                onClick={() => sammlung.tippe(5)}
              >
                +5
              </Button>
              <Button
                style={uebrige}
                disabled={sammlung.frei < 10}
                aria-describedby={beschrieben(sammlung.frei < 10)}
                onClick={() => sammlung.tippe(10)}
              >
                +10
              </Button>
            </Flex>
            <Flex
              data-lfh="zaehltasten-buchreihe"
              gap={abstand}
              align="center"
              style={istSchmal ? { width: '100%' } : undefined}
            >
              <div
                data-lfh="material-sammlung"
                style={
                  istSchmal
                    ? { flex: '1 1 0', minWidth: 0 }
                    : { flex: '0 0 auto', width: '14em', minWidth: 0 }
                }
              >
                <div data-lfh="sammlung-zustand" style={einzeilig}>
                  {gezaehlt > 0 ? (
                    <>
                      <span data-lfh="sammlung-menge" style={sammelZahl}>
                        {gezaehlt}
                      </span>{' '}
                      gezählt
                    </>
                  ) : zuletzt ? (
                    <span data-lfh="sammlung-zuletzt" style={{ color: rollen.text2 }}>
                      <span style={{ ...sammelZahl, color: rollen.text }}>
                        {zuletzt.buendel.menge}
                      </span>{' '}
                      {zuletzt.buendel.art === 'issue' ? 'entnommen' : 'zurückgelegt'} ·{' '}
                      {zuletzt.wie}
                    </span>
                  ) : (
                    <span style={{ color: rollen.text2 }}>nichts gezählt</span>
                  )}
                </div>
                {/* Ruhe bis zum Selbstbuchen: fester Platz von 2 px (`.lfh-ruheleiste`). */}
                <div
                  key={sammlung.faellig ?? 'ruhe'}
                  aria-hidden="true"
                  data-lfh="sammlung-ruhe"
                  className={sammlung.faellig == null ? undefined : 'lfh-ruheleiste'}
                  style={{
                    height: 2,
                    background: rollen.bedien,
                    animationDuration: `${ruheDauer}ms`,
                    visibility: sammlung.offen ? 'visible' : 'hidden',
                  }}
                />
                <div
                  style={{
                    ...einzeilig,
                    ...schriftStil('textKlein'),
                    fontVariantNumeric: 'tabular-nums',
                    color: rollen.text2,
                  }}
                >
                  {gezaehlt > 0 ? `${verb} · noch nicht gebucht` : ' '}
                </div>
              </div>
              <Button
                style={{ ...uebrige, flex: 'none' }}
                disabled={zuruckGesperrt}
                aria-describedby={beschrieben(zuruckGesperrt)}
                onClick={sammlung.buchen}
              >
                Buchen
              </Button>
              <Button
                type="primary"
                data-lfh="zaehltaste-plus1"
                aria-label={`+1 ${BEWEGUNG_LABEL[art]}`}
                style={{
                  ...zaehltasteStil(token, 'plus1'),
                  ...(istSchmal ? { flex: '1 1 0' } : {}),
                  ...schriftStil('datenwertKlein'),
                }}
                disabled={tastenGesperrt}
                aria-describedby={beschrieben(tastenGesperrt)}
                onClick={() => {
                  setZuletzt(null);
                  sammlung.tippe(1);
                }}
              >
                +1
              </Button>
            </Flex>
          </Flex>
        </div>
      </div>

      {mengeOffen && (
        <ErfassungsModal<{ menge: number }>
          offen
          titel={`Menge ${art === 'issue' ? 'entnehmen' : 'zurücklegen'}`}
          form={mengeForm}
          erfassenText="Zählen"
          onErfassen={(w) => {
            sammlung.tippe(w.menge);
            return Promise.resolve();
          }}
          onFertig={() => setMengeOffen(false)}
          onAbbrechen={() => setMengeOffen(false)}
        >
          <Feld<{ menge: number }>
            name="menge"
            label="Menge"
            rules={[
              pflicht('Menge'),
              { type: 'number', max: sammlung.frei, message: `Höchstens ${sammlung.frei}` },
            ]}
          >
            <MengenFeld beschriftung="Menge" />
          </Feld>
        </ErfassungsModal>
      )}
    </EinsatzSeite>
  );
}
