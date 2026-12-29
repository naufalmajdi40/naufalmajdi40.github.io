/* grafis.js — muat TEPAT SETELAH three.min.js (r128), sebelum script game */
(() => {
  'use strict';
  const T = window.THREE;
  let level = window.matchMedia('(pointer: coarse)').matches ? 'low' : 'mid';
  const readLevel = () => { try { level = localStorage.getItem('makan_ikan_grafik') || level; } catch (e) { } return level; };

  /* 1. ATMOSPHERIC SCATTERING (air): merah diserap lebih cepat daripada hijau & biru */
  T.ShaderChunk.fog_fragment = T.ShaderChunk.fog_fragment.replace(
    'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
    `vec3 trans = pow(vec3(max(1.0 - fogFactor, 0.0001)), vec3(2.3, 1.05, 0.75));
     gl_FragColor.rgb = gl_FragColor.rgb * trans + fogColor * (1.0 - trans);`
  );

  // Hamburan cahaya matahari (fase Henyey-Greenstein)
  function makeHalo() {
    return new T.Mesh(new T.SphereGeometry(90, 32, 20), new T.ShaderMaterial({
      side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform float uTime; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD), s = normalize(vec3(0.55, 0.62, -0.25));
          float mu = dot(d, s), g = 0.72;
          float hg = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*mu, 1.5);
          float shaft = 0.82 + 0.18 * sin(atan(d.z, d.x) * 23.0 + uTime * 0.6) * sin(d.x * 17.0 - uTime * 0.4);
          float up = smoothstep(-0.25, 0.6, d.y);
          gl_FragColor = vec4(vec3(0.20, 0.55, 0.60) * hg * shaft * up * 0.16, 1.0);
        }`
    }));
  }

  /* 3. GEOMETRI PROSEDURAL: spons tabung & pilar batu */
  function displace(geo, fn) {
    const p = geo.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals();
    return geo;
  }
  const std = (hex, roughness) => new T.MeshStandardMaterial({
    color: new T.Color(hex).convertSRGBToLinear(), emissive: new T.Color(hex).convertSRGBToLinear().multiplyScalar(0.12),
    roughness, side: T.DoubleSide
  });

  function makeSponges() {
    const g = new T.Group();
    const material = std([0xd9772f, 0x8e4fb0, 0xc94f6d][Math.floor(Math.random() * 3)], 0.8);
    for (let k = 0; k < 5; k++) {
      const h = 1 + Math.random() * 2.2, r = 0.18 + Math.random() * 0.2, seed = Math.random() * 6;
      const geo = displace(new T.CylinderGeometry(r * 1.35, r * 0.7, h, 28, 16, true), (v) => {
        const a = Math.atan2(v.z, v.x), s = 1 + Math.sin(a * 9 + seed) * 0.09 + Math.sin(v.y * 7 + seed) * 0.07;
        v.x = v.x * s + Math.sin(v.y * 1.6 + seed) * 0.12;
        v.z *= s;
      });
      const tube = new T.Mesh(geo, material);
      tube.position.set((Math.random() - 0.5) * 1.6, h / 2, (Math.random() - 0.5) * 1.2);
      g.add(tube);
    }
    return g;
  }

  function makePillar() {
    const h = 2.5 + Math.random() * 3, seed = Math.random() * 9;
    const geo = displace(new T.SphereGeometry(1, 48, 40), (v) => {
      const k = 1 + Math.sin(v.x * 4 + seed) * Math.sin(v.y * 5) * 0.18 + Math.sin(v.z * 9 + v.y * 11 + seed) * 0.08;
      v.multiplyScalar(k);
      v.y *= h;
    });
    const m = new T.Mesh(geo, std(0x4d6660, 0.92));
    const g = new T.Group();
    m.position.y = h * 0.6;
    g.add(m);
    return g;
  }

  function makeReef(scene) {
    const list = [];
    for (let i = 0; i < 10; i++) {
      const o = i % 3 === 0 ? makePillar() : makeSponges();
      o.position.set(-30 + i * 6.1, -7.9, 0);
      o.userData.z = -9 - Math.random() * 6;
      o.traverse((c) => { if (c.isMesh) c.castShadow = c.receiveShadow = true; });
      scene.add(o);
      list.push(o);
    }
    return list;
  }

  /* 4. PARTIKEL GPU: semua gerak dihitung di vertex shader */
  function makeParticles(count, wake) {
    const geo = new T.BufferGeometry(), seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('seed', new T.BufferAttribute(seed, 4));
    const pts = new T.Points(geo, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPlayer: { value: new T.Vector3() }, uScale: { value: 400 } },
      defines: wake ? { WAKE: '' } : {},
      vertexShader: `
        attribute vec4 seed; uniform float uTime, uScale; uniform vec3 uPlayer; varying float vA;
        void main(){
          #ifdef WAKE
            float age = fract(uTime * (0.6 + seed.w * 0.7) + seed.x);
            vec3 p = uPlayer + vec3(-0.9 - age * 5.0, (seed.y - 0.5) * age * 1.6 + age * age, (seed.z - 0.5) * age * 1.6);
            p.y += sin(age * 14.0 + seed.w * 6.28) * 0.12;
            float size = 0.05 + seed.w * 0.11;
            vA = (1.0 - age) * 0.7;
          #else
            vec3 p = (seed.xyz - 0.5) * vec3(56.0, 18.0, 28.0);
            p.x = mod(p.x - uTime * (0.6 + seed.w * 1.4) + 28.0, 56.0) - 28.0;
            p.y += sin(uTime * 0.7 + seed.w * 30.0) * 0.5;
            p.z += cos(uTime * 0.5 + seed.x * 40.0) * 0.5;
            vec3 d = p - uPlayer;
            float push = exp(-dot(d, d) * 0.22);
            p += normalize(d + 0.001) * push * 1.4 + vec3(0.0, -d.z, d.y) * push * 0.6;
            float size = 0.03 + seed.w * seed.w * 0.09;
            vA = 0.25 + 0.35 * sin(uTime * 2.0 + seed.y * 50.0) * sin(uTime + seed.z * 20.0) + push * 0.5;
          #endif
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(size * uScale / -mv.z, 40.0);
          vA *= smoothstep(1.0, 4.0, -mv.z) * exp(mv.z * 0.025);
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          #ifdef WAKE
            float a = smoothstep(0.45, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r)) + 0.08;
          #else
            float a = 1.0 - r;
          #endif
          gl_FragColor = vec4(0.6, 0.93, 1.0, a * max(vA, 0.0));
        }`
    }));
    pts.frustumCulled = false;
    return pts;
  }

  /* 5. IKAN REALISTIK: sisik, kilap basah, iridesensi, sirip tembus cahaya */
  function fishShader(shader) {
    shader.vertexShader = 'varying vec3 vFN; varying vec3 vFV; varying vec2 vFU;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vFN = normalize(normalMatrix * normal); vFV = -mvPosition.xyz; vFU = uv;'
    );
    shader.fragmentShader = 'varying vec3 vFN; varying vec3 vFV; varying vec2 vFU;\n' + shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `{
        vec3 N = normalize(vFN) * (gl_FrontFacing ? 1.0 : -1.0), V = normalize(vFV);
        vec3 L = normalize((viewMatrix * vec4(0.3, 1.0, 0.45, 0.0)).xyz);
        float shine = 1.0, fres = pow(1.0 - abs(dot(N, V)), 3.0);
        float diff = dot(N, L) * 0.5 + 0.5;
        gl_FragColor.rgb *= mix(0.62, 1.18, diff * diff);
        float spec = pow(max(dot(N, normalize(L + V)), 0.0), 24.0) * 0.6;
        vec3 iris = 0.5 + 0.5 * cos(6.283 * (dot(N, V) * 1.4 + vec3(0.0, 0.33, 0.67)));
        gl_FragColor.rgb += vec3(0.55, 0.7, 0.75) * spec * shine + iris * (spec * 0.25 + fres * 0.05) + vec3(0.02, 0.13, 0.2) * fres;
        #ifdef FIN
          gl_FragColor.rgb *= 1.0 + 0.45 * pow(max(dot(-V, L), 0.0), 2.0);
          gl_FragColor.a *= mix(0.78, 1.0, fres);
        #endif
      }
      #include <fog_fragment>`
    );
  }

  const seen = new WeakSet();
  function upgradeFish(scene) {
    scene.children.forEach((root) => {
      const u = root.userData;
      if (seen.has(root) || (!u.bodyGroup && u.school === undefined)) return;
      seen.add(root);
      root.traverse((o) => {
        const m = o.material;
        if (!o.isMesh || !m.isMeshBasicMaterial || !m.vertexColors || m.userData.fish) return;
        m.userData.fish = true;
        if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
        m.defines = m.transparent ? { FIN: '' } : {}; // semua ikan tanpa sisik
        m.onBeforeCompile = fishShader;
        m.needsUpdate = true;
      });
    });
  }

  /* 6. PROCEDURAL INSTANCING: lamun bergoyang & kerikil, masing-masing 1 draw call */
  function makeField(scene, geo, count, sway, colorA, colorB) {
    const mat = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {
        uTime: { value: 0 }, uScroll: { value: 0 }, uSway: { value: sway },
        uA: { value: new T.Color(colorA) }, uB: { value: new T.Color(colorB) },
        uFog: { value: scene.fog.color }
      },
      vertexShader: `
        uniform float uTime, uScroll, uSway; varying float vH, vR, vD;
        void main(){
          vec3 o = instanceMatrix[3].xyz;
          vec4 p = instanceMatrix * vec4(position, 1.0);
          p.x += mod(o.x - uScroll + 50.0, 100.0) - 50.0 - o.x;
          vH = clamp(position.y, 0.0, 1.0);
          vR = fract(sin(dot(o.xz, vec2(12.9, 78.2))) * 43758.5);
          p.x += sin(uTime * 1.6 + o.x * 0.7 + o.z) * vH * vH * uSway;
          vec4 mv = modelViewMatrix * p;
          vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uA, uB, uFog; varying float vH, vR, vD;
        void main(){
          vec3 c = mix(uA, uB, vR) * (0.5 + 0.8 * vH);
          gl_FragColor = vec4(mix(c, uFog, 1.0 - exp(-vD * vD * 0.0005)), 1.0);
        }`
    });
    const mesh = new T.InstancedMesh(geo, mat, count), d = new T.Object3D();
    for (let i = 0; i < count; i++) {
      // Berkelompok, agar tidak tersebar rata
      const cx = (i % 110) * 7.31 % 100 - 50, cz = (i % 110) * 5.17 % 44 - 22;
      d.position.set(cx + (Math.random() - 0.5) * 3, -8, cz + (Math.random() - 0.5) * 3);
      d.rotation.y = Math.random() * 6.28;
      d.scale.setScalar(0.45 + Math.random() * 0.9);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    }
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }
  function makeFields(scene) {
    const blade = new T.PlaneGeometry(0.11, 1.3, 1, 6).translate(0, 0.65, 0);
    const p = blade.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) / 1.4));
    const pebble = new T.SphereGeometry(0.2, 8, 6).scale(1.3, 0.7, 1);
    return [
      makeField(scene, blade, 1200, 0.35, '#1f6b45', '#7a9a2c'),
      makeField(scene, pebble, 350, 0, '#5d5a52', '#8b6f66')
    ];
  }

  /* Dasar laut pasir prosedural (menggantikan bidang lama) */
  function makeSeabed(scene) {
    scene.children.forEach((o) => {
      if (o.isMesh && o.geometry.type === 'PlaneGeometry' && o.position.y < -7) o.visible = false;
    });
    const mat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScroll: { value: 0 }, uFog: { value: scene.fog.color } },
      vertexShader: `
        varying vec3 vW; varying float vD;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mv = viewMatrix * w;
          vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uTime, uScroll; uniform vec3 uFog; varying vec3 vW; varying float vD;
        void main(){
          vec2 q = vec2(vW.x + uScroll, vW.z);
          float ripple = sin(q.y * 3.2 + sin(q.x * 0.8) * 2.0);
          float grain = fract(sin(dot(floor(q * 14.0), vec2(12.9, 78.2))) * 43758.5);
          vec3 c = vec3(0.42, 0.37, 0.27) * (0.88 + ripple * 0.1 + grain * 0.16);
          vec2 p = q * 0.9 + vec2(sin(q.y * 1.3 + uTime * 0.7), cos(q.x * 1.1 - uTime * 0.6)) * 0.8;
          float ca = pow(1.0 - abs(sin(p.x + uTime * 0.4) * sin(p.y - uTime * 0.3)), 6.0);
          c += vec3(0.16, 0.26, 0.24) * ca;
          gl_FragColor = vec4(mix(c, uFog, 1.0 - exp(-vD * vD * 0.0005)), 1.0);
        }`
    });
    const geo = new T.PlaneGeometry(300, 300, 60, 60).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, Math.sin(p.getX(i) * 0.4) * Math.cos(p.getZ(i) * 0.5) * 0.12);
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(0, -8.02, 0);
    scene.add(mesh);
    return mesh;
  }

  /* 7. BLOOM, VOLUMETRIC LIGHT & COLOR GRADING (post-processing) */
  function makePost(renderer, render) {
    const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new T.Scene();
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2));
    scene.add(quad);
    const pass = (uniforms, frag) => new T.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv;\n' + frag
    });
    const tex = () => ({ value: null });

    const bright = pass({ tSrc: tex() }, `
      uniform sampler2D tSrc;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb;
        float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c * smoothstep(0.68, 0.98, l), 1.0);
      }`);
    const blur = pass({ tSrc: tex(), uStep: { value: new T.Vector2() } }, `
      uniform sampler2D tSrc; uniform vec2 uStep;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
        c += (texture2D(tSrc, vUv + uStep * 1.385).rgb + texture2D(tSrc, vUv - uStep * 1.385).rgb) * 0.316;
        c += (texture2D(tSrc, vUv + uStep * 3.231).rgb + texture2D(tSrc, vUv - uStep * 3.231).rgb) * 0.070;
        gl_FragColor = vec4(c, 1.0);
      }`);
    const rays = pass({ tSrc: tex(), uSun: { value: new T.Vector2() }, uTime: { value: 0 } }, `
      uniform sampler2D tSrc; uniform vec2 uSun; uniform float uTime;
      void main(){
        vec2 uv = vUv, step = (uSun - vUv) / 36.0;
        float light = 0.0, w = 1.0;
        for (int i = 0; i < 36; i++) {
          uv += step;
          vec3 c = texture2D(tSrc, clamp(uv, 0.0, 1.0)).rgb;
          light += smoothstep(0.3, 0.85, dot(c, vec3(0.3, 0.6, 0.1))) * w;
          w *= 0.95;
        }
        vec2 d = vUv - uSun;
        float a = atan(d.y, d.x);
        float shaft = 0.6 + 0.4 * sin(a * 31.0 + uTime * 0.7) * sin(a * 17.0 - uTime * 0.5);
        gl_FragColor = vec4(vec3(0.45, 0.8, 0.85) * light / 18.0 * shaft, 1.0);
      }`);
    const final = pass({ tSrc: tex(), tBloom: tex(), tRays: tex(), uFx: { value: 1 }, uTexel: { value: new T.Vector2() }, uFocus: { value: new T.Vector2(0.5, 0.45) }, uAspect: { value: 1 }, uDanger: { value: 0 }, uT: { value: 0 } }, `
      uniform sampler2D tSrc, tBloom, tRays; uniform float uFx; uniform vec2 uTexel, uFocus; uniform float uAspect, uDanger, uT;
      float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main(){
        // CEL SHADING: warna bertingkat + garis tepi
        vec3 mid = texture2D(tSrc, vUv).rgb;
        vec3 e = texture2D(tSrc, vUv + vec2(uTexel.x, 0.0)).rgb, w = texture2D(tSrc, vUv - vec2(uTexel.x, 0.0)).rgb;
        vec3 n = texture2D(tSrc, vUv + vec2(0.0, uTexel.y)).rgb, b = texture2D(tSrc, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 c = mid * 0.5 + (e + w + n + b) * 0.125; // haluskan bintik halus
        float l0 = max(lum(c), 0.001), band = l0 * 6.0;
        float stepped = (floor(band) + smoothstep(0.2, 0.8, fract(band)) + 0.25) / 6.0;
        c *= mix(1.0, stepped / l0, 0.45);
        float edge = abs(lum(e) - lum(w)) + abs(lum(n) - lum(b));
        float ink = smoothstep(0.2, 0.55, edge);
        vec3 glow = (texture2D(tBloom, vUv).rgb * 0.8 + texture2D(tRays, vUv).rgb * 0.3) * uFx;
        c = 1.0 - (1.0 - c) * (1.0 - clamp(glow, 0.0, 1.0));
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(vec3(l), c, 1.12);
        c = (c - 0.5) * 0.98 + 0.51;
        c += mix(vec3(-0.015, 0.012, 0.03), vec3(0.035, 0.012, -0.025), smoothstep(0.2, 0.8, l));
        c *= 1.0 - 0.28 * smoothstep(0.35, 0.85, length(vUv - 0.5));
        c = mix(c, vec3(0.01, 0.05, 0.09), ink * 0.3);
        // HOROR: pucat & gelap, hanya sekitar ikan yang diterangi senter redup
        c = mix(vec3(lum(c)), c, 0.55);
        c = pow(max(c, 0.0), vec3(1.25)) * vec3(0.72, 0.9, 0.86);
        float dist = length((vUv - uFocus) * vec2(uAspect, 1.0));
        float flicker = 0.95 + 0.05 * sin(uT * 13.0) * sin(uT * 7.3);
        c *= mix(0.3, 1.05, smoothstep(0.75, 0.08, dist)) * flicker;
        float beat = 0.6 + 0.4 * pow(abs(sin(uT * 3.2)), 8.0);
        c += vec3(0.28, 0.0, 0.0) * uDanger * beat * smoothstep(0.3, 0.85, length(vUv - 0.5));
        gl_FragColor = vec4(c, 1.0);
      }`);

    const main = new T.WebGLRenderTarget(1, 1); // tanpa MSAA
    main.texture.encoding = T.sRGBEncoding; // warna sama seperti render langsung ke layar
    const a = new T.WebGLRenderTarget(1, 1), b = new T.WebGLRenderTarget(1, 1), r = new T.WebGLRenderTarget(1, 1);
    const size = new T.Vector2(), sun = new T.Vector3(), focus = new T.Vector3();
    let w = 0, h = 0;

    const run = (material, target) => {
      quad.material = material;
      renderer.setRenderTarget(target);
      render(scene, cam);
    };

    return (world, camera, level, time) => {
      renderer.getDrawingBufferSize(size);
      if (size.x !== w || size.y !== h) {
        w = size.x; h = size.y;
        main.setSize(w, h);
        [a, b, r].forEach((t) => t.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2)));
      }
      renderer.setRenderTarget(main);
      render(world, camera);

      const fxOn = level === 'high'; // bloom & berkas cahaya hanya di Tinggi
      if (fxOn) {
        bright.uniforms.tSrc.value = main.texture;
        run(bright, a);
        blur.uniforms.tSrc.value = a.texture;
        blur.uniforms.uStep.value.set(1 / a.width, 0);
        run(blur, b);
        blur.uniforms.tSrc.value = b.texture;
        blur.uniforms.uStep.value.set(0, 1 / a.height);
        run(blur, a);

        sun.set(0.55, 0.62, -0.25).multiplyScalar(50).add(camera.position).project(camera);
        const front = sun.z < 1;
        rays.uniforms.uSun.value.set(
          front ? T.MathUtils.clamp(sun.x * 0.5 + 0.5, -0.3, 1.3) : 0.6,
          front ? T.MathUtils.clamp(sun.y * 0.5 + 0.5, 0.7, 1.3) : 1.15
        );
        rays.uniforms.uTime.value = time;
        rays.uniforms.tSrc.value = main.texture;
        run(rays, r);
      }
      const fish = world.children.find((o) => o.userData.shield);
      if (fish) {
        focus.copy(fish.position).project(camera);
        final.uniforms.uFocus.value.set(focus.x * 0.5 + 0.5, focus.y * 0.5 + 0.5);
      }
      const boss = document.getElementById('boss-hud');
      final.uniforms.uDanger.value = boss && !boss.classList.contains('hidden') ? 1 : 0;
      final.uniforms.uAspect.value = w / h;
      final.uniforms.uT.value = time;
      world.fog.density = 0.03; // air lebih keruh
      final.uniforms.tSrc.value = main.texture;
      final.uniforms.tBloom.value = a.texture;
      final.uniforms.tRays.value = r.texture;
      final.uniforms.uFx.value = fxOn ? 1 : 0;
      final.uniforms.uTexel.value.set(1.3 / w, 1.3 / h);
      run(final, null);
    };
  }

  /* Mutiara saat lawan bos (dan tembakannya) diganti bom */
  let bombParts = null;
  function pearlsToBombs(scene, time) {
    scene.children.forEach((o) => {
      let bomb = o.userData.bomb;
      if (!bomb) {
        const glow = o.isMesh && o.children[0];
        if (!glow || !glow.isSprite) return;
        const hex = glow.material.color.getHex();
        if (hex !== 0xff6fa8 && hex !== 0x2fe6d6) return; // mutiara & tembakan
        if (!bombParts) {
          const flat = (c) => new T.MeshBasicMaterial({ color: c, toneMapped: false });
          bombParts = [
            [new T.SphereGeometry(0.38, 20, 14), flat(0x1b222c), 0, 0],
            [new T.SphereGeometry(0.09, 8, 6), flat(0x8fa3b5), -0.14, 0.18],
            [new T.CylinderGeometry(0.12, 0.12, 0.14, 12), flat(0x56606c), 0, 0.4],
            [new T.CylinderGeometry(0.025, 0.025, 0.26, 6), flat(0xc9a36a), 0.05, 0.57]
          ];
        }
        bomb = o.userData.bomb = new T.Group();
        bombParts.forEach(([geo, mat, x, y], i) => {
          const m = new T.Mesh(geo, mat);
          m.position.set(x, y, i === 1 ? 0.3 : 0);
          bomb.add(m);
        });
        const spark = new T.Sprite(new T.SpriteMaterial({ map: glow.material.map, color: 0xffa32b, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
        spark.position.set(0.1, 0.72, 0);
        bomb.add(spark);
        o.material = new T.MeshBasicMaterial({ visible: false });
        glow.visible = false;
        if (hex === 0x2fe6d6) bomb.scale.setScalar(0.8);
        o.add(bomb);
      }
      bomb.rotation.z = Math.sin(time * 5) * 0.25;
      bomb.children[4].scale.setScalar(0.45 + Math.abs(Math.sin(time * 17)) * 0.35);
    });
  }

  /* Penyambung ke game: bungkus renderer tanpa mengubah kode game */
  const Base = T.WebGLRenderer;
  T.WebGLRenderer = function (opts) {
    const renderer = new Base(opts);
    const render = renderer.render.bind(renderer);
    const size = new T.Vector2();
    let fx = null;

    renderer.render = (scene, camera) => {
      if (!scene.fog) return render(scene, camera); // lewati render lingkungan PMREM
      if (!fx) {
        fx = {};
        fx.reef = makeReef(scene);
        fx.halo = makeHalo();
        fx.motes = makeParticles(4000, false);
        fx.wake = makeParticles(150, true);
        scene.add(fx.halo, fx.motes, fx.wake);
        fx.bed = makeSeabed(scene);
        fx.fields = makeFields(scene);
        fx.post = makePost(renderer, render);
        fx.scroll = 0;
        fx.last = performance.now();
      }
      const now = performance.now(), dt = Math.min(0.05, (now - fx.last) / 1000);
      fx.last = now;
      const time = now / 1000, q = readLevel();
      const playing = camera.position.x < -8;
      const player = scene.children.find((o) => o.userData.shield);

      fx.reef.forEach((o, i) => {
        o.position.x -= (playing ? 1.4 : 0.4) * dt;
        if (o.position.x < -30) o.position.x += 61;
        o.position.z = playing && i % 2 ? -o.userData.z : o.userData.z;
        o.visible = q !== 'low' || i % 2 === 0;
      });

      fx.halo.position.copy(camera.position);
      fx.halo.material.uniforms.uTime.value = time;
      fx.motes.geometry.setDrawRange(0, q === 'low' ? 600 : q === 'mid' ? 1500 : 4000);
      renderer.getDrawingBufferSize(size);
      [fx.motes, fx.wake].forEach((p) => {
        const u = p.material.uniforms;
        u.uTime.value = time;
        u.uScale.value = size.y;
        if (player) u.uPlayer.value.copy(player.position);
      });
      fx.wake.visible = false; // tanpa jejak gelembung
      scene.children.forEach((o) => { // gelembung saat dash
        if (o.isSprite && o.material.color.getHex() === 0x90e0ef) o.visible = false;
      });
      if (player) { // tanpa gelembung pelindung: ikan berkedip saat kebal
        const u = player.userData;
        u.shield.material.visible = false;
        u.bodyGroup.visible = !u.shield.visible || Math.floor(time * 8) % 2 === 0;
      }
      fx.scroll += (playing ? 2.4 : 0.8) * dt;
      fx.fields.forEach((f) => {
        f.material.uniforms.uTime.value = time;
        f.material.uniforms.uScroll.value = fx.scroll;
        f.count = q === 'low' ? f.instanceMatrix.count >> 2 : f.instanceMatrix.count;
      });
      fx.bed.material.uniforms.uTime.value = time;
      fx.bed.material.uniforms.uScroll.value = fx.scroll;
      upgradeFish(scene);
      pearlsToBombs(scene, time);
      fx.post(scene, camera, q, time);
    };
    return renderer;
  };
})();

/* 8. LAYAR PENUH */
(() => {
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) return; // mis. Safari di iPhone
  const active = () => document.fullscreenElement || document.webkitFullscreenElement;
  const enter = () => {
    if (active()) return;
    const p = request.call(el);
    if (p && p.catch) p.catch(() => { });
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('#btn-start, #btn-restart, #btn-resume')) enter();
  }, true);
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button');
    b.textContent = 'Layar penuh';
    b.style.cssText = 'position:fixed;left:50%;bottom:calc(10px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:45;padding:8px 14px;border-radius:10px;border:1px solid rgba(186,230,253,.3);background:rgba(4,22,34,.7);color:#fff;font:600 13px Inter,sans-serif;cursor:pointer';
    b.onclick = enter;
    const sync = () => { b.hidden = !!active(); };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    document.body.appendChild(b);
  });
})();

/* 9. TOMBOL GYROSCOPE (memakai kontrol miring bawaan game) */
document.addEventListener('DOMContentLoaded', () => {
  if (!window.matchMedia('(pointer: coarse)').matches) return; // hanya HP/tablet
  setTimeout(() => {
    const tilt = document.getElementById('cp-tilt'), touch = document.getElementById('cp-touch');
    if (!tilt || !touch) return;
    const b = document.createElement('button');
    b.style.cssText = 'position:fixed;left:50%;bottom:calc(54px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:45;padding:8px 14px;border-radius:10px;border:1px solid rgba(186,230,253,.3);background:rgba(4,22,34,.7);color:#fff;font:600 13px Inter,sans-serif;white-space:nowrap;cursor:pointer';
    const sync = () => { b.textContent = 'Gyroscope: ' + (tilt.classList.contains('on') ? 'aktif' : 'mati'); };
    b.addEventListener('click', () => (tilt.classList.contains('on') ? touch : tilt).click());
    new MutationObserver(sync).observe(tilt, { attributes: true, attributeFilter: ['class'] });
    sync();
    document.body.appendChild(b);
  }, 0);
});

/* 10. BGM HOROR (disintesis, tanpa file audio). Ikut tombol "MUSIK" di game */
(() => {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  let ctx, master, next = 0;
  const osc = (type, freq, out) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq; o.connect(out); o.start();
    return o;
  };
  const gain = (value, out) => { const g = ctx.createGain(); g.gain.value = value; g.connect(out); return g; };

  // nada lonceng/sonar yang meredup perlahan
  function ping(freq, at, vol, dur) {
    const g = gain(0, master), o = ctx.createOscillator();
    g.gain.setValueAtTime(0.001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.frequency.value = freq;
    o.connect(g); o.start(at); o.stop(at + dur + 0.1);
  }

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new AC();
    master = gain(0, ctx.destination);
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 320; low.connect(master);
    const drone = gain(0.16, low);
    [55, 55.6, 82.4, 116.5].forEach((f, i) => osc(i < 2 ? 'sawtooth' : 'triangle', f, drone));
    const depth = ctx.createGain();
    depth.gain.value = 140; depth.connect(low.frequency);
    osc('sine', 0.06, depth); // filter "bernapas" pelan

    setInterval(() => {
      let on = true;
      try { on = localStorage.getItem('makan_ikan_musik') !== '0'; } catch (e) { }
      const boss = document.getElementById('boss-hud');
      const fight = boss && !boss.classList.contains('hidden'); // musik bos mengambil alih
      master.gain.setTargetAtTime(!on || document.hidden ? 0 : fight ? 0.2 : 0.7, ctx.currentTime, 0.5);
      if (ctx.currentTime > next) {
        const notes = [220, 233.1, 261.6, 311.1, 329.6, 440];
        const f = notes[Math.floor(Math.random() * notes.length)];
        ping(f, ctx.currentTime + 0.1, 0.07, 3.5);
        ping(f * 1.059, ctx.currentTime + 0.7, 0.03, 3);
        next = ctx.currentTime + 4 + Math.random() * 5;
      }
    }, 400);
  }
  ['pointerdown', 'keydown', 'touchend', 'click'].forEach((e) => document.addEventListener(e, start, true));
})();