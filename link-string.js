/* Provázek mezi odkazem a položkou, na kterou vede.
 *
 * Po kliknutí se od odkazu natáhne čárkovaná klikatá čára k cílové kartě, pohled
 * dojede za ní a karta se pomalu otevře. Po zavření karty se provázek stáhne
 * a vrátí pohled k odkazu. Souřadnice se počítají každý snímek, protože obě
 * strany leží v seznamech, které se samy posouvají i překreslují.
 */
(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const STRETCH_MS = 1500;
  const OPEN_MS = 1300;
  const CLOSE_MS = 650;
  const PULL_MS = 1300;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ease = (value) => value < .5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
  const mix = (from, to, share) => from + (to - from) * share;
  const limit = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
  let active = null;

  /** Plynulý průběh od 0 do 1; skončí dřív, když provázek mezitím zmizí. */
  function run(string, duration, step) {
    return new Promise((resolve) => {
      if (still.matches) {
        step(1);
        resolve();
        return;
      }
      const start = performance.now();
      const frame = (now) => {
        if (active !== string) {
          resolve();
          return;
        }
        const share = limit((now - start) / duration, 0, 1);
        step(ease(share));
        if (share < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  /** Místo, kde je provázek přivázaný; v posunutém seznamu se drží jeho okraje. */
  function anchor(element, inset) {
    const visible = element.getClientRects().length ? element
      : element.closest(".requirement-card")?.querySelector("summary") || element;
    const rect = visible.getBoundingClientRect();
    const list = visible.closest(".requirement-list")?.getBoundingClientRect();
    const middle = rect.top + Math.min(rect.height, 44) / 2;
    return { x: rect.left + inset, y: list ? limit(middle, list.top, list.bottom) : middle };
  }

  function draw(string, now) {
    const link = string.getLink();
    const card = string.getCard();
    if (!link || !card) return false;
    const from = anchor(link, -5);
    const to = anchor(card.querySelector("summary") || card, 0);
    // Prohnutí do mezery vedle seznamu, aby čára nevedla přes text.
    const lane = Math.max(7, Math.min(from.x, to.x) - 22);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const count = Math.round(limit(distance / 7, 30, 220));
    const waves = limit(distance / 130, 1.5, 9);
    const points = [];
    for (let index = 0; index <= count; index += 1) {
      const t = index / count * string.progress;
      const rest = 1 - t;
      const [first, second, third, fourth] = [rest ** 3, 3 * rest ** 2 * t, 3 * rest * t * t, t ** 3];
      const sway = 8 * Math.sin(Math.PI * t)
        * Math.sin(t * waves * 2 * Math.PI + (still.matches ? 0 : now / 900));
      points.push([
        first * from.x + (second + third) * lane + fourth * to.x + sway,
        first * from.y + second * mix(from.y, to.y, .15) + third * mix(from.y, to.y, .85) + fourth * to.y
      ]);
    }
    string.path.setAttribute("d",
      `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`);
    string.path.style.strokeDashoffset = still.matches ? "0" : String(-now / 45 % 16);
    [[from.x, from.y], points.at(-1)].forEach(([x, y], index) => {
      string.knots[index].setAttribute("cx", x);
      string.knots[index].setAttribute("cy", y);
    });
    return true;
  }

  function dismiss(string) {
    string.svg.remove();
    if (active === string) active = null;
  }

  function loop(string) {
    const frame = (now) => {
      if (active !== string) return;
      const isCut = string.phase === "open" && !string.getCard()?.open;
      if (isCut || !draw(string, now)) {
        dismiss(string);
        return;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Posune seznam i stránku tak, aby prvek plynule dojel na danou výšku okna. */
  function glide(string, getElement, targetTop, listTop, duration) {
    const list = getElement()?.closest(".requirement-list");
    const listStart = list?.scrollTop ?? 0;
    const start = getElement()?.getBoundingClientRect().top ?? targetTop;
    string.isGliding = true;
    return run(string, duration, (share) => {
      const element = getElement();
      if (!string.isGliding || !element) return;
      if (list) list.scrollTop = mix(listStart, listTop, share);
      window.scrollBy({ top: element.getBoundingClientRect().top - mix(start, targetTop, share),
        behavior: "instant" });
    });
  }

  async function animateBody(card, duration, isOpening) {
    const body = card.querySelector(".requirement-body");
    if (!body || still.matches) return;
    const frames = [{ height: "0px", paddingBottom: "0px", opacity: 0 },
      { height: `${body.offsetHeight}px`, paddingBottom: getComputedStyle(body).paddingBottom, opacity: 1 }];
    body.style.overflow = "hidden";
    const animation = body.animate(isOpening ? frames : frames.reverse(),
      { duration, easing: "cubic-bezier(.3, .6, .25, 1)", fill: isOpening ? "none" : "forwards" });
    await animation.finished.catch(() => {});
    body.style.overflow = "";
    if (!isOpening) {
      card.open = false;
      animation.cancel();
    }
  }

  async function open({ getLink, getCard, onReturn }) {
    if (active) dismiss(active);
    const link = getLink();
    const card = getCard();
    if (!link || !card) return;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "link-string");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    const knots = [0, 1].map(() => {
      const knot = document.createElementNS(SVG, "circle");
      knot.setAttribute("r", "4");
      return knot;
    });
    svg.append(path, ...knots);
    document.body.append(svg);
    const string = { getLink, getCard, onReturn, svg, path, knots, progress: 0, phase: "stretch",
      linkTop: link.getBoundingClientRect().top,
      linkListTop: link.closest(".requirement-list")?.scrollTop ?? 0 };
    active = string;
    loop(string);
    const list = card.closest(".requirement-list");
    const listTop = list ? Math.max(0, list.scrollTop + card.getBoundingClientRect().top
      - list.getBoundingClientRect().top - 16) : 0;
    await Promise.all([
      run(string, STRETCH_MS, (share) => { string.progress = share; }),
      glide(string, getCard, Math.min(170, window.innerHeight * .2), listTop, STRETCH_MS)
    ]);
    if (active !== string) return;
    const target = getCard();
    if (!target) {
      dismiss(string);
      return;
    }
    const wasOpen = target.open;
    target.open = true;
    string.phase = "open";
    target.querySelector("summary")?.focus({ preventScroll: true });
    if (!wasOpen) await animateBody(target, OPEN_MS, true);
  }

  async function pullBack(string) {
    if (string.phase !== "open") return;
    string.phase = "return";
    const card = string.getCard();
    if (card) {
      await animateBody(card, CLOSE_MS, false);
      card.open = false;
    }
    if (active !== string) return;
    await Promise.all([
      run(string, PULL_MS, (share) => { string.progress = 1 - share; }),
      glide(string, string.getLink, string.linkTop, string.linkListTop, PULL_MS)
    ]);
    if (active !== string) return;
    string.getLink()?.focus({ preventScroll: true });
    dismiss(string);
    string.onReturn?.();
  }

  document.addEventListener("click", (event) => {
    const summary = event.target.closest?.("summary");
    if (!active || !summary || event.target.closest("button, a, input, label")) return;
    if (summary.parentElement !== active.getCard()) return;
    event.preventDefault();
    pullBack(active);
  }, true);
  // Když člověk posouvá sám, pohled se mu nepřetahuje.
  for (const type of ["wheel", "touchstart"]) {
    window.addEventListener(type, () => { if (active) active.isGliding = false; }, { passive: true });
  }

  window.LinkString = { open };
})();
