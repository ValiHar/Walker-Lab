import * as THREE from 'three';
import { R, type Vec } from './orbit.ts';

const sphereVertex = `
  varying vec2 vUv;
  varying vec3 normalView;
  varying vec3 toEye;
  void main(){
    vUv=uv;
    normalView=normalMatrix*normal;
    vec4 p=modelViewMatrix*vec4(position,1.);
    toEye=-p.xyz;
    gl_Position=projectionMatrix*p;
  }
`;

export function makeEarth(redraw: () => void) {
  const globe = new THREE.Group();
  const loader = new THREE.TextureLoader();
  // These two equirectangular textures are sampled in display space. Lighting
  // is deliberately camera-relative to keep the viewed region legible.
  const day = loader.load(import.meta.env.BASE_URL + 'earth.jpg', redraw);
  const night = loader.load(import.meta.env.BASE_URL + 'night.jpg', redraw);
  const sphere = new THREE.SphereGeometry(1, 192, 128);
  const planet = new THREE.Mesh(
    sphere,
    new THREE.ShaderMaterial({
      uniforms: { day: { value: day }, night: { value: night } },
      vertexShader: sphereVertex,
      fragmentShader: `
      uniform sampler2D day,night;
      varying vec2 vUv;
      varying vec3 normalView,toEye;
      void main(){
        vec3 n=normalize(normalView);
        float light=dot(n,normalize(vec3(-.84,.5,.5)));
        float sunlight=smoothstep(-.24,.32,light);
        float edge=1.-clamp(dot(n,normalize(toEye)),0.,1.);
        vec3 d=texture2D(day,vUv).rgb;
        float ocean=smoothstep(.015,.095,d.b-d.r);
        vec3 sea=vec3(.028,.12,.195)+d*vec3(.26,.65,.68);
        vec3 land=vec3(.075,.143,.15)+d*vec3(.74,.87,.82);
        vec3 lit=mix(land,sea,ocean)*(.65+.37*max(light,0.));
        vec3 city=texture2D(night,vUv).rgb;
        vec3 dark=vec3(.011,.033,.075)+city*vec3(1.,.82,.61)+d*.07;
        vec3 rgb=mix(dark,lit,sunlight);
        rgb+=vec3(.09,.31,.48)*pow(edge,2.)+vec3(.33,.56,.58)*pow(edge,7.);
        gl_FragColor=vec4(rgb,1.);
      }
    `,
    }),
  );
  globe.add(planet);
  const air = new THREE.Mesh(
    sphere,
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: sphereVertex,
      fragmentShader: `
      varying vec3 normalView,toEye;
      void main(){
        float f=abs(dot(normalize(normalView),normalize(toEye)));
        float a=clamp(f*f/.143,0.,1.);
        gl_FragColor=vec4(.19,.62,1.,.63*pow(a,4.));
      }
    `,
    }),
  );
  air.scale.setScalar(1.08);
  air.renderOrder = -2;
  globe.add(air);
  return globe;
}

export function stars() {
  // Seed the sky so a projection always opens with the same composition.
  let seed = 812;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const xyz: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < 16500; i++) {
    const theta = Math.PI * 2 * random(),
      y = random() * 2 - 1;
    const r = Math.sqrt(1 - y * y);
    xyz.push(90 * r * Math.cos(theta), 90 * y, 90 * r * Math.sin(theta));
    const k = 0.08 + 0.57 * random() ** 5;
    colors.push(k * 0.82, k * 0.93, k);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dots = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      vertexColors: true,
      size: 1.15,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
    }),
  );
  dots.renderOrder = -3;
  return dots;
}

// Reuse GPU buffers for line segments and markers. Spacecraft are displayed as
// screen-sized points for legibility even when viewing the entire shell.
export type Ink = [number, number, number, number];
export class Brush {
  mesh: THREE.LineSegments | THREE.Points;
  private xyz: THREE.BufferAttribute;
  private rgba: THREE.BufferAttribute;
  private size: THREE.BufferAttribute;
  private count = 0;
  private geometry = new THREE.BufferGeometry();
  private material: THREE.ShaderMaterial;

  constructor(points = false) {
    this.xyz = new THREE.BufferAttribute(new Float32Array(4096 * 3), 3);
    this.rgba = new THREE.BufferAttribute(new Float32Array(4096 * 4), 4);
    this.size = new THREE.BufferAttribute(new Float32Array(4096), 1);
    this.bind();
    this.material = new THREE.ShaderMaterial({
      uniforms: { dpi: { value: 1 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 ink;
        attribute float diameter;
        uniform float dpi;
        varying vec4 pigment;
        void main(){
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          gl_PointSize=diameter*dpi;
          pigment=ink;
        }
      `,
      fragmentShader: points
        ? `
        varying vec4 pigment;
        void main(){
          float r=2.*length(gl_PointCoord-.5);
          float core=1.-smoothstep(.26,.4,r);
          float edge=1.-smoothstep(.33,.54,r);
          float haze=.44*pow(max(1.-r,0.),2.);
          gl_FragColor=vec4(pigment.rgb*(1.-.86*(edge-core)),pigment.a*min(1.,edge+haze));
        }
      `
        : `varying vec4 pigment;void main(){gl_FragColor=pigment;}`,
    });
    this.mesh = points
      ? new THREE.Points(this.geometry, this.material)
      : new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = points ? 3 : 1;
  }
  private bind() {
    for (const [name, attr] of [
      ['position', this.xyz],
      ['ink', this.rgba],
      ['diameter', this.size],
    ] as const) {
      this.geometry.setAttribute(name, attr.setUsage(THREE.DynamicDrawUsage));
    }
  }
  pen(p: Vec, ink: Ink, size = 1) {
    const i = this.count++;
    if (i === this.xyz.count) {
      const grow = (old: THREE.BufferAttribute) => {
        const buffer = new Float32Array(old.array.length * 2);
        buffer.set(old.array);
        return new THREE.BufferAttribute(buffer, old.itemSize);
      };
      this.geometry.dispose();
      this.xyz = grow(this.xyz);
      this.rgba = grow(this.rgba);
      this.size = grow(this.size);
      this.bind();
    }
    this.xyz.setXYZ(i, p[0] / R, p[1] / R, p[2] / R);
    this.rgba.setXYZW(i, ...ink);
    this.size.setX(i, size);
  }
  line(a: Vec, b: Vec, color: Ink) {
    this.pen(a, color);
    this.pen(b, color);
  }
  stroke(path: Vec[], color: Ink) {
    for (let i = 1; i < path.length; i++) this.line(path[i - 1], path[i], color);
  }
  flush(dpi: number) {
    this.material.uniforms.dpi.value = dpi;
    this.geometry.setDrawRange(0, this.count);
    this.xyz.needsUpdate = this.rgba.needsUpdate = this.size.needsUpdate = true;
    this.count = 0;
  }
}
