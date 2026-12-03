package com.focusflow.guardian.pairing

import org.json.JSONObject

data class ParsedPairingInput(
    val pairingToken: String? = null,
    val manualCode: String? = null
)

sealed class PairingParseResult {
    data class Valid(val input: ParsedPairingInput) : PairingParseResult()
    data class Invalid(val reason: String) : PairingParseResult()
}

/**
 * Parses Stage 2 FocusFlow Guardian QR payloads and manual pairing codes.
 * Matches GuardianDevicesView.tsx:
 *   {"type":"focusflow_guardian_pair_v1","token":"...","code":"FG-XXXX-YYYY"}
 */
object PairingQrParser {

    const val EXPECTED_QR_TYPE = "focusflow_guardian_pair_v1"
    private val MANUAL_CODE_REGEX = Regex("^FG-[A-Z0-9]{4}-[A-Z0-9]{4}$")

    fun parseQrPayload(rawQr: String): PairingParseResult {
        val trimmed = rawQr.trim()
        if (trimmed.isEmpty()) {
            return PairingParseResult.Invalid("Empty QR payload.")
        }
        return try {
            val json = JSONObject(trimmed)
            val type = json.optString("type", "")
            if (type != EXPECTED_QR_TYPE) {
                return PairingParseResult.Invalid("Unsupported QR code type.")
            }
            val token = json.optString("token", "").trim().takeIf { it.length >= 16 }
            val code = json.optString("code", "").trim().uppercase().takeIf { MANUAL_CODE_REGEX.matches(it) }
            if (token == null && code == null) {
                return PairingParseResult.Invalid("QR payload is missing a valid pairing token or code.")
            }
            PairingParseResult.Valid(ParsedPairingInput(pairingToken = token, manualCode = code))
        } catch (_: Exception) {
            PairingParseResult.Invalid("Malformed Guardian pairing QR code.")
        }
    }

    fun parseManualCode(rawInput: String): PairingParseResult {
        val normalized = rawInput.trim().uppercase().replace(Regex("\\s+"), "")
        if (MANUAL_CODE_REGEX.matches(normalized)) {
            return PairingParseResult.Valid(ParsedPairingInput(manualCode = normalized))
        }
        val compact = normalized.replace("-", "")
        if (compact.startsWith("FG") && compact.length == 10) {
            val formatted = "FG-${compact.substring(2, 6)}-${compact.substring(6, 10)}"
            if (MANUAL_CODE_REGEX.matches(formatted)) {
                return PairingParseResult.Valid(ParsedPairingInput(manualCode = formatted))
            }
        }
        return PairingParseResult.Invalid("Enter a valid pairing code in FG-XXXX-YYYY format.")
    }
}
