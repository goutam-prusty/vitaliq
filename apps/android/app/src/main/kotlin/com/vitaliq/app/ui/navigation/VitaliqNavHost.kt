package com.vitaliq.app.ui.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.vitaliq.app.ui.auth.SignInScreen

object Routes {
    const val SIGN_IN = "sign_in"
}

@Composable
fun VitaliqNavHost() {
    val navController = rememberNavController()
    NavHost(
        navController = navController,
        startDestination = Routes.SIGN_IN,
    ) {
        composable(Routes.SIGN_IN) {
            SignInScreen()
        }
    }
}
