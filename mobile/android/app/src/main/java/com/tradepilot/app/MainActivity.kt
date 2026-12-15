package com.tradepilot.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.tradepilot.app.ui.TradePilotRoot

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { TradePilotRoot() }
        handleAuth(intent)
        UpdateCheck.run(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleAuth(intent)
    }

    // Back from Google sign-in in the browser (Bridge.googleResult)
    private fun handleAuth(intent: Intent?) {
        val u = intent?.data ?: return
        if (u.scheme == "velorischarts" && u.host == "auth") com.tradepilot.app.bridge.Bridge.googleResult(u)
    }
}
