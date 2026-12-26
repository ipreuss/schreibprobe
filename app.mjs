import {advance, edge, pathsTo, possible, previous, rewind, spoken, questions} from './model.mjs?v=20261226-133431'
import {files} from './files.mjs?v=20261226-133431'

const $ = selector => document.querySelector(selector)
function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (cls) node.className = cls
  return node
}
function button(label, fn, cls, pressed) {
  const b = el('button',label,cls)
  b.onclick = fn
  if (pressed != null) b.setAttribute('aria-pressed',String(pressed))
  return b
}
function select(label, options, index, change) {
  const s = el('select')
  s.setAttribute('aria-label',label)
  options.forEach(option => s.add(new Option(option)))
  s.selectedIndex = index
  s.onchange = () => change(s.selectedIndex)
  return s
}
function details(label, ...nodes) {
  const d = el('details')
  d.append(el('summary',label),...nodes)
  return d
}
// Reuse the same controls on small screens so open sections and choices survive.
function restoreMenu() {
  if (!$('#dialog aside')) return
  $('header').append($('#files'))
  $('#layout').prepend($('aside'))
}
$('#menu').onclick = () => dialog('Menü', $('#files'), $('aside'))
function dialog(title,...nodes) {
  restoreMenu()
  $('#dialog').replaceChildren(el('h2',title),...nodes)
  if (!$('dialog').open) $('dialog').showModal()
  $('dialog').scrollTop = 0
}
const close = () => $('dialog').close()
$('dialog').onclose = () => {
  if ($('dialog').open) return
  restoreMenu()
  $('#dialog').replaceChildren()
}
const phone = () => $('#menu').offsetWidth > 0
let book, s, play, prefs, views, positions, caret, comment, showPrevious, comparing, place, undo, showRegie
const storage = files({el,button,dialog,close,refresh})
function refresh(next,state,reset) {
  if (!book) {
    storage.ready()
    $('#background').hidden = false
  }
  book = next
  s = state
  if (reset) {
    views = {}
    positions = {}
    caret = {}
    comment = null
    showPrevious = false
    showRegie = false
    comparing = false
    undo = null
    delete $('#background').dataset.place
  }
  draw()
  if (s.active !== book.pkg.blocks[0].id) focusHere()
}
const current = () => s.trail.at(-1)
const promptFor = id => book.answers.get(id) || id
// A different setup may offer a different subset of the same question's answers.
const offered = (id,routes) => routes.some(r => r.ids[s.trail.length] === id)
const onStage = id => current() === id || (current() === book.answers.get(id) && offered(id,possible(book,s)))
const parent = id => book.answers.has(id) ? promptFor(id) : s.trail.at(-2)
const caption = id => id+' · '+book.byId.get(id).title

// Scrolling the manuscript must not move the cursor, save or rebuild a card.
// Keep the two destinations in the header explicit until the user taps one.
function readingPlace() {
  if (play || !phone()) return s.active
  const top = $('header').getBoundingClientRect().bottom
  const middle = (top + innerHeight) / 2
  const field = document.activeElement
  if (field.matches('main textarea')) {
    const r = field.getBoundingClientRect()
    if (r.bottom > top && r.top < innerHeight) return field.closest('article').id
  }
  let best = s.active, distance = Infinity
  for (const card of document.querySelectorAll('main article')) {
    const rect = card.getBoundingClientRect()
    if (rect.top >= innerHeight) break
    if (rect.bottom <= top) continue
    const gap = Math.max(rect.top-middle,middle-rect.bottom,0)
    if (gap < distance) {
      best = card.id
      distance = gap
      if (!gap) break
    }
  }
  return best
}
function markPlace() {
  if (!book || $('dialog').open) return
  place = readingPlace()
  for (const control of [$('#background'),$('#modes button:last-child')]) {
    if (control.dataset.place === place) continue
    control.dataset.place = place
    control.setAttribute('aria-description',caption(place))
  }
}
window.addEventListener('scroll',markPlace,{passive:true})
window.addEventListener('resize',markPlace)
document.addEventListener('focusin',event => {
  if (event.target.matches('main textarea')) markPlace()
})

function focusHere(field=false,top) {
  const node = $('#'+s.active)
  if (!node) return
  const area = $('#edit-'+s.active)
  const target = (field && area) || node.querySelector('button:not(.answer .prose,.enlarge)') || node
  target.focus({preventScroll:true})
  if (field && area && caret[area.id]) area.setSelectionRange(...caret[area.id])
  if (top != null) window.scrollTo(0,top)
  else if (field && area) area.scrollIntoView({block:'center'})
  else node.scrollIntoView({block:'nearest'})
}
// Android Chrome resizes the layout viewport when the keyboard opens.
window.addEventListener('resize',() => {
  const area = document.activeElement
  if (phone() && area.matches('textarea')) area.scrollIntoView({block:'nearest'})
})
function update(field=false) {
  draw()
  storage.save()
  focusHere(field)
  if (phone() && comment) $('#'+s.active+' .guide textarea')?.scrollIntoView({block:'nearest'})
}
function jump(id) {
  s.active = id
  comment = null
  update()
  $('#'+id).scrollIntoView({block:'start'})
}
function remember() {
  s.back ??= {setup:s.setup,trail:s.trail}
}
// Going on closes the fields on screen. Whether a text is finished is the author's call.
function onward(trail,writing=false) {
  const {choices=[]} = book.byId.get(current())
  const ids = [current(),...choices.map(([option]) => option)]
  s.editing = s.editing.filter(id => !ids.includes(id))
  move(trail)
  if (writing) edit(current())
}
function move(trail,before=null) {
  undo = before
  comparing = false
  s.trail = trail
  s.active = current()
  comment = null
  update()
  window.scrollTo(0,0)
}
function preview(path,id,compare=false) {
  undo = null
  remember()
  comparing = compare
  s.trail = path.trail
  s.setup = path.setup
  s.active = id
  s.mode = 'Spiel'
  comment = null
  close()
  update()
  const passage = $('main .compare-paths')
  if (passage) passage.scrollIntoView({block:'start'})
  else if (id !== current()) $('#'+id).scrollIntoView({block:'center'})
  else window.scrollTo(0,0)
}
function switchMode(mode) {
  if (s.mode === mode) return
  if (!play && place !== s.active) {
    s.active = place
    comment = null
  }
  // The tool row moves when a reader selects a new card by scrolling.
  // Anchor the return to that card even when the height above it changes.
  const top = () => $('#'+s.active)?.getBoundingClientRect().top ?? 0
  positions[s.mode] = {active:s.active,top:top()}
  if (mode === 'Spiel' && !onStage(s.active)) {
    comparing = false
    undo = null
    const path = pathsTo(book,s,s.active)[0]
    remember()
    s.trail = path.trail
    s.setup = path.setup
    if (JSON.stringify(s.back.trail) === JSON.stringify(path.trail) &&
        JSON.stringify(s.back.setup) === JSON.stringify(path.setup)) s.back = null
  }
  s.mode = mode
  draw()
  storage.save()
  const pos = positions[mode]
  // A new scene starts with the prompt. An answer or an open text field
  // should still be brought into view even on a long page.
  const start = play && current() === s.active && !$('#edit-'+s.active)
  const offset = pos?.active === s.active ? scrollY+top()-pos.top : (start ? 0 : undefined)
  focusHere(true,offset)
  markPlace()
}
function ways(id) {
  const list = el('div')
  const paths = pathsTo(book,s,id)
  const several = paths.length > 1
  for (const path of paths) {
    const from = path.trail.at(-2)
    if (!from) {
      list.append(el('p','Hier beginnt die Szene.'))
      continue
    }
    // The whole card is the button: what was answered, and the text right before this one.
    const card = button('',() => preview(path,id,true),'way')
    card.setAttribute('aria-label',edge(from,promptFor(id))+' lesen')
    const here = play && onStage(id) && s.trail.at(-2) === from
    const answer = path.trail.slice(0,-1).findLast(key => book.answers.has(key))
    const lines = []
    if (here) lines.push(el('small','So liest du es gerade','here'))
    path.setup.forEach((v,i) => {
      const axis = book.pkg.setup[i]
      if (v !== s.setup[i]) lines.push(el('small',axis.label+': '+axis.options[v]))
    })
    if (answer && answer !== from) lines.push(el('small','Antwort: '+spoken(s.text[answer])))
    lines.push(el('span',spoken(s.text[from]),'prose'))
    card.append(...lines)
    list.append(card)
  }
  dialog(several ? 'Nach welcher Antwort lesen?' : 'Was steht davor?',
    el('p',several ? caption(id)+' kommt auf mehreren Wegen vor. Tippe auf einen Text, um zu prüfen, ob deiner auch danach passt.' : caption(id)),list)
}

function direction(b) {
  const box = el('div',null,'guide')
  box.append(el('p',b.guide))
  const effect = onStage(b.id) && b.after?.[parent(b.id)]
  for (const [label,text] of [['Auf diesem Weg',effect],['Was bleiben muss',b.fixed],['Dein Spielraum',b.free]]) {
    if (!text) continue
    const line = el('p')
    line.append(el('strong',label+' · '),text)
    box.append(line)
  }
  return box
}

// In the game the direction starts as a two-line strip right above the text.
// Opened once, it stays open from passage to passage until it is closed again.
function regie(b) {
  const node = details('',direction(b))
  node.className = 'regie'
  const summary = node.firstChild
  summary.append(el('b','Regie'),el('span',b.guide))
  node.open = showRegie
  node.ontoggle = () => { showRegie = node.open }
  return node
}

$('#background').onclick = () => {
  const active = book.byId.get(place)
  const {background,topics=[]} = book.pkg
  const body = el('div',null,'reference')
  body.append(el('span','Zur Stelle · '+caption(active.id),'overline'),direction(active),
    el('h3','Personen und Vorgeschichte'),el('p',background))
  // Show the relevant entry first. Keep the remaining topics within easy reach.
  const related = topic => topic.title === active.topic
  for (const topic of [...topics].sort((a,b) => related(b) - related(a))) {
    const section = details(topic.title,el('p',topic.text))
    section.open = related(topic)
    body.append(section)
  }
  dialog('Hintergrund',body)
}

function toggleAll(name) {
  const ids = prefs[name]
  if (ids.size === book.byId.size) ids.clear()
  else for (const id of book.byId.keys()) ids.add(id)
  draw()
}
function sidebar() {
  const {pkg} = book
  const side = $('aside')
  const expanded = [...side.children].filter(n => n.open).map(n => n.firstChild.textContent)
  const directory = details('Stellen')
  directory.open = !play && !phone()
  for (const b of pkg.blocks) {
    if (!b.section) continue
    directory.append(button(b.id+'  '+b.section,() => {
      if (play) preview(pathsTo(book,s,b.id)[0],b.id)
      else jump(b.id)
    },'plain',s.active === b.id))
  }
  const setup = details('Vorgeschichte')
  pkg.setup.forEach((axis,j) => {
    const label = el('label',axis.label)
    label.append(select(axis.label,axis.options,s.setup[j],value => {
      const next = [...s.setup]
      next[j] = value
      const first = pkg.routes.find(r => r.setup.every((v,k) => next[k] === v))
      if (!first) return
      remember()
      s.setup = next
      s.mode = 'Spiel'
      move(first.ids.slice(0,1))
    }))
    setup.append(label)
  })
  setup.append(el('small','Ein Wechsel startet am Anfang. Über „Zurück zu meinem Weg“ kommst du wieder hierher.'))
  const display = details('Lesehilfen')
  for (const name of Object.keys(prefs)) display.append(button(name+' überall',() => toggleAll(name),null,prefs[name].size === book.byId.size))
  side.replaceChildren(el('span',pkg.id+' · '+pkg.version,'overline'),button('Noch offen: '+unfinished().length+' von '+pkg.blocks.length,overview), directory,setup,display)
  for (const d of [setup, display]) d.open = expanded.includes(d.firstChild.textContent)
  // In the game the same button stands above the text.
  if (s.back && !play) side.prepend(ownWay())
}
function ownWay() {
  return button('Zurück zu meinem Weg',() => {
    const back = s.back
    s.back = null
    s.setup = back.setup
    s.mode = 'Spiel'
    move(back.trail)
  },'primary')
}
function edit(id) {
  s.active = id
  if (!s.editing.includes(id)) s.editing.push(id)
  comment = null
  update(true)
}
function field(key,value,change) {
  const area = el('textarea')
  area.id = 'edit-'+key.replaceAll(' → ','-')
  area.setAttribute('aria-label',key)
  area.value = value
  area.rows = Math.max(3, value.split('\n').length+2)
  area.oninput = () => { change(area.value); storage.save() }
  area.onblur = () => { caret[area.id] = [area.selectionStart,area.selectionEnd] }
  return area
}
// Keep the live textarea (and its selection) in place during comparison.
// An answer turns into the field right where it stands, so everything else follows below.
function versions(id,area,lead,answer) {
  const box = el('div',null,'versions')
  const tabs = el('div',null,'row')
  const pane = el('div',null,'version-pane')
  const original = el('div',play ? spoken(book.values[id]) : book.values[id],'original')
  original.hidden = true
  original.tabIndex = 0
  const draft = button('Entwurf',() => show(false),null,true)
  const compare = button('Original',() => show(true),null,false)
  function show(reading) {
    const offset = area.scrollTop
    draft.setAttribute('aria-pressed',String(!reading))
    compare.setAttribute('aria-pressed',String(reading))
    original.hidden = !reading
    area.inert = reading
    if (reading) original.scrollTop = offset
    else area.focus({preventScroll:true})
    box.scrollIntoView({block:'nearest'})
  }
  tabs.append(draft,compare)
  pane.append(area,original)
  const parts = [tabs,lead,pane].filter(Boolean)
  box.append(...(answer ? parts.reverse() : parts))
  return box
}
// Comments on one connection are kept under "D08 → D11". Show them wherever D11 is open.
const connections = id => Object.keys(s.notes).filter(key => key.endsWith(' → '+id) && s.notes[key].text.trim())
function notes(id) {
  const node = el('div',null,'guide notes')
  node.append(note(id))
  const here = play && onStage(id) && parent(id) ? edge(parent(id),id) : null
  const keys = connections(id)
  if (here && comment === here && !keys.includes(here)) keys.push(here)
  for (const key of keys) {
    const from = key.split(' → ')[0]
    const title = el('p','Nur wenn '+from+' davor steht','connection')
    title.append(el('small',spoken(s.text[from])))
    node.append(title,note(key))
  }
  const before = [...book.edges].filter(key => key.endsWith(' → '+id)).length
  if (here && before > 1 && !keys.includes(here)) node.append(button('+ Kommentar nur für den Fall, dass '+parent(id)+' davor steht',() => {
    comment = here
    update()
    $('.notes .note:last-of-type textarea').focus()
  },'plain'))
  return node
}
function note(key) {
  const node = el('div',null,'note')
  const note = s.notes[key] ?? {text:'',share:false}
  const label = el('label',null,'sharing')
  const checkbox = el('input')
  checkbox.type = 'checkbox'
  const area = field('Kommentar '+key,note.text,value => {
    note.text = value
    s.notes[key] = note
  })
  function updateSharing() {
    checkbox.checked = note.share
    area.placeholder = note.share ? 'Frage oder Hinweis für die Rückgabe …' : 'Notiz nur für dich …'
    area.setAttribute('aria-description',note.share ? 'Wird mitgeschickt' : 'Privat')
  }
  checkbox.onchange = () => {
    note.share = checkbox.checked
    s.notes[key] = note
    updateSharing()
    storage.save()
  }
  updateSharing()
  // The wording never changes, so the tick always means the same: send this along.
  const caption = el('span','Mit der Rückgabe mitschicken')
  caption.append(el('small','Ohne Haken bleibt die Notiz privat.'))
  label.append(checkbox,caption)
  node.append(label,area)
  return node
}
// Earlier drafts may hold "Rückfrage". Comments cover that now, so it counts as open.
const unfinished = () => book.pkg.blocks.filter(b => s.status[b.id] !== 'Fertig')
function finished(id) {
  const label = el('label',null,'finished')
  const box = el('input')
  box.type = 'checkbox'
  box.checked = s.status[id] === 'Fertig'
  box.onchange = () => {
    s.status[id] = box.checked ? 'Fertig' : 'Offen'
    update()
  }
  label.append(box,'Fertig')
  return label
}
function overview() {
  const open = unfinished()
  const list = el('div')
  for (const b of open) {
    const card = button('',() => {
      close()
      if (!play || onStage(b.id)) jump(b.id)
      else preview(pathsTo(book,s,b.id)[0],b.id)
    },'way brief')
    card.append(el('small',caption(b.id)+(s.text[b.id] !== book.values[b.id] ? ' · geändert' : '')),
      el('span',spoken(s.text[b.id]) || 'Noch kein Text','prose'))
    list.append(card)
  }
  const all = book.pkg.blocks.length
  dialog(open.length ? 'Noch nicht fertig' : 'Alles fertig',
    el('p',(all-open.length)+' von '+all+' Texten sind fertig.'+(open.length ? ' Tippe auf einen Text, um dorthin zu springen.' : '')),list)
}
function tools(b,node) {
  const {id} = b
  const row = el('div',null,'row tools')
  for (const name of Object.keys(prefs)) {
    if (name === 'Original' && s.editing.includes(id)) continue
    const ids = prefs[name]
    row.append(button(name,() => {
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      update()
      if (name === 'Original' && ids.has(id)) {
        $('#'+id+' > .original')?.scrollIntoView({block:'nearest'})
      }
    },null,ids.has(id)))
  }
  row.append(button('Kommentar',() => {comment = comment ? null : 'stelle'; update()},null,!!comment),
    finished(id),button('Noch offen: '+unfinished().length,overview))
  const several = pathsTo(book,s,id).length > 1
  if (several) row.append(button('Nach anderer Antwort lesen',() => ways(id)))
  else if (!play) row.append(button('Was steht davor?',() => ways(id),'plain'))
  node.append(row)
  if (comment) node.append(notes(id))
  const next = book.pkg.blocks[book.pkg.blocks.indexOf(b)+1]
  if (!play && next?.flex) node.append(button('Mit '+next.id+' bearbeiten',() => {
    s.editing = [...new Set([...s.editing,id,next.id])]
    update(true)
  },'plain'))
  if (b.flex) node.append(el('p','Sätze dürfen von der vorigen Stelle hierher wandern und zurück.','hint'))
  if (next && !next.flex && !play) node.append(el('small','Feste Grenze vor '+next.id))
}
function picture(source) {
  const img = el('img')
  img.alt = source.caption || 'Spielbild'
  img.onerror = () => {
    const stage = img.closest('.stage')
    if (stage) {
      stage.classList.add('missing')
      stage.querySelector('.enlarge').remove()
    }
    img.replaceWith(el('p','Bild nicht verfügbar.','hint'))
  }
  img.src = 'data:image/png;base64,'+source.png
  return img
}
// Close the field, or carry on with the next answer to the same question.
function finish(id,answer) {
  const row = el('div',null,'row finish')
  const shut = () => { s.editing = s.editing.filter(n => n !== id) }
  row.append(button('Feld schließen',() => {
    shut()
    s.active = id
    update()
  },'plain'))
  if (!answer) return row
  const routes = possible(book,s)
  const options = book.byId.get(current()).choices.map(([option]) => option).filter(option => offered(option,routes))
  const next = options[options.indexOf(id)+1]
  if (next) row.append(button('Nächste Antwort →',() => {
    shut()
    edit(next)
  }))
  return row
}
function card(id,answer=false,scene=null) {
  const b = book.byId.get(id)
  const active = s.active === id
  const node = el('article',null,(active ? 'active ' : '')+(answer ? 'answerbox' : ''))
  node.id = id
  const content = scene ? el('div',null,'paper') : node
  if (scene) {
    node.classList.add('illustrated')
    const stage = el('div',null,'stage')
    const full = button('Bild ansehen',() => {
      const image = picture(scene)
      image.className = 'full-shot'
      dialog('Spielbild',image)
    },'enlarge')
    full.setAttribute('aria-label','Spielbild vergrößern')
    stage.append(picture(scene),full,content)
    node.append(stage)
  }
  const label = el('div',null,'identifier')
  const noted = s.notes[id]?.text || connections(id).length
  label.append(el('b',id),play ? '' : b.title,el('span',(noted ? '✎ ' : '')+(s.status[id] === 'Fertig' ? '✓ Fertig' : '')))
  content.append(label)
  if (!play && prefs.Regie.has(id)) content.append(direction(b))
  // The direction always touches what it is about: the text, or the field while writing.
  const lead = play && (!answer || active) ? regie(b) : null
  const editing = s.editing.includes(id)
  if (lead && !answer && !editing) content.append(lead)
  if (answer && !editing) {
    const row = el('div',null,'answer')
    const pencil = button('✎',() => edit(id))
    pencil.setAttribute('aria-label',id+' bearbeiten')
    row.append(button(spoken(s.text[id]) || 'Leere Antwort',() => onward(advance(book,s,id)),'prose'),pencil)
    content.append(row)
    if (lead) content.append(lead)
  }
  if (editing) {
    // Keep imported questions out of the playable wording, even in an open field.
    const raw = s.text[id]
    const hidden = play && raw.includes('??') ? questions(raw) : null
    const area = field(id,hidden ? spoken(raw) : raw,value => {
      s.text[id] = hidden ? [value,...hidden].join('\n\n') : value
      if (answer && phone()) area.scrollIntoView({block:'nearest'})
    })
    if (answer) area.rows = Math.max(2,area.rows-1)
    area.onfocus = () => {
      if (!active) {
        s.active = id
        comment = null
        update(true)
      }
    }
    if (hidden) content.append(el('small','Fragen bleiben im Manuskript sichtbar.'))
    content.append(versions(id,area,lead,answer),finish(id,answer))
  } else if (!answer) {
    const text = button((play ? spoken(s.text[id]) : s.text[id]) || 'Text schreiben …',() => edit(id),'prose plain')
    text.setAttribute('aria-label',id+' bearbeiten')
    content.append(text)
  }
  if (!s.editing.includes(id) && prefs.Original.has(id)) {
    node.append(el('p','Original\n'+(play ? spoken(book.values[id]) : book.values[id]),'guide original'))
  }
  if (b.caption && !scene) {
    node.append(details('Spielbild ansehen',b.png ? picture(b) : el('p','Bild fehlt.'),el('figcaption',b.caption)))
  }
  if (active) tools(b,node)
  return node
}
function manuscript(main) {
  main.append(el('p',book.pkg.intro))
  const nested = new Set()
  for (const b of book.pkg.blocks) {
    if (nested.has(b.id)) continue
    if (b.section) main.append(el('h2',b.section))
    if (b.hint) main.append(el('p',b.hint,'hint'))
    main.append(card(b.id))
    b.choices?.forEach((group,i) => {
      const option = el('section',null,'option')
      option.append(el('span','Antwort '+(i+1)+' und Reaktion','overline'))
      for (const id of group) {
        nested.add(id)
        option.append(card(id))
      }
      main.append(option)
    })
  }
}
function comparison(id,prev) {
  const box = el('div',null,'context compare-paths')
  const row = el('div',null,'row')
  const paths = pathsTo(book,s,s.active)
  const position = path => book.pkg.blocks.indexOf(book.byId.get(path.trail.at(-2)))
  for (const path of paths.sort((a,b) => position(a)-position(b))) {
    const from = path.trail.at(-2)
    if (!from) continue
    const tab = button(from,() => preview(path,s.active,true),null,from === prev)
    tab.setAttribute('aria-label',edge(from,id)+' vergleichen')
    row.append(tab)
  }
  box.append(el('small',row.children.length > 1 ? 'Davor steht, je nach Antwort:' : 'Davor steht:'))
  if (row.children.length > 1) box.append(row)
  box.append(el('p',spoken(s.text[prev]),'prose'))
  return box
}
// Drafts, comments and the chosen background stay, only the reading position moves.
function restart(style) {
  const node = button('↺ ',() => move(s.trail.slice(0,1),s.trail),style)
  node.append(el('span','Zum ','wide'),'Anfang')
  node.setAttribute('aria-label','Zum Anfang')
  return node
}
// From a reaction straight to the reaction to the next answer of the same question.
function nextReaction(id) {
  const at = s.trail.findLastIndex(key => book.answers.has(key))
  if (at < 1) return null
  const prompt = s.trail.slice(0,at)
  const groups = book.byId.get(prompt.at(-1)).choices
  if (!groups.some(group => group[0] === s.trail[at] && group.includes(id))) return null
  const from = {...s,trail:prompt}
  const routes = possible(book,from)
  const options = groups.map(([option]) => option).filter(option => routes.some(r => r.ids[at] === option))
  const next = options[options.indexOf(s.trail[at])+1]
  if (!next) return null
  const node = button('Nächste Antwort →',() => {
    onward(advance(book,from,next),s.editing.includes(id))
  })
  node.title = next+' · '+spoken(s.text[next])
  return node
}
function game(main) {
  const id = current()
  const {choices,scene} = book.byId.get(id)
  const prev = s.trail.at(-2)
  let context
  if (prev && !comparing && (s.back || pathsTo(book,s,id).length > 1 || book.answers.has(prev))) {
    context = details('Vorheriger Dialog',el('small',edge(prev,id)),el('p',spoken(s.text[prev]),'prose'))
    context.className = 'context'
    context.open = showPrevious
    context.ontoggle = () => { showPrevious = context.open }
  }
  const source = book.byId.get(scene)
  const moment = card(id,false,source?.png ? source : null)
  if (scene && !source?.png) main.append(el('p','Spielbild fehlt.','hint'))
  main.append(moment)
  const paper = moment.querySelector('.paper')
  if (prev && comparing) (paper || moment).prepend(comparison(id,prev))
  const footer = el('footer',null,'row')
  const routes = possible(book,s)
  if (choices) {
    const options = choices.filter(([option]) => offered(option,routes))
    const count = options.length
    moment.classList.add('choice')
    moment.querySelector('.identifier').append(el('span',count+(count === 1 ? ' Antwort' : ' Antworten'),'answer-count'))
    for (const [option] of options) {
      const container = paper || main
      container.append(card(option,true))
    }
  } else if (routes[0].ids.length > s.trail.length) {
    const controls = paper || footer
    const row = el('div',null,'row onward')
    const other = nextReaction(id)
    if (other) row.append(other)
    row.append(button('Weiter →',() => onward(advance(book,s)),'primary next'))
    controls.append(row)
  } else footer.append(el('strong','Ende der Probe'),restart('primary'))
  const last = rewind(book,s.trail)
  if (last) footer.append(button('Zur letzten Wahl',() => move(last)))
  if (context) main.append(context)
  main.append(footer)
}
function draw() {
  if ($('#dialog aside')) {
    restoreMenu()
    close()
  }
  play = s.mode === 'Spiel'
  prefs = views[s.mode] ??= {Original:new Set(),...(!play && {Regie:new Set(book.byId.keys())})}
  $('#modes').replaceChildren(...['Manuskript','Spiel'].map(m => button(m,() => switchMode(m),null,s.mode === m)))
  sidebar()
  const main = $('main')
  main.className = play ? 'play' : ''
  const inPreview = play && s.back
  const heading = el('span',inPreview ? '' : s.back ? 'Vorschau' : s.mode,'overline')
  const title = el('div',null,'title')
  title.append(heading,el('h1',book.pkg.title))
  const back = play && previous(book,s.trail)
  if (back) {
    const step = button('← Zurück',() => move(back))
    step.title = 'Zum vorigen Dialog'
    const steps = el('div',null,'steps')
    steps.append(restart(),step)
    title.append(steps)
  } else if (play && undo) {
    // A mistaken tap on "Anfang" must not cost the chosen answers.
    const steps = el('div',null,'steps')
    steps.append(button('Wieder zu '+undo.at(-1),() => move(undo)))
    title.append(steps)
  }
  main.replaceChildren(title)
  if (inPreview) {
    const note = el('div',null,'row preview-note')
    note.append(el('span','Vorschau','overline'),ownWay())
    main.prepend(note)
  }
  if (play) game(main)
  else manuscript(main)
  $('header').classList.toggle('manuscript',!play)
  $('#background').setAttribute('aria-label','Hintergrund')
  $('#modes button:last-child').setAttribute('aria-label','Spiel')
  markPlace()
}
storage.start()
