import { useLayoutEffect, useRef } from 'react'
import { ArrowDownToLine, BookmarkPlus, FolderInput, FolderPlus, Pencil, Trash2, X } from 'lucide-react'
import { IconButton, SiteIcon } from './common.tsx'
import { folderKey } from './bookmark-model.ts'
import type { Bookmark, BookmarkRequest, ImportSummary } from './shared.ts'

export type Editor =
  | { type: 'edit'; item?: Bookmark }
  | { type: 'createFolder' | 'renameFolder' | 'removeFolder' | 'saveTabs' }
  | { type: 'move'; urls: string[] }
  | { type: 'remove'; urls: string[] }
  | { type: 'commitImport'; preview: ImportSummary }
const dialogs = {
  edit: ['New bookmark', 'Save bookmark', BookmarkPlus],
  createFolder: ['New folder', 'Create folder', FolderPlus],
  renameFolder: ['Rename folder', 'Rename folder', Pencil],
  removeFolder: ['Remove folder', 'Remove folder', Trash2],
  saveTabs: ['Save open tabs', 'Save tabs', FolderPlus],
  move: ['Move bookmarks', 'Move here', FolderInput],
  remove: ['Delete bookmarks', 'Delete selected', Trash2],
  commitImport: ['Import bookmarks', 'Import bookmarks', ArrowDownToLine],
} as const

function Preview({ data }: { data: ImportSummary }) {
  return (
    <>
      <div className="bm-totals">
        {[
          [data.added, 'New links'],
          [data.folders, 'New folders'],
          [data.duplicates, 'Duplicates'],
          [data.skipped, 'Skipped'],
        ].map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>
      {!!data.sample.length && (
        <div className="bm-sample">
          {data.sample.map((item) => (
            <div className="bm-flex" key={item.url}>
              <span className="bm-logo">
                <SiteIcon url={item.url} />
              </span>
              <span className="bm-text">
                <strong>
                  <bdi>{item.title}</bdi>
                </strong>
                <small>{new URL(item.url).host}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      <p>
        {!data.added && !data.folders ? 'There’s nothing new to import. ' : ''}Existing bookmarks stay as they
        are. Only HTTP and HTTPS links can be imported.
      </p>
    </>
  )
}

export function BookmarkDialog({
  editor,
  folders,
  path,
  error,
  busy,
  cancel,
  submit,
}: {
  editor: Editor
  folders: string[][]
  path: string[]
  error: string
  busy: boolean
  cancel: () => void
  submit: (cmd: BookmarkRequest) => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    const field = dialog.querySelector<HTMLInputElement>('input')
    field?.focus()
    field?.select()
    return () => dialog.close()
  }, [])
  const { type } = editor
  const [label, action, Icon] = dialogs[type]
  const item = editor.type === 'edit' ? editor.item : undefined
  const title = item ? 'Edit bookmark' : label
  const destructive = type === 'removeFolder' || type === 'remove'
  const noChanges = editor.type === 'commitImport' && !editor.preview.added && !editor.preview.folders
  const destination = (caption: string, initial = path) => (
    <label>
      {caption}
      <select name="folder" aria-label={caption} defaultValue={folderKey(initial)}>
        <option value="[]">{type === 'createFolder' ? 'Top level' : 'Unfiled'}</option>
        {folders.map((folder) => (
          <option key={folderKey(folder)} value={folderKey(folder)}>
            {folder.join(' / ')}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <dialog
      className="bm-dialog"
      ref={box}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (busy || noChanges) return
          const data = new FormData(event.currentTarget)
          const value = (key: string) => String(data.get(key) ?? '').trim()
          const folder = JSON.parse(value('folder') || '[]') as string[]
          const name = value('name')
          switch (editor.type) {
            case 'edit':
              return submit({
                type: 'edit',
                original: item?.url,
                bookmark: {
                  title: value('title'),
                  url: value('url'),
                  folder,
                  note: value('note'),
                  favorite: item?.favorite,
                },
              })
            case 'createFolder':
              return submit({ type: 'createFolder', path: [...folder, name] })
            case 'renameFolder':
              return submit({ type: 'renameFolder', path, name })
            case 'removeFolder':
              return submit({ type: 'removeFolder', path })
            case 'saveTabs':
              return submit({ type: 'saveTabs', folder: name ? [...folder, name] : folder })
            case 'move':
              return submit({ ...editor, folder })
            case 'remove':
              return submit(editor)
            case 'commitImport':
              return submit({ type: 'commitImport' })
          }
        }}
      >
        <div className="bm-flex bm-dialog-head">
          <Icon />
          <h2>{title}</h2>
          <IconButton title="Close dialog" onClick={cancel}>
            <X />
          </IconButton>
        </div>
        <div className="bm-fields">
          {editor.type === 'commitImport' && <Preview data={editor.preview} />}
          {type === 'edit' && (
            <>
              <label>
                Title
                <input
                  name="title"
                  aria-label="Bookmark title"
                  defaultValue={item?.title}
                  maxLength={256}
                  placeholder="Page title"
                  required
                />
              </label>
              <label>
                Address
                <input
                  name="url"
                  aria-label="Bookmark address"
                  defaultValue={item?.url}
                  maxLength={16384}
                  placeholder="https://example.com"
                  required
                  spellCheck={false}
                />
              </label>
              {destination('Bookmark folder', item ? (item.folder ?? []) : path)}
              <label>
                Note
                <textarea
                  name="note"
                  aria-label="Note"
                  placeholder="What makes this page worth keeping?"
                  rows={2}
                  defaultValue={item?.note}
                  maxLength={500}
                />
              </label>
            </>
          )}
          {type === 'removeFolder' && (
            <p>
              Remove{' '}
              <strong>
                <bdi>{path.join(' / ')}</bdi>
              </strong>{' '}
              and all its subfolders? All bookmarks inside will move to{' '}
              <strong>
                <bdi>{path.slice(0, -1).join(' / ') || 'Unfiled'}</bdi>
              </strong>
              .
            </p>
          )}
          {editor.type === 'remove' && (
            <p>Delete {editor.urls.length} selected bookmarks? You can undo this until the next change.</p>
          )}
          {editor.type === 'move' && destination('Move to')}
          {(type === 'createFolder' || type === 'renameFolder') && (
            <>
              <label>
                Folder name
                <input
                  name="name"
                  aria-label="Folder name"
                  defaultValue={type === 'renameFolder' ? path.at(-1) : ''}
                  maxLength={80}
                  required
                  placeholder="Name this folder"
                />
              </label>
              {type === 'createFolder' && destination('Parent folder')}
            </>
          )}
          {type === 'saveTabs' && (
            <>
              <p>Save pages from this Space. New tabs and pages you’ve already saved are skipped.</p>
              {destination('Save in')}
              <label>
                New folder (optional)
                <input
                  name="name"
                  aria-label="Folder name"
                  maxLength={80}
                  placeholder="Leave blank to use the selected location"
                />
              </label>
            </>
          )}
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <div className="bm-flex bm-actions">
          <button type="button" className="secondary" onClick={cancel}>
            Cancel
          </button>
          <button className={destructive ? 'danger' : 'primary'} disabled={busy || noChanges}>
            {action}
          </button>
        </div>
      </form>
    </dialog>
  )
}
