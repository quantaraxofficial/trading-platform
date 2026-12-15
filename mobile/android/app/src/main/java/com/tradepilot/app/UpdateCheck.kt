package com.tradepilot.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import com.tradepilot.app.data.Connection
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException

// In-app updates (the app isn't on Google Play): on start the app reads the site's /app/android.json
// ({versionCode, versionName, url, notes}); a newer version shows "Update available", and Update opens
// the APK's address in the browser, which downloads it, and Android asks to install it over this one.
object UpdateCheck {
    private var shown = false

    // A check that couldn't read the version file goes to the admin's Failed requests, at most once a day
    // per phone (so a phone with a bad connection doesn't fill the list)
    private fun reportFailure(activity: Activity, status: Int, why: String) {
        try {
            val sp = activity.getSharedPreferences("tradepilot", Activity.MODE_PRIVATE)
            val day = System.currentTimeMillis() / 86_400_000
            if (sp.getLong("update_fail_day", -1) == day) return
            sp.edit().putLong("update_fail_day", day).apply()
            val body = JSONObject()
                .put("path", "/app/android.json").put("method", "GET").put("status_code", status)
                .put("reason_code", "app_update_check_failed")
                .put("reason_message", "Android app ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) couldn't read the update file: $why".take(400))
                .put("source", "frontend")
            val c = URL("${Connection.LIVE_BACKEND}/api/users/track-failure/").openConnection() as HttpURLConnection
            c.connectTimeout = 8000; c.readTimeout = 8000; c.requestMethod = "POST"; c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            try { c.outputStream.use { it.write(body.toString().toByteArray()) }; c.responseCode } finally { c.disconnect() }
        } catch (_: Exception) { }
    }

    fun run(activity: Activity) {
        if (shown) return
        Thread {
            val info = try {
                val c = URL("${Connection.LIVE_SITE}/app/android.json?t=${System.currentTimeMillis() / 60000}").openConnection() as HttpURLConnection
                c.connectTimeout = 8000; c.readTimeout = 8000
                try {
                    val status = c.responseCode
                    if (status == 200) JSONObject(c.inputStream.bufferedReader().readText())
                    else { reportFailure(activity, status, "HTTP $status"); null }
                } finally { c.disconnect() }
            } catch (_: UnknownHostException) { null }   // (offline: not a failure of ours)
            catch (e: Exception) { reportFailure(activity, 0, e.javaClass.simpleName + (e.message?.let { ": $it" } ?: "")); null }
            ?: return@Thread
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
