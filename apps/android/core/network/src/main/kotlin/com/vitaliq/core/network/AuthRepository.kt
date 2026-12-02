package com.vitaliq.core.network

import com.vitaliq.core.common.DispatcherProvider
import com.vitaliq.core.model.AndroidRevokeRequest
import com.vitaliq.core.model.AndroidTokenRequest
import com.vitaliq.core.model.AuthTokens
import kotlinx.coroutines.withContext
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepository @Inject constructor(
    private val authApi: AuthApi,
    private val tokenStorage: TokenStorage,
    private val dispatchers: DispatcherProvider,
) {
    suspend fun signIn(email: String, password: String): Result<AuthTokens> = withContext(dispatchers.io) {
        try {
            val response = authApi.signIn(AndroidTokenRequest(email = email.trim(), password = password))
            if (response.isSuccessful) {
                val body = response.body()
                    ?: return@withContext Result.failure(NetworkError.MalformedResponse(response.code()))
                val tokens = AuthTokens(
                    accessToken = body.accessToken,
                    refreshToken = body.refreshToken,
                    tokenType = body.tokenType,
                    expiresInSeconds = body.expiresIn,
                    issuedAtEpochMs = System.currentTimeMillis(),
                )
                tokenStorage.saveTokens(tokens)
                Result.success(tokens)
            } else {
                val rawError = response.errorBody()?.string()
                val problem = ProblemDetailsParser.parseOrNull(rawError)
                if (problem != null) {
                    Result.failure(NetworkError.HttpProblem(problem))
                } else {
                    Result.failure(NetworkError.MalformedResponse(response.code()))
                }
            }
        } catch (e: IOException) {
            Result.failure(NetworkError.NetworkFailure(e))
        } catch (e: Exception) {
            Result.failure(NetworkError.MalformedResponse(0, e))
        }
    }

    suspend fun signOut(): Result<Unit> = withContext(dispatchers.io) {
        val current = tokenStorage.getTokens()
        try {
            if (current != null) {
                authApi.revoke(AndroidRevokeRequest(refreshToken = current.refreshToken))
            }
            tokenStorage.clearTokens()
            Result.success(Unit)
        } catch (e: IOException) {
            tokenStorage.clearTokens()
            Result.failure(NetworkError.NetworkFailure(e))
        }
    }

    suspend fun getStoredTokens(): AuthTokens? = withContext(dispatchers.io) {
        tokenStorage.getTokens()
    }
}
