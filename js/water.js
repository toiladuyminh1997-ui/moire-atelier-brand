/* Moiré Atelier — water ground.
   The page sits on the studio's water photograph (ảnh nền sóng loang 3). A height
   field runs on top of it; the water only moves when it is clicked. In the page
   head (the hero, or the title block of a chapter page) a click sends full rings;
   further down a click on empty water sends a small soft ripple that blends into
   the softened photo and dies out quickly, and behind every block of text the
   water fades almost away so the reading stays clean.
   No WebGL2 / float targets, or reduced motion: the rippled still (ảnh 1) is used. */
(function () {
  'use strict';
  var root = document.documentElement;
  var cv = document.querySelector('canvas.water');
  if (!cv) return;
  root.classList.add('has-water');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function still() { root.classList.add('water-still'); root.classList.add('risen'); }
  if (reduce) { still(); return; }

  var gl = null;
  try {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  } catch (e) { gl = null; }
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) { still(); return; }

  /* ------------------------------------------------------------ shaders */
  var VS = '#version 300 es\nin vec2 p;out vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';

  // where the head ends (uHead, in v units, y up): above it the water is free, below it calm
  var CALM = 'float calmAt(float y){return 1.-smoothstep(uHead-.16,uHead+.02,y);}';

  // one step of the wave equation (R = height, G = velocity) + any queued drops;
  // below the head the water is a sponge, so rings die out instead of crossing the text
  var FS_SIM = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uS;uniform vec2 uPx;uniform vec4 uDrop[16];uniform int uN;uniform float uDamp,uHead;',
    'in vec2 v;out vec4 o;',
    CALM,
    'void main(){',
    '  vec4 s=texture(uS,v);',
    '  float avg=(texture(uS,v+vec2(uPx.x,0.)).r+texture(uS,v-vec2(uPx.x,0.)).r+',
    '             texture(uS,v+vec2(0.,uPx.y)).r+texture(uS,v-vec2(0.,uPx.y)).r)*.25;',
    '  s.g+=(avg-s.r)*2.;',
    '  s.g*=mix(uDamp,.9935,calmAt(v.y));',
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
    'uniform sampler2D uS,uImg,uMask;uniform vec2 uPx,uFit;uniform float uVeil,uShift,uHave,uHead,uMaskOn;',
    'in vec2 v;out vec4 o;',
    CALM,
    'void main(){',
    '  float calm=calmAt(v.y);',
    // text behind this pixel (soft mask of the reading blocks, blurred by its mip chain)
    '  float txt=uMaskOn*smoothstep(.04,.6,textureLod(uMask,v,2.2).r);',
    // how much of the ripples shows: all in the head, a trace below it, almost none under text
    '  float k=(1.-.15*calm)*(1.-.85*txt);',
    // below the head the rings blend into the photo: refraction stays, the light on them fades
    '  float glow=1.-.3*calm;',
    '  float hl=texture(uS,v-vec2(uPx.x,0.)).r,hr=texture(uS,v+vec2(uPx.x,0.)).r;',
    '  float hd=texture(uS,v-vec2(0.,uPx.y)).r,hu=texture(uS,v+vec2(0.,uPx.y)).r;',
    '  vec2 g=vec2(hr-hl,hu-hd)*k;',
    '  vec3 N=normalize(vec3(-g*5.5,1.));',
    // cover-fit, a touch oversized so the slow scroll drift never shows an edge
    '  vec2 uv=(v-.5)*uFit/1.08+.5;',
    '  uv.y+=uShift;',
    '  vec2 off=N.xy*.06;',
    // the photo goes softer below the head and softest behind text
    '  float lod=calm*2.6+txt*1.8;',
    '  vec3 c=vec3(textureLod(uImg,uv+off*1.22,lod).r,textureLod(uImg,uv+off,lod).g,textureLod(uImg,uv+off*.8,lod).b);',
    '  c=mix(vec3(.047,.09,.106),c,uHave);',
    // flatten the photo's deep shadows and bright patches so they never fight the text
    '  c=mix(vec3(.15,.27,.30),c,.58-.12*calm-.18*txt);',
    '  vec3 L=normalize(vec3(-.42,.58,.70));',
    '  float lit=dot(N,L)-L.z;',                                   // 0 where the water is flat
    '  float spec=pow(max(dot(N,normalize(L+vec3(0.,0.,1.))),0.),90.);',
    '  float spec0=pow(normalize(L+vec3(0.,0.,1.)).z,90.);',
    '  spec=max(spec-spec0,0.);',
    '  c*=uVeil*(1.+lit*2.2*(1.-.45*calm));',
    '  float crest=smoothstep(.0,.25,length(g));',
    '  c+=(vec3(.78,.84,.97)*spec*1.6*uVeil+vec3(.58,.62,.86)*crest*max(lit,0.)*.22*uVeil)*glow;',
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
    SIM = program(FS_SIM, ['uS', 'uPx', 'uDrop', 'uN', 'uDamp', 'uHead']);
    DRAW = program(FS_DRAW, ['uS', 'uImg', 'uMask', 'uPx', 'uFit', 'uVeil', 'uShift', 'uHave', 'uHead', 'uMaskOn']);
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
    gl.generateMipmap(gl.TEXTURE_2D);                 // the mip chain is the cheap blur below the head
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    haveImg = 1;
    kick(.6);
    if (root.classList.contains('rise') && !root.classList.contains('risen')) opening();
  };

  /* ------------------------------------------------------------ page load
     the water spreads out from the eye in a few slow waves, then the logo surfaces */
  function opening() {
    var eye = document.querySelector('.hero .eye-svg');
    if (!eye || (window.scrollY || 0) > vh * .5) { root.classList.add('risen'); return; }
    var r = eye.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var w = Math.min(r.width, vw * .8);
    setTimeout(function () { pulse(cx, cy, 16, 3.2, 5); }, 150);
    setTimeout(function () { pulse(cx - w * .34, cy + r.height * .12, 10, 2.0, 3); }, 750);
    setTimeout(function () { pulse(cx + w * .36, cy - r.height * .08, 10, 2.0, 3); }, 1150);
    setTimeout(function () { pulse(cx, cy, 12, 2.2, 3); }, 1700);
    setTimeout(function () { root.classList.add('risen'); }, 1900);
  }
  img.src = cv.getAttribute('data-src') || 'img/water.webp';

  /* ------------------------------------------------------------ text mask
     A small canvas (1/8 of the viewport) with a soft box behind every block of
     reading text; the shader fades the water there. Rects are measured in page
     space once per layout change and only shifted by the scroll. */
  var MS = 8, PAD = 26;
  var TEXT = 'main p, main li, main h2, main h3, main h4, main dt, main dd, main blockquote, main figcaption,' +
             ' main th, main td, main label, footer p, footer li, footer h2, footer h3';
  var SKIP = '.strip, .bar, .sr, [hidden], .lb, dialog';
  var mcv = document.createElement('canvas'), mctx = mcv.getContext('2d');
  var maskTex = gl.createTexture(), maskOn = 0, rects = [], maskY = null;
  gl.bindTexture(gl.TEXTURE_2D, maskTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);

  function measureText() {
    var sy = window.scrollY || 0, sx = window.scrollX || 0, out = [];
    var els = document.querySelectorAll(TEXT);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest(SKIP)) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      out.push([r.left + sx, r.top + sy, r.width, r.height]);
    }
    rects = out; maskY = null;
    maskOn = rects.length ? 1 : 0;
  }

  function paintMask() {
    var y = window.scrollY || 0;
    var mw = Math.max(1, Math.ceil(vw / MS)), mh = Math.max(1, Math.ceil(vh / MS));
    if (y === maskY && mcv.width === mw && mcv.height === mh) return;
    maskY = y;
    if (mcv.width !== mw || mcv.height !== mh) { mcv.width = mw; mcv.height = mh; }
    mctx.fillStyle = '#000'; mctx.fillRect(0, 0, mw, mh);
    mctx.fillStyle = '#fff';
    var sx = window.scrollX || 0;
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i], top = r[1] - y - PAD, h = r[3] + 2 * PAD;
      if (top > vh || top + h < 0) continue;
      mctx.fillRect((r[0] - sx - PAD) / MS, top / MS, (r[2] + 2 * PAD) / MS, h / MS);
    }
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, mcv);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  var remeasureT = 0;
  function remeasure() {
    clearTimeout(remeasureT);
    remeasureT = setTimeout(function () { measureText(); readScroll(); redraw(); }, 120);
  }

  /* ------------------------------------------------------------ the head: the only place the water answers */
  var HEAD = '.hero, .sub-head';
  if (!document.querySelector('.hero')) root.classList.add('risen');
  var headEl = document.querySelector(HEAD);
  var headY = 1;          // bottom edge of the head, v units (y up); 1 = head scrolled away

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

  // a click (or a tap) makes a ripple: a full one in the head, a small soft one further down.
  // Links, buttons, images and text keep their own job — clicking them never stirs the water.
  var lastT = -1e4, lastType = 'mouse';
  var NOT = 'a, button, input, select, textarea, label, summary, [role="button"], dialog, figure, img, table,' +
            ' p, li, h1, h2, h3, h4, dt, dd, blockquote, figcaption';
  function tryRipple(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var inHead = !!t.closest(HEAD);
    if (t.closest(NOT) && !(inHead && !t.closest('a, button, input, label'))) return;
    var now = performance.now();
    if (now - lastT < (inHead ? 350 : 900)) return;
    lastT = now;
    if (inHead) pulse(e.clientX, e.clientY, 8, 2.6, 4);
    else pulse(e.clientX, e.clientY, 10, 3.2, 4);
  }
  // below the head the water also answers the pointer, sparingly: a new soft ripple only after the
  // pointer has travelled well away from the last one and a pause has passed, never from over text
  var TXT = 'p, li, h1, h2, h3, h4, dt, dd, blockquote, figcaption, label, input, textarea, select, table, button';
  var srcX = -1e4, srcY = -1e4, srcT = -1e4, GAP = 220, MIN_MS = 1100;
  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    var t = e.target;
    if (!t || !t.closest || t.closest(HEAD) || t.closest(TXT)) return;
    var x = e.clientX, y = e.clientY, now = performance.now();
    var d = Math.sqrt((x - srcX) * (x - srcX) + (y - srcY) * (y - srcY));
    if (d < GAP || now - srcT < MIN_MS || now - lastT < 600) return;
    srcX = x; srcY = y; srcT = now;
    pulse(x, y, 9, 2.4, 3);
  }, { passive: true });

  window.addEventListener('pointerdown', function (e) {
    lastType = e.pointerType || 'mouse';
    if (e.button === 0 && lastType !== 'touch') tryRipple(e);
  }, { passive: true });
  // on a touch screen a press may be the start of a scroll: wait for the tap itself
  window.addEventListener('click', function (e) {
    if (lastType === 'touch') tryRipple(e);
  }, { passive: true });

  /* ------------------------------------------------------------ veil by scroll
     the head shows the water clearly; under the reading chapters it sinks deeper */
  var veil = .9, shift = 0, heroH = vh;
  function readScroll() {
    var y = window.scrollY || 0;
    heroH = headEl ? headEl.offsetHeight : vh;
    var k = Math.min(1, Math.max(0, y / Math.max(1, heroH * .9)));
    veil = .9 + (.62 - .9) * (k * k * (3 - 2 * k));
    var max = Math.max(1, document.documentElement.scrollHeight - vh);
    shift = (y / max - .5) * .06;
    var bottom = headEl ? headEl.getBoundingClientRect().bottom : 0;
    headY = 1 - Math.min(vh, Math.max(0, bottom)) / vh;
    if (bottom <= 0) headY = 1.2;    // head gone: the whole screen is calm
  }
  measureText();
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
    gl.uniform1f(SIM.u.uHead, headY);
    var n = withDrops ? queue.length : 0;
    for (var i = 0; i < n; i++) { dropArr.set(queue[i], i * 4); }
    gl.uniform4fv(SIM.u.uDrop, dropArr);
    gl.uniform1i(SIM.u.uN, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (withDrops) queue.length = 0;
    cur = 1 - cur;
  }

  function draw() {
    paintMask();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.useProgram(DRAW.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex[cur].t);
    gl.uniform1i(DRAW.u.uS, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, imgTex);
    gl.uniform1i(DRAW.u.uImg, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.uniform1i(DRAW.u.uMask, 2);
    gl.uniform2f(DRAW.u.uPx, 1 / sw, 1 / sh2);
    var a = vw / vh, b = imgW / imgH;
    gl.uniform2f(DRAW.u.uFit, a > b ? 1 : a / b, a > b ? b / a : 1);
    gl.uniform1f(DRAW.u.uVeil, veil);
    gl.uniform1f(DRAW.u.uShift, shift);
    gl.uniform1f(DRAW.u.uHave, haveImg);
    gl.uniform1f(DRAW.u.uHead, headY);
    gl.uniform1f(DRAW.u.uMaskOn, maskOn);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame(now) {
    raf = 0;
    simStep(true);
    simStep(false);
    simStep(false);
    draw();
    if (now < liveUntil && !document.hidden) {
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
    readScroll(); remeasure(); redraw();
  });
  window.addEventListener('load', remeasure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  if (window.ResizeObserver) new ResizeObserver(remeasure).observe(document.body);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(1); });
  cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); running = false; still(); });

  draw();
  kick(.5);
})();
