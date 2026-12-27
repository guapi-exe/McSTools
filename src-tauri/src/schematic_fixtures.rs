//! Standalone conversion checks run against the same library as the desktop app.
use crate::be_schematic::be_schematic::BESchematic;
use crate::be_schematic::le_reader::write_nbt_le::save_nbt_le;
use crate::be_schematic::to_be_schematic::ToBESchematic;
use crate::building_gadges::bg_schematic::BgSchematic;
use crate::create::create_schematic::CreateSchematic;
use crate::litematica::lm_schematic::LmSchematic;
use crate::litematica::to_lm_schematic::ToLmSchematic;
use crate::utils::extend_write::to_writer_gzip;
use crate::utils::requirements::get_requirements;
use crate::utils::schematic_data::SchematicError;
use crate::word_edit::we_schematic::WeSchematic;
use std::fs::File;
use std::time::Instant;
use std::{
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    thread,
    time::Duration,
};
use sysinfo::{Pid, ProcessesToUpdate, System};

#[test]
fn test_be_schematic() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic2 = BESchematic::new("./schematic/test.mcstructure")?;
    let schem2 = schematic2.get_blocks_pos()?;
    let to = ToBESchematic::new(&schem2)?;
    println!("{:?},{:?}", to.start_pos, to.end_pos);
    let _requirements = get_requirements(&schem2.blocks)?;

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}
#[test]
fn test_lm_schematic() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic2 =
        LmSchematic::new("./schematic/08baa20e-264d-41d4-8205-4611029936b0.litematic")?;
    let schem2 = schematic2.get_blocks_pos()?;
    let to = ToLmSchematic::new(&schem2)?;
    println!("{:?},{:?}", to.start_pos, to.end_pos);
    let _requirements = get_requirements(&schem2.blocks)?;

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}
#[test]
fn test_create_schematic() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let sichematic = CreateSchematic::new("./schematic/test.nbt")?;
    let schem = sichematic.get_blocks_pos()?;
    assert!(!schem.blocks.elements.is_empty());

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}
#[test]
fn bg_schematic_write() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic3 =
        BgSchematic::new("./schematic/384046fd-ac85-4d97-bfca-0d2d41482cab_type1.json")?;
    let schem3 = schematic3.get_blocks_pos()?;
    assert!(!schem3.blocks.elements.is_empty());

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}
#[test]
fn lm_schematic_write() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic3 = WeSchematic::new("./schematic/3914ec1f-f457-428e-994f-957182d2c8c2.schem")?;
    let schem3 = schematic3.get_blocks_pos()?;
    assert!(!schem3.blocks.elements.is_empty());

    let bg = ToLmSchematic::new(&schem3)?;
    let data = bg.lm_schematic(6);
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("result.litematic");
    let output_path = path.to_str().expect("temporary path");
    to_writer_gzip(&data, output_path)?;
    let reloaded = LmSchematic::new(output_path)?.get_blocks_pos()?;
    assert_eq!(reloaded.size.to_string(), schem3.size.to_string());

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}
#[test]
fn lm_big_schematic_write() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic3 =
        LmSchematic::new("./schematic/36fbf6f4-5f07-4370-b4c5-cefdb12c4b92.litematic")?;
    // This large, mostly empty structure would exceed the retained-record
    // budget if decoded densely. Exercise the real desktop import path.
    let limits = crate::utils::parse_limits::ParseLimits::default();
    let schem3 = schematic3.get_blocks_pos_with_limits(&limits)?;
    assert!(!schem3.blocks.elements.is_empty());
    assert!(
        schem3
            .blocks
            .elements
            .iter()
            .all(|b| limits.should_retain_block(&b.block))
    );

    println!("加载方块: {}", schem3.blocks.elements.len());

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);

    Ok(())
}
#[test]
fn be_schematic_write() -> Result<(), SchematicError> {
    let peak_watcher = start_memory_peak_watcher();
    let start_time = Instant::now();

    let schematic2 = BESchematic::new("./schematic/test.mcstructure")?;
    let schem2 = schematic2.get_blocks_pos()?;
    let to = ToBESchematic::new(&schem2)?;
    println!("{:?},{:?},{:?}", to.height, to.length, to.width);
    let root = to.to_be_value()?;
    let dir = tempfile::tempdir()?;
    let output_path = dir.path().join("result.mcstructure");
    let file = File::create(&output_path)?;
    save_nbt_le(file, "Schematic", &root)?;
    let reloaded = BESchematic::new_from_bytes(std::fs::read(output_path)?)?.get_blocks_pos()?;
    assert_eq!(reloaded.size.to_string(), schem2.size.to_string());

    let duration = start_time.elapsed();
    let peak_mem_kb = peak_watcher.load(Ordering::Relaxed) / 1024;
    println!("执行时间: {:.2} 秒", duration.as_secs_f64());
    println!("内存峰值: {} MB", peak_mem_kb / 1024);
    Ok(())
}

fn start_memory_peak_watcher() -> Arc<AtomicU64> {
    let peak = Arc::new(AtomicU64::new(0));
    let watcher = Arc::downgrade(&peak);

    thread::spawn(move || {
        let pid = Pid::from(std::process::id() as usize);
        let mut sys = System::new();

        while let Some(peak_clone) = watcher.upgrade() {
            sys.refresh_processes(ProcessesToUpdate::Some(&[pid]), false);
            if let Some(proc) = sys.process(pid) {
                let mem = proc.memory();
                peak_clone.fetch_max(mem, Ordering::Relaxed);
            }
            thread::sleep(Duration::from_millis(50)); // 采样间隔
        }
    });

    peak
}
