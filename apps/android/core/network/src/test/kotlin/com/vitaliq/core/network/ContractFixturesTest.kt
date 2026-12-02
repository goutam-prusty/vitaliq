package com.vitaliq.core.network

import com.vitaliq.core.model.AndroidRefreshRequest
import com.vitaliq.core.model.AndroidRevokeRequest
import com.vitaliq.core.model.AndroidTokenRequest
import com.vitaliq.core.model.AndroidTokenResponse
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ContractFixturesTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun resolveRepoRoot(): File {
        var dir = File(System.getProperty("user.dir") ?: ".").absoluteFile
        repeat(6) {
            if (File(dir, "packages/contracts/fixtures").exists()) {
                return dir
            }
            dir = dir.parentFile ?: return@repeat
        }
        error("Could not locate packages/contracts/fixtures from ${System.getProperty("user.dir")}")
    }

    @Test
    fun `parses shared problem-details-validation-error fixture`() {
        val file = File(resolveRepoRoot(), "packages/contracts/fixtures/errors/problem-details-validation-error.json")
        assertTrue("Fixture file must exist: ${file.absolutePath}", file.exists())

        val parsed = ProblemDetailsParser.parseOrNull(file.readText())
        assertNotNull(parsed)
        assertEquals(422, parsed!!.status)
    }

    @Test
    fun `parses shared problem-details-conflict fixture`() {
        val file = File(resolveRepoRoot(), "packages/contracts/fixtures/errors/problem-details-conflict.json")
        assertTrue("Fixture file must exist: ${file.absolutePath}", file.exists())

        val parsed = ProblemDetailsParser.parseOrNull(file.readText())
        assertNotNull(parsed)
        assertEquals(409, parsed!!.status)
    }

    @Test
    fun `round-trips Android auth DTOs`() {
        val req = json.encodeToString(
            AndroidTokenRequest.serializer(),
            AndroidTokenRequest(email = "owner@example.com", password = "secret"),
        )
        assertTrue(req.contains("owner@example.com"))

        val refreshReq = json.encodeToString(
            AndroidRefreshRequest.serializer(),
            AndroidRefreshRequest(refreshToken = "rt_123"),
        )
        assertTrue(refreshReq.contains("refresh_token"))

        val revokeReq = json.encodeToString(
            AndroidRevokeRequest.serializer(),
            AndroidRevokeRequest(refreshToken = "rt_123"),
        )
        assertTrue(revokeReq.contains("refresh_token"))

        val resp = json.decodeFromString(
            AndroidTokenResponse.serializer(),
            """{"access_token":"at_1","refresh_token":"rt_1","token_type":"Bearer","expires_in":900}""",
        )
        assertEquals("at_1", resp.accessToken)
        assertEquals(900L, resp.expiresIn)
    }
}
