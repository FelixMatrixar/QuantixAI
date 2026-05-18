import type { ReactNode } from 'react'
import { UserButton } from '@clerk/clerk-react'
import type { Conversation } from '../types/api'

interface Props {
  conversations:       Conversation[]
  activeId:            string | null
  onSelect:            (id: string) => void
  onDelete:            (id: string) => void
  onNew:               () => void
  children?:           ReactNode
}

export function ConversationList({ conversations, activeId, onSelect, onDelete, onNew, children }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <div className="qtix-mark">
            <span className="qtix-mark-q">Q</span>
          </div>
          <span className="qtix-wordmark">Qtix <em>AI</em></span>
        </div>
        <button className="btn-new" onClick={onNew} aria-label="New conversation">+</button>
      </div>

      <ul className="conv-list">
        {conversations.map(conv => (
          <li
            key={conv.id}
            className={`conv-item ${conv.id === activeId ? 'conv-item--active' : ''}`}
          >
            <button
              className="conv-item-btn"
              onClick={() => onSelect(conv.id)}
            >
              <span className="conv-title">{conv.title ?? conv.filename ?? 'Untitled'}</span>
              <span className="conv-date">
                {new Date(conv.updatedAt).toLocaleDateString()}
              </span>
            </button>
            <button
              className="conv-delete"
              onClick={e => { e.stopPropagation(); onDelete(conv.id) }}
              aria-label="Delete conversation"
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      <div className="sidebar-user">
        <UserButton
          appearance={{
            variables: { colorPrimary: '#FF5A1F' },
            elements:  { avatarBox: { width: 28, height: 28 } },
          }}
        />
        <span className="sidebar-user-label">Account</span>
      </div>

      {children && <div className="sidebar-footer">{children}</div>}
    </aside>
  )
}
