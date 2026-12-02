package com.vitaliq.core.network

import com.vitaliq.core.model.AndroidRefreshRequest
import com.vitaliq.core.model.AndroidRevokeRequest
import com.vitaliq.core.model.AndroidRevokeResponse
import com.vitaliq.core.model.AndroidTokenRequest
import com.vitaliq.core.model.AndroidTokenResponse
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.POST

interface AuthApi {
    @POST("api/v1/auth/android/token")
    suspend fun signIn(@Body request: AndroidTokenRequest): Response<AndroidTokenResponse>

    @POST("api/v1/auth/android/refresh")
    suspend fun refresh(@Body request: AndroidRefreshRequest): Response<AndroidTokenResponse>

    @POST("api/v1/auth/android/revoke")
    suspend fun revoke(@Body request: AndroidRevokeRequest): Response<AndroidRevokeResponse>
}
