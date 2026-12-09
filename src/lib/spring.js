// A small under-damped spring stepped with requestAnimationFrame.
// makeSpring(start, onUpdate, { stiffness, damping, reduced })
//   .to(target)  retargets (keeps velocity); jumps straight to the end when reduced
//   .jump(value) sets the value with no motion
//   .stop()      cancels the loop
export function makeSpring(start, onUpdate, opts = {}) {
  const { stiffness = 260, damping = 20, mass = 1 } = opts;
  const isReduced = () =>
    typeof opts.reduced === "function" ? opts.reduced() : !!opts.reduced;
  let x = start,
    v = 0,
    target = start,
    raf = 0,
    last = 0,
    done = null;
  function frame(now) {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016);
    last = now;
    // semi-implicit Euler, two sub-steps for stability at stiff settings
    for (let i = 0; i < 2; i++) {
      const a = (-stiffness * (x - target) - damping * v) / mass;
      v += a * (dt / 2);
      x += v * (dt / 2);
    }
    if (Math.abs(x - target) < 0.0005 && Math.abs(v) < 0.005) {
      x = target;
      v = 0;
      raf = 0;
      onUpdate(x);
      const d = done;
      done = null;
      d?.();
      return;
    }
    onUpdate(x);
    raf = requestAnimationFrame(frame);
  }
  return {
    get value() {
      return x;
    },
    to(t, onDone) {
      target = t;
      done = onDone || null;
      if (isReduced()) {
        this.jump(t);
        onDone?.();
        return;
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    jump(val) {
      cancelAnimationFrame(raf);
      raf = 0;
      x = target = val;
      v = 0;
      onUpdate(x);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
