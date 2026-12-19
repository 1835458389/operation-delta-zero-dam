import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type GraphicsQuality = 'low' | 'medium' | 'high';

const TacticalGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.24 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.06 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uContrast;
    uniform float uSaturation;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      vec3 shadowTint = vec3(0.95, 0.99, 1.03);
      vec3 highTint = vec3(1.03, 1.01, 0.96);
      col *= mix(shadowTint, highTint, smoothstep(0.15, 0.85, luma));

      vec2 dist = (vUv - 0.5) * vec2(1.28, 1.0);
      float vig = 1.0 - smoothstep(0.38, 0.95, dot(dist, dist)) * uVignette;
      col *= vig;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

function detectSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const info = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      if (/swiftshader|llvmpipe|software|basic render|subzero/i.test(info)) {
        return true;
      }
    }
    const baseRenderer = String(gl.getParameter(gl.RENDERER) || '');
    return /swiftshader|llvmpipe|software/i.test(baseRenderer);
  } catch {
    return false;
  }
}

export class TacticalRenderPipeline {
  public readonly studioEnvMap: THREE.Texture;
  public readonly outdoorEnvMap: THREE.Texture;
  public readonly isSoftwareGpu: boolean;

  private studioRT: THREE.WebGLRenderTarget;
  private outdoorRT: THREE.WebGLRenderTarget;

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  private quality: GraphicsQuality = 'high';

  constructor(
    private renderer: THREE.WebGLRenderer,
    initialScene: THREE.Scene,
    initialCamera: THREE.Camera
  ) {
    this.isSoftwareGpu = detectSoftwareRenderer(renderer);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    // 1. Studio RoomEnvironment for Black Site Hangar, Gunsmith Workbench, and First-Person Weapon
    const roomEnv = new RoomEnvironment();
    this.studioRT = pmrem.fromScene(roomEnv, 0.035);
    this.studioEnvMap = this.studioRT.texture;
    roomEnv.dispose();

    // 2. Alpine Outdoor Daylight Environment for Zero Dam (eliminates pitch-black metallic undersides!)
    const outdoorEnvScene = new THREE.Scene();
    const skyHem = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vPos;
          void main() {
            float h = normalize(vPos).y;
            vec3 ground = vec3(0.32, 0.30, 0.25);
            vec3 horizon = vec3(0.80, 0.87, 0.92);
            vec3 zenith = vec3(0.24, 0.48, 0.74);
            vec3 col = h < 0.0 ? mix(horizon, ground, clamp(-h * 2.2, 0.0, 1.0)) : mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.7));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff5dc })
    );
    sunDisc.position.set(9, 12, 7);
    outdoorEnvScene.add(skyHem, sunDisc);
    this.outdoorRT = pmrem.fromScene(outdoorEnvScene, 0.04);
    this.outdoorEnvMap = this.outdoorRT.texture;
    skyHem.geometry.dispose();
    (skyHem.material as THREE.Material).dispose();
    sunDisc.geometry.dispose();
    (sunDisc.material as THREE.Material).dispose();
    pmrem.dispose();

    // 3. Hardware-GPU Post-Processing Composer (Half-Res Bloom + Tactical Grade + ACES Output)
    // On software GPUs (SwiftShader/llvmpipe), keep fast direct ACES Filmic + full PMREM envMaps to stay smooth!
    if (!this.isSoftwareGpu) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.composer = new EffectComposer(renderer);
      this.renderPass = new RenderPass(initialScene, initialCamera);
      // Half-resolution bloom delivers the same soft tactical glow at 4x lower fill-rate cost
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
        0.22,
        0.4,
        0.86
      );
      this.gradePass = new ShaderPass(TacticalGradeShader);
      this.outputPass = new OutputPass();

      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(this.gradePass);
      this.composer.addPass(this.outputPass);
    }
  }

  public applyQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const maxPr = this.isSoftwareGpu ? 1 : quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGpu && quality !== 'low';
    if (this.bloomPass && this.gradePass) {
      this.bloomPass.enabled = quality === 'high';
      this.bloomPass.strength = quality === 'high' ? 0.22 : 0;
      this.gradePass.enabled = quality !== 'low';
    }
    this.setSize(window.innerWidth, window.innerHeight);
  }

  public setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    if (this.composer && this.bloomPass) {
      this.composer.setSize(width, height);
      this.bloomPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
    }
  }

  public renderScene(scene: THREE.Scene, camera: THREE.Camera, vignetteStrength = 0.22): void {
    if (this.quality === 'low' || !this.composer || !this.renderPass || !this.gradePass) {
      this.renderer.clear();
      this.renderer.render(scene, camera);
      return;
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.gradePass.uniforms.uVignette.value = vignetteStrength;
    this.composer.render();
  }

  public renderWorldWithViewmodel(
    worldScene: THREE.Scene,
    worldCamera: THREE.Camera,
    viewmodelScene: THREE.Scene,
    viewmodelCamera: THREE.Camera,
    adsAlpha = 0
  ): void {
    const vignette = 0.18 + adsAlpha * 0.24;
    this.renderScene(worldScene, worldCamera, vignette);
    this.renderer.clearDepth();
    this.renderer.render(viewmodelScene, viewmodelCamera);
  }

  public dispose(): void {
    this.studioRT.dispose();
    this.outdoorRT.dispose();
    this.composer?.dispose();
  }
}
