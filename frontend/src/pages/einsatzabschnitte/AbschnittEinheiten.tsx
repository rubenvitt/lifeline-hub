import { App, Button } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { bildeEinheit } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, Einsatzabschnitt } from '../../api/types';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import { AnlegenFehler, useAnlegenInAuswahl } from '../../components/anlegenInAuswahl';
import type { WeitereAktionen } from '../../components/Datensicht';
import {
  Augenbraue,
  Stapel,
  Textstufe,
  monoStil,
  schriftStil,
  useRollen,
} from '../../components/instrument';
import { Marke } from '../../components/instrument/Marke';
import { KennungsLink } from '../../components/kennungsLink';
import { Liste, ListenEintrag } from '../../components/Liste';
import { Select } from '../../components/Select';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useHoldGeloest } from '../../components/useHoldGeloest';
import { ZeilenMenueAusloeser } from '../../components/ZeilenMenueAusloeser';
import { schliesseRueckgaengig } from '../../kommunikation/rueckgaengig';
import { einheitDetailPfad } from '../../routing/deeplinks';
import { einheitenImAbschnitt, einheitenZumHinzufuegen } from './abschnittStaerke';
import { DragHandle } from './GliederungDrag';

/** Wert des Eintrags „… als Einheit anlegen“: keine Einheiten-ID ist negativ. */
const ANLEGEN = -1;

/** Die Marke „Gelöst“: gedämpft, ohne Fläche und Rand, kein Bedienziel mehr (wie `MaterialAmOrt`). */
const geloestStil = (farbe: string) =>
  ({
    color: farbe,
    background: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none',
    cursor: 'default',
  }) as const;

export interface AbschnittEinheitenProps {
  einsatzId: number;
  /** Der Abschnitt im Detail. */
  abschnitt: Einsatzabschnitt;
  /** Alle Einheiten des Einsatzes: die zugeordneten und das Angebot der Auswahl. */
  einheiten: readonly Einheit[];
  /** Alle Abschnitte, für die Gruppen der Auswahl. */
  abschnitte: readonly Einsatzabschnitt[];
  /**
   * Schreiben + Freigabe Einheiten: ziehen, hinzufügen, lösen und „… als Einheit anlegen“ (Bilden
   * und Zuordnen verlangen dieselbe Freigabe).
   */
  darfZuordnen: boolean;
  /** Ein Umhängen läuft: die Auswahl wartet. */
  laeuft: boolean;
  /** Grund der letzten Ablehnung aus diesem Block (LFH-1077), bis zum nächsten Versuch. */
  fehler: { fehler: unknown; titel: string } | null;
  /** Ordnet die gewählte Einheit diesem Abschnitt zu (mit Rückgängig im Hinweis). */
  onZuordnen: (e: Einheit) => void;
  /** Löst die Einheit aus dem Abschnitt; `beiErfolg` VOR dem Abgleich der Liste, damit die Zeile hält. */
  onLoesen: (e: Einheit, beiErfolg: () => void) => void;
  /** Ordnet eine gelöste Einheit wieder zu; `beiErfolg`, sobald sie zurück ist. */
  onRueckgaengig: (e: Einheit, beiErfolg: () => void) => void;
}

/**
 * „Zugeordnete Einheiten“ im Abschnitt-Detail (LLH-2410, `frontend/AGENTS.md`, „Eine Verknüpfung
 * steht an beiden Enden“, Punkt 3): die Zuordnung, die das Feld „Abschnitt“ der Einheit setzt,
 * lässt sich auch hier setzen und lösen.
 *
 * - Jede Einheit, die im Abschnitt steht (eigen oder geerbt, LLH-1744), mit ihrer eigenen Stärke;
 *   der Name führt auf ihre Ansicht (LLH-2275), gezogen wird am Griff davor.
 * - „Einheit hinzufügen“ bietet freie Einheiten zuerst, dann die anderer Abschnitte (Umhängen);
 *   ein unbekannter Name bildet die Einheit gleich in diesem Abschnitt (Punkt 4).
 * - „Aus Abschnitt lösen“ im ⋮ einer Einheit mit eigenem Abschnitt; eine geerbte folgt ihrer
 *   Obereinheit und hat kein Lösen. Ohne Rückfrage; die Zeile hält „Gelöst · Rückgängig“
 *   („Beenden: Verb, Ort und Sicherung je Art“, `components/useHoldGeloest.ts`): „Gelöst“ an der
 *   Stelle des ⋮, „Rückgängig“ an der Stelle der Stärke, nie unter dem Finger des zweiten Tipps.
 */
export default function AbschnittEinheiten({
  einsatzId,
  abschnitt,
  einheiten,
  abschnitte,
  darfZuordnen,
  laeuft,
  fehler,
  onZuordnen,
  onLoesen,
  onRueckgaengig,
}: AbschnittEinheitenProps) {
  const { token, rollen } = useRollen();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const zugeordnet = einheitenImAbschnitt(einheiten, abschnitt.id);
  const halten = useHoldGeloest(zugeordnet, `${einsatzId}:${abschnitt.id}`);
  const einheitName = new Map(einheiten.map((e) => [e.id, e.name]));
  const gruppen = einheitenZumHinzufuegen(einheiten, abschnitte, abschnitt.id);
  const angebot = new Map(gruppen.flatMap((g) => g.einheiten.map((e) => [e.id, e] as const)));

  const anlegen = useAnlegenInAuswahl<number, Einheit>({
    sache: 'Einheit',
    wert: ANLEGEN,
    darfAnlegen: darfZuordnen,
    vorhandene: einheiten.map((e) => e.name),
    anlegen: (name) => bildeEinheit(einsatzId, { name, abschnitt_id: abschnitt.id }),
    onAngelegt: (e) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      message.success(`„${e.name}“ in „${abschnitt.name}“ gebildet`);
    },
  });

  const zeilenMenue: WeitereAktionen<Einheit> = {
    eintraege: () => [{ key: 'loesen', label: 'Aus Abschnitt lösen' }],
    zugaenglicherName: (e) => `Aktionen zu ${e.name}`,
    onWahl: (key, e) => {
      if (key === 'loesen' && !laeuft) onLoesen(e, () => halten.add(e));
    },
  };

  return (
    <div {...halten.rootProps}>
      <Augenbraue
        als="h3"
        style={{ display: 'block', marginTop: token.marginLG, marginBottom: token.marginXS }}
      >
        Zugeordnete Einheiten
      </Augenbraue>
      <Liste
        size="small"
        emptyText="Keine Einheiten zugeordnet"
        dataSource={halten.rows}
        renderItem={({ p: e, isGeloest }) => {
          // Die übrigen Teile der gehaltenen Zeile bleiben unsichtbar an ihrem Platz (Höhe hält).
          const nurPlatz = isGeloest ? ({ visibility: 'hidden' } as const) : undefined;
          const loesbar = darfZuordnen && e.abschnitt_id === abschnitt.id;
          return (
            <ListenEintrag>
              <Stapel richtung="zeile" abstand="xs" ausrichten="mitte" umbruch wachsen>
                {darfZuordnen && (
                  <span style={{ display: 'inline-flex', ...nurPlatz }}>
                    <DragHandle
                      daten={{
                        art: 'einheit',
                        id: e.id,
                        name: e.name,
                        // Der wirksame Abschnitt, in dem die Liste sie zeigt (LLH-1744): eine
                        // Einheit mit geerbtem Abschnitt lässt sich nicht auf ihn selbst ziehen.
                        abschnittId: abschnitt.id,
                      }}
                    />
                  </span>
                )}
                {/* Die Einheit ist das andere Ende der Zuordnung (LLH-2275): ihr Name führt auf
                    ihre Ansicht. Gelöst steht er gedämpft, ohne Ziel. */}
                {isGeloest ? (
                  <Textstufe ton="gedaempft">{e.name}</Textstufe>
                ) : (
                  <KennungsLink to={einheitDetailPfad(einsatzId, e.id)}>{e.name}</KennungsLink>
                )}
                {e.typ_label && (
                  <span style={nurPlatz}>
                    <Marke>{e.typ_label}</Marke>
                  </span>
                )}
                <span style={{ display: 'inline-grid' }}>
                  <span
                    style={{
                      gridArea: '1 / 1',
                      ...schriftStil('textKlein'),
                      color: rollen.gedaempft,
                      ...nurPlatz,
                    }}
                  >
                    eigene{' '}
                    <span style={monoStil('monoKlein')}>
                      <StaerkeAnzeige wert={e.ist} />
                    </span>
                  </span>
                  {isGeloest && darfZuordnen && (
                    <span style={{ gridArea: '1 / 1' }}>
                      <Button
                        size="small"
                        aria-label={`Rückgängig: ${e.name} zurück in ${abschnitt.name}`}
                        loading={laeuft}
                        onClick={() => {
                          if (laeuft) return;
                          // Derselbe Rückweg wie im Hinweis: der schließt sich (Review LLH-1924).
                          schliesseRueckgaengig(message);
                          onRueckgaengig(e, () => halten.release(e.id));
                        }}
                      >
                        Rückgängig
                      </Button>
                    </span>
                  )}
                </span>
                {e.abschnitt_id == null && e.ueber_einheit_id != null && (
                  <span style={nurPlatz}>
                    <Textstufe ton="gedaempft">
                      über {einheitName.get(e.ueber_einheit_id) ?? 'Obereinheit'}
                    </Textstufe>
                  </span>
                )}
                {(loesbar || isGeloest) && (
                  <span style={{ display: 'inline-grid', justifyItems: 'end', marginLeft: 'auto' }}>
                    <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                      <ZeilenMenueAusloeser
                        menue={zeilenMenue}
                        zeile={e}
                        gesperrt={isGeloest || laeuft}
                      />
                    </span>
                    {isGeloest && (
                      <span style={{ gridArea: '1 / 1' }}>
                        <Button
                          size="small"
                          aria-label={`${e.name} gelöst`}
                          aria-disabled
                          style={geloestStil(rollen.gedaempft)}
                        >
                          Gelöst
                        </Button>
                      </span>
                    )}
                  </span>
                )}
              </Stapel>
            </ListenEintrag>
          );
        }}
      />
      {fehler != null && (
        <div style={{ marginTop: token.marginXS }}>
          <SpeicherFehler
            fehler={fehler.fehler}
            titel={fehler.titel}
            fallback="Zuordnen fehlgeschlagen"
          />
        </div>
      )}
      {darfZuordnen && (
        <div style={{ marginTop: token.marginXS }}>
          <Select<number>
            aria-label="Einheit hinzufügen"
            placeholder="Einheit hinzufügen …"
            value={null}
            loading={laeuft || anlegen.laeuft}
            showSearch={{ optionFilterProp: 'label', onSearch: anlegen.beiSuche }}
            notFoundContent="Keine weitere Einheit"
            onOpenChange={(offen) => {
              if (offen) anlegen.raeume();
            }}
            onChange={(wert) => {
              if (anlegen.waehle(wert)) return;
              const e = wert != null ? angebot.get(wert) : undefined;
              if (e && !laeuft) onZuordnen(e);
            }}
            options={[
              ...gruppen.map((g) => ({
                // Eigener Raum: die Abschnitts-ID träfe sonst den Wert einer Einheit gleicher Zahl.
                key: `abschnitt:${g.abschnittId ?? 'ohne'}`,
                label: g.titel,
                title: g.titel,
                options: g.einheiten.map((e) => ({ value: e.id, label: e.name })),
              })),
              ...(anlegen.eintrag ? [anlegen.eintrag] : []),
            ]}
            popupMatchSelectWidth={false}
            style={{ width: '100%' }}
          />
          <AnlegenFehler sache="Einheit" fehler={anlegen.fehler} />
        </div>
      )}
    </div>
  );
}
