import * as THREE from 'three';
import { makePaperPipeline } from '../paper.js';
import { AssetTextureLoader } from '../asset_loaders.js';
import { loadAssetURL } from '../asset_transport.js';
import lunarPathData from './lunar_path.json' with { type: 'json' };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

const VERT = `varying vec2 vUv;varying vec3 worldN;varying vec3 worldP;
void main(){vUv=uv;worldN=normalize(mat3(modelMatrix)*normal);vec4 p=modelMatrix*vec4(position,1.);worldP=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;

function makeLunarStars() {
  const count = 2400;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let seed = 9187;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) {
    const z = rnd() * 2 - 1;
    const q = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    const dist = 2600 + rnd() * 700;
    pos.set([r * Math.cos(q) * dist, z * dist, r * Math.sin(q) * dist], i * 3);
    const bright = 0.25 + 0.75 * Math.pow(rnd(), 2.2);
    const tint = rnd();
    col.set([
      bright * (0.85 + 0.15 * tint),
      bright * 0.93,
      bright * (1.0 - 0.12 * tint),
    ], i * 3);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(
    geom,
    new THREE.PointsMaterial({
      size: 1.35,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      fog: false,
    }),
  );
  pts.name = 'Lunar sky stars';
  pts.renderOrder = -20;
  pts.userData.noNormal = true;
  return pts;
}

export async function makeLunarWorld({ renderer, gltfLoader, glowTexture, lowQuality = false }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#02050d');
  const camera = new THREE.PerspectiveCamera(22.9, innerWidth / innerHeight, 0.4, 4800);

  const paper = makePaperPipeline(renderer, scene, camera, {
    ink: 0,
    grain: 0.014,
    bloomStrength: 0.16,
    paper: '#eef3f6',
    autoNear: false,
  });
  if (lowQuality) paper.bloom.enabled = false;

  const stars = makeLunarStars();
  scene.add(stars);

  // Exact solar direction from moon_station-asia-dusk (.832, .437, .346) -> Y-up
  const sunDir = new THREE.Vector3(0.832, 0.346, -0.437).normalize();
  const sun = new THREE.DirectionalLight('#fffaf2', 4.35);
  sun.position.copy(sunDir).multiplyScalar(145).add(new THREE.Vector3(-12, 0, 14));
  sun.target.position.set(-12, 0, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(lowQuality ? 1024 : 2048, lowQuality ? 1024 : 2048);
  sun.shadow.camera.left = -64;
  sun.shadow.camera.right = 64;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 310;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  scene.add(sun);
  scene.add(sun.target);

  // Faint cool earthshine bounce fill preserving crisp vacuum shadows.
  const hemi = new THREE.HemisphereLight('#84a6d8', '#0c1018', 0.24);
  scene.add(hemi);

  const texLoader = new AssetTextureLoader();
  const [gltf, rocksBuf, gravelDiff, moon02Nor, meteorNor, nightMap, earthTexture, cloudTexture] = await Promise.all([
    loadAssetURL('/assets/zones/lunar.glb').then(url=>gltfLoader.loadAsync(url)),
    loadAssetURL('/assets/earth/lunar_rocks.bin').then(url=>fetch(url)).then(r=>r.arrayBuffer()),
    texLoader.loadAsync('/assets/earth/lunar_gravel_diff.webp'),
    texLoader.loadAsync('/assets/earth/lunar_moon02_nor.webp'),
    texLoader.loadAsync('/assets/earth/lunar_meteor_nor.webp'),
    texLoader.loadAsync('/assets/earth/night.jpg'),
    texLoader.loadAsync('/assets/earth/earth.jpg'),
    texLoader.loadAsync('/assets/earth/clouds.jpg'),
  ]);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  earthTexture.colorSpace = THREE.SRGBColorSpace;
  cloudTexture.colorSpace = THREE.NoColorSpace;
  earthTexture.wrapS = cloudTexture.wrapS = THREE.RepeatWrapping;
  earthTexture.anisotropy = cloudTexture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  gravelDiff.colorSpace = THREE.SRGBColorSpace;
  moon02Nor.colorSpace = THREE.NoColorSpace;
  meteorNor.colorSpace = THREE.NoColorSpace;
  for (const t of [gravelDiff, moon02Nor, meteorNor]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
  }
  nightMap.colorSpace = THREE.SRGBColorSpace;
  nightMap.wrapS = THREE.RepeatWrapping;
  nightMap.anisotropy = maxAniso;

  const stationGroup = gltf.scene;
  stationGroup.name = 'Lunar_Station_Assembly';
  scene.add(stationGroup);

  const glassMats = {};
  for (const v of [1, 2]) {
    glassMats[`Lunar_Glazing_${v}`] = new THREE.MeshPhysicalMaterial({
      color: v === 1 ? '#cbe0d4' : '#d2ded8',
      roughness: v === 1 ? 0.15 : 0.18,
      metalness: 0.06,
      ior: 1.48,
      transparent: true,
      opacity: v === 1 ? 0.31 : 0.36,
      emissive: '#ffa84a',
      emissiveIntensity: 0.20,
      depthWrite: false,
      side: THREE.FrontSide,
    });
  }

  const protoMap = new Map();
  let protoRoot = null;
  stationGroup.traverse((o) => {
    if (o.name === 'Lunar_Rock_Prototypes') {
      protoRoot = o;
      o.visible = false;
    }
    if (!o.isMesh) return;
    if (o.name.startsWith('RockProto_')) {
      o.visible = false;
      const mat = o.material;
      if (mat) {
        mat.envMapIntensity = 0.24;
        if (mat.name === 'Lunar_Rock_Breccia_VCol') mat.vertexColors = true;
      }
      protoMap.set(o.name, o);
      return;
    }

    o.castShadow = true;
    o.receiveShadow = true;

    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const replaced = mats.map((m) => {
      if (!m) return m;
      if (glassMats[m.name]) {
        o.castShadow = false;
        o.renderOrder = 3;
        return glassMats[m.name];
      }
      if (m.name?.startsWith('Warm-white')) {
        m.emissive.set('#ffae58');
        m.emissiveIntensity = 2.6;
        o.castShadow = false;
      } else if (m.name === 'Lunar_Beacon_Glow') {
        m.emissive.set('#ffb457');
        m.emissiveIntensity = 2.4;
      } else if (m.name?.startsWith('Crop foliage')) {
        m.emissive.copy(m.color);
        m.emissiveIntensity = 0.24;
      } else if (m.name === 'Lunar_Regolith_PBR') {
        m.envMapIntensity = 0.28;
        if (m.map) m.map.anisotropy = maxAniso;
        if (m.normalMap) m.normalMap.anisotropy = maxAniso;
        // Port terrain.regolith() multi-scale tiled gravel, moon_02 sand, and micrometeorite pits
        m.onBeforeCompile = (shader) => {
          shader.uniforms.uGravelDiff = { value: gravelDiff };
          shader.uniforms.uMoon02Nor = { value: moon02Nor };
          shader.uniforms.uMeteorNor = { value: meteorNor };
          shader.vertexShader = 'varying vec3 vLunarWorldPos;\n' + shader.vertexShader.replace(
            '#include <project_vertex>',
            '#include <project_vertex>\n  vLunarWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
          );
          shader.fragmentShader =
            'varying vec3 vLunarWorldPos;\nuniform sampler2D uGravelDiff, uMoon02Nor, uMeteorNor;\n' +
            shader.fragmentShader
              .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
  float gGrain = texture2D(uGravelDiff, vLunarWorldPos.xz * 0.236).r;
  diffuseColor.rgb *= mix(1.0, gGrain, 0.85);`,
              )
              .replace(
                '#include <normal_fragment_maps>',
                `#include <normal_fragment_maps>
  vec3 mNor = texture2D(uMoon02Nor, vLunarWorldPos.xz * 0.163).xyz * 2.0 - 1.0;
  vec3 pNor = texture2D(uMeteorNor, vLunarWorldPos.xz * 0.073).xyz * 2.0 - 1.0;
  vec3 regDetail = vec3(mNor.x * 0.56 + pNor.x * 0.48, 0.0, -(mNor.y * 0.56 + pNor.y * 0.48));
  normal = normalize(normal + (viewMatrix * vec4(regDetail, 0.0)).xyz);`,
              );
        };
        m.customProgramCacheKey = () => 'lunar-regolith-v1';
      }
      return m;
    });
    o.material = Array.isArray(o.material) ? replaced : replaced[0];
  });
  if (protoRoot) protoRoot.removeFromParent();

  // Populate GPU-instanced rock & gravel field from lunar_rocks.bin (~16,500 rocks)
  const rocksGroup = new THREE.Group();
  rocksGroup.name = 'Lunar_Instanced_Rocks';
  scene.add(rocksGroup);
  const protoNames = [
    ...Array.from({ length: 4 }, (_, i) => `RockProto_scan_${i}`),
    ...Array.from({ length: 6 }, (_, i) => `RockProto_breccia_${i}`),
    ...Array.from({ length: 4 }, (_, i) => `RockProto_pebble_${i}`),
  ];
  const hdrView = new Uint32Array(rocksBuf, 0, 2 + protoNames.length);
  const protoCount = hdrView[0];
  const f32Data = new Float32Array(rocksBuf, (2 + protoCount) * 4);
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const dummyMat = new THREE.Matrix4();
  let floatCursor = 0;

  for (let i = 0; i < protoCount && i < protoNames.length; i++) {
    const fullCount = hdrView[2 + i];
    const drawCount = lowQuality && i >= 10 ? Math.ceil(fullCount * 0.35) : fullCount;
    const protoMesh = protoMap.get(protoNames[i]);
    if (protoMesh && drawCount > 0) {
      const inst = new THREE.InstancedMesh(protoMesh.geometry, protoMesh.material, drawCount);
      inst.name = `Instanced_${protoNames[i]}`;
      inst.castShadow = i < 10;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      for (let k = 0; k < drawCount; k++) {
        const base = floatCursor + k * 10;
        dummyPos.set(f32Data[base], f32Data[base + 1], f32Data[base + 2]);
        dummyQuat.set(f32Data[base + 3], f32Data[base + 4], f32Data[base + 5], f32Data[base + 6]);
        dummyScale.set(f32Data[base + 7], f32Data[base + 8], f32Data[base + 9]);
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        inst.setMatrixAt(k, dummyMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      rocksGroup.add(inst);
    }
    floatCursor += fullCount * 10;
  }

  // Interior warm horticultural lights inside both crop biodomes
  const lampA1 = new THREE.PointLight('#ffac55', 18, 16, 1.5);
  lampA1.position.set(-20.95, 1.35, 1.6);
  const lampA2 = new THREE.PointLight('#ffaa50', 11, 13, 1.5);
  lampA2.position.set(-27.42, 0.95, -2.92);
  scene.add(lampA1, lampA2);

  // Subtle holographic survey trace above the carved rover tracks + 9 pulsing beacons
  const pathPoints = lunarPathData.path.map(([x, y, z]) => new THREE.Vector3(x, y + 0.10, z));
  const surfaceCurve = new THREE.CatmullRomCurve3(pathPoints);
  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float time;varying vec2 vUv;
      void main(){
        float endFade=smoothstep(0.,.14,vUv.x)*smoothstep(1.,.86,vUv.x);
        float dash=smoothstep(.30,.72,sin(vUv.x*115.-time*1.35)*.5+.5);
        float pulse=.55+.45*sin(vUv.x*6.28318*2.0-time*1.6);
        vec3 col=mix(vec3(.82,.62,.36),vec3(1.,.83,.54),pulse);
        gl_FragColor=vec4(col,endFade*(.04+.11*dash)*(.72+.28*pulse));
      }`,
  });
  const pathGuide = new THREE.Mesh(new THREE.TubeGeometry(surfaceCurve, 96, 0.045, 6, false), ribbonMat);
  pathGuide.name = 'Lunar_Surface_Guide';
  pathGuide.userData.noNormal = true;
  pathGuide.renderOrder = 2;
  scene.add(pathGuide);

  const beaconSprites = lunarPathData.beacons.map(([x, y, z], i) => {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: '#ffbe6b',
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y + 0.02, z);
    sp.scale.setScalar(0.52);
    sp.userData.phase = i * 0.55;
    sp.userData.noNormal = true;
    scene.add(sp);
    return sp;
  });

  // East Asia dusk-terminator 3D Earth in the lunar sky
  const earthSphere = new THREE.SphereGeometry(1, 128, 64);
  const HERO_EARTH_POS = new THREE.Vector3(212.0, -342.0, -1308.0);
  const EARTH_RADIUS = 122.0;
  const heroCamPos = new THREE.Vector3(0, 42, 114);

  const earthView = heroCamPos.clone().sub(HERO_EARTH_POS).normalize();
  const rightVec = new THREE.Vector3(1, 0, 0);
  const eastSky = rightVec.clone().sub(earthView.clone().multiplyScalar(rightVec.dot(earthView))).normalize();
  const northSky = earthView.clone().cross(eastSky).normalize();
  const earthSunDir = new THREE.Vector3()
    .addScaledVector(eastSky, -0.71)
    .addScaledVector(northSky, 0.665)
    .addScaledVector(earthView, 0.224)
    .normalize();
  const earthHalfVec = earthSunDir.clone().add(earthView).normalize();

  const earthUniforms = {
    surface: { value: earthTexture },
    cloudMap: { value: cloudTexture },
    nightMap: { value: nightMap },
    sun: { value: earthSunDir },
    halfVec: { value: earthHalfVec },
    cloudShift: { value: 0.008 },
    fade: { value: 1 },
  };

  const earthMat = new THREE.ShaderMaterial({
    uniforms: earthUniforms,
    vertexShader: VERT,
    fragmentShader: `
      uniform sampler2D surface, cloudMap, nightMap;
      uniform vec3 sun, halfVec;
      uniform float cloudShift, fade;
      varying vec2 vUv; varying vec3 worldN; varying vec3 worldP;
      void main(){
        vec3 n = normalize(worldN);
        vec3 view = normalize(cameraPosition - worldP);
        float d = dot(n, sun);
        float positive = max(0., d + .19);
        float gradual = smoothstep(-.145, .57, d);
        float illum = pow(positive, .93) * mix(.27, 1.0, gradual) * 1.28;
        vec3 day = texture2D(surface, vUv).rgb + vec3(.006, .025, .054);
        float clRaw = texture2D(cloudMap, vUv + vec2(cloudShift, 0.)).r;
        float cloud = smoothstep(.035, .98, clRaw) * .96;
        float shRaw = texture2D(cloudMap, vUv + vec2(cloudShift + .0010, -.00065)).r;
        vec3 ground = day * (1. - .38 * shRaw);
        float water = clamp((day.b - day.r) * 4.0, 0., 1.);
        float glint = pow(max(0., dot(n, halfVec)), 68.) * water * .42;
        ground += vec3(.33, .36, .38) * glint;
        vec3 combined = mix(ground, vec3(.91, .945, .99), cloud);
        vec3 lit = combined * illum;
        float edge = pow(1. - abs(dot(n, view)), 3.8);
        float skyday = pow(max(0., d + .105), .56);
        lit += vec3(.23, .74, 1.75) * edge * skyday * .72;
        vec3 nightCol = texture2D(nightMap, vUv).rgb;
        float lumNight = dot(nightCol, vec3(.333));
        float urban = smoothstep(.02, .52, lumNight) * .48 * clamp(-4.6 * d + .45, 0., 1.) * (1. - cloud * .88);
        lit += vec3(1.0, .66, .33) * urban;
        vec3 darkSide = combined * vec3(.007, .016, .034) + vec3(.0016, .0036, .0072);
        vec3 finalCol = (lit + darkSide) * fade;
        gl_FragColor = vec4(finalCol, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const earthGroup = new THREE.Group();
  earthGroup.name = 'Lunar_View_Earth';
  earthGroup.position.copy(HERO_EARTH_POS);
  scene.add(earthGroup);

  const earthMesh = new THREE.Mesh(earthSphere, earthMat);
  earthMesh.scale.setScalar(EARTH_RADIUS);
  earthMesh.userData.noNormal = true;
  const tilt = (5 * Math.PI) / 180;
  const ep = eastSky.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(northSky, -Math.sin(tilt));
  const npole = eastSky.clone().multiplyScalar(Math.sin(tilt)).addScaledVector(northSky, Math.cos(tilt));
  const lon = (114 * Math.PI) / 180;
  const lat = (24 * Math.PI) / 180;
  const cosL = Math.cos(lat);
  const aim = new THREE.Vector3(cosL * Math.cos(lon), Math.sin(lat), -cosL * Math.sin(lon));
  const le = new THREE.Vector3(-Math.sin(lon), 0, -Math.cos(lon));
  const ln = new THREE.Vector3(-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon));
  const mLocal = new THREE.Matrix4().makeBasis(le, aim, ln.clone().negate()).transpose();
  const mWorld = new THREE.Matrix4().makeBasis(ep, earthView, npole.clone().negate());
  earthMesh.quaternion.setFromRotationMatrix(mWorld.multiply(mLocal));
  earthGroup.add(earthMesh);

  const atmoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { sun: { value: earthSunDir }, fade: earthUniforms.fade },
    vertexShader: VERT,
    fragmentShader: `
      uniform vec3 sun; uniform float fade;
      varying vec3 worldN; varying vec3 worldP;
      void main(){
        vec3 n = normalize(worldN);
        vec3 v = normalize(cameraPosition - worldP);
        float mu = abs(dot(n, v));
        float rim = smoothstep(.0, .14, mu) * (1. - smoothstep(.14, .42, mu));
        float day = pow(max(0., dot(n, sun) + .22), .62);
        gl_FragColor = vec4(vec3(.22, .62, 1.38), rim * day * .88 * fade);
      }`,
  });
  const limb = new THREE.Mesh(earthSphere, atmoMat);
  limb.scale.setScalar(EARTH_RADIUS * 1.015);
  limb.userData.noNormal = true;
  earthGroup.add(limb);

  const coronaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { sun: { value: earthSunDir }, fade: earthUniforms.fade },
    vertexShader: VERT,
    fragmentShader: `
      uniform vec3 sun; uniform float fade;
      varying vec3 worldN; varying vec3 worldP;
      void main(){
        vec3 n = normalize(worldN);
        vec3 v = normalize(cameraPosition - worldP);
        float mu = abs(dot(n, v));
        float rim = smoothstep(.16, .34, mu) * (1. - smoothstep(.34, .54, mu));
        float day = pow(max(0., dot(n, sun) + .18), .70);
        gl_FragColor = vec4(vec3(.11, .46, 1.12), rim * day * .34 * fade);
      }`,
  });
  const corona = new THREE.Mesh(earthSphere, coronaMat);
  corona.scale.setScalar(EARTH_RADIUS * 1.060);
  corona.userData.noNormal = true;
  earthGroup.add(corona);

  // Delicate Earth-to-Moon transfer arc rising gently from the crater ridge to the sunlit Earth limb
  const arcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-28, -2, -26),
    new THREE.Vector3(-18, -72, -320),
    new THREE.Vector3(34, -220, -860),
    new THREE.Vector3(98, -326, -1245),
  ]);
  const arcMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, fade: earthUniforms.fade },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float time, fade; varying vec2 vUv;
      void main(){
        float endFade = smoothstep(0., .18, vUv.x) * smoothstep(1., .80, vUv.x);
        float pulse = exp(-pow((fract(vUv.x - time * .085) - .5) * 4.2, 2.0));
        vec3 col = mix(vec3(.36, .64, .92), vec3(1.0, .86, .58), pulse);
        float alpha = endFade * (.08 + .20 * pulse) * fade;
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const earthArc = new THREE.Mesh(new THREE.TubeGeometry(arcCurve, 96, 0.34, 6, false), arcMat);
  earthArc.name = 'Earth_Moon_Transit_Arc';
  earthArc.userData.noNormal = true;
  scene.add(earthArc);

  const arrivalPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 56, 134),
    new THREE.Vector3(0, 50, 126),
    new THREE.Vector3(0, 44.5, 118),
    heroCamPos.clone(),
  ]);

  const baseTarget = new THREE.Vector3(0, 4.86, 0);
  let dragX = 0;
  let dragY = 0;
  let targetDragX = 0;
  let targetDragY = 0;
  let pathDolly = 0;
  let targetPathDolly = 0;
  let elapsed = 0;
  let currentAspect = innerWidth / innerHeight;

  function applyFraming(tiltU = 1, aspect = currentAspect) {
    currentAspect = aspect;
    const narrow = clamp((1.45 - aspect) / 1.0, 0, 1);
    camera.fov = 22.9 + 19.5 * narrow;
    camera.aspect = aspect;

    earthGroup.position.set(
      THREE.MathUtils.lerp(HERO_EARTH_POS.x, -44, narrow),
      THREE.MathUtils.lerp(HERO_EARTH_POS.y, 12, narrow),
      THREE.MathUtils.lerp(HERO_EARTH_POS.z, -1240, narrow),
    );
    earthGroup.scale.setScalar(1 - 0.14 * narrow);
    earthArc.visible = narrow < 0.45;
    const screenShiftY = narrow * 8.5;
    const screenShiftX = narrow * -11.0;

    const u = clamp(tiltU, 0, 1);
    const arrivalPos = arrivalPath.getPoint(u);
    arrivalPos.x += narrow * 4 * u;
    arrivalPos.y += narrow * 6 * u;
    arrivalPos.z += narrow * 18 * u;

    const yawAngle = dragX * 0.24;
    const pivot = new THREE.Vector3(-12, 2, 0);
    const rel = arrivalPos.clone().sub(pivot);
    const cosY = Math.cos(yawAngle);
    const sinY = Math.sin(yawAngle);
    const orbitedPos = new THREE.Vector3(
      pivot.x + rel.x * cosY + rel.z * sinY,
      arrivalPos.y + dragY * 7.5 - pathDolly * 4.5,
      pivot.z - rel.x * sinY + rel.z * cosY,
    );
    const dollyDir = new THREE.Vector3(-0.22, -0.05, -0.97).normalize();
    orbitedPos.addScaledVector(dollyDir, pathDolly * 24);

    // Smooth camera downward tilt from zenith starry sky (+85°) down to lunar crater & Earth
    const heroLook = baseTarget.clone().add(new THREE.Vector3(screenShiftX + dragX * 7.5, screenShiftY + dragY * 9.5, 0));
    const heroDir = heroLook.clone().sub(orbitedPos).normalize();
    const endYaw = Math.atan2(heroDir.x, -heroDir.z);
    const endPitch = Math.asin(clamp(heroDir.y, -1, 1));
    const startPitch = (85 * Math.PI) / 180;
    const startYaw = 0;

    const tiltEased = smoothstep(0.0, 1.0, u);
    const yawEased = smoothstep(0.18, 0.92, u);
    const pitch = THREE.MathUtils.lerp(startPitch, endPitch, tiltEased);
    const yaw = THREE.MathUtils.lerp(startYaw, endYaw, yawEased);

    const lookDir = new THREE.Vector3(
      Math.cos(pitch) * Math.sin(yaw),
      Math.sin(pitch),
      -Math.cos(pitch) * Math.cos(yaw),
    ).normalize();

    camera.position.copy(orbitedPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(orbitedPos.clone().addScaledVector(lookDir, 120));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    stars.position.copy(camera.position);
  }

  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function tick(dt) {
    elapsed += dt;
    dragX = damp(dragX, targetDragX, 7.5, dt);
    dragY = damp(dragY, targetDragY, 7.5, dt);
    pathDolly = damp(pathDolly, targetPathDolly, 7.0, dt);
    ribbonMat.uniforms.time.value = elapsed;
    arcMat.uniforms.time.value = elapsed;
    earthUniforms.cloudShift.value = 0.008 + (elapsed * 0.00055) % 1;
    for (const sp of beaconSprites) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * 2.2 - sp.userData.phase);
      sp.material.opacity = 0.25 + 0.45 * wave;
      sp.scale.setScalar(0.42 + 0.24 * wave);
    }
    applyFraming(1, currentAspect);
  }

  function addDrag(dxNorm, dyNorm) {
    targetDragX = clamp(targetDragX - dxNorm * 1.65, -1, 1);
    targetDragY = clamp(targetDragY + dyNorm * 1.45, -1, 1);
    applyFraming(1, currentAspect);
  }

  function nudgePath(delta) {
    targetPathDolly = clamp(targetPathDolly + delta, -0.35, 0.7);
    applyFraming(1, currentAspect);
  }

  function resetView() {
    targetDragX = 0;
    targetDragY = 0;
    targetPathDolly = 0;
    dragX = 0;
    dragY = 0;
    pathDolly = 0;
    applyFraming(1, currentAspect);
  }

  function projectEarthBounds(width = innerWidth, height = innerHeight) {
    camera.updateMatrixWorld();
    const effR = EARTH_RADIUS * earthGroup.scale.x;
    const rightCol = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(effR);
    const upCol = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(effR);
    const center = earthGroup.position;
    return [
      center.clone().add(rightCol),
      center.clone().sub(rightCol),
      center.clone().add(upCol),
      center.clone().sub(upCol),
    ].map((v) => {
      v.project(camera);
      return { x: (v.x + 1) * width * 0.5, y: (1 - v.y) * height * 0.5 };
    });
  }

  return {
    scene,
    camera,
    earth: earthMesh,
    earthRadius: EARTH_RADIUS,
    station: stationGroup,
    rocksGroup,
    paper,
    poseArrival(u, aspect, fade = 1) {
      const f = clamp(fade, 0, 1);
      earthUniforms.fade.value = f;
      stars.material.opacity = 0.88 * f;
      applyFraming(u, aspect);
    },
    tick,
    render() {
      camera.updateMatrixWorld();
      paper.render();
    },
    resize(w, h) {
      currentAspect = w / Math.max(1, h);
      camera.aspect = currentAspect;
      camera.updateProjectionMatrix();
      paper.setSize(w, h);
      applyFraming(1, currentAspect);
    },
    addDrag,
    nudgePath,
    resetView,
    getDragState() {
      return {
        dragX,
        dragY,
        targetDragX,
        targetDragY,
        pathDolly,
        targetPathDolly,
        moved: Math.abs(targetDragX) > 0.01 || Math.abs(targetDragY) > 0.01 || Math.abs(targetPathDolly) > 0.01,
      };
    },
    projectEarthBounds,
  };
}
