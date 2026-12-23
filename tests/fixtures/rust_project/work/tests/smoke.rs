#[test]
fn config_default_has_zero_retries() {
    assert_eq!(demo_app::Config::default().retries, 0);
}
