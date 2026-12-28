import { isNichtGeladen } from '../api/abrufZustand';
import { App, Button, Checkbox, Flex, Modal } from 'antd';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { PaneelZustand, Stapel, Textstufe, monoStil, useRollen } from '../components/instrument';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { anzahl } from '../anzeige/anzahl';
import { globalKeys } from '../api/queryKeys';
import type { PasskeyAnzeige, PasskeysEntfernt } from '../api/types';

interface PasskeyListeProps {
  /** Benennt den Ladezustand für Vorlesende. Vorgabe „Passkeys“. */
  titel?: string;
  queryKey: QueryKey;
  laden: () => Promise<PasskeyAnzeige[]>;
  /** Entfernt einen Passkey; `endSessions` beendet dabei Anmeldungen (welche, sagt `beendenText`). */
  entferne: (id: number, endSessions: boolean) => Promise<PasskeysEntfernt>;
  /** Entfernt alle Passkeys des Kontos (Admin); „Alle entfernen“ steht ab zwei Passkeys. */
  entferneAlle?: (endSessions: boolean) => Promise<PasskeysEntfernt>;
  /**
   * Aufschrift des Häkchens. Vorgabe „Auch alle anderen Anmeldungen beenden“ (Profil: die eigene
   * bleibt); der Admin beendet alle Anmeldungen der Person und sagt das.
   */
  beendenText?: string;
}

/** „2 Passkeys entfernt · 3 Anmeldungen beendet“; ohne beendete Anmeldung nur der erste Teil. */
function entferntText({ passkeys_removed, sessions_ended }: PasskeysEntfernt): string {
  const entfernt = `${anzahl(passkeys_removed, 'Passkey', 'Passkeys')} entfernt`;
  return sessions_ended > 0
    ? `${entfernt} · ${anzahl(sessions_ended, 'Anmeldung', 'Anmeldungen')} beendet`
    : entfernt;
}

/** Was die Rückfrage entfernen soll. */
type Ziel = { art: 'eine'; id: number; name: string } | { art: 'alle' };

/**
 * Passkeys eines Kontos mit Entfernen (LLH-2174), nach dem Muster von `SitzungsListe`. Eine Zeile
 * nennt Bezeichnung, „angelegt am“ und „zuletzt benutzt“ oder „noch nie benutzt“.
 *
 * Anders als bei den Sitzungen **fragt das Entfernen nach**: ein entfernter Passkey ist
 * unumkehrbar, der Rückweg ist ein neuer Passkey mit bestätigter Anmeldung. Die Rückfrage trägt
 * das vorab gesetzte Häkchen „Auch alle anderen Anmeldungen beenden“ (Aufschrift über
 * `beendenText`), Muster des TOTP-Reset-Dialogs (`BenutzerPage`): Abbrechen, Kreuz und Escape sind
 * gesperrt, solange die Anfrage läuft, die Maske schließt nie; eine Ablehnung (etwa
 * `letzter_passkey_unter_pflicht`) steht im Dialog, der offen bleibt. Die Meldung danach nennt,
 * was die Antwort zählt.
 */
export default function PasskeyListe({
  titel = 'Passkeys',
  queryKey,
  laden,
  entferne,
  entferneAlle,
  beendenText = 'Auch alle anderen Anmeldungen beenden',
}: PasskeyListeProps) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token } = useRollen();
  const { zeitpunkt } = useAnzeigeKonventionen();
  const abfrage = useQuery({ queryKey, queryFn: laden });
  const [ziel, setZiel] = useState<Ziel | null>(null);
  // Vorab gesetzt: ein verlorener Passkey soll die Sitzungen auf dem verlorenen Gerät mitnehmen.
  const [endSessions, setEndSessions] = useState(true);

  const entfernen = useMutation({
    mutationFn: ({ ziel: z, beenden }: { ziel: Ziel; beenden: boolean }) =>
      z.art === 'eine' ? entferne(z.id, beenden) : entferneAlle!(beenden),
    onSuccess: (antwort) => {
      message.success(entferntText(antwort));
      setZiel(null);
    },
    onSettled: (_antwort, _fehler, { beenden }) => {
      // Beide Fächer (eigene und fremde) unter einem Prefix; beendete Anmeldungen verschwinden
      // auch aus der Sitzungsliste.
      void qc.invalidateQueries({ queryKey: globalKeys.passkeys() });
      if (beenden) void qc.invalidateQueries({ queryKey: globalKeys.sitzungen() });
    },
  });

  const passkeys = abfrage.data ?? [];
  const zustand = isNichtGeladen(abfrage)
    ? 'fehler'
    : abfrage.isPending
      ? 'laden'
      : passkeys.length === 0
        ? 'leer'
        : 'daten';

  function fragen(z: Ziel) {
    entfernen.reset();
    setEndSessions(true);
    setZiel(z);
  }

  return (
    <PaneelZustand
      zustand={zustand}
      titel={titel}
      leerText="Noch kein Passkey angelegt"
      onNeuladen={() => void abfrage.refetch()}
    >
      <Flex vertical gap={token.marginSM} data-lfh="passkeyliste">
        {passkeys.map((p) => {
          const name = p.label ?? 'Ohne Bezeichnung';
          return (
            <Flex
              key={p.id}
              data-lfh="passkey"
              justify="space-between"
              align="center"
              gap={token.marginSM}
              wrap
              style={{ paddingBlock: token.paddingXXS }}
            >
              <Stapel abstand="xxs">
                <span style={{ fontWeight: 600 }}>{name}</span>
                <Textstufe stufe="textKlein" ton="text2">
                  angelegt am{' '}
                  <span style={monoStil(token.fontSizeSM)}>{zeitpunkt(p.created_at)}</span>
                  {' · '}
                  {p.last_used_at ? (
                    <>
                      zuletzt benutzt{' '}
                      <span style={monoStil(token.fontSizeSM)}>{zeitpunkt(p.last_used_at)}</span>
                    </>
                  ) : (
                    'noch nie benutzt'
                  )}
                </Textstufe>
              </Stapel>
              <Button
                danger
                aria-label={`Passkey ${name} entfernen`}
                onClick={() => fragen({ art: 'eine', id: p.id, name })}
              >
                Entfernen
              </Button>
            </Flex>
          );
        })}
        {/* Erst ab zwei: bei einem steht sein eigener Knopf schon in der Zeile. */}
        {entferneAlle && passkeys.length > 1 ? (
          <div>
            <Button danger onClick={() => fragen({ art: 'alle' })}>
              Alle entfernen
            </Button>
          </div>
        ) : null}
      </Flex>

      {/* Rückfrage im Dialog. Abbrechen, Kreuz und Escape sind gesperrt, solange gesendet wird:
          sonst käme eine Ablehnung unsichtbar an (LFH-1077). Die Maske schließt nie. */}
      <Modal
        open={ziel !== null}
        title={
          ziel?.art === 'eine' ? `Passkey „${ziel.name}“ entfernen?` : 'Alle Passkeys entfernen?'
        }
        okText="Entfernen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: entfernen.isPending }}
        cancelButtonProps={{ disabled: entfernen.isPending }}
        closable={entfernen.isPending ? { disabled: true } : true}
        // Die Rückfrage trägt ein Häkchen: ein Tipp daneben verwürfe die Wahl (LLH-2010).
        mask={{ closable: false }}
        keyboard={!entfernen.isPending}
        onOk={() => ziel && entfernen.mutate({ ziel, beenden: endSessions })}
        onCancel={() => {
          if (entfernen.isPending) return;
          entfernen.reset();
          setZiel(null);
        }}
        destroyOnHidden
      >
        <Stapel abstand="md">
          <p style={{ margin: 0 }}>
            Das Entfernen lässt sich nicht rückgängig machen. Ein neuer Passkey braucht eine
            bestätigte Anmeldung.
          </p>
          <Checkbox
            checked={endSessions}
            disabled={entfernen.isPending}
            onChange={(e) => setEndSessions(e.target.checked)}
          >
            {beendenText}
          </Checkbox>
          <SpeicherFehler fehler={entfernen.error} titel="Nicht entfernt" />
        </Stapel>
      </Modal>
    </PaneelZustand>
  );
}
