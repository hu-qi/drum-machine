# Issue #3 Spec：加入可选曲目功能

## Objective
为 3 轨 × 16 步可视化鼓机新增可选曲目能力：内置曲库 + 自定义曲目保存，一曲一个独立 JSON 文件，页面提供曲目选择控件并支持播放中切换。

## Scope
- `patterns/` 一曲一 JSON（version/id/name/description/bpm/steps/tracks）+ `patterns/index.json` 清单。
- 内置至少 4 首，含《东方红》《流水》及实现方自选曲目。
- 曲目选择、播放中原地切换（不重建 sequencer、不重置 currentStep、节拍连续）。
- 自定义曲目命名保存、删除、JSON 导入/导出（localStorage 持久化）。
- 现有播放/停止、实时编辑、当前步高亮不回归。
- 纯静态、零第三方依赖、Apple 风格视觉。

## Schema
```json
{
  "version": 1,
  "id": "dongfanghong",
  "name": "东方红",
  "description": "...",
  "bpm": 120,
  "steps": 16,
  "tracks": { "kick": [0, 4], "snare": [4], "hat": [0, 2] }
}
```
`patterns/index.json` 为清单：`{ "version": 1, "patterns": [{ "id", "file", "name", "description" }] }`。

## Acceptance
- `npm test` 全绿，新增测试覆盖：schema 正反例、曲目/音序器往返、loader 成功与回落、store 保存/列举/删除、切换后 currentStep 不变、导入导出往返。
- 内置含《东方红》《流水》，每首独立 JSON。
- 页面存在选择控件，切换后网格与曲目同步，播放中不丢拍。
- 自定义曲目可保存/删除/导入/导出；非法 JSON 不崩页面。