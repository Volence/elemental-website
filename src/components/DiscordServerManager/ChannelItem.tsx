'use client'

import React, { useState } from 'react'
import { ClipboardList, Copy, Copy as CopyIcon, Edit2, GripVertical, Hash, MessageSquare, Save, Trash2, Volume2, X } from 'lucide-react'

interface Channel {
  id: string
  name: string
  type: number
  position: number
}

interface ChannelItemProps {
  channel: Channel
  categoryId: string
  onRename: (id: string, newName: string) => Promise<void>
  onDelete: (id: string, name: string) => void
  onClone: (id: string, name: string) => void
  onCopyId: (id: string, label: string) => void
  onRefresh: () => void
  onReorder: (fromId: string, toId: string) => void
}

export const ChannelItem: React.FC<ChannelItemProps> = ({
  channel,
  onRename,
  onDelete,
  onClone,
  onCopyId,
  onReorder,
}) => {
  const [isEditing, setIsEditing] = useState(false)
  const [editValue, setEditValue] = useState(channel.name)
  const [isSaving, setIsSaving] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const handleSave = async () => {
    if (editValue && editValue !== channel.name) {
      setIsSaving(true)
      try {
        await onRename(channel.id, editValue)
        setIsEditing(false)
      } catch {
        // The parent reports the error. Keep the draft for correction.
      } finally {
        setIsSaving(false)
      }
    } else {
      setIsEditing(false)
    }
  }

  const handleCancel = () => {
    setEditValue(channel.name)
    setIsEditing(false)
  }

  const getChannelIcon = () => {
    if (channel.type === 2) return <Volume2 size={14} className="channel-type-icon" />
    if (channel.type === 15) return <span className="channel-type-icon channel-type-emoji"><ClipboardList size={14} /></span>
    return <Hash size={14} className="channel-type-icon" />
  }

  const handleDragStart = (e: React.DragEvent) => {
    e.stopPropagation()
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('channel-id', channel.id)
    setIsDragging(true)
  }

  const handleDragEnd = () => {
    setIsDragging(false)
    setDragOver(false)
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('channel-id')) return
    e.stopPropagation()
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOver(true)
  }

  const handleDragLeave = () => {
    setDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const source = e.dataTransfer.getData('channel-id')
    if (source && source !== channel.id) onReorder(source, channel.id)
    setDragOver(false)
  }

  return (
    <div 
      className={`channel-item ${isDragging ? 'dragging' : ''} ${dragOver ? 'drag-over' : ''}`}
      draggable={!isEditing}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="channel-content">
        <GripVertical size={12} className="drag-handle" />
        {getChannelIcon()}
        {isEditing ? (
          <input
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave()
              if (e.key === 'Escape') handleCancel()
            }}
            className="channel-name-input"
            autoFocus
            disabled={isSaving}
          />
        ) : (
          <span className="channel-name">{channel.name}</span>
        )}
      </div>
      <div className="channel-actions">
        {isEditing ? (
          <>
            <button
              onClick={handleSave}
              className="action-btn-small save-btn"
              disabled={isSaving}
              title="Save"
            >
              <Save size={12} />
            </button>
            <button
              onClick={handleCancel}
              className="action-btn-small cancel-btn"
              disabled={isSaving}
              title="Cancel"
            >
              <X size={12} />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => onCopyId(channel.id, 'Channel ID')}
              className="action-btn-small copy-btn"
              title="Copy Channel ID"
            >
              <Copy size={12} />
            </button>
            <button
              onClick={() => {
                setEditValue(channel.name)
                setIsEditing(true)
              }}
              className="action-btn-small edit-btn"
              title="Rename Channel"
            >
              <Edit2 size={12} />
            </button>
            <button
              onClick={() => onClone(channel.id, channel.name)}
              className="action-btn-small clone-btn"
              title="Clone Channel"
            >
              <CopyIcon size={12} />
            </button>
            <button
              onClick={() => onDelete(channel.id, channel.name)}
              className="action-btn-small delete-btn"
              title="Delete Channel"
            >
              <Trash2 size={12} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
