import {check, initial, prepare, validate, readCopy, renderCopy, questions} from './model.mjs?v=20261226-120137'

export function files({button, el, dialog, close, refresh}) {
  const input = document.querySelector('#file')
  // No type list on the input: with one, a phone showed an empty file dialog (cause not
  // confirmed). Without one, Android asks for the microphone first (to offer a recording).
  // The file system picker has no filter and does not ask. Older browsers use the input.
  async function pick(field,receive) {
    if (/Android/.test(navigator.userAgent) && window.showOpenFilePicker) {
      let handle
      try { [handle] = await window.showOpenFilePicker() }
      catch (err) {
        if (err.name !== 'AbortError') field.click()
        return
      }
      try { await receive(await handle.getFile()) }
      catch (err) { failure(err) }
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
  function save(news) {
    const data = JSON.stringify(state)
    try {
      check(!conflict && localStorage.getItem(key) === saved,
        'Anderer oder beschädigter Zwischenstand. Arbeitsstand als Datei sichern.')
      localStorage.setItem(key,data)
      saved = data
      report((news ? news+' · ' : '') + (verified === data ? 'Dateikopie geprüft · ' : '') + 'In diesem Browser gespeichert')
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
    if (!embedded) keep(pkg)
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
      '. Beim Übernehmen werden die Texte ersetzt. Bisherige Kommentare bleiben privat erhalten. Bitte die Fragen in der Kopie prüfen.'),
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
      if (/^\s*\{/.test(text)) load(JSON.parse(text))
      else compare(text)
    } catch (err) { failure(err) }
  }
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
        const work = db.transaction('last',mode)
        const result = use(work.objectStore('last'))
        work.oncomplete = () => { db.close(); resolve(result.result) }
        work.onabort = () => { db.close(); reject(work.error) }
      }
    })
  }
  async function keep(pkg) {
    try { await shelf('readwrite',store => store.put(pkg,'package')) }
    catch { report('Nach einem Neuladen musst du die Datei erneut öffnen. Arbeitsstand als Datei sichern.',true) }
  }
  async function restore() {
    let pkg
    try { pkg = await shelf('readonly',store => store.get('package')) }
    catch { return } // no storage: the start page asks for the file, as before
    if (!pkg || state) return
    try { load(pkg,true) }
    catch (err) { failure(err) }
  }
  document.querySelector('#open').onclick = () => pick(input,open)

  function download(name,content) {
    const url = URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}))
    const link = el('a')
    link.href = url
    link.download = name+'-'+new Date().toISOString().replaceAll(':','-')+(name === 'Arbeitsstand' ? '.arbeit' : '.md')
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url),60000)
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
        if (!picker.closest('dialog[open]')) return
        if (text === expected) {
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
    }
    dialog(title,message,picker,button('Kopie auswählen',() => pick(picker,verify)))
  }
  function review() {
    try {
      const md = renderCopy(book,state)
      const values = readCopy(book,md)
      const list = el('div')
      const unshared = []
      let changed = 0, count = 0
      for (const [id,text] of Object.entries(values)) {
        const qs = questions(text)
        if (state.status[id] === 'Rückfrage' && !qs.length) unshared.push(id)
        count += qs.length
        if (text !== book.values[id]) changed++
        if (text !== book.values[id] || qs.length) {
          list.append(el('h3',id+' · '+book.byId.get(id).title),el('p',text))
        }
      }
      if (unshared.length) list.prepend(el('p','Bei '+unshared.join(', ')+
        ' steht „Rückfrage“, aber die Kopie enthält dort keine Frage. Soll ein Kommentar mit, setze dort den Haken „Mit der Rückgabe mitschicken“.','guide'))
      dialog('Rückgabe prüfen',
        el('p',changed+(changed === 1 ? ' Stelle' : ' Stellen')+' geändert · '+
          count+(count === 1 ? ' Frage. ' : ' Fragen. ')+(count ? 'Vor der Übernahme klären. ' : '')+
          'Private Kommentare, Status, Weg und Bilder bleiben hier.'),
        list, button('Markdown-Kopie sichern',() => {
          download('Rueckgabe',md)
          verifyCopy(md,{title:'Kopie prüfen',name:'die Rückgabe (.md)',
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
      const data = JSON.stringify({format:'Arbeitsstand/1',package:book.pkg,state})
      const snapshot = JSON.stringify(state)
      download('Arbeitsstand',data)
      // Checking only compares. Opening an older file instead would replace the draft.
      verifyCopy(data,{title:'Arbeitsstand gesichert',name:'den Arbeitsstand (.arbeit)',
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
