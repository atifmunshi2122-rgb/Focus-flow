package com.focusflow.guardian

import com.focusflow.guardian.pairing.PairingParseResult
import com.focusflow.guardian.pairing.PairingQrParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingQrParserTest {

    @Test
    fun `parses valid Stage 2 QR payload`() {
        val raw = """{"type":"focusflow_guardian_pair_v1","token":"abcdef1234567890abcdef","code":"FG-AB12-CD34"}"""
        val res = PairingQrParser.parseQrPayload(raw)
        assertTrue(res is PairingParseResult.Valid)
        val valid = res as PairingParseResult.Valid
        assertEquals("abcdef1234567890abcdef", valid.input.pairingToken)
        assertEquals("FG-AB12-CD34", valid.input.manualCode)
    }

    @Test
    fun `rejects wrong QR type or malformed JSON`() {
        val wrongType = PairingQrParser.parseQrPayload("""{"type":"other_qr","token":"1234567890123456"}""")
        assertTrue(wrongType is PairingParseResult.Invalid)

        val malformed = PairingQrParser.parseQrPayload("not-json-at-all")
        assertTrue(malformed is PairingParseResult.Invalid)
    }

    @Test
    fun `parses and normalizes manual pairing code and rejects invalid code`() {
        val valid = PairingQrParser.parseManualCode("fg ab12 cd34")
        assertTrue(valid is PairingParseResult.Valid)
        assertEquals("FG-AB12-CD34", (valid as PairingParseResult.Valid).input.manualCode)

        val invalid = PairingQrParser.parseManualCode("BAD-CODE")
        assertTrue(invalid is PairingParseResult.Invalid)
    }
}
