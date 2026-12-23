import {advance, edge, pathsTo, possible, previous, rewind, spoken, questions, statuses} from './model.mjs'
import {files} from './files.mjs'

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
let book, s, play, prefs, views, positions, caret, comment, showPrevious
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
  }
  draw()
  if (s.active !== book.pkg.blocks[0].id) focusHere()
}
const current = () => s.trail.at(-1)
const promptFor = id => book.answers.get(id) || id
const onStage = id => current() === promptFor(id)
const parent = id => book.answers.has(id) ? promptFor(id) : s.trail.at(-2)
const caption = id => id+' · '+book.byId.get(id).title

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
function move(trail) {
  s.trail = trail
  s.active = current()
  comment = null
  update()
  window.scrollTo(0,0)
}
function preview(path,id) {
  remember()
  s.trail = path.trail
  s.setup = path.setup
  s.active = id
  s.mode = 'Spiel'
  comment = null
  close()
  update()
  window.scrollTo(0,0)
}
function switchMode(mode) {
  if (s.mode === mode) return
  positions[s.mode] = {active:s.active,y:scrollY}
  if (mode === 'Spiel' && !onStage(s.active)) {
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
  focusHere(true,pos?.active === s.active ? pos.y : undefined)
}
function ways(id) {
  const list = el('div')
  for (const path of pathsTo(book,s,id)) {
    const from = path.trail.at(-2)
    if (!from) {
      list.append(el('p','Hier beginnt die Szene.'))
      continue
    }
    const box = el('div',null,'context')
    const answers = path.trail.filter(key => book.answers.has(key))
    if (answers.length) box.append(details('Gewählte Antworten',
      ...answers.map(key => el('p',key+' · '+spoken(s.text[key])))))
    box.append(el('small',path.setup.map((v,i) => book.pkg.setup[i].options[v]).join(' · ')),
      el('h3',caption(from)),el('p',spoken(s.text[from])),
      button(edge(from,promptFor(id))+' lesen',() => preview(path,id)))
    list.append(box)
  }
  dialog('Wie komme ich hierher?',el('p',caption(id)),list)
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

$('#background').onclick = () => {
  const active = book.byId.get(s.active)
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
  const i = pkg.blocks.findIndex(b => b.id === s.active)
  const open = pkg.blocks.slice(i+1).concat(pkg.blocks.slice(0,i+1)).find(b => !s.status[b.id] || s.status[b.id] === 'Offen')
  if (!play && open) directory.append(button('Nächste offene Stelle',() => jump(open.id)))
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
  const progress = Object.values(s.status).filter(x => x === 'Fertig').length
  side.replaceChildren(el('span',pkg.id+' · '+pkg.version,'overline'),el('small',progress+' von '+pkg.blocks.length+' fertig'), directory,setup,display)
  for (const d of [setup, display]) d.open = expanded.includes(d.firstChild.textContent)
  if (s.back) side.prepend(button('Zurück zu meinem Weg',() => {
    const back = s.back
    s.back = null
    s.setup = back.setup
    s.mode = 'Spiel'
    move(back.trail)
  },'primary'))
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
function notes(id) {
  const node = el('div',null,'guide')
  const from = onStage(id) && parent(id)
  const key = from && comment === 'weg' ? edge(from,id) : id
  const row = el('div',null,'row')
  const tab = (title,scope) => button(title,() => {
    comment = scope
    update()
  },null,scope === comment)
  row.append(tab('Zur Stelle','stelle'))
  if (from) row.append(tab(edge(from,id),'weg'))
  else row.append(el('small','Für eine Wegnotiz den Übergang im Spiel öffnen.'))
  const note = s.notes[key] ?? {text:'',share:false}
  const area = field('Kommentar '+key,note.text,value => {
    note.text = value
    s.notes[key] = note
  })
  area.placeholder = 'Private Notiz …'
  const label = el('label')
  const checkbox = el('input')
  checkbox.type = 'checkbox'
  checkbox.checked = note.share
  checkbox.onchange = () => {
    note.share = checkbox.checked
    s.notes[key] = note
    storage.save()
  }
  label.append(checkbox,'Als Rückfrage (??) in die Rückgabe aufnehmen')
  node.append(row,area,label)
  return node
}
function tools(b,node) {
  const {id} = b
  const row = el('div',null,'row tools')
  for (const name of Object.keys(prefs)) {
    const ids = prefs[name]
    row.append(button(name,() => {
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      update()
    },null,ids.has(id)))
  }
  row.append(button('Kommentar',() => {comment = comment ? null : 'stelle'; update()},null,!!comment),
    select('Status '+id,statuses,statuses.indexOf(s.status[id] || 'Offen'),i => {
      s.status[id] = statuses[i]
      update()
    }),button('Wie komme ich hierher?',() => ways(id),'plain'))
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
  const noted = s.notes[id]?.text || (onStage(id) && s.notes[edge(parent(id),id)]?.text)
  label.append(el('b',id),play ? '' : b.title,el('span',(noted ? '✎ ' : '')+(s.status[id] || '')))
  content.append(label)
  if (!play && prefs.Regie.has(id)) node.append(direction(b))
  if (answer) {
    const row = el('div',null,'answer')
    const pencil = button('✎',() => edit(id))
    pencil.setAttribute('aria-label',id+' bearbeiten')
    row.append(button(spoken(s.text[id]) || 'Leere Antwort',() => move(advance(book,s,id)),'prose'),pencil)
    content.append(row)
  }
  if (s.editing.includes(id)) {
    // Keep imported questions out of the playable wording, even in an open field.
    const raw = s.text[id]
    const hidden = play && raw.includes('??') ? questions(raw) : null
    const area = field(id,hidden ? spoken(raw) : raw,value => {
      s.text[id] = hidden ? [value,...hidden].join('\n\n') : value
      if (answer) {
        node.querySelector('.prose').textContent = spoken(value) || 'Leere Antwort'
        if (phone()) area.scrollIntoView({block:'nearest'})
      }
    })
    area.onfocus = () => {
      if (!active) {
        s.active = id
        comment = null
        update(true)
      }
    }
    if (hidden) content.append(el('small','Fragen bleiben im Manuskript sichtbar.'))
    content.append(area,button('Feld schließen',() => {
      s.editing = s.editing.filter(n => n !== id)
      s.active = id
      update()
    },'plain'))
  } else if (!answer) {
    const text = button((play ? spoken(s.text[id]) : s.text[id]) || 'Text schreiben …',() => edit(id),'prose plain')
    text.setAttribute('aria-label',id+' bearbeiten')
    content.append(text)
  }
  if (prefs.Original.has(id)) node.append(el('p','Original\n'+(play ? spoken(book.values[id]) : book.values[id]),'guide original'))
  if (play && prefs.Regie.has(id)) node.append(direction(b))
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
function game(main) {
  const id = current()
  const {choices,scene} = book.byId.get(id)
  const prev = s.trail.at(-2)
  let context
  if (prev && (s.back || pathsTo(book,s,id).length > 1 || book.answers.has(prev))) {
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
  const footer = el('footer',null,'row')
  const routes = possible(book,s)
  if (choices) {
    for (const [option] of choices) {
      if (routes.some(r => r.ids[s.trail.length] === option)) {
        const container = paper || main
        container.append(card(option,true))
      }
    }
  } else if (routes[0].ids.length > s.trail.length) {
    const controls = paper || footer
    controls.append(button('Weiter →',() => move(advance(book,s)),'primary next'))
  } else footer.append(el('strong','Ende der Probe'))
  const last = rewind(book,s.trail)
  if (last) footer.append(button('Zur letzten Wahl',() => move(last)))
  if (pathsTo(book,s,id).length > 1) footer.append(button('Andere Antwort ausprobieren',() => ways(id)))
  if (context) main.append(context)
  main.append(footer)
}
function draw() {
  if ($('#dialog aside')) {
    restoreMenu()
    close()
  }
  play = s.mode === 'Spiel'
  prefs = views[s.mode] ??= {Original:new Set(),Regie:new Set(play ? [] : book.byId.keys())}
  $('#modes').replaceChildren(...['Manuskript','Spiel'].map(m => button(m,() => switchMode(m),null,s.mode === m)))
  sidebar()
  const main = $('main')
  main.className = play ? 'play' : ''
  const heading = el('span',s.back ? 'Vorschau' : s.mode,'overline')
  if (s.back) heading.append(el('span',' · Zurück über Menü','mobile'))
  const title = el('div',null,'title')
  title.append(heading,el('h1',book.pkg.title))
  const back = play && previous(book,s.trail)
  if (back) {
    const step = button('← Zurück',() => move(back))
    step.title = 'Zum vorigen Dialog'
    title.append(step)
  }
  main.replaceChildren(title)
  if (play) game(main)
  else manuscript(main)
}
storage.start()
