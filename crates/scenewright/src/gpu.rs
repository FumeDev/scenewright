//! Headless GPU device and small helpers shared by the executor, sink and perception.

use anyhow::{Context, Result};

pub struct Gpu {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub info: wgpu::AdapterInfo,
    /// Whether 32-bit float targets can be blended (used to accumulate samples without rounding).
    pub float32_blend: bool,
    /// Whether kernels may trace rays with the GPU's own ray-tracing hardware
    /// (`var world: acceleration_structure;` bound to a buffer made with `rays`).
    pub ray_query: bool,
}

impl Gpu {
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new() -> Result<Self> {
        pollster::block_on(async {
            let instance = wgpu::Instance::default();
            let adapter = instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    ..Default::default()
                })
                .await
                .context("no GPU adapter found")?;
            Self::open(&adapter).await
        })
    }

    /// In a browser nothing may block: opening the device is something the page awaits
    /// (with `Gpu::open`), so there is no way to get one here.
    #[cfg(target_arch = "wasm32")]
    pub fn new() -> Result<Self> {
        anyhow::bail!("in a browser the GPU is opened with Gpu::open(adapter).await")
    }

    /// Open the device of an adapter the caller found (in a browser: one that can draw to its canvas).
    pub async fn open(adapter: &wgpu::Adapter) -> Result<Self> {
        let float32_blend = adapter.features().contains(wgpu::Features::FLOAT32_BLENDABLE);
        // Ray queries are behind wgpu's "experimental" switch. SW_RAYS=software leaves them off,
        // to compare against (or fall back to) the hierarchy walk written in WGSL.
        let ray_query = cfg!(not(target_arch = "wasm32"))
            && adapter.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY)
            && std::env::var("SW_RAYS").map(|v| v != "software").unwrap_or(true);
        let mut required_features = wgpu::Features::empty();
        if float32_blend {
            required_features |= wgpu::Features::FLOAT32_BLENDABLE;
        }
        if ray_query {
            required_features |= wgpu::Features::EXPERIMENTAL_RAY_QUERY;
        }
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("scenewright"),
                required_features,
                required_limits: adapter.limits(),
                // Safety: the only experimental feature asked for is ray queries, used through
                // wgpu's checked API (acceleration structures built before they are bound).
                experimental_features: if ray_query { unsafe { wgpu::ExperimentalFeatures::enabled() } } else { wgpu::ExperimentalFeatures::disabled() },
                ..Default::default()
            })
            .await
            .context("failed to open the GPU device")?;
        Ok(Self { device, queue, info: adapter.get_info(), float32_blend, ray_query })
    }

    /// Block until everything submitted so far has finished on the GPU. (A browser cannot
    /// block: there this returns at once.)
    pub fn wait_idle(&self) {
        #[cfg(not(target_arch = "wasm32"))]
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
    }

    /// Read a whole buffer back to CPU memory (blocking).
    pub fn read_buffer(&self, buffer: &wgpu::Buffer, size: u64) -> Result<Vec<u8>> {
        let staging = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("readback"),
            size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.copy_buffer_to_buffer(buffer, 0, &staging, 0, size);
        self.queue.submit([enc.finish()]);
        self.map_and_take(&staging)
    }

    /// Read a texture back as tightly packed rows of `bytes_per_pixel`.
    pub fn read_texture(&self, texture: &wgpu::Texture, bytes_per_pixel: u32) -> Result<Vec<u8>> {
        let (w, h) = (texture.width(), texture.height());
        let unpadded = w * bytes_per_pixel;
        let padded = unpadded.div_ceil(256) * 256;
        let staging = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("texture-readback"),
            size: padded as u64 * h as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &staging,
                layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(padded), rows_per_image: Some(h) },
            },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        );
        self.queue.submit([enc.finish()]);
        let raw = self.map_and_take(&staging)?;
        if padded == unpadded {
            return Ok(raw);
        }
        let mut out = Vec::with_capacity((unpadded * h) as usize);
        for row in raw.chunks(padded as usize) {
            out.extend_from_slice(&row[..unpadded as usize]);
        }
        Ok(out)
    }

    #[cfg(target_arch = "wasm32")]
    fn map_and_take(&self, _staging: &wgpu::Buffer) -> Result<Vec<u8>> {
        anyhow::bail!("reading pictures and buffers back from the GPU is not available in the browser build yet")
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn map_and_take(&self, staging: &wgpu::Buffer) -> Result<Vec<u8>> {
        let (tx, rx) = std::sync::mpsc::channel();
        staging.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        self.wait_idle();
        rx.recv().context("readback callback never ran")?.context("failed to map readback buffer")?;
        let data = staging.slice(..).get_mapped_range()?.to_vec();
        staging.unmap();
        Ok(data)
    }
}
