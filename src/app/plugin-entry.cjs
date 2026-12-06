/**
 * opencode-insights — what a session used and produced.
 *
 * A button in the chat header opens a popover with tokens, cost, subagents,
 * tools, MCP servers, web sources, files and skills. The same report is
 * available as a side panel.
 */

const { Command, MenuItem, Panel, Plugin, Slot } = require("@opencode/plugin/gui")

const { collectStats, summarize, listMessages, MAX_ANALYSIS_MESSAGES } = require("../entities/session-report.cjs")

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
    "analysis.range": "Analyze latest messages",
    "analysis.count": "Analyzed {{count}} messages",
    "refresh": "Refresh",
    "retry": "Retry",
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
    "analysis.range": "Анализировать последние сообщения",
    "analysis.count": "Проанализировано сообщений: {{count}}",
    "refresh": "Обновить",
    "retry": "Повторить",
    "close": "Закрыть",
    "openPanel": "Открыть в панели",
    "toast.noSession": "Откройте сессию, чтобы увидеть статистику",
  },
}


/* ------------------------------------------------------------------ dom */

const { renderHeader, renderPanel, renderReport, openPanel } = require("../pages/insights-screens.cjs")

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
module.exports.__test = { collectStats, summarize, listMessages, MAX_ANALYSIS_MESSAGES, renderHeader, renderPanel, renderReport }
