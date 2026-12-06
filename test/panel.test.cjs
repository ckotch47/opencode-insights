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
    this.value = ""
  }
  append(...nodes) {
    for (const node of nodes) if (node !== undefined && node !== null) this.children.push(node)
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
  remove() {}
  focus() {
    document.activeElement = this
  }
  getBoundingClientRect() {
    return { bottom: 0, right: 0 }
  }
  contains() {
    return false
  }
}

const document = {
  createElement: (tag) => new Node(tag),
  createElementNS: (_namespace, tag) => new Node(tag),
  createTextNode: (text) => ({ tagName: "#text", textContent: String(text), children: [] }),
  body: new Node("body"),
  activeElement: null,
  listeners: {},
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(handler)
  },
  removeEventListener(type, handler) {
    this.listeners[type] = (this.listeners[type] || []).filter((item) => item !== handler)
  },
}
global.document = document
global.window = { innerWidth: 1024 }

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
const uiContract = require("../src/shared/ui-contract.cjs")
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
function walk(node, visit) {
  visit(node)
  for (const child of node && node.children ? node.children : []) {
    if (child && child.children) walk(child, visit)
  }
}

const tokens = { input: 1000, output: 500, reasoning: 0, cache: { read: 200, write: 0 } }
const info = { id: "ses", cost: 0.42, tokens, time: { created: 1, updated: 2 } }
const child = {
  id: "child-1",
  title: "Проверить оплату",
  agent: "explore",
  tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
  cost: 0.01,
}
const messagesList = [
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
      {
        type: "tool",
        name: "websearch",
        state: {
          status: "completed",
          input: { query: "docs" },
          content: [{ type: "text", text: "https://docs.google.com/spreadsheets/d/1" }],
        },
      },
      { type: "tool", name: "read", state: { status: "completed", input: { filePath: "/tmp/project/a.md" }, content: [] } },
    ],
  },
  { type: "skill", name: "qa-checklist", skill: "qa" },
]

const client = {
  session: {
    get: async () => info,
    list: async () => ({ data: [child] }),
  },
  message: {
    list: async () => ({ data: messagesList, cursor: {} }),
  },
  mcp: {
    list: async () => ({ data: [{ name: "tracker-mcp" }] }),
  },
}

const ctx = {
  id: "opencode-insights",
  t,
  tabs: { open: () => {} },
  layout: { side: { opened: () => true, toggle() {} }, open() {} },
  toast: { show: () => {} },
  sessions: { current: () => undefined, list: () => [] },
}
const session = {
  id: "ses",
  directory: "/tmp/project",
  server: { id: "sidecar", client },
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

;(async () => {
  const root = plugin.__test.renderPanel(ctx, session)
  assert.strictEqual(uiContract.panelHeader, "flex h-8 shrink-0 items-center gap-2 px-2")
  assert.strictEqual(uiContract.iconButton.includes("size-8"), true)
  let reportTitle
  walk(root, (node) => {
    if (node.className === uiContract.panelTitle) reportTitle = node
  })
  assert.ok(reportTitle, "the report uses the shared compact title contract")
  await sleep(80)
  const text = textOf(root)
  assert.ok(text.includes("Токены"), `tokens section is missing: ${text}`)
  assert.ok(text.includes("1.5k"), "the token total is missing")
  assert.ok(text.includes("$0.43"), `the cost is missing: ${text}`)
  assert.ok(text.includes("Сабагенты"), "the subagents section is missing")
  assert.ok(text.includes("Проверить оплату"), "the subagent title is missing")
  assert.ok(text.includes("Навыки"), "the skills section is missing")
  assert.ok(text.includes("qa-checklist"), "the skill name is missing")
  assert.ok(text.includes("tracker-mcp"), "the MCP source is missing")
  assert.ok(text.includes("docs.google.com"), "the web source is missing")
  assert.ok(text.includes("a.md"), "the file source is missing")

  const report = plugin.__test.renderReport(ctx, session)
  await sleep(60)
  const previous = textOf(report.root)
  session.server = {
    id: "sidecar",
    client: { ...client, session: { get: async () => { throw new Error("refresh failed") } } },
  }
  await report.load()
  const staleAfterFailure = textOf(report.root)
  assert.ok(staleAfterFailure.includes("1.5k"), "refresh failure must preserve the previous report")
  assert.ok(staleAfterFailure.includes("refresh failed"), "refresh failure must be visible")
  assert.ok(staleAfterFailure.includes("Повторить"), "recoverable failure must expose a retry action")
  assert.ok(previous.includes("1.5k"), "the original report was populated before refreshing")
  session.server = { id: "sidecar", client }
  report.dispose()

  const header = plugin.__test.renderHeader(ctx, { session, active: true })
  for (const handler of header.listeners.click) handler({ stopPropagation() {} })
  assert.strictEqual(header.attrs["aria-expanded"], "true", "opening the popover must expose expanded state")
  const escapeHandlers = document.listeners.keydown || []
  if (escapeHandlers) for (const handler of escapeHandlers) handler({ type: "keydown", key: "Escape" })
  assert.strictEqual(header.attrs["aria-expanded"], "false", "closing the popover must reset expanded state")
  assert.strictEqual(document.activeElement, header, "Escape must return focus to the popover trigger")

  const messageFail = {
    ...session,
    server: {
      id: "sidecar",
      client: { ...client, message: { list: async () => { throw new Error("messages down") } } },
    },
  }
  const withoutMessages = plugin.__test.renderPanel(ctx, messageFail)
  await sleep(60)
  assert.ok(textOf(withoutMessages).includes("Сообщения недоступны"), `the message warning is missing: ${textOf(withoutMessages)}`)
  assert.ok(textOf(withoutMessages).includes("Токены"), "tokens must still render without messages")

  const failing = {
    ...session,
    server: {
      id: "sidecar",
      client: {
        ...client,
        session: { get: async () => { throw new Error("boom") }, list: async () => ({ data: [] }) },
      },
    },
  }
  const broken = plugin.__test.renderPanel(ctx, failing)
  await sleep(60)
  assert.ok(textOf(broken).includes("Не удалось прочитать сессию"), `the error state is missing: ${textOf(broken)}`)

  console.log("OK opencode-insights panel")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
