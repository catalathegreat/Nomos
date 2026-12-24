// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v33 3.8 (ilk iki madde): harita
// suruklenirken DOM'a gereksiz yazim olmasin.
// - Harita suruklenirken oge ipuclari acilmaz; surukleme basladiginda acik ipucu kapanir. Leaflet kendisi de imlec
//   suruklemede bir katmanin ustune gelirse ipucunu moveend'e erteler; ama surukleme esigi gecilmeden gelen
//   mouseover'da ya da daha once acik kalan ipucunda acilan dugum, her fare adiminda konum ve `offsetWidth` okur.
// - Olcek denetimi (Leaflet Control.Scale) her `move` olayinda `innerHTML` ve genislik yaziyordu; durum cubugu
//   koordinati her `mousemove`'da `textContent`. Ikisi de artik karede en cok bir kez ve yalniz deger degisince yazilir.

const raf = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));

// Son cagrinin argumanlarini sonraki karede bir kez verir
export function rafThrottle(fn) {
  let pending = false;
  let last = [];
  return (...args) => {
    last = args;
    if (pending) return;
    pending = true;
    raf(() => {
      pending = false;
      fn(...last);
    });
  };
}

// Leaflet olcek denetiminin sakin alt sinifi. Ilk cizim esza manli (denetim bos gorunmesin), sonrakiler rAF ile.
export function calmScaleClass(Lref) {
  const Base = Lref.Control.Scale;
  const baseUpdate = Base.prototype._update;
  return Base.extend({
    onAdd(map) {
      this._zmQueued = false;
      this._zmNow = true;
      const box = Base.prototype.onAdd.call(this, map);
      this._zmNow = false;
      return box;
    },
    _update() {
      if (this._zmNow) { baseUpdate.call(this); return; }
      if (this._zmQueued) return;
      this._zmQueued = true;
      raf(() => {
        this._zmQueued = false;
        if (this._map) baseUpdate.call(this);
      });
    },
    _updateScale(scale, text, ratio) {
      const w = `${Math.round(this.options.maxWidth * ratio)}px`;
      if (scale._zmW !== w) { scale.style.width = w; scale._zmW = w; }
      if (scale._zmT !== text) { scale.innerHTML = text; scale._zmT = text; }
    },
  });
}

// Harita suruklenirken ipucu acilmaz. Bagli ipucunu acan L.Layer.prototype.openTooltip bir kez sarilir (Marker,
// Path ve FeatureGroup onu prototipten alir). openOn degil openTooltip: Leaflet openOn'dan sonra kosulsuz
// _setAriaDescribedByOnLayer ile ipucunun _container'ini okur; hic acilmamis ipucunda openOn atlanirsa TypeError
// olur (dogrula-kod-a K1). Burada butun acilis atlanir. Kalici ipuclari (uygulamada yok) etkilenmez.
const guarded = new WeakSet();
export function installDragTipGuard(map, Lref = globalThis.L) {
  if (!map || !Lref || !Lref.Layer) return;
  const proto = Lref.Layer.prototype;
  if (!proto.__zmDragGuard && typeof proto.openTooltip === 'function') {
    const open = proto.openTooltip;
    proto.openTooltip = function openTooltip() {
      const tip = this._tooltip;
      const drag = this._map && this._map.dragging;
      if (tip && drag && typeof drag.moving === 'function' && drag.moving() && !(tip.options && tip.options.permanent)) return this;
      return open.apply(this, arguments);
    };
    proto.__zmDragGuard = true;
  }
  if (guarded.has(map)) return;
  guarded.add(map);
  const openTips = new Set();
  map.on('tooltipopen', (e) => { if (e.tooltip) openTips.add(e.tooltip); });
  map.on('tooltipclose', (e) => { openTips.delete(e.tooltip); });
  map.on('dragstart', () => {
    for (const tip of [...openTips]) {
      if (tip.options && tip.options.permanent) continue;
      map.closeTooltip(tip);
      openTips.delete(tip);
    }
  });
}

// SPEC-v33 3.7: oge yollarinin SVG bolmeleri (alan, cizgi, olcum ve menzil, komuta bagi, secim halkasi) ulke canvas'i ve
// SPEC-v30 FRAME_PAD ile ayni payla (0,5) cizilir; kaydirirken ekrana giren kenar bos kalmaz. Leaflet bolme cizicisini
// map._paneRenderers'ta onbellege alir (Map._getPaneRenderer, 1.9.4); bolmeye ilk yol eklenmeden once konan cizici
// kullanilir. Bolme cizicinin eklendigi anda var olmali (commandlinks.js ve pick.js bolmeyi ilk yoldan once kurar).
export const PAD_PANES = ['zRegions', 'zLines', 'zMeasure', 'zCommand', 'zPickRing'];
export const PANE_PAD = 0.5;
export function padPaneRenderers(map, Lref = globalThis.L, panes = PAD_PANES, padding = PANE_PAD) {
  if (!map || !Lref || typeof Lref.svg !== 'function' || !map._paneRenderers || typeof map._getPaneRenderer !== 'function') return 0;
  let n = 0;
  for (const pane of panes) {
    if (map._paneRenderers[pane] !== undefined) continue; // zaten kurulmus (ya da yol eklenmis): dokunulmaz
    map._paneRenderers[pane] = Lref.svg({ pane, padding });
    n++;
  }
  return n;
}

// SPEC-v33 3.7: ad etiketlerinin ekrandaki olcegi (etiket boyu ayari --zm-ls, sunum olcegi --zm-ps, yazdirmada 1). Ad
// pencerelerinin ikinci gecisi (ekran disi pay) bir adin ekrana degip degmedigine olcekli kutuyla karar verir: olcekli ad
// ekrana tasiyorsa yalniz bugunku birinci geciste yer alabilir (duragan goruntu degismez).
export function labelScale(container, doc = globalThis.document) {
  const body = doc && doc.body;
  if (!body || !container || typeof getComputedStyle !== 'function') return 1;
  if (body.classList.contains('zm-printing')) return 1;
  const v = Number.parseFloat(getComputedStyle(container).getPropertyValue(body.classList.contains('presenting') ? '--zm-ps' : '--zm-ls'));
  return Number.isFinite(v) && v > 0 ? Math.max(1, v) : 1;
}
