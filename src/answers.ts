// A bounded arithmetic grammar. Input is always data, never JavaScript.
function arithmetic(raw: string): number | undefined {
  const expression = raw.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-')
  if (!/^[\d\s.+\-*/()^%]+$/.test(expression) || !/[+*/^%]|.\s*-/.test(expression)) return
  const tokens = expression.match(/(?:\d+\.\d*|\.\d+|\d+)|[()+\-*/^%]/g) ?? []
  if (tokens.length > 80) return
  let i = 0
  function atom(): number {
    const token = tokens[i++]
    let value: number
    if (token === '(') {
      value = sum()
      if (tokens[i++] !== ')') return NaN
    } else value = Number(token)
    if (tokens[i] === '%') {
      i++
      value /= 100
    }
    return value
  }
  function power(): number {
    if (tokens[i] === '-') {
      i++
      return -power()
    }
    if (tokens[i] === '+') {
      i++
      return power()
    }
    const value = atom()
    if (tokens[i] !== '^') return value
    i++
    return value ** power()
  }
  function product() {
    let value = power()
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++]
      const right = power()
      value = op === '*' ? value * right : value / right
    }
    return value
  }
  function sum() {
    let value = product()
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++]
      const right = product()
      value = op === '+' ? value + right : value - right
    }
    return value
  }
  const value = sum()
  if (i === tokens.length && Number.isFinite(value)) return value
}

const scales: Record<string, number>[] = [
  { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
  { mg: 0.001, g: 1, kg: 1000, lb: 453.59237, lbs: 453.59237, oz: 28.349523125 },
  { ms: 0.001, s: 1, min: 60, h: 3600, hr: 3600, day: 86400, days: 86400 },
  { ml: 1, l: 1000 },
  { b: 1, kb: 1000, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 },
]
function convert(value: number, from: string, to: string) {
  const group = scales.find((unit) => Object.hasOwn(unit, from) && Object.hasOwn(unit, to))
  if (group) return (value * group[from]) / group[to]
  if (!/^[cfk]$/.test(from) || !/^[cfk]$/.test(to)) return
  const c = from === 'f' ? ((value - 32) * 5) / 9 : from === 'k' ? value - 273.15 : value
  return to === 'f' ? (c * 9) / 5 + 32 : to === 'k' ? c + 273.15 : c
}
export function instantAnswer(raw: string) {
  if (raw.length > 160) return
  const text = raw.trim().replace(/^=\s*/, '')
  const units = text.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?([a-z]+)\s+(?:to|in)\s+°?([a-z]+)$/i)
  const percentage = text.match(/^([+-]?\d+(?:\.\d+)?)\s*%\s+of\s+([+-]?\d+(?:\.\d+)?)$/i)
  const value = units
    ? convert(Number(units[1]), units[2].toLowerCase(), units[3].toLowerCase())
    : percentage
      ? (Number(percentage[1]) / 100) * Number(percentage[2])
      : arithmetic(text)
  if (value === undefined || !Number.isFinite(value)) return
  const result = String(Number(value.toPrecision(12)))
  return { value: result, label: units ? result + ' ' + units[3] : result }
}
