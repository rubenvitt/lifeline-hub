//! Teil von `einheit` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

/// Default-Einheitstyp-Katalog je neu angelegter Organisation
/// (label, soll_fuehrer, soll_unterfuehrer, soll_mannschaft, sortier).
/// **Muss mit dem Seed in `migrations/0015_einheit_typ.sql` übereinstimmen.**
/// `None`-Soll = "alle drei leer" (z. B. Sonstige).
pub const EINHEIT_TYP_STARTLISTE: [(&str, Option<i64>, Option<i64>, Option<i64>, i64); 5] = [
    ("Trupp", Some(0), Some(0), Some(2), 10),
    ("Staffel", Some(0), Some(1), Some(5), 20),
    ("Gruppe", Some(0), Some(1), Some(8), 30),
    ("Zug", Some(1), Some(3), Some(18), 40),
    ("Sonstige", None, None, None, 50),
];

pub mod mitglied_repo;
pub mod repo;
pub mod typ_repo;

/// Höchstlänge des Einheitsnamens nach dem Trimmen (`src/AGENTS.md`, „Eingabegrenzen“), wie
/// `einheit_vorlage::NAME_MAX`. Gilt beim Bilden aus einer Vorlage (LLH-1049) und in
/// `POST/PATCH …/units` (LLH-1073 design.md D8). Spiegel:
/// `EINHEIT_NAME_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const NAME_MAX: usize = 200;

/// System-ETB beim Bilden einer Einheit.
pub fn etb_text_gebildet(name: &str) -> String {
    format!("Einheit «{}» gebildet", name)
}
