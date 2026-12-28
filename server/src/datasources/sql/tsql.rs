//! What SQL Server takes in one `SELECT`. The parser reads the SQL of many servers; this check
//! names the parts Transact-SQL has and refuses the rest. The parts are listed one by one, so a
//! new one of the parser is refused until it is added here.

use std::fmt::Display;
use std::ops::ControlFlow;

use sqlparser::ast::{
    AccessExpr, BinaryOperator, CastKind, Distinct, Expr, FunctionArg, FunctionArgExpr, GroupByExpr,
    GroupByWithModifier, Ident, InTarget, Join, JoinConstraint, JoinOperator, LimitClause, NamedWindowDefinition,
    NamedWindowExpr, ObjectName, ObjectNamePart, OffsetRows, OrderByKind, OrderBySort, Query, Select, SelectFlavor,
    SelectItem, SelectItemQualifiedWildcardKind, SetExpr, SetOperator, SetQuantifier, TableAlias, TableFactor,
    TableFunctionArgs, TableSampleKind, TableSampleMethod, TableSampleModifier, TableSampleSeedModifier, TableVersion,
    UnaryOperator, Value,
};
use sqlparser::tokenizer::{Token, Word};

use super::{MSSQL_RESERVED, Rejected, factor_alias, reserved};

type Check = ControlFlow<Rejected>;
const FINE: Check = ControlFlow::Continue(());

/// The reserved words a `SELECT` is written with; all other reserved words need brackets.
const SELECT_WORDS: &[&str] = &[
    "all",
    "and",
    "any",
    "as",
    "asc",
    "between",
    "browse",
    "by",
    "case",
    "coalesce",
    "collate",
    "contains",
    "containstable",
    "convert",
    "cross",
    "current",
    "current_date",
    "current_time",
    "current_timestamp",
    "current_user",
    "default",
    "desc",
    "distinct",
    "double",
    "else",
    "end",
    "escape",
    "except",
    "exists",
    "fetch",
    "for",
    "freetext",
    "freetexttable",
    "from",
    "full",
    "group",
    "having",
    "identitycol",
    "in",
    "index",
    "inner",
    "intersect",
    "is",
    "join",
    "left",
    "like",
    "national",
    "not",
    "null",
    "nullif",
    "of",
    "on",
    "or",
    "order",
    "outer",
    "over",
    "percent",
    "pivot",
    "right",
    "rowguidcol",
    "select",
    "semantickeyphrasetable",
    "semanticsimilaritydetailstable",
    "semanticsimilaritytable",
    "session_user",
    "some",
    "system_user",
    "tablesample",
    "then",
    "to",
    "top",
    "try_convert",
    "union",
    "unpivot",
    "user",
    "values",
    "varying",
    "when",
    "where",
    "with",
];

/// Reserved words that stand for a value (`INDEX` for the table hint `WITH (INDEX = ix)`).
const VALUE_WORDS: &[&str] = &[
    "current_date",
    "current_time",
    "current_timestamp",
    "current_user",
    "default",
    "identitycol",
    "index",
    "null",
    "rowguidcol",
    "session_user",
    "system_user",
    "user",
];

/// Reserved words that name a function. Those that reach other servers are refused by name.
const FUNCTION_WORDS: &[&str] = &[
    "coalesce",
    "contains",
    "containstable",
    "convert",
    "current_date",
    "current_time",
    "current_timestamp",
    "current_user",
    "freetext",
    "freetexttable",
    "index",
    "left",
    "nullif",
    "opendatasource",
    "openquery",
    "openrowset",
    "openxml",
    "right",
    "semantickeyphrasetable",
    "semanticsimilaritydetailstable",
    "semanticsimilaritytable",
    "session_user",
    "system_user",
    "try_convert",
    "user",
];

/// Words that are no part of a `SELECT` side by side, though each may be a name.
const OTHER_PHRASES: &[&str] = &["limit all", "move conversation", "get conversation", "send on conversation"];

/// The options of `FOR XML` and `FOR JSON`.
const FOR_OPTIONS: &[&str] = &["elements", "binary", "root", "type", "include_null_values", "without_array_wrapper"];

fn unknown(part: impl Display) -> Check {
    let part = part.to_string();
    let short: String = part.chars().take(60).collect();
    let name = if short.len() < part.len() { format!("{short}…") } else { short };
    let message = format!("{name} is not part of a SELECT in SQL Server");
    ControlFlow::Break(Rejected::new("sql.not_tsql", message).with("name", name))
}

fn only(allowed: bool, part: impl Display) -> Check {
    if allowed { FINE } else { unknown(part) }
}

/// The words, numbers and signs of the whole text.
pub(super) fn tokens(tokens: &[Token]) -> Check {
    for (i, token) in tokens.iter().enumerate() {
        match token {
            Token::Word(word) => plain_word(word)?,
            Token::Number(_, false) | Token::HexStringLiteral(_) | Token::Placeholder(_) => {
                if let Token::Placeholder(money) = token {
                    let digits = money.trim_start_matches('$');
                    let plain = digits.bytes().all(|b| b.is_ascii_digit() || b == b'.');
                    only(plain && digits.matches('.').count() <= 1, money)?;
                }
                if let Token::HexStringLiteral(digits) = token {
                    only(digits.bytes().all(|b| b.is_ascii_hexdigit()), format!("X'{digits}'"))?;
                }
                // A space keeps a number and a name apart.
                if let Some(Token::Word(word)) = tokens.get(i + 1) {
                    return unknown(format!("{token}{word}"));
                }
            }
            Token::SingleQuotedString(_)
            | Token::NationalStringLiteral(_)
            | Token::Whitespace(_)
            | Token::Comma
            | Token::Period
            | Token::Colon
            | Token::DoubleColon
            | Token::SemiColon
            | Token::LParen
            | Token::RParen
            | Token::LBrace
            | Token::RBrace
            | Token::Eq
            | Token::Neq
            | Token::Lt
            | Token::Gt
            | Token::LtEq
            | Token::GtEq
            | Token::Plus
            | Token::Minus
            | Token::Mul
            | Token::Div
            | Token::Mod
            | Token::StringConcat
            | Token::Ampersand
            | Token::Pipe
            | Token::Caret
            | Token::Tilde
            | Token::EOF => {}
            other => return unknown(other),
        }
    }
    phrases(tokens)
}

/// What the parser takes but does not keep, and so shows only in the words: `LIMIT ALL`, a comma
/// without an option behind it in `FOR XML` and `FOR JSON`, and `OTHER_PHRASES`.
fn phrases(tokens: &[Token]) -> Check {
    let words = plain_words(tokens);
    let tokens: Vec<&Token> = tokens.iter().filter(|t| !matches!(t, Token::Whitespace(_))).collect();
    let word = |i: usize| words.get(i).map_or("", String::as_str);
    let is = |i: usize, sign: &Token| tokens.get(i).is_some_and(|t| *t == sign);
    for i in 0..words.len() {
        let other = OTHER_PHRASES.iter().find(|p| p.split(' ').enumerate().all(|(at, w)| word(i + at) == w));
        if let Some(phrase) = other {
            return unknown(phrase.to_uppercase());
        }
        let clause = word(i + 1);
        if word(i) != "for" || !["xml", "json"].contains(&clause) {
            continue;
        }
        // The mode and each option may have a name in parentheses: `PATH('row')`, `ROOT('rows')`.
        let behind = |at: usize| if is(at, &Token::LParen) { at + 3 } else { at };
        let mut at = behind(i + 3);
        while is(at, &Token::Comma) {
            let option = word(at + 1);
            if !FOR_OPTIONS.contains(&option) {
                return unknown(format!("FOR {}, {option}", clause.to_uppercase()).trim_end());
            }
            at = behind(if option == "binary" { at + 3 } else { at + 2 });
        }
    }
    FINE
}

fn plain_word(word: &Word) -> Check {
    let lower = word.value.to_lowercase();
    if word.quote_style.is_some() || SELECT_WORDS.contains(&lower.as_str()) || !MSSQL_RESERVED.contains(&lower.as_str())
    {
        return FINE;
    }
    ControlFlow::Break(reserved(&word.value))
}

/// `NEXT VALUE FOR`, whatever stands between the words.
pub(super) fn reads_a_sequence(tokens: &[Token]) -> bool {
    plain_words(tokens).windows(3).any(|w| *w == ["next", "value", "for"])
}

/// The words without quotes in lower case, with nothing in the place of every other token.
/// Whitespace is left out.
fn plain_words(tokens: &[Token]) -> Vec<String> {
    let tokens = tokens.iter().filter(|t| !matches!(t, Token::Whitespace(_)));
    let word = |t: &Token| match t {
        Token::Word(w) if w.quote_style.is_none() => w.value.to_lowercase(),
        _ => String::new(),
    };
    tokens.map(word).collect()
}

/// A name: a reserved word without quotes is one only where `allowed` has it.
fn name(ident: &Ident, allowed: &[&str]) -> Check {
    let lower = ident.value.to_lowercase();
    if ident.quote_style.is_some() || allowed.contains(&lower.as_str()) || !MSSQL_RESERVED.contains(&lower.as_str()) {
        return FINE;
    }
    ControlFlow::Break(reserved(&ident.value))
}

fn object_name(object: &ObjectName, allowed: &[&str]) -> Check {
    object.0.iter().try_for_each(|part| match part {
        ObjectNamePart::Identifier(ident) => name(ident, allowed),
        ObjectNamePart::Function(_) => unknown(object),
    })
}

/// A table is named by up to three parts: `database.schema.table`. The message shows the first 100
/// characters of a longer name.
fn too_many_parts(table: impl Display) -> Rejected {
    let mut table = table.to_string();
    if let Some((end, _)) = table.char_indices().nth(100) {
        table.truncate(end);
        table.push('…');
    }
    let message = format!(
        "{table} has more than three parts; write database.schema.table, and add another server as a data source of its own"
    );
    Rejected::new("sql.table_name_parts", message).with("name", table)
}

/// A name with too many parts and the schema left out (`a.b..c`), which the parser does not read.
/// Two names and two periods in a row, or three periods, begin nothing else in Transact-SQL.
pub(super) fn names_without_schema(tokens: &[Token]) -> Check {
    let tokens: Vec<&Token> = tokens.iter().filter(|t| !matches!(t, Token::Whitespace(_))).collect();
    let found = tokens.windows(5).find(|w| {
        matches!(w, [Token::Word(_), Token::Period, Token::Word(_), Token::Period, Token::Period])
            || matches!(w, [Token::Word(_), Token::Period, Token::Period, Token::Period, _])
    });
    match found {
        Some(start) => {
            let start: String = start.iter().map(|t| t.to_string()).collect();
            ControlFlow::Break(too_many_parts(start))
        }
        None => FINE,
    }
}

/// `column.nodes('/path')` reads the rows of an XML column; its name may have all the parts of a
/// column. The argument is a string, so a table hint in parentheses is something else.
fn is_xml_nodes(name: &ObjectName, args: Option<&TableFunctionArgs>) -> bool {
    let nodes = name.0.last().and_then(ObjectNamePart::as_ident).is_some_and(|i| i.value.eq_ignore_ascii_case("nodes"));
    nodes
        && args.is_some_and(|args| {
            matches!(
                args.args.as_slice(),
                [FunctionArg::Unnamed(FunctionArgExpr::Expr(Expr::Value(v)))]
                    if matches!(v.value, Value::SingleQuotedString(_) | Value::NationalStringLiteral(_))
            )
        })
}

fn alias(alias: &TableAlias) -> Check {
    name(&alias.name, &[])?;
    only(alias.at.is_none() && alias.columns.iter().all(|c| c.data_type.is_none()), alias)
}

pub(super) fn query(query: &Query) -> Check {
    // `locks`, `settings` and `format_clause` are refused for every engine.
    let Query {
        with,
        body,
        order_by,
        limit_clause,
        fetch,
        locks: _,
        for_clause: _,
        settings: _,
        format_clause: _,
        pipe_operators,
    } = query;
    if let Some(with) = with {
        only(!with.recursive, "RECURSIVE")?;
        for cte in &with.cte_tables {
            only(cte.from.is_none() && cte.materialized.is_none(), &cte.alias)?;
            alias(&cte.alias)?;
        }
    }
    set(body)?;
    if let Some(order_by) = order_by {
        let OrderByKind::Expressions(items) = &order_by.kind else { return unknown(order_by) };
        only(order_by.interpolate.is_none(), "INTERPOLATE")?;
        for item in items {
            let sorts = !matches!(item.options.sort, Some(OrderBySort::Using(_)));
            only(sorts && item.options.nulls_first.is_none() && item.with_fill.is_none(), item)?;
        }
    }
    match limit_clause {
        None => {}
        Some(LimitClause::LimitOffset { limit: None, offset: Some(offset), limit_by }) if limit_by.is_empty() => {
            only(order_by.is_some() && !matches!(offset.rows, OffsetRows::None), "OFFSET")?;
        }
        Some(_) => return unknown("LIMIT"),
    }
    if let Some(fetch) = fetch {
        only(limit_clause.is_some() && fetch.quantity.is_some() && !fetch.percent && !fetch.with_ties, "FETCH")?;
    }
    only(pipe_operators.is_empty(), "|>")
}

fn set(expr: &SetExpr) -> Check {
    match expr {
        SetExpr::Select(_) | SetExpr::Query(_) => FINE,
        SetExpr::SetOperation { left, op, set_quantifier, right } => {
            let known = matches!(
                (op, set_quantifier),
                (SetOperator::Union, SetQuantifier::None | SetQuantifier::All)
                    | (SetOperator::Except | SetOperator::Intersect, SetQuantifier::None)
            );
            only(known, format!("{op} {set_quantifier}").trim())?;
            set(left)?;
            set(right)
        }
        SetExpr::Values(values) => only(!values.explicit_row && !values.value_keyword, values),
        other => unknown(other),
    }
}

pub(super) fn select(select: &Select) -> Check {
    // `into` is refused for every engine.
    let Select {
        select_token: _,
        optimizer_hints,
        distinct,
        select_modifiers,
        top,
        top_before_distinct,
        projection,
        exclude,
        into: _,
        from,
        lateral_views,
        prewhere,
        selection: _,
        group_by,
        cluster_by,
        distribute_by,
        sort_by,
        having: _,
        named_window,
        window_before_qualify: _,
        qualify,
        value_table_mode,
        connect_by,
        flavor,
    } = select;
    only(optimizer_hints.is_empty() && select_modifiers.is_none() && value_table_mode.is_none(), "SELECT AS")?;
    only(!matches!(distinct, Some(Distinct::On(_))), "DISTINCT ON")?;
    only(!top_before_distinct && top.as_ref().is_none_or(|top| top.quantity.is_some()), "TOP")?;
    for item in projection {
        match item {
            SelectItem::UnnamedExpr(_) => {}
            SelectItem::ExprWithAlias { alias, .. } => name(alias, &[])?,
            SelectItem::ExprWithAliases { .. } => return unknown(item),
            SelectItem::QualifiedWildcard(kind, options) => {
                let SelectItemQualifiedWildcardKind::ObjectName(object) = kind else { return unknown(item) };
                object_name(object, &[])?;
                only(plain_wildcard(options), item)?;
            }
            SelectItem::Wildcard(options) => only(plain_wildcard(options), item)?,
        }
    }
    only(exclude.is_none(), "EXCLUDE")?;
    from.iter().try_for_each(|table| joins(&table.joins))?;
    only(lateral_views.is_empty(), "LATERAL VIEW")?;
    only(prewhere.is_none(), "PREWHERE")?;
    match group_by {
        GroupByExpr::Expressions(_, modifiers) => {
            let known = |m: &GroupByWithModifier| matches!(m, GroupByWithModifier::Rollup | GroupByWithModifier::Cube);
            only(modifiers.iter().all(known), group_by)?;
        }
        GroupByExpr::All(_) => return unknown("GROUP BY ALL"),
    }
    only(cluster_by.is_empty(), "CLUSTER BY")?;
    only(distribute_by.is_empty(), "DISTRIBUTE BY")?;
    only(sort_by.is_empty(), "SORT BY")?;
    for window in named_window {
        let NamedWindowDefinition(window_name, NamedWindowExpr::WindowSpec(_)) = window else {
            return unknown(window);
        };
        name(window_name, &[])?;
    }
    only(qualify.is_none(), "QUALIFY")?;
    only(connect_by.is_empty(), "CONNECT BY")?;
    only(matches!(flavor, SelectFlavor::Standard), "FROM")
}

fn plain_wildcard(options: &sqlparser::ast::WildcardAdditionalOptions) -> bool {
    let sqlparser::ast::WildcardAdditionalOptions {
        wildcard_token: _,
        opt_ilike,
        opt_exclude,
        opt_except,
        opt_replace,
        opt_rename,
        opt_alias,
    } = options;
    opt_ilike.is_none()
        && opt_exclude.is_none()
        && opt_except.is_none()
        && opt_replace.is_none()
        && opt_rename.is_none()
        && opt_alias.is_none()
}

fn joins(joins: &[Join]) -> Check {
    joins.iter().try_for_each(|join| {
        let known = match &join.join_operator {
            JoinOperator::Join(on)
            | JoinOperator::Inner(on)
            | JoinOperator::Left(on)
            | JoinOperator::LeftOuter(on)
            | JoinOperator::Right(on)
            | JoinOperator::RightOuter(on)
            | JoinOperator::FullOuter(on) => matches!(on, JoinConstraint::On(_) | JoinConstraint::None),
            JoinOperator::CrossJoin(on) => matches!(on, JoinConstraint::None),
            JoinOperator::CrossApply | JoinOperator::OuterApply => true,
            _ => false,
        };
        only(known && !join.global, join.to_string().trim())
    })
}

pub(super) fn table_factor(factor: &TableFactor) -> Check {
    if let Some(table_alias) = factor_alias(factor) {
        alias(table_alias)?;
    }
    match factor {
        TableFactor::Table {
            name,
            alias: _,
            args,
            with_hints: _,
            version,
            with_ordinality,
            partitions,
            json_path,
            sample,
            index_directives,
            inheritance,
        } => {
            if name.0.len() > 3 && !is_xml_nodes(name, args.as_ref()) {
                return ControlFlow::Break(too_many_parts(name));
            }
            object_name(name, if args.is_some() { FUNCTION_WORDS } else { &[] })?;
            let known = args.as_ref().is_none_or(|args| args.settings.is_none())
                && matches!(version, None | Some(TableVersion::ForSystemTimeAsOf(_)))
                && !with_ordinality
                && partitions.is_empty()
                && json_path.is_none()
                && index_directives.is_empty()
                && inheritance.is_none();
            only(known && known_sample(sample.as_ref()), factor)
        }
        TableFactor::Derived { lateral, subquery: _, alias: _, sample } => {
            only(!lateral && known_sample(sample.as_ref()), factor)
        }
        TableFactor::NestedJoin { table_with_joins, alias: _ } => joins(&table_with_joins.joins),
        TableFactor::Pivot { default_on_null, .. } => only(default_on_null.is_none(), factor),
        TableFactor::Unpivot { null_inclusion, .. } => only(null_inclusion.is_none(), factor),
        TableFactor::OpenJsonTable { .. } => FINE,
        _ => unknown(factor),
    }
}

/// `TABLESAMPLE [SYSTEM] (10 PERCENT) [REPEATABLE (1)]`.
fn known_sample(sample: Option<&TableSampleKind>) -> bool {
    let Some(TableSampleKind::BeforeTableAlias(sample) | TableSampleKind::AfterTableAlias(sample)) = sample else {
        return true;
    };
    matches!(sample.modifier, TableSampleModifier::TableSample)
        && matches!(sample.name, None | Some(TableSampleMethod::System))
        && sample.quantity.as_ref().is_some_and(|q| q.parenthesized)
        && sample.seed.as_ref().is_none_or(|s| matches!(s.modifier, TableSampleSeedModifier::Repeatable))
        && sample.bucket.is_none()
        && sample.offset.is_none()
}

pub(super) fn expr(expr: &Expr) -> Check {
    match expr {
        Expr::Identifier(ident) => name(ident, VALUE_WORDS),
        Expr::CompoundIdentifier(parts) => parts.iter().try_for_each(|p| name(p, &["identitycol", "rowguidcol"])),
        Expr::QualifiedWildcard(object, _) => object_name(object, &[]),
        Expr::Function(f) => {
            object_name(&f.name, FUNCTION_WORDS)?;
            only(f.filter.is_none() && (f.null_treatment.is_none() || f.over.is_some()), expr)
        }
        Expr::CompoundFieldAccess { access_chain, .. } => {
            only(access_chain.iter().all(|a| matches!(a, AccessExpr::Dot(_))), expr)
        }
        Expr::In { target, global, .. } => {
            only(!global && matches!(target, InTarget::List(_) | InTarget::Subquery(_)), expr)
        }
        Expr::BinaryOp { op, .. } => only(known_operator(op), expr),
        Expr::AnyOp { compare_op, .. } | Expr::AllOp { compare_op, .. } => only(known_operator(compare_op), expr),
        Expr::UnaryOp { op, .. } => {
            let known = matches!(
                op,
                UnaryOperator::Plus | UnaryOperator::Minus | UnaryOperator::Not | UnaryOperator::BitwiseNot
            );
            only(known, expr)
        }
        Expr::Like { any, .. } => only(!any, expr),
        // `type::method(...)` is the only use of `::`.
        Expr::Cast { kind, expr: of, .. } => {
            let known = match kind {
                CastKind::Cast | CastKind::TryCast => true,
                CastKind::DoubleColon => matches!(**of, Expr::Identifier(_) | Expr::CompoundIdentifier(_)),
                CastKind::SafeCast => false,
            };
            only(known, expr)
        }
        Expr::Collate { collation, .. } => object_name(collation, &[]),
        // `{d '2026-01-31'}`; a type right before a value is no cast in SQL Server.
        Expr::TypedString(typed) => only(typed.uses_odbc_syntax, expr),
        Expr::Value(value) => {
            let known = matches!(
                value.value,
                Value::Number(_, false)
                    | Value::SingleQuotedString(_)
                    | Value::NationalStringLiteral(_)
                    | Value::HexStringLiteral(_)
                    | Value::Placeholder(_)
                    | Value::Null
            );
            only(known, expr)
        }
        Expr::IsNull(_)
        | Expr::IsNotNull(_)
        | Expr::IsDistinctFrom(..)
        | Expr::IsNotDistinctFrom(..)
        | Expr::Between { .. }
        | Expr::Convert { .. }
        | Expr::AtTimeZone { .. }
        | Expr::Ceil { .. }
        | Expr::Floor { .. }
        | Expr::Substring { .. }
        | Expr::Trim { .. }
        | Expr::Nested(_)
        | Expr::Case { .. }
        | Expr::Exists { .. }
        | Expr::Subquery(_)
        | Expr::GroupingSets(_)
        | Expr::Cube(_)
        | Expr::Rollup(_)
        | Expr::Tuple(_)
        | Expr::Wildcard(_) => FINE,
        _ => unknown(expr),
    }
}

fn known_operator(op: &BinaryOperator) -> bool {
    matches!(
        op,
        BinaryOperator::Plus
            | BinaryOperator::Minus
            | BinaryOperator::Multiply
            | BinaryOperator::Divide
            | BinaryOperator::Modulo
            | BinaryOperator::StringConcat
            | BinaryOperator::Eq
            | BinaryOperator::NotEq
            | BinaryOperator::Lt
            | BinaryOperator::LtEq
            | BinaryOperator::Gt
            | BinaryOperator::GtEq
            | BinaryOperator::And
            | BinaryOperator::Or
            | BinaryOperator::BitwiseAnd
            | BinaryOperator::BitwiseOr
            | BinaryOperator::BitwiseXor
    )
}

#[cfg(test)]
mod tests {
    use sqlparser::dialect::MsSqlDialect;
    use sqlparser::keywords::ALL_KEYWORDS;
    use sqlparser::tokenizer::Tokenizer;

    use super::super::{Engine, check_statement};
    use super::*;

    fn reason(sql: &str) -> Option<&'static str> {
        check_statement(sql, Engine::MsSql).err().map(|r| r.reason)
    }

    /// Reserved words with no place in a `SELECT`.
    const OTHER_WORDS: &str = "alter backup begin break bulk checkpoint close commit continue create dbcc \
        deallocate declare delete deny drop exec execute goto grant if insert kill merge open print raiserror \
        readtext reconfigure restore return revert revoke rollback save set setuser shutdown truncate \
        update updatetext use waitfor while writetext";

    /// A small reader of a `SELECT` in Transact-SQL that goes by the words alone, to compare with.
    fn is_select(sql: &str) -> bool {
        let mut tokens = Tokenizer::new(&MsSqlDialect {}, sql).tokenize().unwrap();
        tokens.retain(|t| !matches!(t, Token::Whitespace(_)));
        reads_as_select(&tokens)
    }

    fn reads_as_select(tokens: &[Token]) -> bool {
        let word = |i: usize| match tokens.get(i) {
            Some(Token::Word(w)) if w.quote_style.is_none() => w.value.to_lowercase(),
            _ => String::new(),
        };
        if (0..tokens.len()).any(|i| OTHER_WORDS.split(' ').any(|w| w == word(i))) {
            return false;
        }
        // Values in a row at this place: the second one is a name for the first.
        let mut values = 0;
        let mut ordered = false;
        let mut i = 0;
        while i < tokens.len() {
            let w = word(i);
            // Behind a finished `ORDER BY`, where OFFSET is the clause and not a name.
            let sorted = ordered && (values > 0 || ["asc", "desc"].contains(&word(i - 1).as_str()));
            match &tokens[i] {
                Token::LParen => {
                    if values == 2 && word(i + 1) == "select" {
                        return false;
                    }
                    let start = i + 1;
                    let mut depth = 0;
                    loop {
                        match tokens.get(i) {
                            Some(Token::LParen) => depth += 1,
                            Some(Token::RParen) => depth -= 1,
                            Some(_) => {}
                            None => return false,
                        }
                        if depth == 0 {
                            break;
                        }
                        i += 1;
                    }
                    // What stands in parentheses and selects is read the same way.
                    if ["select", "with"].contains(&word(start).as_str()) && !reads_as_select(&tokens[start..i]) {
                        return false;
                    }
                    values = values.max(1);
                }
                Token::Comma | Token::SemiColon => values = 0,
                Token::Word(_) if w == "select" => {
                    let before = i.checked_sub(1).map(word).unwrap_or_default();
                    let joined = ["union", "all", "except", "intersect"].contains(&before.as_str());
                    let behind_with = word(0) == "with" && matches!(tokens[i.saturating_sub(1)], Token::RParen);
                    if i > 0 && !joined && !behind_with {
                        return false;
                    }
                    values = 0;
                }
                // Ends the query: the mode, then options, each with a name in parentheses at most.
                Token::Word(_) if w == "for" => {
                    let mode = ["auto", "path", "raw", "explicit"].contains(&word(i + 2).as_str());
                    if !mode || !["json", "xml"].contains(&word(i + 1).as_str()) {
                        return false;
                    }
                    let signs = |t: &Token| matches!(t, Token::Comma | Token::LParen | Token::RParen);
                    let option = |t: &Token| matches!(t, Token::Word(w) if FOR_OPTIONS.contains(&w.value.as_str()));
                    let text = |t: &Token| matches!(t, Token::SingleQuotedString(_));
                    return tokens[i + 3..].iter().all(|t| signs(t) || option(t) || text(t));
                }
                Token::Word(_) if w == "as" => values = 1,
                Token::Word(_) if w == "end" || VALUE_WORDS.contains(&w.as_str()) => values += 1,
                Token::Word(_) if w == "top" => {
                    i += 1;
                    if tokens.get(i) == Some(&Token::LParen) {
                        continue;
                    }
                    values = 0;
                }
                Token::Word(_) if w == "with" && word(i + 1) == "ties" => {
                    i += 1;
                    values = 0;
                }
                Token::Word(_) if w == "at" && word(i + 1) == "time" && word(i + 2) == "zone" => {
                    i += 2;
                    values = 0;
                }
                Token::Word(_) if w == "order" => {
                    ordered = true;
                    values = 0;
                }
                Token::Word(_) if w == "offset" && sorted => values = 0,
                Token::Word(_) if w == "fetch" => {
                    let Some(end) = (i..i + 5).find(|at| word(*at) == "only") else { return false };
                    i = end;
                    values = 2;
                }
                Token::Word(_) if w == "apply" => values = 0,
                Token::Word(_) if !w.is_empty() && MSSQL_RESERVED.contains(&w.as_str()) => values = 0,
                Token::Word(_)
                | Token::Number(..)
                | Token::SingleQuotedString(_)
                | Token::NationalStringLiteral(_)
                | Token::HexStringLiteral(_)
                | Token::Placeholder(_) => values += 1,
                Token::Mul if values == 0 => values = 1,
                _ if values == 2 => return false,
                _ => values = 0,
            }
            if values > 2 {
                return false;
            }
            i += 1;
        }
        true
    }

    #[test]
    fn the_reader_of_these_tests_knows_a_select() {
        for sql in [
            "SELECT a, b AS c, d e FROM t AS x (NOLOCK) WHERE a = 1 AND b = 'x' ORDER BY a DESC",
            "SELECT TOP 5 a b FROM t x JOIN u ON x.a = u.a",
            "SELECT a FROM t ORDER BY a OFFSET 5 ROWS FETCH NEXT 5 ROWS ONLY",
            "SELECT a FROM t ORDER BY a DESC OFFSET (5 + 1) * 2 ROWS",
            "WITH q AS (SELECT 1 AS a) SELECT a FROM q UNION ALL SELECT 2",
            "SELECT a AT TIME ZONE 'UTC' AS b FROM t",
            "SELECT a FROM t FOR JSON PATH, root('x')",
        ] {
            assert!(is_select(sql), "{sql}");
        }
        for sql in [
            "SELECT a b c",
            "SELECT a b (SELECT c)",
            "SELECT a FROM t b c",
            "SELECT a FROM (SELECT b c d) t",
            "SELECT a FROM t FOR JSON PATH b",
            "SELECT a FROM t ORDER BY a OFFSET b 5 ROWS",
        ] {
            assert!(!is_select(sql), "{sql}");
        }
    }

    /// Every reserved word and every word of the parser, alone and with something behind it, in
    /// every gap of a few queries.
    #[test]
    fn what_the_check_accepts_is_a_select_of_sql_server() {
        let queries = [
            "SELECT a , b AS c FROM t WHERE a = 1 ORDER BY a OFFSET 1 ROWS FETCH NEXT 5 ROWS ONLY",
            "WITH q AS ( SELECT a FROM t ) SELECT q.a FROM q LEFT JOIN u ON q.a = u.b UNION ALL SELECT 2",
        ];
        let words = ALL_KEYWORDS.iter().chain(MSSQL_RESERVED).map(|w| w.to_lowercase());
        let words: Vec<String> = words.collect::<std::collections::BTreeSet<String>>().into_iter().collect();
        let accepted = |words: &[String]| {
            let mut accepted = 0_usize;
            for query in queries {
                let parts: Vec<&str> = query.split(' ').collect();
                for gap in 1..=parts.len() {
                    let (before, after) = (parts[..gap].join(" "), parts[gap..].join(" "));
                    for word in words {
                        for behind in ["", " b", " (SELECT 1)"] {
                            let sql = format!("{before} {word}{behind} {after}");
                            if reason(&sql).is_none() {
                                assert!(is_select(&sql), "{sql}");
                                accepted += 1;
                            }
                        }
                    }
                }
            }
            accepted
        };
        let accepted: usize = std::thread::scope(|scope| {
            let parts: Vec<_> =
                words.chunks(words.len().div_ceil(4)).map(|part| scope.spawn(move || accepted(part))).collect();
            parts.into_iter().map(|part| part.join().unwrap()).sum()
        });
        assert!(accepted > 1000, "{accepted} queries passed");
    }

    /// Comments, line breaks and strings right beside a word: read as the tokens they are.
    #[test]
    fn what_stands_between_the_words_changes_nothing() {
        for sql in [
            "SELECT a -- b c d\n FROM t",
            "SELECT a -- b c d\r\n FROM t",
            "SELECT a/* b /* c */ d */FROM t",
            "SELECT 'a'b FROM t",
            "SELECT a FROM t -- b",
            "SELECT a FROM t send",
            "SELECT move, get, send, receive, enable FROM conversation",
            "SELECT a FROM t JOIN conversation ON conversation.id = t.id",
            "SELECT CASE WHEN a = 1 THEN 2 END conversation FROM t",
            "SELECT a FROM t FOR XML PATH('row'), ROOT('rows'), TYPE",
            "SELECT a FROM t FOR XML RAW, BINARY BASE64, ELEMENTS",
            "SELECT a FROM t FOR JSON PATH, INCLUDE_NULL_VALUES, WITHOUT_ARRAY_WRAPPER",
            "SELECT a, (SELECT b FROM u FOR JSON AUTO), c FROM t",
        ] {
            assert_eq!(reason(sql), None, "{sql}");
        }
    }

    #[test]
    fn other_reserved_words_need_brackets_everywhere() {
        for word in OTHER_WORDS.split(' ') {
            for sql in [
                format!("SELECT {word} FROM t"),
                format!("SELECT t.{word} FROM t"),
                format!("SELECT {word}(a) FROM t"),
                format!("SELECT a FROM {word}"),
                format!("SELECT a FROM t WHERE a = {}", word.to_uppercase()),
                format!("SELECT a FROM t ORDER BY {word}"),
            ] {
                assert!(reason(&sql).is_some(), "{sql}");
                assert_eq!(reason(&sql.to_lowercase().replace(word, &format!("[{word}]"))), None, "{sql}");
            }
        }
    }

    #[test]
    fn clauses_and_operators_of_other_servers_are_refused() {
        for sql in [
            "SELECT a FROM t LIMIT 5",
            "SELECT a FROM t LIMIT ALL",
            "SELECT a FROM t limit/**/all",
            "SELECT a FROM t FOR XML PATH, , TYPE",
            "SELECT a FROM t FOR JSON PATH,",
            "SELECT a FROM t FOR JSON PATH, b",
            "SELECT a FROM t MOVE CONVERSATION",
            "SELECT a FROM t GET CONVERSATION",
            "SELECT a FROM t JOIN send ON conversation (a)",
            "SELECT a FROM t OFFSET 5",
            "SELECT a FROM t OFFSET 5 ROWS",
            "SELECT a FROM t ORDER BY a OFFSET 5",
            "SELECT a FROM t ORDER BY a FETCH NEXT 5 ROWS ONLY",
            "SELECT a FROM t ORDER BY a NULLS LAST",
            "SELECT a XOR b FROM t",
            "SELECT a FROM t WHERE a ILIKE 'x'",
            "SELECT a FROM t WHERE a RLIKE 'x'",
            "SELECT a FROM t WHERE a REGEXP 'x'",
            "SELECT a FROM t WHERE a SIMILAR TO 'x'",
            "SELECT a FROM t WHERE a OVERLAPS b",
            "SELECT a FROM t WHERE a IS TRUE",
            "SELECT a FROM t STRAIGHT_JOIN u",
            "SELECT a FROM t NATURAL JOIN u",
            "SELECT a FROM t JOIN u USING (a)",
            "SELECT a FROM t LEFT SEMI JOIN u ON t.a = u.a",
            "SELECT a FROM t QUALIFY a = 1",
            "SELECT a FROM t WINDOW w AS v",
            "SELECT a FROM t CLUSTER BY a",
            "SELECT a FROM t SORT BY a",
            "SELECT a FROM t UNION DISTINCT SELECT b FROM u",
            "SELECT a FROM t MINUS SELECT b FROM u",
            "SELECT COUNT(*) FILTER (WHERE a = 1) FROM t",
            "SELECT INTERVAL '1' DAY",
            "SELECT float 1",
            "SELECT a FROM t WHERE b > DATE '2026-01-31'",
            "SELECT a == 1 FROM t",
            "SELECT 1a",
            "SELECT 1ea",
            "SELECT $1a",
            "SELECT NEXT/**/VALUE FOR dbo.s",
        ] {
            assert!(reason(sql).is_some(), "{sql}");
        }
    }

    #[test]
    fn a_table_name_has_up_to_three_parts() {
        for sql in [
            "SELECT * FROM lager.db.dbo.t",
            "SELECT * FROM [lager].[db].[dbo].[t]",
            "SELECT * FROM \"lager\".db.\"dbo\".t",
            "SELECT * FROM lager . db /* x */ . dbo . t",
            "SELECT * FROM lager.db..t",
            "SELECT * FROM [lager].[db]..[t]",
            "SELECT * FROM lager...t",
            "SELECT * FROM lager..dbo.t",
            "SELECT * FROM lager.db.dbo.t.x",
            "SELECT * FROM lager.db.dbo.t AS a WITH (NOLOCK)",
            "SELECT * FROM lager.db.dbo.t (NOLOCK)",
            "SELECT * FROM lager.db.dbo.nodes (NOLOCK)",
            "SELECT * FROM lager.db.dbo.f(1)",
            "SELECT * FROM t JOIN lager.db.dbo.u ON u.id = t.id",
            "SELECT * FROM t CROSS APPLY (SELECT a FROM lager.db.dbo.u) x",
            "SELECT a FROM t WHERE a IN (SELECT a FROM lager.db.dbo.u)",
            "SELECT (SELECT MAX(a) FROM lager.db.dbo.u) AS m",
            "WITH c AS (SELECT a FROM lager.db.dbo.u) SELECT a FROM c",
            "SELECT a FROM t UNION ALL SELECT a FROM lager.db.dbo.u",
        ] {
            assert_eq!(reason(sql), Some("sql.table_name_parts"), "{sql}");
        }
        for sql in [
            "SELECT * FROM db.dbo.t",
            "SELECT * FROM [db].[dbo].[t] AS a WITH (NOLOCK)",
            "SELECT * FROM db..t",
            "SELECT * FROM [a.b.c.d]",
            "SELECT 'a.b..c' AS a FROM t -- a.b.c.d",
            "SELECT db.dbo.t.a FROM db.dbo.t WHERE db.dbo.t.b = 1",
            "SELECT n.x.value('.', 'int') AS a FROM dbo.t CROSS APPLY dbo.t.c.nodes('/a/b') AS n (x)",
            "SELECT (SELECT MAX(n.x.value('.', 'int')) FROM dbo.t.c.nodes('/a/b') AS n (x)) AS a FROM dbo.t",
        ] {
            assert_eq!(reason(sql), None, "{sql}");
        }
        let refused = check_statement("SELECT * FROM lager.db.dbo.t", Engine::MsSql).unwrap_err();
        assert!(refused.message.contains("lager.db.dbo.t") && refused.message.contains("database.schema.table"));
        assert_eq!(refused.params.get("name").map(String::as_str), Some("lager.db.dbo.t"));
        // Of a very long name the message shows the beginning, and what to write instead follows.
        let long = "ä".repeat(5000);
        for table in [format!("[{long}].db.dbo.t"), format!("[{long}].db..t")] {
            let refused = check_statement(&format!("SELECT * FROM {table}"), Engine::MsSql).unwrap_err();
            let shown = format!("[{}…", "ä".repeat(99));
            assert_eq!(refused.params.get("name"), Some(&shown));
            assert!(refused.message.starts_with(&format!("{shown} has more than three parts; write database.schema")));
        }
    }

    #[test]
    fn queries_of_sql_server_pass() {
        for sql in [
            "SELECT DISTINCT TOP (5) PERCENT a FROM dbo.t ORDER BY a",
            "SELECT TOP 5 WITH TIES a FROM t ORDER BY a DESC",
            "SELECT * FROM t; ",
            "SELECT load, t.disk AS dump, precision FROM t",
            "SELECT x.*, t.[limit], t.offset, t.format FROM t CROSS JOIN u x",
            "SELECT -a, ~b, a % 2, a & 1, a | 2, a ^ 3, N'ä', 0x1F, $12.50, 1.5e3, NULL FROM t",
            "SELECT a AT TIME ZONE 'UTC' AT TIME ZONE 'Central European Standard Time' AS b FROM t",
            "SELECT LEFT(a, 2), RIGHT(a, 1), COALESCE(a, b), NULLIF(a, b), FORMAT(c, 'N2'), FLOOR(d) FROM t",
            "SELECT CURRENT_TIMESTAMP, SYSTEM_USER, @@VERSION, GETDATE()",
            "SELECT date, {d '2026-01-31'} AS b FROM t",
            "SELECT TRY_CAST(a AS int), TRY_CONVERT(int, a), CONVERT(varchar(10), b, 120), CAST(c AS double precision) FROM t",
            "SELECT a, SUM(b) OVER (PARTITION BY a ORDER BY b ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) FROM t",
            "SELECT STRING_AGG(a, ',') WITHIN GROUP (ORDER BY a) FROM t",
            "SELECT a, b, COUNT(*) FROM t GROUP BY ROLLUP (a, b)",
            "SELECT a FROM t WHERE EXISTS (SELECT 1 FROM u WHERE u.id = t.id) AND a NOT IN (1, 2) OR a IS NOT NULL",
            "SELECT a FROM t WHERE a LIKE 'x!%' ESCAPE '!' AND b BETWEEN 1 AND 2 AND c > ALL (SELECT c FROM u)",
            "SELECT a COLLATE Latin1_General_CI_AS AS b FROM t INTERSECT SELECT a FROM u",
            "SELECT (SELECT MAX(a) FROM t) AS m, [größte] = 1",
            "SELECT o.a FROM t o OUTER APPLY (SELECT TOP 1 b FROM u WHERE u.a = o.a ORDER BY b) p",
            "SELECT j.a FROM t CROSS APPLY OPENJSON(t.j) WITH (a int '$.a', b nvarchar(max) AS JSON) AS j",
            "SELECT a FROM t FOR JSON PATH",
            "SELECT a FROM (VALUES (1), (2)) AS v (a)",
        ] {
            assert_eq!(reason(sql), None, "{sql}");
        }
    }
}
