import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowRight,
  Calculator,
  CornerDownLeft,
  Globe2,
  Search,
  ShieldCheck,
  Settings2,
  SquareArrowOutUpRight,
} from 'lucide-react'
import { engineFor } from './search-engines.ts'
import { EngineIcon, SiteIcon, send } from './common.tsx'
import type { State, SearchData } from './shared.ts'
import { suggestions, scopes, type Choice } from './suggestions.ts'

const empty: SearchData = { history: [], otherTabs: [] }
const glyphs = {
  tab: null,
  history: null,
  bookmark: null,
  shortcut: null,
  web: Search,
  open: Globe2,
  answer: Calculator,
  prefix: SquareArrowOutUpRight,
}

export function Omnibox({
  state,
  field,
  home = false,
}: {
  state: State
  field: RefObject<HTMLInputElement | null>
  home?: boolean
}) {
  const current = home ? '' : (state.tabs.find((tab) => tab.id === state.active)?.url ?? '')
  const [draft, setDraft] = useState<string>()
  const [show, setShow] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [sitePicker, setSitePicker] = useState(false)
  const [index, setIndex] = useState<SearchData>(empty)
  const shell = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const request = useRef(0)
  const resume = useRef<{ query: string; picker: boolean } | null>(null)
  const paused = useRef<{
    url: string
    start: number
    end: number
    direction: 'forward' | 'backward' | 'none'
  } | null>(null)
  const provider = engineFor(state.prefs.engine, state.prefs.customEngines)
  const value = draft ?? current
  const query = draft ?? ''
  const visible = show && !state.panel
  const choices = visible ? suggestions(sitePicker ? '!' : query, state, index) : []
  const selected = Math.max(0, Math.min(cursor, choices.length - 1))
  const id = home ? 'home-results' : 'address-results'
  const scope = scopes.find(
    (scope) =>
      query
        .trimStart()
        .toLowerCase()
        .startsWith(scope + ' ') || query.trim().toLowerCase() === scope,
  )
  const siteSearch = query.trimStart().startsWith('!')
  const terms = scope
    ? query.trimStart().slice(scope.length).trimStart()
    : query.trimStart().replace(/^!\S*\s*/u, '')
  const restricted = scope || query.trim().startsWith('=')
  function dismiss() {
    request.current++
    setShow(false)
    setSitePicker(false)
    setIndex(empty)
    if (!home) setDraft(undefined)
  }
  function focus() {
    const token = ++request.current
    if (!home) field.current?.select()
    else if (query.trim()) setShow(true)
    void window.elysium.searchData(state.active, state.panel).then((data) => {
      if (token === request.current) setIndex(data)
    })
  }
  function edit(value: string) {
    setSitePicker(false)
    setDraft(value)
    setCursor(0)
    setShow(!!value.trim())
  }
  function replace(value: string, select = false) {
    const input = field.current
    if (!input) return
    input.focus()
    setSitePicker(false)
    setDraft(value)
    setCursor(0)
    setShow(!select)
    requestAnimationFrame(() => {
      if (input !== document.activeElement || input.value !== value) return
      if (select) input.select()
      else input.setSelectionRange(value.length, value.length)
    })
  }
  function choose(choice?: Choice, alt = false, shift = false) {
    if (!choice) {
      if (!value.trim() || restricted || visible) return
      if (draft !== undefined) choice = suggestions(value, state, index)[0]
      else choice = { kind: 'open', title: value, caption: '', badge: '', value }
      if (!choice) return
    }
    if (choice.kind === 'prefix' || choice.kind === 'answer') {
      replace(sitePicker ? choice.value + terms : choice.value, choice.kind === 'answer')
      return
    }
    field.current?.blur()
    if (home) setDraft(undefined)
    if (choice.kind === 'tab' && choice.id && !alt && !shift)
      send({ type: state.tabs.some((tab) => tab.id === choice.id) ? 'select' : 'jumpTab', id: choice.id })
    else send({ type: 'navigate', value: choice.value, target: alt ? 'new' : shift ? 'split' : undefined })
  }
  useEffect(() => {
    function leave() {
      if (document.activeElement === field.current) field.current?.blur()
    }
    window.addEventListener('blur', leave)
    return () => window.removeEventListener('blur', leave)
  }, [field])
  // Keep the text and caret local to this tab while the grid borrows focus.
  // Choosing another tab unmounts the field and drops the draft.
  useLayoutEffect(() => {
    const input = field.current
    if (!input) return
    if (state.panel === 'switcher') {
      if (input === document.activeElement) {
        paused.current = {
          url: current,
          start: input.selectionStart ?? 0,
          end: input.selectionEnd ?? 0,
          direction: input.selectionDirection ?? 'none',
        }
      }
      return
    }
    const saved = paused.current
    if (!saved) return
    paused.current = null
    if (state.panel || saved.url !== current) return dismiss()
    input.focus()
    input.setSelectionRange(saved.start, saved.end, saved.direction)
  }, [state.panel, field])
  useEffect(() => {
    if (state.panel && show) field.current?.blur()
  }, [state.panel, show, field])
  // The field is keyed to this tab. Never restore a query in a different Space or panel.
  useLayoutEffect(() => {
    if (state.panel === 'engines') return
    const saved = resume.current
    resume.current = null
    if (!saved || state.panel) return
    replace(saved.query)
    setSitePicker(saved.picker)
  }, [state.panel])
  useLayoutEffect(() => {
    const box = shell.current
    if (!box || !visible) return
    const resize = () => {
      if (home)
        box.style.maxHeight = Math.max(100, window.innerHeight - box.getBoundingClientRect().top - 10) + 'px'
      else send({ type: 'suggest', id: state.active, height: box.offsetHeight })
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      if (!home) send({ type: 'suggest', id: state.active, height: 0 })
    }
  }, [visible, home, state.active])
  useLayoutEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected, query, visible])

  return (
    <>
      <input
        data-editing={draft !== undefined}
        ref={field}
        aria-label={home ? 'Search the web' : 'Address bar'}
        placeholder={
          home
            ? provider && provider.id !== 'Google'
              ? 'Search ' + provider.name + ' or enter a URL'
              : 'Search the web or enter a URL'
            : 'Search or enter an address'
        }
        role="combobox"
        aria-expanded={visible}
        aria-autocomplete="list"
        aria-controls={visible ? id : undefined}
        aria-activedescendant={visible && choices.length ? id + '-' + selected : undefined}
        spellCheck={false}
        autoComplete="off"
        maxLength={16384}
        value={value}
        onContextMenu={(event) => {
          if (home) return
          event.preventDefault()
          event.currentTarget.focus()
          send({ type: 'addressMenu' })
        }}
        onFocus={focus}
        onBlur={() => {
          if (!paused.current) dismiss()
        }}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.preventDefault()
            field.current?.blur()
            if (!home) send({ type: 'focusPage' })
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!visible) {
              setShow(true)
              setCursor(0)
              return
            }
            if (choices.length)
              setCursor((selected + (event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            choose(choices[selected], event.altKey, event.shiftKey)
          } else if (
            event.key === 'Tab' &&
            !event.shiftKey &&
            visible &&
            choices[selected]?.kind === 'prefix'
          ) {
            event.preventDefault()
            choose(choices[selected])
          }
        }}
      />
      {home &&
        (value ? (
          <button
            type="button"
            className="go"
            aria-label="Go"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => choose(choices[selected], event.altKey, event.shiftKey)}
          >
            <ArrowRight />
          </button>
        ) : (
          <kbd>/</kbd>
        ))}
      {visible && (
        <div
          className={'suggestions ' + (home ? 'at-home' : 'at-top')}
          ref={shell}
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="suggest-content">
            <div className="suggest-tools">
              <button
                type="button"
                aria-pressed={!scope && !sitePicker && !siteSearch}
                onClick={() => replace(terms)}
              >
                All
              </button>
              {scopes.map((filter) => (
                <button
                  type="button"
                  key={filter}
                  aria-pressed={!sitePicker && scope === filter}
                  onClick={() => replace(filter + ' ' + terms)}
                >
                  {filter.slice(1)}
                </button>
              ))}
              <button
                type="button"
                title="Search a site once"
                aria-pressed={sitePicker || siteSearch}
                onClick={() => {
                  setSitePicker(!sitePicker)
                  setCursor(0)
                }}
              >
                ! Sites
              </button>
              {(sitePicker || siteSearch) && (
                <button
                  type="button"
                  className="manage-engines"
                  title="Manage search engines"
                  aria-label="Manage search engines"
                  onClick={() => {
                    resume.current = { query, picker: sitePicker }
                    send({ type: 'panel', panel: 'engines', resumeSearch: state.active })
                  }}
                >
                  <Settings2 />
                </button>
              )}
              <span className="spacer" />
              <small>
                <ShieldCheck />
                Local suggestions
              </small>
            </div>
            <div className="suggest-list" role="listbox" id={id} aria-label="Suggestions" ref={list}>
              {choices.map((choice, i) => {
                const Icon = glyphs[choice.kind]
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected === i}
                    id={id + '-' + i}
                    key={i}
                    tabIndex={-1}
                    onClick={(event) => choose(choice, event.altKey, event.shiftKey)}
                  >
                    <span className="suggest-icon">
                      {choice.engine ? (
                        <EngineIcon engine={choice.engine} />
                      ) : Icon ? (
                        <Icon />
                      ) : (
                        <SiteIcon url={choice.value} tab={choice.id} />
                      )}
                    </span>
                    <span className="suggest-copy">
                      <strong dir="auto">{choice.title}</strong>
                      <small>{choice.caption}</small>
                    </span>
                    <span className="suggest-tag">{choice.badge}</span>
                    {i === selected && <CornerDownLeft />}
                  </button>
                )
              })}
            </div>
            {!choices.length && (
              <div role="status" className="suggest-empty">
                {siteSearch
                  ? 'Check the shortcut or choose ! Sites to see available engines.'
                  : scope || !query
                    ? 'No matching pages here.'
                    : restricted
                      ? 'Enter an expression, like =42 / 7.'
                      : 'Enter a web address or a search phrase.'}
              </div>
            )}
            {!home && (
              <div className="suggest-help">
                <span>↑ ↓ &nbsp; Select</span>
                <span>Alt + Enter &nbsp; New tab</span>
                <span>Shift + Enter &nbsp; Split view</span>
                <span className="spacer" />
                <span>Esc &nbsp; Dismiss</span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
