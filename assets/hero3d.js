/* Satr Tech — the hero object.
 *
 * A cut gem inside a ghost wireframe shell, with a thin orange ring turning around it.
 * Hand-written WebGL2 (no libraries) so the page stays light: one solid mesh, two line meshes.
 *
 * It follows the pointer and turns further as the hero scrolls away, sits behind the copy,
 * pauses when it is off screen, and draws a single still frame when the visitor asked for
 * reduced motion.
 */
(function () {
  window.__satrHero3d = (window.__satrHero3d || 0) + 1;
  var hero = document.querySelector('.hero');
  if (!hero) return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gl = null;

  /* ---------- matrix helpers (column-major, as WebGL wants) ---------- */
  function mat4() { return new Float32Array(16); }
  function ident() { var m = mat4(); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function mul(a, b) {
    var o = mat4();
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), m = mat4();
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  }
  function lookAt(eye, target, up) {
    var z = norm([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
    var x = norm(cross(up, z));
    var y = cross(z, x);
    var m = ident();
    m[0] = x[0]; m[1] = y[0]; m[2] = z[0];
    m[4] = x[1]; m[5] = y[1]; m[6] = z[1];
    m[8] = x[2]; m[9] = y[2]; m[10] = z[2];
    m[12] = -dot(x, eye); m[13] = -dot(y, eye); m[14] = -dot(z, eye);
    return m;
  }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rotX(a) { var m = ident(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; }
  function rotY(a) { var m = ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; }
  function rotZ(a) { var m = ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; }
  function trans(x, y, z) { var m = ident(); m[12] = x; m[13] = y; m[14] = z; return m; }
  function normalMat3(m) {
    var a = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
    var s0 = Math.hypot(a[0], a[1], a[2]) || 1, s1 = Math.hypot(a[3], a[4], a[5]) || 1, s2 = Math.hypot(a[6], a[7], a[8]) || 1;
    return new Float32Array([a[0] / s0, a[1] / s0, a[2] / s0, a[3] / s1, a[4] / s1, a[5] / s1, a[6] / s2, a[7] / s2, a[8] / s2]);
  }

  /* ---------- geometry ---------- */
  var PHI = (1 + Math.sqrt(5)) / 2;
  var ICO_V = [
    [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
    [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
    [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
  ];
  var ICO_F = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  function icosahedron(radius) {
    var unit = ICO_V.map(function (v) { return norm(v); });
    var pos = [], nrm = [], seen = {}, edges = [];
    ICO_F.forEach(function (f) {
      var a = unit[f[0]], b = unit[f[1]], c = unit[f[2]];
      var n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
      [a, b, c].forEach(function (v) {
        pos.push(v[0] * radius, v[1] * radius, v[2] * radius);
        nrm.push(n[0], n[1], n[2]);
      });
      // unique edges, for the wireframe shell
      [[f[0], f[1]], [f[1], f[2]], [f[2], f[0]]].forEach(function (e) {
        var k = e[0] < e[1] ? e[0] + '-' + e[1] : e[1] + '-' + e[0];
        if (seen[k]) return;
        seen[k] = 1;
        var p = unit[e[0]], q = unit[e[1]];
        edges.push([p[0] * radius, p[1] * radius, p[2] * radius], [q[0] * radius, q[1] * radius, q[2] * radius]);
      });
    });
    return { pos: pos, nrm: nrm, edges: edges };
  }

  // a flat band, so the ring keeps a crisp even width at any size
  function ring(rIn, rOut, segments) {
    var pos = [], nrm = [];
    for (var i = 0; i < segments; i++) {
      var a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
      var i0 = [Math.cos(a0) * rIn, 0, Math.sin(a0) * rIn], o0 = [Math.cos(a0) * rOut, 0, Math.sin(a0) * rOut];
      var i1 = [Math.cos(a1) * rIn, 0, Math.sin(a1) * rIn], o1 = [Math.cos(a1) * rOut, 0, Math.sin(a1) * rOut];
      pos.push(i0, o0, o1, i0, o1, i1);
      for (var k = 0; k < 6; k++) nrm.push(0, 1, 0);
    }
    return { pos: [].concat.apply([], pos), nrm: nrm };
  }

  /* ---------- shaders ---------- */
  var VS = [
    '#version 300 es',
    'in vec3 aPos; in vec3 aNrm;',
    'uniform mat4 uProj, uView, uModel; uniform mat3 uNrmMat;',
    'out vec3 vN; out vec3 vW;',
    'void main(){',
    '  vec4 w = uModel * vec4(aPos, 1.0);',
    '  vW = w.xyz; vN = uNrmMat * aNrm;',
    '  gl_Position = uProj * uView * w;',
    '}',
  ].join('\n');

  var FS = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vN; in vec3 vW;',
    'uniform vec3 uEye, uBg, uBase, uKeyDir;',
    'uniform float uAlpha;',
    'out vec4 outColor;',
    'void main(){',
    '  vec3 N = normalize(vN);',
    '  vec3 V = normalize(uEye - vW);',
    '  vec3 key = normalize(uKeyDir);',
    '  float k = max(dot(N, key), 0.0);',
    '  float fill = max(dot(N, normalize(vec3(-0.7, -0.25, 0.65))), 0.0);',
    '  float cool = max(dot(N, normalize(vec3(0.85, 0.15, -0.45))), 0.0);',
    '  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);',
    '  vec3 col = uBase * (0.26 + 0.52 * k + 0.26 * fill);',
    '  col += vec3(0.34, 0.52, 0.92) * fill * 0.16;',
    '  col += vec3(0.32, 0.47, 0.85) * cool * 0.55;',          // cool bounce on the shaded side
    '  col += vec3(1.0, 0.47, 0.22) * fres * 1.05;',            // orange edge light
    '  vec3 H = normalize(key + V);',
    '  col += vec3(0.95, 0.97, 1.0) * pow(max(dot(N, H), 0.0), 64.0) * 0.45;',
    '  float fog = smoothstep(4.6, 11.5, length(uEye - vW));',
    '  col = mix(col, uBg, fog * 0.9);',
    '  outColor = vec4(col, uAlpha);',
    '}',
  ].join('\n');

  var LVS = [
    '#version 300 es',
    'in vec3 aPos;',
    'uniform mat4 uProj, uView, uModel;',
    'out vec3 vW;',
    'void main(){ vec4 w = uModel * vec4(aPos, 1.0); vW = w.xyz; gl_Position = uProj * uView * w; }',
  ].join('\n');

  var LFS = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vW;',
    'uniform vec3 uColor, uBg, uEye; uniform float uAlpha;',
    'out vec4 outColor;',
    'void main(){',
    '  float fog = smoothstep(4.6, 11.5, length(uEye - vW));',
    '  outColor = vec4(mix(uColor, uBg, fog * 0.9), uAlpha);',
    '}',
  ].join('\n');

  var GVS = [
    '#version 300 es',
    'in vec2 aP;',
    'out vec2 vUv;',
    'void main(){ vUv = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }',
  ].join('\n');

  var GFS = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv;',
    'uniform vec3 uGlow; uniform float uI;',
    'out vec4 outColor;',
    'void main(){',
    '  float d = length((vUv - vec2(0.5)) * vec2(1.0, 1.12)) * 2.0;',
    '  float a = pow(max(1.0 - d, 0.0), 2.4) * uI;',
    '  outColor = vec4(uGlow, a);',
    '}',
  ].join('\n');

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    var out = { p: p, a: {}, u: {} };
    ['aPos', 'aNrm'].forEach(function (n) { out.a[n] = gl.getAttribLocation(p, n); });
    ['uProj', 'uView', 'uModel', 'uNrmMat', 'uEye', 'uBg', 'uBase', 'uKeyDir', 'uAlpha', 'uColor'].forEach(function (n) {
      out.u[n] = gl.getUniformLocation(p, n);
    });
    return out;
  }

  /* ---------- buffers ---------- */
  function solidMesh(pos, nrm) {
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var b1 = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b1);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(prog.a.aPos);
    gl.vertexAttribPointer(prog.a.aPos, 3, gl.FLOAT, false, 0, 0);
    var b2 = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b2);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nrm), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(prog.a.aNrm);
    gl.vertexAttribPointer(prog.a.aNrm, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao: vao, count: pos.length / 3 };
  }

  function lineMesh(pts) {
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([].concat.apply([], pts)), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(progLine.a.aPos);
    gl.vertexAttribPointer(progLine.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao: vao, count: pts.length };
  }

  /* ---------- build ---------- */
  var prog, progLine, progGlow, canvas, glowVao, meshes = {};

  function build() {
    canvas = document.createElement('canvas');
    canvas.className = 'hero3d';
    canvas.setAttribute('data-hero3d', '');
    canvas.setAttribute('aria-hidden', 'true');
    hero.insertBefore(canvas, hero.firstChild);

    var keep = function () {
      if (canvas && !canvas.isConnected) hero.insertBefore(canvas, hero.firstChild);
    };
    if ('MutationObserver' in window) new MutationObserver(keep).observe(hero, { childList: true });

    gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) { canvas.style.display = 'none'; return false; }

    prog = program(VS, FS);
    progLine = program(LVS, LFS);
    progGlow = program(GVS, GFS);

    glowVao = gl.createVertexArray();
    gl.bindVertexArray(glowVao);
    var qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(progGlow.a.aP);
    gl.vertexAttribPointer(progGlow.a.aP, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    var gem = icosahedron(1.0);
    var band = ring(1.62, 1.665, 120);
    meshes.gem = solidMesh(gem.pos, gem.nrm);
    meshes.gemEdges = lineMesh(gem.edges);
    meshes.ring = solidMesh(band.pos, band.nrm);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  /* ---------- state ---------- */
  var pointer = { x: 0, y: 0 }, pointerTarget = { x: 0, y: 0 };
  var spin = 0, scrollN = 0, visible = true;
  var W = 1, H = 1;

  function resize() {
    var r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.75 : 2);
    W = Math.round(r.width * dpr);
    H = Math.round(r.height * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }

  /* ---------- draw ---------- */
  var BG = [0.031, 0.082, 0.169];
  var GEM = [0.105, 0.205, 0.385];
  var WHITE = [0.86, 0.90, 0.97];
  var ORANGE = [1.0, 0.478, 0.235];
  var KEY = norm([-0.55, 0.72, 0.62]);

  function draw(t) {
    if (!gl) return;
    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    var eye = [pointer.x * 0.62, 0.22 - pointer.y * 0.42 + scrollN * 0.5, 6.1 + scrollN * 1.1];
    var target = [pointer.x * 0.1, 0, 0];

    // halo first, behind everything
    gl.useProgram(progGlow.p);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform3fv(progGlow.u.uGlow, [0.36, 0.52, 0.95]);
    gl.uniform1f(progGlow.u.uI, 0.10);
    gl.bindVertexArray(glowVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    var proj = perspective((40 * Math.PI) / 180, W / H, 0.1, 40);
    var view = lookAt(eye, target, [0, 1, 0]);

    var tilt = rotX(-0.12 + pointer.y * 0.12 - scrollN * 0.2);
    var root = mul(tilt, rotY(spin + pointer.x * 0.3));
    root = mul(trans(0, Math.sin(t * 0.0006) * 0.03, 0), root);

    // gem
    var gemModel = mul(root, rotY(spin * 0.4));
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uProj, false, proj);
    gl.uniformMatrix4fv(prog.u.uView, false, view);
    gl.uniformMatrix4fv(prog.u.uModel, false, gemModel);
    gl.uniformMatrix3fv(prog.u.uNrmMat, false, normalMat3(gemModel));
    gl.uniform3fv(prog.u.uEye, eye);
    gl.uniform3fv(prog.u.uBg, BG);
    gl.uniform3fv(prog.u.uBase, GEM);
    gl.uniform3fv(prog.u.uKeyDir, KEY);
    gl.uniform1f(prog.u.uAlpha, 1);
    gl.bindVertexArray(meshes.gem.vao);
    gl.drawArrays(gl.TRIANGLES, 0, meshes.gem.count);

    // lines: ghost shell, then the orange ring
    gl.useProgram(progLine.p);
    gl.uniformMatrix4fv(progLine.u.uProj, false, proj);
    gl.uniformMatrix4fv(progLine.u.uView, false, view);
    gl.uniform3fv(progLine.u.uEye, eye);
    gl.uniform3fv(progLine.u.uBg, BG);
    gl.depthMask(false);

    gl.uniformMatrix4fv(progLine.u.uModel, false, gemModel);
    gl.uniform3fv(progLine.u.uColor, WHITE);
    gl.uniform1f(progLine.u.uAlpha, 0.22);
    gl.bindVertexArray(meshes.gemEdges.vao);
    gl.drawArrays(gl.LINES, 0, meshes.gemEdges.count);

    gl.depthMask(true);

    var ringModel = mul(root, mul(rotX(0.42), mul(rotZ(0.18), rotY(spin * 0.9))));
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uModel, false, ringModel);
    gl.uniformMatrix3fv(prog.u.uNrmMat, false, normalMat3(ringModel));
    gl.uniform3fv(prog.u.uBase, [0.62, 0.26, 0.10]);
    gl.uniform1f(prog.u.uAlpha, 0.95);
    gl.bindVertexArray(meshes.ring.vao);
    gl.drawArrays(gl.TRIANGLES, 0, meshes.ring.count);
    gl.bindVertexArray(null);
  }

  /* ---------- loop ---------- */
  var raf = 0, last = 0, running = false;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (canvas && !canvas.isConnected) hero.insertBefore(canvas, hero.firstChild);
    var dt = Math.min(now - last || 16, 48);
    last = now;
    spin += dt * 0.00013;
    pointer.x += (pointerTarget.x - pointer.x) * 0.06;
    pointer.y += (pointerTarget.y - pointer.y) * 0.06;
    var y = window.scrollY || 0;
    var h = hero.offsetHeight || 1;
    scrollN += (Math.min(y / (h * 0.9), 1) - scrollN) * 0.08;
    draw(now);
  }

  function start() {
    if (running || reduce) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function onPointer(e) {
    var r = hero.getBoundingClientRect();
    pointerTarget.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
    pointerTarget.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
  }

  function onScroll() {
    if (!reduce) return;
    var y = window.scrollY || 0;
    scrollN = Math.min(y / ((hero.offsetHeight || 1) * 0.9), 1);
    draw(performance.now());
  }

  function boot() {
    if (!build()) return;
    resize();
    draw(performance.now());

    window.addEventListener('resize', function () { resize(); draw(performance.now()); }, { passive: true });

    if (reduce) {
      window.addEventListener('scroll', onScroll, { passive: true });
      return;
    }

    window.addEventListener('pointermove', onPointer, { passive: true });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          visible = en.isIntersecting;
          if (visible) start(); else stop();
        });
      }, { threshold: 0 }).observe(hero);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else if (visible) start();
    });
    start();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
