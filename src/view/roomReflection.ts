import * as THREE from "three";
import { BATH_FINISH_BOUNDS } from "./bathLighting";

type MaterialSlot = THREE.Material | THREE.Material[];
type Binding = { before: MaterialSlot; after: MaterialSlot };

const ROOM_SURFACES = new Set([
  "environment_static__mirror_glass",
  "environment_upper__mirror_glass",
  "environment_upper__fuji_mural",
]);
const waterMaterial = (material: THREE.Material) => material.name.startsWith("sento_water_");
const materialsOf = (mesh: THREE.Mesh): THREE.Material[] =>
  Array.isArray(mesh.material) ? mesh.material : [mesh.material];

/** One local reflection capture after a complete room is installed.
 *
 * Call captureIfNeeded immediately before the normal scene render, after the
 * non-overview walls/lights have been restored. Pass the characters, guardian,
 * item wrappers and other dynamic overlays in hiddenObjects. Named visitor
 * groups, their contact shadows, water and sprites are also excluded. The
 * global scene.environment continues to provide the authored room lighting.
 */
export class RoomReflection {
  private target?: THREE.WebGLCubeRenderTarget;
  private camera?: THREE.CubeCamera;
  private filtered?: THREE.WebGLRenderTarget;
  private readonly bindings = new Map<THREE.Mesh, Binding>();
  private readonly clones = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  private pending = true;
  private capturing = false;
  private disposed = false;
  private warned = false;
  private readonly bounds = new THREE.Box3();
  private readonly center = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly hiddenObjects: () => readonly THREE.Object3D[] = () => [],
    private readonly resolution: 128 | 256 = 256,
  ) {}

  /** Release the old room before a new useModels installation is captured. */
  invalidate(): void {
    if (this.disposed) return;
    this.release();
    this.pending = true;
    this.warned = false;
  }

  private release(): void {
    for (const [mesh, binding] of this.bindings) {
      // Respect a later material owner; never overwrite another replacement.
      if (mesh.material === binding.after) mesh.material = binding.before;
    }
    this.bindings.clear();
    for (const material of this.clones.values()) material.dispose();
    this.clones.clear();
    // Own the prefilter target explicitly: automatic renderer PMREM caches
    // are otherwise separate from the source cube render target lifetime.
    this.filtered?.texture.dispose();
    this.filtered?.dispose();
    this.filtered = undefined;
    this.target?.texture.dispose();
    this.target?.dispose();
    this.target = undefined;
    this.camera = undefined;
  }

  private inBath(mesh: THREE.Mesh): boolean {
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    if (!box || box.isEmpty()) return false;
    this.bounds.copy(box).applyMatrix4(mesh.matrixWorld).getCenter(this.center);
    return this.center.x >= BATH_FINISH_BOUNDS.minX && this.center.x <= BATH_FINISH_BOUNDS.maxX
      && this.center.z >= BATH_FINISH_BOUNDS.minZ && this.center.z <= BATH_FINISH_BOUNDS.maxZ;
  }

  private reflectedMaterial(source: THREE.Material, texture: THREE.Texture): THREE.Material {
    if (!(source instanceof THREE.MeshStandardMaterial)) return source;
    const existing = this.clones.get(source);
    if (existing) return existing;
    const material = source.clone();
    // Material.copy/clone omits these hooks. Water's shared time/wake uniforms
    // and the ceramic shader must keep exactly their installed closures.
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
    material.envMap = texture;
    material.needsUpdate = true;
    this.clones.set(source, material);
    return material;
  }

  private bind(texture: THREE.Texture): void {
    this.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const before = object.material as MaterialSlot;
      const roomSurface = ROOM_SURFACES.has(object.name);
      const bathWater = materialsOf(object).some(waterMaterial) && this.inBath(object);
      if (!roomSurface && !bathWater) return;
      const refine = (material: THREE.Material) => roomSurface || waterMaterial(material)
        ? this.reflectedMaterial(material, texture) : material;
      const after = Array.isArray(before) ? before.map(refine) : refine(before);
      if (before === after || (Array.isArray(before) && Array.isArray(after)
        && before.every((material, index) => material === after[index]))) return;
      object.material = after;
      this.bindings.set(object, { before, after });
    });
  }

  /** Returns true only on the frame which completes the six-face capture.
   * `modelsReady` must mean that the full world and washing LOD set are active.
   * A first overview frame or an incomplete/CPU-only renderer leaves it pending.
   */
  captureIfNeeded(renderer: THREE.WebGLRenderer, overview: boolean, modelsReady: boolean): boolean {
    if (this.disposed || !this.pending || this.capturing || overview || !modelsReady) return false;
    // Existing geometry-only test fixtures intentionally have no GPU target API.
    if (typeof renderer.getRenderTarget !== "function" || typeof renderer.setRenderTarget !== "function"
      || typeof renderer.getActiveCubeFace !== "function" || typeof renderer.getActiveMipmapLevel !== "function"
      || typeof renderer.render !== "function" || !renderer.xr) return false;
    // Capture only from the top-level screen render, never from a nested pass.
    if (renderer.getRenderTarget() !== null) return false;

    const previousTarget = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMipmap = renderer.getActiveMipmapLevel();
    const previousXr = renderer.xr.enabled;
    const previousAutoClear = renderer.autoClear;
    const visibility = new Map<THREE.Object3D, boolean>();
    const hide = (object: THREE.Object3D) => {
      if (!visibility.has(object)) visibility.set(object, object.visible);
      object.visible = false;
    };
    this.capturing = true;
    // Do not repeat a failed GPU capture every frame. An explicit invalidation
    // retries it after new models/context are installed; normal shading remains.
    this.pending = false;
    try {
      this.target = new THREE.WebGLCubeRenderTarget(this.resolution, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
      });
      this.target.texture.name = "sento_bath_captured_reflection";
      this.target.texture.colorSpace = THREE.LinearSRGBColorSpace;
      this.camera = new THREE.CubeCamera(.05, 80, this.target);
      this.camera.position.set(7.6, 1.25, 6.5);
      for (const object of this.hiddenObjects()) hide(object);
      this.scene.traverse(object => {
        if (object.name === "bath_visitors" || object.name.startsWith("npc_slot_")
          || object.name === "player_contact" || object.name === "guardian_contact"
          || object instanceof THREE.Sprite
          || (object instanceof THREE.Mesh && object.geometry.type === "RingGeometry")
          || (object instanceof THREE.Mesh && materialsOf(object).some(waterMaterial))) hide(object);
      });
      renderer.autoClear = true;
      this.scene.updateMatrixWorld(true);
      this.camera.update(renderer, this.scene);
      const prefilter = new THREE.PMREMGenerator(renderer);
      try {
        this.filtered = prefilter.fromCubemap(this.target.texture);
        this.filtered.texture.name = "sento_bath_filtered_reflection";
      } finally {
        prefilter.dispose();
      }
      this.bind(this.filtered.texture);
      return true;
    } catch (error) {
      this.release();
      if (!this.warned) {
        console.warn("Bath reflection capture failed; retaining the shared room lighting.", error);
        this.warned = true;
      }
      return false;
    } finally {
      // CubeCamera itself does not restore these if renderer.render throws.
      // Restore both the caller's scene visibility and its GPU target state.
      for (const [object, visible] of visibility) object.visible = visible;
      renderer.xr.enabled = previousXr;
      renderer.autoClear = previousAutoClear;
      this.capturing = false;
      renderer.setRenderTarget(previousTarget, previousFace, previousMipmap);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.release();
    this.disposed = true;
    this.pending = false;
  }
}
