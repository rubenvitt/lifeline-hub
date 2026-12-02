pub mod archiv_empfaenger;
pub mod aufbewahrung_kategorie;
pub mod einstellungen;
pub mod logo;
pub mod modul_einstellung;

/// Trägt die Instanz mehr als eine Organisation? Die System-Rolle `admin` gilt für die ganze
/// Instanz; ab der zweiten Org vergibt die Verwaltung einer Org sie nicht mehr (LLH-2223,
/// ADR-0134).
pub async fn has_mehrere_orgs<'e, E>(executor: E) -> Result<bool, sqlx::Error>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    sqlx::query_scalar::<_, bool>("SELECT COUNT(*) > 1 FROM organisation")
        .fetch_one(executor)
        .await
}
