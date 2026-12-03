package com.focusflow.guardian

import com.focusflow.guardian.auth.FirebaseAuthManager
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthErrorMappingTest {

    @Test
    fun mapsDeveloperErrorCode10ToClearShaDiagnostic() {
        val msg = FirebaseAuthManager.mapGoogleSignInStatusCode(10)
        assertTrue(msg.contains("DEVELOPER_ERROR"))
        assertTrue(msg.contains("SHA-1"))
    }

    @Test
    fun mapsCancelNetworkAndInternalErrorsCleanly() {
        assertTrue(FirebaseAuthManager.mapGoogleSignInStatusCode(12501).contains("cancelled"))
        assertTrue(FirebaseAuthManager.mapGoogleSignInStatusCode(7).contains("Network"))
        assertTrue(FirebaseAuthManager.mapGoogleSignInStatusCode(12500).contains("12500"))
    }
}
