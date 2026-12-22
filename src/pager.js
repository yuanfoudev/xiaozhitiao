(function () {
  'use strict';
  // XZT-SWIPE-001 Keep the scroll position authoritative for both hosts.
  function attach(viewport, { count, index, preview, hidden }) {
    const host = viewport.ownerDocument?.defaultView || globalThis.window || globalThis;
    const removers = [];
    let frame, destroyed = false;
    const enabled = () => !destroyed && !hidden() && count() > 1 && viewport.clientWidth > 0;
    function listen(node, type, handler, options) {
      node.addEventListener(type, handler, options);
      removers.push(() => node.removeEventListener(type, handler, options));
    }
    listen(viewport, 'scroll', () => {
      if (enabled() && frame == null) frame = host.requestAnimationFrame(() => {
        frame = null;
        if (enabled()) preview();
      });
    });
    let drag, wheel, wheelTimer, animation, target, edge = 0;
    let ignoreClick = false, lastWidth = viewport.clientWidth;
    const clamp = (n,lo,hi) => Math.max(lo, Math.min(n,hi));
    const reduced = () => host.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function position(x) {
      const limit = Math.max(0,count()-1) * viewport.clientWidth;
      const offset = clamp(x,0,limit);
      edge = x-offset;
      // Stretch the viewport, keeping the scrollable extent stable on the last page.
      if (edge) {
        viewport.style.transform = 'translate3d('+(-edge)+'px,0,0)';
      } else if (viewport.style.transform) {
        viewport.style.transform = '';
      }
      viewport.scrollLeft = offset;
    }
    function stop() {
      if (animation != null) host.cancelAnimationFrame(animation);
      animation = target = null;
    }
    function settle(page) {
      stop();
      const from = viewport.scrollLeft + edge;
      const to = page * viewport.clientWidth;
      const start = host.performance.now();
      const duration = 220 + 60 * Math.min(1,Math.abs(to-from)/viewport.clientWidth);
      target = page;
      function step(now) {
        const t = clamp((now-start)/duration,0,1);
        position(to + (from-to)*Math.pow(1-t,3));
        if (t<1) animation = host.requestAnimationFrame(step);
        else { stop(); preview(); }
      }
      if (reduced() || Math.abs(from-to)<1) step(start+duration+1);
      else animation = host.requestAnimationFrame(step);
    }
    function begin() {
      const width = viewport.clientWidth;
      const initial = viewport.scrollLeft+edge;
      const page = target == null ? Math.round(viewport.scrollLeft/width) : target;
      stop();
      return { width, page, initial, distance:0 };
    }
    function follow(g,dx) {
      g.distance = dx;
      const x = g.initial + dx;
      const lo = Math.max(0,g.page-1)*g.width;
      const hi = Math.min(count()-1,g.page+1)*g.width;
      const bound = clamp(x,lo,hi);
      const excess = x-bound;
      const atEdge = bound===0 || bound===(count()-1)*g.width;
      const stretch = atEdge && !reduced() ? 36*Math.tanh(excess/120) : 0;
      position(bound+stretch);
    }
    function releaseGesture(g,velocity) {
      const distance = Math.abs(g.distance);
      const flick = distance >= 24 && Math.abs(velocity) >= 0.32 && velocity*g.distance > 0;
      const delta = distance >= g.width*0.2 || flick ? Math.sign(g.distance) : 0;
      settle(clamp(g.page+delta,0,count()-1));
    }
    function cancel() {
      if (frame != null) host.cancelAnimationFrame(frame);
      frame = null;
      ignoreClick = false;
      if (drag && viewport.hasPointerCapture?.(drag.id)) viewport.releasePointerCapture(drag.id);
      stop();
      clearTimeout(wheelTimer);
      drag = wheel = null;
      viewport.style.transform = '';
      edge = 0;
      lastWidth = viewport.clientWidth;
    }
    function reset() {
      if (destroyed) return;
      cancel();
      viewport.classList?.toggle('paged', Boolean(host.PointerEvent) && enabled());
    }
    function go(page) {
      if (!enabled()) return;
      cancel();
      settle(clamp(page,0,count()-1));
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const remove of removers) remove();
      cancel();
      viewport.classList?.remove('paged');
    }
    reset();
    if (host.addEventListener) listen(host, 'resize', () => {
      if (!enabled() || viewport.clientWidth === lastWidth) return;
      const page = target == null ? Math.max(0,index()) : target;
      reset();
      position(page*lastWidth);
      preview();
    });
    if (!host.PointerEvent) return { reset, go, destroy };
    listen(viewport, 'dragstart', e => { if (enabled()) e.preventDefault(); });
    listen(viewport, 'pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      ignoreClick = false;
      if (!enabled()) return;
      if (wheel) {
        clearTimeout(wheelTimer);
        if (!wheel.done) releaseGesture(wheel,0);
        wheel = null;
      }
      drag = { id:e.pointerId, x:e.clientX, y:e.clientY, samples:[[e.timeStamp,0]] };
    });
    listen(viewport, 'pointermove', e => {
      if (!drag || drag.id!==e.pointerId) return;
      const dx = drag.x-e.clientX;
      if (!drag.gesture) {
        const dy = drag.y-e.clientY;
        if (Math.max(Math.abs(dx),Math.abs(dy))<6) return;
        ignoreClick = true;
        if (Math.abs(dx)<=Math.abs(dy)) { drag=null; return; }
        viewport.setPointerCapture(e.pointerId);
        drag.gesture = begin();
      }
      follow(drag.gesture,dx);
      const samples = drag.samples;
      samples.push([e.timeStamp,dx]);
      while (samples.length>2 && e.timeStamp-samples[0][0]>100) samples.shift();
    });
    function endDrag(e) {
      // Transfer from the image's implicit touch capture bubbles through the viewport.
      if (e.type === 'lostpointercapture' && e.target !== viewport) return;
      if (!drag || drag.id!==e.pointerId) return;
      const {gesture, samples, x} = drag;
      drag = null;
      if (!gesture) return;
      if (e.type!=='pointerup') { settle(gesture.page); return; }
      follow(gesture,x-e.clientX);
      const [time,distance] = samples[0];
      const paused = e.timeStamp - samples[samples.length-1][0] > 90;
      const velocity = paused ? 0 : (gesture.distance-distance)/Math.max(1,e.timeStamp-time);
      releaseGesture(gesture,velocity);
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      listen(viewport, type,endDrag);
    }
    listen(viewport, 'click', e => {
      if (ignoreClick && e.detail) e.stopImmediatePropagation();
      ignoreClick = false;
    },true);

    // Consume the inertial tail of a trackpad gesture after committing one page.
    listen(viewport, 'wheel', e => {
      if (drag || !enabled() || e.ctrlKey || Math.abs(e.deltaX)<=Math.abs(e.deltaY)) return;
      e.preventDefault();
      const dx = e.deltaX * (e.deltaMode===1 ? 16 : e.deltaMode===2 ? viewport.clientWidth : 1);
      if (!wheel || wheel.distance*dx<0) {
        if (wheel && !wheel.done) settle(wheel.page);
        wheel = begin();
      }
      if (!wheel.done) {
        follow(wheel,wheel.distance+dx);
        if (Math.abs(wheel.distance)>=wheel.width*0.2) {
          releaseGesture(wheel,0);
          wheel.done = true;
        }
      }
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        if (!wheel.done) releaseGesture(wheel,0);
        wheel = null;
      },100);
    },{ passive:false });
    return { reset, go, destroy };
  }
  const api = { attach };
  if (typeof module !== 'undefined') module.exports = api;
  else window.CardPager = api;
}());
