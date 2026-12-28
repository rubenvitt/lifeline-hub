//! Teil von `config` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

/// Passwort-Wert mit maskierter `Debug`-Ausgabe, damit der Klartext nicht (etwa via
/// `{config:?}`) ins Log gelangt.
#[derive(Clone)]
pub struct GeheimesPasswort(pub String);

impl std::str::FromStr for GeheimesPasswort {
    type Err = std::convert::Infallible;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Ok(GeheimesPasswort(s.to_string()))
    }
}

impl std::fmt::Debug for GeheimesPasswort {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("\"***\"")
    }
}

impl GeheimesPasswort {
    /// Klartext-Passwort als &str.
    pub fn als_str(&self) -> &str {
        &self.0
    }
}
