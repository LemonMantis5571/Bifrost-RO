//! Browser bindings for the Ragnarok Online packet codecs.
//!
//! The wire format is not reimplemented here: every packet comes from Korangar's `ragnarok-packets`, so
//! this crate only adapts it to JavaScript (byte arrays in, plain objects out).
//!
//! Milestone 1 covers the first leg of a session: the login server.

use ragnarok_bytes::encoding::UTF_8;
use ragnarok_bytes::{ByteReader, ByteWriter};
use ragnarok_packets::{
    AccountId, AuthToken, CharacterServerInformation, LoginFailedPacket, LoginFailedPacket2, LoginServerLoginPacket,
    LoginServerLoginSuccessPacket, PacketExt, ServerAddress, Sex,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

const HEADER_LOGIN: u16 = 0x0064;
const HEADER_LOGIN_SUCCESS: u16 = 0x0AC4;
const HEADER_LOGIN_FAILED: u16 = 0x0081;
const HEADER_LOGIN_FAILED_BANNED: u16 = 0x083E;

fn js_error(error: impl std::fmt::Debug) -> JsError {
    JsError::new(&format!("{error:?}"))
}

fn header_of(bytes: &[u8]) -> Result<u16, JsError> {
    match bytes {
        [low, high, ..] => Ok(u16::from_le_bytes([*low, *high])),
        _ => Err(JsError::new("packet is shorter than its 2 byte header")),
    }
}

fn to_js(value: &impl Serialize) -> Result<JsValue, JsError> {
    serde_wasm_bindgen::to_value(value).map_err(js_error)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A character server advertised by the login server.
#[derive(Serialize)]
struct CharServer {
    ip: String,
    port: u16,
    name: String,
    users: u16,
    kind: u16,
}

impl From<&CharacterServerInformation> for CharServer {
    fn from(info: &CharacterServerInformation) -> Self {
        let [a, b, c, d] = info.server_ip.0;
        Self {
            ip: format!("{a}.{b}.{c}.{d}"),
            port: info.server_port,
            name: info.server_name.clone(),
            users: info.user_count,
            kind: info.server_type,
        }
    }
}

/// What the login server answered, as a plain object with a `kind` discriminator.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum LoginReply {
    Success {
        account_id: u32,
        login_id1: u32,
        login_id2: u32,
        sex: String,
        auth_token: String,
        servers: Vec<CharServer>,
    },
    Failed {
        reason: String,
    },
    Unknown {
        header: u16,
    },
}

#[derive(Serialize)]
struct LoginRequest {
    name: String,
    password: String,
}

/// The very first packet of a session: log into the login server.
#[wasm_bindgen(js_name = encodeLogin)]
pub fn encode_login(name: &str, password: &str) -> Result<Vec<u8>, JsError> {
    let packet = LoginServerLoginPacket::new(name.to_owned(), password.to_owned());
    let mut writer = ByteWriter::with_encoding(UTF_8);
    packet.packet_to_bytes(&mut writer).map_err(js_error)?;
    Ok(writer.into_inner())
}

/// Decode a login request (`{ name, password }`). Used by test doubles and the packet inspector.
#[wasm_bindgen(js_name = decodeLoginRequest)]
pub fn decode_login_request(bytes: &[u8]) -> Result<JsValue, JsError> {
    let mut reader = ByteReader::without_metadata(bytes);
    let packet = LoginServerLoginPacket::packet_from_bytes(&mut reader).map_err(js_error)?;
    to_js(&LoginRequest {
        name: packet.name,
        password: packet.password,
    })
}

/// Decode the login server's answer: success (with the character servers), a failure, or an unknown packet.
#[wasm_bindgen(js_name = decodeLoginReply)]
pub fn decode_login_reply(bytes: &[u8]) -> Result<JsValue, JsError> {
    let header = header_of(bytes)?;
    let mut reader = ByteReader::without_metadata(bytes);

    let reply = match header {
        HEADER_LOGIN_SUCCESS => {
            let packet = LoginServerLoginSuccessPacket::packet_from_bytes(&mut reader).map_err(js_error)?;
            LoginReply::Success {
                account_id: packet.account_id.0,
                login_id1: packet.login_id1,
                login_id2: packet.login_id2,
                sex: format!("{:?}", packet.sex),
                auth_token: hex(&packet.auth_token.0),
                servers: packet.character_server_information.iter().map(CharServer::from).collect(),
            }
        }
        HEADER_LOGIN_FAILED => {
            let packet = LoginFailedPacket::packet_from_bytes(&mut reader).map_err(js_error)?;
            LoginReply::Failed {
                reason: format!("{:?}", packet.reason),
            }
        }
        HEADER_LOGIN_FAILED_BANNED => {
            let packet = LoginFailedPacket2::packet_from_bytes(&mut reader).map_err(js_error)?;
            LoginReply::Failed {
                reason: format!("{:?} (until {})", packet.reason, packet.date),
            }
        }
        header => LoginReply::Unknown { header },
    };

    to_js(&reply)
}

/// The packet header (the first two bytes, little endian) of a captured packet.
#[wasm_bindgen(js_name = packetHeader)]
pub fn packet_header(bytes: &[u8]) -> Result<u16, JsError> {
    header_of(bytes)
}

/// Pretty-print any packet this crate knows, for debugging and the packet log.
#[wasm_bindgen(js_name = inspectPacket)]
pub fn inspect_packet(bytes: &[u8]) -> Result<String, JsError> {
    let header = header_of(bytes)?;
    let mut reader = ByteReader::without_metadata(bytes);

    Ok(match header {
        HEADER_LOGIN => format!("{:#?}", LoginServerLoginPacket::packet_from_bytes(&mut reader).map_err(js_error)?),
        HEADER_LOGIN_SUCCESS => format!("{:#?}", LoginServerLoginSuccessPacket::packet_from_bytes(&mut reader).map_err(js_error)?),
        HEADER_LOGIN_FAILED => format!("{:#?}", LoginFailedPacket::packet_from_bytes(&mut reader).map_err(js_error)?),
        HEADER_LOGIN_FAILED_BANNED => format!("{:#?}", LoginFailedPacket2::packet_from_bytes(&mut reader).map_err(js_error)?),
        header => format!("unknown packet 0x{header:04X} ({} bytes)", bytes.len()),
    })
}

/// Build a login success reply. Only meant for test doubles that stand in for a real login server.
#[wasm_bindgen(js_name = encodeLoginSuccessForTests)]
pub fn encode_login_success_for_tests(account_id: u32, server_ip: &[u8], server_port: u16, server_name: &str) -> Result<Vec<u8>, JsError> {
    let ip: [u8; 4] = server_ip.try_into().map_err(|_| JsError::new("server_ip must be 4 bytes"))?;
    let packet = LoginServerLoginSuccessPacket {
        login_id1: 0x1111_1111,
        account_id: AccountId(account_id),
        login_id2: 0x2222_2222,
        ip_address: 0,
        name: [0; 24],
        unknown: 0,
        sex: Sex::Male,
        auth_token: AuthToken([7; 17]),
        character_server_information: vec![CharacterServerInformation {
            server_ip: ServerAddress(ip),
            server_port,
            server_name: server_name.to_owned(),
            user_count: 0,
            server_type: 0,
            display_new: 0,
            unknown: [0; 128],
        }],
    };
    let mut writer = ByteWriter::with_encoding(UTF_8);
    packet.packet_to_bytes(&mut writer).map_err(js_error)?;
    Ok(writer.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_request_is_a_55_byte_fixed_size_packet() {
        // header (2) + version (4) + name (24) + password (24) + client type (1)
        let bytes = encode_login("test_m", "secret").unwrap();
        assert_eq!(bytes.len(), 55);
        assert_eq!(header_of(&bytes).unwrap(), HEADER_LOGIN);
    }

    #[test]
    fn login_success_round_trips_through_the_codec() {
        let bytes = encode_login_success_for_tests(2000001, &[127, 0, 0, 1], 6121, "Bifrost").unwrap();
        assert_eq!(header_of(&bytes).unwrap(), HEADER_LOGIN_SUCCESS);

        let mut reader = ByteReader::without_metadata(&bytes);
        let packet = LoginServerLoginSuccessPacket::packet_from_bytes(&mut reader).unwrap();
        assert_eq!(packet.account_id.0, 2000001);
        assert_eq!(packet.character_server_information.len(), 1);
        assert_eq!(packet.character_server_information[0].server_port, 6121);
        assert_eq!(packet.character_server_information[0].server_name, "Bifrost");
    }
}
