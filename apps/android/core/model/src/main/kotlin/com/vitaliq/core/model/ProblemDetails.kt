package com.vitaliq.core.model

import kotlinx.serialization.Serializable

@Serializable
data class ProblemFieldError(
    val path: String,
    val message: String,
    val code: String? = null,
)

/**
 * RFC 9457 Problem Details payload returned by Vitaliq API endpoints.
 */
@Serializable
data class ProblemDetails(
    val type: String,
    val title: String,
    val status: Int,
    val detail: String,
    val instance: String? = null,
    val errors: List<ProblemFieldError>? = null,
)
