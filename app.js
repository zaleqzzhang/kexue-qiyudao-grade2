(() => {
  "use strict";

  const CURRICULUM = window.CURRICULUM;
  const PARENT_LABS = window.PARENT_LABS;
  const AVATARS = window.AVATARS;
  const STORAGE_KEY = "science-island-state-v1";
  const ALL_LESSONS = [];
  const LESSON_MAP = new Map();
  const ISLAND_MAP = new Map();

  CURRICULUM.forEach((island) => {
    ISLAND_MAP.set(island.id, island);
    island.lessons.forEach((lesson, index) => {
      const entry = { ...lesson, islandId: island.id, island, orderInIsland: index };
      ALL_LESSONS.push(entry);
      LESSON_MAP.set(lesson.id, entry);
    });
  });
  const TOTAL_LESSONS = ALL_LESSONS.length;
  const TOTAL_STEPS = ALL_LESSONS.reduce((total, lesson) => total + lesson.tasks.length, 0);
  const MAX_STARS = TOTAL_LESSONS * 3;

  const topbarEl = document.getElementById("topbar");
  const screenEl = document.getElementById("screen");
  const modalRootEl = document.getElementById("modal-root");
  const toastRootEl = document.getElementById("toast-root");
  const confettiRootEl = document.getElementById("confetti-root");

  const ui = {
    view: "home",
    islandId: null,
    lessonId: null,
    taskIndex: 0,
    taskSolved: false,
    transitioning: false,
    selected: null,
    selectedMany: new Set(),
    sortSelected: null,
    sortPlacements: {},
    matchSelected: null,
    matched: new Set(),
    sequencePlaced: [],
    hintVisible: false,
    feedback: null,
    labValue: 0,
    fishCaught: new Set(),
    simValues: {},
    session: null,
    lastComplete: null,
    modal: null,
    parentTab: "report",
    selectedCard: null,
    labFocus: null,
    onboardingAvatar: "panda",
    onboardingMode: "solo",
    onboardingSound: true,
    onboardingName: "",
  };

  let state = loadState();
  let audioContext = null;
  let audioActivated = false;
  let currentVoiceAudio = null;
  let voicePlaybackToken = 0;
  let voicePlaying = false;
  let ambientAudio = null;
  let ambientScene = null;
  let ambientRampTimer = null;

  const SFX_FILES = {
    click: "audio/sfx/click.mp3",
    select: "audio/sfx/select.mp3",
    correct: "audio/sfx/correct.mp3",
    wrong: "audio/sfx/wrong.mp3",
    complete: "audio/sfx/complete.mp3",
  };

  const SFX_VOLUMES = {
    click: 0.42,
    select: 0.55,
    correct: 0.66,
    wrong: 0.52,
    complete: 0.78,
  };

  const AMBIENT_FILES = {
    home: "audio/ambient/home.m4a",
    plant: "audio/ambient/plant.m4a",
    force: "audio/ambient/force.m4a",
    sky: "audio/ambient/sky.m4a",
    animal: "audio/ambient/animal.m4a",
  };

  const sfxPlayers = new Map();

  function defaultState() {
    return {
      version: 1,
      profile: {
        name: "小探险家",
        avatar: "panda",
        onboarded: false,
        coPlay: false,
      },
      settings: {
        sound: true,
        voice: true,
        sfx: true,
        ambient: true,
      },
      progress: {},
      streak: {
        count: 0,
        lastDate: null,
      },
      lastLesson: null,
      totalSessions: 0,
    };
  }

  function loadState() {
    const fallback = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const saved = JSON.parse(raw);
      return {
        ...fallback,
        ...saved,
        profile: { ...fallback.profile, ...(saved.profile || {}) },
        settings: { ...fallback.settings, ...(saved.settings || {}) },
        progress: saved.progress || {},
        streak: { ...fallback.streak, ...(saved.streak || {}) },
      };
    } catch {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      return;
    }
  }

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function seededShuffle(items, seed) {
    const output = [...items];
    let current = hashString(seed);
    const random = () => {
      current = (Math.imul(current, 1664525) + 1013904223) >>> 0;
      return current / 4294967296;
    };
    for (let index = output.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [output[index], output[swapIndex]] = [output[swapIndex], output[index]];
    }
    return output;
  }

  function localDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function yesterdayDateKey() {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return localDateKey(date);
  }

  function chineseDate(date = new Date()) {
    return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  }

  function dayOfYear(date = new Date()) {
    const start = new Date(date.getFullYear(), 0, 0);
    return Math.floor((date - start) / 86400000);
  }

  function getAvatar(avatarId = state.profile.avatar) {
    return AVATARS.find((avatar) => avatar.id === avatarId) || AVATARS[0];
  }

  function getProgress(lessonId) {
    return state.progress[lessonId] || null;
  }

  function getCompletedCount(lessons = ALL_LESSONS) {
    return lessons.filter((lesson) => getProgress(lesson.id)).length;
  }

  function getStarsEarned(lessons = ALL_LESSONS) {
    return lessons.reduce((total, lesson) => total + (getProgress(lesson.id)?.stars || 0), 0);
  }

  function isIslandComplete(island) {
    return island.lessons.every((lesson) => Boolean(getProgress(lesson.id)));
  }

  function isAllComplete() {
    return getCompletedCount() === ALL_LESSONS.length;
  }

  function getNextLesson() {
    const unfinished = ALL_LESSONS.find((lesson) => !getProgress(lesson.id));
    if (unfinished) return unfinished;
    const needsPolish = ALL_LESSONS.find((lesson) => (getProgress(lesson.id)?.stars || 0) < 3);
    return needsPolish || ALL_LESSONS[0];
  }

  function getLessonAfter(lessonId) {
    const index = ALL_LESSONS.findIndex((lesson) => lesson.id === lessonId);
    if (index < 0 || index === ALL_LESSONS.length - 1) return null;
    return ALL_LESSONS[index + 1];
  }

  function getRecommendedInIsland(island) {
    return island.lessons.find((lesson) => !getProgress(lesson.id)) || null;
  }

  function getReviewLessons() {
    return ALL_LESSONS.filter((lesson) => {
      const progress = getProgress(lesson.id);
      return progress && (progress.needsReview || progress.stars < 3);
    });
  }

  function computeBadges(progress = state.progress) {
    const earned = [];
    const completed = ALL_LESSONS.filter((lesson) => progress[lesson.id]);
    const threeStarCount = completed.filter((lesson) => progress[lesson.id].stars === 3).length;
    CURRICULUM.forEach((island) => {
      if (island.lessons.every((lesson) => progress[lesson.id])) {
        earned.push({ ...island.badge, type: "unit" });
      }
    });
    if (completed.length >= 1) earned.push({ id: "first-step", name: "第一次发现", icon: "✨", type: "special" });
    if (threeStarCount >= 5) earned.push({ id: "three-star", name: "三星小达人", icon: "🌟", type: "special" });
    if (completed.length >= Math.ceil(TOTAL_LESSONS / 2)) earned.push({ id: "half-way", name: "半程探险家", icon: "🧭", type: "special" });
    if (completed.length === ALL_LESSONS.length) {
      earned.push({ id: "graduate", name: "科学奇遇岛毕业生", icon: "🎓", type: "special" });
    }
    return earned;
  }

  function getDailyLab() {
    return PARENT_LABS[dayOfYear() % PARENT_LABS.length];
  }

  function islandArtImage(island) {
    return `<img src="assets/island-${island.id}.webp" width="800" height="800" alt="" decoding="async" />`;
  }

  function onboardingIslandStrip() {
    return `
      <div class="onboarding-island-strip" aria-hidden="true">
        ${CURRICULUM.map((island) => `<img src="assets/island-${island.id}.webp" width="800" height="800" alt="" />`).join("")}
      </div>`;
  }

  function renderStarRow(stars, label = "获得星星") {
    return `<span class="star-row" aria-label="${esc(label)} ${stars} 颗星">${[1, 2, 3]
      .map((star) => `<span class="${star <= stars ? "is-on" : ""}" aria-hidden="true">★</span>`)
      .join("")}</span>`;
  }

  function renderTopbar() {
    const avatar = getAvatar();
    const totalStars = getStarsEarned();
    const cards = getCompletedCount();
    const soundIcon = state.settings.sound ? "🔊" : "🔇";
    const soundLabel = state.settings.sound ? "关闭声音" : "打开声音";
    topbarEl.className = `topbar${ui.view === "mission" ? " topbar--mission" : ""}`;
    topbarEl.innerHTML = `
      <button class="brand-btn" type="button" data-action="home" aria-label="回到科学奇遇岛首页">
        <span class="brand-mark" aria-hidden="true">🧭</span>
        <span class="brand-copy">
          <span class="brand-name">科学奇遇岛</span>
          <span class="brand-sub">二年级科学探险手册</span>
        </span>
      </button>
      <div class="topbar-right">
        <span class="stat-pill stat-pill--stars" aria-label="已获得 ${totalStars} 颗知识星"><span aria-hidden="true">🌟</span><strong>${totalStars}</strong><span>/${MAX_STARS}</span></span>
        <span class="stat-pill stat-pill--cards" aria-label="已收集 ${cards} 张知识卡"><span aria-hidden="true">🎒</span><strong>${cards}</strong><span>/${TOTAL_LESSONS}</span></span>
        <button class="nav-btn" type="button" data-action="open-backpack" aria-label="打开科学背包">
          <span class="nav-icon" aria-hidden="true">🎒</span><span class="nav-label">科学背包</span>
        </button>
        <button class="nav-btn" type="button" data-action="open-parent" aria-label="打开家长中心">
          <span class="nav-icon" aria-hidden="true">👨‍👩‍👧</span><span class="nav-label">家长中心</span>
        </button>
        <button class="icon-btn" type="button" data-action="toggle-sound" aria-label="${soundLabel}" title="${soundLabel}">${soundIcon}</button>
      </div>`;
  }

  function renderHome() {
    const avatar = getAvatar();
    const nextLesson = getNextLesson();
    const completed = getCompletedCount();
    const totalStars = getStarsEarned();
    const percent = Math.round((completed / ALL_LESSONS.length) * 100);
    const dailyLab = getDailyLab();
    const unitBadges = CURRICULUM.map((island) => ({
      ...island.badge,
      earned: isIslandComplete(island),
    }));
    const nextLabel = completed >= ALL_LESSONS.length ? "再玩一关" : "继续探险";
    const heroMessage =
      completed === 0
        ? `嗨，<strong>${esc(state.profile.name)}</strong>！我是星芽。四座岛藏着 ${TOTAL_LESSONS} 个科学秘密，选一座出发吧！`
        : `太棒了，<strong>${esc(state.profile.name)}</strong>！你已经点亮 <strong>${totalStars}</strong> 颗知识星，下一站等你解锁。`;
    const mapCards = CURRICULUM.map((island) => {
      const islandDone = getCompletedCount(island.lessons);
      const islandStars = getStarsEarned(island.lessons);
      const allDone = islandDone === island.lessons.length;
      const progress = Math.round((islandDone / island.lessons.length) * 100);
      const termShort = island.term.includes("上册") ? "二上" : "二下";
      return `
        <button class="island-card" type="button" data-action="open-island" data-id="${island.id}" data-island="${island.id}" aria-label="进入第 ${island.order} 岛 ${island.title}，已完成 ${islandDone} 关，共 ${island.lessons.length} 关">
          <span class="island-top">
            <span class="island-number"><span aria-hidden="true">${island.order}</span> · 第${island.order}岛 · ${termShort}</span>
            ${allDone ? `<span class="island-done-tag">✓ 已通关</span>` : ""}
          </span>
          <span class="island-copy">
            <span class="island-title">${esc(island.title)}</span>
            <span class="island-tagline">${esc(island.tagline)}</span>
            <span class="island-term">${esc(island.term)} · 共 ${island.lessons.length} 站</span>
          </span>
          <span class="island-art">${islandArtImage(island)}</span>
          <span class="island-foot">
            <span class="island-progress">
              <span class="island-progress-track" aria-hidden="true"><span style="width:${progress}%"></span></span>
              <span class="island-progress-text">${islandDone}/${island.lessons.length} · ${islandStars}★</span>
            </span>
            <span class="island-go">进入探索 <span aria-hidden="true">→</span></span>
          </span>
        </button>`;
    }).join("");

    screenEl.innerHTML = `
      <div class="home-view">
        <div class="home-grid">
          <section class="hero-panel" aria-labelledby="home-title">
            <span class="hero-eyebrow">✦ 人教鄂教版（人教版）二年级科学 · 新教材同步</span>
            <h1 class="hero-title" id="home-title">把科学，<br>玩成一场<em>大冒险</em>！</h1>
            <p class="hero-desc">4 座奇遇岛、${TOTAL_LESSONS} 个主题关卡、${TOTAL_STEPS} 个学习环节，先听懂，再动手，最后挑战新情境。</p>
            <div class="mascot-stage">
              <img class="mascot-img" src="assets/mascot.svg" alt="科学向导星芽" />
              <p class="speech-bubble">${heroMessage}</p>
            </div>
            <div class="hero-progress">
              <div class="hero-progress-top">
                <span>探险进度 · 第 ${completed + (completed < ALL_LESSONS.length ? 1 : 0)} 站</span>
                <span>${completed}/${ALL_LESSONS.length} 关 · ${percent}%</span>
              </div>
              <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-label="总探险进度"><div class="progress-fill" style="width:${percent}%"></div></div>
            </div>
            <div class="hero-actions">
              <button class="btn btn--primary btn--large" type="button" data-action="start-lesson" data-id="${nextLesson.id}">
                <span>${nextLabel} · ${esc(nextLesson.short)}</span><span class="btn-arrow" aria-hidden="true">→</span>
              </button>
              <button class="btn" type="button" data-action="open-daily-lab" data-id="${dailyLab.id}">
                <span aria-hidden="true">🧪</span><span>今日亲子实验：${esc(dailyLab.title)}</span>
              </button>
            </div>
            <div class="hero-badges">
              <span>${avatar.icon} ${esc(state.profile.name)} · 连续探索 ${state.streak.count} 天</span>
              <span class="badge-dots" aria-label="四岛徽章">
                ${unitBadges.map((badge) => `<span class="badge-dot ${badge.earned ? "is-earned" : ""}" title="${esc(badge.name)}" aria-label="${esc(badge.name)}${badge.earned ? "，已获得" : "，未获得"}">${badge.icon}</span>`).join("")}
              </span>
            </div>
          </section>

          <section class="map-board" aria-label="科学奇遇岛探索地图">
            <div class="map-topline">
              <span class="map-label">探索地图 · ${TOTAL_LESSONS} 站</span>
              <span class="map-compass" aria-hidden="true">🧭</span>
            </div>
            <div class="map-decor map-cloud map-cloud--one"></div>
            <div class="map-decor map-cloud map-cloud--two"></div>
            <div class="map-sun" aria-hidden="true"></div>
            <svg class="map-route" viewBox="0 0 1000 700" preserveAspectRatio="none" aria-hidden="true">
              <path d="M 210 190 C 330 82 560 78 760 175 C 910 250 880 390 735 450 C 565 522 305 448 210 515" fill="none" stroke="rgba(255,255,255,.88)" stroke-width="8" stroke-linecap="round" stroke-dasharray="4 22"/>
              <path d="M 210 190 C 330 82 560 78 760 175 C 910 250 880 390 735 450 C 565 522 305 448 210 515" fill="none" stroke="rgba(36,55,70,.28)" stroke-width="3" stroke-linecap="round" stroke-dasharray="4 22"/>
            </svg>
            <div class="map-cards">${mapCards}</div>
            <div class="map-footer-note"><span aria-hidden="true">✨</span> 点击一座岛，开始探索</div>
            <svg class="map-waves" viewBox="0 0 1200 190" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 70 C150 10 260 120 420 62 S700 12 850 66 1060 105 1200 48 V190 H0Z" fill="rgba(255,255,255,.18)"/>
              <path d="M0 108 C170 50 310 148 490 93 S770 55 940 104 1090 132 1200 92 V190 H0Z" fill="rgba(25,138,178,.18)"/>
              <path d="M0 142 C180 92 330 175 530 125 S830 95 1000 137 1130 155 1200 132 V190 H0Z" fill="rgba(16,116,157,.2)"/>
            </svg>
          </section>
        </div>

        <section class="family-feature" aria-labelledby="family-feature-title">
          <div class="family-feature-art">
            <img src="assets/family-lab.webp" width="1400" height="933" alt="家长在旁引导，孩子把重物放进宽底小船并放在水盆里测试，桌上还有植物幼苗、直尺和设计草图" decoding="async" />
            <span class="family-feature-sticker">👨‍👩‍👧 亲子共玩场景</span>
          </div>
          <div class="family-feature-copy">
            <span class="hero-eyebrow">✦ 周末亲子实验室</span>
            <h2 id="family-feature-title">把“为什么”，变成“一起试试”！</h2>
            <p>从植物公平实验到小船工程，${PARENT_LABS.length} 个低门槛实验都用家里常见材料。家长只需问对一句话，孩子就能在预测、动手和验证中学会科学思考。</p>
            <div class="family-feature-points" aria-label="亲子共玩特色">
              <span>🧪 ${PARENT_LABS.length} 个亲子实验</span>
              <span>💬 每题引导提问</span>
              <span>📊 学习报告与复习建议</span>
            </div>
            <button class="btn btn--primary btn--large" type="button" data-action="open-daily-lab" data-id="${dailyLab.id}">
              <span aria-hidden="true">🧪</span><span>打开今日亲子实验：${esc(dailyLab.title)}</span><span class="btn-arrow" aria-hidden="true">→</span>
            </button>
          </div>
        </section>

        <section class="home-strip" aria-label="游戏特色">
          <div class="home-strip-card">
            <span class="home-strip-icon" aria-hidden="true">📚</span>
            <div><strong>${TOTAL_LESSONS} 关，一课一关</strong><span>覆盖 2026 秋—2027 春人教鄂教版 8 个单元</span></div>
          </div>
          <div class="home-strip-card">
            <span class="home-strip-icon" aria-hidden="true">👂</span>
            <div><strong>孩子能自己玩</strong><span>语音读题、温和提示、失败不扣分</span></div>
          </div>
          <div class="home-strip-card">
            <span class="home-strip-icon" aria-hidden="true">🧑‍🏫</span>
            <div><strong>家长知道怎么教</strong><span>每关引导卡、${PARENT_LABS.length} 个亲子实验、学习报告</span></div>
          </div>
        </section>
      </div>`;
  }

  function renderIsland() {
    const island = ISLAND_MAP.get(ui.islandId) || CURRICULUM[0];
    const islandLessons = ALL_LESSONS.filter((lesson) => lesson.islandId === island.id);
    const completed = getCompletedCount(islandLessons);
    const stars = getStarsEarned(islandLessons);
    const recommended = getRecommendedInIsland(island);
    const islandLabs = PARENT_LABS.filter((lab) => lab.tag === island.title);
    const featuredLab = islandLabs[0] || PARENT_LABS[0];
    const badgeEarned = isIslandComplete(island);
    const cards = islandLessons.map((lesson) => {
      const progress = getProgress(lesson.id);
      const isRecommended = recommended?.id === lesson.id;
      return `
        <article class="lesson-card ${progress ? "is-done" : ""} ${isRecommended ? "is-recommended" : ""}">
          <div class="lesson-card-top">
            <div class="lesson-code-row">
              <span class="lesson-code">${esc(lesson.code)}</span>
              <span class="lesson-kind">${esc(lesson.kind)}</span>
            </div>
            ${isRecommended ? `<span class="recommended-tag">✦ 推荐下一站</span>` : ""}
          </div>
          <div class="lesson-main">
            <span class="lesson-icon" aria-hidden="true">${lesson.icon}</span>
            <div>
              <h3 class="lesson-title">${esc(lesson.title)}</h3>
              <div class="lesson-short">${esc(lesson.short)}</div>
            </div>
          </div>
          <p class="lesson-blurb">${esc(lesson.blurb)}</p>
          <div class="lesson-foot">
            ${renderStarRow(progress?.stars || 0, "最佳成绩")}
            <button class="lesson-start" type="button" data-action="start-lesson" data-id="${lesson.id}">
              ${progress ? "再玩一次" : "开始探索"} <span aria-hidden="true">→</span>
            </button>
          </div>
        </article>`;
    }).join("");

    screenEl.innerHTML = `
      <div class="island-view" data-island="${island.id}">
        <div class="back-row">
          <button class="back-btn" type="button" data-action="home"><span aria-hidden="true">←</span> 返回探索地图</button>
          <button class="back-btn" type="button" data-action="open-parent"><span aria-hidden="true">📊</span> 查看学习报告</button>
        </div>
        <section class="island-hero">
          <div class="island-hero-copy">
            <span class="island-kicker">第 ${island.order} 岛 · ${esc(island.term)}</span>
            <h1>${esc(island.title)}</h1>
            <p class="island-hero-tagline">${esc(island.tagline)}</p>
            <p class="island-hero-desc">${esc(island.description)}</p>
            <div class="island-hero-stats">
              <span class="island-stat">🚩 已完成 ${completed}/${island.lessons.length} 站</span>
              <span class="island-stat">🌟 点亮 ${stars}/${island.lessons.length * 3} 颗星</span>
              <span class="island-stat">${badgeEarned ? "🏅 徽章已获得" : "🎯 通关得徽章"}</span>
            </div>
          </div>
          <div class="island-hero-art">${islandArtImage(island)}</div>
        </section>

        <div class="island-content">
          <section aria-labelledby="lesson-list-title">
            <div class="section-heading">
              <div>
                <h2 id="lesson-list-title">选择一关，开始发现</h2>
                <p>所有关卡均可自由进入；先完成推荐关卡，再回头挑战三星也很棒。</p>
              </div>
            </div>
            <div class="lesson-grid">${cards}</div>
          </section>

          <aside class="island-sidebar">
            <div class="side-card side-card--theme">
              <div class="side-card-eyebrow">星芽悄悄话</div>
              <h3>${recommended ? `下一站：${esc(recommended.short)}` : "这座岛已经全部点亮！"}</h3>
              <p>${recommended ? esc(recommended.hook) : "可以挑一关重玩，把每颗星都点亮成金色。"}</p>
              <div class="side-mascot">
                <img src="assets/mascot.svg" alt="" />
                <div class="side-bubble">${recommended ? `先观察，再动手。答错也没关系，星芽会给你线索！` : `要不要试试把 1 星或 2 星的关卡升级到 3 星？`}</div>
              </div>
            </div>

            <div class="side-card">
              <div class="side-card-eyebrow">亲子实验室</div>
              <div class="lab-mini">
                <span class="lab-mini-icon" aria-hidden="true">${featuredLab.icon}</span>
                <div><strong>${esc(featuredLab.title)}</strong><span>${esc(featuredLab.duration)} · 低材料门槛</span></div>
              </div>
              <p>${esc(featuredLab.ask)}</p>
              <button class="btn btn--soft" type="button" data-action="open-island-labs" data-island="${island.id}">打开亲子实验 →</button>
            </div>

            <div class="side-card">
              <div class="side-card-eyebrow">本岛徽章</div>
              <div class="badge-showcase">
                <span class="badge-medal ${badgeEarned ? "" : "is-locked"}" aria-hidden="true">${island.badge.icon}</span>
                <div>
                  <strong>${esc(island.badge.name)}</strong>
                  <span>${badgeEarned ? "太厉害了，你已经把它收入徽章册！" : `完成本岛 ${island.lessons.length} 关即可获得`}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>`;
  }

  function currentLesson() {
    return LESSON_MAP.get(ui.lessonId) || null;
  }

  function currentTask() {
    const lesson = currentLesson();
    return lesson ? lesson.tasks[ui.taskIndex] : null;
  }

  function resetTaskState(task) {
    ui.taskSolved = false;
    ui.transitioning = false;
    ui.selected = null;
    ui.selectedMany = new Set();
    ui.sortSelected = null;
    ui.sortPlacements = {};
    ui.matchSelected = null;
    ui.matched = new Set();
    ui.sequencePlaced = [];
    ui.hintVisible = false;
    ui.feedback = null;
    ui.fishCaught = new Set();
    ui.simValues = task.type === "sim" ? { ...(task.defaults || {}) } : {};
    if (task.type === "measure" || task.type === "slider") {
      ui.labValue = task.start ?? task.min ?? 0;
    } else if (task.type === "fish") {
      ui.labValue = 5;
    } else {
      ui.labValue = 0;
    }
  }

  function startLesson(lessonId) {
    const lesson = LESSON_MAP.get(lessonId);
    if (!lesson) return;
    closeModal(false);
    ui.view = "mission";
    ui.lessonId = lessonId;
    ui.islandId = lesson.islandId;
    ui.taskIndex = 0;
    ui.session = {
      hints: 0,
      wrongByTask: {},
      totalMistakes: 0,
    };
    resetTaskState(lesson.tasks[0]);
    render();
    window.scrollTo({ top: 0, behavior: "auto" });
    playTaskVoice("prompt");
  }

  function renderFeedback() {
    if (!ui.feedback) return "";
    const isError = ui.feedback.type === "error";
    return `
      <div class="inline-feedback inline-feedback--${isError ? "error" : "hint"}" role="${isError ? "alert" : "status"}">
        <span class="inline-feedback-icon" aria-hidden="true">${isError ? "🌱" : "💡"}</span>
        <div><strong>${isError ? "再试一次，线索来啦" : "星芽的小提示"}</strong>${esc(ui.feedback.text)}</div>
      </div>`;
  }

  function renderOptionCard(option, index, selected, action) {
    return `
      <button class="option-card ${selected ? "is-selected" : ""}" type="button" data-action="${action}" data-id="${esc(option.id)}" aria-pressed="${selected}">
        <span class="option-check" aria-hidden="true">${selected ? "✓" : ""}</span>
        <span class="option-icon" aria-hidden="true">${option.icon}</span>
        <span class="option-copy">
          <span class="option-label">${esc(option.label)}</span>
          ${option.caption ? `<span class="option-caption">${esc(option.caption)}</span>` : ""}
        </span>
      </button>`;
  }

  function renderPickStage(task) {
    const gridClass =
      task.type === "pickMany"
        ? task.options.length <= 2
          ? "options-grid--two"
          : "options-grid--many"
        : task.options.length === 4
          ? "options-grid--four"
          : task.options.length === 2
            ? "options-grid--two"
            : "";
    const action = task.type === "pickMany" ? "pick-many-option" : "pick-option";
    return `
      <div class="task-stage-hint">${task.type === "pickMany" ? "可以选多个答案，选好后点“确认答案”。" : "仔细读一读，选出一个最合适的答案。"}</div>
      <div class="options-grid ${gridClass}">
        ${task.options
          .map((option) =>
            renderOptionCard(
              option,
              task.options.indexOf(option),
              task.type === "pickMany" ? ui.selectedMany.has(option.id) : ui.selected === option.id,
              action,
            ),
          )
          .join("")}
      </div>`;
  }

  function renderSortStage(task) {
    const unplaced = task.items.filter((item) => !ui.sortPlacements[item.id]);
    const selectedItem = task.items.find((item) => item.id === ui.sortSelected);
    return `
      <div class="task-stage-hint">${selectedItem ? `已拿起“${esc(selectedItem.label)}”，现在点它该去的箱子。` : "先点一件物品，再点它的箱子；点已放进箱子的物品可以拿回来。"}</div>
      <div class="sort-stage">
        <div class="sort-tray">
          <div class="sort-tray-label"><span aria-hidden="true">🧺</span> 待分类物品 · 还剩 ${unplaced.length} 件</div>
          <div class="sort-items">
            ${
              unplaced.length
                ? unplaced
                    .map(
                      (item) => `
                        <button class="sort-item ${ui.sortSelected === item.id ? "is-selected" : ""}" type="button" data-action="sort-item" data-id="${esc(item.id)}" aria-pressed="${ui.sortSelected === item.id}">
                          <span class="sort-item-icon" aria-hidden="true">${item.icon}</span>${esc(item.label)}
                        </button>`,
                    )
                    .join("")
                : `<div class="sort-empty">全部物品都放进箱子啦，检查一下再确认！</div>`
            }
          </div>
        </div>
        <div class="sort-bins">
          ${task.bins
            .map((bin) => {
              const placed = task.items.filter((item) => ui.sortPlacements[item.id] === bin.id);
              return `
                <div class="sort-bin ${ui.sortSelected ? "is-ready" : ""}" role="button" tabindex="0" data-action="sort-bin" data-bin="${esc(bin.id)}" data-color="${esc(bin.color)}" aria-label="${esc(bin.label)}，已放入 ${placed.length} 件">
                  <span class="sort-bin-title"><span class="sort-bin-icon" aria-hidden="true">${bin.icon}</span>${esc(bin.label)}</span>
                  <span class="sort-bin-items">
                    ${
                      placed.length
                        ? placed
                            .map(
                              (item) => `
                                <span class="sort-item" data-action="sort-item" data-id="${esc(item.id)}" role="button" tabindex="0">
                                  <span class="sort-item-icon" aria-hidden="true">${item.icon}</span>${esc(item.label)}
                                </span>`,
                            )
                            .join("")
                        : `<span class="sort-empty">点这里放进箱子</span>`
                    }
                  </span>
                </div>`;
            })
            .join("")}
        </div>
      </div>`;
  }

  function renderMatchButton(pair, side, label, icon) {
    const matched = ui.matched.has(pair.id);
    const selected = ui.matchSelected?.side === side && ui.matchSelected?.id === pair.id;
    return `
      <button class="match-btn ${matched ? "is-matched" : ""} ${selected ? "is-selected" : ""}" type="button" data-action="match-select" data-side="${side}" data-id="${esc(pair.id)}" ${matched ? "disabled" : ""} aria-pressed="${selected}">
        <span class="match-icon" aria-hidden="true">${icon}</span>
        <span>${esc(label)}</span>
      </button>`;
  }

  function renderMatchStage(task, lesson) {
    const rightPairs = seededShuffle(task.pairs, `${lesson.id}-${ui.taskIndex}-match-right`);
    return `
      <div class="task-stage-hint">${ui.matchSelected ? "很好，现在点另一边与它配对的卡片。" : "先点左边一张卡片，再点右边对应的卡片。"}</div>
      <div class="match-stage">
        <div class="match-col">
          <div class="match-col-title">先选这一边</div>
          ${task.pairs.map((pair) => renderMatchButton(pair, "left", pair.left.label, pair.left.icon)).join("")}
        </div>
        <div class="match-lines" aria-hidden="true">↔</div>
        <div class="match-col">
          <div class="match-col-title">再选这一边</div>
          ${rightPairs.map((pair) => renderMatchButton(pair, "right", pair.right.label, pair.right.icon)).join("")}
        </div>
      </div>`;
  }

  function boneShape(shape) {
    const common = `class="bone-icon" viewBox="0 0 56 36" aria-hidden="true" fill="#fff7dc" stroke="#243746" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
    if (shape === "skull") {
      return `<svg ${common}><path d="M8 18C8 8 16 3 28 3s20 5 20 15c0 5-3 9-8 12v5H23v-5C14 28 8 24 8 18Z"/><circle cx="21" cy="17" r="4.2" fill="#243746" stroke="none"/><circle cx="35" cy="17" r="4.2" fill="#243746" stroke="none"/><path d="M24 28v6M28 28v6M32 28v6" fill="none"/></svg>`;
    }
    if (shape === "neck") {
      return `<svg ${common}><rect x="4" y="13" width="12" height="10" rx="4"/><rect x="17" y="10" width="12" height="11" rx="4"/><rect x="30" y="8" width="12" height="11" rx="4"/><rect x="42" y="10" width="10" height="10" rx="4"/></svg>`;
    }
    if (shape === "ribs") {
      return `<svg ${common}><path d="M9 8c8 5 11 12 10 23M22 6c8 6 11 14 9 25M36 7c7 7 9 15 7 24M8 18h38" fill="none"/><path d="M17 31c11 3 20 2 30-1" fill="none"/></svg>`;
    }
    if (shape === "fore") {
      return `<svg ${common}><path d="M13 7c2-3 6-2 8 1l21 15c3 2 2 6-1 8s-6 2-8-1L12 15c-3-2-2-6 1-8Z"/><path d="M18 10c8 6 16 11 25 17" fill="none" opacity=".45"/></svg>`;
    }
    if (shape === "hind") {
      return `<svg ${common}><path d="M10 7c4-5 10-3 12 2l23 13c5 2 7 9 2 13s-11 2-13-3L10 20C5 17 6 11 10 7Z"/><path d="M16 10c10 7 19 11 28 15" fill="none" opacity=".45"/></svg>`;
    }
    return `<svg ${common}><rect x="4" y="12" width="10" height="12" rx="5"/><rect x="15" y="14" width="9" height="9" rx="4.5"/><rect x="25" y="15.5" width="8" height="7" rx="3.5"/><rect x="34" y="17" width="7" height="5" rx="2.5"/><rect x="42" y="18" width="6" height="3.5" rx="1.7"/><circle cx="50" cy="19.5" r="2"/></svg>`;
  }

  function renderPuzzleStage(task, lesson) {
    const pieces = seededShuffle(task.pairs, `${lesson.id}-${ui.taskIndex}-pieces`);
    return `
      <div class="task-stage-hint">${ui.matchSelected ? "已选中一块骨头，点右侧对应的骨架位置。" : "观察骨头的形状和线索，先点左侧骨头，再点右侧位置。"}</div>
      <div class="puzzle-layout">
        <div class="puzzle-tray">
          <div class="puzzle-tray-title">🦴 骨头托盘 · 还剩 ${task.pairs.length - ui.matched.size} 块</div>
          <div class="puzzle-pieces">
            ${pieces
              .map((pair) => {
                const matched = ui.matched.has(pair.id);
                const selected = ui.matchSelected?.side === "left" && ui.matchSelected?.id === pair.id;
                return `
                  <button class="puzzle-piece ${matched ? "is-matched" : ""} ${selected ? "is-selected" : ""}" type="button" data-action="match-select" data-side="left" data-id="${esc(pair.id)}" ${matched ? "disabled" : ""}>
                    ${boneShape(pair.left.shape || pair.shape)}
                    <span>${esc(pair.left.label)}</span>
                  </button>`;
              })
              .join("")}
          </div>
        </div>
        <div class="puzzle-board" aria-label="恐龙骨架拼接板">
          ${task.pairs
            .map((pair) => {
              const matched = ui.matched.has(pair.id);
              return `
                <button class="puzzle-slot ${matched ? "is-matched" : ""}" type="button" data-action="match-select" data-side="right" data-id="${esc(pair.id)}" data-pos="${esc(pair.pos)}" ${matched ? "disabled" : ""}>
                  <span class="puzzle-slot-icon">${boneShape(pair.left.shape || pair.shape)}</span>
                  <span>${esc(pair.right.label)}</span>
                </button>`;
            })
            .join("")}
        </div>
      </div>`;
  }

  function renderSequenceStage(task, lesson) {
    const pool = seededShuffle(task.steps, `${lesson.id}-${ui.taskIndex}-steps`);
    const placedSteps = ui.sequencePlaced.map((id) => task.steps.find((step) => step.id === id));
    return `
      <div class="task-stage-hint">${ui.sequencePlaced.length ? "顺序正在形成，继续找出下一步。" : "按正确顺序依次点击卡片，每点对一步就会放进上方序号格。"}</div>
      <div class="sequence-stage">
        <div class="sequence-slots">
          ${task.steps
            .map((step, index) => {
              const placed = placedSteps[index];
              return `
                <div class="sequence-slot ${placed ? "is-filled" : ""}">
                  <span class="sequence-number">${index + 1}</span>
                  ${placed ? `<span>${placed.icon} ${esc(placed.label)}</span>` : `<span>第 ${index + 1} 步</span>`}
                </div>`;
            })
            .join("")}
        </div>
        <div class="sequence-pool">
          ${pool
            .filter((step) => !ui.sequencePlaced.includes(step.id))
            .map(
              (step) => `
                <button class="sequence-card" type="button" data-action="sequence-step" data-id="${esc(step.id)}">
                  <span class="sequence-icon" aria-hidden="true">${step.icon}</span>
                  <span>${esc(step.label)}</span>
                </button>`,
            )
            .join("")}
        </div>
      </div>`;
  }

  function measureSVG(value) {
    const startX = 64;
    const step = 64;
    const rulerY = 166;
    const markerX = startX + value * step;
    const bubbleX = Math.min(Math.max(markerX, 92), 682);
    const ticks = [];
    for (let index = 0; index <= 20; index += 1) {
      const x = startX + index * (step / 2);
      const major = index % 2 === 0;
      ticks.push(
        `<line x1="${x}" y1="${rulerY}" x2="${x}" y2="${rulerY + (major ? 23 : 12)}" stroke="#243746" stroke-width="${major ? 2.4 : 1.4}"/>`,
      );
      if (major) {
        ticks.push(
          `<text x="${x}" y="${rulerY + 42}" text-anchor="middle" font-size="15" font-weight="800" fill="#243746">${index / 2}</text>`,
        );
      }
    }
    return `
      <svg viewBox="0 0 780 240" role="img" aria-label="尺子量恐龙脚印，当前测量线在 ${value} 厘米处">
        <defs>
          <linearGradient id="measureSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#e7f7ff"/>
            <stop offset="1" stop-color="#fffaf0"/>
          </linearGradient>
        </defs>
        <rect width="780" height="240" fill="url(#measureSky)"/>
        <circle cx="704" cy="44" r="21" fill="#ffe16b" opacity=".9"/>
        <path d="M64 151 C116 83 206 61 302 78 C366 46 478 55 512 97 C526 132 481 153 416 148 C350 183 222 183 160 158 C113 164 75 162 64 151Z" fill="#8bd57c" stroke="#243746" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M137 126 C167 111 197 115 218 132 M258 113 C292 95 328 99 352 119 M372 104 C402 90 435 94 455 112" fill="none" stroke="#4e9f6c" stroke-width="5" stroke-linecap="round" opacity=".72"/>
        <circle cx="173" cy="138" r="6" fill="#fff4c7" stroke="#243746" stroke-width="2"/>
        <circle cx="289" cy="132" r="6" fill="#fff4c7" stroke="#243746" stroke-width="2"/>
        <circle cx="409" cy="118" r="6" fill="#fff4c7" stroke="#243746" stroke-width="2"/>
        <rect x="${startX}" y="${rulerY}" width="${step * 10}" height="50" rx="8" fill="#fff4c7" stroke="#243746" stroke-width="3"/>
        ${ticks.join("")}
        <line x1="${markerX}" y1="34" x2="${markerX}" y2="218" stroke="#e65454" stroke-width="3.5" stroke-dasharray="7 6" stroke-linecap="round"/>
        <g transform="translate(${bubbleX} 25)">
          <rect x="-55" y="-18" width="110" height="32" rx="13" fill="#fff" stroke="#243746" stroke-width="2.5"/>
          <text x="0" y="4" text-anchor="middle" font-size="14" font-weight="900" fill="#243746">测量线 ${value} 厘米</text>
        </g>
        <path d="M64 221h20" stroke="#e65454" stroke-width="3" stroke-linecap="round"/>
        <text x="92" y="226" font-size="12" font-weight="800" fill="#586b78">起点对齐 0 刻度</text>
      </svg>`;
  }

  function renderMeasureStage(task) {
    const value = Number(ui.labValue);
    return `
      <div class="measure-stage">
        <div class="measure-visual">${measureSVG(value)}</div>
        <div class="lab-control">
          <div class="lab-control-top">
            <span>拖动测量线，对准脚印最右端</span>
            <span class="lab-readout" data-readout>${value} ${esc(task.unit)}</span>
          </div>
          <input class="lab-range" data-input="lab" type="range" min="${task.min}" max="${task.max}" step="1" value="${value}" aria-label="测量线读数" />
          <div class="lab-scale"><span>${task.min} ${esc(task.unit)}</span><span>${Math.round((task.min + task.max) / 2)} ${esc(task.unit)}</span><span>${task.max} ${esc(task.unit)}</span></div>
        </div>
      </div>`;
  }

  function sunSceneState(value) {
    const index = Math.max(0, Math.min(4, Math.round(value)));
    const xs = [14, 32, 50, 68, 86];
    const ys = [64, 42, 28, 42, 64];
    const lengths = [150, 92, 38, 92, 150];
    const length = lengths[index];
    const shadowLeft =
      index < 2 ? "50%" : index > 2 ? `calc(50% - ${length}px)` : `calc(50% - ${length / 2}px)`;
    return {
      index,
      left: `${xs[index]}%`,
      top: `${ys[index]}%`,
      shadowLeft,
      length,
    };
  }

  function renderSunScene(task) {
    const scene = sunSceneState(Number(ui.labValue));
    return `
      <div class="sun-scene" data-sun-scene>
        <span class="scene-time-tag" data-scene-caption>${esc(task.labels[scene.index])}</span>
        <span class="scene-sun" data-scene-sun style="left:${scene.left};top:${scene.top}" aria-hidden="true">☀️</span>
        <div class="scene-ground-line"></div>
        <div class="scene-shadow" data-scene-shadow style="width:${scene.length}px;left:${scene.shadowLeft}" aria-hidden="true"></div>
        <span class="scene-tree" aria-hidden="true">🌳</span>
      </div>`;
  }

  function magnetSceneState(value) {
    const closeness = Math.max(0, Math.min(5, Math.round(value)));
    const magnetLeft = 12 + closeness * 10.4;
    const moving = closeness >= 4;
    const fieldOn = closeness >= 2;
    const fieldWidth = Math.max(0, (closeness - 1) * 17);
    const labels = ["很远", "较远", "有点远", "近一些", "很近", "非常近"];
    return {
      closeness,
      magnetLeft,
      moving,
      fieldOn,
      fieldWidth,
      label: labels[closeness],
    };
  }

  function renderMagnetScene(task) {
    const scene = magnetSceneState(Number(ui.labValue));
    return `
      <div class="magnet-scene" data-magnet-scene>
        <span class="scene-caption" data-scene-caption>磁铁离小车：${scene.label}</span>
        <div class="magnet-scene-road"></div>
        <span class="scene-car ${scene.moving ? "is-moving" : ""}" data-scene-car aria-hidden="true">🚗</span>
        <div class="scene-field ${scene.fieldOn ? "is-on" : ""}" data-scene-field style="left:${scene.magnetLeft + 5}%;width:${scene.fieldWidth}px" aria-hidden="true"></div>
        <span class="scene-magnet ${scene.closeness >= 4 ? "is-close" : ""}" data-scene-magnet style="left:${scene.magnetLeft}%" aria-hidden="true">🧲</span>
      </div>`;
  }

  const MOON_PHASES = [
    { icon: "🌑", label: "新月", note: "几乎看不见" },
    { icon: "🌒", label: "蛾眉月", note: "右边细细的一弯" },
    { icon: "🌓", label: "上弦月", note: "右半边亮" },
    { icon: "🌔", label: "盈凸月", note: "亮面越来越大" },
    { icon: "🌕", label: "满月", note: "圆圆的，全部亮面" },
    { icon: "🌖", label: "亏凸月", note: "右边开始变暗" },
    { icon: "🌗", label: "下弦月", note: "左半边亮" },
    { icon: "🌘", label: "残月", note: "只剩左边细细一弯" },
  ];

  function moonSceneState(value) {
    const index = Math.max(0, Math.min(MOON_PHASES.length - 1, Math.round(value)));
    return { index, ...MOON_PHASES[index] };
  }

  function renderMoonScene(task) {
    const scene = moonSceneState(Number(ui.labValue));
    return `
      <div class="moon-scene" data-moon-scene>
        <span class="scene-caption" data-scene-caption>月相：${esc(scene.label)}</span>
        <span class="moon-star moon-star--one" aria-hidden="true">✦</span>
        <span class="moon-star moon-star--two" aria-hidden="true">✧</span>
        <span class="moon-star moon-star--three" aria-hidden="true">✦</span>
        <div class="scene-moon" data-scene-moon aria-hidden="true">${scene.icon}</div>
        <div class="moon-phase-note" data-moon-note>${esc(scene.note)}</div>
      </div>`;
  }

  function renderSliderStage(task) {
    const value = Number(ui.labValue);
    const isSun = task.scene === "sun";
    const isMoon = task.scene === "moon";
    const scene = isSun ? sunSceneState(value) : isMoon ? moonSceneState(value) : magnetSceneState(value);
    const readout = isSun ? task.labels[scene.index] : scene.label;
    const scaleLabels = isSun
      ? task.labels
      : isMoon
        ? ["新月", "上弦月", "满月", "下弦月"]
        : ["很远", "", "有点远", "", "很近", "非常近"];
    return `
      <div class="slider-stage">
        ${isSun ? renderSunScene(task) : isMoon ? renderMoonScene(task) : renderMagnetScene(task)}
        <div class="lab-control">
          <div class="lab-control-top">
            <span>${isSun ? "拖动太阳，观察影子变化" : isMoon ? "拖动月亮，连续观察月相变化" : "向右拖动，让磁铁靠近小车"}</span>
            <span class="lab-readout" data-readout>${esc(readout)}</span>
          </div>
          <input class="lab-range" data-input="lab" type="range" min="${task.min}" max="${task.max}" step="1" value="${value}" aria-label="${isSun ? "太阳在一天中的位置" : isMoon ? "月相变化" : "磁铁与小车的距离"}" />
          <div class="lab-scale">${scaleLabels.map((label) => `<span>${esc(label)}</span>`).join("")}</div>
        </div>
      </div>`;
  }

  function fishInRange(position, fishPosition) {
    return Math.abs(position - fishPosition) <= 10;
  }

  function renderFishStage(task) {
    const value = Number(ui.labValue);
    const fishIcons = ["🐠", "🐟", "🐡"];
    const fishTops = [37, 57, 41];
    const nearbyIndex = task.fishPositions.findIndex(
      (position, index) => !ui.fishCaught.has(String(index)) && fishInRange(value, position),
    );
    const caughtCount = ui.fishCaught.size;
    return `
      <div class="fish-stage">
        <div class="fish-pond" data-fish-pond>
          <span class="pond-badge">🎣 磁力钓鱼池</span>
          <span class="pond-count" data-fish-count>已钓到 ${caughtCount}/3</span>
          ${task.fishPositions
            .map((position, index) => {
              const caught = ui.fishCaught.has(String(index));
              const inRange = nearbyIndex === index;
              return `<div class="fish-toy ${inRange ? "is-in-range" : ""} ${caught ? "is-caught" : ""}" data-fish-index="${index}" style="left:${position}%;top:${fishTops[index]}%" aria-hidden="${caught ? "true" : "false"}">${fishIcons[index]}</div>`;
            })
            .join("")}
          <div class="fish-magnet-rig ${nearbyIndex >= 0 ? "is-near" : ""}" data-fish-magnet style="left:${value}%" aria-hidden="true">🧲</div>
        </div>
        <div class="fish-status" data-fish-status>${nearbyIndex >= 0 ? "✨ 磁力锁定了！快点“吸一吸”" : "把磁铁移到一条小鱼的正下方"}</div>
        <div class="lab-control">
          <div class="lab-control-top">
            <span>左右移动磁铁</span>
            <span class="lab-readout" data-readout>${caughtCount} / 3 条</span>
          </div>
          <input class="lab-range" data-input="lab" type="range" min="5" max="95" step="1" value="${value}" aria-label="磁铁在水池中的位置" />
          <div class="lab-scale"><span>← 左边</span><span>中间</span><span>右边 →</span></div>
        </div>
        <div style="display:flex;justify-content:center">
          <button class="btn btn--primary btn--large" type="button" data-action="fish-suck"><span aria-hidden="true">🧲</span> ${esc(task.actionLabel || "吸一吸")}</button>
        </div>
      </div>`;
  }

  function renderConceptVisual(visual) {
    if (!visual) return "";
    if (visual.kind === "diagram") {
      return `
        <div class="concept-board concept-board--diagram">
          <div class="concept-center">
            <span aria-hidden="true">${visual.center.icon}</span>
            <strong>${esc(visual.center.label)}</strong>
          </div>
          <div class="concept-items">
            ${visual.items
              .map(
                (item) => `
                  <div class="concept-item">
                    <span aria-hidden="true">${item.icon}</span>
                    <strong>${esc(item.label)}</strong>
                  </div>`,
              )
              .join("")}
          </div>
        </div>`;
    }
    if (visual.kind === "compare") {
      return `
        <div class="concept-board concept-board--compare">
          <div class="concept-compare-grid">
            ${[visual.left, visual.right]
              .map(
                (side) => `
                  <div class="concept-side">
                    <div class="concept-side-title"><span aria-hidden="true">${side.icon}</span>${esc(side.title)}</div>
                    <ul>${side.items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
                  </div>`,
              )
              .join("")}
          </div>
          ${
            visual.shared?.length
              ? `<div class="concept-shared"><strong>共同点</strong>${visual.shared.map((item) => `<span>${esc(item)}</span>`).join("")}</div>`
              : ""
          }
        </div>`;
    }
    if (visual.kind === "flow") {
      return `
        <div class="concept-board concept-board--flow">
          ${visual.steps
            .map(
              (step, index) => `
                <div class="concept-flow-step">
                  <span class="concept-flow-number">${index + 1}</span>
                  <span class="concept-flow-icon" aria-hidden="true">${step.icon}</span>
                  <div><strong>${esc(step.label)}</strong>${step.note ? `<small>${esc(step.note)}</small>` : ""}</div>
                </div>
                ${index < visual.steps.length - 1 ? `<span class="concept-flow-arrow" aria-hidden="true">→</span>` : ""}`,
            )
            .join("")}
        </div>`;
    }
    if (visual.kind === "table") {
      return `
        <div class="concept-board concept-board--table">
          <div class="concept-table-head"><span>${esc(visual.columns[0])}</span><span>${esc(visual.columns[1])}</span></div>
          ${visual.rows
            .map(
              (row) => `
                <div class="concept-table-row">
                  <strong><span aria-hidden="true">${row.icon}</span>${esc(row.label)}</strong>
                  <span>${esc(row.note)}</span>
                </div>`,
            )
            .join("")}
        </div>`;
    }
    return "";
  }

  function renderConceptStage(task) {
    const scene = task.image
      ? `
        <figure class="concept-scene ${task.imageFit === "contain" ? "is-contain" : ""}">
          <img src="${esc(task.image)}" alt="${esc(task.imageAlt || "")}" loading="lazy" decoding="async" />
          <figcaption>${esc(task.imageCaption || task.title)}</figcaption>
        </figure>`
      : "";
    return `
      <div class="concept-stage">
        ${scene}
        ${renderConceptVisual(task.visual)}
        <div class="concept-copy">
          <p class="concept-lead">${esc(task.prompt)}</p>
          <ul class="fact-list">
            ${task.facts.map((fact) => `<li><span>${esc(fact)}</span></li>`).join("")}
          </ul>
          <div class="concept-think">
            <strong>🤔 想一想</strong>
            <span>${esc(task.think)}</span>
          </div>
        </div>
      </div>`;
  }

  function plantSimState(values) {
    if (values.water === "tooMuch") {
      return { tone: "bad", icon: "🥀", label: "土壤积水，根呼吸不畅，叶片开始发黄。" };
    }
    if (values.water === "tooLittle") {
      return { tone: "bad", icon: "🥀", label: "缺水了，叶片打蔫，茎也弯了下来。" };
    }
    if (values.light === "dark") {
      return { tone: "bad", icon: "🪴", label: "光照不足，叶片颜色变淡，长得又细又弱。" };
    }
    if (values.air === "stuffy") {
      return { tone: "bad", icon: "🪴", label: "环境不通风，植物长势变弱，还容易生病。" };
    }
    return { tone: "good", icon: "🌻", label: "水适量、光照足、通风好，植物枝叶舒展，长势良好！" };
  }

  function plantSimSVG(values, state) {
    const leafColor = state.tone === "good" ? "#58c27d" : state.tone === "bad" ? "#b8a55d" : "#8cbf72";
    const droop = state.tone === "bad" ? "rotate(7 160 155)" : "rotate(0 160 155)";
    const flower = state.tone === "good" ? `<circle cx="160" cy="64" r="17" fill="#ffd24c" stroke="#243746" stroke-width="3"/><circle cx="160" cy="64" r="7" fill="#ff9a68" stroke="#243746" stroke-width="2.5"/>` : "";
    const extra =
      values.water === "tooMuch"
        ? `<path d="M82 190c18-8 35-8 52 0s34 8 50 0" fill="none" stroke="#4c91e8" stroke-width="8" stroke-linecap="round" opacity=".7"/>`
        : values.water === "tooLittle"
          ? `<path d="M100 196l12-7 12 7M182 196l12-7 12 7" fill="none" stroke="#b7794d" stroke-width="3" stroke-linecap="round"/>`
          : `<circle cx="244" cy="76" r="18" fill="#ffe16b" stroke="#243746" stroke-width="3"/><path d="M244 42v8M272 50l-6 6M280 78h-9" stroke="#243746" stroke-width="3" stroke-linecap="round"/>`;
    return `
      <svg class="sim-svg sim-svg--plant" viewBox="0 0 320 220" role="img" aria-label="植物照料模拟">
        <rect width="320" height="220" rx="22" fill="#eef8ff"/>
        <path d="M0 175c50-17 98-17 152 0s118 16 168 0v45H0Z" fill="#d7efc0"/>
        ${extra}
        <g transform="${droop}">
          <path d="M160 158V86" stroke="#4c9b62" stroke-width="9" stroke-linecap="round"/>
          <path d="M160 120c-33-3-48-20-50-41 29 0 47 14 50 41z" fill="${leafColor}" stroke="#243746" stroke-width="3" stroke-linejoin="round"/>
          <path d="M160 104c30-4 46-19 50-40-27 0-46 13-50 40z" fill="${leafColor}" stroke="#243746" stroke-width="3" stroke-linejoin="round"/>
          <path d="M160 138c-25-1-39-13-43-31 23 1 38 11 43 31z" fill="${leafColor}" stroke="#243746" stroke-width="3" stroke-linejoin="round"/>
          ${flower}
        </g>
        <path d="M105 155h110l-14 55h-82z" fill="#f29a66" stroke="#243746" stroke-width="3.5" stroke-linejoin="round"/>
        <rect x="98" y="148" width="124" height="17" rx="8" fill="#ffc777" stroke="#243746" stroke-width="3.5"/>
        <text x="160" y="194" text-anchor="middle" font-size="14" font-weight="800" fill="#243746">${esc(values.water === "just" ? "适量浇水" : values.water === "tooMuch" ? "浇水过多" : "浇水过少")}</text>
      </svg>`;
  }

  function boatSimState(values) {
    if (values.waterproof === "no") return { tone: "bad", icon: "💧", label: "船舱进水了！先给船体做防水处理。", tilt: 3, sink: 15 };
    if (values.load === "side") return { tone: "bad", icon: "⚖️", label: "重物全放一边，船身歪斜，容易翻船。", tilt: 15, sink: 2 };
    if (values.hull === "narrow") return { tone: "bad", icon: "🛶", label: "船底太窄，船身左右摇晃，不够平稳。", tilt: 5, sink: 1 };
    if (values.mast === "high") return { tone: "mid", icon: "⛵", label: "船能浮起来，但桅杆太高，遇到风容易摇晃。", tilt: 9, sink: 0 };
    return { tone: "good", icon: "⛵", label: "宽船底、低桅杆、做好防水、重物放正：船身平稳，船舱不进水！", tilt: 0, sink: 0 };
  }

  function boatSimSVG(values, state) {
    const wide = values.hull === "wide";
    const mastHeight = values.mast === "high" ? 88 : 50;
    const hullPath = wide
      ? "M84 143Q210 180 336 143L310 180Q210 204 110 180Z"
      : "M142 143Q210 166 278 143L260 180Q210 194 160 180Z";
    const cargo = values.load === "center" ? [196, 210, 224] : [278, 290, 302];
    const leak = values.waterproof === "no" ? `<path d="M178 132v32M210 126v38M240 132v32" stroke="#4c91e8" stroke-width="5" stroke-linecap="round" stroke-dasharray="5 7"/>` : "";
    return `
      <svg class="sim-svg sim-svg--boat" viewBox="0 0 420 230" role="img" aria-label="小船下水测试模拟">
        <defs>
          <linearGradient id="boatWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fe6ee"/><stop offset="1" stop-color="#42b6d1"/></linearGradient>
        </defs>
        <rect width="420" height="230" rx="22" fill="#e8f7ff"/>
        <rect y="145" width="420" height="85" fill="url(#boatWater)"/>
        <path d="M0 154c50-16 86 12 140 0s92-14 142 0 98 10 138-3" fill="none" stroke="#fff" stroke-width="4" opacity=".55"/>
        <g transform="translate(0 ${state.sink}) rotate(${state.tilt} 210 160)">
          <path d="${hullPath}" fill="#ff936e" stroke="#243746" stroke-width="4" stroke-linejoin="round"/>
          <path d="M118 157Q210 184 302 157" fill="none" stroke="#fff4d5" stroke-width="5" opacity=".8"/>
          <path d="M210 145V${145 - mastHeight}" stroke="#243746" stroke-width="5" stroke-linecap="round"/>
          <path d="M214 ${145 - mastHeight + 8}l58 34h-58z" fill="#fff8e8" stroke="#243746" stroke-width="3.5" stroke-linejoin="round"/>
          <path d="M206 ${145 - mastHeight + 14}l-43 28h43z" fill="#ffd24c" stroke="#243746" stroke-width="3.5" stroke-linejoin="round"/>
          ${cargo.map((x, index) => `<circle cx="${x}" cy="${136 - (index === 1 ? 6 : 0)}" r="10" fill="#7c69e7" stroke="#243746" stroke-width="2.5"/>`).join("")}
          ${leak}
        </g>
        <text x="210" y="214" text-anchor="middle" font-size="14" font-weight="800" fill="#243746">${esc(values.waterproof === "no" ? "船舱正在进水…" : values.load === "side" ? "船身明显倾斜" : state.tone === "good" ? "平稳漂浮，可以继续测试载重" : "还要继续改进")}</text>
      </svg>`;
  }

  function renderSimStage(task) {
    const values = ui.simValues || {};
    const state = task.scene === "boat" ? boatSimState(values) : plantSimState(values);
    const svg = task.scene === "boat" ? boatSimSVG(values, state) : plantSimSVG(values, state);
    return `
      <div class="sim-stage">
        <div class="sim-preview sim-preview--${task.scene} sim-preview--${state.tone}">
          ${svg}
          <div class="sim-status"><span aria-hidden="true">${state.icon}</span><span>${esc(state.label)}</span></div>
        </div>
        <div class="sim-controls">
          ${task.controls
            .map(
              (control) => `
                <div class="sim-control-row">
                  <span class="sim-control-label"><span aria-hidden="true">${control.icon}</span>${esc(control.label)}</span>
                  <div class="sim-options" role="group" aria-label="${esc(control.label)}">
                    ${control.choices
                      .map(
                        (choice) => `
                          <button class="sim-option ${values[control.key] === choice.value ? "is-selected" : ""}" type="button" data-action="sim-option" data-key="${esc(control.key)}" data-value="${esc(choice.value)}" aria-pressed="${values[control.key] === choice.value}">
                            <span aria-hidden="true">${choice.icon}</span>${esc(choice.label)}
                          </button>`,
                      )
                      .join("")}
                  </div>
                </div>`,
            )
            .join("")}
        </div>
      </div>`;
  }

  function renderTaskStage(task, lesson) {
    if (task.type === "concept") return renderConceptStage(task);
    if (task.type === "sim") return renderSimStage(task);
    if (task.type === "pick" || task.type === "pickMany") return renderPickStage(task);
    if (task.type === "sort") return renderSortStage(task);
    if (task.type === "match") return renderMatchStage(task, lesson);
    if (task.type === "puzzle") return renderPuzzleStage(task, lesson);
    if (task.type === "sequence") return renderSequenceStage(task, lesson);
    if (task.type === "measure") return renderMeasureStage(task);
    if (task.type === "slider") return renderSliderStage(task);
    if (task.type === "fish") return renderFishStage(task);
    return "";
  }

  function needsConfirmButton(task) {
    return ["pick", "pickMany", "sort", "measure", "slider", "sim"].includes(task.type);
  }

  function confirmLabel(task) {
    if (task.actionLabel) return task.actionLabel;
    if (task.type === "pickMany") return "确认答案";
    return "确认答案";
  }

  function renderMission() {
    const lesson = currentLesson();
    if (!lesson) {
      ui.view = "home";
      renderHome();
      return;
    }
    const task = currentTask();
    const island = lesson.island;
    const isConcept = task.type === "concept";
    const isLastTask = ui.taskIndex === lesson.tasks.length - 1;
    const phaseLabel = isConcept ? "知识讲解" : isLastTask ? "迁移挑战" : "互动探索";
    const headPrompt = isConcept ? "先听星芽讲一讲，再观察图示、读一读要点，最后想一想。" : task.prompt;
    const progressDots = lesson.tasks
      .map(
        (_, index) =>
          `<span class="progress-dot ${index < ui.taskIndex ? "is-done" : ""} ${index === ui.taskIndex ? "is-current" : ""}"></span>`,
      )
      .join("");
    const parentCoach =
      state.profile.coPlay && lesson.parent
        ? `<div class="parent-coach"><strong>👨‍👩‍👧 亲子共玩引导</strong><span>${esc(lesson.parent.ask)}</span></div>`
        : "";
    const successPanel = ui.taskSolved && !isConcept
      ? `
        <div class="success-panel" role="status">
          <div class="success-copy">
            <span class="success-icon" aria-hidden="true">✓</span>
            <div>
              <strong>${isLastTask ? "全部发现到手！" : "发现成功，给自己点个赞！"}</strong>
              <p>${esc(task.explain)}</p>
            </div>
          </div>
          <button class="btn btn--success btn--large" type="button" data-action="next-task">${isLastTask ? "完成探险" : "带着发现继续"} <span class="btn-arrow" aria-hidden="true">→</span></button>
        </div>`
      : "";
    const conceptFoot = `
      <div class="task-foot task-foot--concept">
        <div class="task-foot-left">
          <button class="btn btn--soft" type="button" data-action="speak-task"><span aria-hidden="true">↻</span> 再听一遍讲解</button>
          <span class="task-foot-note">讲解环节不计错，先听懂再动手</span>
        </div>
        <div class="task-foot-right">
          <button class="btn btn--primary btn--large" type="button" data-action="next-task">我明白了，继续 <span class="btn-arrow" aria-hidden="true">→</span></button>
        </div>
      </div>`;
    const taskFoot = isConcept
      ? conceptFoot
      : ui.taskSolved
        ? ""
        : `
        <div class="task-foot">
          <div class="task-foot-left">
            <button class="btn btn--soft" type="button" data-action="show-hint"><span aria-hidden="true">💡</span> 给我一点提示</button>
            <span class="task-foot-note">${task.type === "match" || task.type === "puzzle" ? "全部配对成功会出现发现卡" : task.type === "sequence" ? "每点对一步，顺序就会亮起来" : task.type === "sim" ? "先调整条件，再点按钮观察结果" : "答错不扣分，可以放心尝试"}</span>
          </div>
          <div class="task-foot-right">
            ${
              needsConfirmButton(task)
                ? `<button class="btn btn--primary btn--large" type="button" data-action="confirm-answer">${esc(confirmLabel(task))} <span class="btn-arrow" aria-hidden="true">→</span></button>`
                : ""
            }
          </div>
        </div>`;

    screenEl.innerHTML = `
      <div class="mission-view" data-island="${island.id}">
        <div class="mission-top">
          <div class="mission-meta">
            <button class="back-btn" type="button" data-action="back-island" aria-label="返回${esc(island.title)}">←</button>
            <span class="mission-icon" aria-hidden="true">${lesson.icon}</span>
            <div class="mission-meta-copy">
              <span>${esc(island.title)} · ${esc(lesson.code)} ${esc(lesson.title)}</span>
              <strong>${esc(lesson.short)}</strong>
            </div>
          </div>
          <div class="mission-tools">
            <div class="progress-dots" aria-label="本关进度 ${ui.taskIndex + 1}/${lesson.tasks.length}">${progressDots}</div>
            ${isConcept ? "" : `<button class="tool-btn" type="button" data-action="show-hint"><span aria-hidden="true">💡</span> 提示</button>`}
            <button class="tool-btn" type="button" data-action="open-parent-guide"><span aria-hidden="true">👨‍👩‍👧</span> 亲子辅导</button>
          </div>
        </div>

        <section class="task-shell" aria-labelledby="task-title">
          <div class="task-head">
            <img class="task-mascot" src="assets/mascot.svg" alt="星芽" />
            <div class="task-head-copy">
              <div class="task-eyebrow"><span>${phaseLabel} ${ui.taskIndex + 1} / ${lesson.tasks.length}</span> ${esc(task.title)}</div>
              <h1 class="task-title" id="task-title">${esc(task.title)}</h1>
              <p class="task-prompt">${esc(headPrompt)}</p>
            </div>
            <button class="speaker-btn" type="button" data-action="speak-task" aria-label="${isConcept ? "听知识讲解" : "朗读题目"}"><span aria-hidden="true">🔊</span> ${isConcept ? "听讲解" : "读题"}</button>
          </div>
          ${parentCoach}
          ${renderFeedback()}
          <div class="task-stage">${renderTaskStage(task, lesson)}</div>
          ${successPanel}
          ${taskFoot}
        </section>
      </div>`;
  }

  function registerWrong(message) {
    const task = currentTask();
    const firstMistake = !ui.session.wrongByTask[ui.taskIndex];
    const lessonId = ui.lessonId;
    const taskIndex = ui.taskIndex;
    ui.session.totalMistakes += 1;
    ui.session.wrongByTask[ui.taskIndex] = (ui.session.wrongByTask[ui.taskIndex] || 0) + 1;
    ui.feedback = {
      type: "error",
      text: message || task.hint,
    };
    playSound("wrong");
    if (firstMistake) {
      window.setTimeout(() => {
        if (
          ui.view === "mission" &&
          ui.lessonId === lessonId &&
          ui.taskIndex === taskIndex &&
          ui.session &&
          ui.session.wrongByTask[taskIndex] === 1 &&
          !ui.taskSolved
        ) {
          playUiVoice("encourage");
        }
      }, 180);
    }
  }

  function completeTask() {
    const lessonId = ui.lessonId;
    const taskIndex = ui.taskIndex;
    ui.taskSolved = true;
    ui.transitioning = false;
    ui.feedback = null;
    ui.hintVisible = false;
    playSound("correct");
    launchConfetti(36);
    render();
    window.setTimeout(() => {
      if (ui.view === "mission" && ui.lessonId === lessonId && ui.taskIndex === taskIndex && ui.taskSolved) {
        playTaskVoice("explain");
      }
    }, 1000);
  }

  function finishTaskAfterDelay(delay = 480) {
    const lessonId = ui.lessonId;
    const taskIndex = ui.taskIndex;
    ui.transitioning = true;
    render();
    window.setTimeout(() => {
      if (
        !ui.transitioning ||
        ui.taskSolved ||
        ui.view !== "mission" ||
        ui.lessonId !== lessonId ||
        ui.taskIndex !== taskIndex
      ) {
        return;
      }
      completeTask();
    }, delay);
  }

  function updateStreak() {
    const today = localDateKey();
    if (state.streak.lastDate === today) return;
    state.streak.count = state.streak.lastDate === yesterdayDateKey() ? state.streak.count + 1 : 1;
    state.streak.lastDate = today;
  }

  function finishMission() {
    const lesson = currentLesson();
    if (!lesson) return;
    stopVoice();
    const session = ui.session;
    let stars = 3;
    if (session.totalMistakes > 0 || session.hints > 0) stars = 2;
    if (session.totalMistakes >= 3 || (session.hints > 0 && session.totalMistakes > 0)) stars = 1;
    const previousBadges = computeBadges();
    const previous = getProgress(lesson.id);
    state.progress[lesson.id] = {
      stars: Math.max(previous?.stars || 0, stars),
      lastStars: stars,
      attempts: (previous?.attempts || 0) + 1,
      completedAt: new Date().toISOString(),
      needsReview: stars < 3,
    };
    state.lastLesson = lesson.id;
    state.totalSessions += 1;
    updateStreak();
    const newBadges = computeBadges().filter((badge) => !previousBadges.some((old) => old.id === badge.id));
    saveState();
    ui.lastComplete = {
      lessonId: lesson.id,
      stars,
      lastStars: stars,
      newBadges,
      mistakes: session.totalMistakes,
      hints: session.hints,
    };
    ui.view = "complete";
    ui.session = null;
    render();
    window.scrollTo({ top: 0, behavior: "auto" });
    playSound("complete");
    launchConfetti(100);
    window.setTimeout(() => {
      if (ui.view === "complete" && ui.lastComplete?.lessonId === lesson.id) {
        playUiVoice("complete");
      }
    }, 1700);
  }

  function renderComplete() {
    const data = ui.lastComplete;
    const lesson = LESSON_MAP.get(data?.lessonId);
    if (!lesson) {
      ui.view = "home";
      renderHome();
      return;
    }
    const island = lesson.island;
    const next = getLessonAfter(lesson.id);
    const allComplete = isAllComplete();
    const stars = data.stars;
    const message =
      stars === 3
        ? "一次通关！你的观察力和判断力都亮闪闪。"
        : stars === 2
          ? "认真思考后全部完成，再挑战一次就能点亮三星！"
          : "你没有放弃，完成了最重要的探索；再玩一次一定会更熟练。";
    const nextButton =
      allComplete && !next
        ? `<button class="btn btn--primary btn--large btn--wide" type="button" data-action="open-certificate"><span aria-hidden="true">🏆</span> 领取通关证书</button>`
        : next
          ? `<button class="btn btn--primary btn--large btn--wide" type="button" data-action="next-lesson"><span>下一站：${esc(next.short)}</span><span class="btn-arrow" aria-hidden="true">→</span></button>`
          : `<button class="btn btn--primary btn--large btn--wide" type="button" data-action="home"><span>回到探索地图</span><span class="btn-arrow" aria-hidden="true">→</span></button>`;
    const badgesHTML = data.newBadges.length
      ? `<div class="new-badge-toast"><span aria-hidden="true">${data.newBadges[0].icon}</span><div><strong>解锁新徽章：${esc(data.newBadges[0].name)}</strong><br>${data.newBadges.length > 1 ? `还获得了 ${data.newBadges.slice(1).map((badge) => esc(badge.name)).join("、")}` : "太棒了，把它收进你的探险徽章册！"}</div></div>`
      : "";

    screenEl.innerHTML = `
      <div class="complete-view" data-island="${island.id}">
        <div class="back-row">
          <button class="back-btn" type="button" data-action="back-island"><span aria-hidden="true">←</span> 返回${esc(island.title)}</button>
          <button class="back-btn" type="button" data-action="home"><span aria-hidden="true">🗺️</span> 探索地图</button>
        </div>

        <section class="complete-hero">
          <span class="complete-badge">✦ 第 ${lesson.code} 站 · 探索完成</span>
          <h1 class="complete-title">${esc(lesson.short)}，完成！</h1>
          <p class="complete-sub">${esc(lesson.title)} · ${esc(island.title)}</p>
          <div class="complete-stars" aria-label="本次获得 ${stars} 颗星">
            ${[1, 2, 3].map((star) => `<span class="complete-star ${star <= stars ? "is-on" : ""}" aria-hidden="true">★</span>`).join("")}
          </div>
          <p class="complete-message">${message}</p>
        </section>

        <div class="complete-body">
          <section class="knowledge-card">
            <div class="knowledge-eyebrow">🎒 新知识卡已收入科学背包</div>
            <div class="knowledge-head">
              <span class="knowledge-emoji" aria-hidden="true">${lesson.card.emoji}</span>
              <h2>${esc(lesson.card.title)}</h2>
            </div>
            <p class="knowledge-summary">${esc(lesson.card.summary)}</p>
            <ul class="fact-list">
              ${lesson.card.facts.map((fact) => `<li><span>${esc(fact)}</span></li>`).join("")}
            </ul>
          </section>

          <aside class="complete-side">
            ${badgesHTML}
            <section class="parent-takeaway">
              <span class="takeaway-label">👨‍👩‍👧 家长陪玩一分钟</span>
              <h3>把发现聊出来</h3>
              <p>${esc(lesson.parent.ask)}</p>
              <h3 style="margin-top:11px">回家试一试</h3>
              <p>${esc(lesson.parent.home)}</p>
            </section>
            <div class="next-actions">
              ${nextButton}
              <button class="btn" type="button" data-action="replay-lesson"><span aria-hidden="true">↻</span> 再玩一次</button>
              <button class="btn" type="button" data-action="open-lesson-labs" data-id="${lesson.id}"><span aria-hidden="true">🧪</span> 亲子实验</button>
            </div>
          </aside>
        </div>
      </div>`;
  }

  function renderOnboardingModal() {
    const avatar = getAvatar(ui.onboardingAvatar);
    const soloSelected = ui.onboardingMode === "solo";
    const coSelected = ui.onboardingMode === "co";
    return `
      <div class="modal-backdrop modal-backdrop--onboarding">
        <div class="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
          <div class="onboarding-art">
            <img src="assets/mascot.svg" alt="科学向导星芽" />
            <div>
              <h2>嗨，小小科学家！</h2>
              <p>我是星芽。准备好去四座科学岛，把课本里的秘密玩明白了吗？</p>
              ${onboardingIslandStrip()}
            </div>
          </div>
          <form class="onboarding-form" id="onboarding-form">
            <span class="onboarding-kicker">✦ 科学奇遇岛 · 探险登记处</span>
            <h1 id="onboarding-title">先告诉我，你是谁？</h1>
            <p>这些信息只保存在你的浏览器里，随时可以在家长中心修改。</p>

            <label class="field-label" for="onboarding-name">小科学家的名字</label>
            <input class="text-input" id="onboarding-name" data-input="onboarding-name" type="text" maxlength="12" value="${esc(ui.onboardingName)}" placeholder="例如：小满" autocomplete="off" />

            <label class="field-label" style="margin-top:14px">选一个探险头像</label>
            <div class="avatar-grid">
              ${AVATARS.map(
                (item) => `
                  <button class="avatar-btn ${item.id === ui.onboardingAvatar ? "is-selected" : ""}" type="button" data-action="onboarding-avatar" data-id="${item.id}" aria-pressed="${item.id === ui.onboardingAvatar}">
                    <span aria-hidden="true">${item.icon}</span><span>${esc(item.name)}</span>
                  </button>`,
              ).join("")}
            </div>

            <label class="field-label">今天想怎么玩？</label>
            <div class="mode-grid">
              <button class="mode-card ${soloSelected ? "is-selected" : ""}" type="button" data-action="onboarding-mode" data-mode="solo" aria-pressed="${soloSelected}">
                <span aria-hidden="true">🧒</span>
                <span><strong>我自己玩</strong><small>语音读题、提示和即时讲解，独立闯关</small></span>
              </button>
              <button class="mode-card ${coSelected ? "is-selected" : ""}" type="button" data-action="onboarding-mode" data-mode="co" aria-pressed="${coSelected}">
                <span aria-hidden="true">👨‍👩‍👧</span>
                <span><strong>和家长一起玩</strong><small>每关多一条家长提问引导，边玩边聊</small></span>
              </button>
            </div>

            <label class="check-row">
              <input type="checkbox" data-change="onboarding-sound" ${ui.onboardingSound ? "checked" : ""} />
              <span>开启真人感讲解、场景音效与轻提示音（推荐）</span>
            </label>

            <button class="btn btn--primary btn--large onboarding-submit" type="submit" data-action="onboarding-start">
              <span>${avatar.icon} 出发探险</span><span class="btn-arrow" aria-hidden="true">→</span>
            </button>
            <button class="onboarding-skip" type="button" data-action="onboarding-skip">先用默认名字，直接进去看看</button>
          </form>
        </div>
      </div>`;
  }

  function renderParentModal() {
    const tab = ui.parentTab;
    const completed = getCompletedCount();
    const totalStars = getStarsEarned();
    const threeStars = ALL_LESSONS.filter((lesson) => getProgress(lesson.id)?.stars === 3).length;
    const reviewLessons = getReviewLessons();
    let body = "";

    if (tab === "report") {
      const unitReports = CURRICULUM.map((island) => {
        const lessons = ALL_LESSONS.filter((lesson) => lesson.islandId === island.id);
        const count = getCompletedCount(lessons);
        const percent = Math.round((count / lessons.length) * 100);
        return `
          <div class="report-unit">
            <div class="report-unit-head">
              <strong>${island.order}. ${esc(island.title)}</strong>
              <span>${count}/${lessons.length} 关 · ${getStarsEarned(lessons)}/${lessons.length * 3} ★</span>
            </div>
            <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${percent}%"></div></div>
            <div class="report-lessons" style="margin-top:10px">
              ${lessons
                .map((lesson) => {
                  const progress = getProgress(lesson.id);
                  return `<span class="report-lesson-chip ${progress ? "is-done" : ""}">${progress ? "✓" : "○"} ${esc(lesson.code)} ${esc(lesson.short)} ${progress ? `· ${"★".repeat(progress.stars)}` : ""}</span>`;
                })
                .join("")}
            </div>
          </div>`;
      }).join("");
      body = `
        <div class="report-overview">
          <div class="report-stat"><span>已完成关卡</span><strong>${completed}/${TOTAL_LESSONS}</strong></div>
          <div class="report-stat"><span>知识星总数</span><strong>${totalStars}/${MAX_STARS}</strong></div>
          <div class="report-stat"><span>三星熟练关卡</span><strong>${threeStars}</strong></div>
          <div class="report-stat"><span>连续探索</span><strong>${state.streak.count} 天</strong></div>
        </div>
        ${unitReports}
        <div class="review-box">
          <h3>🎯 建议再玩一次的关卡</h3>
          <p>${reviewLessons.length ? "这些关卡曾用到提示或出现失误。让孩子自己重玩并达到 3 星，比直接讲答案更有效。" : "太棒了！目前没有需要重点复习的关卡。可以任选一关，让孩子当“小老师”讲给您听。"}</p>
          <div class="review-list">
            ${
              reviewLessons.length
                ? reviewLessons
                    .map(
                      (lesson) => `
                        <div class="review-item">
                          <div><strong>${esc(lesson.icon)} ${esc(lesson.short)}</strong><span>${esc(lesson.island.title)} · 最佳 ${getProgress(lesson.id)?.stars || 0} 星</span></div>
                          <button class="btn btn--soft" type="button" data-action="start-review" data-id="${lesson.id}">再玩一次</button>
                        </div>`,
                    )
                    .join("")
                : `<div class="review-item"><div><strong>🌟 保持好奇心</strong><span>可以打开“亲子实验”，换一种方式巩固知识。</span></div></div>`
            }
          </div>
        </div>`;
    } else if (tab === "labs") {
      body = `
        <div class="labs-hero">
          <img src="assets/family-lab.webp" width="1400" height="933" alt="家长在旁引导，孩子测试自制小船的载重量，桌面摆有植物幼苗、直尺和设计草图" loading="lazy" decoding="async" />
          <div class="labs-hero-copy">
            <span class="takeaway-label">🧪 一起动手</span>
            <h3>陪孩子做一次，胜过讲十遍</h3>
            <p>先猜一猜，再动手验证；做完以后，请孩子当小老师，把发现讲给您听。</p>
          </div>
        </div>
        <div class="labs-intro">
          <h3>🧪 ${PARENT_LABS.length} 个低门槛亲子实验</h3>
          <p>每个实验都配套一关科学任务。先让孩子预测，再一起动手验证；过程中多问“你发现了什么”，少急着给结论。</p>
        </div>
        <div class="lab-grid">
          ${PARENT_LABS.map(
            (lab) => `
              <details class="lab-card" ${ui.labFocus === lab.id ? "open" : ""}>
                <summary>
                  <span class="lab-card-icon" aria-hidden="true">${lab.icon}</span>
                  <span class="lab-card-title"><strong>${esc(lab.title)}</strong><span>${esc(lab.tag)} · ${esc(lab.duration)}</span></span>
                  <span class="lab-card-chevron" aria-hidden="true">⌄</span>
                </summary>
                <div class="lab-card-body">
                  <div class="lab-meta"><span>适合 7—8 岁</span><span>${esc(lab.duration)}</span><span>${esc(lab.tag)}</span></div>
                  <h4>要准备</h4>
                  <ul>${lab.materials.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
                  <h4>这样做</h4>
                  <ol>${lab.steps.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
                  <div class="lab-ask"><strong>边做边问：</strong>${esc(lab.ask)}</div>
                  <div class="lab-safety"><strong>安全提醒：</strong>${esc(lab.safety)}</div>
                  <div class="lab-card-actions"><button class="btn btn--soft" type="button" data-action="open-lab-lesson" data-id="${lab.lessonId}">玩对应关卡 →</button></div>
                </div>
              </details>`,
          ).join("")}
        </div>`;
    } else {
      const solo = !state.profile.coPlay;
      const co = state.profile.coPlay;
      body = `
        <div class="settings-grid">
          <section class="settings-section">
            <h3>🧒 孩子资料</h3>
            <p>名字和头像只用于游戏内的个性化鼓励。</p>
            <label class="field-label" for="profile-name">称呼</label>
            <input class="text-input" id="profile-name" data-change="profile-name" type="text" maxlength="12" value="${esc(state.profile.name)}" />
            <label class="field-label" style="margin-top:12px">头像</label>
            <div class="avatar-grid avatar-grid--compact">
              ${AVATARS.map(
                (avatar) => `
                  <button class="avatar-btn ${avatar.id === state.profile.avatar ? "is-selected" : ""}" type="button" data-action="settings-avatar" data-id="${avatar.id}" aria-pressed="${avatar.id === state.profile.avatar}">
                    <span aria-hidden="true">${avatar.icon}</span><span>${esc(avatar.name)}</span>
                  </button>`,
              ).join("")}
            </div>
          </section>

          <section class="settings-section">
            <h3>🎮 游戏方式</h3>
            <p>切换后立即生效，进度不会丢失。</p>
            <div class="mode-grid">
              <button class="mode-card ${solo ? "is-selected" : ""}" type="button" data-action="settings-mode" data-mode="solo" aria-pressed="${solo}">
                <span aria-hidden="true">🧒</span><span><strong>孩子自己玩</strong><small>保留读题、提示与即时讲解</small></span>
              </button>
              <button class="mode-card ${co ? "is-selected" : ""}" type="button" data-action="settings-mode" data-mode="co" aria-pressed="${co}">
                <span aria-hidden="true">👨‍👩‍👧</span><span><strong>亲子共玩</strong><small>每题上方显示家长引导问题</small></span>
              </button>
            </div>
            <label class="check-row" style="margin-top:8px">
              <input type="checkbox" data-change="settings-sound" ${state.settings.sound ? "checked" : ""} />
              <span>声音总开关</span>
            </label>
            <div class="sound-mix-grid" aria-label="分层声音设置">
              <label class="check-row">
                <input type="checkbox" data-change="settings-voice" ${state.settings.voice ? "checked" : ""} />
                <span>🗣️ 语音讲解：题干、提示、反馈</span>
              </label>
              <label class="check-row">
                <input type="checkbox" data-change="settings-sfx" ${state.settings.sfx ? "checked" : ""} />
                <span>✨ 互动音效：点击、答对、通关</span>
              </label>
              <label class="check-row">
                <input type="checkbox" data-change="settings-ambient" ${state.settings.ambient ? "checked" : ""} />
                <span>🎵 场景环境音：四岛主题背景</span>
              </label>
            </div>
          </section>

          <section class="settings-section settings-section--full">
            <h3>🏆 成长记录</h3>
            <p>可以打印当前探险证书，或清空进度重新开始。清空不会删除孩子名字和设置。</p>
            <div class="settings-actions">
              <button class="btn btn--primary" type="button" data-action="open-certificate"><span aria-hidden="true">🏆</span> 查看 / 打印探险证书</button>
              <button class="btn btn--danger" type="button" data-action="reset-progress"><span aria-hidden="true">↺</span> 清空闯关进度</button>
            </div>
            <p class="curriculum-note"><strong>课程范围：</strong>对齐人教鄂教版（通常简称人教版）小学科学二年级上册（2026 秋，第一单元“植物的生长”、第二单元“水和空气”、第三单元“常见的力”、第四单元“制作小船”）与下册（2026 春，第一单元“了解天气”、第二单元“太阳月亮四季”、第三单元“观察小动物”、第四单元“从自然世界到人工世界”），共 8 个单元、24 课。游戏题目、文案、图示均为原创；北京市各区、校科学教材选用可能不同，请以学校实际发放课本为准。本产品为非官方亲子学习游戏。</p>
          </section>
        </div>`;
    }

    return `
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="parent-modal-title">
          <div class="modal-head">
            <div class="modal-title-wrap">
              <h2 id="parent-modal-title">👨‍👩‍👧 家长中心</h2>
              <p>不替孩子抢答，陪孩子把“为什么”说清楚。</p>
            </div>
            <button class="modal-close" type="button" data-action="modal-close" aria-label="关闭家长中心">×</button>
          </div>
          <div class="modal-body">
            <div class="tabs" role="tablist" aria-label="家长中心栏目">
              <button class="tab-btn ${tab === "report" ? "is-active" : ""}" type="button" data-action="parent-tab" data-tab="report" role="tab" aria-selected="${tab === "report"}">📊 学习报告</button>
              <button class="tab-btn ${tab === "labs" ? "is-active" : ""}" type="button" data-action="parent-tab" data-tab="labs" role="tab" aria-selected="${tab === "labs"}">🧪 亲子实验</button>
              <button class="tab-btn ${tab === "settings" ? "is-active" : ""}" type="button" data-action="parent-tab" data-tab="settings" role="tab" aria-selected="${tab === "settings"}">⚙️ 设置与证书</button>
            </div>
            ${body}
          </div>
        </div>
      </div>`;
  }

  function renderBackpackModal() {
    const selectedLesson = ui.selectedCard ? LESSON_MAP.get(ui.selectedCard) : null;
    const selectedProgress = selectedLesson ? getProgress(selectedLesson.id) : null;
    const unlockedCount = getCompletedCount();
    return `
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="backpack-title">
          <div class="modal-head">
            <div class="modal-title-wrap">
              <h2 id="backpack-title">🎒 我的科学背包</h2>
              <p>每完成一关，就能收集一张知识卡。已收集 ${unlockedCount}/${TOTAL_LESSONS} 张。</p>
            </div>
            <button class="modal-close" type="button" data-action="modal-close" aria-label="关闭科学背包">×</button>
          </div>
          <div class="modal-body">
            <div class="backpack-layout">
              <div class="card-grid">
                ${ALL_LESSONS.map((lesson) => {
                  const progress = getProgress(lesson.id);
                  const unlocked = Boolean(progress);
                  const selected = ui.selectedCard === lesson.id && unlocked;
                  if (!unlocked) {
                    return `<div class="collection-card is-locked"><span aria-hidden="true">🔒</span><strong>${esc(lesson.code)} ${esc(lesson.title)}</strong><small>完成关卡解锁</small></div>`;
                  }
                  return `
                    <button class="collection-card ${selected ? "is-selected" : ""}" type="button" data-action="select-card" data-id="${lesson.id}">
                      <span aria-hidden="true">${lesson.card.emoji}</span>
                      <strong>${esc(lesson.card.title)}</strong>
                      <small>${esc(lesson.island.title)} · ${esc(lesson.code)}</small>
                    </button>`;
                }).join("")}
              </div>
              <aside class="card-detail">
                ${
                  selectedLesson && selectedProgress
                    ? `
                      <span class="card-detail-emoji" aria-hidden="true">${selectedLesson.card.emoji}</span>
                      <h3>${esc(selectedLesson.card.title)}</h3>
                      <div class="card-detail-meta">${esc(selectedLesson.island.title)} · ${esc(selectedLesson.title)} · 最佳 ${selectedProgress.stars} 星</div>
                      <p>${esc(selectedLesson.card.summary)}</p>
                      <ul class="fact-list">${selectedLesson.card.facts.map((fact) => `<li><span>${esc(fact)}</span></li>`).join("")}</ul>
                      <button class="btn btn--soft" style="margin-top:15px" type="button" data-action="open-lab-lesson" data-id="${selectedLesson.id}">去玩这一关 →</button>`
                    : `<div class="card-detail-empty"><div><div style="font-size:42px;margin-bottom:8px">🧳</div>完成任意一关后，<br>这里就会亮起第一张知识卡。</div></div>`
                }
              </aside>
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderParentGuideModal() {
    const lesson = LESSON_MAP.get(ui.lessonId);
    if (!lesson) return "";
    return `
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card modal-card--narrow" role="dialog" aria-modal="true" aria-labelledby="guide-title">
          <div class="modal-head">
            <div class="modal-title-wrap">
              <h2 id="guide-title">👨‍👩‍👧 亲子辅导卡</h2>
              <p>${esc(lesson.title)} · ${esc(lesson.kind)}</p>
            </div>
            <button class="modal-close" type="button" data-action="modal-close" aria-label="关闭亲子辅导卡">×</button>
          </div>
          <div class="modal-body">
            <div class="guide-grid">
              <div class="guide-card guide-card--yellow"><strong>🎯 这一关想学会</strong><p>${esc(lesson.focus)}</p></div>
              <div class="guide-card"><strong>💬 先这样问</strong><p>${esc(lesson.parent.ask)}</p></div>
              <div class="guide-card"><strong>🏠 回家这样做</strong><p>${esc(lesson.parent.home)}</p></div>
              <div class="guide-card"><strong>🧭 容易混淆，提醒一下</strong><p>${esc(lesson.parent.remind)}</p></div>
              <div class="guide-card"><strong>🌱 陪玩原则</strong><p>先让孩子观察和预测，再让他自己操作；答错时问“你看到了什么线索”，不要直接点出答案。</p></div>
            </div>
            <div style="margin-top:14px"><button class="btn btn--primary" type="button" data-action="open-guide-labs">打开对应的亲子实验 →</button></div>
          </div>
        </div>
      </div>`;
  }

  function renderCertificateModal() {
    const allBadges = CURRICULUM.map((island) => ({ ...island.badge, earned: isIslandComplete(island) }));
    const completed = getCompletedCount();
    const totalStars = getStarsEarned();
    const allComplete = isAllComplete();
    return `
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-card modal-card--certificate" role="dialog" aria-modal="true" aria-labelledby="certificate-title">
          <div class="modal-head">
            <div class="modal-title-wrap">
              <h2>🏆 探险证书</h2>
              <p>可保存为 PDF 或打印出来，贴在小科学家的书桌前。</p>
            </div>
            <button class="modal-close" type="button" data-action="modal-close" aria-label="关闭证书">×</button>
          </div>
          <div class="certificate-wrap">
            <article class="certificate" id="certificate-sheet">
              <div class="certificate-kicker">SCIENCE ADVENTURE CERTIFICATE</div>
              <h2 id="certificate-title">科学奇遇岛 · 探险证书</h2>
              <div class="certificate-name">${esc(state.profile.name)}</div>
              <p class="certificate-text">
                ${
                  allComplete
                    ? `恭喜你完成“植物的生长、水和空气、常见的力、制作小船、了解天气、太阳月亮四季、观察小动物、从自然世界到人工世界”全部 ${TOTAL_LESSONS} 个科学任务，点亮了整座奇遇岛！你是一位会观察、敢提问、能动手的小小科学家。`
                    : `你已经在四座科学岛上完成了 ${completed} 个任务。每一次认真观察、大胆猜测和动手验证，都让你离小小科学家更近一步。`
                }
              </p>
              <div class="certificate-stats">
                <div class="certificate-stat"><strong>${completed}/${TOTAL_LESSONS}</strong>已完成关卡</div>
                <div class="certificate-stat"><strong>${totalStars}/${MAX_STARS}</strong>知识星</div>
                <div class="certificate-stat"><strong>${state.streak.count} 天</strong>连续探索</div>
              </div>
              <div class="certificate-badges">
                ${allBadges.map((badge) => `<span class="certificate-badge ${badge.earned ? "" : "is-locked"}">${badge.icon} ${esc(badge.name)}${badge.earned ? "" : "（待解锁）"}</span>`).join("")}
              </div>
              <div class="certificate-sign">
                <div><span>颁发单位</span><strong>科学奇遇岛 · 星芽探险队</strong></div>
                <div><span>颁发日期</span><strong>${chineseDate()}</strong></div>
              </div>
            </article>
          </div>
          <div class="certificate-actions">
            <button class="btn btn--primary" type="button" data-action="print-certificate"><span aria-hidden="true">🖨️</span> 打印 / 保存为 PDF</button>
            <button class="btn" type="button" data-action="modal-close">返回</button>
          </div>
        </div>
      </div>`;
  }

  function renderModal() {
    if (!ui.modal) {
      modalRootEl.innerHTML = "";
      document.body.style.overflow = "";
      return;
    }
    document.body.style.overflow = "hidden";
    if (ui.modal.type === "onboarding") modalRootEl.innerHTML = renderOnboardingModal();
    else if (ui.modal.type === "parent") modalRootEl.innerHTML = renderParentModal();
    else if (ui.modal.type === "backpack") modalRootEl.innerHTML = renderBackpackModal();
    else if (ui.modal.type === "parent-guide") modalRootEl.innerHTML = renderParentGuideModal();
    else if (ui.modal.type === "certificate") modalRootEl.innerHTML = renderCertificateModal();
  }

  function openModal(modal) {
    while (confettiRootEl.firstChild) confettiRootEl.removeChild(confettiRootEl.firstChild);
    ui.modal = modal;
    renderModal();
    syncAmbient();
  }

  function closeModal(shouldRender = true) {
    ui.modal = null;
    modalRootEl.innerHTML = "";
    document.body.style.overflow = "";
    if (shouldRender) renderTopbar();
    syncAmbient();
  }

  function render() {
    renderTopbar();
    if (ui.view === "home") renderHome();
    else if (ui.view === "island") renderIsland();
    else if (ui.view === "mission") renderMission();
    else if (ui.view === "complete") renderComplete();
    else renderHome();
    renderModal();
    syncAmbient();
  }

  function clampVolume(value) {
    return Math.max(0, Math.min(1, value));
  }

  function ensureAudio() {
    if (!state.settings.sound || !state.settings.sfx) return null;
    try {
      if (!audioContext) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return null;
        audioContext = new AudioCtor();
      }
      if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
      return audioContext;
    } catch {
      return null;
    }
  }

  function playTone(frequency, startOffset, duration, type = "sine", volume = 0.06) {
    const context = ensureAudio();
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + startOffset;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }

  function fallbackTone(kind) {
    if (!state.settings.sound || !state.settings.sfx) return;
    if (kind === "click") playTone(520, 0, 0.07, "sine", 0.035);
    else if (kind === "select") playTone(660, 0, 0.11, "sine", 0.045);
    else if (kind === "correct") {
      playTone(523.25, 0, 0.16, "sine", 0.055);
      playTone(659.25, 0.09, 0.16, "sine", 0.055);
      playTone(783.99, 0.18, 0.24, "sine", 0.06);
    } else if (kind === "wrong") {
      playTone(246.94, 0, 0.16, "sine", 0.04);
      playTone(220, 0.1, 0.19, "sine", 0.035);
    } else if (kind === "complete") {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        playTone(frequency, index * 0.11, 0.28, "triangle", 0.05);
      });
    }
  }

  function preloadSfx() {
    Object.entries(SFX_FILES).forEach(([kind, file]) => {
      if (sfxPlayers.has(kind)) return;
      try {
        const player = new Audio(file);
        player.preload = "auto";
        player.playsInline = true;
        player.addEventListener("error", () => {
          player.dataset.failed = "1";
        });
        sfxPlayers.set(kind, player);
      } catch {
        return;
      }
    });
  }

  function playSound(kind) {
    if (!state.settings.sound || !state.settings.sfx) return;
    const file = SFX_FILES[kind];
    if (!file) {
      fallbackTone(kind);
      return;
    }
    preloadSfx();
    const player = sfxPlayers.get(kind);
    if (!player || player.dataset.failed === "1") {
      fallbackTone(kind);
      return;
    }
    try {
      player.pause();
      player.currentTime = 0;
      player.volume = SFX_VOLUMES[kind] ?? 0.58;
      const playback = player.play();
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => fallbackTone(kind));
      }
    } catch {
      fallbackTone(kind);
    }
  }

  function getPreferredSpeechVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const chinese = voices.filter((voice) => /^zh[-_]CN/i.test(voice.lang));
    const preferred = ["Xiaoxiao", "Xiaoyi", "Yunxi", "Tingting", "Meijia", "Google 普通话"];
    return (
      preferred
        .map((name) => chinese.find((voice) => voice.name.toLowerCase().includes(name.toLowerCase())))
        .find(Boolean) ||
      chinese[0] ||
      null
    );
  }

  function fallbackSpeak(text, force = false) {
    if (!force && (!state.settings.sound || !state.settings.voice)) return;
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = getPreferredSpeechVoice();
      if (voice) utterance.voice = voice;
      utterance.lang = "zh-CN";
      utterance.rate = 0.96;
      utterance.pitch = 1.03;
      window.speechSynthesis.speak(utterance);
    } catch {
      return;
    }
  }

  function setSpeakerPlaying(playing) {
    const button = screenEl.querySelector(".speaker-btn");
    if (!button) return;
    button.classList.toggle("is-speaking", playing);
    button.setAttribute("aria-pressed", playing ? "true" : "false");
  }

  function stopVoice() {
    voicePlaybackToken += 1;
    if (currentVoiceAudio) {
      try {
        currentVoiceAudio.pause();
        currentVoiceAudio.currentTime = 0;
      } catch {
        currentVoiceAudio = null;
      }
      currentVoiceAudio = null;
    }
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        voicePlaying = false;
      }
    }
    if (voicePlaying) {
      voicePlaying = false;
      rampAmbient();
    }
    setSpeakerPlaying(false);
  }

  function ambientTargetVolume() {
    if (!ambientAudio || !state.settings.sound || !state.settings.ambient) return 0;
    let target = 0.78;
    if (voicePlaying) target *= 0.34;
    if (ui.modal) target *= 0.58;
    return clampVolume(target);
  }

  function rampAmbient() {
    if (ambientRampTimer) {
      window.clearInterval(ambientRampTimer);
      ambientRampTimer = null;
    }
    if (!ambientAudio) return;
    const target = ambientTargetVolume();
    ambientRampTimer = window.setInterval(() => {
      if (!ambientAudio) {
        window.clearInterval(ambientRampTimer);
        ambientRampTimer = null;
        return;
      }
      const difference = target - ambientAudio.volume;
      if (Math.abs(difference) < 0.008) {
        ambientAudio.volume = target;
        window.clearInterval(ambientRampTimer);
        ambientRampTimer = null;
      } else {
        ambientAudio.volume = clampVolume(ambientAudio.volume + difference * 0.18);
      }
    }, 40);
  }

  function ambientSceneForView() {
    if (!state.settings.sound || !state.settings.ambient) return null;
    if (ui.modal?.type === "onboarding") return null;
    if (ui.view === "island" || ui.view === "mission" || ui.view === "complete") {
      return ISLAND_MAP.has(ui.islandId) ? ui.islandId : "home";
    }
    return "home";
  }

  function syncAmbient() {
    if (!audioActivated) return;
    const nextScene = ambientSceneForView();
    if (nextScene === ambientScene) {
      rampAmbient();
      return;
    }
    if (ambientAudio) {
      const previous = ambientAudio;
      ambientAudio = null;
      let level = previous.volume;
      const fadeTimer = window.setInterval(() => {
        level *= 0.78;
        previous.volume = clampVolume(level);
        if (level < 0.01) {
          window.clearInterval(fadeTimer);
          previous.pause();
        }
      }, 45);
    }
    ambientScene = nextScene;
    if (!nextScene) return;
    const file = AMBIENT_FILES[nextScene];
    if (!file) return;
    try {
      const audio = new Audio(file);
      audio.loop = true;
      audio.preload = "auto";
      audio.playsInline = true;
      audio.volume = 0;
      ambientAudio = audio;
      rampAmbient();
      const playback = audio.play();
      if (playback && typeof playback.catch === "function") {
        playback.catch(() => {
          if (ambientAudio === audio) {
            ambientAudio = null;
            ambientScene = null;
          }
        });
      }
    } catch {
      ambientAudio = null;
      ambientScene = null;
    }
  }

  function activateAudio() {
    if (audioActivated) return;
    audioActivated = true;
    preloadSfx();
    syncAmbient();
  }

  function taskVoiceFallback(kind, task, lesson, taskIndex) {
    if (kind === "prompt") {
      const base =
        task.type === "concept"
          ? `${task.prompt} ${task.facts.join(" ")} 想一想：${task.think}`
          : task.prompt;
      return taskIndex === 0 ? `${lesson.hook} ${base}` : base;
    }
    if (kind === "hint") return `小提示来啦。${task.hint}`;
    return `发现成功！${task.explain}`;
  }

  function playVoiceFile(url, fallbackText, options = {}) {
    const force = options.force === true;
    if (!force && (!state.settings.sound || !state.settings.voice)) return false;
    stopVoice();
    const token = ++voicePlaybackToken;
    let audio;
    try {
      audio = new Audio(url);
    } catch {
      fallbackSpeak(fallbackText, force);
      return false;
    }
    audio.preload = "auto";
    audio.playsInline = true;
    audio.volume = clampVolume(0.96 * (options.volume ?? 1));
    currentVoiceAudio = audio;
    voicePlaying = true;
    setSpeakerPlaying(true);
    rampAmbient();
    let settled = false;
    const finish = () => {
      if (token !== voicePlaybackToken || settled) return;
      settled = true;
      if (currentVoiceAudio === audio) currentVoiceAudio = null;
      voicePlaying = false;
      setSpeakerPlaying(false);
      rampAmbient();
    };
    const handleFailure = () => {
      if (token !== voicePlaybackToken || settled) return;
      settled = true;
      if (currentVoiceAudio === audio) currentVoiceAudio = null;
      voicePlaying = false;
      setSpeakerPlaying(false);
      rampAmbient();
      fallbackSpeak(fallbackText, force);
    };
    audio.addEventListener("ended", finish, { once: true });
    audio.addEventListener("error", handleFailure, { once: true });
    try {
      const playback = audio.play();
      if (playback && typeof playback.catch === "function") playback.catch(handleFailure);
    } catch {
      handleFailure();
      return false;
    }
    return true;
  }

  function playTaskVoice(kind, options = {}) {
    const lesson = currentLesson();
    const task = currentTask();
    if (!lesson || !task) return false;
    const url = `audio/voice/${lesson.id}-${ui.taskIndex + 1}-${kind}.mp3`;
    return playVoiceFile(url, taskVoiceFallback(kind, task, lesson, ui.taskIndex), options);
  }

  function playUiVoice(id, options = {}) {
    const fallbackTexts = {
      welcome: "小小科学家，你好！我是星芽。欢迎来到科学奇遇岛。准备好一起观察、动手、发现科学的秘密了吗？我们出发吧！",
      complete: "太棒了，探险完成！你不仅找到了答案，还把新的科学发现装进了科学背包。给自己点个赞吧！",
      encourage: "没关系，再试一次。看看题目里的线索，你一定可以。",
    };
    return playVoiceFile(`audio/voice/${id}.mp3`, fallbackTexts[id] || "", options);
  }

  function speak(text, force = false) {
    fallbackSpeak(text, force);
  }

  function launchConfetti(count = 70) {
    const colors = ["#ffd24c", "#ff8267", "#24b8a6", "#4c91e8", "#7967e8", "#55c77f", "#f06d9b"];
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < count; index += 1) {
      const piece = document.createElement("span");
      piece.className = `confetti-piece ${index % 4 === 0 ? "is-round" : ""}`;
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[index % colors.length];
      piece.style.setProperty("--dur", `${2.1 + Math.random() * 1.8}s`);
      piece.style.setProperty("--delay", `${Math.random() * 0.45}s`);
      piece.style.setProperty("--drift", `${-90 + Math.random() * 180}px`);
      piece.style.setProperty("--spin", `${360 + Math.random() * 900}deg`);
      fragment.appendChild(piece);
    }
    confettiRootEl.appendChild(fragment);
    window.setTimeout(() => {
      while (confettiRootEl.firstChild) confettiRootEl.removeChild(confettiRootEl.firstChild);
    }, 4600);
  }

  function showToast(message, icon = "✨") {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.innerHTML = `<span aria-hidden="true">${icon}</span><span>${esc(message)}</span>`;
    toastRootEl.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add("is-leaving");
      window.setTimeout(() => toast.remove(), 240);
    }, 2400);
  }

  function handleMatchSelection(side, id) {
    if (ui.taskSolved || ui.transitioning) return;
    const task = currentTask();
    if (!task || ui.matched.has(id)) return;
    if (!ui.matchSelected) {
      ui.matchSelected = { side, id };
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (ui.matchSelected.side === side) {
      ui.matchSelected = ui.matchSelected.id === id ? null : { side, id };
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (ui.matchSelected.id === id) {
      ui.matched.add(id);
      ui.matchSelected = null;
      ui.feedback = null;
      playSound("select");
      if (ui.matched.size === task.pairs.length) finishTaskAfterDelay();
      else render();
      return;
    }
    ui.matchSelected = null;
    registerWrong(
      task.type === "puzzle"
        ? "这块骨头和这个位置还不太匹配。再看看骨头形状、大小或文字线索。"
        : "这两张卡片还不是一对。别着急，换一张再试试。",
    );
    render();
  }

  function handleSequenceStep(id) {
    if (ui.taskSolved || ui.transitioning) return;
    const task = currentTask();
    if (!task) return;
    const expected = task.steps[ui.sequencePlaced.length];
    if (expected && expected.id === id) {
      ui.sequencePlaced.push(id);
      ui.feedback = null;
      playSound("select");
      if (ui.sequencePlaced.length === task.steps.length) finishTaskAfterDelay();
      else render();
      return;
    }
    registerWrong(`这一步还不是第 ${ui.sequencePlaced.length + 1} 步。${task.hint}`);
    render();
  }

  function handleConfirmAnswer() {
    if (ui.taskSolved || ui.transitioning) return;
    const task = currentTask();
    if (!task) return;
    if (task.type === "pick") {
      if (!ui.selected) {
        showToast("先选一个答案，再确认哦。", "👆");
        return;
      }
      const option = task.options.find((item) => item.id === ui.selected);
      if (option?.correct) {
        completeTask();
      } else {
        ui.selected = null;
        registerWrong(task.hint);
        render();
      }
      return;
    }
    if (task.type === "pickMany") {
      if (ui.selectedMany.size === 0) {
        showToast("至少选一项，再确认答案。", "👆");
        return;
      }
      const correctIds = task.options.filter((item) => item.correct).map((item) => item.id);
      const allSelectedCorrect =
        correctIds.length === ui.selectedMany.size && correctIds.every((id) => ui.selectedMany.has(id));
      if (allSelectedCorrect) {
        completeTask();
      } else {
        ui.selectedMany = new Set();
        registerWrong(`还有选项需要调整。${task.hint}`);
        render();
      }
      return;
    }
    if (task.type === "sort") {
      if (Object.keys(ui.sortPlacements).length !== task.items.length) {
        showToast("还有物品没有放进箱子。", "🧺");
        return;
      }
      const wrongItems = task.items.filter((item) => ui.sortPlacements[item.id] !== item.bin);
      if (wrongItems.length === 0) {
        completeTask();
      } else {
        wrongItems.forEach((item) => delete ui.sortPlacements[item.id]);
        registerWrong(`有 ${wrongItems.length} 件物品站错队啦，星芽已经把它们拿回托盘。${task.hint}`);
        render();
      }
      return;
    }
    if (task.type === "measure") {
      const value = Number(ui.labValue);
      if (value === task.target) completeTask();
      else {
        registerWrong(`测量线现在停在 ${value} 厘米。${task.hint}`);
        render();
      }
      return;
    }
    if (task.type === "slider") {
      const value = Number(ui.labValue);
      if (task.scene === "sun" || task.scene === "moon") {
        if (value === task.target) completeTask();
        else {
          registerWrong(`${task.scene === "moon" ? "现在还不是目标月相。" : "现在影子还不是最短的。"}${task.hint}`);
          render();
        }
      } else if (value >= task.target) {
        completeTask();
      } else {
        registerWrong("小车还没有动。把磁铁再靠近小车一点，再试一试。");
        render();
      }
      return;
    }
    if (task.type === "sim") {
      const values = ui.simValues || {};
      const solved = Object.entries(task.answer).every(([key, value]) => values[key] === value);
      if (solved) completeTask();
      else {
        registerWrong(task.hint);
        render();
      }
    }
  }

  function handleFishSuck() {
    if (ui.taskSolved || ui.transitioning) return;
    const task = currentTask();
    if (!task) return;
    const value = Number(ui.labValue);
    const caughtIndex = task.fishPositions.findIndex(
      (position, index) => !ui.fishCaught.has(String(index)) && fishInRange(value, position),
    );
    if (caughtIndex < 0) {
      registerWrong("磁铁还没对准鱼嘴上的回形针。把磁铁移到发光的小鱼正下方，再吸一次。");
      render();
      return;
    }
    ui.fishCaught.add(String(caughtIndex));
    ui.feedback = null;
    playSound("select");
    if (ui.fishCaught.size === task.fishPositions.length) finishTaskAfterDelay(620);
    else render();
  }

  function updateLabVisual(task) {
    const value = Number(ui.labValue);
    if (task.type === "measure") {
      const visual = screenEl.querySelector(".measure-visual");
      const readout = screenEl.querySelector("[data-readout]");
      if (visual) visual.innerHTML = measureSVG(value);
      if (readout) readout.textContent = `${value} ${task.unit}`;
      return;
    }
    if (task.type === "slider" && task.scene === "sun") {
      const scene = sunSceneState(value);
      const sun = screenEl.querySelector("[data-scene-sun]");
      const shadow = screenEl.querySelector("[data-scene-shadow]");
      const caption = screenEl.querySelector("[data-scene-caption]");
      const readout = screenEl.querySelector("[data-readout]");
      if (sun) {
        sun.style.left = scene.left;
        sun.style.top = scene.top;
      }
      if (shadow) {
        shadow.style.width = `${scene.length}px`;
        shadow.style.left = scene.shadowLeft;
      }
      if (caption) caption.textContent = task.labels[scene.index];
      if (readout) readout.textContent = task.labels[scene.index];
      return;
    }
    if (task.type === "slider" && task.scene === "moon") {
      const scene = moonSceneState(value);
      const moon = screenEl.querySelector("[data-scene-moon]");
      const caption = screenEl.querySelector("[data-scene-caption]");
      const note = screenEl.querySelector("[data-moon-note]");
      const readout = screenEl.querySelector("[data-readout]");
      if (moon) moon.textContent = scene.icon;
      if (caption) caption.textContent = `月相：${scene.label}`;
      if (note) note.textContent = scene.note;
      if (readout) readout.textContent = scene.label;
      return;
    }
    if (task.type === "slider" && task.scene === "magnet") {
      const scene = magnetSceneState(value);
      const magnet = screenEl.querySelector("[data-scene-magnet]");
      const car = screenEl.querySelector("[data-scene-car]");
      const field = screenEl.querySelector("[data-scene-field]");
      const caption = screenEl.querySelector("[data-scene-caption]");
      const readout = screenEl.querySelector("[data-readout]");
      if (magnet) {
        magnet.style.left = `${scene.magnetLeft}%`;
        magnet.classList.toggle("is-close", scene.closeness >= 4);
      }
      if (car) car.classList.toggle("is-moving", scene.moving);
      if (field) {
        field.style.left = `${scene.magnetLeft + 5}%`;
        field.style.width = `${scene.fieldWidth}px`;
        field.classList.toggle("is-on", scene.fieldOn);
      }
      if (caption) caption.textContent = `磁铁离小车：${scene.label}`;
      if (readout) readout.textContent = scene.label;
      return;
    }
    if (task.type === "fish") {
      const magnet = screenEl.querySelector("[data-fish-magnet]");
      const status = screenEl.querySelector("[data-fish-status]");
      const readout = screenEl.querySelector("[data-readout]");
      if (magnet) magnet.style.left = `${value}%`;
      let nearby = false;
      task.fishPositions.forEach((position, index) => {
        const fish = screenEl.querySelector(`[data-fish-index="${index}"]`);
        if (!fish) return;
        const inRange = !ui.fishCaught.has(String(index)) && fishInRange(value, position);
        fish.classList.toggle("is-in-range", inRange);
        if (inRange) nearby = true;
      });
      if (magnet) magnet.classList.toggle("is-near", nearby);
      if (status) status.textContent = nearby ? "✨ 磁力锁定了！快点“吸一吸”" : "把磁铁移到一条小鱼的正下方";
      if (readout) readout.textContent = `${ui.fishCaught.size} / 3 条`;
    }
  }

  function openParentLabsForLesson(lessonId) {
    const lesson = LESSON_MAP.get(lessonId);
    const lab =
      PARENT_LABS.find((item) => item.lessonId === lessonId) ||
      PARENT_LABS.find((item) => item.tag === lesson?.island.title) ||
      PARENT_LABS[0];
    ui.parentTab = "labs";
    ui.labFocus = lab.id;
    openModal({ type: "parent" });
  }

  function resetAllProgress() {
    const confirmed = window.confirm("确定要清空全部闯关进度、知识星和连续探索记录吗？孩子名字和设置会保留。");
    if (!confirmed) return;
    stopVoice();
    state.progress = {};
    state.streak = { count: 0, lastDate: null };
    state.lastLesson = null;
    state.totalSessions = 0;
    saveState();
    closeModal(false);
    ui.view = "home";
    ui.session = null;
    ui.lastComplete = null;
    render();
    showToast("进度已清空，可以重新出发啦！", "🌱");
  }

  function handleClick(event) {
    activateAudio();
    const actionEl = event.target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === "backdrop-close") {
      if (event.target === actionEl) closeModal();
      return;
    }
    if (ui.transitioning && !["modal-close", "backdrop-close", "back-island", "home"].includes(action)) return;
    const id = actionEl.dataset.id;
    const sortBinTarget = event.target.closest(".sort-bin");
    if (
      sortBinTarget &&
      ui.sortSelected &&
      ui.view === "mission" &&
      currentTask()?.type === "sort" &&
      !ui.taskSolved
    ) {
      ui.sortPlacements[ui.sortSelected] = sortBinTarget.dataset.bin;
      ui.sortSelected = null;
      ui.feedback = null;
      playSound("select");
      render();
      return;
    }

    if (action === "home") {
      stopVoice();
      ui.view = "home";
      ui.session = null;
      ui.lastComplete = null;
      ui.transitioning = false;
      closeModal(false);
      render();
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    if (action === "open-island") {
      stopVoice();
      ui.view = "island";
      ui.islandId = id;
      ui.session = null;
      closeModal(false);
      render();
      window.scrollTo({ top: 0, behavior: "auto" });
      playSound("click");
      return;
    }
    if (action === "start-lesson") {
      startLesson(id);
      return;
    }
    if (action === "open-daily-lab") {
      ui.parentTab = "labs";
      ui.labFocus = id;
      openModal({ type: "parent" });
      playSound("click");
      return;
    }
    if (action === "open-island-labs") {
      const island = ISLAND_MAP.get(actionEl.dataset.island || ui.islandId);
      const lab = PARENT_LABS.find((item) => item.tag === island?.title) || PARENT_LABS[0];
      ui.parentTab = "labs";
      ui.labFocus = lab.id;
      openModal({ type: "parent" });
      return;
    }
    if (action === "open-lesson-labs" || action === "open-guide-labs") {
      openParentLabsForLesson(action === "open-guide-labs" ? ui.lessonId : id);
      return;
    }
    if (action === "open-backpack") {
      if (!ui.selectedCard || !getProgress(ui.selectedCard)) {
        ui.selectedCard = ALL_LESSONS.find((lesson) => getProgress(lesson.id))?.id || null;
      }
      openModal({ type: "backpack" });
      playSound("click");
      return;
    }
    if (action === "open-parent") {
      openModal({ type: "parent" });
      playSound("click");
      return;
    }
    if (action === "toggle-sound") {
      state.settings.sound = !state.settings.sound;
      if (!state.settings.sound) stopVoice();
      saveState();
      renderTopbar();
      if (ui.modal?.type === "parent") renderModal();
      syncAmbient();
      if (state.settings.sound) playSound("click");
      showToast(state.settings.sound ? "声音已打开" : "已静音，仍可点“读题”听题", state.settings.sound ? "🔊" : "🔇");
      return;
    }
    if (action === "back-island") {
      stopVoice();
      const lesson = currentLesson() || LESSON_MAP.get(ui.lastComplete?.lessonId);
      ui.islandId = lesson?.islandId || ui.islandId || CURRICULUM[0].id;
      ui.view = "island";
      ui.session = null;
      ui.transitioning = false;
      render();
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    if (action === "open-parent-guide") {
      openModal({ type: "parent-guide" });
      playSound("click");
      return;
    }
    if (action === "show-hint") {
      if (ui.taskSolved || ui.transitioning) return;
      const task = currentTask();
      if (!task) return;
      if (task.type === "concept") return;
      if (!ui.hintVisible) {
        ui.hintVisible = true;
        ui.session.hints += 1;
        ui.feedback = { type: "hint", text: task.hint };
        playSound("click");
        render();
      }
      playTaskVoice("hint");
      return;
    }
    if (action === "speak-task") {
      playTaskVoice("prompt", { force: true });
      return;
    }
    if (action === "sim-option") {
      if (ui.taskSolved || ui.transitioning) return;
      const task = currentTask();
      if (!task || task.type !== "sim") return;
      ui.simValues = {
        ...(ui.simValues || {}),
        [actionEl.dataset.key]: actionEl.dataset.value,
      };
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (action === "pick-option") {
      if (ui.taskSolved || ui.transitioning) return;
      ui.selected = id;
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (action === "pick-many-option") {
      if (ui.taskSolved || ui.transitioning) return;
      if (ui.selectedMany.has(id)) ui.selectedMany.delete(id);
      else ui.selectedMany.add(id);
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (action === "sort-item") {
      if (ui.taskSolved || ui.transitioning) return;
      if (ui.sortPlacements[id]) delete ui.sortPlacements[id];
      ui.sortSelected = id;
      ui.feedback = null;
      playSound("click");
      render();
      return;
    }
    if (action === "sort-bin") {
      if (ui.taskSolved || ui.transitioning) return;
      if (!ui.sortSelected) {
        showToast("先点一件物品拿起来，再点箱子。", "🧺");
        return;
      }
      ui.sortPlacements[ui.sortSelected] = actionEl.dataset.bin;
      ui.sortSelected = null;
      ui.feedback = null;
      playSound("select");
      render();
      return;
    }
    if (action === "match-select") {
      handleMatchSelection(actionEl.dataset.side, id);
      return;
    }
    if (action === "sequence-step") {
      handleSequenceStep(id);
      return;
    }
    if (action === "confirm-answer") {
      handleConfirmAnswer();
      return;
    }
    if (action === "fish-suck") {
      handleFishSuck();
      return;
    }
    if (action === "next-task") {
      const activeTask = currentTask();
      if (!activeTask) return;
      if (!ui.taskSolved && activeTask.type !== "concept") return;
      const lesson = currentLesson();
      if (!lesson) return;
      if (ui.taskIndex >= lesson.tasks.length - 1) {
        finishMission();
      } else {
        ui.taskIndex += 1;
        resetTaskState(lesson.tasks[ui.taskIndex]);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
        playTaskVoice("prompt");
      }
      return;
    }
    if (action === "next-lesson") {
      const next = getLessonAfter(ui.lastComplete?.lessonId);
      if (next) startLesson(next.id);
      else {
        ui.view = "home";
        render();
      }
      return;
    }
    if (action === "replay-lesson") {
      if (ui.lastComplete?.lessonId) startLesson(ui.lastComplete.lessonId);
      return;
    }
    if (action === "open-certificate") {
      openModal({ type: "certificate" });
      playSound("click");
      return;
    }
    if (action === "modal-close") {
      closeModal();
      return;
    }
    if (action === "parent-tab") {
      ui.parentTab = actionEl.dataset.tab;
      ui.labFocus = null;
      renderModal();
      playSound("click");
      return;
    }
    if (action === "select-card") {
      ui.selectedCard = id;
      renderModal();
      playSound("click");
      return;
    }
    if (action === "start-review") {
      closeModal(false);
      startLesson(id);
      return;
    }
    if (action === "open-lab-lesson") {
      closeModal(false);
      startLesson(id);
      return;
    }
    if (action === "settings-avatar") {
      state.profile.avatar = id;
      saveState();
      renderModal();
      playSound("click");
      return;
    }
    if (action === "settings-mode") {
      state.profile.coPlay = actionEl.dataset.mode === "co";
      saveState();
      renderModal();
      playSound("click");
      return;
    }
    if (action === "reset-progress") {
      resetAllProgress();
      return;
    }
    if (action === "print-certificate") {
      window.print();
      return;
    }
    if (action === "onboarding-avatar") {
      ui.onboardingAvatar = id;
      renderModal();
      playSound("click");
      return;
    }
    if (action === "onboarding-mode") {
      ui.onboardingMode = actionEl.dataset.mode;
      renderModal();
      playSound("click");
      return;
    }
    if (action === "onboarding-start" || action === "onboarding-skip") {
      event.preventDefault();
      const chosenAvatar = AVATARS.find((avatar) => avatar.id === ui.onboardingAvatar) || AVATARS[0];
      const enteredName = ui.onboardingName.trim().slice(0, 12);
      state.profile.name = action === "onboarding-skip" ? "小探险家" : enteredName || "小探险家";
      state.profile.avatar = chosenAvatar.id;
      state.profile.coPlay = action === "onboarding-skip" ? false : ui.onboardingMode === "co";
      state.profile.onboarded = true;
      state.settings.sound = action === "onboarding-skip" ? true : ui.onboardingSound;
      saveState();
      closeModal(false);
      ui.view = "home";
      render();
      playSound("correct");
      window.setTimeout(() => playUiVoice("welcome"), 900);
      showToast(`欢迎你，${state.profile.name}！`, chosenAvatar.icon);
    }
  }

  function handleInput(event) {
    activateAudio();
    const input = event.target;
    if (input.dataset.input === "onboarding-name") {
      ui.onboardingName = input.value;
      return;
    }
    if (input.dataset.input === "lab") {
      ui.labValue = Number(input.value);
      const task = currentTask();
      if (task) updateLabVisual(task);
    }
  }

  function handleChange(event) {
    activateAudio();
    const input = event.target;
    if (input.dataset.change === "onboarding-sound") {
      ui.onboardingSound = input.checked;
      return;
    }
    if (input.dataset.change === "profile-name") {
      state.profile.name = input.value.trim().slice(0, 12) || "小探险家";
      input.value = state.profile.name;
      saveState();
      renderTopbar();
      showToast("名字已经更新啦！", "✏️");
      return;
    }
    if (input.dataset.change === "settings-sound") {
      state.settings.sound = input.checked;
      if (!state.settings.sound) stopVoice();
      saveState();
      renderTopbar();
      syncAmbient();
      if (state.settings.sound) playSound("click");
      return;
    }
    if (input.dataset.change === "settings-voice") {
      state.settings.voice = input.checked;
      if (!state.settings.voice) stopVoice();
      saveState();
      if (state.settings.voice && state.settings.sound) playSound("click");
      return;
    }
    if (input.dataset.change === "settings-sfx") {
      state.settings.sfx = input.checked;
      saveState();
      if (state.settings.sfx && state.settings.sound) playSound("click");
      return;
    }
    if (input.dataset.change === "settings-ambient") {
      state.settings.ambient = input.checked;
      saveState();
      syncAmbient();
      if (state.settings.ambient && state.settings.sound) playSound("click");
    }
  }

  function handleKeydown(event) {
    if (event.key === "Escape" && ui.modal && ui.modal.type !== "onboarding") closeModal();
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[role='button'][data-action]")) {
      event.preventDefault();
      event.target.click();
    }
  }

  function bindEvents() {
    document.addEventListener("click", handleClick);
    document.addEventListener("input", handleInput);
    document.addEventListener("change", handleChange);
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("submit", (event) => {
      if (event.target.id === "onboarding-form") {
        event.preventDefault();
        document.querySelector("[data-action='onboarding-start']")?.click();
      }
    });
  }

  function init() {
    bindEvents();
    if (!state.profile.onboarded) {
      ui.onboardingAvatar = state.profile.avatar || "panda";
      ui.onboardingMode = state.profile.coPlay ? "co" : "solo";
      ui.onboardingSound = state.settings.sound;
      ui.onboardingName = state.profile.name === "小探险家" ? "" : state.profile.name;
      ui.modal = { type: "onboarding" };
    }
    render();
  }

  window.__scienceIsland = {
    getState: () => state,
    getUI: () => ui,
    getAudioState: () => ({
      activated: audioActivated,
      voicePlaying,
      voiceUrl: currentVoiceAudio?.src || null,
      voicePaused: currentVoiceAudio?.paused ?? null,
      ambientScene,
      ambientUrl: ambientAudio?.src || null,
      ambientPaused: ambientAudio?.paused ?? null,
      ambientVolume: ambientAudio?.volume ?? 0,
    }),
    startLesson,
    openIsland: (islandId) => {
      ui.view = "island";
      ui.islandId = islandId;
      render();
    },
    openModal,
    render,
  };

  init();
})();
