pub fn parse(s: &str) -> Option<i64> {
    let (a, b) = s.split_once('+')?;
    Some(a.trim().parse::<i64>().ok()? + b.trim().parse::<i64>().ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds() {
        assert_eq!(parse("1+2"), Some(3));
    }
}
