package com.kraken.portstation

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import org.json.JSONObject

class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private val folderPicker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
    if (uri != null) {
      try {
        // Kept so that games of this folder can be lent to other emulators.
        contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: Exception) {
        // The emulator then needs its own access to the folder.
      }
    }
    val path = if (uri == null) "" else folderPath(uri) ?: "UNSUPPORTED"
    webView?.evaluateJavascript(
      "window.dispatchEvent(new CustomEvent('portstation-folder', { detail: ${JSONObject.quote(path)} }))",
      null
    )
  }

  /** Real path of a picked folder, e.g. "primary:ROMs/NES" or "1A2B-3C4D:ROMs" on a card. */
  private fun folderPath(uri: Uri): String? {
    if (uri.authority != "com.android.externalstorage.documents") return null
    val (volume, folder) = DocumentsContract.getTreeDocumentId(uri).split(":", limit = 2).let {
      it[0] to it.getOrElse(1) { "" }
    }
    val root = when (volume) {
      "primary" -> Environment.getExternalStorageDirectory()
      "home" -> Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
      else -> File("/storage", volume)
    }
    return File(root, folder).takeIf { it.isDirectory }?.path
  }

  fun pickFolder() = runOnUiThread { folderPicker.launch(null) }

  /**
   * A RetroArch that was already open quits when it receives another game, instead of loading it.
   * PortStation is then in front again, and the game has to be opened once more.
   */
  fun openGame(intent: Intent) {
    startActivity(intent)
    window.decorView.postDelayed({
      if (hasWindowFocus()) {
        try {
          startActivity(intent)
        } catch (_: Exception) {
          // The first attempt already reported whether it could be opened.
        }
      }
    }, 1500)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Light icons over the dark background of the app.
    enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.rgb(8, 12, 20))
    // Keeps the interface out from under the clock, the camera and the navigation bar.
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
  }

  @SuppressLint("JavascriptInterface")
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    val bridge = PortStationBridge(this)
    webView.addJavascriptInterface(bridge, "PortStationAndroid")
    webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
      val guessedName = URLUtil.guessFileName(url, contentDisposition, mimeType) ?: "portstation-package.apk"
      bridge.downloadFile(url, guessedName)
    }
  }
}

class PortStationBridge(private val activity: MainActivity) {
  private fun isHttps(uri: Uri): Boolean =
    uri.scheme.equals("https", ignoreCase = true) && !uri.host.isNullOrEmpty() && uri.userInfo == null

  private fun isPackageHost(uri: Uri): Boolean =
    isHttps(uri) && uri.host?.lowercase() in PACKAGE_HOSTS

  private companion object {
    val PACKAGE_HOSTS = setOf("github.com", "gitlab.com", "git.magicbean.dev", "git.eden-emu.dev")
    // The 64-bit package first: it is the one retroarch.com recommends.
    val RETROARCH_PACKAGES = listOf("com.retroarch.aarch64", "com.retroarch", "com.retroarch.ra32")
    val CORE_ID = Regex("[a-z0-9_]+")
    const val DOCUMENTS = "com.android.externalstorage.documents"
    // They only name other files, which the emulator has to open by itself.
    val INDEX_FILES = setOf("cue", "m3u", "gdi", "ccd", "mds", "toc")
  }

  @JavascriptInterface
  fun downloadFile(url: String, fileName: String): String {
    if (!isPackageHost(Uri.parse(url))) return "ERROR:Dominio de descarga no autorizado"
    return try {
      val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifEmpty { "portstation-package.apk" }
      val dm = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(safeName)
        .setDescription("Descargando paquete desde PortStation")
        .addRequestHeader("User-Agent", "Mozilla/5.0 (Linux; Android 14) PortStation")
        .addRequestHeader("Accept", "application/octet-stream, */*")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setAllowedOverMetered(true)
        .setAllowedOverRoaming(true)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
      if (safeName.lowercase().endsWith(".apk")) {
        request.setMimeType("application/vnd.android.package-archive")
      }
      val id = dm.enqueue(request)
      "OK:$id"
    } catch (e: Exception) {
      try {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.startActivity(intent)
        "BROWSER"
      } catch (e2: Exception) {
        "ERROR:${e.message}"
      }
    }
  }

  @JavascriptInterface
  fun openExternalUrl(url: String): Boolean {
    if (!isHttps(Uri.parse(url))) return false
    return try {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      activity.startActivity(intent)
      true
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun openDownloads(): Boolean {
    return try {
      val intent = Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      activity.startActivity(intent)
      true
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun getInstalledPackages(): String {
    return try {
      val pm = activity.packageManager
      val apps = pm.getInstalledApplications(0)
      apps.mapNotNull { info ->
        val isSystem = (info.flags and ApplicationInfo.FLAG_SYSTEM) != 0 &&
          (info.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0
        if (!isSystem && info.packageName != activity.packageName) {
          val label = try {
            pm.getApplicationLabel(info).toString().replace("\n", " ").replace("|", " ")
          } catch (_: Exception) {
            ""
          }
          "${info.packageName}|$label"
        } else {
          null
        }
      }.joinToString("\n")
    } catch (_: Exception) {
      ""
    }
  }

  @JavascriptInterface
  fun launchPackage(packageName: String): Boolean {
    return try {
      val cleanPkg = packageName.trim().removePrefix("package:")
      val intent = activity.packageManager.getLaunchIntentForPackage(cleanPkg)
      if (intent != null) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
        true
      } else {
        false
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun retroArchPackage(): String? = RETROARCH_PACKAGES.firstOrNull { name ->
    try {
      activity.packageManager.getApplicationInfo(name, 0).enabled
    } catch (_: Exception) {
      false
    }
  }

  private fun activityOf(emulator: JSONObject): ComponentName? {
    val names = emulator.getJSONArray("activities")
    return (0 until names.length())
      .mapNotNull { ComponentName.unflattenFromString(names.getString(it)) }
      .firstOrNull { component ->
        try {
          activity.packageManager.getActivityInfo(component, 0).exported
        } catch (_: Exception) {
          false
        }
      }
  }

  /** Package of an emulator of emulators_db.json, or nothing if it is not installed. */
  @JavascriptInterface
  fun findEmulator(emulator: String): String = try {
    activityOf(JSONObject(emulator))?.packageName ?: ""
  } catch (_: Exception) {
    ""
  }

  /** "primary:ROMs/PSX" for a folder of the device, "1A2B-3C4D:ROMs" for one of a card. */
  private fun documentId(path: String): String? {
    val primary = Environment.getExternalStorageDirectory().path
    if (path == primary || path.startsWith("$primary/")) {
      return "primary:" + path.removePrefix(primary).trim('/')
    }
    val parts = path.removePrefix("/storage/").split("/", limit = 2)
    return if (path.startsWith("/storage/")) "${parts[0]}:${parts.getOrElse(1) { "" }}" else null
  }

  /** The folder the user picked that holds this document, if PortStation can still lend it. */
  private fun pickedFolder(document: String): String? =
    activity.contentResolver.persistedUriPermissions
      .filter { it.isReadPermission && it.uri.authority == DOCUMENTS }
      .map { DocumentsContract.getTreeDocumentId(it.uri) }
      .firstOrNull { document.startsWith(if (it.endsWith(":")) it else "$it/") }

  /**
   * Opens a game in another emulator, as described in emulators_db.json. A game in one file is
   * lent to it. One in several files is not enough: the emulator must have been given its folder.
   */
  @JavascriptInterface
  fun launchEmulator(emulator: String, romPath: String, folder: String): String {
    val rom = File(romPath)
    if (!rom.isFile) return "ERROR:No se encuentra el archivo del juego"
    return try {
      val launch = JSONObject(emulator)
      val component = activityOf(launch) ?: return "ERROR:El emulador no está instalado"
      val document = documentId(romPath) ?: return "ERROR:El juego está en una carpeta que otros emuladores no pueden abrir"
      val lent = if (rom.extension.lowercase() in INDEX_FILES) null else pickedFolder(document)
      val root = lent ?: documentId(folder) ?: return "ERROR:Vuelve a elegir la carpeta de juegos"
      val uri = DocumentsContract.buildDocumentUriUsingTree(
        DocumentsContract.buildTreeDocumentUri(DOCUMENTS, root),
        document
      )
      if (lent != null) {
        activity.grantUriPermission(component.packageName, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val intent = Intent().apply {
        this.component = component
        if (!launch.isNull("action")) action = launch.getString("action")
        if (launch.isNull("game")) data = uri else putExtra(launch.getString("game"), uri.toString())
        launch.optJSONObject("flags")?.let { flags ->
          flags.keys().forEach { putExtra(it, flags.getBoolean(it)) }
        }
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (launch.optBoolean("restart")) {
          addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
      }
      activity.startActivity(intent)
      "OK"
    } catch (e: Exception) {
      "ERROR:${e.message}"
    }
  }

  @JavascriptInterface
  fun findRetroArch(): String = retroArchPackage() ?: ""

  /** Processor type RetroArch was installed for: its cores must match. */
  @JavascriptInterface
  fun retroArchAbi(): String {
    val name = retroArchPackage() ?: return ""
    val folder = File(activity.packageManager.getApplicationInfo(name, 0).nativeLibraryDir ?: "").name
    return when (folder) {
      "arm64" -> "arm64-v8a"
      "arm" -> "armeabi-v7a"
      else -> folder
    }
  }

  @JavascriptInterface
  fun pickFolder(): Boolean {
    activity.pickFolder()
    return true
  }

  @JavascriptInterface
  fun openAppSettings(packageName: String): Boolean {
    return try {
      activity.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
      )
      true
    } catch (_: Exception) {
      false
    }
  }

  /** Games live in folders the user picked, so both PortStation and RetroArch need their real path. */
  @JavascriptInterface
  fun hasStorageAccess(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      activity.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
    }

  @JavascriptInterface
  fun requestStorageAccess(): Boolean {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        activity.startActivity(
          Intent(
            Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
            Uri.fromParts("package", activity.packageName, null)
          )
        )
      } else {
        activity.requestPermissions(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE), 1)
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  /**
   * Opens a game in RetroArch. The core must already be installed there: Android does not let
   * other apps see or change it, and without it RetroArch hangs on a black screen and also
   * blocks the next game until it is force-closed.
   */
  @JavascriptInterface
  fun launchRetroArch(romPath: String, coreId: String): String {
    if (!CORE_ID.matches(coreId)) return "ERROR:Core no válido"
    if (!hasStorageAccess()) return "ERROR:Falta el permiso para leer tus juegos"
    if (!File(romPath).isFile) return "ERROR:No se encuentra el archivo del juego"
    val name = retroArchPackage() ?: return "ERROR:RetroArch no está instalado"
    return try {
      activity.openGame(
        Intent().apply {
          setClassName(name, "com.retroarch.browser.retroactivity.RetroActivityFuture")
          putExtra("ROM", romPath)
          putExtra("LIBRETRO", "/data/data/$name/cores/${coreId}_libretro_android.so")
          putExtra(
            "CONFIGFILE",
            "${Environment.getExternalStorageDirectory()}/Android/data/$name/files/retroarch.cfg"
          )
          // Closes RetroArch when the user leaves it, so the next game does not reopen this one.
          putExtra("QUITFOCUS", "")
          // Without CLEAR_TASK: replacing an open RetroArch leaves the new one hung.
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      )
      "OK"
    } catch (e: Exception) {
      "ERROR:${e.message}"
    }
  }
}
