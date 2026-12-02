package com.vitaliq.core.network

import com.vitaliq.core.common.DispatcherProvider
import com.vitaliq.core.model.AuthTokens
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import javax.inject.Provider

private class FakeTokenStorage : TokenStorage {
    private var tokens: AuthTokens? = null
    override suspend fun saveTokens(tokens: AuthTokens) { this.tokens = tokens }
    override suspend fun getTokens(): AuthTokens? = tokens
    override fun getAccessTokenBlocking(): String? = tokens?.accessToken
    override suspend fun clearTokens() { tokens = null }
}

private class TestDispatchers : DispatcherProvider {
    override val io: CoroutineDispatcher = Dispatchers.Unconfined
    override val main: CoroutineDispatcher = Dispatchers.Unconfined
    override val default: CoroutineDispatcher = Dispatchers.Unconfined
}

class AuthRepositoryAndRefreshTest {
    private lateinit var server: MockWebServer
    private lateinit var tokenStorage: FakeTokenStorage
    private lateinit var authApi: AuthApi
    private lateinit var repository: AuthRepository
    private lateinit var okHttpClient: OkHttpClient

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokenStorage = FakeTokenStorage()

        val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
        lateinit var apiRef: AuthApi
        val authenticator = TokenAuthenticator(tokenStorage, Provider { apiRef })
        okHttpClient = OkHttpClient.Builder()
            .addInterceptor(AuthInterceptor(tokenStorage))
            .authenticator(authenticator)
            .build()

        apiRef = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(AuthApi::class.java)

        authApi = apiRef
        repository = AuthRepository(authApi, tokenStorage, TestDispatchers())
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun `signIn stores tokens on 200`() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"access_token":"at_new","refresh_token":"rt_new","token_type":"Bearer","expires_in":900}"""),
        )

        val result = repository.signIn("owner@example.com", "password123")
        assertTrue(result.isSuccess)
        assertEquals("at_new", tokenStorage.getTokens()?.accessToken)
        assertEquals("rt_new", tokenStorage.getTokens()?.refreshToken)
    }

    @Test
    fun `signIn parses RFC 9457 Problem Details on 401`() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody("""{"type":"https://health.goutamprusty.com/problems/unauthenticated","title":"Authentication Failed","status":401,"detail":"Invalid email or password."}"""),
        )

        val result = repository.signIn("owner@example.com", "wrong")
        assertTrue(result.isFailure)
        val err = result.exceptionOrNull() as NetworkError.HttpProblem
        assertEquals(401, err.problem.status)
        assertEquals("Invalid email or password.", err.problem.detail)
    }

    @Test
    fun `signOut revokes token family and clears local storage`() = runTest {
        tokenStorage.saveTokens(AuthTokens("at_1", "rt_1", "Bearer", 900, 1000L))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"success":true}"""))

        val result = repository.signOut()
        assertTrue(result.isSuccess)
        assertNull(tokenStorage.getTokens())
        val recorded = server.takeRequest()
        assertEquals("/api/v1/auth/android/revoke", recorded.path)
    }

    @Test
    fun `TokenAuthenticator refreshes on 401 and retries request`() = runTest {
        tokenStorage.saveTokens(AuthTokens("at_expired", "rt_1", "Bearer", 900, 1000L))
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"access_token":"at_fresh","refresh_token":"rt_2","token_type":"Bearer","expires_in":900}"""),
        )
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))

        val req = Request.Builder().url(server.url("/api/v1/profile")).build()
        val resp = okHttpClient.newCall(req).execute()
        assertEquals(200, resp.code)
        assertEquals("at_fresh", tokenStorage.getTokens()?.accessToken)
        assertEquals("rt_2", tokenStorage.getTokens()?.refreshToken)
    }

    @Test
    fun `TokenAuthenticator clears tokens when refresh fails`() = runTest {
        tokenStorage.saveTokens(AuthTokens("at_expired", "rt_revoked", "Bearer", 900, 1000L))
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(MockResponse().setResponseCode(401))

        val req = Request.Builder().url(server.url("/api/v1/profile")).build()
        val resp = okHttpClient.newCall(req).execute()
        assertEquals(401, resp.code)
        assertNull(tokenStorage.getTokens())
    }

    @Test
    fun `TokenAuthenticator serializes concurrent 401s into a single refresh request`() = runTest {
        tokenStorage.saveTokens(AuthTokens("at_expired", "rt_1", "Bearer", 900, 1000L))
        server.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
            val refreshCalls = java.util.concurrent.atomic.AtomicInteger(0)

            override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest): MockResponse {
                return when (request.path) {
                    "/api/v1/auth/android/refresh" -> {
                        val count = refreshCalls.incrementAndGet()
                        if (count == 1) {
                            MockResponse()
                                .setResponseCode(200)
                                .setBody("""{"access_token":"at_fresh","refresh_token":"rt_2","token_type":"Bearer","expires_in":900}""")
                        } else {
                            MockResponse().setResponseCode(401)
                        }
                    }
                    "/api/v1/profile" -> {
                        val auth = request.getHeader("Authorization")
                        if (auth == "Bearer at_fresh") {
                            MockResponse().setResponseCode(200).setBody("""{"ok":true}""")
                        } else {
                            MockResponse().setResponseCode(401)
                        }
                    }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }

        val executor = java.util.concurrent.Executors.newFixedThreadPool(4)
        val latch = java.util.concurrent.CountDownLatch(4)
        val results = java.util.Collections.synchronizedList(mutableListOf<Int>())

        repeat(4) {
            executor.submit {
                try {
                    val req = Request.Builder().url(server.url("/api/v1/profile")).build()
                    okHttpClient.newCall(req).execute().use { resp ->
                        results.add(resp.code)
                    }
                } finally {
                    latch.countDown()
                }
            }
        }

        assertTrue(latch.await(10, java.util.concurrent.TimeUnit.SECONDS))
        executor.shutdown()
        assertEquals(listOf(200, 200, 200, 200), results)
        assertEquals("at_fresh", tokenStorage.getTokens()?.accessToken)
        assertEquals("rt_2", tokenStorage.getTokens()?.refreshToken)
    }
}
