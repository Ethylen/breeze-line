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
  // 1 = towards the sun, 0 = anti-solar; relaxes smoothly to 0.5 at the zenith, where azimuth means nothing
  float az = dot(dir.xz, normalize(BL_SUN_DIR.xz)) * 0.51 * inversesqrt(dot(dir.xz, dir.xz) + 0.04) + 0.5;
  float az2 = az * az;

  // the blue dome: deep overhead, paler lower down
  vec3 col = mix(vec3(0.088, 0.150, 0.325), vec3(0.030, 0.066, 0.200), pow(yc, 0.62));

  // middle layer, a broad wash up to ~25 degrees: cream-gold towards the sun, dusty rose to the sides,
  // the pink "belt of Venus" opposite the sun
  vec3 mid = mix(vec3(0.520, 0.360, 0.430), vec3(0.500, 0.400, 0.400), smoothstep(0.0, 0.55, az));
  mid = mix(mid, vec3(1.050, 0.700, 0.310), az2 * az);
  col = mix(col, mid, exp(-yc * mix(5.2, 4.0, az2)) * mix(0.86, 0.97, az2));

  // horizon layer, the last few degrees: orange towards the sun, mauve-grey to the sides, the dusky
  // blue-grey of the coming night opposite
  vec3 hz = mix(vec3(0.250, 0.265, 0.385), vec3(0.560, 0.330, 0.270), smoothstep(0.0, 0.62, az));
  hz = mix(hz, vec3(1.220, 0.500, 0.130), az2 * az2);
  col = mix(col, hz, exp(-yc * mix(24.0, 15.0, az2)));

  // forward scattering around the sun (no hard disc here): wide aureole + tight corona
  float m = max(mu, 0.0);
  float m8 = pow(m, 8.0);
  float m64 = m8 * m8; m64 *= m64; m64 *= m64;
  col += vec3(1.50, 0.70, 0.26) * (0.13 * m8 + 0.34 * m64) + vec3(1.70, 0.95, 0.40) * 1.1 * pow(m64, 9.0);

  // thick air right at the horizon line: dimmer and redder; and the lower hemisphere
  col *= mix(vec3(0.78, 0.68, 0.64), vec3(1.0), smoothstep(0.0, 0.045, yc));
  if (y < 0.0) {
    vec3 ground = col * vec3(0.52, 0.50, 0.55);
    col = mix(col, ground, smoothstep(0.0, -0.25, y));
  }
  return col;
}
`;
