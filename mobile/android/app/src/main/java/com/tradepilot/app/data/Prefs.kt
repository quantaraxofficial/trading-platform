package com.tradepilot.app.data

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

// Where the app's site is: VelorisCharts online (the live site, the default), or the merge site on the
// user's PC over their Wi-Fi (Menu → Connection → Your PC, for testing the merge edition)
data class Connection(val host: String, val sitePort: Int = 3007, val backendPort: Int = 8000, val live: Boolean = false) {
    val site get() = if (live) LIVE_SITE else "http://$host:$sitePort"
    val backend get() = if (live) LIVE_BACKEND else "http://$host:$backendPort"
    companion object {
        // VelorisCharts' site, and the backend it shares with TradePilot (its accounts stay separate)
        const val LIVE_SITE = "https://velorischart.com"
        const val LIVE_BACKEND = "https://34-93-138-162.sslip.io"
        val LIVE = Connection("velorischart.com", 443, 443, live = true)
    }
}

object Prefs {
    private lateinit var sp: SharedPreferences
    private val _connection = MutableStateFlow<Connection?>(null)
    val connection: StateFlow<Connection?> = _connection

    fun init(context: Context) {
        sp = context.getSharedPreferences("tradepilot", Context.MODE_PRIVATE)
        val host = sp.getString("host", "") ?: ""
        _connection.value = if (sp.getString("mode", "live") == "live" || host.isBlank()) Connection.LIVE
        else Connection(host, sp.getInt("sitePort", 3007), sp.getInt("backendPort", 8000))
    }

    fun saveConnection(c: Connection) {
        if (c.live) sp.edit().putString("mode", "live").apply()
        else sp.edit().putString("mode", "pc").putString("host", c.host).putInt("sitePort", c.sitePort).putInt("backendPort", c.backendPort).apply()
        _connection.value = c
    }

    var guideSeen: Boolean
        get() = sp.getBoolean("guideSeen", false)
        set(v) { sp.edit().putBoolean("guideSeen", v).apply() }

    var recentSymbols: List<String>
        get() = (sp.getString("recent", "") ?: "").split('|').filter { it.isNotBlank() }
        set(v) { sp.edit().putString("recent", v.take(12).joinToString("|")).apply() }
}
