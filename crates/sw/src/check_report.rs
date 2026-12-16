//! Keep typed findings until the final output boundary, including early failures.
use scenewright::diag::{Diagnostic, Failure, Severity, Site};
use serde_json::{json, Value};

#[derive(Default)]
pub(crate) struct Report {
    pub json: bool,
    pub phase: &'static str,
    pub recorded: usize,
    pub findings: Vec<Value>,
    pub types: &'static str,
    pub errors: usize,
    pub warnings: usize,
    pub samples: Vec<Value>,
    pub estimate: Option<f64>,
    pub motion: Option<Value>,
}

impl Report {
    pub fn advance(&mut self, problems: &[Diagnostic], next: &'static str) {
        for d in &problems[self.recorded..] {
            self.add(d);
        }
        self.recorded = problems.len();
        self.phase = next;
    }

    pub fn add(&mut self, d: &Diagnostic) {
        match d.severity {
            Severity::Error => self.errors += 1,
            Severity::Warning => self.warnings += 1,
        }
        if !self.json {
            return;
        }
        let mut value = json!(d);
        value["phase"] = json!(self.phase);
        // Keep contextual notes too. Only emit advice, never an automatic source edit.
        let suggestion = match d.message.as_str() {
            m if m.contains("reserved keyword") => "Rename the reserved identifier at its declaration and uses.",
            m if m.contains("unknown identifier") => "Check the spelling and scope of the identifier at this location.",
            m if m.contains("must be [x, y]") => "Use a constant pair for at and animate offset instead.",
            _ => d.notes.last().map(String::as_str).unwrap_or(match self.phase {
                "device" => "Check GPU access or install a Vulkan driver such as Mesa lavapipe on Linux.",
                "types" => "Check the reported type against the declaration in sw doc scenewright/std.",
                "scene" => "Inspect the object with sw describe and preview the corrected operation with sw do --dry-run.",
                "kernels" => "Check the reported WGSL line and the node's parameter and binding declarations.",
                "prepare" => "Check the input path, file format and flags with sw check --help.",
                _ => "Inspect the reported source and its callers, then rerun sw check.",
            }),
        };
        value["suggestion"] = json!(suggestion);
        self.findings.push(value);
    }

    pub fn typescript(&mut self, text: &str) {
        let before = self.errors;
        for line in text.lines() {
            let Some((prefix, message)) = line.split_once("error TS") else {
                continue;
            };
            let mut d = Diagnostic::error(format!("TS{message}"));
            if let Some((file, coords)) = prefix.trim_end_matches([' ', ':', ')']).rsplit_once('(')
            {
                if let Some((line, col)) = coords.split_once(',') {
                    if let (Ok(line), Ok(col)) = (line.parse(), col.parse()) {
                        d = d.at(Site {
                            file: file.into(),
                            line,
                            col,
                        });
                    }
                }
            }
            self.add(&d);
        }
        if self.errors == before {
            self.add(&Diagnostic::error(text));
        }
    }

    pub fn emit(mut self, result: &anyhow::Result<()>, strict: bool) {
        if let Err(e) = result {
            if let Some(f) = e.downcast_ref::<Failure>() {
                for d in &f.0 {
                    self.add(d);
                }
            } else if self.phase != "summary" {
                self.add(&Diagnostic::error(format!("{e:#}")));
            }
        }
        let mut report = json!({
            "version":1, "ok":result.is_ok(), "strict":strict, "types":self.types,
            "errors":self.errors, "warnings":self.warnings, "diagnostics":self.findings,
            "frames":self.samples, "estimatedRenderSeconds":self.estimate,
        });
        if let Some(motion) = self.motion {
            report["motion"] = motion;
        }
        println!("{report}");
    }
}
