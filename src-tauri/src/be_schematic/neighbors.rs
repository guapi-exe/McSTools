//! Reconstruct Java properties which are not stored per block in a Bedrock palette.
use crate::utils::block_state_pos_list::BlockData;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock};

const SIDES: [&str; 4] = ["north", "east", "south", "west"];
pub(super) const OFFSETS: [(i32, i32); 4] = [(0, -1), (1, 0), (0, 1), (-1, 0)];
static OPAQUE: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    let mut data: HashMap<&str, HashSet<&str>> = serde_json::from_str(include_str!(
        "../../data/resource/minecraft/assets/opaque/blocks.json"
    ))
    .expect("bundled solid block list");
    data.remove("opaque").expect("opaque blocks")
});

fn name(b: &BlockData) -> &str {
    b.id.name.strip_prefix("minecraft:").unwrap_or("")
}
fn prop<'a>(b: &'a BlockData, k: &str) -> &'a str {
    b.properties.get(k).map_or("", AsRef::as_ref)
}
fn facing(b: &BlockData) -> Option<usize> {
    SIDES.iter().position(|&side| side == prop(b, "facing"))
}
fn is_pane(b: &BlockData) -> bool {
    matches!(name(b), "iron_bars" | "glass_pane") || name(b).ends_with("_stained_glass_pane")
}
fn solid(b: &BlockData) -> bool {
    let id = name(b);
    if id.ends_with("_slab") {
        return prop(b, "type") == "double";
    }
    ![
        "_fence",
        "_fence_gate",
        "_wall",
        "_stairs",
        "_trapdoor",
        "_door",
        "_button",
        "_pressure_plate",
    ]
    .iter()
    .any(|suffix| id.ends_with(suffix))
        && OPAQUE.contains(b.id.name.as_ref())
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Other,
    Stair,
    Pane,
    Wire,
    Piston,
}

fn pane(get: Nearby<'_, '_>) -> u8 {
    let mut mask = 0;
    for d in 0..4 {
        if get(d, 0).is_some_and(|n| {
            let id = name(n);
            is_pane(n)
                || solid(n)
                || id == "glass"
                || id == "tinted_glass"
                || id.ends_with("_stained_glass")
                || (id.ends_with("_stairs") && facing(n) == Some((d + 2) % 4))
        }) {
            mask |= 1 << d;
        }
    }
    mask
}
fn extended(b: &BlockData, get: Nearby<'_, '_>) -> bool {
    let front = match prop(b, "facing") {
        "up" => get(4, 1),
        "down" => get(4, -1),
        _ => facing(b).and_then(|d| get(d, 0)),
    };
    front.is_some_and(|head| {
        name(head) == "piston_head"
            && prop(head, "facing") == prop(b, "facing")
            && (prop(head, "type") == "sticky") == (name(b) == "sticky_piston")
    })
}

// side indices 0..=3 are clockwise. Index 4 changes only Y.
type Nearby<'a, 'b> = &'a dyn Fn(usize, i32) -> Option<&'b BlockData>;
const CORNERS: [&str; 5] = [
    "straight",
    "outer_left",
    "outer_right",
    "inner_left",
    "inner_right",
];
fn corner(b: &BlockData, get: Nearby<'_, '_>) -> u8 {
    let Some(dir) = facing(b) else { return 0 };
    let same_half = |other: &BlockData| {
        name(other).ends_with("_stairs") && prop(other, "half") == prop(b, "half")
    };
    for (side, outer) in [(dir, true), ((dir + 2) % 4, false)] {
        let Some(turn) = get(side, 0).filter(|n| same_half(n)).and_then(facing) else {
            continue;
        };
        if turn % 2 == dir % 2 {
            continue;
        }
        let guard = if outer { (turn + 2) % 4 } else { turn };
        if get(guard, 0).is_some_and(|n| same_half(n) && facing(n) == Some(dir)) {
            continue;
        }
        let left = turn == (dir + 3) % 4;
        return if outer {
            if left { 1 } else { 2 }
        } else if left {
            3
        } else {
            4
        };
    }
    0
}

fn wire_neighbor(neighbor: &BlockData, dir: usize) -> bool {
    match name(neighbor) {
        "redstone_wire"
        | "redstone_block"
        | "redstone_torch"
        | "redstone_wall_torch"
        | "lever"
        | "target"
        | "daylight_detector"
        | "tripwire_hook"
        | "trapped_chest"
        | "lectern"
        | "detector_rail"
        | "lightning_rod"
        | "sculk_sensor"
        | "calibrated_sculk_sensor" => true,
        "repeater" => facing(neighbor).is_some_and(|d| d % 2 == dir % 2),
        "comparator" => true,
        "observer" => facing(neighbor) == Some(dir),
        other => other.ends_with("_button") || other.ends_with("_pressure_plate"),
    }
}
fn wire(get: Nearby<'_, '_>) -> u8 {
    let is_wire = |n: &BlockData| name(n) == "redstone_wire";
    let climb = !get(4, 1).is_some_and(solid);
    let mut connections = [0; 4];
    for (dir, side) in connections.iter_mut().enumerate() {
        let other = get(dir, 0);
        if other.is_some_and(|n| wire_neighbor(n, dir)) {
            *side = 1;
        } else if other.is_some_and(solid) {
            if climb && get(dir, 1).is_some_and(is_wire) {
                *side = 2;
            }
        } else if get(dir, -1).is_some_and(is_wire) {
            *side = 1;
        }
    }
    // A single connection is drawn as a straight lead, not a half-line.
    if let Some(d) = connections.iter().position(|&side| side != 0) {
        if connections.iter().filter(|&&side| side != 0).count() == 1 {
            connections[(d + 2) % 4] = 1;
        }
    } else {
        // Bedrock has no Java dot/cross flag. Use the default placed cross.
        connections.fill(1);
    }
    connections
        .into_iter()
        .enumerate()
        .fold(0, |bits, (d, side)| bits | (side << (2 * d)))
}
pub(super) fn kind(b: &BlockData) -> Kind {
    match name(b) {
        "piston" | "sticky_piston" => Kind::Piston,
        "redstone_wire" => Kind::Wire,
        s if s.ends_with("_stairs") => Kind::Stair,
        _ if is_pane(b) => Kind::Pane,
        _ => Kind::Other,
    }
}

#[derive(Default)]
pub(super) struct Variants(HashMap<(i32, bool, u8), Arc<BlockData>>);

impl Variants {
    pub(super) fn resolve(
        &mut self,
        id: i32,
        block: &BlockData,
        kind: Kind,
        get: Nearby<'_, '_>,
    ) -> &Arc<BlockData> {
        let state = match kind {
            Kind::Stair => corner(block, get),
            Kind::Pane => pane(get),
            Kind::Wire => wire(get),
            Kind::Piston => u8::from(extended(block, get)),
            Kind::Other => unreachable!(),
        };
        self.0
            .entry((id, prop(block, "waterlogged") == "true", state))
            .or_insert_with(|| {
                let mut updated = block.clone();
                let mut set = |key: &str, value: &str| {
                    updated.properties.insert(Arc::from(key), Arc::from(value));
                };
                match kind {
                    Kind::Stair => set("shape", CORNERS[state as usize]),
                    Kind::Piston => set("extended", if state == 1 { "true" } else { "false" }),
                    Kind::Wire | Kind::Pane => {
                        for (dir, key) in SIDES.iter().enumerate() {
                            let value = if kind == Kind::Wire {
                                ["none", "side", "up"][((state >> (2 * dir)) & 3) as usize]
                            } else if state & (1 << dir) != 0 {
                                "true"
                            } else {
                                "false"
                            };
                            set(key, value);
                        }
                    }
                    Kind::Other => unreachable!(),
                }
                Arc::new(updated)
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::block_state_pos_list::BlockId;

    fn block(id: &str, states: &[(&str, &str)]) -> BlockData {
        BlockData {
            id: BlockId {
                name: format!("minecraft:{id}").into(),
            },
            properties: states
                .iter()
                .map(|&(key, value)| (key.into(), value.into()))
                .collect(),
        }
    }

    #[test]
    fn pane_variants_keep_water_layer_separate_and_skip_non_full_neighbors() {
        let dry = block("cyan_stained_glass_pane", &[("waterlogged", "false")]);
        let wet = block("cyan_stained_glass_pane", &[("waterlogged", "true")]);
        let around = [
            block("stone", &[]),
            block("iron_bars", &[]),
            block("stone_slab", &[("type", "bottom")]),
            block("oak_fence", &[]),
        ];
        let get = |d, _| around.get(d);
        let mut cache = Variants::default();
        let a = cache.resolve(7, &dry, kind(&dry), &get).clone();
        let b = cache.resolve(7, &wet, kind(&wet), &get).clone();
        assert_eq!(
            SIDES.map(|d| prop(&a, d)),
            ["true", "true", "false", "false"]
        );
        assert_eq!(prop(&a, "waterlogged"), "false");
        assert_eq!(prop(&b, "waterlogged"), "true");
        assert!(Arc::ptr_eq(&a, cache.resolve(7, &dry, kind(&dry), &get)));
    }

    #[test]
    fn stair_corners_respect_half_and_side_guard() {
        let stair = |dir: &str, half: &str| block("oak_stairs", &[("facing", dir), ("half", half)]);
        let source = stair("north", "bottom");
        let left = stair("west", "bottom");
        let right = stair("east", "bottom");
        let top = stair("west", "top");
        assert_eq!(
            CORNERS[corner(&source, &|d, _| (d == 0).then_some(&left)) as usize],
            "outer_left"
        );
        assert_eq!(
            CORNERS[corner(&source, &|d, _| (d == 2).then_some(&right)) as usize],
            "inner_right"
        );
        assert_eq!(corner(&source, &|d, _| (d == 0).then_some(&top)), 0);
        assert_eq!(
            corner(&source, &|d, _| match d {
                0 => Some(&left),
                1 => Some(&source),
                _ => None,
            }),
            0
        );
    }

    #[test]
    fn climbing_wire_and_vertical_piston_check_the_correct_layer() {
        let dust = block("redstone_wire", &[]);
        let stone = block("stone", &[]);
        let lead = wire(&|d, y| match (d, y) {
            (0, 0) => Some(&stone),
            (0, 1) => Some(&dust),
            _ => None,
        });
        assert_eq!(lead, 0b00010010); // up north, straight lead south
        let base = block("sticky_piston", &[("facing", "up")]);
        let head = block("piston_head", &[("facing", "up"), ("type", "sticky")]);
        let normal = block("piston_head", &[("facing", "up"), ("type", "normal")]);
        assert!(extended(&base, &|d, y| ((d, y) == (4, 1)).then_some(&head)));
        assert!(!extended(&base, &|_, _| Some(&normal)));
        assert!(!extended(&base, &|_, y| (y == -1).then_some(&head)));
    }
}
