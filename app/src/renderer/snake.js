/**
 * 黑马记账 —— 贪吃蛇小游戏
 *
 * 设计说明：
 * - 独立模块，不依赖记账的任何逻辑，也不影响记账数据
 * - 纯 Canvas 绘制，无第三方库
 * - 最高分存在 localStorage，与记账数据库完全隔离
 *
 * 为什么单独一个文件：
 * 游戏逻辑和记账逻辑混在 renderer.js 里会互相干扰，
 * 分开后即使游戏出问题，记账功能也照样能用。
 */

const SnakeGame = (() => {
  // ---------- 配置 ----------
  const COLS = 20;          // 横向格子数
  const ROWS = 20;          // 纵向格子数
  const CELL = 24;          // 每格像素（480 / 20）
  const BASE_SPEED = 150;   // 初始每步毫秒数（越小越快）
  const MIN_SPEED = 70;     // 最快速度上限
  const SPEED_STEP = 6;     // 每吃一个加速多少

  const COLORS = {
    board: '#f7f8fa',
    grid: '#eef1f6',
    snake: '#2b5cff',
    snakeHead: '#1a3fd6',
    food: '#e4393c',
    text: '#1a1d24',
  };

  // ---------- 状态 ----------
  let canvas = null;
  let ctx = null;
  let timer = null;

  const state = {
    snake: [],
    dir: { x: 1, y: 0 },
    nextDir: { x: 1, y: 0 },
    food: { x: 0, y: 0 },
    score: 0,
    best: 0,
    running: false,
    paused: false,
    over: false,
    speed: BASE_SPEED,
  };

  // ---------- 工具 ----------
  function randomFood() {
    const occupied = new Set(state.snake.map((p) => `${p.x},${p.y}`));
    const free = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }
    if (free.length === 0) return null; // 满屏（理论上不可能）
    return free[Math.floor(Math.random() * free.length)];
  }

  /**
   * 开局时把食物放在比较近、但不贴边的地方
   * 为什么这么做：纯随机可能刷在角落，开局要多跑很久才吃到，手感差
   */
  function firstFood() {
    const candidates = [];
    for (let y = 4; y < ROWS - 4; y++) {
      for (let x = 4; x < COLS - 4; x++) {
        const d = Math.abs(x - 10) + Math.abs(y - 10);
        if (d >= 5 && d <= 8) candidates.push({ x, y });
      }
    }
    const pool = candidates.length ? candidates : [{ x: 15, y: 10 }];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function loadBest() {
    const n = Number(localStorage.getItem('heima:snakeBest') || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function saveBest(v) {
    try {
      localStorage.setItem('heima:snakeBest', String(v));
    } catch (e) {
      /* localStorage 不可用时忽略 */
    }
  }

  // ---------- 绘制 ----------
  function draw() {
    // 底板
    ctx.fillStyle = COLORS.board;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 网格线
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    for (let i = 1; i < COLS; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL + 0.5, 0);
      ctx.lineTo(i * CELL + 0.5, canvas.height);
      ctx.stroke();
    }
    for (let i = 1; i < ROWS; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * CELL + 0.5);
      ctx.lineTo(canvas.width, i * CELL + 0.5);
      ctx.stroke();
    }

    // 食物（圆形，视觉上跟蛇区分开）
    if (state.food) {
      const fx = state.food.x * CELL + CELL / 2;
      const fy = state.food.y * CELL + CELL / 2;
      ctx.fillStyle = COLORS.food;
      ctx.beginPath();
      ctx.arc(fx, fy, CELL * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }

    // 蛇身
    state.snake.forEach((seg, i) => {
      const x = seg.x * CELL;
      const y = seg.y * CELL;
      ctx.fillStyle = i === 0 ? COLORS.snakeHead : COLORS.snake;
      roundRect(ctx, x + 1.5, y + 1.5, CELL - 3, CELL - 3, 5);
      ctx.fill();
    });
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------- 速度控制 ----------
  function applySpeed() {
    if (!state.running || state.over) return;
    if (timer) clearInterval(timer);
    timer = setInterval(tick, state.speed);
  }

  // ---------- 一帧 ----------
  function tick() {
    if (!state.running || state.paused || state.over) return;

    // 应用玩家最近一次的方向输入
    const nd = state.nextDir;
    const head = state.snake[0];

    // 禁止 180 度掉头（会立刻咬到自己）
    if (!(nd.x === -state.dir.x && nd.y === -state.dir.y)) {
      state.dir = nd;
    }

    const next = { x: head.x + state.dir.x, y: head.y + state.dir.y };

    // 撞墙判定
    if (next.x < 0 || next.x >= COLS || next.y < 0 || next.y >= ROWS) {
      return gameOver('撞到墙了');
    }

    // 咬到自己判定（尾巴那一格可以进，因为尾巴会移走）
    const willEat = state.food && next.x === state.food.x && next.y === state.food.y;
    const bodyToCheck = willEat ? state.snake : state.snake.slice(0, -1);
    if (bodyToCheck.some((p) => p.x === next.x && p.y === next.y)) {
      return gameOver('咬到自己了');
    }

    state.snake.unshift(next);

    if (willEat) {
      state.score += 1;
      updateScoreUI();
      state.speed = Math.max(MIN_SPEED, state.speed - SPEED_STEP);
      state.food = randomFood();
      applySpeed(); // 吃到了就加速
      if (!state.food) {
        draw();
        return gameOver('整个屏幕都占满了');
      }
    } else {
      state.snake.pop();
    }

    draw();
  }

  function updateScoreUI() {
    const scoreEl = document.getElementById('snake-score');
    const bestEl = document.getElementById('snake-best');
    if (scoreEl) scoreEl.textContent = state.score;
    if (state.score > state.best) {
      state.best = state.score;
      saveBest(state.best);
    }
    if (bestEl) bestEl.textContent = state.best;
  }

  // ---------- 游戏流程 ----------
  function gameOver(reason) {
    state.running = false;
    state.over = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    showOverlay(
      '游戏结束',
      `${reason}<br />本局得分 <b>${state.score}</b>` +
        (state.score >= state.best && state.score > 0 ? '<br />🏆 新纪录！' : ''),
      '再玩一次'
    );
    updateScoreUI();
  }

  function showOverlay(title, textHtml, btnText) {
    const ov = document.getElementById('snake-overlay');
    const t = document.getElementById('snake-overlay-title');
    const x = document.getElementById('snake-overlay-text');
    const b = document.getElementById('snake-start');
    if (!ov) return;
    if (t) t.textContent = title;
    if (x) x.innerHTML = textHtml;
    if (b) b.textContent = btnText;
    ov.classList.remove('hidden');
  }

  function hideOverlay() {
    const ov = document.getElementById('snake-overlay');
    if (ov) ov.classList.add('hidden');
  }

  function reset() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    state.snake = [
      { x: 6, y: 10 },
      { x: 5, y: 10 },
      { x: 4, y: 10 },
    ];
    state.dir = { x: 1, y: 0 };
    state.nextDir = { x: 1, y: 0 };
    state.score = 0;
    state.speed = BASE_SPEED;
    state.over = false;
    state.paused = false;
    state.running = false;
    state.food = firstFood();
    updateScoreUI();
    draw();
  }

  function start() {
    reset();
    state.running = true;
    hideOverlay();
    applySpeed();
  }

  function togglePause() {
    if (!state.running || state.over) return;
    state.paused = !state.paused;
    if (state.paused) {
      showOverlay('已暂停', '按 <b>空格键</b> 或点击下方按钮继续', '继续游戏');
    } else {
      hideOverlay();
    }
  }

  // ---------- 方向输入 ----------
  function setDir(x, y) {
    // 暂停时按键直接恢复，手感更顺
    if (state.paused) {
      togglePause();
    }
    state.nextDir = { x, y };
  }

  /**
   * 键盘处理
   * 返回值表示是否吃掉了这个按键（true = 阻止页面默认行为）
   */
  function handleKey(e) {
    if (!state.running && !state.over) return false;
    if (state.over) {
      if (e.key === ' ' || e.key === 'Enter') {
        start();
        return true;
      }
      return false;
    }

    switch (e.key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        setDir(0, -1);
        return true;
      case 'ArrowDown':
      case 's':
      case 'S':
        setDir(0, 1);
        return true;
      case 'ArrowLeft':
      case 'a':
      case 'A':
        setDir(-1, 0);
        return true;
      case 'ArrowRight':
      case 'd':
      case 'D':
        setDir(1, 0);
        return true;
      case ' ':
        togglePause();
        return true;
      default:
        return false;
    }
  }

  // ---------- 初始化 ----------
  function init() {
    canvas = document.getElementById('snake-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    state.best = loadBest();

    const scoreEl = document.getElementById('snake-score');
    const bestEl = document.getElementById('snake-best');
    if (scoreEl) scoreEl.textContent = '0';
    if (bestEl) bestEl.textContent = state.best;

    reset();
    showOverlay(
      '贪吃蛇',
      '方向键 或 <b>W A S D</b> 控制移动<br />空格键 暂停 / 继续',
      '开始游戏'
    );

    const startBtn = document.getElementById('snake-start');
    if (startBtn) {
      // 开始时是"开始游戏"，暂停时是"继续游戏"，结束是"再玩一次"
      startBtn.onclick = () => {
        if (state.paused) {
          togglePause();
        } else {
          start();
        }
      };
    }

    const restartBtn = document.getElementById('snake-restart');
    if (restartBtn) restartBtn.onclick = () => start();
  }

  /** 离开游戏页时停掉计时器，避免后台空转 */
  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (state.running && !state.over) {
      state.paused = true;
    }
  }

  /**
   * 测试钩子：把食物摆到指定坐标
   * 只在测试脚本里用，正常玩耍不会调用。
   * 放在这里而不是硬编码，是为了让"吃到食物"这条规则能被真实验证，
   * 而不是靠伪造 DOM 数字蒙混过关。
   */
  function __testPlaceFood(x, y) {
    state.food = { x, y };
    draw();
  }

  /** 测试钩子：读取内部状态快照 */
  function __testState() {
    return {
      score: state.score,
      length: state.snake.length,
      speed: state.speed,
      running: state.running,
      over: state.over,
      food: state.food ? { ...state.food } : null,
      head: state.snake[0] ? { ...state.snake[0] } : null,
    };
  }

  return {
    init,
    stop,
    handleKey,
    isActive: () => state.running && !state.paused && !state.over,
    __testPlaceFood,
    __testState,
  };
})();