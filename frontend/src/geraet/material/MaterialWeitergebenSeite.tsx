import { useState } from 'react';
import { Alert, App, Button, Flex, Spin } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { ladeBr } from '../../api/einsatzBereitstellungsraum';
import { gibMaterialWeiter, listEinsatzMaterial } from '../../api/einsatzMaterial';
import { angehaltenOhneStand } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import EinsatzSeite from '../../components/EinsatzSeite';
import { ListenRueckweg } from '../../components/ListenRueckweg';
import { MengenFeld } from '../../components/MengenFeld';
import { SeitenLeer } from '../../components/SeitenZustand';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import { Augenbraue, Paneel, monoStil, schriftStil, useRollen } from '../../components/instrument';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import { geraetBrPfad, geraetMaterialPfad, parseRouteId } from '../../routing/deeplinks';
import { zaehltasteStil, zaehltastenAbstand } from '../../verpflegung/zaehltasteStil';
import { useViewport } from '../../components/useViewport';
import {
  mengeGeht,
  schnellwerte,
  weitergabeZiele,
  weitergebbar,
  type WeitergabeZiel,
} from './weitergebenKern';

/** Zustand des Verlaufseintrags, wenn „Weitergeben“ aus dem Reiter „Material“ kommt (LLH-2555). */
export const AUS_DEM_REITER = { von: 'material' } as const;

function istAusDemReiter(zustand: unknown): boolean {
  return (
    typeof zustand === 'object' &&
    zustand !== null &&
    (zustand as { von?: unknown }).von === AUS_DEM_REITER.von
  );
}

/**
 * „Weitergeben“ am BR-Tablet (LLH-2537, Entwurf LLH-2298, Board „BR-Tablet: an Einheit
 * weitergeben“): Menge links (±1/±10, Schnellwerte bis „alle“), Ziel rechts aus den Einheiten im
 * eigenen Raum, darunter „Danach“. Fachlich Aufteilen mit Ort = Einheit, die ganze Menge wechselt
 * nur den Ort (`POST …/material/{id}/pass-on`, Schranke beim Server). Ohne Verbindung gesperrt,
 * nicht vorgemerkt: ein Ortswechsel von gestern wäre falsch.
 */
export default function MaterialWeitergebenSeite() {
  const { geraet } = useAuth();
  const { emId: emParam } = useParams();
  const emId = parseRouteId(emParam);
  const einsatzId = geraet?.einsatz_id ?? 0;
  const brId = geraet?.stelle_id ?? null;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const ohneVerbindung = useOhneVerbindung();
  const { istSchmal } = useViewport();
  // Zurück, woher man kam: auf den eigenen Raum (Board: „‹ Raum“, dort steht das Material) oder,
  // aus dem Reiter „Material“ (LLH-2555, `WeitergebenKnopf` legt die Herkunft in den Zustand des
  // Verlaufseintrags), auf dessen Liste. Dorthin auch nach dem Weitergeben: die ganze Menge
  // verlässt den Raum, die Seite des Postens gäbe es dann nicht mehr.
  const ausDemReiter = istAusDemReiter(useLocation().state);
  const rueckPfad = ausDemReiter
    ? geraetMaterialPfad(einsatzId)
    : geraetBrPfad(einsatzId, brId ?? 0);
  const rueckwegName = ausDemReiter ? 'Material' : 'Raum';

  const materialQuery = useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
    enabled: geraet != null,
  });
  const brQuery = useQuery({
    queryKey: einsatzKeys.brDetail(einsatzId, brId ?? 0),
    queryFn: () => ladeBr(einsatzId, brId!),
    enabled: geraet != null && brId != null,
  });

  const [menge, setMenge] = useState<number | null>(null);
  const [zielId, setZielId] = useState<number | null>(null);

  const posten = materialQuery.data?.find((m) => m.id === emId);
  const rest = posten ? weitergebbar(posten) : 0;
  const ziele: WeitergabeZiel[] = brQuery.data ? weitergabeZiele(brQuery.data) : [];
  const ziel = ziele.find((z) => z.id === zielId) ?? null;
  // Ein Gerät ist ein Stück: es geht ganz, ohne Mengenwahl.
  const istGeraet = posten?.art === 'geraet';
  const wirksameMenge = istGeraet ? 1 : menge;

  const weitergeben = useMutation({
    mutationFn: (v: { menge: number; einheitId: number }) =>
      gibMaterialWeiter(einsatzId, emId!, v.menge, v.einheitId),
    onSuccess: async (_zeilen, v) => {
      const name = ziele.find((z) => z.id === v.einheitId)?.name ?? 'Einheit';
      message.success(`${v.menge} ${posten?.bezeichnung ?? ''} → ${name}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) }),
        brId != null
          ? qc.invalidateQueries({ queryKey: einsatzKeys.brDetail(einsatzId, brId) })
          : null,
      ]);
      void navigate(rueckPfad);
    },
  });

  const titel = posten ? `${posten.bezeichnung} weitergeben` : 'Weitergeben';
  const ortspfad = <ListenRueckweg to={rueckPfad}>{rueckwegName}</ListenRueckweg>;

  if (materialQuery.isLoading) {
    return (
      <EinsatzSeite titel="Weitergeben" breadcrumb={ortspfad}>
        <Spin />
      </EinsatzSeite>
    );
  }
  if (!posten || emId == null) {
    return (
      <EinsatzSeite titel="Weitergeben" breadcrumb={ortspfad}>
        {/* Ohne Netz angehalten ist der Posten nicht geladen, nicht „nicht gefunden“ (LLH-2376). */}
        {materialQuery.isError || angehaltenOhneStand(materialQuery) ? (
          <Alert type="error" showIcon title="Material konnte nicht geladen werden" />
        ) : (
          <SeitenLeer titel="Posten nicht im Raum" />
        )}
      </EinsatzSeite>
    );
  }

  const geht = mengeGeht(wirksameMenge, rest) && ziel != null;
  const gesperrt = ohneVerbindung || rest === 0;
  const abstand = zaehltastenAbstand(token);
  const taste = zaehltasteStil(token, 'uebrige');
  const stufe = (d: number) => {
    const neu = Math.min(rest, Math.max(1, (menge ?? 0) + d));
    setMenge(neu);
  };
  const zahl = (n: number) => <span style={monoStil('mono')}>{n}</span>;
  // Gewählter Schnellwert wie die gewählte Einheit: Auswahlfläche, Rand in Bedienblau.
  const schnell = (an: boolean) =>
    an ? { ...taste, background: rollen.auswahlFlaeche, borderColor: rollen.bedien } : taste;

  const mengenSpalte = (
    <section aria-label="Menge" data-lfh="weitergeben-menge">
      <Augenbraue>Menge</Augenbraue>
      {istGeraet ? (
        <div style={{ ...schriftStil('text'), marginTop: token.marginXS }}>{zahl(1)} Stück</div>
      ) : (
        <>
          <Flex gap={abstand} wrap style={{ marginTop: token.marginXS }}>
            <Button style={taste} disabled={gesperrt} onClick={() => stufe(-10)}>
              −10
            </Button>
            <Button style={taste} disabled={gesperrt} onClick={() => stufe(-1)}>
              −1
            </Button>
            <MengenFeld
              beschriftung={`Menge ${posten.bezeichnung}`}
              max={rest}
              value={menge}
              onChange={(w) => setMenge(w ?? null)}
              placeholder="0"
              disabled={gesperrt}
              style={{ ...monoStil('mono'), minHeight: taste.minHeight }}
            />
            <Button style={taste} disabled={gesperrt} onClick={() => stufe(1)}>
              +1
            </Button>
            <Button style={taste} disabled={gesperrt} onClick={() => stufe(10)}>
              +10
            </Button>
          </Flex>
          <Flex gap={abstand} wrap style={{ marginTop: abstand }}>
            {schnellwerte(rest).map((n) => (
              <Button
                key={n}
                style={schnell(menge === n)}
                disabled={gesperrt}
                aria-pressed={menge === n}
                onClick={() => setMenge(n)}
              >
                {n}
              </Button>
            ))}
            <Button
              style={schnell(menge === rest)}
              disabled={gesperrt}
              aria-pressed={menge === rest}
              onClick={() => setMenge(rest)}
            >
              alle {rest}
            </Button>
          </Flex>
        </>
      )}
      <Paneel titel="Danach" koerperPolster style={{ marginTop: token.marginLG }}>
        <div data-lfh="weitergeben-danach">
          <Flex justify="space-between">
            <span>im Raum</span>
            {zahl(rest - (mengeGeht(wirksameMenge, rest) ? wirksameMenge : 0))}
          </Flex>
          {ziel && (
            <Flex justify="space-between">
              <span>bei {ziel.name}</span>
              {zahl(mengeGeht(wirksameMenge, rest) ? wirksameMenge : 0)}
            </Flex>
          )}
        </div>
      </Paneel>
    </section>
  );

  const zielSpalte = (
    <section aria-label="An" data-lfh="weitergeben-ziel">
      <Augenbraue>An</Augenbraue>
      {brQuery.isError || angehaltenOhneStand(brQuery) ? (
        <Alert type="error" showIcon title="Einheiten im Raum nicht geladen" />
      ) : brQuery.isLoading ? (
        <Spin />
      ) : ziele.length === 0 ? (
        <SeitenLeer titel="Keine Einheit im Raum" />
      ) : (
        <div
          role="radiogroup"
          aria-label="Einheit"
          style={{ display: 'grid', gap: abstand, marginTop: token.marginXS }}
        >
          {ziele.map((z) => {
            const gewaehlt = z.id === zielId;
            return (
              <Button
                key={z.id}
                role="radio"
                aria-checked={gewaehlt}
                disabled={gesperrt}
                onClick={() => setZielId(z.id)}
                style={{
                  minHeight: Math.max(64, token.controlHeightLG),
                  height: 'auto',
                  justifyContent: 'space-between',
                  textAlign: 'start',
                  whiteSpace: 'normal',
                  paddingBlock: token.paddingSM,
                  borderLeft: gewaehlt ? `4px solid ${rollen.bedien}` : undefined,
                  background: gewaehlt ? rollen.auswahlFlaeche : undefined,
                }}
              >
                <span style={{ ...schriftStil('text'), fontWeight: 600 }}>{z.name}</span>
                <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
                  {z.zustand}
                  {z.seit && (
                    <>
                      {' '}
                      <span style={monoStil('mono')}>{zeitKurz(z.seit, konventionen)}</span>
                    </>
                  )}
                </span>
              </Button>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <EinsatzSeite
      titel={titel}
      breadcrumb={ortspfad}
      meta={[
        posten.art === 'geraet' ? 'Gerät' : 'Verbrauchsgut',
        posten.kategorie,
        `im Raum ${rest}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      dataUpdatedAt={materialQuery.dataUpdatedAt}
      fuss={
        <Flex justify="flex-end" gap={abstand}>
          <Button size="large" onClick={() => void navigate(rueckPfad)}>
            Abbrechen
          </Button>
          <Button
            size="large"
            type="primary"
            disabled={!geht || gesperrt}
            loading={weitergeben.isPending}
            onClick={() => {
              if (geht) weitergeben.mutate({ menge: wirksameMenge, einheitId: ziel.id });
            }}
          >
            Weitergeben
          </Button>
        </Flex>
      }
    >
      {ohneVerbindung && <Alert type="warning" showIcon title={OHNE_VERBINDUNG_NICHT_AENDERBAR} />}
      {rest === 0 && !ohneVerbindung && <Alert type="info" showIcon title="Aufgebraucht" />}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: istSchmal ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1.4fr)',
          gap: token.marginXL,
          marginTop: token.marginSM,
        }}
      >
        {mengenSpalte}
        {zielSpalte}
      </div>
      {weitergeben.error != null && (
        <ZeilenFehler fehler={weitergeben.error} fallback="Nicht weitergegeben" />
      )}
    </EinsatzSeite>
  );
}
