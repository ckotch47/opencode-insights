// Minimal DOM helpers used by Insights screens.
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

module.exports = { el, chartIcon }
