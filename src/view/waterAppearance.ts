// View-only water shading. The water footprint and collision stay in LEVEL.
// Analytic waves and the shared room probe need no additional render pass.
import * as THREE from "three";
import type { AABB } from "../sim/geometry";

export type WaterKind = "bath" | "plunge" | "pond";
export const WATER_COLORS: Record<WaterKind, number> = {
  bath: 0x367d83,
  plunge: 0x438b9b,
  pond: 0x426d68,
};
// A color clear keeps the existing zero-draw-call background. A texture gradient
// would require Three's additional fullscreen background pass.
export const SENTO_BACKGROUND_COLOR = 0xcddde2;

/** A bounded view effect; neither these samples nor the shader move the water. */
export const WATER_WAKE_CAPACITY = 12;
export const WATER_WAKE_LIFETIME = 1.6;
const WAKE_SPACING = .11;
const WAKE_INTERVAL = .075;
const MAX_SAMPLE_GAP = .25;
type WaterPosition = { x: number; z: number };

const VARYINGS = `
varying vec2 vSentoWaterUv;
varying vec2 vSentoWaterWorldXZ;
varying float vSentoWaterTop;
`;
const HERO_UNIFORMS = `
uniform float sentoHeroEnabled;
uniform vec4 sentoHeroBounds;
uniform float sentoWaveScale;
uniform vec4 sentoWake[${WATER_WAKE_CAPACITY}];
`;
const WATER_DIFFUSE = `
  // Every vessel gets the same physical surface response. Only the Duck's
  // wake is restricted to the main bath; it cannot cross its walls.
  float sentoSurface = step(0.9, vSentoWaterTop);
  vec2 sentoEdgeDistance = min(vSentoWaterWorldXZ - sentoHeroBounds.xy,
    sentoHeroBounds.zw - vSentoWaterWorldXZ);
  float sentoHero = sentoHeroEnabled * sentoSurface
    * smoothstep(0.0, 0.16, min(sentoEdgeDistance.x, sentoEdgeDistance.y));
  float sentoBroad = 0.5 + 0.5 * sin(dot(vSentoWaterWorldXZ, vec2(1.4, 0.8)) + sentoWaterTime * 0.18);
  float sentoCross = 0.5 + 0.5 * sin(dot(vSentoWaterWorldXZ, vec2(-0.65, 1.55)) - sentoWaterTime * 0.12);
  // A narrow antialiased edge remains readable at rest and at both camera scales.
  // Existing box UVs avoid per-surface textures, uniforms or extra vertices.
  vec2 sentoEdgePixels = min(vSentoWaterUv, vec2(1.0) - vSentoWaterUv)
    / max(fwidth(vSentoWaterUv), vec2(0.0001));
  float sentoRim = 1.0 - smoothstep(0.8, 2.8, min(sentoEdgePixels.x, sentoEdgePixels.y));
  // Broad absorption variation is deliberately quiet: the moving highlights
  // come from the normals and actual lights, rather than painted white stripes.
  diffuseColor.rgb *= 0.94 + 0.04 * sentoBroad + 0.025 * sentoCross;
  diffuseColor.rgb *= 1.0 - 0.16 * sentoRim;
`;

const WATER_NORMAL = `
  if (sentoSurface > 0.0) {
    // Analytic surface slopes bend the reflected light, unlike painted waves.
    // Distances are metres, so the water keeps its scale on every bath mesh.
    vec2 p = vSentoWaterWorldXZ;
    float t = sentoWaterTime;
    vec2 sentoSlope = vec2(0.038, 0.017)
      * cos(dot(p, vec2(3.8, 1.7)) - t * 0.75);
    sentoSlope += vec2(-0.019, 0.031)
      * cos(dot(p, vec2(-2.3, 3.9)) + t * 0.62);
    sentoSlope += vec2(0.019, -0.013)
      * cos(dot(p, vec2(10.3, -7.1)) + t * 1.22);
    // Fade tiny wavelets when their wavelength approaches a pixel. This
    // keeps distant water calm instead of sparkling/aliasing in the overview.
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    float fine = 1.0 - smoothstep(0.025, 0.085, footprint);
    sentoSlope += fine * vec2(0.011, 0.016)
      * cos(dot(p, vec2(24.7, 35.1)) - t * 1.63);
    sentoSlope += fine * vec2(-0.014, 0.006)
      * cos(dot(p, vec2(-42.1, 18.6)) + t * 1.91);
    sentoSlope *= sentoWaveScale;
    for (int i = 0; i < ${WATER_WAKE_CAPACITY}; i++) {
      vec4 wake = sentoWake[i];
      float age = sentoWaterTime - wake.z;
      if (sentoHero > 0.0 && wake.w > 0.0 && age >= 0.0 && age < ${WATER_WAKE_LIFETIME.toFixed(1)}) {
        vec2 offset = vSentoWaterWorldXZ - wake.xy;
        float distanceToWake = length(offset);
        float ringDistance = distanceToWake - (0.09 + age * 0.28);
        float envelope = exp(-pow(ringDistance / 0.13, 2.0));
        float fade = smoothstep(0.0, 0.06, age)
          * pow(1.0 - age / ${WATER_WAKE_LIFETIME.toFixed(1)}, 2.0);
        sentoSlope += offset / max(distanceToWake, 0.001)
          * cos(ringDistance * 28.0) * envelope * fade * wake.w * sentoHero * 0.055;
      }
    }
    // Keep accumulated wakes gentle even during a tight turn.
    sentoSlope *= min(1.0, 0.15 / max(length(sentoSlope), 0.0001));
    vec3 sentoWaveNormal = normalize(mat3(viewMatrix) * vec3(-sentoSlope.x, 1.0, -sentoSlope.y));
    normal = normalize(mix(normal, sentoWaveNormal, sentoSurface));
  }
`;

/** Shared standard materials retain Three's lighting, fog and alpha pipeline. */
export class WaterAppearance {
  private time = { value: 0 };
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private heroBounds = { value: new THREE.Vector4() };
  private wake = { value: Array.from({ length: WATER_WAKE_CAPACITY }, () => new THREE.Vector4(0, 0, 0, 0)) };
  private heroBath?: AABB;
  private previous?: WaterPosition & { time: number };
  private nextWake = 0;
  private wakeDistance = 0;
  private lastWakeTime = -Infinity;

  constructor(heroBath?: AABB) {
    if (heroBath && Object.values(heroBath).every(Number.isFinite)
      && heroBath.maxX > heroBath.minX && heroBath.maxZ > heroBath.minZ) {
      this.heroBath = { ...heroBath };
      this.heroBounds.value.set(heroBath.minX, heroBath.minZ, heroBath.maxX, heroBath.maxZ);
    }
  }

  private resetWake(): void {
    for (const sample of this.wake.value) sample.set(0, 0, 0, 0);
    this.previous = undefined;
    this.nextWake = this.wakeDistance = 0;
    this.lastWakeTime = -Infinity;
  }

  material(kind: WaterKind, opacity: number): THREE.MeshStandardMaterial {
    const key = `${kind}/${opacity}`;
    const existing = this.materials.get(key);
    if (existing) return existing;
    const material = new THREE.MeshStandardMaterial({
      color: WATER_COLORS[kind], roughness: 0.12, metalness: 0,
      envMapIntensity: 1.15,
      transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
    });
    material.name = `sento_water_${kind}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.sentoWaterTime = this.time;
      shader.uniforms.sentoHeroEnabled = { value: kind === "bath" && this.heroBath ? 1 : 0 };
      shader.uniforms.sentoHeroBounds = this.heroBounds;
      shader.uniforms.sentoWaveScale = { value: kind === "pond" ? 1.3 : kind === "plunge" ? .65 : 1 };
      shader.uniforms.sentoWake = this.wake;
      shader.vertexShader = VARYINGS + shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        vSentoWaterUv = uv;
        vSentoWaterWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;
        vSentoWaterTop = normalize(mat3(modelMatrix) * normal).y;
      `);
      shader.fragmentShader = VARYINGS + "\nuniform float sentoWaterTime;\n" + HERO_UNIFORMS + shader.fragmentShader
        .replace("#include <color_fragment>", "#include <color_fragment>\n" + WATER_DIFFUSE)
        .replace("#include <roughnessmap_fragment>", `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(0.32, roughnessFactor + 0.025 * sentoCross, sentoSurface);
        `)
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + WATER_NORMAL)
        .replace("#include <lights_physical_fragment>", `
          #include <lights_physical_fragment>
          // Water's dielectric F0 is about 0.02. Retain Standard's Fresnel
          // response: reflections strengthen at grazing view angles.
          material.specularColor = mix(material.specularColor, vec3(0.0204), sentoSurface);
          material.specularColorBlended = mix(material.specularColorBlended, vec3(0.0204), sentoSurface);
        `)
        .replace("#include <opaque_fragment>", `
          // Shallow water transmits more directly overhead and reflects more
          // at grazing angles. Preserve the caller's alpha/depth/pass policy.
          // This is alpha transmission, not screen-space refraction.
          float sentoFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float sentoFresnel = 0.0204 + 0.9796 * pow(1.0 - sentoFacing, 5.0);
          diffuseColor.a *= mix(1.0, 0.58 + 0.42 * sentoFresnel, sentoSurface);
          #include <opaque_fragment>
        `);
    };
    material.customProgramCacheKey = () => "sento-water-v3";
    this.materials.set(key, material);
    return material;
  }

  update(timeSeconds: number, duck?: WaterPosition | null): void {
    if (!Number.isFinite(timeSeconds)) { this.resetWake(); return; }
    const time = Math.max(0, timeSeconds);
    const rewound = time < this.time.value;
    this.time.value = time;
    for (const sample of this.wake.value) {
      if (time - sample.z >= WATER_WAKE_LIFETIME) sample.w = 0;
    }
    if (rewound) this.resetWake();
    const bath = this.heroBath;
    if (!bath || !duck || !Number.isFinite(duck.x) || !Number.isFinite(duck.z)) {
      this.resetWake();
      return;
    }
    if (duck.x <= bath.minX || duck.x >= bath.maxX || duck.z <= bath.minZ || duck.z >= bath.maxZ) {
      // The old wake can fade inside this bath, but cannot follow the Duck
      // into the connecting waterway or another vessel.
      this.previous = undefined;
      this.wakeDistance = 0;
      return;
    }
    const previous = this.previous;
    this.previous = { x: duck.x, z: duck.z, time };
    if (!previous) return;
    const dt = time - previous.time;
    const distance = Math.hypot(duck.x - previous.x, duck.z - previous.z);
    // A 60 Hz simulation can repeat a position in a faster rendered frame.
    // Zero-time position changes, clock resets, long pauses and teleports
    // must not leave a trail across the bath. Duck's normal speed is 1.5 m/s.
    if (dt > MAX_SAMPLE_GAP || dt < 0 || (dt === 0 && distance > 0)
      || distance > Math.max(.065, dt * 3)) {
      this.resetWake();
      this.previous = { x: duck.x, z: duck.z, time };
      return;
    }
    if (dt === 0 || distance < .0001) return;
    this.wakeDistance += distance;
    if (this.wakeDistance < WAKE_SPACING || time - this.lastWakeTime < WAKE_INTERVAL) return;
    this.wake.value[this.nextWake]!.set(
      (duck.x + previous.x) / 2, (duck.z + previous.z) / 2, time,
      Math.min(1, distance / dt / 1.5),
    );
    this.nextWake = (this.nextWake + 1) % WATER_WAKE_CAPACITY;
    this.wakeDistance = 0;
    this.lastWakeTime = time;
  }
}
