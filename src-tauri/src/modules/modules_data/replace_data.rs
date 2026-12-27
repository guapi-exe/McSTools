use crate::utils::block_state_pos_list::{BlockData, BlockId, BlockStatePosList};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Arc};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplacementRule {
    pub schematic_id: i64,
    pub mode: i64,
    pub original_id: Option<String>,
    pub replacement_id: Option<String>,
    pub original_details: Option<BlockData>,
    pub replacement_details: Option<BlockData>,
    pub quantity: i64,
    pub global: bool,
}

struct Action<'a> {
    state: Option<&'a BlockData>,
    target: Arc<BlockData>,
    remaining: i64,
}

fn valid_id(value: &str) -> bool {
    let Some((ns, path)) = value.split_once(':') else {
        return false;
    };
    let valid = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.-".contains(&b);
    !ns.is_empty()
        && !path.is_empty()
        && ns.bytes().all(valid)
        && path.bytes().all(|b| valid(b) || b == b'/')
}

/// Resolve in input order, with separate counters for each rule. A parallel
/// walk with shared counters would replace different positions on each run.
/// Only candidates for the original ID are visited, and replacement is not recursive.
pub(crate) fn apply_rules(
    blocks: &mut BlockStatePosList,
    rules: &[ReplacementRule],
) -> Result<usize> {
    ensure!(
        (1..=4096).contains(&rules.len()),
        "替换规则数量必须为 1–4096"
    );
    let mut grouped = HashMap::<&str, Vec<Action>>::new();
    for rule in rules {
        ensure!(
            rule.schematic_id == rules[0].schematic_id,
            "规则必须属于同一蓝图"
        );
        ensure!(rule.global || rule.quantity > 0, "替换数量必须为正整数");
        let (id, state, target) = match rule.mode {
            0 => {
                let id = rule.original_id.as_deref().context("缺少原方块 ID")?;
                let name = rule.replacement_id.as_deref().context("缺少目标方块 ID")?;
                (
                    id,
                    None,
                    BlockData {
                        id: BlockId { name: name.into() },
                        properties: Default::default(),
                    },
                )
            }
            1 => {
                let original = rule.original_details.as_ref().context("缺少原方块状态")?;
                let target = rule
                    .replacement_details
                    .as_ref()
                    .context("缺少目标方块状态")?;
                (original.id.name.as_ref(), Some(original), target.clone())
            }
            _ => anyhow::bail!("不支持的替换模式"),
        };
        ensure!(valid_id(id) && valid_id(&target.id.name), "无效方块 ID");
        grouped.entry(id).or_default().push(Action {
            state,
            target: Arc::new(target),
            remaining: if rule.global { i64::MAX } else { rule.quantity },
        });
    }
    let mut changed = 0;
    for record in &mut blocks.elements {
        let Some(actions) = grouped.get_mut(record.block.id.name.as_ref()) else {
            continue;
        };
        for action in actions {
            if action.remaining == 0 || action.state.is_some_and(|s| s != record.block.as_ref()) {
                continue;
            }
            if action.state.is_none() && !record.block.properties.is_empty() {
                if record.block.id == action.target.id {
                    continue;
                }
                Arc::make_mut(&mut record.block).id = action.target.id.clone();
            } else {
                if record.block == action.target {
                    continue;
                }
                record.block = action.target.clone();
            }
            changed += 1;
            action.remaining -= 1;
            break;
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(name: &str) -> BlockData {
        BlockData {
            id: BlockId {
                name: format!("minecraft:{name}").into(),
            },
            properties: Default::default(),
        }
    }
    fn rule(from: &str, to: &str, limit: Option<i64>) -> ReplacementRule {
        ReplacementRule {
            schematic_id: 42,
            mode: 0,
            original_id: Some(format!("minecraft:{from}")),
            replacement_id: Some(format!("minecraft:{to}")),
            original_details: None,
            replacement_details: None,
            quantity: limit.unwrap_or(1),
            global: limit.is_none(),
        }
    }
    #[test]
    fn replacements_are_limited_per_rule_and_never_cascade() {
        let mut cells = BlockStatePosList::default();
        for (x, name) in ["stone", "stone", "dirt", "stone", "dirt", "stone"]
            .into_iter()
            .enumerate()
        {
            cells.add_by_pos(x as i32, 0, 0, Arc::new(block(name)));
        }
        let rules = [
            rule("stone", "dirt", Some(2)),
            rule("dirt", "sand", None),
            rule("stone", "glass", Some(1)),
        ];
        assert_eq!(apply_rules(&mut cells, &rules).unwrap(), 5);
        let ids: Vec<_> = cells
            .elements
            .iter()
            .map(|c| c.block.id.name.as_ref())
            .collect();
        assert_eq!(
            ids,
            [
                "minecraft:dirt",
                "minecraft:dirt",
                "minecraft:sand",
                "minecraft:glass",
                "minecraft:sand",
                "minecraft:stone"
            ]
        );
    }
    #[test]
    fn precise_matching_requires_all_properties_and_validates_before_mutation() {
        let mut cells = BlockStatePosList::default();
        let mut horizontal = block("oak_log");
        horizontal.properties.insert("axis".into(), "x".into());
        let mut vertical = horizontal.clone();
        vertical.properties.insert("axis".into(), "y".into());
        cells.add_by_pos(0, 0, 0, Arc::new(vertical.clone()));
        cells.add_by_pos(1, 0, 0, Arc::new(horizontal.clone()));
        let mut precise = rule("oak_log", "glass", None);
        precise.mode = 1;
        precise.original_details = Some(horizontal.clone());
        precise.replacement_details = Some(block("glass"));
        let invalid = rule("oak_log", "air", Some(0));
        assert!(apply_rules(&mut cells, &[precise.clone(), invalid]).is_err());
        assert_eq!(*cells.elements[1].block, horizontal);
        assert_eq!(apply_rules(&mut cells, &[precise]).unwrap(), 1);
        assert_eq!(*cells.elements[0].block, vertical);
        assert_eq!(*cells.elements[1].block, block("glass"));
    }
}
