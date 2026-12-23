'use client'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'

const BOARD_WIDTH = 1200
const BOARD_HEIGHT = 700
const IMAGE_LIMIT = 10 * 1024 * 1024
const BOARD_FILE_LIMIT = 100 * 1024 * 1024
const RASTER_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'])
const FONT_FAMILIES = ['Arial', 'Georgia', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'monospace'] as const
const FONT_SIZES = [12, 16, 20, 24, 32, 40, 48, 64]

type BoardItem =
  | { id: string; type: 'image'; src: string; name: string; x: number; y: number; width: number; height: number }
  | { id: string; type: 'text'; text: string; x: number; y: number; width: number; height: number; color: string; fontSize: number; fontFamily: string; bold: boolean; italic: boolean }

type Point = { x: number; y: number }
type Stroke = { id: string; points: Point[]; color: string; width: number }
type BoardDocument = { background: 'white' | 'black'; items: BoardItem[]; strokes: Stroke[] }
type DragState = { id: string; pointerId: number; clientX: number; clientY: number; x: number; y: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isRasterDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,[a-z\d+/]+=*$/i.test(value)
}

function isBoardDocument(value: unknown): value is BoardDocument {
  if (!isRecord(value) || (value.background !== 'white' && value.background !== 'black') || !Array.isArray(value.items) || !Array.isArray(value.strokes)) return false
  if (value.items.length > 500 || value.strokes.length > 1000) return false
  const validItems = value.items.every((item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.x !== 'number' || typeof item.y !== 'number' || typeof item.width !== 'number' || typeof item.height !== 'number') return false
    if (![item.x, item.y, item.width, item.height].every(Number.isFinite) || item.x < 0 || item.y < 0 || item.width <= 0 || item.height <= 0 || item.x + item.width > BOARD_WIDTH || item.y + item.height > BOARD_HEIGHT) return false
    if (item.type === 'image') return isRasterDataUrl(item.src) && typeof item.name === 'string'
    return item.type === 'text' && typeof item.text === 'string' && item.text.length <= 10000 &&
      typeof item.color === 'string' && /^#[\da-f]{6}$/i.test(item.color) &&
      typeof item.fontSize === 'number' && item.fontSize >= 8 && item.fontSize <= 128 &&
      typeof item.fontFamily === 'string' && FONT_FAMILIES.includes(item.fontFamily as (typeof FONT_FAMILIES)[number]) &&
      typeof item.bold === 'boolean' && typeof item.italic === 'boolean'
  })
  const validStrokes = value.strokes.every((stroke) =>
    isRecord(stroke) && typeof stroke.id === 'string' && typeof stroke.color === 'string' &&
    /^#[\da-f]{6}$/i.test(stroke.color) && typeof stroke.width === 'number' &&
    stroke.width >= 1 && stroke.width <= 30 && Array.isArray(stroke.points) && stroke.points.length <= 10000 &&
    stroke.points.every((point) => isRecord(point) && typeof point.x === 'number' && typeof point.y === 'number' &&
      Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= BOARD_WIDTH && point.y >= 0 && point.y <= BOARD_HEIGHT),
  )
  return validItems && validStrokes
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function imageFileToDataUrl(file: File): Promise<string> {
  if (!RASTER_IMAGE_TYPES.has(file.type)) return Promise.reject(new Error('Choose a PNG, JPEG, GIF, WebP, AVIF or BMP image.'))
  if (file.size > IMAGE_LIMIT) return Promise.reject(new Error('Images must be 10 MB or smaller.'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read that image.'))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read that image.'))
    reader.readAsDataURL(file)
  })
}

export default function Whiteboard({ active }: { active: boolean }) {
  const [background, setBackground] = useState<BoardDocument['background']>('white')
  const [items, setItems] = useState<BoardItem[]>([])
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [drawColor, setDrawColor] = useState('#202020')
  const [drawWidth, setDrawWidth] = useState(4)
  const [draftStroke, setDraftStroke] = useState<Stroke | null>(null)
  const [message, setMessage] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const boardRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const loadInputRef = useRef<HTMLInputElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const selectedItem = items.find((item) => item.id === selectedId)
  const selectedText = selectedItem?.type === 'text' ? selectedItem : null

  useEffect(() => {
    if (!isFullscreen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function exitOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', exitOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', exitOnEscape)
    }
  }, [isFullscreen])

  function addImage(src: string, name: string) {
    const image = new Image()
    image.onload = () => {
      const ratio = image.naturalWidth / image.naturalHeight || 16 / 9
      const width = Math.min(320, BOARD_WIDTH * 0.6)
      const height = width / ratio
      const item: BoardItem = {
        id: makeId(), type: 'image', src, name, x: (BOARD_WIDTH - width) / 2, y: (BOARD_HEIGHT - height) / 2,
        width, height,
      }
      setItems((current) => [...current, item])
      setSelectedId(item.id)
      setDrawing(false)
      setMessage('')
    }
    image.onerror = () => setMessage(`Could not load ${name || 'that image'}.`)
    image.src = src
  }

  async function addImageFile(file: File) {
    try {
      addImage(await imageFileToDataUrl(file), file.name || 'Pasted image')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add that image.')
    }
  }

  useEffect(() => {
    if (!active) return
    function onPaste(event: ClipboardEvent) {
      const image = Array.from(event.clipboardData?.items ?? []).find((item) => item.type.startsWith('image/'))
      const file = image?.getAsFile()
      if (!file) return
      event.preventDefault()
      void addImageFile(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  function addText() {
    const item: BoardItem = {
      id: makeId(), type: 'text', text: 'Type your text here', x: 80, y: 80, width: 300, height: 110,
      color: background === 'black' ? '#f5f5f5' : '#202020', fontSize: 24, fontFamily: 'Arial', bold: false, italic: false,
    }
    setItems((current) => [...current, item])
    setSelectedId(item.id)
    setDrawing(false)
  }

  function updateSelectedText(update: Partial<Extract<BoardItem, { type: 'text' }>>) {
    if (!selectedText) return
    setItems((current) => current.map((item) => item.id === selectedId && item.type === 'text' ? { ...item, ...update } : item))
  }

  function pointFromEvent(event: ReactPointerEvent<SVGSVGElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(BOARD_WIDTH, ((event.clientX - bounds.left) / bounds.width) * BOARD_WIDTH)),
      y: Math.max(0, Math.min(BOARD_HEIGHT, ((event.clientY - bounds.top) / bounds.height) * BOARD_HEIGHT)),
    }
  }

  function startDrawing(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drawing || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedId(null)
    setDraftStroke({ id: makeId(), points: [pointFromEvent(event)], color: drawColor, width: drawWidth })
  }

  function moveDrawing(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draftStroke) return
    const point = pointFromEvent(event)
    setDraftStroke((current) => current ? { ...current, points: [...current.points, point] } : current)
  }

  function finishDrawing() {
    if (!draftStroke) return
    setStrokes((current) => [...current, draftStroke])
    setDraftStroke(null)
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem) {
    if (event.button !== 0) return
    event.preventDefault()
    setSelectedId(item.id)
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { id: item.id, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: item.x, y: item.y }
  }

  function moveItem(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || drag.pointerId !== event.pointerId || !board) return
    const bounds = board.getBoundingClientRect()
    const dx = (event.clientX - drag.clientX) / bounds.width * BOARD_WIDTH
    const dy = (event.clientY - drag.clientY) / bounds.height * BOARD_HEIGHT
    setItems((current) => current.map((item) => item.id === drag.id
      ? { ...item, x: Math.max(0, Math.min(BOARD_WIDTH - item.width, drag.x + dx)), y: Math.max(0, Math.min(BOARD_HEIGHT - item.height, drag.y + dy)) }
      : item))
  }

  function stopDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  function updateText(itemId: string, text: string) {
    setItems((current) => current.map((item) => item.id === itemId && item.type === 'text' ? { ...item, text } : item))
  }

  function removeSelected() {
    if (!selectedId) return
    setItems((current) => current.filter((item) => item.id !== selectedId))
    setSelectedId(null)
  }

  async function saveBoard() {
    const document: BoardDocument = { background, items, strokes }
    const contents = JSON.stringify({ format: 'veode-whiteboard', version: 1, ...document })
    const blob = new Blob([contents], { type: 'application/json' })
    type SaveFileWindow = Window & {
      showSaveFilePicker?: (options: {
        suggestedName: string
        types: { description: string; accept: Record<string, string[]> }[]
      }) => Promise<{
        createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>
          close: () => Promise<void>
        }>
      }>
    }
    const showSaveFilePicker = (window as SaveFileWindow).showSaveFilePicker
    if (showSaveFilePicker) {
      try {
        const handle = await showSaveFilePicker.call(window, {
          suggestedName: 'whiteboard.veode-board.json',
          types: [{ description: 'Veode whiteboard', accept: { 'application/json': ['.veode-board.json'] } }],
        })
        const writable = await handle.createWritable()
        await writable.write(blob)
        await writable.close()
        setMessage('Board saved to your computer.')
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setMessage(error instanceof Error ? `Could not save the board: ${error.message}` : 'Could not save the board.')
        return
      }
    }
    const url = URL.createObjectURL(blob)
    const link = window.document.createElement('a')
    link.href = url
    link.download = 'whiteboard.veode-board.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setMessage('Board downloaded as a local file. Use your browser’s download settings to choose its folder.')
  }

  async function loadBoard(file?: File) {
    if (!file) return
    if (file.size > BOARD_FILE_LIMIT) {
      setMessage('Board files must be 100 MB or smaller.')
      return
    }
    try {
      const parsed: unknown = JSON.parse(await file.text())
      if (!isRecord(parsed) || parsed.format !== 'veode-whiteboard' || parsed.version !== 1 || !isBoardDocument(parsed)) {
        throw new Error('That file is not a supported Veode whiteboard.')
      }
      setBackground(parsed.background)
      setItems(parsed.items)
      setStrokes(parsed.strokes)
      setSelectedId(null)
      setDrawing(false)
      setMessage(`Opened ${file.name}.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open that board file.')
    } finally {
      if (loadInputRef.current) loadInputRef.current.value = ''
    }
  }

  function makePath(points: Point[]) {
    if (points.length === 1) return `M ${points[0].x} ${points[0].y} L ${points[0].x} ${points[0].y}`
    return points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')
  }

  return (
    <section className={`whiteboard-editor ${isFullscreen ? 'fullscreen' : ''}`} aria-label="Local whiteboard">
      <div className="whiteboard-toolbar" role="toolbar" aria-label="Whiteboard tools">
        <button type="button" className={`btn sm ${drawing ? 'primary' : ''}`} aria-pressed={drawing} onClick={() => setDrawing((current) => !current)}>Draw</button>
        <label className="whiteboard-color" title="Drawing color">
          <span>Ink</span><input aria-label="Drawing color" type="color" value={drawColor} onChange={(event) => setDrawColor(event.target.value)} />
        </label>
        <label className="whiteboard-width">
          <span>Line</span><input aria-label="Drawing line width" type="range" min="1" max="18" value={drawWidth} onChange={(event) => setDrawWidth(Number(event.target.value))} />
        </label>
        <button type="button" className="btn sm" onClick={addText}>Add text</button>
        <label className="btn sm whiteboard-upload">
          Add image<input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp" hidden onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void addImageFile(file)
            event.currentTarget.value = ''
          }} />
        </label>
        <button type="button" className="btn sm" onClick={() => {
          const next = background === 'white' ? 'black' : 'white'
          setBackground(next)
          setDrawColor(next === 'black' ? '#f5f5f5' : '#202020')
        }}>{background === 'white' ? 'Black board' : 'White board'}</button>
        {selectedText && (
          <>
            <select aria-label="Text font" value={selectedText.fontFamily} onChange={(event) => updateSelectedText({ fontFamily: event.target.value })}>
              {FONT_FAMILIES.map((font) => <option key={font} value={font}>{font}</option>)}
            </select>
            <select aria-label="Text size" value={selectedText.fontSize} onChange={(event) => updateSelectedText({ fontSize: Number(event.target.value) })}>
              {FONT_SIZES.map((size) => <option key={size} value={size}>{size}px</option>)}
            </select>
            <label className="whiteboard-color" title="Text color">
              <span>Text</span><input aria-label="Text color" type="color" value={selectedText.color} onChange={(event) => updateSelectedText({ color: event.target.value })} />
            </label>
            <button type="button" className={`btn sm ${selectedText.bold ? 'primary' : ''}`} aria-label="Bold text" aria-pressed={selectedText.bold} onClick={() => updateSelectedText({ bold: !selectedText.bold })}><strong>B</strong></button>
            <button type="button" className={`btn sm ${selectedText.italic ? 'primary' : ''}`} aria-label="Italic text" aria-pressed={selectedText.italic} onClick={() => updateSelectedText({ italic: !selectedText.italic })}><em>I</em></button>
          </>
        )}
        {selectedId && <button type="button" className="btn sm danger" onClick={removeSelected}>Delete selected</button>}
        <button type="button" className="btn sm" disabled={!strokes.length} onClick={() => setStrokes([])}>Clear drawings</button>
        <button type="button" className="btn sm" onClick={() => loadInputRef.current?.click()}>Open board</button>
        <input ref={loadInputRef} type="file" accept=".veode-board.json,application/json" hidden onChange={(event) => void loadBoard(event.target.files?.[0])} />
        <button type="button" className="btn sm" aria-pressed={isFullscreen} onClick={() => setIsFullscreen((current) => !current)}>{isFullscreen ? 'Exit full screen' : 'Full screen'}</button>
        <button type="button" className="btn sm primary" onClick={() => void saveBoard()}>Save board</button>
      </div>
      <p className="whiteboard-help">Paste an image while this tab is open, or upload one. Drag item handles to move things; select text to format it. Draw to sketch. Changes stay in this editor until you save a board file.</p>
      {message && <p className="whiteboard-message" role="status">{message}</p>}
      <div
        ref={boardRef}
        className={`whiteboard-canvas ${background}`}
        onPointerMove={moveItem}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onClick={(event) => { if (event.target === event.currentTarget) setSelectedId(null) }}
      >
        <svg
          className={`whiteboard-drawing ${drawing ? 'drawing' : ''}`}
          viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`}
          preserveAspectRatio="none"
          onPointerDown={startDrawing}
          onPointerMove={moveDrawing}
          onPointerUp={finishDrawing}
          onPointerCancel={finishDrawing}
        >
          {strokes.map((stroke) => (
            <path key={stroke.id} d={makePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {draftStroke && <path d={makePath(draftStroke.points)} fill="none" stroke={draftStroke.color} strokeWidth={draftStroke.width} strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        {items.map((item) => (
          <div
            key={item.id}
            className={`whiteboard-item ${selectedId === item.id ? 'selected' : ''}`}
            style={{
              left: `${item.x / BOARD_WIDTH * 100}%`,
              top: `${item.y / BOARD_HEIGHT * 100}%`,
              width: `${item.width / BOARD_WIDTH * 100}%`,
              height: `${item.height / BOARD_HEIGHT * 100}%`,
            } as CSSProperties}
            onPointerDown={(event) => { if (event.target === event.currentTarget) setSelectedId(item.id) }}
          >
            <button type="button" className="whiteboard-drag-handle" aria-label={`Move ${item.type === 'image' ? item.name : 'text'}`} onPointerDown={(event) => startDrag(event, item)} onClick={() => setSelectedId(item.id)}>Move</button>
            {item.type === 'image' ? (
              <img src={item.src} alt={item.name} draggable={false} onClick={() => setSelectedId(item.id)} />
            ) : (
              <textarea
                aria-label="Whiteboard text"
                value={item.text}
                onFocus={() => setSelectedId(item.id)}
                onChange={(event) => updateText(item.id, event.target.value)}
                style={{
                  color: item.color, fontSize: `${item.fontSize}px`, fontFamily: item.fontFamily,
                  fontWeight: item.bold ? 700 : 400, fontStyle: item.italic ? 'italic' : 'normal',
                }}
              />
            )}
          </div>
        ))}
        {!items.length && !strokes.length && (
          <div className="whiteboard-empty" aria-hidden="true">{drawing ? 'Draw anywhere on the board' : 'Add images, text or drawings'}</div>
        )}
      </div>
      <p className="whiteboard-local-note">This whiteboard is not uploaded or added to your video. Save a board file to keep it; open that file to continue later.</p>
    </section>
  )
}
