import { useState, useRef } from "react";

// --- Tree builder ---

interface FolderNode {
  name: string;
  path: string;
  children: FolderNode[];
}

function buildTree(folders: string[]): FolderNode[] {
  const map = new Map<string, FolderNode>();
  const roots: FolderNode[] = [];
  const sorted = [...folders].sort();

  for (const path of sorted) {
    const parts = path.split("/");
    const name = parts[parts.length - 1];
    const node: FolderNode = { name, path, children: [] };
    map.set(path, node);

    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join("/");
      const parent = map.get(parentPath);
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
  }
  return roots;
}

// --- FolderItem ---

interface FolderItemProps {
  node: FolderNode;
  depth: number;
  selectedFolder: string | null;
  onSelect: (path: string) => void;
  onRename: (oldPath: string, newName: string) => Promise<void>;
  onDelete: (path: string) => Promise<void>;
  onDropNote: (noteId: string, targetFolder: string) => void;
}

function FolderItem({
  node,
  depth,
  selectedFolder,
  onSelect,
  onRename,
  onDelete,
  onDropNote,
}: FolderItemProps) {
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(node.name);
  const [expanded, setExpanded] = useState(true);
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const isSelected = selectedFolder === node.path;
  const hasChildren = node.children.length > 0;

  function startRename() {
    setNewName(node.name);
    setRenaming(true);
    setTimeout(() => inputRef.current?.select(), 0);
  }

  async function commitRename() {
    const trimmed = newName.trim();
    setRenaming(false);
    if (!trimmed || trimmed === node.name) return;
    await onRename(node.path, trimmed);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") commitRename();
    if (e.key === "Escape") setRenaming(false);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.stopPropagation();
    setIsDragOver(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const noteId = e.dataTransfer.getData("noteId");
    if (noteId) onDropNote(noteId, node.path);
  }

  return (
    <div>
      <div
        className={[
          "group flex items-center gap-1 py-1 rounded-md cursor-pointer select-none text-sm",
          isSelected
            ? "bg-primary/15 text-primary font-medium"
            : "hover:bg-muted/60 text-foreground",
          isDragOver ? "ring-1 ring-primary bg-primary/10" : "",
        ].join(" ")}
        style={{ paddingLeft: `${8 + depth * 16}px`, paddingRight: "8px" }}
        onClick={() => !renaming && onSelect(node.path)}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
            className="text-muted-foreground hover:text-foreground w-4 shrink-0 text-xs"
          >
            {expanded ? "▾" : "▸"}
          </button>
        ) : (
          <span className="w-4 shrink-0 text-sm">📁</span>
        )}

        {renaming ? (
          <input
            ref={inputRef}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={handleKeyDown}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 text-sm bg-input border border-ring rounded px-1 outline-none min-w-0"
            autoFocus
          />
        ) : (
          <span className="flex-1 truncate">{node.name}</span>
        )}

        {!renaming && (
          <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              title="Переименовать"
              onClick={(e) => { e.stopPropagation(); startRename(); }}
              className="p-0.5 text-muted-foreground hover:text-foreground rounded text-xs"
            >
              ✏️
            </button>
            <button
              type="button"
              title="Удалить папку"
              onClick={(e) => { e.stopPropagation(); onDelete(node.path); }}
              className="p-0.5 text-muted-foreground hover:text-destructive rounded text-xs"
            >
              🗑️
            </button>
          </span>
        )}
      </div>

      {expanded && node.children.length > 0 && (
        <div>
          {node.children.map((child) => (
            <FolderItem
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedFolder={selectedFolder}
              onSelect={onSelect}
              onRename={onRename}
              onDelete={onDelete}
              onDropNote={onDropNote}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// --- FolderTree ---

interface FolderTreeProps {
  folders: string[];
  selectedFolder: string | null;
  onSelect: (folder: string | null) => void;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameFolder: (oldPath: string, newName: string) => Promise<void>;
  onDeleteFolder: (path: string) => Promise<void>;
  onDropNote: (noteId: string, targetFolder: string) => void;
}

export function FolderTree({
  folders,
  selectedFolder,
  onSelect,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onDropNote,
}: FolderTreeProps) {
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [allDragOver, setAllDragOver] = useState(false);
  const [rootDragOver, setRootDragOver] = useState(false);

  const tree = buildTree(folders);

  async function handleCreateFolder() {
    const name = newFolderName.trim();
    if (!name) { setCreating(false); return; }
    setError(null);
    try {
      await onCreateFolder(name);
      setNewFolderName("");
      setCreating(false);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleRename(oldPath: string, newName: string) {
    const parts = oldPath.split("/");
    parts[parts.length - 1] = newName;
    const newPath = parts.join("/");
    setError(null);
    try {
      await onRenameFolder(oldPath, newPath);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDelete(path: string) {
    setError(null);
    try {
      await onDeleteFolder(path);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="flex flex-col gap-0.5">
      {/* Все заметки */}
      <div
        className={[
          "flex items-center gap-2 px-2 py-1 rounded-md cursor-pointer select-none text-sm",
          selectedFolder === null
            ? "bg-primary/15 text-primary font-medium"
            : "hover:bg-muted/60 text-foreground",
          allDragOver ? "ring-1 ring-primary bg-primary/10" : "",
        ].join(" ")}
        onClick={() => onSelect(null)}
        onDragOver={(e) => { e.preventDefault(); setAllDragOver(true); }}
        onDragLeave={() => setAllDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setAllDragOver(false);
          const noteId = e.dataTransfer.getData("noteId");
          if (noteId) onDropNote(noteId, "");
        }}
      >
        <span className="text-base shrink-0">🗂️</span>
        <span className="truncate">Все заметки</span>
      </div>

      {/* Корень (только заметки без папки) */}
      {folders.length > 0 && (
        <div
          className={[
            "flex items-center gap-2 px-2 py-1 rounded-md cursor-pointer select-none text-sm",
            selectedFolder === ""
              ? "bg-primary/15 text-primary font-medium"
              : "hover:bg-muted/60 text-foreground",
            rootDragOver ? "ring-1 ring-primary bg-primary/10" : "",
          ].join(" ")}
          onClick={() => onSelect("")}
          onDragOver={(e) => { e.preventDefault(); setRootDragOver(true); }}
          onDragLeave={() => setRootDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setRootDragOver(false);
            const noteId = e.dataTransfer.getData("noteId");
            if (noteId) onDropNote(noteId, "");
          }}
        >
          <span className="text-base shrink-0">📄</span>
          <span className="truncate">Корень</span>
        </div>
      )}

      {/* Папки */}
      {tree.length > 0 && (
        <div className="mt-1">
          {tree.map((node) => (
            <FolderItem
              key={node.path}
              node={node}
              depth={0}
              selectedFolder={selectedFolder}
              onSelect={onSelect}
              onRename={handleRename}
              onDelete={handleDelete}
              onDropNote={onDropNote}
            />
          ))}
        </div>
      )}

      {/* Создать папку */}
      <div className="mt-2 px-1">
        {creating ? (
          <div className="flex items-center gap-1">
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreateFolder();
                if (e.key === "Escape") { setCreating(false); setNewFolderName(""); }
              }}
              placeholder="Имя папки"
              className="flex-1 text-xs px-2 py-1 bg-input border border-border rounded outline-none focus:ring-1 focus:ring-ring min-w-0"
              autoFocus
            />
            <button
              type="button"
              onClick={handleCreateFolder}
              className="text-xs px-1.5 py-1 bg-primary text-primary-foreground rounded hover:bg-primary/90 shrink-0"
            >
              ✓
            </button>
            <button
              type="button"
              onClick={() => { setCreating(false); setNewFolderName(""); }}
              className="text-xs px-1.5 py-1 bg-muted text-muted-foreground rounded hover:bg-muted/80 shrink-0"
            >
              ✗
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
          >
            <span>+</span> Папка
          </button>
        )}
        {error && (
          <p className="text-xs text-destructive mt-1 break-words">{error}</p>
        )}
      </div>
    </div>
  );
}
