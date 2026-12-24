// The analytic sunset sky. ONE function, shared by the sky dome, the fog/aerial perspective, and the
// ocean reflections, so that distant things melt into exactly the right horizon colour.
// All colours are LINEAR, scene-referred (HDR: values above 1 are fine).
//
// Only the sky module owner should retune these numbers.
export const SKY_GLSL = /* glsl */`
vec3 blSkyColor(vec3 dir) {
  dir = normalize(dir);
  float y = dir.y;
  float yc = clamp(y, 0.0, 1.0);
  float mu = dot(dir, BL_SUN_DIR);
  vec2 dh = normalize(dir.xz + vec2(1e-5));
  float az = dot(dh, normalize(BL_SUN_DIR.xz)) * 0.5 + 0.5;        // 1 = towards the sun, 0 = anti-solar

  // vertical structure
  vec3 zenith = vec3(0.030, 0.072, 0.220);
  vec3 upper  = vec3(0.095, 0.170, 0.400);
  vec3 col = mix(upper, zenith, pow(yc, 0.55));

  // horizon band: warm towards the sun, dusty rose to the sides, cool violet opposite (belt of Venus)
  vec3 hzSun  = vec3(1.15, 0.46, 0.115);
  vec3 hzSide = vec3(0.56, 0.30, 0.235);
  vec3 hzAnti = vec3(0.245, 0.225, 0.36);
  vec3 hz = mix(hzAnti, hzSide, smoothstep(0.0, 0.62, az));
  hz = mix(hz, hzSun, pow(az, 3.2));
  float band = exp(-yc * mix(8.5, 5.0, az));                        // taller glow on the sun side
  col = mix(col, hz, band);

  // pale yellow-green transition layer above the glow (classic sunset gradient)
  vec3 lemon = vec3(0.78, 0.63, 0.34);
  col = mix(col, lemon, 0.30 * pow(az, 2.0) * exp(-pow((yc - 0.16) / 0.11, 2.0)));

  // forward scattering halo around the sun (no hard disc here)
  float m = max(mu, 0.0);
  float halo = 0.10 * pow(m, 6.0) + 0.30 * pow(m, 48.0) + 1.5 * pow(m, 520.0);
  col += vec3(1.70, 0.74, 0.25) * halo;

  // darker, slightly redder just at the horizon line (thick atmosphere), and the lower hemisphere
  col *= mix(vec3(0.80, 0.70, 0.66), vec3(1.0), smoothstep(0.0, 0.05, yc));
  if (y < 0.0) {
    vec3 ground = col * vec3(0.52, 0.50, 0.55);
    col = mix(col, ground, smoothstep(0.0, -0.25, y));
  }
  return col;
}
`;
