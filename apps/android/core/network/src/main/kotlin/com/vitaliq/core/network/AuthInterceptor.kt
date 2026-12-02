package com.vitaliq.core.network

import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthInterceptor @Inject constructor(
    private val tokenStorage: TokenStorage,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val path = original.url.encodedPath

        // Do not attach bearer token to unauthenticated auth endpoints
        if (path.endsWith("/api/v1/auth/android/token") ||
            path.endsWith("/api/v1/auth/android/refresh")
        ) {
            return chain.proceed(original)
        }

        val accessToken = tokenStorage.getAccessTokenBlocking()
        if (accessToken.isNullOrBlank()) {
            return chain.proceed(original)
        }

        val authenticated = original.newBuilder()
            .header("Authorization", "Bearer $accessToken")
            .build()
        return chain.proceed(authenticated)
    }
}
