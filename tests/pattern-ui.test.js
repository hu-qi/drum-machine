import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('index.html 提供曲目选择与自定义曲目管理控件', async () => {
  const html = await readFile(join(repoRoot, 'index.html'), 'utf8');
  assert.match(html, /id="pattern-bar"/, '应有曲目选择区');
  assert.match(html, /<select[^>]*id="pattern-select"/, '应有曲目选择控件');
  assert.match(html, /id="pattern-name"/, '应有自定义曲目命名输入');
  assert.match(html, /id="pattern-save"/, '应有保存按钮');
  assert.match(html, /id="pattern-delete"/, '应有删除按钮');
  assert.match(html, /id="pattern-export"/, '应有导出按钮');
  assert.match(html, /id="pattern-import"/, '应有导入入口');
  assert.match(html, /id="pattern-import-file"[^>]*type="file"/, '应有导入文件输入');
  assert.match(html, /id="pattern-status"[^>]*aria-live="polite"/, '应有可读状态提示');
});

test('style.css 提供 Apple 风格曲目选择区样式', async () => {
  const css = await readFile(join(repoRoot, 'style.css'), 'utf8');
  assert.match(css, /\.pattern-bar/, '应有曲目选择区样式');
  assert.match(css, /\.pattern-select/, '应有选择控件样式');
  assert.match(css, /\.pattern-action/, '应有操作按钮样式');
  assert.match(css, /backdrop-filter:\s*blur/, '应有 Apple 风格半透明分层');
  assert.match(css, /border-radius:\s*1[0-9]px/, '应有圆角');
});