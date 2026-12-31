//! Whether the person may read what a block refers to, asked in a few queries for all blocks at
//! once. What is in the trash, in another organization or does not exist counts as not readable.

use std::collections::{BTreeSet, HashMap};

use serde::Deserialize;

use super::settings::References;
use crate::authz::{AccessIndex, OrgCtx, Permission};
use crate::error::ApiResult;

/// What some blocks refer to, as far as it exists, and the access of the person.
#[derive(Default)]
pub struct Targets {
    /// Read only when a block refers to something.
    access: Option<AccessIndex>,
    folders: BTreeSet<String>,
    /// Dashboard id to its folder and the ids of its panels.
    dashboards: HashMap<String, (Option<String>, BTreeSet<String>)>,
    /// Analysis id to its folder.
    explorations: HashMap<String, Option<String>>,
}

/// The part of a dashboard's model that is read here.
#[derive(Deserialize)]
struct PanelIds {
    #[serde(default)]
    panels: Vec<PanelId>,
}

#[derive(Deserialize)]
struct PanelId {
    id: String,
}

/// `$2` onwards, one per id: numbers only, so no id reaches the SQL text.
fn placeholders(ids: &BTreeSet<&str>) -> String {
    (0..ids.len()).map(|i| format!("${}", i + 2)).collect::<Vec<_>>().join(", ")
}

impl Targets {
    pub async fn load(
        conn: &mut sqlx::AnyConnection,
        ctx: &OrgCtx,
        references: impl Iterator<Item = &References> + Clone,
    ) -> ApiResult<Self> {
        let folders: BTreeSet<&str> = references.clone().filter_map(|r| r.folder.as_deref()).collect();
        let dashboards: BTreeSet<&str> =
            references.clone().filter_map(|r| r.panel.as_ref()).map(|(dashboard, _)| dashboard.as_str()).collect();
        let explorations: BTreeSet<&str> = references.clone().filter_map(|r| r.exploration.as_deref()).collect();
        let teams = references.clone().any(|r| r.team.is_some());
        let mut out = Self::default();
        if folders.is_empty() && dashboards.is_empty() && explorations.is_empty() && !teams {
            return Ok(out);
        }
        out.access = Some(AccessIndex::load(conn, ctx).await?);
        if !folders.is_empty() {
            let sql = format!(
                "SELECT id FROM folders WHERE org_id = $1 AND deleted_at IS NULL AND id IN ({})",
                placeholders(&folders)
            );
            let mut query = sqlx::query_as::<_, (String,)>(sqlx::AssertSqlSafe(sql)).bind(&ctx.org_id);
            for id in folders {
                query = query.bind(id);
            }
            out.folders = query.fetch_all(&mut *conn).await?.into_iter().map(|(id,)| id).collect();
        }
        if !dashboards.is_empty() {
            let sql = format!(
                "SELECT d.id, d.folder_id, v.model FROM dashboards d \
                 JOIN dashboard_versions v ON v.dashboard_id = d.id AND v.version = d.version \
                 WHERE d.org_id = $1 AND d.deleted_at IS NULL AND d.id IN ({})",
                placeholders(&dashboards)
            );
            let mut query =
                sqlx::query_as::<_, (String, Option<String>, String)>(sqlx::AssertSqlSafe(sql)).bind(&ctx.org_id);
            for id in dashboards {
                query = query.bind(id);
            }
            for (id, folder, model) in query.fetch_all(&mut *conn).await? {
                // A model that cannot be read has no panel to show.
                let panels = serde_json::from_str::<PanelIds>(&model).map(|m| m.panels).unwrap_or_default();
                out.dashboards.insert(id, (folder, panels.into_iter().map(|p| p.id).collect()));
            }
        }
        if !explorations.is_empty() {
            let sql = format!(
                "SELECT id, folder_id FROM analyses WHERE org_id = $1 AND deleted_at IS NULL AND exploration = 1 \
                 AND id IN ({})",
                placeholders(&explorations)
            );
            let mut query = sqlx::query_as::<_, (String, Option<String>)>(sqlx::AssertSqlSafe(sql)).bind(&ctx.org_id);
            for id in explorations {
                query = query.bind(id);
            }
            out.explorations = query.fetch_all(&mut *conn).await?.into_iter().collect();
        }
        Ok(out)
    }

    /// Whether everything is there and the person may read it; also without any reference.
    pub fn readable(&self, references: &References) -> bool {
        let References { folder, team, panel, exploration } = references;
        if (folder, team, panel, exploration) == (&None, &None, &None, &None) {
            return true;
        }
        let Some(access) = &self.access else { return false };
        let folder = folder.as_ref().is_none_or(|id| {
            self.folders.contains(id) && access.folder(id).is_some_and(|p| p.contains(&Permission::FoldersRead))
        });
        let team = team.as_ref().is_none_or(|id| access.is_member(id));
        let panel = panel.as_ref().is_none_or(|(id, panel)| {
            self.dashboards.get(id).is_some_and(|(folder, panels)| {
                panels.contains(panel)
                    && access.dashboard(id, folder.as_deref()).is_some_and(|p| p.contains(&Permission::DashboardsRead))
            })
        });
        let exploration = exploration.as_ref().is_none_or(|id| {
            self.explorations.get(id).is_some_and(|folder| {
                access.analysis(id, folder.as_deref()).is_some_and(|p| p.contains(&Permission::AnalysesRead))
            })
        });
        folder && team && panel && exploration
    }
}
