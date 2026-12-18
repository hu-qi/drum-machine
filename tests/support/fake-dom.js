/**
 * 测试用最小 DOM 实现：只覆盖 ui.js 用到的接口（#id 查询、事件、classList、dataset、属性、optgroup/option 追加）。
 * 不依赖第三方库，供 mountDrumMachine 行为测试驱动真实交互。
 */

class FakeClassList {
  constructor() {
    this._set = new Set();
  }

  add(...names) {
    for (const name of names) {
      this._set.add(name);
    }
  }

  remove(...names) {
    for (const name of names) {
      this._set.delete(name);
    }
  }

  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) {
        this._set.delete(name);
        return false;
      }
      this._set.add(name);
      return true;
    }
    if (force) {
      this._set.add(name);
    } else {
      this._set.delete(name);
    }
    return Boolean(force);
  }

  contains(name) {
    return this._set.has(name);
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.classList = new FakeClassList();
    this.listeners = new Map();
    this.textContent = '';
    this.value = '';
    this.files = [];
    this.type = '';
  }

  get className() {
    return [...this.classList._set].join(' ');
  }

  set className(value) {
    this.classList._set = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  set innerHTML(value) {
    if (value === '') {
      for (const child of this.children) {
        child.parentNode = null;
      }
      this.children = [];
    }
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) {
      return;
    }
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) {
      this.parentNode.children.splice(index, 1);
    }
    this.parentNode = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    const index = list.indexOf(handler);
    if (index >= 0) {
      list.splice(index, 1);
    }
  }

  dispatchEvent(event) {
    const payload = { target: this, preventDefault() {}, ...event };
    for (const handler of [...(this.listeners.get(payload.type) ?? [])]) {
      handler(payload);
    }
  }

  click() {
    this.dispatchEvent({ type: 'click' });
  }

  focus() {}

  closest() {
    return null;
  }

  _matches(selector) {
    if (selector.startsWith('#')) {
      return this.getAttribute('id') === selector.slice(1);
    }
    if (selector.startsWith('.')) {
      return this.classList.contains(selector.slice(1));
    }
    return this.tagName === selector.toUpperCase();
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (child._matches(selector)) {
        return child;
      }
      const nested = child.querySelector(selector);
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    for (const child of this.children) {
      if (child._matches(selector)) {
        out.push(child);
      }
      out.push(...child.querySelectorAll(selector));
    }
    return out;
  }
}

export function createFakeDocument() {
  const doc = {
    listeners: new Map(),
    createElement(tagName) {
      return new FakeElement(tagName, doc);
    },
    addEventListener(type, handler) {
      if (!doc.listeners.has(type)) {
        doc.listeners.set(type, []);
      }
      doc.listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = doc.listeners.get(type) ?? [];
      const index = list.indexOf(handler);
      if (index >= 0) {
        list.splice(index, 1);
      }
    },
  };
  doc.body = new FakeElement('body', doc);
  return doc;
}

/** 构造带 ui.js 所需控件的根元素。 */
export function createMountRoot(doc, ids) {
  const root = doc.createElement('div');
  for (const id of ids) {
    const element = doc.createElement(id === 'grid' ? 'div' : 'div');
    element.setAttribute('id', id);
    root.appendChild(element);
  }
  return root;
}