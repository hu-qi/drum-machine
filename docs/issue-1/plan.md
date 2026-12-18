# Plan — Issue #1 可视化鼓机

## 架构

无构建依赖的静态前端（原生 ES Modules + Web Audio API），分层单向依赖：

```
ui.js  →  sequencer.js（状态读写）
       →  scheduler.js（时钟 + 步进推进 + 触发）
scheduler.js → sequencer.js（读取某步激活轨）
             → audio.js（发声，注入的 trigger 函数）
tests  →  sequencer.js / scheduler.js / audio.js 的纯逻辑接口
```

音序器与调度器均不触碰 DOM / AudioContext，测试通过注入假时钟、假 timer、假 trigger 覆盖。

## 接口（测试 seam）

### `src/sequencer.js`
```js
export const TRACKS = ['kick', 'snare', 'hat'];
export const STEPS_PER_PATTERN = 16;
export function createSequencer({ tracks = TRACKS, steps = STEPS_PER_PATTERN } = {})
// → { tracks, steps, currentStep,
//     toggle(track, step) -> boolean (切换后的状态),
//     setActive(track, step, value) -> boolean,
//     isActive(track, step) -> boolean,
//     activeTracksAt(step) -> string[],
//     advance() -> number（返回本轮步号后推进，末尾回到 0）,
//     setCurrentStep(step) -> number,
//     snapshot() -> boolean[][] }
```
越界（未知轨名 / step ∉ [0, steps)）抛 `RangeError`。

### `src/scheduler.js`
```js
export const LOOKAHEAD_MS = 25;
export const SCHEDULE_AHEAD_TIME = 0.1;
export function stepInterval(bpm = 120)                    // 60 / bpm / 4
export function createScheduler({
  sequencer, bpm = 120,
  clock,                                                   // 必填：提供 currentTime（浏览器传 AudioContext）
  timers = { setInterval, clearInterval },                 // 轮询定时器实现（可注入）
  trigger = (track, time, step) => {},
  onStep = (step, time) => {},
  cancelPending = () => {},                                // 取消已排入时间轴、尚未发声的节点（stop 时调用）
  lookaheadMs = LOOKAHEAD_MS,
  scheduleAheadTime = SCHEDULE_AHEAD_TIME,
})
// → { start(), stop(), tick(), isRunning(), getNextStepTime(), stepInterval, bpm }
```
- `tick()`：当 `nextStepTime < clock.currentTime + scheduleAheadTime` 时循环调度；每次从 `sequencer.advance()` 取步号、对 `activeTracksAt(step)` 逐个 `trigger(track, time, step)`，并回调 `onStep(step, time)` 供 UI 高亮。
- `stop()`：清轮询定时器、置 `running=false`、步进复位到 0，并调用 `cancelPending()` 取消已排入 Web Audio 时间轴的发声节点（否则停止后 ≤0.1s 窗口内仍会响）；之后 `tick()` 不产生任何 `trigger`。重复 `stop()` 幂等。
- 定时器 / 时钟 / 提前窗口均可注入（默认 `setInterval`/`clearInterval`、25ms / 0.1s），测试不依赖真实时间。

### `src/audio.js`
```js
export const VOICES = ['kick', 'snare', 'hat'];
export function createAudioEngine(context)
// → { context, trigger(track, time), cancelScheduled(), pendingCount() }
```
- `trigger(track, time)`：按轨分派到 `scheduleKick` / `scheduleSnare` / `scheduleHiHat` 并把发声源节点登记到引擎。
- `cancelScheduled()`：对登记的发声源节点逐个 `stop(0)` + `disconnect()`（Web Audio 语义：stop 时间不晚于 start 时间即不发声），并清空登记；幂等。`pendingCount()` 返回当前待发声节点数。
- 合成函数签名 `scheduleKick(ctx, time, register = () => {})`（Snare / HiHat 同）：第三个参数用于把源节点交给引擎登记，测试可不传。

### `src/ui.js`
```js
export function mountDrumMachine(root, { sequencer, bpm, createAudioContext })
// → { sequencer, start(), stop(), isPlaying(), destroy() }
```
- `root` 内需存在 `#grid` / `#play` / `#step-display`（`#bpm` 可选）；`sequencer` 缺省用 `createSequencer()`，`bpm` 缺省 120，`createAudioContext` 缺省取 `AudioContext` / `webkitAudioContext`。
- 渲染 3×16 按钮网格、播放/停止按钮、步号指示；`onStep` → 按发声时间延迟后移除旧 `.is-current`、给当前步列加 `.is-current`。
- AudioContext 与调度器在首次 `start()` 时惰性创建（浏览器要求用户手势后才能发声）；`stop()` → `scheduler.stop()`（含取消已排程发声）→ 清高亮定时器、步号复位「当前步：—」。
- 格子激活态类为 `.is-active`（`aria-pressed` / `data-active` 同步），当前步高亮类为 `.is-current`。

## 关键决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 调度 | lookahead（25ms 轮询 / 0.1s 提前） | 主线程抖动不引起节奏漂移 |
| 步进源 | `scheduler` 用 `sequencer.advance()` 取步号 | 步进循环逻辑只在 sequencer 一处，可单测 |
| 定时器/时钟 | 构造参数注入 | 测试确定性、无真实等待 |
| 音色 | 合成（oscillator + noise buffer + 包络） | 零外部资源，仓库自包含 |
| 实时编辑 | 每步调度时现读 sequencer 状态 | 播放中改动对尚未排入 lookahead 窗口的步立即生效；已排入窗口（≤0.1s）的步按原状态发声，最迟下一圈体现 |
| 停止语义 | 仅清定时器 / 同时取消已排程节点 | 清定时器 **并** 取消已排入时间轴的发声（`scheduler.stop()` → `engine.cancelScheduled()`），保证停止即静音 |

## 交付形态

分支 `feat/issue-1` → PR（base `main`）；提交按 TDD 红/绿拆分。