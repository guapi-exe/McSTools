// Adapted from new_mcs / mcs-core by MCSTools contributors (AGPL-3.0-only).
//! Bounded Axiom .bp reader (header versions 0/1/2) and v2 writer.
//!
//! Wire format verified against Moulberry/AxiomPaperPlugin, commit
//! 69c1b0a2fff6999dddacfe945c33eccf66877b8d, BlueprintIo/BlueprintHeader.
//! Sections use Minecraft's padded paletted-container storage, NOT Litematica's
//! continuous bit stream. The original upload retains its author/tags/thumbnail;
//! conversion exports structure data, not Axiom browser metadata.
use crate::utils::block_state_pos_list::{BlockData, BlockId, BlockPos, BlockStatePosList};
use crate::utils::entities::EntitiesList;
use crate::utils::nbt_scan;
use crate::utils::tile_entities::TileEntitiesList;
use crate::utils::{
    parse_limits::ParseLimits,
    schematic_data::{SchematicData, Size},
};
use anyhow::{Context, Result, bail, ensure};
use fastnbt::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

type Compound = HashMap<String, Value>;
const MAGIC: [u8; 4] = 0x0AE5BB36u32.to_be_bytes();
const SECTION_VOLUME: usize = 4096;

mod writer;
pub use writer::encode;

#[cfg(test)]
mod tests;

fn compound(value: &Value) -> Result<&Compound> {
    match value {
        Value::Compound(value) => Ok(value),
        _ => bail!("Axiom: expected NBT compound"),
    }
}

fn int(root: &Compound, key: &str) -> Result<i32> {
    match root.get(key) {
        Some(Value::Byte(value)) => Ok(i32::from(*value)),
        Some(Value::Short(value)) => Ok(i32::from(*value)),
        Some(Value::Int(value)) => Ok(*value),
        Some(Value::Long(value)) => {
            i32::try_from(*value).with_context(|| format!("Axiom: integer {key} outside i32 range"))
        }
        _ => bail!("Axiom: missing or invalid integer {key}"),
    }
}

fn list<'a>(root: &'a Compound, key: &str) -> Result<&'a [Value]> {
    match root.get(key) {
        Some(Value::List(value)) => Ok(value),
        _ => bail!("Axiom: missing or invalid list {key}"),
    }
}

fn section<'a>(input: &mut &'a [u8], maximum: usize, label: &str) -> Result<&'a [u8]> {
    ensure!(input.len() >= 4, "Axiom: truncated {label} length");
    let length = i32::from_be_bytes(input[..4].try_into().unwrap());
    ensure!(
        length >= 0 && length as usize <= maximum,
        "Axiom: invalid {label} length {length}"
    );
    let length = length as usize;
    *input = &input[4..];
    ensure!(input.len() >= length, "Axiom: truncated {label}");
    let (data, rest) = input.split_at(length);
    *input = rest;
    Ok(data)
}

struct Envelope<'a> {
    version: i32,
    header: Value,
    prefix: &'a [u8],
    compressed: &'a [u8],
}

fn envelope<'a>(data: &'a [u8], limits: &ParseLimits) -> Result<Envelope<'a>> {
    limits.validate_input(data.len())?;
    ensure!(
        data.starts_with(&MAGIC),
        "Axiom: invalid .bp magic; this is not an Axiom blueprint"
    );
    let mut input = &data[4..];
    let header = section(
        &mut input,
        limits.max_decompressed_bytes.min(1024 * 1024),
        "header",
    )?;
    let header_value: Value = nbt_scan::read_raw_java_nbt(header, limits)?;
    let header = compound(&header_value)?;
    let version = if header.contains_key("Version") {
        int(header, "Version")?
    } else {
        0
    };
    ensure!(
        (0..=2).contains(&version),
        "Axiom: unsupported blueprint header version {version}; supported versions are 0, 1 and 2"
    );
    // Never trust/allocate/decode an embedded image merely to open a structure.
    let _thumbnail = section(
        &mut input,
        limits.max_input_bytes.min(16 * 1024 * 1024),
        "thumbnail",
    )?;
    let prefix = &data[..data.len() - input.len()];
    let compressed = section(&mut input, limits.max_input_bytes, "block data")?;
    ensure!(input.is_empty(), "Axiom: trailing bytes after block data");
    Ok(Envelope {
        version,
        header: header_value,
        prefix,
        compressed,
    })
}

pub fn read_body(data: &[u8], limits: &ParseLimits) -> Result<Value> {
    Ok(nbt_scan::read_gzip_java_nbt(
        envelope(data, limits)?.compressed,
        limits,
    )?)
}

pub fn metadata(data: &[u8], limits: &ParseLimits) -> Result<(String, String)> {
    let envelope = envelope(data, limits)?;
    let header = compound(&envelope.header)?;
    let text = |key| {
        header
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_owned()
    };
    Ok((text("Name"), text("Author")))
}

/// Change only the body of an existing .bp. Preserve its exact header,
/// version, thumbnail and any unknown browser metadata across edits.
pub fn replace_body(original: &[u8], body: Value) -> Result<Vec<u8>> {
    use flate2::{Compression, write::GzEncoder};
    let limits = ParseLimits::default();
    let envelope = envelope(original, &limits)?;
    let mut bytes = envelope.prefix.to_vec();
    let offset = bytes.len();
    bytes.extend_from_slice(&[0; 4]);
    let mut gzip = GzEncoder::new(bytes, Compression::default());
    fastnbt::to_writer(&mut gzip, &body)?;
    let mut bytes = gzip.finish()?;
    drop(body);
    limits.validate_input(bytes.len())?;
    let body_len = i32::try_from(bytes.len() - offset - 4)?;
    bytes[offset..offset + 4].copy_from_slice(&body_len.to_be_bytes());
    parse(&bytes, &limits)?;
    Ok(bytes)
}

pub fn parse(data: &[u8], limits: &ParseLimits) -> Result<(SchematicData, Option<i32>)> {
    let envelope = envelope(data, limits)?;
    let root = nbt_scan::read_gzip_java_nbt(envelope.compressed, limits)?;
    decode(root, envelope.version, limits)
}

fn decode(
    mut root: Value,
    version: i32,
    limits: &ParseLimits,
) -> Result<(SchematicData, Option<i32>)> {
    if let Value::Compound(root) = &mut root {
        if root.contains_key("DataVersion") {
            let version = int(root, "DataVersion")?;
            if version > 0 {
                root.insert("DataVersion".into(), Value::Int(version));
            } else {
                root.remove("DataVersion");
            }
        }
    }
    let root = compound(&root)?;
    let source_version = int(root, "DataVersion").or_else(|_| int(root, "MinecraftDataVersion")).ok().filter(|v| *v > 0);
    let regions = list(root, "BlockRegion")?;
    let expanded = regions
        .len()
        .checked_mul(SECTION_VOLUME)
        .context("Axiom: section count overflow")?;
    limits.check("Axiom section cells", expanded, limits.max_volume)?;
    let sentinel = if version <= 1 {
        "minecraft:structure_void"
    } else {
        "minecraft:void_air"
    };
    let mut blocks = BlockStatePosList::default();
    let mut seen = HashSet::new();
    let mut states: HashMap<BlockData, Arc<BlockData>> = HashMap::new();
    let mut source_count = 0usize;
    let mut minimum = [i32::MAX; 3];
    let mut maximum = [i32::MIN; 3];

    for region in regions {
        let region = compound(region)?;
        let chunk = [int(region, "X")?, int(region, "Y")?, int(region, "Z")?];
        ensure!(seen.insert(chunk), "Axiom: duplicate block section");
        let mut origin = [0; 3];
        for axis in 0..3 {
            origin[axis] = chunk[axis]
                .checked_mul(16)
                .filter(|v| v.unsigned_abs() <= 30_000_000)
                .context("Axiom: section coordinate outside supported bounds")?;
        }
        let container = compound(
            region
                .get("BlockStates")
                .context("Axiom: missing BlockStates")?,
        )?;
        let raw_palette = list(container, "palette")?;
        ensure!(!raw_palette.is_empty(), "Axiom: empty section palette");
        limits.validate_palette_len(raw_palette.len())?;
        ensure!(
            raw_palette.len() <= SECTION_VOLUME,
            "Axiom: section palette exceeds 4096 states"
        );
        let mut palette = Vec::with_capacity(raw_palette.len());
        for raw in raw_palette {
            let raw = compound(raw)?;
            let name = raw
                .get("Name")
                .and_then(Value::as_str)
                .context("Axiom: palette state has no Name")?;
            ensure!(
                !name.is_empty() && name.len() <= 256,
                "Axiom: invalid block name"
            );
            let mut properties = BTreeMap::new();
            if let Some(raw) = raw.get("Properties") {
                for (key, value) in compound(raw)? {
                    let value = value
                        .as_str()
                        .context("Axiom: block property is not a string")?;
                    properties.insert(Arc::from(key.as_str()), Arc::from(value));
                }
            }
            let state = BlockData {
                id: BlockId {
                    name: Arc::from(name),
                },
                properties,
            };
            let state = states
                .entry(state.clone())
                .or_insert_with(|| Arc::new(state))
                .clone();
            limits.validate_palette_len(states.len())?;
            palette.push(state);
        }
        let bits = (usize::BITS - (palette.len() - 1).leading_zeros()).max(4) as usize;
        let per_long = 64 / bits;
        let packed = match container.get("data") {
            None if palette.len() == 1 => &[][..],
            Some(Value::LongArray(data)) => data.as_ref(),
            _ => bail!("Axiom: missing or invalid packed block states"),
        };
        if palette.len() > 1 {
            limits.validate_exact_len(
                "Axiom packed block states",
                packed.len(),
                SECTION_VOLUME.div_ceil(per_long),
            )?;
        } else {
            ensure!(
                packed.is_empty(),
                "Axiom: single-state section has unexpected packed data"
            );
        }
        let mask = (1u64 << bits) - 1;
        for index in 0..SECTION_VOLUME {
            let state_id = if palette.len() == 1 {
                0
            } else {
                ((packed[index / per_long] as u64 >> ((index % per_long) * bits)) & mask) as usize
            };
            let state = palette
                .get(state_id)
                .context("Axiom: block state index outside palette")?;
            if state.id.name.as_ref() == sentinel {
                continue;
            }
            let pos = [
                origin[0] + (index & 15) as i32,
                origin[1] + (index >> 8) as i32,
                origin[2] + ((index >> 4) & 15) as i32,
            ];
            for axis in 0..3 {
                minimum[axis] = minimum[axis].min(pos[axis]);
                maximum[axis] = maximum[axis].max(pos[axis]);
            }
            source_count += 1;
            if limits.should_retain_block(state) {
                limits.validate_block_count("Axiom retained blocks", blocks.elements.len() + 1)?;
                blocks.add_by_pos(pos[0], pos[1], pos[2], Arc::clone(state));
            }
        }
        if source_count > 0 {
            limits.validate_dimensions(
                maximum[0] - minimum[0] + 1,
                maximum[1] - minimum[1] + 1,
                maximum[2] - minimum[2] + 1,
            )?;
        }
    }
    // An all-empty clipboard is valid but still has a positive local frame.
    if source_count == 0 {
        minimum = [0; 3];
        maximum = [0; 3];
    }
    let dimensions = std::array::from_fn::<_, 3, _>(|axis| maximum[axis] - minimum[axis] + 1);
    limits.validate_dimensions(dimensions[0], dimensions[1], dimensions[2])?;
    for block in &mut blocks.elements {
        block.pos.x -= minimum[0];
        block.pos.y -= minimum[1];
        block.pos.z -= minimum[2];
    }

    let tile_list = if root.contains_key("BlockEntities") {
        list(root, "BlockEntities")?
    } else {
        &[]
    };
    limits.validate_block_count("Axiom block entities", tile_list.len())?;
    let mut tiles = TileEntitiesList::from_nbt_lm(tile_list, 2)?;
    let mut tile_positions = HashSet::new();
    for tile in &mut tiles.elements {
        let pos = [tile.pos.x, tile.pos.y, tile.pos.z];
        ensure!(
            tile_positions.insert(pos),
            "Axiom: duplicate block entity position"
        );
        ensure!(
            (0..3).all(|axis| pos[axis] >= minimum[axis] && pos[axis] <= maximum[axis]),
            "Axiom: block entity outside selected bounds"
        );
        tile.pos = BlockPos {
            x: pos[0] - minimum[0],
            y: pos[1] - minimum[1],
            z: pos[2] - minimum[2],
        };
        let Value::Compound(nbt) = &mut tile.nbt else {
            unreachable!()
        };
        for (key, value) in ["x", "y", "z"]
            .into_iter()
            .zip([tile.pos.x, tile.pos.y, tile.pos.z])
        {
            nbt.insert(key.into(), Value::Int(value));
        }
    }

    let entity_list = if root.contains_key("Entities") {
        list(root, "Entities")?
    } else {
        &[]
    };
    limits.validate_block_count("Axiom entities", entity_list.len())?;
    // Canonical structure wrappers keep entities usable in all existing Java
    // converters, including the Create writer, which expects original_type=1.
    let mut entities = Vec::with_capacity(entity_list.len());
    for raw in entity_list {
        let mut payload = raw.clone();
        rebase_entity(&mut payload, minimum, 0)?;
        let pos = list(compound(&payload)?, "Pos")?.to_vec();
        let block_pos = pos
            .iter()
            .map(|v| match v {
                Value::Double(n) => Value::Int(n.floor() as i32),
                _ => unreachable!(),
            })
            .collect();
        entities.push(Value::Compound(
            [
                ("pos".into(), Value::List(pos)),
                ("blockPos".into(), Value::List(block_pos)),
                ("nbt".into(), payload),
            ]
            .into(),
        ));
    }
    let schematic = SchematicData::new(
        blocks,
        tiles,
        EntitiesList::from_nbt(&entities, 1)?,
        Size {
            width: dimensions[0],
            height: dimensions[1],
            length: dimensions[2],
        },
    );
    Ok((schematic, source_version))
}

fn rebase_entity(value: &mut Value, origin: [i32; 3], depth: usize) -> Result<()> {
    ensure!(depth <= 32, "Axiom: entity passenger nesting exceeds limit");
    let Value::Compound(root) = value else {
        bail!("Axiom: entity is not a compound")
    };
    let Some(Value::List(pos)) = root.get_mut("Pos") else {
        bail!("Axiom: entity has no Pos")
    };
    ensure!(
        pos.len() == 3,
        "Axiom: entity Pos requires three coordinates"
    );
    for (value, delta) in pos.iter_mut().zip(origin) {
        let number = match value {
            Value::Double(n) => *n,
            Value::Float(n) => f64::from(*n),
            _ => bail!("Axiom: invalid entity coordinate"),
        };
        ensure!(
            number.is_finite() && number.abs() <= 30_000_000.0,
            "Axiom: invalid entity coordinate"
        );
        *value = Value::Double(number - f64::from(delta));
    }
    for (key, delta) in ["TileX", "TileY", "TileZ"].into_iter().zip(origin) {
        if let Some(Value::Int(v)) = root.get_mut(key) {
            *v = v
                .checked_sub(delta)
                .context("Axiom: hanging entity coordinate overflow")?;
        }
    }
    if let Some(Value::List(passengers)) = root.get_mut("Passengers") {
        for passenger in passengers {
            rebase_entity(passenger, origin, depth + 1)?;
        }
    }
    Ok(())
}
