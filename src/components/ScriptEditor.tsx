'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import type { CalEvent } from '@/lib/data'
import { sanitizeScriptHtml } from '@/lib/scriptHtml'

type ScriptEditorProps = {
  value: string
  onChange: (value: string) => void
  references: string[]
  onReferencesChange: (references: string[]) => void
  videos: CalEvent[]
  currentVideoId?: string
  disabled?: boolean
}

type ToolbarAction = {
  label: string
  command: string
  value?: string
  title: string
}

const SELECTION_ACTIONS: ToolbarAction[] = [
  { label: 'B', command: 'bold', title: 'Bold' },
  { label: 'I', command: 'italic', title: 'Italic' },
  { label: 'U', command: 'underline', title: 'Underline' },
  { label: 'S', command: 'strikeThrough', title: 'Strikethrough' },
]

export default function ScriptEditor({
  value, onChange, references, onReferencesChange, videos, currentVideoId, disabled = false,
}: ScriptEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null)
  const savedRangeRef = useRef<Range | null>(null)
  const lastValueRef = useRef(value)
  const initializedRef = useRef(false)
  const [selectionPosition, setSelectionPosition] = useState<{ top: number; left: number } | null>(null)
  const [selectedReference, setSelectedReference] = useState('')
  const availableVideos = videos.filter((video) => video.kind === 'post' && video.id !== currentVideoId)

  useEffect(() => {
    const sanitized = sanitizeScriptHtml(value)
    if ((!initializedRef.current || lastValueRef.current !== value) && editorRef.current) {
      editorRef.current.innerHTML = sanitized
      lastValueRef.current = value
      initializedRef.current = true
    }
  }, [value])

  function rememberSelection() {
    const selection = window.getSelection()
    const editor = editorRef.current
    if (selection?.rangeCount && editor?.contains(selection.anchorNode)) {
      savedRangeRef.current = selection.getRangeAt(0).cloneRange()
    }
  }

  function restoreSelection() {
    const editor = editorRef.current
    const selection = window.getSelection()
    if (!editor || !selection) return
    editor.focus()
    if (savedRangeRef.current) {
      selection.removeAllRanges()
      selection.addRange(savedRangeRef.current)
    }
  }

  function updateSelectionPosition() {
    const selection = window.getSelection()
    const editor = editorRef.current
    if (!selection || selection.isCollapsed || !selection.rangeCount || !editor?.contains(selection.anchorNode)) {
      setSelectionPosition(null)
      return
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    if (!rect.width && !rect.height) {
      setSelectionPosition(null)
      return
    }
    setSelectionPosition({
      top: Math.max(8, rect.top - 46),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 220)),
    })
    rememberSelection()
  }

  function syncContent() {
    if (!editorRef.current) return
    const html = sanitizeScriptHtml(editorRef.current.innerHTML)
    lastValueRef.current = html
    onChange(html)
    requestAnimationFrame(updateSelectionPosition)
  }

  function runCommand(command: string, value?: string) {
    if (disabled) return
    restoreSelection()
    document.execCommand(command, false, value)
    syncContent()
  }

  function handleToolbarMouseDown(event: ReactMouseEvent<HTMLButtonElement>) {
    rememberSelection()
    event.preventDefault()
  }

  function applyArrowList() {
    if (disabled) return
    restoreSelection()
    const selection = window.getSelection()
    const activeList = selection?.anchorNode?.parentElement?.closest('ul')
    const wasArrowList = activeList?.classList.contains('arrow-list') ?? false
    document.execCommand('insertUnorderedList')
    const newList = window.getSelection()?.anchorNode?.parentElement?.closest('ul')
    if (newList && !wasArrowList) newList.classList.add('arrow-list')
    syncContent()
  }

  function addVideoReference() {
    if (!selectedReference || references.includes(selectedReference)) return
    onReferencesChange([...references, selectedReference])
    setSelectedReference('')
  }

  function formatButton(action: ToolbarAction, floating = false) {
    return (
      <button
        key={action.command}
        type="button"
        className={`script-tool-button ${floating ? 'script-selection-button' : ''}`}
        aria-label={action.title}
        title={action.title}
        disabled={disabled}
        onMouseDown={handleToolbarMouseDown}
        onClick={() => runCommand(action.command, action.value)}
      >
        {action.label}
      </button>
    )
  }

  return (
    <div className={`script-editor ${disabled ? 'is-disabled' : ''}`}>
      <div className="script-toolbar" aria-label="Script formatting tools">
        <select
          aria-label="Font family"
          defaultValue=""
          disabled={disabled}
          onMouseDown={rememberSelection}
          onChange={(event) => {
            runCommand('fontName', event.target.value)
            event.currentTarget.value = ''
          }}
        >
          <option value="">Font</option>
          <option value="Arial">Arial</option>
          <option value="Georgia">Georgia</option>
          <option value="Tahoma">Tahoma</option>
          <option value="Times New Roman">Times New Roman</option>
          <option value="Trebuchet MS">Trebuchet MS</option>
          <option value="Verdana">Verdana</option>
          <option value="monospace">Monospace</option>
        </select>
        <select
          aria-label="Text size"
          defaultValue=""
          disabled={disabled}
          onMouseDown={rememberSelection}
          onChange={(event) => {
            runCommand('fontSize', event.target.value)
            event.currentTarget.value = ''
          }}
        >
          <option value="">Size</option>
          <option value="2">Small</option>
          <option value="3">Normal</option>
          <option value="4">Large</option>
          <option value="5">Extra large</option>
          <option value="6">Title</option>
        </select>
        <select
          aria-label="Paragraph style"
          defaultValue=""
          disabled={disabled}
          onMouseDown={rememberSelection}
          onChange={(event) => {
            if (event.target.value) runCommand('formatBlock', event.target.value)
            event.currentTarget.value = ''
          }}
        >
          <option value="">Paragraph</option>
          <option value="<h1>">Heading 1</option>
          <option value="<h2>">Heading 2</option>
          <option value="<h3>">Heading 3</option>
          <option value="<blockquote>">Quote</option>
          <option value="<p>">Normal text</option>
        </select>
        {SELECTION_ACTIONS.map((action) => formatButton(action))}
        <button type="button" className="script-tool-button" title="Text color" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('foreColor', '#496b55')}>A</button>
        <button type="button" className="script-tool-button script-highlight-tool" title="Highlight text" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('backColor', '#fff1a8')}>▧</button>
        <span className="script-toolbar-divider" />
        <button type="button" className="script-tool-button" title="Bulleted list" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('insertUnorderedList')}>• List</button>
        <button type="button" className="script-tool-button" title="Numbered list" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('insertOrderedList')}>1. List</button>
        <button type="button" className="script-tool-button" title="Arrow list" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={applyArrowList}>→ List</button>
        <button type="button" className="script-tool-button" title="Insert divider" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('insertHorizontalRule')}>―</button>
        <button type="button" className="script-tool-button" title="Align left" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('justifyLeft')}>⇤</button>
        <button type="button" className="script-tool-button" title="Align center" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('justifyCenter')}>↔</button>
        <button type="button" className="script-tool-button" title="Insert link" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => {
          const href = window.prompt('Enter a link (https://…)')
          if (href && /^https?:\/\//i.test(href)) runCommand('createLink', href)
        }}>Link</button>
        <button type="button" className="script-tool-button" title="Undo" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('undo')}>↶</button>
        <button type="button" className="script-tool-button" title="Redo" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('redo')}>↷</button>
        <button type="button" className="script-tool-button" title="Clear formatting" disabled={disabled} onMouseDown={handleToolbarMouseDown} onClick={() => runCommand('removeFormat')}>Tx</button>
      </div>

      <div
        ref={editorRef}
        className="script-content"
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-label="Video script"
        aria-multiline="true"
        data-placeholder="Write your script here…"
        onInput={syncContent}
        onMouseUp={updateSelectionPosition}
        onKeyUp={updateSelectionPosition}
      />

      {!disabled && selectionPosition && (
        <div
          className="script-selection-toolbar"
          style={{ top: selectionPosition.top, left: selectionPosition.left } as CSSProperties}
          role="toolbar"
          aria-label="Format selected text"
          onMouseDown={(event) => event.preventDefault()}
        >
          {SELECTION_ACTIONS.map((action) => formatButton(action, true))}
        </div>
      )}

      <section className="script-references" aria-labelledby="script-references-title">
        <div className="script-references-heading">
          <div>
            <h4 id="script-references-title">Video references</h4>
            <p className="muted">Link related videos for context while writing.</p>
          </div>
          <div className="script-reference-add">
            <select
              aria-label="Choose a video to reference"
              value={selectedReference}
              disabled={disabled || availableVideos.length === 0}
              onChange={(event) => setSelectedReference(event.target.value)}
            >
              <option value="">Choose a video…</option>
              {availableVideos.map((video) => <option key={video.id} value={video.id}>{video.title}</option>)}
            </select>
            <button type="button" className="btn sm" onClick={addVideoReference} disabled={disabled || !selectedReference}>Add reference</button>
          </div>
        </div>
        {references.length ? (
          <ul className="script-reference-list">
            {references.map((id) => {
              const video = videos.find((item) => item.id === id)
              return (
                <li key={id}>
                  <Link href={`/calendar?edit=${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">
                    {video?.title ?? 'Unavailable video'} ↗
                  </Link>
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={`Remove ${video?.title ?? 'video'} reference`}
                      onClick={() => onReferencesChange(references.filter((reference) => reference !== id))}
                    >
                      ×
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : <p className="script-no-references">No video references added.</p>}
      </section>
    </div>
  )
}
