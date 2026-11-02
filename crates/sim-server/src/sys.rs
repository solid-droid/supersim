//! `sq.sys.stats` â€” machine usage for the apps' status bars: CPU (overall + per core), memory, swap, the
//! hub process itself, and uptime. Sampled lazily: CPU usage needs two refreshes, so the first call primes
//! the sampler and later calls report the usage since the previous call.

use std::sync::Arc;

use parking_lot::Mutex;
use serde_json::json;
use sim_core::{CommandBus, CommandSpec};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

pub fn register(bus: &CommandBus) {
    let sys = Arc::new(Mutex::new(None::<System>));
    bus.register_fn(CommandSpec::new("sim.sys.stats", "Machine usage (CPU, memory, hub process)"), move |_c, _a| {
        let sys = sys.clone();
        async move {
            let mut guard = sys.lock();
            let s = guard.get_or_insert_with(|| {
                let mut s = System::new();
                s.refresh_cpu_usage();
                s
            });
            s.refresh_cpu_usage();
            s.refresh_memory();
            let pid = Pid::from_u32(std::process::id());
            s.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, ProcessRefreshKind::nothing().with_cpu().with_memory());
            let proc = s.process(pid);
            let cores: Vec<f32> = s.cpus().iter().map(|c| c.cpu_usage()).collect();
            Ok(json!({
                "cpu": s.global_cpu_usage(),
                "cores": cores,
                "cpuName": s.cpus().first().map(|c| c.brand().trim().to_string()),
                "memUsed": s.used_memory(),
                "memTotal": s.total_memory(),
                "swapUsed": s.used_swap(),
                "swapTotal": s.total_swap(),
                "hub": proc.map(|p| json!({"cpu": p.cpu_usage(), "mem": p.memory()})),
                "uptime": System::uptime(),
                "os": System::long_os_version(),
            }))
        }
    });
}
