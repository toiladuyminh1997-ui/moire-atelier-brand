/* Moiré Atelier — intro: two wave fields of different frequency interfere,
   tune into one frequency (resonance) and resolve into the eye; the water
   ground (water.js) then surfaces underneath as this field fades out, and the
   pointer ripples the water from there on. Without the water ground the field
   stays on as a faint, pointer-driven moiré. */
(function () {
  'use strict';
  var root = document.documentElement;
  var hero = document.querySelector('.hero');
  if (!hero) return;
  var canvas = hero.querySelector('.field');
  var eyeSvg = hero.querySelector('.eye-svg');
  var skipBtn = hero.querySelector('.skip');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(pointer: fine)').matches;
  var waterGround = root.classList.contains('has-water');   // set by water.js, loaded first

  var T_EYE = 2.8, T_WORD = 3.45, T_PHOTO = 3.75, T_UI = 4.5, T_END = 5.9;

  /* ------------------------------------------------------------ WebGL */
  var gl = null, uni = {}, tex = null, maskCanvas = document.createElement('canvas');
  try {
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  } catch (e) { gl = null; }

  var VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS = [
    'precision highp float;',
    'uniform vec2 uRes;uniform float uDpr;',
    'uniform vec2 uA,uB,uC,uE,uTL,uSZ;',
    'uniform sampler2D uMask;',
    'uniform float uLamA,uLamB,uW,uPhase,uFront,uLens,uFill,uGain,uFlashR,uFlashI,uCalm;',
    'const vec3 CA=vec3(.302,.561,.620);',   // Xanh lam ngọc — wave A
    'const vec3 CB=vec3(.675,.824,.792);',   // Bạc hà nhạt — wave B
    'float ring(float d,float lam,float w){',
    '  float f=abs(fract(d/lam-uPhase)-.5)*lam;',
    '  return 1.-smoothstep(w-.8,w+.8,f);',
    '}',
    'float lensSD(vec2 q){',
    '  float a=uE.x,b=uE.y,R=(a*a+b*b)/(2.*b),c=R-b;',
    '  return max(length(q-vec2(0.,c))-R,length(q-vec2(0.,-c))-R);',
    '}',
    'void main(){',
    '  vec2 p=vec2(gl_FragCoord.x,uRes.y*uDpr-gl_FragCoord.y)/uDpr;',
    '  float dA=distance(p,uA),dB=distance(p,uB);',
    '  float fA=smoothstep(uFront,uFront-140.,dA),fB=smoothstep(uFront,uFront-140.,dB);',
    '  float lA=ring(dA,uLamA,uW)*fA,lB=ring(dB,uLamB,uW)*fB;',
    '  vec2 q=p-uC;',
    '  float sd=lensSD(q);',
    '  float vig=1.-smoothstep(.3,1.15,length(q/uRes.yy));',
    '  float calm=mix(1.,.28+.72*smoothstep(-8.,60.,sd),uCalm);',
    '  float g=uGain*vig*calm*(1.-uLens*.8);',
    '  float beat=.5+.5*cos(6.28318*(dA/uLamA-dB/uLamB));',
    '  vec3 col=CA*.15*exp(-dot(q,q)/(uE.x*uE.x*1.6))*min(1.,uGain*4.);',
    '  col+=(CA*lA+CB*lB)*.72*g;',
    '  col+=vec3(1.)*lA*lB*.85*g;',
    '  col+=mix(CA,CB,.5)*beat*.075*g*fA*fB;',
    // inside the crescents the two fields condense into the mark
    '  vec2 uv=(p-uTL)/uSZ;',
    '  vec3 m=vec3(0.);',
    '  if(uLens>0.&&uv.x>=0.&&uv.y>=0.&&uv.x<=1.&&uv.y<=1.)m=texture2D(uMask,uv).rgb;',
    '  float wM=mix(uW,max(uLamA,uLamB)*.5+1.5,uFill);',
    '  float rA=ring(dA,uLamA,wM),rB=ring(dB,uLamB,wM);',
    '  col=mix(col,CA*1.12*rA,m.r*uLens);',
    '  col=mix(col,CB*1.04*rB,m.g*uLens);',
    '  col=mix(col,vec3(1.),m.b*uFill);',
    '  col+=vec3(.86,.95,.93)*uFlashI*(1.-smoothstep(0.,22.,abs(length(q)-uFlashR)));',
    '  gl_FragColor=vec4(col,1.);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  if (gl) {
    try {
      var prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      ['uRes', 'uDpr', 'uA', 'uB', 'uC', 'uE', 'uTL', 'uSZ', 'uMask', 'uLamA', 'uLamB', 'uW', 'uPhase', 'uFront',
        'uLens', 'uFill', 'uGain', 'uFlashR', 'uFlashI', 'uCalm'].forEach(function (n) { uni[n] = gl.getUniformLocation(prog, n); });
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(uni.uMask, 0);
    } catch (e) {
      gl = null;
    }
  }
  if (!gl) root.classList.add('no-gl');

  /* ------------------------------------------------------------ geometry */
  var G = { w: 1, h: 1, cx: 0, cy: 0, W: 1, H: 1 }, dpr = 1;
  function measure() {
    var cr = canvas.getBoundingClientRect();
    var er = eyeSvg.getBoundingClientRect();
    G.w = Math.max(1, cr.width); G.h = Math.max(1, cr.height);
    G.cx = er.left - cr.left + er.width / 2;
    G.cy = er.top - cr.top + er.height / 2;
    G.W = er.width; G.H = er.height;
    G.l = er.left - cr.left; G.t = er.top - cr.top;
    if (!gl) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var px = G.w * G.h * dpr * dpr;
    if (px > 4.2e6) dpr = Math.sqrt(4.2e6 / (G.w * G.h));
    canvas.width = Math.round(G.w * dpr);
    canvas.height = Math.round(G.h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    buildMask();
  }

  // the official symbol paths rendered into a mask: R = wave A, G = wave B, B = star
  function buildMask() {
    if (!tex || !window.Path2D || G.W < 2) return;
    var mw = Math.max(2, Math.round(G.W * dpr)), mh = Math.max(2, Math.round(G.H * dpr));
    maskCanvas.width = mw; maskCanvas.height = mh;
    var c = maskCanvas.getContext('2d');
    c.clearRect(0, 0, mw, mh);
    c.save();
    c.scale(mw / 738.82, mh / 282.02);
    c.globalCompositeOperation = 'lighter';
    Array.prototype.forEach.call(eyeSvg.querySelectorAll('path'), function (el) {
      var k = el.getAttribute('class');
      c.fillStyle = k === 'star' ? '#0000ff' : k.charAt(0) === 'a' ? '#ff0000' : '#00ff00';
      c.fill(new Path2D(el.getAttribute('d')));
    });
    c.restore();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
  }

  /* ------------------------------------------------------------ helpers */
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function ease(x) { x = clamp01(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function easeIn(x) { x = clamp01(x); return x * x * x; }

  var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  var clock = 0;          // seconds since start (ambient drift)
  var phase = 0, phaseV = .85;

  function ambient(U) {
    var drift = reduce ? 0 : clock;
    var px = pointer.x + (finePointer ? 0 : Math.sin(drift * .23) * .45);
    var py = pointer.y + (finePointer ? 0 : Math.cos(drift * .17) * .3);
    var s = G.W * .075 + px * G.W * .06 + Math.sin(drift * .31) * G.W * .012;
    U.ax = G.cx - s; U.ay = G.cy + py * G.H * .3;
    U.bx = G.cx + s; U.by = G.cy - py * G.H * .3;
    U.lamA = 24; U.lamB = 27; U.w = .8; U.front = 1e6; U.lens = 0; U.fill = 0; U.gain = .2;
    U.flashR = 0; U.flashI = 0; U.calm = 1;
    return U;
  }

  function introState(t, U) {
    var sep = Math.max(G.w * .3, G.W * .62);
    var k1 = ease((t - 1.2) / 1.4);                 // the two sources glide to the centre
    U.ax = lerp(G.cx - sep, G.cx, k1); U.ay = lerp(G.cy - G.h * .08, G.cy, k1);
    U.bx = lerp(G.cx + sep, G.cx, k1); U.by = lerp(G.cy + G.h * .08, G.cy, k1);
    var k2 = ease((t - 1.3) / 1.2);                 // two frequencies tune into one
    U.lamA = lerp(24, 15, k2); U.lamB = lerp(19.5, 15, k2);
    U.w = .85;
    U.front = t * Math.max(G.w, G.h) * .62;
    U.lens = ease((t - 1.7) / .8);                  // the field gathers inside the crescents
    U.fill = easeIn((t - 2.25) / .65);              // rings thicken until the crescents are solid
    U.gain = clamp01(t / .5);
    var tf = t - 2.9;
    U.flashR = tf > 0 ? tf * G.W * .9 : 0;
    U.flashI = tf > 0 ? Math.exp(-tf * 2.8) * .8 : 0;
    U.calm = 0;
    if (t > 3.65) { U.lens = 0; U.fill = 0; }        // the white mark covers it by now
    var kb = ease((t - 3.2) / 1.2);
    if (kb > 0) {
      var A = ambient({}), keepL = U.lens, keepF = U.fill;
      for (var k in A) U[k] = lerp(U[k], A[k], kb);
      U.lens = keepL; U.fill = keepF;
    }
    return U;
  }

  var U = {};
  function draw() {
    if (!gl) return;
    gl.uniform2f(uni.uRes, G.w, G.h);
    gl.uniform1f(uni.uDpr, dpr);
    gl.uniform2f(uni.uA, U.ax, U.ay);
    gl.uniform2f(uni.uB, U.bx, U.by);
    gl.uniform2f(uni.uC, G.cx, G.cy);
    gl.uniform2f(uni.uE, G.W / 2, G.H / 2);
    gl.uniform2f(uni.uTL, G.l, G.t);
    gl.uniform2f(uni.uSZ, G.W, G.H);
    gl.uniform1f(uni.uFill, U.fill || 0);
    gl.uniform1f(uni.uLamA, U.lamA);
    gl.uniform1f(uni.uLamB, U.lamB);
    gl.uniform1f(uni.uW, U.w);
    gl.uniform1f(uni.uPhase, phase);
    gl.uniform1f(uni.uFront, U.front);
    gl.uniform1f(uni.uLens, U.lens);
    gl.uniform1f(uni.uGain, U.gain);
    gl.uniform1f(uni.uFlashR, U.flashR);
    gl.uniform1f(uni.uFlashI, U.flashI);
    gl.uniform1f(uni.uCalm, U.calm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ------------------------------------------------------------ intro timeline */
  var mode = root.classList.contains('is-intro') ? 'intro' : 'ambient';
  var t = 0, timeScale = 1;
  var marks = {};

  function hit(name, at, fn) {
    if (!marks[name] && t >= at) { marks[name] = true; fn(); }
  }

  function finishIntro() {
    mode = 'ambient';
    root.classList.remove('is-intro', 'p-eye', 'p-word', 'p-photo', 'p-ui', 'is-fast');
    try { sessionStorage.setItem('moire-intro', '1'); } catch (e) {}
    detachSkip();
    if (reduce) { requestDraw(); }
  }

  function stepIntro(dt) {
    t += dt;
    hit('eye', T_EYE, function () { root.classList.add('p-eye'); });
    hit('word', T_WORD, function () { root.classList.add('p-word'); });
    hit('photo', T_PHOTO, function () { root.classList.add('p-photo'); });
    hit('ui', T_UI, function () { root.classList.add('p-ui'); });
    hit('end', T_END, finishIntro);
    // rings keep travelling outward, slowing as the field resolves
    phaseV = t < 2.2 ? .85 : lerp(phaseV, .12, 1 - Math.exp(-dt * 1.6));
    phase += phaseV * dt;
    introState(t, U);
  }

  function skip() {
    if (mode !== 'intro' || timeScale > 1) return;
    timeScale = 6;
    root.classList.add('is-fast');
  }
  function onKey(e) { if (e.key !== 'Tab' && e.key !== 'Shift') skip(); }
  function attachSkip() {
    skipBtn.addEventListener('click', skip);
    hero.addEventListener('pointerdown', skip);
    window.addEventListener('wheel', skip, { passive: true });
    window.addEventListener('touchstart', skip, { passive: true });
    window.addEventListener('keydown', onKey);
  }
  function detachSkip() {
    skipBtn.removeEventListener('click', skip);
    hero.removeEventListener('pointerdown', skip);
    window.removeEventListener('wheel', skip);
    window.removeEventListener('touchstart', skip);
    window.removeEventListener('keydown', onKey);
  }

  /* ------------------------------------------------------------ loop */
  var running = false, last = 0, visible = true, raf = 0;
  function frame(now) {
    raf = 0;
    var dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode === 'intro') {
      for (var i = 0; i < timeScale; i++) stepIntro(dt);
      clock += dt * timeScale;
    } else {
      clock += dt;
      var k = 1 - Math.exp(-dt * 2.5);
      pointer.x += (pointer.tx - pointer.x) * k;
      pointer.y += (pointer.ty - pointer.y) * k;
      phase += .12 * dt;
      ambient(U);
    }
    draw();
    if (mode === 'intro' || (!waterGround && visible && !document.hidden && !reduce)) {
      raf = requestAnimationFrame(frame);
    } else {
      running = false;
    }
  }
  function start() {
    if (running || (mode !== 'intro' && waterGround)) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function requestDraw() {
    if (running) return;
    measure();
    if (mode === 'ambient') ambient(U);
    draw();
  }

  measure();
  if (mode === 'intro') {
    attachSkip();
    introState(0, U);
    start();
  } else {
    ambient(U);
    draw();
    if (!reduce) start();
  }

  window.addEventListener('resize', function () {
    measure();
    if (!running) requestDraw();
  });
  // the hero lifts at the UI phase to reveal the filmstrip: keep the field in step
  if ('ResizeObserver' in window) {
    var lastH = 0;
    new ResizeObserver(function () {
      var h = hero.clientHeight;
      if (Math.abs(h - lastH) < 1) return;
      lastH = h;
      measure();
      if (!running) requestDraw();
    }).observe(hero);
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      visible = es[0].isIntersecting;
      if (visible && !reduce) start();
    }).observe(hero);
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && visible && !reduce) start();
  });
  if (finePointer && !reduce) {
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      pointer.tx = Math.max(-1, Math.min(1, (e.clientX - r.left - G.cx) / (G.w / 2)));
      pointer.ty = Math.max(-1, Math.min(1, (e.clientY - r.top - G.cy) / (G.h / 2)));
    });
    hero.addEventListener('pointerleave', function () { pointer.tx = 0; pointer.ty = 0; });
  }
  if (gl) {
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); root.classList.add('no-gl'); gl = null; });
  }

  // replay from the footer
  window.moireReplayIntro = function () {
    if (reduce) return;
    window.scrollTo(0, 0);
    root.classList.remove('p-eye', 'p-word', 'p-photo', 'p-ui', 'is-fast');
    root.classList.add('is-intro');
    marks = {}; t = 0; timeScale = 1; phase = 0; phaseV = .85;
    mode = 'intro';
    requestAnimationFrame(function () { measure(); attachSkip(); start(); });
  };
})();
