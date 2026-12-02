package com.vitaliq.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class AndroidTokenRequest(
    val email: String,
    val password: String,
)

@Serializable
data class AndroidRefreshRequest(
    @SerialName("refresh_token")
    val refreshToken: String,
)

@Serializable
data class AndroidRevokeRequest(
    @SerialName("refresh_token")
    val refreshToken: String,
)

@Serializable
data class AndroidTokenResponse(
    @SerialName("access_token")
    val accessToken: String,
    @SerialName("refresh_token")
    val refreshToken: String,
    @SerialName("token_type")
    val tokenType: String,
    @SerialName("expires_in")
    val expiresIn: Long,
)

@Serializable
data class AndroidRevokeResponse(
    val success: Boolean,
)

data class AuthTokens(
    val accessToken: String,
    val refreshToken: String,
    val tokenType: String,
    val expiresInSeconds: Long,
    val issuedAtEpochMs: Long,
)
