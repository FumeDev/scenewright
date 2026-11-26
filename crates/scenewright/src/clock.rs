//! A clock that also works in a browser, where `std::time::Instant` does not exist.

#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;

/// The part of `std::time::Instant` the engine uses, on the page's own clock.
#[cfg(target_arch = "wasm32")]
#[derive(Clone, Copy, Debug)]
pub struct Instant(f64);

#[cfg(target_arch = "wasm32")]
impl Instant {
    pub fn now() -> Self {
        Instant(js_sys::Date::now())
    }
    pub fn elapsed(&self) -> std::time::Duration {
        std::time::Duration::from_secs_f64(((js_sys::Date::now() - self.0) / 1000.0).max(0.0))
    }
}
