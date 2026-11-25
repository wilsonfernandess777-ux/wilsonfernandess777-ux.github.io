/* MOVA · Sons curtos da app (sem ficheiros: são gerados no próprio navegador com Web Audio).
   Uso:  MovaSound.play('pay')  ·  MovaSound.setEnabled(false)  ·  MovaSound.enabled()
   Nomes: tap, processing, pay, success, bell, newOrder, delivered, error.
   Os navegadores só deixam tocar depois de o utilizador tocar no ecrã uma vez; se um som for pedido antes disso,
   fica à espera (até 10 s) e toca no primeiro toque. O utilizador pode silenciar (guardado neste navegador). */
(function () {
  'use strict';
  var KEY = 'mova.sound';
  var ctx = null, unlocked = false, pending = null, pendingAt = 0;

  function on() {
    try { return window.localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; }
  }
  function setEnabled(v) {
    try { window.localStorage.setItem(KEY, v ? 'on' : 'off'); } catch (e) { /* sem armazenamento */ }
  }
  function getCtx() {
    if (ctx) { return ctx; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { return null; }
    try { ctx = new AC(); } catch (e) { ctx = null; }
    return ctx;
  }

  // nota: frequência, início (s), duração (s), tipo de onda, volume
  function tone(c, f, t0, d, type, vol) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + d + 0.03);
  }

  var SOUNDS = {
    tap: function (c, t) { tone(c, 660, t, 0.07, 'triangle', 0.12); },
    processing: function (c, t) { tone(c, 440, t, 0.11, 'triangle', 0.14); tone(c, 554, t + 0.14, 0.14, 'triangle', 0.14); },
    pay: function (c, t) { tone(c, 1318, t, 0.14, 'sine', 0.2); tone(c, 1760, t + 0.1, 0.4, 'sine', 0.22); tone(c, 2637, t + 0.1, 0.25, 'sine', 0.06); },
    success: function (c, t) { [523, 659, 784, 1046].forEach(function (f, i) { tone(c, f, t + i * 0.09, i === 3 ? 0.5 : 0.18, 'triangle', 0.18); }); },
    bell: function (c, t) { tone(c, 880, t, 0.7, 'sine', 0.2); tone(c, 1320, t, 0.55, 'sine', 0.1); },
    newOrder: function (c, t) { [659, 880, 659, 880].forEach(function (f, i) { tone(c, f, t + i * 0.2, 0.3, 'sine', 0.24); tone(c, f * 2, t + i * 0.2, 0.18, 'sine', 0.06); }); },
    delivered: function (c, t) { [392, 494, 587, 784].forEach(function (f, i) { tone(c, f, t + i * 0.11, 0.22, 'triangle', 0.17); }); tone(c, 784, t + 0.5, 0.6, 'triangle', 0.15); tone(c, 988, t + 0.5, 0.6, 'triangle', 0.1); },
    error: function (c, t) { tone(c, 233, t, 0.16, 'sawtooth', 0.09); tone(c, 196, t + 0.18, 0.24, 'sawtooth', 0.09); }
  };

  function run(name) {
    var c = getCtx();
    if (!c || !SOUNDS[name]) { return; }
    if (c.state === 'suspended' && c.resume) { try { c.resume(); } catch (e) { /* nada */ } }
    if (c.state !== 'running' && !unlocked) { pending = name; pendingAt = Date.now(); return; }
    try { SOUNDS[name](c, c.currentTime + 0.02); } catch (e) { /* sem som, sem problema */ }
  }

  function unlock() {
    unlocked = true;
    var c = getCtx();
    if (c && c.state === 'suspended' && c.resume) { try { c.resume(); } catch (e) { /* nada */ } }
    if (pending && Date.now() - pendingAt < 10000 && on()) { var n = pending; pending = null; run(n); }
    pending = null;
  }
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach(function (ev) {
    window.addEventListener(ev, unlock, { once: true, passive: true });
  });

  window.MovaSound = {
    play: function (name) { if (on()) { run(name); } },
    enabled: on,
    setEnabled: setEnabled
  };
})();
