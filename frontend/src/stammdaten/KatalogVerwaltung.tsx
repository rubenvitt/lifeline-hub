import { Button, Form, Popconfirm, type TableColumnsType } from 'antd';
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import AdminPage from '../components/AdminPage';
import { ErfassungsModal } from '../components/Erfassung';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle from '../components/KatalogTabelle';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import SchnellAnlegen from '../components/SchnellAnlegen';
import { SeitenFehler } from '../components/SeitenZustand';
import { useAuth } from '../auth/AuthContext';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { angehaltenOhneStand } from '../api/abrufZustand';
import type { StammdatenArt } from '../api/types';
import { HerkunftAbzeichen, useStammdatenHerkunft, VomHubGesperrt } from '../instanz/herkunft';
import Knopfreihe from '../components/instrument/Knopfreihe';

export interface KatalogEintrag {
  id: number;
}

/**
 * Konfiguration einer schlanken Katalogsektion der Stammdaten (Qualifikationen,
 * Einheitstypen, Personal- und Fahrzeug-Status): Liste, Schnellerfassung per Label,
 * Bearbeiten-Dialog und Deaktivieren. Texte und Felder bleiben je Katalog.
 */
export interface KatalogVerwaltungProps<T extends KatalogEintrag, W extends object> {
  /** Seitenkopf; muss dem Menü-Label in `admin/adminNav.tsx` gleichen. */
  titel: string;
  /**
   * Schlüssel des Listengedächtnisses (LLH-1096, `components/listenGedaechtnis.ts`): Sortierung,
   * Kopffilter und Suche stehen in der Adresse, die Spaltenwahl am Gerät. Je Sektion eindeutig.
   */
  listenSeite: string;
  /** Mehrzahl im Dativ für den `Filterhinweis` („2 von 9 Typen sichtbar“). */
  mehrzahl?: string;
  queryKey: QueryKey;
  liste: () => Promise<T[]>;
  /** Schnellerfassung: Pflicht ist allein das Label, der Rest ist Vorbelegung. */
  legeAn: (label: string) => Promise<unknown>;
  aktualisiere: (id: number, werte: W) => Promise<unknown>;
  deaktiviere: (id: number) => Promise<unknown>;
  /** Formularwerte beim Öffnen des Bearbeiten-Dialogs. Identitätsstabil (Modulebene):
   *  sie steht in den Deps des Vorbelegungs-Effekts, der sonst Eingaben überschriebe. */
  vorbelegung: (eintrag: T) => W;
  /** Datenspalten; die Aktionsspalte hängt die Verwaltung selbst an. */
  spalten: TableColumnsType<T>;
  schnell: { beschriftung: string; platzhalter: string; knopfText: string };
  ladefehlerText: string;
  leerText: string;
  bearbeitenTitel: string;
  deaktivierenFrage: string;
  /** Bestätigungsknopf der Rückfrage, mit Verb und Objekt („Typ deaktivieren“), nie „OK“. */
  deaktivierenKnopf: string;
  /** Die Felder (`Feld`) des Bearbeiten-Dialogs; als Funktion mit dem bearbeiteten Eintrag und
   *  dem geladenen Katalog (Auswahl, die vom Eintrag abhängt, LLH-1553). */
  felder: ReactNode | ((bearbeite: T | null, eintraege: readonly T[]) => ReactNode);
  /** Optionaler Hinweis über der Tabelle, abgeleitet aus dem geladenen Katalog (erst nach dem
   *  Abruf, nie aus einem leeren Ladezustand). */
  vorTabelle?: (eintraege: readonly T[]) => ReactNode;
  /** Art der verteilten Stammdaten (LLH-1493): Zeilen „vom Hub“ sind hier nur lesbar, und jede
   *  Zeile trägt ihre Herkunft, solange die Org eine Quelle hat. */
  herkunftArt?: StammdatenArt;
}

export default function KatalogVerwaltung<T extends KatalogEintrag, W extends object>({
  titel,
  listenSeite,
  mehrzahl,
  queryKey,
  liste,
  legeAn,
  aktualisiere,
  deaktiviere,
  vorbelegung,
  spalten,
  schnell,
  ladefehlerText,
  leerText,
  bearbeitenTitel,
  deaktivierenFrage,
  deaktivierenKnopf,
  felder,
  vorTabelle,
  herkunftArt,
}: KatalogVerwaltungProps<T, W>) {
  const { benutzer } = useAuth();
  const herkunft = useStammdatenHerkunft();
  const herkunftVon = (eintrag: T) =>
    herkunftArt ? herkunft.herkunft(herkunftArt, eintrag.id) : null;
  const istAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const [form] = Form.useForm<W>();
  // Der Offen-Zustand des Dialogs IST der zu bearbeitende Datensatz.
  const [bearbeite, setBearbeite] = useState<T | null>(null);
  const invalidiere = () => qc.invalidateQueries({ queryKey });

  const query = useQuery({ queryKey, queryFn: liste });

  // Das Schliessen macht `onFertig`, das Leeren die Hülle. Kein `onError`-Toast: den Grund
  // einer Ablehnung nennt die Hülle im Dialog (`speicherung`, `frontend/AGENTS.md`, „Rückwege
  // und Fehler“, LFH-1077).
  const speichern = useMutation({
    mutationFn: ({ id, werte }: { id: number; werte: W }) => aktualisiere(id, werte),
    onSuccess: invalidiere,
  });

  // KEINE Erfolgsmeldung: die neue Zeile in der Tabelle ist die Rückmeldung.
  const schnellAnlegen = useMutation({
    mutationFn: legeAn,
    onSuccess: invalidiere,
  });

  const deaktivieren = useMutation({
    mutationFn: deaktiviere,
    onSuccess: invalidiere,
  });

  /**
   * Schnellerfassung und Deaktivieren OHNE `onError` (LFH-473): ein Toast wäre nach drei Sekunden
   * weg, danach sagte nichts mehr, dass und warum die Handlung scheiterte. Der Fehler steht im
   * `SeitenHinweise`-Slot.
   *
   * EIN Slot, zwei Handlungen: wer eine auslöst, räumt den Fehler der anderen (`reset`). Sonst
   * stünde nach dem nächsten Versuch ein alter Grund über der Seite, denn react-query räumt
   * `error` nur beim eigenen `mutate()`.
   */
  const seitenFehler = deaktivieren.error
    ? {
        fehler: deaktivieren.error,
        titel: 'Nicht deaktiviert',
        fallback: 'Deaktivieren fehlgeschlagen',
      }
    : { fehler: schnellAnlegen.error, titel: 'Nicht angelegt', fallback: 'Anlegen fehlgeschlagen' };

  // VORBELEGUNG, kein Zurücksetzen: das Leeren macht `ErfassungsModal` auf allen vier
  // Auswegen selbst.
  useEffect(() => {
    if (bearbeite)
      form.setFieldsValue(vorbelegung(bearbeite) as Parameters<typeof form.setFieldsValue>[0]);
  }, [bearbeite, form, vorbelegung]);

  const aktionsSpalte: TableColumnsType<T> = istAdmin
    ? [
        {
          title: 'Aktionen',
          key: 'aktionen',
          render: (_, eintrag: T) =>
            herkunftVon(eintrag) === 'vom_hub' ? (
              <VomHubGesperrt />
            ) : (
              <Knopfreihe umbruch={false}>
                <Button onClick={() => setBearbeite(eintrag)}>Bearbeiten</Button>
                <Popconfirm
                  title={deaktivierenFrage}
                  okText={deaktivierenKnopf}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => {
                    schnellAnlegen.reset();
                    deaktivieren.mutate(eintrag.id);
                  }}
                >
                  <Button danger>Deaktivieren</Button>
                </Popconfirm>
              </Knopfreihe>
            ),
        },
      ]
    : [];

  // Die Herkunft steht nur, solange die Org eine Quelle hat (sonst gibt es weder „vom Hub“ noch
  // „nur hier“).
  const herkunftSpalte: TableColumnsType<T> =
    herkunftArt && herkunft.quelle
      ? [
          {
            title: 'Herkunft',
            key: 'herkunft',
            render: (_, eintrag: T) => (
              <HerkunftAbzeichen herkunft={herkunftVon(eintrag)} quelle={herkunft.quelle} />
            ),
          },
        ]
      : [];

  const spaltenGesamt = [...spalten, ...herkunftSpalte, ...aktionsSpalte];
  // Einstieg bleibt die fachliche Reihenfolge des Servers (`sortier`), keine Vorgabesortierung.
  const gedaechtnis = useListenGedaechtnis(listenSeite, spaltenGesamt);

  return (
    <AdminPage
      titel={titel}
      hinweis={
        <SeitenHinweise
          fehler={seitenFehler.fehler}
          fehlerTitel={seitenFehler.titel}
          fehlerFallback={seitenFehler.fallback}
          rechteFehlt={!istAdmin}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {/* Kein `aktionen`-Slot: der Anlegen-Weg ist die Schnellerfassung. Sie steht
          ausserhalb der Fehlerweiche (ein gescheiterter Abruf nimmt nicht die einzige
          Schreibmöglichkeit) und auch ohne Recht, dann gesperrt — den Grund nennt der
          `RechteHinweis`. */}
      <SchnellAnlegen
        beschriftung={schnell.beschriftung}
        platzhalter={schnell.platzhalter}
        knopfText={schnell.knopfText}
        onAnlegen={(label) => {
          deaktivieren.reset();
          return schnellAnlegen.mutateAsync(label);
        }}
        laeuft={schnellAnlegen.isPending}
        gesperrt={!istAdmin}
      />
      {/* Der Fehler tauscht die Tabelle aus: sonst behauptete der Leertext einen leeren
          Katalog, wenn bloß die Verbindung abgerissen ist. */}
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {query.isError || angehaltenOhneStand(query) ? (
        <SeitenFehler
          text={ladefehlerText}
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
        />
      ) : (
        <>
          {vorTabelle && query.data ? vorTabelle(query.data) : null}
          <KatalogTabelle
            rowKey="id"
            loading={query.isLoading}
            dataSource={query.data ?? []}
            columns={spaltenGesamt}
            gedaechtnis={gedaechtnis}
            mehrzahl={mehrzahl}
            // Genannt wird nur das Label: die Suche liest Rohwerte, und nach den übrigen
            // Spalten tippt niemand (Kategorien bedient ihr Spaltenfilter).
            suche={{ platzhalter: 'Label' }}
            locale={{ emptyText: leerText }}
          />
        </>
      )}
      {/* Nur Bearbeiten, kein `serie`. */}
      <ErfassungsModal<W>
        offen={bearbeite !== null}
        titel={bearbeitenTitel}
        form={form}
        erfassenText="Speichern"
        laeuft={speichern.isPending}
        speicherung={speichern}
        // `mutateAsync`: bei Ablehnung MUSS die Zusage brechen, sonst leert die Hülle die
        // Felder. Gelesen wird der ganze Formularspeicher, nicht die Werte aus `onFinish`:
        // eingeklappte, nie montierte Felder fehlten dort, und die Eingabe ist Vollersatz —
        // ein nie aufgeklapptes Feld würde still gelöscht.
        onErfassen={async () => {
          if (!bearbeite) throw new Error('Kein Datensatz zum Bearbeiten');
          await speichern.mutateAsync({ id: bearbeite.id, werte: form.getFieldsValue(true) });
        }}
        onFertig={() => setBearbeite(null)}
        onAbbrechen={() => setBearbeite(null)}
      >
        {typeof felder === 'function' ? felder(bearbeite, query.data ?? []) : felder}
      </ErfassungsModal>
    </AdminPage>
  );
}
