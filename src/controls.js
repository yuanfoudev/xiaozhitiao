// Host-neutral controls. Both the mini tool and the Obsidian bundle use these.
(function () {
  'use strict';
  function swatch(doc, id, label, selected) {
    const button = doc.createElement('button');
    const art = doc.createElement('span');
    art.className = id;
    for (let i=0; i<5; i++) art.appendChild(doc.createElement('i'));
    art.setAttribute('aria-hidden','true');
    button.appendChild(art);
    button.appendChild(doc.createTextNode(label));
    button.type = 'button';
    button.setAttribute('aria-pressed',selected);
    return button;
  }
  function moveCrane(crane,action) {
    crane.removeAttribute('data-motion');
    void crane.offsetWidth;
    crane.dataset.motion = action;
  }
  function highlight(dots,index) {
    for (const dot of dots.children) dot.className = '';
    if (dots.children[index]) dots.children[index].className = 'current';
  }
  const api = {swatch,moveCrane,highlight,sizes:['small','medium','large']};
  if (typeof module !== 'undefined') module.exports = api;
  else window.CardControls = api;
}());
