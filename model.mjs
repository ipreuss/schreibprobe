export function check(ok, message = 'Unvollständige oder beschädigte Datei.') {
  if (!ok) throw Error(message)
}
const string = value => typeof value === 'string'
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
const prefix = (ids, trail) => trail.every((v, i) => ids[i] === v)
export const edge = (from, to) => from + ' → ' + to
export const ends = key => key.split(' → ')
export const spoken = text => text.replace(/[ \t]*\?\?.*$/gm, '').trim()
export const questions = text => text.match(/\?\?.*$/gm) || []
export const statuses = ['Offen', 'Fertig', 'Rückfrage']

// Keep the fixed parts of the document verbatim, including line endings.
function parse(markdown, blocks) {
  check(string(markdown))
  const marks = [...markdown.matchAll(/^\*\*([A-Z]+\d+) · (.+?)\*\*[ \t]*\r?$/gm)]
  const seen = new Set()
  for (const [, id] of marks) {
    check(!seen.has(id), 'Doppelte Marke ' + id)
    seen.add(id)
  }
  for (const {id} of blocks) check(seen.has(id), 'Fehlende Marke ' + id)
  check(marks.length === blocks.length, 'Unerwartete Marke. Bitte die Fassung prüfen.')
  const fixed = [markdown.slice(0, marks[0].index)]
  const values = {}
  marks.forEach((match, i) => {
    const [, id, title] = match
    check(id === blocks[i].id && title === blocks[i].title, 'Überschrift oder Reihenfolge prüfen bei ' + id)
    const raw = markdown.slice(match.index + match[0].length, marks[i+1]?.index)
    const start = raw.match(/^\n(?:[ \t]*\r?\n)*(?:\*[^\n]*\*\r?\n(?:[ \t]*\r?\n)*)?/u)?.[0]
    check(start, 'Text fehlt bei ' + id)
    const body = raw.slice(start.length).replace(/(?:\r?\n[ \t]*)+$/, '')
    check(spoken(body), 'Leere Marke ' + id)
    const indent = body.match(/^[ \t]*/)[0]
    fixed.push(match[0]+start, indent, raw.slice(start.length+body.length))
    values[id] = body.split(/\r?\n/).map(line => {
      check(!line || line.startsWith(indent), 'Einrückung prüfen bei ' + id)
      return line.slice(indent.length)
    }).join('\n')
  })
  return {fixed, values}
}

export function prepare(pkg) {
  check(pkg?.format === 'Schreibprobe/1', 'Keine passende Paketdatei.')
  const {blocks, routes, setup, id, version, title, intro, background} = pkg
  check([id, version, title, intro, background].every(string) && id && version)
  const topics = pkg.topics ?? []
  check(Array.isArray(topics) && topics.every(t => string(t?.title) && string(t.text)),
    'Die Hintergrundtexte sind unvollständig.')
  check(Array.isArray(blocks) && blocks.length && Array.isArray(routes) && routes.length)
  check(Array.isArray(setup) && setup.every(s => string(s.label) && Array.isArray(s.options) &&
    s.options.length && s.options.every(string)))
  const byId = new Map(), answers = new Map(), edges = new Set()
  for (const b of blocks) {
    check(string(b.id) && /^[A-Z]+\d+$/.test(b.id) && !byId.has(b.id), 'Ungültige oder doppelte Marke ' + b.id)
    check(string(b.title) && string(b.guide) && [b.section,b.caption,b.hint,b.fixed,b.free].every(s => s == null || string(s)))
    if (b.topic != null) check(topics.some(t => t.title === b.topic), 'Hintergrund fehlt bei '+b.id)
    if (b.after) check(Object.values(b.after).every(string))
    if (b.png) check(string(b.png) && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(b.png), 'Ungültiges PNG bei ' + b.id)
    if (b.flex) check(byId.size && !b.section, 'Unzulässige Textgrenze bei ' + b.id)
    byId.set(b.id,b)
    if (b.choices) {
      check(Array.isArray(b.choices) && b.choices.length)
      for (const group of b.choices) {
        check(Array.isArray(group) && group.length >= 2 && !answers.has(group[0]))
        answers.set(group[0], b.id)
      }
    }
  }
  // Only an explicit scene reference designates an image as dialogue-free.
  // Older packages may have reference shots containing text.
  for (const b of blocks) {
    if (b.scene != null) check(string(b.scene) && byId.has(b.scene),'Unbekannte Bildmarke bei '+b.id)
  }
  const nested = new Set()
  for (const b of blocks) {
    for (const group of b.choices || []) {
      for (const id of group) {
        check(byId.has(id) && !byId.get(id).choices && !nested.has(id), 'Ungültige Antwortgruppe bei '+b.id)
        nested.add(id)
      }
    }
  }
  const reachable = new Set()
  for (const route of routes) {
    check(Array.isArray(route.setup) && route.setup.length === setup.length &&
      route.setup.every((n,i) => Number.isInteger(n) && setup[i].options[n] !== undefined))
    const {ids} = route
    check(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length)
    check(ids[0] === blocks[0].id, 'Ungültiger Einstieg.')
    ids.forEach((key,i) => {
      check(byId.has(key), 'Unbekannte Marke im Weg.')
      reachable.add(key)
      if (i) edges.add(edge(ids[i-1],key))
      if (answers.has(key)) check(answers.get(key) === ids[i-1])
      const choices = byId.get(key).choices
      if (choices) check(choices.some(g => g.every((v,j) => v === ids[i+j+1])), 'Reaktion fehlt bei ' + key)
    })
  }
  check(reachable.size === blocks.length, 'Im Ablauf fehlen Stellen.')
  for (const [id,prompt] of answers) check(edges.has(edge(prompt,id)), 'Antwort ohne Weg bei '+id)
  const {fixed, values} = parse(pkg.markdown, blocks)
  return {pkg, byId, answers, edges, fixed, values}
}

export function readCopy(book, markdown) {
  const {fixed, values} = parse(markdown, book.pkg.blocks)
  check(same(fixed, book.fixed), 'Falsche Fassung oder geänderte Beschriftung, Regie oder Einrückung.')
  for (const [id, text] of Object.entries(book.values)) {
    const found = questions(values[id])
    for (const q of questions(text)) {
      check(found.includes(q), 'Vorhandene Frage fehlt bei ' + id)
      found.splice(found.indexOf(q),1)
    }
  }
  return values
}

// Blank lines around a text belong to the document, not to the draft. Phones and
// habits add them easily, so they must not look like a damaged copy.
const trimEdges = text => text.replace(/^\s+/,'').replace(/(?:\r?\n[ \t]*)+$/,'')

export function renderCopy(book, state) {
  const {fixed, pkg} = book
  const newline = pkg.markdown.includes('\r\n') ? '\r\n' : '\n'
  let md = fixed[0]
  const expected = {}
  pkg.blocks.forEach(({id}, i) => {
    const [before, indent, after] = fixed.slice(i*3+1,i*3+4)
    let text = trimEdges(state.text[id])
    check(spoken(text), 'Leere Marke '+id+' – ein Arbeitsstand ist trotzdem möglich.')
    // Without a guide line of its own, an italic first line would be read as one.
    check(/\n\*/.test(before) || !/^\*[^\n]*\*[ \t]*(\n|$)/.test(text),
      'Die erste Zeile bei '+id+' steht ganz zwischen Sternchen und sähe aus wie Regie. Bitte die Sternchen entfernen.')
    for (const [key, note] of Object.entries(state.notes)) {
      // The tick may be set before anything is written.
      if (!note.share || !note.text.trim() || !(key === id || ends(key)[1] === id)) continue
      const where = key === id ? '' : key+' · '
      text += '\n\n?? '+where+note.text.trim().replace(/\s*\n\s*/g,' ')
    }
    expected[id] = text
    md += before + text.split('\n').map(line => line && indent+line).join(newline) + after
  })
  const copy = readCopy(book, md)
  for (const id in expected) check(expected[id] === copy[id], 'Absatzgrenzen oder Einrückung prüfen bei '+id)
  return md
}

export function initial(book) {
  const first = book.pkg.routes[0]
  return {mode:'Manuskript', active:first.ids[0], trail:first.ids.slice(0,1), setup:first.setup,
    text:{...book.values}, notes:{}, status:{}, editing:[], back:null}
}
export function possible(book, state) {
  return book.pkg.routes.filter(r => same(r.setup,state.setup) && prefix(r.ids,state.trail))
}
// A different setup may offer a different subset of the same question's answers.
export function offered(book, state) {
  const routes = possible(book,state)
  return (book.byId.get(state.trail.at(-1)).choices ?? []).map(([option]) => option)
    .filter(option => routes.some(r => r.ids[state.trail.length] === option))
}
export function nextAnswer(book, state, answer) {
  const options = offered(book,state)
  return options[options.indexOf(answer)+1] ?? null
}
// From a reaction straight to the reaction to the next answer of the same question.
export function nextReaction(book, state, id) {
  const at = state.trail.findLastIndex(key => book.answers.has(key))
  if (at < 1) return null
  const from = {...state,trail:state.trail.slice(0,at)}
  const chosen = state.trail[at]
  const groups = book.byId.get(from.trail.at(-1)).choices
  if (!groups.some(group => group[0] === chosen && group.includes(id))) return null
  const answer = nextAnswer(book,from,chosen)
  return answer && {answer,trail:advance(book,from,answer)}
}
// Comments on one connection are kept under "D08 → D11" and belong to D11.
export const connections = (state, id) =>
  Object.keys(state.notes).filter(key => ends(key)[1] === id && state.notes[key].text.trim())
export const before = (book, id) => [...book.edges].map(ends).filter(([,to]) => to === id).map(([from]) => from)
// Earlier drafts may hold "Rückfrage". Comments cover that now, so it counts as open.
export const unfinished = (book, state) => book.pkg.blocks.filter(b => state.status[b.id] !== 'Fertig')

export function validate(book,s) {
  check(['Manuskript','Spiel'].includes(s.mode) && book.byId.has(s.active))
  check(Array.isArray(s.editing) && s.editing.every(id => book.byId.has(id)))
  for (const part of [s.text,s.status,s.notes]) check(part && typeof part === 'object' && !Array.isArray(part))
  for (const id of book.byId.keys()) check(string(s.text[id]) && statuses.includes(s.status[id] ?? 'Offen'))
  for (const [key,n] of Object.entries(s.notes)) {
    check((book.byId.has(key) || book.edges.has(key)) && string(n.text) && typeof n.share === 'boolean')
  }
  for (const path of [s, s.back].filter(Boolean)) {
    check(Array.isArray(path.trail) && path.trail.length && !book.answers.has(path.trail.at(-1)) &&
      Array.isArray(path.setup) && possible(book,path).length,
      'Dieser Weg passt nicht zur Fassung.')
  }
  if (s.mode === 'Spiel') check((book.answers.get(s.active) || s.active) === s.trail.at(-1), 'Unpassende Spielposition.')
  return s
}
export function advance(book, state, answer) {
  const n = state.trail.length
  const route = possible(book,state).find(r => !answer || r.ids[n] === answer)
  const next = route?.ids.slice(n,n+(answer ? 2 : 1))
  check(next?.length && !!answer === !!book.byId.get(state.trail.at(-1)).choices)
  return [...state.trail,...next]
}
export function previous(book, trail) {
  if (trail.length < 2) return null
  // The chosen answer was part of the preceding screen, not a separate stop.
  return trail.slice(0,book.answers.has(trail.at(-2)) ? -2 : -1)
}
export function rewind(book, trail) {
  const i = trail.findLastIndex(id => book.answers.has(id))
  return i < 0 ? null : trail.slice(0,i)
}

// Prefer the longest shared history, then the closest entry conditions.
export function pathsTo(book, state, id) {
  const target = book.answers.get(id) || id
  const paths = new Map()
  for (const route of book.pkg.routes) {
    if (!route.ids.includes(id)) continue
    const trail = route.ids.slice(0,route.ids.indexOf(target)+1)
    const prev = trail.at(-2)
    let n = 0
    while (n < trail.length && trail[n] === state.trail[n]) n++
    const score = n*(state.setup.length+1) + route.setup.filter((x,i) => x === state.setup[i]).length
    if (!paths.has(prev) || paths.get(prev).score < score) paths.set(prev,{trail,setup:route.setup,score})
  }
  return [...paths.values()].sort((a,b) => b.score-a.score)
}
