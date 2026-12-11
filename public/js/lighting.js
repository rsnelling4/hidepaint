// Flashlights + dark areas, done inside the materials' shaders instead of with
// three.js lights (cheap on Quest, and the light count never changes, so no
// shader recompiles when flashlights switch on and off).
//
// Dark zones: boxes on the map (barn, shed, the dark hollow) where normal light
// is mostly gone, so you need a flashlight to see a hider there.
// Flashlights: two cone lights - your own, and the nearest other player's.
import * as THREE from 'three';

export const MAX_ZONES = 4;
const U = {
  uFlashP: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uFlashD: { value: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)] },
  uFlashOn: { value: [0, 0] },
  // (minX, minZ, maxX, maxZ)
  uDarkBox: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Vector4(1e4, 1e4, 1e4, 1e4)) },
  // (ceiling height, darkness 0..1, isBuilding (keeps outside walls lit), unused)
  uDarkInfo: { value: Array.from({ length: MAX_ZONES }, () => new THREE.Vector4()) },
};
export const lightingUniforms = U;

export function setFlash(i, on, pos, dir) {
  U.uFlashOn.value[i] = on ? 1 : 0;
  if (on) { U.uFlashP.value[i].copy(pos); U.uFlashD.value[i].copy(dir).normalize(); }
}

// zones: [{minX, minZ, maxX, maxZ, top, dark, building}]
export function setDarkZones(zones) {
  for (let i = 0; i < MAX_ZONES; i++) {
    const z = zones[i];
    if (z) {
      U.uDarkBox.value[i].set(z.minX, z.minZ, z.maxX, z.maxZ);
      U.uDarkInfo.value[i].set(z.top, z.dark, z.building ? 1 : 0, 0);
    } else { // unused slot (another map had more dark areas)
      U.uDarkBox.value[i].set(1e4, 1e4, 1e4, 1e4);
      U.uDarkInfo.value[i].set(0, 0, 0, 0);
    }
  }
}

// JS version of the zone test (for gameplay hints).
let zoneList = [];
export function registerZones(zones) { zoneList = zones; setDarkZones(zones); }
export function inDarkZone(x, z) {
  return zoneList.some((q) => x > q.minX && x < q.maxX && z > q.minZ && z < q.maxZ);
}

const VERT_HEAD = 'varying vec3 vLW;\n#ifdef LIGHT_NORMAL\nvarying vec3 vLN;\n#endif\n';
const FRAG_HEAD = `varying vec3 vLW;
#ifdef LIGHT_NORMAL
varying vec3 vLN;
#endif
uniform vec3 uFlashP[2]; uniform vec3 uFlashD[2]; uniform float uFlashOn[2];
uniform vec4 uDarkBox[${MAX_ZONES}]; uniform vec4 uDarkInfo[${MAX_ZONES}];
float hpDarkness() {
  float lit = 1.0;
  for (int i = 0; i < ${MAX_ZONES}; i++) {
    vec4 b = uDarkBox[i]; vec4 info = uDarkInfo[i];
    if (info.y <= 0.0) continue;
    vec2 q = vLW.xz;
    float e = 0.35;
    float m = smoothstep(b.x - e, b.x + e, q.x) * (1.0 - smoothstep(b.z - e, b.z + e, q.x))
            * smoothstep(b.y - e, b.y + e, q.y) * (1.0 - smoothstep(b.w - e, b.w + e, q.y))
            * (1.0 - smoothstep(info.x - 0.1, info.x + 0.1, vLW.y));
    #ifdef LIGHT_NORMAL
    if (info.z > 0.5) {
      // outside faces of a building's walls stay lit
      vec2 c = (b.xy + b.zw) * 0.5;
      float dx = min(q.x - b.x, b.z - q.x), dz = min(q.y - b.y, b.w - q.y);
      vec3 n = normalize(vLN);
      float outward = dx < dz ? n.x * sign(q.x - c.x) : n.z * sign(q.y - c.y);
      if (min(dx, dz) < 0.5 && outward > 0.3) m = 0.0;
    }
    #endif
    lit = min(lit, 1.0 - m * info.y);
  }
  return lit;
}
vec3 hpFlash() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    if (uFlashOn[i] < 0.5) continue;
    vec3 L = uFlashP[i] - vLW;
    float d = max(length(L), 0.001);
    L /= d;
    float cone = smoothstep(0.86, 0.96, dot(-L, uFlashD[i]));
    float att = 1.0 / (1.0 + d * d * 0.03);
    #ifdef LIGHT_NORMAL
    float ndl = abs(dot(normalize(vLN), L)) * 0.8 + 0.2;
    #else
    float ndl = 1.0;
    #endif
    sum += vec3(1.0, 0.93, 0.8) * cone * att * ndl * 2.4;
  }
  return sum;
}
`;

// Modify a shader (call from onBeforeCompile). normal=false for unlit (Basic) materials.
export function patchLighting(shader, normal = true) {
  Object.assign(shader.uniforms, U);
  const def = normal ? '#define LIGHT_NORMAL\n' : '';
  shader.vertexShader = def + VERT_HEAD + shader.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
    {
      vec4 lgW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lgW = instanceMatrix * lgW;
      #endif
      vLW = (modelMatrix * lgW).xyz;
      #ifdef LIGHT_NORMAL
        vec3 lgN = objectNormal;
        #ifdef USE_INSTANCING
          lgN = mat3(instanceMatrix) * lgN;
        #endif
        vLN = mat3(modelMatrix) * lgN;
      #endif
    }`);
  shader.fragmentShader = def + FRAG_HEAD + shader.fragmentShader.replace('#include <opaque_fragment>',
    `outgoingLight = outgoingLight * hpDarkness() + diffuseColor.rgb * hpFlash();
    #include <opaque_fragment>`);
}

// Add lighting to a material, keeping any onBeforeCompile it already has.
export function withLighting(material, normal = true) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(material, shader, r);
    patchLighting(shader, normal);
  };
  material.customProgramCacheKey = () => prevKey() + '|hpL' + (normal ? 'n' : 'b');
  return material;
}
