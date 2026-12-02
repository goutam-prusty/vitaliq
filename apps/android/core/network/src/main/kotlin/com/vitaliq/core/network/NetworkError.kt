package com.vitaliq.core.network

import com.vitaliq.core.model.ProblemDetails
import kotlinx.serialization.json.Json

sealed class NetworkError : Exception() {
    data class HttpProblem(val problem: ProblemDetails) : NetworkError() {
        override val message: String = problem.detail
    }

    data class NetworkFailure(override val cause: Throwable) : NetworkError() {
        override val message: String = "Unable to reach Vitaliq server. Check your connection."
    }

    data class MalformedResponse(val statusCode: Int, override val cause: Throwable? = null) : NetworkError() {
        override val message: String = "Received an unexpected response from the server ($statusCode)."
    }

    data object SessionExpired : NetworkError() {
        override val message: String = "Your session has expired. Please sign in again."
    }
}

object ProblemDetailsParser {
    private val json = Json { ignoreUnknownKeys = true }

    fun parseOrNull(rawBody: String?): ProblemDetails? {
        if (rawBody.isNullOrBlank()) return null
        return runCatching { json.decodeFromString<ProblemDetails>(rawBody) }.getOrNull()
    }
}
