package dev.rubeen.lifeline.android.web

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Message
import android.text.InputType
import android.util.TypedValue
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.rubeen.lifeline.kern.FreigabeErgebnis
import dev.rubeen.lifeline.kern.FreigabeZustand
import dev.rubeen.lifeline.kern.Freigabefrage
import dev.rubeen.lifeline.kern.Recht
import dev.rubeen.lifeline.kern.SeitenOrigin
import dev.rubeen.lifeline.kern.Seitendialog
import dev.rubeen.lifeline.kern.Seitenzugriff
import dev.rubeen.lifeline.kern.ServerAdresse
import dev.rubeen.lifeline.kern.ServerEintrag
import dev.rubeen.lifeline.kern.Serverfreigabe
import dev.rubeen.lifeline.kern.Serverliste
import java.net.URI

/**
 * Was der WebView für die Oberfläche von der Activity braucht (Review W4): den Systemdialog der
 * Dateiwahl, das Recht `CAMERA`, das Recht auf den Standort (LLH-2071) und die Rückfrage je Server
 * (LLH-2207). Die App setzt es über Activity-Ergebnisse um (`dienste/Activityzugriffe.kt`), die
 * Tests mit einer Attrappe.
 */
interface Webzugriffe {
    /**
     * Öffnet [intent] und meldet die gewählten Dateien (`null`: abgebrochen) genau einmal an
     * [fertig]. `false`, wenn kein Dialog öffnet; dann meldet es nichts.
     */
    fun waehleDateien(intent: Intent, fertig: (Array<Uri>?) -> Unit): Boolean

    /** Hat die App das Recht `CAMERA`? Sonst fragt sie die Person; [fertig] mit dem Ergebnis. */
    fun kamera(fertig: (Boolean) -> Unit)

    /**
     * Hat die App das Recht auf den Standort, fein oder grob? Sonst fragt sie die Person nach
     * beiden (ab Android 12 darf sie „ungefähr“ wählen); [fertig] mit dem Ergebnis.
     */
    fun standort(fertig: (Boolean) -> Unit)

    /**
     * Fragt die Person, ob der Server von [frage] das Recht nutzen darf ([zeigeFreigabefrage]);
     * [fertig] genau einmal mit „Erlauben“ (`true`), „Nicht erlauben“ (`false`) oder ohne Antwort
     * (`null`, weggetippt oder kein Dialog möglich).
     */
    fun frageFreigabe(frage: Freigabefrage, fertig: (Boolean?) -> Unit)
}

/**
 * Rückrufe des Browsers im WebView. Neue Fenster (`target=_blank`, `window.open`) gehen an
 * `Linkweiche` mit `neuesFenster` (Entwurf D8); ein zweiter WebView für die Seite entsteht nie.
 * `alert`, `confirm` und `prompt` zeigt die App als nativen Dialog (`Seitendialog`). Dateiwahl,
 * Kamera und Standort der Oberfläche gehen über [zugriffe]; welche Origin sie bekommt, entscheidet
 * `Seitenzugriff`, ob ihr Server sie bekommt, `Serverliste.freigabe` (LLH-2207), beides vor dem
 * Recht der App.
 *
 * @param neuesFenster entscheidet über das Ziel (`HuellenClient.neuesFenster`)
 * @param liste die Serverliste der App: nur die Origin des aktiven Servers bekommt Kamera und
 *   Standort, und nur mit seiner Freigabe
 * @param setFreigabe hält eine Entscheidung am Eintrag fest und speichert die Liste
 * @param zugriffe Dateiwahl, Recht `CAMERA`, Standort und Rückfrage je Server; ohne sie lehnt der
 *   WebView alles ab
 */
class HuellenChromeClient(
    private val neuesFenster: (WebView, URI) -> Unit,
    private val liste: () -> Serverliste = { Serverliste() },
    private val setFreigabe: (String, Recht, FreigabeZustand) -> Unit = { _, _, _ -> },
    private val zugriffe: Webzugriffe? = null,
) : WebChromeClient() {
    private fun aktiverServer(): ServerAdresse? = liste().aktiv?.adresse

    /** Eine offene Rückfrage je Server und alle, die auf ihre Antwort warten. */
    private class Rueckfrage(val frage: Freigabefrage) {
        val wartende = mutableListOf<(Boolean) -> Unit>()
    }

    /**
     * Offene Rückfragen je Server, älteste zuerst (LLH-2207): gleiche Fragen (Server und Recht)
     * teilen sich einen Dialog und eine Antwort, verschiedene kommen nacheinander.
     */
    private val rueckfragen = LinkedHashMap<Pair<String, Recht>, Rueckfrage>()

    /** Ist gerade ein Dialog einer Rückfrage offen? */
    private var fragt = false

    /**
     * Android nennt hier das Ziel nicht. Ein kurzlebiger WebView im selben Profil nimmt das
     * Fenster an, fängt seine erste Adresse ab und wird sofort zerstört; die Adresse geht an die
     * Linkweiche wie auf iOS.
     */
    override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
        val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
        val fenster = WebView(view.context)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.setProfile(fenster, WebViewCompat.getProfile(view).name)
        }
        var erledigt = false
        fun nimm(adresse: String?) {
            if (erledigt) return
            erledigt = true
            fenster.stopLoading()
            // Nicht im eigenen Rückruf zerstören.
            fenster.post { fenster.destroy() }
            adresse?.let(::uri)?.let { neuesFenster(view, it) }
        }
        fenster.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(fensterView: WebView, request: WebResourceRequest): Boolean {
                nimm(request.url.toString())
                return true
            }

            override fun onPageStarted(fensterView: WebView, url: String?, favicon: Bitmap?) {
                nimm(url)
            }
        }
        transport.webView = fenster
        resultMsg.sendToTarget()
        return true
    }

    /** `<input type="file">` (Anhänge, Dokumente): der Systemdialog mit den Typen aus `accept`. */
    override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
        val zugriffe = zugriffe ?: return false
        return zugriffe.waehleDateien(dateiwahlIntent(params)) { callback.onReceiveValue(it) }
    }

    /**
     * `getUserMedia` der Oberfläche: nur die Kamera, nur für den aktiven Server, nur mit seiner
     * Freigabe (LLH-2207) und erst, wenn die App selbst das Recht hat; alles andere lehnt die App ab.
     */
    override fun onPermissionRequest(request: PermissionRequest) {
        val zugriffe = zugriffe
        val eintrag = liste().aktiv
        if (zugriffe == null || eintrag == null || kamerafreigabe(request).isEmpty()) {
            request.deny()
            return
        }
        serverfreigabe(Recht.KAMERA, eintrag, zugriffe) { frei ->
            if (!frei || kamerafreigabe(request).isEmpty()) {
                request.deny()
                return@serverfreigabe
            }
            zugriffe.kamera { erlaubt ->
                // Während der Rückfrage kann die App den Server gewechselt haben.
                val freigabe = kamerafreigabe(request)
                if (erlaubt && freigabe.isNotEmpty()) request.grant(freigabe.toTypedArray()) else request.deny()
            }
        }
    }

    /**
     * `navigator.geolocation` der Oberfläche (LLH-2071): nur für den aktiven Server, nur mit seiner
     * Freigabe (LLH-2207) und erst, wenn die App selbst das Recht hat. Der WebView merkt sich die
     * Antwort nie (`retain` immer `false`).
     */
    override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
        val zugriffe = zugriffe
        val eintrag = liste().aktiv
        if (zugriffe == null || eintrag == null || !standortfreigabe(origin)) {
            callback.invoke(origin, false, false)
            return
        }
        serverfreigabe(Recht.STANDORT, eintrag, zugriffe) { frei ->
            if (!frei || !standortfreigabe(origin)) {
                callback.invoke(origin, false, false)
                return@serverfreigabe
            }
            zugriffe.standort { erlaubt ->
                // Während der Rückfrage kann die App den Server gewechselt haben.
                callback.invoke(origin, erlaubt && standortfreigabe(origin), false)
            }
        }
    }

    /**
     * Darf [eintrag] (der aktive Server) [recht] nutzen? Entscheidet `Serverliste.freigabe`: im
     * Einzelbetrieb hält die App die Freigabe fest, sonst fragt sie einmal und hält die Antwort am
     * Eintrag fest. [weiter] genau einmal; `false` auch ohne Antwort und, wenn während der
     * Rückfrage ein anderer Server aktiv wurde (dann gilt die Antwort für keinen). Gleiche
     * Rückfragen teilen sich einen Dialog ([zeigeNaechsteRueckfrage]).
     */
    private fun serverfreigabe(recht: Recht, eintrag: ServerEintrag, zugriffe: Webzugriffe, weiter: (Boolean) -> Unit) {
        when (liste().freigabe(recht, eintrag.id)) {
            FreigabeErgebnis.ERLAUBT -> weiter(true)
            FreigabeErgebnis.ABGELEHNT -> weiter(false)
            FreigabeErgebnis.ERLAUBT_FESTHALTEN -> {
                setFreigabe(eintrag.id, recht, FreigabeZustand.ERLAUBT)
                weiter(true)
            }
            FreigabeErgebnis.FRAGEN -> {
                rueckfragen.getOrPut(eintrag.id to recht) { Rueckfrage(Freigabefrage(eintrag.id, eintrag.name, recht)) }.wartende += weiter
                zeigeNaechsteRueckfrage(zugriffe)
            }
        }
    }

    /**
     * Zeigt die älteste offene Rückfrage, wenn kein Dialog offen ist, und bedient mit ihrer Antwort
     * alle, die auf sie warten; danach die nächste. Die Antwort hält die App einmal am Eintrag
     * fest. Ist der Server der Frage nicht mehr aktiv, endet sie ohne Dialog mit `false`.
     */
    private fun zeigeNaechsteRueckfrage(zugriffe: Webzugriffe) {
        if (fragt) return
        val (schluessel, rueckfrage) = rueckfragen.entries.firstOrNull()?.toPair() ?: return
        fun beende(frei: Boolean) {
            rueckfragen.remove(schluessel)
            rueckfrage.wartende.forEach { it(frei) }
        }
        val frage = rueckfrage.frage
        if (liste().aktiv?.id != frage.server) {
            beende(false)
            zeigeNaechsteRueckfrage(zugriffe)
            return
        }
        fragt = true
        zugriffe.frageFreigabe(frage) { antwort ->
            fragt = false
            // Während der Rückfrage kann die App den Server gewechselt haben: dann gilt die Antwort für keinen.
            val frei = if (antwort == null || liste().aktiv?.id != frage.server) {
                false
            } else {
                setFreigabe(frage.server, frage.recht, if (antwort) FreigabeZustand.ERLAUBT else FreigabeZustand.ABGELEHNT)
                antwort
            }
            beende(frei)
            zeigeNaechsteRueckfrage(zugriffe)
        }
    }

    private fun standortfreigabe(origin: String): Boolean = Seitenzugriff.standort(SeitenOrigin.parse(origin), aktiverServer())

    private fun kamerafreigabe(request: PermissionRequest): List<String> =
        Seitenzugriff.kamera(SeitenOrigin.parse(request.origin.toString()), request.resources.orEmpty().toList(), aktiverServer())

    override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
        frage(view, url, Seitendialog.Art.Hinweis, message) { result.confirm() }
        return true
    }

    override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
        frage(view, url, Seitendialog.Art.Rueckfrage, message) { ergebnis ->
            if (Seitendialog.confirmWert(ergebnis)) result.confirm() else result.cancel()
        }
        return true
    }

    override fun onJsPrompt(view: WebView, url: String?, message: String?, defaultValue: String?, result: JsPromptResult): Boolean {
        frage(view, url, Seitendialog.Art.Eingabe(defaultValue), message) { ergebnis ->
            Seitendialog.promptWert(ergebnis)?.let(result::confirm) ?: result.cancel()
        }
        return true
    }

    /** [url] ist die Adresse des fragenden Frames; ohne lesbare Origin heißt der Titel „Diese Seite“. */
    private fun frage(view: WebView, url: String?, art: Seitendialog.Art, nachricht: String?, fertig: (Seitendialog.Ergebnis?) -> Unit) {
        val origin = url?.let(SeitenOrigin::parse) ?: SeitenOrigin("", "", -1)
        zeigeSeitendialog(view.context, Seitendialog(art, nachricht ?: "", origin), fertig)
    }
}

/**
 * Der Systemdialog für [params]: `createIntent()` des WebViews, dazu die Typen aus `accept`
 * (`Seitenzugriff.mimeTypen`; der WebView nimmt nur den ersten und kennt keine Endungen) und
 * Mehrfachwahl, wenn die Seite sie erlaubt.
 */
internal fun dateiwahlIntent(params: WebChromeClient.FileChooserParams): Intent {
    val typen = Seitenzugriff.mimeTypen(params.acceptTypes.orEmpty().toList()) {
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(it)
    }
    return params.createIntent().apply {
        action = Intent.ACTION_GET_CONTENT
        addCategory(Intent.CATEGORY_OPENABLE)
        type = typen.singleOrNull() ?: "*/*"
        if (typen.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, typen.toTypedArray())
        if (params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    }
}

/** Gewählte Dateien aus dem Ergebnis des Dialogs, auch mehrere (`ClipData`); `null`: abgebrochen. */
internal fun dateiwahlErgebnis(resultCode: Int, data: Intent?): Array<Uri>? {
    if (resultCode != Activity.RESULT_OK || data == null) return null
    val clip = data.clipData
    val adressen = if (clip != null) (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } else listOfNotNull(data.data)
    return adressen.takeIf { it.isNotEmpty() }?.toTypedArray()
}

/**
 * Zeigt [frage] als `AlertDialog` (Muster [zeigeSeitendialog]): Titel der Name des Servers, Text nur
 * die Frage, Knöpfe „Erlauben“ und „Nicht erlauben“. Meldet genau einmal `true`, `false` oder beim
 * Wegtippen `null`; ohne laufende Activity zeigt die App nichts und meldet `null`.
 */
internal fun zeigeFreigabefrage(context: Context, frage: Freigabefrage, fertig: (Boolean?) -> Unit) {
    val activity = context as? Activity
    if (activity == null || activity.isFinishing || activity.isDestroyed) {
        fertig(null)
        return
    }
    var gemeldet = false
    fun melde(antwort: Boolean?) {
        if (gemeldet) return
        gemeldet = true
        fertig(antwort)
    }
    AlertDialog.Builder(activity)
        .setTitle(frage.titel)
        .setMessage(frage.frage)
        .setPositiveButton(Serverfreigabe.ERLAUBEN) { _, _ -> melde(true) }
        .setNegativeButton(Serverfreigabe.NICHT_ERLAUBEN) { _, _ -> melde(false) }
        .setOnDismissListener { melde(null) }
        .show()
}

/** Kennung des Textfeldes im Dialog `prompt` (Tests). */
internal const val SEITENDIALOG_FELD = "seitendialog-feld"

/**
 * Zeigt [dialog] als `AlertDialog` und meldet das Ergebnis genau einmal: „OK“ (bei der Eingabe mit
 * dem Text des Feldes), „Abbrechen“ oder Wegtippen. Ohne laufende Activity zeigt die App nichts
 * und meldet `null`; dann lehnt die Seite ab.
 */
internal fun zeigeSeitendialog(context: Context, dialog: Seitendialog, fertig: (Seitendialog.Ergebnis?) -> Unit) {
    val activity = context as? Activity
    if (activity == null || activity.isFinishing || activity.isDestroyed) {
        fertig(null)
        return
    }
    var gemeldet = false
    fun melde(ergebnis: Seitendialog.Ergebnis) {
        if (gemeldet) return
        gemeldet = true
        fertig(ergebnis)
    }
    val feld = if (dialog.hasFeld) {
        EditText(activity).apply {
            setText(dialog.feldVorgabe)
            setSelection(text.length)
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT
            tag = SEITENDIALOG_FELD
        }
    } else {
        null
    }
    val builder = AlertDialog.Builder(activity)
        .setTitle(dialog.titel)
        .setMessage(dialog.nachricht)
        .setPositiveButton(Seitendialog.OK_TITEL) { _, _ -> melde(Seitendialog.Ergebnis.Ok(feld?.text?.toString())) }
        .setOnDismissListener { melde(Seitendialog.Ergebnis.Abgebrochen) }
    dialog.abbrechenTitel?.let { builder.setNegativeButton(it) { _, _ -> melde(Seitendialog.Ergebnis.Abgebrochen) } }
    feld?.let {
        val rand = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 20f, activity.resources.displayMetrics).toInt()
        builder.setView(FrameLayout(activity).apply { setPadding(rand, 0, rand, 0); addView(it) })
    }
    builder.show()
}
