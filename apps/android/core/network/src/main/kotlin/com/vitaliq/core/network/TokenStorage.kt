package com.vitaliq.core.network

import android.content.Context
import android.util.Base64
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import com.vitaliq.core.model.AuthTokens
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.nio.charset.StandardCharsets
import javax.inject.Inject
import javax.inject.Singleton

interface TokenStorage {
    suspend fun saveTokens(tokens: AuthTokens)
    suspend fun getTokens(): AuthTokens?
    fun getAccessTokenBlocking(): String?
    suspend fun clearTokens()
}

private val Context.authDataStore: DataStore<Preferences> by preferencesDataStore(name = "vitaliq_auth_prefs")

@Serializable
private data class StoredTokensPayload(
    val accessToken: String,
    val refreshToken: String,
    val tokenType: String,
    val expiresInSeconds: Long,
    val issuedAtEpochMs: Long,
)

/**
 * Encrypts auth tokens at rest using Google Tink AEAD (AES256_GCM) with an Android Keystore-backed
 * master key, persisted in Jetpack DataStore Preferences.
 */
@Singleton
class TinkTokenStorage @Inject constructor(
    @ApplicationContext private val context: Context,
) : TokenStorage {
    private val json = Json { ignoreUnknownKeys = true }
    private val encryptedTokensKey = stringPreferencesKey("encrypted_auth_tokens")

    private val aead: Aead by lazy {
        AeadConfig.register()
        AndroidKeysetManager.Builder()
            .withSharedPref(context, KEYSET_NAME, MASTER_PREF_FILE)
            .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
            .withMasterKeyUri(MASTER_KEY_URI)
            .build()
            .keysetHandle
            .getPrimitive(Aead::class.java)
    }

    override suspend fun saveTokens(tokens: AuthTokens) {
        val payload = StoredTokensPayload(
            accessToken = tokens.accessToken,
            refreshToken = tokens.refreshToken,
            tokenType = tokens.tokenType,
            expiresInSeconds = tokens.expiresInSeconds,
            issuedAtEpochMs = tokens.issuedAtEpochMs,
        )
        val plaintext = json.encodeToString(payload).toByteArray(StandardCharsets.UTF_8)
        val ciphertext = aead.encrypt(plaintext, ASSOCIATED_DATA)
        val encoded = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
        context.authDataStore.edit { prefs ->
            prefs[encryptedTokensKey] = encoded
        }
    }

    override suspend fun getTokens(): AuthTokens? {
        val encoded = context.authDataStore.data.first()[encryptedTokensKey] ?: return null
        return runCatching {
            val ciphertext = Base64.decode(encoded, Base64.NO_WRAP)
            val plaintext = aead.decrypt(ciphertext, ASSOCIATED_DATA)
            val payload = json.decodeFromString<StoredTokensPayload>(
                String(plaintext, StandardCharsets.UTF_8)
            )
            AuthTokens(
                accessToken = payload.accessToken,
                refreshToken = payload.refreshToken,
                tokenType = payload.tokenType,
                expiresInSeconds = payload.expiresInSeconds,
                issuedAtEpochMs = payload.issuedAtEpochMs,
            )
        }.getOrElse {
            // Key invalidation or corrupted ciphertext: fail closed and clear stored material.
            clearTokens()
            null
        }
    }

    override fun getAccessTokenBlocking(): String? = runBlocking {
        getTokens()?.accessToken
    }

    override suspend fun clearTokens() {
        context.authDataStore.edit { prefs ->
            prefs.remove(encryptedTokensKey)
        }
    }

    private companion object {
        const val KEYSET_NAME = "vitaliq_auth_keyset"
        const val MASTER_PREF_FILE = "vitaliq_auth_master_key_prefs"
        const val MASTER_KEY_URI = "android-keystore://vitaliq_auth_master_key"
        val ASSOCIATED_DATA = "vitaliq-android-auth-v1".toByteArray(StandardCharsets.UTF_8)
    }
}
