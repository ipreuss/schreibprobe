import {check, initial, prepare, validate, readCopy, renderCopy, questions} from './model.mjs'

export function files({button, el, dialog, close, refresh}) {
  const input = document.querySelector('#file')
  // Without a type list Android browsers also offer to record sound and ask for the
  // microphone first. The generic type keeps every file selectable in Chrome there.
  // Other systems get no list: it could grey out .schreibprobe and .arbeit files.
  if (/Android/.test(navigator.userAgent)) {
    input.accept = 'application/octet-stream,application/json,text/markdown,text/plain'
  }
  const notice = document.querySelector('#notice')
  let book, state, key, saved, verified, conflict
  const report = (message, warn=false) => {
    notice.textContent = message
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
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    try {
      const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())
      // Mail and phone apps rename downloads (.md.txt), so look at the content.
      if (/^\s*\{/.test(text)) load(JSON.parse(text))
      else compare(text)
    } catch (err) { failure(err) }
  }
  document.querySelector('#open').onclick = () => input.click()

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
        el('p',changed+' Stellen geändert · '+count+' Fragen. '+(count ? 'Fragen vor der Übernahme klären. ' : '')+
          'Private Kommentare, Status, Weg und Bilder bleiben hier.'),
        list, button('Markdown-Kopie sichern',() => {
          download('Rueckgabe',md)
          dialog('Kopie prüfen',el('p','Öffne die heruntergeladene Markdown-Datei erneut, um sie mit der Rückgabe zu vergleichen.'),
            button('Kopie auswählen',() => { close(); input.click() }))
        },'primary'))
    } catch (err) { failure(err) }
  }
  const controls = document.querySelector('#files')
  function ready() {
    controls.append(button('Arbeitsstand sichern',() => {
      download('Arbeitsstand',JSON.stringify({format:'Arbeitsstand/1',package:book.pkg,state}))
      dialog('Arbeitsstand',el('p','Die Datei enthält auch deine privaten Notizen. Prüfe den Download über „Paket öffnen“, bevor du den Browser wechselst.'))
    }),button('Rückgabe prüfen',review,'primary'))
  }
  const embedded = document.querySelector('#local')
  return {save,ready,start() {
    if (embedded) {
      try { load(JSON.parse(embedded.textContent),true) }
      catch (err) { failure(err) }
      embedded.remove()
    }
  }}
}
