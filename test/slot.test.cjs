const assert = require("node:assert")
const Module = require("node:module")

class Node {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.textContent = ""
    this.className = ""
    this.attrs = {}
    this.listeners = {}
    this.style = { cssText: "" }
    this.parent = undefined
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node === undefined || node === null) continue
      this.children.push(node)
      node.parent = this
    }
  }
  replaceChildren(...nodes) {
    this.children = []
    this.append(...nodes)
  }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(handler)
  }
  setAttribute(name, value) {
    this.attrs[name] = value
  }
  remove() {
    if (!this.parent) return
    const index = this.parent.children.indexOf(this)
    if (index >= 0) this.parent.children.splice(index, 1)
  }
  contains(node) {
    let current = node
    while (current) {
      if (current === this) return true
      current = current.parent
    }
    return false
  }
  getBoundingClientRect() {
    return { top: 40, bottom: 70, left: 900, right: 1160, width: 260, height: 30 }
  }
}

const document = {
  createElement: (tag) => new Node(tag),
  createElementNS: (namespace, tag) => new Node(tag),
  createTextNode: (text) => ({ tagName: "#text", textContent: String(text), children: [] }),
  body: new Node("body"),
  activeElement: null,
  listeners: {},
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(handler)
  },
  removeEventListener(type, handler) {
    const list = this.listeners[type] || []
    this.listeners[type] = list.filter((item) => item !== handler)
  },
}
global.document = document
global.window = { innerWidth: 1200 }

const gui = {
  Plugin: { define: (definition) => definition },
  Slot: { kind: "slot" },
  Panel: { kind: "panel" },
  Command: { kind: "command" },
  MenuItem: { kind: "menu-item" },
}
const solid = {
  createEffect: (fn) => fn(),
  onCleanup: () => {},
}
const loads = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "@opencode/plugin/gui") return gui
  if (request === "solid-js") return solid
  return loads.call(this, request, parent, isMain)
}

const pluginBundle = require("../gui-experimental.cjs")
const plugin = pluginBundle.default || pluginBundle
const messages = plugin.i18n.ru
const t = (key, params) => {
  let text = messages[key]
  if (text === undefined) return key
  for (const [name, value] of Object.entries(params || {})) text = text.replaceAll(`{{${name}}}`, String(value))
  return text
}
const textOf = (node) => {
  if (!node || typeof node === "string") return String(node || "")
  return `${node.textContent || ""}${(node.children || []).map(textOf).join("")}`
}

const tokens = { input: 1200, output: 300, reasoning: 0, cache: { read: 0, write: 0 } }
const client = {
  session: {
    get: async () => ({ id: "ses", cost: 0.2, tokens }),
    list: async () => ({ data: [{ id: "child-1", title: "Сабагент", agent: "explore", tokens, cost: 0.01 }] }),
  },
  message: {
    list: async () => ({
      data: [
        {
          type: "assistant",
          model: { providerID: "deepseek", id: "flash" },
          tokens,
          content: [
            {
              type: "tool",
              name: "mcp__tracker-mcp__tracker_get_issue",
              state: { status: "completed", input: {}, content: [] },
            },
          ],
        },
      ],
      cursor: {},
    }),
  },
  mcp: { list: async () => ({ data: [{ name: "tracker-mcp" }] }) },
}
const session = { id: "ses", directory: "/tmp/project", server: { id: "sidecar", client } }
const ctx = {
  id: "opencode-insights",
  t,
  tabs: { open: () => {} },
  layout: { side: { opened: () => true, toggle() {} }, open() {} },
  toast: { show: () => {} },
  sessions: { current: () => session, list: () => [session] },
}
const input = { session, active: true, compact: false }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

;(async () => {
  const button = plugin.__test.renderHeader(ctx, input)
  assert.ok(button && button.listeners.click, "the header button is missing")
  for (const handler of button.listeners.click) handler({ stopPropagation() {} })
  await sleep(80)
  const text = textOf(document.body)
  assert.ok(text.includes("Статистика"), `the popover did not open: ${text}`)
  assert.ok(text.includes("Токены") && text.includes("Сабагенты"), `the sections are missing: ${text}`)
  assert.ok(text.includes("tracker-mcp"), "the MCP source is missing")

  for (const handler of button.listeners.click) handler({ stopPropagation() {} })
  assert.strictEqual(document.body.children.length, 0, "a second click must close the popover")

  console.log("OK opencode-insights header popover")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
