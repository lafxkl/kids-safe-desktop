const canvas = document.querySelector("#adoptCanvas");
const ctx = canvas.getContext("2d");
const storyText = document.querySelector("#storyText");
const loveText = document.querySelector("#loveText");
const careText = document.querySelector("#careText");
const nameInput = document.querySelector("#nameInput");
const catList = document.querySelector("#catList");
const certificateText = document.querySelector("#certificateText");
const feedBtn = document.querySelector("#feedBtn");
const washBtn = document.querySelector("#washBtn");
const playBtn = document.querySelector("#playBtn");
const petBtn = document.querySelector("#petBtn");
const adoptBtn = document.querySelector("#adoptBtn");

const cats = [
  { name: "汤圆", color: "#f28d55", ear: "#f6b6a0", note: "爱吃小鱼干" },
  { name: "豆包", color: "#8fb5d9", ear: "#c9dff2", note: "喜欢安静" },
  { name: "芝麻", color: "#4f4a45", ear: "#8a7d72", note: "跑得很快" }
];

let selected = 0;
let love = 0;
let care = 0;
let adopted = false;
let mood = "有点害羞";
let hearts = [];
let audioContext;
let audioReady = false;

function unlockAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  audioReady = true;
}

function tone(freq, duration, type = "sine", volume = 0.055, delay = 0, end = freq) {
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

function sound(name) {
  if (name === "care") {
    tone(640, 0.08, "triangle", 0.06, 0, 920);
    tone(920, 0.1, "triangle", 0.065, 0.1, 1180);
  }
  if (name === "adopt") {
    tone(520, 0.09, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.1);
    tone(1040, 0.2, "sine", 0.07, 0.25);
  }
}

function buildCatList() {
  catList.innerHTML = "";
  cats.forEach((cat, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cat-choice";
    button.classList.toggle("is-active", index === selected);
    button.innerHTML = `<strong>${cat.name}</strong><br><small>${cat.note}</small>`;
    button.addEventListener("click", () => {
      selected = index;
      love = 0;
      care = 0;
      adopted = false;
      mood = "有点害羞";
      nameInput.value = cat.name;
      certificateText.textContent = "亲密度达到 100 就能领养。";
      buildCatList();
      updateHud();
      draw();
    });
    catList.appendChild(button);
  });
}

function updateHud() {
  loveText.textContent = `亲密 ${love}`;
  careText.textContent = `照顾 ${care}`;
  storyText.textContent = `${nameInput.value || cats[selected].name}：${mood}`;
}

function addHearts(count = 6) {
  for (let i = 0; i < count; i += 1) {
    hearts.push({
      x: 310 + Math.random() * 120,
      y: 260 + Math.random() * 30,
      vy: -1.2 - Math.random() * 1.2,
      life: 58,
      color: ["#f56f9f", "#ff9f7a", "#f6c445"][Math.floor(Math.random() * 3)]
    });
  }
}

function careAction(type) {
  unlockAudio();
  if (adopted) {
    mood = "已经有家啦";
    updateHud();
    return;
  }

  const changes = {
    feed: ["吃饱啦", 18, 1],
    wash: ["变香香啦", 14, 1],
    play: ["玩得很开心", 20, 1],
    pet: ["舒服地眯起眼", 16, 1]
  };
  const [text, loveGain, careGain] = changes[type];
  love = Math.min(100, love + loveGain);
  care += careGain;
  mood = text;
  addHearts(type === "play" ? 10 : 6);
  sound("care");
  updateHud();
}

function adoptCat() {
  unlockAudio();
  const name = nameInput.value.trim() || cats[selected].name;
  if (love < 100) {
    mood = "还想再熟悉一下";
    certificateText.textContent = `还差 ${100 - love} 点亲密度，再照顾一下吧。`;
    updateHud();
    return;
  }

  adopted = true;
  mood = "终于有家啦";
  certificateText.textContent = `领养证书：${name} 成为你的小猫啦！请每天给它爱和陪伴。`;
  addHearts(18);
  sound("adopt");
  updateHud();
}

function drawRoom() {
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, "#d9f1ff");
  bg.addColorStop(0.55, "#fff8ee");
  bg.addColorStop(1, "#f7d9e3");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#f0c99d";
  ctx.fillRect(0, 408, canvas.width, 152);
  ctx.strokeStyle = "rgba(122,90,62,0.18)";
  for (let x = 0; x < canvas.width; x += 58) {
    ctx.beginPath();
    ctx.moveTo(x, 408);
    ctx.lineTo(x - 80, 560);
    ctx.stroke();
  }

  ctx.fillStyle = "#fffdf8";
  ctx.strokeStyle = "#c39167";
  ctx.lineWidth = 4;
  ctx.fillRect(74, 92, 158, 110);
  ctx.strokeRect(74, 92, 158, 110);
  ctx.fillStyle = "#8bd46f";
  ctx.fillRect(92, 120, 124, 64);

  ctx.fillStyle = "#d7f0e9";
  ctx.strokeStyle = "#8f6b48";
  ctx.beginPath();
  ctx.ellipse(520, 430, 150, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawCat() {
  const cat = cats[selected];
  ctx.save();
  ctx.translate(360, 314);

  ctx.fillStyle = "rgba(58, 40, 24, 0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 158, 142, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-112, -120, 126, 132);
  body.addColorStop(0, "#fff0bd");
  body.addColorStop(0.35, cat.color);
  body.addColorStop(1, "#7f4a3a");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-96, -54);
  ctx.lineTo(-62, -132);
  ctx.lineTo(-14, -70);
  ctx.lineTo(18, -70);
  ctx.lineTo(64, -132);
  ctx.lineTo(96, -52);
  ctx.quadraticCurveTo(132, 106, 0, 144);
  ctx.quadraticCurveTo(-132, 106, -96, -54);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = cat.ear;
  ctx.beginPath();
  ctx.moveTo(-62, -112);
  ctx.lineTo(-44, -70);
  ctx.lineTo(-76, -68);
  ctx.closePath();
  ctx.moveTo(64, -112);
  ctx.lineTo(46, -70);
  ctx.lineTo(78, -68);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#fff8ee";
  ctx.beginPath();
  ctx.ellipse(0, 44, 62, 44, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-38, -8, 10, 0, Math.PI * 2);
  ctx.arc(38, -8, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 16);
  ctx.lineTo(-10, 30);
  ctx.moveTo(0, 16);
  ctx.lineTo(12, 30);
  ctx.stroke();

  if (adopted) {
    ctx.fillStyle = "#f6c445";
    ctx.strokeStyle = "#815d14";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -146, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawHearts() {
  hearts.forEach((heart) => {
    ctx.globalAlpha = heart.life / 58;
    ctx.fillStyle = heart.color;
    ctx.beginPath();
    ctx.moveTo(heart.x, heart.y + 8);
    ctx.bezierCurveTo(heart.x - 24, heart.y - 8, heart.x - 10, heart.y - 28, heart.x, heart.y - 14);
    ctx.bezierCurveTo(heart.x + 10, heart.y - 28, heart.x + 24, heart.y - 8, heart.x, heart.y + 8);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

function update() {
  hearts.forEach((heart) => {
    heart.y += heart.vy;
    heart.life -= 1;
  });
  hearts = hearts.filter((heart) => heart.life > 0);
}

function draw() {
  drawRoom();
  drawCat();
  drawHearts();
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

nameInput.addEventListener("input", updateHud);
feedBtn.addEventListener("click", () => careAction("feed"));
washBtn.addEventListener("click", () => careAction("wash"));
playBtn.addEventListener("click", () => careAction("play"));
petBtn.addEventListener("click", () => careAction("pet"));
adoptBtn.addEventListener("click", adoptCat);
window.addEventListener("pointerdown", unlockAudio, { once: true });

buildCatList();
updateHud();
loop();
