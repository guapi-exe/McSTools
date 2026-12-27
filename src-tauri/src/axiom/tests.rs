// Adapted from new_mcs / mcs-core tests (MCSTools contributors, AGPL-3.0-only).
use super::{encode, envelope, metadata, parse, read_body, replace_body};
use crate::utils::block_state_pos_list::{BlockData, BlockId, BlockPos, BlockStatePosList};
use crate::utils::entities::EntitiesList;
use crate::utils::tile_entities::TileEntitiesList;
use crate::utils::{
    parse_limits::ParseLimits,
    schematic_data::{SchematicData, Size},
};
use fastnbt::{LongArray, Value};
use flate2::{Compression, write::GzEncoder};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::sync::Arc;

fn c(entries: impl IntoIterator<Item = (&'static str, Value)>) -> Value {
    Value::Compound(
        entries
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v))
            .collect(),
    )
}
fn fixture(version: i32, root: Value) -> Vec<u8> {
    let header = fastnbt::to_bytes(&c([
        ("Version", Value::Int(version)),
        ("Name", Value::String("测试 Blueprint".into())),
    ]))
    .unwrap();
    let mut gzip = GzEncoder::new(Vec::new(), Compression::fast());
    gzip.write_all(&fastnbt::to_bytes(&root).unwrap()).unwrap();
    let body = gzip.finish().unwrap();
    let mut bytes = 0x0AE5BB36u32.to_be_bytes().to_vec();
    for section in [header, vec![], body] {
        bytes.extend_from_slice(&(section.len() as i32).to_be_bytes());
        bytes.extend_from_slice(&section);
    }
    bytes
}
fn section(version: i32) -> Value {
    let mut palette = vec![c([(
        "Name",
        Value::String(
            if version <= 1 {
                "minecraft:structure_void"
            } else {
                "minecraft:void_air"
            }
            .into(),
        ),
    )])];
    // 19 states require five bits and 12 entries per padded 64-bit word.
    for index in 1..19 {
        palette.push(c([
            (
                "Name",
                Value::String(if index == 1 {
                    "minecraft:chest".into()
                } else {
                    format!("example:state_{index}")
                }),
            ),
            ("Properties", c([("facing", Value::String("east".into()))])),
        ]));
    }
    let mut packed = vec![0i64; 4096usize.div_ceil(12)];
    for (index, value) in [(0, 1), (11, 2), (12, 3), (255, 4), (256, 5), (4095, 18)] {
        packed[index / 12] |= (value as i64) << ((index % 12) * 5);
    }
    c([
        ("X", Value::Int(-2)),
        ("Y", Value::Int(4)),
        ("Z", Value::Int(3)),
        (
            "BlockStates",
            c([
                ("palette", Value::List(palette)),
                ("data", Value::LongArray(LongArray::new(packed))),
            ]),
        ),
    ])
}
fn root(version: i32) -> Value {
    c([
        ("DataVersion", Value::Int(3465)),
        ("BlockRegion", Value::List(vec![section(version)])),
        (
            "BlockEntities",
            Value::List(vec![c([
                ("id", Value::String("minecraft:chest".into())),
                ("x", Value::Int(-32)),
                ("y", Value::Int(64)),
                ("z", Value::Int(48)),
                ("CustomName", Value::String("{\"text\":\"kept\"}".into())),
            ])]),
        ),
        (
            "Entities",
            Value::List(vec![c([
                ("id", Value::String("minecraft:armor_stand".into())),
                (
                    "Pos",
                    Value::List(vec![
                        Value::Double(-31.5),
                        Value::Double(65.25),
                        Value::Double(48.75),
                    ]),
                ),
                ("TileX", Value::Int(-32)),
                ("TileY", Value::Int(65)),
                ("TileZ", Value::Int(48)),
            ])]),
        ),
    ])
}

#[test]
#[ignore = "requires an external directory with the two mcs-core community fixtures"]
fn axiom_community_files_to_litematica() {
    use crate::utils::blueprint_export::{self, ExportOptions};
    let root = std::path::PathBuf::from(std::env::var_os("MCS_AXIOM_FIXTURES").unwrap());
    let limits = ParseLimits::default();
    for (name, count) in [("community-road.bp", 1900), ("community-streetlamp.bp", 20)] {
        let bytes = crate::utils::parse_limits::read_source_file(root.join(name)).unwrap();
        let (data, version) = parse(&bytes, &limits).unwrap();
        assert_eq!(data.blocks.elements.len(), count);
        let opts = ExportOptions {
            format: 2,
            subtype: 6,
            // Some community uploads omit the source DataVersion. The
            // desktop must require a user's target instead of inventing one.
            target_data_version: version.is_none().then_some(3955),
            overrides: vec![],
            include_air: false,
        };
        let out = blueprint_export::encode(&data, &opts, version).unwrap();
        let copy = crate::litematica::lm_schematic::LmSchematic::new_from_bytes(out)
            .unwrap()
            .get_blocks_pos_with_limits(&limits)
            .unwrap();
        assert_eq!(copy.size, data.size);
        assert_eq!(copy.blocks.elements.len(), count);
    }
}

#[test]
fn axiom_all_supported_headers_and_padded_words_roundtrip() {
    let limits = ParseLimits::default();
    for version in [0, 1, 2] {
        let bytes = fixture(version, root(version));
        let (data, data_version) = parse(&bytes, &limits).unwrap();
        assert_eq!(data_version, Some(3465));
        assert_eq!(data.size.to_string(), "16,16,16");
        assert_eq!(data.tile_entities_list.elements.len(), 1);
        assert_eq!(data.entities_list.elements.len(), 1);
        let positions: Vec<_> = data
            .blocks
            .elements
            .iter()
            .map(|b| [b.pos.x, b.pos.y, b.pos.z])
            .collect();
        assert_eq!(
            positions,
            [
                [0, 0, 0],
                [11, 0, 0],
                [12, 0, 0],
                [15, 0, 15],
                [0, 1, 0],
                [15, 15, 15]
            ]
        );
        let exported = encode(&data, 3465, "桥梁蓝图").unwrap();
        assert_eq!(metadata(&exported, &limits).unwrap().0, "桥梁蓝图");
        let (copy, _) = parse(&exported, &limits).unwrap();
        assert_eq!(copy.blocks.elements.len(), 6);
        assert_eq!(copy.tile_entities_list.elements.len(), 1);
        assert_eq!(copy.entities_list.elements.len(), 1);
        let mut body = read_body(&bytes, &limits).unwrap();
        let Value::Compound(ref mut values) = body else {
            panic!()
        };
        values.insert("DataVersion".into(), Value::Int(3953));
        let changed = replace_body(&bytes, body).unwrap();
        assert_eq!(parse(&changed, &limits).unwrap().1, Some(3953));
        assert_eq!(
            envelope(&bytes, &limits).unwrap().prefix,
            envelope(&changed, &limits).unwrap().prefix
        );
    }
}

#[test]
fn axiom_rejects_empty_palette_before_bit_shifts() {
    let mut body = root(2);
    let Value::Compound(values) = &mut body else {
        panic!()
    };
    let Some(Value::List(regions)) = values.get_mut("BlockRegion") else {
        panic!()
    };
    let Value::Compound(section) = &mut regions[0] else {
        panic!()
    };
    let Some(Value::Compound(states)) = section.get_mut("BlockStates") else {
        panic!()
    };
    states.insert("palette".into(), Value::List(vec![]));
    assert!(parse(&fixture(2, body), &ParseLimits::default()).is_err());
}
#[test]
fn axiom_malformed_envelopes_do_not_panic_or_accept_partial_data() {
    let bytes = fixture(2, root(2));
    for end in 0..bytes.len() {
        assert!(
            parse(&bytes[..end], &ParseLimits::default()).is_err(),
            "accepted truncated length {end}"
        );
    }
    let mut extra = bytes.clone();
    extra.push(0);
    assert!(parse(&extra, &ParseLimits::default()).is_err());
    for invalid in [-1i32, i32::MAX] {
        let mut bad = bytes.clone();
        bad[4..8].copy_from_slice(&invalid.to_be_bytes());
        assert!(parse(&bad, &ParseLimits::default()).is_err());
    }
    assert!(parse(&fixture(3, root(2)), &ParseLimits::default()).is_err());
}

#[test]
fn axiom_rejects_duplicate_sections_bad_indices_and_resource_limits() {
    let mut duplicate = root(2);
    if let Value::Compound(root) = &mut duplicate {
        root.insert(
            "BlockRegion".into(),
            Value::List(vec![section(2), section(2)]),
        );
    }
    assert!(
        parse(&fixture(2, duplicate), &ParseLimits::default())
            .err()
            .unwrap()
            .to_string()
            .contains("duplicate")
    );
    let bytes = fixture(2, root(2));
    for limits in [
        ParseLimits {
            max_input_bytes: bytes.len() - 1,
            ..ParseLimits::default()
        },
        ParseLimits {
            max_decompressed_bytes: 100,
            ..ParseLimits::default()
        },
        ParseLimits {
            max_volume: 4095,
            ..ParseLimits::default()
        },
        ParseLimits {
            max_blocks: 5,
            ..ParseLimits::default()
        },
        ParseLimits {
            max_dimension: 15,
            ..ParseLimits::default()
        },
        ParseLimits {
            max_palette_entries: 18,
            ..ParseLimits::default()
        },
    ] {
        assert!(parse(&bytes, &limits).is_err());
    }
}

fn map(value: &Value) -> &HashMap<String, Value> {
    match value {
        Value::Compound(value) => value,
        _ => panic!("expected compound"),
    }
}
fn values(value: &Value) -> &[Value] {
    match value {
        Value::List(value) => value,
        _ => panic!("expected list"),
    }
}
// Decode the envelope/NBT independently of our Axiom parser, including every
// padded palette index, so a writer+reader bug cannot cancel itself out.
fn wire(bytes: &[u8]) -> (Value, Value) {
    assert_eq!(&bytes[..4], &0x0AE5BB36u32.to_be_bytes());
    let mut input = &bytes[4..];
    let mut part = || {
        let size = i32::from_be_bytes(input[..4].try_into().unwrap()) as usize;
        let value = &input[4..4 + size];
        input = &input[4 + size..];
        value
    };
    let header = fastnbt::from_bytes(part()).unwrap();
    assert!(part().is_empty());
    let mut body = Vec::new();
    flate2::read::GzDecoder::new(part())
        .read_to_end(&mut body)
        .unwrap();
    assert!(input.is_empty());
    (header, fastnbt::from_bytes(&body).unwrap())
}
fn schematic(
    size: [i32; 3],
    blocks: impl IntoIterator<Item = ([i32; 3], String)>,
) -> SchematicData {
    let mut list = BlockStatePosList::default();
    for ([x, y, z], name) in blocks {
        list.add(
            BlockPos { x, y, z },
            Arc::new(BlockData {
                id: BlockId {
                    name: Arc::from(name),
                },
                properties: BTreeMap::new(),
            }),
        );
    }
    SchematicData::new(
        list,
        TileEntitiesList::new(),
        EntitiesList::new(),
        Size {
            width: size[0],
            height: size[1],
            length: size[2],
        },
    )
}

#[test]
fn axiom_export_preserves_air_margins_and_marks_only_section_padding_unselected() {
    let source = schematic(
        [33, 18, 17],
        [
            ([1, 2, 3], "minecraft:stone".into()),
            ([32, 17, 16], "minecraft:chest".into()),
        ],
    );
    let bytes = encode(&source, 3953, "").unwrap();
    let (header, body) = wire(&bytes);
    assert_eq!(map(&header)["Version"], Value::Int(2));
    assert_eq!(map(&header)["BlockCount"], Value::Int(2));
    assert_eq!(map(&header)["ContainsAir"], Value::Byte(1));
    assert_eq!(map(&body)["DataVersion"], Value::Int(3953));
    let regions = values(&map(&body)["BlockRegion"]);
    assert_eq!(regions.len(), 12);
    let mut selected = 0;
    let mut solid = Vec::new();
    for section in regions {
        let section = map(section);
        let coord = ["X", "Y", "Z"].map(|k| match section[k] {
            Value::Int(n) => n,
            _ => unreachable!(),
        });
        let states = map(&section["BlockStates"]);
        let palette = values(&states["palette"]);
        let bits = (usize::BITS - (palette.len() - 1).leading_zeros()).max(4) as usize;
        for i in 0..4096 {
            let id = if palette.len() == 1 {
                0
            } else {
                let Value::LongArray(words) = &states["data"] else {
                    panic!("missing words")
                };
                ((words[i / (64 / bits)] as u64 >> (i % (64 / bits) * bits)) & ((1 << bits) - 1))
                    as usize
            };
            let Value::String(name) = &map(&palette[id])["Name"] else {
                unreachable!()
            };
            let position = [
                coord[0] * 16 + (i & 15) as i32,
                coord[1] * 16 + (i >> 8) as i32,
                coord[2] * 16 + ((i >> 4) & 15) as i32,
            ];
            let inside = position[0] < 33 && position[1] < 18 && position[2] < 17;
            assert_eq!(name == "minecraft:void_air", !inside, "{position:?}");
            if inside {
                selected += 1;
            }
            if !matches!(name.as_str(), "minecraft:air" | "minecraft:void_air") {
                solid.push((position, name.clone()));
            }
        }
    }
    assert_eq!(selected, 33 * 18 * 17);
    solid.sort();
    assert_eq!(
        solid,
        vec![
            ([1, 2, 3], "minecraft:stone".into()),
            ([32, 17, 16], "minecraft:chest".into())
        ]
    );
    let result = parse(&bytes, &ParseLimits::default()).unwrap();
    assert_eq!(result.0.size, source.size);
    assert_eq!(result.1, Some(3953));
}

#[test]
fn axiom_export_all_4096_states_fit_a_local_palette_with_padded_words() {
    let source = schematic(
        [16; 3],
        (0..4096).map(|i| {
            (
                [i & 15, i >> 8, (i >> 4) & 15],
                format!("example:state_{i}"),
            )
        }),
    );
    let bytes = encode(&source, 3465, "").unwrap();
    let (header, body) = wire(&bytes);
    assert_eq!(map(&header)["ContainsAir"], Value::Byte(0));
    let section = map(&values(&map(&body)["BlockRegion"])[0]);
    let states = map(&section["BlockStates"]);
    let palette = values(&states["palette"]);
    assert_eq!(palette.len(), 4096);
    let Value::LongArray(words) = &states["data"] else {
        panic!("missing words")
    };
    assert_eq!(words.len(), 820); // five 12-bit entries per long, four unused high bits
    for i in 0..4096 {
        let id = ((words[i / 5] as u64 >> (i % 5 * 12)) & 4095) as usize;
        assert_eq!(
            map(&palette[id])["Name"],
            Value::String(format!("example:state_{i}"))
        );
    }
    assert_eq!(
        parse(&bytes, &ParseLimits::default())
            .unwrap()
            .0
            .blocks
            .elements
            .len(),
        4096
    );
}

#[test]
fn axiom_export_rebases_block_entities_hanging_entities_and_passengers_together() {
    let mut source = schematic(
        [16; 3],
        [
            ([-17, 8, -33], "minecraft:chest".into()),
            ([-2, 23, -18], "minecraft:stone".into()),
        ],
    );
    source.tile_entities_list = TileEntitiesList::from_nbt_we(
        &[c([
            ("Id", Value::String("minecraft:chest".into())),
            (
                "Pos",
                Value::IntArray(fastnbt::IntArray::new(vec![-17, 8, -33])),
            ),
            ("Data", c([("CustomName", Value::String("kept".into()))])),
        ])],
        3,
    )
    .unwrap();
    let position =
        |x, y, z| Value::List(vec![Value::Double(x), Value::Double(y), Value::Double(z)]);
    source.entities_list = EntitiesList::from_nbt(
        &[c([
            ("id", Value::String("minecraft:armor_stand".into())),
            ("Pos", position(-16.5, 9.25, -32.25)),
            ("TileX", Value::Int(-17)),
            ("TileY", Value::Int(9)),
            ("TileZ", Value::Int(-33)),
            (
                "Passengers",
                Value::List(vec![c([
                    ("id", Value::String("minecraft:pig".into())),
                    ("Pos", position(-16.5, 10.25, -32.25)),
                ])]),
            ),
        ])],
        2,
    )
    .unwrap();
    let bytes = encode(&source, 3465, "").unwrap();
    let (_, body) = wire(&bytes);
    let tile = map(&values(&map(&body)["BlockEntities"])[0]);
    for key in ["x", "y", "z"] {
        assert_eq!(tile[key], Value::Int(0));
    }
    assert_eq!(tile["id"], Value::String("minecraft:chest".into()));
    assert_eq!(tile["CustomName"], Value::String("kept".into()));
    assert!(!tile.contains_key("Data"));
    let entity = map(&values(&map(&body)["Entities"])[0]);
    assert_eq!(entity["Pos"], position(0.5, 1.25, 0.75));
    assert_eq!(entity["TileX"], Value::Int(0));
    assert_eq!(entity["TileY"], Value::Int(1));
    assert_eq!(entity["TileZ"], Value::Int(0));
    assert_eq!(
        map(&values(&entity["Passengers"])[0])["Pos"],
        position(0.5, 2.25, 0.75)
    );
    assert_eq!(
        parse(&bytes, &ParseLimits::default())
            .unwrap()
            .0
            .entities_list
            .elements
            .len(),
        1
    );
}

#[test]
fn axiom_export_empty_structure_and_invalid_inputs_are_bounded() {
    let empty = schematic([32, 16, 17], []);
    let bytes = encode(&empty, 3465, "").unwrap();
    let (_, body) = wire(&bytes);
    let first = map(&values(&map(&body)["BlockRegion"])[0]);
    assert!(!map(&first["BlockStates"]).contains_key("data"));
    let result = parse(&bytes, &ParseLimits::default()).unwrap();
    assert_eq!(result.0.size, empty.size);
    assert_eq!(result.0.blocks.elements.len(), 0);
    assert!(encode(&schematic([i32::MAX, 2, 2], []), 3465, "").is_err());
    assert!(encode(&empty, -1, "").is_err());
    for name in ["minecraft:void_air", "minecraft:stone"] {
        let blocks = if name.ends_with("void_air") {
            vec![([0; 3], name.into())]
        } else {
            vec![([0; 3], name.into()), ([0; 3], name.into())]
        };
        assert!(encode(&schematic([1; 3], blocks), 3465, "").is_err());
    }
}
