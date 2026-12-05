import XCTest

@testable import HelferKern

/// Wächter gegen Auseinanderlaufen (LLH-2394): jede Text-Konstante von `Anzeige` steht mit demselben
/// Wortlaut in `src-tauri/faelle/helfer-einrichtung.json` („texte“, Name in snake_case), und die Datei
/// kennt keinen Text, den `Anzeige` nicht hat. Der Android-Kern prüft dieselbe Liste
/// (`AnzeigeTexteTest`). Neue Konstante: hier in `konstanten` eintragen, sonst fehlt sie der Prüfung
/// (die Zahl der Einträge muss der der Datei entsprechen).
final class AnzeigeTexteTests: XCTestCase {
    struct Datei: Decodable {
        let texte: [String: String]
    }

    /// Name in der Datei, Wortlaut der Konstante.
    static let konstanten: [(String, String)] = [
        ("keine_einladung", Anzeige.keineEinladung),
        ("eingabe_ungueltig", Anzeige.eingabeUngueltig),
        ("willkommen", Anzeige.willkommen),
        ("los_gehts", Anzeige.losGehts),
        ("geteiltes_geraet", Anzeige.geteiltesGeraet),
        ("org_qr_scannen", Anzeige.orgQrScannen),
        ("org_qr", Anzeige.orgQr),
        ("adresse_eingeben", Anzeige.adresseEingeben),
        ("profil_frage", Anzeige.profilFrage),
        ("telefon_hinweis", Anzeige.telefonHinweis),
        ("profil_hinweis", Anzeige.profilHinweis),
        ("speichern", Anzeige.speichern),
        ("wartet_auf_freischaltung", Anzeige.wartetAufFreischaltung),
        ("laufende_einsaetze", Anzeige.laufendeEinsaetze),
        ("nicht_erreichbar", Anzeige.nichtErreichbar),
        ("wartet_nicht_erreichbar", Anzeige.wartetNichtErreichbar),
        ("ich_bin_dabei", Anzeige.ichBinDabei),
        ("nur_vor_ort", Anzeige.nurVorOrt),
        ("einsatz_qr_scannen", Anzeige.einsatzQrScannen),
        ("ziel_von_der_leitung", Anzeige.zielVonDerLeitung),
        ("mich_orten", Anzeige.michOrten),
        ("auch_als_person", Anzeige.auchAlsPerson),
        ("einwilligung", Anzeige.einwilligung),
        ("einwilligung_ortung", Anzeige.einwilligungOrtung),
        ("person_zuordnung", Anzeige.personZuordnung),
        ("anmelden", Anzeige.anmelden),
        ("ich_bin_raus", Anzeige.ichBinRaus),
        ("raus_frage", Anzeige.rausFrage),
        ("raus_text", Anzeige.rausText),
        ("weiter_dabei", Anzeige.weiterDabei),
        ("app_name", Anzeige.appName),
        ("zurueck", Anzeige.zurueck),
        ("abbrechen", Anzeige.abbrechen),
        ("weiter", Anzeige.weiter),
        ("schliessen", Anzeige.schliessen),
        ("aendern", Anzeige.aendern),
        ("menue", Anzeige.menue),
        ("willkommen_augenbraue", Anzeige.willkommenAugenbraue),
        ("heimat", Anzeige.heimat),
        ("freischaltung_wird_beantragt", Anzeige.freischaltungWirdBeantragt),
        ("adresse", Anzeige.adresse),
        ("adresse_text", Anzeige.adresseText),
        ("profil", Anzeige.profil),
        ("name", Anzeige.name),
        ("qualifikationen", Anzeige.qualifikationen),
        ("telefon", Anzeige.telefon),
        ("qualifikationen_komma", Anzeige.qualifikationenKomma),
        ("keine_qualifikation", Anzeige.keineQualifikation),
        ("beantragt", Anzeige.beantragt),
        ("stand", Anzeige.stand),
        ("keine_freischaltung", Anzeige.keineFreischaltung),
        ("entzogen", Anzeige.entzogen),
        ("entzogen_zeile", Anzeige.entzogenZeile),
        ("freigeschaltet", Anzeige.freigeschaltet),
        ("einsaetze_laden", Anzeige.einsaetzeLaden),
        ("kein_einsatz", Anzeige.keinEinsatz),
        ("menue_profil", Anzeige.menueProfil),
        ("menue_heimat", Anzeige.menueHeimat),
        ("menue_nutzung", Anzeige.menueNutzung),
        ("menue_code", Anzeige.menueCode),
        ("nutzung_eigen", Anzeige.nutzungEigen),
        ("nutzung_eigen_text", Anzeige.nutzungEigenText),
        ("nutzung_geteilt", Anzeige.nutzungGeteilt),
        ("antrag_name_geteilt", Anzeige.antragNameGeteilt),
        ("nutzung_geteilt_text", Anzeige.nutzungGeteiltText),
        ("nutzung_profil_geloescht", Anzeige.nutzungProfilGeloescht),
        ("code_text", Anzeige.codeText),
        ("server", Anzeige.server),
        ("code", Anzeige.code),
        ("ziel", Anzeige.ziel),
        ("ziel_freiwillig", Anzeige.zielFreiwillig),
        ("ziele_laden", Anzeige.zieleLaden),
        ("ziele_erneut_laden", Anzeige.zieleErneutLaden),
        ("ziel_noetig", Anzeige.zielNoetig),
        ("keine_ziele", Anzeige.keineZiele),
        ("anmelden_titel", Anzeige.anmeldenTitel),
        ("ortung_an", Anzeige.ortungAn),
        ("ortung_an_text", Anzeige.ortungAnText),
        ("ortung_pausiert", Anzeige.ortungPausiert),
        ("ortung_pausiert_text", Anzeige.ortungPausiertText),
        ("angemeldet", Anzeige.angemeldet),
        ("angemeldet_text", Anzeige.angemeldetText),
        ("als_person", Anzeige.alsPerson),
        ("letzte_sendung", Anzeige.letzteSendung),
        ("noch_keine", Anzeige.nochKeine),
        ("verbindung", Anzeige.verbindung),
        ("verbindung_pruefen", Anzeige.verbindungPruefen),
        ("verbunden", Anzeige.verbunden),
        ("ohne_netz", Anzeige.ohneNetz),
        ("ohne_netz_versuch", Anzeige.ohneNetzVersuch),
        ("angemeldet_bis", Anzeige.angemeldetBis),
        ("pausieren", Anzeige.pausieren),
        ("fortsetzen", Anzeige.fortsetzen),
        ("ortung_aus", Anzeige.ortungAus),
        ("einsatz", Anzeige.einsatz),
        ("selbstanmeldung_geschlossen", Anzeige.selbstanmeldungGeschlossen),
        ("elw_voll", Anzeige.elwVoll),
        ("kein_org_qr", Anzeige.keinOrgQr),
        ("adresse_ungueltig", Anzeige.adresseUngueltig),
        ("profil_nicht_gespeichert", Anzeige.profilNichtGespeichert),
        ("ortung_nicht_gestartet", Anzeige.ortungNichtGestartet),
        ("sichtung", Anzeige.sichtung),
        ("nur_auf_diesem_handy", Anzeige.nurAufDiesemHandy),
        ("patient_sichten", Anzeige.patientSichten),
        ("pat_nummer", Anzeige.patNummer),
        ("pat_nummer_hinweis", Anzeige.patNummerHinweis),
        ("ohne_tasche", Anzeige.ohneTasche),
        ("standort_mit", Anzeige.standortMit),
        ("sk1", Anzeige.sk1),
        ("sk2", Anzeige.sk2),
        ("sk3", Anzeige.sk3),
        ("sk4", Anzeige.sk4),
        ("tot", Anzeige.tot),
        ("unverletzt", Anzeige.unverletzt),
        ("sk1_text", Anzeige.sk1Text),
        ("sk2_text", Anzeige.sk2Text),
        ("sk3_text", Anzeige.sk3Text),
        ("sk4_text", Anzeige.sk4Text),
        ("tot_text", Anzeige.totText),
        ("unverletzt_text", Anzeige.unverletztText),
        ("nicht_gesichtet", Anzeige.nichtGesichtet),
        ("gespeichert", Anzeige.gespeichert),
        ("notiz_zu", Anzeige.notizZu),
        ("notiz", Anzeige.notiz),
        ("fertig", Anzeige.fertig),
        ("nachgesichtet", Anzeige.nachgesichtet),
        ("nachsichten", Anzeige.nachsichten),
        ("erstsichtung", Anzeige.erstsichtung),
        ("verlauf", Anzeige.verlauf),
        ("fundort", Anzeige.fundort),
        ("ohne_fundort", Anzeige.ohneFundort),
        ("gesichtet_von", Anzeige.gesichtetVon),
        ("ein_patient", Anzeige.einPatient),
        ("patienten", Anzeige.patienten),
        ("keine_patienten", Anzeige.keinePatienten),
        ("als_pdf_teilen", Anzeige.alsPdfTeilen),
        ("sichtung_beenden", Anzeige.sichtungBeenden),
        ("beenden_frage", Anzeige.beendenFrage),
        ("beenden_text", Anzeige.beendenText),
        ("loeschen", Anzeige.loeschen),
        ("frist_hinweis", Anzeige.fristHinweis),
        ("pdf_hinweis", Anzeige.pdfHinweis),
        ("stand_pdf", Anzeige.standPdf),
        ("nummer_ungueltig", Anzeige.nummerUngueltig),
        ("nummer_vergeben", Anzeige.nummerVergeben),
        ("lage_voll", Anzeige.lageVoll),
        ("zu_viele_sichtungen", Anzeige.zuVieleSichtungen),
        ("sichtung_nicht_gespeichert", Anzeige.sichtungNichtGespeichert),
    ]

    func testJedeKonstanteStehtMitGleichemWortlautInDenGemeinsamenFaellen() throws {
        let datei = try GemeinsameFaelle.load("helfer-einrichtung.json", as: Datei.self).texte
        for (name, wortlaut) in Self.konstanten {
            XCTAssertEqual(datei[name], wortlaut, "Anzeige.\(name)")
        }
    }

    func testDieGemeinsamenFaelleKennenKeinenTextOhneKonstante() throws {
        let datei = try GemeinsameFaelle.load("helfer-einrichtung.json", as: Datei.self).texte
        XCTAssertEqual(Set(Self.konstanten.map(\.0)), Set(datei.keys))
        XCTAssertEqual(Self.konstanten.count, datei.count, "ein Name kommt doppelt vor")
    }

    func testDasMenueAmZuhauseBestehtAusDenVierEintraegenInDieserReihenfolge() {
        XCTAssertEqual(Anzeige.menueZuhause, ["Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben"])
    }

    func testDieSaetzeDerHeimatKommenAusDenKonstanten() {
        XCTAssertEqual(Anzeige.meldungHeimat(.entzogen), Anzeige.entzogen)
        XCTAssertEqual(Anzeige.meldungHeimat(.geschlossen), Anzeige.selbstanmeldungGeschlossen)
        XCTAssertEqual(Anzeige.meldungHeimat(.voll), Anzeige.elwVoll)
    }
}
