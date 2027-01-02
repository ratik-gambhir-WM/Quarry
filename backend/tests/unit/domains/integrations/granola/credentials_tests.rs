use super::*;

#[test]
fn granola_credentials_authenticate_ciphertext_user_and_key() {
    let cipher = Credentials::new(&[7; 32]);
    let encrypted = cipher.encrypt(1, "synthetic-personal-key").unwrap();
    assert_eq!(
        cipher.decrypt(1, encrypted.clone()).unwrap().expose(),
        "synthetic-personal-key"
    );
    assert_ne!(
        encrypted,
        cipher.encrypt(1, "synthetic-personal-key").unwrap()
    );
    assert!(!encrypted
        .windows(b"synthetic-personal-key".len())
        .any(|w| w == b"synthetic-personal-key"));
    assert!(cipher.decrypt(2, encrypted.clone()).is_err());
    assert!(Credentials::new(&[8; 32])
        .decrypt(1, encrypted.clone())
        .is_err());
    let mut tampered = encrypted;
    *tampered.last_mut().unwrap() ^= 1;
    assert!(cipher.decrypt(1, tampered).is_err());
    for bytes in [vec![], vec![1; 29], vec![2; 40]] {
        assert!(cipher.decrypt(1, bytes).is_err());
    }
}
