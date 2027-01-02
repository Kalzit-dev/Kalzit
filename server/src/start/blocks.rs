//! The kinds of blocks: how small they may get, whether a view holds more than one, and which
//! right each needs.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::authz::{OrgCtx, Permission};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(rename = "StartBlockKind"))]
pub enum BlockKind {
    Attention,
    AlertRules,
    Favorites,
    Recents,
    Folder,
    Analyses,
    Panel,
    /// A saved exploration as a still picture.
    Graph,
    Sources,
    Activity,
    FromYou,
    Reports,
    QuickActions,
    Note,
    Learn,
    FirstSteps,
}

/// What does not depend on the person.
#[derive(Clone, Copy, Debug)]
pub struct Definition {
    /// As in a document.
    pub name: &'static str,
    /// Columns and rows it needs at least.
    pub min: (u32, u32),
    /// Columns and rows it starts with.
    pub size: (u32, u32),
    /// Whether a view may hold more than one.
    pub multiple: bool,
    /// Whether it runs a stored query; a view holds a few of those (`document::MAX_QUERY_BLOCKS`).
    pub queries: bool,
}

impl BlockKind {
    pub const ALL: [BlockKind; 16] = [
        Self::Attention,
        Self::AlertRules,
        Self::Favorites,
        Self::Recents,
        Self::Folder,
        Self::Analyses,
        Self::Panel,
        Self::Graph,
        Self::Sources,
        Self::Activity,
        Self::FromYou,
        Self::Reports,
        Self::QuickActions,
        Self::Note,
        Self::Learn,
        Self::FirstSteps,
    ];

    pub fn definition(self) -> Definition {
        let once = |name, min, size| Definition { name, min, size, multiple: false, queries: false };
        let many = |name, min, size| Definition { multiple: true, ..once(name, min, size) };
        let query = |name, min, size| Definition { queries: true, ..many(name, min, size) };
        match self {
            Self::Attention => once("attention", (8, 3), (14, 5)),
            Self::AlertRules => many("alertRules", (6, 3), (8, 5)),
            Self::Favorites => once("favorites", (6, 3), (8, 7)),
            Self::Recents => once("recents", (6, 3), (8, 7)),
            Self::Folder => many("folder", (6, 3), (8, 7)),
            Self::Analyses => once("analyses", (6, 3), (8, 5)),
            Self::Panel => query("panel", (4, 3), (8, 5)),
            Self::Graph => query("graph", (6, 5), (8, 7)),
            Self::Sources => once("sources", (6, 3), (8, 5)),
            Self::Activity => many("activity", (6, 3), (8, 7)),
            Self::FromYou => once("fromYou", (6, 3), (8, 5)),
            Self::Reports => once("reports", (6, 3), (8, 3)),
            Self::QuickActions => once("quickActions", (4, 2), (8, 4)),
            Self::Note => many("note", (4, 3), (8, 3)),
            Self::Learn => once("learn", (6, 3), (8, 4)),
            Self::FirstSteps => once("firstSteps", (8, 4), (16, 6)),
        }
    }

    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.definition().name == name)
    }

    /// The parts a block is made of, each with any of the rights that opens it: the entries of its
    /// `kinds`, `actions` or steps. A read right on a single dashboard or analysis is enough, since
    /// the lists hold only what the person may read. `None` for a block without parts.
    fn parts(self) -> Option<&'static [(&'static str, &'static [Permission])]> {
        use Permission::*;
        Some(match self {
            // "server" is for server admins (`Person::parts`).
            Self::Attention => &[
                ("rules", &[AlertsRead]),
                ("silences", &[AlertsRead]),
                ("reports", &[ReportsRead]),
                ("shares", &[DashboardsShare]),
                ("sources", &[DatasourcesRead]),
            ],
            Self::Favorites => &[("dashboards", &[DashboardsRead]), ("analyses", &[AnalysesRead])],
            Self::Recents => {
                &[("dashboards", &[DashboardsRead]), ("analyses", &[AnalysesRead]), ("queries", &[DatasourcesQuery])]
            }
            Self::FromYou => {
                &[("shares", &[DashboardsShare]), ("reports", &[ReportsRead]), ("silences", &[AlertsWrite])]
            }
            Self::QuickActions => &[
                ("dashboard", &[DashboardsWrite]),
                ("explore", &[DatasourcesQuery]),
                ("datasource", &[DatasourcesWrite]),
                ("analysis", &[AnalysesWrite]),
                ("alertRule", &[AlertsWrite]),
                ("report", &[ReportsWrite]),
            ],
            Self::FirstSteps => &[
                ("datasource", &[DatasourcesWrite]),
                ("explore", &[DatasourcesQuery]),
                ("dashboard", &[DashboardsWrite]),
                ("members", &[UsersInvite, UsersWrite]),
            ],
            _ => return None,
        })
    }
}

/// The person a view is read or saved for.
pub struct Person<'a> {
    pub ctx: &'a OrgCtx,
    /// Whether they keep the tips on (`user_preferences.show_tips`).
    pub tips: bool,
    /// Of `READS`, what they hold on something, if not in the whole organization.
    pub somewhere: BTreeSet<Permission>,
}

/// The rights a grant or a team may give on a single folder, dashboard or analysis. That is enough
/// for a block that shows one such thing, and for the lists of what the person marked or opened.
pub const READS: [Permission; 3] = [Permission::FoldersRead, Permission::DashboardsRead, Permission::AnalysesRead];

impl Person<'_> {
    fn holds(&self, any: &[Permission]) -> bool {
        any.iter().any(|p| self.ctx.permissions.contains(p))
    }

    fn reads(&self, permission: Permission) -> bool {
        self.holds(&[permission]) || self.somewhere.contains(&permission)
    }

    /// The parts of the block they may use, empty for a block without parts.
    pub fn parts(&self, kind: BlockKind) -> Vec<&'static str> {
        let all = kind.parts().unwrap_or_default().iter();
        let mut parts: Vec<&str> =
            all.filter(|(_, any)| any.iter().any(|p| self.reads(*p))).map(|(name, _)| *name).collect();
        if kind == BlockKind::Attention && self.ctx.user.is_server_admin != 0 {
            parts.push("server");
        }
        // Whether somebody was invited is only known to those who see the members.
        if kind == BlockKind::FirstSteps && !self.holds(&[Permission::UsersRead]) {
            parts.retain(|part| *part != "members");
        }
        parts
    }

    /// Whether the kind of block is for them at all. What a block refers to is asked apart
    /// (`targets`).
    pub fn may_use(&self, kind: BlockKind) -> bool {
        use Permission::*;
        match kind {
            BlockKind::Note => true,
            BlockKind::Learn => self.tips,
            BlockKind::AlertRules => self.holds(&[AlertsRead]),
            BlockKind::Folder => self.reads(FoldersRead),
            BlockKind::Panel => self.reads(DashboardsRead),
            BlockKind::Graph => self.reads(AnalysesRead),
            BlockKind::Analyses => self.holds(&[AnalysesRead]),
            BlockKind::Sources => self.holds(&[DatasourcesQuery]),
            // Each entry with its own read right.
            BlockKind::Activity => self.holds(&[AlertsRead]) || self.reads(DashboardsRead) || self.reads(AnalysesRead),
            BlockKind::Reports => self.holds(&[ReportsRead]),
            _ => !self.parts(kind).is_empty(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::authz::{AccessVia, BuiltinRole};

    #[test]
    fn the_names_are_those_of_the_api_and_the_sizes_fit() {
        for kind in BlockKind::ALL {
            let d = kind.definition();
            assert_eq!(serde_json::to_value(kind).unwrap(), d.name);
            assert_eq!(BlockKind::parse(d.name), Some(kind));
            assert!(d.min.0 <= d.size.0 && d.min.1 <= d.size.1 && d.size.0 <= 24, "{}", d.name);
        }
        assert_eq!(BlockKind::parse("widget"), None);
    }

    #[test]
    fn every_block_needs_the_right_of_what_it_shows() {
        let ctx = |permissions: BTreeSet<Permission>, admin: i64| OrgCtx {
            user: crate::auth::SessionUser {
                id: "u".into(),
                email: "u@example.de".into(),
                name: "U".into(),
                is_server_admin: admin,
            },
            org_id: "o".into(),
            role: "r".into(),
            permissions,
            at_ms: 0,
            via: AccessVia::Member,
            member: true,
        };
        let usable = |ctx: &OrgCtx, tips: bool| -> Vec<&'static str> {
            let person = Person { ctx, tips, somewhere: BTreeSet::new() };
            BlockKind::ALL.into_iter().filter(|k| person.may_use(*k)).map(|k| k.definition().name).collect()
        };
        assert_eq!(usable(&ctx(BTreeSet::new(), 0), true), ["note", "learn"]);
        assert_eq!(usable(&ctx(BTreeSet::new(), 0), false), ["note"], "no learning block with the tips off");
        assert_eq!(usable(&ctx(BTreeSet::new(), 1), false), ["attention", "note"], "hints about the server");
        let viewer = ctx(BuiltinRole::Viewer.permissions(), 0);
        assert_eq!(
            usable(&viewer, true),
            [
                "attention",
                "alertRules",
                "favorites",
                "recents",
                "folder",
                "analyses",
                "panel",
                "graph",
                "activity",
                "note",
                "learn"
            ]
        );
        let viewer = Person { ctx: &viewer, tips: true, somewhere: BTreeSet::new() };
        assert_eq!(viewer.parts(BlockKind::Attention), ["rules", "silences"]);
        assert_eq!(viewer.parts(BlockKind::Recents), ["dashboards", "analyses"]);
        assert_eq!(usable(&ctx(BuiltinRole::Owner.permissions(), 0), true).len(), BlockKind::ALL.len());
        // A grant or a team opens what shows one thing and the person's own lists, not what lists the
        // whole organization.
        let nobody = ctx(BTreeSet::new(), 0);
        let person = Person { ctx: &nobody, tips: false, somewhere: READS.into() };
        let some: Vec<&str> =
            BlockKind::ALL.into_iter().filter(|k| person.may_use(*k)).map(|k| k.definition().name).collect();
        assert_eq!(some, ["favorites", "recents", "folder", "panel", "graph", "activity", "note"]);
        assert_eq!(person.parts(BlockKind::Recents), ["dashboards", "analyses"]);
        let one = Person { ctx: &nobody, tips: false, somewhere: [Permission::DashboardsRead].into() };
        assert_eq!(one.parts(BlockKind::Favorites), ["dashboards"]);
        // Inviting alone does not say whether anybody came.
        let invites = ctx([Permission::UsersInvite].into(), 0);
        assert!(!Person { ctx: &invites, tips: true, somewhere: BTreeSet::new() }.may_use(BlockKind::FirstSteps));
    }
}
