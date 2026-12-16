//! Targeted, offline access to the same guide shipped with the official skill.
use anyhow::{bail, Result};

const GUIDE: &str = include_str!("../../../SW_AGENT_GUIDE.md");

#[derive(Debug)]
struct Section<'a> {
    title: &'a str,
    body: &'a str,
}

fn sections(text: &str) -> Vec<Section<'_>> {
    let mut starts = Vec::new();
    let mut offset = 0;
    let mut fenced = false;
    for line in text.split_inclusive('\n') {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
        }
        let title = line.trim_start_matches('#');
        if !fenced && line.starts_with('#') && title.starts_with(' ') {
            starts.push((offset, title.trim()));
        }
        offset += line.len();
    }
    starts
        .iter()
        .enumerate()
        .filter_map(|(i, &(from, title))| {
            let end = starts.get(i + 1).map_or(text.len(), |s| s.0);
            let body = text[from..end].trim_end();
            body.contains('\n').then_some(Section { title, body })
        })
        .collect()
}

// Rank by presence in headings, then by concrete module and function
// references. Matching an API name should beat a mention in a route table.
fn find<'a>(guide: &'a str, query: &str) -> Vec<Section<'a>> {
    let needle = query.trim().to_lowercase();
    let words: Vec<_> = needle.split_whitespace().collect();
    let mut candidates = Vec::new();
    for section in sections(guide) {
        let heading = section.title.to_lowercase();
        let body = section.body.to_lowercase();
        if !words.iter().all(|w| body.contains(w)) {
            continue;
        }
        let mut score = 0;
        if !words.is_empty() {
            if heading == needle {
                score += 1000;
            }
            if heading.contains(&needle) {
                score += 90;
            }
            for s in &words {
                score += if heading.contains(s) { 40 } else { 0 };
                if body.contains(&format!("from \"scenewright/{s}\"")) {
                    score += 20;
                }
                if body.contains(&format!("{s}(")) {
                    score += 12;
                }
                score += body.match_indices(s).take(7).count() as i32;
            }
        }
        candidates.push((score, section));
    }
    candidates.sort_by_key(|q| -q.0);
    candidates.into_iter().map(|(_, s)| s).collect()
}
pub(super) fn print(words: &[String], list: bool, json: bool) -> Result<()> {
    let query = words.join(" ");
    let matches = find(GUIDE, &query);
    if matches.is_empty() {
        bail!("No section contains all of {query:?}. Use sw guide --list, a shorter query, or sw doc MODULE");
    }
    let list = list || query.trim().is_empty();
    if json {
        let titles: Vec<_> = matches.iter().map(|m| m.title).collect();
        let text = (!list).then(|| matches[0].body);
        println!("{}", serde_json::json!({"matches":titles,"text":text}));
    } else if list {
        for section in matches {
            println!("{}", section.title);
        }
    } else {
        println!("{}", matches[0].body);
        if matches.len() > 1 {
            println!("\nRelated sections. Run sw guide with a quoted title.");
            for s in matches.iter().skip(1).take(4) {
                println!("  {}", s.title);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn headings_in_source_are_ignored() {
        let s = "## Setup\n```sh\n# run sample\necho 1\n```\n### Coda\nThe end";
        assert_eq!(sections(s).len(), 2);
        assert!(find(s, "RUN sample")[0].body.starts_with("## Setup"));
        assert_eq!(find(s, "the end")[0].title, "Coda");
        assert!(find(s, "missing").is_empty());
    }
    #[test]
    fn find_by_method_and_title() {
        for term in [
            "gripTurn",
            "liftCloth",
            "driveKit",
            "layeredPaper",
            "lacing",
            "cloth",
            "hardware",
            "refine",
        ] {
            let found = find(GUIDE, term);
            assert!(!found.is_empty(), "missing guide for {}", term);
            assert_eq!(find(GUIDE, found[0].title)[0].title, found[0].title);
        }
    }
}
