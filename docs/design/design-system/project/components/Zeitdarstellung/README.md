# Zeitdarstellung (taktisch und Datum mit Uhrzeit)

**Zeitdarstellung**: eine
Zeit für Menschen formatiert nur `anzeige/zeitDarstellung.ts`, in drei Rollen — `zeitpunkt`
(`101430okt26` bzw. `10.10.26 14:30`), `zeitKurz` (heute `1430`, sonst `091430` bzw. `14:30` /
`09.10. 14:30`) und `uhrzeit` (`1430` bzw. `14:30`, nur wo der Tag aus dem Zusammenhang folgt);
in Komponenten über `ZeitAnzeige rolle=…` oder die gebundenen Rollen aus
`useAnzeigeKonventionen()`. Die volle DTG schreibt Monat klein ohne Umlaut und das Jahr
zweistellig (FwDV/DV 810, Ausgabe 2018, Teil I 5.1.1.12). Die Darstellung (`taktisch`,
Vorgabe, oder `datum_uhrzeit`) steht in den Konventionen; wirksam ist Gerät vor Einsatz vor
Organisation vor Vorgabe (`wirksameZeitdarstellung`), die Gerätewahl liegt in
`anzeige/zeitDarstellungStore.ts` (Profil „Darstellung auf diesem Gerät“, Sprungpalette).
**Der Druck nimmt nie die Gerätewahl:** die Provider in `AnzeigeKonventionenContext.tsx` lassen
sie unter `useDruckModus` weg. **Schreibweise eines Ausdrucks** (Baustein
`anzeige/SchreibweiseWahl.tsx`, Typ `anzeige/schreibweise.ts`): eine Druckansicht mit eigener
Route steht in `components/druck/DruckVorschau` (Wahl in der Adresse `?schreibweise=` am Winkel
von `DruckKnopf`, damit der Seitenkopf einzeilig bleibt; Vorschau = Papier über
`DruckKonventionen`); der Druck an Ort und Stelle wählt am Pfeil von `DruckKnopf` bzw.
an den Abwandlungen des Nebenwegs aus `useDruckNebenwege` (`drucken(wahl)`, Wert in
`components/druck/druckSchreibweise.ts`, nur unter `useDruckModus`). Was als fertiges Bild nach
außen geht (Lageplan, Fernmeldeskizze), rendert unter `DruckKonventionen` mit der Wahl. Kein
`.format('…')` und kein `formatiere(…, '…')` mit `HH`/`mm`/`DD`/`YYYY` außerhalb von `anzeige/zeitDarstellung.ts`
(Maschinenformate ab `YYYY-MM-DD` ausgenommen); Wächter `anzeige/zeitDarstellung.guard.test.ts`,
Schuldmenge `OFFEN` leer, auch für die Bausteine in `anzeige/` neben dem Kern. Titelvorschlag und Startinhalt eines Lagevortrags werden
gespeichert und nehmen `konventionenOhneGeraet` (Einsatz vor Organisation, ohne Gerätewahl, wie
Druck). **Servertexte** (automatischer ETB-Eintrag, Detailzeile einer Benachrichtigung)
schreibt der Server in der Schreibweise des Einsatzes und legt die Stellen seiner Zeiten bei
(`zeitstellen`, `detail_zeitstellen`; Server `crates/lifeline-fachmodule/src/zeitstellen.rs`); am Schirm stehen sie über
`serverText(text, stellen)` aus `useAnzeigeKonventionen()` (`anzeige/serverText.ts`), im Druck
ebenso in der Schreibweise des Ausdrucks. Ein Eingabefeld und die Zeitraum-Beschriftung zeigen ihren Wert
in der wirksamen Darstellung wie jede Zeit daneben; der Parser liest jede Form.
Nebenformen im Kern:
`datum`/`kalendertag` (Tag ohne Uhrzeit, `10okt26` bzw. `10.10.26`), `uhrzeitOhneDatum`
(Wanduhrzeit `HH:MM` ohne Tag: Verpflegungsplan, Wechselzeiten), `tagUndUhrzeit` (Anfang eines
Zeitraums), `zeitraumVonBis` (Beginn und Ende, etwa einer Vorplanung: Beginn immer als „Zeitpunkt“, das Ende im selben Monat mit Tag und Uhrzeit, über eine Monatsgrenze auch als „Zeitpunkt“; `ueberMonatsgrenze` sagt, ob Tag und Uhrzeit innerhalb reichen), `leereUhrzeit` (Lücke in
Ziffernbreite); „heute“ einer Nebenzeit (Nachtrag, Übergabe,
Zeitraumende) über das `jetzt` von `zeitKurz`.

Quelle: `frontend/src/anzeige/zeitDarstellung.ts` im Repo `rubenvitt/lifeline-hub`. Die Vorschau ist aus
dem echten Baustein gerendert, mit dem antd-Theme der App, Nacht und Tag, Dichte `kompakt`.
