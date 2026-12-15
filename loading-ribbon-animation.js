(() => {
  "use strict";

  const palette = [
    [42, 224, 255],
    [76, 132, 255],
    [154, 88, 255],
    [242, 66, 152],
    [255, 134, 78],
    [116, 232, 168],
  ];
  const streams = Array.from({length:84}, (_,index) => {
    const wide = index < 36;
    const localIndex = wide ? index : index - 36;
    const direction = index % 2 === 0 ? 1 : -1;
    return {
      wide,
      rgb:palette[index % palette.length],
      f1:(wide ? 0.42 + (localIndex % 5) * 0.13 : 0.58 + (localIndex % 9) * 0.11) * direction,
      f2:(wide ? 0.71 + (localIndex % 7) * 0.1 : 0.5 + (localIndex % 7) * 0.13) * -direction,
      p1:index * (wide ? 1.17 : 0.79),
      p2:index * (wide ? 2.09 : 1.47),
      lifePhase:index * (wide ? 0.89 : 1.13),
      span:wide ? 0.2 + (localIndex % 4) * 0.05 : 0.15 + (localIndex % 5) * 0.048,
      curl:wide ? 0.58 + (localIndex % 5) * 0.15 : 0.64 + (localIndex % 6) * 0.14,
      halfWidth:wide ? 12 + (localIndex % 4) * 4.5 : 5 + (localIndex % 4) * 2.6,
      waveFrequency:wide ? 2 + (localIndex % 3) * 0.7 : 2.4 + (localIndex % 3) * 0.85,
    };
  });

  function drawRibbon(context, points, width, time, phase, rgb, alpha, blur) {
    const left = [];
    const right = [];
    for (let index = 0; index < points.length; index++) {
      const portion = index / (points.length - 1);
      const previous = points[Math.max(0,index - 1)];
      const next = points[Math.min(points.length - 1,index + 1)];
      const dx = next[0] - previous[0];
      const dy = next[1] - previous[1];
      const length = Math.hypot(dx,dy) || 1;
      const normalX = -dy / length;
      const normalY = dx / length;
      const envelope = Math.pow(Math.sin(portion * Math.PI),0.85);
      const swim = 0.4 + 0.6 * (
        0.5 + 0.5 * Math.sin(portion * Math.PI * 2.8 - time * 3.2 + phase)
      );
      const halfWidth = width * envelope * swim;
      left.push([
        points[index][0] + normalX * halfWidth,
        points[index][1] + normalY * halfWidth,
      ]);
      right.push([
        points[index][0] - normalX * halfWidth,
        points[index][1] - normalY * halfWidth,
      ]);
    }
    const [red,green,blue] = rgb;
    const gradient = context.createLinearGradient(
      points[0][0],points[0][1],points[points.length - 1][0],points[points.length - 1][1]
    );
    gradient.addColorStop(0,`rgba(${red},${green},${blue},0)`);
    gradient.addColorStop(0.25,`rgba(${red},${green},${blue},${alpha * 0.7})`);
    gradient.addColorStop(
      0.5,
      `rgba(${Math.min(255,red + 24)},${Math.min(255,green + 24)},${Math.min(255,blue + 24)},${alpha})`
    );
    gradient.addColorStop(0.78,`rgba(${red},${green},${blue},${alpha * 0.65})`);
    gradient.addColorStop(1,`rgba(${red},${green},${blue},0)`);
    context.beginPath();
    context.moveTo(left[0][0],left[0][1]);
    for (let index = 1; index < left.length; index++) {
      context.lineTo(left[index][0],left[index][1]);
    }
    for (let index = right.length - 1; index >= 0; index--) {
      context.lineTo(right[index][0],right[index][1]);
    }
    context.closePath();
    context.fillStyle = gradient;
    context.shadowColor = `rgba(${red},${green},${blue},${Math.min(0.75,alpha * 0.65)})`;
    context.shadowBlur = blur;
    context.fill();
    context.shadowBlur = 0;
  }

  function drawFrame(context, canvas, streams, time, energy) {
    const width = canvas.width;
    const height = canvas.height;
    const centerX = width * 0.5;
    const centerY = height * 0.5;
    const maxRadius = Math.min(width,height) * 0.34;
    context.clearRect(0,0,width,height);
    context.globalCompositeOperation = "lighter";

    streams.forEach(stream => {
      const life = Math.pow(
        0.5 + 0.5 * Math.sin(time * (0.7 + (stream.p1 % 4) * 0.13) + stream.lifePhase),
        1.2
      );
      if (life < 0.035) return;
      const start = time * stream.f1 + stream.p1;
      const segments = stream.wide ? 26 : 18;
      const points = [];
      for (let step = 0; step <= segments; step++) {
        const portion = step / segments;
        const angle = start + (portion - 0.5) * (1.7 + energy * 1.2);
        const wave = time * stream.f2 + stream.p2 + portion * 2.3;
        const radiusX = maxRadius * (
          stream.span + 0.25 * Math.sin(wave) + energy * 0.25
        );
        const radiusY = maxRadius * (
          stream.span * 0.9 + 0.23 * Math.cos(angle * 1.25) + energy * 0.22
        );
        points.push([
          centerX + Math.cos(angle) * radiusX
            + Math.sin(wave * 1.4) * maxRadius * (0.1 + energy * 0.12),
          centerY + Math.sin(angle * stream.curl + wave * 0.45) * radiusY,
        ]);
      }
      const alpha = Math.min(0.76,0.2 + life * 0.25 + energy * 0.45);
      drawRibbon(
        context,
        points,
        stream.halfWidth * (0.72 + life * 0.32 + energy * 0.55),
        time,
        stream.p2,
        stream.rgb,
        alpha,
        stream.wide ? 5 : 0
      );
    });

    context.globalCompositeOperation = "source-over";
  }

  function ribbonWorkerMain() {
    let canvas = null;
    let context = null;
    let frameInterval = 1000 / 30;
    let energy = 0.6;
    let targetEnergy = energy;
    let lastFrameAt = 0;
    let timerId = 0;
    let running = false;
    let stopped = false;

    const draw = () => {
      if (stopped || !running) return;
      const timestamp = performance.now();
      if (timestamp - lastFrameAt >= frameInterval) {
        lastFrameAt = timestamp;
        energy += (targetEnergy - energy) * 0.12;
        drawFrame(context, canvas, streams, timestamp * 0.001, energy);
      }
      timerId = setTimeout(draw, frameInterval);
    };
    const start = () => {
      if (stopped || running || !context) return;
      running = true;
      draw();
    };

    self.addEventListener("message", event => {
      const {type} = event.data || {};
      if (type === "start") {
        canvas = event.data.canvas;
        context = canvas.getContext("2d", {alpha:true, desynchronized:true});
        if (!context) throw new Error("Pracovník animace nemůže vykreslit plátno.");
        frameInterval = event.data.frameInterval;
        start();
      } else if (type === "progress") {
        targetEnergy = event.data.energy;
      } else if (type === "pause") {
        running = false;
        clearTimeout(timerId);
      } else if (type === "resume") {
        start();
      } else if (type === "stop") {
        stopped = true;
        running = false;
        clearTimeout(timerId);
        context?.clearRect(0,0,canvas.width,canvas.height);
        self.close();
      }
    });
  }

  function createWorkerRenderer(canvas, frameInterval) {
    if (typeof Worker !== "function" || typeof Blob !== "function"
      || typeof URL.createObjectURL !== "function"
      || typeof canvas.transferControlToOffscreen !== "function") return null;

    const source = [
      `"use strict"; const streams=${JSON.stringify(streams)};`,
      `const drawRibbon=${drawRibbon.toString()};`,
      `const drawFrame=${drawFrame.toString()};`,
      `(${ribbonWorkerMain.toString()})();`,
    ].join("\n");
    const workerUrl = URL.createObjectURL(new Blob([source], {type:"text/javascript"}));
    let worker;
    let offscreen;
    try {
      worker = new Worker(workerUrl);
      offscreen = canvas.transferControlToOffscreen();
      worker.addEventListener("error", event => {
        console.error("Pracovník animace načítání selhal.", event.message);
      });
      worker.postMessage({
        type:"start",
        canvas:offscreen,
        frameInterval,
      }, [offscreen]);
    } catch (error) {
      worker?.terminate();
      URL.revokeObjectURL(workerUrl);
      if (offscreen) {
        console.error("Animaci načítání se nepodařilo spustit v pracovním vlákně.", error);
        throw error;
      }
      console.error("Pracovní vlákno animace není dostupné; používá se vykreslení stránky.", error);
      return null;
    }

    return {
      setProgress(energy) {
        worker.postMessage({type:"progress", energy});
      },
      start() {
        worker.postMessage({type:"resume"});
      },
      pause() {
        worker.postMessage({type:"pause"});
      },
      stop() {
        worker.postMessage({type:"stop"});
        worker.terminate();
        URL.revokeObjectURL(workerUrl);
      },
    };
  }

  window.createLoadingRibbonAnimation = (canvas, container) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError("Plátno načítací animace nebylo nalezeno.");
    }
    const wrap = canvas.parentElement;
    const resize = () => {
      if (!wrap || !container) return;
      const bounds = container.getBoundingClientRect();
      const size = Math.min(bounds.width,bounds.height) * 0.75;
      wrap.style.width = `${Math.min(size,810)}px`;
      wrap.style.height = `${Math.min(size,810)}px`;
      // Rozostření podle velikosti, jinak by v malém náhledu logo splynulo s pozadím.
      wrap.style.setProperty("--orb-blur",`${Math.min(28,size * 0.035).toFixed(1)}px`);
    };

    let frameId = 0;
    let stopped = false;
    let disposed = false;
    let lastFrameAt = 0;
    let energy = 0.6;
    let targetEnergy = energy;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frameInterval = reducedMotion ? 1000 / 12 : 1000 / 30;
    const workerRenderer = createWorkerRenderer(canvas, frameInterval);
    const context = workerRenderer
      ? null
      : canvas.getContext("2d", {alpha:true, desynchronized:true});
    if (!workerRenderer && !context) {
      throw new Error("Plátno načítací animace nelze vykreslit.");
    }
    const resizeObserver = container && typeof ResizeObserver === "function"
      ? new ResizeObserver(resize)
      : null;
    if (resizeObserver) resizeObserver.observe(container);
    else window.addEventListener("resize",resize);
    resize();

    const setProgress = progress => {
      const receivedBytes = Math.max(0,Number(progress?.receivedBytes) || 0);
      const totalBytes = Math.max(0,Number(progress?.totalBytes) || 0);
      const completedTiles = Math.max(0,Number(progress?.completedTiles) || 0);
      const tileCount = Math.max(0,Number(progress?.tileCount) || 0);
      const fraction = totalBytes > 0
        ? Math.min(1,receivedBytes / totalBytes)
        : 1 - Math.exp(-receivedBytes / 1100000);
      const completion = tileCount > 0 ? completedTiles / tileCount : 0;
      targetEnergy = Math.min(1,0.5 + fraction * 0.35 + completion * 0.15);
      workerRenderer?.setProgress(targetEnergy);
    };

    if (workerRenderer) {
      return {
        setProgress,
        start() {
          workerRenderer.start();
        },
        pause() {
          workerRenderer.pause();
        },
        stop() {
          stopped = true;
          resizeObserver?.disconnect();
          if (!resizeObserver) window.removeEventListener("resize",resize);
          workerRenderer.stop();
        },
      };
    }

    const draw = timestamp => {
      if (stopped || disposed) return;
      frameId = window.requestAnimationFrame(draw);
      if (timestamp - lastFrameAt < frameInterval) return;
      lastFrameAt = timestamp;
      energy += (targetEnergy - energy) * 0.12;
      drawFrame(context, canvas, streams, timestamp * 0.001, energy);
    };

    frameId = window.requestAnimationFrame(draw);
    return {
      setProgress,
      start() {
        if (disposed || !stopped) return;
        stopped = false;
        frameId = window.requestAnimationFrame(draw);
      },
      pause() {
        if (stopped || disposed) return;
        stopped = true;
        window.cancelAnimationFrame(frameId);
      },
      stop() {
        disposed = true;
        stopped = true;
        window.cancelAnimationFrame(frameId);
        resizeObserver?.disconnect();
        if (!resizeObserver) window.removeEventListener("resize",resize);
        context.clearRect(0,0,canvas.width,canvas.height);
      },
    };
  };
})();
