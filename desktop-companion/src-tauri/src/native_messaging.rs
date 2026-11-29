use crate::contracts::{NativeBridgeEnvelope, MAX_NATIVE_MESSAGE_BYTES, PROTOCOL_VERSION};
use std::io::{self, Read, Write};

const ALLOWED_MSG_TYPES: &[&str] = &["ping", "wellbeing_event", "companion_status", "disconnect"];
const FORBIDDEN_KEYS: &[&str] = &[
    "firestorePath",
    "collectionPath",
    "uid",
    "userId",
    "authToken",
    "idToken",
    "accessToken",
    "password",
    "passwords",
    "rawHtml",
    "fullUrl",
    "rawUrls",
    "queryParams",
    "urlFragment",
    "formContents",
    "pageContent",
    "privateBrowsing",
];

fn has_forbidden_keys(val: &serde_json::Value, depth: usize) -> bool {
    if depth > 6 {
        return false;
    }
    match val {
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                if FORBIDDEN_KEYS.contains(&k.as_str()) || has_forbidden_keys(v, depth + 1) {
                    return true;
                }
            }
            false
        }
        serde_json::Value::Array(arr) => arr.iter().any(|v| has_forbidden_keys(v, depth + 1)),
        _ => false,
    }
}

pub fn extract_extension_id_from_origin(origin_arg: &str) -> Option<&str> {
    let rest = origin_arg.strip_prefix("chrome-extension://")?;
    let ext_id = rest.trim_end_matches('/');
    if ext_id.len() == 32 && ext_id.bytes().all(|b| (b'a'..=b'p').contains(&b)) {
        Some(ext_id)
    } else {
        None
    }
}

pub fn is_extension_id_allowed(ext_id: &str, allowed_ids: &[&str]) -> bool {
    if allowed_ids.is_empty() {
        return false;
    }
    allowed_ids.contains(&ext_id)
}

pub fn validate_native_envelope(raw: &[u8], allowed_profiles: &[&str]) -> Result<NativeBridgeEnvelope, String> {
    if raw.len() > MAX_NATIVE_MESSAGE_BYTES {
        return Err("PAYLOAD_TOO_LARGE".to_string());
    }
    let env: NativeBridgeEnvelope = serde_json::from_slice(raw).map_err(|_| "INVALID_JSON".to_string())?;
    if env.protocol != PROTOCOL_VERSION {
        return Err("UNSUPPORTED_PROTOCOL".to_string());
    }
    if !ALLOWED_MSG_TYPES.contains(&env.msg_type.as_str()) {
        return Err("UNKNOWN_MSG_TYPE".to_string());
    }
    if env.platform != "chrome" && env.platform != "edge" {
        return Err("UNAPPROVED_PLATFORM".to_string());
    }
    if !allowed_profiles.is_empty() && !allowed_profiles.contains(&env.browser_profile_id.as_str()) {
        return Err("UNTRUSTED_BROWSER_PROFILE".to_string());
    }
    if has_forbidden_keys(&env.payload, 0) {
        return Err("FORBIDDEN_PAYLOAD_FIELD".to_string());
    }
    Ok(env)
}

pub fn read_framed_message<R: Read>(reader: &mut R) -> io::Result<Option<Vec<u8>>> {
    let mut len_buf = [0u8; 4];
    match reader.read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let len = u32::from_le_bytes(len_buf) as usize;
    if len == 0 || len > MAX_NATIVE_MESSAGE_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "Invalid native message frame length"));
    }
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    Ok(Some(buf))
}

pub fn write_framed_message<W: Write>(writer: &mut W, payload: &[u8]) -> io::Result<()> {
    if payload.len() > MAX_NATIVE_MESSAGE_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Native response exceeds 64KB"));
    }
    let len = (payload.len() as u32).to_le_bytes();
    writer.write_all(&len)?;
    writer.write_all(payload)?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn round_trips_framed_messages_and_rejects_oversized_or_zero() {
        let mut buf = Vec::new();
        let payload = br#"{"protocol":"ff-wb-2.0","msg_type":"ping","message_id":"m1","browser_profile_id":"prof_1","platform":"chrome","payload":{}}"#;
        write_framed_message(&mut buf, payload).unwrap();

        let mut cursor = Cursor::new(buf);
        let decoded = read_framed_message(&mut cursor).unwrap().unwrap();
        assert_eq!(decoded, payload);
        assert!(read_framed_message(&mut cursor).unwrap().is_none());

        let mut zero_cursor = Cursor::new(0u32.to_le_bytes().to_vec());
        assert!(read_framed_message(&mut zero_cursor).is_err());

        let mut big_cursor = Cursor::new(((MAX_NATIVE_MESSAGE_BYTES + 1) as u32).to_le_bytes().to_vec());
        assert!(read_framed_message(&mut big_cursor).is_err());
    }

    #[test]
    fn validates_envelope_protocol_platform_and_profile() {
        let valid = br#"{"protocol":"ff-wb-2.0","msg_type":"ping","message_id":"m1","browser_profile_id":"prof_a","platform":"chrome","payload":{}}"#;
        assert!(validate_native_envelope(valid, &["prof_a"]).is_ok());
        assert_eq!(validate_native_envelope(valid, &["prof_b"]).unwrap_err(), "UNTRUSTED_BROWSER_PROFILE");

        let bad_proto = br#"{"protocol":"wrong","msg_type":"ping","message_id":"m1","browser_profile_id":"prof_a","platform":"chrome","payload":{}}"#;
        assert_eq!(validate_native_envelope(bad_proto, &[]).unwrap_err(), "UNSUPPORTED_PROTOCOL");

        let bad_plat = br#"{"protocol":"ff-wb-2.0","msg_type":"ping","message_id":"m1","browser_profile_id":"prof_a","platform":"firefox","payload":{}}"#;
        assert_eq!(validate_native_envelope(bad_plat, &[]).unwrap_err(), "UNAPPROVED_PLATFORM");

        let bad_type = br#"{"protocol":"ff-wb-2.0","msg_type":"delete_all","message_id":"m1","browser_profile_id":"prof_a","platform":"chrome","payload":{}}"#;
        assert_eq!(validate_native_envelope(bad_type, &[]).unwrap_err(), "UNKNOWN_MSG_TYPE");

        let bad_key = br#"{"protocol":"ff-wb-2.0","msg_type":"wellbeing_event","message_id":"m1","browser_profile_id":"prof_a","platform":"chrome","payload":{"fullUrl":"https://secret"}}"#;
        assert_eq!(validate_native_envelope(bad_key, &[]).unwrap_err(), "FORBIDDEN_PAYLOAD_FIELD");

        assert_eq!(
            extract_extension_id_from_origin("chrome-extension://abcdefghijklmnopabcdefghijklmnop/"),
            Some("abcdefghijklmnopabcdefghijklmnop")
        );
        assert_eq!(extract_extension_id_from_origin("chrome-extension://invalid_id/"), None);
        assert!(is_extension_id_allowed("abcdefghijklmnopabcdefghijklmnop", &["abcdefghijklmnopabcdefghijklmnop"]));
        assert!(!is_extension_id_allowed("abcdefghijklmnopabcdefghijklmnop", &[]));

        assert_eq!(validate_native_envelope(b"{not-json", &[]).unwrap_err(), "INVALID_JSON");
    }

    #[test]
    fn frames_non_ascii_utf8_and_edge_platform_accurately() {
        let payload = "{\"protocol\":\"ff-wb-2.0\",\"msg_type\":\"wellbeing_event\",\"message_id\":\"edge_utf8_1\",\"browser_profile_id\":\"edge_prof\",\"platform\":\"edge\",\"payload\":{\"label\":\"Study 日本語 🚀\",\"newline_safe\":\"a\\nb\\rc\"}}".as_bytes();
        let env = validate_native_envelope(payload, &["edge_prof"]).unwrap();
        assert_eq!(env.platform, "edge");

        let mut framed = Vec::new();
        write_framed_message(&mut framed, payload).unwrap();
        let expected_len = (payload.len() as u32).to_le_bytes();
        assert_eq!(&framed[..4], &expected_len);

        let mut cursor = Cursor::new(framed);
        let decoded = read_framed_message(&mut cursor).unwrap().unwrap();
        assert_eq!(decoded, payload);
    }
}

