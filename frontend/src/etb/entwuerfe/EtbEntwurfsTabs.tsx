import { Alert, Modal, Spin, Tabs, Typography, theme } from 'antd';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import type { NeuerEintrag } from '../../api/etb';
import type { EinsatzAnzeige, EtbBaustein } from '../../api/types';
import Schnellerfassung, { nurUebernahme, VERSAND_RUHE, type Versand } from '../Schnellerfassung';
import type { MetadatenWerte } from '../schnellerfassungModell';
import {
  entwurfLabel,
  istLeer,
  zuWerte,
  type EntwurfWerte,
  type EtbEntwurf,
} from './entwurfModell';
import type { StandardRufnameZugriff } from '../useStandardRufname';
import { useEtbEntwuerfe } from './useEtbEntwuerfe';
import { addAnhaenge, releaseAnhaenge } from '../anhaenge';
import { isDateiwahlOffen } from '../dateiwahl';
import { isKennungKonflikt } from '../kennungKonflikt';
import {
  beginUnterwegs,
  isUnterwegs,
  retractUnterwegs,
  sendeRiegel,
  useUnterwegs,
} from './unterwegs';
import {
  dropDateien,
  replaceDateien,
  toZustand,
  useEntwurfsDateien,
  type DateiStand,
  type EntwurfsDateien,
} from './useEntwurfsDateien';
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
    setDateien,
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
  /** Was die Schreibzeile gesendet hat, oder diese Leiste, bevor man die Seite verließ, steht hier nicht. */
  const unterwegs = useUnterwegs();
  const isVerborgen = (id: string) =>
    abgegeben.has(id) || (unterwegs.has(id) && !versandJe[id]?.sendet);
  const sichtbar = entwuerfe.filter((e) => e.id === aktiverId || !isVerborgen(e.id));
  /** Angenommen oder unter neuer id: Diese kommen nicht zurück. */
  const vorbei = useRef(new Set<string>());

  /** Ändert die Dateien eines Entwurfs und merkt es ihm an. */
  const changeDateien = (e: EtbEntwurf, aendern: (bisher: DateiStand) => DateiStand) =>
    setDateien(e.id, toZustand(dateien.change(e, aendern)));
  /** Was die Dateiwahl brachte, gehört dem Entwurf, der beim Druck offen war. */
  const addDateien = (e: EtbEntwurf, gewaehlt: File[]): boolean => {
    if (isUnterwegs(e.id)) return false;
    changeDateien(e, (bisher) => {
      const { dateien: neu, gruende } = addAnhaenge(bisher.dateien, gewaehlt);
      versandAendern(e.id, { hinweis: gruende.length > 0 ? gruende.join(' · ') : null });
      return replaceDateien(bisher, neu);
    });
    return true;
  };
  const hasDateien = (e: EtbEntwurf | undefined) => {
    const stand = e && dateien.getStand(e);
    return stand != null && stand.dateien.length + stand.fehlen.length > 0;
  };
  /** Einer nach dem anderen: Die Nummern folgen den Drücken. */
  const kette = useRef<Promise<unknown>>(Promise.resolve());
  /** Was gerade offen ist, für eine Antwort, die später kommt; `null`, wenn es die Leiste nicht mehr gibt. */
  const aktiverEntwurfJetzt = entwuerfe.find((e) => e.id === aktiverId);
  const jetzt = useRef<{
    aktiverId: string;
    werte: EntwurfWerte;
    hatDateien: boolean;
  } | null>(null);
  const sichtbarJetzt = useRef(sichtbar);
  useLayoutEffect(() => {
    sichtbarJetzt.current = sichtbar;
    jetzt.current = aktiverEntwurfJetzt
      ? {
          aktiverId: aktiverEntwurfJetzt.id,
          werte: zuWerte(aktiverEntwurfJetzt),
          hatDateien: hasDateien(aktiverEntwurfJetzt),
        }
      : null;
  });
  // Abgehängt ist nichts mehr offen: Was zuletzt hier stand, hat inzwischen vielleicht die Schreibzeile.
  useLayoutEffect(
    () => () => {
      jetzt.current = null;
    },
    [],
  );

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
        const stand = entwurf && dateien.getStand(entwurf);
        const hatDateien = stand != null && stand.dateien.length + stand.fehlen.length > 0;
        if ((entwurf && !istLeer(zuWerte(entwurf))) || hatDateien) setVerwerfenId(targetKey);
        else verwerfen(targetKey);
      }
    },
    [neuerEntwurf, werteBehalten, uebernahme, versandJe, entwuerfe, dateien, verwerfen],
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
    !hasDateien(aktiverEntwurf) &&
    !aktiverEntwurf.schon_im_etb &&
    istRuhe(versandJe[aktiverEntwurf.id] ?? VERSAND_RUHE);

  const items = sichtbar.map((e) => ({
    key: e.id,
    label:
      versandJe[e.id]?.ablehnung || e.schon_im_etb ? (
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
            // Mit Dateien erst nach dem Hochladen: Hat inzwischen jemand einen anderen geöffnet,
            // schreibt er dort und bleibt dort. Diese Funktion stammt aus dem Rendern beim Druck.
            if (!jetzt.current || jetzt.current.aktiverId === e.id) {
              const andere = sichtbarJetzt.current.filter((x) => x.id !== e.id);
              if (andere.length > 0) aktivenSetzen(andere[andere.length - 1].id);
              else neuerEntwurf(naechsteMetadaten, naechsterTyp);
              sendeRiegel.angefragt();
            }

            const gesendet = zuWerte(e);
            setAbgegeben((alt) => new Set(alt).add(e.id));
            const vorher = kette.current;
            const lauf = (async () => {
              await vorher;
              try {
                await erfassen(eintrag); // wirft bei fachlicher Ablehnung → Entwurf bleibt
              } catch (err) {
                // Verfallen ihre Nummern, fehlt eine Datei, die nur ihre Nummer hatte.
                changeDateien(e, (bisher) =>
                  dropDateien(bisher, releaseAnhaenge(bisher.dateien, err)),
                );
                // 409: die Entwurfs-id steht als client_id schon für einen anderen Eintrag (ein
                // zweiter Browser-Tab hat diesen Entwurf gesendet). Wortlaut und Dateien bleiben,
                // der Entwurf bekommt eine neue id. Den Grund setzt die Schnellerfassung an die
                // Erfassung.
                let abgelehnt = e.id;
                if (err instanceof ApiError && err.status === 409) {
                  const neu = entwurfNeuAusweisen(e.id, isKennungKonflikt(err));
                  if (neu) {
                    umgezogen.current.set(e.id, neu);
                    vorbei.current.add(e.id);
                    dateien.umhaengen(e.id, neu);
                    versandUmhaengen(e.id, neu);
                    abgelehnt = neu;
                  }
                }
                // Steht im offenen Entwurf noch nichts Eigenes, kommt der abgelehnte zurück; sonst
                // steht er als eigener Reiter daneben.
                const offen = jetzt.current;
                if (
                  offen &&
                  offen.aktiverId !== abgelehnt &&
                  !offen.hatDateien &&
                  // Für ihn wählt gerade jemand eine Datei.
                  !isDateiwahlOffen() &&
                  nichtsEigenes(offen.werte, gesendet)
                ) {
                  aktivenSetzen(abgelehnt);
                  void entwurfSchliessen(offen.aktiverId);
                }
                throw err;
              } finally {
                setAbgegeben((alt) => {
                  const rest = new Set(alt);
                  rest.delete(e.id);
                  return rest;
                });
              }
              vorbei.current.add(e.id);
              // Die Dateien sind jetzt am Eintrag — sie gehen mit dem Entwurf.
              dateienVerwerfen(e.id);
              // Der Eintrag steht schon: scheitert nur das Räumen des Entwurfs (Plattenfehler), ist
              // das kein Sendefehler. `entwurfSchliessen` wirft dann nicht, der Grund steht an der
              // Leiste statt als Ablehnung an der Erfassung (LFH-1139).
              await entwurfSchliessen(e.id, {
                isGesendet: true,
                metadaten: naechsteMetadaten,
                typ: naechsterTyp,
              });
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
          onWerteChange={(w) => entwurfAktualisieren(e.id, w)}
          werteBehalten={werteBehalten}
          onWerteBehaltenChange={onWerteBehaltenChange}
          // Die Entwurfs-id ist der Idempotenzschlüssel: sie überlebt den Remount beim
          // Tabwechsel, ein zweites Absenden während des ersten dedupliziert der Server.
          clientId={e.id}
          dateien={dateien.getStand(e).dateien}
          onDateienChange={(d) => {
            // Nach dem Senden leert die Erfassung sie; der Entwurf ist dann schon weg.
            if (!isUnterwegs(e.id)) changeDateien(e, (bisher) => replaceDateien(bisher, d));
          }}
          onDateienGewaehlt={(gewaehlt) => addDateien(e, gewaehlt)}
          onHochgeladen={() => changeDateien(e, (bisher) => bisher)}
          fehlen={dateien.getStand(e).fehlen}
          onWeglassen={() => changeDateien(e, (bisher) => ({ ...bisher, fehlen: [] }))}
          schonImEtb={e.schon_im_etb ?? false}
          versand={versandJe[e.id] ?? VERSAND_RUHE}
          onVersandChange={(a) => {
            // Schon beim Hochladen: Auch dann darf ihn keine andere Fläche senden.
            if (a.sendet) {
              // Unter seiner id kann schon einmal etwas hinausgegangen sein: Aus einem zweiten Fenster
              // blieb eine andere Fassung stehen. Was jetzt kommt, gilt ihr.
              vorbei.current.delete(e.id);
              umgezogen.current.delete(e.id);
              beginUnterwegs(e.id);
            } else if (a.sendet === false && !vorbei.current.has(e.id)) retractUnterwegs(e.id);
            versandAendern(e.id, a);
          }}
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
