import { App, Button, Input, Popconfirm } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import type { KartenSpeicherErgebnis } from './zonenKonflikt';
import type {
  FreiesZeichen,
  FreiesZeichenPatch,
  FreiesZeichenUpdate,
  KartenAnsicht,
} from '../../api/types';
import { Select } from '../../components/Select';
import KartenDetailCard from './KartenDetailCard';
import { ZeichenAufPlatte } from './zeichenKachel';
import AnsichtZuordnung from './AnsichtZuordnung';
import {
  Augenbraue,
  Datenfeld,
  Datenraster,
  Segmentleiste,
  Stapel,
  useRollen,
} from '../../components/instrument';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeigeRueckgaengig } from '../../kommunikation/rueckgaengig';
import {
  ALT_FELDER,
  altform,
  freiesZeichen,
  fuellfarbe,
  type FreiesZeichenEingabe,
} from '../../zeichen/freiesZeichen';
import {
  zeichenTeile,
  zeichenName,
  detailOptionen,
  leseEntwurf,
  mitDetail,
  detailVon,
} from './zeichenWahl';
import { stempelName } from './stempelName';
import Schnellwahl from './Schnellwahl';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import EigenesZeichenDialog from './EigenesZeichenDialog';
import ZeichenBegriffFormModal, {
  KUERZEL_MAX,
  type ZeichenBegriffVorlage,
} from '../../stammdaten/ZeichenBegriffFormModal';
import { useAuth } from '../../auth/AuthContext';
import { useOrgWortkatalog } from '../../zeichen/useOrgWortkatalog';
import { katalogEintraegeZu } from '../../zeichen/wortkatalog';
import {
  heftAn,
  isAngeheftet,
  loadAngeheftet,
  loeseAngeheftet,
  restoreAngeheftet,
  subscribeAngeheftet,
} from './angeheftet';

export interface FreiesZeichenInspectorProps {
  zeichen: FreiesZeichen;
  darfSchreiben: boolean;
  onSchliessen: () => void;
  /**
   * Zeichen und Bezeichnung als Ganzes (lat/lon unveränderbar in v1). `gesehen` ist das Zeichen,
   * wie der Inspector es zeigte: Altwert des Feld-CAS (LLH-2745). `verworfen` setzt den Entwurf auf
   * den frischen Stand, `offen` lässt eine getippte Bezeichnung stehen; `undefined` ist ein Fehler.
   */
  onAendern: (
    spec: FreiesZeichenPatch,
    gesehen: FreiesZeichen,
  ) => Promise<KartenSpeicherErgebnis | undefined> | void;
  onLoeschen: () => void;
  ansichten: KartenAnsicht[];
  onVerschieben: (ansichtId: number | null, gesehen: FreiesZeichen) => void;
}

function eingabe(z: FreiesZeichen): FreiesZeichenEingabe {
  return {
    zeichen_spec: z.zeichen_spec,
    grundzeichen: z.grundzeichen,
    organisation: z.organisation,
    fachaufgabe: z.fachaufgabe,
    symbol: z.symbol,
    einheit: z.einheit,
    funktion: z.funktion,
    farbe: z.farbe,
  };
}

/**
 * Der Entwurf aus dem gespeicherten Zeichen (LFH-836, design.md D5): eine lesbare Spec so, wie sie
 * gespeichert ist (kanonisch), sonst die wirksame Spec des Leseadapters. Eine Altzeile steht damit
 * im Picker als Zeichenbeschreibung und wird beim nächsten Ändern als solche gespeichert.
 */
function baueWert(z: FreiesZeichen): FreiesZeichenUpdate {
  let zeichenSpec: string | null = null;
  if (z.zeichen_spec) {
    try {
      zeichenSpec = serializeAnySpec(parseAnySpec(z.zeichen_spec));
    } catch {
      // Unlesbar: wie eine Altzeile über den Adapter.
    }
  }
  return {
    zeichen_spec: zeichenSpec ?? serializeAnySpec(freiesZeichen(eingabe(z)).spec),
    label: z.label,
  };
}

/**
 * Was gesendet wird: Bleibt das Zeichen gleich und ändert sich nur die Bezeichnung, geht nur
 * `label` raus. Sonst würde schon eine Umbenennung eine Altzeile (oder eine unlesbare Spec aus
 * einer neueren Bibliothek) durch ihre wirksame, womöglich vereinfachte Fassung ersetzen und die
 * Alt-Kennung samt Alt-Farbe verlieren (design.md D6, LFH-836 Review).
 */
function sendung(entwurf: FreiesZeichenUpdate, server: FreiesZeichenUpdate): FreiesZeichenPatch {
  return entwurf.zeichen_spec === server.zeichen_spec ? { label: entwurf.label } : entwurf;
}

/**
 * Die Alt-Kennung eines Altzeichens (`gefahr · abc · #cc0000`), sonst `null` — aus der Hülle einer
 * Altzeile (LLH-1160) wie aus den Feldern eines Lage-Snapshots von vorher.
 */
function altKennung(z: FreiesZeichen): string | null {
  const alt = altform(eingabe(z));
  if (!alt) return null;
  const teile = ALT_FELDER.map((f) => alt[f]).filter((w): w is string => !!w);
  return teile.length > 0 ? teile.join(' · ') : null;
}

/** Das Zeichen groß im Kopf der Auswahl (Bild A3): die Binnenzeichnung bleibt lesbar. */
const KOPF_BILD = 56;

/**
 * Die Organisationen, die offen als Segmente stehen (Entscheidung Ruben 12.12.2026): die vier
 * häufigen, dazu „keine“. Was das Zeichen sonst erlaubt, steht unter „Weitere …“ daneben.
 */
const HAEUFIGE_ORGANISATIONEN: readonly { wert: string; label: string }[] = [
  { wert: 'feuerwehr', label: 'Feuerwehr' },
  { wert: 'thw', label: 'THW' },
  { wert: 'polizei', label: 'Polizei' },
  { wert: 'hilfsorganisation', label: 'Hilfsorganisation' },
];
/** Segmentwert für „keine Organisation“ (eine Segmentleiste braucht einen Wert). */
const KEINE = '';
/** Kennung für Quittungen des Anheftens: eine neue ersetzt die alte. */
const ANHEFTEN_QUITTUNG = 'lagekarte-anheften';

/**
 * Vorbelegung für „Als Begriff speichern …“ (LLH-2593, Entscheidung Ruben 13.12.2026): das
 * Kürzel aus der Bezeichnung, wenn es hineinpasst; die Beschreibung aus den Teilen des Zeichens.
 */
function begriffVorlage(zeichenSpec: string, label: string | null): ZeichenBegriffVorlage {
  const kuerzel = label?.trim();
  return {
    zeichen_spec: zeichenSpec,
    kuerzel: kuerzel && kuerzel.length <= KUERZEL_MAX ? kuerzel : undefined,
    beschreibung: zeichenName(leseEntwurf(zeichenSpec)) || undefined,
  };
}

/**
 * „Auswahl“ eines freien taktischen Zeichens: erst setzen, dann beschreiben (LLH-2577, Entwurf
 * `docs/superpowers/specs/2026-12-12-gvwbm42v-auswahl-anheften-design.md`, Bild A3). Schreibend
 * stehen Bezeichnung und Organisation offen, darunter „Zeichen tauschen …“ (die Schnellwahl in der
 * Auswahl aufgeklappt), „Anheften“ und für Admins „Als Begriff speichern …“ (LLH-2593, nur solange
 * das Zeichen weder im festen noch im eigenen Katalog steht); Fachaufgabe, Einheit und Farbe gehen über „Eigenes Zeichen
 * zusammensetzen …“ (Baukasten, LLH-2578) mit dem Zeichen als Vorlage. Lesend die Teile des Zeichens.
 *
 * Organisation und Tausch schreiben sofort, die Bezeichnung beim Verlassen, mit Enter oder beim
 * Abbau. Der Parent hält den Inspector per `key={zeichen.id}` je Record frisch.
 */
export default function FreiesZeichenInspector({
  zeichen,
  darfSchreiben,
  onSchliessen,
  onAendern,
  onLoeschen,
  ansichten,
  onVerschieben,
}: FreiesZeichenInspectorProps) {
  const { rollen, token } = useRollen();
  const { message } = App.useApp();
  const { zeitKurz } = useAnzeigeKonventionen();
  const { benutzer } = useAuth();
  const orgKatalog = useOrgWortkatalog();

  // Der angezeigte Stand: folgt dem Server, nach einem eigenen Schreiben bis zur Antwort der
  // gesendete. Im Rendern abgeglichen, damit kein Bild mit dem alten Stand dazwischen steht.
  const serverStand = JSON.stringify(baueWert(zeichen));
  const [entwurf, setEntwurf] = useState<FreiesZeichenUpdate>(() => baueWert(zeichen));
  const [gesehenerServerStand, setGesehenerServerStand] = useState(serverStand);
  if (serverStand !== gesehenerServerStand) {
    setGesehenerServerStand(serverStand);
    setEntwurf(baueWert(zeichen));
  }

  /**
   * Die Bezeichnung ist kontrolliert, mit eigenem Tipp-Merker: das Feld folgt dem Stand, solange
   * nicht getippt wird, und übernommen wird nur Getipptes (wie bisher im Picker) — ein
   * `defaultValue` zeigte nach einer fremden Änderung den alten Namen und schriebe ihn zurück.
   */
  const [bezeichnung, setBezeichnung] = useState(entwurf.label ?? '');
  const [getippt, setGetippt] = useState(false);
  if (!getippt && bezeichnung !== (entwurf.label ?? '')) setBezeichnung(entwurf.label ?? '');

  // Das Zeichen, wie es dargestellt ist (es folgt dem Server), und die Bezeichnung beim ersten
  // Tastendruck: Altwerte des Feld-CAS (LLH-2745). Die Bezeichnung wartet auf ihren Blur, ein fremdes
  // Umbenennen dazwischen fragt dann „Zwischenzeitlich geändert“.
  const aktuellesZeichen = useRef(zeichen);
  aktuellesZeichen.current = zeichen;
  const tippBasis = useRef<string | null>(null);
  const schreibe = async (neu: FreiesZeichenUpdate, gesehen: FreiesZeichen = zeichen) => {
    setEntwurf(neu);
    const ergebnis = await onAendern(
      sendung(neu, JSON.parse(serverStand) as FreiesZeichenUpdate),
      gesehen,
    );
    // Verworfen: der frische Stand liegt im Cache und ist mit der Rückfrage gerendert.
    if (ergebnis === 'verworfen') setEntwurf(baueWert(aktuellesZeichen.current));
    return ergebnis;
  };
  /** Die getippte Bezeichnung übernehmen; gesendet wird nur, was sich geändert hat. */
  const uebernimmBezeichnung = () => {
    if (!getippt) return;
    setGetippt(false);
    const getipptesLabel = bezeichnung;
    const label = getipptesLabel.trim() || null;
    if (label === (entwurf.label ?? null)) return;
    void schreibe({ ...entwurf, label }, { ...zeichen, label: tippBasis.current }).then(
      (ergebnis) => {
        if (ergebnis === 'offen') {
          // Escape entscheidet nichts: das Getippte bleibt im Feld, der Entwurf beim Server.
          setEntwurf(baueWert(aktuellesZeichen.current));
          setBezeichnung(getipptesLabel);
          setGetippt(true);
        }
      },
    );
  };

  // Wer die Auswahl mit getippter Bezeichnung verlässt (Tipp auf ein anderes Zeichen), verlöre sie
  // ohne Blur. Der Ref trägt die Absicht in den Abbau-Effekt; „Löschen“ leert ihn.
  const nachholen = useRef<(() => void) | null>(null);
  useEffect(() => {
    // Ohne Schreibrecht (inzwischen entzogen) nichts nachholen: der Server lehnte ab.
    nachholen.current = getippt && darfSchreiben ? uebernimmBezeichnung : null;
  });
  useEffect(() => () => nachholen.current?.(), []);

  const [tauschen, setTauschen] = useState<{ quelle: 'maus' | 'touch' } | null>(null);
  // Die Vorlage gilt ab dem Öffnen: ein fremder Serverstand verwürfe sonst still die eigenen Griffe.
  const [eigenes, setEigenes] = useState<{ quelle: 'maus' | 'touch'; vorlage: string } | null>(
    null,
  );
  const tauschQuelle = useRef<'maus' | 'touch'>('maus');
  const tauschKnopf = useRef<HTMLButtonElement>(null);

  const [angeheftetStand, setAngeheftetStand] = useState(0);
  useEffect(() => subscribeAngeheftet(() => setAngeheftetStand((n) => n + 1)), []);
  // `angeheftetStand` erneuert den Wert nach jeder Änderung der Ablage.
  const angeheftet = angeheftetStand >= 0 && isAngeheftet(entwurf.zeichen_spec);

  const benennung = stempelName(entwurf.zeichen_spec, orgKatalog);
  // Begriffe pflegt nur ein Admin (`POST /api/symbol-terms`, `AdminUser`); ein Zeichen, das schon
  // ein Begriff ist, nennt Kopf und Unterzeile beim Kürzel, ein Knopf wäre doppelt.
  const darfAlsBegriff =
    benutzer?.system_rolle === 'admin' &&
    katalogEintraegeZu(entwurf.zeichen_spec, orgKatalog).length === 0;
  const [begriffVorlageOffen, setBegriffVorlageOffen] = useState<ZeichenBegriffVorlage | null>(
    null,
  );
  const bild = freiesZeichen(eingabe(zeichen));
  const alt = altKennung(zeichen);
  const eigenerName = zeichen.label?.trim();
  const titel = eigenerName || benennung.name;
  const gesetzt = zeichen.erstellt_at ? `gesetzt ${zeitKurz(zeichen.erstellt_at)}` : null;
  const unterzeile = [eigenerName ? benennung.name : null, gesetzt].filter(Boolean).join(' · ');

  const spec = leseEntwurf(entwurf.zeichen_spec);
  const erlaubt = detailOptionen(spec).organisation;
  const orgJetzt = detailVon(spec, 'organisation');
  const offen = HAEUFIGE_ORGANISATIONEN.filter((o) => erlaubt.some((e) => e.value === o.wert));
  const weitere = erlaubt.filter((e) => !HAEUFIGE_ORGANISATIONEN.some((o) => o.wert === e.value));
  const mitOrganisation = erlaubt.length > 0;
  const setzeOrganisation = (wert: string | null) => {
    if (wert === orgJetzt) return;
    schreibe({
      ...entwurf,
      zeichen_spec: serializeAnySpec(mitDetail(spec, 'organisation', wert)),
    });
  };

  const [anheftFehler, setAnheftFehler] = useState(false);
  const umschaltenAnheften = () => {
    const { kuerzel } = benennung;
    if (angeheftet) {
      loeseAngeheftet(entwurf.zeichen_spec);
      message.success({ key: ANHEFTEN_QUITTUNG, content: `${kuerzel} gelöst` });
      return;
    }
    const vorher = loadAngeheftet();
    const raus = heftAn(entwurf.zeichen_spec);
    // Browserspeicher gesperrt oder voll: nichts gespeichert, also keine Quittung; der Grund steht
    // am Knopf (kein Fehler-Toast, `frontend/AGENTS.md`, „Rückwege und Fehler“).
    const gespeichert = isAngeheftet(entwurf.zeichen_spec);
    setAnheftFehler(!gespeichert);
    if (!gespeichert) return;
    if (raus) {
      zeigeRueckgaengig(
        message,
        `${kuerzel} angeheftet · ${stempelName(raus, orgKatalog).kuerzel} gelöst`,
        () => restoreAngeheftet(vorher),
        ANHEFTEN_QUITTUNG,
      );
    } else {
      message.success({ key: ANHEFTEN_QUITTUNG, content: `${kuerzel} angeheftet` });
    }
  };

  const abstand = token.marginXS;

  return (
    <KartenDetailCard
      titel={titel}
      akzentFarbe={
        // Mit Füllung deren Palettenfarbe; ohne eine Textrolle: die Kartentinte verschwände auf dem
        // dunklen Paneel (LFH-797, Spec `lagekarte-taktische-zeichen`).
        fuellfarbe(bild.spec) ?? rollen.text2
      }
      kachel={<ZeichenAufPlatte drawing={bild.drawing} size={KOPF_BILD - 2} />}
      kachelKante={KOPF_BILD}
      unterzeile={
        bild.vereinfacht ? (
          <>
            {unterzeile && <span>{unterzeile} · </span>}
            <span data-lfh="zeichen-vereinfacht">
              vereinfacht dargestellt{alt ? ` · ${alt}` : ''}
            </span>
          </>
        ) : (
          unterzeile || undefined
        )
      }
      onSchliessen={onSchliessen}
    >
      {darfSchreiben ? (
        <Stapel abstand="sm">
          <Stapel abstand="xs">
            <Augenbraue als="div" id={`zeichen-${zeichen.id}-bezeichnung`}>
              Bezeichnung
            </Augenbraue>
            <Input
              aria-labelledby={`zeichen-${zeichen.id}-bezeichnung`}
              placeholder={benennung.kuerzel}
              value={bezeichnung}
              onChange={(e) => {
                if (!getippt) tippBasis.current = entwurf.label ?? null;
                setBezeichnung(e.target.value);
                setGetippt(true);
              }}
              onBlur={(e) => {
                // Der Weg zu „Löschen“ verlässt das Feld: Getipptes wartet auf die Rückfrage, statt
                // vorher noch gespeichert zu werden (bestätigt → verworfen, abgebrochen → bleibt).
                if (
                  (e.relatedTarget as HTMLElement | null)?.closest('[data-lfh="zeichen-loeschen"]')
                )
                  return;
                uebernimmBezeichnung();
              }}
              onPressEnter={uebernimmBezeichnung}
            />
          </Stapel>
          {mitOrganisation && (
            <Stapel abstand="xs">
              <Augenbraue als="div" id={`zeichen-${zeichen.id}-organisation`}>
                Organisation
              </Augenbraue>
              <Segmentleiste<string>
                beschriftung="Organisation"
                optionen={[
                  ...offen.map((o) => ({ wert: o.wert, label: o.label })),
                  { wert: KEINE, label: 'keine' },
                ]}
                // Eine Organisation unter „Weitere …“ wählt kein Segment.
                wert={orgJetzt ?? KEINE}
                onWechsel={(w) => setzeOrganisation(w === KEINE ? null : w)}
              />
              {weitere.length > 0 && (
                <Select<string>
                  aria-label="Weitere Organisationen"
                  placeholder="Weitere …"
                  value={
                    weitere.some((w) => w.value === orgJetzt) ? (orgJetzt ?? undefined) : undefined
                  }
                  options={weitere.map((w) => ({ value: w.value, label: w.label }))}
                  onChange={(w) => setzeOrganisation(w)}
                  style={{ width: '100%' }}
                />
              )}
            </Stapel>
          )}
          <Stapel abstand="xs">
            <Augenbraue als="div">Zeichen</Augenbraue>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: abstand }}>
              <Button
                ref={tauschKnopf}
                aria-expanded={tauschen != null}
                aria-controls={tauschen ? `zeichen-${zeichen.id}-tauschen` : undefined}
                onPointerDown={(e) => {
                  tauschQuelle.current = e.pointerType === 'mouse' ? 'maus' : 'touch';
                }}
                onClick={() => {
                  const q = tauschQuelle.current;
                  tauschQuelle.current = 'maus';
                  setTauschen((t) => (t ? null : { quelle: q }));
                }}
              >
                Zeichen tauschen …
              </Button>
              {/* Ohne `aria-pressed`: der Name wechselt mit dem Zustand („Lösen“ hieße gedrückt). */}
              <Button onClick={umschaltenAnheften}>{angeheftet ? 'Lösen' : 'Anheften'}</Button>
              {darfAlsBegriff && (
                <Button
                  onClick={() =>
                    setBegriffVorlageOffen(
                      begriffVorlage(entwurf.zeichen_spec, entwurf.label ?? null),
                    )
                  }
                >
                  Als Begriff speichern …
                </Button>
              )}
            </div>
            <ZeilenFehler
              fehler={anheftFehler && !angeheftet ? true : null}
              fallback="Nicht angeheftet · Gerätespeicher nicht beschreibbar"
            />
            {tauschen && (
              <Schnellwahl
                id={`zeichen-${zeichen.id}-tauschen`}
                quelle={tauschen.quelle}
                zweck="tauschen"
                eingebettet
                onWahl={(neu) => schreibe({ ...entwurf, zeichen_spec: neu.zeichen_spec })}
                onEigenes={(quelle, treffer) =>
                  setEigenes({ quelle, vorlage: treffer ?? entwurf.zeichen_spec })
                }
                onSchliessen={() => setTauschen(null)}
                knopf={() => tauschKnopf.current}
              />
            )}
          </Stapel>
          <AnsichtZuordnung
            ansichten={ansichten}
            wert={zeichen.ansicht_id}
            disabled={!darfSchreiben}
            onChange={(ansichtId) => onVerschieben(ansichtId, zeichen)}
          />
          {/* Hart gelöscht (`freies_zeichen/repo.rs`), also Rückfrage mit rotem OK. */}
          <Popconfirm
            title={`„${titel}“ löschen?`}
            okText="Löschen"
            okButtonProps={{ danger: true }}
            cancelText="Abbrechen"
            onConfirm={() => {
              // Eine getippte Bezeichnung wird verworfen, nicht beim Abbau nachgeholt (PATCH auf
              // gelöschtes Zeichen → 404). Erst beim Bestätigen — ein Abbrechen darf sie nicht
              // verlieren.
              nachholen.current = null;
              setGetippt(false);
              onLoeschen();
            }}
          >
            <Button danger block data-lfh="zeichen-loeschen">
              Löschen
            </Button>
          </Popconfirm>
          {/* „Eigenes Zeichen zusammensetzen …“ beim Tauschen: der Baukasten (LLH-2578) mit diesem
              Zeichen als Vorlage; Bezeichnung und Ort bleiben. */}
          <EigenesZeichenDialog
            offen={eigenes != null}
            vorlage={eigenes?.vorlage ?? entwurf.zeichen_spec}
            zweck="tauschen"
            quelle={eigenes?.quelle ?? 'maus'}
            anheftbar
            onFertig={(zeichenSpec, { anheften }) => {
              setEigenes(null);
              // Unverändert übernommen: nichts senden, eine Altzeile bleibt, wie sie ist.
              if (zeichenSpec !== eigenes?.vorlage) {
                schreibe({ ...entwurf, zeichen_spec: zeichenSpec });
              }
              if (anheften) heftAn(zeichenSpec);
            }}
            onAbbrechen={() => setEigenes(null)}
          />
          {/* Der Dialog der Stammdaten (LLH-2579) mit diesem Zeichen vorbelegt (LLH-2593). */}
          <ZeichenBegriffFormModal
            offen={begriffVorlageOffen != null}
            begriff={null}
            vorlage={begriffVorlageOffen}
            onClose={() => setBegriffVorlageOffen(null)}
            onGespeichert={(b) => message.success(`${b.kuerzel} als Begriff gespeichert`)}
          />
        </Stapel>
      ) : (
        <Datenraster spalten={1} beschriftung="Zeichen">
          {zeichenTeile(bild.spec).map((t, i) => (
            <Datenfeld key={`${t.achse}-${i}`} label={t.achse}>
              {t.name}
            </Datenfeld>
          ))}
        </Datenraster>
      )}
    </KartenDetailCard>
  );
}
