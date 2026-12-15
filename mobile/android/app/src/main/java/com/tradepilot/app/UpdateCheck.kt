package com.tradepilot.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import com.tradepilot.app.data.Connection
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

// In-app updates (the app isn't on Google Play): on start the app reads the site's /app/android.json
// ({versionCode, versionName, url, notes}); a newer version shows "Update available", and Update opens
// the APK's address in the browser, which downloads it, and Android asks to install it over this one.
object UpdateCheck {
    private var shown = false

    fun run(activity: Activity) {
        if (shown) return
        Thread {
            val info = try {
                val c = URL("${Connection.LIVE_SITE}/app/android.json?t=${System.currentTimeMillis() / 60000}").openConnection() as HttpURLConnection
                c.connectTimeout = 8000; c.readTimeout = 8000
                try { if (c.responseCode == 200) JSONObject(c.inputStream.bufferedReader().readText()) else null } finally { c.disconnect() }
            } catch (_: Exception) { null } ?: return@Thread
            val code = info.optInt("versionCode", 0)
            if (code <= BuildConfig.VERSION_CODE) return@Thread
            val url = info.optString("url").takeIf { it.startsWith("https://") } ?: return@Thread
            activity.runOnUiThread {
                if (shown || activity.isFinishing) return@runOnUiThread
                shown = true
                val notes = info.optString("notes")
                AlertDialog.Builder(activity)
                    .setTitle("Update available")
                    .setMessage("Version ${info.optString("versionName")} is ready (you have ${BuildConfig.VERSION_NAME})." +
                        (if (notes.isNotBlank()) "\n\n$notes" else "") +
                        "\n\nTap Update: it downloads, then tap the download to install it.")
                    .setPositiveButton("Update") { _, _ ->
                        try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                    }
                    .setNegativeButton("Later", null)
                    .show()
            }
        }.start()
    }
}
