/* Moiré Atelier — water ground.
   The page sits on the studio's water photograph (ảnh nền sóng loang 3). A height
   field runs on top of it: the page opens with one ripple spreading from the eye,
   and the pointer starts a ripple now and then (one or two areas at a time). The photo is refracted through the
   surface with a little dispersion, so crests catch a cool silver-lavender light
   the way they do in ảnh sóng loang 1 and 2.
   No WebGL2 / float targets, or reduced motion: the rippled still (ảnh 1) is used. */
(function () {
  'use strict';
  var root = document.documentElement;
  var cv = document.querySelector('canvas.water');
  if (!cv) return;
  root.classList.add('has-water');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(pointer: fine)').matches;

  function still() { root.classList.add('water-still'); }
  if (reduce) { still(); return; }

  var gl = null;
  try {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  } catch (e) { gl = null; }
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) { still(); return; }

  /* ------------------------------------------------------------ shaders */
  var VS = '#version 300 es\nin vec2 p;out vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';

  // one step of the wave equation (R = height, G = velocity) + any queued drops
  var FS_SIM = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uS;uniform vec2 uPx;uniform vec4 uDrop[16];uniform int uN;uniform float uDamp;',
    'in vec2 v;out vec4 o;',
    'void main(){',
    '  vec4 s=texture(uS,v);',
    '  float avg=(texture(uS,v+vec2(uPx.x,0.)).r+texture(uS,v-vec2(uPx.x,0.)).r+',
    '             texture(uS,v+vec2(0.,uPx.y)).r+texture(uS,v-vec2(0.,uPx.y)).r)*.25;',
    '  s.g+=(avg-s.r)*2.;',
    '  s.g*=uDamp;',
    '  s.r+=s.g;',
    '  s.r*=.9995;',
    '  vec2 q=v/uPx;',
    '  for(int i=0;i<16;i++){',
    '    if(i>=uN)break;',
    '    vec4 d=uDrop[i];',
    '    float r=length(q-d.xy)/d.z;',
    '    if(r<1.){s.r+=(.5-.5*cos((1.-r)*3.14159265))*d.w;}',
    '  }',
    '  o=s;',
    '}'
  ].join('\n');

  // light the surface and refract the photograph through it
  var FS_DRAW = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uS,uImg;uniform vec2 uPx,uFit;uniform float uVeil,uShift,uHave;',
    'in vec2 v;out vec4 o;',
    'void main(){',
    '  float hl=texture(uS,v-vec2(uPx.x,0.)).r,hr=texture(uS,v+vec2(uPx.x,0.)).r;',
    '  float hd=texture(uS,v-vec2(0.,uPx.y)).r,hu=texture(uS,v+vec2(0.,uPx.y)).r;',
    '  vec2 g=vec2(hr-hl,hu-hd);',
    '  vec3 N=normalize(vec3(-g*5.5,1.));',
    // cover-fit, a touch oversized so the slow scroll drift never shows an edge
    '  vec2 uv=(v-.5)*uFit/1.08+.5;',
    '  uv.y+=uShift;',
    '  vec2 off=N.xy*.06;',
    '  vec3 c=vec3(texture(uImg,uv+off*1.22).r,texture(uImg,uv+off).g,texture(uImg,uv+off*.8).b);',
    '  c=mix(vec3(.047,.09,.106),c,uHave);',
    // flatten the photo's deep shadows so they never read as black smears
    '  c=mix(vec3(.15,.27,.30),c,.58);',
    '  vec3 L=normalize(vec3(-.42,.58,.70));',
    '  float lit=dot(N,L)-L.z;',                                   // 0 where the water is flat
    '  float spec=pow(max(dot(N,normalize(L+vec3(0.,0.,1.))),0.),90.);',
    '  float spec0=pow(normalize(L+vec3(0.,0.,1.)).z,90.);',
    '  spec=max(spec-spec0,0.);',
    '  c*=uVeil*(1.+lit*2.2);',
    '  float crest=smoothstep(.0,.25,length(g));',
    '  c+=vec3(.78,.84,.97)*spec*1.6*uVeil+vec3(.58,.62,.86)*crest*max(lit,0.)*.22*uVeil;',
    '  float vig=1.-.22*smoothstep(.35,.95,length((v-.5)*vec2(1.25,1.)));',
    '  o=vec4(c*vig,1.);',
    '}'
  ].join('\n');

  function sh(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs, names) {
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {};
    names.forEach(function (n) { u[n] = gl.getUniformLocation(p, n); });
    return { p: p, u: u };
  }

  var SIM, DRAW, imgTex = null, haveImg = 0;
  try {
    SIM = program(FS_SIM, ['uS', 'uPx', 'uDrop', 'uN', 'uDamp']);
    DRAW = program(FS_DRAW, ['uS', 'uImg', 'uPx', 'uFit', 'uVeil', 'uShift', 'uHave']);
  } catch (e) { still(); return; }

  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ------------------------------------------------------------ height field targets */
  var SCALE = 2;           // css px per simulation cell
  var sw = 2, sh2 = 2, tex = [], fbo = [], cur = 0;
  function makeTarget() {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sw, sh2, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t: t, f: f };
  }

  var vw = 1, vh = 1, dpr = 1;
  function resize() {
    vw = Math.max(1, window.innerWidth); vh = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (vw * vh * dpr * dpr > 3.6e6) dpr = Math.sqrt(3.6e6 / (vw * vh));
    cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
    var nw = Math.max(2, Math.round(vw / SCALE)), nh = Math.max(2, Math.round(vh / SCALE));
    if (nw === sw && nh === sh2 && tex.length) return;
    sw = nw; sh2 = nh;
    tex.forEach(function (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); });
    tex = [makeTarget(), makeTarget()];
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('fbo');
  }
  try { resize(); } catch (e) { still(); return; }

  /* ------------------------------------------------------------ photograph */
  var imgW = 16, imgH = 9;
  var img = new Image();
  img.decoding = 'async';
  img.onload = function () {
    imgW = img.naturalWidth; imgH = img.naturalHeight;
    imgTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, imgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    haveImg = 1;
    kick(1.2);
    var eye = document.querySelector('.hero .eye-svg');
    if (eye && (window.scrollY || 0) < vh * .5) {
      var r = eye.getBoundingClientRect();
      setTimeout(function () { pulse(r.left + r.width / 2, r.top + r.height / 2, 9, 2.4, 4); srcT = performance.now(); }, 450);
    }
  };
  img.src = cv.getAttribute('data-src') || 'img/water.webp';

  /* ------------------------------------------------------------ drops */
  var queue = [];
  function drop(cx, cy, radius, strength) {
    if (queue.length >= 16) queue.shift();
    // css px (y down) -> simulation cells (y up)
    queue.push([cx / SCALE, (vh - cy) / SCALE, Math.max(1.5, radius / SCALE), strength]);
    kick(7);
  }

  // a pulse train from one point: a few beats in a row give concentric rings (ảnh 1)
  var timers = [];
  function pulse(cx, cy, radius, strength, beats) {
    for (var i = 0; i < beats; i++) {
      (function (i) {
        timers.push(setTimeout(function () { drop(cx, cy, radius, strength * Math.pow(.72, i)); }, i * 105));
      })(i);
    }
    if (timers.length > 64) timers.splice(0, timers.length - 64);
  }

  // only one or two spreading rings at a time: a new source needs the pointer to
  // travel well away from the last one, and a pause since it
  var lastX = null, lastY = null, srcX = -1e4, srcY = -1e4, srcT = -1e4;
  var GAP = 280, MIN_MS = 1500;
  function onMove(e) {
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    var x = e.clientX, y = e.clientY, now = performance.now();
    lastX = x; lastY = y;
    var d = Math.sqrt((x - srcX) * (x - srcX) + (y - srcY) * (y - srcY));
    if (d < GAP || now - srcT < MIN_MS) return;
    pulse(x, y, 8, 1.6, 3);
    srcX = x; srcY = y; srcT = now;
  }
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', function (e) {
    var now = performance.now();
    if (now - srcT < 700) return;
    pulse(e.clientX, e.clientY, 8, 2.6, 4);
    srcX = e.clientX; srcY = e.clientY; srcT = now;
  }, { passive: true });

  // touch screens have no hover: let a slow rain keep the surface alive
  var rainAt = 0;
  function rain(now) {
    if (finePointer || now < rainAt) return;
    rainAt = now + 7000 + Math.random() * 4000;
    pulse(vw * (.15 + Math.random() * .7), vh * (.15 + Math.random() * .7), 8, 1.6, 3);
  }

  /* ------------------------------------------------------------ veil by scroll
     the hero shows the water clearly; under the reading chapters it sinks deeper */
  var veil = .9, shift = 0, heroH = vh;
  var hero = document.querySelector('.hero');
  function readScroll() {
    var y = window.scrollY || 0;
    heroH = hero ? hero.offsetHeight : vh;
    var k = Math.min(1, Math.max(0, y / Math.max(1, heroH * .9)));
    veil = .9 + (.62 - .9) * (k * k * (3 - 2 * k));
    var max = Math.max(1, document.documentElement.scrollHeight - vh);
    shift = (y / max - .5) * .06;
  }
  readScroll();

  /* ------------------------------------------------------------ loop */
  var running = false, liveUntil = 0, raf = 0;
  function kick(sec) {
    liveUntil = Math.max(liveUntil, performance.now() + sec * 1000);
    if (!running && !document.hidden) { running = true; raf = requestAnimationFrame(frame); }
  }

  var dropArr = new Float32Array(64);
  function simStep(withDrops) {
    var src = tex[cur], dst = tex[1 - cur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f);
    gl.viewport(0, 0, sw, sh2);
    gl.useProgram(SIM.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.t);
    gl.uniform1i(SIM.u.uS, 0);
    gl.uniform2f(SIM.u.uPx, 1 / sw, 1 / sh2);
    gl.uniform1f(SIM.u.uDamp, .9945);
    var n = withDrops ? queue.length : 0;
    for (var i = 0; i < n; i++) { dropArr.set(queue[i], i * 4); }
    gl.uniform4fv(SIM.u.uDrop, dropArr);
    gl.uniform1i(SIM.u.uN, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (withDrops) queue.length = 0;
    cur = 1 - cur;
  }

  function draw() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.useProgram(DRAW.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex[cur].t);
    gl.uniform1i(DRAW.u.uS, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, imgTex);
    gl.uniform1i(DRAW.u.uImg, 1);
    gl.uniform2f(DRAW.u.uPx, 1 / sw, 1 / sh2);
    var a = vw / vh, b = imgW / imgH;
    gl.uniform2f(DRAW.u.uFit, a > b ? 1 : a / b, a > b ? b / a : 1);
    gl.uniform1f(DRAW.u.uVeil, veil);
    gl.uniform1f(DRAW.u.uShift, shift);
    gl.uniform1f(DRAW.u.uHave, haveImg);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame(now) {
    raf = 0;
    rain(now);
    simStep(true);
    simStep(false);
    simStep(false);
    draw();
    if ((now < liveUntil || !finePointer) && !document.hidden) {
      raf = requestAnimationFrame(frame);
    } else {
      running = false;
    }
  }

  var pendingDraw = false;
  function redraw() {
    if (running || pendingDraw) return;
    pendingDraw = true;
    requestAnimationFrame(function () { pendingDraw = false; if (!running) draw(); });
  }

  window.addEventListener('scroll', function () { readScroll(); redraw(); }, { passive: true });
  window.addEventListener('resize', function () {
    try { resize(); } catch (e) { still(); return; }
    readScroll(); redraw();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(1); });
  cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); running = false; still(); });

  draw();
  kick(.5);
})();
