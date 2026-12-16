# Spec — Issue #1 实现一台可视化鼓机

来源：Issue #1（Spec 评论 7781280161，开发性评级 ready）。

## 目标

纯前端、可直接在浏览器打开的 Web 鼓机：3 轨（Kick / Snare / Hi-Hat）× 16 步音序器网格，120 BPM，16 步一圈连续循环，播放中可实时编辑并即时生效，当前步高亮。

## 范围

### In
- `index.html` / `style.css`：3 轨 × 16 步可点击网格、播放/停止按钮、当前步高亮。
- `src/sequencer.js`：纯逻辑（步进推进、循环、步进状态读写），无 DOM / 音频依赖。
- `src/scheduler.js`：Web Audio lookahead 调度（25ms 轮询、提前 0.1s），步长 `60/BPM/4`。
- `src/audio.js`：Kick（正弦下扫）/ Snare（噪声 + 短包络）/ Hi-Hat（高通噪声短包络）合成，无外部音频资源。
- `src/ui.js`：网格渲染、点击绑定、播放/停止、当前步高亮。
- `tests/*.test.js` + `package.json`（ESM，`npm test` = `node --test`）。

### Out
- 模式保存/加载、BPM 动态调节、swing、自定义音色、移动端手势优化、后端与部署流水线。

## 验收标准

1. `npm test`（`node --test`）全部通过；测试覆盖步进 0→15→0 循环、toggle 幂等、每步激活轨集合、调度按步顺序触发。
2. 边界覆盖：非激活步不发声、停止后不调度、越界轨/步索引被拒绝。
3. 页面加载即见 3×16 网格，点击可切换单步开/关，播放/停止状态可见，当前步高亮。
4. 播放中修改步进，下一圈即时生效（lookahead 窗口 ≤ 0.1s）。