use super::*;

fn key(n: usize) -> Key {
    digest(&json!(n))
}

/// The memory stays bounded, and forgets the oldest query first.
#[test]
fn fields_are_remembered_for_so_many_queries() {
    let memory = Memory::default();
    for n in 0..=MAX_REMEMBERED {
        memory.remember(key(n), Fields::default(), false);
    }
    assert!(memory.fields(&key(0)).is_none());
    assert!(memory.fields(&key(1)).is_some() && memory.fields(&key(MAX_REMEMBERED)).is_some());
    memory.remember(key(1), Fields { names: ["a".to_string()].into(), labels: BTreeSet::new() }, false);
    assert!(memory.fields(&key(1)).unwrap().names.contains("a"), "a newer result replaces the older one");
    assert!(memory.fields(&key(2)).is_some());
}

/// A result without rows teaches only what is not known better.
#[test]
fn an_empty_result_replaces_no_known_fields() {
    let memory = Memory::default();
    let named = |name: &str| Fields { names: [name.to_string()].into(), labels: BTreeSet::new() };
    memory.remember(key(1), Fields::default(), true);
    assert!(memory.fields(&key(1)).is_none(), "nothing is known, not that there is no field");
    memory.remember(key(1), named("a"), true);
    assert_eq!(*memory.fields(&key(1)).unwrap(), named("a"), "a table names its columns without rows");
    memory.remember(key(1), named("b"), true);
    assert_eq!(*memory.fields(&key(1)).unwrap(), named("a"));
    memory.remember(key(1), named("b"), false);
    assert_eq!(*memory.fields(&key(1)).unwrap(), named("b"));
}

/// Another source, query, variable or a source saved again is another entry.
#[test]
fn fields_belong_to_one_query_with_its_values() {
    let item = |sql: &str| QueryItem {
        ref_id: "A".into(),
        datasource_id: "d".into(),
        query: json!({ "sql": sql }),
        cursor: None,
        limit: None,
        steps: Vec::new(),
        filters: Vec::new(),
    };
    let values = |v: &str| BTreeMap::from([("spalte".to_string(), json!(v))]);
    let base = memory_key("o", 1, &item("a"), &values("x"));
    assert_eq!(base, memory_key("o", 1, &item("a"), &values("x")));
    for other in [
        memory_key("p", 1, &item("a"), &values("x")),
        memory_key("o", 2, &item("a"), &values("x")),
        memory_key("o", 1, &item("b"), &values("x")),
        memory_key("o", 1, &item("a"), &values("y")),
    ] {
        assert_ne!(base, other);
    }
}

#[test]
fn a_label_is_no_field_of_its_own() {
    let field = |name: &str, labels: &[&str]| crate::shapes::Field {
        name: name.into(),
        field_type: crate::shapes::FieldType::Number,
        unit: None,
        values: vec![json!(1)],
        labels: Some(labels.iter().map(|l| (l.to_string(), "x".to_string())).collect()),
    };
    let frame = crate::shapes::Frame::new(vec![field("up", &["job", "up"])]).unwrap();
    let fields = Fields::of(&QueryResult::Frame { frame });
    assert_eq!(fields.names, ["up".to_string()].into());
    assert_eq!(fields.labels, ["job".to_string()].into(), "a name that is both is a field");
}

#[test]
fn only_reasons_about_the_filter_are_passed_on() {
    for own in ["sql.filter_key", "query.filter_operator", "loki.filter_no_stream_label", "promql.backtick"] {
        assert!(about_the_filter(own), "{own}");
    }
    for other in ["sql.identifier_characters", "source.auth_failed", "sql.parse_error", "prometheus.error"] {
        assert!(!about_the_filter(other), "{other}");
    }
}
