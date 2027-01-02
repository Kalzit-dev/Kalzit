//! The start page: a person's own views of blocks on a grid, and the default they follow without
//! one (docs/api/start.md). A view stores references and settings, never data or the titles of what
//! it refers to, and gives no right: who may use a block is asked again on every read.

pub mod attention;
pub mod blocks;
pub mod document;
pub mod settings;
pub mod targets;
