package app.folio

import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.*
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : Activity() {
    private lateinit var web: WebView
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var pending: File? = null
    private var pendingName: String? = null
    private var pendingDocKey: String? = null
    private var pendingInstallApk: File? = null
    private val linkedUris = mutableMapOf<String, Pair<Uri, String>>()
    private val updating = AtomicBoolean(false)
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        pending = state?.getString("pending")?.let(::File)
        pendingName = state?.getString("pendingName")
        pendingDocKey = state?.getString("pendingDocKey")
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this).let { assets ->
                WebViewAssetLoader.PathHandler { path -> assets.handle(when (path) { "" -> "index.html"; "editor" -> "editor.html"; "history" -> "history.html"; else -> path }) }
            }).build()
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.useWideViewPort = true
        web.settings.loadWithOverviewMode = true
        web.settings.domStorageEnabled = true
        web.settings.cacheMode = WebSettings.LOAD_DEFAULT
        web.addJavascriptInterface(this, "Native")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != "appassets.androidplatform.net") {
                    return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                }
                val resp = loader.shouldInterceptRequest(r.url) ?: return null
                val path = r.url.path?.lowercase(Locale.US) ?: ""
                val isStatic = path.endsWith(".wasm") || path.endsWith(".wasm.br") ||
                    (path.endsWith(".js") && !path.endsWith("/foliooffice.js")) ||
                    path.endsWith(".mjs") || path.endsWith(".css") ||
                    path.endsWith(".woff2") || path.endsWith(".woff") || path.endsWith(".ttf") ||
                    path.endsWith(".png") || path.endsWith(".jpg") || path.endsWith(".jpeg") ||
                    path.endsWith(".webp") || path.endsWith(".svg") || path.endsWith(".ico")
                if (isStatic) {
                    val headers = HashMap(resp.responseHeaders ?: emptyMap())
                    headers["Cache-Control"] = "public, max-age=31536000, immutable"
                    resp.responseHeaders = headers
                }
                return resp
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                chooser?.onReceiveValue(null)
                chooser = cb
                // OPEN_DOCUMENT grants lasting access, which deleting the file later needs
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1)
                return true
            }
        }
        setContentView(web)
        web.fitsSystemWindows = true
        applySystemBars()
        val cm = getSystemService(ConnectivityManager::class.java)
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = pushNetState()
            override fun onLost(network: Network) {
                pushNetState()
                if (::web.isInitialized) web.postDelayed({ pushNetState() }, 150)
            }
            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) = pushNetState()
        }
        runCatching {
            cm?.registerDefaultNetworkCallback(cb)
            netCallback = cb
        }
        web.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    private fun pushNetState() {
        val online = isOnline()
        runOnUiThread {
            if (::web.isInitialized) {
                web.evaluateJavascript("window.__folioNet && window.__folioNet($online)", null)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        pushNetState()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBars()
        if (::web.isInitialized) {
            web.post { web.evaluateJavascript("window.__folioThemeRefresh && window.__folioThemeRefresh()", null) }
        }
    }

    private fun isNightMode(): Boolean =
        (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    private fun resolveDark(mode: String = getThemeMode()): Boolean = when (mode) {
        "dark" -> true
        "light" -> false
        else -> isNightMode()
    }

    private fun hexColor(id: Int): String = String.format(Locale.US, "#%06x", 0xffffff and getColor(id))

    private fun applySystemBars(mode: String = getThemeMode()) {
        val dark = resolveDark(mode)
        val bg = if (mode == "dynamic" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getColor(if (dark) android.R.color.system_neutral1_900 else android.R.color.system_neutral1_50)
        } else {
            if (dark) 0xFF121116.toInt() else 0xFFF4F2F8.toInt()
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        @Suppress("DEPRECATION")
        window.statusBarColor = bg
        @Suppress("DEPRECATION")
        window.navigationBarColor = bg
        window.decorView.setBackgroundColor(bg)
        if (::web.isInitialized) web.setBackgroundColor(bg)
        if (Build.VERSION.SDK_INT >= 29) {
            window.isNavigationBarContrastEnforced = false
        }
        if (Build.VERSION.SDK_INT >= 30) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else mask, mask)
        } else {
            @Suppress("DEPRECATION")
            var flags = window.decorView.systemUiVisibility
            @Suppress("DEPRECATION")
            val lightMask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            flags = if (dark) (flags and lightMask.inv()) else (flags or lightMask)
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = flags
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        pending?.let { outState.putString("pending", it.absolutePath) }
        pendingName?.let { outState.putString("pendingName", it) }
        pendingDocKey?.let { outState.putString("pendingDocKey", it) }
    }

    override fun onDestroy() {
        netCallback?.let { cb ->
            runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(cb) }
        }
        netCallback = null
        if (isFinishing) pending?.delete()
        super.onDestroy()
    }

    @JavascriptInterface
    fun scan() = runOnUiThread {
        val options = GmsDocumentScannerOptions.Builder().setGalleryImportAllowed(true)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL).build()
        GmsDocumentScanning.getClient(options).getStartScanIntent(this)
            .addOnSuccessListener { startIntentSenderForResult(it, 3, null, 0, 0, 0) }
            .addOnFailureListener { Toast.makeText(this, "Scanner unavailable. It needs Google Play services and one first-time download.", Toast.LENGTH_LONG).show() }
    }

    @JavascriptInterface
    fun readPdf() = runOnUiThread {
        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf"), 4)
    }

    @JavascriptInterface
    fun accent(): String = if (Build.VERSION.SDK_INT >= 31)
        String.format("#%06x", 0xffffff and getColor(android.R.color.system_accent1_600)) else "#6750a4"

    @JavascriptInterface
    fun appVersion(): String = runCatching {
        @Suppress("DEPRECATION")
        packageManager.getPackageInfo(packageName, 0).versionName
    }.getOrNull() ?: "0.5.0"

    @JavascriptInterface
    fun getThemeMode(): String =
        getSharedPreferences("folio_prefs", MODE_PRIVATE).getString("theme", "system") ?: "system"

    @JavascriptInterface
    fun setThemeMode(mode: String) {
        val normalized = when (mode) {
            "light", "dark", "dynamic" -> mode
            else -> "system"
        }
        getSharedPreferences("folio_prefs", MODE_PRIVATE).edit().putString("theme", normalized).apply()
        runOnUiThread { applySystemBars(normalized) }
    }

    @JavascriptInterface
    fun getDynamicColors(): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "{}"
        val dark = isNightMode()
        return runCatching {
            JSONObject()
                .put("dark", dark)
                .put("bg", hexColor(if (dark) android.R.color.system_neutral1_900 else android.R.color.system_neutral1_50))
                .put("surface", hexColor(if (dark) android.R.color.system_neutral1_800 else android.R.color.system_neutral1_10))
                .put("surface2", hexColor(if (dark) android.R.color.system_neutral2_800 else android.R.color.system_neutral2_100))
                .put("primary", hexColor(if (dark) android.R.color.system_accent1_200 else android.R.color.system_accent1_600))
                .put("onPrimary", hexColor(if (dark) android.R.color.system_accent1_800 else android.R.color.system_neutral1_0))
                .put("text", hexColor(if (dark) android.R.color.system_neutral1_50 else android.R.color.system_neutral1_900))
                .put("muted", hexColor(if (dark) android.R.color.system_neutral2_200 else android.R.color.system_neutral2_700))
                .put("border", hexColor(if (dark) android.R.color.system_neutral2_700 else android.R.color.system_neutral2_200))
                .toString()
        }.getOrElse { "{}" }
    }

    @JavascriptInterface
    fun isOnline(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    @JavascriptInterface
    fun openUrl(url: String) = runOnUiThread {
        if (!url.startsWith("https://github.com/Shadow0004/FolioOffice/")) return@runOnUiThread
        runCatching {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        }.onFailure {
            Toast.makeText(this, "No browser available to open link", Toast.LENGTH_LONG).show()
        }
    }

    private fun parseSemver(version: String): List<Int> =
        version.trim().removePrefix("v").substringBefore('-').split('.')
            .map { it.toIntOrNull() ?: 0 }

    private fun isNewerVersion(latest: String, current: String): Boolean {
        val a = parseSemver(latest)
        val b = parseSemver(current)
        for (i in 0 until maxOf(a.size, b.size)) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return av > bv
        }
        return false
    }

    @JavascriptInterface
    fun checkUpdate() {
        val current = appVersion()
        Thread {
            var status = "error"
            var latest = current
            var url = ""
            var error = ""
            var conn: HttpURLConnection? = null
            try {
                conn = (URL("https://api.github.com/repos/Shadow0004/FolioOffice/releases?per_page=10").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "FolioOffice-Android")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    error = "HTTP $code"
                } else {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val releases = JSONArray(body)
                    var match: JSONObject? = null
                    for (i in 0 until releases.length()) {
                        val item = releases.optJSONObject(i) ?: continue
                        if (!item.optBoolean("draft", false) && item.optString("tag_name").startsWith("office-v")) {
                            match = item
                            break
                        }
                    }
                    if (match == null) {
                        status = "latest"
                    } else {
                        latest = match.optString("tag_name").removePrefix("office-v").trim()
                        url = match.optString("html_url", "")
                        val assets = match.optJSONArray("assets")
                        if (assets != null) {
                            for (j in 0 until assets.length()) {
                                val asset = assets.optJSONObject(j) ?: continue
                                val dl = asset.optString("browser_download_url", "")
                                if (asset.optString("name").endsWith(".apk", ignoreCase = true) && dl.isNotEmpty()) {
                                    url = dl
                                    break
                                }
                            }
                        }
                        status = if (isNewerVersion(latest, current)) "update" else "latest"
                    }
                }
            } catch (e: Exception) {
                error = e.message ?: e.javaClass.simpleName
            } finally {
                conn?.disconnect()
            }
            val payload = JSONObject()
                .put("status", status)
                .put("current", current)
                .put("latest", latest)
                .put("url", url)
                .put("error", error)
                .toString()
            web.post {
                web.evaluateJavascript("window.__folioUpdate && window.__folioUpdate($payload)", null)
            }
        }.start()
    }

    private fun emitUpdateProgress(pct: Int, state: String, msg: String) {
        val jsState = JSONObject.quote(state)
        val jsMsg = JSONObject.quote(msg)
        web.post {
            web.evaluateJavascript(
                "window.__folioUpdateProgress && window.__folioUpdateProgress($pct, $jsState, $jsMsg)",
                null
            )
        }
    }

    private fun isAllowedUpdateUrl(urlStr: String): Boolean {
        val uri = runCatching { Uri.parse(urlStr) }.getOrNull() ?: return false
        if (uri.scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        return host == "github.com" || host.endsWith(".githubusercontent.com")
    }

    private fun installApkFile(apkFile: File) {
        if (!packageManager.canRequestPackageInstalls()) {
            pendingInstallApk = apkFile
            emitUpdateProgress(100, "permission", "Allow \"Install unknown apps\" for FolioOffice to install update")
            runCatching {
                startActivityForResult(
                    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
                    5
                )
            }.onFailure {
                pendingInstallApk = null
                emitUpdateProgress(-1, "error", "Could not open install permission settings")
            }
            return
        }
        runCatching {
            val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW)
                .setDataAndType(apkUri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivity(installIntent)
            emitUpdateProgress(100, "installed", "Installer opened")
        }.onFailure { e ->
            emitUpdateProgress(-1, "error", "Could not start installer: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    @JavascriptInterface
    fun downloadAndInstallUpdate(apkUrl: String, fileName: String) {
        if (!isAllowedUpdateUrl(apkUrl)) {
            emitUpdateProgress(-1, "error", "Invalid update download URL")
            return
        }
        if (!updating.compareAndSet(false, true)) return
        Thread {
            val dir = File(cacheDir, "updates").apply { mkdirs() }
            val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                .ifBlank { "FolioOffice-update.apk" }
                .let { if (it.endsWith(".apk", ignoreCase = true)) it else "$it.apk" }
            val partFile = File(dir, "$safeName.part")
            val outFile = File(dir, safeName)
            var conn: HttpURLConnection? = null
            try {
                dir.listFiles()?.forEach { old -> if (old != partFile) old.delete() }
                emitUpdateProgress(0, "downloading", "Connecting…")
                var currentUrl = apkUrl
                var redirects = 0
                while (true) {
                    if (!isAllowedUpdateUrl(currentUrl)) throw IllegalArgumentException("Blocked redirect host")
                    val c = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15000
                        readTimeout = 30000
                        setRequestProperty("User-Agent", "FolioOffice-Android")
                    }
                    val code = c.responseCode
                    if (code in 301..308 && code != 304) {
                        val next = c.getHeaderField("Location") ?: throw IllegalStateException("Empty redirect")
                        c.disconnect()
                        if (++redirects > 6) throw IllegalStateException("Too many redirects")
                        currentUrl = URL(URL(currentUrl), next).toString()
                        continue
                    }
                    conn = c
                    break
                }
                val activeConn = conn!!
                if (activeConn.responseCode !in 200..299) {
                    throw IllegalStateException("HTTP ${activeConn.responseCode}")
                }
                val total = activeConn.contentLengthLong
                var downloaded = 0L
                var lastPct = -2
                var lastEmitAt = 0L
                activeConn.inputStream.use { input ->
                    partFile.outputStream().use { out ->
                        val buf = ByteArray(16384)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            downloaded += n
                            val now = System.currentTimeMillis()
                            val pct = if (total > 0L) ((downloaded * 100L) / total).toInt().coerceIn(0, 99) else -1
                            if ((pct != lastPct && now - lastEmitAt >= 120L) || (pct < 0 && now - lastEmitAt >= 300L)) {
                                lastPct = pct
                                lastEmitAt = now
                                val mb = String.format(Locale.US, "%.1f MB", downloaded / 1048576.0)
                                val msg = if (pct >= 0) "Downloading update… $pct% ($mb)" else "Downloading update… $mb"
                                emitUpdateProgress(pct, "downloading", msg)
                            }
                        }
                        out.flush()
                    }
                }
                if (outFile.exists()) outFile.delete()
                if (!partFile.renameTo(outFile)) {
                    partFile.copyTo(outFile, overwrite = true)
                    partFile.delete()
                }
                emitUpdateProgress(100, "ready", "Download complete. Launching installer…")
                runOnUiThread { installApkFile(outFile) }
            } catch (e: Exception) {
                partFile.delete()
                emitUpdateProgress(-1, "error", "Update failed: ${e.message ?: e.javaClass.simpleName}")
            } finally {
                conn?.disconnect()
                updating.set(false)
            }
        }.start()
    }

    private fun mimeType(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        "pdf" -> "application/pdf"
        "csv" -> "text/csv"
        else -> "application/octet-stream"
    }

    private fun launchCreateDocument(file: File, name: String, mime: String, docKey: String? = null) {
        pending?.delete()
        pending = file
        pendingName = name
        pendingDocKey = docKey?.takeIf { it.isNotBlank() }
        startActivityForResult(
            Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE, name),
            2
        )
    }

    private fun resolveDisplayName(uri: Uri, fallback: String): String = runCatching {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    }.getOrNull()?.takeIf { it.isNotBlank() } ?: fallback

    @JavascriptInterface
    fun save(name: String, data: String) = saveDoc("", name, data, false)

    @JavascriptInterface
    fun saveAs(name: String, data: String) = saveDoc("", name, data, true)

    @JavascriptInterface
    fun saveDoc(docKey: String, name: String, data: String, forcePicker: Boolean) {
        val bytes = runCatching { Base64.decode(data, Base64.DEFAULT) }.getOrNull()
        if (bytes == null) {
            runOnUiThread { Toast.makeText(this, "Not saved, try again", Toast.LENGTH_LONG).show() }
            return
        }
        // A PDF export must never overwrite the DOCX it came from: link files per format
        val key = docKey.trim().let { if (it.isEmpty()) it else it + "|" + name.substringAfterLast('.').lowercase(Locale.US) }
        if (!forcePicker && key.isNotEmpty()) {
            val existing = linkedUris[key]
            if (existing != null) {
                val ok = runCatching {
                    contentResolver.openOutputStream(existing.first, "wt")!!.use { out ->
                        out.write(bytes)
                        out.flush()
                    }
                    true
                }.getOrDefault(false)
                if (ok) {
                    val savedName = resolveDisplayName(existing.first, existing.second)
                    runOnUiThread { Toast.makeText(this, "Saved $savedName", Toast.LENGTH_SHORT).show() }
                    return
                }
                linkedUris.remove(key)
            }
        }
        var file: File? = null
        val saved = runCatching {
            val tmp = File.createTempFile("pending-", ".tmp", cacheDir)
            file = tmp
            tmp.writeBytes(bytes)
            tmp
        }.getOrNull()
        runOnUiThread {
            if (saved == null) {
                file?.delete()
                Toast.makeText(this, "Not saved, try again", Toast.LENGTH_LONG).show()
                return@runOnUiThread
            }
            launchCreateDocument(saved, name, mimeType(name), key)
        }
    }

    override fun onActivityResult(request: Int, result: Int, intent: Intent?) {
        super.onActivityResult(request, result, intent)
        if (request == 1) {
            if (result == RESULT_OK) intent?.data?.let { rememberSource(it) }
            chooser?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, intent))
            chooser = null
        }
        if (request == 5) {
            val apk = pendingInstallApk
            pendingInstallApk = null
            if (apk != null && apk.exists() && packageManager.canRequestPackageInstalls()) {
                installApkFile(apk)
            } else if (apk != null) {
                emitUpdateProgress(-1, "error", "Install permission not granted")
            }
        }
        val uri = intent?.data
        if (request == 3 && result == RESULT_OK) {
            GmsDocumentScanningResult.fromActivityResultIntent(intent)?.pdf?.uri?.let { pdf ->
                var file: File? = null
                val copied = runCatching {
                    val tmp = File.createTempFile("scan-", ".pdf", cacheDir)
                    file = tmp
                    contentResolver.openInputStream(pdf)!!.use { input ->
                        tmp.outputStream().use { input.copyTo(it) }
                    }
                    tmp
                }.getOrNull()
                if (copied != null) {
                    launchCreateDocument(copied, "Scan-${System.currentTimeMillis()}.pdf", "application/pdf")
                } else {
                    file?.delete()
                    Toast.makeText(this, "Not saved, try again", Toast.LENGTH_LONG).show()
                }
            }
        }
        if (request == 4 && result == RESULT_OK && uri != null)
            startActivity(Intent(this, PdfActivity::class.java).setData(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        if (request == 2) {
            val src = pending
            val requestedName = pendingName ?: "document"
            val docKey = pendingDocKey
            pending = null
            pendingName = null
            pendingDocKey = null
            if (result == RESULT_OK && uri != null && src != null) {
                val ok = try {
                    contentResolver.openOutputStream(uri, "wt")!!.use { out ->
                        src.inputStream().use { it.copyTo(out) }
                        out.flush()
                    }
                    true
                } catch (_: Exception) {
                    false
                } finally {
                    src.delete()
                }
                if (ok) {
                    val finalName = resolveDisplayName(uri, requestedName)
                    if (!docKey.isNullOrEmpty()) {
                        runCatching {
                            contentResolver.takePersistableUriPermission(
                                uri,
                                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            )
                        }
                        linkedUris[docKey] = uri to finalName
                    }
                    Toast.makeText(this, "Saved $finalName", Toast.LENGTH_SHORT).show()
                } else {
                    Toast.makeText(this, "Not saved, try again", Toast.LENGTH_LONG).show()
                }
            } else {
                src?.delete()
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val currentUrl = web.url ?: ""
        if (currentUrl.contains("/editor")) {
            android.app.AlertDialog.Builder(this)
                .setTitle("Return to Home?")
                .setMessage("Unsaved changes will be lost.")
                .setPositiveButton("Go Home") { _, _ ->
                    web.evaluateJavascript("window.__folioFlushRecovery ? window.__folioFlushRecovery() : false") { result ->
                        val delay = if (result == "true") 260L else 0L
                        web.postDelayed({
                            if (!isFinishing && !isDestroyed) {
                                web.loadUrl("https://appassets.androidplatform.net/index.html")
                            }
                        }, delay)
                    }
                }
                .setNegativeButton("Stay", null)
                .show()
            return
        }
        if (currentUrl.contains("/history") && web.canGoBack()) {
            web.goBack()
            return
        }
        web.evaluateJavascript("window.__folioBack && window.__folioBack()") { result ->
            if (result != "true") finish()
        }
    }

    private fun rememberSource(uri: Uri) {
        val name = contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: return
        if (!name.matches(Regex("(?i).+\\.(docx?|xlsx?|pptx?|csv|pdf)"))) return
        runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
        val prefs = getSharedPreferences("folio_sources", MODE_PRIVATE)
        prefs.edit().putStringSet(name, prefs.getStringSet(name, emptySet())!! + uri.toString()).apply()
    }

    @JavascriptInterface
    fun confirmDelete(name: String) = runOnUiThread {
        val prefs = getSharedPreferences("folio_sources", MODE_PRIVATE)
        // Delete from storage only when exactly one known file has this name
        val uri = prefs.getStringSet(name, emptySet())!!.singleOrNull()?.let { Uri.parse(it) }
        val message = if (uri != null) "$name\n\nThe file will be permanently deleted from your phone.\n${Uri.decode(uri.lastPathSegment)}"
            else "$name\n\nFolioOffice cannot tell which file on your phone this is, so only its Recent copy will be removed."
        android.app.AlertDialog.Builder(this).setTitle(if (uri != null) "Delete file?" else "Remove from Recent?").setMessage(message)
            .setNegativeButton("Cancel", null)
            .setPositiveButton(if (uri != null) "Delete" else "Remove") { _, _ ->
                val ok = uri == null || runCatching { android.provider.DocumentsContract.deleteDocument(contentResolver, uri) }.getOrDefault(false)
                if (ok) {
                    prefs.edit().remove(name).apply()
                    web.evaluateJavascript("window.__folioForget(${org.json.JSONObject.quote(name)})", null)
                } else Toast.makeText(this, "Android did not allow deleting this file", Toast.LENGTH_LONG).show()
            }.show()
    }
}
