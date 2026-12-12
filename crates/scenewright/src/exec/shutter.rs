//! Sub-frame evaluation for stateless mesh producers. Membership is computed
//! once per image from reflected writable bindings. Simulations, feedback and
//! unrelated derived buffers stay on the video frame clock.

use super::{bind_target, node_err, Diagnostic, Engine, Graph, NodeKind, Program};
use std::collections::{BTreeMap, BTreeSet, HashMap};

#[derive(Default, Debug)]
pub(super) struct Plan {
    pub(super) inputs: BTreeSet<usize>,
    groups: Vec<Vec<usize>>,
    outputs: Vec<usize>,
}

fn sampled(graph: &Graph, i: usize) -> bool {
    matches!(&graph.nodes[i].kind, NodeKind::Compute(c) if c.stateless && c.resample)
}

// A stateless group can read a simulation's output. Writing it would silently
// advance that simulation once per ray sample or clobber its checkpoint.
pub(super) fn validate(graph: &Graph, writers: &[Vec<usize>], issues: &mut Vec<Diagnostic>) {
    for (index, nodes) in writers.iter().enumerate() {
        if nodes.iter().any(|&i| sampled(graph, i)) && nodes.iter().any(|&i| !sampled(graph, i)) {
            issues.push(node_err(
                &graph.nodes[index],
                "a shutter-sampled buffer must be written only by shutter-enabled derive groups",
            ));
        }
    }
}

impl Plan {
    pub(super) fn new(
        graph: &Graph,
        index: &HashMap<String, usize>,
        writers: &[Vec<usize>],
        image: usize,
        timed: bool,
    ) -> Self {
        let mut plan = Self::default();
        let mut producers = BTreeSet::new();
        let mut members: HashMap<u32, Vec<usize>> = HashMap::new();
        if timed {
            for (i, n) in graph.nodes[..image].iter().enumerate() {
                if let NodeKind::Compute(c) = &n.kind {
                    if let Some(g) = c.group.filter(|_| sampled(graph, i)) {
                        members.entry(g).or_default().push(i);
                    }
                }
            }
        }
        // Follow buffer dependencies only. A texture is already a finished
        // picture, so its producers don't need to run on this image's clock.
        let mut pending = vec![image];
        let mut groups = BTreeMap::new();
        while let Some(node) = pending.pop() {
            let Some(bind) = graph.nodes[node].kind.bind() else {
                continue;
            };
            for value in bind.values() {
                let Some(&buffer) = index.get(bind_target(value).0) else {
                    continue;
                };
                let NodeKind::Buffer(b) = &graph.nodes[buffer].kind else {
                    continue;
                };
                let mut queue = vec![buffer];
                if timed {
                    if let Some(ray) = &b.rays {
                        queue.extend(index.get(ray.tris.as_str()).copied());
                        queue.extend(
                            ray.parts
                                .iter()
                                .filter_map(|p| index.get(p.dynamic.as_deref()?).copied()),
                        );
                    }
                }
                for input in queue {
                    if !plan.inputs.insert(input) || !timed {
                        continue;
                    }
                    for &i in &writers[input] {
                        if i >= image || producers.contains(&i) || !sampled(graph, i) {
                            continue;
                        }
                        let NodeKind::Compute(c) = &graph.nodes[i].kind else {
                            unreachable!()
                        };
                        let group = c
                            .group
                            .map(|g| members[&g].clone())
                            .unwrap_or_else(|| vec![i]);
                        producers.extend(group.iter().copied());
                        pending.extend(group.iter().copied());
                        groups.insert(group[0], group);
                    }
                }
            }
        }
        plan.groups = groups.into_values().collect();
        if !producers.is_empty() {
            plan.outputs = writers
                .iter()
                .enumerate()
                .filter_map(|(i, w)| w.iter().any(|j| producers.contains(j)).then_some(i))
                .collect();
        }
        plan
    }

    pub(super) fn is_empty(&self) -> bool {
        self.groups.is_empty()
    }
}

impl Program {
    pub(super) fn resample(
        &mut self,
        engine: &Engine,
        enc: &mut wgpu::CommandEncoder,
        plan: &Plan,
        frame: u32,
        at: f64,
    ) {
        if plan.is_empty() {
            return;
        }
        let nominal = frame as f64 / self.graph.fps;
        for members in &plan.groups {
            // A window gates the frame as a whole, consistent with live buffers.
            if self.graph.nodes[members[0]]
                .when
                .is_some_and(|[a, b]| nominal < a - 1e-9 || nominal >= b - 1e-9)
            {
                continue;
            }
            self.step_group(engine, enc, members, frame, at - nominal);
        }
        // All position, normal and triangle writes precede one rebuild per world.
        // This also preserves the rigid and deforming objects' shared time.
        for w in self.worlds.iter_mut().flatten() {
            w.rebuild_dynamic(enc, &plan.outputs, at);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn index(g: &Graph) -> HashMap<String, usize> {
        g.index()
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value))
            .collect()
    }
    fn example() -> (Graph, Vec<Vec<usize>>) {
        let kernel = json!({"code":""});
        let graph:Graph=serde_json::from_value(json!({
            "fps":24.0,"duration":1.0,"size":[16,16],"output":"shot","nodes":[
              {"id":"input","kind":"buffer","count":1},
              {"id":"points","kind":"buffer","count":1},
              {"id":"tris","kind":"buffer","count":1},
              {"id":"tree","kind":"buffer","count":1},
              {"id":"cache","kind":"buffer","count":1},
              {"id":"sim","kind":"compute","count":1,"kernel":kernel,"bind":{"x":"input"}},
              {"id":"morph","kind":"compute","count":1,"kernel":kernel,"group":1,"stateless":true,"resample":true,"bind":{"a":"input","b":"points"}},
              {"id":"pack","kind":"compute","count":1,"kernel":kernel,"group":2,"stateless":true,"resample":true,"bind":{"a":"points","b":"tris"}},
              {"id":"refit","kind":"compute","count":1,"kernel":kernel,"group":2,"stateless":true,"resample":true,"bind":{"a":"tris","b":"tree"}},
              {"id":"static","kind":"compute","count":1,"kernel":kernel,"group":3,"stateless":true,"bind":{"x":"cache"}},
              {"id":"shot","kind":"image","kernel":kernel,"samples":4,"shutter":1.0,"bind":{"scene":"tree","sky":"cache"}},
              {"id":"later","kind":"compute","count":1,"kernel":kernel,"group":4,"stateless":true,"resample":true,"bind":{"a":"tris"}}
            ]
        })).unwrap();
        let mut writers = vec![vec![]; graph.nodes.len()];
        for (index, writer) in [5, 6, 7, 8, 9].into_iter().enumerate() {
            writers[index].push(writer)
        }
        writers[2].push(11);
        (graph, writers)
    }
    #[test]
    fn shutter_runs_deforming_mesh_chain_in_order_but_no_simulations_or_cache() {
        let (g, writers) = example();
        let plan = Plan::new(&g, &index(&g), &writers, 10, true);
        assert_eq!(plan.groups, vec![vec![6], vec![7, 8]]);
        assert_eq!(
            plan.inputs.into_iter().collect::<Vec<_>>(),
            vec![0, 1, 2, 3, 4]
        );
        assert_eq!(plan.outputs, vec![1, 2, 3]);
        let mut issues = vec![];
        validate(&g, &writers, &mut issues);
        assert!(issues.is_empty());
        let still = Plan::new(&g, &index(&g), &writers, 10, false);
        assert!(still.is_empty());
        assert_eq!(still.inputs.into_iter().collect::<Vec<_>>(), vec![3, 4]);
    }
    #[test]
    fn shutter_does_not_cross_texture_boundary_or_resample_unrelated_buffers() {
        let (mut g, writers) = example();
        let NodeKind::Image(im) = &mut g.nodes[10].kind else {
            panic!()
        };
        im.bind.remove("scene");
        assert!(Plan::new(&g, &index(&g), &writers, 10, true).is_empty());
    }
    #[test]
    fn reject_simulation_resampling_and_multiple_output_owners() {
        let (mut g, mut writers) = example();
        writers[1].push(5);
        let mut issues = vec![];
        validate(&g, &writers, &mut issues);
        assert_eq!(issues.len(), 1);
        let mut g0 = g.clone();
        let NodeKind::Compute(c) = &mut g0.nodes[5].kind else {
            panic!()
        };
        c.resample = true;
        assert!(g0.validate().len() > g.validate().len());
        let NodeKind::Compute(c) = &mut g.nodes[6].kind else {
            panic!()
        };
        c.substeps = 2;
        assert_eq!(g.validate().len(), g0.validate().len());
    }
}
