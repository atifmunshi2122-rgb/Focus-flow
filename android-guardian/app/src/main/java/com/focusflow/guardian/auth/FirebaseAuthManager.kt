package com.focusflow.guardian.auth

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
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
            mapFirebaseAuthException("email", e)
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
            mapFirebaseAuthException("google", e)
        }
    }

    private fun mapFirebaseAuthException(flow: String, e: Exception): AuthResult.Failure {
        val errorCode = (e as? FirebaseAuthException)?.errorCode
        Log.w("FocusFlowAuth", "Firebase $flow sign-in failed: type=${e::class.simpleName} code=${errorCode ?: "none"}")
        return when {
            e is FirebaseNetworkException -> AuthResult.Failure(
                "Network unavailable. Check your internet connection and try again."
            )
            e is FirebaseTooManyRequestsException -> AuthResult.Failure(
                "Too many sign-in attempts. Please wait a moment before trying again."
            )
            e is FirebaseAuthInvalidCredentialsException -> AuthResult.Failure(
                "Invalid email or password. Please check your credentials and try again."
            )
            e is FirebaseAuthInvalidUserException -> {
                if (e.errorCode == "ERROR_USER_DISABLED") {
                    AuthResult.Failure("This FocusFlow account has been disabled.")
                } else {
                    AuthResult.Failure("No FocusFlow account found for this email address.")
                }
            }
            errorCode == "ERROR_OPERATION_NOT_ALLOWED" -> AuthResult.Failure(
                "This sign-in method is currently disabled in Firebase Authentication."
            )
            errorCode == "ERROR_INVALID_API_KEY" || errorCode == "ERROR_APP_NOT_AUTHORIZED" -> AuthResult.Failure(
                "Firebase Android configuration mismatch ($errorCode). Verify google-services.json and package SHA-1.",
                notConfigured = true
            )
            else -> AuthResult.Failure(e.localizedMessage ?: "Sign-in failed.")
        }
    }

    companion object {
        fun mapGoogleSignInStatusCode(statusCode: Int): String {
            return when (statusCode) {
                10 -> "Google Sign-In configuration mismatch (code 10 DEVELOPER_ERROR): APK signing SHA-1 does not match Firebase OAuth client. Use Email/Password sign-in or a build signed with the registered debug keystore."
                12501 -> "Google Sign-In was cancelled."
                12500 -> "Google Sign-In failed on this device (code 12500). Check Google Play Services or use Email/Password sign-in."
                7 -> "Network error during Google Sign-In. Check your internet connection and try again."
                else -> "Google Sign-In failed (code $statusCode)."
            }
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
