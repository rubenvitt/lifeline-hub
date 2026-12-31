import { App, Button, Form } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { isVeraltet } from '../api/client';
import { registrierAnzeige, type TransportEingabe } from '../api/einsatzPerson';
import { ZIELKLINIK_MAX } from '../api/eingabegrenzen';
import { einsatzKeys } from '../api/queryKeys';
import type { Person } from '../api/types';
import Datensicht, { spaltenFuer } from '../components/Datensicht';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Textstufe, useRollen } from '../components/instrument';
import StammdatenFeld from '../components/StammdatenFeld';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { nichtGeladen } from '../offline/lagebildKuerzung';
import { NichtGeladenZelle } from '../offline/NichtGeladen';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';
import { personDetailPfad } from '../routing/deeplinks';
import { useKrankenhausQuelle } from '../stammdaten/vorschlagsquellen';
import { anmeldeKlartext, anmeldeliste, rettungsmittelKurz, zielEingabe } from './anmeldeliste';
import { GESCHLECHT_KURZ } from './personBefehl';
import { useSavePersonEintrag } from './personEintragSpeichern';
import { useTransportSenden } from './useTransportSenden';
import { PzcCode, usePersonPzc } from './PzcAnzeige';

/**
 * Ansicht „Anmeldung“ der Betroffenenliste (LLH-2552, Entwurf
 * `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 4): die
 * Patienten mit Transportstand und ohne Verbleib in der Folge, in der sie die Leitstelle hören
 * soll (`anmeldeliste.ts`). Je Zeile in Vorlesereihenfolge Nr., PZC, Klartext, Geschlecht,
 * Rettungsmittel und Zielklinik; „Ziel eintragen“ hält die Antwort der Leitstelle als Zielklinik
 * am Transportstand fest. Eine Zeile mit Zielklinik ist angemeldet, eine mit Verbleib verschwindet.
 *
 * Statusfilter, „Nur Lücken“ und „Abgeschlossene“ der Seite gelten wie in den übrigen Ansichten:
 * die Seite reicht ihre Menge herein, die Ansicht wählt daraus die Wartenden.
 */
export default function AnmeldeAnsicht({
  einsatzId,
  personen,
  darfSchreiben,
  ladend,
  onPersonKlick,
}: {
  einsatzId: number;
  /** Die Menge der Seite nach Statusfilter und Schaltern. */
  personen: readonly Person[];
  /** Schreibrecht im Einsatz (Modul Personen): ohne es bleibt die Zielklinik Anzeige. */
  darfSchreiben: boolean;
  ladend: boolean;
  onPersonKlick: (p: Person) => void;
}) {
  const [zielFuer, setZielFuer] = useState<Person | null>(null);
  const zeilen = useMemo(() => anmeldeliste(personen), [personen]);
  const spalten = useMemo(
    () =>
      spaltenFuer<Person>()([
        {
          title: 'Nr.',
          key: 'reg',
          width: 76,
          immerSichtbar: true,
          zahl: true,
          render: (_, p) => (
            <span style={{ whiteSpace: 'nowrap' }}>{registrierAnzeige(p.registrier_nr)}</span>
          ),
        },
        {
          title: 'PZC',
          key: 'pzc',
          width: 112,
          render: (_, p) => <PzcZelle p={p} />,
        },
        {
          title: 'Klartext',
          key: 'klartext',
          mindestBreite: 140,
          render: (_, p) => <KlartextZelle p={p} />,
        },
        {
          title: 'Geschl.',
          key: 'geschlecht',
          width: 96,
          render: (_, p) => <Text>{p.geschlecht ? GESCHLECHT_KURZ[p.geschlecht] : null}</Text>,
        },
        {
          title: 'Rettungsmittel',
          key: 'rettungsmittel',
          width: 140,
          render: (_, p) => <Text>{rettungsmittelKurz(p)}</Text>,
        },
        {
          title: 'Zielklinik',
          key: 'zielklinik',
          width: 200,
          render: (_, p) => (
            <ZielklinikZelle p={p} onZiel={darfSchreiben ? setZielFuer : undefined} />
          ),
        },
      ]),
    [darfSchreiben],
  );

  return (
    <>
      <Datensicht
        bezeichnung="Anmeldung"
        spalten={spalten}
        daten={zeilen}
        zeilenSchluessel="id"
        ladend={ladend}
        leerText="Niemand wartet auf Transport"
        mehrzahl="Patienten"
        onZeileKlick={onPersonKlick}
        // Der Dialog hält Menge und Folge: eine eingetragene Zielklinik schiebt keine Zeile weg.
        halten={zielFuer != null}
        karte={{
          art: 'plan',
          titel: { spalte: 'reg', ziel: (p) => personDetailPfad(einsatzId, p.id) },
          sekundaer: ['pzc', 'klartext', 'zielklinik'],
        }}
      />
      {zielFuer && (
        <ZielklinikModal
          key={zielFuer.id}
          einsatzId={einsatzId}
          person={zielFuer}
          onSchliessen={() => setZielFuer(null)}
        />
      )}
    </>
  );
}

/** Text der Stufe `textKlein`; leer ein Strich in der schwachen Textfarbe. */
function Text({ children }: { children: string | null }) {
  const { rollen } = useRollen();
  if (!children) return <span style={{ color: rollen.schwach }}>—</span>;
  return (
    <Textstufe stufe="textKlein" ton="text2">
      {children}
    </Textstufe>
  );
}

/** Der Code in Mono; eine fehlende Gruppe als Strich, das Wort dazu im Klartext. */
function PzcZelle({ p }: { p: Person }) {
  const { rollen } = useRollen();
  const pzc = usePersonPzc(p);
  if (nichtGeladen(p, 'transport_pzc_indikation')) return <NichtGeladenZelle />;
  if (!pzc) return <span style={{ color: rollen.schwach }}>—</span>;
  return <PzcCode anzeige={pzc} ohneKuerzel />;
}

function KlartextZelle({ p }: { p: Person }) {
  const pzc = usePersonPzc(p);
  if (nichtGeladen(p, 'transport_pzc_indikation')) return <NichtGeladenZelle />;
  return (
    <span data-lfh="anmeldung-klartext">
      <Text>{anmeldeKlartext(pzc)}</Text>
    </span>
  );
}

/**
 * Die Zielklinik, mit Schreibrecht dazu „Ziel eintragen“ bzw. „Ziel ändern“. Ohne den PZC auf der
 * Platte (Start ohne Netz) gibt es keinen vollen Stand zu senden: dann bleibt die Zelle Anzeige.
 */
function ZielklinikZelle({ p, onZiel }: { p: Person; onZiel?: (p: Person) => void }) {
  const { token } = useRollen();
  const klinik = p.transport_zielklinik ?? null;
  const bedienbar = onZiel != null && !nichtGeladen(p, 'transport_pzc_indikation');
  const anzeige = (
    <span data-lfh="anmeldung-zielklinik">
      <Text>{klinik}</Text>
    </span>
  );
  if (!bedienbar) return anzeige;
  const etikett = klinik ? 'Ziel ändern' : 'Ziel eintragen';
  return (
    <span
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        columnGap: token.marginSM,
      }}
    >
      {klinik && anzeige}
      <Button
        type="link"
        aria-label={`${etikett} für ${registrierAnzeige(p.registrier_nr)}`}
        // Der Klick gehört der Zelle, sonst öffnete die Zeile die Detailseite.
        onClick={(e) => {
          e.stopPropagation();
          onZiel(p);
        }}
        style={{ paddingInline: 0 }}
      >
        {etikett}
      </Button>
    </span>
  );
}

interface ZielWerte {
  zielklinik?: string;
}

/**
 * „Ziel eintragen“: die Zielklinik aus den Krankenhäusern des Katalogs (passende Fachrichtung
 * oben) oder als Text; leer hebt die Zuweisung auf. Gesendet wird ein voller Transportstand aus
 * dem Cache der Liste beim Öffnen (`zielEingabe`, mit ihm als `erwartet`) über den einen
 * Schreibweg, ohne Netz vorgemerkt.
 */
function ZielklinikModal({
  einsatzId,
  person,
  onSchliessen,
}: {
  einsatzId: number;
  person: Person;
  onSchliessen: () => void;
}) {
  const [form] = Form.useForm<ZielWerte>();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const save = useSavePersonEintrag();
  const krankenhaeuser = useKrankenhausQuelle(einsatzId, person.transport_fachrichtung, true);
  const quellen = useMemo(
    () => (krankenhaeuser.eintraege.length > 0 ? [krankenhaeuser] : []),
    [krankenhaeuser],
  );
  const kennung = registrierAnzeige(person.registrier_nr);
  // Der Stand beim Öffnen (LLH-2744): eine Angabe, die die Akte inzwischen geändert hat, übernimmt
  // der Server; eine fremde Zielklinik fragt „Zwischenzeitlich geändert“.
  const [beimOeffnen] = useState(() => person);
  const vorher = beimOeffnen.transport_zielklinik ?? null;
  const mutation = useMutation({
    // Merkt ohne Netz vor (`frontend/src/offline/AGENTS.md`, „Schreiben ohne Netz“).
    networkMode: 'always',
    mutationFn: (eingabe: TransportEingabe) => save(einsatzId, person, 'transport', eingabe),
    onSuccess: (ergebnis) => {
      if (ergebnis.zustand === 'gesendet') {
        void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
        void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, person.id) });
        return;
      }
      const grund = ergebnis.zustand === 'vorgemerkt' ? ergebnis.grund : 'offline';
      void message.warning(vorgemerktText(grund, `Zielklinik ${kennung}`), vorgemerktDauer(grund));
    },
  });
  const senden = useTransportSenden(einsatzId, person.id, mutation.mutateAsync);
  return (
    <ErfassungsModal<ZielWerte>
      offen
      titel={`${vorher ? 'Ziel ändern' : 'Ziel eintragen'} — ${kennung}`}
      form={form}
      initialValues={{ zielklinik: vorher ?? undefined }}
      erfassenText={vorher ? 'Speichern' : 'Eintragen'}
      laeuft={mutation.isPending}
      onErfassen={(w) => senden(zielEingabe(beimOeffnen, w.zielklinik))}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld label="Zielklinik" name="zielklinik">
        <StammdatenFeld
          nurText
          placeholder="z. B. Krankenhaus"
          quellen={quellen}
          maxLength={ZIELKLINIK_MAX}
        />
      </Feld>
      {/* Den Sperrkonflikt trägt die Rückfrage „Zwischenzeitlich geändert“, nicht das Formular. */}
      <SpeicherFehler
        fehler={isVeraltet(mutation.error) ? null : mutation.error}
        titel="Zielklinik nicht gespeichert"
      />
    </ErfassungsModal>
  );
}
