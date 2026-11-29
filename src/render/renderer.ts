import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CFG, type Quality } from '../config';

// Le jeu raisonne avec Z vers le haut (comme Unreal): à régler avant de créer le moindre objet Three.js
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export const SKY_HORIZON = new THREE.Color(0xf2d9a8);
const SKY_ZENITH = new THREE.Color(0x5aa7e0);
// Ciel de la terre en colère: horizon brûlé, zénith pourpre
const ANGRY_HORIZON = new THREE.Color(0xe08a62);
const ANGRY_ZENITH = new THREE.Color(0x7a3c62);

/** Dôme de ciel en dégradé, qui suit la caméra */
function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uHorizon: { value: SKY_HORIZON.clone() },
      uZenith: { value: SKY_ZENITH.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.z, 0.0, 1.0);
        gl_FragColor = vec4(mix(uHorizon, uZenith, pow(h, 0.55)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 24, 12), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  return sky;
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly sky = createSky();
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private readonly quality: Quality;
  /** Couleur de l'horizon (fond et brouillard), qui suit la colère de la terre */
  private readonly horizon = SKY_HORIZON.clone();
  /** Ciel du biome, calme et en colère (mélangé pendant les changements de biome) */
  private readonly calmHorizon = SKY_HORIZON.clone();
  private readonly calmZenith = SKY_ZENITH.clone();
  private readonly angryHorizon = ANGRY_HORIZON.clone();
  private readonly angryZenith = ANGRY_ZENITH.clone();
  private anger = 0;
  private fogNear = 0;

  constructor(private readonly parent: HTMLElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      antialias: quality.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.domElement.id = 'game-canvas';
    parent.prepend(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(CFG.camera.fov, 1, 20, 36000);
    this.scene.add(this.camera);

    this.scene.background = this.horizon;
    this.scene.add(this.sky);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.5);
    sun.position.set(-0.5, -0.35, 0.8);
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight(0xcfe4ff, 0xc9a56a, 0.95));

    if (quality.bloom) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.5, 1.15);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 150));
  }

  /** Distance de vue des chunks: règle le brouillard qui masque leur apparition */
  setViewDistance(chunks: number): void {
    const far = Math.max(1, chunks - 0.6) * CFG.terrain.chunkSize;
    this.fogNear = far * 0.45;
    this.scene.fog = new THREE.Fog(this.horizon, this.fogNear, far);
  }

  /** Cinématique: le brouillard recule (0 = normal, 1 = début du brouillard repoussé vers l'horizon) */
  setFogClear(amount: number): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (!fog) return;
    fog.near = this.fogNear + (fog.far - this.fogNear) * 0.6 * Math.min(1, Math.max(0, amount));
  }

  /** Colère de la terre, de 0 (ciel clair) à 1 (ciel brûlé et pourpre): teinte le ciel, le fond et le brouillard */
  setAnger(anger: number): void {
    const a = Math.min(1, Math.max(0, anger));
    this.anger = a;
    this.horizon.copy(this.calmHorizon).lerp(this.angryHorizon, a);
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    (u.uHorizon.value as THREE.Color).copy(this.horizon);
    (u.uZenith.value as THREE.Color).copy(this.calmZenith).lerp(this.angryZenith, a);
    if (this.scene.fog) (this.scene.fog as THREE.Fog).color.copy(this.horizon);
  }

  /** Ciel d'un biome, ou mélange de deux biomes pendant un changement (t: 0 = from, 1 = to) */
  setPalette(
    from: { horizon: THREE.Color; zenith: THREE.Color; angryHorizon: THREE.Color; angryZenith: THREE.Color },
    to: { horizon: THREE.Color; zenith: THREE.Color; angryHorizon: THREE.Color; angryZenith: THREE.Color },
    t: number,
  ): void {
    this.calmHorizon.copy(from.horizon).lerp(to.horizon, t);
    this.calmZenith.copy(from.zenith).lerp(to.zenith, t);
    this.angryHorizon.copy(from.angryHorizon).lerp(to.angryHorizon, t);
    this.angryZenith.copy(from.angryZenith).lerp(to.angryZenith, t);
    this.setAnger(this.anger);
  }

  resize(): void {
    const width = Math.max(1, this.parent.clientWidth || window.innerWidth);
    const height = Math.max(1, this.parent.clientHeight || window.innerHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap);

    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = `${width}px`;
    this.renderer.domElement.style.height = `${height}px`;

    this.camera.aspect = width / height;
    // Sur un écran en portrait, on élargit le champ vertical pour garder la même largeur utile
    this.camera.fov = this.camera.aspect < 1 ? CFG.camera.fov + 22 * (1 - this.camera.aspect) : CFG.camera.fov;
    this.camera.updateProjectionMatrix();

    if (this.composer && this.bloom) {
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(width, height);
      this.bloom.resolution.set(width * this.quality.bloomScale, height * this.quality.bloomScale);
    }
  }

  /** Échelle de projection pour dimensionner les particules (points) en unités monde */
  get pointScale(): number {
    const heightPx = this.renderer.domElement.height;
    return heightPx / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  render(): void {
    this.sky.position.copy(this.camera.position);
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
