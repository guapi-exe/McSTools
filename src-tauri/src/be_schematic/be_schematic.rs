use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use fastnbt::Value;
use fastnbt::Value::Compound;

use crate::be_schematic::bedrock_map::bedrock_map;
use crate::be_schematic::le_reader::read_nbt_le::load_nbt_le_with_limits;
use crate::be_schematic::neighbors;
use crate::utils::block_state_pos_list::{BlockData, BlockId, BlockPos, BlockStatePosList};
use crate::utils::entities::EntitiesList;
use crate::utils::extend_value::NbtExt;
use crate::utils::parse_limits::{ParseLimits, read_source_file};
use crate::utils::schematic_data::{SchematicData, SchematicError, Size};
use crate::utils::tile_entities::TileEntitiesList;

#[derive(Debug)]
pub struct BESchematic {
    pub nbt: Value,
}

impl BESchematic {
    /// 从文件构造
    pub fn new(file_path: &str) -> Result<Self, SchematicError> {
        Self::new_from_bytes(read_source_file(file_path)?)
    }

    /// 从字节数组构造
    pub fn new_from_bytes(data: impl AsRef<[u8]>) -> Result<Self, SchematicError> {
        Self::new_from_bytes_with_limits(data.as_ref(), &ParseLimits::default())
    }

    pub fn new_from_bytes_with_limits(
        data: &[u8],
        limits: &ParseLimits,
    ) -> Result<Self, SchematicError> {
        let nbt = load_nbt_le_with_limits(data, limits)?;
        let value = Compound(nbt);

        if matches!(value, Compound(_)) {
            Ok(Self { nbt: value })
        } else {
            Err(SchematicError::InvalidFormat("Root is not a Compound"))
        }
    }

    /// 获取格式版本
    pub fn get_format_version(&self) -> Result<i32, SchematicError> {
        let Compound(root) = &self.nbt else {
            return Err(SchematicError::InvalidFormat("Root is not a Compound"));
        };
        root.get_i32("format_version")
    }

    /// 获取结构尺寸
    pub fn get_size(&self) -> Result<Size, SchematicError> {
        let Compound(root) = &self.nbt else {
            return Err(SchematicError::InvalidFormat("Root is not a Compound"));
        };

        let value = root
            .get("size")
            .ok_or(SchematicError::InvalidFormat("Missing size"))?;
        let dims =
            numeric_array(value).ok_or(SchematicError::InvalidFormat("size must be 3 ints"))?;
        if dims.len() != 3 {
            return Err(SchematicError::InvalidFormat("size must be 3 ints"));
        }

        if dims.iter().any(|dimension| *dimension <= 0) {
            return Err(SchematicError::InvalidFormat(
                "size dimensions must be positive",
            ));
        }

        Ok(Size {
            width: dims[0],
            height: dims[1],
            length: dims[2],
        })
    }

    /// 获取结构 Compound
    pub fn get_structure(&self) -> Result<&HashMap<String, Value>, SchematicError> {
        let Compound(root) = &self.nbt else {
            return Err(SchematicError::InvalidFormat("Root is not a Compound"));
        };
        let Compound(structure) = root
            .get("structure")
            .ok_or(SchematicError::InvalidFormat("Missing structure field"))?
        else {
            return Err(SchematicError::InvalidFormat("structure must be Compound"));
        };
        Ok(structure)
    }

    /// 解析 Palette
    pub fn parse_block_palette(
        &self,
        structure: &HashMap<String, Value>,
    ) -> Result<Vec<Arc<BlockData>>, SchematicError> {
        let Value::Compound(palette_comp) = structure
            .get("palette")
            .ok_or(SchematicError::InvalidFormat("Missing palette"))?
        else {
            return Err(SchematicError::InvalidFormat("palette must be a Compound"));
        };

        let Value::Compound(default_comp) = palette_comp
            .get("default")
            .ok_or(SchematicError::InvalidFormat("Missing default palette"))?
        else {
            return Err(SchematicError::InvalidFormat(
                "default palette must be a Compound",
            ));
        };

        let Value::List(palette_list) = default_comp
            .get("block_palette")
            .ok_or(SchematicError::InvalidFormat("Missing block_palette"))?
        else {
            return Err(SchematicError::InvalidFormat(
                "block_palette must be a List",
            ));
        };

        ParseLimits::default().check(
            "palette entries",
            palette_list.len(),
            ParseLimits::default().max_palette_entries,
        )?;
        let mut palette = Vec::with_capacity(palette_list.len());
        for entry in palette_list {
            let block = Self::parse_palette_entry(entry)?;
            palette.push(Arc::new(block));
        }
        Ok(palette)
    }

    /// 解析单个 Palette entry
    fn parse_palette_entry(value: &Value) -> Result<BlockData, SchematicError> {
        let Compound(root) = value else {
            return Err(SchematicError::InvalidFormat(
                "block_palette entry must be Compound",
            ));
        };

        let name = root
            .get("name")
            .and_then(Value::as_str)
            .map(|name| {
                if name.contains(':') {
                    Arc::<str>::from(name)
                } else {
                    Arc::<str>::from(format!("minecraft:{name}"))
                }
            })
            .unwrap_or_else(|| Arc::from("minecraft:air"));

        let properties = Self::parse_block_states(root.get("states"));

        let bedrock_block = BlockData {
            id: BlockId { name },
            properties,
        };

        // .mcstructure stores Bedrock block states. Map them to Java block
        // states before they enter the unified SchematicData model.
        Ok(bedrock_map()
            .to_java(&bedrock_block)
            .map(|block| (*block).clone())
            .unwrap_or(bedrock_block))
    }

    /// 解析 Block states
    fn parse_block_states(states_value: Option<&Value>) -> BTreeMap<Arc<str>, Arc<str>> {
        let mut properties = BTreeMap::new();

        if let Some(Compound(prop_map)) = states_value {
            for (k, v) in prop_map {
                let value = match v {
                    Value::String(s) => s.clone(),
                    Value::Byte(b) => b.to_string(),
                    Value::Short(n) => n.to_string(),
                    Value::Int(n) => n.to_string(),
                    Value::Long(n) => n.to_string(),
                    Value::Float(n) => n.to_string(),
                    Value::Double(n) => n.to_string(),
                    // A few Bedrock producers encode boolean-like states as
                    // an unsigned byte, but preserving the numeric spelling
                    // here lets the B2J table match age_bit=0/1 exactly.
                    _ => continue,
                };
                properties.insert(
                    Arc::<str>::from(k.as_str()),
                    Arc::<str>::from(value.as_str()),
                );
            }
        }
        properties
    }

    /// 解析 block_indices，生成 SchematicData
    pub fn get_blocks_pos(&self) -> Result<SchematicData, SchematicError> {
        self.get_blocks_pos_with_limits(&ParseLimits {
            retain_air_blocks: true,
            ..ParseLimits::default()
        })
    }

    pub fn get_blocks_pos_with_limits(
        &self,
        limits: &ParseLimits,
    ) -> Result<SchematicData, SchematicError> {
        let structure = self.get_structure()?;
        let size = self.get_size()?;
        let volume = limits.validate_dimensions(size.width, size.height, size.length)?;
        let palette = self.parse_block_palette(structure)?;
        limits.check("palette entries", palette.len(), limits.max_palette_entries)?;
        let value = structure
            .get("block_indices")
            .ok_or(SchematicError::InvalidFormat("Missing block_indices"))?;
        let layers = match value {
            Value::List(layers) => layers.as_slice(),
            Value::IntArray(_) | Value::LongArray(_) => std::slice::from_ref(value),
            _ => {
                return Err(SchematicError::InvalidFormat(
                    "block_indices must be a List or IntArray",
                ));
            }
        };
        if layers.is_empty() || layers.len() > 2 {
            return Err(SchematicError::InvalidFormat(
                "block_indices requires one or two layers",
            ));
        }
        let primary = NumericArray::new(&layers[0])?;
        let secondary = layers.get(1).map(NumericArray::new).transpose()?;
        if primary.len() != volume
            || secondary
                .as_ref()
                .is_some_and(|layer| layer.len() != volume)
        {
            return Err(SchematicError::InvalidFormat(
                "block_indices layer length does not match size",
            ));
        }
        let mut blocks = BlockStatePosList::default();
        let kinds: Vec<_> = palette.iter().map(|b| neighbors::kind(b)).collect();
        let mut variants = neighbors::Variants::default();
        let mut wet_palette: Vec<Option<Arc<BlockData>>> = vec![None; palette.len()];
        // Merge both layers at the same index, before air compaction. This
        // preserves water-only cells without allocating a second block list or
        // a position hash table proportional to the entire structure.
        for index in 0..volume {
            let primary_id = primary.get(index)?;
            let secondary_id = secondary
                .as_ref()
                .map(|layer| layer.get(index))
                .transpose()?
                .unwrap_or(-1);
            let resolve = |id: i32| -> Result<Option<&Arc<BlockData>>, SchematicError> {
                if id == -1 {
                    return Ok(None);
                }
                let id = usize::try_from(id).map_err(|_| {
                    SchematicError::InvalidFormat("Invalid negative state_id in block_indices")
                })?;
                palette
                    .get(id)
                    .map(Some)
                    .ok_or(SchematicError::InvalidFormat(
                        "Invalid state_id in block_indices",
                    ))
            };
            let main = resolve(primary_id)?;
            let liquid = resolve(secondary_id)?.filter(|block| is_water_block(block));
            let merged = match (main, liquid) {
                (None, water) => water,
                (Some(block), Some(water)) if is_air_block(block) => Some(water),
                (Some(block), Some(_))
                    if !is_bubble_column(block) && supports_waterlogged(block) =>
                {
                    Some(
                        wet_palette[primary_id as usize]
                            .get_or_insert_with(|| with_waterlogged(block))
                            as &Arc<BlockData>,
                    )
                }
                (block, _) => block,
            };
            if let Some(block) = merged {
                let pos = Self::index_to_pos(index as i64, &size);
                let kind = kinds
                    .get(primary_id as usize)
                    .copied()
                    .unwrap_or(neighbors::Kind::Other);
                let block = if kind == neighbors::Kind::Other {
                    block
                } else {
                    // Look up neighbors from the original primary layer. Bounds are
                    // checked per axis so the last Z cell cannot wrap into the next row.
                    let nearby = |dir: usize, dy: i32| {
                        let (dx, dz) = neighbors::OFFSETS.get(dir).copied().unwrap_or((0, 0));
                        let (x, y, z) = (pos.x + dx, pos.y + dy, pos.z + dz);
                        if !(0..size.width).contains(&x)
                            || !(0..size.height).contains(&y)
                            || !(0..size.length).contains(&z)
                        {
                            return None;
                        }
                        let i = (x as usize * size.height as usize + y as usize)
                            * size.length as usize
                            + z as usize;
                        let id = primary.get(i).ok()?;
                        palette.get(id as usize).map(AsRef::as_ref)
                    };
                    variants.resolve(primary_id, block, kind, &nearby)
                };
                limits.push_block(&mut blocks, pos.x, pos.y, pos.z, block)?;
            }
        }
        let mut tile_entities = self.parse_block_position_data(structure, &size)?;
        restore_block_entities(&mut blocks, &mut tile_entities);
        let entities = structure
            .get("entities")
            .and_then(|value| match value {
                Value::List(entries) if !entries.is_empty() => Some(entries.as_slice()),
                _ => None,
            })
            .map(|entries| EntitiesList::from_nbt(entries, 5))
            .transpose()?
            .unwrap_or_default();
        Ok(SchematicData::new(blocks, tile_entities, entities, size))
    }

    fn parse_block_position_data(
        &self,
        structure: &HashMap<String, Value>,
        size: &Size,
    ) -> Result<TileEntitiesList, SchematicError> {
        let position_data = structure.get("block_position_data").or_else(|| {
            structure
                .get("palette")
                .and_then(|value| match value {
                    Value::Compound(palette) => palette.get("default"),
                    _ => None,
                })
                .and_then(|value| match value {
                    Value::Compound(default) => default.get("block_position_data"),
                    _ => None,
                })
        });

        let Some(Value::Compound(entries)) = position_data else {
            return Ok(TileEntitiesList::default());
        };

        let volume = (size.width as i64)
            .checked_mul(size.height as i64)
            .and_then(|value| value.checked_mul(size.length as i64))
            .ok_or(SchematicError::InvalidFormat(
                "block_position_data dimensions are too large",
            ))?;
        let mut ordered = entries
            .iter()
            .filter_map(|(key, value)| {
                let index = key.parse::<i64>().ok()?;
                Some((index, value))
            })
            .collect::<Vec<_>>();
        ordered.sort_by_key(|(index, _)| *index);

        let mut result = TileEntitiesList {
            original_type: 5,
            elements: Vec::new(),
        };
        for (index, value) in ordered {
            if !(0..volume).contains(&index) {
                return Err(SchematicError::InvalidFormat(
                    "block_position_data index is outside structure bounds",
                ));
            }
            let Value::Compound(entry) = value else {
                continue;
            };
            let nbt = entry
                .get("block_entity_data")
                .cloned()
                .or_else(|| entry.get("nbt").cloned())
                .or_else(|| {
                    entry
                        .contains_key("id")
                        .then(|| Value::Compound(entry.clone()))
                });
            let Some(nbt) = nbt else {
                continue;
            };
            result
                .elements
                .push(crate::utils::tile_entities::TileEntities {
                    pos: Self::index_to_pos(index, size),
                    nbt,
                });
        }
        Ok(result)
    }

    /// 一维索引 -> 三维坐标
    fn index_to_pos(index: i64, size: &Size) -> BlockPos {
        let length = i64::from(size.length);
        let height = i64::from(size.height);
        let z = index % length;
        let y = (index / length) % height;
        let x = index / (length * height);
        BlockPos {
            x: x as i32,
            y: y as i32,
            z: z as i32,
        }
    }
}

fn restore_block_entities(blocks: &mut BlockStatePosList, tiles: &mut TileEntitiesList) {
    let mut potted = HashMap::new();
    tiles.elements.retain_mut(|tile| {
        let Compound(tags) = &mut tile.nbt else {
            return true;
        };
        let Some(Value::String(id)) = tags.get_mut("id") else {
            return true;
        };
        match id.as_str() {
            "BlastFurnace" => *id = "minecraft:blast_furnace".into(),
            "Smoker" => *id = "minecraft:smoker".into(),
            "Furnace" => *id = "minecraft:furnace".into(),
            "Comparator" => *id = "minecraft:comparator".into(),
            "Bell" => *id = "minecraft:bell".into(),
            "FlowerPot" | "minecraft:flower_pot" => {
                // NumericArray iteration keeps XYZ order even with air compaction.
                let pos = tile.pos;
                let Ok(index) = blocks
                    .elements
                    .binary_search_by_key(&(pos.x, pos.y, pos.z), |r| (r.pos.x, r.pos.y, r.pos.z))
                else {
                    return true;
                };
                let target = &mut blocks.elements[index].block;
                if target.id.name.as_ref() != "minecraft:flower_pot" {
                    return true;
                }
                let Some(plant) = tags.get("PlantBlock") else {
                    return true;
                };
                let Ok(plant) = BESchematic::parse_palette_entry(plant) else {
                    return true;
                };
                let Some(name) = plant.id.name.strip_prefix("minecraft:") else {
                    return true;
                };
                let name = match name {
                    "azalea" => "azalea_bush",
                    "flowering_azalea" => "flowering_azalea_bush",
                    other => other,
                };
                let plant = potted.entry(plant.id.name.clone()).or_insert_with(|| {
                    let block = BlockData {
                        id: BlockId {
                            name: Arc::from(format!("minecraft:potted_{name}")),
                        },
                        properties: BTreeMap::new(),
                    };
                    bedrock_map()
                        .to_bedrock(&block)
                        .filter(|be| be.id.name.as_ref() == "minecraft:flower_pot")
                        .map(|_| Arc::new(block))
                });
                if let Some(plant) = plant {
                    *target = plant.clone();
                    // Known pots are ordinary Java blocks, not block entities.
                    return tags.keys().any(|key| {
                        !matches!(
                            key.as_str(),
                            "id" | "x" | "y" | "z" | "isMovable" | "PlantBlock"
                        )
                    });
                }
            }
            _ => {}
        }
        true
    });
}

fn numeric_value(value: &Value) -> Option<i32> {
    match value {
        Value::Byte(number) => Some(i32::from(*number)),
        Value::Short(number) => Some(i32::from(*number)),
        Value::Int(number) => Some(*number),
        Value::Long(number) => i32::try_from(*number).ok(),
        _ => None,
    }
}

fn is_air_block(block: &BlockData) -> bool {
    matches!(
        block.id.name.as_ref(),
        "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
    )
}

fn is_water_block(block: &BlockData) -> bool {
    matches!(
        block.id.name.as_ref(),
        "minecraft:water" | "minecraft:flowing_water"
    )
}

fn is_bubble_column(block: &BlockData) -> bool {
    block.id.name.as_ref() == "minecraft:bubble_column"
}

fn supports_waterlogged(block: &BlockData) -> bool {
    block.properties.contains_key("waterlogged")
        || bedrock_map().java_supports_property(block.id.name.as_ref(), "waterlogged")
}

fn with_waterlogged(block: &Arc<BlockData>) -> Arc<BlockData> {
    if block
        .properties
        .get("waterlogged")
        .is_some_and(|value| value.as_ref() == "true")
    {
        return Arc::clone(block);
    }

    let mut waterlogged = (**block).clone();
    waterlogged
        .properties
        .insert(Arc::from("waterlogged"), Arc::from("true"));
    Arc::new(waterlogged)
}

enum NumericArray<'a> {
    List(&'a [Value]),
    Int(&'a [i32]),
    Long(&'a [i64]),
}

impl<'a> NumericArray<'a> {
    fn new(value: &'a Value) -> Result<Self, SchematicError> {
        match value {
            Value::List(values) => Ok(Self::List(values)),
            Value::IntArray(values) => Ok(Self::Int(values)),
            Value::LongArray(values) => Ok(Self::Long(values)),
            _ => Err(SchematicError::InvalidFormat(
                "block_indices layer must contain ints",
            )),
        }
    }
    fn len(&self) -> usize {
        match self {
            Self::List(v) => v.len(),
            Self::Int(v) => v.len(),
            Self::Long(v) => v.len(),
        }
    }
    fn get(&self, index: usize) -> Result<i32, SchematicError> {
        match self {
            Self::List(v) => v.get(index).and_then(numeric_value),
            Self::Int(v) => v.get(index).copied(),
            Self::Long(v) => v.get(index).and_then(|v| i32::try_from(*v).ok()),
        }
        .ok_or(SchematicError::InvalidFormat(
            "block_indices layer must contain i32 values",
        ))
    }
}

fn numeric_array(value: &Value) -> Option<Vec<i32>> {
    match value {
        Value::List(values) => values.iter().map(numeric_value).collect(),
        Value::IntArray(values) => Some(values.to_vec()),
        Value::LongArray(values) => values
            .iter()
            .map(|number| i32::try_from(*number).ok())
            .collect(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::be_schematic::to_be_schematic::ToBESchematic;

    #[test]
    fn parses_and_reencodes_bundled_mcstructure_fixture() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/schematic/33bf0e6b-b613-4ec2-9082-34fb3a16c617.mcstructure"
        );
        let bytes = std::fs::read(path).expect("bundled mcstructure fixture");
        let source = BESchematic::new_from_bytes(bytes).expect("read mcstructure fixture");
        let data = source.get_blocks_pos().expect("decode mcstructure fixture");

        assert!(data.size.width > 0);
        assert!(data.size.height > 0);
        assert!(data.size.length > 0);
        assert!(!data.blocks.elements.is_empty());

        let encoded = ToBESchematic::new(&data)
            .expect("build mcstructure writer")
            .to_be_value()
            .expect("encode mcstructure fixture");
        let Some(Value::Compound(structure)) = encoded.get("structure") else {
            panic!("encoded structure should be a compound");
        };
        let Some(Value::List(block_indices)) = structure.get("block_indices") else {
            panic!("encoded block_indices should be a list");
        };
        assert_eq!(block_indices.len(), 2);
    }

    #[test]
    fn lets_liquid_layer_fill_primary_air_but_not_solid_blocks() {
        fn palette_entry(name: &str, states: &[(&str, Value)]) -> Value {
            let mut entry = HashMap::new();
            entry.insert("name".to_string(), Value::String(name.to_string()));
            if !states.is_empty() {
                entry.insert(
                    "states".to_string(),
                    Value::Compound(
                        states
                            .iter()
                            .map(|(key, value)| ((*key).to_string(), value.clone()))
                            .collect(),
                    ),
                );
            }
            Value::Compound(entry)
        }

        let block_palette = Value::List(vec![
            palette_entry("minecraft:air", &[]),
            palette_entry("minecraft:water", &[("liquid_depth", Value::Int(0))]),
            palette_entry(
                "minecraft:stone",
                &[("stone_type", Value::String("stone".into()))],
            ),
            palette_entry(
                "minecraft:oak_stairs",
                &[
                    ("upside_down_bit", Value::Byte(0)),
                    ("weirdo_direction", Value::Int(3)),
                ],
            ),
            palette_entry("minecraft:bubble_column", &[("drag_down", Value::Byte(1))]),
            palette_entry("minecraft:lava", &[("liquid_depth", Value::Int(0))]),
            palette_entry("minecraft:structure_void", &[]),
        ]);
        let default_palette = Value::Compound(
            [("block_palette".to_string(), block_palette)]
                .into_iter()
                .collect(),
        );
        let palette = Value::Compound(
            [("default".to_string(), default_palette)]
                .into_iter()
                .collect(),
        );
        let air_over_water = Value::List(vec![
            Value::List(vec![Value::Int(0)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let stone_over_water = Value::List(vec![
            Value::List(vec![Value::Int(2)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let stairs_over_water = Value::List(vec![
            Value::List(vec![Value::Int(3)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let air_over_bubble_column = Value::List(vec![
            Value::List(vec![Value::Int(0)]),
            Value::List(vec![Value::Int(4)]),
        ]);
        let bubble_column_over_water = Value::List(vec![
            Value::List(vec![Value::Int(4)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let water_over_water = Value::List(vec![
            Value::List(vec![Value::Int(1)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let lava_over_water = Value::List(vec![
            Value::List(vec![Value::Int(5)]),
            Value::List(vec![Value::Int(1)]),
        ]);
        let structure_void_over_water = Value::List(vec![
            Value::List(vec![Value::Int(6)]),
            Value::List(vec![Value::Int(1)]),
        ]);

        for (indices, expected_name, expected_waterlogged, expected_drag) in [
            (air_over_water, "minecraft:water", false, false),
            (stone_over_water, "minecraft:stone", false, false),
            (stairs_over_water, "minecraft:oak_stairs", true, false),
            (air_over_bubble_column, "minecraft:air", false, false),
            (
                bubble_column_over_water,
                "minecraft:bubble_column",
                false,
                true,
            ),
            (water_over_water, "minecraft:water", false, false),
            (lava_over_water, "minecraft:lava", false, false),
            (
                structure_void_over_water,
                "minecraft:structure_void",
                false,
                false,
            ),
        ] {
            let structure = Value::Compound(
                [
                    ("palette".to_string(), palette.clone()),
                    ("block_indices".to_string(), indices),
                ]
                .into_iter()
                .collect(),
            );
            let root = [
                (
                    "size".to_string(),
                    Value::List(vec![Value::Int(1), Value::Int(1), Value::Int(1)]),
                ),
                ("structure".to_string(), structure),
            ]
            .into_iter()
            .collect();
            let data = BESchematic {
                nbt: Compound(root),
            }
            .get_blocks_pos()
            .expect("parse layer fixture");
            let block = &data.blocks.elements[0].block;
            assert_eq!(block.id.name.as_ref(), expected_name);
            assert_eq!(
                block.properties.get("waterlogged").map(AsRef::as_ref),
                expected_waterlogged.then_some("true")
            );
            assert_eq!(
                block.properties.get("drag").map(AsRef::as_ref),
                expected_drag.then_some("true")
            );
        }
    }

    #[test]
    fn ignores_secondary_bubble_columns_without_manufacturing_a_block() {
        fn palette_entry(name: &str) -> Value {
            Value::Compound(
                [("name".to_string(), Value::String(name.to_string()))]
                    .into_iter()
                    .collect(),
            )
        }

        let palette = Value::Compound(
            [(
                "default".to_string(),
                Value::Compound(
                    [(
                        "block_palette".to_string(),
                        Value::List(vec![
                            palette_entry("minecraft:air"),
                            palette_entry("minecraft:bubble_column"),
                        ]),
                    )]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let structure = Value::Compound(
            [
                ("palette".to_string(), palette),
                (
                    "block_indices".to_string(),
                    Value::List(vec![
                        Value::List(vec![Value::Int(-1), Value::Int(0)]),
                        Value::List(vec![Value::Int(1), Value::Int(1)]),
                    ]),
                ),
            ]
            .into_iter()
            .collect(),
        );
        let root = [
            (
                "size".to_string(),
                Value::List(vec![Value::Int(2), Value::Int(1), Value::Int(1)]),
            ),
            ("structure".to_string(), structure),
        ]
        .into_iter()
        .collect();

        let data = BESchematic {
            nbt: Compound(root),
        }
        .get_blocks_pos()
        .expect("parse bubble layer fixture");

        assert_eq!(data.blocks.elements.len(), 1);
        assert_eq!(data.blocks.elements[0].pos, BlockPos { x: 1, y: 0, z: 0 });
        assert_eq!(
            data.blocks.elements[0].block.id.name.as_ref(),
            "minecraft:air"
        );
    }

    #[test]
    fn preserves_water_from_secondary_layer_when_primary_is_empty() {
        fn palette_entry(name: &str) -> Value {
            Value::Compound(
                [("name".to_string(), Value::String(name.to_string()))]
                    .into_iter()
                    .collect(),
            )
        }

        let palette = Value::Compound(
            [(
                "default".to_string(),
                Value::Compound(
                    [(
                        "block_palette".to_string(),
                        Value::List(vec![palette_entry("minecraft:water")]),
                    )]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let structure = Value::Compound(
            [
                ("palette".to_string(), palette),
                (
                    "block_indices".to_string(),
                    Value::List(vec![
                        Value::List(vec![Value::Int(-1)]),
                        Value::List(vec![Value::Int(0)]),
                    ]),
                ),
            ]
            .into_iter()
            .collect(),
        );
        let root = [
            (
                "size".to_string(),
                Value::List(vec![Value::Int(1), Value::Int(1), Value::Int(1)]),
            ),
            ("structure".to_string(), structure),
        ]
        .into_iter()
        .collect();

        let data = BESchematic {
            nbt: Compound(root),
        }
        .get_blocks_pos()
        .expect("parse secondary water fixture");

        assert_eq!(data.blocks.elements.len(), 1);
        assert_eq!(
            data.blocks.elements[0].block.id.name.as_ref(),
            "minecraft:water"
        );
    }

    #[test]
    fn keeps_an_empty_structure_empty_instead_of_inserting_air() {
        let palette = Value::Compound(
            [(
                "default".to_string(),
                Value::Compound(
                    [(
                        "block_palette".to_string(),
                        Value::List(vec![Value::Compound(
                            [(
                                "name".to_string(),
                                Value::String("minecraft:air".to_string()),
                            )]
                            .into_iter()
                            .collect(),
                        )]),
                    )]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let structure = Value::Compound(
            [
                ("palette".to_string(), palette),
                (
                    "block_indices".to_string(),
                    Value::List(vec![
                        Value::List(vec![Value::Int(-1)]),
                        Value::List(vec![Value::Int(-1)]),
                    ]),
                ),
            ]
            .into_iter()
            .collect(),
        );
        let root = [
            (
                "size".to_string(),
                Value::List(vec![Value::Int(1), Value::Int(1), Value::Int(1)]),
            ),
            ("structure".to_string(), structure),
        ]
        .into_iter()
        .collect();

        let data = BESchematic {
            nbt: Compound(root),
        }
        .get_blocks_pos()
        .expect("parse empty structure");

        assert!(data.blocks.elements.is_empty());
    }

    #[test]
    fn ignores_non_water_secondary_states_instead_of_replacing_primary_blocks() {
        fn palette_entry(name: &str) -> Value {
            Value::Compound(
                [("name".to_string(), Value::String(name.to_string()))]
                    .into_iter()
                    .collect(),
            )
        }

        let palette = Value::Compound(
            [(
                "default".to_string(),
                Value::Compound(
                    [(
                        "block_palette".to_string(),
                        Value::List(vec![
                            palette_entry("minecraft:air"),
                            palette_entry("minecraft:stone"),
                            palette_entry("minecraft:lava"),
                        ]),
                    )]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let structure = Value::Compound(
            [
                ("palette".to_string(), palette),
                (
                    "block_indices".to_string(),
                    Value::List(vec![
                        Value::List(vec![Value::Int(0), Value::Int(1)]),
                        Value::List(vec![Value::Int(2), Value::Int(2)]),
                    ]),
                ),
            ]
            .into_iter()
            .collect(),
        );
        let root = [
            (
                "size".to_string(),
                Value::List(vec![Value::Int(2), Value::Int(1), Value::Int(1)]),
            ),
            ("structure".to_string(), structure),
        ]
        .into_iter()
        .collect();

        let data = BESchematic {
            nbt: Compound(root),
        }
        .get_blocks_pos()
        .expect("parse unsupported secondary states");
        let block_at = |x| {
            data.blocks
                .elements
                .iter()
                .find(|block| block.pos == BlockPos { x, y: 0, z: 0 })
                .expect("decoded block")
        };
        assert_eq!(block_at(0).block.id.name.as_ref(), "minecraft:air");
        assert_eq!(block_at(1).block.id.name.as_ref(), "minecraft:stone");
    }

    #[test]
    fn reads_block_position_data_and_numeric_array_layers() {
        fn palette_entry(name: &str) -> Value {
            Value::Compound(
                [("name".to_string(), Value::String(name.to_string()))]
                    .into_iter()
                    .collect(),
            )
        }

        let palette = Value::Compound(
            [(
                "default".to_string(),
                Value::Compound(
                    [(
                        "block_palette".to_string(),
                        Value::List(vec![palette_entry("minecraft:air")]),
                    )]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let block_entity = Value::Compound(
            [(
                "block_entity_data".to_string(),
                Value::Compound(
                    [
                        ("id".to_string(), Value::String("Chest".to_string())),
                        ("CustomName".to_string(), Value::String("test".to_string())),
                    ]
                    .into_iter()
                    .collect(),
                ),
            )]
            .into_iter()
            .collect(),
        );
        let structure = Value::Compound(
            [
                ("palette".to_string(), palette),
                (
                    "block_indices".to_string(),
                    Value::IntArray(fastnbt::IntArray::new(vec![0])),
                ),
                (
                    "block_position_data".to_string(),
                    Value::Compound([("0".to_string(), block_entity)].into_iter().collect()),
                ),
            ]
            .into_iter()
            .collect(),
        );
        let root = [
            (
                "size".to_string(),
                Value::IntArray(fastnbt::IntArray::new(vec![1, 1, 1])),
            ),
            ("structure".to_string(), structure),
        ]
        .into_iter()
        .collect();

        let data = BESchematic {
            nbt: Compound(root),
        }
        .get_blocks_pos()
        .expect("parse numeric-array BE fixture");
        assert_eq!(data.tile_entities_list.elements.len(), 1);
        assert_eq!(
            data.tile_entities_list.elements[0].pos,
            BlockPos { x: 0, y: 0, z: 0 }
        );

        let encoded = ToBESchematic::new(&data)
            .expect("build BE writer")
            .to_be_value()
            .expect("encode BE fixture");
        let Value::Compound(structure) = encoded.get("structure").expect("structure") else {
            panic!("expected structure compound");
        };
        let Value::Compound(palette) = structure.get("palette").expect("palette") else {
            panic!("expected palette compound");
        };
        let Value::Compound(default) = palette.get("default").expect("default palette") else {
            panic!("expected default palette compound");
        };
        let Value::Compound(position_data) = default
            .get("block_position_data")
            .expect("block position data")
        else {
            panic!("expected block position data compound");
        };
        assert!(position_data.contains_key("0"));
    }
}
