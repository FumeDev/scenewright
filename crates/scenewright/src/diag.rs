//! Diagnostics: every user-facing error carries where it came from and how to fix it.

use serde::{Deserialize, Serialize};

/// A position in a user's source file (1-based).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Site {
    pub file: String,
    pub line: u32,
    #[serde(default)]
    pub col: u32,
}

impl std::fmt::Display for Site {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}", self.file, self.line)?;
        if self.col > 0 {
            write!(f, ":{}", self.col)?;
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
}

#[derive(Clone, Debug, Serialize)]
pub struct Diagnostic {
    pub severity: Severity,
    pub message: String,
    /// Where the problem is (a kernel line, or the script line that created the node).
    pub site: Option<Site>,
    /// The offending source line, when known.
    pub source_line: Option<String>,
    /// Call stack in the script that created the node involved, innermost first.
    pub stack: Vec<Site>,
    /// Extra facts and suggested fixes.
    pub notes: Vec<String>,
}

impl Diagnostic {
    pub fn error(message: impl Into<String>) -> Self {
        Self { severity: Severity::Error, message: message.into(), site: None, source_line: None, stack: vec![], notes: vec![] }
    }
    pub fn warning(message: impl Into<String>) -> Self {
        Self { severity: Severity::Warning, ..Self::error(message) }
    }
    pub fn at(mut self, site: Site) -> Self {
        self.site = Some(site);
        self
    }
    pub fn source(mut self, line: impl Into<String>) -> Self {
        self.source_line = Some(line.into());
        self
    }
    pub fn stack(mut self, stack: &[Site]) -> Self {
        self.stack = stack.to_vec();
        if self.site.is_none() {
            self.site = stack.first().cloned();
        }
        self
    }
    pub fn note(mut self, note: impl Into<String>) -> Self {
        self.notes.push(note.into());
        self
    }
}

impl std::fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let sev = match self.severity {
            Severity::Error => "error",
            Severity::Warning => "warning",
        };
        match &self.site {
            Some(s) => writeln!(f, "{sev}: {s}: {}", self.message)?,
            None => writeln!(f, "{sev}: {}", self.message)?,
        }
        if let (Some(src), Some(site)) = (&self.source_line, &self.site) {
            writeln!(f, "  {:>4} | {}", site.line, src)?;
            if site.col > 0 {
                writeln!(f, "       | {}^", " ".repeat(site.col as usize - 1))?;
            }
        }
        for n in &self.notes {
            writeln!(f, "  note: {n}")?;
        }
        // The first stack entry is usually the site itself; show callers.
        let callers: Vec<_> = self.stack.iter().filter(|s| Some(*s) != self.site.as_ref()).collect();
        for s in callers {
            writeln!(f, "  from: {s}")?;
        }
        Ok(())
    }
}

/// A batch of diagnostics as an error value. Flows through `anyhow`; the CLI prints it verbatim.
#[derive(Debug, Clone)]
pub struct Failure(pub Vec<Diagnostic>);

impl Failure {
    pub fn one(d: Diagnostic) -> Self {
        Self(vec![d])
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        for d in &self.0 {
            write!(f, "{d}")?;
        }
        let errors = self.0.iter().filter(|d| d.severity == Severity::Error).count();
        write!(f, "{errors} error(s)")
    }
}

impl std::error::Error for Failure {}

/// Levenshtein-based "did you mean".
pub fn suggest<'a>(input: &str, options: impl IntoIterator<Item = &'a str>) -> Option<&'a str> {
    let mut best: Option<(&str, usize)> = None;
    for o in options {
        let d = edit_distance(&input.to_lowercase(), &o.to_lowercase());
        if best.map(|(_, bd)| d < bd).unwrap_or(true) {
            best = Some((o, d));
        }
    }
    best.filter(|(o, d)| *d <= (o.len().max(input.len()) / 2).max(1)).map(|(o, _)| o)
}

fn edit_distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut cur = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            let cost = if a[i - 1] == b[j - 1] { 0 } else { 1 };
            cur[j] = (prev[j] + 1).min(cur[j - 1] + 1).min(prev[j - 1] + cost);
        }
        prev = cur;
    }
    prev[b.len()]
}
