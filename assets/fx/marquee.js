// 07 VELOCITY MARQUEE: drifts on its own, speeds up and flips direction with scroll velocity.
// Usage: marquee(el) where el contains one .mq-track with the content (it gets duplicated).
export function marquee(el, { speed = 60, boost = 0.04 } = {}) {
  const { gsap, ScrollTrigger } = window;
  const track = el.querySelector('.mq-track');
  track.innerHTML += track.innerHTML; // seamless loop
  Object.assign(el.style, { overflow: 'hidden' }); Object.assign(track.style, { display: 'flex', width: 'max-content', willChange: 'transform' });
  let x = 0, dir = -1, v = 0;
  ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onUpdate: s => { v = s.getVelocity(); if (Math.abs(v) > 20) dir = v > 0 ? -1 : 1; } });
  gsap.ticker.add((t, dt) => {
    const half = track.scrollWidth / 2;
    x += dir * (speed + Math.abs(v) * boost) * dt / 1000; v *= 0.92;
    if (x <= -half) x += half; if (x > 0) x -= half;
    track.style.transform = `translate3d(${x}px,0,0)`;
  });
}
