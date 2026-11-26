// The world around the speedway at golden hour: sky() + landscape() + atmosphere().
//   stage([trackSurface(track), ...landscape(), ...], {
//     render: "pathtrace", backdrop: true, sun: sunLook(k), environment: environment(sky(), { intensity: k }),
//     fog: atmosphere(),
//   })
export { sky, sunLook, SUN_AZIMUTH, SUN_ELEVATION, type SkyOptions } from "./sky.ts";
export { landscape, atmosphere, type LandscapeOptions } from "./landscape.ts";
