fn main() {
    // The NVIDIA and AMD drivers look for these two symbols in the executable's export table and then run it on
    // the fast graphics chip (gaming laptops). Rust doesn't export statics from an executable by itself.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg-bins=/EXPORT:NvOptimusEnablement");
        println!("cargo:rustc-link-arg-bins=/EXPORT:AmdPowerXpressRequestHighPerformance");
    }
    tauri_build::build()
}
