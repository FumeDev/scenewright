use naga::valid::{Capabilities, ValidationFlags, Validator};
fn convert(path: &str) -> Result<String, String> {
    let data = std::fs::read(path).unwrap();
    let mut m = if path.ends_with(".spv") {
        naga::front::spv::parse_u8_slice(&data, &Default::default())
            .map_err(|e| format!("{e:?}"))?
    } else {
        let src = std::str::from_utf8(&data).unwrap();
        naga::front::glsl::Frontend::default()
            .parse(
                &naga::front::glsl::Options::from(naga::ShaderStage::Fragment),
                src,
            )
            .map_err(|e| e.emit_to_string(src))?
    };
    m.entry_points.clear();
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&m)
        .map_err(|e| format!("{e:?}"))?;
    let s = naga::back::wgsl::write_string(&m, &info, naga::back::wgsl::WriterFlags::empty())
        .map_err(|e| format!("{e:?}"))?;
    let mm = naga::front::wgsl::parse_str(&s).map_err(|e| e.emit_to_string(&s))?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&mm)
        .map_err(|e| format!("{e:?}"))?;
    Ok(s)
}
fn main() {
    for path in std::env::args().skip(1) {
        match std::panic::catch_unwind(|| convert(&path)) {
            Ok(Ok(s)) => {
                std::fs::write(format!("{}.wgsl", path.trim_end_matches(".spv")), s).unwrap()
            }
            Ok(Err(e)) => println!("{path} {}", e.lines().next().unwrap()),
            _ => println!("{path} panic"),
        }
    }
}
