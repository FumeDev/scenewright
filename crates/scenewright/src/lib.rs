//! Scenewright: a GPU-native video engine driven by code.
//!
//! script (TypeScript) → graph (plain data) → executor (wgpu) → frames → MP4 / perception.

pub mod assets;
pub mod bvh;
pub mod clock;
pub mod diag;
pub mod ease;
pub mod exec;
pub mod files;
pub mod generate;
pub mod gpu;
pub mod graph;
pub mod lint;
pub mod media;
pub mod pages;
pub mod model;
pub mod package;
pub mod perceive;
pub mod scene;
pub mod script;
pub mod sink;
pub mod solid;
pub mod stage3d;
pub mod studies;
pub mod vector;
pub mod wgsl;
