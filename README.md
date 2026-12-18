# drum-machine

使用 Grape 实现的可视化 Web 鼓机：3 轨（Kick / Snare / Hi-Hat）× 16 步音序器，120 BPM，16 步一圈连续循环，播放中可实时编辑（未排入 lookahead 窗口的步立即生效，已排入的步下一圈生效），当前步高亮，停止即静音。

## 运行

纯静态前端（原生 ES Modules + Web Audio API），无需构建、无第三方依赖：

```bash
# 任选一个静态服务器（ES Module 需通过 http 访问，不能直接用 file:// 打开）
python3 -m http.server 8080
# 或 npx serve .
```

浏览器打开 `http://localhost:8080/`，点击「播放」开始循环（浏览器要求用户手势后才允许发声）。

## 测试

```bash
npm test        # 等价于 node --test，使用 Node 内置测试运行器
```

覆盖：步进 0→15→0 循环、toggle 幂等、每步激活轨集合、调度按步顺序触发、停止后不调度且取消已排入时间轴的发声、非激活步不发声、三轨音色分派、页面结构与样式约定。

## 结构

| 文件 | 职责 |
|------|------|
| `index.html` / `style.css` | 页面结构与样式（3×16 网格、播放/停止、当前步高亮） |
| `src/sequencer.js` | 音序器纯逻辑：步进状态、循环推进、激活轨集合 |
| `src/scheduler.js` | Web Audio lookahead 调度（25ms 轮询、提前 0.1s，步长 `60/BPM/4`） |
| `src/audio.js` | Kick / Snare / Hi-Hat 合成音色（无外部音频资源） |
| `src/ui.js` | 网格渲染、交互绑定、当前步高亮 |
| `src/patterns.js` | 预置基础节奏 |
| `tests/*.test.js` | 音序器 / 调度器 / 音频 / 页面结构测试 |