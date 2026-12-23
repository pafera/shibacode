mod parser;

fn main() {
    let cfg = demo_app::Config::default();
    println!("{}", parser::parse("1+2").unwrap_or(0) + cfg.retries as i64);
}
