/**
 * opencode-insights — what a session used and produced.
 *
 * A button in the chat header opens a popover with tokens, cost, subagents,
 * tools, MCP servers, web sources, files and skills. The same report is
 * available as a side panel.
 */

const { Command, MenuItem, Panel, Plugin, Slot } = require("@opencode/plugin/gui")
const { createEffect, onCleanup } = require("solid-js")

const MAX_PAGES = 25
const PAGE_SIZE = 200

/* ---------------------------------------------------------------- i18n */

const i18n = {
  en: {
    "panel.title": "Insights",
    "slot.title": "Session insights",
    "command.title": "Open Insights",
    "command.description": "Tokens, subagents, tools, sources and skills",
    "menu.title": "Insights",
    "state.loading": "Collecting insights…",
    "state.error": "Could not read the session",
    "state.messageError": "Messages are unavailable",
    "overview.tokens": "Tokens",
    "overview.cost": "Cost",
    "overview.steps": "Steps",
    "overview.messages": "Messages",
    "tokens.input": "in",
    "tokens.output": "out",
    "tokens.cache": "cache",
    "models.title": "Models",
    "models.calls": "{{count}} calls",
    "subagents.title": "Subagents",
    "subagents.none": "No subagents",
    "subagents.tokens": "{{tokens}} tokens",
    "skills.title": "Skills",
    "skills.none": "No skills used",
    "sources.title": "Sources",
    "sources.mcp": "MCP",
    "sources.web": "Web",
    "sources.files": "Files",
    "sources.none": "No sources",
    "sources.fileCount": "{{count}} files touched",
    "tools.title": "Tools",
    "tools.none": "No tool calls",
    "tools.failed": "{{count}} errors",
    "truncated": "Only the latest messages are counted",
    "refresh": "Refresh",
    "close": "Close",
    "openPanel": "Open in the panel",
    "toast.noSession": "Open a session to see insights",
  },
  ru: {
    "panel.title": "Статистика",
    "slot.title": "Статистика сессии",
    "command.title": "Открыть статистику",
    "command.description": "Токены, сабагенты, инструменты, источники и навыки",
    "menu.title": "Статистика",
    "state.loading": "Собираю статистику…",
    "state.error": "Не удалось прочитать сессию",
    "state.messageError": "Сообщения недоступны",
    "overview.tokens": "Токены",
    "overview.cost": "Стоимость",
    "overview.steps": "Шаги",
    "overview.messages": "Сообщения",
    "tokens.input": "вход",
    "tokens.output": "выход",
    "tokens.cache": "кэш",
    "models.title": "Модели",
    "models.calls": "{{count}} выз.",
    "subagents.title": "Сабагенты",
    "subagents.none": "Сабагентов нет",
    "subagents.tokens": "{{tokens}} токенов",
    "skills.title": "Навыки",
    "skills.none": "Навыки не использовались",
    "sources.title": "Источники",
    "sources.mcp": "MCP",
    "sources.web": "Web",
    "sources.files": "Файлы",
    "sources.none": "Источников нет",
    "sources.fileCount": "{{count}} файлов затронуто",
    "tools.title": "Инструменты",
    "tools.none": "Вызовов инструментов нет",
    "tools.failed": "{{count}} ошибок",
    "truncated": "Учтены только последние сообщения",
    "refresh": "Обновить",
    "close": "Закрыть",
    "openPanel": "Открыть в панели",
    "toast.noSession": "Откройте сессию, чтобы увидеть статистику",
  },
}

/* ------------------------------------------------------------------ dom */

function el(tag, props, ...children) {
  const node = document.createElement(tag)
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = value
      else if (key === "style") node.style.cssText = value
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value)
      else node.setAttribute(key, value)
    }
  }
  for (const child of children.flat(4)) {
    if (child === undefined || child === null || child === false) continue
    node.append(child)
  }
  return node
}

function chartIcon() {
  const namespace = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(namespace, "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("width", "16")
  svg.setAttribute("height", "16")
  svg.setAttribute("fill", "none")
  svg.setAttribute("aria-hidden", "true")
  for (const d of ["M2 13V9", "M6 13V6", "M10 13V8", "M14 13V3"]) {
    const path = document.createElementNS(namespace, "path")
    path.setAttribute("d", d)
    path.setAttribute("stroke", "currentColor")
    path.setAttribute("stroke-linecap", "round")
    svg.append(path)
  }
  return svg
}

function fmtCount(value) {
  const number = Math.round(Number(value) || 0)
  if (number < 1000) return String(number)
  if (number < 1_000_000) return `${(number / 1000).toFixed(number < 10_000 ? 1 : 0)}k`
  return `${(number / 1_000_000).toFixed(1)}M`
}

function fmtCost(value) {
  const number = Number(value) || 0
  if (number === 0) return "$0"
  return number < 0.01 ? `$${number.toFixed(4)}` : `$${number.toFixed(2)}`
}

function fmtTokens(tokens) {
  const input = Number(tokens && tokens.input) || 0
  const output = Number(tokens && tokens.output) || 0
  const cache = ((Number(tokens && tokens.cache && tokens.cache.read) || 0) + (Number(tokens && tokens.cache && tokens.cache.write) || 0)) || 0
  return { input, output, cache, total: input + output }
}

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

async function listMessages(client, sessionID) {
  const messages = []
  let cursor
  for (let page = 0; page < MAX_PAGES; page += 1) {
    // The API rejects `order` together with a cursor: only the first page has it.
    const input = cursor ? { sessionID, limit: PAGE_SIZE, cursor } : { sessionID, limit: PAGE_SIZE, order: "desc" }
    let response
    try {
      response = await client.message.list(input)
    } catch (error) {
      if (page === 0) throw error
      return { messages, truncated: true }
    }
    messages.push(...((response && response.data) || []))
    const next = response && response.cursor && response.cursor.next
    if (!next) return { messages, truncated: false }
    cursor = next
    if (page === MAX_PAGES - 1) return { messages, truncated: true }
  }
  return { messages, truncated: false }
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

async function collectStats(session) {
  const client = session.server && session.server.client
  if (!client) throw new Error("session client is unavailable")
  const directory = session.directory || ""

  const info = await client.session.get({ sessionID: session.id })
  const childInput = { parentID: session.id, limit: 100, order: "asc" }
  const mcpInput = directory ? { location: { directory } } : {}
  const [messageResult, childrenResponse, mcpResponse] = await Promise.all([
    listMessages(client, session.id).catch((error) => ({ messages: [], truncated: false, error })),
    client.session.list(childInput).catch(() => ({ data: [] })),
    client.mcp.list(mcpInput).catch(() => ({ data: [] })),
  ])
  const children = (childrenResponse && childrenResponse.data) || []
  const mcpServers = (mcpResponse && mcpResponse.data) || []
  return {
    stats: summarize(info, messageResult.messages, children, mcpServers),
    truncated: messageResult.truncated,
    messageError: messageResult.error ? String(messageResult.error.message || messageResult.error) : undefined,
  }
}

/* ------------------------------------------------------------------- ui */

function tile(ctx, label, value, hint) {
  return el(
    "div",
    {
      class: "flex min-w-0 flex-col gap-0.5 rounded-[6px] px-2 py-1.5",
      style: "background: var(--v2-overlay-simple-overlay-hover);",
    },
    el("span", { class: "text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: label }),
    el("span", { class: "truncate text-[14px] font-medium text-v2-text-text-base", text: value }),
    hint ? el("span", { class: "truncate text-[10px] text-v2-text-text-faint", text: hint }) : undefined,
  )
}

function section(ctx, title) {
  const body = el("div", { class: "flex flex-col" })
  const root = el(
    "div",
    { class: "px-1 pt-2" },
    el("div", { class: "pb-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint", text: title }),
    body,
  )
  return { root, body }
}

function row(ctx, label, value, options = {}) {
  const node = el(
    options.onclick ? "button" : "div",
    {
      type: options.onclick ? "button" : undefined,
      class: `flex w-full items-center gap-2 rounded-[4px] px-1 py-0.5 text-left ${
        options.onclick ? "hover:bg-v2-overlay-simple-overlay-hover" : ""
      }`,
      title: options.title,
      onclick: options.onclick,
    },
    el("span", { class: "min-w-0 flex-1 truncate text-[12px] text-v2-text-text-base", text: label }),
    el("span", { class: "shrink-0 text-[11px] text-v2-text-text-faint", text: value }),
  )
  return node
}

function buildReport(ctx, session, stats, truncated) {
  const nodes = []
  const t = ctx.t

  const tokens = stats.tokens
  const cache = tokens.cacheRead + tokens.cacheWrite
  const tokenHint =
    `${fmtCount(tokens.input)} ${t("tokens.input")} · ${fmtCount(tokens.output)} ${t("tokens.output")}` +
    (cache ? ` · ${fmtCount(cache)} ${t("tokens.cache")}` : "")
  const overview = el(
    "div",
    { style: "display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 2px 4px 0;" },
    tile(ctx, t("overview.tokens"), fmtCount(tokens.input + tokens.output), tokenHint),
    tile(ctx, t("overview.cost"), fmtCost(stats.cost)),
    tile(ctx, t("overview.steps"), fmtCount(stats.steps)),
    tile(ctx, t("overview.messages"), fmtCount(stats.messages)),
  )
  nodes.push(overview)

  if (truncated) {
    nodes.push(el("div", { class: "px-2 pt-1 text-[10px] text-v2-text-text-faint", text: t("truncated") }))
  }

  if (stats.models.length) {
    const models = section(ctx, t("models.title"))
    for (const model of stats.models) {
      const usage = fmtTokens(model.tokens)
      models.body.append(row(ctx, model.key, `${fmtCount(usage.input + usage.output)} · ${t("models.calls", { count: model.calls })}`))
    }
    nodes.push(models.root)
  }

  const subagents = section(ctx, t("subagents.title"))
  if (!stats.subagents.length) {
    subagents.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", text: t("subagents.none") }))
  } else {
    for (const child of stats.subagents) {
      const label = child.agent ? `${child.title} · ${child.agent}` : child.title
      subagents.body.append(
        row(ctx, label, `${fmtCount(child.tokens)} · ${fmtCost(child.cost)}`, {
          onclick: () => {
            if (ctx.tabs && typeof ctx.tabs.open === "function") {
              ctx.tabs.open({ server: session.server.id, id: child.id }, { focus: true })
            }
          },
          title: t("subagents.tokens", { tokens: fmtCount(child.tokens) }),
        }),
      )
    }
  }
  nodes.push(subagents.root)

  const skills = section(ctx, t("skills.title"))
  if (!stats.skills.length) {
    skills.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", text: t("skills.none") }))
  } else {
    for (const skill of stats.skills) skills.body.append(row(ctx, skill.name, `×${skill.count}`))
  }
  nodes.push(skills.root)

  const sources = section(ctx, t("sources.title"))
  const hasSources = stats.mcp.length || stats.domains.length || stats.files.length
  if (!hasSources) {
    sources.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", text: t("sources.none") }))
  } else {
    if (stats.mcp.length) {
      sources.body.append(el("div", { class: "px-1 pt-1 text-[10px] text-v2-text-text-faint", text: t("sources.mcp") }))
      for (const server of stats.mcp) sources.body.append(row(ctx, server.server, `${server.calls} · ${server.tools.size}`))
    }
    if (stats.domains.length) {
      sources.body.append(el("div", { class: "px-1 pt-1 text-[10px] text-v2-text-text-faint", text: t("sources.web") }))
      for (const domain of stats.domains.slice(0, 8)) sources.body.append(row(ctx, domain.host, `×${domain.count}`))
    }
    if (stats.files.length) {
      sources.body.append(el("div", { class: "px-1 pt-1 text-[10px] text-v2-text-text-faint", text: t("sources.files") }))
      sources.body.append(row(ctx, t("sources.fileCount", { count: stats.files.length }), ""))
      for (const path of stats.files.slice(0, 6)) {
        const name = path.split(/[\\/]/).pop() || path
        sources.body.append(row(ctx, name, "", { title: path }))
      }
    }
  }
  nodes.push(sources.root)

  const tools = section(ctx, t("tools.title"))
  if (!stats.tools.length) {
    tools.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", text: t("tools.none") }))
  } else {
    for (const tool of stats.tools.slice(0, 10)) {
      tools.body.append(row(ctx, tool.name, tool.failed ? `${tool.calls} · ${t("tools.failed", { count: tool.failed })}` : String(tool.calls)))
    }
  }
  nodes.push(tools.root)

  return nodes
}

function renderReport(ctx, session, options = {}) {
  const fill = options.fill !== false
  const root = el("div", { class: `flex min-h-0 flex-col ${fill ? "flex-1" : ""}` })
  const body = el("div", { class: `min-h-0 overflow-y-auto px-2 pb-2 ${fill ? "flex-1" : ""}` })
  if (options.maxBodyHeight) body.style.maxHeight = options.maxBodyHeight
  const title = el("div", { class: "min-w-0 flex-1 truncate px-1 text-[13px] font-medium text-v2-text-text-base", text: ctx.t("panel.title") })
  const refresh = el(
    "button",
    {
      type: "button",
      class: "flex size-6 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover",
      title: ctx.t("refresh"),
      "aria-label": ctx.t("refresh"),
      onclick: () => void load(),
    },
    el("span", { text: "↻" }),
  )
  const close = options.onClose
    ? el(
        "button",
        {
          type: "button",
          class: "flex size-6 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover",
          title: ctx.t("close"),
          "aria-label": ctx.t("close"),
          onclick: options.onClose,
        },
        el("span", { text: "×" }),
      )
    : undefined
  root.append(
    el(
      "div",
      { class: "flex shrink-0 items-center gap-1 px-2 pb-1 pt-2" },
      title,
      refresh,
      close,
    ),
    body,
  )

  let disposed = false
  const load = async () => {
    body.replaceChildren(el("div", { class: "px-1 py-2 text-[12px] text-v2-text-text-faint", text: ctx.t("state.loading") }))
    try {
      const result = await collectStats(session)
      if (disposed) return
      const nodes = buildReport(ctx, session, result.stats, result.truncated)
      if (result.messageError) {
        nodes.unshift(
          el("div", {
            style: "padding: 4px 8px 0; font-size: 10px; color: var(--v2-state-fg-warning);",
            text: `${ctx.t("state.messageError")}: ${result.messageError}`,
          }),
        )
      }
      body.replaceChildren(...nodes)
      if (options.onOpenPanel) {
        body.append(
          el(
            "button",
            {
              type: "button",
              class:
                "mt-2 flex w-full items-center justify-center rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
              onclick: options.onOpenPanel,
            },
            el("span", { text: ctx.t("openPanel") }),
          ),
        )
      }
    } catch (cause) {
      if (disposed) return
      const detail = cause && cause.message ? String(cause.message) : String(cause)
      body.replaceChildren(el("div", { class: "px-1 py-2 text-[12px] text-v2-text-text-danger", text: `${ctx.t("state.error")}: ${detail}` }))
    }
  }

  void load()
  return {
    root,
    load,
    dispose: () => {
      disposed = true
    },
  }
}

function openPanel(ctx, session) {
  const key = `${ctx.id}:insights`
  if (!ctx.layout.side.opened(session)) ctx.layout.side.toggle(session)
  ctx.layout.open(key, session, { tab: "select" })
}

function renderHeader(ctx, input) {
  const button = el(
    "button",
    {
      type: "button",
      class:
        "flex h-7 items-center gap-1 rounded-[6px] px-1.5 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover",
      title: ctx.t("slot.title"),
      "aria-label": ctx.t("slot.title"),
    },
    chartIcon(),
  )

  let popover
  let disposePopover
  let closeOutside

  const close = () => {
    if (!popover) return
    if (disposePopover) disposePopover()
    if (closeOutside) {
      document.removeEventListener("mousedown", closeOutside)
      document.removeEventListener("keydown", closeOutside)
    }
    if (popover.remove) popover.remove()
    popover = undefined
    disposePopover = undefined
    closeOutside = undefined
  }

  button.addEventListener("click", (event) => {
    if (event && event.stopPropagation) event.stopPropagation()
    if (popover) {
      close()
      return
    }
    const session = input.session
    const report = renderReport(ctx, session, {
      onClose: close,
      fill: false,
      maxBodyHeight: "min(60vh, 420px)",
      onOpenPanel: () => {
        close()
        openPanel(ctx, session)
      },
    })
    popover = el(
      "div",
      {
        class: "fixed overflow-hidden rounded-[8px] border border-v2-border-border-base",
        style:
          "z-index: 80; width: 340px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); background: var(--v2-background-bg-base); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);",
      },
      report.root,
    )
    popover.style.display = "flex"
    popover.style.flexDirection = "column"
    document.body.append(popover)
    const rect = button.getBoundingClientRect()
    popover.style.top = `${Math.round(rect.bottom + 6)}px`
    const right = Math.max(8, Math.round(window.innerWidth - rect.right))
    popover.style.right = `${right}px`
    if (window.innerWidth - right - 340 < 8) {
      popover.style.right = "auto"
      popover.style.left = "8px"
    }
    disposePopover = report.dispose

    closeOutside = (event) => {
      if (event && event.type === "keydown") {
        if (event.key === "Escape") close()
        return
      }
      const target = event && event.target
      if (target && (popover === target || (popover && popover.contains && popover.contains(target)))) return
      if (target && button.contains && button.contains(target)) return
      close()
    }
    document.addEventListener("mousedown", closeOutside)
    document.addEventListener("keydown", closeOutside)
  })

  let lastID = input.session.id
  createEffect(() => {
    const id = input.session.id
    if (!input.active) {
      close()
      return
    }
    if (id !== lastID) {
      lastID = id
      close()
    }
  })

  onCleanup(close)
  return button
}

function renderPanel(ctx, session) {
  const report = renderReport(ctx, session)
  return el(
    "div",
    { class: "flex h-full min-h-0 flex-col", style: "background: var(--v2-background-bg-base);" },
    report.root,
  )
}

module.exports = Plugin.define({
  i18n,
  setup(ctx) {
    ctx.add(Slot, {
      at: "session.header",
      order: 100,
      render: (input) => renderHeader(ctx, input),
    })

    ctx.add(Panel, () => ({
      id: "insights",
      region: "side",
      width: 360,
      list: () => [{ id: "insights", title: ctx.t("panel.title") }],
      render: (props) => renderPanel(ctx, props.session),
    }))

    ctx.add(Command, () => ({
      id: "insights",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      keywords: "insights stats статистика токены сабагенты skills sources",
      slash: { name: "insights" },
      run: () => {
        const session = ctx.sessions.current() || ctx.sessions.list()[0]
        if (!session) {
          ctx.toast.show({ title: ctx.t("panel.title"), description: ctx.t("toast.noSession"), variant: "warning" })
          return
        }
        openPanel(ctx, session)
      },
    }))

    ctx.add(MenuItem, () => ({
      menu: "session.panel",
      id: "insights",
      title: ctx.t("menu.title"),
      icon: "window-analytics",
      run: () => {
        const session = ctx.sessions.current() || ctx.sessions.list()[0]
        if (!session) return
        openPanel(ctx, session)
      },
    }))
  },
})

module.exports.default = module.exports
module.exports.__esModule = true
module.exports.__test = { collectStats, summarize, listMessages, renderHeader, renderPanel }
