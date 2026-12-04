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
  contains() {
    return false
  }
}

const document = {
  createElement: (tag) => new Node(tag),
  createTextNode: (text) => ({ tagName: "#text", textContent: String(text), children: [] }),
  body: new Node("body"),
  activeElement: null,
  addEventListener() {},
  removeEventListener() {},
}
global.document = document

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

const plugin = require("../gui-experimental.cjs")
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
