'use client'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'

const BOARD_WIDTH = 1200
const BOARD_HEIGHT = 700
const IMAGE_LIMIT = 10 * 1024 * 1024
const BOARD_FILE_LIMIT = 100 * 1024 * 1024
const RASTER_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'])
const FONT_FAMILIES = ['Arial', 'Georgia', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'monospace'] as const
const FONT_SIZES = [12, 16, 20, 24, 32, 40, 48, 64]
const SHAPE_TYPES = ['rectangle', 'square', 'ellipse', 'circle', 'line', 'triangle', 'diamond', 'arrow'] as const
const ARROW_STYLES = ['standard', 'dashed', 'double'] as const

type BoardItem =
  | { id: string; type: 'image'; src: string; name: string; x: number; y: number; width: number; height: number; rotation?: number }
  | { id: string; type: 'text'; text: string; x: number; y: number; width: number; height: number; color: string; fontSize: number; fontFamily: string; bold: boolean; italic: boolean; rotation?: number }
  | { id: string; type: 'shape'; shape: (typeof SHAPE_TYPES)[number]; x: number; y: number; width: number; height: number; rotation?: number; flipX?: boolean; flipY?: boolean; strokeColor: string; strokeWidth: number; fillColor: string; arrowStyle?: (typeof ARROW_STYLES)[number] }

type Point = { x: number; y: number }
type Stroke = { id: string; points: Point[]; color: string; width: number }
type BoardDocument = { background: 'white' | 'black'; items: BoardItem[]; strokes: Stroke[] }
type DragState = { id: string; mode: 'move' | 'resize'; pointerId: number; clientX: number; clientY: number; x: number; y: number; width: number; height: number }
type ToolMode = 'select' | 'freehand' | 'shape'
type ShapeItem = Extract<BoardItem, { type: 'shape' }>
type ShapeType = (typeof SHAPE_TYPES)[number]
type ArrowStyle = (typeof ARROW_STYLES)[number]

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
    if (item.rotation !== undefined && (typeof item.rotation !== 'number' || !Number.isFinite(item.rotation) || item.rotation < -360 || item.rotation > 360)) return false
    if ((item.flipX !== undefined && typeof item.flipX !== 'boolean') || (item.flipY !== undefined && typeof item.flipY !== 'boolean')) return false
    if (item.type === 'image') return isRasterDataUrl(item.src) && typeof item.name === 'string'
    if (item.type === 'text') return typeof item.text === 'string' && item.text.length <= 10000 &&
        typeof item.color === 'string' && /^#[\da-f]{6}$/i.test(item.color) &&
        typeof item.fontSize === 'number' && item.fontSize >= 8 && item.fontSize <= 128 &&
        typeof item.fontFamily === 'string' && FONT_FAMILIES.includes(item.fontFamily as (typeof FONT_FAMILIES)[number]) &&
        typeof item.bold === 'boolean' && typeof item.italic === 'boolean'
    return item.type === 'shape' && typeof item.shape === 'string' && SHAPE_TYPES.includes(item.shape as (typeof SHAPE_TYPES)[number]) &&
      typeof item.strokeColor === 'string' && /^#[\da-f]{6}$/i.test(item.strokeColor) &&
      typeof item.fillColor === 'string' && (item.fillColor === 'none' || /^#[\da-f]{6}$/i.test(item.fillColor)) &&
      typeof item.strokeWidth === 'number' && item.strokeWidth >= 1 && item.strokeWidth <= 30 &&
      (item.shape !== 'arrow' || (typeof item.arrowStyle === 'string' && ARROW_STYLES.includes(item.arrowStyle as (typeof ARROW_STYLES)[number])))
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

function makeShapeItem(shape: ShapeType, start: Point, end: Point, strokeColor: string, strokeWidth: number, fillColor: string, arrowStyle: ArrowStyle): ShapeItem {
  let x = Math.min(start.x, end.x)
  let y = Math.min(start.y, end.y)
  let width = Math.max(1, Math.abs(end.x - start.x))
  let height = Math.max(1, Math.abs(end.y - start.y))
  if (shape === 'square' || shape === 'circle') {
    const side = Math.min(Math.max(width, height), BOARD_WIDTH, BOARD_HEIGHT)
    x = Math.max(0, Math.min(BOARD_WIDTH - side, end.x < start.x ? start.x - side : start.x))
    y = Math.max(0, Math.min(BOARD_HEIGHT - side, end.y < start.y ? start.y - side : start.y))
    width = side
    height = side
  } else {
    x = Math.min(x, BOARD_WIDTH - 1)
    y = Math.min(y, BOARD_HEIGHT - 1)
    width = Math.max(1, Math.min(width, BOARD_WIDTH - x))
    height = Math.max(1, Math.min(height, BOARD_HEIGHT - y))
  }
  return {
    id: makeId(), type: 'shape', shape, x, y, width, height, rotation: 0,
    flipX: end.x < start.x, flipY: end.y < start.y, strokeColor, strokeWidth, fillColor, arrowStyle,
  }
}

function ShapeGraphic({ item }: { item: ShapeItem }) {
  const fill = item.fillColor === 'none' ? 'none' : item.fillColor
  const startX = item.flipX ? 98 : 2
  const endX = item.flipX ? 2 : 98
  const startY = item.flipY ? 98 : 2
  const endY = item.flipY ? 2 : 98
  const markerId = `arrow-${item.id}`
  const dash = item.shape === 'arrow' && item.arrowStyle === 'dashed' ? '6 4' : undefined
  if (item.shape === 'rectangle' || item.shape === 'square') {
    return <rect x="2" y="2" width="96" height="96" fill={fill} stroke={item.strokeColor} strokeWidth={item.strokeWidth} />
  }
  if (item.shape === 'ellipse' || item.shape === 'circle') {
    return <ellipse cx="50" cy="50" rx="48" ry="48" fill={fill} stroke={item.strokeColor} strokeWidth={item.strokeWidth} />
  }
  if (item.shape === 'triangle') {
    return <polygon points={item.flipX ? '50,2 2,98 98,98' : '50,2 98,98 2,98'} fill={fill} stroke={item.strokeColor} strokeWidth={item.strokeWidth} />
  }
  if (item.shape === 'diamond') {
    return <polygon points="50,2 98,50 50,98 2,50" fill={fill} stroke={item.strokeColor} strokeWidth={item.strokeWidth} />
  }
  return (
    <>
      {item.shape === 'arrow' && (
        <defs>
          <marker id={markerId} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="strokeWidth">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={item.strokeColor} />
          </marker>
        </defs>
      )}
      <line
        x1={startX}
        y1={startY}
        x2={endX}
        y2={endY}
        stroke={item.strokeColor}
        strokeWidth={item.strokeWidth}
        strokeDasharray={dash}
        markerEnd={item.shape === 'arrow' ? `url(#${markerId})` : undefined}
        markerStart={item.shape === 'arrow' && item.arrowStyle === 'double' ? `url(#${markerId})` : undefined}
      />
    </>
  )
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
  const [toolMode, setToolMode] = useState<ToolMode>('select')
  const [shapeType, setShapeType] = useState<ShapeType>('rectangle')
  const [arrowStyle, setArrowStyle] = useState<ArrowStyle>('standard')
  const [drawColor, setDrawColor] = useState('#202020')
  const [drawWidth, setDrawWidth] = useState(4)
  const [fillShapes, setFillShapes] = useState(false)
  const [shapeFillColor, setShapeFillColor] = useState('#dcecff')
  const [draftStroke, setDraftStroke] = useState<Stroke | null>(null)
  const [draftShape, setDraftShape] = useState<ShapeItem | null>(null)
  const [message, setMessage] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const boardRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const loadInputRef = useRef<HTMLInputElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const shapeStartRef = useRef<Point | null>(null)
  const selectedItem = items.find((item) => item.id === selectedId)
  const selectedText = selectedItem?.type === 'text' ? selectedItem : null
  const selectedShape = selectedItem?.type === 'shape' ? selectedItem : null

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
      setToolMode('select')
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
    setToolMode('select')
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

  function startBoardAction(event: ReactPointerEvent<SVGSVGElement>) {
    if (toolMode === 'select' || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedId(null)
    const point = pointFromEvent(event)
    if (toolMode === 'freehand') {
      setDraftStroke({ id: makeId(), points: [point], color: drawColor, width: drawWidth })
    } else {
      shapeStartRef.current = point
      setDraftShape(makeShapeItem(shapeType, point, point, drawColor, drawWidth, fillShapes ? shapeFillColor : 'none', arrowStyle))
    }
  }

  function moveBoardAction(event: ReactPointerEvent<SVGSVGElement>) {
    const point = pointFromEvent(event)
    if (toolMode === 'freehand') {
      setDraftStroke((current) => current ? { ...current, points: [...current.points, point] } : current)
    } else if (toolMode === 'shape') {
      const start = shapeStartRef.current
      setDraftShape((current) => current && start
        ? { ...makeShapeItem(current.shape, start, point, current.strokeColor, current.strokeWidth, current.fillColor, current.arrowStyle ?? 'standard'), id: current.id }
        : current)
    }
  }

  function finishBoardAction() {
    if (draftStroke) {
      setStrokes((current) => [...current, draftStroke])
      setDraftStroke(null)
    }
    if (draftShape) {
      setItems((current) => [...current, draftShape])
      setSelectedId(draftShape.id)
      setDraftShape(null)
    }
    shapeStartRef.current = null
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, item: BoardItem, mode: DragState['mode']) {
    if (event.button !== 0) return
    event.preventDefault()
    setSelectedId(item.id)
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { id: item.id, mode, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: item.x, y: item.y, width: item.width, height: item.height }
  }

  function updateSelectedShape(update: Partial<ShapeItem>) {
    if (!selectedShape) return
    setItems((current) => current.map((item) => item.id === selectedId && item.type === 'shape' ? { ...item, ...update } : item))
  }

  function rotateSelected(rotation: number) {
    if (!selectedId) return
    setItems((current) => current.map((item) => item.id === selectedId ? { ...item, rotation } : item))
  }

  function moveItem(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || drag.pointerId !== event.pointerId || !board) return
    const bounds = board.getBoundingClientRect()
    const dx = (event.clientX - drag.clientX) / bounds.width * BOARD_WIDTH
    const dy = (event.clientY - drag.clientY) / bounds.height * BOARD_HEIGHT
    setItems((current) => current.map((item) => {
      if (item.id !== drag.id) return item
      if (drag.mode === 'move') {
        return { ...item, x: Math.max(0, Math.min(BOARD_WIDTH - item.width, drag.x + dx)), y: Math.max(0, Math.min(BOARD_HEIGHT - item.height, drag.y + dy)) }
      }
      const keepRatio = item.type === 'image' || (item.type === 'shape' && (item.shape === 'square' || item.shape === 'circle'))
      if (keepRatio) {
        const scaleX = (drag.width + dx) / drag.width
        const scaleY = (drag.height + dy) / drag.height
        const scale = Math.abs(scaleX - 1) > Math.abs(scaleY - 1) ? scaleX : scaleY
        const maxScale = Math.min((BOARD_WIDTH - drag.x) / drag.width, (BOARD_HEIGHT - drag.y) / drag.height)
        const boundedScale = Math.max(0.1, Math.min(maxScale, scale))
        return { ...item, width: drag.width * boundedScale, height: drag.height * boundedScale }
      }
      return {
        ...item,
        width: Math.min(BOARD_WIDTH - drag.x, Math.max(40, drag.width + dx)),
        height: Math.min(BOARD_HEIGHT - drag.y, Math.max(34, drag.height + dy)),
      }
    }))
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
    const contents = JSON.stringify({ format: 'veode-whiteboard', version: 2, ...document })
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
      if (!isRecord(parsed) || parsed.format !== 'veode-whiteboard' || (parsed.version !== 1 && parsed.version !== 2) || !isBoardDocument(parsed)) {
        throw new Error('That file is not a supported Veode whiteboard.')
      }
      setBackground(parsed.background)
      setItems(parsed.items)
      setStrokes(parsed.strokes)
      setSelectedId(null)
      setToolMode('select')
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
        <button type="button" className={`btn sm ${toolMode === 'freehand' ? 'primary' : ''}`} aria-pressed={toolMode === 'freehand'} onClick={() => setToolMode((current) => current === 'freehand' ? 'select' : 'freehand')}>Freehand</button>
        <select aria-label="Shape tool" value={toolMode === 'shape' ? shapeType : ''} onChange={(event) => {
          const nextShape = event.target.value as ShapeType | ''
          if (nextShape) {
            setShapeType(nextShape)
            setToolMode('shape')
          } else {
            setToolMode('select')
          }
        }}>
          <option value="">Select</option>
          <option value="rectangle">Rectangle</option>
          <option value="square">Square</option>
          <option value="ellipse">Ellipse</option>
          <option value="circle">Circle</option>
          <option value="line">Line</option>
          <option value="triangle">Triangle</option>
          <option value="diamond">Diamond</option>
          <option value="arrow">Arrow</option>
        </select>
        {toolMode === 'shape' && shapeType === 'arrow' && (
          <select aria-label="Arrow style" value={arrowStyle} onChange={(event) => {
            const style = event.target.value as ArrowStyle
            setArrowStyle(style)
            if (selectedShape?.shape === 'arrow') updateSelectedShape({ arrowStyle: style })
          }}>
            <option value="standard">Standard arrow</option>
            <option value="dashed">Dashed arrow</option>
            <option value="double">Double-headed arrow</option>
          </select>
        )}
        <label className="whiteboard-color" title="Drawing color">
          <span>Ink</span><input aria-label="Drawing color" type="color" value={drawColor} onChange={(event) => {
            setDrawColor(event.target.value)
            if (selectedShape) updateSelectedShape({ strokeColor: event.target.value })
          }} />
        </label>
        <label className="whiteboard-width">
          <span>Line</span><input aria-label="Drawing line width" type="range" min="1" max="18" value={selectedShape?.strokeWidth ?? drawWidth} onChange={(event) => {
            const width = Number(event.target.value)
            setDrawWidth(width)
            if (selectedShape) updateSelectedShape({ strokeWidth: width })
          }} />
        </label>
        <label className="whiteboard-fill-toggle">
          <input type="checkbox" checked={selectedShape ? selectedShape.fillColor !== 'none' : fillShapes} onChange={(event) => {
            setFillShapes(event.target.checked)
            if (selectedShape) updateSelectedShape({ fillColor: event.target.checked ? shapeFillColor : 'none' })
          }} />
          Fill shapes
        </label>
        <label className="whiteboard-color" title="Shape fill color">
          <span>Fill</span><input aria-label="Shape fill color" type="color" value={selectedShape && selectedShape.fillColor !== 'none' ? selectedShape.fillColor : shapeFillColor} onChange={(event) => {
            setShapeFillColor(event.target.value)
            if (selectedShape?.fillColor !== 'none') updateSelectedShape({ fillColor: event.target.value })
          }} />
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
        {selectedItem && (
          <label className="whiteboard-rotation">
            <span>Rotate</span>
            <input aria-label="Rotate selected item" type="range" min="0" max="359" value={((selectedItem.rotation ?? 0) % 360 + 360) % 360} onChange={(event) => rotateSelected(Number(event.target.value))} />
            <output>{((selectedItem.rotation ?? 0) % 360 + 360) % 360}°</output>
          </label>
        )}
        {selectedId && <button type="button" className="btn sm danger" onClick={removeSelected}>Delete selected</button>}
        <button type="button" className="btn sm" disabled={!strokes.length} onClick={() => setStrokes([])}>Clear drawings</button>
        <button type="button" className="btn sm" onClick={() => loadInputRef.current?.click()}>Open board</button>
        <input ref={loadInputRef} type="file" accept=".veode-board.json,application/json" hidden onChange={(event) => void loadBoard(event.target.files?.[0])} />
        <button type="button" className="btn sm" aria-pressed={isFullscreen} onClick={() => setIsFullscreen((current) => !current)}>{isFullscreen ? 'Exit full screen' : 'Full screen'}</button>
        <button type="button" className="btn sm primary" onClick={() => void saveBoard()}>Save board</button>
      </div>
      <p className="whiteboard-help">Paste or upload images. Select an item to resize it from its corner handle or rotate it with the control. Choose Freehand or a shape, then drag on the board to draw it.</p>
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
          className={`whiteboard-drawing ${toolMode !== 'select' ? 'drawing' : ''}`}
          viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`}
          preserveAspectRatio="none"
          onPointerDown={startBoardAction}
          onPointerMove={moveBoardAction}
          onPointerUp={finishBoardAction}
          onPointerCancel={finishBoardAction}
        >
          {strokes.map((stroke) => (
            <path key={stroke.id} d={makePath(stroke.points)} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {draftStroke && <path d={makePath(draftStroke.points)} fill="none" stroke={draftStroke.color} strokeWidth={draftStroke.width} strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        {draftShape && (
          <svg
            className="whiteboard-shape-preview"
            style={{
              left: `${draftShape.x / BOARD_WIDTH * 100}%`,
              top: `${draftShape.y / BOARD_HEIGHT * 100}%`,
              width: `${draftShape.width / BOARD_WIDTH * 100}%`,
              height: `${draftShape.height / BOARD_HEIGHT * 100}%`,
              transform: `rotate(${draftShape.rotation ?? 0}deg)`,
            }}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <ShapeGraphic item={draftShape} />
          </svg>
        )}
        {items.map((item) => (
          <div
            key={item.id}
            className={`whiteboard-item ${item.type === 'shape' ? 'shape-item' : ''} ${selectedId === item.id ? 'selected' : ''}`}
            style={{
              left: `${item.x / BOARD_WIDTH * 100}%`,
              top: `${item.y / BOARD_HEIGHT * 100}%`,
              width: `${item.width / BOARD_WIDTH * 100}%`,
              height: `${item.height / BOARD_HEIGHT * 100}%`,
              transform: `rotate(${item.rotation ?? 0}deg)`,
            } as CSSProperties}
            onPointerDown={(event) => { if (event.target === event.currentTarget) setSelectedId(item.id) }}
          >
            <button type="button" className="whiteboard-drag-handle" aria-label={`Move ${item.type === 'image' ? item.name : item.type === 'shape' ? item.shape : 'text'}`} onPointerDown={(event) => startDrag(event, item, 'move')} onClick={() => setSelectedId(item.id)}>Move</button>
            {item.type === 'image' ? (
              <img src={item.src} alt={item.name} draggable={false} onClick={() => setSelectedId(item.id)} />
            ) : item.type === 'text' ? (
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
            ) : (
              <svg className="whiteboard-shape-svg" viewBox="0 0 100 100" preserveAspectRatio="none" onClick={() => setSelectedId(item.id)}>
                <ShapeGraphic item={item} />
              </svg>
            )}
            {selectedId === item.id && (
              <button type="button" className="whiteboard-resize-handle" aria-label={`Resize ${item.type === 'image' ? item.name : item.type === 'shape' ? item.shape : 'text'}`} onPointerDown={(event) => startDrag(event, item, 'resize')} />
            )}
          </div>
        ))}
        {!items.length && !strokes.length && (
          <div className="whiteboard-empty" aria-hidden="true">{toolMode === 'freehand' ? 'Draw anywhere on the board' : toolMode === 'shape' ? `Drag to draw a ${shapeType}` : 'Add images, text or drawings'}</div>
        )}
      </div>
      <p className="whiteboard-local-note">This whiteboard is not uploaded or added to your video. Save a board file to keep it; open that file to continue later.</p>
    </section>
  )
}
