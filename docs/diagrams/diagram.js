// Shows one screenshot or recording of the app in a composition root and returns its GSAP timeline:
// the picture appears first, then each area is outlined and its label glows in.
// Adapted from the Analytica README diagrams.
// Save one as GIF (from docs/):
//   npx hyperframes@0.8.166 render . -c diagrams/screens/home.html --format png-sequence --output diagrams/frames/home
//   ffmpeg -framerate 30 -start_number 181 -i diagrams/frames/home/frame_%06d.png -framerate 30 -t 6 -i diagrams/frames/home/frame_%06d.png -filter_complex "[0][1]concat,format=rgb24,fps=15,split[a][b];[a]palettegen=max_colors=256:stats_mode=full:reserve_transparent=0[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" -loop 0 diagrams/renders/home.gif
// The last two seconds (frame 181 on) come first, so a GIF that does not play shows the finished picture, not an empty card.
window.LiveDocsDiagram = (function () {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const BLUE = "#417bff";
  const GLOW_ON = "drop-shadow(0 0 10px rgba(65, 123, 255, 0.95))";
  const GLOW_OFF = "drop-shadow(0 0 0px rgba(65, 123, 255, 0))";

  function el(tag, attrs, parent, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function html(parent, className, style, inner) {
    const div = document.createElement("div");
    div.className = className;
    Object.assign(div.style, style);
    div.innerHTML = inner;
    parent.appendChild(div);
    return div;
  }

  // public/assets/icons/livedocs-icon.svg
  const LOGO = `<svg viewBox="0 0 48 48">
    <rect width="48" height="48" rx="12" fill="#3371FF"/>
    <rect x="11" y="10" width="5.5" height="28" rx="2.75" fill="#fff"/>
    <rect x="11" y="32.5" width="26" height="5.5" rx="2.75" fill="#fff"/>
    <rect x="21" y="11" width="16" height="4" rx="2" fill="#A9C1FF"/>
    <rect x="21" y="19.5" width="9" height="4" rx="2" fill="#A9C1FF"/>
    <rect x="32.5" y="16.5" width="3" height="10" rx="1.5" fill="#FFB547"/></svg>`;

  /** Background, logo + title, footer, and the SVG layer the outlines are drawn on. */
  function frame(root, title) {
    root.classList.add("scene");
    const header = html(root, "header", {}, `${LOGO}<h1>${title}</h1>`);
    const footer = html(root, "footer", {}, "coeditflow.vercel.app");
    const svg = el("svg", { class: "outlines", viewBox: "0 0 1600 1150" }, root);
    const defs = el("defs", {}, svg);
    const glow = el("filter", { id: "glow", x: "-200%", y: "-200%", width: "500%", height: "500%" }, defs);
    el("feGaussianBlur", { stdDeviation: "5", result: "blur" }, glow);
    const merge = el("feMerge", {}, glow);
    el("feMergeNode", { in: "blur" }, merge);
    el("feMergeNode", { in: "SourceGraphic" }, merge);
    const tl = gsap.timeline({ paused: true });
    tl.fromTo([header, footer], { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 0);
    return { svg, tl };
  }

  /** Fade an element in with a glow that settles. */
  function glowIn(f, targets, at) {
    f.tl.fromTo(targets, { opacity: 0, y: 6, filter: GLOW_ON }, { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" }, at);
    f.tl.to(targets, { filter: GLOW_OFF, duration: 0.7, ease: "power1.out" }, at + 0.35);
  }

  /**
   * A 1600×1000 app screenshot (src), or a <video> of the page, shown at 80% in a card; then each callout
   * outlines one area (given in screenshot pixels) and a label glows in at (lx, ly), also in
   * screenshot pixels. They come one second after another, or each at its own time (at).
   */
  function screen(root, title, { src, alt, video, callouts }) {
    const f = frame(root, title);
    const X = 160, Y = 175, S = 0.8;
    const card = html(root, "shot", { left: `${X}px`, top: `${Y}px` }, video ? "" : `<img src="${src}" alt="${alt}" />`);
    if (video) card.append(video);
    root.appendChild(f.svg); // outlines draw above the card
    f.tl.fromTo(card, { opacity: 0, y: 30, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.7, ease: "power2.out" }, 0.4);

    callouts.forEach((c, i) => {
      const t = c.at ?? 1.7 + i;
      const ring = el("rect", {
        x: X + c.x * S, y: Y + c.y * S, width: c.w * S, height: c.h * S, rx: 12,
        fill: "none", stroke: BLUE, "stroke-width": 3.5, filter: "url(#glow)",
      }, f.svg);
      const len = 2 * (c.w + c.h) * S;
      ring.setAttribute("stroke-dasharray", `${len} ${len}`);
      f.tl.fromTo(ring, { attr: { "stroke-dashoffset": len } }, { attr: { "stroke-dashoffset": 0 }, duration: 0.6, ease: "power1.inOut" }, t);
      const label = html(root, "callout", { left: `${X + c.lx * S}px`, top: `${Y + c.ly * S}px` }, c.label);
      glowIn(f, label, t + 0.4);
    });
    const total = Number(root.dataset.duration);
    f.tl.to({}, { duration: Math.max(0, total - f.tl.duration()) });
    return f.tl;
  }

  return { screen };
})();
