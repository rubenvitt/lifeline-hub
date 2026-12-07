//! Äquivalenz der mitgelieferten Rollen zu den alten Rollenprädikaten (LLH-2282).
//!
//! Beweis für „kein Verhaltenswechsel für bestehende Einsätze“: Jede mitgelieferte Rolle
//! entscheidet über die Rechtemenge so wie `EinsatzRolle` über ihre Prädikate. Sobald die
//! Prädikate entfallen, bleibt die eingefrorene Tabelle `ERWARTET` allein als Beleg.

use lifeline_hub::einsatz::modul::{ist_ausblendbar, MODUL_KEYS};
use lifeline_hub::einsatz::recht::{mitgeliefert, EinsatzRecht, Recht};
use lifeline_hub::einsatz::EinsatzRolle;

const ROLLEN: [EinsatzRolle; 4] = [
    EinsatzRolle::Einsatzleitung,
    EinsatzRolle::Fuehrungspersonal,
    EinsatzRolle::Mitarbeit,
    EinsatzRolle::Beobachter,
];

const MIT_ERFASSEN: [&str; 3] = ["meldungen", "chat", "etb"];

#[test]
fn jede_mitgelieferte_rolle_entscheidet_wie_ihre_alten_praedikate() {
    for rolle in ROLLEN {
        let rechte = mitgeliefert(rolle);
        for modul in MODUL_KEYS.iter().filter(|m| ist_ausblendbar(m)) {
            assert_eq!(
                rechte.darf_schreiben(modul),
                rolle.darf_schreiben(),
                "schreiben {rolle:?} {modul}"
            );
            assert_eq!(
                rechte.darf_erfassen(modul),
                rolle.darf_schreiben() || (rolle.darf_erfassen() && MIT_ERFASSEN.contains(modul)),
                "erfassen {rolle:?} {modul}"
            );
        }
        assert_eq!(
            rechte.hat_einsatzrecht(EinsatzRecht::Members),
            rolle.ist_einsatzleitung(),
            "members {rolle:?}"
        );
        assert_eq!(
            rechte.hat_einsatzrecht(EinsatzRecht::Leadership),
            rolle.gehoert_zur_fuehrung(),
            "leadership {rolle:?}"
        );
        assert_eq!(
            rechte.hat_einsatzrecht(EinsatzRecht::Edit),
            rolle.darf_schreiben(),
            "edit {rolle:?}"
        );
    }
}

#[test]
fn eingefrorene_tabelle_der_alten_antworten() {
    let mut geprueft = 0;
    for rolle in ROLLEN {
        let rechte = mitgeliefert(rolle);
        for (name, key, erwartet) in ERWARTET.iter().filter(|(n, _, _)| *n == rolle.as_str()) {
            let recht = Recht::parse(key).unwrap_or_else(|| panic!("Schlüssel {key} ungültig"));
            assert_eq!(rechte.hat(&recht), *erwartet, "{name} {key}");
            geprueft += 1;
        }
    }
    assert_eq!(geprueft, ERWARTET.len());
    // Jede Rolle deckt den ganzen Katalog ab: 32 write + 3 record + 12 Einsatzrechte.
    assert_eq!(ERWARTET.len(), 4 * 47);
}

const ERWARTET: &[(&str, &str, bool)] = &[
    ("einsatzleitung", "module:ueberblick:write", true),
    ("einsatzleitung", "module:etb:record", true),
    ("einsatzleitung", "module:etb:write", true),
    ("einsatzleitung", "module:einsatzabschnitte:write", true),
    ("einsatzleitung", "module:auftraege:write", true),
    ("einsatzleitung", "module:lagebesprechung:write", true),
    ("einsatzleitung", "module:dokumente:write", true),
    ("einsatzleitung", "module:kraefteuebersicht:write", true),
    ("einsatzleitung", "module:einheiten:write", true),
    ("einsatzleitung", "module:personal:write", true),
    ("einsatzleitung", "module:fahrzeuge:write", true),
    ("einsatzleitung", "module:material:write", true),
    ("einsatzleitung", "module:verpflegung:write", true),
    ("einsatzleitung", "module:bereitstellungsraeume:write", true),
    ("einsatzleitung", "module:nachforderungen:write", true),
    ("einsatzleitung", "module:abloesung:write", true),
    ("einsatzleitung", "module:personen:write", true),
    ("einsatzleitung", "module:unfallhilfsstellen:write", true),
    ("einsatzleitung", "module:evakuierung:write", true),
    ("einsatzleitung", "module:betreuung:write", true),
    ("einsatzleitung", "module:tiere:write", true),
    ("einsatzleitung", "module:schaeden:write", true),
    ("einsatzleitung", "module:lage-dashboard:write", true),
    ("einsatzleitung", "module:lagekarte:write", true),
    ("einsatzleitung", "module:lageberichte:write", true),
    ("einsatzleitung", "module:gefahrenzonen:write", true),
    ("einsatzleitung", "module:wetter-pegel:write", true),
    ("einsatzleitung", "module:lagemeldungen:write", true),
    ("einsatzleitung", "module:chat:record", true),
    ("einsatzleitung", "module:chat:write", true),
    ("einsatzleitung", "module:erinnerungen:write", true),
    ("einsatzleitung", "module:meldungen:record", true),
    ("einsatzleitung", "module:meldungen:write", true),
    ("einsatzleitung", "module:fernmeldewesen:write", true),
    ("einsatzleitung", "module:infotelefon:write", true),
    ("einsatzleitung", "incident:edit", true),
    ("einsatzleitung", "incident:modules", true),
    ("einsatzleitung", "incident:members", true),
    ("einsatzleitung", "incident:devices", true),
    ("einsatzleitung", "incident:helpers", true),
    ("einsatzleitung", "incident:sharing", true),
    ("einsatzleitung", "incident:close", true),
    ("einsatzleitung", "incident:retention", true),
    ("einsatzleitung", "incident:archive_read", true),
    ("einsatzleitung", "incident:privacy", true),
    ("einsatzleitung", "incident:leadership", true),
    ("einsatzleitung", "incident:command", true),
    ("fuehrungspersonal", "module:ueberblick:write", true),
    ("fuehrungspersonal", "module:etb:record", true),
    ("fuehrungspersonal", "module:etb:write", true),
    ("fuehrungspersonal", "module:einsatzabschnitte:write", true),
    ("fuehrungspersonal", "module:auftraege:write", true),
    ("fuehrungspersonal", "module:lagebesprechung:write", true),
    ("fuehrungspersonal", "module:dokumente:write", true),
    ("fuehrungspersonal", "module:kraefteuebersicht:write", true),
    ("fuehrungspersonal", "module:einheiten:write", true),
    ("fuehrungspersonal", "module:personal:write", true),
    ("fuehrungspersonal", "module:fahrzeuge:write", true),
    ("fuehrungspersonal", "module:material:write", true),
    ("fuehrungspersonal", "module:verpflegung:write", true),
    (
        "fuehrungspersonal",
        "module:bereitstellungsraeume:write",
        true,
    ),
    ("fuehrungspersonal", "module:nachforderungen:write", true),
    ("fuehrungspersonal", "module:abloesung:write", true),
    ("fuehrungspersonal", "module:personen:write", true),
    ("fuehrungspersonal", "module:unfallhilfsstellen:write", true),
    ("fuehrungspersonal", "module:evakuierung:write", true),
    ("fuehrungspersonal", "module:betreuung:write", true),
    ("fuehrungspersonal", "module:tiere:write", true),
    ("fuehrungspersonal", "module:schaeden:write", true),
    ("fuehrungspersonal", "module:lage-dashboard:write", true),
    ("fuehrungspersonal", "module:lagekarte:write", true),
    ("fuehrungspersonal", "module:lageberichte:write", true),
    ("fuehrungspersonal", "module:gefahrenzonen:write", true),
    ("fuehrungspersonal", "module:wetter-pegel:write", true),
    ("fuehrungspersonal", "module:lagemeldungen:write", true),
    ("fuehrungspersonal", "module:chat:record", true),
    ("fuehrungspersonal", "module:chat:write", true),
    ("fuehrungspersonal", "module:erinnerungen:write", true),
    ("fuehrungspersonal", "module:meldungen:record", true),
    ("fuehrungspersonal", "module:meldungen:write", true),
    ("fuehrungspersonal", "module:fernmeldewesen:write", true),
    ("fuehrungspersonal", "module:infotelefon:write", true),
    ("fuehrungspersonal", "incident:edit", true),
    ("fuehrungspersonal", "incident:modules", false),
    ("fuehrungspersonal", "incident:members", false),
    ("fuehrungspersonal", "incident:devices", false),
    ("fuehrungspersonal", "incident:helpers", false),
    ("fuehrungspersonal", "incident:sharing", false),
    ("fuehrungspersonal", "incident:close", false),
    ("fuehrungspersonal", "incident:retention", false),
    ("fuehrungspersonal", "incident:archive_read", false),
    ("fuehrungspersonal", "incident:privacy", false),
    ("fuehrungspersonal", "incident:leadership", true),
    ("fuehrungspersonal", "incident:command", false),
    ("mitarbeit", "module:ueberblick:write", false),
    ("mitarbeit", "module:etb:record", true),
    ("mitarbeit", "module:etb:write", false),
    ("mitarbeit", "module:einsatzabschnitte:write", false),
    ("mitarbeit", "module:auftraege:write", false),
    ("mitarbeit", "module:lagebesprechung:write", false),
    ("mitarbeit", "module:dokumente:write", false),
    ("mitarbeit", "module:kraefteuebersicht:write", false),
    ("mitarbeit", "module:einheiten:write", false),
    ("mitarbeit", "module:personal:write", false),
    ("mitarbeit", "module:fahrzeuge:write", false),
    ("mitarbeit", "module:material:write", false),
    ("mitarbeit", "module:verpflegung:write", false),
    ("mitarbeit", "module:bereitstellungsraeume:write", false),
    ("mitarbeit", "module:nachforderungen:write", false),
    ("mitarbeit", "module:abloesung:write", false),
    ("mitarbeit", "module:personen:write", false),
    ("mitarbeit", "module:unfallhilfsstellen:write", false),
    ("mitarbeit", "module:evakuierung:write", false),
    ("mitarbeit", "module:betreuung:write", false),
    ("mitarbeit", "module:tiere:write", false),
    ("mitarbeit", "module:schaeden:write", false),
    ("mitarbeit", "module:lage-dashboard:write", false),
    ("mitarbeit", "module:lagekarte:write", false),
    ("mitarbeit", "module:lageberichte:write", false),
    ("mitarbeit", "module:gefahrenzonen:write", false),
    ("mitarbeit", "module:wetter-pegel:write", false),
    ("mitarbeit", "module:lagemeldungen:write", false),
    ("mitarbeit", "module:chat:record", true),
    ("mitarbeit", "module:chat:write", false),
    ("mitarbeit", "module:erinnerungen:write", false),
    ("mitarbeit", "module:meldungen:record", true),
    ("mitarbeit", "module:meldungen:write", false),
    ("mitarbeit", "module:fernmeldewesen:write", false),
    ("mitarbeit", "module:infotelefon:write", false),
    ("mitarbeit", "incident:edit", false),
    ("mitarbeit", "incident:modules", false),
    ("mitarbeit", "incident:members", false),
    ("mitarbeit", "incident:devices", false),
    ("mitarbeit", "incident:helpers", false),
    ("mitarbeit", "incident:sharing", false),
    ("mitarbeit", "incident:close", false),
    ("mitarbeit", "incident:retention", false),
    ("mitarbeit", "incident:archive_read", false),
    ("mitarbeit", "incident:privacy", false),
    ("mitarbeit", "incident:leadership", false),
    ("mitarbeit", "incident:command", false),
    ("beobachter", "module:ueberblick:write", false),
    ("beobachter", "module:etb:record", false),
    ("beobachter", "module:etb:write", false),
    ("beobachter", "module:einsatzabschnitte:write", false),
    ("beobachter", "module:auftraege:write", false),
    ("beobachter", "module:lagebesprechung:write", false),
    ("beobachter", "module:dokumente:write", false),
    ("beobachter", "module:kraefteuebersicht:write", false),
    ("beobachter", "module:einheiten:write", false),
    ("beobachter", "module:personal:write", false),
    ("beobachter", "module:fahrzeuge:write", false),
    ("beobachter", "module:material:write", false),
    ("beobachter", "module:verpflegung:write", false),
    ("beobachter", "module:bereitstellungsraeume:write", false),
    ("beobachter", "module:nachforderungen:write", false),
    ("beobachter", "module:abloesung:write", false),
    ("beobachter", "module:personen:write", false),
    ("beobachter", "module:unfallhilfsstellen:write", false),
    ("beobachter", "module:evakuierung:write", false),
    ("beobachter", "module:betreuung:write", false),
    ("beobachter", "module:tiere:write", false),
    ("beobachter", "module:schaeden:write", false),
    ("beobachter", "module:lage-dashboard:write", false),
    ("beobachter", "module:lagekarte:write", false),
    ("beobachter", "module:lageberichte:write", false),
    ("beobachter", "module:gefahrenzonen:write", false),
    ("beobachter", "module:wetter-pegel:write", false),
    ("beobachter", "module:lagemeldungen:write", false),
    ("beobachter", "module:chat:record", false),
    ("beobachter", "module:chat:write", false),
    ("beobachter", "module:erinnerungen:write", false),
    ("beobachter", "module:meldungen:record", false),
    ("beobachter", "module:meldungen:write", false),
    ("beobachter", "module:fernmeldewesen:write", false),
    ("beobachter", "module:infotelefon:write", false),
    ("beobachter", "incident:edit", false),
    ("beobachter", "incident:modules", false),
    ("beobachter", "incident:members", false),
    ("beobachter", "incident:devices", false),
    ("beobachter", "incident:helpers", false),
    ("beobachter", "incident:sharing", false),
    ("beobachter", "incident:close", false),
    ("beobachter", "incident:retention", false),
    ("beobachter", "incident:archive_read", false),
    ("beobachter", "incident:privacy", false),
    ("beobachter", "incident:leadership", false),
    ("beobachter", "incident:command", false),
];
