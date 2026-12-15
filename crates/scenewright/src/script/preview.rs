//! A cache local to one live session. Never retain evaluated JS values, GPU handles or
//! mutable script state. Re-evaluate the entire dependency graph on each edit.
use super::*;

struct Entry {
    source: String,
    js: String,
    info: SourceInfo,
}

#[derive(Default)]
struct Cache {
    entries: HashMap<String, Entry>,
    used: std::collections::HashSet<String>,
    last_good: std::collections::HashSet<String>,
    hits: usize,
    misses: usize,
    files: Vec<PathBuf>,
}

#[derive(Default, Clone)]
pub struct PreviewCompiler(Rc<RefCell<Cache>>);

impl PreviewCompiler {
    pub fn build(&self, path: &Path, fonts: &mut Fonts) -> Result<ScriptOutput> {
        {
            let mut c = self.0.borrow_mut();
            c.hits = 0;
            c.misses = 0;
            c.used.clear();
            c.files.clear();
        }
        let out = run_script_now(path, fonts, Some(self.clone()));
        let mut c = self.0.borrow_mut();
        let used = std::mem::take(&mut c.used);
        // A parse failure can stop traversal before reaching unchanged imports.
        // Keep the last successful dependency set, evicting transient failed edits.
        if out.is_ok() {
            c.last_good = used;
        }
        let Cache {
            entries, last_good, ..
        } = &mut *c;
        entries.retain(|name, _| last_good.contains(name));
        out
    }

    pub fn stats(&self) -> (usize, usize) {
        let c = self.0.borrow();
        (c.hits, c.misses)
    }

    pub fn dependencies(&self) -> Vec<PathBuf> {
        self.0.borrow().files.clone()
    }

    pub(super) fn watch(&self, path: PathBuf) {
        self.0.borrow_mut().files.push(path);
    }
}

pub(super) fn compile(
    session: Option<&PreviewCompiler>,
    name: &str,
    display: &str,
    source: &str,
) -> std::result::Result<(String, SourceInfo), Diagnostic> {
    let Some(session) = session else {
        return strip_types(name, display, source);
    };
    let mut c = session.0.borrow_mut();
    c.used.insert(name.to_owned());
    if let Some(e) = c
        .entries
        .get(name)
        .filter(|e| e.source == source && e.info.display == display)
    {
        let result = (e.js.clone(), e.info.clone());
        c.hits += 1;
        return Ok(result);
    }
    c.misses += 1;
    let (js, info) = strip_types(name, display, source)?;
    c.entries.insert(
        name.into(),
        Entry {
            source: source.into(),
            js: js.clone(),
            info: info.clone(),
        },
    );
    Ok((js, info))
}

#[test]
fn edits_and_source_locations_invalidate_only_the_affected_module() {
    let c = PreviewCompiler::default();
    let run = |file, source| compile(Some(&c), "a.ts", file, source);
    run("a.ts", "export const x=1").unwrap();
    run("a.ts", "export const x=1").unwrap();
    run("a.ts", "export const x=2").unwrap();
    run("other/a.ts", "export const x=2").unwrap();
    assert!(run("a.ts", "export const =").is_err());
    assert_eq!(c.stats(), (1, 4));
}
