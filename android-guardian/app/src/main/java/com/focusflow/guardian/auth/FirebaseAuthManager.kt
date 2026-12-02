package com.focusflow.guardian.auth

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.tasks.await

interface TokenProvider {
    suspend fun getIdToken(forceRefresh: Boolean = false): String?
}

sealed class AuthResult {
    data class Success(val uid: String, val email: String?, val displayName: String?) : AuthResult()
    data class Failure(val message: String, val notConfigured: Boolean = false) : AuthResult()
}

data class AuthUserSummary(
    val uid: String,
    val email: String?,
    val displayName: String?
)

/**
 * Native Firebase Authentication manager connected to the existing FocusFlow Firebase project.
 * Fails gracefully if google-services.json has not yet been placed in app/.
 * Never stores or logs raw ID tokens.
 */
class FirebaseAuthManager(context: Context) : TokenProvider {

    private val appContext = context.applicationContext

    val isFirebaseConfigured: Boolean
        get() = try {
            if (FirebaseApp.getApps(appContext).isEmpty()) {
                FirebaseApp.initializeApp(appContext) != null
            } else {
                true
            }
        } catch (_: Exception) {
            false
        }

    private fun authOrNull(): FirebaseAuth? {
        return if (isFirebaseConfigured) FirebaseAuth.getInstance() else null
    }

    fun currentUser(): AuthUserSummary? {
        val user = authOrNull()?.currentUser ?: return null
        return AuthUserSummary(
            uid = user.uid,
            email = user.email,
            displayName = user.displayName
        )
    }

    suspend fun signInWithEmail(email: String, password: String): AuthResult {
        val auth = authOrNull()
            ?: return AuthResult.Failure(
                "Firebase Android configuration (google-services.json) is not added yet.",
                notConfigured = true
            )
        val cleanEmail = email.trim()
        if (cleanEmail.isBlank() || password.isBlank()) {
            return AuthResult.Failure("Email and password are required.")
        }
        return try {
            val result = auth.signInWithEmailAndPassword(cleanEmail, password).await()
            val user = result.user ?: return AuthResult.Failure("Authentication returned no user.")
            AuthResult.Success(user.uid, user.email, user.displayName)
        } catch (e: Exception) {
            AuthResult.Failure(e.localizedMessage ?: "Sign-in failed.")
        }
    }

    suspend fun signInWithGoogleIdToken(googleIdToken: String): AuthResult {
        val auth = authOrNull()
            ?: return AuthResult.Failure(
                "Firebase Android configuration (google-services.json) is not added yet.",
                notConfigured = true
            )
        return try {
            val cred = GoogleAuthProvider.getCredential(googleIdToken, null)
            val result = auth.signInWithCredential(cred).await()
            val user = result.user ?: return AuthResult.Failure("Google sign-in returned no user.")
            AuthResult.Success(user.uid, user.email, user.displayName)
        } catch (e: Exception) {
            AuthResult.Failure(e.localizedMessage ?: "Google sign-in failed.")
        }
    }

    override suspend fun getIdToken(forceRefresh: Boolean): String? {
        val user = authOrNull()?.currentUser ?: return null
        return try {
            user.getIdToken(forceRefresh).await()?.token
        } catch (_: Exception) {
            null
        }
    }

    fun signOut() {
        authOrNull()?.signOut()
    }
}
