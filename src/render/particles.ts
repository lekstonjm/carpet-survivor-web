import * as THREE from 'three';
import { hdrBoost } from './hdr';

/**
 * Système de particules lumineuses (étincelles d'explosion, onde de nova...).
 * Un seul objet Points pour tout le jeu: positions, couleurs HDR et tailles sont mises à jour à chaque image.
 */
export class Particles {
  readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly position: Float32Array;
  private readonly color: Float32Array;
  private readonly size: Float32Array;
  private readonly velocity: Float32Array;
  private readonly baseColor: Float32Array;
  private readonly baseSize: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly drag: Float32Array;
  private readonly gravity: Float32Array;
  private cursor = 0;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.position = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.velocity = new Float32Array(capacity * 3);
    this.baseColor = new Float32Array(capacity * 3);
    this.baseSize = new Float32Array(capacity);
    this.life = new Float32Array(capacity); // 0 = particule libre
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);

    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uScale: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        uniform float uScale;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(aSize * uScale / max(-mv.z, 1.0), 96.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.05, d);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * a, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  setScale(scale: number): void {
    this.material.uniforms.uScale.value = scale;
  }

  /** Émet une gerbe d'étincelles. size = diamètre monde en uu; couleur multipliée par `boost` pour le halo. */
  burst(
    x: number, y: number, z: number, color: [number, number, number],
    count: number, speed: number, size: number, life: number, boost = 6,
  ): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      // direction aléatoire uniforme sur la sphère
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.4 + Math.random() * 0.6);

      this.setParticle(i, x, y, z, Math.cos(phi) * r * s, Math.sin(phi) * r * s, u * s, color, size, life, boost, 3, 400);
    }
  }

  /** Traînée de particules qui file d'un point vers un autre en `life` secondes (rassemblement d'un boss) */
  stream(
    fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number,
    color: [number, number, number], count: number, size: number, life: number,
  ): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const l = life * (0.8 + Math.random() * 0.4);
      const jx = (Math.random() - 0.5) * 120;
      const jy = (Math.random() - 0.5) * 120;
      const jz = (Math.random() - 0.5) * 120;
      this.setParticle(i, fromX + jx, fromY + jy, fromZ + jz,
        (toX - fromX) / l, (toY - fromY) / l, (toZ - fromZ) / l, color, size, l, 5, 0, 0);
    }
  }

  /** Anneau horizontal qui s'étend (onde de nova) */
  ring(x: number, y: number, z: number, color: [number, number, number], count: number, speed: number, size: number, life: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const a = (n / count) * Math.PI * 2 + Math.random() * 0.05;
      this.setParticle(i, x, y, z, Math.cos(a) * speed, Math.sin(a) * speed, 0, color, size, life, 7, 1.5, 0);
    }
  }

  private setParticle(
    i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number,
    color: [number, number, number], size: number, life: number, boost: number, drag: number, gravity: number,
  ): void {
    this.position[i * 3] = x;
    this.position[i * 3 + 1] = y;
    this.position[i * 3 + 2] = z;
    this.velocity[i * 3] = vx;
    this.velocity[i * 3 + 1] = vy;
    this.velocity[i * 3 + 2] = vz;
    const b = hdrBoost(boost);
    this.baseColor[i * 3] = color[0] * b;
    this.baseColor[i * 3 + 1] = color[1] * b;
    this.baseColor[i * 3 + 2] = color[2] * b;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = drag;
    this.gravity[i] = gravity;
  }

  update(dt: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = Math.max(this.life[i], 0) / this.maxLife[i]; // 1 -> 0
      const damp = Math.max(0, 1 - this.drag[i] * dt);
      this.velocity[i * 3] *= damp;
      this.velocity[i * 3 + 1] *= damp;
      this.velocity[i * 3 + 2] = this.velocity[i * 3 + 2] * damp - this.gravity[i] * dt;
      this.position[i * 3] += this.velocity[i * 3] * dt;
      this.position[i * 3 + 1] += this.velocity[i * 3 + 1] * dt;
      this.position[i * 3 + 2] += this.velocity[i * 3 + 2] * dt;

      this.size[i] = this.baseSize[i] * t;
      this.color[i * 3] = this.baseColor[i * 3] * t;
      this.color[i * 3 + 1] = this.baseColor[i * 3 + 1] * t;
      this.color[i * 3 + 2] = this.baseColor[i * 3 + 2] * t;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
    this.geometry.attributes.aSize.needsUpdate = true;
  }
}
