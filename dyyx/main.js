/*
  钓鱼游戏 - Canvas 2D
  操作：
  - 键盘：A/D 或 ←/→ 移动；空格放钩/收钩
  - 触控：左右拖动移动；下滑放钩，上滑收钩
*/

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const ui = {
  score: document.getElementById('score'),
  time: document.getElementById('time'),
  level: document.getElementById('level'),
  target: document.getElementById('target'),
  overlay: document.getElementById('overlay'),
  how: document.getElementById('how'),
  gameover: document.getElementById('gameover'),
  startBtn: document.getElementById('startBtn'),
  howBtn: document.getElementById('howBtn'),
  backBtn: document.getElementById('backBtn'),
  restartBtn: document.getElementById('restartBtn'),
  finalScore: document.getElementById('finalScore'),
  levelclear: document.getElementById('levelclear'),
  congrats: document.getElementById('congrats'),
  nextBtn: document.getElementById('nextBtn'),
  levelScore: document.getElementById('levelScore'),
  nextTarget: document.getElementById('nextTarget'),
  totalScore: document.getElementById('totalScore'),
  restartBtn2: document.getElementById('restartBtn2'),
  effectsBtn: null,
  levelfail: document.getElementById('levelfail'),
  retryBtn: document.getElementById('retryBtn'),
};

const GAME_CONFIG = {
  worldWidth: canvas.width,
  worldHeight: canvas.height,
  gravity: 0.02,
  seaLevelY: canvas.height * 0.32,
  gameDurationSec: 60,
  hookDownSpeed: 3.2,
  hookUpSpeed: 3.6,
  boatSpeed: 3.4,
  fishSpawnIntervalMs: 1200,
  maxFishes: 14,
  comboWindowMs: 2200,
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const rand = (min, max) => Math.random() * (max - min) + min;
const randInt = (min, max) => Math.floor(rand(min, max + 1));

class Input {
  constructor() {
    this.left = false;
    this.right = false;
    this.drop = false;
    this.touchId = null;
    this.lastTouch = null;
    this.bind();
  }
  bind() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') this.left = true;
      if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') this.right = true;
      if (e.key === 'ArrowDown') { this.drop = true; e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') this.left = false;
      if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') this.right = false;
      if (e.key === 'ArrowDown') { this.drop = false; e.preventDefault(); }
    });

    // 触控手势：左右移动；下滑放钩，上滑收钩
    canvas.addEventListener('touchstart', (e) => {
      if (this.touchId !== null) return;
      const t = e.changedTouches[0];
      this.touchId = t.identifier;
      this.lastTouch = { x: t.clientX, y: t.clientY };
    }, { passive: true });

    canvas.addEventListener('touchmove', (e) => {
      const t = [...e.changedTouches].find(t => t.identifier === this.touchId);
      if (!t || !this.lastTouch) return;
      const dx = t.clientX - this.lastTouch.x;
      const dy = t.clientY - this.lastTouch.y;
      this.left = dx < -6;
      this.right = dx > 6;
      this.drop = dy > 10; // 下滑
      if (dy < -12) this.drop = false; // 上滑收钩
      this.lastTouch = { x: t.clientX, y: t.clientY };
    }, { passive: true });

    canvas.addEventListener('touchend', (e) => {
      const ended = [...e.changedTouches].some(t => t.identifier === this.touchId);
      if (ended) {
        this.touchId = null;
        this.lastTouch = null;
        this.left = this.right = false;
        this.drop = false;
      }
    });
  }
}

class Boat {
  constructor(x) {
    this.x = x;
    this.y = GAME_CONFIG.seaLevelY - 20;
    this.width = 90;
    this.height = 24;
    this.ropeX = this.x + this.width * 0.52;
  }
  update(dt, input) {
    const speed = GAME_CONFIG.boatSpeed * (dt * 60);
    if (input.left) this.x -= speed;
    if (input.right) this.x += speed;
    this.x = clamp(this.x, 10, GAME_CONFIG.worldWidth - this.width - 10);
    this.ropeX = this.x + this.width * 0.52;
  }
  draw(ctx) {
    // 船体
    ctx.save();
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y);
    ctx.lineTo(this.x + this.width, this.y);
    ctx.lineTo(this.x + this.width - 12, this.y + this.height);
    ctx.lineTo(this.x + 12, this.y + this.height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 船舱
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(this.x + 16, this.y - 18, 36, 18);
    // 桅杆
    ctx.strokeStyle = '#ede9fe';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(this.ropeX, this.y - 22);
    ctx.lineTo(this.ropeX, this.y - 40);
    ctx.stroke();
    ctx.restore();
  }
}

class Hook {
  constructor(boat) {
    this.boat = boat;
    this.length = 8; // 当前线长（>0 在水下，<0 在水面上方）
    this.maxLength = GAME_CONFIG.worldHeight * 0.62;
    this.minLength = -40; // 允许把钩子拉出水面，确保鱼一直挂在钩上
    this.hookedFish = null;
  }
  get tip() {
    return { x: this.boat.ropeX, y: GAME_CONFIG.seaLevelY + this.length };
  }
  update(dt, input) {
    const downV = GAME_CONFIG.hookDownSpeed * (dt * 60);
    const upV = GAME_CONFIG.hookUpSpeed * (dt * 60);
    if (input.drop) {
      this.length = clamp(this.length + downV, this.minLength, this.maxLength);
    } else {
      this.length = clamp(this.length - upV, this.minLength, this.maxLength);
    }
    if (this.hookedFish) {
      this.hookedFish.x = this.tip.x;
      this.hookedFish.y = this.tip.y + 10;
      this.hookedFish.vx = 0;
      this.hookedFish.vy = -0.2; // 被带上来
      // 结算：钩尖被拉到甲板附近才算放到船上
      if (this.tip.y <= this.boat.y - 8) {
        const fish = this.hookedFish;
        this.hookedFish = null;
        return fish; // 捕获完成
      }
    }
    return null;
  }
  draw(ctx) {
    const tip = this.tip;
    ctx.save();
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(this.boat.ropeX, GAME_CONFIG.seaLevelY - 22);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    // 钩子
    ctx.strokeStyle = '#fcd34d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y + 6, 6, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
    ctx.restore();
  }
}

class Fish {
  constructor(type, x, y, dir) {
    this.type = type; // small | medium | big | fast
    this.x = x;
    this.y = y;
    this.dir = dir; // -1 左 -> 右：1
    const profile = Fish.PROFILES[type];
    this.width = profile.width;
    this.height = profile.height;
    this.value = profile.value;
    this.speed = profile.speed * (0.8 + Math.random() * 0.4);
    this.color = profile.color;
    this.vx = this.speed * this.dir;
    this.vy = Math.sin(Math.random() * Math.PI) * 0.4;
    this.jumping = false;
    this.jumpCooldown = 0;
    this.prevY = y;
  }
  static get PROFILES() {
    return {
      small:  { width: 28, height: 12, value: 10, speed: 1.8, color: '#a7f3d0' },
      medium: { width: 40, height: 16, value: 20, speed: 1.4, color: '#93c5fd' },
      fast:   { width: 26, height: 12, value: 25, speed: 2.4, color: '#f9a8d4' },
      big:    { width: 54, height: 22, value: 40, speed: 1.1, color: '#fde68a' },
    };
  }
  update(dt) {
    this.prevY = this.y;
    this.x += this.vx * (dt * 60);
    this.y += this.vy * (dt * 60);
    // 轻微上下摆动
    this.vy += Math.sin(performance.now() / 400 + this.x * 0.01) * 0.02;
    // 跳跃逻辑或水面限制
    if (Game.effects.jumpEnabled) {
      this.jumpCooldown -= dt;
      const nearSurface = this.y < GAME_CONFIG.seaLevelY + 30;
      if (!this.jumping && this.jumpCooldown <= 0 && nearSurface && Math.random() < 0.0025) {
        this.jumping = true;
        this.vy = -3.2 - Math.random() * 0.8; // 向上跃出
        this.jumpCooldown = 4 + Math.random() * 4;
      }
      if (this.jumping && this.y > GAME_CONFIG.seaLevelY + 26) {
        this.jumping = false; // 回到水下结束跳跃态
      }
    } else {
      // 边界：不允许超过水面
      const minY = GAME_CONFIG.seaLevelY + 24;
      if (this.y < minY) {
        this.y = minY;
        if (this.vy < 0) this.vy = Math.abs(this.vy) * 0.4; // 软弹回
      }
    }
  }
  offscreen() {
    return (this.dir < 0 && this.x < -80) || (this.dir > 0 && this.x > GAME_CONFIG.worldWidth + 80);
  }
  tryHook(hookTip) {
    const hx = hookTip.x, hy = hookTip.y;
    const withinX = hx > this.x - this.width * 0.6 && hx < this.x + this.width * 0.6;
    const withinY = hy > this.y - this.height * 0.6 && hy < this.y + this.height * 0.6;
    return withinX && withinY;
  }
  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(this.dir, 1);
    // 身体
    ctx.fillStyle = this.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.width * 0.46, this.height * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 尾巴
    ctx.beginPath();
    ctx.moveTo(-this.width * 0.46, 0);
    ctx.lineTo(-this.width * 0.7, -this.height * 0.3);
    ctx.lineTo(-this.width * 0.7, this.height * 0.3);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fill();
    // 眼睛
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(this.width * 0.22, -this.height * 0.08, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

class Particle {
  constructor(x, y, color) {
    this.x = x;
    this.y = y;
    this.vx = rand(-1.2, 1.2);
    this.vy = rand(-1.6, -0.4);
    this.life = 0.8;
    this.color = color;
  }
  update(dt) { this.life -= dt; this.x += this.vx * (dt * 60); this.y += this.vy * (dt * 60); this.vy += 0.04; }
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.max(this.life, 0);
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

class FloatText {
  constructor(x, y, text, color = '#fef08a') {
    this.x = x;
    this.y = y;
    this.text = text;
    this.color = color;
    this.life = 1.0;
  }
  update(dt) {
    this.life -= dt;
    this.y -= 28 * dt;
  }
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.max(this.life, 0);
    ctx.fillStyle = this.color;
    ctx.font = 'bold 20px Nunito, sans-serif';
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

class Game {
  constructor() {
    this.reset();
    this.bindUI();
  }
  reset() {
    this.input = new Input();
    this.boat = new Boat(GAME_CONFIG.worldWidth * 0.45);
    this.hook = new Hook(this.boat);
    this.fishes = [];
    this.hauls = [];
    this.floatTexts = [];
    this.particles = [];
    this.score = 0;
    this.combo = 0;
    this.remaining = GAME_CONFIG.gameDurationSec;
    this.level = 1;
    this.maxLevel = 10;
    this.targetScore = 300; // 第1关门槛
    this.levelStartScore = 0; // 记录本关开始时的总分
    this.levelBannerTimer = 0;
    // 难度参数（随关卡变化）
    this.difficulty = 1.0;
    this.spawnIntervalMs = GAME_CONFIG.fishSpawnIntervalMs;
    this.maxFishes = GAME_CONFIG.maxFishes;
    this.running = false;
    this.paused = false;
    this.lastTime = performance.now();
    this.spawnTimer = 0;
    this.lastCatchAt = 0;
    this.sfx = new Sfx();
    // 特效开关
    Game.effects = { jumpEnabled: false };
    // 通关烟花
    this.fireworks = [];
    this.fireworksActive = false;
    this.updateHUD();
  }
  bindUI() {
    ui.startBtn.addEventListener('click', () => this.start());
    ui.howBtn.addEventListener('click', () => { ui.overlay.classList.add('hidden'); ui.how.classList.remove('hidden'); });
    ui.backBtn.addEventListener('click', () => { ui.how.classList.add('hidden'); ui.overlay.classList.remove('hidden'); });
    ui.restartBtn.addEventListener('click', () => { this.reset(); this.start(); });
    // 已取消特效开关按钮
    if (ui.nextBtn) ui.nextBtn.addEventListener('click', () => this.proceedToNextLevel());
    if (ui.levelclear) ui.levelclear.addEventListener('click', (e) => {
      // 仅左键点击
      if (e.button !== undefined && e.button !== 0) return;
      // 点击遮罩或面板任意处都可确认
      this.proceedToNextLevel();
    });
    if (ui.retryBtn) ui.retryBtn.addEventListener('click', () => this.proceedRetryLevel());
    if (ui.levelfail) ui.levelfail.addEventListener('click', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.proceedRetryLevel();
    });

    // 空格键：暂停/继续
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        if (!this.running) return;
        this.paused = !this.paused;
        e.preventDefault();
      }
      // 回车：当关卡完成面板显示时进入下一关
      if (e.code === 'Enter') {
        if (ui.levelclear && !ui.levelclear.classList.contains('hidden')) {
          e.preventDefault();
          this.proceedToNextLevel();
        } else if (ui.levelfail && !ui.levelfail.classList.contains('hidden')) {
          e.preventDefault();
          this.proceedRetryLevel();
        }
      }
    });
  }
  updateHUD() {
    ui.score.textContent = String(this.score);
    ui.time.textContent = String(Math.max(0, Math.ceil(this.remaining)));
    if (ui.level) ui.level.textContent = String(this.level);
    if (ui.target) ui.target.textContent = String(this.targetScore);
  }
  start() {
    ui.overlay.classList.add('hidden');
    ui.how.classList.add('hidden');
    ui.gameover.classList.add('hidden');
    if (ui.levelclear) ui.levelclear.classList.add('hidden');
    if (ui.levelfail) ui.levelfail.classList.add('hidden');
    this.sfx.init();
    this.running = true;
    this.paused = false;
    this.lastTime = performance.now();
    requestAnimationFrame(this.loop.bind(this));
  }
  end() {
    this.running = false;
    ui.finalScore.textContent = String(this.score);
    ui.gameover.classList.remove('hidden');
  }
  levelUp() {
    if (this.level >= this.maxLevel) return; // 最终关不再升级
    this.level += 1;
    this.targetScore += 300; // 每关+300 分门槛
    // 难度递增：鱼更快、刷新更快、鱼群更多
    this.difficulty = 1 + (this.level - 1) * 0.12;
    this.spawnIntervalMs = Math.max(500, GAME_CONFIG.fishSpawnIntervalMs * (1 - (this.level - 1) * 0.07));
    this.maxFishes = Math.min(22, GAME_CONFIG.maxFishes + (this.level - 1));
    // 重置计时，给新关 60 秒
    this.remaining = GAME_CONFIG.gameDurationSec;
    this.levelBannerTimer = 1.6; // 显示“关卡 X”提示
    this.levelStartScore = this.score; // 记录新关开始时分数
    this.updateHUD();
  }

  startCurrentLevel() {
    // 重置当前关卡但不改变关卡编号与目标，保留累计分
    // 分数回退到本关开始时
    this.score = this.levelStartScore;
    this.combo = 0;
    this.remaining = GAME_CONFIG.gameDurationSec;
    this.fishes = [];
    this.hook.hookedFish = null;
    this.spawnTimer = 0;
    this.paused = false;
    this.lastTime = performance.now();
    this.updateHUD();
    requestAnimationFrame(this.loop.bind(this));
  }

  proceedToNextLevel() {
    if (!(ui.levelclear && !ui.levelclear.classList.contains('hidden'))) return;
    ui.levelclear.classList.add('hidden');
    this.levelUp();
    this.paused = false;
    this.lastTime = performance.now();
    requestAnimationFrame(this.loop.bind(this));
  }

  proceedRetryLevel() {
    if (!(ui.levelfail && !ui.levelfail.classList.contains('hidden'))) return;
    ui.levelfail.classList.add('hidden');
    this.startCurrentLevel();
  }
  spawnFish(dt) {
    this.spawnTimer -= dt * 1000;
    if (this.fishes.length >= this.maxFishes) return;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = rand(700, this.spawnIntervalMs);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const y = rand(GAME_CONFIG.seaLevelY + 30, GAME_CONFIG.worldHeight - 36);
    const x = dir < 0 ? GAME_CONFIG.worldWidth + 40 : -40;
    const pool = ['small', 'small', 'medium', 'medium', 'fast', 'big'];
    const type = pool[randInt(0, pool.length - 1)];
    const fish = new Fish(type, x, y, dir);
    fish.vx *= this.difficulty;
    this.fishes.push(fish);
  }
  catchFish(fish) {
    const comboBonus = this.combo > 1 ? Math.round(fish.value * Math.min(0.6, this.combo * 0.1)) : 0;
    const gained = fish.value + comboBonus;
    this.score += gained;
    this.combo += 1;
    this.lastCatchAt = performance.now();
    // 粒子反馈
    for (let i = 0; i < 10; i++) this.particles.push(new Particle(fish.x, fish.y, '#ffffff'));
    // 结算音效 + 弧线动画（从当前鱼位置到船边）
    const endX = this.boat.x + this.boat.width * 0.6;
    const endY = this.boat.y - 8;
    this.hauls.push(new HaulEffect({ x: fish.x, y: fish.y }, { x: endX, y: endY }, fish.color));
    this.sfx.playCatch();
    this.floatTexts.push(new FloatText(endX - 12, this.boat.y - 20, '+' + gained));
    // 关卡检查：使用总分与当前关累积目标比较（例如第2关目标为≥600）
    if (this.score >= this.targetScore) {
      if (this.level < this.maxLevel) {
        // 暂停并显示“下一关”
        this.paused = true;
        if (ui.levelScore) ui.levelScore.textContent = String(this.score);
        if (ui.nextTarget) ui.nextTarget.textContent = String(this.targetScore + 300);
        if (ui.levelclear) ui.levelclear.classList.remove('hidden');
      } else {
        // 最后一关：显示通关并播放烟花
        if (ui.totalScore) ui.totalScore.textContent = String(this.score);
        if (ui.congrats) ui.congrats.classList.remove('hidden');
        this.paused = true;
        this.fireworksActive = true;
        startFireworks();
      }
    }
  }
  updateCombo(now) {
    if (this.combo > 0 && now - this.lastCatchAt > GAME_CONFIG.comboWindowMs) this.combo = 0;
  }
  loop(now) {
    if (!this.running) return;
    if (this.paused) { requestAnimationFrame(this.loop.bind(this)); return; }
    const dt = Math.min(0.033, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // 倒计时
    this.remaining -= dt;
    if (this.remaining <= 0) {
      this.updateHUD();
      // 超时：若未达目标，重来当前关；若已达，则显示下一关（兜底）
      if (this.score >= this.targetScore) {
        if (this.level < this.maxLevel) {
          this.paused = true;
          if (ui.levelScore) ui.levelScore.textContent = String(this.score);
          if (ui.nextTarget) ui.nextTarget.textContent = String(this.targetScore + 300);
          if (ui.levelclear) ui.levelclear.classList.remove('hidden');
        } else {
          if (ui.totalScore) ui.totalScore.textContent = String(this.score);
          if (ui.congrats) ui.congrats.classList.remove('hidden');
          this.paused = true;
          this.fireworksActive = true;
          startFireworks();
        }
      } else {
        this.paused = true;
        if (ui.levelfail) ui.levelfail.classList.remove('hidden');
      }
      return;
    }

    // 更新
    this.updateCombo(now);
    this.boat.update(dt, this.input);
    const caught = this.hook.update(dt, this.input);
    if (caught) this.catchFish(caught);

    // 鱼群更新与碰撞
    this.spawnFish(dt);
    const tip = this.hook.tip;
    for (let i = this.fishes.length - 1; i >= 0; i--) {
      const f = this.fishes[i];
      f.update(dt);
      // 跳水花：从上方落回水面
      if (Game.effects.jumpEnabled && f.prevY < GAME_CONFIG.seaLevelY && f.y >= GAME_CONFIG.seaLevelY) {
        for (let k = 0; k < 12; k++) this.particles.push(new Particle(f.x + rand(-6,6), GAME_CONFIG.seaLevelY, '#b3e5ff'));
      }
      if (!this.hook.hookedFish && this.input.drop && f.tryHook(tip)) {
        this.hook.hookedFish = f;
        this.sfx.playHook();
      }
      if (f.offscreen() || f === this.hook.hookedFish) {
        this.fishes.splice(i, 1);
      }
    }

    // 粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.update(dt);
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // 上船动画
    for (let i = this.hauls.length - 1; i >= 0; i--) {
      const h = this.hauls[i];
      h.update(dt);
      if (h.done) this.hauls.splice(i, 1);
    }

    // 飘字
    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      const ft = this.floatTexts[i];
      ft.update(dt);
      if (ft.life <= 0) this.floatTexts.splice(i, 1);
    }

    // 渲染
    this.render();
    this.updateHUD();
    requestAnimationFrame(this.loop.bind(this));
  }
  render() {
    // 清屏
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 天空与海面
    this.drawSea();

    // 鱼群
    this.fishes.forEach(f => f.draw(ctx));

    // 船 & 鱼钩
    this.boat.draw(ctx);
    this.hook.draw(ctx);

    // 粒子
    this.particles.forEach(p => p.draw(ctx));

    // 鱼被拽上来动画
    this.hauls.forEach(h => h.draw(ctx));

    // 飘字
    this.floatTexts.forEach(ft => ft.draw(ctx));

    // HUD - 连击提示
    if (this.combo > 1) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 18px Nunito, sans-serif';
      ctx.fillText('连击 x' + this.combo, 20, 30);
      ctx.restore();
    }
    // 关卡提示
    if (this.levelBannerTimer > 0) {
      this.levelBannerTimer -= 1/60; // 仅用于淡出节奏
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px Nunito, sans-serif';
      const text = '关卡 ' + this.level;
      const w = ctx.measureText(text).width;
      ctx.fillText(text, canvas.width / 2 - w / 2, 60);
      ctx.restore();
    }
  }
  drawSea() {
    // 海面线
    ctx.save();
    const y = GAME_CONFIG.seaLevelY;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += 12) {
      const wave = Math.sin((x + performance.now() * 0.3) / 22) * 2.4;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
    ctx.restore();
  }
}

let game = null;
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { game = new Game(); });
} else {
  game = new Game();
}

// 音效：使用 WebAudio 生成短促提示音，避免外部资源依赖
function envBeep(audio, { freq = 600, duration = 0.12, type = 'sine', gain = 0.12 }) {
  const t0 = audio.currentTime;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

class Sfx {
  constructor() { this.audio = null; }
  init() {
    if (!this.audio) {
      try { this.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { /* ignore */ }
    }
  }
  playHook() {
    if (!this.audio) return;
    // 原先的“上船”音效：双击提示
    envBeep(this.audio, { freq: 740, duration: 0.12, type: 'square', gain: 0.16 });
    envBeep(this.audio, { freq: 980, duration: 0.08, type: 'square', gain: 0.12 });
  }
  playCatch() {
    if (!this.audio) return;
    // 原先的“挂到鱼”音效：单击提示
    envBeep(this.audio, { freq: 520, duration: 0.09, type: 'triangle', gain: 0.14 });
  }
}

// 上船动画：鱼沿二次贝塞尔曲线被拽到甲板
class HaulEffect {
  constructor(start, end, color, durationMs = 700) {
    this.start = start; this.end = end; this.color = color;
    this.ctrl = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 40 };
    this.t = 0; this.duration = durationMs / 1000; this.done = false;
    this.width = 36; this.height = 16;
  }
  update(dt) {
    if (this.done) return;
    this.t += dt;
    if (this.t >= this.duration) { this.t = this.duration; this.done = true; }
  }
  pos() {
    const u = this.t / this.duration;
    const b0 = (1 - u) * (1 - u), b1 = 2 * (1 - u) * u, b2 = u * u;
    return {
      x: b0 * this.start.x + b1 * this.ctrl.x + b2 * this.end.x,
      y: b0 * this.start.y + b1 * this.ctrl.y + b2 * this.end.y,
    };
  }
  draw(ctx) {
    const p = this.pos();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = this.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.width * 0.46, this.height * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// 简易烟花 - 独立于游戏循环，绘制在 fxCanvas 上
const fwParticles = [];
function spawnFirework() {
  if (!fxCtx || !fxCanvas) return;
  const cx = Math.random() * fxCanvas.width;
  const cy = Math.random() * fxCanvas.height * 0.45 + 40;
  const colors = ['#ffb703', '#8ecae6', '#f72585', '#b5179e', '#4cc9f0', '#ffee32'];
  const color = colors[Math.floor(Math.random() * colors.length)];
  for (let i = 0; i < 48; i++) {
    const a = (Math.PI * 2 * i) / 48;
    const v = 1.4 + Math.random() * 1.6;
    fwParticles.push({
      x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 1.4, color
    });
  }
}

let fwAnimating = false;
function startFireworks() {
  if (!fxCtx || fwAnimating) return;
  fwAnimating = true;
  fxCanvas.width = canvas.width; fxCanvas.height = canvas.height;
  const animate = () => {
    if (!fwAnimating) return;
    // 半透明擦除保留拖影
    fxCtx.fillStyle = 'rgba(0,0,0,0.2)';
    fxCtx.fillRect(0, 0, fxCanvas.width, fxCanvas.height);
    // 更新与绘制
    for (let i = fwParticles.length - 1; i >= 0; i--) {
      const p = fwParticles[i];
      p.life -= 0.016;
      p.x += p.vx * 3;
      p.y += p.vy * 3;
      p.vy += 0.02; // 重力
      if (p.life <= 0) {
        fwParticles.splice(i, 1);
        continue;
      }
      fxCtx.save();
      fxCtx.globalAlpha = Math.max(p.life, 0);
      fxCtx.fillStyle = p.color;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      fxCtx.fill();
      fxCtx.restore();
    }
    // 随机生成
    if (Math.random() < 0.06) spawnFirework();
    requestAnimationFrame(animate);
  };
  // 初始几束
  for (let k = 0; k < 3; k++) spawnFirework();
  animate();
}

function stopFireworks() {
  fwAnimating = false;
  if (fxCtx) fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  fwParticles.length = 0;
}


