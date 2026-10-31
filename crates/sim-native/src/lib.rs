//! SuperSim generators that are hot enough to be worth native code (plan P3.9). Each mirrors a TypeScript
//! generator exactly (same hash bits, same loop order), so both give the same pieces; the TS one stays the
//! reference. Exported as plain C ABI functions over linear memory: no bindgen, no JS glue to generate.

pub mod wall;

/// Room for `count` f64 values in WASM memory, owned by the caller until `free_f64`.
#[unsafe(no_mangle)]
pub extern "C" fn alloc_f64(count: usize) -> *mut f64 {
    let mut buffer = Vec::<f64>::with_capacity(count);
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

/// Gives back memory from `alloc_f64`.
///
/// # Safety
/// `pointer` and `count` must come from one `alloc_f64` call, freed once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn free_f64(pointer: *mut f64, count: usize) {
    unsafe { drop(Vec::from_raw_parts(pointer, 0, count)) };
}
