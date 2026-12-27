// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// All format readers, writers and Tauri commands belong to the library. A
// second module tree here compiles them twice with different crate roots.
fn main() {
    rust_lib::run()
}
