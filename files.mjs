import {check, initial, prepare, validate, readCopy, renderCopy, questions} from './model.mjs?v=20261226-143041'

export function files({button, el, dialog, close, refresh}) {
  const input = document.querySelector('#file')
  // No type list on the input: with one, a phone showed an empty file dialog (cause not
  // confirmed). Without one, Android asks for the microphone first (to offer a recording).
  // The file system picker has no filter and does not ask. Older browsers use the input.
  async function pick(field,receive) {
    picking(field === input ? 'open' : 'check')
    if (/Android/.test(navigator.userAgent) && window.showOpenFilePicker) {
      let handle
      try { [handle] = await window.showOpenFilePicker() }
      catch (err) {
        if (err.name !== 'AbortError') field.click()
        else picking(null)
        return
      }
      try { await receive(await handle.getFile()) }
      catch (err) { failure(err) }
      picking(null)
    } else field.click()
  }
  const notice = document.querySelector('#notice')
  const embedded = document.querySelector('#local')
  const {version} = document.documentElement.dataset
  let book, state, key, saved, verified, conflict
  const report = (message, warn=false) => {
    notice.textContent = message + (version ? ' · Fassung '+version : '')
    notice.classList.toggle('warn',warn)
  }
  function save() {
    const data = JSON.stringify(state)
    try {
      check(!conflict && localStorage.getItem(key) === saved,
        'Anderer oder beschädigter Zwischenstand. Arbeitsstand als Datei sichern.')
      localStorage.setItem(key,data)
      saved = data
      report((verified === data ? 'Dateikopie geprüft · ' : '') + 'In diesem Browser gespeichert')
    } catch (err) {
      report('Nur im Fenster · '+(err.name === 'Error' ? err.message : 'Speicher nicht verfügbar. Arbeitsstand als Datei sichern.'), true)
    }
  }
  window.addEventListener('beforeunload',event => {
    if (state && JSON.stringify(state) !== saved && JSON.stringify(state) !== verified) {
      event.preventDefault()
      event.returnValue = true
    }
  })
  function load(data, auto=false) {
    const next = prepare(data.package ?? data)
    const pkg = next.pkg
    const nextKey = 'schreibprobe/1/'+JSON.stringify([pkg.id,pkg.version])
    const work = data.format === 'Arbeitsstand/1'
    check(work || data === pkg)
    let raw = null, stored, broken = false
    try {
      raw = localStorage.getItem(nextKey)
      if (raw !== null) stored = validate(next,JSON.parse(raw))
    } catch { broken = raw !== null }
    let nextState = stored || initial(next)
    if (work) nextState = validate(next,data.state)
    if (!auto && (state || (work && stored)) &&
      !confirm('Diese Datei öffnen? Der angezeigte Stand wird verlassen. Ein Arbeitsstand aus der Datei ersetzt den Zwischenstand derselben Fassung. Vorher bei Bedarf als Datei sichern.')) return
    book = next
    key = nextKey
    state = nextState
    saved = raw
    conflict = broken
    verified = work ? JSON.stringify(state) : null
    refresh(book,state,true)
    save()
    // Only automatic loads come from the shelf already.
    if (!embedded && !auto) return keep(pkg)
  }
  function compare(md) {
    check(book, 'Öffne zuerst das zugehörige Originalpaket.')
    const values = readCopy(book,md)
    let current
    try { current = renderCopy(book,state) } catch { /* unfinished */ }
    if (md === current) {
      dialog('Dateikopie geprüft', el('p','Die Markdown-Kopie stimmt bytegenau mit der aktuellen Rückgabe überein. Private Notizen und Weg sind nur im Arbeitsstand enthalten.'))
      return
    }
    const changed = Object.keys(values).filter(id => values[id] !== state.text[id])
    dialog('Markdown-Kopie öffnen?', el('p','Passende Fassung. Abweichende Stellen '+(changed.join(', ') || '–')+
      '. Beim Übernehmen werden die Texte ersetzt. Bisherige Kommentare bleiben erhalten, aber ihre Haken zum Mitschicken werden entfernt. Bitte die Fragen in der Kopie prüfen.'),
      button('Entwurf ersetzen',() => {
        if (!confirm('Bisherigen Wortlaut ersetzen? Sichere bei Bedarf zuerst einen Arbeitsstand.')) return
        state.text = values
        for (const note of Object.values(state.notes)) note.share = false
        close()
        refresh(book,state)
        save()
      }))
  }
  function failure(error) {
    dialog('Datei prüfen',el('p',error.name === 'Error' ? error.message : 'Die Datei ist beschädigt oder hat ein unbekanntes Format.'))
  }
  async function readText(file) {
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())
  }
  async function open(file) {
    try {
      const text = await readText(file)
      // Mail and phone apps rename downloads (.md.txt), so look at the content.
      if (/^\s*\{/.test(text)) {
        const data = JSON.parse(text)
        // If the page is reloaded from here on, restore() carries on with this file.
        try { await shelf('readwrite',store => store.put(data,'incoming')) } catch { /* no storage */ }
        await receive(data)
      } else {
        // On the start page the package this copy belongs to may still be waiting.
        const own = !book && await shelf('readonly',store => store.get('package')).catch(() => null)
        if (own) load(own,true)
        compare(text)
      }
    } catch (err) { failure(err) }
    picking(null)
  }
  async function receive(data) {
    try { await load(await ownHints(data)) }
    finally { await forget('incoming') }
  }
  // A work file carries the package it was written with. The directions of the package
  // already in this browser win, so an older work file only brings texts, notes and ticks.
  async function ownHints(data) {
    if (data.format !== 'Arbeitsstand/1') return data
    try {
      const own = book?.pkg ?? await shelf('readonly',store => store.get('package'))
      const same = ['id','version','markdown'].every(name => own[name] === data.package[name])
      if (!same) return data
      validate(prepare(own),data.state)
      return {...data,package:own}
    } catch { return data } // nothing usable here: take the file as it is
  }
  // Android may reload the page behind its file dialog, and the choice is lost. Remember
  // the attempt, to say so and to try again from the start page, which needs less memory.
  const mark = 'schreibprobe/dateiauswahl'
  function picking(purpose) {
    try {
      if (purpose) localStorage.setItem(mark,JSON.stringify({purpose,since:Date.now()}))
      else localStorage.removeItem(mark)
    } catch { /* no storage */ }
  }
  function interrupted() {
    try {
      const {purpose,since} = JSON.parse(localStorage.getItem(mark)) ?? {}
      picking(null)
      return Date.now()-since < 600000 ? purpose : null
    } catch { return null }
  }
  input.oncancel = () => picking(null)
  input.onchange = async () => {
    const file = input.files[0]
    if (file) await open(file)
    input.value = ''
  }
  // Android may drop the page while another app or the file dialog is in front. Keep the
  // package next to the draft, so that a reload continues where the author left off.
  function shelf(mode,use) {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('schreibprobe',1)
      request.onupgradeneeded = () => request.result.createObjectStore('last')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        try {
          const work = db.transaction('last',mode)
          const result = use(work.objectStore('last'))
          work.oncomplete = () => { db.close(); resolve(result.result) }
          work.onabort = () => { db.close(); reject(work.error) }
        } catch (err) { db.close(); reject(err) }
      }
    })
  }
  async function forget(name) {
    try { await shelf('readwrite',store => store.delete(name)) } catch { /* no storage */ }
  }
  async function keep(pkg) {
    try {
      // Together, so that a reload never offers a file again that is already open.
      await shelf('readwrite',store => { store.delete('incoming'); return store.put(pkg,'package') })
    } catch {
      // Better the start page after a reload than an older package without a word.
      await forget('package')
      report('Nach einem Neuladen musst du die Datei erneut öffnen. Arbeitsstand als Datei sichern.',true)
    }
  }
  async function restore() {
    let pkg, incoming
    const lost = interrupted()
    try {
      incoming = await shelf('readonly',store => store.get('incoming'))
      pkg = await shelf('readonly',store => store.get('package'))
    } catch { return } // no storage: the start page asks for the file, as before
    if (state) return
    if (incoming) {
      // One more try only. A file that brings the page down must not do so at every start.
      // If it does, the next start says that the file did not arrive.
      picking('open')
      await forget('incoming')
      try { await receive(incoming) }
      catch (err) { failure(err) }
      picking(null)
    }
    if (!pkg || state) return
    const resume = () => {
      try { load(pkg,true) }
      catch (err) { failure(err) }
    }
    if (lost !== 'open' || incoming) {
      resume()
      if (lost === 'check') report('Neu geladen, die Kopie wurde nicht geprüft. Bitte noch einmal sichern und prüfen.',true)
      return
    }
    document.querySelector('main').append(
      el('p','Das Handy hat die Seite während der Dateiauswahl neu geladen. Die Datei ist nicht angekommen. Dein Entwurf ist noch da. Wähle die Datei bitte noch einmal aus.','guide'),
      button('Datei noch einmal auswählen',() => pick(input,open),'primary'),
      button('Ohne neue Datei weiterschreiben',resume))
  }
  document.querySelector('#open').onclick = () => pick(input,open)

  // Returns the content as a blob: a large file need not stay in memory as text.
  function download(name,content) {
    const blob = new Blob([content],{type:'application/octet-stream'})
    const url = URL.createObjectURL(blob)
    const link = el('a')
    link.href = url
    link.download = name+'-'+new Date().toISOString().replaceAll(':','-')+(name === 'Arbeitsstand' ? '.arbeit' : '.md')
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url),60000)
    return blob
  }
  // Verification has its own picker. Neither a cancelled selection nor a
  // different file can ever enter the import path or replace the draft.
  function verifyCopy(expected,{title,intro,match,other,name,done}) {
    const picker = input.cloneNode()
    picker.removeAttribute('id')
    const message = el('p',intro)
    message.setAttribute('role','status')
    async function verify(file) {
      try {
        const text = await readText(file)
        const same = text === await readText(expected)
        if (!picker.closest('dialog[open]')) return
        if (same) {
          done?.()
          dialog('Dateikopie geprüft',el('p',match))
          return
        }
        message.textContent = other(text)+' Dein Entwurf bleibt unverändert.'
      } catch {
        message.textContent = 'Die Datei ist nicht lesbar. Wähle '+name+' aus.'
      }
    }
    picker.onchange = async () => {
      const file = picker.files[0]
      if (file) await verify(file)
      picker.value = ''
      picking(null)
    }
    picker.oncancel = () => picking(null)
    dialog(title,message,picker,button('Kopie auswählen',() => pick(picker,verify)))
  }
  function review() {
    try {
      const md = renderCopy(book,state)
      const values = readCopy(book,md)
      const list = el('div')
      let changed = 0, count = 0
      for (const [id,text] of Object.entries(values)) {
        const qs = questions(text)
        count += qs.length
        if (text !== book.values[id]) changed++
        if (text !== book.values[id] || qs.length) {
          list.append(el('h3',id+' · '+book.byId.get(id).title),el('p',text))
        }
      }
      dialog('Rückgabe prüfen',
        el('p',changed+(changed === 1 ? ' Stelle' : ' Stellen')+' geändert · '+
          count+(count === 1 ? ' Frage. ' : ' Fragen. ')+(count ? 'Vor der Übernahme klären. ' : '')+
          'Private Kommentare, Status, Weg und Bilder bleiben hier.'),
        list, button('Markdown-Kopie sichern',() => {
          verifyCopy(download('Rueckgabe',md),{title:'Kopie prüfen',name:'die Rückgabe (.md)',
            intro:'Wähle die gerade gesicherte Markdown-Datei (.md) zum Vergleich aus.',
            match:'Die Datei stimmt bytegenau mit der gesicherten Rückgabe überein.',
            other:text => /^\s*\{/.test(text) ? 'Keine Markdown-Kopie. Wähle die Rückgabe (.md) aus.'
              : 'Die Datei weicht von der gesicherten Markdown-Kopie ab.'})
        },'primary'))
    } catch (err) { failure(err) }
  }
  const controls = document.querySelector('#files')
  function ready() {
    controls.append(button('Arbeitsstand sichern',() => {
      const snapshot = JSON.stringify(state)
      const copy = download('Arbeitsstand',JSON.stringify({format:'Arbeitsstand/1',package:book.pkg,state}))
      // Checking only compares. Opening an older file instead would replace the draft.
      verifyCopy(copy,{title:'Arbeitsstand gesichert',name:'den Arbeitsstand (.arbeit)',
        intro:'Die Datei liegt in deinen Downloads. Sie enthält auch deine privaten Notizen. Wenn du sichergehen willst, wähle sie zum Vergleich aus.',
        match:'Die Datei ist vollständig. Du kannst damit auf einem anderen Gerät weiterschreiben.',
        other:() => 'Das ist nicht der gerade gesicherte Arbeitsstand. Nimm die neueste Datei.',
        done:() => { verified = snapshot; save() }})
    }),button('Rückgabe prüfen',review,'primary'))
  }
  return {save,ready,start() {
    if (embedded) {
      try { load(JSON.parse(embedded.textContent),true) }
      catch (err) { failure(err) }
      embedded.remove()
    } else restore()
  }}
}
