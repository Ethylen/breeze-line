// Shared GLSL for the cloud textures: the direction <-> texel mapping used by BOTH the load-time bake
// and the runtime dome, so the two can never disagree.
//
// The cloud textures are "equirect, upper hemisphere only":
//   u = azimuth / 2pi           (wraps)
//   v = warped elevation        (v = 0 at the horizon, 1 at the zenith; the warp spends ~2.5x more rows
//                                per degree at the horizon, where the sunset is, than at the zenith)
//
// Clouds live on spherical shells around a curved Earth (so that a flat deck compresses into thin
// streaks towards the horizon, as it does in reality).  Drift is a translation of the shell: the dome
// asks "which direction did this bit of cloud have when the texture was baked?".
export const SKY_MAP_GLSL = /* glsl */`
#ifndef SKY_MAP
#define SKY_MAP
const float SKY_PI = 3.14159265359;
const float SKY_RE = 6371.0;          // Earth radius, km. All cloud-space lengths are in km.
const float SKY_VA = 0.40;            // weight of the linear term of the elevation warp

// distance (km) along a ray of elevation-sine sinE from the ground to the shell at altitude h
float skyShellDist(float sinE, float h) {
  float b = SKY_RE * sinE;
  float c = 2.0 * SKY_RE * h + h * h;
  return c / (sqrt(b * b + c) + b);   // = sqrt(b*b + c) - b without the cancellation
}
// 1 / cos(incidence) of that ray on the shell: how much longer the path through a thin layer is
float skySlant(float sinE, float h) {
  float t = skyShellDist(sinE, h);
  return (SKY_RE + h) / (t + SKY_RE * sinE);
}
vec2 skyDirToUv(vec3 d) {
  float u = atan(d.z, d.x) * (0.5 / SKY_PI) + 0.5;
  float e = asin(clamp(d.y, 0.0, 1.0)) * (2.0 / SKY_PI);
  float v = (-SKY_VA + sqrt(SKY_VA * SKY_VA + 4.0 * (1.0 - SKY_VA) * e)) / (2.0 * (1.0 - SKY_VA));
  return vec2(u, v);
}
vec3 skyUvToDir(vec2 uv) {
  float az = (uv.x - 0.5) * 2.0 * SKY_PI;
  float e = (SKY_VA * uv.y + (1.0 - SKY_VA) * uv.y * uv.y) * (0.5 * SKY_PI);
  float ce = cos(e);
  return vec3(ce * cos(az), sin(e), ce * sin(az));
}
// texture coordinate of the cloud seen in direction dir, for a layer at altitude h (km) that has
// drifted by shift (km, world xz) since the bake
vec2 skyCloudUv(vec3 dir, float h, vec2 shift) {
  float t = skyShellDist(max(dir.y, 0.0), h);
  vec3 q = vec3(dir.x * t - shift.x, 0.0, dir.z * t - shift.y);
  q.y = h - dot(q.xz, q.xz) * (0.5 / SKY_RE);     // back onto the (parabolic) shell
  return skyDirToUv(normalize(q));
}
#endif
`;
