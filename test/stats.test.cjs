const assert = require("node:assert")
const Module = require("node:module")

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

const tokens = (input, output, reasoning = 0, read = 0, write = 0) => ({
  input,
  output,
  reasoning,
  cache: { read, write },
})

const info = {
  id: "ses",
  cost: 0.5,
  tokens: tokens(100, 50, 10, 20, 5),
  time: { created: 1, updated: 2 },
}

const messages = [
  { type: "user", text: "проверь", skills: [{ id: "qa", name: "qa-checklist" }] },
  {
    type: "assistant",
    model: { providerID: "deepseek", id: "flash" },
    tokens: tokens(30, 10, 0, 4, 0),
    cost: 0.1,
    content: [
      {
        type: "tool",
        name: "mcp__tracker-mcp__tracker_get_issue",
        state: { status: "completed", input: { issue_key: "A-1" }, content: [{ type: "text", text: "ok" }] },
      },
      {
        type: "tool",
        name: "websearch",
        state: {
          status: "completed",
          input: { query: "docs" },
          content: [{ type: "text", text: "https://docs.google.com/a and https://example.com/b" }],
        },
      },
      {
        type: "tool",
        name: "read",
        state: { status: "completed", input: { filePath: "/tmp/a.md" }, content: [] },
      },
      {
        type: "tool",
        name: "skill",
        state: { status: "completed", input: { id: "opencode" }, content: [] },
      },
      {
        type: "tool",
        name: "read",
        state: { status: "error", input: { filePath: "/tmp/b.md" }, error: { message: "no" } },
      },
    ],
  },
  { type: "skill", name: "qa-checklist", skill: "qa" },
]

const children = [
  {
    id: "child-1",
    title: "Разобрать задачу",
    agent: "explore",
    tokens: tokens(10, 5),
    cost: 0.02,
    outcome: "succeeded",
  },
]

;(async () => {
  const stats = plugin.__test.summarize(info, messages, children, [{ name: "tracker-mcp" }])

  assert.strictEqual(stats.tokens.input, 110)
  assert.strictEqual(stats.tokens.output, 55)
  assert.strictEqual(stats.tokens.reasoning, 10)
  assert.strictEqual(stats.tokens.cacheRead, 20)
  assert.strictEqual(stats.tokens.cacheWrite, 5)
  assert.ok(Math.abs(stats.cost - 0.52) < 1e-9, `cost: ${stats.cost}`)
  assert.strictEqual(stats.steps, 1)
  assert.strictEqual(stats.messages, 3)

  assert.strictEqual(stats.models.length, 1)
  assert.strictEqual(stats.models[0].key, "deepseek/flash")
  assert.strictEqual(stats.models[0].calls, 1)

  const read = stats.tools.find((tool) => tool.name === "read")
  assert.strictEqual(read.calls, 2)
  assert.strictEqual(read.failed, 1)

  assert.strictEqual(stats.mcp.length, 1)
  assert.strictEqual(stats.mcp[0].server, "tracker-mcp")
  assert.strictEqual(stats.mcp[0].calls, 1)
  assert.strictEqual(stats.mcp[0].tools.size, 1)

  const hosts = stats.domains.map((domain) => domain.host)
  assert.ok(hosts.includes("docs.google.com"), `domains: ${hosts}`)
  assert.ok(hosts.includes("example.com"), `domains: ${hosts}`)
  assert.ok(stats.files.includes("/tmp/a.md"))
  assert.ok(stats.files.includes("/tmp/b.md"))

  const skill = stats.skills.find((entry) => entry.name === "qa-checklist")
  assert.strictEqual(skill.count, 1, "a skill is counted once, by its activation")
  const toolSkill = stats.skills.find((entry) => entry.name === "opencode")
  assert.strictEqual(toolSkill.count, 1, "the skill tool call must count as a skill use")

  assert.strictEqual(stats.subagents.length, 1)
  assert.strictEqual(stats.subagents[0].title, "Разобрать задачу")
  assert.strictEqual(stats.subagents[0].tokens, 15)
  assert.strictEqual(stats.subagents[0].cost, 0.02)

  const pagingInputs = []
  const pagingClient = {
    message: {
      list: async (input) => {
        pagingInputs.push(input)
        if (!input.cursor) return { data: [{ type: "assistant", content: [] }], cursor: { next: "next-page" } }
        return { data: [{ type: "assistant", content: [] }], cursor: {} }
      },
    },
  }
  const paged = await plugin.__test.listMessages(pagingClient, "ses")
  assert.strictEqual(paged.messages.length, 2)
  assert.strictEqual(paged.truncated, false, "a complete history is not truncated")
  assert.strictEqual(pagingInputs[0].order, "desc")
  assert.strictEqual(pagingInputs[1].order, undefined, "the cursor page must not send order")
  assert.strictEqual(pagingInputs[1].cursor, "next-page")

  const boundedInputs = []
  const bounded = await plugin.__test.listMessages({
    message: { list: async (input) => {
      boundedInputs.push(input)
      return { data: Array.from({ length: input.limit }, () => ({ type: "assistant", content: [] })), cursor: { next: "more" } }
    } },
  }, "ses", 201)
  assert.strictEqual(bounded.messages.length, 201)
  assert.strictEqual(bounded.truncated, true, "cursor indicates older messages were omitted")
  assert.deepStrictEqual(boundedInputs.map((input) => input.limit), [200, 1])
  assert.strictEqual(plugin.__test.MAX_ANALYSIS_MESSAGES, 5000)

  const failingPageClient = {
    message: {
      list: async (input) => {
        if (!input.cursor) return { data: [{ type: "assistant", content: [] }], cursor: { next: "broken" } }
        throw new Error("InvalidCursorError")
      },
    },
  }
  const partial = await plugin.__test.listMessages(failingPageClient, "ses")
  assert.strictEqual(partial.messages.length, 1, "a later page failure must keep earlier messages")
  assert.strictEqual(partial.truncated, true)

  const client = {
    session: {
      get: async () => info,
      list: async () => ({ data: children }),
    },
    message: {
      list: async () => ({ data: messages, cursor: {} }),
    },
    mcp: {
      list: async () => ({ data: [{ name: "tracker-mcp" }] }),
    },
  }
  const result = await plugin.__test.collectStats({
    id: "ses",
    directory: "/tmp/project",
    server: { id: "sidecar", client },
  })
  assert.strictEqual(result.truncated, false)
  assert.strictEqual(result.stats.subagents.length, 1)
  assert.strictEqual(result.stats.mcp[0].server, "tracker-mcp")

  const messageFailClient = {
    ...client,
    message: { list: async () => { throw new Error("messages down") } },
  }
  const partialStats = await plugin.__test.collectStats({
    id: "ses",
    directory: "/tmp/project",
    server: { id: "sidecar", client: messageFailClient },
  })
  assert.match(partialStats.messageError, /messages down/)
  assert.ok(partialStats.stats.tokens.input > 0, "tokens must survive a message read failure")

  console.log("OK opencode-insights stats")
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
