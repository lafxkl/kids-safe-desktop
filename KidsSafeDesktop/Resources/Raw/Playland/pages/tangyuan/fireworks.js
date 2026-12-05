const canvas = document.querySelector("#fireworksCanvas");
const ctx = canvas.getContext("2d");
const tipText = document.querySelector("#tipText");
const starText = document.querySelector("#starText");
const showText = document.querySelector("#showText");
const showBtn = document.querySelector("#showBtn");
const randomBtn = document.querySelector("#randomBtn");
const clearBtn = document.querySelector("#clearBtn");
const shapeSelect = document.querySelector("#shapeSelect");
const colorSelect = document.querySelector("#colorSelect");

let particles = [];
let rockets = [];
let stars = 0;
let showMode = false;
let showTimer = 0;
let cheer = 0;
let audioContext;
let audioReady = false;

const people = [
  { x: 72, y: 396, color: "#f56f9f", pose: 0 },
  { x: 138, y: 392, color: "#5ac8fa", pose: 1 },
  { x: 212, y: 398, color: "#f6c445", pose: 2 },
  { x: 388, y: 394, color: "#66e38f", pose: 1 },
  { x: 458, y: 398, color: "#b388ff", pose: 0 },
  { x: 574, y: 392, color: "#ff9f7a", pose: 2 },
  { x: 690, y: 398, color: "#90e0ef", pose: 0 },
  { x: 832, y: 394, color: "#ffd1dc", pose: 1 },
  { x: 882, y: 412, color: "#95d99c", pose: 2 }
];

const palettes = {
  rainbow: ["#ff5f6d", "#ffc371", "#f9f871", "#66e38f", "#5ac8fa", "#b388ff"],
  gold: ["#fff0a8", "#f6c445", "#ff9f1c", "#ffd166"],
  pink: ["#ffd1dc", "#ff8fab", "#f56f9f", "#e84d8a"],
  blue: ["#caf0f8", "#90e0ef", "#5ac8fa", "#4361ee"],
  green: ["#d8f3dc", "#95d99c", "#52b788", "#2d6a4f"]
};

function unlockAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  audioReady = true;
}

function tone(freq, duration, type = "sine", volume = 0.05, delay = 0, end = freq) {
  if (!audioReady || !audioContext) return;
  const start = audioContext.currentTime + delay;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(end, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(audioContext.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function soundLaunch() {
  tone(180, 0.18, "sawtooth", 0.035, 0, 360);
}

function soundBoom() {
  tone(110, 0.16, "triangle", 0.055, 0, 70);
  tone(620, 0.08, "sine", 0.04, 0.03, 940);
}

function updateHud() {
  starText.textContent = `星星 ${stars}`;
  showText.textContent = `烟花秀 ${showMode ? "开启" : "关闭"}`;
}

function randomColor(paletteName = colorSelect.value) {
  const palette = palettes[paletteName];
  return palette[Math.floor(Math.random() * palette.length)];
}

function launchFirework(x, y, shape = shapeSelect.value, palette = colorSelect.value) {
  unlockAudio();
  rockets.push({
    x,
    y: canvas.height - 112,
    targetY: y,
    vx: (Math.random() - 0.5) * 1.2,
    vy: -7.5 - Math.random() * 2,
    shape,
    palette,
    color: randomColor(palette)
  });
  soundLaunch();
  tipText.textContent = "烟花升空啦";
}

function makeParticle(x, y, angle, speed, color, life = 70) {
  particles.push({
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    color,
    life,
    maxLife: life,
    size: 2 + Math.random() * 2.5
  });
}

function explode(rocket) {
  const count = rocket.shape === "ring" ? 96 : 78;
  const palette = palettes[rocket.palette];

  if (rocket.shape === "heart") {
    for (let i = 0; i < 95; i += 1) {
      const t = (Math.PI * 2 * i) / 95;
      const hx = 16 * Math.sin(t) ** 3;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const angle = Math.atan2(hy, hx);
      const speed = Math.hypot(hx, hy) * 0.18;
      makeParticle(rocket.x, rocket.y, angle, speed, palette[i % palette.length], 86);
    }
  } else if (rocket.shape === "star") {
    for (let i = 0; i < 90; i += 1) {
      const point = i % 10;
      const angle = -Math.PI / 2 + point * Math.PI / 5 + (Math.random() - 0.5) * 0.18;
      const speed = (point % 2 === 0 ? 5.4 : 2.8) + Math.random() * 1.4;
      makeParticle(rocket.x, rocket.y, angle, speed, palette[i % palette.length], 78);
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count;
      const speed = rocket.shape === "ring" ? 4.4 + Math.random() * 0.5 : 1.8 + Math.random() * 5.2;
      makeParticle(rocket.x, rocket.y, angle, speed, palette[i % palette.length], 74);
    }
  }

  for (let i = 0; i < 18; i += 1) {
    makeParticle(rocket.x, rocket.y, Math.random() * Math.PI * 2, Math.random() * 2.2, "#fff8d8", 38);
  }

  stars += 1;
  cheer = 48;
  updateHud();
  soundBoom();
}

function drawTown() {
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#07111f");
  sky.addColorStop(0.55, "#17284b");
  sky.addColorStop(1, "#29223c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (const star of [
    [90, 65], [170, 110], [310, 58], [430, 132], [610, 74], [780, 120], [880, 58], [530, 42]
  ]) {
    ctx.beginPath();
    ctx.arc(star[0], star[1], 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#0e1727";
  ctx.fillRect(0, 368, canvas.width, 100);

  const houses = [
    { x: 34, y: 318, w: 94, h: 86, c: "#263650" },
    { x: 122, y: 292, w: 110, h: 112, c: "#31425f" },
    { x: 244, y: 334, w: 84, h: 70, c: "#27364f" },
    { x: 352, y: 302, w: 118, h: 102, c: "#30415d" },
    { x: 512, y: 322, w: 92, h: 82, c: "#263650" },
    { x: 632, y: 286, w: 118, h: 118, c: "#344766" },
    { x: 780, y: 330, w: 112, h: 74, c: "#2a3954" }
  ];

  houses.forEach((house, index) => {
    ctx.fillStyle = house.c;
    ctx.fillRect(house.x, house.y, house.w, house.h);
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.moveTo(house.x - 8, house.y);
    ctx.lineTo(house.x + house.w / 2, house.y - 42);
    ctx.lineTo(house.x + house.w + 8, house.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = index % 2 === 0 ? "#ffd166" : "#f6c445";
    for (let wx = house.x + 18; wx < house.x + house.w - 18; wx += 34) {
      for (let wy = house.y + 20; wy < house.y + house.h - 16; wy += 30) {
        ctx.fillRect(wx, wy, 14, 14);
      }
    }
  });

  const water = ctx.createLinearGradient(0, 404, 0, canvas.height);
  water.addColorStop(0, "#1e3a5f");
  water.addColorStop(1, "#09111f");
  ctx.fillStyle = water;
  ctx.fillRect(0, 404, canvas.width, canvas.height - 404);
  ctx.fillStyle = "rgba(255, 209, 102, 0.18)";
  for (let y = 430; y < canvas.height; y += 26) {
    ctx.fillRect(40 + (y % 52), y, 820, 3);
  }
}

function drawPeople() {
  people.forEach((person, index) => {
    const wave = Math.sin(Date.now() / 180 + index) * 2;
    const happyLift = cheer > 0 ? Math.sin(cheer / 5 + index) * 5 : 0;
    const x = person.x;
    const y = person.y + wave - Math.max(0, happyLift);

    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(0, 31, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-5, 18);
    ctx.lineTo(-10, 30);
    ctx.moveTo(5, 18);
    ctx.lineTo(10, 30);

    if (person.pose === 0 || cheer > 0) {
      ctx.moveTo(-10, 8);
      ctx.lineTo(-20, -2 - Math.max(0, happyLift));
      ctx.moveTo(10, 8);
      ctx.lineTo(20, -2 - Math.max(0, happyLift));
    } else if (person.pose === 1) {
      ctx.moveTo(-10, 8);
      ctx.lineTo(-18, 16);
      ctx.moveTo(10, 8);
      ctx.lineTo(18, 4 + wave);
    } else {
      ctx.moveTo(-10, 8);
      ctx.lineTo(-16, 16);
      ctx.moveTo(10, 8);
      ctx.lineTo(16, 16);
    }
    ctx.stroke();

    const shirt = ctx.createLinearGradient(-10, 4, 12, 24);
    shirt.addColorStop(0, "#fff0bd");
    shirt.addColorStop(0.35, person.color);
    shirt.addColorStop(1, "#263650");
    ctx.fillStyle = shirt;
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-12, 3, 24, 20, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f1c49a";
    ctx.strokeStyle = "#111827";
    ctx.beginPath();
    ctx.arc(0, -6, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.arc(-3, -8, 1.4, 0, Math.PI * 2);
    ctx.arc(4, -8, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(1, -4, 4, 0.15, Math.PI - 0.15);
    ctx.stroke();

    ctx.restore();
  });
}

function update() {
  showTimer -= 1;
  if (showMode && showTimer <= 0) {
    const x = 120 + Math.random() * (canvas.width - 240);
    const y = 70 + Math.random() * 220;
    const shapes = ["circle", "heart", "star", "ring"];
    const palettes = ["rainbow", "gold", "pink", "blue", "green"];
    launchFirework(x, y, shapes[Math.floor(Math.random() * shapes.length)], palettes[Math.floor(Math.random() * palettes.length)]);
    showTimer = 22 + Math.random() * 28;
  }

  rockets.forEach((rocket) => {
    rocket.x += rocket.vx;
    rocket.y += rocket.vy;
    rocket.vy += 0.08;
    if (rocket.y <= rocket.targetY || rocket.vy > -1) {
      rocket.dead = true;
      explode(rocket);
    }
  });
  rockets = rockets.filter((rocket) => !rocket.dead);

  particles.forEach((particle) => {
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += 0.045;
    particle.vx *= 0.99;
    particle.vy *= 0.99;
    particle.life -= 1;
  });
  particles = particles.filter((particle) => particle.life > 0);
  if (cheer > 0) cheer -= 1;
}

function drawFireworks() {
  rockets.forEach((rocket) => {
    ctx.strokeStyle = rocket.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(rocket.x, rocket.y + 18);
    ctx.lineTo(rocket.x, rocket.y);
    ctx.stroke();
    ctx.fillStyle = rocket.color;
    ctx.beginPath();
    ctx.arc(rocket.x, rocket.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });

  particles.forEach((particle) => {
    const alpha = particle.life / particle.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

function draw() {
  drawTown();
  drawPeople();
  drawFireworks();
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (canvas.width / rect.width),
    y: (event.clientY - rect.top) * (canvas.height / rect.height)
  };
}

canvas.addEventListener("pointerdown", (event) => {
  const point = canvasPoint(event);
  launchFirework(point.x, Math.max(48, Math.min(330, point.y)));
});

showBtn.addEventListener("click", () => {
  unlockAudio();
  showMode = !showMode;
  showTimer = 0;
  tipText.textContent = showMode ? "烟花秀开始！" : "烟花秀暂停";
  updateHud();
});

randomBtn.addEventListener("click", () => {
  unlockAudio();
  const shapes = ["circle", "heart", "star", "ring"];
  const paletteNames = Object.keys(palettes);
  launchFirework(
    100 + Math.random() * (canvas.width - 200),
    60 + Math.random() * 240,
    shapes[Math.floor(Math.random() * shapes.length)],
    paletteNames[Math.floor(Math.random() * paletteNames.length)]
  );
});

clearBtn.addEventListener("click", () => {
  rockets = [];
  particles = [];
  tipText.textContent = "夜空清空啦";
});

window.addEventListener("pointerdown", unlockAudio, { once: true });
updateHud();
loop();
