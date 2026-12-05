package com.rentright.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import com.rentright.app.ui.AppRoot
import com.rentright.app.ui.AppViewModel
import com.rentright.app.ui.RentRightTheme

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels { AppViewModel.Factory(application, AppViewModel.defaultBackend(application)) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handle(intent)
        setContent { RentRightTheme { AppRoot(vm) } }
    }

    // singleTask: the Google sign-in redirect (rentright://auth?...) arrives here while the app is already open.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        intent?.data?.let { vm.handleAuthLink(it) }
        // Don't replay the sign-in link (it carries a token) after rotation or process restore.
        intent?.data = null
    }
}
