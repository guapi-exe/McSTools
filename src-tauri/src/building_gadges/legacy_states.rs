//! Building Gadgets 1.12 uses NBTUtil's old registry names, not numeric
//! MCEdit IDs and not the flattened names used by our internal palette.
use crate::mcedit::legacy_map::codec;
use crate::utils::block_state_pos_list::{BlockData, BlockId};
use crate::utils::minecraft_data::java_block_states::normalize_block_for_java;
use crate::utils::schematic_data::SchematicError;
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

const WOODS: [&str; 6] = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak"];
const COLORS: [&str; 16] = [
    "white",
    "orange",
    "magenta",
    "light_blue",
    "yellow",
    "lime",
    "pink",
    "gray",
    "silver",
    "cyan",
    "purple",
    "blue",
    "brown",
    "green",
    "red",
    "black",
];

fn named(id: u32, meta: u8, modern: &BlockData) -> BlockData {
    let mut p = modern.properties.clone();
    let m = meta as usize;
    let original = modern
        .id
        .name
        .strip_prefix("minecraft:")
        .unwrap_or(&modern.id.name);
    let mut set = |key: &str, value: &str| {
        p.insert(Arc::from(key), Arc::from(value));
    };
    let name = match id {
        1 => {
            set(
                "variant",
                [
                    "stone",
                    "granite",
                    "smooth_granite",
                    "diorite",
                    "smooth_diorite",
                    "andesite",
                    "smooth_andesite",
                ][m],
            );
            "stone"
        }
        2 => "grass",
        3 => {
            set("variant", original);
            "dirt"
        }
        5 => {
            set("variant", WOODS[m]);
            "planks"
        }
        6 => {
            set("type", WOODS[m & 7]);
            "sapling"
        }
        8 if meta != 0 => "flowing_water",
        10 if meta != 0 => "flowing_lava",
        12 => {
            set("variant", original);
            "sand"
        }
        17 | 162 => {
            set("variant", WOODS[(m & 3) + if id == 162 { 4 } else { 0 }]);
            if m & 12 == 12 {
                set("axis", "none")
            };
            if id == 162 { "log2" } else { "log" }
        }
        18 | 161 => {
            set("variant", WOODS[(m & 3) + if id == 161 { 4 } else { 0 }]);
            set("decayable", if m & 4 == 0 { "true" } else { "false" });
            set("check_decay", if m & 8 != 0 { "true" } else { "false" });
            p.remove("persistent");
            p.remove("distance");
            if id == 161 { "leaves2" } else { "leaves" }
        }
        19 => {
            set("wet", if meta == 1 { "true" } else { "false" });
            "sponge"
        }
        24 | 179 => {
            set(
                "type",
                if m == 2 {
                    if id == 24 {
                        "smooth_sandstone"
                    } else {
                        "smooth_red_sandstone"
                    }
                } else {
                    original
                },
            );
            if id == 24 {
                "sandstone"
            } else {
                "red_sandstone"
            }
        }
        25 => "noteblock",
        26 => "bed",
        27 => "golden_rail",
        30 => "web",
        31 => {
            set("type", ["dead_bush", "tall_grass", "fern"][m]);
            "tallgrass"
        }
        32 => "deadbush",
        35 | 95 | 159 | 160 | 171 | 251 | 252 => {
            set("color", COLORS[m]);
            match id {
                35 => "wool",
                95 => "stained_glass",
                159 => "stained_hardened_clay",
                160 => "stained_glass_pane",
                171 => "carpet",
                251 => "concrete",
                _ => "concrete_powder",
            }
        }
        36 => "piston_extension",
        37 => {
            set("type", "dandelion");
            "yellow_flower"
        }
        38 => {
            set("type", if m == 3 { "houstonia" } else { original });
            "red_flower"
        }
        43 | 44 | 125 | 126 | 181 | 182 | 204 | 205 => {
            if id < 200 {
                set(
                    "variant",
                    match id {
                        43 | 44 => [
                            "stone",
                            "sandstone",
                            "wood_old",
                            "cobblestone",
                            "brick",
                            "stone_brick",
                            "nether_brick",
                            "quartz",
                        ][m & 7],
                        125 | 126 => WOODS[m & 7],
                        _ => "red_sandstone",
                    },
                );
            }
            if matches!(id, 44 | 126 | 182 | 205) {
                set("half", if m & 8 == 0 { "bottom" } else { "top" });
            } else if matches!(id, 43 | 181) {
                set("seamless", if m & 8 == 0 { "false" } else { "true" });
            }
            p.remove("type");
            match id {
                43 => "double_stone_slab",
                44 => "stone_slab",
                125 => "double_wooden_slab",
                126 => "wooden_slab",
                181 => "double_stone_slab2",
                182 => "stone_slab2",
                204 => "purpur_double_slab",
                _ => "purpur_slab",
            }
        }
        45 => "brick_block",
        46 => {
            set("explode", if m == 1 { "true" } else { "false" });
            p.remove("unstable");
            "tnt"
        }
        50 | 75 | 76 => {
            if !p.contains_key("facing") {
                p.insert("facing".into(), "up".into());
            }
            p.remove("lit");
            match id {
                50 => "torch",
                75 => "unlit_redstone_torch",
                _ => "redstone_torch",
            }
        }
        52 => "mob_spawner",
        54 | 146 => {
            p.remove("type");
            original
        }
        61 | 62 | 73 | 74 | 123 | 124 => {
            p.remove("lit");
            match id {
                62 => "lit_furnace",
                74 => "lit_redstone_ore",
                124 => "lit_redstone_lamp",
                _ => original,
            }
        }
        63 => "standing_sign",
        64 => "wooden_door",
        67 => "stone_stairs",
        69 | 77 | 143 => {
            let face = p.remove("face");
            let east = matches!(p.get("facing").map(AsRef::as_ref), Some("east" | "west"));
            let facing = match (id, face.as_deref()) {
                (69, Some("floor")) => Some(if east { "up_x" } else { "up_z" }),
                (69, Some("ceiling")) => Some(if east { "down_x" } else { "down_z" }),
                (_, Some("floor")) => Some("up"),
                (_, Some("ceiling")) => Some("down"),
                _ => None,
            };
            if let Some(facing) = facing {
                p.insert("facing".into(), facing.into());
            }
            if id == 143 { "wooden_button" } else { original }
        }
        72 => "wooden_pressure_plate",
        78 => "snow_layer",
        80 => "snow",
        83 => "reeds",
        85 => "fence",
        86 => "pumpkin",
        90 => "portal",
        91 => "lit_pumpkin",
        93 | 94 | 149 | 150 => {
            if id < 100 {
                p.remove("powered");
            }
            match id {
                93 => "unpowered_repeater",
                94 => "powered_repeater",
                149 => "unpowered_comparator",
                _ => "powered_comparator",
            }
        }
        96 | 167 => {
            p.remove("powered");
            if id == 96 { "trapdoor" } else { original }
        }
        97 => {
            set(
                "variant",
                [
                    "stone",
                    "cobblestone",
                    "stone_brick",
                    "mossy_brick",
                    "cracked_brick",
                    "chiseled_brick",
                ][m],
            );
            "monster_egg"
        }
        98 => {
            set(
                "variant",
                [
                    "stonebrick",
                    "mossy_stonebrick",
                    "cracked_stonebrick",
                    "chiseled_stonebrick",
                ][m],
            );
            "stonebrick"
        }
        99 | 100 => {
            p.clear();
            p.insert(
                "variant".into(),
                [
                    "all_inside",
                    "north_west",
                    "north",
                    "north_east",
                    "west",
                    "center",
                    "east",
                    "south_west",
                    "south",
                    "south_east",
                    "stem",
                    "all_inside",
                    "all_inside",
                    "all_inside",
                    "all_outside",
                    "all_stem",
                ][m]
                    .into(),
            );
            if id == 99 {
                "brown_mushroom_block"
            } else {
                "red_mushroom_block"
            }
        }
        103 => "melon_block",
        107 => "fence_gate",
        111 => "waterlily",
        112 => "nether_brick",
        139 => {
            set(
                "variant",
                if m == 0 {
                    "cobblestone"
                } else {
                    "mossy_cobblestone"
                },
            );
            "cobblestone_wall"
        }
        144 => {
            p.remove("rotation");
            p.entry("facing".into()).or_insert("up".into());
            "skull"
        }
        145 => {
            set(
                "damage",
                ["undamaged", "slightly_damaged", "very_damaged"][m >> 2],
            );
            "anvil"
        }
        151 | 178 => {
            p.remove("inverted");
            if id == 178 {
                "daylight_detector_inverted"
            } else {
                original
            }
        }
        153 => "quartz_ore",
        155 => {
            set(
                "variant",
                match m {
                    1 => "chiseled",
                    2 => "lines_y",
                    3 | 6 => "lines_x",
                    4 | 10 => "lines_z",
                    _ => "default",
                },
            );
            p.remove("axis");
            "quartz_block"
        }
        165 => "slime",
        168 => {
            set("variant", original);
            "prismarine"
        }
        172 => "hardened_clay",
        175 => {
            set(
                "variant",
                [
                    "sunflower",
                    "syringa",
                    "double_grass",
                    "double_fern",
                    "double_rose",
                    "paeonia",
                ][m & 7],
            );
            "double_plant"
        }
        176 => "standing_banner",
        177 => "wall_banner",
        206 => "end_bricks",
        213 => "magma",
        215 => "red_nether_brick",
        227 => "silver_shulker_box",
        243 => "silver_glazed_terracotta",
        _ => original,
    };
    BlockData {
        id: BlockId {
            name: format!("minecraft:{name}").into(),
        },
        properties: p,
    }
}

pub(super) fn encode(block: &BlockData) -> Result<BlockData, SchematicError> {
    if block.id.name.contains(':') && !block.id.name.starts_with("minecraft:") {
        return Ok(block.clone());
    }
    let state = normalize_block_for_java("1.12.2", block)?;
    let (id, meta) = codec().encode(&state).ok_or(SchematicError::InvalidFormat(
        "Cannot map Building Gadgets 1.12 block",
    ))?;
    Ok(named(id, meta, &state))
}

type Candidates = HashMap<Arc<str>, Vec<(BlockData, Arc<BlockData>)>>;
pub(super) fn decode(state: BlockData) -> Arc<BlockData> {
    if !state.id.name.starts_with("minecraft:") {
        return Arc::new(state);
    }
    static INDEX: OnceLock<Candidates> = OnceLock::new();
    let index = INDEX.get_or_init(|| {
        let mut index = Candidates::new();
        for id in 0..=255 {
            for meta in 0..16 {
                let modern = codec().decode(id, meta);
                if !modern.id.name.starts_with("minecraft:") {
                    continue;
                }
                let old = named(id, meta, &modern);
                index
                    .entry(old.id.name.clone())
                    .or_default()
                    .push((old, modern));
            }
        }
        index
    });
    // Blocks may have additional runtime properties (e.g. fence connections)
    // that cannot be encoded in numeric metadata. Match the closest variant.
    let Some(candidates) = index.get(&state.id.name) else {
        return Arc::new(state);
    };
    let Some((old, modern)) = candidates.iter().min_by_key(|(old, _)| {
        old.properties
            .iter()
            .filter(|(key, value)| state.properties.get(*key).is_some_and(|v| v != *value))
            .count()
    }) else {
        return Arc::new(state);
    };
    let mut result = modern.clone();
    for (key, value) in state.properties {
        if old.properties.get(&key) == modern.properties.get(&key)
            && old.properties.contains_key(&key)
            && old.properties[&key] != value
        {
            Arc::make_mut(&mut result).properties.insert(key, value);
        }
    }
    result
}

#[test]
fn gadgets_112_table_covers_known_ids() {
    let mut count = 0;
    for id in 0..=255 {
        for meta in 0..16 {
            let modern = codec().decode(id, meta);
            if !modern.id.name.starts_with("minecraft:") {
                continue;
            }
            let old = named(id, meta, &modern);
            let restored = decode(old.clone());
            assert_eq!(restored.id, modern.id, "{id}:{meta} {old:?}");
            count += 1;
        }
    }
    assert!(count > 1000);
}
