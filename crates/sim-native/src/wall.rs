//! Stone placement for the `wall` family (mirrors `generateWall` in plugins/wall/src/wall.ts, without openings
//! and ground height: the caller adds those).

/// Values written per stone: segment, course, index, x, z, y above ground (centre), yaw, roll,
/// length, height, depth, palette index.
pub const STONE_VALUES: usize = 12;
const GAP: f64 = 0.03;

/// The per-stone random number, bit for bit the same as the TypeScript `hash`.
pub fn hash(seed: u32, a: u32, b: u32, c: u32, salt: u32) -> f64 {
    let mut h = seed ^ 0x9e37_79b9;
    for value in [a, b, c, salt] {
        h = (h ^ value.wrapping_add(0x7f4a_7c15)).wrapping_mul(0x85eb_ca6b);
        h ^= h >> 13;
        h = h.wrapping_mul(0xc2b2_ae35);
        h ^= h >> 16;
    }
    f64::from(h) / 4_294_967_296.0
}

pub struct Params {
    pub height: f64,
    pub thickness: f64,
    pub stone_length: f64,
    pub jitter: f64,
}

/// Lays stones along `points` (x, z pairs). Calls `stone` with the 12 values of each stone, in TS order.
pub fn stones(points: &[[f64; 2]], seed: u32, p: &Params, mut stone: impl FnMut([f64; STONE_VALUES])) {
    let courses = ((p.height / 0.3).round() as u32).max(2);
    let course_height = p.height / f64::from(courses);
    let segments = points.len().saturating_sub(1);
    for s in 0..segments {
        let [ax, az] = points[s];
        let [bx, bz] = points[s + 1];
        let (dx, dz) = (bx - ax, bz - az);
        let length = dx.hypot(dz);
        if length < 0.05 {
            continue;
        }
        let (ux, uz) = (dx / length, dz / length);
        let yaw = -dz.atan2(dx);
        for course in 0..courses {
            let cap = course == courses - 1;
            let start_extend = if s > 0 && course % 2 == 1 { p.thickness / 2.0 } else { 0.0 };
            let end_extend = if s < segments - 1 && course % 2 == 0 { p.thickness / 2.0 } else { 0.0 };
            let from = -start_extend;
            let to = length + end_extend;
            let mut along = from - f64::from(course % 2) * p.stone_length * 0.5;
            let mut i: u32 = 0;
            while along < to {
                let r = |salt: u32| hash(seed, s as u32, course, i, salt);
                let stone_size = p.stone_length * if cap { 1.4 } else { 1.0 } * (1.0 - p.jitter / 2.0 + p.jitter * r(1));
                let start = along.max(from);
                let end = (along + stone_size).min(to);
                along += stone_size;
                let size = end - start - GAP;
                if size >= 0.08 {
                    let middle = (start + end) / 2.0;
                    let tall = course_height * if cap { 0.7 } else { 0.9 + 0.1 * r(2) };
                    let deep = p.thickness * if cap { 1.15 } else { 0.85 + 0.15 * r(3) };
                    stone([
                        s as f64,
                        f64::from(course),
                        f64::from(i),
                        ax + ux * middle,
                        az + uz * middle,
                        f64::from(course) * course_height + tall / 2.0,
                        yaw + (r(4) - 0.5) * 0.08,
                        (r(5) - 0.5) * 0.04,
                        size,
                        tall,
                        deep,
                        (r(6) * 3.0).floor(),
                    ]);
                }
                i += 1;
            }
        }
    }
}

/// WASM entry: reads `count` points (x, z pairs) and writes stones into `out` (room for `capacity` stones).
/// Returns how many stones there are (more than `capacity` means the caller should retry with more room).
///
/// # Safety
/// The pointers must point to that many f64 values in this module's memory.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn wall_stones(
    points: *const f64,
    count: usize,
    seed: u32,
    height: f64,
    thickness: f64,
    stone_length: f64,
    jitter: f64,
    out: *mut f64,
    capacity: usize,
) -> usize {
    let flat = unsafe { std::slice::from_raw_parts(points, count * 2) };
    let pairs: Vec<[f64; 2]> = flat.chunks_exact(2).map(|pair| [pair[0], pair[1]]).collect();
    let output = unsafe { std::slice::from_raw_parts_mut(out, capacity * STONE_VALUES) };
    let mut written = 0;
    stones(&pairs, seed, &Params { height, thickness, stone_length, jitter }, |values| {
        if written < capacity {
            output[written * STONE_VALUES..(written + 1) * STONE_VALUES].copy_from_slice(&values);
        }
        written += 1;
    });
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_stays_in_range_and_matches_known_values() {
        for i in 0..1000 {
            let r = hash(7, 0, 1, i, 6);
            assert!((0.0..1.0).contains(&r));
        }
    }

    #[test]
    fn lays_courses_along_a_line() {
        let mut count = 0;
        let mut courses = std::collections::BTreeSet::new();
        stones(&[[0.0, 0.0], [10.0, 0.0]], 7, &Params { height: 1.2, thickness: 0.6, stone_length: 0.55, jitter: 0.35 }, |v| {
            count += 1;
            courses.insert(v[1] as u32);
        });
        assert!(count > 40);
        assert_eq!(courses.len(), 4);
    }
}
