'use strict';

const { ItemView, Notice, Plugin, TFile, setIcon } = require('obsidian');

const VIEW_TYPE = 'vault-word-punch-card-view';
const PLUGIN_NAME = 'Vault Word Punch Card';
const DEFAULT_GOAL = 500;
const UPDATE_DELAY = 800;
const RECENT_DAYS = 21;

const TEXT = {
  statusLoading: '\u7edf\u8ba1\u4e2d...',
  status: '\u4eca\u65e5 +{today} / \u603b {total}',
  viewTitle: '\u5199\u4f5c\u6253\u5361',
  totalWords: '\u603b\u5b57\u6570',
  todayGain: '\u4eca\u65e5\u6709\u6548\u589e\u91cf',
  progress: '\u5b8c\u6210\u5ea6',
  goal: '\u76ee\u6807',
  goalPlaceholder: '\u8f93\u5165\u6bcf\u65e5\u76ee\u6807',
  saveGoal: '\u4fdd\u5b58\u76ee\u6807',
  invalidGoal: '\u76ee\u6807\u9700\u8981\u662f 1 \u5230 999999 \u4e4b\u95f4\u7684\u6570\u5b57',
  goalSaved: '\u5df2\u66f4\u65b0\u6bcf\u65e5\u76ee\u6807',
  streak: '\u8fde\u7eed\u6253\u5361',
  days: '\u5929',
  files: 'Markdown \u6587\u4ef6',
  checked: '\u4eca\u5929\u5df2\u6253\u5361',
  keepGoing: '\u8fd8\u5dee {left} \u5b57\u5b8c\u6210\u4eca\u65e5\u6253\u5361',
  leadChecked: '\u4eca\u5929\u7684\u706b\u82b1\u5df2\u7ecf\u70b9\u4eae',
  leadKeepGoing: '\u518d\u5199 {left} \u5b57\uff0c\u5c31\u80fd\u70b9\u4eae\u4eca\u5929',
  recent: '\u8fd1 21 \u5929',
  today: '\u4eca\u5929',
  best: '\u4eca\u65e5\u6700\u9ad8\u589e\u91cf',
  baseline: '\u4eca\u65e5\u57fa\u7ebf',
  empty: '\u8fd8\u6ca1\u6709\u7edf\u8ba1\u6570\u636e',
  refresh: '\u5237\u65b0\u5168\u5e93\u5b57\u6570',
  open: '\u6253\u5f00\u5199\u4f5c\u6253\u5361\u9762\u677f',
  refreshed: '\u5df2\u5237\u65b0\u5b57\u6570\u7edf\u8ba1',
};

module.exports = class VaultWordPunchCardPlugin extends Plugin {
  async onload() {
    this.data = normalizeData(await this.loadData());
    this.snapshot = null;
    this.updateTimer = null;
    this.updateVersion = 0;

    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass('vault-word-punch-card-status');
    this.statusBarItem.setAttr('aria-label', TEXT.open);
    this.statusBarItem.onClickEvent(() => this.activateView());

    this.addRibbonIcon('calendar-check', TEXT.open, () => this.activateView());

    this.registerView(VIEW_TYPE, (leaf) => new PunchCardView(leaf, this));

    this.registerEvent(this.app.vault.on('modify', (file) => this.scheduleUpdateForFile(file)));
    this.registerEvent(this.app.vault.on('create', (file) => this.scheduleUpdateForFile(file)));
    this.registerEvent(this.app.vault.on('delete', (file) => this.scheduleUpdateForFile(file)));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      if (isMarkdownFile(file) || isMarkdownPath(oldPath)) {
        this.scheduleUpdate();
      }
    }));
    this.registerEvent(this.app.workspace.on('editor-change', () => this.scheduleUpdate()));

    this.addCommand({
      id: 'open-vault-word-punch-card',
      name: 'Open writing punch-card',
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: 'refresh-vault-word-punch-card',
      name: 'Refresh vault word count',
      callback: async () => {
        await this.updateStats();
        new Notice(`${PLUGIN_NAME}: ${TEXT.refreshed}`);
      },
    });

    this.scheduleUpdate(0);
  }

  onunload() {
    if (this.updateTimer) {
      window.clearTimeout(this.updateTimer);
      this.updateTimer = null;
    }
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  scheduleUpdateForFile(file) {
    if (isMarkdownFile(file)) {
      this.scheduleUpdate();
    }
  }

  scheduleUpdate(delay = UPDATE_DELAY) {
    if (this.updateTimer) {
      window.clearTimeout(this.updateTimer);
    }

    this.statusBarItem.setText(TEXT.statusLoading);
    this.statusBarItem.addClass('is-updating');

    this.updateTimer = window.setTimeout(() => {
      this.updateTimer = null;
      this.updateStats();
    }, delay);
  }

  async updateStats() {
    const version = ++this.updateVersion;
    const files = this.app.vault.getMarkdownFiles();
    let totalWords = 0;

    for (const file of files) {
      try {
        const content = await this.app.vault.cachedRead(file);
        if (version !== this.updateVersion) return;
        totalWords += countEffectiveWords(content);
      } catch (error) {
        console.error(`${PLUGIN_NAME}: failed to read ${file.path}`, error);
      }
    }

    if (version !== this.updateVersion) return;

    const today = getLocalDateKey();
    const record = ensureDailyRecord(this.data, today, totalWords);

    record.currentTotal = totalWords;
    record.bestTotal = Math.max(record.bestTotal, totalWords);
    record.increment = Math.max(0, record.bestTotal - record.startTotal);
    record.checked = record.increment >= this.data.goal;
    record.updatedAt = new Date().toISOString();

    trimOldDailyRecords(this.data, 370);

    this.snapshot = {
      date: today,
      totalWords,
      fileCount: files.length,
      todayIncrement: record.increment,
      currentIncrement: Math.max(0, totalWords - record.startTotal),
      baseline: record.startTotal,
      goal: this.data.goal,
      progress: Math.min(100, Math.round((record.increment / Math.max(1, this.data.goal)) * 100)),
      checked: record.checked,
      streak: calculateStreak(this.data.daily, today, this.data.goal),
      recentDays: buildRecentDays(this.data.daily, today, this.data.goal, RECENT_DAYS),
    };

    await this.saveData(this.data);
    this.renderStatus();
    this.refreshOpenViews();
  }

  renderStatus() {
    if (!this.snapshot) {
      this.statusBarItem.setText(TEXT.statusLoading);
      return;
    }

    this.statusBarItem.removeClass('is-updating');
    this.statusBarItem.toggleClass('is-checked', this.snapshot.checked);
    this.statusBarItem.setText(
      TEXT.status
        .replace('{today}', formatNumber(this.snapshot.todayIncrement))
        .replace('{total}', formatNumber(this.snapshot.totalWords))
    );
    this.statusBarItem.setAttr(
      'title',
      `${this.snapshot.fileCount} ${TEXT.files}; ${TEXT.todayGain}: ${formatNumber(this.snapshot.todayIncrement)}`
    );
  }

  refreshOpenViews() {
    this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((leaf) => {
      if (leaf.view instanceof PunchCardView) {
        leaf.view.render();
      }
    });
  }

  async activateView() {
    let leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);

    if (!leaves.length) {
      const leaf = this.app.workspace.getRightLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
      leaves = [leaf];
    }

    this.app.workspace.revealLeaf(leaves[0]);
  }

  async setGoal(goal) {
    this.data.goal = goal;
    await this.saveData(this.data);
    await this.updateStats();
    new Notice(TEXT.goalSaved);
  }
};

class PunchCardView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return TEXT.viewTitle;
  }

  getIcon() {
    return 'calendar-check';
  }

  async onOpen() {
    this.render();
    if (!this.plugin.snapshot) {
      this.plugin.scheduleUpdate(0);
    }
  }

  render() {
    const container = this.contentEl;
    container.empty();
    container.addClass('vault-word-punch-card-view');

    const snapshot = this.plugin.snapshot;
    if (!snapshot) {
      container.createEl('div', { cls: 'vwc-empty', text: TEXT.empty });
      return;
    }

    const header = container.createEl('div', { cls: 'vwc-header' });
    const titleGroup = header.createEl('div', { cls: 'vwc-title-group' });
    titleGroup.createEl('div', { cls: 'vwc-eyebrow', text: snapshot.date });
    titleGroup.createEl('div', { cls: 'vwc-title', text: TEXT.viewTitle });
    const refreshButton = header.createEl('button', { cls: 'clickable-icon vwc-refresh', attr: { 'aria-label': TEXT.refresh } });
    setIcon(refreshButton, 'refresh-cw');
    refreshButton.onClickEvent(() => this.plugin.updateStats());

    const hero = container.createEl('div', { cls: 'vwc-hero' });
    hero.toggleClass('is-checked', snapshot.checked);
    const heroMain = hero.createEl('div', { cls: 'vwc-hero-main' });
    const heroCopy = heroMain.createEl('div', { cls: 'vwc-hero-copy' });
    heroCopy.createEl('div', { cls: 'vwc-label', text: TEXT.todayGain });
    heroCopy.createEl('div', { cls: 'vwc-number', text: formatNumber(snapshot.todayIncrement) });
    heroCopy.createEl('div', {
      cls: 'vwc-message',
      text: snapshot.checked
        ? TEXT.leadChecked
        : TEXT.leadKeepGoing.replace('{left}', formatNumber(Math.max(0, snapshot.goal - snapshot.todayIncrement))),
    });

    const ring = heroMain.createEl('div', {
      cls: 'vwc-ring',
      attr: { style: `--vwc-progress: ${snapshot.progress}%;` },
    });
    ring.createEl('strong', { text: `${snapshot.progress}%` });
    ring.createEl('span', { text: TEXT.progress });

    const progressWrap = hero.createEl('div', { cls: 'vwc-progress' });
    progressWrap.createEl('div', { cls: 'vwc-progress-bar', attr: { style: `width: ${snapshot.progress}%` } });
    const progressMeta = hero.createEl('div', { cls: 'vwc-progress-meta' });
    progressMeta.createEl('span', { text: `0` });
    progressMeta.createEl('span', { text: `${TEXT.goal} ${formatNumber(snapshot.goal)}` });

    this.renderGoalEditor(container, snapshot);

    const stats = container.createEl('div', { cls: 'vwc-stats' });
    addStat(stats, 'book-open-text', TEXT.totalWords, formatNumber(snapshot.totalWords));
    addStat(stats, 'flame', TEXT.streak, `${formatNumber(snapshot.streak)} ${TEXT.days}`);
    addStat(stats, 'file-text', TEXT.files, formatNumber(snapshot.fileCount));
    addStat(stats, 'trending-up', TEXT.best, formatNumber(snapshot.todayIncrement));

    const recentHeader = container.createEl('div', { cls: 'vwc-section-title' });
    recentHeader.createEl('span', { text: TEXT.recent });
    recentHeader.createEl('strong', { text: `${formatNumber(snapshot.recentDays.filter((day) => day.checked).length)}/${RECENT_DAYS}` });
    const grid = container.createEl('div', { cls: 'vwc-grid' });
    snapshot.recentDays.forEach((day) => {
      const intensity = `${Math.round(Math.min(1, day.increment / Math.max(1, snapshot.goal)) * 24)}%`;
      const cell = grid.createEl('div', {
        cls: `vwc-day ${day.checked ? 'is-checked' : ''} ${day.isToday ? 'is-today' : ''}`,
        attr: {
          title: `${day.date}: +${formatNumber(day.increment)}`,
          style: `--vwc-day-level: ${intensity};`,
        },
      });
      cell.createEl('span', { text: day.label });
      cell.createEl('strong', { text: formatShortNumber(day.increment) });
    });
  }

  renderGoalEditor(container, snapshot) {
    const panel = container.createEl('div', { cls: 'vwc-goal-panel' });
    const info = panel.createEl('div', { cls: 'vwc-goal-copy' });
    info.createEl('span', { text: TEXT.goal });
    info.createEl('strong', { text: `${formatNumber(snapshot.goal)} \u5b57 / \u5929` });

    const controls = panel.createEl('div', { cls: 'vwc-goal-controls' });
    const input = controls.createEl('input', {
      cls: 'vwc-goal-input',
      attr: {
        type: 'number',
        min: '1',
        max: '999999',
        step: '50',
        value: String(snapshot.goal),
        placeholder: TEXT.goalPlaceholder,
        'aria-label': TEXT.goalPlaceholder,
      },
    });
    const saveButton = controls.createEl('button', {
      cls: 'mod-cta vwc-goal-save',
      attr: { type: 'button', 'aria-label': TEXT.saveGoal },
    });
    setIcon(saveButton, 'check');

    const commit = () => {
      const nextGoal = Number(input.value);
      if (!Number.isFinite(nextGoal) || nextGoal < 1 || nextGoal > 999999) {
        new Notice(TEXT.invalidGoal);
        input.value = String(snapshot.goal);
        return;
      }

      this.plugin.setGoal(Math.round(nextGoal));
    };

    saveButton.onClickEvent(commit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      }
    });
  }
}

function addStat(parent, icon, label, value) {
  const item = parent.createEl('div', { cls: 'vwc-stat' });
  const iconEl = item.createEl('div', { cls: 'vwc-stat-icon' });
  setIcon(iconEl, icon);
  const copy = item.createEl('div', { cls: 'vwc-stat-copy' });
  copy.createEl('span', { text: label });
  copy.createEl('strong', { text: value });
}

function normalizeData(data) {
  return {
    goal: Number.isFinite(data && data.goal) ? data.goal : DEFAULT_GOAL,
    daily: data && data.daily && typeof data.daily === 'object' ? data.daily : {},
  };
}

function ensureDailyRecord(data, date, totalWords) {
  if (!data.daily[date]) {
    data.daily[date] = {
      startTotal: totalWords,
      currentTotal: totalWords,
      bestTotal: totalWords,
      increment: 0,
      checked: false,
      updatedAt: new Date().toISOString(),
    };
  }

  return data.daily[date];
}

function trimOldDailyRecords(data, maxDays) {
  const dates = Object.keys(data.daily).sort();
  while (dates.length > maxDays) {
    delete data.daily[dates.shift()];
  }
}

function calculateStreak(daily, today, goal) {
  let streak = 0;
  let cursor = parseLocalDate(today);

  while (true) {
    const key = formatDateKey(cursor);
    const record = daily[key];
    if (!record || Math.max(0, record.increment || 0) < goal) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

function buildRecentDays(daily, today, goal, count) {
  const result = [];
  const cursor = parseLocalDate(today);
  cursor.setDate(cursor.getDate() - count + 1);

  for (let index = 0; index < count; index += 1) {
    const key = formatDateKey(cursor);
    const record = daily[key];
    const increment = record ? Math.max(0, record.increment || 0) : 0;

    result.push({
      date: key,
      label: `${cursor.getMonth() + 1}/${cursor.getDate()}`,
      increment,
      checked: increment >= goal,
      isToday: key === today,
    });

    cursor.setDate(cursor.getDate() + 1);
  }

  return result;
}

function isMarkdownFile(file) {
  return file instanceof TFile && file.extension === 'md';
}

function isMarkdownPath(path) {
  return typeof path === 'string' && path.toLowerCase().endsWith('.md');
}

function countEffectiveWords(input) {
  const text = cleanMarkdown(input);
  const cjkCharacters = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
  const latinWords = text.match(/[A-Za-z0-9]+(?:[._'-][A-Za-z0-9]+)*/g) || [];

  return cjkCharacters.length + latinWords.length;
}

function cleanMarkdown(input) {
  return input
    .replace(/^---\s*[\r\n][\s\S]*?[\r\n]---\s*/m, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\r\n]*`/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/!\[\[[^\]]+]]/g, ' ')
    .replace(/\[\[([^\]|]+)\|([^\]]+)]]/g, ' $2 ')
    .replace(/\[\[([^\]]+)]]/g, ' $1 ')
    .replace(/\[[^\]]*]\([^)]*\)/g, (match) => {
      const label = match.match(/\[([^\]]*)]/);
      return label ? ` ${label[1]} ` : ' ';
    })
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#[A-Za-z0-9_\-/\u4e00-\u9fff]+/g, ' ')
    .replace(/[#>*_~|=\-[\]{}()]/g, ' ');
}

function getLocalDateKey() {
  return formatDateKey(new Date());
}

function parseLocalDate(key) {
  const parts = key.split('-').map((part) => Number(part));
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatNumber(value) {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

function formatShortNumber(value) {
  if (value >= 10000) {
    return `${Math.round(value / 1000) / 10}w`;
  }
  if (value >= 1000) {
    return `${Math.round(value / 100) / 10}k`;
  }
  return String(value || 0);
}
