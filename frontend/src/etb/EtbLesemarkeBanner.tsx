import { Button } from 'antd';
import { useNavigate } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { Sammelbanner, useRollen } from '../components/instrument';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { etbPfad } from '../routing/deeplinks';
import { lesemarkeLinie, lesemarkeText } from './lesemarkeModell';
import { findMarkeEintrag, useEtbLesemarke, useEtbLesemarkeSetzen } from './useEtbLesemarke';

/**
 * „14 neue Einträge seit der letzten Sichtung um 13:04 · alle als gesichtet markieren"
 * (LFH-611).
 *
 * ── ZWEI BANNER, ZWEI FRAGEN ──────────────────────────────────────────────────────────
 *
 * Das Sammelbanner der Zeitachse sagt „während Sie hier waren, kam etwas an" — flüchtig,
 * solange der Fokus drin liegt. Dieses sagt „seit Sie zuletzt als gesichtet markiert haben"
 * — persistent, je Benutzer und Einsatz, serverseitig. Es steht IM FLUSS über der Zeitachse,
 * das andere liegt als Überlagerung auf ihr.
 *
 * ── DIE MARKE RÜCKT NUR AUF KLICK ─────────────────────────────────────────────────────
 *
 * Öffnen oder Blättern verschiebt sie nicht: ein Banner, das sich beim Ansehen selbst löscht,
 * sagte beim nächsten Besuch nichts mehr. Zurückgeschickt wird `hoechste_lfd_nr` der gezeigten
 * Antwort, nicht „alles bis jetzt" — ein Eintrag, der zwischen Anzeige und Klick eintraf, war
 * nicht angesagt und bleibt neu.
 *
 * Live: der Key hängt unter dem ETB-Prefix, jedes `etb`-Ereignis zieht die Zahl nach.
 *
 * Laden und Fehler schweigen: das Banner ist ein Hinweis, keine Datenquelle der Liste. Ein
 * fehlgeschlagenes MARKIEREN meldet sich dagegen am Banner, bis zum nächsten Klick — sonst sähe
 * der Klick wirkungslos aus (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“).
 *
 * Je Einsatz neu montiert: die Seite bleibt beim Einsatzwechsel stehen, ein alter Grund oder eine
 * spät scheiternde Markierung des vorigen Einsatzes gehört nicht an dieses Banner.
 *
 * ── ZWEI FORMEN (LLH-1149, Funkprotokoll-Ordnung) ─────────────────────────────────────
 *
 * `linie`: eine Trennzeile IN der Zeitachse direkt unter dem zuletzt gesichteten Eintrag, „Neu
 * seit 1304 · 14 Einträge“ — die Zeitachse setzt sie dorthin, die Seite entscheidet, ob sie im
 * Fenster steht (`lesemarkeImFenster`). `banner` (Vorgabe): der Rückfall, wenn die Marke
 * außerhalb des Fensters oder unter einem Filter liegt; dann führt „Zur Marke springen“ hin.
 * Die Seite öffnet in beiden Fällen am Ende (Entscheidung Ruben, 17.10.2026).
 *
 * Nach Ereigniszeit (LLH-2289) gibt es nur das Banner; „Zur Marke springen“ führt dort zur ersten
 * ungelesenen Zeile im Fenster (`onZurMarke`, die Seite kennt das Fenster), sonst wie hier.
 */
export default function EtbLesemarkeBanner({
  einsatzId,
  form = 'banner',
  ohneSystem = false,
  onZurMarke,
}: {
  einsatzId: number;
  form?: 'banner' | 'linie';
  /** Zählt ohne Systemeinträge, solange die Achse sie ausblendet (Review S4). */
  ohneSystem?: boolean;
  /**
   * Eigener Sprung der Seite vor dem zum Eintrag der Marke (LLH-2289); `true` heißt: gesprungen.
   */
  onZurMarke?: () => boolean;
}) {
  return (
    <LesemarkeBanner
      key={einsatzId}
      einsatzId={einsatzId}
      form={form}
      ohneSystem={ohneSystem}
      onZurMarke={onZurMarke}
    />
  );
}

function LesemarkeBanner({
  einsatzId,
  form,
  ohneSystem,
  onZurMarke,
}: {
  einsatzId: number;
  form: 'banner' | 'linie';
  ohneSystem: boolean;
  onZurMarke?: () => boolean;
}) {
  const { konventionen } = useAnzeigeKonventionen();
  const { token, rollen } = useRollen();
  const navigate = useNavigate();

  const query = useEtbLesemarke(einsatzId, ohneSystem);
  const markieren = useEtbLesemarkeSetzen(einsatzId, ohneSystem);

  const marke = query.data;
  if (marke == null) return null;
  const text =
    form === 'linie' ? lesemarkeLinie(marke, konventionen) : lesemarkeText(marke, konventionen);
  const bis = marke.hoechste_lfd_nr;
  if (text == null || bis == null) return null;
  const markeNr = marke.gesichtet_lfd_nr;

  async function zurMarke(nr: number) {
    const ziel = await findMarkeEintrag(einsatzId, nr);
    if (ziel != null) navigate(etbPfad(einsatzId, { eintrag: ziel }));
  }

  const fehler = markieren.error != null && (
    <div style={{ padding: token.paddingXS, borderBlockEnd: `1px solid ${rollen.bannerLinie}` }}>
      <SpeicherFehler
        fehler={markieren.error}
        titel="Nicht als gesichtet markiert"
        fallback="Markieren fehlgeschlagen"
      />
    </div>
  );
  const banner = (
    <Sammelbanner
      aktion={{
        label: 'alle als gesichtet markieren',
        // Riegel gegen den Doppelklick: der Knopf des Banners kennt kein `loading`.
        onKlick: () => {
          if (!markieren.isPending) markieren.mutate(bis);
        },
      }}
      // Im Rahmen der Zeitachse: nur Trennlinien, der Rahmen trägt den Rest.
      style={{
        border: 'none',
        borderBlockEnd: `1px solid ${rollen.bannerLinie}`,
        ...(form === 'linie' ? { borderBlockStart: `1px solid ${rollen.bannerLinie}` } : {}),
      }}
    >
      {text}
      {form === 'banner' && markeNr != null && (
        <>
          {' · '}
          <Button
            type="link"
            onClick={() => {
              if (!onZurMarke?.()) void zurMarke(markeNr);
            }}
            style={{ paddingInline: 0 }}
          >
            Zur Marke springen
          </Button>
        </>
      )}
    </Sammelbanner>
  );

  if (form === 'linie') {
    return (
      <li data-lfh="etb-lesemarke" style={{ listStyle: 'none' }}>
        {banner}
        {fehler}
      </li>
    );
  }
  return (
    <>
      {banner}
      {fehler}
    </>
  );
}
