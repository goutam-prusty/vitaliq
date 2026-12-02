package com.vitaliq.core.network

import com.vitaliq.core.model.AndroidRefreshRequest
import com.vitaliq.core.model.AuthTokens
import kotlinx.coroutines.runBlocking
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import javax.inject.Inject
import javax.inject.Provider
import javax.inject.Singleton

/**
 * Single controlled refresh flow consistent with OD-05:
 * - Synchronized across concurrent 401 responses so a rotating refresh token is only claimed once.
 * - If refresh fails (expired, revoked, or reuse detected), clears local token material.
 */
@Singleton
class TokenAuthenticator @Inject constructor(
    private val tokenStorage: TokenStorage,
    private val authApiProvider: Provider<AuthApi>,
) : Authenticator {
    private val lock = Any()

    override fun authenticate(route: Route?, response: Response): Request? {
        val path = response.request.url.encodedPath
        if (path.endsWith("/api/v1/auth/android/token") ||
            path.endsWith("/api/v1/auth/android/refresh") ||
            path.endsWith("/api/v1/auth/android/revoke")
        ) {
            return null
        }

        if (responseCount(response) >= 2) {
            return null
        }

        val failedToken = response.request.header("Authorization")?.removePrefix("Bearer ")?.trim()

        synchronized(lock) {
            return runBlocking {
                val current = tokenStorage.getTokens() ?: return@runBlocking null

                // Another thread already rotated the token; retry with the new access token
                if (failedToken != null && current.accessToken != failedToken) {
                    return@runBlocking response.request.newBuilder()
                        .header("Authorization", "Bearer ${current.accessToken}")
                        .build()
                }

                val refreshResult = runCatching {
                    authApiProvider.get().refresh(AndroidRefreshRequest(current.refreshToken))
                }.getOrNull()

                if (refreshResult == null || !refreshResult.isSuccessful) {
                    tokenStorage.clearTokens()
                    return@runBlocking null
                }

                val body = refreshResult.body() ?: run {
                    tokenStorage.clearTokens()
                    return@runBlocking null
                }

                val updated = AuthTokens(
                    accessToken = body.accessToken,
                    refreshToken = body.refreshToken,
                    tokenType = body.tokenType,
                    expiresInSeconds = body.expiresIn,
                    issuedAtEpochMs = System.currentTimeMillis(),
                )
                tokenStorage.saveTokens(updated)

                response.request.newBuilder()
                    .header("Authorization", "Bearer ${updated.accessToken}")
                    .build()
            }
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }
}
