// Session panel, header popover and report widgets.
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


/* ------------------------------------------------------------------- ui */

const { createEffect, onCleanup } = require("solid-js")
const { collectStats, fmtTokens } = require("../entities/session-report.cjs")
const { el, chartIcon } = require("../shared/dom.cjs")
const { panelHeader, panelTitle, sectionHeading, interactiveRow, iconButton } = require("../shared/ui-contract.cjs")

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
    el("div", { class: sectionHeading, text: title }),
    body,
  )
  return { root, body }
}

function row(ctx, label, value, options = {}) {
  const node = el(
    options.onclick ? "button" : "div",
    {
      type: options.onclick ? "button" : undefined,
      class: `${options.onclick ? interactiveRow : "flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left"} ${
        options.onclick ? "" : ""
      }`,
      title: options.title,
      onclick: options.onclick,
    },
    el("span", { class: "min-w-0 flex-1 truncate text-[12px] text-v2-text-text-base", text: label }),
    el("span", { class: "shrink-0 text-[11px] text-v2-text-text-faint", text: value }),
  )
  return node
}

function buildReport(ctx, session, stats, truncated, analysisLimit = 5000) {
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
  nodes.push(el("div", {
    class: "px-2 pt-1 text-[10px] text-v2-text-text-faint",
    role: "status",
    text: `${ctx.t("analysis.count", { count: stats.messages })}${truncated ? ` · ${ctx.t("truncated")}` : ""}`,
  }))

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
    subagents.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", role: "status", text: t("subagents.none") }))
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
    skills.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", role: "status", text: t("skills.none") }))
  } else {
    for (const skill of stats.skills) skills.body.append(row(ctx, skill.name, `×${skill.count}`))
  }
  nodes.push(skills.root)

  const sources = section(ctx, t("sources.title"))
  const hasSources = stats.mcp.length || stats.domains.length || stats.files.length
  if (!hasSources) {
    sources.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", role: "status", text: t("sources.none") }))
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
    tools.body.append(el("div", { class: "px-1 py-1 text-[11px] text-v2-text-text-faint", role: "status", text: t("tools.none") }))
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
  const status = el("div", { class: "sr-only", role: "status", "aria-live": "polite" })
  const title = el("div", { class: panelTitle, text: ctx.t("panel.title") })
  const refresh = el(
    "button",
    {
      type: "button",
      class: iconButton,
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
          class: iconButton,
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
      { class: panelHeader },
      title,
      status,
      refresh,
      close,
    ),
    body,
  )

  let disposed = false
  let hasContent = false
  let loadRevision = 0
  let analysisLimit = Math.min(5000, Math.max(1, Number(options.analysisLimit) || 5000))
  const load = async () => {
    const revision = ++loadRevision
    status.textContent = ctx.t("state.loading")
    if (!hasContent) body.replaceChildren(el("div", { class: "px-1 py-2 text-[12px] text-v2-text-text-faint", role: "status", text: ctx.t("state.loading") }))
    try {
      const result = await collectStats(session, analysisLimit)
      if (disposed || revision !== loadRevision) return
      const nodes = buildReport(ctx, session, result.stats, result.truncated, analysisLimit)
      const selector = el(
        "label",
        { class: "flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-v2-text-text-faint" },
        el("span", { text: ctx.t("analysis.range") }),
        el(
          "select",
          {
            "aria-label": ctx.t("analysis.range"),
            class: "rounded px-1 py-0.5",
            onchange: (event) => {
              analysisLimit = Number(event.currentTarget.value)
              void load()
            },
          },
          ...[500, 1000, 2500, 5000].map((value) =>
            el("option", { value: String(value), selected: value === analysisLimit, text: String(value) }),
          ),
        ),
      )
      nodes.unshift(selector)
      if (result.messageError) {
        nodes.unshift(
          el("div", {
            style: "padding: 4px 8px 0; font-size: 10px; color: var(--v2-state-fg-warning);",
            role: "status",
            text: `${ctx.t("state.messageError")}: ${result.messageError}`,
          }),
        )
      }
      body.replaceChildren(...nodes)
      hasContent = true
      status.textContent = ""
      if (options.onOpenPanel) {
        body.append(
          el(
            "button",
            {
              type: "button",
              class:
                "mt-2 flex w-full items-center justify-center rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
              onclick: options.onOpenPanel,
            },
            el("span", { text: ctx.t("openPanel") }),
          ),
        )
      }
    } catch (cause) {
      if (disposed || revision !== loadRevision) return
      const detail = cause && cause.message ? String(cause.message) : String(cause)
      const error = el("div", {
        class: "flex items-center justify-between gap-2 rounded-[6px] px-2 py-1 text-[11px] text-v2-text-text-danger",
        role: "alert",
        text: `${ctx.t("state.error")}: ${detail}`,
      })
      error.append(el("button", {
        type: "button",
        class: "shrink-0 rounded-[4px] px-2 py-1 text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
        "aria-label": ctx.t("retry"),
        onclick: () => void load(),
        text: ctx.t("retry"),
      }))
      status.textContent = ctx.t("state.error")
      if (hasContent) {
        if (typeof body.prepend === "function") body.prepend(error)
        else body.append(error)
      } else body.replaceChildren(error)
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
        "flex h-8 items-center gap-2 rounded-[6px] px-2 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
      title: ctx.t("slot.title"),
      "aria-label": ctx.t("slot.title"),
      "aria-expanded": "false",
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
    button.setAttribute("aria-expanded", "false")
    disposePopover = undefined
    closeOutside = undefined
  }

  button.addEventListener("click", (event) => {
    if (event && event.stopPropagation) event.stopPropagation()
    if (popover) {
      close()
      if (typeof button.focus === "function") button.focus()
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
      role: "dialog",
      "aria-label": ctx.t("slot.title"),
        style:
          "z-index: 80; width: 340px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); background: var(--v2-background-bg-base); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);",
      },
      report.root,
    )
    popover.style.display = "flex"
    popover.style.flexDirection = "column"
    document.body.append(popover)
    button.setAttribute("aria-expanded", "true")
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
        if (event.key === "Escape" && typeof button.focus === "function") button.focus()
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

module.exports = { tile, section, row, buildReport, renderReport, openPanel, renderHeader, renderPanel }
