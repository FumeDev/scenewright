//! Offline GLSL Studies collection. Decode only kernels used by the film.
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io::Read, sync::LazyLock};

#[derive(Serialize, Deserialize)]
pub struct Study {
    pub title: String,
    pub source: String,
    pub preview: String,
    #[serde(skip_serializing)]
    offset: usize,
    #[serde(skip_serializing)]
    length: usize,
}

pub static CATALOG: LazyLock<BTreeMap<String, Study>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../lib/studies/catalog.json"))
        .expect("embedded shader index")
});

pub static FUNCTIONS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../lib/studies/functions.json"))
        .expect("embedded shader functions")
});

pub fn function(name: &str) -> Result<&'static str> {
    FUNCTIONS.get(name).map(String::as_str).with_context(|| {
        format!("Unknown shader function '{name}'. Search with sw studies --functions")
    })
}

pub fn kernel(id: &str) -> Result<String> {
    let study = CATALOG
        .get(id)
        .with_context(|| format!("Unknown shader study '{id}'. Search with sw studies"))?;
    let bytes = include_bytes!("../../../lib/studies/shaders.bin");
    let mut code = String::new();
    flate2::read::ZlibDecoder::new(&bytes[study.offset..][..study.length])
        .read_to_string(&mut code)?;
    code.push_str(include_str!("../../../lib/studies/wrapper.wgsl"));
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        graph::Kernel,
        wgsl::{KernelKind, compile_kernel},
    };

    #[test]
    fn functions_compose() {
        assert_eq!(FUNCTIONS.len(), 263);
        assert!(kernel("missing").is_err() && function("missing").is_err());
        let mut code = String::new();
        for (name, source) in FUNCTIONS.iter() {
            assert!(source.contains(&format!("fn sk_{name}(")));
            code.push_str(source);
        }
        code.push_str(
            "fn image(uv:vec2f)->vec4f {return vec4f(sk_curlNoise(uv), sk_valueNoise(uv), 1.);}",
        );
        let shader = Kernel {
            code,
            file: None,
            line: 1,
        };
        if let Err(errors) = compile_kernel(&KernelKind::Image, &shader) {
            panic!("{:?}", errors[0]);
        }
    }

    #[test]
    fn all_studies_compile() {
        assert_eq!(CATALOG.len(), 1000);
        let mut failures = Vec::new();
        for id in CATALOG.keys() {
            let shader = Kernel {
                code: kernel(id).unwrap(),
                file: Some(id.clone()),
                line: 1,
            };
            if let Err(errors) = compile_kernel(&KernelKind::Draw { depth_only: false }, &shader) {
                failures.push(format!("{id}: {:?}", errors[0]));
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }
}
