import { Button, Modal, Popover, Space, Tooltip, Typography, theme } from 'antd';
import { KontextMenue, type KontextMenueOffen } from '../components/KontextMenue';
import { useKontextMenue } from '../components/useKontextMenue';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BezugTyp, ChatNachricht } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import DownloadAnker from '../components/DownloadAnker';
import { AnhangVorschauGruppe } from '../components/AnhangVorschau';
import { isBildMime, originalPfad } from '../api/anhangFassung';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import { aktionsNamen } from './aktionsNamen';
import { Status, monoStil } from '../components/instrument';
import type { BezugKurzinfo } from './bezug';
import { formatGroesse } from '../karten/formatGroesse';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import type { Speicherung } from '../components/Erfassung';
import { SpeicherFehler, ZeilenFehler } from '../components/SpeicherHinweis';
import type { ZeilenGrund } from '../components/useZeilenFehler';
import { Marke } from '../components/instrument/Marke';

/**
 * Restweg zum unteren Rand, der noch als „der Lesende steht unten" gilt.
 * Deutlich KLEINER als eine Nachrichtenzeile (kompakt ~50 px), sonst bekäme, wer eine
 * Nachricht zurückgeblättert hat, wieder den Sprung; etwas Luft braucht es gegen
 * Subpixel-Rundung.
 */
const TOLERANZ_UNTEN = 24;

/** Steht die Sicht (innerhalb der Toleranz) am unteren Rand des Stroms? */
function istAmBoden(el: HTMLElement): boolean {
  return el.scrollTop + el.clientHeight >= el.scrollHeight - TOLERANZ_UNTEN;
}

interface Props {
  nachrichten: ChatNachricht[];
  eigeneBenutzerId: number | null;
  darfSchreiben: boolean;
  /**
   * Eigene Nachricht bearbeiten und löschen (LLH-1817): darf auch Mitarbeit. Ohne Angabe gilt
   * `darfSchreiben`; Heraufstufen, Bezug und Entfernen des Bezugs bleiben bei `darfSchreiben`.
   */
  darfErfassen?: boolean;
  onBearbeiten: (n: ChatNachricht) => void;
  /**
   * Löschen nach der Rückfrage. Gibt der Aufrufer ein Promise zurück (`mutateAsync`), wartet die
   * Rückfrage darauf und schließt erst beim Erfolg (LFH-1077, design.md D3).
   */
  onLoeschen: (n: ChatNachricht) => Promise<unknown> | void;
  /** Die Lösch-Mutation: ihr Grund steht in der Rückfrage, solange sie läuft, ist sie gesperrt. */
  loeschung?: Speicherung;
  /** Grund der zuletzt abgelehnten Aktion an einer Nachricht (Bezug lösen), je id. */
  zeilenFehler?: (id: number) => ZeilenGrund | null;
  onHeraufstufen: (n: ChatNachricht) => void;
  onHeraufstufenAuftrag: (n: ChatNachricht) => void;
  /**
   * Das Zielmodul des Heraufstufens ist laut Server nicht freigegeben (Spec `modul-freigabe`,
   * LFH-904): der Eintrag steht gesperrt mit Grund da (M16). Unbekannte Freigaben: `false`.
   */
  etbGesperrt?: boolean;
  auftragGesperrt?: boolean;
  /** Sachbezug setzen/ändern (LFH-103). Ohne diesen Callback wird kein Bezug-Button gezeigt. */
  onBezugSetzen?: (n: ChatNachricht) => void;
  /** Sachbezug lösen (LFH-103). */
  onBezugLoeschen?: (n: ChatNachricht) => void;
  /** Löst einen gesetzten Bezug zu einem Anzeige-Label auf. */
  bezugLabel?: (typ: BezugTyp, id: number) => string;
  /** Liefert die Kurzinfo für das Bezug-Popover; `null`, wenn das Objekt nicht
   *  (mehr) geladen/verfügbar ist. Ohne diesen Callback bleibt der Tag statisch. */
  bezugInfo?: (typ: BezugTyp, id: number) => BezugKurzinfo | null;
  /** Zähler der EIGENEN Absendungen. Jede Erhöhung holt die Sicht ans Ende zurück. */
  eigeneSendungen?: number;
  /**
   * Hält das Seitenfenster die neueste Seite (LLH-1886, `components/fensterBeideRichtungen.ts`)?
   * Ohne sie fügt „Neuere laden“ unten an: das ist Lesen, kein Zufluss — kein Sprung, keine Pille.
   * Vorgabe `true`.
   */
  kopfImFenster?: boolean;
  /** Ob an Bild-Anhängen der Original-Verweis steht (`darfOriginalLaden`, LFH-747). */
  darfOriginal?: boolean;
  /**
   * Ohne Stand gescheitert oder ohne Netz angehalten (LLH-2376). Die Meldung gehört der Seite;
   * hier nur die Unterdrückung von „Noch keine Nachrichten“.
   */
  fehler?: boolean;
}

/** Heraufstufen in ein Modul: ohne dessen Freigabe gesperrt, der Grund steht im Etikett. */
function zielEintrag<K extends string>(key: K, label: string, gesperrt: boolean): MenueEintrag<K> {
  return gesperrt
    ? { key, label: `${label} (${KEINE_BERECHTIGUNG})`, gesperrt: true }
    : { key, label };
}

/**
 * Lesebreite einer Nachricht: begrenzt wird der TEXT (übliche Obergrenze 60–80 Zeichen), nicht
 * die Seite; Kanalspalte und Scroll-Container bleiben unberührt.
 */
const NACHRICHT_LESEBREITE = '72ch';

export default function NachrichtenStrom({
  nachrichten,
  eigeneBenutzerId,
  darfSchreiben,
  darfErfassen = darfSchreiben,
  onBearbeiten,
  onLoeschen,
  loeschung,
  zeilenFehler,
  onHeraufstufen,
  onHeraufstufenAuftrag,
  etbGesperrt = false,
  auftragGesperrt = false,
  onBezugSetzen,
  onBezugLoeschen,
  bezugLabel,
  bezugInfo,
  eigeneSendungen = 0,
  darfOriginal = false,
  kopfImFenster = true,
  fehler = false,
}: Props) {
  const behaelter = useRef<HTMLDivElement>(null);
  const { token } = theme.useToken();
  const { zeitpunkt, zeitKurz } = useAnzeigeKonventionen();
  // Die id der JÜNGSTEN Nachricht unterscheidet die beiden Wachstumsrichtungen (siehe Effekt
  // unten). `nachrichten` ist aufsteigend sortiert.
  const juengsteId = nachrichten.length > 0 ? nachrichten[nachrichten.length - 1].id : null;

  /**
   * „Steht der Lesende unten?" — als REF, gepflegt vom Scroll-Handler.
   * Nicht im Effekt an der jüngsten id messen: der läuft nach dem Commit, `scrollHeight` ist dann
   * schon gewachsen, und wer exakt unten stand, bekäme die Pille statt des Sprungs.
   * Scroll-Ereignisse tragen den Zustand VOR dem Zuwachs. Ein Ref, weil synchron im Effekt
   * gelesen und ohne Rendern je Scroll. Startwert `true`: erster Aufbau und Kanalwechsel
   * springen ans Ende.
   */
  const amBodenRef = useRef(true);

  /**
   * Die id, ab der gezählt wird — gesetzt an der Flanke „unten → nicht unten".
   * Über die ID statt eines Zählers: „Ältere laden" hängt vorne an und jeder Refetch ersetzt das
   * Array; `n.id > markeId` ist gegen beides immun.
   */
  const [markeId, setMarkeId] = useState<number | null>(null);
  /**
   * Seitenfenster (LLH-1886): Stand des Kopfes beim letzten Wachsen, und ob eine eigene Absendung
   * ihren Sprung noch nicht bekommen hat. Aus tiefem Fenster ersetzt die Seite erst das Fenster
   * durch den Kopf; der Sprung gehört zu dem Wachsen, das den Kopf bringt.
   */
  const kopfVorher = useRef(kopfImFenster);
  const sendungOffen = useRef(false);
  /**
   * Die Nachricht, deren Löschen gerade nachgefragt wird (über ihre ID). Die Rückfrage ist EIN `<Modal>` außerhalb
   * der Zeilenschleife (LFH-365): eine Blase am Menüeintrag hielt das Menü per gestopptem Klick
   * offen und war der Grund für Knoten-Etiketten im Menü (LFH-683).
   */
  const [loeschFrageId, setLoeschFrageId] = useState<number | null>(null);
  /**
   * Aus der LIVE-Liste gelesen, nicht als Schnappschuss: wird die Nachricht gelöscht (anderer Tab,
   * Live-Ereignis), während der Dialog offen ist, schließt er, statt ein zweites DELETE zu senden.
   */
  const loeschZiel =
    loeschFrageId == null
      ? undefined
      : nachrichten.find((n) => n.id === loeschFrageId && n.geloescht_at === null);
  const loeschLaeuft = loeschung?.isPending === true;
  // Öffnen und Abbrechen räumen den Grund der letzten Ablehnung; eine laufende Anfrage bleibt.
  const fragLoeschen = (id: number | null) => {
    if (loeschung && !loeschung.isPending && loeschung.error != null) loeschung.reset();
    setLoeschFrageId(id);
  };
  const namen = useMemo(() => aktionsNamen(nachrichten, zeitKurz), [nachrichten, zeitKurz]);
  const neueAnzahl =
    markeId === null || !kopfImFenster ? 0 : nachrichten.filter((n) => n.id > markeId).length;

  /**
   * Aktionen einer Nachricht: EINE Quelle für ihr ⋮ und ihr Kontextmenü (LLH-1598, D4). Gelöschte
   * Nachrichten haben keine; ohne Eintrag gibt es weder Auslöser noch Kontextmenü.
   */
  type Aktion = 'hoch' | 'auftrag' | 'bezug' | 'edit' | 'del';
  const aktionenZu = (n: ChatNachricht) => {
    const eigene = eigeneBenutzerId !== null && n.autor_id === eigeneBenutzerId;
    const hatBezug = n.bezug_typ !== null && n.bezug_id !== null;
    const eintraege: MenueEintrag<Aktion>[] =
      n.geloescht_at !== null
        ? []
        : [
            ...(darfSchreiben && n.etb_eintrag_id === null
              ? [zielEintrag('hoch' as const, 'Zu ETB', etbGesperrt)]
              : []),
            ...(darfSchreiben && n.auftrag_id === null
              ? [zielEintrag('auftrag' as const, 'Zu Auftrag', auftragGesperrt)]
              : []),
            ...(darfSchreiben && onBezugSetzen
              ? [{ key: 'bezug' as const, label: hatBezug ? 'Bezug ändern' : 'Bezug' }]
              : []),
            ...(eigene && darfErfassen
              ? [
                  { key: 'edit' as const, label: 'Bearbeiten' },
                  { key: 'del' as const, label: 'Löschen', gefahr: true as const },
                ]
              : []),
          ];
    const waehle = (key: Aktion) => {
      if (key === 'hoch') onHeraufstufen(n);
      else if (key === 'auftrag') onHeraufstufenAuftrag(n);
      else if (key === 'bezug') onBezugSetzen?.(n);
      else if (key === 'edit') onBearbeiten(n);
      else if (key === 'del') fragLoeschen(n.id);
    };
    return { eintraege, waehle };
  };

  /**
   * Kontextmenü (Spec `datensatz-aktionsmenue`, „Eine Chat-Nachricht öffnet ihr Kontextmenü“): EIN
   * Hook je Strom, gemerkt nur die id; Nachricht und Einträge kommen je Render frisch aus der
   * Live-Liste. Verschwindet die Nachricht oder verliert sie alle Einträge, schließt das Menü.
   */
  const [kontext, setKontext] = useState<{ id: number; offen: KontextMenueOffen } | null>(null);
  const kontextNachricht =
    kontext == null ? undefined : nachrichten.find((n) => n.id === kontext.id);
  const kontextAktionen = kontextNachricht ? aktionenZu(kontextNachricht) : null;
  // Zustand aus den Daten abgeleitet (wie `Datensicht`): im selben Render zurückgesetzt, danach ist
  // die Bedingung falsch, es folgt kein weiterer Durchlauf.
  if (kontext != null && (kontextAktionen == null || kontextAktionen.eintraege.length === 0)) {
    setKontext(null);
  }
  const kontextAusloeser = useKontextMenue<number>({
    kannOeffnen: (id) => {
      const n = nachrichten.find((m) => m.id === id);
      return n != null && aktionenZu(n).eintraege.length > 0;
    },
    onOeffnen: (id, { anker, vorherFokus }) => {
      const n = nachrichten.find((m) => m.id === id);
      if (n == null || aktionenZu(n).eintraege.length === 0) return false;
      setKontext({ id, offen: { anker, vorherFokus } });
      return true;
    },
  });

  /** Flankenwechsel am unteren Rand: Marke setzen bzw. räumen. */
  function beiScroll() {
    const el = behaelter.current;
    if (!el) return;
    const unten = istAmBoden(el);
    if (unten === amBodenRef.current) return;
    amBodenRef.current = unten;
    setMarkeId(unten ? null : juengsteId);
  }

  /** Klick auf die Pille: ans Ende springen und den Zähler räumen. */
  function zumEnde() {
    const el = behaelter.current;
    el?.scrollTo?.({ top: el.scrollHeight });
    amBodenRef.current = true;
    setMarkeId(null);
  }

  /**
   * Die eigene Absendung holt die Sicht zurück (die Eingabe liegt außerhalb des
   * Scroll-Containers). Unterschieden wird die ABSENDUNG, nicht der Autor: ein Riegel am Autor
   * spränge bei jeder fremden Nachricht desselben Kontos.
   * Der Effekt steht VOR dem Sprung-Effekt: laufen beide in derselben Commit-Runde, muss der
   * Merker stehen, bevor der Sprung ihn liest.
   */
  useEffect(() => {
    if (eigeneSendungen === 0) return;
    amBodenRef.current = true;
    sendungOffen.current = true;
    setMarkeId(null);
  }, [eigeneSendungen]);

  /**
   * „Stick to bottom" — aber nur nach unten.
   * Der Strom wächst an zwei Enden: hinten durch neue Nachrichten, vorne durch „Ältere laden".
   * Ein Effekt auf `nachrichten.length` risse den Lesenden beim Nachladen aus seiner Stelle; die
   * jüngste id wächst nur im ersten Fall. Gesprungen wird nur, wenn der Lesende unten steht,
   * sonst erscheint die Pille. `scrollTo` optional, weil jsdom es auf Elementen nicht kennt.
   */
  useEffect(() => {
    if (juengsteId === null) return;
    const kopfWar = kopfVorher.current;
    kopfVorher.current = kopfImFenster;
    // Ohne Kopf, oder als der Kopf gerade erst durch „Neuere laden“ kam: gelesen, nicht zugeflossen.
    // Die Pille zählt ab hier, sonst nennte sie alle eben nachgeladenen Nachrichten „neu“.
    if (!kopfImFenster) return;
    if (!kopfWar && !sendungOffen.current) {
      setMarkeId(amBodenRef.current ? null : juengsteId);
      return;
    }
    sendungOffen.current = false;
    const el = behaelter.current;
    // Ohne Überlauf gibt es keine Lesestelle und kein Scroll-Ereignis mehr, das den Merker
    // zurückstellt — ohne Rückstellung bliebe die Pille stehen. Hier ist Messen im Effekt richtig:
    // gefragt ist nur, ob es Überlauf gibt.
    if (el && el.scrollHeight <= el.clientHeight) {
      amBodenRef.current = true;
      setMarkeId(null);
    }
    if (!amBodenRef.current) return;
    el?.scrollTo?.({ top: el.scrollHeight });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- wächst die jüngste id, nicht der Kopf
  }, [juengsteId]);

  /*
   * Kommt der Kopf ohne neue jüngste Nachricht (eine leere „Neuere laden“-Seite), läuft der Effekt
   * oben nicht: der Merker folgt hier, sonst bekäme die nächste Nachricht weder Sprung noch Pille.
   * Steht NACH dem Sprung-Effekt: wächst beides in einer Runde, liest der Sprung den alten Stand.
   */
  useEffect(() => {
    kopfVorher.current = kopfImFenster;
  }, [kopfImFenster]);

  return (
    <div
      ref={behaelter}
      onScroll={beiScroll}
      data-testid="nachrichten-strom"
      // Eigener Scroll-Container, sonst wächst der Strom die Seite lang und die Eingabe wandert aus
      // dem Bild. `minHeight: 0` ist tragend: ein Flex-Kind schrumpft sonst nicht unter seinen Inhalt.
      style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}
    >
      <Liste<ChatNachricht>
        // Ohne `unterEbene`, die Eintragstitel sind keine Überschriften (LFH-826): ein Strom ist
        // keine Gliederung, 200 Nachrichten wären 200 Sprungmarken. Autor und Zeit sind Meta, die
        // Navigation je Nachricht trägt der Listenpunkt.
        dataSource={nachrichten}
        // Nicht geladen ist nicht leer (LLH-2376): ohne Stand kein Leertext. Leer statt
        // weggelassen, sonst trüge `Liste` ihr „Keine Daten“ ein.
        emptyText={fehler ? '' : 'Noch keine Nachrichten'}
        renderItem={(n) => {
          const geloescht = n.geloescht_at !== null;
          const heraufgestuft = n.etb_eintrag_id !== null;
          const heraufgestuftZuAuftrag = n.auftrag_id !== null;
          const hatBezug = n.bezug_typ !== null && n.bezug_id !== null;
          const grund = zeilenFehler?.(n.id) ?? null;
          const { eintraege, waehle } = aktionenZu(n);
          return (
            <ListenEintrag
              kontext={kontextAusloeser(n.id)}
              actions={
                eintraege.length > 0
                  ? [
                      // n Nachrichten, n unterscheidbare Auslöser ({@link aktionsNamen}).
                      <MenueAusloeser
                        key="aktionen"
                        eintraege={eintraege}
                        zugaenglicherName={namen.get(n.id)!}
                        onWahl={waehle}
                      />,
                    ]
                  : []
              }
            >
              <ListenEintragMeta
                title={
                  <Space size="small">
                    <Typography.Text strong>{n.autor_name}</Typography.Text>
                    <Tooltip title={zeitpunkt(n.erstellt_at)}>
                      <Typography.Text type="secondary" style={monoStil('monoKlein')}>
                        {zeitKurz(n.erstellt_at)}
                      </Typography.Text>
                    </Tooltip>
                    {n.bearbeitet_at && (
                      <Tooltip title={`bearbeitet am ${zeitpunkt(n.bearbeitet_at)}`}>
                        <span style={{ display: 'inline-flex' }}>
                          <Status groesse="klein" ton="neutral" wort="bearbeitet" />
                        </span>
                      </Tooltip>
                    )}
                    {/* Heraufstufung ist eine aktive Beziehung → Ton `bedien`. */}
                    {heraufgestuft && (
                      <Status groesse="klein" ton="bedien" wort="heraufgestuft zu ETB" />
                    )}
                    {heraufgestuftZuAuftrag && (
                      <Status groesse="klein" ton="bedien" wort="heraufgestuft zu Auftrag" />
                    )}
                    {!geloescht &&
                      hatBezug &&
                      bezugLabel &&
                      (() => {
                        const typ = n.bezug_typ as BezugTyp;
                        const zielId = n.bezug_id as number;
                        const label = bezugLabel(typ, zielId);
                        const info = bezugInfo?.(typ, zielId) ?? null;
                        return (
                          <Marke
                            onEntfernen={
                              darfSchreiben && onBezugLoeschen !== undefined
                                ? () => onBezugLoeschen(n)
                                : undefined
                            }
                            entfernenLabel={`Bezug ${label} entfernen`}
                          >
                            {info ? (
                              <Popover
                                trigger="click"
                                title={info.titel}
                                content={
                                  info.zeilen.length ? (
                                    <Space orientation="vertical" size={0}>
                                      {info.zeilen.map((z, i) => (
                                        <span key={i}>{z}</span>
                                      ))}
                                    </Space>
                                  ) : (
                                    'Keine weiteren Angaben'
                                  )
                                }
                              >
                                <span style={{ cursor: 'pointer' }}>{label}</span>
                              </Popover>
                            ) : (
                              label
                            )}
                          </Marke>
                        );
                      })()}
                  </Space>
                }
                description={
                  geloescht ? (
                    <Typography.Text type="secondary" italic>
                      Nachricht gelöscht
                    </Typography.Text>
                  ) : (
                    // Eine Gruppe je Nachricht: die Großansicht blättert durch ihre Bilder
                    // (LFH-759).
                    <AnhangVorschauGruppe>
                      <Space
                        orientation="vertical"
                        size={token.marginXS}
                        data-lfh="chat-nachricht-text"
                        style={{ width: '100%', maxWidth: NACHRICHT_LESEBREITE }}
                      >
                        {/* `pre-wrap`: Umschalt+Enter setzt in der Eingabe Umbrüche (LFH-1145). */}
                        {n.inhalt && (
                          <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                            {n.inhalt}
                          </Typography.Text>
                        )}
                        {/* Nativer Download wie ETB und Schaden, kein neuer Tab: `target="_blank"`
                         läuft in der Desktop-Hülle ins Leere (LFH-782). */}
                        {n.anhaenge.map((a) => {
                          const href = `/api/incidents/${n.einsatz_id}/attachments/${a.id}`;
                          return (
                            <DownloadAnker
                              key={a.id}
                              href={href}
                              dateiname={a.dateiname}
                              groesse={a.groesse}
                              zugaenglicherName={`${a.dateiname}, ${formatGroesse(a.groesse)}, Anhang der Nachricht von ${n.autor_name} herunterladen`}
                              originalHref={
                                darfOriginal && isBildMime(a.mime) ? originalPfad(href) : undefined
                              }
                              originalKennung={`${a.dateiname}, Anhang der Nachricht von ${n.autor_name}`}
                              mime={a.mime}
                              vorschauKennung={`Anhang der Nachricht von ${n.autor_name}`}
                            />
                          );
                        })}
                      </Space>
                      {/* Grund einer abgelehnten Aktion an dieser Nachricht (LFH-1077). */}
                      {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
                    </AnhangVorschauGruppe>
                  )
                }
              />
            </ListenEintrag>
          );
        }}
      />
      {kontextNachricht != null && kontextAktionen != null && (
        <KontextMenue<Aktion>
          offen={kontext?.offen ?? null}
          eintraege={kontextAktionen.eintraege}
          zugaenglicherName={namen.get(kontextNachricht.id)!}
          onWahl={kontextAktionen.waehle}
          onSchliessen={() => setKontext(null)}
        />
      )}
      <Modal
        open={loeschZiel != null}
        title="Nachricht wirklich löschen?"
        okText="Ja, löschen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true }}
        // Die Rückfrage wartet auf die Antwort und schließt erst beim Erfolg (design.md D3);
        // bis dahin sind ihre Auswege gesperrt, eine Ablehnung steht in ihr.
        confirmLoading={loeschLaeuft}
        cancelButtonProps={{ disabled: loeschLaeuft }}
        closable={loeschLaeuft ? { disabled: true } : true}
        mask={{ closable: !loeschLaeuft }}
        keyboard={!loeschLaeuft}
        onOk={async () => {
          if (!loeschZiel || loeschLaeuft) return;
          try {
            await onLoeschen(loeschZiel);
            setLoeschFrageId(null);
          } catch {
            // Abgelehnt: die Rückfrage bleibt offen, den Grund zeigt `loeschung`.
          }
        }}
        onCancel={() => {
          if (!loeschLaeuft) fragLoeschen(null);
        }}
      >
        Die Nachricht bleibt als „Nachricht gelöscht“ im Verlauf stehen.
        {loeschung?.error != null && (
          <div style={{ marginTop: token.marginSM }}>
            <SpeicherFehler
              fehler={loeschung.error}
              titel="Nicht gelöscht"
              fallback="Löschen fehlgeschlagen"
            />
          </div>
        )}
      </Modal>
      {/* Die Pille klebt am unteren Rand des Scroll-Containers (`sticky`, sie gehört in den Strom).
         Der Wrapper ist reine Positionierschale und lässt Zeiger durch. Die Pille ist ein echter
         antd-`Button`, damit Trefffläche, Fokusring und Tastaturweg vom `ConfigProvider` kommen. */}
      {neueAnzahl > 0 && (
        <div
          style={{
            position: 'sticky',
            bottom: token.paddingSM,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <Button type="primary" shape="round" style={{ pointerEvents: 'auto' }} onClick={zumEnde}>
            {neueAnzahl === 1 ? '1 neue Nachricht' : `${neueAnzahl} neue Nachrichten`}
          </Button>
        </div>
      )}
    </div>
  );
}
