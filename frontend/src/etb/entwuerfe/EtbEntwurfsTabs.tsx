import { Alert, Modal, Spin, Tabs, Typography, theme } from 'antd';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import type { NeuerEintrag } from '../../api/etb';
import type { EinsatzAnzeige, EtbBaustein } from '../../api/types';
import Schnellerfassung, { nurUebernahme, VERSAND_RUHE, type Versand } from '../Schnellerfassung';
import type { MetadatenWerte } from '../schnellerfassungModell';
import { entwurfLabel, istLeer, zuWerte, type EntwurfWerte } from './entwurfModell';
import type { StandardRufnameZugriff } from '../useStandardRufname';
import { useEtbEntwuerfe } from './useEtbEntwuerfe';
import { useEntwurfsDateien, type EntwurfsDateien } from './useEntwurfsDateien';
import { useEntwurfsVersand, type EntwurfsVersand } from './useEntwurfsVersand';
import { IconKreuz, IconWarndreieck } from '../../icons';
import { useAuth } from '../../auth/AuthContext';

interface EtbEntwurfsTabsProps {
  einsatzId: number;
  erfassen: (e: NeuerEintrag) => Promise<void>;
  bausteine: EtbBaustein[];
  einsatz: EinsatzAnzeige;
  /** Standard-Rufname der Person (LFH-894), an jede Schnellerfassung durchgereicht. */
  rufname: StandardRufnameZugriff;
  /** Zustand des Schalters „Werte behalten". Liegt beim Aufrufer — s. Kommentar unten. */
  werteBehalten: boolean;
  onWerteBehaltenChange: (b: boolean) => void;
  /**
   * Meldet, ob gerade ein Entwurf sendet. `EtbPage` sperrt damit „Berichtigen": die
   * Berichtigung ersetzt diesen Container, und ein laufender Versand verlöre dabei seinen
   * sichtbaren Zustand.
   */
  onSendetChange?: (sendet: boolean) => void;
  /** Gewählte Anhänge je Entwurf; fehlt es, führt der Container sie selbst. */
  dateien?: EntwurfsDateien;
  /** Sendezustand je Entwurf; fehlt es, führt der Container ihn selbst (LFH-748). */
  versand?: EntwurfsVersand;
  /**
   * Darf die Leiste einklappen (Handschirm ohne Fokus in der Leiste, LFH-955 D4)? Eingeklappt
   * wird erst hier: nur bei genau einem leeren Entwurf, ohne Dateien und ohne Versandstand.
   * Zugleich entfällt der Fokus beim Mount, der die Leiste sonst sofort aufklappte.
   */
  einklappbar?: boolean;
}

/** Kein Versand, kein Fortschritt, kein stehender Grund. */
function istRuhe(v: Versand) {
  return !v.sendet && v.fortschritt == null && v.hinweis == null && v.ablehnung == null;
}

/** Stabile leere Liste: ein frisches `[]` je Render wäre für die Schnellerfassung jedes Mal neu. */
const KEINE_DATEIEN: File[] = [];

/**
 * Deutsche Namen für „+“, × und das Überlaufmenü. antd reicht kein Locale an die Reiter, und
 * `de_DE` kennt keine Tabs-Texte; ohne diese Zeile hießen die Knöpfe „Add tab“, „remove“ und
 * „expanded dropdown“ (LFH-957).
 */
const REITER_TEXTE = {
  addAriaLabel: 'Weiteren Entwurf anlegen',
  removeAriaLabel: 'Entwurf verwerfen',
  dropdownAriaLabel: 'Weitere Entwürfe',
};

/**
 * Stil des Schließen-Kreuzes je Entwurfstab — rein und exportiert (Muster `bedienzielStil`).
 * Ein unbeschriftetes Ziel hält den Boden auf BEIDEN Achsen (A1 Gate 3); antds Vorgabe maß
 * 15 × 24 px in jeder Stufe (LFH-724).
 *
 * Er liegt am KNOPF selbst (`styles.remove`, LLH-1771), nicht an einem Kind darin: sonst maß der
 * Knopf für Prüfung und Hilfstechnik 84 × 14 px im Handschuh-Betrieb.
 *
 * HÖHENNEUTRAL: der Kartentab rechnet sein senkrechtes Polster fest aus `cardHeight`, jeder
 * höhere Inhalt streckte ihn (handschuh 90 → rund 141 px) und risse den Deckel der
 * angepinnten Erfassungsleiste. Der negative Rand nimmt die Fläche aus dem Layout; sie ragt
 * zentriert über die Zeile des Reiters hinaus.
 */
export function entfernenStil(token: { controlHeightSM: number }) {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: token.controlHeightSM,
    minHeight: token.controlHeightSM,
    marginBlock: -token.controlHeightSM / 2,
  } as const;
}

/**
 * Ein Folgeentwurf ohne Eigenes: kein Text, und was an Angaben steht, kam aus dem gesendeten
 * (Werte behalten). Ihn zu schließen verliert nichts (LLH-2685).
 */
function nichtsEigenes(w: EntwurfWerte, gesendet: EntwurfWerte): boolean {
  const m = w.metadaten;
  const g = gesendet.metadaten;
  return (
    w.inhalt.trim() === '' &&
    !m.veranlassung &&
    !m.ereigniszeit &&
    (!m.von || m.von === g.von) &&
    (!m.an || m.an === g.an) &&
    (!m.meldeweg || m.meldeweg === g.meldeweg) &&
    (w.typ === 'meldung' || w.typ === gesendet.typ)
  );
}

export default function EtbEntwurfsTabs({
  einsatzId,
  erfassen,
  bausteine,
  einsatz,
  rufname,
  werteBehalten,
  onWerteBehaltenChange,
  onSendetChange,
  dateien: dateienVonAussen,
  versand: versandVonAussen,
  einklappbar = false,
}: EtbEntwurfsTabsProps) {
  const { token } = theme.useToken();
  const benutzerId = useAuth().benutzer?.id ?? null;
  const {
    entwuerfe,
    aktiverId,
    neuerEntwurf,
    entwurfSchliessen,
    schliessFehler,
    schliessFehlerVerwerfen,
    entwurfAktualisieren,
    entwurfFesthalten,
    entwurfNeuAusweisen,
    aktivenSetzen,
  } = useEtbEntwuerfe(benutzerId, einsatzId);

  /**
   * Wertübernahme über die Remount-Grenze (LFH-332).
   *
   * Nach erfolgreichem Erfassen schließt dieser Container den Entwurfs-Tab; das `key`-Prop an
   * `Schnellerfassung` erzwingt dabei einen Remount. Deshalb liegen die übernommenen Werte HIER
   * — ein `useState` unterhalb der Remount-Grenze überlebt das nicht. Kein Modul-Global (macht
   * Tests reihenfolgeabhängig) und kein `localStorage` (die Übernahme gilt für die laufende
   * Erfassung, nicht für die nächste Sitzung).
   *
   * **Der SCHALTER liegt noch eine Ebene höher, in `EtbPage`**: bei einer Berichtigung rendert
   * `EtbPage` eine eigene `Schnellerfassung` STATT dieser Tabs. Läge der Schalter hier, stünde
   * eine bewusst abgewählte Wertübernahme nach jeder Berichtigung wieder auf AN. Die
   * übernommenen WERTE dürfen dabei fallen; die Entscheidung darf es nicht.
   */
  const [uebernahme, setUebernahme] = useState<MetadatenWerte>({});

  // Gewählte Anhänge je Entwurf: nur der aktive Tab ist montiert, also liegen sie nicht in der
  // Schnellerfassung. Vorzugsweise vom Aufrufer geführt (`EtbPage`), damit sie auch eine
  // Berichtigung überleben — s. `useEntwurfsDateien`.
  const eigeneDateien = useEntwurfsDateien();
  const dateien = dateienVonAussen ?? eigeneDateien;
  const dateienVerwerfen = dateien.verwerfen;

  /**
   * Sendezustand je Entwurf — aus demselben Grund über den Reitern wie die Dateien: ein
   * Tabwechsel während des Uploads montierte sonst eine entsperrte Schnellerfassung, deren
   * Eingaben der laufende Versand still verwarf. Vorzugsweise vom Aufrufer geführt (`EtbPage`),
   * damit der Grund eines gescheiterten Uploads auch eine Berichtigung überlebt (LFH-748).
   */
  const eigenerVersand = useEntwurfsVersand();
  const versand = versandVonAussen ?? eigenerVersand;
  const versandJe = versand.je;
  const { aendern: versandSetzen, umhaengen: versandUmhaengen } = versand;
  /**
   * Umgezogene Entwurfs-ids (alt → neu): der laufende Versand schreibt seinen Zustand aus einer
   * alten Closure unter der ALTEN id weiter — nach einem 409 gehört er dem Entwurf unter der neuen.
   */
  const umgezogen = useRef(new Map<string, string>());
  const versandAendern = useCallback(
    (idAlt: string, aenderung: Partial<Versand>) =>
      versandSetzen(umgezogen.current.get(idAlt) ?? idAlt, aenderung),
    [versandSetzen],
  );
  /**
   * Nach dem Absenden schreibt man gleich im nächsten Entwurf weiter (LLH-2685). Der gesendete
   * bleibt bis zur Antwort im Gerätespeicher, aber ohne Reiter: Sonst erschiene bei jedem Eintrag
   * kurz die Reiterleiste. Lehnt der Server ab, steht er wieder als Reiter da.
   */
  const [abgegeben, setAbgegeben] = useState<ReadonlySet<string>>(() => new Set());
  const sichtbar = entwuerfe.filter((e) => e.id === aktiverId || !abgegeben.has(e.id));
  /** Einer nach dem anderen: Die Nummern folgen den Drücken. */
  const kette = useRef<Promise<unknown>>(Promise.resolve());
  /** Was gerade offen ist, für eine Antwort, die später kommt. */
  const aktiverEntwurfJetzt = entwuerfe.find((e) => e.id === aktiverId);
  const jetzt = useRef<{
    aktiverId: string | null;
    werte: EntwurfWerte | null;
    hatDateien: boolean;
  }>({ aktiverId: null, werte: null, hatDateien: false });
  useLayoutEffect(() => {
    jetzt.current = {
      aktiverId,
      werte: aktiverEntwurfJetzt ? zuWerte(aktiverEntwurfJetzt) : null,
      hatDateien: (dateien.je[aktiverId ?? '']?.length ?? 0) > 0,
    };
  });

  // Nur über die eigenen Entwürfe: der gehobene Zustand überlebt den Einsatzwechsel (`EtbPage`
  // montiert dabei nicht neu), ein noch sendender Entwurf des alten Einsatzes sperrte sonst hier.
  const irgendeinerSendet = entwuerfe.some((e) => versandJe[e.id]?.sendet);
  useEffect(() => {
    onSendetChange?.(irgendeinerSendet);
    // Hängt der Container ab (Einsatzwechsel), sperrt ein verwaister Wert sonst „Berichtigen".
    return () => onSendetChange?.(false);
  }, [irgendeinerSendet, onSendetChange]);

  const verwerfen = useCallback(
    (id: string) => {
      dateienVerwerfen(id);
      versandAendern(id, VERSAND_RUHE);
      void entwurfSchliessen(id);
    },
    [dateienVerwerfen, versandAendern, entwurfSchliessen],
  );

  /**
   * Entwurf, dessen Verwerfen auf die Rückfrage wartet (LFH-957). Ein Entwurf hat keinen
   * Rückweg: kein Papierkorb, nichts auf dem Server (`frontend/AGENTS.md`, LFH-343). Deshalb
   * fragt das × nach, sobald etwas verloren ginge — Text, ausdrücklich gesetzte Felder oder
   * Dateien. `istLeer` sieht die Dateien nicht, sie liegen nur im Speicher.
   */
  const [verwerfenId, setVerwerfenId] = useState<string | null>(null);
  const onEdit = useCallback(
    (targetKey: React.MouseEvent | React.KeyboardEvent | string, action: 'add' | 'remove') => {
      if (action === 'add') neuerEntwurf(werteBehalten ? uebernahme : {});
      else if (typeof targetKey === 'string') {
        // Ein sendender Entwurf trägt kein Schließkreuz; der Riegel hier hält auch den
        // Tastaturweg (Entf auf dem Reiter) — sonst entstünde ein verworfener Eintrag doch.
        if (versandJe[targetKey]?.sendet) return;
        // Die Rückfrage steht HIER und nicht am Icon: auch Entf auf dem Reiter läuft über `onEdit`.
        const entwurf = entwuerfe.find((e) => e.id === targetKey);
        const hatDateien = (dateien.je[targetKey]?.length ?? 0) > 0;
        if ((entwurf && !istLeer(zuWerte(entwurf))) || hatDateien) setVerwerfenId(targetKey);
        else verwerfen(targetKey);
      }
    },
    [neuerEntwurf, werteBehalten, uebernahme, versandJe, entwuerfe, dateien.je, verwerfen],
  );

  /**
   * Eingeklappt nur, wenn dabei nichts aus dem Blick gerät: ein zweiter Entwurf hielte sein
   * Reiterband, gesetzte Felder ihre Chips, Dateien und ein Versandstand ihre Zeilen.
   */
  const aktiverEntwurf = entwuerfe.find((e) => e.id === aktiverId);
  const eingeklappt =
    einklappbar &&
    sichtbar.length === 1 &&
    aktiverEntwurf != null &&
    istLeer(zuWerte(aktiverEntwurf)) &&
    (dateien.je[aktiverEntwurf.id]?.length ?? 0) === 0 &&
    istRuhe(versandJe[aktiverEntwurf.id] ?? VERSAND_RUHE);

  const items = sichtbar.map((e) => ({
    key: e.id,
    label: versandJe[e.id]?.ablehnung ? (
      // Abgelehnt, während schon der nächste offen war: Der Reiter sagt es.
      <span aria-label={`${entwurfLabel(e)}, nicht erfasst`}>
        <IconWarndreieck /> {entwurfLabel(e)}
      </span>
    ) : (
      entwurfLabel(e)
    ),
    // Solange er sendet, lässt sich ein Entwurf nicht schließen: der Versand liefe trotzdem
    // durch, und ein verworfener Entwurf stünde danach als Eintrag im Tagebuch.
    closable: !versandJe[e.id]?.sendet,
    children:
      e.id === aktiverId ? (
        <Schnellerfassung
          key={e.id}
          erfassen={async (eintrag) => {
            // Übernahme gleich beim Absenden: Der nächste Entwurf beginnt jetzt, nicht erst mit der
            // Antwort. Bei ausgeschaltetem Schalter wird geleert statt nur nicht angewandt —
            // sonst tauchten alte Werte beim Wiedereinschalten wieder auf. Nur Ausdrückliches aus
            // dem Entwurf, nie die Vorgabe des Typs aus dem gesendeten Eintrag: sonst stünde sie
            // im Folgeentwurf fest (Regel „Standard lebt nie im Entwurf“, Review E2).
            const naechsteMetadaten = werteBehalten ? nurUebernahme(zuWerte(e).metadaten) : {};
            // Mit „Werte behalten“ beginnt der Folgeentwurf im selben Typ (LLH-1112): eine Serie
            // von Anordnungen bleibt eine. Ohne Schalter wieder als Meldung.
            const naechsterTyp = werteBehalten ? eintrag.typ : 'meldung';
            setUebernahme(naechsteMetadaten);
            // Gleich weiter (LLH-2685): in einem anderen offenen Entwurf wie bisher nach dem
            // Schließen, sonst in einem neuen. Nur ein NEUER Folgeentwurf erhält die Übernahme; ein
            // bestehender bleibt auch mit bewusst leerem An maßgeblich (LFH-461).
            const andere = sichtbar.filter((x) => x.id !== e.id);
            if (andere.length > 0) aktivenSetzen(andere[andere.length - 1].id);
            else neuerEntwurf(naechsteMetadaten, naechsterTyp);

            const gesendet = zuWerte(e);
            setAbgegeben((alt) => new Set(alt).add(e.id));
            const vorher = kette.current;
            const lauf = (async () => {
              await vorher;
              try {
                await erfassen(eintrag); // wirft bei fachlicher Ablehnung → Entwurf bleibt
              } catch (err) {
                // 409: die Entwurfs-id steht als client_id schon für einen anderen Eintrag (ein
                // zweiter Browser-Tab hat diesen Entwurf gesendet). Wortlaut und Dateien bleiben,
                // der Entwurf bekommt eine neue id. Den Grund setzt die Schnellerfassung an die
                // Erfassung.
                let abgelehnt = e.id;
                if (err instanceof ApiError && err.status === 409) {
                  const neu = await entwurfNeuAusweisen(e.id);
                  if (neu) {
                    umgezogen.current.set(e.id, neu);
                    dateien.umhaengen(e.id, neu);
                    versandUmhaengen(e.id, neu);
                    abgelehnt = neu;
                  }
                }
                // Steht im offenen Entwurf noch nichts Eigenes, kommt der abgelehnte zurück; sonst
                // steht er als eigener Reiter daneben.
                const { aktiverId: offen, werte, hatDateien } = jetzt.current;
                if (
                  offen &&
                  offen !== abgelehnt &&
                  werte &&
                  !hatDateien &&
                  nichtsEigenes(werte, gesendet)
                ) {
                  aktivenSetzen(abgelehnt);
                  void entwurfSchliessen(offen);
                }
                throw err;
              } finally {
                setAbgegeben((alt) => {
                  const rest = new Set(alt);
                  rest.delete(e.id);
                  return rest;
                });
              }
              // Die Dateien sind jetzt am Eintrag — sie gehen mit dem Entwurf.
              dateienVerwerfen(e.id);
              // Der Eintrag steht schon: scheitert nur das Räumen des Entwurfs (Plattenfehler), ist
              // das kein Sendefehler. `entwurfSchliessen` wirft dann nicht, der Grund steht an der
              // Leiste statt als Ablehnung an der Erfassung (LFH-1139).
              await entwurfSchliessen(e.id, naechsteMetadaten, naechsterTyp);
            })();
            kette.current = lauf.catch(() => undefined);
            await lauf;
          }}
          berichtigungZu={null}
          onBerichtigungAbbrechen={() => {}}
          bausteine={bausteine}
          einsatz={einsatz}
          rufname={rufname}
          initialWerte={zuWerte(e)}
          // Mit Dateien bleibt auch ein geleerter Entwurf gespeichert (LFH-748, D2).
          onWerteChange={(w) =>
            entwurfAktualisieren(e.id, w, { festhalten: (dateien.je[e.id]?.length ?? 0) > 0 })
          }
          werteBehalten={werteBehalten}
          onWerteBehaltenChange={onWerteBehaltenChange}
          // Die Entwurfs-id ist der Idempotenzschlüssel: sie überlebt den Remount beim
          // Tabwechsel, ein zweites Absenden während des ersten dedupliziert der Server.
          clientId={e.id}
          dateien={dateien.je[e.id] ?? KEINE_DATEIEN}
          onDateienChange={(d) => {
            dateien.setzen(e.id, d);
            if (d.length > 0) entwurfFesthalten(e.id);
          }}
          versand={versandJe[e.id] ?? VERSAND_RUHE}
          onVersandChange={(a) => versandAendern(e.id, a)}
          eingeklappt={eingeklappt}
          startFokus={!einklappbar}
          onWeitererEntwurf={() => neuerEntwurf(werteBehalten ? uebernahme : {})}
        />
      ) : null,
  }));

  // Auch „+“ wartet auf die Initialisierung, sonst überschriebe das Laden einen
  // währenddessen angelegten und womöglich bereits bearbeiteten Tab.
  if (entwuerfe.length === 0) return <Spin aria-label="ETB-Entwürfe werden geladen" />;

  return (
    <>
      {schliessFehler != null && (
        // Der Reiter ist schon zu, der Ort des Grundes kommt nie wieder: deshalb schließbar
        // (`frontend/AGENTS.md`, „Rückwege und Fehler“, LFH-1139). Eine Zeile wie die übrigen
        // Hinweise der Leiste: die angepinnte Leiste hat ein Höhenbudget (`etb/AGENTS.md`).
        <Alert
          type="error"
          showIcon
          closable={{ 'aria-label': 'Hinweis schließen' }}
          onClose={schliessFehlerVerwerfen}
          title="Entwurf nicht aus dem Gerätespeicher entfernt"
          style={{ marginBlockEnd: token.marginXS }}
        />
      )}
      <Tabs
        type="editable-card"
        locale={REITER_TEXTE}
        removeIcon={<IconKreuz />}
        // Die Fläche trägt der Knopf selbst (LLH-1771): an einem Kind darin maßen Prüfung und
        // Hilfstechnik den Knopf mit 84 × 14 px, obwohl die Trefffläche reichte.
        styles={{ remove: entfernenStil(token) }}
        activeKey={aktiverId ?? undefined}
        onChange={aktivenSetzen}
        onEdit={onEdit}
        items={items}
        // Die Reiter erst ab dem zweiten Entwurf (Spec „Entwurfsreiter und Vorschau nur bei
        // Bedarf“); „+ weiterer Entwurf“ steht in der Fußzeile der Erfassung. Ausgeblendet, nicht
        // abgehängt: das Feld darunter behält beim Aufklappen seinen Fokus.
        tabBarStyle={eingeklappt || sichtbar.length < 2 ? { display: 'none' } : undefined}
      />
      {/* Kontrolliertes `<Modal>` statt `Popconfirm`: am × lässt sich keine Blase verankern, und
         der Tastaturweg (Entf) hat gar kein Ziel dafür. */}
      <Modal
        open={verwerfenId != null}
        title="Entwurf verwerfen?"
        okText="Verwerfen"
        okButtonProps={{ danger: true }}
        cancelText="Behalten"
        onOk={() => {
          // Hat der Entwurf inzwischen zu senden begonnen, bleibt er: verworfen stünde er doch im
          // Tagebuch.
          if (verwerfenId != null && !versandJe[verwerfenId]?.sendet) verwerfen(verwerfenId);
          setVerwerfenId(null);
        }}
        onCancel={() => setVerwerfenId(null)}
        destroyOnHidden
      >
        <Typography.Paragraph>Text, Felder und Anhänge gehen verloren.</Typography.Paragraph>
      </Modal>
    </>
  );
}
