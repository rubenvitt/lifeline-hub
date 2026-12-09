import { Button, Flex, Spin } from 'antd';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { useNavigate } from 'react-router';
import { angehaltenOhneStand } from '../../api/abrufZustand';
import type { EinsatzMaterial } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import EinsatzSeite from '../../components/EinsatzSeite';
import { SeitenFehler, SeitenLeer } from '../../components/SeitenZustand';
import { Aufgliederung, Augenbraue, schriftStil, useRollen } from '../../components/instrument';
import { Status } from '../../components/instrument/Status';
import {
  KNAPP,
  isAufgebraucht,
  istKnapp,
  materialDarstellung,
  restVon,
} from '../../kraefte/materialPosten';
import { useVorgemerkteSchreibaktionen } from '../../offline/useVorgemerkteSchreibaktionen';
import { useOnline } from '../../offline/useOnline';
import { geraetMaterialPostenPfad } from '../../routing/deeplinks';
import {
  NICHTS_AUSSTEHEND,
  ausstehendJePosten,
  ausstehendText,
  buchungenText,
  gruppiere,
  kopfText,
  kopfZaehlung,
  type Ausstehend,
} from './materialFeldKern';
import { useMaterialDerStelle } from './useMaterialDerStelle';

interface Props {
  /**
   * Platz rechts im Kopf für „Nachschub melden“ (LLH-2538): eine Seite, die diesen Reiter
   * einbettet, setzt den Knopf hier ein. Leer bleibt der Kopf ohne Aktion.
   */
  kopfAktion?: ReactNode;
}

/**
 * Reiter „Material“ am UHS-Tablet und UHS-Laptop (LLH-2536, Entwurf LLH-2298 Board 1): die Posten
 * am eigenen Ort in zwei Gruppen, „Verbrauchsgut“ und „Gerät“, je in fester Reihenfolge
 * (Kategorie, Bezeichnung), damit nichts unter dem Finger springt. Je Zeile Bezeichnung,
 * Kategorie, beim Verbrauchsgut der Rest groß in Mono mit Restbalken und Marke „knapp“ oder
 * „aufgebraucht“, und genau EIN Knopf: „Entnehmen“ bzw. beim Gerät die Statusfläche. Kein
 * Zeilenmenü, keine Wischgeste (Anti-Ziel: keine Materialliste der Führung im Kleinformat).
 *
 * Was auf diesem Gerät vorgemerkt ist, steht als „−3 ausstehend“ an der Zeile und als „Offline
 * vorgemerkt · n Buchungen“ im Kopf; Rest, „knapp“ und Zählung rechnen nur den Stand des Servers
 * (Regel „Was vorgemerkt ist, kennt der Server noch nicht“).
 */
export default function GeraetMaterialPage({ kopfAktion }: Props) {
  const { benutzer, geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const { token, rollen } = useRollen();
  const online = useOnline();
  const query = useMaterialDerStelle(einsatzId);
  const vorgemerkt = useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'materialbewegung');
  const ausstehend = ausstehendJePosten(vorgemerkt.map((v) => v.aktion));
  const liste = query.data;
  const gruppen = liste ? gruppiere(liste) : null;
  const verbrauchsgutId = useId();
  const geraetId = useId();

  return (
    <EinsatzSeite
      titel="Material"
      meta={liste ? kopfText(kopfZaehlung(liste)) : undefined}
      metaPlatzhalter="0 Posten · 0 knapp · 0 Ausfall"
      dataUpdatedAt={query.dataUpdatedAt}
      aktionen={kopfAktion}
      hinweis={
        vorgemerkt.length > 0 ? (
          <div
            data-lfh="material-vorgemerkt"
            style={{ ...schriftStil('textKlein'), color: rollen.text2 }}
          >
            {online ? 'Vorgemerkt' : 'Offline vorgemerkt'} · {buchungenText(vorgemerkt.length)}
          </div>
        ) : undefined
      }
    >
      {query.isError || angehaltenOhneStand(query) ? (
        <SeitenFehler
          text="Material konnte nicht geladen werden"
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
          laedt={query.isFetching}
        />
      ) : !gruppen ? (
        <Spin />
      ) : liste!.length === 0 ? (
        <SeitenLeer titel="Kein Material an dieser Stelle" />
      ) : (
        <Flex vertical gap={token.marginLG}>
          {gruppen.verbrauchsgut.length > 0 && (
            <section aria-labelledby={verbrauchsgutId}>
              <Augenbraue als="h2" id={verbrauchsgutId}>
                Verbrauchsgut
              </Augenbraue>
              <ul data-lfh="material-verbrauchsgut" style={LISTE}>
                {gruppen.verbrauchsgut.map((em) => (
                  <VerbrauchsgutZeile
                    key={em.id}
                    einsatzId={einsatzId}
                    em={em}
                    ausstehend={ausstehend.get(em.id) ?? NICHTS_AUSSTEHEND}
                  />
                ))}
              </ul>
            </section>
          )}
          {gruppen.geraet.length > 0 && (
            <section aria-labelledby={geraetId}>
              <Augenbraue als="h2" id={geraetId}>
                Gerät
              </Augenbraue>
              <ul data-lfh="material-geraet" style={LISTE}>
                {gruppen.geraet.map((em) => (
                  <GeraetZeile key={em.id} einsatzId={einsatzId} em={em} />
                ))}
              </ul>
            </section>
          )}
        </Flex>
      )}
    </EinsatzSeite>
  );
}

const LISTE = { listStyle: 'none', margin: 0, padding: 0 } as const;

/** Zeilenrahmen: Haarlinie unten, Bedienziel rechts, Text links mit fester Spaltenteilung. */
function Zeile({
  emId,
  links,
  mitte,
  knopf,
}: {
  emId: number;
  links: ReactNode;
  mitte?: ReactNode;
  knopf: ReactNode;
}) {
  const { token, rollen } = useRollen();
  return (
    <li
      data-lfh="material-zeile"
      data-material-id={emId}
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'center',
        columnGap: token.margin,
        rowGap: token.marginXS,
        paddingBlock: token.paddingSM,
        borderBlockEnd: `1px solid ${rollen.linie}`,
      }}
    >
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: token.marginXS }}>
        {links}
        {mitte}
      </div>
      {knopf}
    </li>
  );
}

function Kopfzeile({ em, marke }: { em: EinsatzMaterial; marke?: ReactNode }) {
  const { token, rollen } = useRollen();
  return (
    <Flex align="baseline" gap={token.marginSM} wrap>
      <span style={{ ...schriftStil('text'), fontWeight: 600, color: rollen.text }}>
        {em.bezeichnung}
      </span>
      {em.kategorie ? (
        <span style={{ ...schriftStil('textKlein'), color: rollen.text2 }}>{em.kategorie}</span>
      ) : null}
      {marke}
    </Flex>
  );
}

function VerbrauchsgutZeile({
  einsatzId,
  em,
  ausstehend,
}: {
  einsatzId: number;
  em: EinsatzMaterial;
  ausstehend: Ausstehend;
}) {
  const navigate = useNavigate();
  const { token, rollen } = useRollen();
  const rest = restVon(em);
  const aufgebraucht = isAufgebraucht(em);
  const knapp = istKnapp(em);
  const offen = ausstehendText(ausstehend);
  return (
    <Zeile
      emId={em.id}
      links={
        <Kopfzeile
          em={em}
          marke={
            aufgebraucht ? (
              <Status darstellung={materialDarstellung(em)} groesse="klein" />
            ) : knapp ? (
              <Status ton="achtung" wort={KNAPP} groesse="klein" />
            ) : null
          }
        />
      }
      mitte={
        <>
          <Flex align="baseline" gap={token.marginSM} wrap>
            <span
              data-lfh="material-rest"
              style={{ ...schriftStil('datenwertKlein'), color: rollen.text }}
            >
              {rest} von {em.menge}
            </span>
            {offen ? (
              <span
                data-lfh="material-ausstehend"
                style={{
                  ...schriftStil('textKlein'),
                  fontVariantNumeric: 'tabular-nums',
                  color: rollen.text2,
                }}
              >
                {offen}
              </span>
            ) : null}
          </Flex>
          <Aufgliederung
            titel={`Rest ${em.bezeichnung}`}
            hoehe={6}
            legende={false}
            segmente={[
              {
                label: 'übrig',
                wert: rest,
                farbe: aufgebraucht ? rollen.flaeche3 : knapp ? rollen.achtung : rollen.bedien,
              },
              { label: 'entnommen', wert: em.ausgegeben, farbe: rollen.flaeche3 },
            ]}
          />
        </>
      }
      knopf={
        <Button
          aria-label={`${aufgebraucht ? AUFGEBRAUCHT_KNOPF : 'Entnehmen'}: ${em.bezeichnung}`}
          type={aufgebraucht ? 'default' : 'primary'}
          style={{ minWidth: token.controlHeight * 2.5 }}
          onClick={() => navigate(geraetMaterialPostenPfad(einsatzId, em.id))}
        >
          {aufgebraucht ? AUFGEBRAUCHT_KNOPF : 'Entnehmen'}
        </Button>
      }
    />
  );
}

/** Ein aufgebrauchtes Verbrauchsgut gibt nichts mehr her; zurücklegen geht weiter. */
const AUFGEBRAUCHT_KNOPF = 'Zurücklegen';

function GeraetZeile({ einsatzId, em }: { einsatzId: number; em: EinsatzMaterial }) {
  const navigate = useNavigate();
  const { token } = useRollen();
  const darstellung = materialDarstellung(em);
  return (
    <Zeile
      emId={em.id}
      links={<Kopfzeile em={em} />}
      mitte={
        em.bemerkung ? (
          <span style={{ ...schriftStil('textKlein'), overflowWrap: 'anywhere' }}>
            {em.bemerkung}
          </span>
        ) : undefined
      }
      knopf={
        // Die Statusfläche IST der Knopf (Entwurf Board 1): ein Tipp öffnet die Statuswahl.
        <Button
          aria-label={`Status ${em.bezeichnung}: ${darstellung.label}`}
          style={{ minWidth: token.controlHeight * 2.5, justifyContent: 'flex-start' }}
          onClick={() => navigate(geraetMaterialPostenPfad(einsatzId, em.id))}
        >
          <Status darstellung={darstellung} />
        </Button>
      }
    />
  );
}
