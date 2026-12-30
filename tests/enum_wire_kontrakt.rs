//! LFH-120/312: Guard — Serde-Wire == `as_str()` bzw. == gepinntes Literal für **jede**
//! Variante **jedes** union-relevanten Domänen-Enums. Schützt die generierten utoipa-Unions
//! vor stiller Fehlgenerierung.
//!
//! LFH-312 hebt den Guard von handaufgezählten Varianten auf **erzwungene Vollständigkeit**,
//! auf zwei Ebenen:
//!
//! 1. **Je Enum**: die Makros [`enum_wire_as_str!`] / [`enum_wire!`] bauen aus der Variantenliste
//!    zusätzlich einen exhaustiven `match`. Eine neue Variante, die hier nicht nachgetragen wird,
//!    bricht den **Build** (`error[E0004] non-exhaustive patterns`) statt still ungepinnt zu
//!    bleiben. Das trägt nur, weil alle gelisteten Enums feldlos und keins `#[non_exhaustive]`
//!    ist (`tests/` ist ein eigener Crate — bei `#[non_exhaustive]` wäre der `match` von außen
//!    nicht exhaustiv prüfbar).
//! 2. **Über alle Enums**: [`jedes_toschema_enum_ist_gepinnt`] vergleicht die
//!    `ToSchema`-Registrierungen aus `src/api_doc.rs` gegen die Makro-Argumentbereiche dieser
//!    Datei. Ein neu registriertes Enum ohne Block hier bricht den Test.
//!
//! Deshalb tragen die Makro-Invokationen **voll qualifizierte Pfade** und es gibt **keinen
//! `use`-Block**: ein Inventar-Guard, der bloß den Namen sucht, wäre sonst schon vom Import
//! befriedigt worden (ungenutzte Importe sind hier nur eine Warnung, kein Fehler). Nebenbei
//! löst das die Namenskollision `schaden::AbschlussGrund` vs. `tier::AbschlussGrund` ohne Alias.
//!
//! Seit `wire_enum!` (`crates/lifeline-kern/src/wire_enum.rs`) lesen Serde-Rename, `as_str()` und `parse()` eines
//! so gebauten Enums dasselbe Literal; Wire == `as_str()` gilt dort per Bau. Die Datei trägt
//! deshalb vor allem die Vollständigkeit (beide Ebenen oben), die Literal-Pins in `enum_wire!`
//! und den Vergleich für die handgeschriebenen Enums. Wo ein Enum schon per `enum_wire!`
//! gegen Literale gepinnt ist, steht kein zweiter `enum_wire_as_str!`-Block mehr daneben.
//!
//! Werkzeugwahl (LFH-312): `macro_rules!` mit eingebettetem exhaustivem `match` — dep-frei,
//! ohne Produktivcode-Änderung, gesamter Zwang in dieser einen Testdatei. `strum::EnumIter`
//! wäre eine neue direkte Dependency (heute nur transitiv via `croner`) samt
//! `scripts/check-deps.sh`-Exposure und `#[derive]` an 62 Produktiv-Enums; ein handgepflegtes
//! `const ALLE` je Enum (Muster `crates/lifeline-einsatz/src/live/mod.rs`) erzwingt nichts, weil es selbst vergessen
//! werden kann.

/// Enums **mit** `as_str()`: prüft `serde`-Wire == `as_str()` je Variante und erzwingt per
/// eingebettetem `match`, dass die Variantenliste vollständig ist.
///
/// Bewusst **kein** handkopiertes Wire-Literal je Variante: `as_str()` ist hier die zweite,
/// unabhängige Quelle — ein Literal wäre bloß dessen Duplikat.
macro_rules! enum_wire_as_str {
    ($ty:path { $($var:ident),+ $(,)? }) => {{
        // Vollständigkeitszwang: fehlt eine Variante, bricht der Build mit E0004.
        #[allow(dead_code)]
        fn _exhaustiv(v: &$ty) {
            match v { $(<$ty>::$var => ()),+ }
        }
        $(assert_eq!(
            serde_json::to_value(<$ty>::$var).unwrap(),
            serde_json::json!(<$ty>::$var.as_str()),
            concat!(
                "Serde-Wire != as_str() für ", stringify!($ty), "::", stringify!($var),
                " — utoipa-Union würde still falsch generieren",
            ),
        );)+
    }};
}

/// Enums **ohne** `as_str()` (Orphan-Union-Schema-Anker): prüft `serde`-Wire gegen ein
/// handgepinntes Literal — aus der Mapping-Tabelle kopiert, **nicht** aus dem Variantennamen
/// abgeleitet, damit ein falscher `rename` hart auffällt. Vollständigkeitszwang wie oben.
///
/// Zweite Form `… } in <PFAD>::ALLE)`: zusätzlich wird belegt, dass jede Variante in dem
/// handgepflegten `ALLE`-Slice steht **und** dass `ALLE` genau so viele Einträge hat wie
/// Varianten gelistet sind (fängt zusätzlich eine Dublette in `ALLE`). Gebraucht für
/// `LiveEvent`, dessen `ALLE` die Iterationsbasis der SSE-Gate-Tests in `crates/lifeline-einsatz/src/live/mod.rs` ist:
/// eine dort vergessene Variante liefe ungegatet an der Modul-Registry vorbei.
macro_rules! enum_wire {
    ($ty:path { $($var:ident => $wire:expr),+ $(,)? } in $alle:path) => {{
        enum_wire!($ty { $($var => $wire),+ });
        $(assert!(
            $alle.contains(&<$ty>::$var),
            concat!(stringify!($ty), "::", stringify!($var), " fehlt in ", stringify!($alle)),
        );)+
        assert_eq!(
            $alle.len(),
            [$(stringify!($var)),+].len(),
            concat!(stringify!($alle), " hat eine andere Länge als die gepinnte Variantenliste — Dublette?"),
        );
    }};
    ($ty:path { $($var:ident => $wire:expr),+ $(,)? }) => {{
        // Vollständigkeitszwang: fehlt eine Variante, bricht der Build mit E0004.
        #[allow(dead_code)]
        fn _exhaustiv(v: &$ty) {
            match v { $(<$ty>::$var => ()),+ }
        }
        $(assert_eq!(
            serde_json::to_value(<$ty>::$var).unwrap(),
            serde_json::json!($wire),
            concat!("Wire falsch für ", stringify!($ty), "::", stringify!($var)),
        );)+
    }};
}

#[test]
fn serde_wire_gleich_as_str() {
    // uhs
    enum_wire_as_str!(lifeline_hub::uhs::UhsTyp {
        Patientenablage,
        Behandlungsplatz,
        Verletztensammelstelle,
        Sonstige,
    });
    enum_wire_as_str!(lifeline_hub::vorlagendokument::anlage::AnlageArt {
        Fernmeldeskizze,
        Lageplan
    });
    enum_wire_as_str!(lifeline_hub::uhs::UhsStatus {
        Geplant,
        Aktiv,
        Aufgeloest,
    });
    enum_wire_as_str!(lifeline_hub::uhs::PlatzTyp {
        Wartebereich,
        Behandlungsplatz,
        Bett,
        Intensivplatz,
        Trage,
        TransportBereitstellung,
        Sonstige,
    });
    enum_wire_as_str!(lifeline_hub::uhs::Verfuegbarkeit {
        Frei,
        Defekt,
        Aufbereitung,
        Gesperrt,
        Reserviert,
    });
    enum_wire_as_str!(lifeline_hub::uhs::BelegungsArt {
        Eintritt,
        Wechsel,
        Austritt,
    });

    // person
    enum_wire_as_str!(lifeline_hub::person::PersonStatus {
        Erfasst,
        Vermisst,
        Betroffen,
        Verstorben,
        Abgemeldet,
    });
    enum_wire_as_str!(lifeline_hub::person::Geschlecht {
        Maennlich,
        Weiblich,
        Divers,
        Unbekannt,
    });
    enum_wire_as_str!(lifeline_hub::person::Sichtungskategorie {
        Sk1,
        Sk2,
        Sk3,
        Sk4,
        Tot,
        Unverletzt,
    });
    enum_wire_as_str!(lifeline_hub::person::VerbleibArt {
        Transport,
        Entlassung,
        VorOrt,
        Verstorben,
        Notunterkunft,
    });
    enum_wire_as_str!(lifeline_hub::person::VerbleibStatus {
        Angemeldet,
        Abtransportiert,
        Uebergeben,
    });
    // Übergabe und Versorgungszustand (LLH-1332, Spec `patienten-uebergabe`)
    enum_wire_as_str!(lifeline_hub::person::TransportDurch { Fremd, Eigen });
    enum_wire_as_str!(lifeline_hub::person::EntlassenAn {
        Selbst,
        Begleitung,
        Sorgeberechtigte,
        Polizei
    });
    enum_wire_as_str!(lifeline_hub::person::GegenRat {
        Behandlung,
        Transport
    });
    enum_wire_as_str!(lifeline_hub::person::Unterschrift {
        LiegtVor,
        Verweigert
    });
    enum_wire_as_str!(lifeline_hub::person::Versorgung {
        Offen,
        Unterwegs,
        Abgeschlossen,
    });
    enum_wire_as_str!(lifeline_hub::person::AbgleichStatus {
        Verdacht,
        Bestaetigt,
        Verworfen,
    });
    // Anlass der Hilfeleistung (LLH-1566)
    enum_wire!(lifeline_hub::person::anlass_repo::PersonAnlass {
        Verletzung => "verletzung",
        Internistisch => "internistisch",
        Neurologisch => "neurologisch",
        Intoxikation => "intoxikation",
        HitzeKaelte => "hitze_kaelte",
        Allergie => "allergie",
        Psychisch => "psychisch",
        Sonstiges => "sonstiges",
    });
    // Transport (LLH-1325, Spec `personen-transport`)
    enum_wire!(lifeline_hub::person::transport_repo::TransportPrioritaet {
        Sofort => "sofort",
        Dringlich => "dringlich",
        Normal => "normal",
    });
    enum_wire!(lifeline_hub::person::transport_repo::TransportArt {
        Liegend => "liegend",
        Sitzend => "sitzend",
        MitNotarzt => "mit_notarzt",
    });
    enum_wire!(lifeline_hub::person::transport_repo::Fachrichtung {
        Unfallchirurgie => "unfallchirurgie",
        Verbrennung => "verbrennung",
        Kinder => "kinder",
        Neuro => "neuro",
        Innere => "innere",
        Geburtshilfe => "geburtshilfe",
        Psychiatrie => "psychiatrie",
        Sonstige => "sonstige",
    });
    // Maßnahmen (LLH-1324, Spec `personen-massnahmen`; die vier letzten aus LLH-1572)
    enum_wire!(lifeline_hub::person::massnahme_repo::MassnahmeArt {
        Blutstillung => "blutstillung",
        Zugang => "zugang",
        Infusion => "infusion",
        Sauerstoff => "sauerstoff",
        Atemweg => "atemweg",
        Analgesie => "analgesie",
        Immobilisation => "immobilisation",
        Waermeerhalt => "waermeerhalt",
        Dekontamination => "dekontamination",
        Wundversorgung => "wundversorgung",
        Kuehlung => "kuehlung",
        Lagerung => "lagerung",
        BetreuungGespraech => "betreuung_gespraech",
    });
    // Verletzungen (LLH-1113, Spec `personen-verletzungen`)
    enum_wire!(lifeline_hub::person::verletzung_repo::VerletzungAnsicht {
        Vorn => "vorn",
        Hinten => "hinten",
    });
    enum_wire!(lifeline_hub::person::verletzung_repo::KoerperRegion {
        Kopf => "kopf",
        Gesicht => "gesicht",
        Hals => "hals",
        Thorax => "thorax",
        Abdomen => "abdomen",
        Becken => "becken",
        Ruecken => "ruecken",
        Wirbelsaeule => "wirbelsaeule",
        Gesaess => "gesaess",
        OberarmL => "oberarm_l",
        OberarmR => "oberarm_r",
        UnterarmL => "unterarm_l",
        UnterarmR => "unterarm_r",
        HandL => "hand_l",
        HandR => "hand_r",
        OberschenkelL => "oberschenkel_l",
        OberschenkelR => "oberschenkel_r",
        UnterschenkelL => "unterschenkel_l",
        UnterschenkelR => "unterschenkel_r",
        FussL => "fuss_l",
        FussR => "fuss_r",
    });
    enum_wire!(lifeline_hub::person::verletzung_repo::VerletzungArt {
        WundeBlutung => "wunde_blutung",
        FrakturVerdacht => "fraktur_verdacht",
        Verbrennung => "verbrennung",
        PrellungSchwellung => "prellung_schwellung",
        Amputation => "amputation",
        Schmerz => "schmerz",
        Sonstige => "sonstige",
    });
    enum_wire!(lifeline_hub::person::verletzung_repo::VerletzungSchwere {
        Leicht => "leicht",
        Mittel => "mittel",
        Schwer => "schwer",
    });

    // schaden
    enum_wire_as_str!(lifeline_hub::schaden::SchadenStatus {
        Offen,
        Uebergeben,
        Abgeschlossen,
    });
    enum_wire_as_str!(lifeline_hub::schaden::SchadenTyp {
        Sachschaden,
        Verkehrshindernis,
        Infrastruktur,
        Umweltschaden,
        Tierkadaver,
        Sonstige,
    });
    enum_wire_as_str!(lifeline_hub::schaden::Ausmass {
        Gering,
        Mittel,
        Gross,
        Katastrophal,
    });
    enum_wire_as_str!(lifeline_hub::schaden::Schadensgrad {
        Angeschlagen,
        Teilzerstoert,
        Zerstoert,
    });
    // Namensgleich mit tier::AbschlussGrund — als PFAD sind das zwei getrennte Verpflichtungen.
    enum_wire_as_str!(lifeline_hub::schaden::AbschlussGrund {
        Behoben,
        KeinHandlungsbedarf,
        Abgewiesen,
    });

    // tier
    enum_wire_as_str!(lifeline_hub::tier::TierStatus {
        Aktiv,
        Vermisst,
        Abgeschlossen,
    });
    enum_wire_as_str!(lifeline_hub::tier::Spezies {
        Hund,
        Katze,
        Grosstier,
        Nutzgefluegel,
        Kleintier,
        Wildtier,
        Sonstige,
    });
    enum_wire_as_str!(lifeline_hub::tier::TierGeschlecht {
        Maennlich,
        Weiblich,
        Unbekannt,
    });
    enum_wire_as_str!(lifeline_hub::tier::AbschlussGrund {
        UebergabeHalter,
        UebergabeTierarzt,
        UebergabeTierheim,
        Verstorben,
        Freilauf,
        Sonstiges,
    });

    // material
    enum_wire_as_str!(lifeline_hub::material::MaterialArt {
        Geraet,
        Verbrauchsgut,
    });
    enum_wire_as_str!(lifeline_hub::material::MaterialStatus {
        Einsatzbereit,
        ImEinsatz,
        Defekt,
        Verbraucht,
        DesinfektionNoetig,
    });
    enum_wire_as_str!(lifeline_hub::material::bewegung::MaterialMovementKind { Issue, Return });

    // katalog
    enum_wire_as_str!(lifeline_hub::katalog::Betriebsart { Tmo, Dmo });
    enum_wire_as_str!(lifeline_hub::externe_stelle::ExterneStelleArt {
        Leitstelle,
        Polizei,
        Behoerde,
        Hilfsorganisation,
        Krankenhaus,
        Sonstige,
    });
    enum_wire_as_str!(lifeline_hub::ausgang::QuelleArt {
        Lagebericht,
        Befehl,
        Nachforderung,
    });
    enum_wire_as_str!(lifeline_hub::ausgang::VersandZustand {
        Wartet,
        Uebergeben,
        Zugestellt,
        Fehlgeschlagen,
    });
    enum_wire_as_str!(lifeline_hub::ausgang::AusgangFehler {
        Voruebergehend,
        Abgelehnt,
        Ungewiss,
        Ueberholt,
        AnbindungFehlt,
        AnbindungAngehalten,
        AnbindungFehler,
        ZuGross,
        Spiegel,
        NichtZugestellt,
        KeinZutritt,
        Verschluesselung,
    });
    enum_wire_as_str!(lifeline_hub::externe_stelle::KanalArt {
        Email,
        Fax,
        Matrix,
        Threema,
    });
    enum_wire_as_str!(lifeline_hub::einheit::EinheitStatusQuelle {
        Fahrzeuge,
        Gemischt,
        Hand,
        Ohne,
    });
    // LLH-1814: Art einer Kraft in der Kurzliste der Abschlussprüfung.
    enum_wire_as_str!(lifeline_hub::einsatz::abschluss::AbschlussKraftArt { Einheit, Fahrzeug });
    enum_wire_as_str!(lifeline_hub::katalog::StatusKategorie {
        Verfuegbar,
        Gebunden,
        NichtVerfuegbar,
    });

    // etb
    enum_wire_as_str!(lifeline_hub::etb::EtbTyp {
        Meldung,
        Anordnung,
        Lage,
        Entscheidung,
        System,
        Berichtigung,
    });
    enum_wire_as_str!(lifeline_hub::etb::MeldeWeg {
        Funk,
        Telefon,
        Persoenlich,
        Sonstige,
    });

    // bereitstellungsraum
    enum_wire_as_str!(lifeline_hub::bereitstellungsraum::BrStatus {
        Geplant,
        Aktiv,
        Aufgeloest,
    });
    enum_wire_as_str!(lifeline_hub::bereitstellungsraum::ObjektTyp { Einheit, Fahrzeug });
    enum_wire_as_str!(lifeline_hub::bereitstellungsraum::BrBelegungsArt {
        Eintritt,
        Wechsel,
        Austritt,
        Abruf,
        AbrufAufgehoben,
    });
    enum_wire_as_str!(lifeline_hub::bereitstellungsraum::BrVerlaufArt {
        AustrittZurueckgenommen,
        Eintritt,
        WechselHerein,
        WechselHinaus,
        Austritt,
        Abruf,
        AbrufAufgehoben,
    });
    enum_wire_as_str!(
        lifeline_hub::bereitstellungsraum::eintreffen::EintreffenZeitachse {
            Geschrieben,
            Ausgelassen,
            Keine,
        }
    );

    // chat
    enum_wire_as_str!(lifeline_hub::chat::BezugTyp {
        Schaden,
        Uhs,
        Person,
        Lagebericht,
        Meldung,
        Auftrag,
    });

    // kommunikation (geteilt: Auftrag/Meldung/Nachforderung)
    enum_wire_as_str!(lifeline_hub::kommunikation::Prioritaet {
        Sofort,
        Dringend,
        Normal,
    });
    enum_wire_as_str!(lifeline_hub::kommunikation::Richtung { Intern, Extern });
    enum_wire_as_str!(lifeline_hub::kommunikation::AdressatKategorie {
        Leitstelle,
        NachbarEa,
        Uebergeordnet,
        AndereBos,
    });

    // auftrag
    enum_wire_as_str!(lifeline_hub::auftrag::AuftragBearbeitungsstatus {
        Offen,
        InArbeit,
        Vollzogen,
        Abgenommen,
        Aufgehoben,
    });
    enum_wire_as_str!(lifeline_hub::auftrag::EmpfaengerTyp {
        Abschnitt,
        Einheit,
        Funktion,
        Person,
        Fahrzeug,
        Extern,
    });

    // meldung
    enum_wire_as_str!(lifeline_hub::meldung::MeldungStatus {
        Neu,
        Gesichtet,
        InBearbeitung,
        Erledigt,
    });
    enum_wire_as_str!(lifeline_hub::meldung::Meldungsart {
        Lagemeldung,
        Sofortmeldung,
        Rueckmeldung,
        Vollzugsmeldung,
        Anfrage,
        Sonstige,
    });

    // nachforderung
    enum_wire_as_str!(lifeline_hub::nachforderung::NachforderungStatus {
        Angefordert,
        Zugesagt,
        Unterwegs,
        Eingetroffen,
        Abgelehnt,
        Zurueckgezogen,
    });

    // einsatzabschnitt
    enum_wire_as_str!(lifeline_hub::einsatzabschnitt::AbschnittLagezustand {
        Planmaessig,
        Angespannt,
        Kritisch,
    });

    // einsatz
    enum_wire_as_str!(lifeline_hub::einsatz::EinsatzRolle {
        Einsatzleitung,
        Fuehrungspersonal,
        Mitarbeit,
        Beobachter,
    });
    enum_wire_as_str!(lifeline_hub::einsatz::EinsatzStatus {
        Aktiv,
        Abgeschlossen,
    });
    enum_wire_as_str!(lifeline_hub::einsatz::retention::AufbewahrungZustand {
        OhneFrist,
        FristLaeuft,
        Faellig,
        Vorgemerkt,
        SchwaerzungAusstehend,
        Geschwaerzt,
        LoeschungAusstehend,
        EndgueltigGeloescht,
        SchwaerzungBeantragt,
        Verwahrt,
    });
    enum_wire_as_str!(lifeline_hub::einsatz::schwaerzung_person::PersonenArt {
        Betroffene,
        ExterneKraft,
        InfotelefonAnruf,
    });
    enum_wire_as_str!(lifeline_hub::aufbewahrung::antrag::AntragZielArt {
        Einsatz,
        Betroffene,
        ExterneKraft,
        InfotelefonAnruf,
        Medienkontakt,
    });
    enum_wire_as_str!(lifeline_hub::aufbewahrung::antrag::AntragStand {
        Offen,
        Zurueckgenommen,
        Vollzogen,
    });
    enum_wire_as_str!(lifeline_hub::einsatz::retention::Datenkategorie {
        Behandlung,
        Personenauskunft,
        Anhaenge,
    });
    enum_wire_as_str!(lifeline_hub::einsatz::Einsatzart {
        Realeinsatz,
        Uebung,
        Sanitaetsdienst,
        Bereitstellung,
    });

    // uebung (LLH-2715)
    enum_wire!(lifeline_hub::uebung::UebungZustand {
        Vorbereitet => "vorbereitet",
        Laeuft => "laeuft",
        Pausiert => "pausiert",
        Beendet => "beendet",
    } in lifeline_hub::uebung::UebungZustand::ALLE);
    // Drehbuch (LLH-2716): Werte stehen in Dateien anderer Organisationen, also gepinnt.
    enum_wire!(lifeline_hub::uebung::drehbuch::format::Rollenart {
        Uhs => "uhs",
        Einheit => "einheit",
        Leitstelle => "leitstelle",
    });
    enum_wire!(lifeline_hub::uebung::drehbuch::format::Einlageweg {
        Funk => "funk",
        Telefon => "telefon",
        Melder => "melder",
        Fax => "fax",
        Digital => "digital",
    });
    // Regie (LLH-2717).
    enum_wire!(lifeline_hub::uebung::einlage::EinlageZustand {
        Offen => "offen",
        Eingespielt => "eingespielt",
        Uebersprungen => "uebersprungen",
    } in lifeline_hub::uebung::einlage::EinlageZustand::ALLE);
    enum_wire!(lifeline_hub::uebung::einlage::EinlageAusgabe {
        Digital => "digital",
        Sprechzettel => "sprechzettel",
    });
    enum_wire!(lifeline_hub::routes::uebung::SprungZiel {
        NaechsteEinlage => "next_inject",
    });
    enum_wire!(lifeline_hub::routes::einsatz_fahrzeug_sammelstatus::NichtGeaendertGrund {
        Veraltet => "veraltet",
        Unveraendert => "unveraendert",
        Frist => "frist",
    } in lifeline_hub::routes::einsatz_fahrzeug_sammelstatus::NichtGeaendertGrund::ALLE);
    enum_wire!(lifeline_hub::uebung::drehbuch::format::Reaktion {
        Etb => "etb",
        Meldung => "meldung",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        Lagekarte => "lagekarte",
    });
    // Auswertung (LLH-2724).
    enum_wire!(lifeline_hub::uebung::auswertung::ReaktionStand {
        Erfuellt => "erfuellt",
        Offen => "offen",
        Entfaellt => "entfaellt",
    });
    enum_wire!(lifeline_hub::uebung::auswertung::AuswertungHerkunft {
        Regel => "regel",
        Regie => "regie",
        Digital => "digital",
    });
    enum_wire!(lifeline_hub::uebung::auswertung::NachweisArt {
        Meldung => "meldung",
        Etb => "etb",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        Lage => "lage",
        Gefahr => "gefahr",
        Zone => "zone",
        Zeichen => "zeichen",
    });

    // staerke
    enum_wire_as_str!(lifeline_hub::staerke::StaerkePosition {
        Fuehrer,
        Unterfuehrer,
        Mannschaft,
    });

    // gefahr
    enum_wire_as_str!(lifeline_hub::gefahr::Gefahrentyp {
        Atemgifte,
        Angstreaktion,
        Ausbreitung,
        AtomareStrahlung,
        ChemischeStoffe,
        ErkrankungVerletzung,
        Explosion,
        Elektrizitaet,
        Einsturz,
        Absturz,
        Brand,
        Durchbruch,
        Ertrinken,
    });
    enum_wire_as_str!(lifeline_hub::gefahr::Schutzobjekt {
        Menschen,
        Tiere,
        Umwelt,
        Sachwerte,
        Einsatzkraefte,
    });
    enum_wire_as_str!(lifeline_hub::gefahr::Warnstufe {
        Keine,
        Niedrig,
        Mittel,
        Hoch,
        Akut,
    });

    // lage_zone
    enum_wire_as_str!(lifeline_hub::lage_zone::LageZoneTyp {
        Gefahrengebiet,
        Absperrbereich,
        Absperrgrenze,
        Sperrgebiet,
        FreieSkizze,
        Evakuierungsbezirk,
    });

    // auth
    enum_wire_as_str!(lifeline_hub::auth::SystemRolle { Admin, Keiner });
    enum_wire_as_str!(lifeline_hub::auth::OrgRolle {
        Fuehrungskraft,
        Keine
    });

    // Bestätigung der Sitzung (LLH-2174): nur Wire (`ConfirmStatus.methods`), keine Spalte.
    enum_wire_as_str!(lifeline_hub::routes::bestaetigung::ConfirmMethod {
        Password,
        Passkey,
        Sso,
    });

    // auth-provider
    enum_wire_as_str!(lifeline_hub::auth::provider::AuthProviderTyp {
        Passwort,
        Dev,
        Oidc,
        Webauthn,
    });
    enum_wire_as_str!(lifeline_hub::auth::provider::Anmeldeweg {
        Passwort,
        Dev,
        Oidc,
        Webauthn,
        Totp,
        Geraetecode,
        Systembrowser,
        Unbekannt,
    });

    // Zugangsprotokoll (LFH-1097): Wire = DB-CHECK in 0091/0143/0169/0401/0405 bzw. 0156/0170/0173.
    enum_wire_as_str!(lifeline_hub::auth::audit::Ereignis {
        LoginOk,
        LoginFehlgeschlagen,
        Logout,
        PasswortGeaendert,
        PasswortWechselAbgewiesen,
        SitzungBeendet,
        ZweitfaktorAktiviert,
        ZweitfaktorEinrichtungAbgewiesen,
        PasskeyRegistriert,
        PasskeyEntfernt,
        BestaetigungAbgewiesen,
    });
    enum_wire_as_str!(lifeline_hub::auth::admin_audit::AdminAktion {
        BenutzerAngelegt,
        BenutzerDeaktiviert,
        BenutzerReaktiviert,
        RolleGeaendert,
        ZweitfaktorZurueckgesetzt,
        AnmeldewegAktiviert,
        AnmeldewegDeaktiviert,
        SitzungBeendet,
        EinmalpasswortVergeben,
        LesezugangAngelegt,
        LesezugangWiderrufen,
        InstanzCodeAusgestellt,
        InstanzCodeEingeloest,
        InstanzZertifikatGewechselt,
        InstanzAdresseGeaendert,
        InstanzGekoppelt,
        InstanzKopplungWiderrufen,
        InstanzKopplungVomGegenueberWiderrufen,
        UnterschriftRegistriert,
        UnterschriftGegengezeichnet,
        UnterschriftWiderrufen,
        UnterschriftAbgelehnt,
        UnterschriftBestaetigt,
        UnterschriftZurueckgewiesen,
        InstanzElwVerloren,
        FuehrungNotuebernahme,
        FuehrungVerworfen,
        FuehrungWiderspruch,
        ArchivSchluesselEingetragen,
        ArchivSchluesselGeprueft,
        ArchivSchluesselEntfernt,
        ArchivHeruntergeladen,
        ArchivEingespielt,
        ArchivPersonGeschwaerzt,
        ArchivDurchsucht,
        ArchivUmgeschluesselt,
        MaschinenzugangAngelegt,
        MaschinenzugangCodeAusgestellt,
        MaschinenzugangSchluesselGebunden,
        MaschinenzugangGeaendert,
        MaschinenzugangWiderrufen,
        EinwurfZugangAngelegt,
        EinwurfZugangSchluesselGewechselt,
        EinwurfZugangWiderrufen,
        MaschinenzugangWebhookAngelegt,
        MaschinenzugangWebhookGeaendert,
        MaschinenzugangWebhookEntfernt,
        MaschinenzugangWebhookWiederAufgenommen,
        MaschinenzugangWebhookLanErlaubt,
        MaschinenzugangWebhookLanEntzogen,
        MaschinenzugangWebhookPinGesetzt,
        MaschinenzugangWebhookPinEntfernt,
        MaschinenzugangWebhookZertifikatAbgerufen,
        AdapterAngelegt,
        AdapterGeaendert,
        AdapterGeloescht,
        AdapterGeheimnisGesetzt,
        AdapterGeheimnisEntfernt,
        AdapterLanErlaubt,
        AdapterLanEntzogen,
        AdapterAngehalten,
        AdapterFortgesetzt,
        AdapterFreigabeVermerkt,
        AdapterFreigabeEntfernt,
        AdapterWebhookErzeugt,
        AdapterWebhookEntfernt,
        FremdebenenLanErlaubt,
        FremdebenenLanEntzogen,
        OrtungEingeschaltet,
        OrtungAusgeschaltet,
        OrtungPersonenEingeschaltet,
        OrtungPersonenAusgeschaltet,
        AufbewahrungFristGeaendert,
        SkelettFristGeaendert,
        NachbereitungFristGeaendert,
        SicherungHeruntergeladen,
        EinsatzleitungBestimmt,
        PasskeysEntfernt,
        HelfergeraetEinladungAngelegt,
        HelfergeraetEinladungWiderrufen,
        HelfergeraetFreigeschaltet,
        HelfergeraetAbgelehnt,
        HelfergeraetGesperrt,
        HelfergeraetEntsperrt,
        HelfergeraetEntfernt,
        HelfergruppeAngelegt,
        HelfergruppeUmbenannt,
        HelfergruppeGeloescht,
        HelfergeraetGruppenGesetzt,
        InstanzIdentitaetErneuert,
        KontoVerknuepft,
        KontoUmbenannt,
        EinsatzrolleAngelegt,
        EinsatzrolleGeaendert,
        EinsatzrolleGeloescht,
        EinsatzrolleBestaetigt,
        EinsatzvorschlagAngenommen,
        EinsatzvorschlagVerknuepft,
        EinsatzvorschlagVerworfen,
        EinwurfZugangFreigabeVermerkt,
        EinwurfZugangFreigabeEntfernt,
        EinwurfZugangProfilGeaendert,
        EinwurfZugangProbealarm,
    });
    // Einwurf (LLH-1654): Transportlage der Verwaltung.
    enum_wire!(lifeline_hub::public_api::einwurf::EinwurfTransport {
        Tls => "tls",
        Proxy => "proxy",
        Http => "http",
        Keiner => "keiner",
    });
    // Maschinenzugang (LLH-1652): Scopes (Wire der öffentlichen API und JSON in
    // `maschinenzugang.scopes`), Zustand (DB-CHECK in `*_maschinenzugang.sql`) und Ablehnungsgrund.
    enum_wire!(lifeline_hub::public_api::scope::Scope {
        LageRead => "lage:read",
        EinsaetzeRead => "einsaetze:read",
        EventsRead => "events:read",
        AlarmmeldungenWrite => "alarmmeldungen:write",
        PositionenWrite => "positionen:write",
        RechnerUse => "rechner:use",
        MeldungenWrite => "meldungen:write",
        EinsaetzeList => "einsaetze:list",
    });
    enum_wire!(lifeline_hub::public_api::scope::ZugangZustand {
        Wartet => "wartet",
        Aktiv => "aktiv",
        Widerrufen => "widerrufen",
    });
    // Rechner-API Unterkunft (LLH-1524): Wire der öffentlichen API v1, wächst nur.
    enum_wire!(lifeline_hub::public_api::rechner::UnterkunftWeg {
        Personen => "personen",
        Raeume => "raeume",
        Flaeche => "flaeche",
        Zelte => "zelte",
    });
    enum_wire!(lifeline_hub::public_api::rechner::PersonenGruppe {
        Gesamt => "gesamt",
        Maenner => "maenner",
        Frauen => "frauen",
    });
    enum_wire!(lifeline_hub::public_api::rechner::RaumBelegung {
        Maenner => "maenner",
        Frauen => "frauen",
    });
    enum_wire!(lifeline_hub::public_api::rechner::ZeltTyp {
        Sg20 => "sg20",
        Sg30 => "sg30",
        Sg40 => "sg40",
        Sg50 => "sg50",
    });
    enum_wire!(lifeline_hub::public_api::rechner::RichtwertEbene {
        Basis => "basis",
        Org => "org",
        Einsatz => "einsatz",
        Anfrage => "anfrage",
    });
    enum_wire!(lifeline_hub::public_api::scope::AblehnungGrund {
        Uhr => "uhr",
        Signatur => "signatur",
        Body => "body",
        Pfad => "pfad",
        Methode => "methode",
        Ziel => "ziel",
        Form => "form",
        Wiederholung => "wiederholung",
        Abgelaufen => "abgelaufen",
        Widerrufen => "widerrufen",
        KeinSchluessel => "kein_schluessel",
        InstanzGekoppelt => "instanz_gekoppelt",
    });
    // Ausgangsereignisse (LLH-1655): Wire der öffentlichen API und DB-CHECK in
    // `0344_maschine_ereignis.sql` (Abgleich in `tests/public_api_events.rs`).
    enum_wire!(lifeline_hub::public_api::events::EventType {
        EinsatzCreated => "einsatz.created",
        EinsatzUpdated => "einsatz.updated",
        EinsatzClosed => "einsatz.closed",
        LageChanged => "lage.changed",
    });
    // Webhooks (LLH-1656): Anzeige der Verwaltung; `WebhookFehler` steht auch in
    // `maschine_webhook.letzter_fehler_art` und `maschine_webhook_versuch.fehler_art`.
    enum_wire!(lifeline_hub::public_api::webhook::WebhookZustand {
        Aktiv => "aktiv",
        Fehler => "fehler",
        Angehalten => "angehalten",
        Ruht => "ruht",
    });
    enum_wire!(lifeline_hub::public_api::webhook::WebhookFehler {
        Status => "status",
        Weiterleitung => "weiterleitung",
        Zeitueberschreitung => "zeitueberschreitung",
        Verbindung => "verbindung",
        Tls => "tls",
        ZielIntern => "ziel_intern",
        Dns => "dns",
        ZielUngueltig => "ziel_ungueltig",
    });
    enum_wire!(lifeline_hub::public_api::webhook::RuhtGrund {
        ZugangWartet => "zugang_wartet",
        ZugangWiderrufen => "zugang_widerrufen",
        ZugangAbgelaufen => "zugang_abgelaufen",
        OhneEventsRead => "ohne_events_read",
        InstanzGekoppelt => "instanz_gekoppelt",
    });
    // Adapter (LLH-2017): `AdapterFehler` steht auch in `adapter.letzter_fehler_art`,
    // `adapter.angehalten_grund` und `adapter_versuch.fehler_art`.
    enum_wire!(lifeline_hub::adapter::zustand::AdapterFehler {
        Status => "status",
        Abgelehnt => "abgelehnt",
        Weiterleitung => "weiterleitung",
        Zeitueberschreitung => "zeitueberschreitung",
        Verbindung => "verbindung",
        Tls => "tls",
        ZielIntern => "ziel_intern",
        Dns => "dns",
        ZielUngueltig => "ziel_ungueltig",
        ZuGross => "zu_gross",
        AntwortUngueltig => "antwort_ungueltig",
        GeheimnisFehlt => "geheimnis_fehlt",
        GeheimnisUnlesbar => "geheimnis_unlesbar",
        GeheimnisspeicherGesperrt => "geheimnisspeicher_gesperrt",
        EinstellungUngueltig => "einstellung_ungueltig",
        VersionUnbekannt => "version_unbekannt",
        Intern => "intern",
        SchluesselPassenNicht => "schluessel_passen_nicht",
        SchluesselspeicherUnlesbar => "schluesselspeicher_unlesbar",
    });
    enum_wire!(lifeline_hub::adapter::zustand::AdapterZustand {
        Wartet => "wartet",
        Ok => "ok",
        Gestoert => "gestoert",
        BrauchtEingriff => "braucht_eingriff",
        Aus => "aus",
        ArtUnbekannt => "art_unbekannt",
    });
    // LLH-2026: was zur laufenden Störung schon gemeldet ist (`adapter.gemeldet`).
    enum_wire!(lifeline_hub::adapter::zustand::AdapterGemeldet {
        Gestoert => "gestoert",
        Eingriff => "eingriff",
    });
    enum_wire!(lifeline_hub::adapter::art::FeldTyp {
        Text => "text",
        Zahl => "zahl",
        Url => "url",
        Host => "host",
    });
    // Veranstaltungen-Abruf v1 (LLH-2097): Wire des Vertrags und Spalten `art`/`status` von
    // `veranstaltung_extern`.
    enum_wire!(lifeline_hub::veranstaltung_extern::vertrag::VeranstaltungsArt {
        Sanitaetsdienst => "sanitaetsdienst",
        Betreuung => "betreuung",
        Uebung => "uebung",
        Sonstiges => "sonstiges",
    });
    enum_wire!(lifeline_hub::veranstaltung_extern::vertrag::VeranstaltungsStatus {
        Angefragt => "angefragt",
        Zugesagt => "zugesagt",
        Abgesagt => "abgesagt",
        Entfernt => "entfernt",
    });
    enum_wire!(lifeline_hub::routes::adapter::GeheimnisspeicherZustand {
        Bereit => "bereit",
        Fehlt => "fehlt",
        PasstNicht => "passt_nicht",
    });
    // Instanzkopplung (LLH-1490): Wire = DB-CHECK in 0299.
    enum_wire_as_str!(lifeline_hub::instanz::InstanzKopplungRichtung {
        MeldetSich,
        WirdGemeldet,
    });
    // LLH-1497: Wire = DB-CHECK in 0336.
    enum_wire_as_str!(lifeline_hub::instanz::InstanzKopplungArt { Standard, VorOrt });
    // LLH-1678: nur Wire (FuehrungGegenueber.wechsel), keine Spalte.
    enum_wire_as_str!(lifeline_hub::instanz::Wechselregel {
        NachRichtung,
        Gleichrangig,
        Gesperrt,
    });
    enum_wire_as_str!(lifeline_hub::instanz::repo::InstanzZertifikatZustand {
        Bestaetigt,
        PasstNicht,
        GegenstelleKenntAelteres,
    });
    enum_wire_as_str!(lifeline_hub::instanz::InstanzKopplungZustand {
        Angebahnt,
        Aktiv,
        Widerrufen,
        VomGegenueberWiderrufen,
    });
    // Führung je Einsatz (LLH-1491): Wire = `art` in einsatz_fuehrung/-verlauf (0316, 0325).
    enum_wire!(lifeline_hub::instanz::fuehrung::FuehrungWechselArt {
        Angelegt => "angelegt",
        Uebergabe => "uebergabe",
        Anfrage => "anfrage",
        Notuebernahme => "notuebernahme",
        CodeAbgabe => "code_abgabe",
        Bestaetigt => "bestaetigt",
        Widerspruch => "widerspruch",
        Verworfen => "verworfen",
        Verwahrung => "verwahrung",
    } in lifeline_hub::instanz::fuehrung::FuehrungWechselArt::ALLE);
    // Stammdaten-Verteilung (LLH-1493, LLH-1613): Wire = `art` in stammdaten_aenderung/-herkunft
    // (0306, 0312).
    enum_wire_as_str!(lifeline_hub::instanz::stammdaten::StammdatenArt {
        Konto,
        OrgEinstellungen,
        ModulEinstellung,
        Fuehrungsfunktion,
        FahrzeugStatus,
        PersonalStatus,
        Qualifikation,
        EinheitTyp,
        Fahrzeug,
        Material,
        Personal,
        EinheitVorlage,
        Schichtmodell,
        EinsatzVorlage,
        StichwortVorschlag,
        VerpflegungVorlage,
        Sprechgruppe,
        EtbBaustein,
        ExterneStelle,
        UnterkunftRichtwert,
        ZeichenBegriff,
        UebungDrehbuch,
    });
    enum_wire_as_str!(lifeline_hub::instanz::repo::InstanzProtokoll {
        Passt,
        UpdateHier,
        UpdateGegenueber,
    });
    enum_wire_as_str!(
        lifeline_hub::auth::unterschrift::UnterschriftSchluesselHerkunft { Lokal, Gegenueber }
    );
    enum_wire_as_str!(
        lifeline_hub::auth::unterschrift::UnterschriftSchluesselZustand {
            WartetAufGegenzeichnung,
            WartetAufBestaetigung,
            Gueltig,
            Widerrufen,
            Abgelehnt,
        }
    );
}

/// LFH-120 (Task 1b): Orphan-Union-Schema-Anker. Diese Enums haben KEIN `as_str()` —
/// die erwarteten Wire-Strings sind direkt aus der Mapping-Tabelle kopiert (nicht aus
/// dem Variantennamen abgeleitet), damit ein falscher `rename` hier hart auffällt.
#[test]
fn orphan_enums_wire() {
    // review-nachzug (LFH-120): inline-Unions, die der Orphan-Sweep übersah
    enum_wire!(lifeline_hub::person::audit_repo::ZugriffArt {
        Detail => "detail",
        Export => "export",
        Druck => "druck",
        Anhang => "anhang",
        Registrierliste => "registrierliste",
        PassExport => "pass_export",
        PassDruck => "pass_druck",
    });
    // LFH-758: Fassung im Lese-Audit der UHS-Dateien; Wire = DB-CHECK in 0138.
    enum_wire!(lifeline_hub::anhang::audit_repo::ZugriffFassung {
        Bereinigt => "bereinigt",
        Original => "original",
    });
    enum_wire!(lifeline_hub::erinnerung::ErinnerungStatus {
        Offen => "offen",
        Erledigt => "erledigt",
        Quittiert => "quittiert",
    });

    // Adresssuche der Lagekarte (LFH-638)
    enum_wire!(lifeline_hub::routes::ort_suche::OrtSucheZustand {
        Ok => "ok",
        Ausgelastet => "ausgelastet",
        NichtErreichbar => "nicht_erreichbar",
        Abgeschaltet => "abgeschaltet",
    });
    // Quelle eines Treffers der Ortssuche (LLH-1119)
    enum_wire!(lifeline_hub::routes::ort_suche::OrtTrefferQuelle {
        OfflineKarte => "offline_karte",
        Geocoder => "geocoder",
    });

    // einsatz::einstellungen
    enum_wire!(lifeline_hub::einsatz::einstellungen::BasemapModus {
        Online => "online",
        Offline => "offline",
        Blind => "blind",
    });
    enum_wire_as_str!(lifeline_hub::karten_ansicht::KartenTheme { Auto, Light, Dark });
    enum_wire!(lifeline_hub::einsatz::einstellungen::Zeitdarstellung {
        Taktisch => "taktisch",
        DatumUhrzeit => "datum_uhrzeit",
    });
    enum_wire!(lifeline_hub::einsatz::einstellungen::EinheitenSystem {
        Metrisch => "metrisch",
        Imperial => "imperial",
    });
    enum_wire!(lifeline_hub::einsatz::einstellungen::Koordinatenformat {
        Wgs84 => "wgs84",
        Dms => "dms",
        Utm => "utm",
        Mgrs => "mgrs",
        Gk => "gk",
    });

    // katalog (Dienststatus bleibt String — kein as_str/parse, daher weiter orphan)
    enum_wire!(lifeline_hub::katalog::Dienststatus {
        InDienst => "in_dienst",
        AusserDienst => "ausser_dienst",
    });

    // lagebericht
    enum_wire!(lifeline_hub::lagebericht::LageberichtVorlage {
        Lagebericht => "lagebericht",
        Lagebeurteilung => "lagebeurteilung",
        Freitext => "freitext",
    });
    enum_wire!(lifeline_hub::lagebericht::LageberichtStatus {
        Entwurf => "entwurf",
        Freigegeben => "freigegeben",
    });

    // befehl
    enum_wire!(lifeline_hub::befehl::BefehlVorlage {
        BefehlLad => "befehl_lad",
        BefehlLadef => "befehl_ladef",
        BefehlSchnee => "befehl_schnee",
        BefehlEaZmw => "befehl_ea_zmw",
    });
    enum_wire!(lifeline_hub::befehl::BefehlStatus {
        Entwurf => "entwurf",
        Freigegeben => "freigegeben",
    });

    // karte (LFH-265): drei Union-Anker der Karten-Domäne, alle ohne `as_str()`.
    // `OfflineKarteStatus` ist ein reiner Schema-Anker (Speichertyp bleibt String) — dieser
    // Block ist der einzige harte Beleg seiner Einführung: er kompiliert ohne das Enum nicht.
    // Für `FachebeneStatus`/`OnlineStyleTyp` ist er ein PIN gegen künftige rename-Drift,
    // kein Fix (beide tragen `rename_all = "lowercase"` schon länger).
    enum_wire!(lifeline_hub::karte::typen::FachebeneStatus {
        Ok => "ok",
        Leer => "leer",
        Offline => "offline",
    });
    enum_wire!(lifeline_hub::config::OnlineStyleTyp {
        Vektor => "vektor",
        Raster => "raster",
    });
    enum_wire!(lifeline_hub::karte::registry::repo::OfflineKarteStatus {
        Registriert => "registriert",
        Laedt => "laedt",
        Bereit => "bereit",
        Fehler => "fehler",
    });
    // LFH-993: automatische Aktualisierung der Offline-Karten.
    enum_wire!(lifeline_hub::routes::karte::JetztPhase {
        Laedt => "laedt",
        BauWartet => "bau_wartet",
        Baut => "baut",
        Aktuell => "aktuell",
    });
    enum_wire!(lifeline_hub::routes::karte::AktualisierungsPhase {
        BauWartet => "bau_wartet",
        Baut => "baut",
        WartetAufKatalog => "wartet_auf_katalog",
        Laedt => "laedt",
    });
    enum_wire!(lifeline_hub::routes::karte::BauDienst {
        NichtKonfiguriert => "nicht_konfiguriert",
        Erreichbar => "erreichbar",
        Unerreichbar => "unerreichbar",
    });
    // Zeitstellen als Beilage zu Servertexten (LLH-2434)
    enum_wire!(lifeline_hub::zeitstellen::Zeitrolle {
        Zeitpunkt => "zeitpunkt",
        Uhrzeit => "uhrzeit",
        Wanduhr => "wanduhr",
    });
}

/// LFH-46: Führungsorganisation. `Sachgebiet` trägt die Werte `'s1'..'s6'` (einst CHECK von
/// `einsatz_stabsfunktion`, `migrations/0102_stab.sql`); Labels, Funktionskatalog und
/// `meine_sachgebiete` lesen sie weiter (i6k6mzed).
#[test]
fn sachgebiet_wire() {
    enum_wire_as_str!(lifeline_hub::fuehrung::Sachgebiet {
        S1,
        S2,
        S3,
        S4,
        S5,
        S6,
    });
}

/// LFH-640: Lagekennzahlen am Einsatz — der Auslöser der Lageplätze im Lage-Dashboard. Das
/// Frontend bildet die Werte in `pages/lage-dashboard/lagebild.ts` exhaustiv auf Plätze ab.
/// `nachforderungen` (LLH-1371) und `sanitaetsdienst` (LLH-1574) sind zugleich die Werte im CHECK
/// von `einsatz_lagekennzahl_wahl` (0289).
#[test]
fn einsatz_lagekennzahl_wire() {
    enum_wire_as_str!(lifeline_hub::einsatz::lagekennzahl::Lagekennzahl {
        Pegel,
        Evakuiert,
        Nachforderungen,
        Sanitaetsdienst
    });
}

/// Art der eigenen Führungsstelle (LFH-1181). Die CHECK-Liste in
/// `migrations/0179_einsatz_fuehrungsstelle_ort.sql` spiegelt `ALLE`.
#[test]
fn einsatz_fuehrungsstellen_art_wire() {
    enum_wire!(lifeline_hub::einsatz::fuehrungsstelle::FuehrungsstellenArt {
        Mobil => "mobil",
        Ortsfest => "ortsfest",
    } in lifeline_hub::einsatz::fuehrungsstelle::FuehrungsstellenArt::ALLE);
}

#[test]
fn stab_kommunikation_stellenart_wire() {
    enum_wire!(lifeline_hub::fernmeldewesen::kommunikation::Stellenart {
        Funktion => "funktion",
        Leitstelle => "leitstelle",
        Behoerde => "behoerde",
        Verbindungsperson => "verbindungsperson",
        Sonstige => "sonstige",
    } in lifeline_hub::fernmeldewesen::kommunikation::Stellenart::ALLE);
}

#[test]
fn stab_kommunikation_verbindungsmittel_wire() {
    enum_wire!(lifeline_hub::fernmeldewesen::kommunikation::Verbindungsmittel {
        Festnetz => "festnetz",
        Mobil => "mobil",
        Fax => "fax",
        Email => "email",
        Messenger => "messenger",
        Melder => "melder",
        Sonstiges => "sonstiges",
    } in lifeline_hub::fernmeldewesen::kommunikation::Verbindungsmittel::ALLE);
}

/// LLH-2604: Pläne einer ausgegebenen Fassung (`plaene` in `…/staff/comms-editions`).
#[test]
fn stab_fernmelde_fassung_plan_wire() {
    enum_wire!(lifeline_hub::fernmeldewesen::fassung::Plan {
        Kommunikationsplan => "kommunikationsplan",
        Funkplan => "funkplan",
        Skizze => "skizze",
    });
}

/// LFH-893: taktische Fernmeldeskizze. Die Werte stehen als CHECK in
/// `migrations/0148_fernmeldeskizze.sql`; der Client zeichnet je Wert ein Zeichen (J.1–J.3).
#[test]
fn stab_fernmeldeskizze_wire() {
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::Komponentenart {
        Repeater => "repeater",
        Gateway => "gateway",
        Basisstation => "basisstation",
        MobileBasisstation => "mobile_basisstation",
        Antenne => "antenne",
        Vermittlung => "vermittlung",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::Komponentenart::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsart {
        Telefon => "telefon",
        Fax => "fax",
        Daten => "daten",
        Melder => "melder",
        Bild => "bild",
        Livestream => "livestream",
        Richtfunk => "richtfunk",
        Satellit => "satellit",
        Sonstige => "sonstige",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsart::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsmedium {
        Funk => "funk",
        Leitung => "leitung",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsmedium::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsstatus {
        Bestehend => "bestehend",
        Geplant => "geplant",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::Verbindungsstatus::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::Verkehrsart {
        Wechsel => "wechsel",
        Gegen => "gegen",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::Verkehrsart::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::VsVermerk {
        Keiner => "keiner",
        VsNfd => "vs_nfd",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::VsVermerk::ALLE);
    enum_wire!(lifeline_hub::fernmeldewesen::fernmeldeskizze::SkizzenBezugArt {
        Fuehrungsstelle => "fuehrungsstelle",
        Abschnitt => "abschnitt",
        Einheit => "einheit",
        Stelle => "stelle",
        Komponente => "komponente",
    } in lifeline_hub::fernmeldewesen::fernmeldeskizze::SkizzenBezugArt::ALLE);
}

/// LFH-1199: Art des Einsatzleiters an der eigenen Führungsstelle; die Werte trägt der CHECK von
/// `migrations/0177_einsatz_fuehrungsstelle_einsatzleiter.sql`.
#[test]
fn einsatzleiter_art_wire() {
    enum_wire!(lifeline_hub::einsatz::fuehrungsstelle::EinsatzleiterArt {
        Personal => "personal",
        Extern => "extern",
    } in lifeline_hub::einsatz::fuehrungsstelle::EinsatzleiterArt::ALLE);
}

/// LFH-549: Funktionskatalog. `Fuehrungsfunktion` trägt die DB-CHECK-Werte der vier Spalten
/// aus `migrations/0128_fuehrungsfunktion.sql`; `FunktionsArt` ist abgeleitet, nie gespeichert,
/// aber Wire-Vertrag des Katalog-Endpunkts.
#[test]
fn fuehrungsfunktion_wire() {
    enum_wire!(lifeline_hub::fuehrung::Fuehrungsfunktion {
        El => "el",
        S1 => "s1",
        S2 => "s2",
        S3 => "s3",
        S4 => "s4",
        S5 => "s5",
        S6 => "s6",
        S7 => "s7",
        Fuehrungshilfspersonal => "fuehrungshilfspersonal",
        Fachberater => "fachberater",
    } in lifeline_hub::fuehrung::Fuehrungsfunktion::ALLE);
}

/// Helfer-App: Quelle einer Position; Werte = CHECK von `position_quelle` (Migration 0377).
#[test]
fn positionsquelle_wire() {
    enum_wire!(lifeline_hub::ortung::Positionsquelle {
        Manuell => "manuell",
        Einwurf => "einwurf",
        Helfer => "helfer",
    } in lifeline_hub::ortung::Positionsquelle::ALLE);
}

/// Helfer-App: Zustand einer Helfer-Kopplung; die ersten drei = CHECK von `helfer_zustand`
/// (Migration 0377), `beendet` leitet der Server ab.
#[test]
fn helfer_status_wire() {
    enum_wire!(lifeline_hub::helfer::HelferStatus {
        Unbestaetigt => "unbestaetigt",
        Aktiv => "aktiv",
        Abgelehnt => "abgelehnt",
        Beendet => "beendet",
    } in lifeline_hub::helfer::HelferStatus::ALLE);
}

/// Helfer-App: Grund des Endes einer Helfer-Kopplung (die App nennt ihn).
#[test]
fn helfer_ende_grund_wire() {
    enum_wire!(lifeline_hub::helfer::anmeldung::HelferEndeGrund {
        EinsatzBeendet => "incident_closed",
        Widerrufen => "revoked",
        Abgelaufen => "expired",
        Abgelehnt => "rejected",
        Abgemeldet => "signed_out",
        LeadChanged => "lead_changed",
    } in lifeline_hub::helfer::anmeldung::HelferEndeGrund::ALLE);
}

/// Helfer-App: Art des Ziels einer Helfer-Kopplung.
#[test]
fn helfer_ziel_art_wire() {
    enum_wire!(lifeline_hub::helfer::HelferZielArt {
        Einheit => "unit",
        Fahrzeug => "vehicle",
    } in lifeline_hub::helfer::HelferZielArt::ALLE);
}

/// Helfergerät (LLH-2391): Zustand der Freischaltung; gespeichert deutsch (CHECK in Migration
/// 0414, `GeraetZustand::spalte`).
#[test]
fn helfer_geraet_zustand_wire() {
    enum_wire!(lifeline_hub::helfer::geraet::GeraetZustand {
        Beantragt => "pending",
        Freigeschaltet => "approved",
        Gesperrt => "blocked",
    } in lifeline_hub::helfer::geraet::GeraetZustand::ALLE);
}

/// Vermittlung (LLH-2392): Art einer Meldung des Hubs an das ELW; = CHECK von
/// `helfer_vermittlung_ausgang.art` (Migration 0417).
#[test]
fn helfer_meldung_art_wire() {
    enum_wire!(lifeline_hub::helfer::vermittlung::MeldungArt {
        Angemeldet => "angemeldet",
        ZielGeaendert => "ziel_geaendert",
        Abgemeldet => "abgemeldet",
        Raus => "raus",
        Pausiert => "pausiert",
        Fortgesetzt => "fortgesetzt",
        Quittung => "quittung",
        Frei => "frei",
    } in lifeline_hub::helfer::vermittlung::MeldungArt::ALLE);
}

/// Vermittlung der Helfergeräte (LLH-2392): Art eines Entscheids des ELW, nur informativ
/// (`HelferEntscheid.art`).
#[test]
fn helfer_entscheid_art_wire() {
    enum_wire!(lifeline_hub::helfer::vermittlung::EntscheidArt {
        Bestaetigt => "bestaetigt",
        Abgelehnt => "abgelehnt",
        ZielGesetzt => "ziel_gesetzt",
        Beendet => "beendet",
        Verlaengert => "verlaengert",
    } in lifeline_hub::helfer::vermittlung::EntscheidArt::ALLE);
}

#[test]
fn fuehrungsfunktion_art_wire() {
    enum_wire!(lifeline_hub::fuehrung::FunktionsArt {
        Leitung => "leitung",
        Sachgebiet => "sachgebiet",
        Fuehrungshilfspersonal => "fuehrungshilfspersonal",
        Fachberater => "fachberater",
    } in lifeline_hub::fuehrung::FunktionsArt::ALLE);
}

#[test]
fn fuehrungsfunktion_besetzungszustand_wire() {
    enum_wire!(lifeline_hub::fuehrung::aufloesung::BesetzungsZustand {
        NichtVergeben => "nicht_vergeben",
        Einsatzleitung => "einsatzleitung",
        Personal => "personal",
        Extern => "extern",
        Rueckwaertig => "rueckwaertig",
    } in lifeline_hub::fuehrung::aufloesung::BesetzungsZustand::ALLE);
}

/// LFH-1100: Datenträgerprüfung, Wire-Vertrag von `GET /api/system/storage`.
#[test]
fn datentraeger_wire() {
    enum_wire!(lifeline_hub::datentraeger::Wert {
        Verschluesselt => "verschluesselt",
        Unverschluesselt => "unverschluesselt",
        Unbekannt => "unbekannt",
    } in lifeline_hub::datentraeger::Wert::ALLE);
    enum_wire!(lifeline_hub::datentraeger::Grund {
        Netzlaufwerk => "netzlaufwerk",
        Virtuell => "virtuell",
        KeinZugriff => "kein_zugriff",
        NichtUnterstuetzt => "nicht_unterstuetzt",
        WerkzeugFehlt => "werkzeug_fehlt",
        AusgabeUnbekannt => "ausgabe_unbekannt",
    } in lifeline_hub::datentraeger::Grund::ALLE);
    enum_wire!(lifeline_hub::datentraeger::OrtArt {
        Datenbank => "datenbank",
        Sicherung => "sicherung",
        Auslagerung => "auslagerung",
    } in lifeline_hub::datentraeger::OrtArt::ALLE);
}

/// LFH-632: Dokumentenablage. `DokumentKategorie` trägt die DB-CHECK-Werte aus
/// `migrations/0116_einsatz_dokument.sql` — Drift endet sonst im Constraint-Sicherheitsnetz.
#[test]
fn dokument_kategorie_wire() {
    // Gegen die Literale der CHECK-Liste und gegen `ALLE` (Anzeigereihenfolge).
    enum_wire!(lifeline_hub::dokument::DokumentKategorie {
        LagekartePlan => "lagekarte_plan",
        Befehl => "befehl",
        Formular => "formular",
        Foto => "foto",
        Sonstiges => "sonstiges",
    } in lifeline_hub::dokument::DokumentKategorie::ALLE);
}

/// LLH-2292: Dokumenten-Eingang. Wire englisch, Tabelle deutsch (`db_wert`).
#[test]
fn dokument_eingang_wire() {
    enum_wire!(lifeline_hub::dokument::eingang::InboxOrigin {
        Staff => "staff",
        External => "external",
    } in lifeline_hub::dokument::eingang::InboxOrigin::ALLE);
    enum_wire!(lifeline_hub::dokument::eingang::InboxStatus {
        Open => "open",
        Accepted => "accepted",
        Discarded => "discarded",
    } in lifeline_hub::dokument::eingang::InboxStatus::ALLE);
}

/// LFH-633: Wetter am Einsatzort. `WetterWarnstufe` ist aus `severity` der Quelle abgebildet
/// (Frontend-Vertragskarte `dwdWarnstufe`), `WetterTeilZustand` trägt den Zustand je Teil.
#[test]
fn wetter_warnstufe_wire() {
    enum_wire_as_str!(lifeline_hub::wetter::WetterWarnstufe {
        Gering,
        Maessig,
        Schwer,
        Extrem,
    });
}

/// LLH-2621: Ende-Art einer Fassung im Warnungsverlauf der Einsatzakte
/// (Frontend `druck/einsatzakte/wetterwarnungsZeilen.ts`).
#[test]
fn wetter_ende_art_wire() {
    enum_wire!(lifeline_hub::wetter::WetterEndeArt {
        Ersetzt => "ersetzt",
        Aufgehoben => "aufgehoben",
        Abgelaufen => "abgelaufen",
        GiltNoch => "gilt_noch",
        GaltBeiAbschluss => "galt_bei_abschluss",
    });
}

#[test]
fn wetter_teil_zustand_wire() {
    enum_wire_as_str!(lifeline_hub::wetter::WetterTeilZustand {
        Ok,
        KeinOrt,
        Ausfall,
        Abgeschaltet,
    });
}

/// LFH-864: aktuelle Bedingungen. `WetterSymbol` ist aus `icon` der Quelle abgebildet (Nebel nach
/// Sonnenstand geteilt, Frontend-Tabellen `wetterSymbolIcon`/`wetterSymbolWort`),
/// `WetterMessgroesse` benennt die aus Nachbarstationen ergänzten Werte.
#[test]
fn wetter_symbol_wire() {
    enum_wire_as_str!(lifeline_hub::wetter::WetterSymbol {
        KlarTag,
        KlarNacht,
        TeilsBewoelktTag,
        TeilsBewoelktNacht,
        Bewoelkt,
        NebelTag,
        NebelNacht,
        Wind,
        Regen,
        Schneeregen,
        Schnee,
        Hagel,
        Gewitter,
    });
}

#[test]
fn wetter_messgroesse_wire() {
    enum_wire_as_str!(lifeline_hub::wetter::WetterMessgroesse {
        Temperatur,
        Wind,
        Boeen,
        Niederschlag,
        Wetterlage,
        Sicht,
        Bewoelkung,
        Luftfeuchte,
        Taupunkt,
        Luftdruck,
    });
}

/// LFH-635: Ablösung. `AbloesungStatus` und `RhythmusQuelle` tragen die DB-CHECK-Werte aus
/// `migrations/0114_abloesung.sql`; `Einstufung` ist berechnet, aber Wire-Kontrakt des
/// Frontends (`abloesung/einstufung.ts` rechnet dieselben drei Stufen nach).
#[test]
fn abloesung_status_wire() {
    enum_wire_as_str!(lifeline_hub::abloesung::AbloesungStatus {
        Laufend,
        Abgeloest,
        Beendet,
    });
}

/// LLH-1128: `beendet_grund` ist TEXT ohne CHECK (`migrations/0212_schichtmodell.sql`); den Wert
/// setzt nur dieser Enum.
#[test]
fn abloesung_beendet_grund_wire() {
    enum_wire!(lifeline_hub::abloesung::BeendetGrund {
        Entlassung => "entlassung",
        Aufloesung => "aufloesung",
    } in lifeline_hub::abloesung::BeendetGrund::ALLE);
}

/// LLH-1309: Grund der entfallenen Planung, `planung_entfallen_grund` mit CHECK in
/// `migrations/0259_abloesung_planung_entfallen.sql`.
#[test]
fn abloesung_planung_entfallen_grund_wire() {
    enum_wire!(lifeline_hub::abloesung::PlanungEntfallenGrund {
        Aufloesung => "aufloesung",
        Entlassung => "entlassung",
    } in lifeline_hub::abloesung::PlanungEntfallenGrund::ALLE);
}

/// LLH-1131: Art einer Warnung beim Planen der ablösenden Einheit (nur im Antwort-DTO).
#[test]
fn abloesung_warnung_art_wire() {
    enum_wire!(lifeline_hub::abloesung::AbloesungWarnungArt {
        SchonGeplant => "schon_geplant",
        ImEinsatz => "im_einsatz",
    } in lifeline_hub::abloesung::AbloesungWarnungArt::ALLE);
}

/// LLH-1150: Art des Vollzugs (DB-CHECK `art` in `migrations/0212_schichtmodell.sql`) und Rolle
/// einer Person beim Besatzungswechsel (DB-CHECK in `migrations/0216_abloesung_besatzung.sql`).
#[test]
fn schichtplan_wire() {
    enum_wire!(lifeline_hub::abloesung::schichtplan::PostenArt {
        Einheit => "einheit",
        Uhs => "uhs",
        Pause => "pause",
    } in lifeline_hub::abloesung::schichtplan::PostenArt::ALLE);
    enum_wire!(lifeline_hub::abloesung::schichtplan::PlanPersonArt {
        Stamm => "stamm",
        Einsatz => "einsatz",
        Helfer => "helfer",
    } in lifeline_hub::abloesung::schichtplan::PlanPersonArt::ALLE);
    enum_wire!(lifeline_hub::abloesung::schichtplan::PlanBefundArt {
        Doppelt => "doppelt",
        Quali => "quali",
        Dienst => "dienst",
        Verfuegbar => "verfuegbar",
        Abweichung => "abweichung",
    } in lifeline_hub::abloesung::schichtplan::PlanBefundArt::ALLE);
    // LLH-1556: Schichtplan-Datei einlesen.
    enum_wire!(lifeline_hub::abloesung::schichtplan::uebernahme::PaketPostenArt {
        Einheit => "einheit",
        Fahrzeug => "fahrzeug",
        Uhs => "uhs",
        Pause => "pause",
    });
    // Stammdaten-Eingang (LLH-1633): Wire = Spalte `art` der Datei bzw. Antwort der Vorschau.
    enum_wire_as_str!(lifeline_hub::stammdaten_eingang::StammdatenArt {
        Fahrzeug,
        Personal,
        Qualifikation,
    });
    enum_wire_as_str!(lifeline_hub::stammdaten_eingang::abgleich::TrefferGrund {
        Kennung,
        Opta,
        Issi,
        Funkrufname,
        Personalnummer,
        Name,
        Bezeichnung,
    });
    enum_wire_as_str!(lifeline_hub::stammdaten_eingang::repo::ZeilenErgebnis {
        Neu,
        Gefunden,
        Mehrdeutig,
        AusserDienst,
        Fehler,
        Unveraendert,
    });
    enum_wire_as_str!(lifeline_hub::stammdaten_eingang::repo::FeldAenderungArt {
        Fuellt,
        WeichtAb,
    });
    enum_wire!(lifeline_hub::abloesung::schichtplan::uebernahme::MeldungStufe {
        Fehler => "fehler",
        Hinweis => "hinweis",
    });
    enum_wire!(lifeline_hub::abloesung::schichtplan::uebernahme::Treffer {
        Sicher => "sicher",
        Unsicher => "unsicher",
        Neu => "neu",
    });
    enum_wire!(lifeline_hub::abloesung::schichtplan::uebernahme::TrefferGrund {
        Kennung => "kennung",
        KennungName => "kennung_name",
        KennungOhneName => "kennung_ohne_name",
        NameTelefon => "name_telefon",
        Name => "name",
        Bezug => "bezug",
        Wahl => "wahl",
    });
    enum_wire!(lifeline_hub::abloesung::schichtplan::uebernahme::BlockZustand {
        Neu => "neu",
        Ergaenzt => "ergaenzt",
        Unveraendert => "unveraendert",
        Fehler => "fehler",
    });
    // Vorplanung (LLH-1585)
    enum_wire!(lifeline_hub::planung::PlanungPostenArt {
        Einheit => "einheit",
        Uhs => "uhs",
    } in lifeline_hub::planung::PlanungPostenArt::ALLE);
    // Wechsel aus dem Plan (LLH-1555, DB-CHECK in `migrations/0299_plan_wechsel_uhs_pause.sql`)
    enum_wire!(lifeline_hub::abloesung::schichtplan::vollzug::WechselArt {
        Uhs => "uhs",
        PauseBeginn => "pause_beginn",
        PauseEnde => "pause_ende",
    } in lifeline_hub::abloesung::schichtplan::vollzug::WechselArt::ALLE);
    // Wechsel-Leiste (LLH-1555 Welle 3): nur Wire, keine Spalte.
    enum_wire!(lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselEintragArt {
        Einheit => "einheit",
        Uhs => "uhs",
        PauseBeginn => "pause_beginn",
        PauseEnde => "pause_ende",
    } in lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselEintragArt::ALLE);
    enum_wire!(lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselEinheit {
        Wechsel => "wechsel",
        Beginn => "beginn",
        Ende => "ende",
    } in lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselEinheit::ALLE);
    enum_wire!(lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselStand {
        Offen => "offen",
        Vollzogen => "vollzogen",
        OhneSchicht => "ohne_schicht",
    } in lifeline_hub::abloesung::schichtplan::wechselpunkte::PlanWechselStand::ALLE);
}

#[test]
fn abloesung_art_und_besatzung_rolle_wire() {
    enum_wire!(lifeline_hub::abloesung::AbloesungArt {
        Einheit => "einheit",
        Besatzung => "besatzung",
    } in lifeline_hub::abloesung::AbloesungArt::ALLE);
    enum_wire!(lifeline_hub::abloesung::BesatzungRolle {
        Alt => "alt",
        Neu => "neu",
    } in lifeline_hub::abloesung::BesatzungRolle::ALLE);
}

/// LLH-1308: Verbleib der abgelösten Einheit (DB-CHECK `verbleib` in
/// `migrations/0261_abloesung_verbleib.sql`).
#[test]
fn abloesung_verbleib_wire() {
    enum_wire!(lifeline_hub::abloesung::AbloesungVerbleib {
        Ruhe => "ruhe",
        Bereitstellungsraum => "bereitstellungsraum",
        Entlassen => "entlassen",
    } in lifeline_hub::abloesung::AbloesungVerbleib::ALLE);
}

/// Herkunft des Beginns einer Schicht (LLH-1312, `migrations/0262_abloesung_beginn_quelle.sql`).
#[test]
fn abloesung_beginn_quelle_wire() {
    enum_wire!(lifeline_hub::abloesung::BeginnQuelle {
        Hand => "hand",
        Eintreffen => "eintreffen",
        Vollzug => "vollzug",
    } in lifeline_hub::abloesung::BeginnQuelle::ALLE);
}

/// `einsatz` seit LLH-1122 (Neubau in `migrations/0212_schichtmodell.sql`).
#[test]
fn abloesung_rhythmus_quelle_wire() {
    enum_wire_as_str!(lifeline_hub::abloesung::RhythmusQuelle {
        Abschnitt,
        Einheit,
        Einsatz,
    });
}

/// LLH-1122: Typ eines Schichtmodells, DB-CHECK in `migrations/0212_schichtmodell.sql`.
#[test]
fn schichtmodell_typ_wire() {
    enum_wire_as_str!(lifeline_hub::schichtmodell::SchichtmodellTyp {
        Rhythmus,
        Wechselzeiten,
    });
}

#[test]
fn abloesung_einstufung_wire() {
    enum_wire_as_str!(lifeline_hub::abloesung::Einstufung {
        Planmaessig,
        Vorwarnung,
        Ueberfaellig,
    });
}

/// LFH-552: Kräfte-Zeitachse. Art, Quelle und Marke tragen die DB-CHECK-Werte aus
/// `migrations/0130_kraefte_zeitachse.sql`; das Frontend (`kraefte/zeitachse.ts`) liest sie.
#[test]
fn zeitachse_art_wire() {
    enum_wire!(lifeline_hub::zeitachse::ZeitachseArt {
        Alarmierung => "alarmierung",
        Eintreffen => "eintreffen",
        Abloesung => "abloesung",
        Entlassung => "entlassung",
    } in lifeline_hub::zeitachse::ZeitachseArt::ALLE);
}

#[test]
fn zeitachse_quelle_wire() {
    enum_wire!(lifeline_hub::zeitachse::ZeitachseQuelle {
        Status => "status",
        Einheit => "einheit",
        Abloesung => "abloesung",
        Nachtrag => "nachtrag",
        Disposition => "disposition",
        Bereitstellungsraum => "bereitstellungsraum",
    } in lifeline_hub::zeitachse::ZeitachseQuelle::ALLE);
}

#[test]
fn beendet_als_wire() {
    enum_wire!(lifeline_hub::entlassung::BeendetAls {
        Entlassen => "entlassen",
        Storniert => "storniert",
    } in lifeline_hub::entlassung::BeendetAls::ALLE);
}

#[test]
fn zeitachse_marke_wire() {
    enum_wire!(lifeline_hub::zeitachse::ZeitachseMarke {
        Alarmierung => "alarmierung",
        Eintreffen => "eintreffen",
        Entlassung => "entlassung",
    } in lifeline_hub::zeitachse::ZeitachseMarke::ALLE);
}

/// LFH-554: Informationstelefon. Anliegen und Status tragen die DB-CHECK-Werte aus
/// `migrations/0129_presse.sql`.
#[test]
fn infotelefon_anliegen_wire() {
    enum_wire!(lifeline_hub::infotelefon::InfotelefonAnliegen {
        Vermisstensuche => "vermisstensuche",
        AuskunftLage => "auskunft_lage",
        Hinweis => "hinweis",
        Hilfeangebot => "hilfeangebot",
        Beschwerde => "beschwerde",
        Presse => "presse",
        Sonstiges => "sonstiges",
    } in lifeline_hub::infotelefon::InfotelefonAnliegen::ALLE);
}

#[test]
fn infotelefon_status_wire() {
    enum_wire!(lifeline_hub::infotelefon::InfotelefonStatus {
        Offen => "offen",
        Erledigt => "erledigt",
    } in lifeline_hub::infotelefon::InfotelefonStatus::ALLE);
}

/// LFH-639: Betreuung. Die vier Enums tragen die DB-CHECK-Werte aus
/// `migrations/0117_betreuung.sql` und sind hier gegen die Literale gepinnt.
#[test]
fn betreuung_erhebung_wire() {
    enum_wire!(lifeline_hub::betreuung::Erhebung {
        Gezaehlt => "gezaehlt",
        Geschaetzt => "geschaetzt",
    } in lifeline_hub::betreuung::Erhebung::ALLE);
}

#[test]
fn betreuung_raeumungszustand_wire() {
    enum_wire!(lifeline_hub::betreuung::Raeumungszustand {
        Angeordnet => "angeordnet",
        Laeuft => "laeuft",
        Geraeumt => "geraeumt",
        Aufgehoben => "aufgehoben",
    } in lifeline_hub::betreuung::Raeumungszustand::ALLE);
}

/// LFH-690: Vorgang und Stammdatenart des Demo-Berichts. Der Bericht liegt später als JSON am
/// Import-Kopf — ein geänderter Wire-Wert machte gespeicherte Berichte unlesbar.
#[test]
fn demo_bericht_enums_wire() {
    enum_wire!(lifeline_hub::demo::DemoVorgang {
        Importiert => "importiert",
        Entfernt => "entfernt",
    });
    enum_wire!(lifeline_hub::demo::DemoStammdatenArt {
        Fahrzeug => "fahrzeug",
        Personal => "personal",
        Material => "material",
        EinheitVorlage => "einheit_vorlage",
        Schichtmodell => "schichtmodell",
        Planung => "planung",
        Konto => "konto",
        Qualifikation => "qualifikation",
        Einheitenstatus => "fahrzeug_status",
        ZeichenBegriff => "zeichen_begriff",
        UebungDrehbuch => "uebung_drehbuch",
    });
    // LLH-1576: Die Lage steht im Pfad und als `szenario` am Import-Kopf (CHECK in 0290).
    enum_wire!(lifeline_hub::demo::DemoLage {
        Starkregen => "starkregen",
        Stadtfest => "stadtfest",
    } in lifeline_hub::demo::DemoLage::ALLE);
    // LLH-2316: Rolle eines Übungskontos in der Import-Antwort.
    enum_wire!(lifeline_hub::demo::uebungskonten::UebungskontoRolle {
        Fuehrung => "fuehrung",
        Mitarbeit => "mitarbeit",
    });
}

#[test]
fn betreuung_betreuungsstelle_art_wire() {
    enum_wire!(lifeline_hub::betreuung::BetreuungsstelleArt {
        Anlaufstelle => "anlaufstelle",
        Betreuungsstelle => "betreuungsstelle",
        Betreuungsplatz => "betreuungsplatz",
        Notunterkunft => "notunterkunft",
    } in lifeline_hub::betreuung::BetreuungsstelleArt::ALLE);
}

/// LLH-1612 (design.md D4/D5): Belegungsart, Herkunft einer Belegungsmeldung und Kostform.
#[test]
fn registrierstelle_wire() {
    enum_wire!(lifeline_hub::betreuung::Belegungsart {
        Gezaehlt => "gezaehlt",
        Namentlich => "namentlich",
    } in lifeline_hub::betreuung::Belegungsart::ALLE);
    enum_wire!(lifeline_hub::betreuung::BelegungQuelle {
        Meldung => "meldung",
        Registrierung => "registrierung",
    } in lifeline_hub::betreuung::BelegungQuelle::ALLE);
    enum_wire!(lifeline_hub::person::Kostform {
        Normal => "normal",
        Vegetarisch => "vegetarisch",
        Vegan => "vegan",
        OhneSchwein => "ohne_schwein",
        DiaetAllergenarm => "diaet_allergenarm",
        SaeuglingKleinkind => "saeugling_kleinkind",
    } in lifeline_hub::person::Kostform::ALLE);
}

#[test]
fn betreuung_betreuungsstelle_status_wire() {
    enum_wire!(lifeline_hub::betreuung::BetreuungsstelleStatus {
        Vorbereitet => "vorbereitet",
        InBetrieb => "in_betrieb",
        Geschlossen => "geschlossen",
    } in lifeline_hub::betreuung::BetreuungsstelleStatus::ALLE);
}

/// LFH-298: SSE-Wire-Event-Namen als BE↔FE-Kontrakt. `LiveEvent` ist die Wahrheitsquelle der
/// Wire-Event-Namen — die Emitter routen über `as_str()`, utoipa erzeugt daraus die
/// FE-Union (`types.generated.ts`). Pinnt jede Variante gegen ihr load-bearing Wire-Literal
/// (aus der Mapping-Tabelle kopiert, NICHT aus dem Variantennamen abgeleitet — sonst fällt ein
/// geändertes Literal nicht auf).
///
/// Zusätzlich (LFH-312): jede Variante muss in `LiveEvent::ALLE` stehen — dem Slice, über das
/// die SSE-Gate-Tests in `crates/lifeline-einsatz/src/live/mod.rs` iterieren.
#[test]
fn live_event_wire() {
    enum_wire!(lifeline_hub::live::LiveEvent {
        Uhs => "uhs",
        Schaden => "schaden",
        Fahrzeug => "fahrzeug",
        Material => "material",
        Tier => "tier",
        LageZone => "lage_zone",
        FreiesZeichen => "freies_zeichen",
        Gefahr => "gefahr",
        Einheit => "einheit",
        Abschnitt => "abschnitt",
        Person => "person",
        Personal => "personal",
        Lagebericht => "lagebericht",
        Chat => "chat",
        Erinnerung => "erinnerung",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        Meldung => "meldung",
        MeldungVorschlag => "meldung_vorschlag",
        Bereitstellungsraum => "bereitstellungsraum",
        KarteBild => "karte_bild",
        KarteFremdebene => "karte_fremdebene",
        Etb => "etb",
        Befehl => "befehl",
        Ausgang => "ausgang",
        Lagebesprechung => "lagebesprechung",
        Fernmeldewesen => "fernmeldewesen",
        Dokument => "dokument",
        DokumentEingang => "dokument_eingang",
        Abloesung => "abloesung",
        Betreuung => "betreuung",
        Evakuierung => "evakuierung",
        Verpflegung => "verpflegung",
        Infotelefon => "infotelefon",
        KartenAnsicht => "karten_ansicht",
        LageSnapshot => "lage_snapshot",
        Sofortmeldung => "sofortmeldung",
        Einsatz => "einsatz",
        Mitglieder => "mitglieder",
        Benachrichtigung => "benachrichtigung",
        Praesenz => "praesenz",
        Helfer => "helfer",
        HelferAuftrag => "helfer_auftrag",
        HelferAlarm => "helfer_alarm",
        HelferAlarmEnde => "helfer_alarm_ende",
        Sprechgruppe => "sprechgruppe",
        Lagged => "lagged",
    } in lifeline_hub::live::LiveEvent::ALLE);
}

/// Gerätestrom der Android-App (LLH-2633, ADR-0197): eigene Familie neben `LiveEvent`; der Leser
/// der App (`Meldungsleser` in `android/kern`) kennt dieselben Namen.
#[test]
fn android_push_ereignis_wire() {
    enum_wire!(lifeline_hub::android_push::AndroidPushEreignis {
        Benachrichtigung => "benachrichtigung",
        Quittiert => "quittiert",
        Stand => "stand",
    } in lifeline_hub::android_push::AndroidPushEreignis::ALLE);
}

/// Org-Ereignisse (LFH-734): eigene Familie neben `LiveEvent`, auf derselben Verbindung. Das
/// Frontend pinnt dieselbe Menge gegen `ORG_STREAM_EVENTS` (`orgLiveEvent.contract.test.ts`);
/// die Disjunktheit zu `LiveEvent` prüft `crates/lifeline-einsatz/src/live/org.rs`.
#[test]
fn org_live_event_wire() {
    enum_wire!(lifeline_hub::live::org::OrgLiveEvent {
        Einsatzliste => "einsatzliste",
        Stammdaten => "stammdaten",
        OrgBenachrichtigung => "org_benachrichtigung",
        Planung => "planung",
        Einsatzvorschlaege => "einsatzvorschlaege",
    } in lifeline_hub::live::org::OrgLiveEvent::ALLE);
}

/// Alarmübernahme (LLH-1192): Profil des Einwurf-Zugangs und Deutung je Meldung (CHECK in 0481),
/// Art der Normalform (`kind`), Herkunft und Zustand eines Einsatzvorschlags.
#[test]
fn alarmuebernahme_wire() {
    enum_wire!(lifeline_hub::alarmuebernahme::Profil {
        Normalform => "normalform",
        Boswatch => "boswatch",
        Fireboard => "fireboard",
        Fe2 => "fe2",
        Divera => "divera",
        Postfach => "postfach",
    });
    enum_wire!(lifeline_hub::adapter::postfach::mail::MailProfil {
        Freitext => "freitext",
        Normalform => "normalform",
        Fireboard => "fireboard",
        Fe2 => "fe2",
    });
    enum_wire!(lifeline_hub::alarmuebernahme::AlarmArt {
        Neu => "neu",
        Nachtrag => "nachtrag",
        Abbruch => "abbruch",
        Abschluss => "abschluss",
    });
    enum_wire!(lifeline_hub::alarmuebernahme::Deutung {
        Vorschlag => "vorschlag",
        Beendet => "beendet",
        OhneFreigabe => "ohne_freigabe",
        Ungedeutet => "ungedeutet",
        OhneVorschlag => "ohne_vorschlag",
        Veraltet => "veraltet",
        Frueher => "frueher",
        NachEntscheidung => "nach_entscheidung",
    });
    enum_wire!(lifeline_hub::alarmuebernahme::repo::QuelleArt {
        Einwurf => "einwurf",
        Maschine => "maschine",
        Probe => "probe",
        Veranstaltung => "veranstaltung",
        Adapter => "adapter",
    });
    enum_wire!(lifeline_hub::alarmuebernahme::repo::VorschlagZustand {
        Offen => "offen",
        Abgelaufen => "abgelaufen",
        Angenommen => "angenommen",
        Verknuepft => "verknuepft",
        Verworfen => "verworfen",
        Beendet => "beendet",
    });
}

/// Spalten der Vorgabe je Funktion (LLH-1421): die Führungsfunktionen mit ihren Wire-Werten und
/// `ohne`. Dass es genau der Katalog ist, pinnt
/// `benachrichtigung::vorgabe::tests::spalten_sind_der_funktionskatalog_und_ohne`.
#[test]
fn benachrichtigung_vorgabe_funktion_wire() {
    enum_wire!(lifeline_hub::benachrichtigung::vorgabe::VorgabeFunktion {
        El => "el",
        S1 => "s1",
        S2 => "s2",
        S3 => "s3",
        S4 => "s4",
        S5 => "s5",
        S6 => "s6",
        S7 => "s7",
        Fuehrungshilfspersonal => "fuehrungshilfspersonal",
        Fachberater => "fachberater",
        Ohne => "ohne",
    } in lifeline_hub::benachrichtigung::vorgabe::VorgabeFunktion::ALLE);
}

/// Benachrichtigungen (LLH-1207): Katalog, Stufe und Bezug. Die CHECK-Listen der Migration
/// pinnt `benachrichtigung::tests::check_listen_entsprechen_dem_katalog`.
#[test]
fn benachrichtigung_wire() {
    enum_wire!(lifeline_hub::benachrichtigung::BenachrichtigungStufe {
        Alarm => "alarm",
        Hinweis => "hinweis",
        Still => "still",
    } in lifeline_hub::benachrichtigung::BenachrichtigungStufe::ALLE);
    enum_wire!(lifeline_hub::benachrichtigung::BenachrichtigungArt {
        Sofortmeldung => "sofortmeldung",
        SofortmeldungEskaliert => "sofortmeldung_eskaliert",
        AuftragUeberfaellig => "auftrag_ueberfaellig",
        AbloesungFaellig => "abloesung_faellig",
        ErinnerungFaellig => "erinnerung_faellig",
        AbloesungVorwarnung => "abloesung_vorwarnung",
        AbloesungPlanung => "abloesung_planung",
        AbloesungAbloeser => "abloesung_abloeser",
        PlanWechselFaellig => "plan_wechsel_faellig",
        AuftragErteilt => "auftrag_erteilt",
        AuftragQuittiert => "auftrag_quittiert",
        AuftragErledigt => "auftrag_erledigt",
        AuftragAbgelehnt => "auftrag_abgelehnt",
        Befehl => "befehl",
        Lagebericht => "lagebericht",
        Meldung => "meldung",
        RueckmeldungUeberfaellig => "rueckmeldung_ueberfaellig",
        DienstZuLang => "dienst_zu_lang",
        LagebesprechungVorher => "lagebesprechung_vorher",
        LagebesprechungFaellig => "lagebesprechung_faellig",
        NachforderungStatus => "nachforderung_status",
        NachforderungUeberfaellig => "nachforderung_ueberfaellig",
        Gefahr => "gefahr",
        GefahrVerschaerft => "gefahr_verschaerft",
        SichtungEins => "sichtung_eins",
        Vermisstenmeldung => "vermisstenmeldung",
        WiederVerfuegbar => "wieder_verfuegbar",
        ChatErwaehnung => "chat_erwaehnung",
        SpeicherKontingent => "speicher_kontingent",
        KopplungLaeuftAb => "kopplung_laeuft_ab",
        EinsatzAufnahme => "einsatz_aufnahme",
        EinsatzNeu => "einsatz_neu",
        Unwetter => "unwetter",
        FuehrungUngueltig => "fuehrung_ungueltig",
        FuehrungUebernommen => "fuehrung_uebernommen",
        FuehrungAngefragt => "fuehrung_angefragt",
        AdapterEingriff => "adapter_eingriff",
        AdapterGestoert => "adapter_gestoert",
        AdapterWiederOk => "adapter_wieder_ok",
        AufbewahrungOhneFrist => "aufbewahrung_ohne_frist",
        EinsatzleitungNotweg => "einsatzleitung_notweg",
        BruchstelleOffen => "bruchstelle_offen",
        EinsatzArchiviert => "einsatz_archiviert",
        Einsatzvorschlag => "einsatzvorschlag",
    } in lifeline_hub::benachrichtigung::BenachrichtigungArt::ALLE);
    enum_wire!(lifeline_hub::benachrichtigung::BenachrichtigungBezugTyp {
        Einsatz => "einsatz",
        Meldung => "meldung",
        LageUebernahme => "lage_uebernahme",
        Auftrag => "auftrag",
        AuftragEmpfaenger => "auftrag_empfaenger",
        Befehl => "befehl",
        Lagebericht => "lagebericht",
        Erinnerung => "erinnerung",
        Abloesung => "abloesung",
        AbloeserAlarmiert => "abloeser_alarmiert",
        AbloeserEingetroffen => "abloeser_eingetroffen",
        AbloeserBrEingetroffen => "abloeser_br_eingetroffen",
        AbloeserAbgerufen => "abloeser_abgerufen",
        AbloeserEntfallen => "abloeser_entfallen",
        AbloeserAlarmierungGestrichen => "abloeser_alarmierung_gestrichen",
        AbloeserEintreffenGestrichen => "abloeser_eintreffen_gestrichen",
        AbloeserWiederhergestellt => "abloeser_wiederhergestellt",
        SchichtplanWechsel => "schichtplan_wechsel",
        Lagebesprechung => "lagebesprechung",
        Nachforderung => "nachforderung",
        NachforderungAngefordert => "nachforderung_angefordert",
        NachforderungZugesagt => "nachforderung_zugesagt",
        NachforderungUnterwegs => "nachforderung_unterwegs",
        NachforderungEingetroffen => "nachforderung_eingetroffen",
        NachforderungAbgelehnt => "nachforderung_abgelehnt",
        Gefahrengebiet => "gefahrengebiet",
        Person => "person",
        Einheit => "einheit",
        Fahrzeug => "fahrzeug",
        GeraetKopplung => "geraet_kopplung",
        ChatNachricht => "chat_nachricht",
        Adapter => "adapter",
        Einsatzvorschlag => "einsatzvorschlag",
    } in lifeline_hub::benachrichtigung::BenachrichtigungBezugTyp::ALLE);
    enum_wire!(lifeline_hub::uebernahme::UebernahmeBezugTyp {
        Meldung => "meldung",
        Auftrag => "auftrag",
        Abloesung => "abloesung",
        Person => "person",
    } in lifeline_hub::uebernahme::UebernahmeBezugTyp::ALLE);
}

// ───────────────────────── Inventar-Guard (LFH-312) ─────────────────────────
//
// Die Makro-Exhaustiveness oben erzwingt Vollständigkeit nur JE GELISTETEM Enum. Ein NEU in
// `src/api_doc.rs` registriertes Enum bliebe still ungepinnt — das schließt der Guard unten.
//
// Idiom wie `tests/json_extractor_guard.rs`: Quelltext lesen und per Klammer-Tiefenzähler
// schneiden, bewusst ohne `regex`-Dependency.
//
// GRENZE DES GUARDS (bewusst, damit ihn niemand für stärker hält, als er ist):
// Er erkennt Enums per Textsuche nach `pub enum <Name>` im Quellbaum, nicht per Typsystem.
// Ein unter anderem Namen re-exportiertes und so registriertes Schema entginge ihm. Vertretbar,
// weil `src/api_doc.rs` durchgehend voll qualifizierte `crate::…`-Pfade nutzt.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// Entfernt Zeilenkommentare, damit ein `crate::…`-Pfad in einem Kommentar nicht als
/// Registrierung zählt.
fn ohne_zeilenkommentare(quelle: &str) -> String {
    quelle
        .lines()
        .map(|z| match z.find("//") {
            Some(i) => &z[..i],
            None => z,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Schneidet den Inhalt des ersten `schemas( … )`-Blocks per Klammer-Tiefe und liefert daraus
/// jeden `crate::…`-Pfad in Quelltext-Reihenfolge.
fn schema_pfade_aus(quelle: &str) -> Vec<String> {
    let quelle = ohne_zeilenkommentare(quelle);
    let Some(start) = quelle.find("schemas(") else {
        return Vec::new();
    };
    let open = start + "schemas".len();
    let Some(inhalt) = klammer_inhalt(&quelle, open) else {
        return Vec::new();
    };

    let mut pfade = Vec::new();
    let mut suche_ab = 0usize;
    while let Some(rel) = inhalt[suche_ab..].find("crate::") {
        let pos = suche_ab + rel;
        let ende = inhalt[pos..]
            .find(|c: char| !(c.is_alphanumeric() || c == '_' || c == ':'))
            .map_or(inhalt.len(), |off| pos + off);
        pfade.push(inhalt[pos..ende].trim_end_matches(':').to_string());
        suche_ab = ende;
    }
    pfade
}

/// Inhalt der Klammergruppe, die bei `open` (Index der öffnenden Klammer) beginnt — ohne die
/// Klammern selbst. `None`, wenn die Gruppe unbalanciert ist.
fn klammer_inhalt(quelle: &str, open: usize) -> Option<&str> {
    let bytes = quelle.as_bytes();
    if bytes.get(open) != Some(&b'(') {
        return None;
    }
    let mut tiefe = 0i32;
    for (offset, &b) in bytes[open..].iter().enumerate() {
        match b {
            b'(' => tiefe += 1,
            b')' => {
                tiefe -= 1;
                if tiefe == 0 {
                    return Some(&quelle[open + 1..open + offset]);
                }
            }
            _ => {}
        }
    }
    None
}

/// Alle `pub enum <Name>` unterhalb der übergebenen Wurzeln.
fn enum_namen_im_quellbaum(wurzeln: &[&str]) -> BTreeSet<String> {
    let mut namen = BTreeSet::new();
    for wurzel in wurzeln {
        sammle_enum_namen(Path::new(wurzel), &mut namen);
    }
    namen
}

fn sammle_enum_namen(pfad: &Path, namen: &mut BTreeSet<String>) {
    let Ok(eintraege) = fs::read_dir(pfad) else {
        return;
    };
    for eintrag in eintraege.filter_map(Result::ok) {
        let p = eintrag.path();
        if p.is_dir() {
            sammle_enum_namen(&p, namen);
        } else if p.extension().is_some_and(|e| e == "rs") {
            let Ok(quelle) = fs::read_to_string(&p) else {
                continue;
            };
            let mut suche_ab = 0usize;
            while let Some(rel) = quelle[suche_ab..].find("pub enum ") {
                let pos = suche_ab + rel + "pub enum ".len();
                let ende = quelle[pos..]
                    .find(|c: char| !(c.is_alphanumeric() || c == '_'))
                    .map_or(quelle.len(), |off| pos + off);
                if ende > pos {
                    namen.insert(quelle[pos..ende].to_string());
                }
                suche_ab = ende;
            }
        }
    }
}

/// Nur die ARGUMENTBEREICHE der Wire-Makros — der Text zwischen `enum_wire_as_str!(` bzw.
/// `enum_wire!(` und der zugehörigen schließenden Klammer.
///
/// Das ist der Kern des Guards: ein `contains` über die ganze Datei wäre wertlos gewesen, weil
/// vor LFH-312 jeder Enum-Name schon im `use`-Block stand — und ein Name in einem Kommentar
/// oder einer Fehlermeldung darf den Guard ebenfalls nicht befriedigen.
fn makro_bereiche_aus(quelle: &str) -> Vec<String> {
    let mut bereiche = Vec::new();
    for makro in ["enum_wire_as_str!(", "enum_wire!("] {
        let mut suche_ab = 0usize;
        while let Some(rel) = quelle[suche_ab..].find(makro) {
            let open = suche_ab + rel + makro.len() - 1;
            suche_ab = open + 1;
            if let Some(inhalt) = klammer_inhalt(quelle, open) {
                bereiche.push(inhalt.to_string());
            }
        }
    }
    bereiche
}

/// Exaktes Pfad-Token-Match: `…::tier::AbschlussGrund` darf nicht auf
/// `…::schaden::AbschlussGrund` und `…::Geschlecht` nicht auf `…::TierGeschlecht` passen.
fn pfad_kommt_vor(text: &str, pfad: &str) -> bool {
    let ist_pfad_zeichen = |c: char| c.is_alphanumeric() || c == '_' || c == ':';
    let mut suche_ab = 0usize;
    while let Some(rel) = text[suche_ab..].find(pfad) {
        let pos = suche_ab + rel;
        let davor_ok = text[..pos]
            .chars()
            .next_back()
            .is_none_or(|c| !ist_pfad_zeichen(c));
        let danach_ok = text[pos + pfad.len()..]
            .chars()
            .next()
            .is_none_or(|c| !ist_pfad_zeichen(c));
        if davor_ok && danach_ok {
            return true;
        }
        suche_ab = pos + pfad.len();
    }
    false
}

/// Jede `ToSchema`-Enum-Registrierung aus `src/api_doc.rs` muss als voll qualifizierter Pfad in
/// einem Wire-Makro dieser Datei stehen. Ohne diesen Guard bliebe ein neu registriertes Enum
/// still ungepinnt — die Makro-Exhaustiveness greift erst, wenn das Enum überhaupt gelistet ist.
#[test]
fn jedes_toschema_enum_ist_gepinnt() {
    let api_doc = fs::read_to_string("src/api_doc.rs").expect("src/api_doc.rs lesbar");
    let schema_pfade = schema_pfade_aus(&api_doc);
    // Leerlauf-Schutz: bricht, wenn die Extraktion durch eine Formatierungsänderung leer läuft
    // (Stand LFH-312: 149 Schema-Einträge).
    assert!(
        schema_pfade.len() >= 130,
        "nur {} Schema-Registrierungen aus src/api_doc.rs extrahiert — Extraktion kaputt?",
        schema_pfade.len()
    );

    let enum_namen = enum_namen_im_quellbaum(&["src", "crates"]);
    let enum_pfade: Vec<&String> = schema_pfade
        .iter()
        .filter(|p| {
            p.rsplit("::")
                .next()
                .is_some_and(|name| enum_namen.contains(name))
        })
        .collect();
    // Leerlauf-Schutz. Gezählt werden PFADE (Stand LFH-312: 62) bei 61 distinkten NAMEN —
    // `schaden::AbschlussGrund` und `tier::AbschlussGrund` heißen gleich. Bewusst `>=` statt
    // einer harten Zahl: die darf wachsen, aber nicht still fallen.
    assert!(
        enum_pfade.len() >= 55,
        "nur {} Enum-Registrierungen erkannt — Enum-Erkennung kaputt?",
        enum_pfade.len()
    );

    let bereiche = makro_bereiche_aus(include_str!("enum_wire_kontrakt.rs"));
    // Leerlauf-Schutz: ohne Argumentbereiche wäre die Hauptassertion trivial rot.
    assert!(
        !bereiche.is_empty(),
        "keine enum_wire!/enum_wire_as_str!-Argumentbereiche gefunden — Schnitt kaputt?"
    );
    let gepinnt = bereiche.join("\n");

    let fehlend: Vec<String> = enum_pfade
        .iter()
        .map(|p| p.replace("crate::", "lifeline_hub::"))
        .filter(|p| !pfad_kommt_vor(&gepinnt, p))
        .collect();
    assert!(
        fehlend.is_empty(),
        "In src/api_doc.rs registriert, aber in tests/enum_wire_kontrakt.rs NICHT per \
         enum_wire!/enum_wire_as_str! gepinnt:\n  {}\n\
         Jedes ToSchema-Enum braucht einen Block mit voll qualifiziertem Pfad — sonst kann die \
         generierte utoipa-Union still vom echten Serde-Wire abweichen.",
        fehlend.join("\n  ")
    );
}

#[test]
fn schema_pfade_aus_liest_den_schemas_block() {
    let quelle = "#[openapi(components(schemas(\n    crate::a::Foo,\n    // ein Kommentar mit crate::x::Ignoriert\n    crate::b::Bar,\n)))]";
    assert_eq!(
        schema_pfade_aus(quelle),
        vec!["crate::a::Foo".to_string(), "crate::b::Bar".to_string()]
    );
}

#[test]
fn makro_bereiche_sehen_nur_die_makro_argumente() {
    // Genau der Fall, der den Guard vor LFH-312 wertlos gemacht hätte: der Name aus dem
    // `use`-Block darf NICHT als gepinnt gelten.
    let quelle = "use lifeline_hub::aa::Foo;\nenum_wire_as_str!(lifeline_hub::bb::Bar { X });\n";
    let bereiche = makro_bereiche_aus(quelle);
    assert_eq!(bereiche.len(), 1);
    assert!(pfad_kommt_vor(&bereiche[0], "lifeline_hub::bb::Bar"));
    assert!(!pfad_kommt_vor(&bereiche[0], "lifeline_hub::aa::Foo"));
}

#[test]
fn makro_bereiche_trennen_beide_makronamen() {
    let quelle = "enum_wire!(lifeline_hub::cc::Orphan { X => \"x\" });\nenum_wire_as_str!(lifeline_hub::dd::MitAsStr { Y });\n";
    let bereiche = makro_bereiche_aus(quelle);
    assert_eq!(bereiche.len(), 2);
    let alle = bereiche.join("\n");
    assert!(pfad_kommt_vor(&alle, "lifeline_hub::cc::Orphan"));
    assert!(pfad_kommt_vor(&alle, "lifeline_hub::dd::MitAsStr"));
}

#[test]
fn pfad_match_ist_token_genau() {
    let text = "lifeline_hub::schaden::AbschlussGrund { Behoben } lifeline_hub::tier::TierGeschlecht { Weiblich }";
    assert!(pfad_kommt_vor(
        text,
        "lifeline_hub::schaden::AbschlussGrund"
    ));
    // Namensgleiches Enum aus einem anderen Modul zählt NICHT als gepinnt.
    assert!(!pfad_kommt_vor(text, "lifeline_hub::tier::AbschlussGrund"));
    // Kein Substring-Fehlpass: TierGeschlecht befriedigt Geschlecht nicht.
    assert!(!pfad_kommt_vor(text, "lifeline_hub::person::Geschlecht"));
}

/// LFH-892/LFH-1040/LLH-1048/LLH-1579/LLH-2721: Gerätekopplung. Die Ansichten stehen als CHECK
/// in `migrations/0498_geraet_kopplung_leitstelle.sql`; das Frontend wählt nach ihnen Hülle
/// und Startseite, nach der Bindungsart die Stellenauswahl der Kopplungsmaske.
#[test]
fn geraet_kopplung_wire() {
    enum_wire!(lifeline_hub::geraet::Funktionsansicht {
        UhsTablet => "uhs-tablet",
        UhsLaptop => "uhs-laptop",
        Lagemonitor => "lagemonitor",
        Betreuungsstelle => "betreuungsstelle",
        Bereitstellungsraum => "bereitstellungsraum",
        Einsatzabschnitt => "einsatzabschnitt",
        Verpflegung => "verpflegung",
        Einheit => "einheit",
        Helfer => "helfer",
        Leitstelle => "leitstelle",
    } in lifeline_hub::geraet::Funktionsansicht::ALLE);
    enum_wire!(lifeline_hub::geraet::Bindungsart {
        Uhs => "uhs",
        Betreuungsstelle => "betreuungsstelle",
        Bereitstellungsraum => "bereitstellungsraum",
        Einsatzabschnitt => "einsatzabschnitt",
        Verpflegungsstelle => "verpflegungsstelle",
        Einheit => "einheit",
    } in lifeline_hub::geraet::Bindungsart::ALLE);
    enum_wire!(lifeline_hub::geraet::repo::KopplungStatus {
        Wartend => "wartend",
        Aktiv => "aktiv",
        Abgelaufen => "abgelaufen",
        Widerrufen => "widerrufen",
    });
}

/// LLH-1040: Verpflegungsstelle (Art, Status wie beim Bereitstellungsraum) und Verpflegungsart
/// des Zeitfensters. Die Wörter stehen als CHECK in `migrations/0206_verpflegungsstelle.sql`.
#[test]
fn verpflegungsstelle_wire() {
    enum_wire!(lifeline_hub::verpflegung::stelle::VerpflegungsstelleArt {
        Feldkueche => "feldkueche",
        Ausgabestelle => "ausgabestelle",
        Zufuehrung => "zufuehrung",
    } in lifeline_hub::verpflegung::stelle::VerpflegungsstelleArt::ALLE);
    enum_wire!(lifeline_hub::verpflegung::stelle::VerpflegungsstelleStatus {
        Geplant => "geplant",
        Aktiv => "aktiv",
        Aufgeloest => "aufgeloest",
    } in lifeline_hub::verpflegung::stelle::VerpflegungsstelleStatus::ALLE);
    enum_wire!(lifeline_hub::verpflegung::Verpflegungsart {
        Warm => "warm",
        Kalt => "kalt",
        Getraenke => "getraenke",
    } in lifeline_hub::verpflegung::Verpflegungsart::ALLE);
}

#[test]
fn public_api_error_code_wire() {
    enum_wire!(lifeline_hub::public_api::ErrorCode {
        InvalidField => "invalid_field",
        Unauthorized => "unauthorized",
        MissingScope => "missing_scope",
        TlsRequired => "tls_required",
        NotFound => "not_found",
        MethodNotAllowed => "method_not_allowed",
        Conflict => "conflict",
        FuehrungElsewhere => "fuehrung_elsewhere",
        IncidentNotReleased => "incident_not_released",
        CursorExpired => "cursor_expired",
        PayloadTooLarge => "payload_too_large",
        Unprocessable => "unprocessable",
        RateLimited => "rate_limited",
        InternalError => "internal_error",
        Unavailable => "unavailable",
    } in lifeline_hub::public_api::ErrorCode::ALLE);
}

/// `GET /api/v1/situation` (LLH-1638): eigene Enums der öffentlichen API. Ihre Werte sind Vertrag; ein
/// Wert kommt nur hinzu.
#[test]
fn public_api_lage_wire() {
    enum_wire!(lifeline_hub::public_api::lage::LageEinsatzart {
        Realeinsatz => "realeinsatz",
        Uebung => "uebung",
        Sanitaetsdienst => "sanitaetsdienst",
        Bereitstellung => "bereitstellung",
    } in lifeline_hub::public_api::lage::LageEinsatzart::ALLE);
    enum_wire!(lifeline_hub::public_api::lage::LageUhsKind {
        Patientenablage => "patientenablage",
        Behandlungsplatz => "behandlungsplatz",
        Verletztensammelstelle => "verletztensammelstelle",
        Sonstige => "sonstige",
    } in lifeline_hub::public_api::lage::LageUhsKind::ALLE);
    enum_wire!(lifeline_hub::public_api::lage::LageUhsState {
        Geplant => "geplant",
        Aktiv => "aktiv",
        Aufgeloest => "aufgeloest",
    } in lifeline_hub::public_api::lage::LageUhsState::ALLE);
    enum_wire!(lifeline_hub::public_api::lage::LageZoneKind {
        Gefahrengebiet => "gefahrengebiet",
        Absperrbereich => "absperrbereich",
        Absperrgrenze => "absperrgrenze",
        Sperrgebiet => "sperrgebiet",
    } in lifeline_hub::public_api::lage::LageZoneKind::ALLE);
}

#[test]
fn zeilen_art_wire() {
    enum_wire!(lifeline_hub::error::ZeilenArt {
        Personal => "personal",
        Fahrzeug => "fahrzeug",
        Material => "material",
        Planschicht => "planschicht",
        Dateizeile => "dateizeile",
    } in lifeline_hub::error::ZeilenArt::ALLE);
}

#[test]
fn lese_sperre_wire() {
    enum_wire!(lifeline_hub::error::LeseSperre {
        KeinMitglied => "kein_mitglied",
        NachlaufAbgelaufen => "nachlauf_abgelaufen",
        NichtMehrLesbar => "nicht_mehr_lesbar",
    } in lifeline_hub::error::LeseSperre::ALLE);
}

#[test]
fn fremdebene_quelle_wire() {
    enum_wire!(lifeline_hub::karte_fremdebene::FremdebeneQuelle {
        Datei => "datei",
        Url => "url",
    } in lifeline_hub::karte_fremdebene::FremdebeneQuelle::ALLE);
}

#[test]
fn fremdebene_fehler_wire() {
    enum_wire!(lifeline_hub::karte_fremdebene::FremdebeneFehler {
        Unlesbar => "unlesbar",
        Dtd => "dtd",
        ZuGross => "zu_gross",
        ZuUmfangreich => "zu_umfangreich",
        ZuVieleObjekte => "zu_viele_objekte",
        Leer => "leer",
        Koordinaten => "koordinaten",
        Virus => "virus",
        NichtErreichbar => "nicht_erreichbar",
        Weiterleitung => "weiterleitung",
        Abgelehnt => "abgelehnt",
        Status => "status",
        ZielIntern => "ziel_intern",
        Zeitlimit => "zeitlimit",
    } in lifeline_hub::karte_fremdebene::FremdebeneFehler::ALLE);
}

#[test]
fn vorschau_zustand_wire() {
    enum_wire!(lifeline_hub::einheit::aus_vorlage::VorschauZustand {
        Neu => "neu",
        Frei => "frei",
        Gebunden => "gebunden",
        AusserDienst => "ausser_dienst",
        Entlassen => "entlassen",
    } in lifeline_hub::einheit::aus_vorlage::VorschauZustand::ALLE);
}

#[test]
fn vorschau_material_zustand_wire() {
    enum_wire!(lifeline_hub::einheit::aus_vorlage::VorschauMaterialZustand {
        Neu => "neu",
        AusserDienst => "ausser_dienst",
        ImEinsatz => "im_einsatz",
    } in lifeline_hub::einheit::aus_vorlage::VorschauMaterialZustand::ALLE);
}

#[test]
fn richtwert_herkunft_wire() {
    enum_wire!(lifeline_hub::unterkunft::RichtwertHerkunft {
        Basis => "basis",
        Org => "org",
        Einsatz => "einsatz",
    });
}

#[test]
fn lagebild_extern_wire() {
    enum_wire!(lifeline_hub::lagebild_extern::LagebildStufe {
        Lagebild => "lagebild",
        Oeffentlich => "oeffentlich",
    });
    enum_wire!(lifeline_hub::lagebild_extern::LagebildDauer {
        ZweiStunden => "2h",
        ZwoelfStunden => "12h",
        VierundzwanzigStunden => "24h",
        Einsatzende => "einsatzende",
    });
}

/// Präsenz an Einzelangaben (LLH-1946): dieselben Werte wie `objekt_art` des Änderungsvermerks.
#[test]
fn praesenz_objekt_wire() {
    enum_wire!(lifeline_hub::live::praesenz::PraesenzObjekt {
        Einsatz => "einsatz",
        Einheit => "einheit",
        Fuehrungsstelle => "fuehrungsstelle",
    });
}

/// Rolle einer Zeitstelle in Servertexten (LLH-2434): dieselben Werte wie
/// `frontend/src/anzeige/zeitDarstellung.ts`.
#[test]
fn zeitrolle_wire() {
    enum_wire!(lifeline_hub::zeitstellen::Zeitrolle {
        Zeitpunkt => "zeitpunkt",
        Uhrzeit => "uhrzeit",
        Wanduhr => "wanduhr",
    });
}

/// Ablage der Speicherbelegung (LLH-2459): dieselben Werte wie
/// `frontend/src/pages/einstellungen/speicherAblagen.ts`.
#[test]
fn speicher_ablage_wire() {
    enum_wire!(lifeline_hub::speicher_belegung::StorageArea {
        Documents => "documents",
        DocumentInbox => "document_inbox",
        Chat => "chat",
        Etb => "etb",
        Persons => "persons",
        Damages => "damages",
        Animals => "animals",
        UhsFiles => "uhs_files",
        UhsPlans => "uhs_plans",
        ReportAttachments => "report_attachments",
        OrderAttachments => "order_attachments",
        MapBackgrounds => "map_backgrounds",
        ForeignLayers => "foreign_layers",
        LayerSnapshots => "layer_snapshots",
        Removed => "removed",
        Unassigned => "unassigned",
    } in lifeline_hub::speicher_belegung::StorageArea::ALLE);
}

/// Helfer-Alarm (LLH-2566): Antwort eines Geräts; = CHECK von `helfer_alarm_empfaenger.antwort`
/// (Migration 0453).
#[test]
fn helfer_alarm_antwort_wire() {
    enum_wire!(lifeline_hub::helfer::alarm::AlarmAntwort {
        Coming => "coming",
        ComingIn => "coming_in",
        NotComing => "not_coming",
    } in lifeline_hub::helfer::alarm::AlarmAntwort::ALLE);
}

/// LLH-2638 (ADR-0190): Sorte eines age-Schlüssels an den Archiv-Schlüsseln der Org.
#[test]
fn age_schluessel_sorte_wire() {
    enum_wire!(lifeline_hub::age_schluessel::Sorte {
        Pq => "pq",
        Klassisch => "klassisch",
    } in lifeline_hub::age_schluessel::Sorte::ALLE);
}
