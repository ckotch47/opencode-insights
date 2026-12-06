// Session report data access and pure aggregation. No GUI dependencies.
function fmtTokens(tokens) {
  const input = Number(tokens && tokens.input) || 0
  const output = Number(tokens && tokens.output) || 0
  const cache = ((Number(tokens && tokens.cache && tokens.cache.read) || 0) + (Number(tokens && tokens.cache && tokens.cache.write) || 0)) || 0
  return { input, output, cache, total: input + output }
}

const MAX_PAGES = 25
const PAGE_SIZE = 200
const MAX_ANALYSIS_MESSAGES = MAX_PAGES * PAGE_SIZE

/* ---------------------------------------------------------------- data */

function addTokens(target, tokens) {
  if (!tokens) return
  target.input += Number(tokens.input) || 0
  target.output += Number(tokens.output) || 0
  target.reasoning += Number(tokens.reasoning) || 0
  target.cacheRead += Number(tokens.cache && tokens.cache.read) || 0
  target.cacheWrite += Number(tokens.cache && tokens.cache.write) || 0
}

function emptyTokens() {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

async function listMessages(client, sessionID, requestedLimit = MAX_ANALYSIS_MESSAGES) {
  const limit = Math.max(1, Math.min(MAX_ANALYSIS_MESSAGES, Math.floor(Number(requestedLimit) || MAX_ANALYSIS_MESSAGES)))
  const messages = []
  let cursor
  for (let page = 0; page < Math.ceil(limit / PAGE_SIZE); page += 1) {
    // The API rejects `order` together with a cursor: only the first page has it.
    const input = cursor ? { sessionID, limit: Math.min(PAGE_SIZE, limit - messages.length), cursor } : { sessionID, limit: Math.min(PAGE_SIZE, limit), order: "desc" }
    let response
    try {
      response = await client.message.list(input)
    } catch (error) {
      if (page === 0) throw error
      return { messages, truncated: true, limit }
    }
    messages.push(...((response && response.data) || []).slice(0, limit - messages.length))
    const next = response && response.cursor && response.cursor.next
    if (!next) return { messages, truncated: false, limit }
    cursor = next
    if (messages.length >= limit || page === Math.ceil(limit / PAGE_SIZE) - 1) return { messages, truncated: true, limit }
  }
  return { messages, truncated: false, limit }
}

function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function matchMcpServer(name, servers) {
  const normalized = normalizeName(name)
  for (const server of servers) {
    const key = normalizeName(server.name)
    if (key.length >= 3 && normalized.includes(key)) return server.name
  }
  return undefined
}

function isWebTool(name) {
  return /websearch|webfetch|fetch|browse|http/i.test(name)
}

function isFileTool(name) {
  return /^(read|write|edit|glob|grep|list|file|open)$/i.test(name) || /file/i.test(name)
}

function toolPath(input) {
  if (!input || typeof input !== "object") return undefined
  for (const key of ["filePath", "filepath", "path", "file", "filename"]) {
    if (typeof input[key] === "string" && input[key].trim()) return input[key].trim()
  }
  return undefined
}

function collectUrls(value, target, depth = 0) {
  if (depth > 4 || value == null) return
  if (typeof value === "string") {
    const matches = value.match(/https?:\/\/[^\s"'<>)\]]+/g) || []
    for (const raw of matches) {
      const url = raw.replace(/[.,;:!?]+$/, "")
      try {
        const host = new URL(url).hostname.replace(/^www\./, "")
        if (host) target.set(host, (target.get(host) || 0) + 1)
      } catch {
        // Not a valid URL.
      }
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectUrls(item, target, depth + 1)
    return
  }
  if (typeof value === "object") {
    for (const key of Object.keys(value)) collectUrls(value[key], target, depth + 1)
  }
}

function summarize(info, messages, children, mcpServers) {
  const tokens = emptyTokens()
  addTokens(tokens, info.tokens)
  let cost = Number(info.cost) || 0
  let steps = 0
  const models = new Map()
  const tools = new Map()
  const activatedSkills = new Map()
  const attachedSkills = new Map()
  const skillCalls = new Map()
  const mcp = new Map()
  const domains = new Map()
  const files = new Set()

  for (const message of messages) {
    if (message.type === "assistant") {
      steps += 1
      const model = message.model || {}
      const key = `${model.providerID || "?"}/${model.id || "?"}`
      const entry = models.get(key) || { key, calls: 0, tokens: emptyTokens() }
      entry.calls += 1
      addTokens(entry.tokens, message.tokens)
      models.set(key, entry)

      for (const part of message.content || []) {
        if (part.type !== "tool") continue
        const name = part.name || "tool"
        const state = part.state || {}
        const tool = tools.get(name) || { name, calls: 0, failed: 0 }
        tool.calls += 1
        if (state.status === "error") tool.failed += 1
        tools.set(name, tool)

        if (normalizeName(name) === "skill") {
          const input = state.input && typeof state.input === "object" ? state.input : {}
          const skillName = input.id || input.name || input.skill
          if (skillName) skillCalls.set(skillName, (skillCalls.get(skillName) || 0) + 1)
        }

        const server = matchMcpServer(name, mcpServers)
        if (server) {
          const entry = mcp.get(server) || { server, calls: 0, tools: new Set() }
          entry.calls += 1
          entry.tools.add(name)
          mcp.set(server, entry)
        }

        if (isWebTool(name)) {
          collectUrls(state.input, domains)
          for (const content of state.content || []) {
            if (content && content.type === "text") collectUrls(content.text, domains)
          }
        }

        if (!server && isFileTool(name)) {
          const path = toolPath(state.input)
          if (path) files.add(path)
        }
      }
    } else if (message.type === "skill") {
      const name = message.name || message.skill || "skill"
      activatedSkills.set(name, (activatedSkills.get(name) || 0) + 1)
    } else if (message.type === "user" && Array.isArray(message.skills)) {
      for (const skill of message.skills) {
        const name = skill && (skill.name || skill.id)
        if (name) attachedSkills.set(name, (attachedSkills.get(name) || 0) + 1)
      }
    }
  }

  for (const child of children) {
    addTokens(tokens, child.tokens)
    cost += Number(child.cost) || 0
  }

  const subagents = children
    .map((child) => ({
      id: child.id,
      title: child.title || child.id,
      agent: child.agent || "",
      tokens: fmtTokens(child.tokens).total,
      cost: Number(child.cost) || 0,
      outcome: child.outcome || "",
    }))
    .sort((left, right) => right.tokens - left.tokens)

  const skills = new Map()
  for (const [name, count] of attachedSkills) skills.set(name, count)
  for (const [name, count] of activatedSkills) if (!skills.has(name)) skills.set(name, count)
  for (const [name, count] of skillCalls) skills.set(name, count)
  return {
    tokens,
    cost,
    steps,
    messages: messages.length,
    models: [...models.values()].sort((left, right) => right.calls - left.calls),
    tools: [...tools.values()].sort((left, right) => right.calls - left.calls),
    skills: [...skills.entries()].map(([name, count]) => ({ name, count })).sort((left, right) => right.count - left.count),
    mcp: [...mcp.values()].sort((left, right) => right.calls - left.calls),
    domains: [...domains.entries()].map(([host, count]) => ({ host, count })).sort((left, right) => right.count - left.count),
    files: [...files],
    subagents,
  }
}

async function collectStats(session, requestedLimit = MAX_ANALYSIS_MESSAGES) {
  const client = session.server && session.server.client
  if (!client) throw new Error("session client is unavailable")
  const directory = session.directory || ""

  const info = await client.session.get({ sessionID: session.id })
  const childInput = { parentID: session.id, limit: 100, order: "asc" }
  const mcpInput = directory ? { location: { directory } } : {}
  const [messageResult, childrenResponse, mcpResponse] = await Promise.all([
    listMessages(client, session.id, requestedLimit).catch((error) => ({ messages: [], truncated: false, error, limit: requestedLimit })),
    client.session.list(childInput).catch(() => ({ data: [] })),
    client.mcp.list(mcpInput).catch(() => ({ data: [] })),
  ])
  const children = (childrenResponse && childrenResponse.data) || []
  const mcpServers = (mcpResponse && mcpResponse.data) || []
  return {
    stats: summarize(info, messageResult.messages, children, mcpServers),
    truncated: messageResult.truncated,
    analyzedMessages: messageResult.messages.length,
    analysisLimit: messageResult.limit,
    messageError: messageResult.error ? String(messageResult.error.message || messageResult.error) : undefined,
  }
}


module.exports = { collectStats, summarize, listMessages, fmtTokens, MAX_ANALYSIS_MESSAGES }
