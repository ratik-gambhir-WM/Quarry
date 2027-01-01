//! AES-GCM envelopes are scoped to a provider and Quarry user, with a fresh random nonce.
use crate::{
    app::config::SecretString,
    shared::error::{ServiceError, ServiceResult},
};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};

pub(crate) struct Credentials(LessSafeKey);

impl Credentials {
    pub fn new(key: &[u8; 32]) -> Self {
        Self(LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, key).expect("32-byte AES key"),
        ))
    }

    pub fn encrypt(&self, actor: i64, key: &str) -> ServiceResult<Vec<u8>> {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce)
            .map_err(|_| ServiceError::internal("credential randomness unavailable"))?;
        let mut encrypted = key.as_bytes().to_vec();
        self.0
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(scope(actor)),
                &mut encrypted,
            )
            .map_err(|_| ServiceError::internal("credential encryption failed"))?;
        let mut envelope = Vec::with_capacity(1 + nonce.len() + encrypted.len());
        envelope.push(1);
        envelope.extend_from_slice(&nonce);
        envelope.extend_from_slice(&encrypted);
        Ok(envelope)
    }

    pub fn decrypt(&self, actor: i64, mut envelope: Vec<u8>) -> ServiceResult<SecretString> {
        let failed = || {
            ServiceError::Conflict(
                "Granola credential cannot be decrypted; reconnect your account".into(),
            )
        };
        if envelope.len() < 30 || envelope[0] != 1 {
            return Err(failed());
        }
        let nonce: [u8; 12] = envelope[1..13].try_into().map_err(|_| failed())?;
        let plaintext = self
            .0
            .open_in_place(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(scope(actor)),
                &mut envelope[13..],
            )
            .map_err(|_| failed())?;
        let key = std::str::from_utf8(plaintext).map_err(|_| failed())?;
        Ok(SecretString::new(key))
    }
}

fn scope(actor: i64) -> String {
    format!("quarry:granola:v1:{actor}")
}

#[cfg(test)]
#[path = "../../../../tests/unit/domains/integrations/granola/credentials_tests.rs"]
mod tests;
