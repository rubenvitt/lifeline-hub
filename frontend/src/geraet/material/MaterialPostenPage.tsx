import { Breadcrumb, Flex, Spin } from 'antd';
import { useParams } from 'react-router';
import { angehaltenOhneStand } from '../../api/abrufZustand';
import { useAuth } from '../../auth/AuthContext';
import EinsatzSeite from '../../components/EinsatzSeite';
import { ListenRueckweg } from '../../components/ListenRueckweg';
import { SeitenFehler, SeitenNichtGefunden } from '../../components/SeitenZustand';
import { geraetMaterialPfad, parseRouteId } from '../../routing/deeplinks';
import MaterialGeraetStatus from './MaterialGeraetStatus';
import MaterialZaehlSeite from './MaterialZaehlSeite';
import { AusfallMeldenKnopf, NachschubMeldenKnopf } from './NachschubMelden';
import { useMaterialDerStelle } from './useMaterialDerStelle';
import { WeitergebenKnopf } from './WeitergebenKnopf';

/**
 * Ein Posten im Reiter „Material“ (LLH-2536): ein Verbrauchsgut öffnet die Zählseite, ein Gerät
 * die Statuswahl. Der Posten kommt aus derselben Liste wie der Reiter (`useMaterialDerStelle`):
 * ohne Netz steht er aus dem Stand des Geräts da, und ein Posten, der nicht (mehr) an der eigenen
 * Stelle liegt, ist „nicht gefunden“ mit dem Weg zurück zur Liste. Im Kopf „Nachschub melden“
 * bzw. am Gerät „Ausfall melden“ (LLH-2538), am BR-Tablet davor „Weitergeben“ (LLH-2555); die
 * Knöpfe blenden sich ohne Fähigkeit selbst aus.
 */
export default function MaterialPostenPage() {
  const { geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const emId = parseRouteId(useParams().emId);
  const query = useMaterialDerStelle(einsatzId);
  const em = emId == null ? undefined : query.data?.find((p) => p.id === emId);
  const listenPfad = geraetMaterialPfad(einsatzId);

  const ortspfad = (titel: string) => (
    <Breadcrumb
      items={[
        { title: <ListenRueckweg to={listenPfad}>Material</ListenRueckweg> },
        { title: titel },
      ]}
    />
  );

  if (em) {
    return em.art === 'verbrauchsgut' ? (
      <MaterialZaehlSeite
        key={em.id}
        em={em}
        breadcrumb={ortspfad(em.bezeichnung)}
        kopfAktion={
          <Flex gap="small" wrap>
            <WeitergebenKnopf em={em} />
            <NachschubMeldenKnopf />
          </Flex>
        }
      />
    ) : (
      <MaterialGeraetStatus
        key={em.id}
        em={em}
        breadcrumb={ortspfad(em.bezeichnung)}
        kopfAktion={
          <Flex gap="small" wrap>
            <WeitergebenKnopf em={em} />
            <AusfallMeldenKnopf materialId={em.id} />
          </Flex>
        }
      />
    );
  }
  return (
    <EinsatzSeite titel="Material" breadcrumb={ortspfad('Posten')}>
      {query.isError || angehaltenOhneStand(query) ? (
        <SeitenFehler
          text="Material konnte nicht geladen werden"
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
          laedt={query.isFetching}
        />
      ) : query.isPending ? (
        <Spin />
      ) : (
        <SeitenNichtGefunden
          titel="Diesen Posten gibt es an dieser Stelle nicht (mehr)"
          rueckweg={{ label: 'Zum Material', pfad: listenPfad }}
        />
      )}
    </EinsatzSeite>
  );
}
