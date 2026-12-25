// Installs the shared aerial perspective into EVERY built-in three.js material by replacing the fog
// shader chunks. Call installAtmosphere() once, before any material is compiled, and set
// scene.fog = new THREE.FogExp2(0xffffff, 1e-4) (any values: it only switches USE_FOG on).
//
// The fog is applied in linear HDR space *before* tone mapping (three's default order applies it after),
// so it is correct both when rendering to the post-processing chain and directly to the screen.
import * as THREE from 'three';
import { GLSL } from './shaderlib.js';

let installed = false;

export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;

  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
#endif`;

  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldPos = mvPosition.xyz * mat3( viewMatrix ) + cameraPosition;
#endif`;

  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${GLSL.common}
#endif`;

  // moved into the tone mapping chunk (see below)
  C.fog_fragment = '';

  const originalToneMapping = C.tonemapping_fragment;
  C.tonemapping_fragment = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = blApplyFog( gl_FragColor.rgb, cameraPosition, vFogWorldPos );
#endif
{
  // Last line of defence: a single NaN / infinite pixel would be spread into a black square by the bloom
  // chain. Tested on the exponent bits, because compilers may optimise isnan() away.
  uvec3 blBits = floatBitsToUint( gl_FragColor.rgb ) & uvec3( 0x7f800000u );
  if ( any( equal( blBits, uvec3( 0x7f800000u ) ) ) ) gl_FragColor.rgb = vec3( 0.0 );
  gl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 32000.0 ) );     // stay inside half-float range
}
${originalToneMapping}`;
}
