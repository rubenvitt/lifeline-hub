import { Alert, Button, Checkbox, Form, theme } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { ladeEinsatz } from '../../api/einsaetze';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzMaterial, GeraetAnzeige } from '../../api/types';
import EinsatzSeite from '../../components/EinsatzSeite';
import { useViewport } from '../../components/useViewport';
import { Augenbraue, Status, Stapel, monoStil, useRollen } from '../../components/instrument';
import { darfErfassungBeantragen } from '../../einsatz/schreibrecht';
import { IconPfeilLinks } from '../../icons';
import { AUFGEBRAUCHT, KNAPP, isAufgebraucht, istKnapp } from '../../kraefte/materialPosten';
import { materialStatus } from '../../theme/statusFarben';
import { GERAET_START_PFAD, parseRouteId } from '../../routing/deeplinks';
import GeraetMeldungen, { type GeraetMeldungWerte } from '../GeraetMeldungen';
import { useStellenName } from '../stellenName';
import {
  ausfallInhalt,
  istNachschubVorschlag,
  nachschubInhalt,
  nachschubReihenfolge,
  stelleImText,
  zieheInhaltNach,
} from './nachschub';

/** Die Posten am eigenen Ort; der Server schneidet für das Gerät zu, hier nur zur Sicherheit. */
function amEigenenOrt(geraet: GeraetAnzeige, em: EinsatzMaterial): boolean {
  if (em.beendet_at) return false;
  if (geraet.ansicht === 'bereitstellungsraum') return em.br_id === geraet.stelle_id;
  return geraet.uhs_id != null && em.uhs_id === geraet.uhs_id;
}

/** Zustand eines Postens in der Auswahl: Marke „knapp“/„aufgebraucht“, sonst Rest oder Status. */
function PostenZustand({ em }: { em: EinsatzMaterial }) {
  if (isAufgebraucht(em)) {
    return <Status darstellung={{ ...materialStatus.verbraucht, label: AUFGEBRAUCHT }} />;
  }
  if (istKnapp(em)) return <Status darstellung={{ rolle: 'achtung', label: KNAPP }} />;
  if (em.art === 'geraet') return <Status darstellung={materialStatus[em.status]} />;
  return (
    <span style={monoStil('mono')}>
      {em.menge - em.ausgegeben} / {em.menge}
    </span>
  );
}

/** Ankreuzbare Posten, je Zeile ganz als Ziel (Handschuh). */
function PostenAuswahl({
  posten,
  gewaehlt,
  onWechsel,
}: {
  posten: readonly EinsatzMaterial[];
  gewaehlt: ReadonlySet<number>;
  onWechsel: (id: number, an: boolean) => void;
}) {
  const { token, rollen } = useRollen();
  return (
    <section aria-label="Posten">
      <Augenbraue style={{ marginBottom: token.marginXS }}>Vorgeschlagen</Augenbraue>
      <Stapel abstand="xs">
        {posten.map((em) => (
          <label
            key={em.id}
            data-lfh="nachschub-posten"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: token.marginSM,
              minHeight: token.controlHeight,
              paddingInline: token.paddingSM,
              paddingBlock: token.paddingXXS,
              background: rollen.flaeche2,
              border: `1px solid ${rollen.linie}`,
              cursor: 'pointer',
            }}
          >
            <Checkbox
              checked={gewaehlt.has(em.id)}
              onChange={(e) => onWechsel(em.id, e.target.checked)}
            />
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{em.bezeichnung}</span>
            <PostenZustand em={em} />
          </label>
        ))}
      </Stapel>
    </section>
  );
}

/**
 * „Nachschub melden“ und „Ausfall melden“ am Material-Gerät (LLH-2538, Entwurf LLH-2298, Board
 * „Nachschub melden“): UHS-Tablet, UHS-Laptop und Bereitstellungsraum. Die Gerätemeldung an die
 * Einsatzleitung, vorbelegt mit den angekreuzten Posten (vorgeschlagen: alle knappen und
 * aufgebrauchten), Priorität „dringend“, Art „Meldung“; nie eine Nachforderung, die bleibt der
 * Führung. Mit `?ausfall=` die Meldung zu einem Gerät, vorbelegt mit Gerät und Status, ohne
 * Auswahl. Ohne Netz merkt die Meldung vor wie jede Gerätemeldung. Nach dem Senden geht es
 * zurück, woher der Einstieg kam (Liste oder Gerät).
 */
export default function NachschubMeldenPage() {
  const { token } = theme.useToken();
  const breit = useViewport().abBreite('md');
  const navigate = useNavigate();
  const location = useLocation();
  const { geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const [suche] = useSearchParams();
  const ausfallId = parseRouteId(suche.get('ausfall') ?? undefined);
  const [form] = Form.useForm<GeraetMeldungWerte>();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: geraet != null,
  });
  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: geraet != null,
  });
  const stellenName = useStellenName(geraet) ?? geraet?.stelle ?? '';
  const stelle = stelleImText(
    geraet?.ansicht === 'bereitstellungsraum' ? 'br' : 'uhs',
    stellenName,
  );
  const absender = [stellenName, geraet?.bezeichnung].filter(Boolean).join(' · ');
  const schreibgeschuetzt = !darfErfassungBeantragen(einsatzQuery.data, 'meldungen');

  const posten = useMemo(
    () =>
      geraet
        ? nachschubReihenfolge((materialQuery.data ?? []).filter((em) => amEigenenOrt(geraet, em)))
        : [],
    [geraet, materialQuery.data],
  );
  const ausfall = ausfallId == null ? null : (posten.find((em) => em.id === ausfallId) ?? null);

  // Die Vorschläge einmal ankreuzen, sobald die Posten da sind; danach entscheidet der Mensch.
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<number> | null>(null);
  useEffect(() => {
    if (gewaehlt != null || !materialQuery.data) return;
    setGewaehlt(new Set(posten.filter(istNachschubVorschlag).map((em) => em.id)));
  }, [gewaehlt, materialQuery.data, posten]);

  const erzeugt =
    ausfallId != null
      ? ausfall
        ? ausfallInhalt(stelle, ausfall)
        : ''
      : nachschubInhalt(
          stelle,
          posten.filter((em) => gewaehlt?.has(em.id)),
        );

  // Der Inhalt folgt der Auswahl, solange der erzeugte Teil unverändert dasteht (`zieheInhaltNach`).
  const zuletzt = useRef('');
  useEffect(() => {
    if (schreibgeschuetzt || !stellenName) return;
    const aktuell = (form.getFieldValue('inhalt') as string | undefined) ?? '';
    const naechster = zieheInhaltNach(aktuell, zuletzt.current, erzeugt);
    zuletzt.current = erzeugt;
    if (naechster !== aktuell) form.setFieldsValue({ inhalt: naechster });
  }, [form, erzeugt, schreibgeschuetzt, stellenName]);

  const zurueck = () => {
    // Zurück zum Einstieg (Liste oder Gerät); ohne Verlauf auf die Startseite der Ansicht.
    // `default` ist der erste Eintrag des Tabs: dann gibt es kein Zurück.
    if (location.key !== 'default') void navigate(-1);
    else void navigate(`${GERAET_START_PFAD}/${einsatzId}`);
  };

  const titel = ausfallId != null ? 'Ausfall melden' : 'Nachschub melden';
  const formular = (
    <GeraetMeldungen
      einsatzId={einsatzId}
      absender={absender}
      schreibgeschuetzt={schreibgeschuetzt}
      form={form}
      prioritaet="dringend"
      ohneListe
      onFertig={zurueck}
      onAbbrechen={zurueck}
    />
  );
  const auswahl =
    ausfallId == null && posten.length > 0 && gewaehlt ? (
      <PostenAuswahl
        posten={posten}
        gewaehlt={gewaehlt}
        onWechsel={(id, an) =>
          setGewaehlt((alt) => {
            const neu = new Set(alt);
            if (an) neu.add(id);
            else neu.delete(id);
            return neu;
          })
        }
      />
    ) : null;

  return (
    <EinsatzSeite
      titel={titel}
      breadcrumb={
        <Button icon={<IconPfeilLinks />} onClick={zurueck}>
          Material
        </Button>
      }
      dataUpdatedAt={materialQuery.dataUpdatedAt}
    >
      {ausfallId != null && materialQuery.isSuccess && !ausfall && (
        <Alert
          type="warning"
          showIcon
          title="Gerät nicht mehr an dieser Stelle"
          style={{ marginBottom: token.margin }}
        />
      )}
      {auswahl && breit ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
            gap: token.marginLG,
            alignItems: 'start',
          }}
        >
          {formular}
          {auswahl}
        </div>
      ) : (
        <Stapel abstand="md">
          {auswahl}
          {formular}
        </Stapel>
      )}
    </EinsatzSeite>
  );
}
