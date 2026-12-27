// Adapted from new_mcs / mcs-core by MCSTools contributors (AGPL-3.0-only).
//! Axiom v2 container writer. Stream one 16³ section at a time into gzip;
//! do not allocate a dense world or a second uncompressed NBT document.
use super::{MAGIC, SECTION_VOLUME, compound, rebase_entity};
use crate::litematica::to_lm_schematic::normalized_entity_payload;
use crate::utils::block_state_pos_list::{BlockData, BlockId, BlockPos, BlockStatePos};
use crate::utils::{
    parse_limits::ParseLimits,
    schematic_data::{SchematicData, Size},
};
use anyhow::{Context, Result, ensure};
use fastnbt::{LongArray, Value};
use flate2::{Compression, write::GzEncoder};
use serde::{Serialize, Serializer, ser::SerializeSeq};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{self, Write};
use std::sync::Arc;

#[derive(Serialize)]
#[serde(rename_all = "PascalCase")]
struct Header<'a> {
    version: i32,
    name: &'a str,
    author: &'a str,
    tags: Vec<String>,
    thumbnail_yaw: f32,
    thumbnail_pitch: f32,
    locked_thumbnail: bool,
    block_count: i32,
    contains_air: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "PascalCase")]
struct Body<'a> {
    data_version: i32,
    block_region: Sections<'a>,
    block_entities: Vec<Value>,
    entities: Vec<Value>,
}

struct Sections<'a> {
    origin: BlockPos,
    size: Size,
    dimensions: [i32; 3],
    blocks: BTreeMap<[i32; 3], Vec<&'a BlockStatePos>>,
}

#[derive(Serialize)]
struct Section {
    #[serde(rename = "X")]
    x: i32,
    #[serde(rename = "Y")]
    y: i32,
    #[serde(rename = "Z")]
    z: i32,
    #[serde(rename = "BlockStates")]
    block_states: States,
}

#[derive(Serialize)]
struct States {
    palette: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<LongArray>,
}

fn state_tag(block: &BlockData) -> Value {
    let mut tag = HashMap::from([("Name".into(), Value::String(block.id.name.to_string()))]);
    if !block.properties.is_empty() {
        tag.insert(
            "Properties".into(),
            Value::Compound(
                block
                    .properties
                    .iter()
                    .map(|(k, v)| (k.to_string(), Value::String(v.to_string())))
                    .collect(),
            ),
        );
    }
    Value::Compound(tag)
}

impl Sections<'_> {
    fn section(&self, pos: [i32; 3], air: &BlockData, void: &BlockData) -> Section {
        let entries = self.blocks.get(&pos).map(Vec::as_slice).unwrap_or_default();
        let extent = [self.size.width, self.size.height, self.size.length];
        let inside = std::array::from_fn::<_, 3, _>(|axis| (extent[axis] - pos[axis] * 16).min(16));
        let states = if entries.is_empty() && inside == [16; 3] {
            // Large empty interiors cost only a single palette entry per section.
            States {
                palette: vec![state_tag(air)],
                data: None,
            }
        } else {
            let mut cells: [Option<&BlockData>; SECTION_VOLUME] = [None; SECTION_VOLUME];
            for block in entries {
                let x = (block.pos.x - self.origin.x) & 15;
                let y = (block.pos.y - self.origin.y) & 15;
                let z = (block.pos.z - self.origin.z) & 15;
                cells[((y << 8) | (z << 4) | x) as usize] = Some(&block.block);
            }
            let mut palette = Vec::new();
            let mut ids = HashMap::<&BlockData, u16>::new();
            let mut indices = [0u16; SECTION_VOLUME];
            for (index, cell) in cells.into_iter().enumerate() {
                let selected = (index & 15) < inside[0] as usize
                    && (index >> 8) < inside[1] as usize
                    && ((index >> 4) & 15) < inside[2] as usize;
                let block = cell.unwrap_or(if selected { air } else { void });
                let id = *ids.entry(block).or_insert_with(|| {
                    let id = palette.len() as u16;
                    palette.push(state_tag(block));
                    id
                });
                indices[index] = id;
            }
            // Build the palette from used cells only: a full 4096-state section
            // must not acquire unused air/void entries and overflow 12 bits.
            let data = if palette.len() == 1 {
                None
            } else {
                let bits = (usize::BITS - (palette.len() - 1).leading_zeros()).max(4) as usize;
                let per_word = 64 / bits;
                let mut words = vec![0i64; SECTION_VOLUME.div_ceil(per_word)];
                for (index, id) in indices.into_iter().enumerate() {
                    words[index / per_word] |=
                        (u64::from(id) << ((index % per_word) * bits)) as i64;
                }
                Some(LongArray::new(words))
            };
            States { palette, data }
        };
        Section {
            x: pos[0],
            y: pos[1],
            z: pos[2],
            block_states: states,
        }
    }
}

impl Serialize for Sections<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        let [nx, ny, nz] = self.dimensions;
        let mut sequence =
            serializer.serialize_seq(Some(nx as usize * ny as usize * nz as usize))?;
        let state = |name| BlockData {
            id: BlockId {
                name: Arc::from(name),
            },
            properties: BTreeMap::new(),
        };
        let air = state("minecraft:air");
        let void = state("minecraft:void_air");
        for y in 0..ny {
            for z in 0..nz {
                for x in 0..nx {
                    sequence.serialize_element(&self.section([x, y, z], &air, &void))?;
                }
            }
        }
        sequence.end()
    }
}

/// Bounds compressed AND uncompressed output before growing buffers further.
struct BudgetWriter<W> {
    inner: W,
    remaining: usize,
}

impl<W: Write> Write for BudgetWriter<W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > self.remaining {
            return Err(io::Error::other(
                "Axiom output exceeds the supported byte budget",
            ));
        }
        let count = self.inner.write(bytes)?;
        self.remaining -= count;
        Ok(count)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

/// Export the shared rectangular structure. Empty cells inside its bounds are
/// selected air; section padding outside is Axiom's unselected void-air sentinel.
/// Modded state ids/payloads are retained; the receiving game still needs those mods.
pub fn encode(schematic: &SchematicData, data_version: i32, name: &str) -> Result<Vec<u8>> {
    ensure!(
        data_version > 0,
        "Axiom requires a positive Java DataVersion"
    );
    let (origin, _, size) =
        crate::utils::conversion_bounds::conversion_bounds(&schematic.blocks, schematic.size)?;
    let limits = ParseLimits::default();
    limits.validate_dimensions(size.width, size.height, size.length)?;
    let dimensions = [size.width, size.height, size.length].map(|n| (n + 15) / 16);
    let section_count = dimensions.iter().map(|n| *n as usize).product::<usize>();
    limits.check(
        "Axiom section volume",
        section_count
            .checked_mul(SECTION_VOLUME)
            .context("Axiom: section count overflow")?,
        limits.max_volume,
    )?;
    let mut sections = Sections {
        origin,
        size,
        dimensions,
        blocks: BTreeMap::new(),
    };
    let mut block_count = 0i32;
    for block in &schematic.blocks.elements {
        ensure!(
            block.block.id.name.as_ref() != "minecraft:void_air",
            "Axiom v2 reserves minecraft:void_air for unselected cells; replace it with minecraft:air before export"
        );
        let pos = [
            (block.pos.x - origin.x) / 16,
            (block.pos.y - origin.y) / 16,
            (block.pos.z - origin.z) / 16,
        ];
        sections.blocks.entry(pos).or_default().push(block);
        if !matches!(
            block.block.id.name.as_ref(),
            "minecraft:air" | "minecraft:cave_air"
        ) {
            block_count = block_count
                .checked_add(1)
                .context("Axiom block count overflow")?;
        }
    }
    // Ambiguous overlapping records must not silently corrupt a section or its metadata.
    for entries in sections.blocks.values() {
        let mut occupied = [false; SECTION_VOLUME];
        for block in entries {
            let index = (((block.pos.y - origin.y) & 15) << 8
                | ((block.pos.z - origin.z) & 15) << 4
                | ((block.pos.x - origin.x) & 15)) as usize;
            ensure!(
                !occupied[index],
                "Axiom: duplicate block position; resolve overlapping regions before export"
            );
            occupied[index] = true;
        }
    }
    let mut tile_positions = HashSet::new();
    let mut block_entities = Vec::with_capacity(schematic.tile_entities_list.elements.len());
    for tile in &schematic.tile_entities_list.elements {
        let pos = [
            tile.pos.x.checked_sub(origin.x),
            tile.pos.y.checked_sub(origin.y),
            tile.pos.z.checked_sub(origin.z),
        ];
        let extent = [size.width, size.height, size.length];
        ensure!(
            (0..3).all(|axis| pos[axis].is_some_and(|p| p >= 0 && p < extent[axis])),
            "Axiom: block entity outside selected bounds"
        );
        let pos = pos.map(Option::unwrap);
        ensure!(
            tile_positions.insert(pos),
            "Axiom: duplicate block entity position"
        );
        let mut tag = normalized_entity_payload(compound(&tile.nbt)?);
        tag.remove("Pos");
        for (key, value) in ["x", "y", "z"].into_iter().zip(pos) {
            tag.insert(key.into(), Value::Int(value));
        }
        block_entities.push(Value::Compound(tag));
    }
    let mut entities = Vec::with_capacity(schematic.entities_list.elements.len());
    for entity in &schematic.entities_list.elements {
        let root = compound(&entity.nbt)?;
        let payload = if schematic.entities_list.original_type == 1 {
            root.get("nbt").map(compound).transpose()?.unwrap_or(root)
        } else {
            root
        };
        let mut tag = normalized_entity_payload(payload);
        // Create's outer local `pos` is authoritative; nested `Pos` may still
        // contain the world coordinates saved in the original entity payload.
        if let Some(pos) = root
            .get("Pos")
            .or_else(|| root.get("pos"))
            .or_else(|| payload.get("Pos"))
        {
            tag.insert("Pos".into(), pos.clone());
        }
        let mut tag = Value::Compound(tag);
        rebase_entity(&mut tag, [origin.x, origin.y, origin.z], 0)?;
        entities.push(tag);
    }
    let header = fastnbt::to_bytes(&Header {
        version: 2,
        name: if name.trim().is_empty() {
            "MCS Blueprint"
        } else {
            name.trim()
        },
        author: "",
        tags: Vec::new(),
        thumbnail_yaw: 135.0,
        thumbnail_pitch: 30.0,
        locked_thumbnail: false,
        block_count,
        contains_air: (block_count as i64)
            < i64::from(size.width) * i64::from(size.height) * i64::from(size.length),
    })?;
    let mut output = MAGIC.to_vec();
    output.extend_from_slice(&(header.len() as i32).to_be_bytes());
    output.extend_from_slice(&header);
    // No borrowed thumbnail/author attribution. Axiom may generate a fresh thumbnail.
    output.extend_from_slice(&0i32.to_be_bytes());
    let length_offset = output.len();
    output.extend_from_slice(&0i32.to_be_bytes());
    let body_offset = output.len();
    {
        let sink = BudgetWriter {
            inner: &mut output,
            remaining: limits.max_input_bytes - body_offset,
        };
        let mut gzip = BudgetWriter {
            inner: GzEncoder::new(sink, Compression::default()),
            remaining: limits.max_decompressed_bytes,
        };
        fastnbt::to_writer(
            &mut gzip,
            &Body {
                data_version,
                block_region: sections,
                block_entities,
                entities,
            },
        )
        .context("failed to encode Axiom block data")?;
        gzip.inner
            .finish()
            .context("failed to finish Axiom gzip stream")?;
    }
    let body_length =
        i32::try_from(output.len() - body_offset).context("Axiom body length overflow")?;
    output[length_offset..length_offset + 4].copy_from_slice(&body_length.to_be_bytes());
    Ok(output)
}
