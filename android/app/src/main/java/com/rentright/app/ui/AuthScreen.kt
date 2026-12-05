package com.rentright.app.ui

import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.graphics.Color

@Composable
fun AuthScreen(vm: AppViewModel) {
    val ctx = LocalContext.current
    var creating by rememberSaveable { mutableStateOf(false) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    val busy = vm.busy != null

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(ScreenPadding), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Spacer(Modifier.height(24.dp))
        Text("RentRight", style = MaterialTheme.typography.headlineMedium, color = RR.AccentDark)
        Text("Know whether your rent increase is justified.", style = MaterialTheme.typography.titleMedium)
        Text(
            "Photograph your San Francisco rent-increase notice, check it against the published rules and sources, and get a plain-language report. " +
                "Your documents are stored privately and only you can open them.",
            color = RR.InkSoft,
        )

        RRCard(container = RR.PrimarySoft) {
            Text("Just looking?", style = MaterialTheme.typography.titleMedium)
            Text("Run RentRight on a made-up landlord notice. No account, nothing is saved.", color = RR.InkSoft)
            PrimaryButton("Try the demo (no sign-in)", onClick = vm::openDemo, enabled = !busy)
        }

        RRCard {
            Text(if (creating) "Create your account" else "Sign in", style = MaterialTheme.typography.titleMedium)
            vm.authNotice?.let { Banner(it, BannerKind.Info) }
            vm.authError?.let { Banner(it, BannerKind.Error) }
            RRField("Email", email, { email = it }, keyboard = KeyboardType.Email)
            OutlinedTextField(
                value = password, onValueChange = { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth(),
                singleLine = true, visualTransformation = PasswordVisualTransformation(), shape = RR.FieldShape,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                supportingText = if (creating) ({ Text("At least 8 characters.") }) else null,
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = RR.Accent, unfocusedBorderColor = RR.Border, focusedLabelColor = RR.Accent, focusedContainerColor = Color.White, unfocusedContainerColor = Color.White),
            )
            PrimaryButton(
                if (creating) "Create account" else "Sign in",
                onClick = { if (creating) vm.signUp(email, password) else vm.signIn(email, password) },
                enabled = email.isNotBlank() && password.isNotEmpty(), busy = busy,
            )
            if (vm.config?.googleEnabled == true) {
                SecondaryButton("Continue with Google", modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                    CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(ctx, Uri.parse(vm.backend.googleStartUrl()))
                })
            }
            LinkButton(if (creating) "I already have an account" else "New here? Create an account", { creating = !creating; vm.dismissAuthMessages() })
        }
        Text(
            "RentRight gives information, not legal advice. It never contacts your landlord for you.",
            style = MaterialTheme.typography.bodySmall, color = RR.InkSoft,
        )
    }
}
